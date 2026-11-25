// Stateless service worker: the toolbar button opens or focuses the application tab.
const APP_URL = chrome.runtime.getURL("app/index.html");

chrome.action.onClicked.addListener(async () => {
    const tabs = await chrome.tabs.query({ url: APP_URL });
    const existing = tabs.find((tab) => tab.id !== undefined);
    if (existing) {
        await chrome.tabs.update(existing.id, { active: true });
        await chrome.windows.update(existing.windowId, { focused: true });
    } else {
        await chrome.tabs.create({ url: APP_URL });
    }
});

// Nothing to do on install or update; the worker keeps no state.
chrome.runtime.onInstalled.addListener(() => {});
