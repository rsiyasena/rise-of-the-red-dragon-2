# Rise of the Red Dragon II

An HD-2D Vampire Survivors-like set in the Qing-dynasty South China Sea, built on a Lumina-inspired Three.js r186 **WebGPU** engine with automatic **WebGL2 fallback**.

## Highlights

- **WebGPU First, Automatic WebGL2 Fallback**: Built on `three/webgpu` (`WebGPURenderer`) and Three.js Shading Language (`three/tsl`) so every material, ocean ripple, storm wall, tilt-shift DOF blur, HDR bloom, and cinematic color grade compiles natively to WGSL on WebGPU and GLSL on WebGL2. Force WebGL2 anytime via `?renderer=webgl`.
- **HD-2D South China Sea Diorama ("Dragon's Cove")**: Hand-crafted procedural 16px-per-unit pixel textures with normal maps, glowing Chinese paper lanterns with pooled flickering point lights, 3D leaning palm groves, Red Dragon Paifang archway, coastal pagoda shrine, timber pirate pier, moored crimson Chinese junk ship, and animated pixel-art ocean with shore foam and blooming glints.
- **Dynamic Mood Cycle**: Transitions smoothly from Golden Sunset → Crimson Dusk → Moonlit Reef → Typhoon Abyss during the Black Fang finale.
- **Animated PixelLab Cast**: 5 playable captains (*Li Wei*, *Madam Chung*, *Old Zhang*, *Lady Yan*, *Master Feng*) and 10+ enemies & bosses (*Cutthroat*, *Qing Marine*, *Qing Archer*, *Mutineer*, *Mad Corsair*, *Jiangshi*, *Drowned Spirit*, *Sea Serpent*, *Commander Guo*, and two-phase *Black Fang*) packed into 4-direction animated HD-2D spritesheets.
- **Bespoke Audio**: Features the orchestral South China Storm theme (`public/audio/theme.mp3`) paired with 21 custom sound effects generated locally via Stable Audio 3 Small-SFX.
- **Boss Encounters**: Face Qing Navy Mid-Boss **Commander Guo** at `4:00` and **Black Fang** (Phase I & Awakened Black Pearl Phase II) inside the Typhoon Storm Arena at `7:00` — or jump directly into either duel from the Pause menu.

## Controls

| Action | Keys / Input |
| --- | --- |
| Move (directional aim) | `WASD` / Arrow Keys / Gamepad Stick / Touch Joystick |
| Sea Dash (i-frames) | `Space` / `Shift` / Gamepad A |
| Choose Level-Up Art | `1` / `2` / `3` or Click |
| Tilt / Zoom Diorama Camera | `Q` / `E` / Mouse Wheel |
| Pause & Boss Skirmish Jump | `Esc` |
| Toggle Audio | `M` |

## Development

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
npm run preview
```
