import * as THREE from 'three/webgpu';
import { clamp } from '../utils/math.js';

/**
 * Core HD-2D Engine built on Three.js r186 WebGPURenderer with automatic WebGL2 fallback.
 * Supports `?renderer=webgl` query parameter to force and test the WebGL2 fallback path.
 */
export class Engine {
  constructor(container) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(28, 16 / 9, 0.5, 420);
    this.renderer = null;
    this.backendName = 'Initializing';
    this.isWebGPU = false;

    this._systems = [];
    this._renderFn = null;
    this._raf = 0;
    this._running = false;
    this._lastTime = 0;
    this._resizeObs = null;

    this.width = container.clientWidth || window.innerWidth;
    this.height = container.clientHeight || window.innerHeight;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

    this.time = { elapsed: 0, delta: 0, frame: 0, fps: 60 };
    this._fpsAcc = 0;
    this._fpsFrames = 0;
  }

  async init() {
    const params = new URLSearchParams(window.location.search);
    const forceWebGL = params.get('renderer') === 'webgl';
    const hasNavigatorGPU = typeof navigator !== 'undefined' && !!navigator.gpu;

    let renderer = null;
    if (!forceWebGL && hasNavigatorGPU) {
      try {
        const candidate = new THREE.WebGPURenderer({
          antialias: false,
          powerPreference: 'high-performance',
          forceWebGL: false,
        });
        await candidate.init();
        renderer = candidate;
        this.isWebGPU = !candidate.backend?.isWebGLBackend;
        this.backendName = this.isWebGPU ? 'WebGPU' : 'WebGL2 (Fallback)';
      } catch (err) {
        console.warn('[RRD2 Engine] WebGPU init failed, falling back to WebGL2:', err);
      }
    }

    if (!renderer) {
      renderer = new THREE.WebGPURenderer({
        antialias: false,
        powerPreference: 'high-performance',
        forceWebGL: true,
      });
      await renderer.init();
      this.isWebGPU = false;
      this.backendName = forceWebGL ? 'WebGL2 (Forced)' : 'WebGL2 (Fallback)';
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    this.renderer = renderer;
    const dom = renderer.domElement;
    dom.style.width = '100%';
    dom.style.height = '100%';
    dom.style.display = 'block';
    this.container.appendChild(dom);

    this._onResize();
    this._resizeObs = new ResizeObserver(() => this._onResize());
    this._resizeObs.observe(this.container);
    window.addEventListener('resize', () => this._onResize());

    return this;
  }

  _onResize() {
    if (!this.renderer) return;
    this.width = Math.max(1, this.container.clientWidth || window.innerWidth);
    this.height = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 1.75);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(this.width, this.height, false);
    for (const s of this._systems) {
      if (s.onResize) s.onResize(this.width, this.height, this.pixelRatio);
    }
  }

  addSystem(system, order = 0) {
    system.__order = order;
    this._systems.push(system);
    this._systems.sort((a, b) => a.__order - b.__order);
  }

  setRenderFn(fn) {
    this._renderFn = fn;
  }

  start() {
    if (this._running) return;
    this._running = true;
    this._lastTime = performance.now();
    const tick = (now) => {
      if (!this._running) return;
      this._raf = requestAnimationFrame(tick);
      const rawDt = (now - this._lastTime) / 1000;
      this._lastTime = now;
      const dt = clamp(rawDt, 0.0001, 0.05);
      this.time.delta = dt;
      this.time.elapsed += dt;
      this.time.frame++;

      this._fpsAcc += rawDt;
      this._fpsFrames++;
      if (this._fpsAcc >= 0.5) {
        this.time.fps = Math.round(this._fpsFrames / this._fpsAcc);
        this._fpsAcc = 0;
        this._fpsFrames = 0;
      }

      for (const s of this._systems) {
        if (s.update) s.update(dt, this.time.elapsed, this);
      }
      for (const s of this._systems) {
        if (s.lateUpdate) s.lateUpdate(dt, this.time.elapsed, this);
      }

      if (this._renderFn) {
        this._renderFn(dt, this.time.elapsed);
      } else if (this.renderer) {
        this.renderer.render(this.scene, this.camera);
      }
    };
    this._raf = requestAnimationFrame(tick);
  }

  stop() {
    this._running = false;
    if (this._raf) cancelAnimationFrame(this._raf);
  }

  dispose() {
    this.stop();
    if (this._resizeObs) this._resizeObs.disconnect();
    for (const s of this._systems) {
      if (s.dispose) s.dispose();
    }
    if (this.renderer) this.renderer.dispose();
  }
}
