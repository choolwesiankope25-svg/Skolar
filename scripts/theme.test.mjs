/* ============================================================
   Themes and personalisation

   The theme block is sliced out of index.html and run with small storage,
   document and media doubles, so these tests exercise the real preference
   code. A second group runs the head bootstrap with the same kind of doubles,
   which checks that the right theme is set before the page renders.

   The last group guards the colour system itself: every token has a light and
   a dark value, and no component keeps a raw colour.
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
const backupSource = fs.readFileSync(path.join(root, "backup.js"), "utf8");

/* ----------------------------------------------------------
   The preference block
   ---------------------------------------------------------- */

const START = "/* --- theme preferences: start --- */";
const END = "/* --- theme preferences: end --- */";

const start = html.indexOf(START);
const end = html.indexOf(END);

assert.ok(start > 0, "index.html must contain the theme preferences block");
assert.ok(end > start, "the theme preferences block must be closed");

const source = html.slice(start, end);

const exported = [
    "THEME_KEY",
    "THEME_CHOICES",
    "DEFAULT_THEME",
    "normaliseTheme",
    "loadThemePreference",
    "saveThemePreference",
    "resolveTheme",
    "applyTheme"
];

const context = new Function(source + "\nreturn {" + exported.join(", ") + "};")();

const pageScript = html.slice(html.indexOf("<script>"), html.lastIndexOf("</script>"));

function fakeStorage(initial) {
    const store = new Map(Object.entries(initial || {}));

    return {
        failure: false,

        getItem(key) {
            if (this.failure) {
                throw new Error("Storage is blocked");
            }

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

function fakeDocument() {
    const attributes = {};

    return {
        documentElement: {
            attributes: attributes,
            setAttribute(name, value) {
                attributes[name] = value;
            }
        }
    };
}

const media = (matches) => ({ matches: matches });

/* ----------------------------------------------------------
   Defaults, saving and validation
   ---------------------------------------------------------- */

test("the theme key is exactly skolar.theme", () => {
    assert.equal(context.THEME_KEY, "skolar.theme");
});

test("a fresh browser follows the device setting", () => {
    assert.equal(context.DEFAULT_THEME, "system");
    assert.equal(context.loadThemePreference(fakeStorage()), "system");
});

test("light, dark and system are the only choices", () => {
    assert.deepEqual(context.THEME_CHOICES, ["light", "dark", "system"]);

    ["light", "dark", "system"].forEach(value => {
        const storage = fakeStorage({ "skolar.theme": value });

        assert.equal(context.loadThemePreference(storage), value);
    });
});

test("a missing or invalid stored value falls back to system", () => {
    [null, "", "banana", "DARK", "dim"].forEach(value => {
        const storage = fakeStorage(value === null ? {} : { "skolar.theme": value });

        assert.equal(context.loadThemePreference(storage), "system", "stored " + String(value));
    });
});

test("saving writes the choice under skolar.theme only", () => {
    const storage = fakeStorage();

    assert.equal(context.saveThemePreference("dark", storage), true);
    assert.deepEqual(storage.keys(), ["skolar.theme"]);
    assert.equal(storage.raw("skolar.theme"), "dark");

    assert.equal(context.saveThemePreference("nonsense", storage), true);
    assert.equal(storage.raw("skolar.theme"), "system", "an invalid choice saves system");
});

test("a storage failure is reported and leaves the old choice untouched", () => {
    const storage = fakeStorage({ "skolar.theme": "dark" });

    storage.failure = true;

    assert.equal(context.saveThemePreference("light", storage), false);
    assert.equal(storage.raw("skolar.theme"), "dark");
    assert.equal(context.loadThemePreference(storage), "system", "an unreadable store means system");
});

/* ----------------------------------------------------------
   Resolving and applying
   ---------------------------------------------------------- */

test("system follows the device, explicit choices override it", () => {
    assert.equal(context.resolveTheme("system", media(true)), "dark");
    assert.equal(context.resolveTheme("system", media(false)), "light");

    assert.equal(context.resolveTheme("light", media(true)), "light");
    assert.equal(context.resolveTheme("dark", media(false)), "dark");

    assert.equal(context.resolveTheme("nonsense", media(true)), "dark", "invalid means system");
    assert.equal(context.resolveTheme("nonsense", media(false)), "light");
    assert.equal(context.resolveTheme("system", null), "light", "no media support means light");
});

test("applying a theme sets data-theme on the page root", () => {
    ["light", "dark"].forEach(value => {
        const doc = fakeDocument();

        assert.equal(context.applyTheme(value, doc, media(false)), value);
        assert.equal(doc.documentElement.attributes["data-theme"], value);
    });
});

test("applying system uses the device preference", () => {
    const darkDoc = fakeDocument();
    const lightDoc = fakeDocument();

    context.applyTheme("system", darkDoc, media(true));
    context.applyTheme("system", lightDoc, media(false));

    assert.equal(darkDoc.documentElement.attributes["data-theme"], "dark");
    assert.equal(lightDoc.documentElement.attributes["data-theme"], "light");
});

/* ----------------------------------------------------------
   Early application (the head bootstrap)
   ---------------------------------------------------------- */

const BOOT_START = "/* --- theme bootstrap: start --- */";
const BOOT_END = "/* --- theme bootstrap: end --- */";

const bootStart = html.indexOf(BOOT_START);
const bootEnd = html.indexOf(BOOT_END);

assert.ok(bootStart > 0, "index.html must contain the theme bootstrap");
assert.ok(bootEnd > bootStart, "the theme bootstrap must be closed");

const bootstrap = new Function(
    "localStorage",
    "window",
    "document",
    html.slice(bootStart, bootEnd)
);

function runBootstrap(stored, matches) {
    const storage = {
        getItem() {
            return stored;
        }
    };
    const doc = fakeDocument();

    bootstrap(storage, { matchMedia: () => media(matches) }, doc);

    return doc.documentElement.attributes["data-theme"];
}

test("the bootstrap runs before the stylesheet loads", () => {
    const script = html.indexOf("<script>");
    const stylesheet = html.indexOf('rel="stylesheet"');
    const themeTag = html.indexOf('data-theme');

    assert.ok(script > 0 && stylesheet > 0);
    assert.ok(script < stylesheet, "the theme script must come before the stylesheet");
});

test("the bootstrap applies a saved theme before the first paint", () => {
    assert.equal(runBootstrap("dark", false), "dark");
    assert.equal(runBootstrap("light", true), "light");
});

test("the bootstrap follows the device and ignores junk", () => {
    assert.equal(runBootstrap(null, true), "dark");
    assert.equal(runBootstrap(null, false), "light");
    assert.equal(runBootstrap("system", true), "dark");
    assert.equal(runBootstrap("banana", false), "light");
});

test("the bootstrap survives a blocked store", () => {
    const doc = fakeDocument();

    bootstrap({
        getItem() {
            throw new Error("Storage is blocked");
        }
    }, { matchMedia: () => media(true) }, doc);

    assert.equal(doc.documentElement.attributes["data-theme"], "light");
});

test("the bootstrap and the preference block use the same key and values", () => {
    assert.equal(context.THEME_KEY, "skolar.theme");
    assert.match(html.slice(bootStart, bootEnd), /localStorage\.getItem\("skolar\.theme"\)/);
    assert.match(html.slice(bootStart, bootEnd), /prefers-color-scheme: dark/);
});

/* ----------------------------------------------------------
   The Appearance screen and the Study hub
   ---------------------------------------------------------- */

function appearanceScreen() {
    const screenStart = pageScript.indexOf("function openAppearanceSettings(");
    const screenEnd = pageScript.indexOf("/* --- theme preferences: end --- */", screenStart);

    assert.ok(screenStart > 0, "openAppearanceSettings must exist");

    return pageScript.slice(screenStart, screenEnd);
}

test("the Study hub offers Appearance next to Typography", () => {
    const hubStart = pageScript.indexOf("function openStudy()");
    const hubEnd = pageScript.indexOf("const COURSES_KEY", hubStart);
    const hub = pageScript.slice(hubStart, hubEnd);

    assert.match(hub, /onclick="openAppearanceSettings\(\)"/);
    assert.match(hub, /study-option-title">Appearance/);
    assert.match(hub, /onclick="openTypographySettings\(\)"/);
    assert.match(pageScript, /^ {8}function openAppearanceSettings\(/m);
});

test("the Appearance screen offers Light, Dark and System default", () => {
    const screen = appearanceScreen();

    assert.match(screen, /THEME_CHOICES\.forEach/);
    assert.match(pageScript, /const THEME_CHOICES = \["light", "dark", "system"\];/);
    assert.match(pageScript, /return "System default";/);
    assert.match(screen, /loadThemePreference\(\)/, "it must start from the saved choice");
    assert.match(screen, /saveThemeSettings/, "it must be able to save");
    assert.match(pageScript, /saveThemePreference\(choice\)/);
});

test("the Appearance screen has no font or spacing controls", () => {
    const screen = appearanceScreen();

    assert.doesNotMatch(screen, /typography-font/);
    assert.doesNotMatch(screen, /typography-line-height/);
});

test("the theme is a device preference, not backed-up data", () => {
    assert.doesNotMatch(backupSource, /skolar\.theme/);
});

/* ----------------------------------------------------------
   The colour token system
   ---------------------------------------------------------- */

const TOKEN_START = "/* --- theme tokens: start --- */";
const TOKEN_END = "/* --- theme tokens: end --- */";

const tokenStart = css.indexOf(TOKEN_START);
const tokenEnd = css.indexOf(TOKEN_END);

assert.equal(tokenStart, 0, "the token block opens style.css");
assert.ok(tokenEnd > tokenStart, "the token block must be closed");

const tokenBlock = css.slice(tokenStart, tokenEnd);
const body = css.slice(tokenEnd);

function tokenNames(block) {
    return new Set([...block.matchAll(/(--sk-[a-z-]+)\s*:/g)].map(match => match[1]));
}

const lightBlock = tokenBlock.slice(0, tokenBlock.indexOf(":root[data-theme=\"dark\"]"));
const darkBlock = tokenBlock.slice(tokenBlock.indexOf(":root[data-theme=\"dark\"]"));

test("the page background, text and controls come from tokens", () => {
    assert.match(css, /body\s*\{[^}]*background:\s*var\(--sk-canvas\)/);
    assert.match(css, /body\s*\{[^}]*color:\s*var\(--sk-ink\)/);
    assert.match(css, /button,\s*input,\s*select,\s*textarea\s*\{[^}]*font-family:\s*inherit/);
});

test("every token has a light value and a dark value", () => {
    const light = tokenNames(lightBlock);
    const dark = tokenNames(darkBlock);

    assert.ok(light.size >= 20, "the light palette must define the full set");

    [...light].forEach(name => {
        assert.ok(dark.has(name), name + " is missing from the dark theme");
    });

    [...dark].forEach(name => {
        assert.ok(light.has(name), name + " is missing from the light theme");
    });
});

test("no component keeps a raw colour outside the token block", () => {
    assert.doesNotMatch(body, /#[0-9a-fA-F]{3,8}/);
    assert.doesNotMatch(body, /rgba?\(/);
    assert.doesNotMatch(body, /:\s*white\b/);
});

test("status, surfaces and controls are all token-driven", () => {
    const checks = [
        /\.message\.bot\s*\{[^}]*background:\s*var\(--sk-surface\)/,
        /\.message\.user\s*\{[^}]*background:\s*var\(--sk-inverse\)/,
        /\.message code\s*\{[^}]*background:\s*var\(--sk-surface-sunken\)/,
        /\.journal-entry-card\s*\{[^}]*background:\s*var\(--sk-surface\)/,
        /\.progress-fill\s*\{[^}]*background:\s*var\(--sk-accent\)/,
        /\.session-status\.completed\s*\{[^}]*background:\s*var\(--sk-accent-strong\)/,
        /\.task-status\.done\s*\{[^}]*background:\s*var\(--sk-accent-strong\)/,
        /\.add-course-button\s*\{[^}]*color:\s*var\(--sk-on-inverse\)/,
        /\.task-priority\.high\s*\{[^}]*color:\s*var\(--sk-danger\)/,
        /\.task-status\.in-progress\s*\{[^}]*color:\s*var\(--sk-warning\)/,
        /\.notification-badge\s*\{[^}]*background:\s*var\(--sk-danger\)/,
        /\.form-error\s*\{[^}]*color:\s*var\(--sk-danger\)/,
        /\.form-success\s*\{[^}]*color:\s*var\(--sk-success\)/,
        /\.topic-status-select\.needs-revision\s*\{[^}]*color:\s*var\(--sk-danger\)/
    ];

    checks.forEach(pattern => {
        assert.match(css, pattern);
    });
});

test("danger, warning and success stay separate in both themes", () => {
    function values(block, name) {
        const match = block.match(new RegExp(name + ":\\s*([^;]+);"));

        return match ? match[1].trim().toLowerCase() : null;
    }

    ["--sk-danger", "--sk-warning", "--sk-success"].forEach(name => {
        const light = values(lightBlock, name);
        const dark = values(darkBlock, name);

        assert.ok(light, name + " needs a light value");
        assert.ok(dark, name + " needs a dark value");
        assert.notEqual(light, values(lightBlock, "--sk-ink"));
        assert.notEqual(dark, values(darkBlock, "--sk-ink"));
    });

    assert.notEqual(values(lightBlock, "--sk-danger"), values(lightBlock, "--sk-warning"));
    assert.notEqual(values(darkBlock, "--sk-danger"), values(darkBlock, "--sk-warning"));
});

test("the dark theme is a warm charcoal, not pure black", () => {
    const canvas = darkBlock.match(/--sk-canvas:\s*([^;]+);/)[1].trim();

    assert.notEqual(canvas.toLowerCase(), "#000000");
    assert.notEqual(canvas.toLowerCase(), "#000");
    assert.match(canvas, /^#[0-9A-Fa-f]{6}$/);
});
