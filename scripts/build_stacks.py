#!/usr/bin/env python3
"""
Rise of the Red Dragon II — Sprite-Stacking Voxel Asset Generator
Builds genuine horizontal slice-strip PNGs (`*_slices.png` + optional `*_emissive.png`)
and `public/stacks/manifest.json` following the danielwh2/sprite-stacking specification:
  - Slice 0 = ground (leftmost), Slice H-1 = roof/top (rightmost)
  - Front / nose points toward +Y (bottom of each top-down slice) so rotation tracks aim cleanly
  - Crisp 3-tone surface shading + chamfered corners + emissive channel (no per-slice outlines!)
  - Also renders a 3D stacked contact sheet to verify every model visually before shipping!
"""
from __future__ import annotations

import json
import math
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "public" / "stacks"


class VoxelVolume:
    """3D pixel-art canvas [H, L, W] (z up, y front = +y, x right) with RGB + Emissive channels."""

    def __init__(self, W: int, L: int, H: int):
        self.W, self.L, self.H = int(W), int(L), int(H)
        self.occ = np.zeros((self.H, self.L, self.W), dtype=bool)
        self.rgb = np.zeros((self.H, self.L, self.W, 3), dtype=np.uint8)
        self.emi = np.zeros((self.H, self.L, self.W), dtype=bool)

    def set(self, x: float, y: float, z: float, col, emissive: bool = False):
        xi, yi, zi = int(round(x)), int(round(y)), int(round(z))
        if 0 <= xi < self.W and 0 <= yi < self.L and 0 <= zi < self.H:
            self.occ[zi, yi, xi] = True
            self.rgb[zi, yi, xi] = col
            self.emi[zi, yi, xi] = bool(emissive)

    def clear(self, x: float, y: float, z: float):
        xi, yi, zi = int(round(x)), int(round(y)), int(round(z))
        if 0 <= xi < self.W and 0 <= yi < self.L and 0 <= zi < self.H:
            self.occ[zi, yi, xi] = False
            self.emi[zi, yi, xi] = False

    def box(self, x0, x1, y0, y1, z0, z1, col, fill=True, emissive=False):
        xa = max(0, int(math.floor(min(x0, x1))))
        xb = min(self.W - 1, int(math.ceil(max(x0, x1))))
        ya = max(0, int(math.floor(min(y0, y1))))
        yb = min(self.L - 1, int(math.ceil(max(y0, y1))))
        za = max(0, int(math.floor(min(z0, z1))))
        zb = min(self.H - 1, int(math.ceil(max(z0, z1))))
        if xa > xb or ya > yb or za > zb:
            return
        if fill:
            self.occ[za:zb + 1, ya:yb + 1, xa:xb + 1] = True
            self.rgb[za:zb + 1, ya:yb + 1, xa:xb + 1] = col
            self.emi[za:zb + 1, ya:yb + 1, xa:xb + 1] = bool(emissive)
        else:
            self.occ[za:zb + 1, ya:yb + 1, xa:xb + 1] = False
            self.emi[za:zb + 1, ya:yb + 1, xa:xb + 1] = False

    def cyl_z(self, cx, cy, r, z0, z1, col, fill=True, r_in=0.0, emissive=False):
        za = max(0, int(math.floor(min(z0, z1))))
        zb = min(self.H - 1, int(math.ceil(max(z0, z1))))
        xa = max(0, int(math.floor(cx - r)))
        xb = min(self.W - 1, int(math.ceil(cx + r)))
        ya = max(0, int(math.floor(cy - r)))
        yb = min(self.L - 1, int(math.ceil(cy + r)))
        if xa > xb or ya > yb or za > zb:
            return
        yy, xx = np.mgrid[ya:yb + 1, xa:xb + 1]
        d2 = (xx - cx) ** 2 + (yy - cy) ** 2
        m = (d2 <= r * r) & (d2 >= r_in * r_in)
        for z in range(za, zb + 1):
            if fill:
                self.occ[z, ya:yb + 1, xa:xb + 1][m] = True
                self.rgb[z, ya:yb + 1, xa:xb + 1][m] = col
                self.emi[z, ya:yb + 1, xa:xb + 1][m] = bool(emissive)
            else:
                self.occ[z, ya:yb + 1, xa:xb + 1][m] = False
                self.emi[z, ya:yb + 1, xa:xb + 1][m] = False

    def cone_z(self, cx, cy, r0, r1, z0, z1, col, hollow=False, emissive=False):
        za = max(0, int(math.floor(min(z0, z1))))
        zb = min(self.H - 1, int(math.ceil(max(z0, z1))))
        span = max(1, zb - za)
        for z in range(za, zb + 1):
            t = (z - za) / span
            r = r0 + (r1 - r0) * t
            r_in = max(0.0, r - 1.4) if hollow else 0.0
            self.cyl_z(cx, cy, r, z, z, col, r_in=r_in, emissive=emissive)

    def ellip(self, cx, cy, cz, rx, ry, rz, col, fill=True, emissive=False):
        xa = max(0, int(math.floor(cx - rx)))
        xb = min(self.W - 1, int(math.ceil(cx + rx)))
        ya = max(0, int(math.floor(cy - ry)))
        yb = min(self.L - 1, int(math.ceil(cy + ry)))
        za = max(0, int(math.floor(cz - rz)))
        zb = min(self.H - 1, int(math.ceil(cz + rz)))
        if xa > xb or ya > yb or za > zb:
            return
        zz, yy, xx = np.mgrid[za:zb + 1, ya:yb + 1, xa:xb + 1]
        d = ((xx - cx) / max(0.1, rx)) ** 2 + ((yy - cy) / max(0.1, ry)) ** 2 + ((zz - cz) / max(0.1, rz)) ** 2
        m = d <= 1.0
        if fill:
            self.occ[za:zb + 1, ya:yb + 1, xa:xb + 1][m] = True
            self.rgb[za:zb + 1, ya:yb + 1, xa:xb + 1][m] = col
            self.emi[za:zb + 1, ya:yb + 1, xa:xb + 1][m] = bool(emissive)
        else:
            self.occ[za:zb + 1, ya:yb + 1, xa:xb + 1][m] = False
            self.emi[za:zb + 1, ya:yb + 1, xa:xb + 1][m] = False

    def tube(self, p0, p1, r, col, emissive=False):
        a, b = np.asarray(p0, float), np.asarray(p1, float)
        dist = float(np.linalg.norm(b - a))
        steps = max(2, int(math.ceil(dist * 2.5)))
        for i in range(steps + 1):
            p = a + (b - a) * (i / steps)
            self.ellip(p[0], p[1], p[2], r, r, r, col, emissive=emissive)

    def paint_noise(self, col_alt, threshold=0.62, scale=0.45, seed=1, z0=0, z1=None):
        zb = self.H - 1 if z1 is None else min(self.H - 1, int(z1))
        za = max(0, int(z0))
        if za > zb:
            return
        zz, yy, xx = np.mgrid[za:zb + 1, 0:self.L, 0:self.W].astype(np.float32)
        ph = seed * 1.73
        f = (
            np.sin(xx * scale + yy * scale * 0.6 + ph) * 0.4
            + np.cos(yy * scale * 0.9 - zz * scale * 0.7 + ph * 1.3) * 0.35
            + np.sin((xx - yy) * scale * 1.4 + zz * scale * 0.5) * 0.25
        ) * 0.5 + 0.5
        m = self.occ[za:zb + 1] & (~self.emi[za:zb + 1]) & (f >= threshold)
        self.rgb[za:zb + 1][m] = col_alt

    def shade_surface(self, warm_top=1.12, cool_shadow=0.80, z_ao_min=0.86):
        """Crisp baked pixel-art depth shading (kept bright so heroes/props pop cleanly!)."""
        occ = self.occ & ~self.emi
        if not occ.any():
            return
        top_open = np.zeros_like(self.occ)
        top_open[-1] = True
        top_open[:-1] = ~self.occ[1:]
        bot_open = np.zeros_like(self.occ)
        bot_open[0] = True
        bot_open[1:] = ~self.occ[:-1]

        rgb = self.rgb.astype(np.float32)
        m_top = occ & top_open
        rgb[m_top, 0] = np.clip(rgb[m_top, 0] * warm_top + 8, 0, 255)
        rgb[m_top, 1] = np.clip(rgb[m_top, 1] * (warm_top - 0.01) + 6, 0, 255)
        rgb[m_top, 2] = np.clip(rgb[m_top, 2] * (warm_top - 0.05) + 2, 0, 255)

        m_bot = occ & (~top_open) & bot_open
        rgb[m_bot, 0] = np.clip(rgb[m_bot, 0] * cool_shadow, 0, 255)
        rgb[m_bot, 1] = np.clip(rgb[m_bot, 1] * (cool_shadow + 0.02), 0, 255)
        rgb[m_bot, 2] = np.clip(rgb[m_bot, 2] * (cool_shadow + 0.08), 0, 255)

        z_ao = np.linspace(z_ao_min, 1.03, self.H, dtype=np.float32)[:, None, None]
        rgb[occ] = np.clip(rgb[occ] * z_ao.repeat(self.L, axis=1).repeat(self.W, axis=2)[occ, None], 0, 255)
        self.rgb = rgb.astype(np.uint8)

    def to_rgba(self) -> np.ndarray:
        vol = np.zeros((self.H, self.L, self.W, 4), dtype=np.uint8)
        vol[self.occ, :3] = self.rgb[self.occ]
        vol[self.occ, 3] = 255
        return vol

    def to_emissive(self) -> np.ndarray:
        vol = np.zeros((self.H, self.L, self.W, 4), dtype=np.uint8)
        m = self.occ & self.emi
        vol[m, :3] = self.rgb[m]
        vol[m, 3] = 255
        return vol


# ============================================================
# HUMANOID BUILDER HELPER (Heroes, Enemies, Bosses)
# Front faces +Y (larger y) so rotation tracks aim cleanly!
# ============================================================
def build_humanoid(
    W=18, L=18, H=22,
    skin=(244, 198, 158),
    pants=(52, 58, 76),
    boots=(44, 34, 28),
    tunic=(215, 48, 56),
    trim=(248, 206, 92),
    cape=None,
    hair=(34, 26, 26),
    hat_style="douli",  # douli | tricorn | bandana | qing | bun | scholar | mandarin | none | horned_helm | imperial_helm
    hat_col=(188, 150, 88),
    hat_trim=(224, 52, 56),
    weapon="dao",  # dao | whip | cannon | staff | fan | spear | cleaver | bow | dual | halberd | guandao | abyss_blade | none
    weapon_col=(220, 232, 245),
    weapon_glow=None,
    eyes_col=(28, 24, 28),
    eyes_emissive=False,
    scale_x=1.0,
    floating=False,
    arms_forward=False,
):
    v = VoxelVolume(W, L, H)
    cx = (W - 1) * 0.5
    cy = (L - 1) * 0.5
    z_off = 2 if floating else 0

    # Feet / Boots / Legs
    leg_dx = max(1.6, 2.0 * scale_x)
    if not floating:
        v.box(cx - leg_dx - 1.1, cx - leg_dx + 1.0, cy - 1.2, cy + 1.8, 0, 2, boots)
        v.box(cx + leg_dx - 1.0, cx + leg_dx + 1.1, cy - 1.2, cy + 1.8, 0, 2, boots)
        v.box(cx - leg_dx - 0.9, cx - leg_dx + 0.9, cy - 1.1, cy + 1.2, 3, 6, pants)
        v.box(cx + leg_dx - 0.9, cx + leg_dx + 0.9, cy - 1.1, cy + 1.2, 3, 6, pants)
    else:
        # Ethereal tapered wisp tail
        v.cone_z(cx, cy, 1.2, 3.6, 1, 7, tunic, emissive=True)

    # Torso & Sash
    tw = 3.2 * scale_x
    v.ellip(cx, cy, 9.5 + z_off, tw, 2.5, 4.2, tunic)
    # Waist sash / belt
    v.box(cx - tw, cx + tw, cy - 2.4, cy + 2.5, 6 + z_off, 7 + z_off, trim)
    # Chest trim / front placket (+y side!)
    v.box(cx - 0.8, cx + 0.8, cy + 1.6, cy + 2.7, 7 + z_off, 12 + z_off, trim)
    # Shoulder pads
    v.ellip(cx - tw - 0.6, cy, 12 + z_off, 1.6, 1.8, 1.5, trim)
    v.ellip(cx + tw + 0.6, cy, 12 + z_off, 1.6, 1.8, 1.5, trim)

    # Flowing Cape (-y back!)
    if cape is not None:
        for z in range(2 + z_off, 13 + z_off):
            spread = (13 + z_off - z) * 0.22
            v.box(cx - tw - spread * 0.4, cx + tw + spread * 0.4, cy - 3.6 - spread * 0.5, cy - 2.0, z, z, cape)

    # Arms
    if arms_forward:
        # Jiangshi outstretched arms toward +y
        v.tube((cx - tw - 0.5, cy, 11 + z_off), (cx - tw + 0.2, cy + 4.8, 11 + z_off), 1.0, tunic)
        v.tube((cx + tw + 0.5, cy, 11 + z_off), (cx + tw - 0.2, cy + 4.8, 11 + z_off), 1.0, tunic)
        v.ellip(cx - tw + 0.2, cy + 5.2, 11 + z_off, 1.0, 1.0, 1.0, skin)
        v.ellip(cx + tw - 0.2, cy + 5.2, 11 + z_off, 1.0, 1.0, 1.0, skin)
    else:
        v.tube((cx - tw - 0.6, cy, 11.5 + z_off), (cx - tw - 0.8, cy + 1.8, 8.2 + z_off), 1.05, tunic)
        v.tube((cx + tw + 0.6, cy, 11.5 + z_off), (cx + tw + 0.6, cy + 2.6, 9.0 + z_off), 1.05, tunic)
        v.ellip(cx - tw - 0.8, cy + 2.0, 7.8 + z_off, 1.0, 1.0, 1.0, skin)
        v.ellip(cx + tw + 0.6, cy + 2.8, 9.0 + z_off, 1.0, 1.0, 1.0, skin)

    # Head
    hz = 15.2 + z_off
    v.ellip(cx, cy, hz, 2.5, 2.4, 2.5, skin)
    # Hair on back & sides
    v.box(cx - 2.4, cx + 2.4, cy - 2.6, cy + 0.4, hz - 1.2, hz + 2.0, hair)
    # Eyes on +Y face!
    v.set(cx - 1.1, cy + 2.3, hz + 0.2, eyes_col, emissive=eyes_emissive)
    v.set(cx + 1.1, cy + 2.3, hz + 0.2, eyes_col, emissive=eyes_emissive)

    # Headgear
    if hat_style == "douli":
        # Wide conical bamboo pirate/wanderer hat
        v.cone_z(cx, cy, 6.2, 0.8, hz + 1.2, hz + 4.8, hat_col)
        v.cyl_z(cx, cy, 3.0, hz + 2.2, hz + 2.6, hat_trim)
    elif hat_style == "scholar":
        v.cone_z(cx, cy, 6.4, 1.6, hz + 1.3, hz + 4.2, hat_col)
        v.cyl_z(cx, cy, 2.0, hz + 4.0, hz + 5.6, hat_trim)
    elif hat_style == "tricorn":
        # Pirate captain hat with upturned brim & sweeping feathered plume!
        v.cyl_z(cx, cy, 4.8, hz + 1.2, hz + 2.4, hat_col)
        v.box(cx - 4.4, cx + 4.4, cy - 2.4, cy + 2.6, hz + 2.0, hz + 3.6, hat_col)
        v.box(cx - 4.6, cx + 4.6, cy + 1.8, cy + 2.8, hz + 2.2, hz + 3.2, hat_trim)
        v.tube((cx - 1.2, cy - 1.4, hz + 3.4), (cx - 4.4, cy - 4.2, hz + 4.8), 1.15, hat_trim)
    elif hat_style == "bandana":
        v.cyl_z(cx, cy, 2.8, hz + 0.8, hz + 2.4, hat_col)
        v.tube((cx - 1.0, cy - 2.5, hz + 1.2), (cx - 2.2, cy - 4.6, hz - 0.5), 0.7, hat_trim)
    elif hat_style == "bun":
        v.ellip(cx, cy - 0.6, hz + 2.8, 1.8, 1.8, 1.5, hair)
        v.tube((cx - 2.8, cy - 0.6, hz + 3.2), (cx + 2.8, cy - 0.6, hz + 3.2), 0.55, hat_trim, emissive=True)
    elif hat_style == "qing":
        v.cone_z(cx, cy, 4.4, 1.2, hz + 1.2, hz + 4.0, hat_col)
        v.cyl_z(cx, cy, 1.2, hz + 4.0, hz + 5.4, hat_trim)
    elif hat_style == "mandarin":
        # Flat Qing official cap + yellow talisman strip hanging in front of face!
        v.cyl_z(cx, cy, 4.2, hz + 1.5, hz + 2.4, hat_col)
        v.cyl_z(cx, cy, 2.4, hz + 2.4, hz + 4.0, hat_col)
        v.set(cx, cy, hz + 4.3, hat_trim)
        v.box(cx - 0.8, cx + 0.8, cy + 2.6, cy + 2.9, hz - 1.6, hz + 1.6, (255, 224, 72), emissive=True)

    # Weapons held prominently on right (+x) or forward (+y) so silhouette reads in 360°!
    wx = cx + tw + 1.0
    if weapon == "dao":
        v.tube((wx, cy + 2.4, 9.0 + z_off), (wx + 0.8, cy + 7.2, 12.2 + z_off), 0.7, weapon_col, emissive=bool(weapon_glow))
        if weapon_glow:
            v.tube((wx + 0.2, cy + 4.0, 10.2 + z_off), (wx + 0.9, cy + 7.4, 12.4 + z_off), 0.5, weapon_glow, emissive=True)
    elif weapon == "whip":
        # Glowing cyan Tide Whip arc
        v.tube((wx, cy + 2.4, 9.0 + z_off), (wx + 1.5, cy + 6.5, 10.5 + z_off), 0.75, weapon_col, emissive=True)
        v.tube((wx + 1.5, cy + 6.5, 10.5 + z_off), (cx + 0.5, cy + 7.4, 9.2 + z_off), 0.65, weapon_col, emissive=True)
    elif weapon == "cannon":
        # Heavy shoulder bronze cannon!
        v.tube((wx, cy - 1.2, 12.5 + z_off), (wx, cy + 6.6, 13.0 + z_off), 1.45, weapon_col)
        v.ellip(wx, cy + 6.8, 13.0 + z_off, 0.9, 0.7, 0.9, (255, 162, 54), emissive=True)
    elif weapon == "staff":
        v.tube((wx, cy + 2.4, 2.0 + z_off), (wx, cy + 3.4, 17.5 + z_off), 0.65, (124, 72, 42))
        v.ellip(wx, cy + 3.6, 18.2 + z_off, 1.5, 1.5, 1.8, (255, 136, 44), emissive=True)
    elif weapon == "fan":
        v.box(wx - 0.5, wx + 1.8, cy + 2.6, cy + 6.2, 8.5 + z_off, 12.5 + z_off, weapon_col, emissive=True)
    elif weapon == "spear":
        v.tube((wx, cy - 2.0, 9.0 + z_off), (wx, cy + 7.6, 10.2 + z_off), 0.55, (148, 100, 56))
        v.tube((wx, cy + 6.0, 10.0 + z_off), (wx, cy + 8.0, 10.4 + z_off), 0.75, weapon_col)
        v.ellip(wx, cy + 5.8, 9.8 + z_off, 0.9, 0.9, 0.9, (226, 48, 52))
    elif weapon == "cleaver":
        v.box(wx - 0.4, wx + 1.0, cy + 2.5, cy + 6.8, 8.2 + z_off, 12.0 + z_off, weapon_col)
    elif weapon == "bow":
        v.tube((cx - 2.4, cy + 4.2, 7.5 + z_off), (cx, cy + 5.6, 10.2 + z_off), 0.55, (160, 104, 52))
        v.tube((cx, cy + 5.6, 10.2 + z_off), (cx + 2.4, cy + 4.2, 13.0 + z_off), 0.55, (160, 104, 52))
        v.tube((cx, cy + 2.2, 10.2 + z_off), (cx, cy + 6.8, 10.2 + z_off), 0.45, (255, 220, 110), emissive=True)
    elif weapon == "dual":
        v.tube((wx, cy + 2.4, 9.0 + z_off), (wx + 1.0, cy + 6.6, 11.4 + z_off), 0.65, weapon_col)
        v.tube((cx - tw - 1.0, cy + 2.4, 9.0 + z_off), (cx - tw - 1.8, cy + 6.6, 11.4 + z_off), 0.65, weapon_col)

    v.shade_surface()
    return v


# ============================================================
# BOSS BUILDERS (Colossal 28x28x36 .. 34x34x44!)
# ============================================================
def build_boss_guo():
    W, L, H = 28, 28, 36
    v = VoxelVolume(W, L, H)
    cx, cy = (W - 1) * 0.5, (L - 1) * 0.5
    gold = (242, 192, 74)
    crimson = (204, 38, 48)
    navy = (36, 52, 92)
    steel = (196, 208, 224)
    skin = (238, 188, 146)

    # Armored Boots & Legs
    v.box(cx - 5.2, cx - 1.8, cy - 2.2, cy + 3.0, 0, 5, (48, 38, 34))
    v.box(cx + 1.8, cx + 5.2, cy - 2.2, cy + 3.0, 0, 5, (48, 38, 34))
    v.box(cx - 5.0, cx - 1.8, cy - 2.0, cy + 2.4, 5, 11, navy)
    v.box(cx + 1.8, cx + 5.0, cy - 2.0, cy + 2.4, 5, 11, navy)
    # Waist armor skirt
    v.cone_z(cx, cy, 6.8, 5.4, 9, 14, crimson)
    v.cyl_z(cx, cy, 5.8, 12, 14, gold)
    # Broad Golden Breastplate
    v.ellip(cx, cy, 18.0, 6.2, 4.4, 6.0, gold)
    v.box(cx - 2.2, cx + 2.2, cy + 3.0, cy + 4.8, 15, 22, crimson)
    v.ellip(cx, cy + 4.6, 18.5, 1.5, 0.9, 1.5, (255, 234, 120), emissive=True)
    # Massive Pauldrons
    v.ellip(cx - 6.8, cy, 22.0, 3.0, 3.4, 2.6, gold)
    v.ellip(cx + 6.8, cy, 22.0, 3.0, 3.4, 2.6, gold)
    # Imperial Crimson Cape (-Y)
    for z in range(3, 23):
        sp = (23 - z) * 0.25
        v.box(cx - 6.0 - sp * 0.4, cx + 6.0 + sp * 0.4, cy - 6.2 - sp * 0.5, cy - 3.6, z, z, crimson)
    # Head + Fierce Beard + Imperial Plumed Helmet
    v.ellip(cx, cy, 26.2, 3.6, 3.4, 3.4, skin)
    v.box(cx - 2.4, cx + 2.4, cy + 2.0, cy + 4.2, 22.5, 25.2, (34, 30, 32))
    v.set(cx - 1.5, cy + 3.4, 26.6, (255, 224, 120), emissive=True)
    v.set(cx + 1.5, cy + 3.4, 26.6, (255, 224, 120), emissive=True)
    v.cone_z(cx, cy, 5.8, 1.8, 28, 32, gold)
    v.cyl_z(cx, cy, 1.6, 31, 35, crimson)
    # Arms + Giant Imperial Halberd held dramatically wide on Right (+X)
    v.tube((cx - 7.0, cy, 20.5), (cx - 8.2, cy + 3.8, 15.0), 1.8, navy)
    v.tube((cx + 7.0, cy, 20.5), (cx + 9.4, cy + 4.0, 16.5), 1.8, navy)
    v.tube((cx + 9.8, cy - 2.5, 4.0), (cx + 11.4, cy + 8.5, 29.0), 0.95, (124, 70, 38))
    v.box(cx + 10.6, cx + 12.6, cy + 6.8, cy + 11.8, 24, 33, steel)
    v.ellip(cx + 11.2, cy + 7.8, 23.8, 1.7, 1.7, 1.7, (255, 194, 62), emissive=True)
    v.shade_surface()
    return v


def build_boss_leviathan():
    W, L, H = 32, 34, 40
    v = VoxelVolume(W, L, H)
    cx, cy = (W - 1) * 0.5, (L - 1) * 0.5
    jade = (28, 178, 146)
    deep = (18, 112, 108)
    belly = (168, 244, 212)
    foam = (184, 252, 244)
    glow = (68, 255, 226)
    gold = (248, 208, 92)

    # Churning Sea Foam Ring Base
    v.cyl_z(cx, cy, 12.5, 0, 2, deep)
    v.cyl_z(cx, cy, 13.0, 1, 3, foam, r_in=9.5)

    # Coiled Serpentine Dragon Body rising up!
    pts = []
    for i in range(44):
        t = i / 43.0
        ang = t * math.pi * 2.55 - 0.8
        rad = (1.0 - t * 0.65) * 9.5 + 1.2
        px = cx + math.cos(ang) * rad
        py = cy + math.sin(ang) * rad * 0.85 + t * 5.2
        pz = 3.0 + t * 25.0
        r = 3.6 - t * 1.1
        pts.append((px, py, pz, r))
    for i in range(len(pts) - 1):
        x0, y0, z0, r0 = pts[i]
        v.ellip(x0, y0, z0, r0, r0, r0 * 0.9, jade if i % 3 != 0 else deep)
        # Glowing dorsal ridge spikes
        if i % 3 == 0:
            v.ellip(x0, y0 - r0 * 0.6, z0 + r0 * 0.85, 1.0, 1.0, 1.5, glow, emissive=True)
        # Bright belly plates facing +y
        v.ellip(x0, y0 + r0 * 0.55, z0 - 0.4, r0 * 0.55, r0 * 0.45, r0 * 0.55, belly)

    # Fierce Horned Dragon Head thrusting forward (+Y)!
    hx, hy, hz = cx, cy + 6.0, 30.0
    v.ellip(hx, hy, hz, 4.6, 5.8, 3.8, jade)
    v.ellip(hx, hy + 4.8, hz - 0.4, 3.4, 4.2, 2.5, jade)  # Snout
    v.box(hx - 2.4, hx + 2.4, hy + 3.0, hy + 8.2, hz - 2.4, hz - 1.2, belly)  # Jaw
    # Glowing Fangs
    v.box(hx - 2.2, hx - 1.4, hy + 6.4, hy + 7.4, hz - 2.8, hz - 1.2, (255, 255, 255))
    v.box(hx + 1.4, hx + 2.2, hy + 6.4, hy + 7.4, hz - 2.8, hz - 1.2, (255, 255, 255))
    # Blazing Emerald Eyes
    v.ellip(hx - 3.4, hy + 3.0, hz + 1.2, 1.2, 1.2, 1.0, glow, emissive=True)
    v.ellip(hx + 3.4, hy + 3.0, hz + 1.2, 1.2, 1.2, 1.0, glow, emissive=True)
    # Golden Antler Horns!
    v.tube((hx - 2.8, hy - 1.0, hz + 3.0), (hx - 6.8, hy - 5.2, hz + 8.2), 1.0, gold)
    v.tube((hx + 2.8, hy - 1.0, hz + 3.0), (hx + 6.8, hy - 5.2, hz + 8.2), 1.0, gold)
    # Floating Glowing Tide Pearl above brow!
    v.ellip(hx, hy + 2.0, hz + 6.8, 2.0, 2.0, 2.0, glow, emissive=True)
    v.shade_surface()
    return v


def build_boss_ironclad():
    W, L, H = 30, 30, 38
    v = VoxelVolume(W, L, H)
    cx, cy = (W - 1) * 0.5, (L - 1) * 0.5
    obs = (42, 36, 48)
    steel = (118, 126, 146)
    crimson = (212, 34, 54)
    glow = (255, 52, 78)
    gold = (224, 172, 72)

    # Massive Greaves
    v.box(cx - 5.8, cx - 2.0, cy - 2.6, cy + 3.2, 0, 11, obs)
    v.box(cx + 2.0, cx + 5.8, cy - 2.6, cy + 3.2, 0, 11, obs)
    v.box(cx - 5.2, cx - 2.4, cy + 2.4, cy + 3.6, 4, 8, crimson)
    v.box(cx + 2.4, cx + 5.2, cy + 2.4, cy + 3.6, 4, 8, crimson)
    # Warlord Armor Skirt + Broad Obsidian Chestplate
    v.cone_z(cx, cy, 7.6, 6.0, 9, 15, crimson)
    v.ellip(cx, cy, 19.5, 7.0, 4.8, 6.4, obs)
    # Glowing Blood-Moon Core Rune on Chest (+Y)
    v.ellip(cx, cy + 4.6, 19.8, 2.0, 1.0, 2.2, glow, emissive=True)
    # Spiked Shoulder Pauldrons
    v.ellip(cx - 7.8, cy, 23.5, 3.4, 3.6, 2.8, obs)
    v.ellip(cx + 7.8, cy, 23.5, 3.4, 3.6, 2.8, obs)
    v.tube((cx - 8.8, cy, 25.0), (cx - 11.4, cy, 28.5), 0.9, crimson)
    v.tube((cx + 8.8, cy, 25.0), (cx + 11.4, cy, 28.5), 0.9, crimson)
    # Huge Tattered Blood-Moon Cape (-Y)
    for z in range(2, 24):
        sp = (24 - z) * 0.28
        v.box(cx - 6.8 - sp * 0.4, cx + 6.8 + sp * 0.4, cy - 7.0 - sp * 0.5, cy - 4.0, z, z, crimson)
    # Horned Warlord Helmet + Blazing Red Visor Eyes
    v.ellip(cx, cy, 28.0, 4.0, 4.0, 4.0, obs)
    v.box(cx - 2.6, cx + 2.6, cy + 3.4, cy + 4.4, 27.2, 28.4, glow, emissive=True)
    v.tube((cx - 3.0, cy + 1.0, 30.8), (cx - 7.6, cy + 2.6, 36.2), 1.1, gold)
    v.tube((cx + 3.0, cy + 1.0, 30.8), (cx + 7.6, cy + 2.6, 36.2), 1.1, gold)
    # Arms + Colossal Crimson Guan Dao held wide for dramatic silhouette!
    v.tube((cx - 7.6, cy, 21.5), (cx - 8.8, cy + 4.2, 16.0), 1.9, obs)
    v.tube((cx + 7.6, cy, 21.5), (cx + 10.2, cy + 4.6, 17.5), 1.9, obs)
    v.tube((cx + 10.6, cy - 3.5, 3.5), (cx + 12.4, cy + 9.5, 30.0), 1.0, (74, 42, 42))
    v.box(cx + 11.4, cx + 13.4, cy + 7.2, cy + 13.0, 24, 35, steel)
    v.box(cx + 11.8, cx + 13.2, cy + 11.2, cy + 13.4, 25, 35, glow, emissive=True)
    v.shade_surface()
    return v


def build_boss_blackfang(phase2=False):
    W, L, H = 34, 34, 44
    v = VoxelVolume(W, L, H)
    cx, cy = (W - 1) * 0.5, (L - 1) * 0.5
    coat = (52, 28, 76) if not phase2 else (76, 26, 118)
    armor = (36, 28, 48)
    gold = (248, 198, 76)
    glow = (196, 88, 255) if not phase2 else (246, 108, 255)
    core = (255, 168, 255) if phase2 else (210, 96, 255)

    # Abyssal Boots & Long Pirate Overcoat
    v.box(cx - 6.0, cx - 2.0, cy - 2.4, cy + 3.4, 0, 7, (28, 22, 34))
    v.box(cx + 2.0, cx + 6.0, cy - 2.4, cy + 3.4, 0, 7, (28, 22, 34))
    v.cone_z(cx, cy, 9.2, 6.8, 5, 17, coat)
    v.cyl_z(cx, cy, 7.2, 13, 15, gold)
    # Broad Pirate Lord Chest + Glowing Skull Emblem (+Y)
    v.ellip(cx, cy, 21.0, 7.4, 5.2, 6.8, coat)
    v.box(cx - 2.6, cx + 2.6, cy + 4.4, cy + 5.6, 18, 24, armor)
    v.ellip(cx, cy + 5.6, 21.5, 2.0, 1.0, 2.2, core, emissive=True)
    # Massive Gold-Trimmed Epaulettes
    v.ellip(cx - 8.4, cy, 25.5, 3.6, 3.8, 2.8, armor)
    v.ellip(cx + 8.4, cy, 25.5, 3.6, 3.8, 2.8, armor)
    v.cyl_z(cx - 8.4, cy, 3.4, 27, 28, gold)
    v.cyl_z(cx + 8.4, cy, 3.4, 27, 28, gold)
    # Billowing Typhoon Cloak (-Y)
    for z in range(2, 26):
        sp = (26 - z) * 0.34
        v.box(cx - 7.8 - sp * 0.45, cx + 7.8 + sp * 0.45, cy - 8.2 - sp * 0.5, cy - 4.4, z, z, (38, 18, 62))
        if phase2 and z % 4 == 0:
            v.box(cx - 7.6 - sp * 0.45, cx + 7.6 + sp * 0.45, cy - 8.4 - sp * 0.5, cy - 7.6 - sp * 0.5, z, z, glow, emissive=True)
    # Head + Glowing Abyssal Eyes + Solid Horned Pirate Tricorn!
    v.ellip(cx, cy, 29.2, 4.2, 4.2, 4.4, (86, 66, 108))
    v.box(cx - 3.0, cx + 3.0, cy + 2.2, cy + 4.4, 24.5, 27.6, (34, 24, 44))  # Dark beard/collar connecting cleanly
    v.ellip(cx - 1.8, cy + 4.0, 29.6, 1.15, 1.0, 0.95, core, emissive=True)
    v.ellip(cx + 1.8, cy + 4.0, 29.6, 1.15, 1.0, 0.95, core, emissive=True)
    # Wide Pirate Tricorn Crown seated tightly on brow (z=31..36)
    v.cyl_z(cx, cy, 7.6, 31, 33, armor)
    v.box(cx - 7.4, cx + 7.4, cy - 3.6, cy + 4.4, 32, 36, armor)
    v.box(cx - 7.6, cx + 7.6, cy + 3.2, cy + 4.6, 32, 35, gold)
    # Dragon Horns piercing the hat!
    v.tube((cx - 4.0, cy + 1.0, 34.5), (cx - 10.4, cy + 3.2, 41.8), 1.35, glow if phase2 else gold, emissive=phase2)
    v.tube((cx + 4.0, cy + 1.0, 34.5), (cx + 10.4, cy + 3.2, 41.8), 1.35, glow if phase2 else gold, emissive=phase2)
    if phase2:
        # Floating Violet Storm Halo behind crown!
        v.cyl_z(cx, cy - 2.0, 9.2, 35, 36, glow, r_in=7.8, emissive=True)
    # Arms + Colossal Abyssal Dragon Cutlass thrust wide!
    v.tube((cx - 8.4, cy, 23.5), (cx - 9.8, cy + 4.8, 18.0), 2.1, coat)
    v.tube((cx + 8.4, cy, 23.5), (cx + 10.8, cy + 5.0, 19.5), 2.1, coat)
    v.tube((cx + 11.0, cy + 5.2, 19.5), (cx + 14.4, cy + 12.6, 29.5), 1.45, glow, emissive=True)
    v.ellip(cx + 11.0, cy + 5.2, 19.5, 2.2, 2.2, 2.2, gold)
    v.shade_surface()
    return v


# ============================================================
# SEA SERPENT ELITE
# ============================================================
def build_serpent():
    W, L, H = 22, 24, 24
    v = VoxelVolume(W, L, H)
    cx, cy = (W - 1) * 0.5, (L - 1) * 0.5
    body = (34, 174, 134)
    belly = (166, 238, 196)
    crest = (248, 196, 68)
    for i in range(28):
        t = i / 27.0
        ang = t * math.pi * 2.1
        rad = (1.0 - t * 0.55) * 6.5
        px = cx + math.cos(ang) * rad
        py = cy + math.sin(ang) * rad + t * 3.5
        pz = 2.0 + t * 15.0
        r = 2.4 - t * 0.5
        v.ellip(px, py, pz, r, r, r, body)
        if i % 3 == 0:
            v.set(px, py, pz + r + 0.6, crest)
    # Dragon Head (+Y)
    v.ellip(cx, cy + 5.0, 18.0, 3.0, 3.8, 2.6, body)
    v.ellip(cx, cy + 7.4, 17.5, 2.2, 2.4, 1.8, belly)
    v.set(cx - 2.0, cy + 7.2, 18.8, (255, 224, 82), emissive=True)
    v.set(cx + 2.0, cy + 7.2, 18.8, (255, 224, 82), emissive=True)
    v.tube((cx - 1.5, cy + 3.5, 20.0), (cx - 3.6, cy + 1.0, 23.0), 0.7, crest)
    v.tube((cx + 1.5, cy + 3.5, 20.0), (cx + 3.6, cy + 1.0, 23.0), 0.7, crest)
    v.shade_surface()
    return v


# ============================================================
# DRAGON'S COVE ENVIRONMENT PROPS (True 360° Voxel Stacks!)
# ============================================================
def build_pagoda():
    W, L, H = 30, 30, 42
    v = VoxelVolume(W, L, H)
    cx, cy = (W - 1) * 0.5, (L - 1) * 0.5
    stone = (152, 148, 138)
    stone_d = (118, 114, 108)
    red = (196, 42, 46)
    cream = (238, 226, 198)
    roof = (176, 36, 44)
    gold = (242, 196, 76)
    glow = (255, 206, 98)

    # Stepped Stone Plinth
    v.box(2, W - 3, 2, L - 3, 0, 2, stone_d)
    v.box(4, W - 5, 4, L - 5, 3, 4, stone)
    # Front stairs (+Y)
    v.box(cx - 3.5, cx + 3.5, L - 4, L - 1, 0, 2, stone)

    # 3 Pagoda Tiers
    tiers = [
        (5, 13, 9.0, 13.5),
        (15, 22, 6.8, 10.8),
        (24, 30, 4.8, 8.2),
    ]
    for z0, z1, wall_r, roof_r in tiers:
        # Cream wall core + glowing window slits
        v.box(cx - wall_r + 1.4, cx + wall_r - 1.4, cy - wall_r + 1.4, cy + wall_r - 1.4, z0, z1, cream)
        # Warm glowing doorway / windows
        v.box(cx - 2.0, cx + 2.0, cy + wall_r - 1.8, cy + wall_r - 1.0, z0 + 1, z1 - 2, glow, emissive=True)
        v.box(cx - 2.0, cx + 2.0, cy - wall_r + 1.0, cy - wall_r + 1.8, z0 + 1, z1 - 2, glow, emissive=True)
        v.box(cx - wall_r + 1.0, cx - wall_r + 1.8, cy - 2.0, cy + 2.0, z0 + 1, z1 - 2, glow, emissive=True)
        v.box(cx + wall_r - 1.8, cx + wall_r - 1.0, cy - 2.0, cy + 2.0, z0 + 1, z1 - 2, glow, emissive=True)
        # 4 Corner Crimson Pillars
        for sx in (-1, 1):
            for sy in (-1, 1):
                px = cx + sx * (wall_r - 0.8)
                py = cy + sy * (wall_r - 0.8)
                v.box(px - 1.0, px + 1.0, py - 1.0, py + 1.0, z0, z1, red)
        # Curved Upturned Eaves Roof!
        for rz in range(4):
            rad = roof_r - rz * 1.45
            v.box(cx - rad, cx + rad, cy - rad, cy + rad, z1 + rz, z1 + rz, roof if rz < 3 else gold)
            # Upturned corner finials!
            if rz == 1:
                for sx in (-1, 1):
                    for sy in (-1, 1):
                        v.box(cx + sx * (roof_r - 0.5) - 0.8, cx + sx * (roof_r - 0.5) + 0.8,
                              cy + sy * (roof_r - 0.5) - 0.8, cy + sy * (roof_r - 0.5) + 0.8,
                              z1 + 1, z1 + 2, gold)

    # Golden Spire Finial
    v.cone_z(cx, cy, 2.2, 0.5, 34, 41, gold)
    v.ellip(cx, cy, 40.5, 1.2, 1.2, 1.2, glow, emissive=True)
    v.shade_surface()
    return v


def build_paifang():
    W, L, H = 32, 14, 28
    v = VoxelVolume(W, L, H)
    cx, cy = (W - 1) * 0.5, (L - 1) * 0.5
    red = (196, 40, 46)
    gold = (244, 198, 76)
    roof = (168, 34, 42)
    stone = (156, 152, 144)
    glow = (255, 204, 88)

    # 4 Pillars with stone bases
    for px in (4, 10, 21, 27):
        v.box(px - 1.4, px + 1.4, cy - 2.0, cy + 2.0, 0, 2, stone)
        v.box(px - 1.0, px + 1.0, cy - 1.0, cy + 1.0, 3, 21, red)
    # Crossbeams + Plaque
    v.box(3, 28, cy - 1.2, cy + 1.2, 17, 19, red)
    v.box(9, 22, cy - 1.5, cy + 1.5, 19, 22, gold)
    # Side Eaves
    v.box(1, 11, cy - 3.6, cy + 3.6, 20, 22, roof)
    v.box(20, 30, cy - 3.6, cy + 3.6, 20, 22, roof)
    # Tall Center Roof
    v.box(7, 24, cy - 4.4, cy + 4.4, 23, 24, roof)
    v.box(9, 22, cy - 3.0, cy + 3.0, 25, 26, roof)
    v.box(10, 21, cy - 1.2, cy + 1.2, 27, 27, gold)
    # Hanging Glowing Lanterns!
    for lx in (7, 15.5, 24):
        v.ellip(lx, cy, 14.5, 1.3, 1.3, 1.8, glow, emissive=True)
    v.shade_surface()
    return v


def build_junk_ship():
    W, L, H = 26, 42, 36
    v = VoxelVolume(W, L, H)
    cx, cy = (W - 1) * 0.5, (L - 1) * 0.5
    hull = (128, 76, 46)
    hull_d = (92, 52, 32)
    deck = (176, 126, 78)
    red = (196, 38, 44)
    gold = (242, 196, 76)
    sail = (212, 52, 54)
    batten = (110, 44, 34)
    glow = (255, 204, 92)

    # Curved Wooden Hull (Bow points +Y, Raised Stern at -Y!)
    for z in range(0, 10):
        t = z / 9.0
        half_w = 5.2 + t * 4.4
        half_l = 13.0 + t * 5.0
        for y in range(int(cy - half_l), int(cy + half_l) + 1):
            ny = (y - cy) / max(1.0, half_l)
            # Taper bow (+y) more sharply than stern (-y)
            taper = math.sqrt(max(0.0, 1.0 - (ny ** 2) * (1.05 if ny > 0 else 0.72)))
            xw = half_w * taper
            if xw < 0.8:
                continue
            is_rim = (z >= 8)
            col = red if (z == 8) else (hull_d if z < 4 else hull)
            if is_rim:
                v.box(cx - xw, cx - xw + 1.2, y, y, z, z, col)
                v.box(cx + xw - 1.2, cx + xw, y, y, z, z, col)
            else:
                v.box(cx - xw, cx + xw, y, y, z, z, deck if z == 7 else col)

    # Raised Stern Cabin (-Y) with Red Dragon Trim + Glowing Stern Lantern!
    v.box(cx - 6.5, cx + 6.5, 4, 13, 8, 15, hull)
    v.box(cx - 7.0, cx + 7.0, 3, 14, 15, 16, red)
    v.box(cx - 5.5, cx + 5.5, 4, 5, 10, 13, glow, emissive=True)
    v.ellip(cx, 2.5, 17.5, 1.5, 1.5, 2.0, glow, emissive=True)
    # Dragon Figurehead at Bow (+Y)
    v.tube((cx, L - 5, 8), (cx, L - 2, 13), 1.4, gold)

    # Main Mast + Iconic Ribbed Crimson Battened Junk Sail!
    v.cyl_z(cx, cy + 2, 1.1, 7, 34, hull_d)
    for z in range(13, 32):
        sw = 9.5 - (z - 13) * 0.16
        belly_y = cy + 3.2 + math.sin((z - 13) / 18.0 * math.pi) * 2.2
        c = batten if (z % 4 == 0) else (gold if z == 22 else sail)
        v.box(cx - sw, cx + sw, belly_y - 0.8, belly_y + 0.8, z, z, c)
    # Top Pennant
    v.box(cx, cx + 6, cy + 1, cy + 2, 33, 35, gold)
    v.shade_surface()
    return v


def build_watchtower():
    W, L, H = 22, 22, 34
    v = VoxelVolume(W, L, H)
    cx, cy = (W - 1) * 0.5, (L - 1) * 0.5
    stone = (132, 134, 138)
    stone_l = (164, 166, 168)
    wood = (138, 86, 52)
    roof = (74, 82, 98)
    glow = (255, 162, 54)

    # Tapered Stone Bastion Base
    for z in range(0, 18):
        r = 8.4 - z * 0.11
        v.box(cx - r, cx + r, cy - r, cy + r, z, z, stone if z % 3 else stone_l)
    # Crenelations
    v.box(cx - 7.5, cx + 7.5, cy - 7.5, cy + 7.5, 18, 20, stone_l)
    v.box(cx - 5.5, cx + 5.5, cy - 5.5, cy + 5.5, 19, 20, stone, fill=False)
    # Timber Lookout + Tiled Roof
    for sx in (-1, 1):
        for sy in (-1, 1):
            v.box(cx + sx * 4.5 - 0.8, cx + sx * 4.5 + 0.8, cy + sy * 4.5 - 0.8, cy + sy * 4.5 + 0.8, 20, 27, wood)
    # Glowing Signal Fire inside tower!
    v.ellip(cx, cy, 22.5, 2.2, 2.2, 2.8, glow, emissive=True)
    # Pagoda-style Grey Tile Roof
    for rz in range(6):
        rad = 8.4 - rz * 1.25
        v.box(cx - rad, cx + rad, cy - rad, cy + rad, 27 + rz, 27 + rz, roof)
    v.shade_surface()
    return v


def build_house():
    W, L, H = 24, 20, 24
    v = VoxelVolume(W, L, H)
    cx, cy = (W - 1) * 0.5, (L - 1) * 0.5
    plaster = (232, 218, 192)
    timber = (118, 72, 44)
    roof = (72, 82, 98)
    roof_hi = (98, 108, 124)
    glow = (255, 204, 96)

    v.box(3, W - 4, 3, L - 4, 0, 2, (128, 124, 118))  # Stone base
    v.box(4, W - 5, 4, L - 5, 3, 12, plaster)
    # Timber Frame + Door + Glowing Windows!
    for x in (4, W - 5):
        for y in (4, L - 5):
            v.box(x - 0.6, x + 0.6, y - 0.6, y + 0.6, 3, 12, timber)
    v.box(cx - 2.0, cx + 2.0, L - 5, L - 4, 3, 9, timber)
    v.box(6, 9, L - 5, L - 4, 6, 9, glow, emissive=True)
    v.box(W - 10, W - 7, L - 5, L - 4, 6, 9, glow, emissive=True)
    # Gabled Grey Tile Roof
    for rz in range(9):
        yr = (L * 0.5 - 1.0) - rz * 0.92
        if yr < 0.8:
            break
        xr = W * 0.5 - 1.0 - max(0, rz - 5) * 0.5
        v.box(cx - xr, cx + xr, cy - yr, cy + yr, 13 + rz, 13 + rz, roof if rz % 2 == 0 else roof_hi)
    v.shade_surface()
    return v


def build_market_stall():
    W, L, H = 20, 16, 18
    v = VoxelVolume(W, L, H)
    cx, cy = (W - 1) * 0.5, (L - 1) * 0.5
    wood = (146, 94, 52)
    red = (206, 48, 52)
    cream = (244, 224, 178)
    glow = (255, 206, 92)

    # Counter & Crates
    v.box(2, W - 3, 3, L - 4, 0, 5, wood)
    v.box(4, 8, 5, 10, 5, 7, (226, 152, 58))  # Oranges/goods
    v.box(10, 15, 5, 10, 5, 7, (88, 174, 122))  # Herbs/tea
    # 4 Corner Posts
    for x in (2, W - 3):
        for y in (3, L - 4):
            v.box(x, x + 1, y, y + 1, 0, 12, (108, 66, 36))
    # Striped Awning Roof!
    for z in range(12, 16):
        y0 = 1 + (z - 12) * 1.1
        y1 = L - 2 - (z - 12) * 0.6
        for x in range(1, W - 1):
            col = red if ((x // 3) % 2 == 0) else cream
            v.box(x, x, y0, y1, z, z, col)
    # Hanging Lantern
    v.ellip(cx, L - 2.5, 10.5, 1.2, 1.2, 1.6, glow, emissive=True)
    v.shade_surface()
    return v


def build_sakura_tree():
    W, L, H = 24, 24, 28
    v = VoxelVolume(W, L, H)
    cx, cy = (W - 1) * 0.5, (L - 1) * 0.5
    bark = (96, 62, 50)
    pink1 = (246, 156, 186)
    pink2 = (255, 198, 218)
    pink_d = (212, 112, 148)

    # Curved Trunk + Roots
    v.cone_z(cx, cy, 3.4, 2.0, 0, 5, bark)
    v.tube((cx, cy, 4), (cx - 1.2, cy + 0.8, 14), 1.8, bark)
    v.tube((cx - 1.0, cy + 0.5, 12), (cx + 4.0, cy - 2.0, 18), 1.1, bark)
    v.tube((cx - 1.0, cy + 0.5, 12), (cx - 4.5, cy + 2.5, 17), 1.1, bark)
    # Multi-Cluster Blossom Canopy!
    clusters = [
        (cx, cy, 20.5, 7.2, 6.8, 4.6, pink1),
        (cx + 4.4, cy - 2.4, 18.5, 5.2, 5.0, 3.6, pink2),
        (cx - 4.6, cy + 2.6, 17.5, 5.4, 4.8, 3.5, pink1),
        (cx + 1.2, cy + 4.4, 18.0, 4.8, 4.6, 3.4, pink2),
        (cx - 2.0, cy - 4.0, 19.2, 4.8, 4.8, 3.5, pink1),
        (cx, cy, 24.0, 4.6, 4.4, 2.8, pink2),
    ]
    for x, y, z, rx, ry, rz, c in clusters:
        v.ellip(x, y, z, rx, ry, rz, c)
    v.paint_noise(pink_d, threshold=0.66, scale=0.55, seed=7, z0=13)
    v.paint_noise(pink2, threshold=0.72, scale=0.62, seed=19, z0=18)
    v.shade_surface()
    return v


def build_palm_tree():
    W, L, H = 26, 26, 32
    v = VoxelVolume(W, L, H)
    cx, cy = (W - 1) * 0.5, (L - 1) * 0.5
    bark1 = (146, 102, 64)
    bark2 = (118, 78, 46)
    leaf1 = (68, 174, 78)
    leaf2 = (106, 208, 92)

    # Graceful Curved Segmented Palm Trunk
    for z in range(0, 23):
        t = z / 22.0
        px = cx + math.sin(t * 1.4) * 3.0
        py = cy - math.sin(t * 1.2) * 1.8
        r = 2.4 - t * 1.0
        v.cyl_z(px, py, r, z, z, bark1 if z % 2 == 0 else bark2)
    tx = cx + math.sin(1.4) * 3.0
    ty = cy - math.sin(1.2) * 1.8
    # Coconuts
    for ang in (0.4, 2.5, 4.6):
        v.ellip(tx + math.cos(ang) * 1.6, ty + math.sin(ang) * 1.6, 21.5, 1.1, 1.1, 1.1, (92, 58, 32))
    # 7 Arching Emerald Palm Fronds!
    for i in range(7):
        ang = i * (math.pi * 2 / 7) + 0.3
        dx, dy = math.cos(ang), math.sin(ang)
        for s in range(1, 10):
            u = s / 9.0
            fx = tx + dx * (u * 9.5)
            fy = ty + dy * (u * 9.5)
            fz = 23.0 + math.sin(u * math.pi * 0.85) * 4.5 - (u * u) * 5.0
            r = 1.8 - u * 0.9
            v.ellip(fx, fy, fz, r, r, 0.9, leaf2 if u < 0.55 else leaf1)
    v.shade_surface()
    return v


def build_pine_tree():
    W, L, H = 22, 22, 30
    v = VoxelVolume(W, L, H)
    cx, cy = (W - 1) * 0.5, (L - 1) * 0.5
    bark = (104, 68, 44)
    pine1 = (44, 128, 76)
    pine2 = (72, 162, 96)
    v.cone_z(cx, cy, 2.6, 1.4, 0, 12, bark)
    # Tiered Conical Jade Pine Pads
    v.cone_z(cx, cy, 8.8, 3.0, 9, 16, pine1)
    v.cone_z(cx, cy, 7.2, 2.2, 15, 22, pine2)
    v.cone_z(cx, cy, 5.2, 0.8, 21, 29, pine1)
    v.paint_noise(pine2, threshold=0.60, scale=0.6, seed=11, z0=9)
    v.shade_surface()
    return v


def build_bamboo():
    W, L, H = 16, 16, 28
    v = VoxelVolume(W, L, H)
    stalk = (78, 178, 86)
    node = (144, 214, 112)
    leaf = (56, 154, 72)
    stalks = [(5.0, 5.5, 26), (10.5, 6.2, 23), (7.6, 10.8, 27), (4.8, 10.2, 20)]
    for sx, sy, sh in stalks:
        for z in range(0, sh):
            v.cyl_z(sx + math.sin(z * 0.14) * 0.6, sy, 1.05, z, z, node if z % 5 == 0 else stalk)
        v.ellip(sx, sy, sh - 2, 3.0, 3.0, 2.4, leaf)
    v.shade_surface()
    return v


def build_lantern_post():
    W, L, H = 12, 12, 24
    v = VoxelVolume(W, L, H)
    cx, cy = (W - 1) * 0.5, (L - 1) * 0.5
    v.box(cx - 2.2, cx + 2.2, cy - 2.2, cy + 2.2, 0, 2, (132, 130, 126))
    v.box(cx - 0.9, cx + 0.9, cy - 0.9, cy + 0.9, 3, 21, (168, 38, 42))
    v.box(cx - 0.8, cx + 0.8, cy - 0.8, cy + 3.8, 20, 21, (168, 38, 42))
    v.box(cx - 2.2, cx + 2.2, cy + 1.4, cy + 5.2, 22, 23, (64, 68, 80))
    # Glowing Red-Gold Paper Lantern!
    v.ellip(cx, cy + 3.2, 16.5, 2.6, 2.6, 3.1, (255, 202, 86), emissive=True)
    v.cyl_z(cx, cy + 3.2, 1.6, 19.2, 19.6, (186, 40, 42))
    v.cyl_z(cx, cy + 3.2, 1.4, 13.5, 14.0, (242, 194, 72))
    v.shade_surface()
    return v


def build_brazier():
    W, L, H = 14, 14, 18
    v = VoxelVolume(W, L, H)
    cx, cy = (W - 1) * 0.5, (L - 1) * 0.5
    bronze = (164, 122, 64)
    bronze_d = (108, 78, 44)
    v.cyl_z(cx, cy, 4.6, 0, 2, (124, 122, 120))
    v.cyl_z(cx, cy, 2.4, 3, 7, bronze_d)
    v.cone_z(cx, cy, 2.6, 5.2, 7, 11, bronze)
    # Blazing Fire Cone!
    v.ellip(cx, cy, 12.2, 3.6, 3.6, 2.4, (255, 118, 34), emissive=True)
    v.ellip(cx, cy, 14.2, 2.2, 2.2, 2.6, (255, 216, 78), emissive=True)
    v.shade_surface()
    return v


def build_cannon():
    W, L, H = 14, 18, 12
    v = VoxelVolume(W, L, H)
    cx, cy = (W - 1) * 0.5, (L - 1) * 0.5
    wood = (138, 88, 52)
    iron = (64, 70, 82)
    brass = (218, 174, 78)
    # Carriage + 4 wheels
    v.box(cx - 3.0, cx + 3.0, 4, 12, 2, 5, wood)
    for sx in (-3.6, 3.6):
        for sy in (5.0, 11.0):
            v.ellip(cx + sx, sy, 2.2, 0.9, 2.1, 2.1, (92, 56, 32))
    # Iron Barrel pointing +Y!
    v.tube((cx, 3.5, 6.2), (cx, 16.0, 7.6), 2.0, iron)
    v.cyl_z(cx, 15.8, 2.2, 7, 8, brass)
    v.shade_surface()
    return v


def build_crate_stack():
    W, L, H = 14, 14, 12
    v = VoxelVolume(W, L, H)
    crate = (176, 124, 70)
    trim = (120, 76, 40)
    barrel = (138, 86, 48)
    v.box(1, 7, 2, 8, 0, 6, crate)
    v.box(1, 7, 2, 8, 0, 1, trim)
    v.box(1, 7, 2, 8, 5, 6, trim)
    v.cyl_z(10.0, 9.5, 2.8, 0, 7, barrel)
    v.cyl_z(10.0, 9.5, 2.9, 2, 2, (82, 86, 94))
    v.cyl_z(10.0, 9.5, 2.9, 5, 5, (82, 86, 94))
    v.box(3, 8, 3, 8, 7, 11, (194, 142, 82))
    v.shade_surface()
    return v


def build_rock():
    W, L, H = 18, 16, 14
    v = VoxelVolume(W, L, H)
    cx, cy = (W - 1) * 0.5, (L - 1) * 0.5
    v.ellip(cx - 1.5, cy, 4.5, 6.6, 5.8, 5.2, (118, 124, 132))
    v.ellip(cx + 3.2, cy + 1.5, 3.5, 4.6, 4.2, 4.0, (98, 106, 114))
    v.ellip(cx - 1.0, cy - 1.0, 8.2, 4.0, 3.6, 3.4, (138, 144, 150))
    v.paint_noise((86, 132, 74), threshold=0.64, scale=0.55, seed=3, z0=7)
    v.shade_surface()
    return v


def build_banner():
    W, L, H = 12, 12, 26
    v = VoxelVolume(W, L, H)
    cx, cy = (W - 1) * 0.5, (L - 1) * 0.5
    v.box(cx - 2.0, cx + 2.0, cy - 2.0, cy + 2.0, 0, 2, (124, 122, 118))
    v.box(cx - 0.7, cx + 0.7, cy - 0.7, cy + 0.7, 2, 24, (136, 86, 48))
    v.ellip(cx, cy, 24.6, 1.1, 1.1, 1.1, (244, 198, 76))
    # Fluttering Red Dragon Pennant
    for z in range(13, 24):
        w = 4.6 - abs(z - 18.5) * 0.25
        wave = math.sin(z * 0.65) * 0.8
        v.box(cx + 0.8, cx + 0.8 + w, cy - 0.6 + wave, cy + 0.6 + wave, z, z, (206, 38, 44))
    v.box(cx + 2.2, cx + 3.8, cy - 0.8, cy + 0.8, 17, 20, (248, 204, 78))
    v.shade_surface()
    return v


# ============================================================
# EXPORT ALL MODELS + CONTACT SHEET VERIFICATION RENDERER
# ============================================================
def export_model(name: str, vol: VoxelVolume, meta_extra: dict) -> dict:
    zs, ys, xs = np.nonzero(vol.occ)
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    z0, z1 = int(zs.min()), int(zs.max()) + 1
    # Keep symmetric centering around original volume center so rotation NEVER wobbles!
    # Pad symmetrically around (W-1)/2, (L-1)/2
    cx, cy = (vol.W - 1) * 0.5, (vol.L - 1) * 0.5
    hx = max(abs(x0 - cx), abs((x1 - 1) - cx))
    hy = max(abs(y0 - cy), abs((y1 - 1) - cy))
    pad_w = min(vol.W, int(math.ceil(hx * 2)) + 2)
    pad_l = min(vol.L, int(math.ceil(hy * 2)) + 2)
    # Keep parity matching vol.W / vol.L
    if (vol.W - pad_w) % 2 != 0:
        pad_w = min(vol.W, pad_w + 1)
    if (vol.L - pad_l) % 2 != 0:
        pad_l = min(vol.L, pad_l + 1)
    sx0 = (vol.W - pad_w) // 2
    sy0 = (vol.L - pad_l) // 2
    rgba = vol.to_rgba()[z0:z1, sy0:sy0 + pad_l, sx0:sx0 + pad_w]
    h_slices, l_px, w_px = rgba.shape[0], rgba.shape[1], rgba.shape[2]
    strip = np.concatenate(list(rgba), axis=1)
    Image.fromarray(strip).save(OUT_DIR / f"{name}_slices.png")

    has_emi = bool((vol.occ & vol.emi).any())
    if has_emi:
        emi = vol.to_emissive()[z0:z1, sy0:sy0 + pad_l, sx0:sx0 + pad_w]
        estrip = np.concatenate(list(emi), axis=1)
        Image.fromarray(estrip).save(OUT_DIR / f"{name}_emissive.png")

    entry = {
        "name": name,
        "w": w_px,
        "l": l_px,
        "count": h_slices,
        "slices": f"{name}_slices.png",
        "emissive": f"{name}_emissive.png" if has_emi else None,
        **meta_extra,
    }
    return entry


def quick_stack_preview(vol: VoxelVolume, angle_deg=35.0, squash=0.72, scale=2) -> Image.Image:
    """Quick software stack preview with single outer 1px outline for contact-sheet QA."""
    rgba = vol.to_rgba()
    n, h, w, _ = rgba.shape
    rad = math.radians(angle_deg)
    ca, sa = math.cos(rad), math.sin(rad)
    diag = int(math.ceil(math.hypot(w, h))) + 6
    cw = diag + 8
    ch = int(math.ceil(diag * squash)) + n + 10
    cx = cw // 2
    base_y = ch - int(math.ceil(diag * squash * 0.5)) - 4
    out = np.zeros((ch, cw, 4), dtype=np.uint8)
    inv_sq = 1.0 / squash

    for z in range(n):
        sl = rgba[z]
        yc = base_y - z
        for y in range(max(0, yc - diag), min(ch, yc + diag)):
            dy = (y - yc) * inv_sq
            for x in range(max(0, cx - diag), min(cw, cx + diag)):
                dx = x - cx
                sx = dx * ca + dy * sa + (w - 1) * 0.5
                sy = -dx * sa + dy * ca + (h - 1) * 0.5
                ix, iy = int(round(sx)), int(round(sy))
                if 0 <= ix < w and 0 <= iy < h and sl[iy, ix, 3] > 0:
                    out[y, x] = sl[iy, ix]

    # Single 1px outer outline!
    alpha = out[:, :, 3] > 0
    outline = np.zeros_like(alpha)
    outline[1:, :] |= alpha[:-1, :]
    outline[:-1, :] |= alpha[1:, :]
    outline[:, 1:] |= alpha[:, :-1]
    outline[:, :-1] |= alpha[:, 1:]
    outline &= ~alpha
    out[outline] = [20, 18, 28, 255]

    img = Image.fromarray(out)
    if scale > 1:
        img = img.resize((cw * scale, ch * scale), Image.NEAREST)
    return img


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    models: dict[str, tuple[VoxelVolume, dict]] = {}

    # 5 Playable Heroes
    models["liwei"] = (build_humanoid(
        tunic=(42, 184, 174), trim=(244, 214, 108), pants=(34, 62, 76),
        hat_style="douli", hat_col=(208, 172, 104), hat_trim=(58, 224, 210),
        weapon="whip", weapon_col=(92, 246, 238), weapon_glow=(92, 246, 238),
    ), {"cat": "hero", "scale": 1.0})

    models["chung"] = (build_humanoid(
        tunic=(214, 42, 52), trim=(248, 206, 86), pants=(42, 34, 48), cape=(168, 26, 38),
        hat_style="tricorn", hat_col=(44, 34, 48), hat_trim=(234, 48, 56),
        weapon="dao", weapon_col=(244, 244, 252), weapon_glow=(255, 86, 92),
    ), {"cat": "hero", "scale": 1.0})

    models["zhang"] = (build_humanoid(
        tunic=(118, 134, 152), trim=(216, 170, 74), pants=(52, 56, 66), scale_x=1.18,
        hat_style="bandana", hat_col=(198, 44, 46), hat_trim=(224, 62, 56),
        weapon="cannon", weapon_col=(154, 118, 66),
    ), {"cat": "hero", "scale": 1.05})

    models["hua"] = (build_humanoid(
        tunic=(238, 112, 42), trim=(255, 212, 92), pants=(128, 36, 34), cape=(214, 68, 32),
        hat_style="bun", hat_trim=(255, 208, 86),
        weapon="staff",
    ), {"cat": "hero", "scale": 1.0})

    models["feng"] = (build_humanoid(
        tunic=(218, 242, 234), trim=(74, 208, 174), pants=(46, 92, 88), cape=(126, 228, 198),
        hat_style="scholar", hat_col=(196, 174, 128), hat_trim=(82, 236, 198),
        weapon="fan", weapon_col=(132, 255, 226),
    ), {"cat": "hero", "scale": 1.0})

    # 8 Enemies
    models["cutthroat"] = (build_humanoid(
        W=16, L=16, H=20, tunic=(114, 74, 56), trim=(188, 52, 52), pants=(58, 50, 48),
        hat_style="bandana", hat_col=(182, 42, 46), hat_trim=(140, 32, 36),
        weapon="dao", weapon_col=(202, 212, 224),
    ), {"cat": "enemy", "scale": 0.92})

    models["marine"] = (build_humanoid(
        W=16, L=16, H=21, tunic=(48, 82, 146), trim=(232, 186, 76), pants=(38, 52, 88),
        hat_style="qing", hat_col=(186, 148, 86), hat_trim=(224, 46, 52),
        weapon="spear", weapon_col=(216, 226, 238),
    ), {"cat": "enemy", "scale": 0.96})

    models["mutineer"] = (build_humanoid(
        W=18, L=18, H=22, tunic=(144, 52, 48), trim=(194, 150, 74), pants=(52, 40, 42), scale_x=1.22,
        hat_style="bandana", hat_col=(54, 44, 52), hat_trim=(204, 56, 52),
        weapon="cleaver", weapon_col=(198, 208, 218),
    ), {"cat": "enemy", "scale": 1.08})

    models["jiangshi"] = (build_humanoid(
        W=16, L=16, H=22, skin=(148, 198, 166), tunic=(42, 52, 92), trim=(216, 174, 72),
        hat_style="mandarin", hat_col=(36, 40, 62), hat_trim=(224, 48, 54),
        weapon="none", arms_forward=True, eyes_col=(255, 76, 82), eyes_emissive=True,
    ), {"cat": "enemy", "scale": 0.98})

    models["spirit"] = (build_humanoid(
        W=16, L=16, H=21, skin=(142, 238, 248), tunic=(64, 198, 228), trim=(168, 252, 255),
        hat_style="none", hair=(44, 134, 166), weapon="none", floating=True,
        eyes_col=(255, 255, 255), eyes_emissive=True,
    ), {"cat": "enemy", "scale": 0.94})

    models["archer"] = (build_humanoid(
        W=16, L=16, H=21, tunic=(46, 114, 108), trim=(226, 184, 82), pants=(42, 62, 68),
        hat_style="douli", hat_col=(174, 146, 92), hat_trim=(214, 56, 56),
        weapon="bow",
    ), {"cat": "enemy", "scale": 0.95})

    models["corsair"] = (build_humanoid(
        W=18, L=18, H=22, tunic=(184, 38, 54), trim=(238, 186, 72), pants=(46, 34, 44), cape=(112, 24, 36),
        hat_style="tricorn", hat_col=(52, 34, 44), hat_trim=(246, 188, 66),
        weapon="dual", weapon_col=(224, 234, 246),
    ), {"cat": "enemy", "scale": 1.02})

    models["serpent"] = (build_serpent(), {"cat": "enemy", "scale": 1.15})

    # 4 Colossal Bosses (+ Black Fang Phase II)
    models["guo"] = (build_boss_guo(), {"cat": "boss", "scale": 1.45})
    models["leviathan"] = (build_boss_leviathan(), {"cat": "boss", "scale": 1.60})
    models["ironclad"] = (build_boss_ironclad(), {"cat": "boss", "scale": 1.55})
    models["blackfang"] = (build_boss_blackfang(False), {"cat": "boss", "scale": 1.65})
    models["blackfang_p2"] = (build_boss_blackfang(True), {"cat": "boss", "scale": 1.80})

    # 16 World Props
    models["pagoda"] = (build_pagoda(), {"cat": "prop", "scale": 1.75})
    models["paifang"] = (build_paifang(), {"cat": "prop", "scale": 1.50})
    models["junk_ship"] = (build_junk_ship(), {"cat": "prop", "scale": 1.85})
    models["watchtower"] = (build_watchtower(), {"cat": "prop", "scale": 1.65})
    models["house"] = (build_house(), {"cat": "prop", "scale": 1.55})
    models["market_stall"] = (build_market_stall(), {"cat": "prop", "scale": 1.35})
    models["sakura_tree"] = (build_sakura_tree(), {"cat": "prop", "scale": 1.45, "sway": 0.45})
    models["palm_tree"] = (build_palm_tree(), {"cat": "prop", "scale": 1.45, "sway": 0.95})
    models["pine_tree"] = (build_pine_tree(), {"cat": "prop", "scale": 1.40, "sway": 0.35})
    models["bamboo"] = (build_bamboo(), {"cat": "prop", "scale": 1.30, "sway": 1.10})
    models["lantern_post"] = (build_lantern_post(), {"cat": "prop", "scale": 1.15})
    models["brazier"] = (build_brazier(), {"cat": "prop", "scale": 1.15})
    models["cannon"] = (build_cannon(), {"cat": "prop", "scale": 1.15})
    models["crate_stack"] = (build_crate_stack(), {"cat": "prop", "scale": 1.10})
    models["rock"] = (build_rock(), {"cat": "prop", "scale": 1.25})
    models["banner"] = (build_banner(), {"cat": "prop", "scale": 1.20, "sway": 1.25})

    manifest = {}
    for name, (vol, extra) in models.items():
        manifest[name] = export_model(name, vol, extra)

    (OUT_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Exported {len(manifest)} genuine horizontal slice-strip stacks to {OUT_DIR}")

    # Render a quick contact sheet of key heroes, bosses & props for visual QA!
    showcase = [
        "chung", "liwei", "zhang", "hua", "feng",
        "cutthroat", "marine", "jiangshi", "serpent",
        "guo", "leviathan", "ironclad", "blackfang", "blackfang_p2",
        "pagoda", "paifang", "junk_ship", "watchtower",
        "sakura_tree", "palm_tree", "house", "lantern_post", "brazier", "cannon",
    ]
    thumbs = []
    for k in showcase:
        thumbs.append((k, quick_stack_preview(models[k][0], angle_deg=35.0, squash=0.72, scale=2)))
    cols = 6
    rows = math.ceil(len(thumbs) / cols)
    cell_w, cell_h = 160, 175
    sheet = Image.new("RGBA", (cols * cell_w, rows * cell_h), (26, 30, 42, 255))
    for i, (k, im) in enumerate(thumbs):
        r, c = divmod(i, cols)
        ox = c * cell_w + (cell_w - im.width) // 2
        oy = r * cell_h + (cell_h - im.height) // 2
        sheet.alpha_composite(im, (ox, oy))
    qa_path = Path(r"C:\Users\rsiya\.gemini\antigravity\brain\b8b89e5c-e57a-4016-b13e-d0c515fb24c3\scratch\stacks_contact_sheet.png")
    qa_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(qa_path)
    print(f"Saved visual QA contact sheet to {qa_path}")


if __name__ == "__main__":
    main()
