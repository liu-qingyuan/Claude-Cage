import test from "node:test";
import assert from "node:assert/strict";
import { installReorderedTapGuard } from "./reordered-tap.mjs";

function setup() {
  let now = 0;
  const timers = [];
  const listeners = {};
  class PointerEvent { constructor(type, init) { Object.assign(this, init, { type, isTrusted: false }); } }
  const view = {
    PointerEvent,
    performance: { now: () => now },
    setTimeout: (fn, ms) => timers.push({ fn, at: now + ms }),
    addEventListener: (type, fn) => (listeners[type] ||= new Set()).add(fn),
    removeEventListener: (type, fn) => listeners[type]?.delete(fn),
  };
  const element = (tagName, parentElement = null) => {
    const node = { tagName, parentElement, isConnected: true, dispatched: [], clicks: 0, captured: new Set(), released: [] };
    node.dispatchEvent = (event) => node.dispatched.push(event);
    node.click = () => { node.clicks++; };
    node.hasPointerCapture = (id) => node.captured.has(id);
    node.releasePointerCapture = (id) => { node.captured.delete(id); node.released.push(id); };
    return node;
  };
  const fire = (type, init) => [...(listeners[type] || [])].forEach((fn) => fn({ isTrusted: true, pointerId: 1,
    pointerType: "mouse", isPrimary: true, button: 0, buttons: 0, clientX: 10, clientY: 20, ...init, type }));
  const run = (until) => {
    now = until;
    for (let due; (due = timers.filter((timer) => timer.at <= now)).length;) {
      for (const timer of due) { timers.splice(timers.indexOf(timer), 1); timer.fn(); }
    }
  };
  const dispose = installReorderedTapGuard(view);
  return { view, element, fire, run, dispose, at: (t) => { now = t; } };
}

test("a tap delivered as pointerup, then pointerdown, is released and clicked", () => {
  const { element, fire, run, at } = setup();
  const tab = element("DIV");
  const button = element("BUTTON", tab);
  at(1000); fire("pointerup", { target: button });
  at(1002); fire("pointerdown", { target: button });
  // The drag code captured the pointer while handling the press.
  tab.captured.add(1);
  run(1002);
  assert.equal(button.dispatched.length, 1);
  assert.equal(button.dispatched[0].type, "pointerup");
  assert.equal(button.dispatched[0].bubbles, true);
  assert.equal(button.dispatched[0].pointerId, 1);
  assert.deepEqual(tab.released, [1]);
  assert.equal(button.clicks, 0, "waits for WebKit's own click first");
  run(1100);
  assert.equal(button.clicks, 1);
});

test("a click from WebKit is not repeated", () => {
  const { element, fire, run, at } = setup();
  const button = element("BUTTON");
  at(1000); fire("pointerup", { target: button });
  at(1001); fire("pointerdown", { target: button });
  run(1001);
  fire("click", { target: button });
  run(1200);
  assert.equal(button.dispatched.length, 1);
  assert.equal(button.clicks, 0);
});

test("ordinary presses, drags and later taps are left alone", () => {
  const { element, fire, run, at } = setup();
  const button = element("BUTTON");
  // A press that is still held.
  at(1000); fire("pointerup", { target: button });
  at(1002); fire("pointerdown", { target: button, buttons: 1 });
  // A tap after a normal gap.
  at(2000); fire("pointerup", { target: button });
  at(2100); fire("pointerdown", { target: button });
  // Another button's release.
  at(3000); fire("pointerup", { target: button, button: 2 });
  at(3001); fire("pointerdown", { target: button });
  // A press without any release before it.
  at(4000); fire("pointerdown", { target: button });
  run(5000);
  assert.equal(button.dispatched.length, 0);
  assert.equal(button.clicks, 0);
});

test("noVNC canvases are completed by the RFB patch instead", () => {
  const { element, fire, run, at } = setup();
  const canvas = element("CANVAS");
  at(1000); fire("pointerup", { target: canvas });
  at(1002); fire("pointerdown", { target: canvas });
  run(1200);
  assert.equal(canvas.dispatched.length, 0);
  assert.equal(canvas.clicks, 0);
});
