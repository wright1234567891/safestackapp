import {
  collection,
  doc,
  getDocs,
  query,
  where,
  Timestamp,
  runTransaction,
} from "firebase/firestore";
import { db } from "../firebase";
import {
  managerAccess,
  shiftEmailSignature,
  staffDate,
  validateStaffShift,
} from "./staffWorkspaceModel.js";

// Recheck server data when saving, including a preceding day's overnight shift.
export async function checkStaffShift(draft, staff) {
  const start = staffDate(draft.startAt),
    end = staffDate(draft.endAt);
  const basic = validateStaffShift(draft, { staff });
  if (basic) throw Error(basic);
  const [shifts, holidays, sick, absences] = await Promise.all([
    getDocs(
      query(
        collection(db, "Shifts"),
        where(
          "startAt",
          ">=",
          Timestamp.fromDate(new Date(start.getTime() - 86400000)),
        ),
        where("startAt", "<", Timestamp.fromDate(end)),
      ),
    ),
    getDocs(collection(db, "HolidayRequests")),
    getDocs(
      query(
        collection(db, "SickRecords"),
        where("staffId", "==", draft.staffId),
      ),
    ),
    getDocs(
      query(
        collection(db, "AuthorisedAbsences"),
        where("staffId", "==", draft.staffId),
      ),
    ),
  ]);
  const rows = (snapshot) =>
    snapshot.docs.map((d) => ({ ...d.data(), id: d.id }));
  const error = validateStaffShift(draft, {
    staff,
    shifts: rows(shifts),
    holidays: rows(holidays),
    sick: rows(sick),
    absences: rows(absences),
  });
  if (error) throw Error(error);
}
export async function markStaffEmailSent({ shifts, user }) {
  if (!managerAccess(user))
    throw Error("Only a manager can confirm rota emails.");
  if (!shifts.length || shifts.length > 450)
    throw Error("Choose between 1 and 450 shifts to confirm.");
  return runTransaction(db, async (tx) => {
    const snapshots = await Promise.all(
      shifts.map((s) => tx.get(doc(db, "Shifts", s.id))),
    );
    snapshots.forEach((snap, index) => {
      if (
        !snap.exists() ||
        shiftEmailSignature(snap.data()) !==
          shiftEmailSignature(shifts[index]) ||
        snap.data().status !== "published"
      )
        throw Error(
          "A shift changed after this email was prepared. Close this panel and prepare the rota emails again.",
        );
    });
    const now = Timestamp.now();
    snapshots.forEach((snap, index) => {
      if (!snap.data().emailedAt)
        tx.update(doc(db, "Shifts", shifts[index].id), {
          emailedAt: now,
          emailConfirmedAt: now,
          emailConfirmedBy: user?.id || user?.uid || user?.name || null,
        });
    });
  });
}
