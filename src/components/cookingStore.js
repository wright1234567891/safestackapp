import { doc, runTransaction } from "firebase/firestore";
import { db } from "../firebase";
import {
  makeProcessEntry,
  applicableProcessMethods,
  processEquipment,
} from "./cookingModel.js";
import { controlSignature } from "./haccpControlVersion.js";
import { dateValue } from "./haccpDates.js";
export async function saveCookingRecord({
  id,
  site,
  user,
  draft,
  equipment,
  methods,
  now = new Date(),
}) {
  const entry = makeProcessEntry(draft, {
      site,
      user,
      equipment,
      methods,
      now,
    }),
    expected = applicableProcessMethods(methods, entry, site);
  const ref = doc(db, "haccpChecks", id),
    eqRef = doc(db, "equipment", entry.equipmentId);
  return runTransaction(db, async (tx) => {
    const existing = await tx.get(ref);
    if (existing.exists()) {
      const previous = existing.data();
      if (previous.site !== site || previous.recordType !== "PROCESS_CHECK")
        throw Error(
          "This record reference is already used by another record. Reopen the form.",
        );
      if (previous.requestFingerprint !== entry.requestFingerprint)
        throw Error(
          "An earlier save with this reference contains different answers. Its original record is retained. Review History, then start a new check if needed.",
        );
      return { ...previous, id: ref.id, alreadySaved: true };
    }
    const eq = await tx.get(eqRef);
    if (
      !eq.exists() ||
      eq.data().site !== site ||
      !processEquipment(eq.data()) ||
      (eq.data().cookingEnabled === false &&
        !(entry.processType === "COOLING" && entry.processStage === "FINISH"))
    )
      throw Error(
        "The equipment is no longer available at this venue. Reopen the form.",
      );
    const points = await Promise.all(
      expected.map((m) => tx.get(doc(db, "haccpPoints", m.id))),
    );
    points.forEach((snap, i) => {
      if (
        !snap.exists() ||
        snap.data().site !== site ||
        snap.data().archived ||
        controlSignature(snap.data()) !== controlSignature(expected[i])
      )
        throw Error(
          "A linked HACCP control changed. Reopen the check and read the current site procedure.",
        );
    });
    let startRef = null;
    if (entry.processType === "COOLING" && entry.processStage === "FINISH") {
      startRef = doc(db, "haccpChecks", entry.startRecordId);
      const snap = await tx.get(startRef),
        start = snap.exists() ? snap.data() : null;
      if (
        !start ||
        start.site !== site ||
        start.recordType !== "PROCESS_CHECK" ||
        start.processType !== "COOLING" ||
        start.processStage !== "START" ||
        start.processState !== "OPEN"
      )
        throw Error(
          "This cooling batch is no longer open. Refresh the log before recording a finish.",
        );
      if (
        start.product !== entry.product ||
        start.batchRef !== entry.batchRef ||
        start.equipmentId !== entry.equipmentId ||
        dateValue(start.checkedAt)?.getTime() !==
          dateValue(entry.startedAt)?.getTime() ||
        String(start.observedValue) !== String(entry.startTemperature)
      )
        throw Error(
          "The cooling start details changed. Reopen that batch before finishing it.",
        );
    }
    tx.set(ref, entry);
    if (startRef)
      tx.update(startRef, {
        processState: "COMPLETE",
        completedByRecordId: ref.id,
        finishedAt: entry.checkedAt,
      });
    return { ...entry, id: ref.id };
  });
}

export async function setCookingEquipmentVisibility({
  id,
  site,
  user,
  enabled,
}) {
  const manager =
    ["manager", "admin", "owner"].includes(
      String(user?.role || "").toLowerCase(),
    ) || user?.isAdmin === true;
  if (!manager) throw Error("A manager must change the equipment shown here.");
  const ref = doc(db, "equipment", id);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (
      !snap.exists() ||
      snap.data().site !== site ||
      !processEquipment(snap.data())
    )
      throw Error("Equipment is no longer available at this venue.");
    tx.update(ref, {
      cookingEnabled: enabled,
      cookingVisibilityChangedAt: new Date(),
      cookingVisibilityChangedBy: user.uid || user.id || user.name || null,
    });
  });
}
