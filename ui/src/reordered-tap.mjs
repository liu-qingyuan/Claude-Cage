// WebKit bug 219670: with an input method active, a macOS trackpad tap can
// reach the page as pointerup, then pointerdown. The late press reads its
// button as released (buttons lacks it) and no pointerup follows, so every
// pointer-captured drag in the workbench (tab reorder, sidebar and terminal
// dividers, plugin windows) would follow the pointer until the next click.
// Such a tap produces no click either.
//
// After the page has handled that press, end it with a pointerup on the same
// target, as the user did, and click once if WebKit sent no click of its own.
// noVNC canvases are left out: the RFB patch completes their taps itself.

const WINDOW = 30; // ms between the handled release and the late press
const CLICK_WAIT = 80;
const BUTTON_BITS = [1, 4, 2, 8, 16];

export function installReorderedTapGuard(view = window) {
  let lastUp = null;
  const onUp = (event) => {
    if (event.isTrusted) lastUp = { button: event.button, pointerId: event.pointerId, time: view.performance.now() };
  };
  const onDown = (event) => {
    const bit = BUTTON_BITS[event.button];
    const up = lastUp;
    lastUp = null;
    if (!event.isTrusted || !bit || (event.buttons & bit) || !up || up.button !== event.button) return;
    const gap = view.performance.now() - up.time;
    if (!(gap >= 0 && gap <= WINDOW)) return;
    const target = event.target;
    if (!target || target.tagName === "CANVAS") return;
    const init = {
      bubbles: true, cancelable: true, composed: true, pointerId: event.pointerId,
      pointerType: event.pointerType, isPrimary: event.isPrimary, button: event.button, buttons: 0,
      clientX: event.clientX, clientY: event.clientY, screenX: event.screenX, screenY: event.screenY,
    };
    let clicked = false;
    const sawClick = (click) => { if (click.isTrusted) clicked = true; };
    view.addEventListener("click", sawClick, true);
    // Run after every listener of this pointerdown, including React's root.
    view.setTimeout(() => {
      target.dispatchEvent(new view.PointerEvent("pointerup", init));
      for (const element of [target, ...ancestors(target)]) {
        try {
          if (element.hasPointerCapture?.(event.pointerId)) element.releasePointerCapture(event.pointerId);
        } catch { /* already released */ }
      }
      view.setTimeout(() => {
        view.removeEventListener("click", sawClick, true);
        if (!clicked && event.button === 0 && target.isConnected) target.click?.();
      }, CLICK_WAIT);
    }, 0);
  };
  view.addEventListener("pointerup", onUp, true);
  view.addEventListener("pointerdown", onDown, true);
  return () => {
    view.removeEventListener("pointerup", onUp, true);
    view.removeEventListener("pointerdown", onDown, true);
  };
}

function* ancestors(node) {
  for (let parent = node.parentElement; parent; parent = parent.parentElement) yield parent;
}
