/* ============================================================
   Today — the daily overview

   The page slices below are taken from index.html itself and run against a
   small DOM double, so the real loaders, the real task ordering and the real
   date helpers are exercised - not copies of them.

   The tests cover what the screen promises: it always renders, it works with
   no courses, it puts overdue tasks before tasks due today, it caps the lists,
   it keeps a far assessment quiet, it shows one reflection, and opening it
   never writes to storage or marks a reminder as read.
   ============================================================ */

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const Wisdom = require("../wisdom.js");

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const pageScript = html.slice(html.indexOf("<script>"), html.lastIndexOf("</script>"));

/* ----------------------------------------------------------
   Slicing the page
   ---------------------------------------------------------- */

function sliceBetween(source, startText, endText) {
    const start = source.indexOf(startText);
    const end = source.indexOf(endText, start);

    assert.ok(start > 0, "index.html must contain " + startText);
    assert.ok(end > start, "index.html must contain " + endText + " after " + startText);

    return source.slice(start, end);
}

/* Courses, topics, assessments, sessions, the date helpers and Today itself.
   The slice starts at the first storage key and stops before the planner. */
const studyBlock = sliceBetween(
    pageScript,
    'const COURSES_KEY = "skolar.courses";',
    "function plannerSelectedTopics() {"
);

/* The timetable block, up to the Tasks block. */
const tasksAnchor = pageScript.indexOf('const TASKS_KEY = "skolar.tasks";');

assert.ok(tasksAnchor > 0, "index.html must define the Tasks block");

const tasksBanner = pageScript.lastIndexOf("/*", tasksAnchor);

assert.ok(tasksBanner > 0, "the Tasks block must keep its banner comment");

const timetableBlock = pageScript.slice(pageScript.indexOf("function loadTimetable() {"), tasksBanner);
const tasksBlock = pageScript.slice(tasksBanner, pageScript.indexOf("let pendingBackupRestore", tasksAnchor));
const wisdomBlock = sliceBetween(pageScript, "function wisdomApi() {", "function wisdomStorage() {");

/* The timetable block must stop before the Tasks block, so no constant is
   declared twice when the slices are joined. */
assert.ok(timetableBlock.indexOf("const TASKS_KEY") === -1, "the timetable slice must not include the Tasks block");

const pageSource = [studyBlock, timetableBlock, tasksBlock, wisdomBlock].join("\n");

const pageExports = [
    "openToday",
    "loadTasks",
    "loadNotifications",
    "loadTimetable",
    "taskDueDays",
    "localDayKey",
    "startOfToday",
    "TIMETABLE_DAYS"
];

const pageFactory = new Function(
    "document",
    "localStorage",
    "SkolarWisdom",
    "openStudy",
    "openWisdom",
    pageSource + "\nreturn {" + pageExports.join(", ") + "};"
);

/* ----------------------------------------------------------
   DOM and storage doubles
   ---------------------------------------------------------- */

class FakeNode {
    constructor(tag) {
        this.tagName = String(tag).toUpperCase();
        this.className = "";
        this.children = [];
        this.attributes = {};
        this.listeners = {};
        this.text = "";
        this.type = "";
        this.value = "";
    }

    get textContent() {
        return this.text + this.children.map(child => child.textContent).join("");
    }

    set textContent(value) {
        this.text = String(value);
        this.children = [];
    }

    appendChild(child) {
        this.children.push(child);

        return child;
    }

    replaceChildren(...nodes) {
        this.text = "";
        this.children = nodes;
    }

    setAttribute(name, value) {
        this.attributes[name] = String(value);
    }

    getAttribute(name) {
        return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null;
    }

    addEventListener(type, handler) {
        this.listeners[type] = this.listeners[type] || [];
        this.listeners[type].push(handler);
    }

    click() {
        (this.listeners.click || []).forEach(handler => handler({ type: "click", target: this }));
    }

    matches(selector) {
        if (selector.startsWith(".")) {
            return this.className.split(/\s+/).filter(Boolean).includes(selector.slice(1));
        }

        if (selector.startsWith("#")) {
            return this.getAttribute("id") === selector.slice(1);
        }

        if (selector.startsWith("[")) {
            return selector.slice(1, -1) in this.attributes;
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
        getElementById: id => document.body.querySelector("#" + id)
    };

    return document;
}

const KEYS = {
    courses: "skolar.courses",
    topics: "skolar.topics",
    assessments: "skolar.assessments",
    sessions: "skolar.sessions",
    timetable: "skolar.timetable",
    tasks: "skolar.tasks",
    notifications: "skolar.notifications"
};

function makePage(options) {
    const settings = options || {};
    const store = new Map(
        Object.entries(settings.storage || {}).map(([key, value]) => [key, value])
    );
    const writes = [];
    const calls = [];

    const localStorage = {
        getItem: key => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => {
            writes.push(key);
            store.set(key, String(value));
        },
        removeItem: key => {
            writes.push(key);
            store.delete(key);
        }
    };

    const document = makeDocument();
    const context = pageFactory(
        document,
        localStorage,
        settings.wisdom === false ? undefined : Wisdom,
        () => calls.push("study"),
        () => calls.push("wisdom")
    );

    return {
        context,
        document,
        calls,
        writes,
        raw: key => (store.has(key) ? store.get(key) : null)
    };
}

/* ----------------------------------------------------------
   Data
   ---------------------------------------------------------- */

function dayString(offset) {
    const date = new Date();

    date.setDate(date.getDate() + offset);

    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return date.getFullYear() + "-" + month + "-" + day;
}

function todayName() {
    return ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][
        (new Date().getDay() + 6) % 7
    ];
}

function taskRecord(overrides) {
    return Object.assign({
        id: "task-1",
        title: "Read chapter 2",
        description: "",
        dueDate: "",
        priority: "Medium",
        status: "To do",
        createdAt: 1000,
        updatedAt: 1000,
        completedAt: 0
    }, overrides || {});
}

function notificationRecord(overrides) {
    return Object.assign({
        id: "notification-1",
        type: "assessment",
        title: "Upcoming assessment",
        message: "Chemistry test is in 3 days.",
        date: dayString(3),
        relatedId: "assessment-1",
        createdAt: 1000,
        read: false,
        dismissed: false
    }, overrides || {});
}

function seed(data) {
    const storage = {};

    Object.keys(data || {}).forEach(name => {
        storage[KEYS[name]] = JSON.stringify(data[name]);
    });

    return storage;
}

/* ----------------------------------------------------------
   Reading the rendered page
   ---------------------------------------------------------- */

function cardByTitle(document, title) {
    return document.body.querySelectorAll(".today-card").find(card => {
        const heading = card.querySelector(".today-title");

        return heading && heading.textContent === title;
    }) || null;
}

function titlesIn(node) {
    return node.querySelectorAll(".task-title").map(title => title.textContent);
}

function linkWithText(root, label) {
    return root.querySelectorAll(".today-link").find(link => link.textContent === label) || null;
}

/* ----------------------------------------------------------
   The screen
   ---------------------------------------------------------- */

test("openToday is a top-level function and builds no markup strings", () => {
    assert.match(pageScript, /^ {8}function openToday\(\) \{$/m, "openToday must be top-level");

    const start = pageScript.indexOf("        function todayElement(");
    const end = pageScript.indexOf("        function plannerSelectedTopics() {", start);

    assert.ok(start > 0 && end > start, "the Today block must be marked by its helpers");

    const block = pageScript.slice(start, end);

    assert.equal(block.includes("innerHTML"), false, "Today builds nodes, not markup strings");
    assert.equal(/on\w+\s*=\s*"\\$\\{/.test(block), false, "no event attribute is built from data");
});

test("Today renders with no courses and no data at all", () => {
    const page = makePage();

    page.context.openToday();

    const text = page.document.body.textContent;

    assert.match(text, /📌 Today/);
    assert.doesNotMatch(text, /No courses added yet/, "the full-page no-course gate is gone");
    assert.doesNotMatch(text, /Add a course in My Courses/, "nothing blocks the screen");
    assert.match(text, /Good (morning|afternoon|evening)/);
    assert.match(text, new RegExp(String(new Date().getFullYear())));

    ["Your priorities", "Coming up", "Your day", "A little wisdom", "Also in Study"].forEach(title => {
        assert.ok(cardByTitle(page.document, title), "the " + title + " card must render");
    });

    assert.match(text, /Nothing is overdue or due today/);
    assert.match(text, /No classes in your timetable for /);
    assert.match(text, /No upcoming assessments/);
    assert.match(text, /No tasks are due today/);
    assert.match(text, /No study sessions are planned for today/);
    assert.match(text, /No unread reminders/);
    assert.match(text, /No topics need revision/);
});

test("Today works with tasks and timetable entries but no courses", () => {
    const page = makePage({
        storage: seed({
            tasks: [taskRecord({ title: "Lab report", dueDate: dayString(0) })],
            timetable: [{
                id: "entry-1",
                courseId: "",
                label: "Biology Lab",
                day: todayName(),
                startTime: "09:00",
                endTime: "10:30",
                room: "Room 204"
            }]
        })
    });

    page.context.openToday();

    const upcoming = cardByTitle(page.document, "Coming up");
    const priorities = cardByTitle(page.document, "Your priorities");

    assert.match(upcoming.textContent, /Biology Lab/, "a class without a course keeps its own label");
    assert.match(upcoming.textContent, /Room 204/);
    assert.doesNotMatch(upcoming.textContent, /Unknown course/, "a labelled class is not called unknown");
    assert.match(priorities.textContent, /Lab report/);
    assert.match(cardByTitle(page.document, "Your day").textContent, /Lab report/);
});

test("overdue tasks come before tasks due today, and priorities stop at three", () => {
    const page = makePage({
        storage: seed({
            tasks: [
                taskRecord({ id: "task-today", title: "Due today", dueDate: dayString(0), createdAt: 1 }),
                taskRecord({ id: "task-late", title: "Late by two days", dueDate: dayString(-2), createdAt: 2 }),
                taskRecord({ id: "task-later", title: "Late by one day", dueDate: dayString(-1), createdAt: 3 }),
                taskRecord({ id: "task-last", title: "Also due today", dueDate: dayString(0), createdAt: 4 })
            ]
        })
    });

    page.context.openToday();

    const priorities = cardByTitle(page.document, "Your priorities");

    assert.deepEqual(titlesIn(priorities), ["Late by two days", "Late by one day", "Due today"]);
    assert.equal(priorities.querySelectorAll(".task-card").length, 3, "no more than three priorities");

    const deltas = priorities.querySelectorAll(".task-card").map(card => {
        const due = card.querySelector(".task-due");
        return due.className.includes("overdue") ? "overdue" : "today";
    });

    assert.deepEqual(deltas, ["overdue", "overdue", "today"], "overdue work is shown first");
});

test("the five-task limit and the link to all tasks are kept", () => {
    const tasks = [];

    for (let index = 1; index <= 6; index += 1) {
        tasks.push(taskRecord({
            id: "task-" + index,
            title: "Task " + index,
            dueDate: dayString(0),
            createdAt: index
        }));
    }

    const page = makePage({ storage: seed({ tasks: tasks }) });

    page.context.openToday();

    const day = cardByTitle(page.document, "Your day");

    assert.equal(day.querySelectorAll(".task-card").length, 5, "at most five tasks are shown");
    assert.match(day.textContent, /and 1 more due today/);
    assert.ok(linkWithText(day, "View all tasks"), "the full Tasks screen stays one tap away");
});

test("an assessment inside a week is a card; one further away is a quiet line", () => {
    const near = makePage({
        storage: seed({
            assessments: [{
                id: "assessment-1",
                courseId: "course-1",
                name: "Chemistry test",
                type: "Test",
                date: dayString(3),
                time: "10:00"
            }],
            courses: [{ id: "course-1", name: "Chemistry", code: "CHM101" }]
        })
    });

    near.context.openToday();

    const nearCard = cardByTitle(near.document, "Coming up");

    assert.ok(nearCard.querySelector(".assessment-card"), "a near assessment gets a card");
    assert.match(nearCard.textContent, /Chemistry test/);
    assert.match(nearCard.textContent, /3 days left/, "the near assessment counts local calendar days");

    const far = makePage({
        storage: seed({
            assessments: [{
                id: "assessment-1",
                courseId: "course-1",
                name: "Chemistry exam",
                type: "Exam",
                date: dayString(10),
                time: "09:00"
            }],
            courses: [{ id: "course-1", name: "Chemistry", code: "CHM101" }]
        })
    });

    far.context.openToday();

    const farCard = cardByTitle(far.document, "Coming up");
    const quiet = farCard.querySelectorAll(".today-link").find(link =>
        link.textContent.startsWith("Chemistry exam") && link.textContent.endsWith("10 days left")
    );

    assert.equal(farCard.querySelector(".assessment-card"), null, "a far assessment is not a full card");
    assert.ok(quiet, "a far assessment is one quiet line");
    assert.ok(farCard.textContent.includes("Chemistry exam"));
});

test("Today shows one reflection with its author and a way into Wisdom", () => {
    const page = makePage();

    page.context.openToday();

    const today = Wisdom.dailyEntry(new Date());
    const wisdomCard = cardByTitle(page.document, "A little wisdom");

    assert.equal(wisdomCard.querySelector(".wisdom-reflection").textContent, today.text);
    assert.match(wisdomCard.textContent, new RegExp(today.author.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));

    const link = linkWithText(wisdomCard, "Read more in Wisdom");

    assert.ok(link, "the Wisdom link is on the card");

    link.click();

    assert.deepEqual(page.calls, ["wisdom"], "the link opens Wisdom");
});

test("Today shows the unread reminders and revision counts as links", () => {
    const page = makePage({
        storage: seed({
            courses: [{ id: "course-1", name: "Chemistry", code: "CHM101" }],
            topics: {
                "course-1": [
                    { id: "topic-1", name: "Bonding", status: "Needs Revision" },
                    { id: "topic-2", name: "Moles", status: "Completed" }
                ]
            },
            notifications: [notificationRecord(), notificationRecord({ id: "notification-2", read: true })]
        })
    });

    page.context.openToday();

    const footer = cardByTitle(page.document, "Also in Study");

    assert.ok(linkWithText(footer, "1 unread reminder"), "the unread count is a link");
    assert.ok(linkWithText(footer, "1 topic needs revision"), "the revision count is a link");
});

test("opening Today writes nothing to storage", () => {
    const page = makePage({
        storage: seed({
            courses: [{ id: "course-1", name: "Chemistry", code: "CHM101" }],
            topics: { "course-1": [{ id: "topic-1", name: "Bonding", status: "Needs Revision" }] },
            tasks: [taskRecord({ dueDate: dayString(0) })],
            sessions: [{
                id: "session-1",
                courseId: "course-1",
                topicId: "topic-1",
                date: dayString(0),
                startTime: "23:59",
                duration: 60,
                status: "Planned"
            }],
            timetable: [{
                id: "entry-1",
                courseId: "course-1",
                label: "",
                day: todayName(),
                startTime: "23:58",
                endTime: "23:59",
                room: ""
            }],
            assessments: [{
                id: "assessment-1",
                courseId: "course-1",
                name: "Chemistry test",
                type: "Test",
                date: dayString(3),
                time: "10:00"
            }],
            notifications: [notificationRecord()]
        })
    });

    const before = {};

    Object.values(KEYS).forEach(key => {
        before[key] = page.raw(key);
    });

    page.context.openToday();

    assert.deepEqual(page.writes, [], "reading Today must not write");

    Object.values(KEYS).forEach(key => {
        assert.equal(page.raw(key), before[key], key + " must be byte-identical");
    });
});

test("opening Today leaves every reminder unread", () => {
    const page = makePage({
        storage: seed({ notifications: [notificationRecord(), notificationRecord({ id: "notification-2" })] })
    });

    page.context.openToday();

    const stored = JSON.parse(page.raw(KEYS.notifications));

    assert.deepEqual(stored.map(item => item.read), [false, false]);
    assert.deepEqual(stored.map(item => item.dismissed), [false, false]);
    assert.equal(page.calls.length, 0, "no other screen is opened");
});
