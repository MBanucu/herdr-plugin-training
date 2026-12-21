import assert from "node:assert/strict";
import test from "node:test";

import { assessPane, buildTrainerCommand } from "../dist/start-here.js";

test("shell in the foreground means the pane is at a prompt", () => {
  const info = {
    pane_id: "w1:p1",
    shell_pid: 100,
    foreground_process_group_id: 100,
    foreground_processes: [{ pid: 100, name: "bash", argv: ["-bash"] }],
  };
  assert.equal(assessPane(info).kind, "shell-idle");
});

test("invoking start-here from the pane shell is safe to queue into", () => {
  const info = {
    pane_id: "w1:p1",
    shell_pid: 100,
    foreground_process_group_id: 200,
    foreground_processes: [
      {
        pid: 200,
        name: "herdr",
        argv: [
          "herdr",
          "plugin",
          "action",
          "invoke",
          "mbanucu.training.start-here",
        ],
      },
    ],
  };
  assert.equal(assessPane(info).kind, "invoking-cli");
});

test("an editor or agent in the foreground means busy", () => {
  const info = {
    pane_id: "w1:p1",
    shell_pid: 100,
    foreground_process_group_id: 300,
    foreground_processes: [{ pid: 300, name: "nvim", argv: ["nvim", "x.ts"] }],
  };
  const verdict = assessPane(info);
  assert.equal(verdict.kind, "busy");
  assert.equal(verdict.foreground, "nvim");
});

test("trainer command quotes paths and passes pane and state dir", () => {
  const command = buildTrainerCommand({
    nodePath: "/usr/bin/node",
    trainerPath: "/home/user/plugins/herdr training/dist/trainer.js",
    paneId: "w1:p1",
    stateDir: "/home/user/.local/state/herdr/plugins/mbanucu.training",
  });
  assert.equal(
    command,
    '"/usr/bin/node" "/home/user/plugins/herdr training/dist/trainer.js" ' +
      '--pane-id w1:p1 --state-dir "/home/user/.local/state/herdr/plugins/mbanucu.training"',
  );
});

test("unsafe paths and pane ids are refused", () => {
  const base = {
    nodePath: "/usr/bin/node",
    trainerPath: "/plugins/dist/trainer.js",
    paneId: "w1:p1",
    stateDir: "/state",
  };
  assert.equal(buildTrainerCommand({ ...base, trainerPath: '/a"b/trainer.js' }), null);
  assert.equal(buildTrainerCommand({ ...base, stateDir: "/state/$HOME" }), null);
  assert.equal(buildTrainerCommand({ ...base, paneId: "w1:p1; rm -rf /" }), null);
});
