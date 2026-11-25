// Cross-tab lock. Normally navigator.locks (checked in Edge, see plan 2.2); if it is missing in an
// extension page, a best-effort lock stored under meta.lock with an expiry time is used instead.

export class LockTimeoutError extends Error {
    constructor(name, timeoutMs) {
        super(`Lock "${name}" was not obtained within ${timeoutMs} ms`);
        this.name = "LockTimeoutError";
    }
}

export function hasWebLocks() {
    return typeof navigator !== "undefined" && typeof navigator.locks?.request === "function";
}

// Runs fn while holding the exclusive lock `name`; rejects with LockTimeoutError when the lock is
// not obtained within timeoutMs.
export async function withWebLock(name, fn, { timeoutMs = 5000 } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await navigator.locks.request(name, { signal: controller.signal }, async () => {
            clearTimeout(timer);            // obtained: from here on the timeout no longer applies
            return fn();
        });
    } catch (error) {
        if (error?.name === "AbortError") throw new LockTimeoutError(name, timeoutMs);
        throw error;
    } finally {
        clearTimeout(timer);
    }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Fallback: the lock lives in meta.lock = { owner, expires }. Not atomic, so after taking it the
// owner waits a moment and checks that it still holds it. `storage` has get(keys) and set(items).
export async function withStoredLock(storage, owner, fn, { timeoutMs = 5000, leaseMs = 10000, settleMs = 25, pollMs = 25, now = Date.now } = {}) {
    const readMeta = async () => (await storage.get("meta")).meta ?? {};
    const deadline = now() + timeoutMs;
    for (;;) {
        const meta = await readMeta();
        const held = meta.lock && meta.lock.owner !== owner && meta.lock.expires > now();
        if (!held) {
            await storage.set({ meta: { ...meta, lock: { owner, expires: now() + leaseMs } } });
            await sleep(settleMs);
            if ((await readMeta()).lock?.owner === owner) break;     // still ours
        }
        if (now() >= deadline) throw new LockTimeoutError("meta.lock", timeoutMs);
        await sleep(pollMs);
    }
    try {
        return await fn();
    } finally {
        const meta = await readMeta();
        if (meta.lock?.owner === owner) {
            const { lock, ...rest } = meta;
            await storage.set({ meta: rest });
        }
    }
}
