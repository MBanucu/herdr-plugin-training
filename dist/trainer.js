// The training pane: poses one task at a time and watches Herdr state
// until the task is fulfilled correctly.
//
// Watching means re-reading the authoritative state through the Herdr CLI
// a few times a second and grading it with the task's checker. That
// catches every way of doing the task (keyboard, mouse, CLI) and grades
// the result the user actually produced, including explaining the common
// wrong result instead of just saying "not yet".
import { fetchSnapshot } from "./herdr.js";
import { loadProgress, recordCompletion } from "./progress.js";
import { tasks } from "./tasks.js";
const POLL_MS = 400;
const env = process.env;
// The start-here action runs the trainer in an existing pane's shell and
// passes the pane id and plugin state directory as arguments, because
// that shell does not carry the plugin runtime environment. The pane
// itself provides HERDR_BIN_PATH and HERDR_SOCKET_PATH.
const argv = process.argv.slice(2);
function argValue(name) {
    const index = argv.indexOf(name);
    return index === -1 ? undefined : argv[index + 1];
}
const stateDirArg = argValue("--state-dir");
if (stateDirArg)
    env.HERDR_PLUGIN_STATE_DIR = stateDirArg;
const trainerPaneId = argValue("--pane-id") || env.HERDR_PANE_ID;
if (!trainerPaneId) {
    console.error("Herdr Training must run inside a Herdr pane. Start it with the " +
        "'Start Herdr training' plugin action instead of running it directly.");
    process.exit(1);
}
const context = { trainerPaneId };
const progress = loadProgress(env);
// Start at the first task that is not completed yet; when everything is
// done, offer the last task again for practice.
let taskIndex = tasks.findIndex((task) => !progress.completed[task.id]);
if (taskIndex === -1)
    taskIndex = tasks.length - 1;
let task = tasks[taskIndex];
let baseline = null;
let status = "waiting";
let message = "Watching...";
let attempts = 1;
let showHint = false;
let startedAt = Date.now();
let lastError = null;
let timer = null;
function wrap(text, width) {
    const lines = [];
    for (const paragraph of String(text).split("\n")) {
        if (paragraph === "") {
            lines.push("");
            continue;
        }
        let line = "";
        for (const word of paragraph.split(/\s+/)) {
            if (line && line.length + 1 + word.length > width) {
                lines.push(line);
                line = word;
            }
            else {
                line = line ? `${line} ${word}` : word;
            }
        }
        lines.push(line);
    }
    return lines;
}
function render() {
    const width = Math.max(24, Math.min((process.stdout.columns || 80) - 2, 72));
    const done = status === "done";
    const completedCount = tasks.filter((entry) => progress.completed[entry.id]).length;
    const lines = [];
    lines.push("Herdr Training");
    lines.push(`Task ${taskIndex + 1} of ${tasks.length}  ·  ${completedCount} completed`);
    lines.push("");
    lines.push(task.title);
    lines.push("-".repeat(Math.min(task.title.length, width)));
    lines.push("");
    for (const line of task.instructions)
        lines.push(...wrap(line, width));
    lines.push("");
    if (done) {
        lines.push("✓ Correct. Task complete.");
        lines.push("");
        lines.push(...wrap(task.success, width));
        lines.push("");
        lines.push(...wrap(taskIndex + 1 < tasks.length
            ? "Press N for the next task, R to practise this one again, Q to close."
            : "That is every task so far; more are on the way. " +
                "Press R to practise this one again, Q to close.", width));
    }
    else if (lastError) {
        lines.push(...wrap(`Cannot read Herdr state right now: ${lastError}`, width));
        lines.push("Still watching; this usually clears on its own.");
    }
    else if (status === "wrong") {
        lines.push("✗ Not quite.");
        lines.push("");
        lines.push(...wrap(message, width));
    }
    else {
        const seconds = Math.floor((Date.now() - startedAt) / 1000);
        lines.push(...wrap(`● ${message} (${seconds}s)`, width));
    }
    if (!done) {
        if (showHint) {
            lines.push("");
            lines.push("Hint:");
            for (const line of task.hint)
                lines.push(...wrap(line, width));
        }
        lines.push("");
        lines.push("Keys in this pane: H hint · R restart task · Q close");
    }
    // Clear to the end of each line so a shorter new line never leaves
    // remnants of the previous frame behind.
    const frame = lines.map((line) => `${line}\x1b[K`).join("\r\n");
    process.stdout.write(`\x1b[H${frame}\x1b[J`);
}
function startTask(index) {
    taskIndex = index;
    task = tasks[taskIndex];
    baseline = null;
    status = "waiting";
    message = "Watching...";
    attempts = 1;
    showHint = false;
    startedAt = Date.now();
    lastError = null;
    poll();
}
function poll() {
    if (status === "done")
        return;
    try {
        const snapshot = fetchSnapshot(task.needs, context, env);
        lastError = null;
        if (baseline === null) {
            baseline = task.baseline(snapshot, context);
        }
        const verdict = task.check(baseline, snapshot);
        if (verdict.status === "wrong" && status !== "wrong")
            attempts += 1;
        if (verdict.status === "done") {
            const updated = recordCompletion(task.id, attempts, env);
            progress.completed = updated.completed;
        }
        status = verdict.status;
        message = verdict.message;
    }
    catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
    }
    render();
}
function cleanup() {
    if (timer)
        clearInterval(timer);
    if (process.stdin.isTTY)
        process.stdin.setRawMode(false);
    process.stdout.write("\x1b[?25h\r\n");
}
function quit() {
    cleanup();
    process.exit(0);
}
process.stdout.write("\x1b[2J\x1b[H\x1b[?25l");
process.on("SIGINT", quit);
process.on("SIGTERM", quit);
process.stdout.on("resize", render);
if (process.stdin.isTTY) {
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (key) => {
        const lower = key.toLowerCase();
        if (lower === "q" || key === "\x03") {
            quit();
        }
        else if (lower === "h" && status !== "done") {
            showHint = !showHint;
            render();
        }
        else if (lower === "r") {
            startTask(taskIndex);
        }
        else if (lower === "n" && status === "done" && taskIndex + 1 < tasks.length) {
            startTask(taskIndex + 1);
        }
    });
}
startTask(taskIndex);
timer = setInterval(poll, POLL_MS);
