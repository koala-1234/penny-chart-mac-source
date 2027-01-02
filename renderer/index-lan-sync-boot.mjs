await window.__bundleStorage; // index-app-boot.mjs restores an imported settings bundle first
const {boot}=await import("./i18n.mjs");
await boot();
await import("./lan-sync.mjs");
await import("./account-sync.mjs");
if(!window.desktopWindow?.panelOnly)await (await import("./tab-alerts.mjs")).initTabAlerts();
if(!window.desktopWindow?.panelOnly&&!window.desktopWindow?.detached)await (await import("./alarm-link.mjs")).initAlarmLink();
