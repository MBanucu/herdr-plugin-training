// Running the trainer in the invoking pane ("start-here").
//
// A plugin action is a detached subprocess and plugin pane placement has
// no "replace this pane" option, so the trainer cannot take over the
// invoking pane directly. What the action can do is submit the trainer
// command into that pane's shell with `herdr pane run`; the shell waits
// underneath and returns when the trainer quits.
//
// That is only safe when the pane is at a shell prompt. Typing into an
// editor or an agent would be wrong, so the pane's foreground process is
// checked first and anything busy falls back to the split pane. The one
// busy-looking case that is safe is the user invoking this very action
// from the pane's shell: the foreground process is then the Herdr CLI
// running the invoke, and the submitted trainer command waits in the
// terminal input queue until that invoke returns and the shell reads it.

export interface ForegroundProcess {
  pid?: number;
  name?: string;
  argv?: string[];
  cmdline?: string;
}

export interface PaneProcessInfo {
  pane_id?: string;
  shell_pid?: number;
  foreground_process_group_id?: number;
  foreground_processes?: ForegroundProcess[];
}

export type PaneAssessment =
  | { kind: "shell-idle" }
  | { kind: "invoking-cli" }
  | { kind: "busy"; foreground: string };

export function assessPane(info: PaneProcessInfo): PaneAssessment {
  const foreground = info.foreground_processes ?? [];

  const shellIdle =
    (typeof info.shell_pid === "number" &&
      info.foreground_process_group_id === info.shell_pid) ||
    (foreground.length > 0 &&
      foreground.every((process) => process.pid === info.shell_pid));
  if (shellIdle) return { kind: "shell-idle" };

  const invoking = foreground.some((process) => {
    const argv = process.argv ?? [];
    const joined = argv.join(" ");
    return (
      joined.includes("plugin action invoke") && joined.includes("start-here")
    );
  });
  if (invoking) return { kind: "invoking-cli" };

  return {
    kind: "busy",
    foreground: foreground[0]?.name || foreground[0]?.cmdline || "unknown",
  };
}

export interface TrainerCommandOptions {
  nodePath: string;
  trainerPath: string;
  paneId: string;
  stateDir: string;
}

// One command line that works in POSIX shells, fish, PowerShell, and cmd:
// double-quoted paths and plain arguments, no environment assignments
// (the pane already carries HERDR_PANE_ID / HERDR_BIN_PATH /
// HERDR_SOCKET_PATH, and the rest is passed as arguments). Returns null
// when a path contains characters that double quotes would not protect
// in some shell, so the caller can fall back to the split pane instead
// of submitting a mangled command.
export function buildTrainerCommand(
  options: TrainerCommandOptions,
): string | null {
  if (!/^[A-Za-z0-9:_-]+$/.test(options.paneId)) return null;
  for (const path of [options.nodePath, options.trainerPath, options.stateDir]) {
    if (/["$`\\\r\n]/.test(path)) return null;
  }
  return [
    `"${options.nodePath}"`,
    `"${options.trainerPath}"`,
    "--pane-id",
    options.paneId,
    "--state-dir",
    `"${options.stateDir}"`,
  ].join(" ");
}
