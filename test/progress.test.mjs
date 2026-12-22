import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  loadProgress,
  passedWithin,
  recordCompletion,
  resetProgress,
  saveProgress,
} from "../dist/progress.js";

function freshEnv() {
  return { HERDR_PLUGIN_STATE_DIR: mkdtempSync(join(tmpdir(), "herdr-training-")) };
}

test("progress starts empty, records completions, and resets", () => {
  const env = freshEnv();
  assert.deepEqual(loadProgress(env), { completed: {} });

  recordCompletion("split-right", 2, 800, env);
  const after = loadProgress(env);
  assert.equal(after.completed["split-right"].attempts, 2);
  assert.equal(after.completed["split-right"].completions, 1);
  assert.ok(after.completed["split-right"].at);

  recordCompletion("split-right", 1, 650, env);
  const again = loadProgress(env);
  assert.equal(again.completed["split-right"].attempts, 3);
  assert.equal(again.completed["split-right"].completions, 2);

  resetProgress(env);
  assert.deepEqual(loadProgress(env), { completed: {} });
});

test("only a completion within the target time counts as passed", () => {
  const env = freshEnv();
  assert.equal(passedWithin(loadProgress(env), "split-right", 1000), false);
  recordCompletion("split-right", 1, 800, env);
  assert.equal(loadProgress(env).completed["split-right"].bestMs, 800);
  assert.equal(passedWithin(loadProgress(env), "split-right", 1000), true);
  // A slower later run does not lose the best time.
  recordCompletion("split-right", 1, 2500, env);
  assert.equal(loadProgress(env).completed["split-right"].bestMs, 800);
  assert.equal(passedWithin(loadProgress(env), "split-right", 1000), true);
});

test("progress recorded before timing existed does not count as passed", () => {
  const env = freshEnv();
  saveProgress(
    {
      completed: {
        "split-right": { at: "2026-12-21T00:00:00.000Z", attempts: 1, completions: 1 },
      },
    },
    env,
  );
  assert.equal(passedWithin(loadProgress(env), "split-right", 1000), false);
});
