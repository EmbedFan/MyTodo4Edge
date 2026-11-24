// Builds DOM with createElement and textContent. Never creates elements from HTML strings,
// so user text cannot become markup.

// h("button", { type: "button", class: "primary", onclick: fn }, "Save")
// Children may be strings (inserted as text), Nodes, or arrays of them; null and false are skipped.
export function h(tag, attributes = {}, ...children) {
    const element = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes || {})) {
        if (value === null || value === undefined || value === false) continue;
        if (name.startsWith("on") && typeof value === "function") {
            element.addEventListener(name.slice(2).toLowerCase(), value);
        } else if (name === "class") {
            element.className = value;
        } else if (name === "dataset") {
            for (const [key, v] of Object.entries(value)) element.dataset[key] = String(v);
        } else if (name === "text") {
            element.textContent = String(value);
        } else {
            element.setAttribute(name, value === true ? "" : String(value));
        }
    }
    append(element, children);
    return element;
}

export function append(parent, children) {
    for (const child of [children].flat(Infinity)) {
        if (child === null || child === undefined || child === false) continue;
        parent.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return parent;
}

export function clear(element) {
    element.replaceChildren();
    return element;
}

// Saves text as a file with a Blob and an <a download> link (no downloads permission needed).
export function downloadTextFile(filename, text, mime = "application/json") {
    const url = URL.createObjectURL(new Blob([text], { type: mime }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
}
