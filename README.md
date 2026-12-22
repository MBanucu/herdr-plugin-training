# Herdr Training — a herdr plugin that teaches Herdr by doing

A [Herdr](https://herdr.dev) plugin for learning Herdr's features the way
they are actually used: it poses a small task in a training pane, watches
what you do, and tells you whether you did it correctly — including what
you did instead when it was not quite right.

Grading is based on the resulting Herdr state, never on keystrokes.
Splitting a pane with the keyboard, the mouse, or the CLI all count the
same, because the skill being taught is the feature, not one input path.

## Install

```bash
herdr plugin install MBanucu/herdr-plugin-training
```

Requires Herdr 0.7.0 or newer and Node.js 20 or newer on your `PATH`.
The plugin is written in TypeScript with an
[Ink](https://github.com/vadimdemedes/ink) (React) terminal interface,
but everything is compiled and bundled into the committed `dist/`, so
installing it is a plain clone with no build step and no `npm install`.
Then invoke the **Start Herdr training** action from the action
palette, or:

```bash
herdr plugin action invoke mbanucu.training.start
```

That opens the training pane split to the right of your current pane,
focused, with the first task. Work in the same tab; the trainer watches
and grades you live.

If you would rather train in the pane you are already in, invoke the
**Start Herdr training in this pane** action instead, or:

```bash
herdr plugin action invoke mbanucu.training.start-here
```

When that pane is sitting at a shell prompt, the trainer runs right
there in the same pane and your shell returns when you quit it with
`Q`. When the pane is busy with another program, the trainer opens in a
split pane instead, so nothing is ever typed into your editor or
agent. Keys inside the training pane: `H` for a hint, `R`
to restart the current task, `S` to skip to the next task without
recording a pass, `T` for the task page, where every task
is listed with its completion state and can be selected to practise
it, and where progress can be reset to start over, `Shift+R` as a
shortcut for that reset, `N` for the next task once one is complete,
`Q` to close. Completed tasks are remembered in the plugin state directory, so
the next session continues where you left off. Practice loops: each
task repeats until you fulfil it in time — one second per step,
so two seconds for the two-step tasks, four for task 4, and
three for task 5 (a 3.0-to-0.0
countdown runs before each attempt, and watching and timing start
only when it ends), and only then
does the trainer move on to the next task (after the last task it
wraps back to task 0). Opening the trainer with everything completed starts at
task 0 again. A slow completion is not recorded as passed, so
reopening the trainer still starts on that task; progress recorded
before the time rule existed does not count as passed either. The **Reset Herdr
training progress** action forgets them again.

## Tasks

0. **Open the keybinds dialog and close it.** Two steps: open the
   dialog with prefix, then `?`, and close it with `Esc`. On Herdr
   builds with client overlay reporting (Michael's fork), the trainer
   observes the dialog through `herdr client overlay` and grades the
   real open-then-close sequence. On stock Herdr, which does not
   expose client overlays, the task falls back to confirming with
   `Enter` in the trainer after closing the dialog.
1. **Split vertically and close the new pane.** Two steps: split the
   training pane so a new pane opens directly to its right (default
   keys: prefix `Ctrl+B`, then `V`; `split_vertical` in Herdr's
   config, after the vertical dividing line), then close that new
   pane again (prefix, then `X`). Splitting horizontally instead is
   detected and
   explained, as is splitting a different pane, and the trainer
   acknowledges the split while it waits for the close.
2. **Split horizontally and close the new pane.** Split the training
   pane so a new pane opens directly below it (prefix, then `Minus`;
   `split_horizontal`, after the horizontal dividing line), then
   close it again (prefix, then `X`). Splitting vertically instead
   is detected and explained as the previous task's split.
3. **Open a new tab and close it.** Two steps: open a tab in the same
   workspace (prefix, then `C`), then close that tab again (prefix,
   then `Shift+X`). Creating a workspace instead is detected and
   explained, and the trainer acknowledges the new tab while it waits
   for the close.

4. **Open a tab, go back, return, and close it.** Four steps in order:
   open a new tab (prefix, then `C`), navigate back to the origin tab
   (prefix, then `P`), navigate back to the new tab (prefix, then
   `N`), and close the new tab (prefix, then `Shift+X`). Closing the
   new tab early is detected and the sequence starts again.
5. **Open a tab, split vertically, and close the tab.** Three steps:
   open a new tab (prefix, then `C`), split its pane vertically so
   two panes sit side by side (prefix, then `V`), then close the
   tab (prefix, then `Shift+X`), which closes both panes at once.
   Splitting horizontally instead is detected and explained, as is
   closing the tab before splitting it.

More tasks are planned — workspaces, focus movement, zoom, copy mode,
agents — each one small, observable, and graded on state. Ideas and task
proposals are welcome as issues.

## How it works

- `herdr-plugin.toml` declares the `trainer` pane and the `start`,
  `start-here`, and `reset-progress` actions (plugin v1 manifest).
- `src/actions.ts` opens the trainer pane through
  `herdr plugin pane open --placement split --direction right --focus`,
  and implements `start-here` on top of `src/start-here.ts`: the
  invoking pane's foreground process is checked with
  `herdr pane process-info`, and only a pane at a shell prompt (or one
  whose shell is busy running the invoke itself) receives the trainer
  command via `herdr pane run`.
- `src/trainer.tsx` is the Ink TUI: a task card with a progress bar, a
  colour-coded status line (watching, not quite, complete), an optional
  hint box, and a key footer, on the alternate screen so quitting
  restores the pane as it was. It re-reads the authoritative Herdr
  state through the CLI (`HERDR_BIN_PATH`) a few times a second.
- `src/tasks.ts` holds the task definitions. Each task declares which
  snapshot parts it needs (`layout`, `panes`, `tabs`), captures a
  baseline when it starts, and grades later snapshots as `waiting`,
  `wrong` (with an explanation of what was observed), or `done`.
- `src/progress.ts` persists completions under
  `$HERDR_PLUGIN_STATE_DIR/progress.json`.
- `dist/` is the compiled output of `src/`, committed so that
  `herdr plugin install` works without a toolchain. The trainer entry
  point is additionally bundled with esbuild, so Ink, React, and their
  dependencies ship inside `dist/trainer.js` (about 430 KB minified,
  license notices in `dist/trainer.js.LEGAL.txt`) instead of being
  installed on the user's machine. CI fails when `dist/` no longer
  matches `src/`.

Adding a task means adding one entry to `src/tasks.ts` with
instructions, a hint, and a checker, plus tests in
`test/tasks.test.mjs`, then running `npm run build` to refresh `dist/`.
Checkers are pure functions over snapshots, so they are testable without
a running Herdr.

## Development

```bash
npm ci
npm run typecheck
npm test          # builds dist/ first, then runs the tests against it
herdr plugin link /path/to/herdr-plugin-training
herdr plugin action invoke mbanucu.training.start
```
