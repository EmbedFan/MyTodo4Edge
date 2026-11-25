// Application event bus on a native EventTarget. Components talk through it instead of
// calling each other. Only the names in EVENTS are accepted, so a typo fails loudly.
import { EVENTS } from "./constants.js";

const KNOWN = new Set(Object.values(EVENTS));

export function createEventBus() {
    const target = new EventTarget();
    const check = (name) => {
        if (!KNOWN.has(name)) throw new Error(`Unknown event name: ${String(name)}`);
    };
    return {
        emit(name, detail = {}) {
            check(name);
            target.dispatchEvent(new CustomEvent(name, { detail }));
        },
        // Returns a function that removes the listener again.
        on(name, handler) {
            check(name);
            const listener = (event) => handler(event.detail, event);
            target.addEventListener(name, listener);
            return () => target.removeEventListener(name, listener);
        }
    };
}

export const eventBus = createEventBus();
