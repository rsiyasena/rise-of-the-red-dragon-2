import * as THREE from 'three/webgpu';
import {
  pass,
  uniform,
  uv,
  float,
  vec2,
  vec3,
  vec4,
  mix,
  smoothstep,
  abs,
  dot,
  length,
  clamp,
  max,
  sin,
  fract,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js';

/**
 * HD-2D Post-Processing Pipeline written purely in Three.js Shading Language (TSL).
 * Compiles natively to WGSL on WebGPU and GLSL on WebGL2!
 *
 * Stages:
 *   1. Scene Pass (HDR linear)
 *   2. Lumina-style Tilt-Shift Depth of Field (half-res Gaussian bokeh blended by vertical focus band)
 *   3. Selective HDR Bloom (lanterns, dragon steel slashes, fire talismans, lightning, pearls, ocean glints)
 *   4. Cinematic HD-2D Color Grade (warm-gold/teal split toning, contrast, saturation, vignette, hurt flash, grain)
 */
export class PostFX {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.enabled = true;

    this.uTiltStrength = uniform(0.85);
    this.uFocusCenter = uniform(0.50);
    this.uFocusWidth = uniform(0.22);
    this.uVignette = uniform(0.42);
    this.uHurt = uniform(0.0);
    this.uTime = uniform(0.0);
    this.uStormFlash = uniform(0.0);
    this.uSaturation = uniform(1.14);
    this.uContrast = uniform(1.06);

    this.pipeline = new THREE.RenderPipeline(renderer);

    const scenePass = pass(scene, camera);
    const sceneColor = scenePass.getTextureNode('output');

    // 1. Half-resolution tilt-shift bokeh blur (signature HD-2D diorama look)
    const blurred = gaussianBlur(sceneColor, vec2(1.15, 1.15), 4, { resolutionScale: 0.5 });
    const screenUv = uv();
    // Sharp horizontal band across the player's action plane; foreground & horizon gently blur
    const distFromBand = abs(screenUv.y.sub(this.uFocusCenter));
    const tiltMask = smoothstep(this.uFocusWidth, float(0.48), distFromBand).mul(this.uTiltStrength);
    const dofColor = mix(sceneColor, blurred, tiltMask);

    // 2. HDR Bloom for lanterns, fire, lightning, water sparkles, and magic
    const bloomPass = bloom(dofColor, 0.42, 0.55, 0.86);
    this.bloomNode = bloomPass;
    let col = dofColor.rgb.add(bloomPass.rgb);

    // Subtle lightning sky flash during typhoon / storm call
    col = col.add(vec3(0.28, 0.34, 0.46).mul(this.uStormFlash));

    // 3. HD-2D Filmic Split-Tone & Grade (warm golden highlights, rich teal-indigo shadows)
    const luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(luma), col, this.uSaturation);
    col = col.sub(0.5).mul(this.uContrast).add(0.5);
    col = max(col, vec3(0.0));

    const shadowW = float(1.0).sub(smoothstep(0.0, 0.45, luma));
    const highW = smoothstep(0.45, 1.15, luma);
    col = col.add(vec3(0.008, 0.022, 0.042).mul(shadowW));
    col = col.add(vec3(0.032, 0.016, -0.008).mul(highW));

    // 4. Vignette + Combat Hurt Red Vignette
    const centered = screenUv.sub(0.5).mul(vec2(1.18, 1.0));
    const rad = length(centered);
    const vig = smoothstep(0.36, 0.88, rad);
    col = col.mul(float(1.0).sub(vig.mul(this.uVignette)));

    const hurtEdge = smoothstep(0.48, 0.86, rad).mul(this.uHurt);
    col = mix(col, vec3(0.92, 0.08, 0.10), clamp(hurtEdge, 0.0, 0.42));

    // 5. Ultra-subtle tactile film grain
    const grainSeed = dot(screenUv.mul(vec2(1280.0, 720.0)).add(this.uTime.mul(17.3)), vec2(12.9898, 78.233));
    const grain = fract(sin(grainSeed).mul(43758.5453)).sub(0.5).mul(0.016);
    col = max(col.add(grain), vec3(0.0));

    this.pipeline.outputNode = vec4(col, float(1.0));
  }

  setEffects({ hurt = 0, stormFlash = 0, time = 0, tiltShift = 0.82 }) {
    this.uHurt.value = hurt;
    this.uStormFlash.value = stormFlash;
    this.uTime.value = time;
    this.uTiltStrength.value = tiltShift;
  }

  render() {
    if (this.enabled) {
      this.pipeline.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  dispose() {
    if (this.pipeline?.dispose) this.pipeline.dispose();
  }
}
