// KEY blocks in comments (FEAT-0076). Pure text functions, no storage, no DOM.
//
//   ==KEY:<name>==        opens a block; <name> is the name of an overview group, matched case-sensitively
//   text                  may be empty
//   ==                    closes it; without it the block runs to the end of the comment
//
// Inside an open block every line is text, also one that looks like the start of another block.

const OPEN = /^==KEY:(.*)==$/;
const CLOSE = "==";

// [{ key, text, closed }] in the order of the comment.
export function parseKeyBlocks(comments) {
    const blocks = [];
    let current = null;
    for (const line of String(comments ?? "").split(/\r\n|\r|\n/)) {
        const trimmed = line.trim();
        if (current === null) {
            const key = OPEN.exec(trimmed)?.[1].trim();
            if (key) current = { key, lines: [], closed: false };
        } else if (trimmed === CLOSE) {
            blocks.push({ ...current, closed: true });
            current = null;
        } else current.lines.push(line);
    }
    if (current !== null) blocks.push(current);
    // Empty lines around the text are dropped; the indentation of the first line stays.
    return blocks.map(({ key, lines, closed }) => ({ key, text: lines.join("\n").replace(/^(?:[ \t]*\n)+|\s+$/g, ""), closed }));
}

// The texts of all blocks of one key joined in order, or null when the comment has no block for it.
export function extractKeyText(comments, key) {
    const found = parseKeyBlocks(comments).filter((block) => block.key === key);
    return found.length === 0 ? null : found.map((block) => block.text).filter((text) => text !== "").join("\n");
}

// The comment with a new block for `key` at its end. An unclosed last block is closed first, so it does not swallow the new one.
export function appendKeyBlock(comments, key, placeholder = "") {
    let head = String(comments ?? "");
    const unclosed = parseKeyBlocks(head).some((block) => !block.closed);
    if (head !== "" && !head.endsWith("\n")) head += "\n";
    if (unclosed) head += `${CLOSE}\n`;
    return `${head}==KEY:${key}==\n${placeholder}\n${CLOSE}`;
}
