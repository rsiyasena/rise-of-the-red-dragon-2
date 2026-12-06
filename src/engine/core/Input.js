/**
 * Unified Keyboard + Gamepad + Touch virtual-joystick input manager.
 */
export class Input {
  constructor(target = window) {
    this._down = new Set();
    this._pressed = new Set();
    this.wheelDelta = 0;
    this.touchVec = { x: 0, y: 0 };
    this._padPrev = {};

    this._onKeyDown = (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        if (document.activeElement?.tagName !== 'INPUT') e.preventDefault();
      }
      if (!this._down.has(e.code)) this._pressed.add(e.code);
      this._down.add(e.code);
    };
    this._onKeyUp = (e) => {
      this._down.delete(e.code);
    };
    this._onBlur = () => {
      this._down.clear();
      this._pressed.clear();
      this.touchVec.x = 0;
      this.touchVec.y = 0;
    };
    this._onWheel = (e) => {
      if (e.target?.closest?.('.modal-card, .char-grid, .scrollable')) return;
      this.wheelDelta += e.deltaY;
    };

    target.addEventListener('keydown', this._onKeyDown, { passive: false });
    target.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    window.addEventListener('wheel', this._onWheel, { passive: true });
    this._target = target;
  }

  isDown(code) { return this._down.has(code); }
  wasPressed(code) { return this._pressed.has(code); }

  getMoveVector() {
    let x = 0;
    let y = 0;
    if (this._down.has('KeyA') || this._down.has('ArrowLeft')) x -= 1;
    if (this._down.has('KeyD') || this._down.has('ArrowRight')) x += 1;
    if (this._down.has('KeyW') || this._down.has('ArrowUp')) y -= 1;
    if (this._down.has('KeyS') || this._down.has('ArrowDown')) y += 1;

    // Merge virtual touch stick
    if (Math.hypot(this.touchVec.x, this.touchVec.y) > 0.05) {
      x += this.touchVec.x;
      y += this.touchVec.y;
    }

    // Merge gamepad left stick / d-pad
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of pads) {
      if (!gp || !gp.connected) continue;
      const ax = gp.axes[0] || 0;
      const ay = gp.axes[1] || 0;
      if (Math.hypot(ax, ay) > 0.18) {
        x += ax;
        y += ay;
      }
      if (gp.buttons[14]?.pressed) x -= 1;
      if (gp.buttons[15]?.pressed) x += 1;
      if (gp.buttons[12]?.pressed) y -= 1;
      if (gp.buttons[13]?.pressed) y += 1;
      break;
    }

    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    return { x, y };
  }

  pollGamepadDash() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of pads) {
      if (!gp || !gp.connected) continue;
      const b = !!(gp.buttons[0]?.pressed || gp.buttons[1]?.pressed || gp.buttons[5]?.pressed);
      const edge = b && !this._padPrev.dash;
      this._padPrev.dash = b;
      return edge;
    }
    return false;
  }

  endFrame() {
    this._pressed.clear();
    this.wheelDelta = 0;
  }

  dispose() {
    this._target.removeEventListener('keydown', this._onKeyDown);
    this._target.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    window.removeEventListener('wheel', this._onWheel);
  }
}
