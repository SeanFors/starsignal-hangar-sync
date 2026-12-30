const STICK_THRESHOLD = 0.55;
const REPEAT_MS = 240;
const BUTTON = { a: 0, b: 1, up: 12, down: 13 };
const FOCUSABLE = 'button, summary, input[type="url"], input[type="checkbox"], a[href]';

function getFocusableControls() {
  return [...document.querySelectorAll(FOCUSABLE)].filter((el) => {
    if (el.disabled || el.closest('.hidden')) return false;
    const details = el.closest('details');
    return !details || details.open || el.tagName === 'SUMMARY';
  });
}

function moveFocus(step) {
  const controls = getFocusableControls();
  if (controls.length === 0) return;
  const current = controls.indexOf(document.activeElement);
  const start = current === -1 && step < 0 ? 0 : current;
  const target = controls[(start + step + controls.length) % controls.length];
  target.focus();
  target.scrollIntoView({ block: 'nearest' });
}

function activateFocused() {
  const controls = getFocusableControls();
  const active = document.activeElement;
  if (!controls.includes(active)) controls[0]?.focus();
  else if (active.type !== 'url') active.click();
}

/** Lets a gamepad drive the popup: up and down move focus, A activates, B closes. */
export function initGamepadNavigation() {
  let frame = 0;
  let previous = { step: 0, a: false, b: false };
  let lastMoveAt = 0;

  const getGamepad = () => navigator.getGamepads().find((pad) => pad?.connected);

  const poll = (now) => {
    const pad = getGamepad();
    if (!pad) {
      frame = 0;
      previous = { step: 0, a: false, b: false };
      return;
    }

    const isPressed = (index) => Boolean(pad.buttons[index]?.pressed);
    const stickY = pad.axes[1] ?? 0;
    const up = isPressed(BUTTON.up) || stickY < -STICK_THRESHOLD;
    const down = isPressed(BUTTON.down) || stickY > STICK_THRESHOLD;
    const step = Number(down) - Number(up);
    const a = isPressed(BUTTON.a);
    const b = isPressed(BUTTON.b);

    if (step !== 0 && (step !== previous.step || now - lastMoveAt >= REPEAT_MS)) {
      moveFocus(step);
      lastMoveAt = now;
    }
    if (a && !previous.a) activateFocused();
    if (b && !previous.b) {
      window.close();
      return;
    }

    previous = { step, a, b };
    frame = requestAnimationFrame(poll);
  };

  const start = () => {
    if (!frame && getGamepad()) frame = requestAnimationFrame(poll);
  };
  window.addEventListener('gamepadconnected', start);
  start();
}
