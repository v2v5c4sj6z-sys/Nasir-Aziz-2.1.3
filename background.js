/*
 * Nasir Aziz Co — Cases Filter
 * © 2026 Nasir Aziz. All rights reserved. Proprietary software.
 * Owner: Nasir Aziz Co.
 * Client-side code cannot be made unbreakably encrypted or anti-copy.
 */
importScripts("config.js");
const OWNER_NAME = "NASIR AZIZ";
async function checkControl() {
  try {
    const res = await fetch(CONTROL_URL + "?t=" + Date.now(), { cache: "no-store", credentials: "omit" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const j = await res.json();
    const ownerOk = String(j.owner || "").trim().toUpperCase() === OWNER_NAME;
    const enabled = ownerOk && j.enabled === true;
    await chrome.storage.local.set({ nzControl: { enabled, message: enabled ? (j.message || "") : (ownerOk ? "Disabled by Nasir Aziz Co." : "Unauthorized owner / license."), checkedAt: Date.now() } });
  } catch (e) {
    // Keep the last known state during temporary network/GitHub outages.
    // This prevents a failed license request from breaking the filter itself.
    console.warn("Nasir Aziz Co license check failed; retaining last verified state.", e);
  }
}
chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create("nzCheck", { periodInMinutes: CHECK_EVERY_MINUTES });
  chrome.storage.local.get("nzControl", current => {
    if (!current.nzControl) {
      chrome.storage.local.set({ nzControl: { enabled: true, message: "Checking Nasir Aziz Co license..." } }, checkControl);
    } else {
      checkControl();
    }
  });
});
chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create("nzCheck", { periodInMinutes: CHECK_EVERY_MINUTES });
  checkControl();
});
chrome.alarms.onAlarm.addListener(a => { if (a.name === "nzCheck") checkControl(); });
