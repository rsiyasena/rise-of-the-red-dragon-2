/**
 * Unified Keyboard + Full End-to-End Gamepad + Touch virtual-joystick input manager.
 * Supports Standard Gamepad mapping (Xbox, DualSense/DS4, Switch Pro, Steam Deck, 8BitDo):
 *  - Left Stick / D-Pad: Movement & Menu Navigation (with smooth deadzone + repeat)
 *  - Right Stick: Camera Yaw Orbit (X) & Zoom (Y), R3: Reset Camera
 *  - A / B / X / RB / RT: Sea Dash in gameplay (with post-menu lockout)
 *  - A: Menu Confirm · B: Menu Back / Resume · LB/RB: Quick Cycle
 *  - Start (9): Pause / Quick Start · Select (8): Mute Audio
 *  - Dual-Rumble haptics when supported by the browser/controller.
 */
export class Input {
  constructor(target = window) {
    this._down = new Set();
    this._pressed = new Set();
    this.wheelDelta = 0;
    this.touchVec = { x: 0, y: 0 };

    // Gamepad state
    this.gamepadConnected = false;
    this.gamepadName = '';
    this.usingGamepad = false;
    this._lastMouseX = null;
    this._lastMouseY = null;
    this._padBtns = new Map();
    this._padPrevBtns = new Map();
    this._padPressed = new Set();
    this._dashLockout = 0;

    // Right-stick camera & menu repeat state
    this._camYaw = 0;
    this._camZoom = 0;
    this._navX = 0;
    this._navY = 0;
    this._navDirX = 0;
    this._navDirY = 0;
    this._navRepeatT = 0;

    this._onKeyDown = (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        if (document.activeElement?.tagName !== 'INPUT') e.preventDefault();
      }
      if (!this._down.has(e.code)) this._pressed.add(e.code);
      this._down.add(e.code);
      this.usingGamepad = false;
    };
    this._onKeyUp = (e) => {
      this._down.delete(e.code);
    };
    this._onMouseMove = (e) => {
      if (this._lastMouseX !== null) {
        const moveDist = Math.hypot(e.clientX - this._lastMouseX, e.clientY - this._lastMouseY);
        if (moveDist > 24 && this.usingGamepad) this.usingGamepad = false;
      }
      this._lastMouseX = e.clientX;
      this._lastMouseY = e.clientY;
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
    this._onPadConnected = (e) => {
      if (e.gamepad) {
        this.gamepadConnected = true;
        this.gamepadName = e.gamepad.id || 'Controller';
        this.usingGamepad = true;
      }
    };
    this._onPadDisconnected = () => {
      const gp = this._getActiveGamepad();
      this.gamepadConnected = !!gp;
      this.gamepadName = gp ? (gp.id || 'Controller') : '';
      if (!gp) this.usingGamepad = false;
    };

    target.addEventListener('keydown', this._onKeyDown, { passive: false });
    target.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('mousemove', this._onMouseMove, { passive: true });
    window.addEventListener('blur', this._onBlur);
    window.addEventListener('wheel', this._onWheel, { passive: true });
    window.addEventListener('gamepadconnected', this._onPadConnected);
    window.addEventListener('gamepaddisconnected', this._onPadDisconnected);
    this._target = target;
  }

  _getActiveGamepad() {
    if (!navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (gp && gp.connected) return gp;
    }
    return null;
  }

  isDown(code) { return this._down.has(code); }
  wasPressed(code) { return this._pressed.has(code); }

  /** Prevent the A/B press that closes a menu from triggering Sea Dash on frame 1 */
  suppressDash(seconds = 0.24) {
    this._dashLockout = Math.max(this._dashLockout, seconds);
  }

  /** Poll connected gamepad once per frame (call before reading gamepad actions or menu nav) */
  pollGamepad(dt = 0.016) {
    this._padPressed.clear();
    this._navX = 0;
    this._navY = 0;
    this._camYaw = 0;
    this._camZoom = 0;
    if (this._dashLockout > 0) this._dashLockout = Math.max(0, this._dashLockout - dt);

    const gp = this._getActiveGamepad();
    const wasConnected = this.gamepadConnected;
    this.gamepadConnected = !!gp;
    if (!gp) {
      this._padBtns.clear();
      this._padPrevBtns.clear();
      this._navDirX = 0;
      this._navDirY = 0;
      this._navRepeatT = 0;
      return;
    }
    if (!wasConnected) this.usingGamepad = true;
    this.gamepadName = gp.id || 'Controller';

    const btnDown = (idx, thresh = 0.45) => {
      const b = gp.buttons[idx];
      return !!(b && (b.pressed || (typeof b.value === 'number' && b.value > thresh)));
    };

    const actions = {
      confirm: btnDown(0),                              // A / Cross
      back: btnDown(1),                                 // B / Circle
      x: btnDown(2),                                    // X / Square
      y: btnDown(3),                                    // Y / Triangle
      lb: btnDown(4),                                   // LB / L1
      rb: btnDown(5),                                   // RB / R1
      lt: btnDown(6),                                   // LT / L2
      rt: btnDown(7),                                   // RT / R2
      select: btnDown(8),                               // Back / View / Share
      start: btnDown(9),                                // Start / Menu / Options
      l3: btnDown(10),                                  // Left Stick Click
      r3: btnDown(11),                                  // Right Stick Click
      up: btnDown(12),                                  // D-Pad Up
      down: btnDown(13),                                // D-Pad Down
      left: btnDown(14),                                // D-Pad Left
      right: btnDown(15),                               // D-Pad Right
      dash: btnDown(0) || btnDown(1) || btnDown(2) || btnDown(5) || btnDown(7),
    };

    let anyActivity = false;
    for (const [name, cur] of Object.entries(actions)) {
      const prev = !!this._padBtns.get(name);
      if (cur && !prev) this._padPressed.add(name);
      if (cur) anyActivity = true;
      this._padPrevBtns.set(name, prev);
      this._padBtns.set(name, cur);
    }

    // Left stick for menu navigation & activity detection
    const lx = gp.axes[0] || 0;
    const ly = gp.axes[1] || 0;
    if (Math.hypot(lx, ly) > 0.22) anyActivity = true;

    // Right stick for HD-2D diorama camera orbit & zoom
    const rx = gp.axes[2] || 0;
    const ry = gp.axes[3] || 0;
    const rMag = Math.hypot(rx, ry);
    if (rMag > 0.2) {
      anyActivity = true;
      const scale = Math.min(1, (rMag - 0.2) / 0.8) / rMag;
      this._camYaw = rx * scale;
      this._camZoom = ry * scale;
    }

    if (anyActivity) this.usingGamepad = true;

    // Menu directional navigation with crisp console auto-repeat
    let dirX = 0;
    let dirY = 0;
    if (actions.left || lx < -0.55) dirX = -1;
    else if (actions.right || lx > 0.55) dirX = 1;
    if (actions.up || ly < -0.55) dirY = -1;
    else if (actions.down || ly > 0.55) dirY = 1;

    if (dirX !== 0 || dirY !== 0) {
      if (dirX !== this._navDirX || dirY !== this._navDirY) {
        this._navX = dirX;
        this._navY = dirY;
        this._navDirX = dirX;
        this._navDirY = dirY;
        this._navRepeatT = 0.34;
      } else {
        this._navRepeatT -= dt;
        if (this._navRepeatT <= 0) {
          this._navX = dirX;
          this._navY = dirY;
          this._navRepeatT = 0.14;
        }
      }
    } else {
      this._navDirX = 0;
      this._navDirY = 0;
      this._navRepeatT = 0;
    }
  }

  wasGamepadPressed(action) {
    return this._padPressed.has(action);
  }

  isGamepadDown(action) {
    return !!this._padBtns.get(action);
  }

  pollGamepadDash() {
    if (this._dashLockout > 0) return false;
    return this._padPressed.has('dash');
  }

  getMenuNav() {
    return {
      x: this._navX,
      y: this._navY,
      confirm: this._padPressed.has('confirm'),
      back: this._padPressed.has('back'),
      start: this._padPressed.has('start'),
      lb: this._padPressed.has('lb'),
      rb: this._padPressed.has('rb'),
    };
  }

  getCameraInput() {
    return {
      yaw: this._camYaw,
      zoom: this._camZoom,
      reset: this._padPressed.has('r3'),
    };
  }

  /** Trigger dual-rumble controller haptics if supported */
  rumble(strong = 0.35, weak = 0.25, durationMs = 100) {
    if (!this.usingGamepad) return;
    const gp = this._getActiveGamepad();
    const act = gp?.vibrationActuator;
    if (!act || typeof act.playEffect !== 'function') return;
    try {
      act.playEffect('dual-rumble', {
        startDelay: 0,
        duration: Math.max(20, Math.min(450, durationMs)),
        strongMagnitude: Math.max(0, Math.min(1, strong)),
        weakMagnitude: Math.max(0, Math.min(1, weak)),
      }).catch?.(() => {});
    } catch (_) {
      // Ignore browsers/devices without dual-rumble support
    }
  }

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

    // Merge gamepad left stick (smooth radial deadzone) / D-pad
    const gp = this._getActiveGamepad();
    if (gp) {
      const ax = gp.axes[0] || 0;
      const ay = gp.axes[1] || 0;
      const mag = Math.hypot(ax, ay);
      if (mag > 0.18) {
        const norm = Math.min(1, (mag - 0.18) / 0.82) / mag;
        x += ax * norm;
        y += ay * norm;
      }
      if (gp.buttons[14]?.pressed) x -= 1;
      if (gp.buttons[15]?.pressed) x += 1;
      if (gp.buttons[12]?.pressed) y -= 1;
      if (gp.buttons[13]?.pressed) y += 1;
    }

    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    return { x, y };
  }

  endFrame() {
    this._pressed.clear();
    this._padPressed.clear();
    this.wheelDelta = 0;
  }

  dispose() {
    this._target.removeEventListener('keydown', this._onKeyDown);
    this._target.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('mousemove', this._onMouseMove);
    window.removeEventListener('blur', this._onBlur);
    window.removeEventListener('wheel', this._onWheel);
    window.removeEventListener('gamepadconnected', this._onPadConnected);
    window.removeEventListener('gamepaddisconnected', this._onPadDisconnected);
  }
}
