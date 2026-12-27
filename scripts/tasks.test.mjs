/* ============================================================
   Tasks

   Three kinds of test live here:

   1. Source-level wiring: the home card and the Study hub must both name a
      function the page actually defines.
   2. Behaviour: the Tasks block and the notification engine are sliced out of
      index.html and run in a small DOM double, so the real store, the real
      validation and the real reminder generation are exercised - not copies
      of them. Only helpers the Tasks block borrows from elsewhere in the page
      (escapeHTML, makeId, startOfToday) and the Study loaders are supplied
      here, because they belong to code this file is not testing.
   3. Backup integration: backup.js is loaded for real and tasks are taken
      through export, validation and restore.

   Every test works on its own page and its own storage, so order never
   matters.
   ============================================================ */

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const SkolarBackup = require("../backup.js");

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const pageScript = html.slice(html.indexOf("<script>"), html.lastIndexOf("</script>"));

const TASKS_KEY = "skolar.tasks";
const NOTIFICATIONS_KEY = "skolar.notifications";

/* ----------------------------------------------------------
   Slicing the page
   ---------------------------------------------------------- */

const tasksAnchor = pageScript.indexOf('const TASKS_KEY = "skolar.tasks";');

assert.ok(tasksAnchor > 0, "index.html must define the Tasks block");

/* The block opens with the banner comment above the constants, and runs to the
   reminders section, whose functions the Tasks block calls. */
const sliceStart = pageScript.lastIndexOf("/*", tasksAnchor);
const sliceEnd = pageScript.indexOf("let pendingBackupRestore", tasksAnchor);

assert.ok(sliceEnd > sliceStart, "the reminder engine and its renderer must follow the Tasks block");

/* index.html declares the reminder key above the Tasks block, so the slice does
   not carry it. Everything else the sliced code reads is defined in the slice. */
const pageConstants = 'const NOTIFICATIONS_KEY = "skolar.notifications";';

const engineSource = pageConstants + "\n" + pageScript.slice(sliceStart, sliceEnd);

/* The slice must contain both halves of the reminder path: the Tasks block that
   generates task reminders and the engine that collects them. */
assert.match(engineSource, /function taskReminderFor\(/);
assert.match(engineSource, /function desiredTaskNotifications\(/);
assert.match(engineSource, /function refreshNotifications\(/);
assert.match(engineSource, /function notificationCard\(/, "the rendered reminder card belongs in the slice");
assert.match(engineSource, /function openNotifications\(/, "the reminder screen belongs in the slice");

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

/* A YYYY-MM-DD string `offset` days from today, in local time. */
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

/* Reads every node in a rendered tree, in document order. */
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

function firstMatch(node, predicate) {
    let found = null;

    walk(node, candidate => {
        if (!found && predicate(candidate)) {
            found = candidate;
        }
    });

    return found;
}

function allMatches(node, predicate) {
    const found = [];

    walk(node, candidate => {
        if (predicate(candidate)) {
            found.push(candidate);
        }
    });

    return found;
}

function hasClass(node, className) {
    return String(node.className || "").split(/\s+/).filter(Boolean).includes(className);
}

/* Builds the page: a fresh storage double, a DOM tree that accepts the nodes
   the Tasks and reminder views build, and the real code under test. The double
   records listeners rather than parsing HTML, so clicking a rendered button
   calls the handler the browser would call - which is how the hostile-id tests
   reach the real code path. */
function makePage(options) {
    const settings = options || {};
    const store = new Map(Object.entries(settings.storage || {}));
    const failures = new Set();
    const registry = new Map();
    let idCounter = 0;

    function registerTree(node) {
        if (!node) {
            return;
        }

        if (node.attributes && node.attributes.id) {
            registry.set(node.attributes.id, node);
        }

        (node.children || []).forEach(registerTree);
    }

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

                if (name === "id") {
                    registry.set(String(value), this);
                }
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
                registry.clear();
                this.children = nodes;
                nodes.forEach(registerTree);
            }
        };
    }

    const body = makeNode("body");

    globalThis.localStorage = {
        getItem: key => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => {
            if (failures.has(key)) {
                const error = new Error("QuotaExceededError: no space left on this device");
                error.name = "QuotaExceededError";
                throw error;
            }

            store.set(key, String(value));
        },
        removeItem: key => store.delete(key)
    };

    globalThis.document = {
        body: body,
        getElementById: id => (registry.has(id) ? registry.get(id) : null),
        createElement: tag => makeNode(tag)
    };

    let confirmAnswer = settings.confirm === undefined ? true : settings.confirm;

    globalThis.confirm = () => confirmAnswer;

    globalThis.escapeHTML = escapeHTML;
    globalThis.makeId = prefix => prefix + "-test-" + (++idCounter);
    globalThis.startOfToday = startOfToday;
    globalThis.openStudy = () => {};

    /* The Study loaders are other features; these tests supply them so the
       reminder engine can be exercised without the Study screens. */
    globalThis.loadCourses = () => (settings.courses === undefined
        ? [{ id: "course-1", name: "Chemistry" }]
        : settings.courses);
    globalThis.loadAssessments = () => settings.assessments || [];
    globalThis.loadSessions = () => settings.sessions || [];

    const exports = [
        "openTasks",
        "openTask",
        "openTaskForm",
        "saveTask",
        "setTaskStatus",
        "deleteTask",
        "loadTasks",
        "saveTasks",
        "storeTasks",
        "repairTaskRecords",
        "taskProblems",
        "taskReminderFor",
        "desiredTaskNotifications",
        "sortTasks",
        "formatTaskDue",
        "taskDueDays",
        "refreshNotifications",
        "loadNotifications",
        "openNotifications",
        "activeNotifications",
        "notificationCard",
        "dismissNotification",
        "markNotificationRead",
        "TASKS_KEY",
        "TASK_STATUSES",
        "TASK_PRIORITIES",
        "TASK_TITLE_MAX",
        "TASK_DESCRIPTION_MAX",
        "TASK_REMINDER_WINDOW_DAYS",
        "TASK_SAVE_FAILED",
        "TASK_UPDATE_FAILED",
        "TASK_DELETE_FAILED",
        "NOTIFICATION_TYPES"
    ];

    const context = new Function(engineSource + "\nreturn {" + exports.join(", ") + "};")();

    return {
        context: context,
        storage: {
            get: key => (store.has(key) ? store.get(key) : null),
            set: (key, value) => {
                store.set(key, String(value));
            }
        },
        body: body,

        /* All text currently on screen. */
        text() {
            return textOf(body);
        },

        /* Every node carrying a class, e.g. "task-card" or "notification-card". */
        all(className) {
            return allMatches(body, node => hasClass(node, className));
        },

        /* The one button whose visible label matches. */
        button(label) {
            const found = firstMatch(
                body,
                node => node.tagName === "BUTTON" && textOf(node).trim() === label
            );

            assert.ok(found, "the rendered screen must contain a button labelled " + JSON.stringify(label));

            return found;
        },

        buttonOrNull(label) {
            return firstMatch(
                body,
                node => node.tagName === "BUTTON" && textOf(node).trim() === label
            );
        },

        /* Every rendered node, so a test can prove that none carries an inline
           handler or a task id in an attribute. */
        nodes() {
            const found = [];

            walk(body, node => found.push(node));

            return found;
        },

        click(node) {
            node.click();
        },

        raw(key) {
            return store.has(key) ? store.get(key) : null;
        },

        tasks() {
            const raw = store.get(TASKS_KEY);

            return raw ? JSON.parse(raw) : null;
        },

        notifications() {
            const raw = store.get(NOTIFICATIONS_KEY);

            return raw ? JSON.parse(raw) : [];
        },

        taskNotifications() {
            return this.notifications().filter(item => item.type === "task");
        },

        /* Makes the browser refuse every write to one key, the way a full
           device does. */
        failWrites(key) {
            failures.add(key);
        },

        allowWrites(key) {
            failures.delete(key);
        },

        setValue(id, value) {
            const node = globalThis.document.getElementById(id);

            assert.ok(node, "the rendered form must contain #" + id);
            node.value = value;
        },

        elementText(id) {
            const node = globalThis.document.getElementById(id);

            return node ? node.textContent : null;
        },

        setConfirm(answer) {
            confirmAnswer = answer;
        },

        /* Fills the task form the way a student would, then saves. */
        submit(fields, taskId) {
            this.context.openTaskForm(taskId || "");

            this.setValue("task-title", fields.title === undefined ? "" : fields.title);
            this.setValue("task-description", fields.description || "");
            this.setValue("task-due", fields.dueDate || "");
            this.setValue("task-priority", fields.priority || "Medium");
            this.setValue("task-status", fields.status || "To do");

            return this.context.saveTask(taskId || "");
        }
    };
}

function seedTasks(tasks) {
    return { [TASKS_KEY]: JSON.stringify(tasks) };
}

/* ----------------------------------------------------------
   Wiring: home card and Study hub
   ---------------------------------------------------------- */

function featureCards() {
    const open = html.indexOf('<section class="feature-grid">');
    const close = html.indexOf("</section>", open);

    return [...html.slice(open, close).matchAll(/<button class="feature-card"([^>]*)>([\s\S]*?)<\/button>/g)]
        .map(match => ({
            attributes: match[1],
            title: (match[2].match(/<span class="feature-title">([\s\S]*?)<\/span>/) || [])[1],
            handler: (match[1].match(/onclick="([^"]+)"/) || [])[1] || null
        }));
}

test("the home Tasks card opens the Tasks screen", () => {
    const card = featureCards().find(item => item.title === "Tasks");

    assert.ok(card, "the home grid must keep its Tasks card");
    assert.equal(card.handler, "openTasks()", "the Tasks card must navigate, not sit there doing nothing");
});

test("the Study hub offers Tasks alongside the sections it already had", () => {
    const hubStart = pageScript.indexOf("function openStudy()");
    const hubEnd = pageScript.indexOf("const COURSES_KEY", hubStart);
    const hub = pageScript.slice(hubStart, hubEnd);

    assert.match(hub, /onclick="openTasks\(\)"/);
    assert.match(hub, /study-option-title">Tasks/);

    for (const existing of [
        "openToday()",
        "openCourses()",
        "openRevision()",
        "openAssessments()",
        "openProgress()",
        "openPlanner()",
        "openTimetable()",
        "openRevisionGenerator()",
        "openJournal()",
        "openNotifications()",
        "openBackup()"
    ]) {
        assert.ok(hub.includes(existing), "the hub must still offer " + existing);
    }
});

test("openTasks is a top-level function in the page script", () => {
    assert.match(
        pageScript,
        /^ {8}function openTasks\([^)]*\) \{$/m,
        "the home card and the hub tile call it from the global scope"
    );
});

/* ----------------------------------------------------------
   Storage
   ---------------------------------------------------------- */

test("an empty browser has no tasks", () => {
    const page = makePage();

    assert.deepEqual(page.context.loadTasks(), []);
});

test("unreadable task storage is treated as empty instead of breaking the page", () => {
    const page = makePage({ storage: { [TASKS_KEY]: "{not json" } });

    assert.deepEqual(page.context.loadTasks(), []);
});

test("task storage that is not an array is treated as empty", () => {
    const page = makePage({ storage: { [TASKS_KEY]: JSON.stringify({ title: "one task" }) } });

    assert.deepEqual(page.context.loadTasks(), []);
});

test("odd fields are normalised and every kept task gets a usable id", () => {
    const page = makePage({
        storage: seedTasks([
            null,
            "not a task",
            [1, 2, 3],
            { title: "no id at all" },
            { id: 42, title: "numeric id" },
            {
                id: "task-keep",
                title: "  Read chapter 2  ",
                description: 7,
                dueDate: "2026-02-31",
                priority: "Urgent",
                status: "Blocked"
            },
            { id: "task-empty-title", title: "   " }
        ])
    });

    const tasks = page.context.loadTasks();

    assert.equal(tasks.length, 4, "only records with nothing usable in them are dropped");
    assert.deepEqual(tasks.map(task => task.id), ["task-recovered-4", "42", "task-keep", "task-empty-title"]);
    assert.equal(tasks[0].title, "no id at all", "a record with content keeps it under a recovered id");
    assert.equal(tasks[1].title, "numeric id", "a numeric id is kept as its text form");
    assert.equal(tasks[2].title, "Read chapter 2", "titles are trimmed");
    assert.equal(tasks[2].description, "", "a non-text description becomes empty");
    assert.equal(tasks[2].dueDate, "", "an impossible date is not kept");
    assert.equal(tasks[2].priority, "Medium", "an unknown priority falls back to Medium");
    assert.equal(tasks[2].status, "To do", "an unknown status falls back to To do");
    assert.equal(tasks[3].title, "Untitled task", "a blank title still renders as something");

    const stored = JSON.parse(page.raw(TASKS_KEY));

    assert.equal(stored.length, 4, "records that cannot be repaired are removed from storage");
    assert.equal(stored.some(task => task === null || typeof task !== "object"), false);
});

test("saved tasks read back unchanged", () => {
    const page = makePage();
    const tasks = [
        taskRecord({ id: "task-a", title: "Past paper", dueDate: dayString(2), priority: "High" }),
        taskRecord({ id: "task-b", title: "Flashcards", status: "In progress" })
    ];

    page.context.saveTasks(tasks);

    assert.deepEqual(page.context.loadTasks(), tasks);
    assert.equal(page.raw(TASKS_KEY), JSON.stringify(tasks));
});

test("task storage is a key of its own, separate from sessions and assessments", () => {
    const page = makePage({
        storage: {
            "skolar.sessions": JSON.stringify([{ id: "session-1", status: "Planned" }]),
            "skolar.assessments": JSON.stringify([{ id: "assessment-1", name: "Mock exam" }])
        }
    });

    const sessionsBefore = page.raw("skolar.sessions");
    const assessmentsBefore = page.raw("skolar.assessments");

    page.context.saveTasks([taskRecord()]);

    assert.equal(page.context.TASKS_KEY, "skolar.tasks");
    assert.equal(page.raw("skolar.sessions"), sessionsBefore);
    assert.equal(page.raw("skolar.assessments"), assessmentsBefore);
    assert.equal(page.tasks().length, 1);
});

/* ----------------------------------------------------------
   Validation
   ---------------------------------------------------------- */

function draft(overrides) {
    return Object.assign({
        title: "Read chapter 2",
        description: "",
        dueDate: "",
        priority: "Medium",
        status: "To do"
    }, overrides || {});
}

test("a task without a title is refused", () => {
    const page = makePage();

    assert.equal(page.context.taskProblems(draft({ title: "" })).length, 1);
    assert.match(page.context.taskProblems(draft({ title: "   " }))[0], /title/i);
    assert.equal(page.context.taskProblems(draft({ title: undefined })).length, 1);
});

test("a title longer than the limit is refused", () => {
    const page = makePage();
    const max = page.context.TASK_TITLE_MAX;

    assert.deepEqual(page.context.taskProblems(draft({ title: "a".repeat(max) })), []);
    assert.match(page.context.taskProblems(draft({ title: "a".repeat(max + 1) }))[0], /characters or fewer/);
});

test("a description longer than the limit is refused", () => {
    const page = makePage();
    const max = page.context.TASK_DESCRIPTION_MAX;

    assert.deepEqual(page.context.taskProblems(draft({ description: "b".repeat(max) })), []);
    assert.match(page.context.taskProblems(draft({ description: "b".repeat(max + 1) }))[0], /description/i);
});

test("an impossible or malformed due date is refused", () => {
    const page = makePage();

    for (const bad of ["2026-02-31", "2026-13-01", "2026-1-5", "tomorrow", "05/10/2026"]) {
        const problems = page.context.taskProblems(draft({ dueDate: bad }));

        assert.equal(problems.length, 1, bad + " must be refused");
        assert.match(problems[0], /due date/i);
    }
});

test("a real due date and an empty due date are both accepted", () => {
    const page = makePage();

    assert.deepEqual(page.context.taskProblems(draft({ dueDate: "2026-02-28" })), []);
    assert.deepEqual(page.context.taskProblems(draft({ dueDate: "" })), []);
});

test("an unknown priority or status is refused", () => {
    const page = makePage();

    assert.match(page.context.taskProblems(draft({ priority: "Urgent" }))[0], /Low, Medium or High/);
    assert.match(page.context.taskProblems(draft({ status: "Blocked" }))[0], /To do, In progress or Done/);
});

test("a complete draft has no problems", () => {
    const page = makePage();

    assert.deepEqual(page.context.TASK_STATUSES, ["To do", "In progress", "Done"]);
    assert.deepEqual(page.context.TASK_PRIORITIES, ["Low", "Medium", "High"]);
    assert.deepEqual(page.context.taskProblems(draft({ dueDate: dayString(1), priority: "High" })), []);
});

/* ----------------------------------------------------------
   Creating, editing, completing and deleting
   ---------------------------------------------------------- */

test("saving a new task stores it with an id, timestamps and the chosen fields", () => {
    const page = makePage();
    const before = Date.now();

    const saved = page.submit({
        title: "  Finish the past paper  ",
        description: "Questions 1 to 12",
        dueDate: dayString(2),
        priority: "High",
        status: "In progress"
    });

    assert.equal(saved, true);

    const tasks = page.tasks();

    assert.equal(tasks.length, 1);
    assert.equal(tasks[0].id, "task-test-1");
    assert.equal(tasks[0].title, "Finish the past paper", "the title is trimmed before storing");
    assert.equal(tasks[0].description, "Questions 1 to 12");
    assert.equal(tasks[0].dueDate, dayString(2));
    assert.equal(tasks[0].priority, "High");
    assert.equal(tasks[0].status, "In progress");
    assert.equal(tasks[0].completedAt, 0, "an unfinished task has no completion time");
    assert.ok(tasks[0].createdAt >= before);
    assert.equal(tasks[0].updatedAt, tasks[0].createdAt);
});

test("a task saved as Done records when it was completed", () => {
    const page = makePage();

    page.submit({ title: "Quick win", status: "Done" });

    const task = page.tasks()[0];

    assert.equal(task.status, "Done");
    assert.ok(task.completedAt > 0);
});

test("a rejected task stores nothing and explains why", () => {
    const page = makePage();

    const saved = page.submit({ title: "   " });

    assert.equal(saved, false);
    assert.equal(page.raw(TASKS_KEY), null, "nothing may be written when validation fails");
    assert.match(page.elementText("task-error"), /title/i);
});

test("a rejected due date stores nothing", () => {
    const page = makePage({ storage: seedTasks([taskRecord()]) });
    const before = page.raw(TASKS_KEY);

    const saved = page.submit({ title: "Read chapter 3", dueDate: "2026-02-31" });

    assert.equal(saved, false);
    assert.equal(page.raw(TASKS_KEY), before);
    assert.match(page.elementText("task-error"), /due date/i);
});

test("editing a task keeps its id and creation time and updates the rest", () => {
    const page = makePage({ storage: seedTasks([taskRecord()]) });

    const saved = page.submit({
        title: "Read chapter 3",
        description: "Pages 20-40",
        dueDate: dayString(1),
        priority: "Low",
        status: "In progress"
    }, "task-1");

    assert.equal(saved, true);

    const tasks = page.tasks();

    assert.equal(tasks.length, 1);
    assert.equal(tasks[0].id, "task-1");
    assert.equal(tasks[0].title, "Read chapter 3");
    assert.equal(tasks[0].description, "Pages 20-40");
    assert.equal(tasks[0].dueDate, dayString(1));
    assert.equal(tasks[0].priority, "Low");
    assert.equal(tasks[0].status, "In progress");
    assert.equal(tasks[0].createdAt, 1000, "the original creation time is kept");
    assert.ok(tasks[0].updatedAt > 1000, "the edit is stamped");
});

test("editing a task that no longer exists falls back to the list without writing", () => {
    const page = makePage();
    const saved = page.submit({ title: "Ghost task" }, "task-missing");

    assert.equal(saved, false);
    assert.equal(page.raw(TASKS_KEY), null);
    assert.match(page.text(), /✅ Tasks/);
});

test("marking a task done stamps it, and reopening clears the stamp", () => {
    const page = makePage({ storage: seedTasks([taskRecord()]) });

    page.context.setTaskStatus("task-1", "Done");

    let task = page.tasks()[0];

    assert.equal(task.status, "Done");
    assert.ok(task.completedAt > 0);

    page.context.setTaskStatus("task-1", "To do");

    task = page.tasks()[0];

    assert.equal(task.status, "To do");
    assert.equal(task.completedAt, 0, "a reopened task is not still marked finished");
});

test("an unknown status is ignored rather than written", () => {
    const page = makePage({ storage: seedTasks([taskRecord()]) });
    const before = page.raw(TASKS_KEY);

    page.context.setTaskStatus("task-1", "Blocked");

    assert.equal(page.raw(TASKS_KEY), before);
});

test("deleting a task removes exactly that task", () => {
    const page = makePage({
        storage: seedTasks([
            taskRecord({ id: "task-1", title: "First" }),
            taskRecord({ id: "task-2", title: "Second" })
        ])
    });

    page.context.deleteTask("task-1");

    const tasks = page.tasks();

    assert.equal(tasks.length, 1);
    assert.equal(tasks[0].id, "task-2");
});

test("declining the delete confirmation keeps the task", () => {
    const page = makePage({ storage: seedTasks([taskRecord()]), confirm: false });

    page.context.deleteTask("task-1");

    assert.equal(page.tasks().length, 1);
});

/* ----------------------------------------------------------
   The list and the detail view
   ---------------------------------------------------------- */

test("an empty task list says so and offers the first task", () => {
    const page = makePage();

    page.context.openTasks();

    assert.match(page.text(), /No tasks yet/);
    assert.match(page.text(), /＋ Add your first task/);
    assert.ok(page.all("summary-label").some(node => node.textContent === "Open tasks"));
});

test("tasks are grouped by how close their due date is", () => {
    const page = makePage({
        storage: seedTasks([
            taskRecord({ id: "overdue", title: "Late thing", dueDate: dayString(-2) }),
            taskRecord({ id: "today", title: "Today thing", dueDate: dayString(0) }),
            taskRecord({ id: "soon", title: "Soon thing", dueDate: dayString(3) }),
            taskRecord({ id: "later", title: "Later thing", dueDate: dayString(30) }),
            taskRecord({ id: "undated", title: "Someday thing" }),
            taskRecord({ id: "done", title: "Done thing", status: "Done", completedAt: 2000 })
        ])
    });

    page.context.openTasks();

    const order = ["Overdue", "Today", "Next 7 days", "Later", "No due date", "Done"];

    assert.deepEqual(
        page.all("list-heading").map(node => node.textContent),
        order,
        "sections must appear in urgency order"
    );
    assert.match(page.text(), /Late thing/);
    assert.match(page.text(), /Someday thing/);
});

test("the list summarises open, due today and overdue tasks", () => {
    const page = makePage({
        storage: seedTasks([
            taskRecord({ id: "overdue", dueDate: dayString(-1) }),
            taskRecord({ id: "today", dueDate: dayString(0) }),
            taskRecord({ id: "done", status: "Done", completedAt: 2000 })
        ])
    });

    page.context.openTasks();

    assert.deepEqual(page.all("summary-label").map(node => node.textContent), ["Open tasks", "Due today", "Overdue"]);
    assert.deepEqual(page.all("summary-value").map(node => node.textContent), ["2", "1", "1"]);
});

test("a task title is rendered as text, never as markup", () => {
    const page = makePage({
        storage: seedTasks([
            taskRecord({
                title: '<img src=x onerror="alert(1)">',
                description: "<script>alert(2)</script>"
            })
        ])
    });

    page.context.openTasks();

    assert.equal(page.all("task-title")[0].textContent, '<img src=x onerror="alert(1)">');
    assert.match(page.text(), /<script>alert\(2\)<\/script>/, "the description is shown as text");
    assert.equal(
        page.nodes().some(node => node.tagName === "IMG" || node.tagName === "SCRIPT"),
        false,
        "nothing may be parsed into an element"
    );
});

test("the detail view shows the task and offers the moves that make sense", () => {
    const page = makePage({ storage: seedTasks([taskRecord({ status: "Done", completedAt: 2000 })]) });

    page.context.openTask("task-1");

    assert.match(page.text(), /Read chapter 2/);
    assert.match(page.text(), /No description added\./);
    assert.ok(page.buttonOrNull("Reopen"), "a finished task offers Reopen");
    assert.equal(page.buttonOrNull("Mark done"), null);

    page.click(page.button("Reopen"));

    assert.equal(page.tasks()[0].status, "To do", "Reopen goes through the rendered handler");
});

test("an open task offers Mark done and Start but not Reopen", () => {
    const page = makePage({ storage: seedTasks([taskRecord()]) });

    page.context.openTask("task-1");

    assert.ok(page.buttonOrNull("Mark done"));
    assert.ok(page.buttonOrNull("Start"));
    assert.equal(page.buttonOrNull("Reopen"), null);

    page.click(page.button("Start"));

    assert.equal(page.tasks()[0].status, "In progress", "Start goes through the rendered handler");
});

/* ----------------------------------------------------------
   Reminders
   ---------------------------------------------------------- */

test("a task due today produces one reminder for today", () => {
    const page = makePage();
    const reminder = page.context.taskReminderFor(taskRecord({ dueDate: dayString(0) }));

    assert.ok(reminder);
    assert.equal(reminder.id, "task:task-1:today");
    assert.equal(reminder.type, "task");
    assert.equal(reminder.title, "Task due today");
    assert.equal(reminder.message, "Read chapter 2 is due today.");
    assert.equal(reminder.date, dayString(0));
    assert.equal(reminder.relatedId, "task-1");
});

test("the priority is mentioned when a task is high priority", () => {
    const page = makePage();
    const reminder = page.context.taskReminderFor(
        taskRecord({ dueDate: dayString(0), priority: "High" })
    );

    assert.match(reminder.message, /high priority/);
});

test("closer due dates move the reminder into its own band", () => {
    const page = makePage();

    const tomorrow = page.context.taskReminderFor(taskRecord({ dueDate: dayString(1) }));
    const three = page.context.taskReminderFor(taskRecord({ dueDate: dayString(3) }));
    const week = page.context.taskReminderFor(taskRecord({ dueDate: dayString(7) }));

    assert.equal(tomorrow.id, "task:task-1:tomorrow");
    assert.match(tomorrow.message, /tomorrow/);
    assert.equal(three.id, "task:task-1:week");
    assert.match(three.message, /in 3 days/);
    assert.equal(week.id, "task:task-1:week");
    assert.match(week.message, /in 7 days/);
});

test("an overdue task keeps a reminder until it is finished", () => {
    const page = makePage();
    const reminder = page.context.taskReminderFor(taskRecord({ dueDate: dayString(-1) }));

    assert.equal(reminder.id, "task:task-1:overdue");
    assert.equal(reminder.title, "Task overdue");
    assert.match(reminder.message, /was due yesterday/);

    const older = page.context.taskReminderFor(taskRecord({ dueDate: dayString(-3) }));

    assert.match(older.message, /was due 3 days ago/);
});

test("finished, undated and distant tasks produce no reminder", () => {
    const page = makePage();

    assert.equal(page.context.taskReminderFor(taskRecord({ dueDate: dayString(0), status: "Done" })), null);
    assert.equal(page.context.taskReminderFor(taskRecord({ dueDate: "" })), null);
    assert.equal(
        page.context.taskReminderFor(taskRecord({ dueDate: dayString(page.context.TASK_REMINDER_WINDOW_DAYS + 3) })),
        null
    );
});

test("task reminders reach the notification store on their own", () => {
    const page = makePage({
        courses: [],
        storage: seedTasks([taskRecord({ dueDate: dayString(0) })])
    });

    page.context.refreshNotifications();

    const stored = page.notifications();

    assert.equal(stored.length, 1, "a task list without courses still reminds the student");
    assert.equal(stored[0].type, "task");
    assert.equal(stored[0].id, "task:task-1:today");
    assert.equal(stored[0].read, false);
    assert.equal(stored[0].dismissed, false);
});

test("refreshing twice keeps one reminder and keeps its read state", () => {
    const page = makePage({ storage: seedTasks([taskRecord({ dueDate: dayString(0) })]) });

    page.context.refreshNotifications();

    /* Mark the generated reminder read, the way markNotificationRead does. */
    const markedRead = page.context.loadNotifications().map(item =>
        Object.assign({}, item, { read: true })
    );

    page.storage.set(NOTIFICATIONS_KEY, JSON.stringify(markedRead));

    page.context.refreshNotifications();

    const taskReminders = page.taskNotifications();

    assert.equal(taskReminders.length, 1, "regenerating must not duplicate the reminder");
    assert.equal(taskReminders[0].id, "task:task-1:today");
    assert.equal(taskReminders[0].read, true, "a read reminder stays read");
});

test("a dismissed task reminder is not resurrected", () => {
    const page = makePage({ storage: seedTasks([taskRecord({ dueDate: dayString(0) })]) });

    page.context.refreshNotifications();

    const dismissed = page.context.loadNotifications().map(item =>
        Object.assign({}, item, { read: true, dismissed: true })
    );

    page.storage.set(NOTIFICATIONS_KEY, JSON.stringify(dismissed));
    page.context.refreshNotifications();

    const stored = page.taskNotifications();

    assert.equal(stored.length, 1, "the dismissed reminder stays one tombstone, not a live copy");
    assert.equal(stored[0].id, "task:task-1:today");
    assert.equal(stored[0].dismissed, true);
    assert.equal(
        page.notifications().filter(item => item.type === "task" && !item.dismissed).length,
        0,
        "a dismissed reminder must never come back unread"
    );
});

test("finishing a task removes its reminder without touching the task", () => {
    const page = makePage({ storage: seedTasks([taskRecord({ dueDate: dayString(0) })]) });

    page.context.refreshNotifications();
    page.context.setTaskStatus("task-1", "Done");

    assert.equal(page.taskNotifications().length, 0);
    assert.equal(page.tasks().length, 1, "the task itself is still there, now finished");
});

test("assessment reminders keep working alongside task reminders", () => {
    const tomorrow = dayString(1);
    const page = makePage({
        storage: seedTasks([taskRecord({ dueDate: dayString(0) })]),
        assessments: [{ id: "a1", name: "Mock exam", courseId: "course-1", date: tomorrow, time: "09:00", type: "Test" }]
    });

    globalThis.assessmentTimestamp = record => {
        const [year, month, day] = String(record.date).split("-").map(Number);
        const [hours, minutes] = String(record.time || "00:00").split(":").map(Number);

        return new Date(year, month - 1, day, hours, minutes).getTime();
    };
    globalThis.formatAssessmentTime = () => "09:00";

    page.context.refreshNotifications();

    const stored = page.notifications();
    const types = stored.map(item => item.type);

    assert.ok(types.includes("task"), "the task reminder must survive the existing generation");
    assert.ok(types.includes("assessment"), "assessment reminders must still be generated");
    assert.ok(types.includes("motivation"));

    const assessment = stored.find(item => item.type === "assessment");

    assert.equal(assessment.id, "assessment:a1:1d");
    assert.match(assessment.message, /tomorrow/);
});

test("a task notification type survives a reload of the reminder store", () => {
    const page = makePage({
        storage: {
            [NOTIFICATIONS_KEY]: JSON.stringify([
                { id: "task:task-1:today", type: "task", title: "Task due today", message: "x", date: dayString(0) }
            ])
        }
    });

    assert.ok(page.context.NOTIFICATION_TYPES.includes("task"));

    const stored = page.context.loadNotifications();

    assert.equal(stored.length, 1);
    assert.equal(stored[0].type, "task", "a stored task reminder must not be rewritten as motivation");
});

/* ----------------------------------------------------------
   Backup and restore
   ---------------------------------------------------------- */

function backupStorage(initial) {
    const map = new Map(Object.entries(initial));
    const api = {
        getItem: key => (map.has(key) ? map.get(key) : null),
        setItem: (key, value) => {
            map.set(key, String(value));
        },
        removeItem: key => {
            map.delete(key);
        },
        peek: key => (map.has(key) ? map.get(key) : null)
    };

    return api;
}

test("the backup key list includes tasks as an array", () => {
    const entry = SkolarBackup.BACKUP_KEYS.find(item => item.key === "skolar.tasks");

    assert.ok(entry, "tasks must be backed up");
    assert.equal(entry.type, "array");
    assert.equal(entry.label, "Tasks");
});

test("exporting a backup carries the stored tasks", () => {
    const tasks = [taskRecord({ id: "task-1", dueDate: "2026-11-02", priority: "High" })];
    const storage = backupStorage({ [TASKS_KEY]: JSON.stringify(tasks) });

    const backup = SkolarBackup.createBackup(storage, new Date("2026-10-25T10:00:00.000Z"));

    assert.deepEqual(backup.data["skolar.tasks"], tasks);
    assert.equal(SkolarBackup.countValue(backup.data["skolar.tasks"]), 1);

    const parsed = JSON.parse(SkolarBackup.serializeBackup(backup));

    assert.deepEqual(parsed.data["skolar.tasks"], tasks);
});

test("a backup without tasks still exports an empty task list", () => {
    const backup = SkolarBackup.createBackup(backupStorage({}), new Date());

    assert.deepEqual(backup.data["skolar.tasks"], []);
});

test("restoring a backup writes the tasks it carries", () => {
    const restored = [taskRecord({ id: "task-restored", title: "Restored task", dueDate: dayString(2) })];
    const storage = backupStorage({ [TASKS_KEY]: JSON.stringify([taskRecord({ id: "task-old" })]) });

    const result = SkolarBackup.restoreBackup(storage, {
        format: SkolarBackup.BACKUP_FORMAT,
        version: SkolarBackup.BACKUP_VERSION,
        app: SkolarBackup.BACKUP_APP,
        createdAt: "2026-10-25T10:00:00.000Z",
        data: { [TASKS_KEY]: restored }
    });

    assert.equal(result.ok, true);
    assert.ok(result.restored.includes(TASKS_KEY));
    assert.deepEqual(JSON.parse(storage.peek(TASKS_KEY)), restored);
});

test("a backup that does not mention tasks leaves existing tasks alone", () => {
    const existing = [taskRecord({ id: "task-keep", title: "Keep me" })];
    const storage = backupStorage({ [TASKS_KEY]: JSON.stringify(existing) });

    const result = SkolarBackup.restoreBackup(storage, {
        format: SkolarBackup.BACKUP_FORMAT,
        version: SkolarBackup.BACKUP_VERSION,
        app: SkolarBackup.BACKUP_APP,
        createdAt: "2026-10-25T10:00:00.000Z",
        data: { "skolar.courses": [] }
    });

    assert.equal(result.ok, true);
    assert.deepEqual(JSON.parse(storage.peek(TASKS_KEY)), existing);
});

test("validation refuses a task field that is not an array", () => {
    const errors = SkolarBackup.validateBackupObject({
        format: SkolarBackup.BACKUP_FORMAT,
        version: SkolarBackup.BACKUP_VERSION,
        data: { "skolar.tasks": { id: "task-1" } }
    });

    assert.equal(errors.length, 1);
    assert.match(errors[0], /skolar\.tasks/);
    assert.match(errors[0], /array/);
});

test("a restored task list is readable by the page", () => {
    const page = makePage({
        storage: seedTasks([
            { id: "task-restored", title: "Restored task", dueDate: "not-a-date", priority: "Urgent" }
        ])
    });

    const tasks = page.context.loadTasks();

    assert.equal(tasks.length, 1);
    assert.equal(tasks[0].id, "task-restored");
    assert.equal(tasks[0].priority, "Medium");
    assert.equal(tasks[0].dueDate, "");
});

/* ----------------------------------------------------------
   Record integrity: ids, duplicates and malformed records
   ---------------------------------------------------------- */

test("duplicate ids are made unique without losing either task", () => {
    const page = makePage({
        storage: seedTasks([
            taskRecord({ id: "task-dup", title: "First copy" }),
            taskRecord({ id: "task-dup", title: "Second copy" })
        ])
    });

    const tasks = page.context.loadTasks();

    assert.equal(tasks.length, 2, "both records survive");
    assert.equal(tasks[0].id, "task-dup", "the first record keeps the id it had");
    assert.equal(tasks[1].id, "task-recovered-2");
    assert.deepEqual(tasks.map(task => task.title), ["First copy", "Second copy"]);

    const stored = JSON.parse(page.raw(TASKS_KEY));

    assert.deepEqual(stored.map(task => task.id), ["task-dup", "task-recovered-2"], "the repaired ids are written back");
    assert.equal(new Set(stored.map(task => task.id)).size, 2, "every stored id is unique");
});

test("both halves of a duplicate pair can be opened and deleted", () => {
    const page = makePage({
        storage: seedTasks([
            taskRecord({ id: "task-dup", title: "First copy" }),
            taskRecord({ id: "task-dup", title: "Second copy" })
        ])
    });

    page.context.openTasks();

    const cards = page.all("task-card");

    assert.equal(cards.length, 2);

    page.click(cards[1]);

    assert.match(page.text(), /Second copy/, "the second record is reachable, not shadowed");

    page.click(page.button("Delete"));

    assert.deepEqual(page.tasks().map(task => task.title), ["First copy"]);
});

test("a record without an id keeps its content under a recovered id", () => {
    const page = makePage({
        storage: {
            [TASKS_KEY]: JSON.stringify([{ title: "Reading", dueDate: dayString(1), priority: "High" }])
        }
    });

    const tasks = page.context.loadTasks();

    assert.equal(tasks.length, 1);
    assert.equal(tasks[0].id, "task-recovered-1");
    assert.equal(tasks[0].title, "Reading");
    assert.equal(tasks[0].dueDate, dayString(1));

    page.context.openTasks();

    assert.match(page.text(), /Reading/);
    assert.equal(page.all("task-card").length, 1, "the recovered task is reachable on screen");
});

test("a non-text id that carries content is recovered instead of dropped", () => {
    const page = makePage({
        storage: seedTasks([
            { id: { nested: true }, title: "Object id" },
            { id: true, title: "Boolean id" },
            { id: 7, title: "Numeric id" }
        ])
    });

    const tasks = page.context.loadTasks();

    assert.deepEqual(tasks.map(task => task.id), ["task-recovered-1", "task-recovered-2", "7"]);
    assert.deepEqual(tasks.map(task => task.title), ["Object id", "Boolean id", "Numeric id"]);
});

test("records with nothing usable are removed from storage, valid tasks stay", () => {
    const page = makePage({
        storage: seedTasks([
            null,
            "oops",
            7,
            [],
            {},
            { title: "   " },
            { id: "task-real", title: "Real task", dueDate: dayString(0) }
        ])
    });

    const tasks = page.context.loadTasks();

    assert.deepEqual(tasks.map(task => task.id), ["task-real"]);
    assert.deepEqual(
        JSON.parse(page.raw(TASKS_KEY)).map(task => task.id),
        ["task-real"],
        "nothing unopenable is left behind in storage"
    );
});

test("a repaired list is stable: reading it again writes nothing", () => {
    const page = makePage({
        storage: seedTasks([
            null,
            taskRecord({ id: "task-a", title: "Original" }),
            taskRecord({ id: "task-a", title: "Twin" })
        ])
    });

    page.context.loadTasks();

    const afterFirstRead = page.raw(TASKS_KEY);

    page.context.loadTasks();

    assert.equal(page.raw(TASKS_KEY), afterFirstRead, "a repaired list normalises to itself");
    assert.deepEqual(JSON.parse(afterFirstRead).map(task => task.id), ["task-a", "task-recovered-3"]);
});

/* ----------------------------------------------------------
   Hostile ids from a restored backup

   A task id can arrive from a backup file. The Tasks views build nodes and
   close over the id, so these tests click the real rendered buttons and prove
   the id is carried as data - never as markup or an inline handler.
   ---------------------------------------------------------- */

const HOSTILE_IDS = [
    "task'); alert(1); //",
    'task"); alert(2); //',
    "task</span><img src=x onerror=alert(3)>",
    "task\\'); alert(4); //",
    "task`); alert(5); //"
];

test("a hostile task id never becomes markup or an inline handler", () => {
    const page = makePage({
        storage: seedTasks(HOSTILE_IDS.map((id, index) => taskRecord({ id: id, title: "Hostile " + index })))
    });

    page.context.openTasks();

    assert.equal(page.all("task-card").length, HOSTILE_IDS.length, "every task is rendered");

    page.nodes().forEach(node => {
        assert.equal(node.getAttribute("onclick"), null, "no rendered node may carry an inline handler");
        assert.equal(node.getAttribute("onerror"), null);
        assert.equal(node.getAttribute("onmouseover"), null);
    });

    assert.equal(page.nodes().some(node => node.tagName === "IMG"), false, "an id must not create an element");

    HOSTILE_IDS.forEach(id => {
        assert.equal(page.text().includes(id), false, "a task id is not visible text");
    });
});

test("clicking a card opens the task whose hostile id it carries", () => {
    const page = makePage({
        storage: seedTasks(HOSTILE_IDS.map((id, index) => taskRecord({ id: id, title: "Hostile " + index })))
    });

    page.context.openTasks();

    HOSTILE_IDS.forEach((id, index) => {
        page.context.openTasks();

        const card = page.all("task-card").find(
            node => node.getAttribute("aria-label") === "Open task: Hostile " + index
        );

        assert.ok(card, "the card for Hostile " + index + " must be rendered");

        page.click(card);

        assert.match(page.text(), new RegExp("Hostile " + index));
        assert.equal(page.all("detail-card").length, 1, "the detail view opened");
    });

    page.nodes().forEach(node => {
        Object.values(node.attributes).forEach(value => {
            assert.equal(value.includes("alert("), false, "no attribute may carry task id data");
        });
    });
});

test("editing a task with a hostile id saves under the same id", () => {
    const id = "task'); alert('boom'); //";
    const page = makePage({ storage: seedTasks([taskRecord({ id: id, title: "Original" })]) });

    page.context.openTasks();
    page.click(page.all("task-card")[0]);
    page.click(page.button("Edit"));

    page.setValue("task-title", "Updated");
    page.setValue("task-due", dayString(2));
    page.click(page.button("Save Changes"));

    const tasks = page.tasks();

    assert.equal(tasks.length, 1);
    assert.equal(tasks[0].id, id, "the id is carried through untouched");
    assert.equal(tasks[0].title, "Updated");
    assert.match(page.text(), /Updated/);
});

test("completing, reopening and deleting a hostile-id task work from the buttons", () => {
    const id = 'task"); alert(1); //';
    const page = makePage({ storage: seedTasks([taskRecord({ id: id, title: "Hostile" })]) });

    page.context.openTasks();
    page.click(page.all("task-card")[0]);

    page.click(page.button("Mark done"));

    assert.equal(page.tasks()[0].status, "Done");

    page.click(page.button("Reopen"));

    assert.equal(page.tasks()[0].status, "To do");

    page.click(page.button("Delete"));

    assert.equal(page.tasks().length, 0);
});

test("the Tasks views build no markup and no inline handlers from task data", () => {
    const start = pageScript.indexOf("const TASKS_KEY");
    const end = pageScript.indexOf("function openNotifications", start);
    const block = pageScript.slice(start, end);

    assert.equal(/on\w+\s*=\s*"?\$\{/.test(block), false, "no event attribute may be built from data");
    assert.equal(block.includes("innerHTML"), false, "Tasks views are nodes, not markup strings");
    assert.equal(block.includes("escapeHTML("), false, "there is no markup to escape in these views");
});

/* ----------------------------------------------------------
   Storage failures
   ---------------------------------------------------------- */

test("a storage failure on create keeps the form and the typing and says so", () => {
    const page = makePage();

    page.context.openTaskForm();
    page.setValue("task-title", "Keep this text");
    page.setValue("task-description", "And this detail");
    page.setValue("task-due", dayString(1));
    page.failWrites(TASKS_KEY);

    const saved = page.context.saveTask("");

    assert.equal(saved, false);
    assert.equal(page.raw(TASKS_KEY), null, "nothing is written on failure");

    const error = globalThis.document.getElementById("task-error");

    assert.ok(error);
    assert.equal(error.getAttribute("role"), "alert", "the failure is announced");
    assert.match(error.textContent, /could not be saved/i);

    assert.equal(globalThis.document.getElementById("task-title").value, "Keep this text", "the typing is untouched");
    assert.equal(globalThis.document.getElementById("task-description").value, "And this detail");
    assert.equal(globalThis.document.getElementById("task-due").value, dayString(1));
    assert.ok(page.buttonOrNull("Add Task"), "the form is still on screen");
});

test("a storage failure on edit leaves the stored task unchanged", () => {
    const page = makePage({ storage: seedTasks([taskRecord({ title: "Before" })]) });

    page.context.openTaskForm("task-1");
    page.setValue("task-title", "After");
    page.failWrites(TASKS_KEY);

    assert.equal(page.context.saveTask("task-1"), false);
    assert.equal(page.tasks()[0].title, "Before");
    assert.match(globalThis.document.getElementById("task-error").textContent, /could not be saved/i);
    assert.equal(globalThis.document.getElementById("task-title").value, "After");
});

test("a storage failure on a status change keeps the old status and says so", () => {
    const page = makePage({ storage: seedTasks([taskRecord()]) });

    page.failWrites(TASKS_KEY);
    page.context.setTaskStatus("task-1", "Done");

    assert.equal(page.tasks()[0].status, "To do");
    assert.match(page.text(), /could not be updated/i);
    assert.match(page.text(), /Read chapter 2/, "the task is still shown");
});

test("a storage failure on delete keeps the task and says so", () => {
    const page = makePage({ storage: seedTasks([taskRecord()]) });

    page.failWrites(TASKS_KEY);
    page.context.deleteTask("task-1");

    assert.equal(page.tasks().length, 1);
    assert.match(page.text(), /could not be deleted/i);
});

/* ----------------------------------------------------------
   Rendered reminders and the window boundary
   ---------------------------------------------------------- */

test("a task reminder is rendered by the real reminder screen", () => {
    const page = makePage({
        courses: [],
        storage: seedTasks([taskRecord({ title: "Read chapter 2", dueDate: dayString(1), priority: "High" })])
    });

    page.context.openNotifications();

    const card = page.all("notification-card")[0];

    assert.ok(card, "the task reminder must render");
    assert.match(textOf(card), /✅ Task reminder/);
    assert.match(textOf(card), /Task coming up/);
    assert.match(textOf(card), /Read chapter 2 is due tomorrow/);
    assert.match(textOf(card), /high priority/);
    assert.ok(page.buttonOrNull("Mark as read"), "an unread reminder offers Mark as read");
});

test("dismissing a rendered task reminder keeps it dismissed across refreshes", () => {
    const page = makePage({ courses: [], storage: seedTasks([taskRecord({ dueDate: dayString(0) })]) });

    page.context.openNotifications();
    page.click(page.button("Dismiss"));

    assert.equal(page.all("notification-card").length, 0, "the card leaves the screen");
    assert.equal(page.taskNotifications().filter(item => !item.dismissed).length, 0);

    page.context.refreshNotifications();
    page.context.openNotifications();

    assert.equal(page.all("notification-card").length, 0, "a refresh must not resurrect it");
    assert.match(page.text(), /all caught up/i);
});

test("marking a rendered task reminder read survives a refresh", () => {
    const page = makePage({ courses: [], storage: seedTasks([taskRecord({ dueDate: dayString(0) })]) });

    page.context.openNotifications();
    page.click(page.button("Mark as read"));

    assert.ok(hasClass(page.all("notification-card")[0], "read"));
    assert.equal(page.buttonOrNull("Mark as read"), null);

    page.context.refreshNotifications();
    page.context.openNotifications();

    assert.ok(hasClass(page.all("notification-card")[0], "read"), "a read reminder stays read");
    assert.equal(page.buttonOrNull("Mark as read"), null);
});

test("the reminder window ends exactly at seven days", () => {
    const page = makePage();

    assert.equal(page.context.taskReminderFor(taskRecord({ dueDate: dayString(7) })).id, "task:task-1:week");
    assert.equal(page.context.taskReminderFor(taskRecord({ dueDate: dayString(8) })), null);
});

test("a task eight days away is grouped as Later, not Next 7 days", () => {
    const page = makePage({
        storage: seedTasks([
            taskRecord({ id: "seven", title: "Seven", dueDate: dayString(7) }),
            taskRecord({ id: "eight", title: "Eight", dueDate: dayString(8) })
        ])
    });

    page.context.openTasks();

    assert.deepEqual(
        page.all("list-heading").map(node => node.textContent),
        ["Next 7 days", "Later"],
        "the eighth day crosses into Later"
    );
});
