// In-memory storage adapter for tests. It behaves like chrome.storage.local for the calls the
// StorageManager uses, plus a cross-tab lock, so two StorageManager instances on one adapter
// simulate two tabs. Tests never touch real data.
//
// Adapter interface (the real chrome adapter implements the same one):
//   get(keys)                       -> object with the stored values (keys: string | string[] | null for all)
//   set(items)                      -> writes all items or none
//   remove(keys)
//   onChanged.addListener(fn) / removeListener(fn)    fn(changes, "local"), changes = { key: { oldValue, newValue } }
//   withLock(name, fn, { timeoutMs }) -> runs fn exclusively; rejects with LockTimeoutError when the lock is not obtained in time
//   isReal                          -> false here, true for the chrome adapter

export class LockTimeoutError extends Error {
    constructor(name, timeoutMs) {
        super(`Lock "${name}" was not obtained within ${timeoutMs} ms`);
        this.name = "LockTimeoutError";
    }
}

export class WriteFailedError extends Error {
    constructor(message = "Simulated write failure") {
        super(message);
        this.name = "WriteFailedError";
    }
}

const clone = (value) => (value === undefined ? undefined : structuredClone(value));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class MemoryStorageAdapter {
    isReal = false;
    #data = new Map();
    #listeners = new Set();
    #locks = new Map();         // name -> promise of the current tail of the queue
    #delayMs = 0;
    #failures = [];

    constructor(initial = {}) {
        for (const [key, value] of Object.entries(initial)) this.#data.set(key, clone(value));
        this.onChanged = {
            addListener: (fn) => this.#listeners.add(fn),
            removeListener: (fn) => this.#listeners.delete(fn),
            hasListener: (fn) => this.#listeners.has(fn)
        };
    }

    // ----- test controls

    // Every following get, set, remove and lock acquisition waits this long (0 switches it off).
    simulateDelay(ms) { this.#delayMs = ms; }

    // The next `count` writes fail without changing anything.
    failNextWrites(count = 1, error = new WriteFailedError()) {
        for (let i = 0; i < count; i++) this.#failures.push(error);
    }

    // A copy of everything stored, for assertions.
    snapshot() { return Object.fromEntries([...this.#data].map(([k, v]) => [k, clone(v)])); }

    // ----- chrome.storage.local-like calls

    async get(keys = null) {
        await this.#wait();
        const wanted = keys === null ? [...this.#data.keys()] : [keys].flat();
        const result = {};
        for (const key of wanted) if (this.#data.has(key)) result[key] = clone(this.#data.get(key));
        return result;
    }

    async set(items) {
        await this.#wait();
        if (this.#failures.length > 0) throw this.#failures.shift();
        const changes = {};
        for (const [key, value] of Object.entries(items)) {
            changes[key] = { oldValue: clone(this.#data.get(key)), newValue: clone(value) };
        }
        for (const [key, value] of Object.entries(items)) this.#data.set(key, clone(value));
        this.#emit(changes);
    }

    async remove(keys) {
        await this.#wait();
        if (this.#failures.length > 0) throw this.#failures.shift();
        const changes = {};
        for (const key of [keys].flat()) {
            if (this.#data.has(key)) {
                changes[key] = { oldValue: clone(this.#data.get(key)) };
                this.#data.delete(key);
            }
        }
        if (Object.keys(changes).length > 0) this.#emit(changes);
    }

    // Exclusive lock per name, first come first served, like navigator.locks.request.
    async withLock(name, fn, { timeoutMs = 5000 } = {}) {
        const previous = this.#locks.get(name) ?? Promise.resolve();
        let release;
        const mine = new Promise((resolve) => { release = resolve; });
        this.#locks.set(name, previous.then(() => mine));

        let timer;
        const timedOut = new Promise((_, reject) => { timer = setTimeout(() => reject(new LockTimeoutError(name, timeoutMs)), timeoutMs); });
        try {
            await Promise.race([previous, timedOut]);
        } catch (error) {
            release();                      // give up our place in the queue
            throw error;
        }
        clearTimeout(timer);
        try {
            await this.#wait();
            return await fn();
        } finally {
            release();
        }
    }

    // ----- internals

    async #wait() {
        if (this.#delayMs > 0) await sleep(this.#delayMs);
    }

    // Like chrome.storage.onChanged: asynchronous, and it also reaches the tab that wrote.
    #emit(changes) {
        for (const fn of [...this.#listeners]) setTimeout(() => fn(clone(changes), "local"), 0);
    }
}
