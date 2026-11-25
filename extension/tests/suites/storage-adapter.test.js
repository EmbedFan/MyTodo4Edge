// The in-memory storage adapter and the "never real data" guard (AC-61). The StorageManager
// tests (feature 1.8) are added to this page and use the same adapter.
import { assert, assertTestAdapter, blockRealStorage, isBrowser, MemoryStorageAdapter, suite, test, TEST_BANNER_TEXT } from "../lib/harness.js";
import { LockTimeoutError, WriteFailedError } from "../lib/memory-adapter.js";

suite("Storage adapter");

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("get, set and remove work on copies", async () => {
    const a = new MemoryStorageAdapter({ todos: { x: { n: 1 } } });
    const read = await a.get("todos");
    read.todos.x.n = 99;                                                  // changing a result must not change the store
    assert.deepEqual(await a.get("todos"), { todos: { x: { n: 1 } } });
    const input = { list: [1, 2] };
    await a.set({ groups: input });
    input.list.push(3);                                                   // changing the input afterwards must not either
    assert.deepEqual((await a.get("groups")).groups, { list: [1, 2] });
    assert.deepEqual(Object.keys(await a.get(null)).sort(), ["groups", "todos"]);
    assert.deepEqual(await a.get(["todos", "missing"]), { todos: { x: { n: 1 } } });
    await a.remove("todos");
    assert.deepEqual(Object.keys(await a.get(null)), ["groups"]);
});

test("a write is all or nothing", async () => {
    const a = new MemoryStorageAdapter({ one: 1 });
    a.failNextWrites(1);
    const error = await assert.rejects(() => a.set({ one: 2, two: 2 }), WriteFailedError);
    assert.equal(error.name, "WriteFailedError");
    assert.deepEqual(a.snapshot(), { one: 1 });                           // nothing changed
    await a.set({ one: 2, two: 2 });                                      // and the failure was used up
    assert.deepEqual(a.snapshot(), { one: 2, two: 2 });
});

test("onChanged fires for every writer, including the one that wrote", async () => {
    const a = new MemoryStorageAdapter({ meta: { revision: 0 } });
    const tabA = [];
    const tabB = [];
    const listenerA = (changes, area) => tabA.push({ changes, area });
    a.onChanged.addListener(listenerA);
    a.onChanged.addListener((changes) => tabB.push(changes));
    await a.set({ meta: { revision: 1 }, todos: {} });
    assert.equal(tabA.length, 0, "the event is asynchronous, like chrome.storage.onChanged");
    await tick();
    assert.equal(tabA.length, 1);
    assert.equal(tabA[0].area, "local");
    assert.deepEqual(tabA[0].changes.meta, { oldValue: { revision: 0 }, newValue: { revision: 1 } });
    assert.deepEqual(tabA[0].changes.todos, { oldValue: undefined, newValue: {} });
    assert.equal(tabB.length, 1);
    await a.remove("todos");
    await tick();
    assert.deepEqual(tabA[1].changes, { todos: { oldValue: {} } });
    a.onChanged.removeListener(listenerA);
    await a.set({ meta: { revision: 2 } });
    await tick();
    assert.equal(tabA.length, 2);
    assert.equal(tabB.length, 3);
});

test("the lock serialises two tabs, first come first served", async () => {
    const a = new MemoryStorageAdapter();
    const order = [];
    const job = (label, ms) => a.withLock("data", async () => { order.push(`${label}-start`); await sleep(ms); order.push(`${label}-end`); return label; });
    const results = await Promise.all([job("a", 30), job("b", 5), job("c", 5)]);
    assert.deepEqual(results, ["a", "b", "c"]);
    assert.deepEqual(order, ["a-start", "a-end", "b-start", "b-end", "c-start", "c-end"]);
    // different names do not block each other
    const parallel = [];
    await Promise.all([
        a.withLock("one", async () => { parallel.push("one-start"); await sleep(20); parallel.push("one-end"); }),
        a.withLock("two", async () => { parallel.push("two-start"); await sleep(5); parallel.push("two-end"); })
    ]);
    assert.deepEqual(parallel, ["one-start", "two-start", "two-end", "one-end"]);
});

test("the lock times out and the queue keeps working", async () => {
    const a = new MemoryStorageAdapter();
    const holder = a.withLock("data", () => sleep(80));
    const error = await assert.rejects(() => a.withLock("data", () => "never", { timeoutMs: 20 }), LockTimeoutError);
    assert.match(error.message, /within 20 ms/);
    await holder;
    assert.equal(await a.withLock("data", () => "free again", { timeoutMs: 20 }), "free again");
    // a failing job releases the lock
    await assert.rejects(() => a.withLock("data", () => { throw new Error("boom"); }), /boom/);
    assert.equal(await a.withLock("data", () => "still free", { timeoutMs: 20 }), "still free");
});

test("simulateDelay slows reads, writes and lock acquisition", async () => {
    const a = new MemoryStorageAdapter();
    a.simulateDelay(30);
    const started = performance.now();
    await a.set({ k: 1 });
    await a.get("k");
    assert.ok(performance.now() - started >= 50, "two calls should take about 60 ms");
    // a slow holder makes a short lock timeout fail
    const holder = a.withLock("data", () => sleep(10));
    await assert.rejects(() => a.withLock("data", () => 1, { timeoutMs: 15 }), LockTimeoutError);
    await holder;
    a.simulateDelay(0);
});

test("AC-61: only a test adapter is accepted", () => {
    assert.equal(assertTestAdapter(new MemoryStorageAdapter()) instanceof MemoryStorageAdapter, true);
    const fakeReal = { isReal: true, get() {}, set() {}, remove() {} };
    assert.throws(() => assertTestAdapter(fakeReal), new RegExp(TEST_BANNER_TEXT));
    assert.throws(() => assertTestAdapter(null), new RegExp(TEST_BANNER_TEXT));
    const disguised = Object.assign(Object.create(MemoryStorageAdapter.prototype), { isReal: true });
    assert.throws(() => assertTestAdapter(disguised), new RegExp(TEST_BANNER_TEXT));
});

if (isBrowser) {
    test("AC-61: the page refuses real storage and shows the TEST MODE label", async () => {
        assert.ok(globalThis.chrome?.storage?.local, "this test must run in an extension page");
        assert.equal(blockRealStorage(), true);
        await assert.rejects(async () => chrome.storage.local.get(null), new RegExp(TEST_BANNER_TEXT));
        await assert.rejects(async () => chrome.storage.local.set({ x: 1 }), new RegExp(TEST_BANNER_TEXT));
        // The label is rendered with the report (run-page.js); here the harness text is checked.
        assert.equal(TEST_BANNER_TEXT, "Test page is not allowed to use real data");
    });
} else {
    test.skip("AC-61: the page refuses real storage and shows the TEST MODE label", "needs an extension page in Edge");
}
