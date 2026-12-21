import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  loadProgress,
  recordCompletion,
  resetProgress,
} from "../dist/progress.js";

function freshEnv() {
  return { HERDR_PLUGIN_STATE_DIR: mkdtempSync(join(tmpdir(), "herdr-training-")) };
}

test("progress starts empty, records completions, and resets", () => {
  const env = freshEnv();
  assert.deepEqual(loadProgress(env), { completed: {} });

  recordCompletion("split-right", 2, env);
  const after = loadProgress(env);
  assert.equal(after.completed["split-right"].attempts, 2);
  assert.equal(after.completed["split-right"].completions, 1);
  assert.ok(after.completed["split-right"].at);

  recordCompletion("split-right", 1, env);
  const again = loadProgress(env);
  assert.equal(again.completed["split-right"].attempts, 3);
  assert.equal(again.completed["split-right"].completions, 2);

  resetProgress(env);
  assert.deepEqual(loadProgress(env), { completed: {} });
});
