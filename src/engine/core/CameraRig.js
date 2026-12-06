import * as THREE from 'three/webgpu';
import { clamp, damp, DEG2RAD } from '../utils/math.js';

/**
 * Lumina-inspired HD-2D Diorama CameraRig.
 * Narrow FOV (28 deg), elevated miniature angle (34 deg pitch), smooth spring follow,
 * movement look-ahead, subtle yaw orbit, zoom, and combat trauma screen shake.
 */
export class CameraRig {
  constructor(camera, opts = {}) {
    this.camera = camera;
    this.pitch = (opts.pitch ?? 35) * DEG2RAD;
    this.pitchTarget = this.pitch;
    this.yaw = (opts.yaw ?? 0) * DEG2RAD;
    this.yawTarget = this.yaw;
    this.distance = opts.distance ?? 29;
    this.distanceTarget = this.distance;
    this._defaultDistance = this.distance;
    this._bossFraming = false;
    this.minDistance = opts.minDistance ?? 20;
    this.maxDistance = opts.maxDistance ?? 44;
    this.followLambda = opts.followLambda ?? 7.0;
    this.lookAhead = opts.lookAhead ?? 1.8;
    this.targetOffsetY = opts.targetOffsetY ?? 1.1;

    this.focusPoint = new THREE.Vector3(0, 1, 0);
    this._targetPos = new THREE.Vector3(0, 0, 0);
    this._targetVel = new THREE.Vector3(0, 0, 0);

    this._shakeIntensity = 0;
    this._shakeTime = 0;
    this._shakeDur = 0.01;
    this._shakeVec = new THREE.Vector3();

    this.camera.fov = opts.fov ?? 28;
    this.camera.updateProjectionMatrix();
  }

  setTargetPosition(x, y, z, vx = 0, vz = 0) {
    this._targetPos.set(x, y + this.targetOffsetY, z);
    this._targetVel.set(vx, 0, vz);
  }

  shake(intensity = 0.45, duration = 0.22) {
    if (intensity >= this._shakeIntensity || this._shakeTime <= 0) {
      this._shakeIntensity = Math.max(this._shakeIntensity, intensity);
      this._shakeTime = Math.max(this._shakeTime, duration);
      this._shakeDur = Math.max(this._shakeDur, duration);
    }
  }

  zoom(delta) {
    this.distanceTarget = clamp(this.distanceTarget + delta, this.minDistance, this.maxDistance);
  }

  setBossFraming(active) {
    const next = !!active;
    if (next === this._bossFraming) return;
    this._bossFraming = next;
    this._defaultDistance = next ? 36 : 29;
    this.distanceTarget = this._defaultDistance;
    this.pitchTarget = (next ? 38 : 35) * DEG2RAD;
  }

  snap() {
    this.focusPoint.copy(this._targetPos);
    this.yaw = this.yawTarget;
    this.pitch = this.pitchTarget;
    this.distance = this.distanceTarget;
    this._applyPose();
  }

  update(dt, input = null) {
    if (input) {
      if (input.isDown('KeyQ')) this.yawTarget -= 1.0 * dt;
      if (input.isDown('KeyE')) this.yawTarget += 1.0 * dt;
      const camIn = input.getCameraInput?.();
      if (camIn) {
        if (Math.abs(camIn.yaw) > 0.01) this.yawTarget += camIn.yaw * 1.35 * dt;
        if (Math.abs(camIn.zoom) > 0.01) this.zoom(camIn.zoom * 14 * dt);
        if (camIn.reset) {
          this.yawTarget = 0;
          this.distanceTarget = this._defaultDistance;
        }
      }
      this.yawTarget = clamp(this.yawTarget, -0.55, 0.55);
      if (Math.abs(input.wheelDelta) > 0.01) {
        this.zoom(input.wheelDelta * 0.012);
      }
    }

    const desiredX = this._targetPos.x + this._targetVel.x * this.lookAhead;
    const desiredY = this._targetPos.y;
    const desiredZ = this._targetPos.z + this._targetVel.z * this.lookAhead;

    this.focusPoint.x = damp(this.focusPoint.x, desiredX, this.followLambda, dt);
    this.focusPoint.y = damp(this.focusPoint.y, desiredY, this.followLambda, dt);
    this.focusPoint.z = damp(this.focusPoint.z, desiredZ, this.followLambda, dt);

    this.yaw = damp(this.yaw, this.yawTarget, 8, dt);
    this.pitch = damp(this.pitch, this.pitchTarget, 4, dt);
    this.distance = damp(this.distance, this.distanceTarget, 5, dt);

    if (this._shakeTime > 0) {
      this._shakeTime = Math.max(0, this._shakeTime - dt);
      const decay = this._shakeTime / this._shakeDur;
      const mag = this._shakeIntensity * decay * decay;
      this._shakeVec.set(
        (Math.random() * 2 - 1) * mag,
        (Math.random() * 2 - 1) * mag * 0.7,
        (Math.random() * 2 - 1) * mag
      );
      if (this._shakeTime <= 0) this._shakeIntensity = 0;
    } else {
      this._shakeVec.set(0, 0, 0);
    }

    this._applyPose();
  }

  _applyPose() {
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);

    const ox = sy * cp * this.distance;
    const oy = sp * this.distance;
    const oz = cy * cp * this.distance;

    this.camera.position.set(
      this.focusPoint.x + ox + this._shakeVec.x,
      this.focusPoint.y + oy + this._shakeVec.y,
      this.focusPoint.z + oz + this._shakeVec.z
    );
    this.camera.lookAt(
      this.focusPoint.x + this._shakeVec.x * 0.4,
      this.focusPoint.y + this._shakeVec.y * 0.4,
      this.focusPoint.z + this._shakeVec.z * 0.4
    );
  }

  getMoveBasis() {
    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);
    // Screen-right = (+cy, 0, -sy), Screen-down (+Z at yaw=0) = (+sy, 0, +cy)
    return {
      rightX: cy,
      rightZ: -sy,
      downX: sy,
      downZ: cy,
    };
  }
}
