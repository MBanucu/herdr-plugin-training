// The training pane: poses one task at a time and watches Herdr state
// until the task is fulfilled correctly.
//
// Watching means re-reading the authoritative state through the Herdr CLI
// a few times a second and grading it with the task's checker. That
// catches every way of doing the task (keyboard, mouse, CLI) and grades
// the result the user actually produced, including explaining the common
// wrong result instead of just saying "not yet".
//
// The interface is an Ink (React) TUI. Ink and React are bundled into
// dist/trainer.js at development time, so installing the plugin stays a
// plain git clone with no build step and no npm install.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { useEffect, useRef, useState } from "react";
import { Box, Text, render, useApp, useInput, useStdout } from "ink";

import { fetchSnapshot } from "./herdr.js";
import {
  loadProgress,
  passedWithin,
  recordCompletion,
  resetProgress,
} from "./progress.js";
import {
  targetMs,
  tasks,
  type TaskContext,
  type VerdictStatus,
} from "./tasks.js";

// Poll fast enough that a two-second completion can be timed fairly:
// the done verdict is seen at most one poll interval late.
const POLL_MS = 100;
// Each task loops until it is fulfilled within this time; only then
// does the trainer move on to the next task.
// Before each run the trainer counts down from 3.0 to 0.0 in 100ms
// steps, and only then starts watching and timing, so reading the
// task and getting hands on the keys does not eat into the target.
// The extra 100ms lets 0.0 show for one step before the run starts.
const COUNTDOWN_MS = 3100;
const targetLabel = (task: { steps: number }) => `${task.steps}s`;
// How long the result (time, fast enough or again) stays readable
// before the loop restarts the task or advances.
const RESULT_PAUSE_MS = 1400;
const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

const env = process.env;

// The start-here action runs the trainer in an existing pane's shell and
// passes the pane id and plugin state directory as arguments, because
// that shell does not carry the plugin runtime environment. The pane
// itself provides HERDR_BIN_PATH and HERDR_SOCKET_PATH.
const argv = process.argv.slice(2);
function argValue(name: string): string | undefined {
  const index = argv.indexOf(name);
  return index === -1 ? undefined : argv[index + 1];
}
const stateDirArg = argValue("--state-dir");
if (stateDirArg) env.HERDR_PLUGIN_STATE_DIR = stateDirArg;
const trainerPaneId = argValue("--pane-id") || env.HERDR_PANE_ID;

if (!trainerPaneId) {
  console.error(
    "Herdr Training must run inside a Herdr pane. Start it with the " +
      "'Start Herdr training' plugin action instead of running it directly.",
  );
  process.exit(1);
}

const context: TaskContext = { trainerPaneId };

// Shown in the header so a stale trainer pane (still running the code
// from before a plugin update) is recognizable at a glance. The
// manifest sits next to dist/, wherever the plugin is installed.
const pluginVersion = (() => {
  try {
    const manifest = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "..", "herdr-plugin.toml"),
      "utf8",
    );
    return manifest.match(/^version\s*=\s*"([^"]+)"/m)?.[1] ?? "";
  } catch {
    return "";
  }
})();

function progressBar(completed: number, total: number, width: number): string {
  const filled = total === 0 ? width : Math.round((completed / total) * width);
  return "▰".repeat(filled) + "▱".repeat(Math.max(0, width - filled));
}

function Trainer() {
  const { exit } = useApp();
  const { stdout } = useStdout();
  const [size, setSize] = useState({
    columns: stdout.columns || 80,
    rows: stdout.rows || 24,
  });

  const progressRef = useRef(loadProgress(env));
  // Start at the first task that is not completed yet; when everything
  // is done, loop back to task 0 for another practice round.
  const [taskIndex, setTaskIndex] = useState(() => {
    const first = tasks.findIndex(
      (task) => !passedWithin(progressRef.current, task.id, targetMs(task)),
    );
    return first === -1 ? 0 : first;
  });
  const [status, setStatus] = useState<VerdictStatus>("waiting");
  const [message, setMessage] = useState("Watching...");
  const [lastError, setLastError] = useState<string | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [completedCount, setCompletedCount] = useState(
    () =>
      tasks.filter((task) =>
        passedWithin(progressRef.current, task.id, targetMs(task)),
      ).length,
  );
  const [tick, setTick] = useState(0);
  // The task page ("tasks") lists every task with its completion state
  // and a start-over row; the trainer opens on the task view directly.
  const [view, setView] = useState<"task" | "tasks">("task");
  const [selection, setSelection] = useState(0);
  const [confirmReset, setConfirmReset] = useState(false);
  // Time the finished run took, once the verdict is done.
  const [resultMs, setResultMs] = useState<number | null>(null);
  // Tenths of a second shown by the pre-run countdown, or null while
  // watching.
  const [countdown, setCountdown] = useState<number | null>(30);
  // Bumping the round restarts the current task for practice.
  const [round, setRound] = useState(0);

  const baselineRef = useRef<unknown>(null);
  const attemptsRef = useRef(1);
  const startedAtRef = useRef(Date.now());
  const statusRef = useRef<VerdictStatus>("waiting");
  // Whether this Herdr reports client overlays; null until first poll.
  // Task 0's Enter confirmation is only a fallback for Herdr without
  // overlay reporting, so it must not work where grading is real.
  const overlaySupportedRef = useRef<boolean | null>(null);

  const task = tasks[taskIndex] as (typeof tasks)[number];
  const done = status === "done";
  const hasNext = taskIndex + 1 < tasks.length;
  const fastEnough = resultMs !== null && resultMs <= targetMs(task);

  // Record a finished run. Only a run within the target time is
  // recorded as passed; a slower completion loops the task and must
  // not let a later session start on the next task.
  const completeRun = () => {
    const elapsedMs = Date.now() - startedAtRef.current;
    setResultMs(elapsedMs);
    if (elapsedMs <= targetMs(task)) {
      const updated = recordCompletion(
        task.id,
        attemptsRef.current,
        elapsedMs,
        env,
      );
      progressRef.current.completed = updated.completed;
      setCompletedCount(
        tasks.filter((entry) =>
          passedWithin(updated, entry.id, targetMs(entry)),
        ).length,
      );
    }
    statusRef.current = "done";
    setStatus("done");
  };

  useEffect(() => {
    const onResize = () =>
      setSize({ columns: stdout.columns || 80, rows: stdout.rows || 24 });
    stdout.on("resize", onResize);
    return () => {
      stdout.off("resize", onResize);
    };
  }, [stdout]);

  useEffect(() => {
    const spinner = setInterval(() => setTick((value) => value + 1), 50);
    return () => clearInterval(spinner);
  }, []);

  useEffect(() => {
    if (view !== "task") return;
    baselineRef.current = null;
    attemptsRef.current = 1;
    statusRef.current = "waiting";
    setStatus("waiting");
    setResultMs(null);
    setMessage("Watching...");
    setLastError(null);
    setShowHint(false);
    setCountdown(30);

    const poll = () => {
      if (statusRef.current === "done") return;
      try {
        const snapshot = fetchSnapshot(task.needs, context, env);
        if (task.needs.includes("overlay")) {
          overlaySupportedRef.current = snapshot.overlay !== undefined;
        }
        setLastError(null);
        if (baselineRef.current === null) {
          baselineRef.current = task.baseline(snapshot, context);
        }
        const verdict = task.check(baselineRef.current, snapshot);
        if (verdict.status === "wrong" && statusRef.current !== "wrong") {
          attemptsRef.current += 1;
        }
        if (verdict.status === "done") {
          completeRun();
        }
        statusRef.current = verdict.status;
        setStatus(verdict.status);
        setMessage(verdict.message);
      } catch (error) {
        setLastError(error instanceof Error ? error.message : String(error));
      }
    };

    // Count down first; the baseline is captured and the clock starts
    // only when the countdown reaches the end, so nothing done during
    // the countdown counts for or against the run.
    let pollTimer: ReturnType<typeof setInterval> | undefined;
    const countdownStartedAt = Date.now();
    const countdownTimer = setInterval(() => {
      const remainingMs = COUNTDOWN_MS - (Date.now() - countdownStartedAt);
      if (remainingMs <= 0) {
        clearInterval(countdownTimer);
        setCountdown(null);
        startedAtRef.current = Date.now();
        poll();
        pollTimer = setInterval(poll, POLL_MS);
        return;
      }
      setCountdown(Math.max(0, Math.ceil((remainingMs - 100) / 100)));
    }, 50);
    return () => {
      clearInterval(countdownTimer);
      if (pollTimer !== undefined) clearInterval(pollTimer);
    };
    // taskIndex and round in the dependency list restart watching per
    // task and per practice run of the same task; view pauses grading
    // while the task page is open.
  }, [task, taskIndex, round, view]);

  // The practice loop: a run slower than the target repeats the same
  // task; a run within the target moves on to the next task, wrapping
  // from the last task back to the first. Opening the task page or
  // pressing R/Q during the pause cancels the pending transition.
  useEffect(() => {
    if (view !== "task" || !done || resultMs === null) return;
    const timer = setTimeout(() => {
      if (resultMs <= targetMs(task)) {
        setTaskIndex((taskIndex + 1) % tasks.length);
      }
      setRound((value) => value + 1);
    }, RESULT_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [view, done, resultMs, taskIndex]);

  const startOver = () => {
    resetProgress(env);
    progressRef.current = { completed: {} };
    setCompletedCount(0);
    setTaskIndex(0);
    setRound((value) => value + 1);
    setConfirmReset(false);
    setView("task");
  };

  useInput((input, key) => {
    const lower = input.toLowerCase();
    if (key.ctrl && lower === "c") {
      exit();
      return;
    }
    const barWidth = Math.max(8, Math.min(24, size.columns - 34));

  if (view === "tasks") {
      // Selection runs over the tasks plus the start-over row.
      const lastRow = tasks.length;
      if (key.upArrow || lower === "k") {
        setSelection((value) => Math.max(0, value - 1));
        setConfirmReset(false);
      } else if (key.downArrow || lower === "j") {
        setSelection((value) => Math.min(lastRow, value + 1));
        setConfirmReset(false);
      } else if (key.return) {
        if (selection < tasks.length) {
          setTaskIndex(selection);
          setRound((value) => value + 1);
          setView("task");
        } else if (confirmReset) {
          startOver();
        } else {
          setConfirmReset(true);
        }
      } else if (key.escape || lower === "t") {
        setConfirmReset(false);
        setRound((value) => value + 1);
        setView("task");
      } else if (lower === "q") {
        exit();
      }
      return;
    }
    if (lower === "q") {
      exit();
    } else if (lower === "t") {
      setSelection(taskIndex);
      setConfirmReset(false);
      setView("tasks");
    } else if (lower === "h" && !done) {
      setShowHint((value) => !value);
    } else if (input === "R") {
      // Shift+R: forget all saved progress and start over at task 0,
      // without closing the trainer. Plain R only restarts this task.
      startOver();
    } else if (lower === "r") {
      setRound((value) => value + 1);
    } else if (
      key.return &&
      task.id === "keybinds-dialog" &&
      overlaySupportedRef.current === false &&
      countdown === null &&
      !done
    ) {
      // Fallback for Herdr without client overlay reporting: Enter
      // after closing the dialog confirms the run. Where overlay
      // reporting exists, the dialog itself is graded and Enter
      // does nothing.
      completeRun();
    } else if (lower === "s" && !done) {
      // Skip: move to the next task without recording a pass, so the
      // skipped task still counts as not passed and reopening the
      // trainer returns to it. Wraps from the last task to task 0.
      setTaskIndex((taskIndex + 1) % tasks.length);
      setRound((value) => value + 1);
    } else if (lower === "n" && done && fastEnough) {
      // N skips the result pause, but only a run within the target
      // time may move on; a slower run loops the same task instead.
      // After the last task, advancing wraps back to task 0.
      setTaskIndex((taskIndex + 1) % tasks.length);
      setRound((value) => value + 1);
    }
  });

  const barWidth = Math.max(8, Math.min(24, size.columns - 34));

  if (view === "tasks") {
    return (
      <Box
        flexDirection="column"
        width={size.columns}
        height={size.rows}
        borderStyle="round"
        borderColor="cyan"
        paddingX={1}
      >
        <Box justifyContent="space-between">
          <Text bold color="cyan">
            Herdr Training{pluginVersion ? ` v${pluginVersion}` : ""}
          </Text>
          <Text dimColor>Tasks</Text>
        </Box>
        <Box>
          <Text color="cyan">
            {progressBar(completedCount, tasks.length, barWidth)}
          </Text>
          <Text dimColor>
            {"  "}
            {completedCount} of {tasks.length} passed in time
          </Text>
        </Box>

        <Box flexDirection="column" marginTop={1}>
          {tasks.map((entry, index) => {
            const completed = passedWithin(
              progressRef.current,
              entry.id,
              targetMs(entry),
            );
            const selected = selection === index;
            return (
              <Text key={entry.id} bold={selected} {...(selected ? { color: "cyan" } : {})}>
                {selected ? "❯ " : "  "}
                <Text {...(completed ? { color: "green" } : {})} dimColor={!completed}>
                  {completed ? "✓" : "○"}
                </Text>{" "}
                {index}. {entry.title}
                {index === taskIndex ? <Text dimColor> (current)</Text> : null}
              </Text>
            );
          })}
          <Box marginTop={1}>
            <Text
              bold={selection === tasks.length}
              {...(confirmReset
                ? { color: "red" }
                : selection === tasks.length
                  ? { color: "cyan" }
                  : {})}
            >
              {selection === tasks.length ? "❯ " : "  "}↺{" "}
              {confirmReset
                ? "Press Enter again to reset all progress"
                : "Start over (reset all progress)"}
            </Text>
          </Box>
        </Box>

        <Box flexGrow={1} />
        <Box marginTop={1}>
          <Text dimColor>
            ↑↓ or J/K select · Enter start · Esc back · Shift+R start over · Q
            close
          </Text>
        </Box>
      </Box>
    );
  }

  const borderColor = done
    ? "green"
    : status === "wrong"
      ? "red"
      : lastError
        ? "yellow"
        : "cyan";
  const elapsed = ((Date.now() - startedAtRef.current) / 1000).toFixed(1);
  const spinner = SPINNER_FRAMES[tick % SPINNER_FRAMES.length];

  return (
    <Box
      flexDirection="column"
      width={size.columns}
      height={size.rows}
      borderStyle="round"
      borderColor={borderColor}
      paddingX={1}
    >
      <Box justifyContent="space-between">
        <Text bold color="cyan">
          Herdr Training{pluginVersion ? ` v${pluginVersion}` : ""}
        </Text>
        <Text dimColor>
          Task {taskIndex} of {tasks.length - 1}
        </Text>
      </Box>
      <Box>
        <Text color="cyan">{progressBar(completedCount, tasks.length, barWidth)}</Text>
        <Text dimColor>
          {"  "}
          {completedCount} of {tasks.length} passed in time
        </Text>
      </Box>

      <Box flexDirection="column" marginTop={1} flexShrink={1}>
        <Text bold>{task.title}</Text>
        {task.instructions.map((paragraph, index) => (
          <Box key={index} marginTop={index === 0 ? 1 : 0}>
            <Text>{paragraph}</Text>
          </Box>
        ))}
      </Box>

      {showHint && !done ? (
        <Box
          flexDirection="column"
          borderStyle="round"
          borderColor="yellow"
          paddingX={1}
          marginTop={1}
          flexShrink={1}
        >
          <Text bold color="yellow">
            Hint
          </Text>
          {task.hint.map((paragraph, index) => (
            <Text key={index}>{paragraph}</Text>
          ))}
        </Box>
      ) : null}

      <Box flexGrow={1} />

      {countdown !== null ? (
        <Box flexDirection="column">
          <Text bold color="yellow">
            Starting in {(countdown / 10).toFixed(1)}...
          </Text>
          <Text dimColor>
            Get ready. Watching and timing start at 0.0.
          </Text>
        </Box>
      ) : done ? (
        <Box flexDirection="column">
          <Text bold color="green">
            ✓ Correct. Task complete.
          </Text>
          <Text>{task.success}</Text>
          <Text dimColor>
            {resultMs === null
              ? ""
              : fastEnough
                ? `${(resultMs / 1000).toFixed(2)}s — within ${targetLabel(task)}, ` +
                  (hasNext
                    ? "moving to the next task."
                    : "looping back to task 0.")
                : `${(resultMs / 1000).toFixed(2)}s — over ${targetLabel(task)}, ` +
                  `so this task loops again. Fulfil it within ${targetLabel(task)} to move on.`}
          </Text>
        </Box>
      ) : lastError ? (
        <Box flexDirection="column">
          <Text bold color="yellow">
            ⚠ Cannot read Herdr state right now
          </Text>
          <Text>{lastError}</Text>
          <Text dimColor>Still watching; this usually clears on its own.</Text>
        </Box>
      ) : status === "wrong" ? (
        <Box flexDirection="column">
          <Text bold color="red">
            ✗ Not quite.
          </Text>
          <Text>{message}</Text>
        </Box>
      ) : (
        <Text color="blue">
          {spinner} {message} <Text dimColor>({elapsed}s / {task.steps.toFixed(1)}s)</Text>
        </Text>
      )}

      <Box marginTop={1}>
        <Text dimColor>
          {done
            ? fastEnough
              ? hasNext
                ? "N next task · R practise again · T tasks · Q close"
                : "N loop to task 0 · R practise again · T tasks · Q close"
              : "R practise again · T tasks · Q close"
            : `${showHint ? "H hide hint" : "H hint"} · R restart task · S skip task · T tasks · Q close`}
        </Text>
      </Box>
    </Box>
  );
}

// Alternate screen, so quitting restores the pane exactly as it was.
// That matters most for start-here, where the trainer runs in the
// user's own shell pane.
process.stdout.write("\x1b[?1049h");
const instance = render(<Trainer />, { exitOnCtrlC: false });
instance
  .waitUntilExit()
  .then(() => {
    process.stdout.write("\x1b[?1049l");
  })
  .catch(() => {
    process.stdout.write("\x1b[?1049l");
    process.exit(1);
  });
