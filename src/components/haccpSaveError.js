export default function haccpSaveError(error) {
  const code = String(error?.code || "").toLowerCase();
  const message = String(error?.message || "");
  if (code.endsWith("resource-exhausted") || /quota exceeded/i.test(message))
    return "Firebase quota reached. This change was not saved. Check Firestore Usage in Firebase Console, then try again when capacity is available. Your selections are still here.";
  if (code.endsWith("permission-denied"))
    return "Firebase denied this save. This change was not saved. A project administrator needs to check the venue's database permissions. Your selections are still here.";
  if (code.endsWith("unavailable") || code.endsWith("deadline-exceeded"))
    return "Firebase could not confirm this save. Check your connection and the latest saved control before trying again. Your selections are still here.";
  return (
    message || "The change could not be saved. Your selections are still here."
  );
}
