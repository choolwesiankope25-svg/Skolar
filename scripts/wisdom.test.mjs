/* ============================================================
   Wisdom — content, selection, favourites, page and backup

   The module tests run the real wisdom.js. The page tests slice the marked
   Wisdom block out of index.html and run it against a small DOM double, so
   the screen's own code (daily card, filters, save toggles, empty states)
   is exercised, not just its text.

   The last group checks the stylesheet rules that keep the feature inside
   Skolar's typography and colour identity.
   ============================================================ */

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const Wisdom = require("../wisdom.js");
const SkolarBackup = require("../backup.js");

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const css = fs.readFileSync(path.join(root, "style.css"), "utf8");

/* ----------------------------------------------------------
   Content
   ---------------------------------------------------------- */

test("the collection holds 30 reflections, 10 in each stream", () => {
    assert.equal(Wisdom.entries().length, 30);

    Wisdom.streams().forEach(stream => {
        assert.equal(
            Wisdom.entriesByStream(stream.id).length,
            10,
            stream.label + " must hold ten reflections"
        );
    });
});

test("every reflection has an id, text, author, source, stream, themes, licence and context", () => {
    Wisdom.entries().forEach(entry => {
        ["id", "text", "author", "source", "stream", "licence", "context"].forEach(field => {
            assert.equal(typeof entry[field], "string", entry.id + " needs a text " + field);
            assert.ok(entry[field].trim().length > 0, entry.id + " has an empty " + field);
        });

        assert.ok(Array.isArray(entry.themes) && entry.themes.length > 0, entry.id + " needs themes");

        assert.ok(
            Wisdom.streams().some(stream => stream.id === entry.stream),
            entry.id + " uses an unknown stream"
        );

        entry.themes.forEach(theme => {
            assert.ok(
                Wisdom.themes().some(item => item.id === theme),
                entry.id + " uses an unknown theme: " + theme
            );
        });
    });
});

test("every reflection carries a licence or public-domain note", () => {
    Wisdom.entries().forEach(entry => {
        assert.match(entry.licence, /public domain|crown copyright/i, entry.id);
    });
});

test("every published translation is credited, never claimed as ours", () => {
    Wisdom.entries().forEach(entry => {
        if (/trans\./.test(entry.source)) {
            assert.match(entry.licence, /translation/i, entry.id + " must credit its translation");
        }

        if (/our own translation/.test(entry.licence)) {
            assert.doesNotMatch(entry.source, /trans\./, entry.id + " credits another translator");
        }
    });

    const aristotle = Wisdom.entryById("aristotle-practice-of-virtue");

    assert.match(aristotle.licence, /W\. D\. Ross/);
    assert.doesNotMatch(aristotle.licence, /our own translation/);
});

test("the scripture entries name the King James Version and carry the Crown acknowledgement", () => {
    const scripture = Wisdom.entriesByStream("scripture");

    assert.equal(scripture.length, 10);

    scripture.forEach(entry => {
        assert.match(entry.source, /KJV/, entry.id + " must name its translation");
        assert.match(entry.licence, /Crown/, entry.id + " needs the Crown notice");
        assert.match(entry.licence, /Cambridge University Press/, entry.id + " needs the patentee credit");
    });
});

test("the King James note states its rights by jurisdiction, not as blanket public domain", () => {
    const scripture = Wisdom.entriesByStream("scripture");

    scripture.forEach(entry => {
        assert.match(entry.licence, /Rights differ by jurisdiction/, entry.id);
        assert.match(entry.licence, /public domain in the United States/, entry.id);
        assert.match(entry.licence, /United Kingdom/, entry.id);
        assert.doesNotMatch(entry.licence, /^Public domain/, entry.id + " must not claim free use everywhere");
        assert.doesNotMatch(entry.licence, /^King James Version \(1611; 1769 text\)\. Public domain/, entry.id);
    });
});

test("the KJV acknowledgement is exposed for display and stays with those entries", () => {
    assert.match(
        Wisdom.KJV_ACKNOWLEDGEMENT,
        /^Scripture quotations from The Authorized \(King James\) Version\. /
    );
    assert.match(
        Wisdom.KJV_ACKNOWLEDGEMENT,
        /Rights in the Authorized Version in the United Kingdom are vested in the Crown\. /
    );
    assert.match(
        Wisdom.KJV_ACKNOWLEDGEMENT,
        /Reproduced by permission of the Crown's patentee, Cambridge University Press\.$/
    );

    Wisdom.entries().forEach(entry => {
        if (entry.stream === "scripture") {
            assert.equal(Wisdom.licenceNotice(entry), Wisdom.KJV_ACKNOWLEDGEMENT, entry.id);
        } else {
            assert.equal(Wisdom.licenceNotice(entry), "", entry.id + " needs no notice");
        }
    });

    assert.equal(Wisdom.licenceNotice(null), "");
});

test("the corrected sources point at the verified passage", () => {
    assert.match(Wisdom.entryById("socrates-examined-life").source, /38a5–6/);
    assert.match(Wisdom.entryById("seneca-time-is-ours").source, /section 3/);
    assert.match(Wisdom.entryById("ptahhotep-counsel-with-the-unlearned").source, /maxim 1/);
    assert.match(Wisdom.entryById("ptahhotep-counsel-with-the-unlearned").source, /Gunn \(1906\)/);
    assert.equal(Wisdom.entryById("boethius-nothing-is-miserable"), null);
    assert.match(Wisdom.entryById("eliot-less-difficult").source, /chapter 72/);
    assert.match(Wisdom.entryById("booker-t-washington-obstacles").source, /chapter II/);
    assert.match(Wisdom.entryById("whitman-contain-multitudes").source, /1881/);
    assert.doesNotMatch(Wisdom.entryById("whitman-contain-multitudes").source, /1855/);
    assert.match(Wisdom.entryById("roosevelt-in-the-arena").licence, /1910/);
});

test("the corrected wording matches the source text", () => {
    const expectations = {
        "epictetus-opinions": "not by things, but by the opinions",
        "marcus-aurelius-colour-of-thoughts": "The soul is dyed by its thoughts.",
        "seneca-time-is-ours": "All things are another's; time alone is ours.",
        "laozi-knowing-yourself": "clear sight",
        "montaigne-room-of-our-own": "back shop",
        "thoreau-live-deliberately": "discover that I had not lived",
        "lincoln-think-anew": "piled high with difficulty",
        "booker-t-washington-obstacles": "I have learned that success"
    };

    Object.keys(expectations).forEach(id => {
        assert.ok(
            Wisdom.entryById(id).text.includes(expectations[id]),
            id + " must read: " + expectations[id]
        );
    });

    assert.doesNotMatch(Wisdom.entryById("montaigne-room-of-our-own").text, /in our soul/);
});

test("the collection carries an African, an Egyptian, an Indian and a grief voice", () => {
    assert.equal(Wisdom.entryById("augustine-restless-heart").stream, "philosophy");
    assert.equal(Wisdom.entryById("ptahhotep-counsel-with-the-unlearned").stream, "philosophy");
    assert.equal(Wisdom.entryById("gita-action-not-fruit").stream, "philosophy");
    assert.equal(Wisdom.entryById("tennyson-love-and-loss").stream, "writers");
    assert.equal(Wisdom.entriesByStream("philosophy").length, 10);
    assert.equal(Wisdom.entriesByStream("writers").length, 10);

    const ptahhotep = Wisdom.entryById("ptahhotep-counsel-with-the-unlearned");

    assert.equal(ptahhotep.author, "Ptahhotep");
    assert.match(ptahhotep.text, /^Be not proud because thou art learned; but discourse with the ignorant man, as with the sage\./);
    assert.match(ptahhotep.text, /no limit can be set to skill/);
    assert.match(ptahhotep.licence, /public domain/i);
    assert.match(ptahhotep.licence, /Gunn/);
    assert.doesNotMatch(ptahhotep.licence, /our own translation/, "a published translation is not ours");
});

test("the Ptahhotep passage is labelled an excerpt and states rights by jurisdiction", () => {
    const ptahhotep = Wisdom.entryById("ptahhotep-counsel-with-the-unlearned");

    assert.match(ptahhotep.source, /maxim 1/);
    assert.match(ptahhotep.source, /excerpt/i, "the shortened maxim must say that it is an excerpt");
    assert.match(ptahhotep.licence, /^Ancient Egyptian source text\. /);
    assert.match(ptahhotep.licence, /Gunn's 1906 English translation is public domain in the United States\./);
    assert.match(ptahhotep.licence, /Copyright status may differ by jurisdiction; check local law before reuse\.$/);
    assert.doesNotMatch(ptahhotep.licence, /^Public domain/, "must not claim free use everywhere");
});

test("no context blames a reader for pain or promises a certain outcome", () => {
    const banned = [
        /nothing lasts forever, including the hard season/i,
        /is the first line of that warning/i,
        /harvest is late, not absent/i
    ];

    Wisdom.entries().forEach(entry => {
        banned.forEach(pattern => {
            assert.doesNotMatch(entry.context, pattern, entry.id);
        });
    });
});

test("ids are unique and no reflection text is repeated", () => {
    const ids = Wisdom.entries().map(entry => entry.id);
    const texts = Wisdom.entries().map(entry => entry.text);

    assert.equal(new Set(ids).size, ids.length);
    assert.equal(new Set(texts).size, texts.length);
});

test("readers get copies, so a caller cannot change the content", () => {
    const first = Wisdom.entries()[0];
    first.text = "changed";
    first.themes.push("nonsense");

    assert.notEqual(Wisdom.entries()[0].text, "changed");
    assert.equal(Wisdom.entries()[0].themes.indexOf("nonsense"), -1);
});

test("lookups and filters answer from the same collection", () => {
    const entry = Wisdom.entryById("socrates-examined-life");

    assert.ok(entry);
    assert.equal(entry.author, "Socrates");
    assert.equal(Wisdom.entryById("not-a-real-id"), null);

    const scripture = Wisdom.entriesByStream("scripture");
    assert.ok(scripture.every(item => item.stream === "scripture"));

    const courage = Wisdom.entriesByTheme("courage");
    assert.ok(courage.length > 0);
    assert.ok(courage.every(item => item.themes.indexOf("courage") !== -1));

    assert.equal(Wisdom.streamLabel("writers"), "Writers and leaders");
    assert.equal(Wisdom.themeLabel("faith"), "Faith");
    assert.equal(Wisdom.streamLabel("unknown"), "");
});

/* ----------------------------------------------------------
   Daily, next and random selection
   ---------------------------------------------------------- */

test("the daily reflection is stable across a whole day and every reload", () => {
    const morning = Wisdom.dailyEntry("2026-12-12");
    const evening = Wisdom.dailyEntry(new Date("2026-12-12T21:45:00.000Z"));

    assert.equal(morning.id, evening.id);
    assert.equal(Wisdom.dayKey("2026-12-12"), "2026-12-12");
});

test("the daily reflection changes on the next day", () => {
    const today = Wisdom.dailyEntry("2026-12-12");
    const tomorrow = Wisdom.dailyEntry("2026-12-13");

    assert.notEqual(today.id, tomorrow.id);
});

test("every reflection appears as the daily choice across a full cycle", () => {
    const seen = new Set();

    for (let day = 1; day <= 30; day++) {
        const date = new Date(Date.UTC(2027, 0, day));
        seen.add(Wisdom.dailyEntry(date).id);
    }

    assert.equal(seen.size, 30, "the daily rotation must reach every reflection");
});

test("an unusable date falls back to the first reflection instead of throwing", () => {
    assert.equal(Wisdom.dayNumber("not a date"), null);
    assert.equal(Wisdom.dailyEntry("not a date").id, Wisdom.entries()[0].id);
});

test("next reflection moves forward and wraps around", () => {
    const first = Wisdom.entries()[0];
    const second = Wisdom.entries()[1];
    const last = Wisdom.entries()[Wisdom.entries().length - 1];

    assert.equal(Wisdom.nextEntry(first.id).id, second.id);
    assert.equal(Wisdom.nextEntry(last.id).id, first.id);
    assert.equal(Wisdom.nextEntry("unknown").id, first.id);
});

test("random selection is driven by the injected random function", () => {
    const first = Wisdom.entries()[0];
    const last = Wisdom.entries()[Wisdom.entries().length - 1];

    assert.equal(Wisdom.randomEntry(undefined, () => 0).id, first.id);
    assert.equal(Wisdom.randomEntry(undefined, () => 0.999999).id, last.id);
    assert.equal(Wisdom.randomEntry(undefined, () => 2).id, first.id, "out of range resets");
    assert.equal(Wisdom.randomEntry(undefined, () => NaN).id, first.id);
    assert.equal(Wisdom.randomEntry(undefined, "not a function").id, first.id);
});

/* ----------------------------------------------------------
   Favourites
   ---------------------------------------------------------- */

function makeStorage(initial, options) {
    const map = new Map(Object.entries(initial || {}));
    const settings = options || {};

    return {
        getItem(key) {
            if (settings.readThrows) {
                throw new Error("storage read blocked");
            }

            return map.has(key) ? map.get(key) : null;
        },
        setItem(key, value) {
            if (settings.writeThrows) {
                throw new Error("storage is full");
            }

            map.set(key, String(value));
        },
        raw(key) {
            return map.has(key) ? map.get(key) : null;
        }
    };
}

test("the favourites key is exactly skolar.wisdomFavourites", () => {
    assert.equal(Wisdom.WISDOM_STORAGE_KEY, "skolar.wisdomFavourites");
});

test("a fresh browser has no favourites", () => {
    assert.deepEqual(Wisdom.loadFavourites(makeStorage()), []);
    assert.equal(Wisdom.isFavourite(makeStorage(), "socrates-examined-life"), false);
});

test("toggling adds, removes and persists one id", () => {
    const storage = makeStorage();

    const added = Wisdom.toggleFavourite(storage, "socrates-examined-life");

    assert.equal(added.ok, true);
    assert.equal(added.saved, true);
    assert.deepEqual(added.favourites, ["socrates-examined-life"]);
    assert.deepEqual(JSON.parse(storage.raw("skolar.wisdomFavourites")), ["socrates-examined-life"]);

    const removed = Wisdom.toggleFavourite(storage, "socrates-examined-life");

    assert.equal(removed.ok, true);
    assert.equal(removed.saved, false);
    assert.deepEqual(removed.favourites, []);
});

test("invalid stored favourites read as an empty list", () => {
    ["{not json", "null", "\"text\"", "42"].forEach(raw => {
        const storage = makeStorage({ "skolar.wisdomFavourites": raw });

        assert.deepEqual(Wisdom.loadFavourites(storage), [], raw);
    });
});

test("stored favourites are cleaned: strings only, no duplicates, capped", () => {
    const storage = makeStorage({
        "skolar.wisdomFavourites": JSON.stringify([
            "one",
            7,
            null,
            "one",
            "  ",
            "two"
        ])
    });

    assert.deepEqual(Wisdom.loadFavourites(storage), ["one", "two"]);

    const many = [];
    for (let i = 0; i < Wisdom.WISDOM_MAX_FAVOURITES + 25; i++) {
        many.push("id-" + i);
    }

    assert.equal(Wisdom.normaliseFavourites(many).length, Wisdom.WISDOM_MAX_FAVOURITES);
});

test("a storage failure changes nothing and says so", () => {
    const storage = makeStorage({ "skolar.wisdomFavourites": JSON.stringify(["one"]) }, {
        writeThrows: true
    });
    const result = Wisdom.toggleFavourite(storage, "two");

    assert.equal(result.ok, false);
    assert.equal(result.saved, false);
    assert.deepEqual(result.favourites, ["one"]);
});

test("an unusable id is refused", () => {
    ["", null, 42, {}].forEach(id => {
        const result = Wisdom.toggleFavourite(makeStorage(), id);

        assert.equal(result.ok, false);
    });
});

/* ----------------------------------------------------------
   Backup & Restore
   ---------------------------------------------------------- */

test("the favourites key is part of Backup & Restore", () => {
    const entry = SkolarBackup.BACKUP_KEYS.find(item => item.key === "skolar.wisdomFavourites");

    assert.ok(entry, "skolar.wisdomFavourites must be in BACKUP_KEYS");
    assert.equal(entry.type, "array");
    assert.equal(entry.label, "Wisdom favourites");
});

test("favourites survive an export, a file and a restore", () => {
    const saved = makeStorage({
        "skolar.courses": JSON.stringify([]),
        "skolar.wisdomFavourites": JSON.stringify([
            "proverbs-soft-answer",
            "seneca-time-is-ours"
        ])
    });

    const backup = SkolarBackup.createBackup(saved, new Date("2026-12-12T08:00:00.000Z"));
    const text = SkolarBackup.serializeBackup(backup);
    const checked = SkolarBackup.validateBackupText(text);

    assert.equal(checked.ok, true, checked.errors.join(" "));
    assert.deepEqual(checked.backup.data["skolar.wisdomFavourites"], [
        "proverbs-soft-answer",
        "seneca-time-is-ours"
    ]);

    const fresh = makeStorage();
    const restored = SkolarBackup.restoreBackup(fresh, checked.backup);

    assert.equal(restored.ok, true, (restored.errors || []).join(" "));
    assert.deepEqual(Wisdom.loadFavourites(fresh), [
        "proverbs-soft-answer",
        "seneca-time-is-ours"
    ]);
});

test("a backup with a malformed favourites list is refused", () => {
    const backup = {
        format: SkolarBackup.BACKUP_FORMAT,
        version: SkolarBackup.BACKUP_VERSION,
        app: SkolarBackup.BACKUP_APP,
        createdAt: new Date().toISOString(),
        data: {
            "skolar.courses": [],
            "skolar.wisdomFavourites": ["fine", 12]
        }
    };

    assert.equal(SkolarBackup.validateBackupObject(backup).length > 0, true);

    const text = SkolarBackup.serializeBackup(backup);
    const checked = SkolarBackup.validateBackupText(text);

    assert.equal(checked.ok, false);
    assert.match(checked.errors.join(" "), /Wisdom favourite 2/);
});

test("a backup with duplicate favourites is refused", () => {
    const backup = {
        format: SkolarBackup.BACKUP_FORMAT,
        version: SkolarBackup.BACKUP_VERSION,
        app: SkolarBackup.BACKUP_APP,
        createdAt: new Date().toISOString(),
        data: {
            "skolar.courses": [],
            "skolar.wisdomFavourites": ["same", "same"]
        }
    };

    assert.match(SkolarBackup.validateBackupObject(backup).join(" "), /repeats an earlier id/);
});

test("an older backup without the favourites key keeps the current favourites", () => {
    const storage = makeStorage({ "skolar.courses": JSON.stringify([]) });
    const backup = {
        format: SkolarBackup.BACKUP_FORMAT,
        version: SkolarBackup.BACKUP_VERSION,
        app: SkolarBackup.BACKUP_APP,
        createdAt: new Date().toISOString(),
        data: { "skolar.courses": [{ id: "c" }] }
    };
    const checked = SkolarBackup.validateBackupText(SkolarBackup.serializeBackup(backup));

    assert.equal(checked.ok, true);
    assert.match(checked.warnings.join(" "), /Wisdom favourites/);

    const result = SkolarBackup.restoreBackup(storage, checked.backup);

    assert.equal(result.ok, true);
    assert.equal(storage.raw("skolar.wisdomFavourites"), null, "the key must not be created or cleared");
});

/* ----------------------------------------------------------
   A tiny DOM double for the page block
   ---------------------------------------------------------- */

class FakeNode {
    constructor(tagName) {
        this.tagName = String(tagName).toUpperCase();
        this.children = [];
        this.attributes = Object.create(null);
        this.listeners = Object.create(null);
        this.className = "";
        this.id = "";
        this.hidden = false;
        this.type = "";
        this._text = "";
        this.fragment = false;
    }

    get textContent() {
        if (this.children.length) {
            return this.children.map(child => child.textContent).join("");
        }

        return this._text;
    }

    set textContent(value) {
        this._text = String(value);
        this.children = [];
    }

    appendChild(child) {
        if (child && child.fragment) {
            child.children.forEach(item => this.appendChild(item));
            return child;
        }

        child.parent = this;
        this.children.push(child);

        return child;
    }

    append(node) {
        this.appendChild(node);
    }

    replaceChildren(...nodes) {
        this.children = [];
        nodes.forEach(node => node && this.appendChild(node));
    }

    setAttribute(name, value) {
        this.attributes[name] = String(value);

        if (name === "id") {
            this.id = String(value);
        }
    }

    getAttribute(name) {
        return name in this.attributes ? this.attributes[name] : null;
    }

    addEventListener(type, handler) {
        if (!this.listeners[type]) {
            this.listeners[type] = [];
        }

        this.listeners[type].push(handler);
    }

    click() {
        (this.listeners.click || []).forEach(handler => handler({ preventDefault() {} }));
    }

    matches(selector) {
        if (selector.startsWith("#")) {
            return this.id === selector.slice(1);
        }

        if (selector.startsWith(".")) {
            return this.className.split(/\s+/).indexOf(selector.slice(1)) !== -1;
        }

        if (selector.startsWith("[")) {
            const name = selector.slice(1, -1);
            return name in this.attributes;
        }

        return this.tagName === selector.toUpperCase();
    }

    querySelectorAll(selector) {
        const found = [];

        const walk = node => {
            node.children.forEach(child => {
                if (child.matches(selector)) {
                    found.push(child);
                }

                walk(child);
            });
        };

        walk(this);

        return found;
    }

    querySelector(selector) {
        return this.querySelectorAll(selector)[0] || null;
    }
}

function makeDocument() {
    const document = {
        body: new FakeNode("body"),
        createElement: tag => new FakeNode(tag),
        createDocumentFragment: () => {
            const fragment = new FakeNode("#fragment");
            fragment.fragment = true;
            return fragment;
        },
        getElementById: id => document.body.querySelector("#" + id),
        querySelector: selector => document.body.querySelector(selector),
        querySelectorAll: selector => document.body.querySelectorAll(selector)
    };

    return document;
}

const START = "/* --- wisdom screen: start --- */";
const END = "/* --- wisdom screen: end --- */";
const start = html.indexOf(START);
const end = html.indexOf(END);

assert.ok(start > 0, "index.html must contain the Wisdom screen block");
assert.ok(end > start, "the Wisdom screen block must be closed");

const block = html.slice(start, end);

const pageExports = [
    "openWisdom",
    "openWisdom",
    "renderWisdomList",
    "showNextWisdom",
    "toggleWisdomFavourite",
    "wisdomVisibleEntries"
];

const pageFactory = new Function(
    "document",
    "SkolarWisdom",
    "localStorage",
    "openStudy",
    block + "\nreturn {" + [...new Set(pageExports)].join(", ") + ", getFilter: () => wisdomFilter, getDaily: () => wisdomDailyId};"
);

function makePage(options) {
    const settings = options || {};
    const document = makeDocument();
    const storage = settings.storage || makeStorage();

    const page = pageFactory(
        document,
        settings.api === null ? undefined : Wisdom,
        storage,
        () => {}
    );

    return { page, document, storage };
}

function filterPill(document, id) {
    return document.querySelectorAll("[data-wisdom-filter]").find(pill => pill.getAttribute("data-wisdom-filter") === id);
}

/* ----------------------------------------------------------
   Page wiring
   ---------------------------------------------------------- */

test("the home card and the Study hub both open Wisdom", () => {
    assert.match(html, /class="feature-card" onclick="openWisdom\(\)">\s*<span class="feature-icon">📖<\/span>/);
    assert.match(html, /onclick="openWisdom\(\)"/);
    assert.match(html, /<span class="study-option-title">Wisdom<\/span>/);
    assert.match(html, /^ {8}function openWisdom\(\) \{/m, "openWisdom must be top-level");
});

test("wisdom.js loads before the page script", () => {
    const moduleTag = html.indexOf('<script src="wisdom.js"></script>');
    const pageScript = html.lastIndexOf("<script>");

    assert.ok(moduleTag > 0, "the page must load wisdom.js");
    assert.ok(moduleTag < pageScript, "wisdom.js must load before the page script");
});

test("the reflections are not pasted into index.html", () => {
    assert.ok(!html.includes("Be still, and know that I am God"), "quote text belongs in wisdom.js");
    assert.ok(!html.includes("The unexamined life is not worth living"), "quote text belongs in wisdom.js");
});

/* ----------------------------------------------------------
   The screen itself
   ---------------------------------------------------------- */

test("opening Wisdom shows today's reflection with attribution and context", () => {
    const { page, document } = makePage();

    page.openWisdom();

    const today = Wisdom.dailyEntry(new Date());
    const quote = document.querySelector(".wisdom-reflection");
    const pageText = document.body.textContent;

    assert.equal(quote.textContent, today.text);
    assert.ok(pageText.includes(today.author));
    assert.ok(pageText.includes(today.source));
    assert.ok(pageText.includes(today.context));
    assert.ok(pageText.includes("Today's reflection"));
    assert.ok(pageText.includes("📖 Wisdom"));
    assert.equal(page.getDaily(), today.id);
});

test("a King James passage shows the Cambridge acknowledgement on screen", () => {
    const { page, document } = makePage();

    page.openWisdom();

    const cards = document.querySelectorAll(".wisdom-card");
    const cardFor = id =>
        cards.find(card => {
            const save = card.querySelector("[data-wisdom-save]");
            return save && save.getAttribute("data-wisdom-save") === id;
        });

    const psalm = cardFor("psalm-be-still");
    const socrates = cardFor("socrates-examined-life");

    assert.ok(psalm, "the collection must show Psalm 46");
    assert.ok(socrates, "the collection must show Socrates");

    const notice = psalm.querySelector(".wisdom-licence");

    assert.ok(notice, "a King James card needs the acknowledgement");
    assert.equal(notice.textContent, Wisdom.KJV_ACKNOWLEDGEMENT);
    assert.equal(notice.className, "wisdom-licence");
    assert.equal(
        cards.filter(card => card.querySelector(".wisdom-licence")).length,
        Wisdom.entriesByStream("scripture").length,
        "every King James card carries the notice, and only those"
    );
    assert.equal(socrates.querySelector(".wisdom-licence"), null, "other cards stay clean");
});

test("the daily King James reflection also shows the acknowledgement", () => {
    const { page, document } = makePage();

    page.openWisdom();

    for (let step = 0; step < 30 && Wisdom.entryById(page.getDaily()).stream !== "scripture"; step++) {
        page.showNextWisdom();
    }

    assert.equal(Wisdom.entryById(page.getDaily()).stream, "scripture");

    const notice = document.getElementById("wisdom-daily-body").querySelector(".wisdom-licence");

    assert.ok(notice, "the daily card needs the acknowledgement");
    assert.equal(notice.textContent, Wisdom.KJV_ACKNOWLEDGEMENT);

    page.showNextWisdom();

    const next = Wisdom.entryById(page.getDaily());
    const after = document.getElementById("wisdom-daily-body").querySelector(".wisdom-licence");

    if (next.stream === "scripture") {
        assert.equal(after.textContent, Wisdom.KJV_ACKNOWLEDGEMENT);
    } else {
        assert.equal(after, null, "the notice leaves with the King James passage");
    }
});

test("the collection is grouped by theme and can be filtered", () => {
    const { page, document } = makePage();

    page.openWisdom();

    assert.equal(document.querySelectorAll(".wisdom-card").length, 30);
    assert.equal(document.querySelectorAll(".wisdom-theme").length, Wisdom.themes().length);

    page.renderWisdomList();

    const pill = filterPill(document, "courage");

    assert.ok(pill, "the screen must offer a courage filter");
    pill.click();

    const cards = document.querySelectorAll(".wisdom-card");
    const expected = Wisdom.entriesByTheme("courage").length;

    assert.equal(page.getFilter(), "courage");
    assert.equal(cards.length, expected);
    assert.equal(pill.getAttribute("aria-pressed"), "true");
    assert.equal(filterPill(document, "all").getAttribute("aria-pressed"), "false");
});

test("Next reflection changes the quote and keeps the page usable", () => {
    const { page, document } = makePage();

    page.openWisdom();

    const before = document.querySelector(".wisdom-reflection").textContent;
    const firstId = page.getDaily();

    page.showNextWisdom();

    const after = document.querySelector(".wisdom-reflection").textContent;

    assert.notEqual(after, before);
    assert.notEqual(page.getDaily(), firstId);
    assert.equal(after, Wisdom.nextEntry(firstId).text);
});

test("saving a reflection persists it and shows it under the Saved filter", () => {
    const { page, document, storage } = makePage();

    page.openWisdom();

    const save = document.querySelector("[data-wisdom-daily-save]");
    save.click();

    assert.deepEqual(JSON.parse(storage.raw("skolar.wisdomFavourites")), [page.getDaily()]);
    assert.equal(save.getAttribute("aria-pressed"), "true");
    assert.equal(save.textContent, "Saved");
    assert.ok(document.body.textContent.includes("Saved to your collection."));

    filterPill(document, "saved").click();

    assert.equal(document.querySelectorAll(".wisdom-card").length, 1);
});

test("removing the last saved reflection shows the Saved empty state", () => {
    const { page, document, storage } = makePage();

    page.openWisdom();

    const save = document.querySelector("[data-wisdom-daily-save]");
    save.click();
    filterPill(document, "saved").click();
    save.click();

    assert.deepEqual(Wisdom.loadFavourites(storage), []);
    assert.equal(document.querySelectorAll(".wisdom-card").length, 0);
    assert.ok(document.body.textContent.includes("Nothing saved yet"));
});

test("a storage failure is reported and the button does not claim success", () => {
    const { page, document } = makePage({
        storage: makeStorage({}, { writeThrows: true })
    });

    page.openWisdom();

    const save = document.querySelector("[data-wisdom-daily-save]");
    save.click();

    assert.equal(save.getAttribute("aria-pressed"), "false");
    assert.match(document.body.textContent, /could not save your choice/);
});

test("broken stored favourites do not stop the screen from opening", () => {
    const { page, document } = makePage({
        storage: makeStorage({ "skolar.wisdomFavourites": "{not json" })
    });

    page.openWisdom();
    filterPill(document, "saved").click();

    assert.ok(document.body.textContent.includes("Nothing saved yet"));
    assert.equal(document.querySelectorAll(".wisdom-card").length, 0);
});

test("a missing wisdom module gives an honest empty page, not an error", () => {
    const { page, document } = makePage({ api: null });

    page.openWisdom();

    assert.match(document.body.textContent, /could not be loaded/);
    assert.equal(document.querySelectorAll(".wisdom-card").length, 0);
});

test("the controls are labelled and the reflection is announced", () => {
    const { page, document } = makePage();

    page.openWisdom();

    const save = document.querySelector("[data-wisdom-daily-save]");
    const next = document.querySelectorAll("button").find(button => button.textContent === "Next reflection");
    const body = document.getElementById("wisdom-daily-body");
    const filters = document.querySelector(".wisdom-filters");
    const status = document.getElementById("wisdom-status");

    assert.match(save.getAttribute("aria-label"), /^Save reflection: /);
    assert.equal(save.getAttribute("aria-pressed"), "false");
    assert.equal(next.getAttribute("aria-label"), "Show another reflection");
    assert.equal(body.getAttribute("aria-live"), "polite");
    assert.equal(filters.getAttribute("role"), "group");
    assert.equal(filters.getAttribute("aria-label"), "Filter reflections");
    assert.equal(status.getAttribute("role"), "status");
    assert.match(document.querySelector(".back-button").getAttribute("aria-label"), /Back to Your Study/);
});

/* ----------------------------------------------------------
   Identity and theme rules
   ---------------------------------------------------------- */

const wisdomCssStart = css.indexOf("/* ===== Wisdom ===== */");
const wisdomCssEnd = css.indexOf("/* ===== Appearance settings ===== */");
const wisdomCss = css.slice(wisdomCssStart, wisdomCssEnd);

test("the Wisdom styles use theme tokens only", () => {
    assert.ok(wisdomCssStart > 0, "the Wisdom styles must exist");
    assert.doesNotMatch(wisdomCss, /#[0-9a-fA-F]{3,8}/);
    assert.doesNotMatch(wisdomCss, /rgba?\(/);
});

test("long reflections stay upright and supporting lines lean", () => {
    assert.match(wisdomCss, /\.wisdom-reflection\s*\{[^}]*font-style:\s*normal/);
    assert.match(wisdomCss, /\.wisdom-author\s*\{[^}]*font-style:\s*italic/);
    assert.match(wisdomCss, /\.wisdom-context\s*\{[^}]*font-style:\s*italic/);
    assert.match(wisdomCss, /\.wisdom-source\s*\{[^}]*font-style:\s*normal/);
});

test("the screen keeps Georgia, adds no animation and respects reduced motion", () => {
    assert.doesNotMatch(wisdomCss, /animation:/);
    assert.match(wisdomCss, /@media \(prefers-reduced-motion: reduce\)/);
    assert.match(wisdomCss, /\.wisdom-reflection[\s\S]*font-size/);
});

test("the screen reuses the shared page and filter classes", () => {
    assert.match(block, /study-page/);
    assert.match(block, /study-heading/);
    assert.match(block, /filter-pill/);
    assert.match(block, /type-badge/);
    assert.match(block, /journal-entry-edit/);
});
