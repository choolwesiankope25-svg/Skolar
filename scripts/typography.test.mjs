/* ============================================================
   Typography and reading preferences

   Skolar uses one fixed font, Georgia. These tests slice the preference
   block out of index.html and run it with small storage and document
   doubles, so they exercise the real defaults, validation, saving and style
   application - not copies of them.

   They also guard the page identity: no font selector, Georgia on the page,
   control elements that inherit the page font, monospace code, and italic
   used only on short supporting text.
   ============================================================ */

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const css = fs.readFileSync(path.join(root, "style.css"), "utf8");

const START = "/* --- typography preferences: start --- */";
const END = "/* --- typography preferences: end --- */";

const start = html.indexOf(START);
const end = html.indexOf(END);

assert.ok(start > 0, "index.html must contain the typography preferences block");
assert.ok(end > start, "the typography preferences block must be closed");

const source = html.slice(start, end);

const exported = [
    "TYPOGRAPHY_KEY",
    "TYPOGRAPHY_FONT",
    "TYPOGRAPHY_FONT_STACK",
    "DEFAULT_TYPOGRAPHY",
    "TYPOGRAPHY_FONT_SIZES",
    "TYPOGRAPHY_LINE_HEIGHTS",
    "normaliseTypography",
    "loadTypographyPreferences",
    "saveTypographyPreferences",
    "applyTypographyPreferences"
];

const context = new Function(source + "\nreturn {" + exported.join(", ") + "};")();

const pageScript = html.slice(html.indexOf("<script>"), html.lastIndexOf("</script>"));

/* A localStorage-shaped double. */
function fakeStorage(initial) {
    const store = new Map(Object.entries(initial || {}));

    return {
        failure: false,

        getItem(key) {
            return store.has(key) ? store.get(key) : null;
        },

        setItem(key, value) {
            if (this.failure) {
                throw new Error("The device is full");
            }

            store.set(key, String(value));
        },

        raw(key) {
            return store.has(key) ? store.get(key) : null;
        },

        keys() {
            return [...store.keys()];
        }
    };
}

/* A document-shaped double that records the style properties set on it. */
function fakeDocument() {
    const properties = {};

    function style() {
        return {
            setProperty(name, value) {
                properties[name] = value;
            }
        };
    }

    return {
        body: { style: style() },
        documentElement: { style: style() },
        properties: properties
    };
}

const preferences = (overrides) =>
    Object.assign({ fontFamily: "Georgia", fontSize: "16px", lineHeight: "1.5" }, overrides || {});

/* ----------------------------------------------------------
   Defaults and validation
   ---------------------------------------------------------- */

test("a fresh browser gets Georgia, medium text and normal spacing", () => {
    assert.deepEqual(context.loadTypographyPreferences(fakeStorage()), {
        fontFamily: "Georgia",
        fontSize: "16px",
        lineHeight: "1.5"
    });
});

test("the preference key is exactly skolar.typography", () => {
    assert.equal(context.TYPOGRAPHY_KEY, "skolar.typography");
});

test("the fixed font is Georgia with a serif fallback chain", () => {
    assert.equal(context.TYPOGRAPHY_FONT, "Georgia");
    assert.match(context.TYPOGRAPHY_FONT_STACK, /^Georgia/);
    assert.match(context.TYPOGRAPHY_FONT_STACK, /serif$/);
    assert.deepEqual(context.DEFAULT_TYPOGRAPHY, {
        fontFamily: "Georgia",
        fontSize: "16px",
        lineHeight: "1.5"
    });
});

test("an old saved font name is ignored, but its size and spacing are kept", () => {
    const storage = fakeStorage({
        "skolar.typography": JSON.stringify({ fontFamily: "Verdana", fontSize: "20px", lineHeight: "1.85" })
    });

    assert.deepEqual(context.loadTypographyPreferences(storage), {
        fontFamily: "Georgia",
        fontSize: "20px",
        lineHeight: "1.85"
    });
});

test("every earlier font name still loads as Georgia", () => {
    ["Arial", "Georgia", "Verdana", "Times New Roman", "sans-serif", "Papyrus"].forEach(fontFamily => {
        const storage = fakeStorage({
            "skolar.typography": JSON.stringify({ fontFamily: fontFamily, fontSize: "14px", lineHeight: "1.15" })
        });

        assert.deepEqual(context.loadTypographyPreferences(storage), {
            fontFamily: "Georgia",
            fontSize: "14px",
            lineHeight: "1.15"
        }, "stored font " + fontFamily + " must not override Georgia");
    });
});

test("invalid size and spacing fall back to the defaults one field at a time", () => {
    const storage = fakeStorage({
        "skolar.typography": JSON.stringify({ fontFamily: "Comic Sans", fontSize: "90px", lineHeight: "1.85" })
    });

    assert.deepEqual(context.loadTypographyPreferences(storage), {
        fontFamily: "Georgia",
        fontSize: "16px",
        lineHeight: "1.85"
    });
});

test("malformed stored JSON falls back to the defaults instead of throwing", () => {
    const storage = fakeStorage({ "skolar.typography": "{not json" });

    assert.deepEqual(context.loadTypographyPreferences(storage), preferences());
});

test("a stored value that is not an object falls back to the defaults", () => {
    const storage = fakeStorage({ "skolar.typography": JSON.stringify("Georgia") });

    assert.deepEqual(context.loadTypographyPreferences(storage), preferences());
});

/* ----------------------------------------------------------
   Saving and applying
   ---------------------------------------------------------- */

test("saving writes the fixed font with the chosen size and spacing", () => {
    const storage = fakeStorage();

    assert.equal(context.saveTypographyPreferences({ fontFamily: "Verdana", fontSize: "14px", lineHeight: "1.15" }, storage), true);
    assert.deepEqual(storage.keys(), ["skolar.typography"]);
    assert.deepEqual(JSON.parse(storage.raw("skolar.typography")), {
        fontFamily: "Georgia",
        fontSize: "14px",
        lineHeight: "1.15"
    });
});

test("the saved object keeps the fontFamily, fontSize and lineHeight keys", () => {
    const storage = fakeStorage();

    context.saveTypographyPreferences({ fontSize: "20px", lineHeight: "1.85" }, storage);

    assert.deepEqual(Object.keys(JSON.parse(storage.raw("skolar.typography"))).sort(), [
        "fontFamily",
        "fontSize",
        "lineHeight"
    ]);
});

test("saving an invalid choice stores its safe defaults, never the invalid value", () => {
    const storage = fakeStorage();

    context.saveTypographyPreferences({ fontFamily: "Papyrus", fontSize: "99px", lineHeight: "x" }, storage);

    assert.deepEqual(JSON.parse(storage.raw("skolar.typography")), preferences());
});

test("a storage failure is reported and leaves the old choice untouched", () => {
    const storage = fakeStorage({
        "skolar.typography": JSON.stringify({ fontFamily: "Georgia", fontSize: "16px", lineHeight: "1.5" })
    });

    storage.failure = true;

    assert.equal(context.saveTypographyPreferences({ fontSize: "20px", lineHeight: "1.85" }, storage), false);
    assert.deepEqual(JSON.parse(storage.raw("skolar.typography")), {
        fontFamily: "Georgia",
        fontSize: "16px",
        lineHeight: "1.5"
    });
});

test("applying a choice sets Georgia, the size and the line height on the page", () => {
    const doc = fakeDocument();

    context.applyTypographyPreferences({ fontFamily: "Verdana", fontSize: "20px", lineHeight: "1.85" }, doc);

    assert.equal(doc.properties["--font-family"], context.TYPOGRAPHY_FONT_STACK);
    assert.match(doc.properties["--font-family"], /Georgia/);
    assert.match(doc.properties["--font-family"], /serif/);
    assert.doesNotMatch(doc.properties["--font-family"], /Arial|Verdana/);
    assert.equal(doc.properties["--font-size"], "20px");
    assert.equal(doc.properties["--line-height"], "1.85");
});

test("the text size scales the page so components with fixed sizes follow too", () => {
    const small = fakeDocument();
    const normal = fakeDocument();
    const large = fakeDocument();

    context.applyTypographyPreferences({ fontSize: "14px" }, small);
    context.applyTypographyPreferences({ fontSize: "16px" }, normal);
    context.applyTypographyPreferences({ fontSize: "20px" }, large);

    assert.equal(small.properties.zoom, "0.875");
    assert.equal(normal.properties.zoom, "1");
    assert.equal(large.properties.zoom, "1.25");
});

test("applying an invalid choice applies Georgia and the safe defaults", () => {
    const doc = fakeDocument();

    context.applyTypographyPreferences({ fontFamily: "Papyrus", fontSize: "99px", lineHeight: "x" }, doc);

    assert.equal(doc.properties["--font-family"], context.TYPOGRAPHY_FONT_STACK);
    assert.equal(doc.properties["--font-size"], "16px");
    assert.equal(doc.properties["--line-height"], "1.5");
});

test("restoring the defaults overwrites a saved choice", () => {
    const storage = fakeStorage();

    context.saveTypographyPreferences({ fontSize: "20px", lineHeight: "1.85" }, storage);
    context.saveTypographyPreferences(context.DEFAULT_TYPOGRAPHY, storage);

    assert.deepEqual(context.loadTypographyPreferences(storage), preferences());
    assert.deepEqual(JSON.parse(storage.raw("skolar.typography")), preferences());
});

/* ----------------------------------------------------------
   Settings screen wiring
   ---------------------------------------------------------- */

function settingsScreen() {
    const settingsStart = pageScript.indexOf("function openTypographySettings(");
    const settingsEnd = pageScript.indexOf("/* Apply the saved choice", settingsStart);

    assert.ok(settingsStart > 0 && settingsEnd > settingsStart, "openTypographySettings must exist");

    return pageScript.slice(settingsStart, settingsEnd);
}

test("the Study hub offers Typography and names a function the page defines", () => {
    const hubStart = pageScript.indexOf("function openStudy()");
    const hubEnd = pageScript.indexOf("const COURSES_KEY", hubStart);
    const hub = pageScript.slice(hubStart, hubEnd);

    assert.match(hub, /onclick="openTypographySettings\(\)"/);
    assert.match(hub, /study-option-title">Typography/);
    assert.match(pageScript, /^ {8}function openTypographySettings\(/m);
});

test("the Typography tile opens the saved choice instead of resetting it", () => {
    const hubStart = pageScript.indexOf("function openStudy()");
    const hubEnd = pageScript.indexOf("const COURSES_KEY", hubStart);
    const hub = pageScript.slice(hubStart, hubEnd);

    assert.ok(!hub.includes("applyDefaultTypography"), "the tile must not call a reset handler");
    assert.match(hub, /onclick="openTypographySettings\(\)"/);
    assert.match(settingsScreen(), /loadTypographyPreferences\(\)/, "the screen must start from the saved choice");
});

test("the settings screen has no font selector but keeps size and spacing", () => {
    const settings = settingsScreen();

    assert.doesNotMatch(settings, /typography-font-family/);
    assert.doesNotMatch(settings, /TYPOGRAPHY_FONT_FAMILIES/);
    assert.match(settings, /typography-font-size/);
    assert.match(settings, /typography-line-height/);
});

test("the saved choice is applied when the page loads", () => {
    assert.match(pageScript, /applyTypographyPreferences\(loadTypographyPreferences\(\)\);/);
});

/* ----------------------------------------------------------
   Page identity (CSS)
   ---------------------------------------------------------- */

test("the page font is Georgia and controls inherit the page font", () => {
    assert.match(css, /body\s*\{[^}]*font-family:\s*var\(--font-family,\s*Georgia/);

    const controls = css.match(/(^|\n)button,\s*input,\s*select,\s*textarea\s*\{[^}]*\}/);
    assert.ok(controls, "buttons and form controls must inherit the page font");
    assert.match(controls[0], /font-family:\s*inherit/);
    assert.doesNotMatch(controls[0], /(^|\n)\s*font:/, "the shorthand would also change control sizes");
});

test("code keeps its monospace font", () => {
    assert.match(css, /\.message code[\s\S]*?font-family:\s*ui-monospace/);
    assert.match(css, /\.message \.chat-code-block[\s\S]*?font-family:\s*ui-monospace/);
});

test("italic accents hit short supporting text only", () => {
    const italicBlock = css.slice(css.indexOf("/* Short supporting lines"));
    const selectorList = italicBlock.slice(0, italicBlock.indexOf("font-style: italic"));

    [".feature-description", ".study-option-desc", ".planner-hint", ".detail-row.notes .detail-value"].forEach(selector => {
        assert.ok(selectorList.includes(selector), selector + " should read as italic");
    });

    /* The bubble itself and the journal title stay upright: only the words of
       the reading text lean. */
    assert.doesNotMatch(css.match(/\.message\s*\{[^}]*\}/)[0], /font-style:\s*italic/);
    assert.doesNotMatch(css.match(/\.journal-entry-title\s*\{[^}]*\}/)[0], /font-style:\s*italic/);
});

test("chat conversation text and journal entry text are italic", () => {
    const chat = css.match(/\.message \.chat-paragraph,\s*\.message \.chat-list-item\s*\{[^}]*\}/);
    assert.ok(chat, "chat paragraphs and list items must lean");
    assert.match(chat[0], /font-style:\s*italic/);

    const journal = css.match(/\.journal-entry-body\s*\{[^}]*font-style:\s*italic[^}]*\}/);
    assert.ok(journal, "journal entry body must lean");
});

test("chat and journal controls stay upright", () => {
    [".chat-input-area button", ".chat-input-area input", ".journal-entry-title", ".journal-entry-meta,\n.journal-entry-delete", ".journal-entry-edit", ".journal-entry-actions"].forEach(selector => {
        const pattern = new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*\\{[^}]*\\}");
        const rule = css.match(pattern);

        if (rule) {
            assert.doesNotMatch(rule[0], /font-style:\s*italic/, selector + " must stay upright");
        }
    });
});

test("inline code and code blocks in a message stay upright and monospace", () => {
    const rule = css.match(/\.message code,\s*\.message \.chat-code-block,\s*\.message \.chat-code-block code\s*\{[^}]*\}/);

    assert.ok(rule, "message code must have its own rule");
    assert.match(rule[0], /font-family:\s*ui-monospace/);
    assert.match(rule[0], /font-style:\s*normal/);
});

test("the welcome heading is the only italic heading", () => {
    assert.match(css, /\.welcome h2\s*\{[^}]*font-style:\s*italic/);

    const headings = css.match(/(^|\n)h[1-6][^{]*\{[^}]*\}/g) || [];
    headings.forEach(rule => {
        assert.doesNotMatch(rule, /font-style:\s*italic/, "headings stay upright");
    });
});
