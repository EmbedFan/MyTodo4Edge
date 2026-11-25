// Contrast helper (core/theme.js) and the token pairs of styles/theme.css.
import { assert, readText, suite, test } from "../lib/harness.js";
import {
    contrastRatio, textColorFor, blendsIntoBackground, formatContrast, describeColor, isHexColor, MIN_TEXT_CONTRAST
} from "../../app/core/theme.js";

suite("Theme");

const near = (a, b, tol = 0.01) => assert.ok(Math.abs(a - b) < tol, `${a} is not near ${b}`);

test("contrast ratio, automatic text color and helpers", () => {
    near(contrastRatio("#000000", "#ffffff"), 21, 0.001);
    near(contrastRatio("#777777", "#ffffff"), 4.48, 0.01);
    assert.equal(contrastRatio("#123456", "#abcdef"), contrastRatio("#abcdef", "#123456"));
    assert.equal(textColorFor("#ffffff"), "#000000");
    assert.equal(textColorFor("#000000"), "#ffffff");
    assert.equal(formatContrast(7.249), "7.2");
    assert.equal(isHexColor("#12ab9F"), true);
    assert.equal(isHexColor("#123"), false);
    assert.equal(isHexColor("red"), false);
    assert.throws(() => contrastRatio("red", "#fff"));
    assert.equal(blendsIntoBackground("#fefefe", "#ffffff"), true);
    assert.equal(blendsIntoBackground("#8fbce6", "#ffffff"), false);
    // The default pastels are light on purpose; they sit just under 1.5:1 on white, so items and cards
    // that use them need a visible border (the warning applies to user-picked colors only).
});

test("AC-34: the automatic text color reaches 4.5:1 on any color", () => {
    let worst = Infinity;
    for (let r = 0; r <= 255; r += 15) for (let g = 0; g <= 255; g += 15) for (let b = 0; b <= 255; b += 15) {
        const hex = "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
        worst = Math.min(worst, describeColor(hex, "#ffffff").ratio);
    }
    assert.ok(worst >= MIN_TEXT_CONTRAST, `worst automatic text contrast ${worst}`);
});

test("AC-53: every text/background pair of the light and dark theme reaches 4.5:1", async () => {
    const css = await readText(new URL("../../app/styles/theme.css", import.meta.url));
    const [lightPart, darkPart] = css.split("@media (prefers-color-scheme: dark)");
    const forcedDark = css.slice(css.indexOf(':root[data-theme="dark"]'));
    const tokens = (block) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})/g)].map((m) => [m[1], m[2]]));
    const light = tokens(lightPart);
    const dark = { ...light, ...tokens(darkPart) };
    // The forced dark theme (Settings -> Appearance) must have exactly the tokens of the system dark theme.
    assert.deepEqual(tokens(forcedDark), tokens(darkPart.slice(0, darkPart.indexOf(':root[data-theme="dark"]'))), "forced dark = system dark");

    const pairs = [["text", "bg-page"], ["text", "bg-surface"], ["text", "bg-raised"], ["text-muted", "bg-page"],
        ["text-muted", "bg-surface"], ["on-accent", "accent"], ["on-warning", "warning-bg"],
        ["accent", "bg-page"], ["accent", "bg-surface"], ["focus", "bg-page"], ["focus", "bg-surface"]];
    for (const p of [0, 1, 2, 3, 4]) pairs.push([`priority-${p}-text`, `priority-${p}-bg`]);
    for (const s of ["new", "opened", "done"]) pairs.push([`state-${s}-text`, `state-${s}-bg`]);
    for (let i = 1; i <= 8; i++) pairs.push(["__auto", `palette-${i}`]);

    for (const [name, theme] of [["light", light], ["dark", dark]]) {
        for (const [fg, bg] of pairs) {
            assert.ok(theme[bg], `${name}: missing token ${bg}`);
            const fgHex = fg === "__auto" ? textColorFor(theme[bg]) : theme[fg];
            assert.ok(fgHex, `${name}: missing token ${fg}`);
            const ratio = contrastRatio(fgHex, theme[bg]);
            assert.ok(ratio >= MIN_TEXT_CONTRAST, `${name}: ${fg} on ${bg} is ${ratio.toFixed(2)}:1`);
        }
        // Borders and the separators are non-text UI: at least 3:1 against the page.
        assert.ok(contrastRatio(theme.border, theme["bg-page"]) >= 3, `${name}: border contrast`);
    }
});
