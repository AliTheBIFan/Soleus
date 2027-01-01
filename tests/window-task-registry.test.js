const { test } = require("node:test");
const assert = require("node:assert/strict");
const { WindowTaskRegistry } = require("../src/main/window-task-registry");

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

test("closing a window cancels every task and waits for all cleanup promises", async () => {
  const registry = new WindowTaskRegistry();
  const work = deferred();
  let canceled = 0;
  let cleaned = false;
  const task = registry.run(12, () => { canceled++; }, async () => {
    try { await work.promise; }
    finally { cleaned = true; }
  });

  await Promise.resolve();
  let closed = false;
  const closing = registry.close(12).then(() => { closed = true; });
  assert.equal(canceled, 1);
  await Promise.resolve();
  assert.equal(closed, false);
  work.resolve();
  await Promise.all([task, closing]);
  assert.equal(cleaned, true);
  assert.equal(closed, true);
});

test("a task cannot start after its owner window begins closing", async () => {
  const registry = new WindowTaskRegistry();
  let started = false;
  await registry.close(7);
  assert.throws(() => registry.run(7, () => {}, () => { started = true; }),
    /window is closing/i);
  assert.equal(started, false);
});

test("closing one window does not cancel another window's tasks", async () => {
  const registry = new WindowTaskRegistry();
  const first = deferred(), second = deferred();
  let firstCanceled = false, secondCanceled = false;
  const a = registry.run("a", () => { firstCanceled = true; }, () => first.promise);
  const b = registry.run("b", () => { secondCanceled = true; }, () => second.promise);
  await Promise.resolve();
  const closing = registry.close("a");
  assert.equal(firstCanceled, true);
  assert.equal(secondCanceled, false);
  first.resolve();
  await Promise.all([a, closing]);
  second.resolve();
  await b;
});
