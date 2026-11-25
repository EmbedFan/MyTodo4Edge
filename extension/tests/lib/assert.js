// Plain assertions for the test pages (no test library). The same file runs in Edge and in Node.

export class AssertionError extends Error {
    constructor(message) {
        super(message);
        this.name = "AssertionError";
    }
}

const show = (value) => {
    try {
        const text = typeof value === "string" ? JSON.stringify(value) : JSON.stringify(value, (_, v) =>
            v instanceof Set ? { "Set": [...v] } : v instanceof Map ? { "Map": [...v] } : v === undefined ? "undefined" : v);
        return text === undefined ? String(value) : (text.length > 400 ? `${text.slice(0, 400)}...` : text);
    } catch {
        return String(value);
    }
};

function same(a, b) {
    if (Object.is(a, b)) return true;
    if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
    if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
    if (a instanceof Date) return a.getTime() === b.getTime();
    if (a instanceof Set) return a.size === b.size && [...a].every((v) => b.has(v));
    if (a instanceof Map) return a.size === b.size && [...a].every(([k, v]) => b.has(k) && same(v, b.get(k)));
    if (Array.isArray(a) && a.length !== b.length) return false;
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    return keysA.length === keysB.length && keysA.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]));
}

const fail = (message, fallback) => { throw new AssertionError(message ?? fallback); };

function matchesExpected(error, expected) {
    if (expected === undefined) return true;
    if (typeof expected === "function") return error instanceof expected;
    if (expected instanceof RegExp) return expected.test(String(error?.message ?? error));
    return false;
}

export const assert = {
    ok(value, message) { if (!value) fail(message, `Expected a truthy value, got ${show(value)}`); },
    equal(actual, expected, message) { if (!Object.is(actual, expected)) fail(message, `Expected ${show(expected)}, got ${show(actual)}`); },
    notEqual(actual, unexpected, message) { if (Object.is(actual, unexpected)) fail(message, `Expected a value other than ${show(unexpected)}`); },
    deepEqual(actual, expected, message) { if (!same(actual, expected)) fail(message, `Expected ${show(expected)}, got ${show(actual)}`); },
    match(text, pattern, message) { if (typeof text !== "string" || !pattern.test(text)) fail(message, `${show(text)} does not match ${pattern}`); },
    throws(fn, expected, message) {
        try { fn(); } catch (error) {
            if (!matchesExpected(error, expected)) fail(message, `Threw ${show(String(error))}, which does not match the expectation`);
            return;
        }
        fail(message, "Expected the function to throw");
    },
    async rejects(promiseOrFn, expected, message) {
        try { await (typeof promiseOrFn === "function" ? promiseOrFn() : promiseOrFn); } catch (error) {
            if (!matchesExpected(error, expected)) fail(message, `Rejected with ${show(String(error))}, which does not match the expectation`);
            return error;
        }
        return fail(message, "Expected the promise to reject");
    }
};
