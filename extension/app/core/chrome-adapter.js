// The real storage adapter: chrome.storage.local plus the cross-tab lock. StorageManager uses it in
// the application; tests use MemoryStorageAdapter instead (same interface, see tests/lib/memory-adapter.js).
// This is the only file that talks to chrome.storage.
import { hasWebLocks, withStoredLock, withWebLock } from "./lock.js";

export function createChromeAdapter(writerId) {
    const area = chrome.storage.local;
    const listeners = new Map();        // our listener -> the chrome listener wrapping it
    return {
        isReal: true,
        get: (keys = null) => area.get(keys),
        set: (items) => area.set(items),
        remove: (keys) => area.remove(keys),
        onChanged: {
            addListener(fn) {
                const wrapped = (changes, areaName) => { if (areaName === "local") fn(changes, areaName); };
                listeners.set(fn, wrapped);
                chrome.storage.onChanged.addListener(wrapped);
            },
            removeListener(fn) {
                const wrapped = listeners.get(fn);
                if (wrapped) { chrome.storage.onChanged.removeListener(wrapped); listeners.delete(fn); }
            }
        },
        withLock(name, fn, options) {
            return hasWebLocks()
                ? withWebLock(name, fn, options)
                : withStoredLock({ get: (k) => area.get(k), set: (i) => area.set(i) }, writerId, fn, options);
        }
    };
}
