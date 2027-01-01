const purposes = {
  scan: "your body photos, height, weight and scan details to estimate body composition",
  gym: "your selected gym photos or sampled video frames to identify equipment",
  coach:
    "your messages, recent chat history and fitness context to provide coaching",
  training:
    "your fitness goals, equipment, limitations and workout feedback to personalize training",
};

// Only remember an explicit grant in memory, separately for each user and purpose.
const granted = new Set<string>();
export function clearAnalysisPermissions() {
  granted.clear();
}
export function allowAnalysis(
  uid: string | null | undefined,
  purpose: keyof typeof purposes
) {
  if (!uid || typeof window === "undefined") return false;
  const key = JSON.stringify([uid, purpose]);
  if (granted.has(key)) return true;
  if (
    !window.confirm(
      `Allow MyBodyScan to send data to OpenAI, a third-party AI service?\n\nWe send ${purposes[purpose]}.\n\nPermission lasts until sign-out or reload. Cancel to skip this feature without sharing.`
    )
  )
    return false;
  granted.add(key);
  return true;
}
