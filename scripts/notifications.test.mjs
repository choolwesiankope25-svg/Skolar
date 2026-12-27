/* ============================================================
   Notifications — Stage 1: correctness and calm behaviour

   The real reminder engine and Tasks store are sliced out of index.html and
   run in a small DOM double. Study loaders and the date helpers the reminder
   engine borrows are supplied here, while assessment date/time parsing is
   taken from index.html itself.

   The backup restore test runs the full inline page script in a VM, against
   the real backup.js module, so restore followed by reminder reconciliation
   is exercised end to end.
   ============================================================ */

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const SkolarBackup = require("../backup.js");

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const pageScript = html.slice(html.lastIndexOf("<script>"), html.lastIndexOf("</script>"));

const TASKS_KEY = "skolar.tasks";
const NOTIFICATIONS_KEY = "skolar.notifications";

/* ----------------------------------------------------------
   Slicing the reminder engine from index.html
   ---------------------------------------------------------- */

const tasksAnchor = pageScript.indexOf('const TASKS_KEY = "skolar.tasks";');

assert.ok(tasksAnchor > 0, "index.html must define the Tasks block");

const sliceStart = pageScript.lastIndexOf("/*", tasksAnchor);
const sliceEnd = pageScript.indexOf("let pendingBackupRestore", tasksAnchor);

assert.ok(sliceEnd > sliceStart, "the reminder engine must follow the Tasks block");

function between(startText, endText) {
    const start = pageScript.indexOf(startText);
    const end = pageScript.indexOf(endText, start);

    assert.ok(start > 0, "index.html must contain " + startText);
    assert.ok(end > start, "index.html must contain " + endText + " after " + startText);

    return pageScript.slice(start, end);
}

/* Real assessment date/time parsing and display helpers, borrowed by the
   sliced reminder engine. */
const studyHelpers = between("        function assessmentTimestamp(", "        function countdownFor(");

const engineSource =
    'const NOTIFICATIONS_KEY = "skolar.notifications";\n' +
    pageScript.slice(sliceStart, sliceEnd) +
    "\n" +
    studyHelpers;

/* ----------------------------------------------------------
   Helpers
   ---------------------------------------------------------- */

function escapeHTML(text) {
    return String(text)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function startOfToday() {
    const now = new Date();

    return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
}

function dayString(offset) {
    const date = new Date();

    date.setDate(date.getDate() + offset);

    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return date.getFullYear() + "-" + month + "-" + day;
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

function assessmentRecord(overrides) {
    return Object.assign({
        id: "a1",
        courseId: "course-1",
        name: "Mock exam",
        type: "Test",
        date: dayString(2),
        time: ""
    }, overrides || {});
}

function notificationRecord(overrides) {
    return Object.assign({
        id: "task:task-1:today",
        type: "task",
        title: "Task due today",
        message: "Read chapter 2 is due today.",
        date: dayString(0),
        relatedId: "task-1",
        createdAt: 1000,
        read: false,
        dismissed: false
    }, overrides || {});
}

function walk(node, visit) {
    visit(node);
    (node.children || []).forEach(child => walk(child, visit));
}

function textOf(node) {
    let text = node.textContent || "";

    (node.children || []).forEach(child => {
        text += textOf(child);
    });

    return text;
}

function allMatches(root, predicate) {
    const found = [];

    walk(root, node => {
        if (predicate(node)) {
            found.push(node);
        }
    });

    return found;
}

function firstMatch(root, predicate) {
    let found = null;

    walk(root, node => {
        if (!found && predicate(node)) {
            found = node;
        }
    });

    return found;
}

function hasClass(node, className) {
    return String(node.className || "").split(/\s+/).filter(Boolean).includes(className);
}

function seedTasks(tasks) {
    return { [TASKS_KEY]: JSON.stringify(tasks) };
}

/* ----------------------------------------------------------
   Slice harness
   ---------------------------------------------------------- */

function makePage(options) {
    const settings = options || {};
    const store = new Map(Object.entries(settings.storage || {}));
    const failingWrites = new Set(settings.failWrites || []);
    const failingReads = new Set(settings.failReads || []);
    const documentListeners = {};
    const writes = [];

    function makeNode(tag) {
        return {
            tagName: String(tag).toUpperCase(),
            className: "",
            textContent: "",
            value: "",
            type: "",
            children: [],
            attributes: {},
            listeners: {},

            appendChild(child) {
                this.children.push(child);

                return child;
            },

            setAttribute(name, value) {
                this.attributes[name] = String(value);
            },

            getAttribute(name) {
                return Object.prototype.hasOwnProperty.call(this.attributes, name)
                    ? this.attributes[name]
                    : null;
            },

            addEventListener(name, handler) {
                this.listeners[name] = this.listeners[name] || [];
                this.listeners[name].push(handler);
            },

            click() {
                (this.listeners.click || []).forEach(handler => handler({ type: "click", target: this }));
            },

            focus() {},

            replaceChildren(...nodes) {
                this.children = nodes;
            }
        };
    }

    const body = makeNode("body");
    const document = {
        readyState: settings.readyState || "complete",
        visibilityState: "visible",
        body: body,
        getElementById: () => null,
        createElement: tag => makeNode(tag),
        addEventListener(type, handler) {
            documentListeners[type] = documentListeners[type] || [];
            documentListeners[type].push(handler);
        }
    };

    globalThis.localStorage = {
        getItem: key => {
            if (failingReads.has(key)) {
                throw new Error("storage read blocked for " + key);
            }

            return store.has(key) ? store.get(key) : null;
        },
        setItem: (key, value) => {
            if (failingWrites.has(key)) {
                const error = new Error("QuotaExceededError: no space left on this device");
                error.name = "QuotaExceededError";
                throw error;
            }

            writes.push(key);
            store.set(key, String(value));
        },
        removeItem: key => store.delete(key)
    };

    globalThis.document = document;
    globalThis.confirm = () => true;
    globalThis.escapeHTML = escapeHTML;
    globalThis.makeId = prefix => prefix + "-test";
    globalThis.startOfToday = startOfToday;
    globalThis.openStudy = () => {};
    globalThis.loadCourses = () => (settings.courses === undefined
        ? [{ id: "course-1", name: "Chemistry" }]
        : settings.courses);
    globalThis.loadAssessments = () => settings.assessments || [];
    globalThis.loadSessions = () => settings.sessions || [];

    const exports = [
        "assessmentReminderFor",
        "refreshNotifications",
        "loadNotifications",
        "readNotifications",
        "activeNotifications",
        "sortNotifications",
        "unreadNotificationCount",
        "markNotificationRead",
        "markAllNotificationsRead",
        "dismissNotification",
        "clearAllNotifications",
        "openNotifications",
        "startNotificationLifecycle",
        "refreshNotificationsWhenVisible",
        "loadTasks",
        "saveTasks",
        "loadNotifications",
        "NOTIFICATION_TYPES",
        "NOTIFICATION_SAVE_FAILED",
        "NOTIFICATION_READ_FAILED"
    ];

    const context = new Function(engineSource + "\nreturn {" + exports.join(", ") + "};")();

    return {
        context,
        body,
        document,
        writes,
        storage: {
            get: key => (store.has(key) ? store.get(key) : null),
            set: (key, value) => {
                store.set(key, String(value));
            }
        },
        raw(key) {
            return store.has(key) ? store.get(key) : null;
        },
        notifications() {
            const raw = store.get(NOTIFICATIONS_KEY);

            return raw ? JSON.parse(raw) : [];
        },
        text() {
            return textOf(body);
        },
        all(className) {
            return allMatches(body, node => hasClass(node, className));
        },
        buttonOrNull(label) {
            return firstMatch(
                body,
                node => node.tagName === "BUTTON" && textOf(node).trim() === label
            );
        },
        button(label) {
            const found = this.buttonOrNull(label);

            assert.ok(found, "the rendered screen must contain a button labelled " + JSON.stringify(label));

            return found;
        },
        click(node) {
            node.click();
        },
        failWrites(key) {
            failingWrites.add(key);
        },
        allowWrites(key) {
            failingWrites.delete(key);
        },
        failReads(key) {
            failingReads.add(key);
        },
        fireDocument(type) {
            (documentListeners[type] || []).slice().forEach(handler => handler({ type }));
        },
        listeners(type) {
            return (documentListeners[type] || []).slice();
        }
    };
}

/* ----------------------------------------------------------
   Assessment wording
   ---------------------------------------------------------- */

test("assessment reminders say the exact number of days for +1 through +7", () => {
    for (let offset = 1; offset <= 7; offset++) {
        const page = makePage({
            assessments: [assessmentRecord({ date: dayString(offset), time: "" })]
        });
        const reminder = page.context.assessmentReminderFor(assessmentRecord({
            date: dayString(offset),
            time: ""
        }));

        assert.ok(reminder, "a reminder is due for day +" + offset);

        const expected = offset === 1
            ? "Mock exam is tomorrow."
            : "Mock exam is in " + offset + " days. Time to plan your revision.";

        assert.equal(reminder.message, expected, "wording must match day +" + offset);
    }
});

/* ----------------------------------------------------------
   Duplicate handling
   ---------------------------------------------------------- */

test("duplicate source ids produce one active assessment reminder", () => {
    const duplicate = assessmentRecord({ id: "a1", date: dayString(3), time: "" });
    const page = makePage({
        assessments: [duplicate, Object.assign({}, duplicate)]
    });

    page.context.refreshNotifications();

    const stored = page.notifications().filter(item => item.type === "assessment");

    assert.equal(stored.length, 1);
    assert.equal(stored[0].id, "assessment:a1:3d");
});

test("duplicate stored reminders reconcile to one and keep read state", () => {
    const page = makePage({
        storage: Object.assign(seedTasks([taskRecord({ dueDate: dayString(0) })]), {
            [NOTIFICATIONS_KEY]: JSON.stringify([
                notificationRecord({ read: true, createdAt: 1000 }),
                notificationRecord({ read: true, createdAt: 2000 })
            ])
        })
    });

    page.context.refreshNotifications();

    const stored = page.notifications().filter(item => item.id === "task:task-1:today");

    assert.equal(stored.length, 1, "two stored copies become one");
    assert.equal(stored[0].read, true, "read state is preserved");
    assert.equal(stored[0].createdAt, 1000, "the earliest creation time is kept");
});

test("duplicate stored reminders do not hide an unread copy", () => {
    const page = makePage({
        storage: Object.assign(seedTasks([taskRecord({ dueDate: dayString(0) })]), {
            [NOTIFICATIONS_KEY]: JSON.stringify([
                notificationRecord({ read: true }),
                notificationRecord({ read: false })
            ])
        })
    });

    page.context.refreshNotifications();

    const stored = page.notifications().filter(item => item.id === "task:task-1:today");

    assert.equal(stored.length, 1);
    assert.equal(stored[0].read, false, "an unread copy must not be silently hidden");
});

test("a dismissed duplicate keeps the reminder dismissed", () => {
    const page = makePage({
        courses: [],
        storage: Object.assign(seedTasks([taskRecord({ dueDate: dayString(0) })]), {
            [NOTIFICATIONS_KEY]: JSON.stringify([
                notificationRecord({ read: true, dismissed: true }),
                notificationRecord({ read: false, dismissed: false })
            ])
        })
    });

    page.context.refreshNotifications();

    const stored = page.notifications().filter(item => item.id === "task:task-1:today");

    assert.equal(stored.length, 1);
    assert.equal(stored[0].dismissed, true, "dismissal is preserved");
    assert.equal(page.context.activeNotifications().length, 0);
});

test("refresh never modifies assessment, session, task or timetable source records", () => {
    const courses = [{ id: "course-1", name: "Chemistry" }];
    const assessments = [assessmentRecord({ id: "a9", date: dayString(2) })];
    const sessions = [{ id: "s1", courseId: "course-1", date: dayString(3), startTime: "09:00", duration: 60, status: "Completed" }];
    const tasks = [taskRecord({ dueDate: dayString(0) })];
    const timetable = [{ id: "e1", courseId: "course-1", day: "Monday", startTime: "09:00", endTime: "10:00" }];
    const page = makePage({
        courses: courses,
        assessments: assessments,
        sessions: sessions,
        storage: {
            "skolar.courses": JSON.stringify(courses),
            "skolar.assessments": JSON.stringify(assessments),
            "skolar.sessions": JSON.stringify(sessions),
            "skolar.timetable": JSON.stringify(timetable),
            [TASKS_KEY]: JSON.stringify(tasks)
        }
    });
    const before = {
        courses: page.raw("skolar.courses"),
        assessments: page.raw("skolar.assessments"),
        sessions: page.raw("skolar.sessions"),
        timetable: page.raw("skolar.timetable"),
        tasks: page.raw(TASKS_KEY)
    };

    page.context.refreshNotifications();

    assert.equal(page.raw("skolar.courses"), before.courses);
    assert.equal(page.raw("skolar.assessments"), before.assessments);
    assert.equal(page.raw("skolar.sessions"), before.sessions);
    assert.equal(page.raw("skolar.timetable"), before.timetable);
    assert.equal(page.raw(TASKS_KEY), before.tasks);
});

/* ----------------------------------------------------------
   Motivation
   ---------------------------------------------------------- */

test("motivation is one daily reminder, stored read and excluded from unread counts", () => {
    const page = makePage({ courses: [{ id: "course-1", name: "Chemistry" }] });

    page.context.refreshNotifications();

    const motivations = page.notifications().filter(item => item.type === "motivation");

    assert.equal(motivations.length, 1);
    assert.equal(motivations[0].read, true, "motivation is automatically marked read");
    assert.equal(page.context.unreadNotificationCount(), 0, "motivation does not increase the unread count");
});

test("an old unread motivation reminder is marked read on refresh and never counts as unread", () => {
    const today = dayString(0);
    const page = makePage({
        courses: [{ id: "course-1", name: "Chemistry" }],
        storage: {
            [NOTIFICATIONS_KEY]: JSON.stringify([
                notificationRecord({
                    id: "motivation:" + today,
                    type: "motivation",
                    title: "A little encouragement",
                    message: "Small progress is still progress.",
                    date: today,
                    relatedId: "",
                    read: false
                })
            ])
        }
    });

    assert.equal(page.context.unreadNotificationCount(), 0, "unread count ignores motivation even before refresh");

    page.context.refreshNotifications();

    const stored = page.notifications().filter(item => item.type === "motivation");

    assert.equal(stored.length, 1);
    assert.equal(stored[0].read, true);
    assert.equal(page.context.unreadNotificationCount(), 0);
});

test("motivation always sorts after task, assessment and session reminders", () => {
    const page = makePage({
        storage: {
            [NOTIFICATIONS_KEY]: JSON.stringify([
                notificationRecord({
                    id: "motivation:1999-01-01",
                    type: "motivation",
                    date: "1999-01-01",
                    read: true
                }),
                notificationRecord({ id: "task:t1:today", type: "task", date: dayString(0), read: true }),
                notificationRecord({ id: "assessment:a1:1d", type: "assessment", date: dayString(1), read: false }),
                notificationRecord({ id: "session:s1:upcoming", type: "session", date: dayString(2), read: true })
            ])
        }
    });

    const sorted = page.context.activeNotifications();
    const last = sorted[sorted.length - 1];

    assert.equal(last.type, "motivation", "motivation is last even with the earliest date");
    assert.ok(sorted.slice(0, -1).every(item => item.type !== "motivation"));
});

test("the reminder screen shows no unread count for a read motivation reminder", () => {
    const page = makePage({ courses: [{ id: "course-1", name: "Chemistry" }] });

    page.context.openNotifications();

    assert.match(page.text(), /No unread reminders/);
    assert.equal(page.buttonOrNull("Mark all as read"), null);
});

/* ----------------------------------------------------------
   Refresh lifecycle
   ---------------------------------------------------------- */

test("initial load refreshes after DOMContentLoaded when the document is still loading", () => {
    const page = makePage({
        readyState: "loading",
        storage: seedTasks([taskRecord({ dueDate: dayString(0) })])
    });

    page.context.startNotificationLifecycle();

    assert.equal(page.raw(NOTIFICATIONS_KEY), null, "no write before the DOM is ready");
    assert.equal(page.listeners("DOMContentLoaded").length, 1);
    assert.equal(page.listeners("visibilitychange").length, 1);

    page.fireDocument("DOMContentLoaded");

    assert.equal(page.notifications().filter(item => item.id === "task:task-1:today").length, 1);
});

test("initial load refreshes immediately when the document is already complete", () => {
    const page = makePage({
        readyState: "complete",
        storage: seedTasks([taskRecord({ dueDate: dayString(0) })])
    });

    page.context.startNotificationLifecycle();

    assert.equal(page.notifications().filter(item => item.id === "task:task-1:today").length, 1);
});

test("becoming visible refreshes, while hidden changes do not", () => {
    const assessments = [];
    const page = makePage({
        readyState: "loading",
        assessments: assessments,
        storage: seedTasks([taskRecord({ dueDate: dayString(0) })])
    });

    page.context.startNotificationLifecycle();
    page.fireDocument("DOMContentLoaded");

    assessments.push(assessmentRecord({ id: "a2", date: dayString(2) }));

    page.document.visibilityState = "hidden";
    page.fireDocument("visibilitychange");

    assert.equal(
        page.notifications().filter(item => item.type === "assessment").length,
        0,
        "a hidden document does not refresh"
    );

    page.document.visibilityState = "visible";
    page.fireDocument("visibilitychange");

    assert.equal(
        page.notifications().filter(item => item.id === "assessment:a2:3d").length,
        1,
        "a visible document refreshes"
    );
});

test("the reminder lifecycle uses no polling interval and is wired at page load", () => {
    assert.equal(engineSource.includes("setInterval"), false, "no polling timer");
    assert.match(pageScript, /\n {8}startNotificationLifecycle\(\);/);
});

/* ----------------------------------------------------------
   Storage failures
   ---------------------------------------------------------- */

test("a refused mark-as-read stays unread, shows a calm alert and clears after a retry", () => {
    const page = makePage({ storage: seedTasks([taskRecord({ dueDate: dayString(0) })]) });

    page.context.openNotifications();

    const before = page.raw(NOTIFICATIONS_KEY);

    page.failWrites(NOTIFICATIONS_KEY);
    page.click(page.button("Mark as read"));

    assert.equal(page.raw(NOTIFICATIONS_KEY), before, "storage is unchanged on failure");
    assert.equal(page.notifications()[0].read, false);
    assert.ok(page.all("notification-card").some(card => hasClass(card, "unread")));
    assert.ok(page.buttonOrNull("Mark as read"), "the unsaved action is still offered");
    assert.match(page.text(), new RegExp(page.context.NOTIFICATION_SAVE_FAILED.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));

    const alert = page.all("notification-error")[0];

    assert.ok(alert, "the error is visible on the reminder screen");
    assert.equal(alert.getAttribute("role"), "alert");

    page.allowWrites(NOTIFICATIONS_KEY);
    page.click(page.button("Mark as read"));

    assert.equal(page.notifications()[0].read, true);
    assert.equal(page.text().includes(page.context.NOTIFICATION_SAVE_FAILED), false, "a saved retry clears the alert");
});

test("a refused dismiss keeps the reminder active and shows the alert", () => {
    const page = makePage({ courses: [], storage: seedTasks([taskRecord({ dueDate: dayString(0) })]) });

    page.context.openNotifications();

    const before = page.raw(NOTIFICATIONS_KEY);

    page.failWrites(NOTIFICATIONS_KEY);
    page.click(page.button("Dismiss"));

    assert.equal(page.raw(NOTIFICATIONS_KEY), before);
    assert.equal(page.notifications()[0].dismissed, false);
    assert.equal(page.all("notification-card").length, 1);
    assert.match(page.text(), /could not be saved/i);
});

test("mark all and clear all do not claim success when the write fails", () => {
    const markPage = makePage({
        storage: Object.assign(seedTasks([taskRecord({ dueDate: dayString(0) })]), {
            [NOTIFICATIONS_KEY]: JSON.stringify([
                notificationRecord(),
                notificationRecord({ id: "assessment:a1:1d", type: "assessment", date: dayString(1) })
            ])
        })
    });

    markPage.context.openNotifications({
        skipRefresh: true
    });

    const markBefore = markPage.raw(NOTIFICATIONS_KEY);

    markPage.failWrites(NOTIFICATIONS_KEY);
    markPage.click(markPage.button("Mark all as read"));

    assert.equal(markPage.raw(NOTIFICATIONS_KEY), markBefore);
    assert.deepEqual(markPage.notifications().map(item => item.read), [false, false]);
    assert.match(markPage.text(), /could not be saved/i);

    const clearPage = makePage({
        storage: Object.assign(seedTasks([taskRecord({ dueDate: dayString(0) })]), {
            [NOTIFICATIONS_KEY]: JSON.stringify([notificationRecord()])
        })
    });

    clearPage.context.openNotifications({ skipRefresh: true });

    const clearBefore = clearPage.raw(NOTIFICATIONS_KEY);

    clearPage.failWrites(NOTIFICATIONS_KEY);
    clearPage.click(clearPage.button("Clear all"));

    assert.equal(clearPage.raw(NOTIFICATIONS_KEY), clearBefore);
    assert.equal(clearPage.notifications()[0].dismissed, false);
    assert.equal(clearPage.all("notification-card").length, 1);
    assert.match(clearPage.text(), /could not be saved/i);
});

test("a storage read failure never overwrites existing reminder data", () => {
    const original = JSON.stringify([notificationRecord()]);
    const page = makePage({
        storage: {
            [TASKS_KEY]: JSON.stringify([taskRecord({ dueDate: dayString(0) })]),
            [NOTIFICATIONS_KEY]: original
        },
        failReads: [NOTIFICATIONS_KEY],
        failWrites: [NOTIFICATIONS_KEY]
    });

    assert.deepEqual(page.context.loadNotifications(), []);
    assert.deepEqual(page.context.refreshNotifications(), []);
    assert.equal(page.raw(NOTIFICATIONS_KEY), original, "refresh must not write an empty list after a read failure");

    page.context.openNotifications();

    assert.equal(page.raw(NOTIFICATIONS_KEY), original);
    assert.match(page.text(), /could not be read/i);
    assert.equal(page.all("notification-error").length, 1);

    page.context.clearAllNotifications();

    assert.equal(page.raw(NOTIFICATIONS_KEY), original, "clear must not replace data it could not read");
});

test("notification write failure does not interrupt an unrelated task save or refresh", () => {
    const page = makePage({ storage: seedTasks([taskRecord({ dueDate: dayString(0) })]) });

    page.context.refreshNotifications();
    page.failWrites(NOTIFICATIONS_KEY);

    assert.doesNotThrow(() => page.context.refreshNotifications());

    const tasks = page.context.loadTasks();

    tasks[0].status = "Done";
    tasks[0].completedAt = 5000;

    assert.equal(page.context.saveTasks(tasks), true, "the task save still succeeds");
    assert.equal(JSON.parse(page.raw(TASKS_KEY))[0].status, "Done");
    assert.equal(page.notifications()[0].read, false, "the failed reminder write did not alter the saved reminder");
});

/* ----------------------------------------------------------
   Copy
   ---------------------------------------------------------- */

test("the Study hub description names tasks, assessments and sessions", () => {
    const hubStart = pageScript.indexOf("function openStudy()");
    const hubEnd = pageScript.indexOf("const COURSES_KEY", hubStart);
    const hub = pageScript.slice(hubStart, hubEnd);

    assert.match(hub, /Tasks, assessment deadlines and planned sessions, in one calm list\./);
});

test("the Reminders heading and empty state name tasks without claiming timetable reminders", () => {
    const page = makePage({ courses: [], storage: {} });

    page.context.openNotifications();

    const text = page.text();

    assert.match(text, /Reminders for tasks and study/);
    assert.match(text, /Tasks, assessment deadlines, planned sessions/);
    assert.match(text, /when a task is due, an assessment gets close or a study session is planned/);
    assert.match(text, /Timetable class reminders are not included yet\./);
});

/* ----------------------------------------------------------
   Backup restore followed by immediate reconciliation
   ---------------------------------------------------------- */

function restorePage(initial) {
    const map = new Map(Object.entries(initial || {}));

    function makeElement() {
        return {
            innerHTML: "",
            className: "",
            textContent: "",
            value: "",
            focus() {}
        };
    }

    const elementStore = {};

    const elements = new Proxy(elementStore, {
        get(target, name) {
            if (typeof name !== "string") {
                return target[name];
            }

            if (!(name in target)) {
                target[name] = makeElement();
            }

            return target[name];
        }
    });

    const fakeDocument = {
        readyState: "complete",
        visibilityState: "visible",
        body: {
            innerHTML: "",
            style: null,
            appendChild() {},
            removeChild() {},
            replaceChildren() {}
        },
        documentElement: null,
        getElementById(id) {
            return elements[id];
        },
        createElement() {
            return { setAttribute() {}, appendChild() {}, addEventListener() {} };
        },
        addEventListener() {}
    };

    const storage = {
        getItem: key => (map.has(key) ? map.get(key) : null),
        setItem: (key, value) => map.set(key, String(value)),
        removeItem: key => map.delete(key)
    };

    const context = vm.createContext({
        document: fakeDocument,
        localStorage: storage,
        confirm: () => true,
        console: console,
        setTimeout: fn => {
            fn();
            return 1;
        }
    });

    const inlineSource = pageScript.replace(/^<script>\s*/, "").replace(/\s*<\/script>$/, "");

    vm.runInContext(fs.readFileSync(path.join(root, "backup.js"), "utf8"), context, { filename: "backup.js" });
    vm.runInContext(inlineSource, context, { filename: "index.html#inline" });

    return {
        context,
        storage,
        raw: key => (map.has(key) ? map.get(key) : null)
    };
}

test("a successful restore refreshes reminders immediately against the restored data", async () => {
    const page = restorePage();
    const backupText = JSON.stringify({
        format: "skolar-backup",
        version: 1,
        data: {
            "skolar.courses": [{ id: "course-9", name: "Biology" }],
            "skolar.topics": { "course-9": [] },
            "skolar.assessments": [assessmentRecord({ id: "a9", courseId: "course-9", name: "Quiz", date: dayString(2), time: "" })],
            "skolar.sessions": [],
            "skolar.tasks": [taskRecord({ id: "task-9", title: "Read notes", dueDate: dayString(0) })],
            "skolar.timetable": [],
            "skolar.revisionCourses": [],
            "skolar.notifications": [],
            "skolar.chatHistory": [],
            "skolar.wisdomFavourites": []
        }
    });

    const previewed = await page.context.previewBackupRestore({
        files: [{
            name: "skolar-backup-restore.json",
            size: backupText.length,
            text: async () => backupText
        }]
    });

    assert.equal(previewed, true);
    assert.equal(page.context.confirmBackupRestore(), true);

    const stored = JSON.parse(page.raw(NOTIFICATIONS_KEY));
    const assessment = stored.find(item => item.id === "assessment:a9:3d");
    const task = stored.find(item => item.id === "task:task-9:today");
    const motivation = stored.find(item => item.type === "motivation");

    assert.ok(assessment, "the restored assessment reminder is reconciled immediately");
    assert.equal(assessment.message, "Quiz is in 2 days. Time to plan your revision.");
    assert.ok(task, "the restored task reminder is reconciled immediately");
    assert.ok(motivation, "the daily motivation reminder is generated for the restored courses");
    assert.equal(motivation.read, true);
});
