import assert from "node:assert/strict";
import test from "node:test";

import { relativeDirection, taskById } from "../dist/tasks.js";

const task = taskById("split-right");
const context = { trainerPaneId: "w1:p2" };

function pane(pane_id, x, y, width, height) {
  return { pane_id, focused: false, rect: { x, y, width, height } };
}

function snapshot(panes) {
  return {
    layout: {
      tab_id: "w1:t1",
      workspace_id: "w1",
      focused_pane_id: "w1:p2",
      zoomed: false,
      panes,
    },
  };
}

// The user pane on the left, the trainer split to its right: the state
// the task starts in.
const start = snapshot([
  pane("w1:p1", 0, 0, 60, 40),
  pane("w1:p2", 60, 0, 60, 40),
]);
const baseline = task.baseline(start, context);

test("relativeDirection finds adjacent panes and ignores distant ones", () => {
  const anchor = { x: 60, y: 0, width: 60, height: 40 };
  assert.equal(relativeDirection(anchor, { x: 120, y: 0, width: 30, height: 40 }), "right");
  assert.equal(relativeDirection(anchor, { x: 0, y: 0, width: 60, height: 40 }), "left");
  assert.equal(relativeDirection(anchor, { x: 60, y: 40, width: 60, height: 20 }), "below");
  assert.equal(relativeDirection(anchor, { x: 60, y: -20, width: 60, height: 20 }), "above");
  assert.equal(relativeDirection(anchor, { x: 200, y: 0, width: 30, height: 40 }), null);
  // Adjacent in x but with no vertical overlap is not "to the right".
  assert.equal(relativeDirection(anchor, { x: 120, y: 40, width: 30, height: 20 }), null);
});

test("no new pane yet means waiting", () => {
  assert.equal(task.check(baseline, start).status, "waiting");
});

test("splitting the trainer to the right completes the task", () => {
  const after = snapshot([
    pane("w1:p1", 0, 0, 60, 40),
    pane("w1:p2", 60, 0, 30, 40),
    pane("w1:p3", 90, 0, 30, 40),
  ]);
  assert.equal(task.check(baseline, after).status, "done");
});

test("splitting down is graded wrong with an explanation", () => {
  const after = snapshot([
    pane("w1:p1", 0, 0, 60, 40),
    pane("w1:p2", 60, 0, 60, 20),
    pane("w1:p3", 60, 20, 60, 20),
  ]);
  const verdict = task.check(baseline, after);
  assert.equal(verdict.status, "wrong");
  assert.match(verdict.message, /below/);
});

test("splitting a different pane is not silently accepted", () => {
  const after = snapshot([
    pane("w1:p1", 0, 0, 30, 40),
    pane("w1:p3", 30, 0, 30, 40),
    pane("w1:p2", 60, 0, 60, 40),
  ]);
  const verdict = task.check(baseline, after);
  assert.equal(verdict.status, "wrong");
  assert.match(verdict.message, /training pane itself/);
});

test("a wrong split followed by a correct split still completes", () => {
  const after = snapshot([
    pane("w1:p1", 0, 0, 60, 40),
    pane("w1:p2", 60, 0, 30, 20),
    pane("w1:p3", 60, 20, 60, 20),
    pane("w1:p4", 90, 0, 30, 20),
  ]);
  assert.equal(task.check(baseline, after).status, "done");
});

test("closing the wrong pane returns to waiting", () => {
  const wrong = snapshot([
    pane("w1:p1", 0, 0, 60, 40),
    pane("w1:p2", 60, 0, 60, 20),
    pane("w1:p3", 60, 20, 60, 20),
  ]);
  assert.equal(task.check(baseline, wrong).status, "wrong");
  assert.equal(task.check(baseline, start).status, "waiting");
});
