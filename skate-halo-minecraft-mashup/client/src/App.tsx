import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

/* ============================================================
   RINGWORLD SKATE — a SKATE × HALO × Minecraft mashup.
   Skate: push, ollie, tricks, grinds, combos.
   Halo: energy shield, plasma rifle, grenades, enemy waves.
   Minecraft: voxel arena, mine blocks, place blocks, hotbar.
   Rendered with a small custom voxel polygon engine on canvas.
   ============================================================ */

type Vec = { x: number; y: number; z: number };
const v3 = (x: number, y: number, z: number): Vec => ({ x, y, z });
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const dist2d = (ax: number, az: number, bx: number, bz: number) =>
  Math.hypot(ax - bx, az - bz);
function angleLerp(a: number, b: number, t: number) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
const fwdOf = (a: number) => ({ x: Math.sin(a), z: -Math.cos(a) });
const rightOf = (a: number) => ({ x: Math.cos(a), z: Math.sin(a) });

const ARENA = 32;
const BLOCK_NAMES = ["Grass", "Dirt", "Stone", "Wood", "Blast"] as const;
const BLOCK_COLORS = ["#66854a", "#77563a", "#7a7d74", "#8a6a42", "#a34a32"];
const TRICKS = [
  { name: "Kickflip", points: 150 },
  { name: "Pop Shove-It", points: 180 },
  { name: "Melon Grab", points: 220 },
  { name: "360 Spin", points: 320 },
] as const;

type Mat = { top: string; side: string; front: string };
const MATS: Record<string, Mat> = {
  grass: { top: "#6d8f4e", side: "#6e5233", front: "#654a2e" },
  dirt: { top: "#7d5c3e", side: "#6e5233", front: "#654a2e" },
  stone: { top: "#84877c", side: "#71746a", front: "#66695f" },
  wood: { top: "#96754c", side: "#84643f", front: "#77572f" },
  blast: { top: "#b0563a", side: "#a34a32", front: "#96422c" },
  leaves: { top: "#55763f", side: "#496636", front: "#405c30" },
  trunk: { top: "#6a5138", side: "#5d4630", front: "#524026" },
  metal: { top: "#6b7568", side: "#59635a", front: "#4d574f" },
  darkMetal: { top: "#49524b", side: "#3d463f", front: "#343d36" },
  olive: { top: "#67784a", side: "#5a6b3f", front: "#506138" },
  oliveDark: { top: "#4c5a38", side: "#43512f", front: "#3b4829" },
  visor: { top: "#e0a83c", side: "#d99a2b", front: "#c98d24" },
  teal: { top: "#4db3aa", side: "#3fa7a0", front: "#35938c" },
  rust: { top: "#a5663f", side: "#96582f", front: "#864e2a" },
  stinger: { top: "#5d7f78", side: "#4f6f6a", front: "#45625d" },
  brute: { top: "#55634f", side: "#4a5548", front: "#404b3e" },
  skin: { top: "#8a6a4e", side: "#7a5c42", front: "#6d5238" },
  deck: { top: "#3d463f", side: "#8a6a42", front: "#77572f" },
  diamond: { top: "#8fd0c8", side: "#7fc4bd", front: "#6fb3ab" },
  gold: { top: "#d4ae54", side: "#c9a24a", front: "#b8913e" },
  cream: { top: "#e8e3d3", side: "#d8d2bd", front: "#c9c2a8" },
  red: { top: "#a34a3a", side: "#96402f", front: "#863828" },
};

type SolidKind = "platform" | "block" | "crate" | "ore" | "pillar" | "tower" | "tree";
type Solid = {
  id: number;
  kind: SolidKind;
  x1: number; x2: number; z1: number; z2: number;
  base: number; top: number;
  mat: string;
  blockType: number; // for placed blocks / ore reward, -1 otherwise
  mineable: boolean;
};
type Ramp = {
  x1: number; x2: number; z1: number; z2: number;
  dir: "n" | "s" | "e" | "w"; h: number;
};
type Rail = { x1: number; z1: number; x2: number; z2: number; y: number };

type EnemyKind = "skitter" | "stinger" | "brute";
type Enemy = {
  id: number; kind: EnemyKind;
  x: number; y: number; z: number; vy: number;
  angle: number; hp: number; maxHp: number; shield: number;
  speed: number; walk: number; shootCd: number; meleeCd: number;
  flash: number; radius: number; height: number; score: number;
};
type Projectile = {
  pos: Vec; vel: Vec; friendly: boolean; dmg: number; life: number; color: string;
};
type Grenade = { pos: Vec; vel: Vec; timer: number };
type Particle = {
  pos: Vec; vel: Vec; life: number; maxLife: number; color: string; size: number; grav: number;
};
type PickupKind = "diamond" | "health" | "shield" | "blocks" | "grenade";
type Pickup = { id: number; kind: PickupKind; x: number; y: number; z: number; t: number };
type Popup = { pos: Vec; text: string; color: string; life: number };

type SoundKind =
  | "ollie" | "trick" | "land" | "bail" | "shoot" | "enemyShoot" | "hit"
  | "kill" | "hurt" | "shieldDown" | "pickup" | "place" | "mine"
  | "explode" | "grind" | "wave" | "overheat" | "jump";
type Events = {
  sound: (k: SoundKind) => void;
  gameOver: (g: Game) => void;
};

type Game = {
  phase: "ready" | "playing" | "paused" | "over";
  time: number;
  // player
  x: number; y: number; z: number;
  vx: number; vz: number; vy: number;
  angle: number; camYaw: number; camPitch: number;
  grounded: boolean; onRamp: boolean; airTime: number;
  lean: number; crouch: number;
  shield: number; health: number; lastHurt: number; hurtFlash: number;
  heat: number; overheated: boolean; fireCd: number; muzzle: number;
  meleeCd: number; reloadTimer: number; crouched: boolean;
  grenades: number;
  trick: { name: string; t: number; dur: number; points: number; kind: number } | null;
  nextTrick: number;
  pending: number; comboTricks: number; comboLabel: string;
  grind: { rail: Rail; t: number; dirSign: number; speed: number } | null;
  inventory: number[]; selected: number;
  // world
  solids: Solid[]; ramps: Ramp[]; rails: Rail[];
  enemies: Enemy[]; projectiles: Projectile[]; grenadeList: Grenade[];
  particles: Particle[]; pickups: Pickup[]; popups: Popup[];
  wave: number; spawnQueue: EnemyKind[]; spawnTimer: number;
  intermission: number; // seconds until next wave, 0 = fighting
  score: number; kills: number; tricksLanded: number; bestCombo: number;
  banner: { text: string; sub: string; until: number };
  shake: number; nextId: number; hintStep: number; saved: boolean;
};

let solidId = 1;
function solid(
  kind: SolidKind, cx: number, cz: number, w: number, d: number,
  base: number, top: number, mat: string, blockType = -1, mineable = false,
): Solid {
  return {
    id: solidId++, kind,
    x1: cx - w / 2, x2: cx + w / 2, z1: cz - d / 2, z2: cz + d / 2,
    base, top, mat, blockType, mineable,
  };
}

function buildWorld(): { solids: Solid[]; ramps: Ramp[]; rails: Rail[] } {
  solidId = 1;
  const solids: Solid[] = [];
  // Corner watch towers (sci-fi)
  for (const [tx, tz] of [[-26, -26], [26, -26], [-26, 26], [26, 26]] as const) {
    solids.push(solid("tower", tx, tz, 5, 5, 0, 8, "metal"));
  }
  // Energy pillars around the plaza
  for (const [px, pz] of [[-11, -11], [11, -11], [-11, 11], [11, 11]] as const) {
    solids.push(solid("pillar", px, pz, 1.8, 1.8, 0, 6, "darkMetal"));
  }
  // Stepped stone platform, NW — climb it, snipe from it
  solids.push(solid("platform", -18, -16, 10, 3, 0, 0.8, "stone"));
  solids.push(solid("platform", -18, -19, 10, 3, 0, 1.6, "stone"));
  solids.push(solid("platform", -18, -22, 10, 3.4, 0, 2.4, "stone"));
  // Wooden deck platform, SE
  solids.push(solid("platform", 18, 17, 9, 3, 0, 0.8, "wood"));
  solids.push(solid("platform", 18, 20, 9, 3, 0, 1.6, "wood"));
  solids.push(solid("platform", 18, 23, 9, 3.4, 0, 2.4, "wood"));
  // Crates (mineable -> wood)
  const crates: Array<[number, number, number]> = [
    [7, -18, 0], [8.7, -18, 0], [7.8, -18, 1.6],
    [-8, 19, 0], [-9.7, 19, 0],
    [20, -6, 0], [-20, 6, 0], [14, 14, 0],
  ];
  for (const [cx, cz, base] of crates) {
    solids.push(solid("crate", cx, cz, 1.6, 1.6, base, base + 1.6, "wood", 3, true));
  }
  // Ore blocks (mineable -> stone + treasure)
  const ores: Array<[number, number]> = [
    [-14, -4], [15, 4], [-4, -22], [5, 24], [23, 12], [-23, -12],
  ];
  for (const [ox, oz] of ores) {
    solids.push(solid("ore", ox, oz, 1.6, 1.6, 0, 1.6, "stone", 2, true));
  }
  // Blocky trees (mineable -> wood)
  const trees: Array<[number, number]> = [
    [-24, 2], [24, -14], [-6, -26], [9, -25], [-25, 16], [25, 22], [-13, 25], [16, -23],
  ];
  for (const [tx, tz] of trees) {
    solids.push(solid("tree", tx, tz, 1.1, 1.1, 0, 4.6, "trunk", 3, true));
  }
  // Launch ramps: ride up, fly off the lip
  const ramps: Ramp[] = [
    { x1: -3, x2: 3, z1: -14, z2: -8, dir: "n", h: 2.6 },   // north ramp, lip at z=-14
    { x1: -3, x2: 3, z1: 8, z2: 14, dir: "s", h: 2.6 },     // south ramp
    { x1: 8, x2: 14, z1: -3, z2: 3, dir: "e", h: 2.6 },     // east ramp
    { x1: -14, x2: -8, z1: -3, z2: 3, dir: "w", h: 2.6 },   // west ramp
  ];
  // Grind rails across the plaza
  const rails: Rail[] = [
    { x1: -9, z1: -5.5, x2: 9, z2: -5.5, y: 1.05 },
    { x1: -5.5, z1: 9, x2: -5.5, z2: -9, y: 1.05 },
  ];
  return { solids, ramps, rails };
}

function createGame(): Game {
  const world = buildWorld();
  return {
    phase: "ready", time: 0,
    x: 0, y: 0, z: 6.5, vx: 0, vz: 0, vy: 0,
    angle: 0, camYaw: 0, camPitch: 0,
    grounded: true, onRamp: false, airTime: 0,
    lean: 0, crouch: 0,
    shield: 100, health: 100, lastHurt: -99, hurtFlash: 0,
    heat: 0, overheated: false, fireCd: 0, muzzle: 0,
    meleeCd: 0, reloadTimer: 0, crouched: false,
    grenades: 3,
    trick: null, nextTrick: 0,
    pending: 0, comboTricks: 0, comboLabel: "",
    grind: null,
    inventory: [6, 6, 8, 6, 2], selected: 2,
    solids: world.solids, ramps: world.ramps, rails: world.rails,
    enemies: [], projectiles: [], grenadeList: [],
    particles: [], pickups: [], popups: [],
    wave: 0, spawnQueue: [], spawnTimer: 0, intermission: 0,
    score: 0, kills: 0, tricksLanded: 0, bestCombo: 0,
    banner: { text: "", sub: "", until: 0 },
    shake: 0, nextId: 1, hintStep: 0, saved: false,
  };
}

function rampHeight(r: Ramp, x: number, z: number): number | null {
  if (x < r.x1 || x > r.x2 || z < r.z1 || z > r.z2) return null;
  let p = 0;
  if (r.dir === "n") p = (r.z2 - z) / (r.z2 - r.z1);
  else if (r.dir === "s") p = (z - r.z1) / (r.z2 - r.z1);
  else if (r.dir === "e") p = (x - r.x1) / (r.x2 - r.x1);
  else p = (r.x2 - x) / (r.x2 - r.x1);
  return clamp(p, 0, 1) * r.h;
}

/** Highest walkable surface at (x,z) that is at or below refY + step. */
function supportAt(g: Game, x: number, z: number, refY: number, step: number): number {
  let best = 0;
  for (const r of g.ramps) {
    const h = rampHeight(r, x, z);
    if (h !== null && h <= refY + step && h > best) best = h;
  }
  for (const s of g.solids) {
    if (x >= s.x1 && x <= s.x2 && z >= s.z1 && z <= s.z2) {
      if (s.top <= refY + step && s.top > best) best = s.top;
    }
  }
  return best;
}
function onRampAt(g: Game, x: number, z: number): boolean {
  return g.ramps.some((r) => {
    const h = rampHeight(r, x, z);
    return h !== null && h > 0.25;
  });
}

/** Push a circle (x,z,r) at height y out of tall solids. Returns corrected pos. */
function collideSolids(
  g: Game, x: number, z: number, y: number, r: number,
): { x: number; z: number } {
  let px = x;
  let pz = z;
  for (const s of g.solids) {
    if (s.top <= y + 0.85) continue; // can step / land on it
    if (s.base > y + 1.6) continue; // overhead
    const nx = clamp(px, s.x1, s.x2);
    const nz = clamp(pz, s.z1, s.z2);
    const dx = px - nx;
    const dz = pz - nz;
    const d2 = dx * dx + dz * dz;
    if (d2 > r * r) continue;
    if (d2 > 0.0001) {
      const d = Math.sqrt(d2);
      px = nx + (dx / d) * r;
      pz = nz + (dz / d) * r;
    } else {
      // center inside the box: push out along smallest penetration
      const pens = [
        { v: px - s.x1, ax: -1, az: 0 }, { v: s.x2 - px, ax: 1, az: 0 },
        { v: pz - s.z1, ax: 0, az: -1 }, { v: s.z2 - pz, ax: 0, az: 1 },
      ];
      pens.sort((a, b) => a.v - b.v);
      const p = pens[0];
      if (p) {
        if (p.ax !== 0) px = p.ax < 0 ? s.x1 - r : s.x2 + r;
        if (p.az !== 0) pz = p.az < 0 ? s.z1 - r : s.z2 + r;
      }
    }
  }
  return { x: px, z: pz };
}

function burst(
  g: Game, pos: Vec, color: string, count: number, speed: number, size = 0.16, grav = 14,
) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const up = Math.random() * 0.9 + 0.2;
    const sp = speed * (0.35 + Math.random() * 0.75);
    g.particles.push({
      pos: v3(pos.x, pos.y, pos.z),
      vel: v3(Math.cos(a) * sp, up * speed * 0.7, Math.sin(a) * sp),
      life: 0, maxLife: 0.45 + Math.random() * 0.55,
      color, size: size * (0.7 + Math.random() * 0.7), grav,
    });
  }
  if (g.particles.length > 420) g.particles.splice(0, g.particles.length - 420);
}

function popup(g: Game, pos: Vec, text: string, color = "#e8e3d3") {
  g.popups.push({ pos: v3(pos.x, pos.y, pos.z), text, color, life: 0 });
  if (g.popups.length > 14) g.popups.shift();
}

function banner(g: Game, text: string, sub: string, dur = 2.6) {
  g.banner = { text, sub, until: g.time + dur };
}

function comboMultiplier(g: Game): number {
  return Math.min(4, 1 + g.comboTricks * 0.5);
}

function bankCombo(g: Game, ev: Events) {
  if (g.pending <= 0) return;
  const total = Math.round(g.pending * comboMultiplier(g));
  g.score += total;
  g.bestCombo = Math.max(g.bestCombo, total);
  popup(g, v3(g.x, g.y + 2.6, g.z), `+${total}`, "#e0a83c");
  if (g.comboLabel) popup(g, v3(g.x, g.y + 3.3, g.z), g.comboLabel, "#8fd0c8");
  g.pending = 0;
  g.comboTricks = 0;
  g.comboLabel = "";
  ev.sound("land");
}

function damagePlayer(g: Game, dmg: number, ev: Events) {
  if (g.phase !== "playing" || g.health <= 0) return;
  g.lastHurt = g.time;
  g.hurtFlash = Math.min(1, g.hurtFlash + 0.55);
  g.shake = Math.max(g.shake, 0.22);
  if (g.shield > 0) {
    const absorbed = Math.min(g.shield, dmg);
    g.shield -= absorbed;
    dmg -= absorbed;
    if (g.shield <= 0 && dmg > 0) {
      ev.sound("shieldDown");
      banner(g, "SHIELD DOWN", "Find cover — it recharges", 1.6);
    } else {
      ev.sound("hurt");
    }
  } else {
    ev.sound("hurt");
  }
  if (dmg > 0) g.health -= dmg;
  if (g.health <= 0) {
    g.health = 0;
    g.phase = "over";
    burst(g, v3(g.x, g.y + 1.2, g.z), "#5a6b3f", 34, 5, 0.2);
    burst(g, v3(g.x, g.y + 1.2, g.z), "#d99a2b", 18, 4, 0.16);
    ev.sound("explode");
    ev.gameOver(g);
  }
}

function explode(g: Game, pos: Vec, radius: number, dmg: number, ev: Events, hurtPlayer = true) {
  burst(g, pos, "#d99a2b", 30, 8, 0.24, 10);
  burst(g, pos, "#a34a32", 22, 6, 0.2, 12);
  burst(g, pos, "#4a4a42", 14, 3.5, 0.3, -2);
  g.shake = Math.max(g.shake, 0.5);
  ev.sound("explode");
  for (const e of [...g.enemies]) {
    const d = dist2d(e.x, e.z, pos.x, pos.z);
    if (d < radius + e.radius) {
      damageEnemy(g, e, dmg * (1 - (d / (radius + e.radius)) * 0.55), ev);
    }
  }
  if (hurtPlayer) {
    const pd = dist2d(g.x, g.z, pos.x, pos.z);
    if (pd < radius) damagePlayer(g, 16 * (1 - pd / radius) + 4, ev);
  }
  // Chain-detonate blast blocks
  const blasts = g.solids.filter(
    (s) => s.kind === "block" && s.blockType === 4 &&
      dist2d((s.x1 + s.x2) / 2, (s.z1 + s.z2) / 2, pos.x, pos.z) < radius + 1,
  );
  for (const b of blasts) {
    g.solids = g.solids.filter((s) => s.id !== b.id);
    explode(g, v3((b.x1 + b.x2) / 2, b.base + 0.8, (b.z1 + b.z2) / 2), 4.6, 85, ev, hurtPlayer);
  }
}

function damageEnemy(g: Game, e: Enemy, dmg: number, ev: Events) {
  if (e.hp <= 0) return;
  e.flash = 0.12;
  if (e.shield > 0) {
    const absorbed = Math.min(e.shield, dmg);
    e.shield -= absorbed;
    dmg -= absorbed;
    burst(g, v3(e.x, e.y + e.height * 0.7, e.z), "#3fa7a0", 5, 2.4, 0.12, 4);
  }
  e.hp -= dmg;
  ev.sound("hit");
  if (e.hp <= 0) {
    g.kills++;
    g.score += e.score;
    popup(g, v3(e.x, e.y + e.height + 0.6, e.z), `+${e.score}`, "#e8e3d3");
    const colors = e.kind === "brute" ? ["#4a5548", "#3fa7a0"] : e.kind === "stinger" ? ["#4f6f6a", "#d99a2b"] : ["#96582f", "#d99a2b"];
    burst(g, v3(e.x, e.y + e.height * 0.6, e.z), colors[0] ?? "#888", 22, 4.6, 0.2);
    burst(g, v3(e.x, e.y + e.height * 0.6, e.z), colors[1] ?? "#888", 12, 3.6, 0.15);
    ev.sound("kill");
    maybeDrop(g, e);
    g.enemies = g.enemies.filter((x) => x.id !== e.id);
  }
}

function maybeDrop(g: Game, e: Enemy) {
  const roll = Math.random();
  let kind: PickupKind | null = null;
  if (e.kind === "brute") kind = roll < 0.55 ? "health" : "diamond";
  else if (roll < 0.13) kind = "health";
  else if (roll < 0.24) kind = "shield";
  else if (roll < 0.36) kind = "blocks";
  else if (roll < 0.44) kind = "diamond";
  else if (roll < 0.5) kind = "grenade";
  if (kind) {
    g.pickups.push({ id: g.nextId++, kind, x: e.x, y: Math.max(0, e.y), z: e.z, t: Math.random() * 6 });
  }
}

function startWave(g: Game, wave: number, ev: Events) {
  g.wave = wave;
  g.intermission = 0;
  const queue: EnemyKind[] = [];
  const skitters = 3 + wave * 2;
  const stingers = wave >= 2 ? 1 + Math.floor(wave * 0.9) : 0;
  const brutes = wave >= 3 ? Math.floor((wave - 1) / 2) : 0;
  for (let i = 0; i < skitters; i++) queue.push("skitter");
  for (let i = 0; i < stingers; i++) queue.push("stinger");
  for (let i = 0; i < brutes; i++) queue.push("brute");
  // shuffle, but keep a skitter first so the wave opens fast
  for (let i = queue.length - 1; i > 1; i--) {
    const j = 1 + Math.floor(Math.random() * i);
    const tmp = queue[i];
    const other = queue[j];
    if (tmp && other) { queue[i] = other; queue[j] = tmp; }
  }
  g.spawnQueue = queue;
  g.spawnTimer = 0.4;
  banner(g, `WAVE ${wave}`, wave === 1 ? "Skate. Shoot. Build. Survive." : `${queue.length} hostiles inbound`, 2.8);
  ev.sound("wave");
}

function spawnEnemy(g: Game, kind: EnemyKind, ev: Events) {
  const gates = [
    { x: 0, z: -29 }, { x: 0, z: 29 }, { x: -29, z: 0 }, { x: 29, z: 0 },
    { x: -20, z: -29 }, { x: 20, z: 29 },
  ];
  // pick a gate away from the player
  const sorted = [...gates].sort(
    (a, b) => dist2d(b.x, b.z, g.x, g.z) - dist2d(a.x, a.z, g.x, g.z),
  );
  const gate = sorted[Math.floor(Math.random() * Math.min(3, sorted.length))] ?? { x: 0, z: -29 };
  const w = g.wave;
  const base = {
    id: g.nextId++, kind,
    x: gate.x + (Math.random() - 0.5) * 4, y: 0, z: gate.z + (Math.random() - 0.5) * 4,
    vy: 0, angle: Math.atan2(g.x - gate.x, -(g.z - gate.z)),
    walk: Math.random() * 6, shootCd: 1 + Math.random(), meleeCd: 0,
    flash: 0,
  };
  let e: Enemy;
  if (kind === "skitter") {
    e = { ...base, hp: 30 + w * 4, maxHp: 30 + w * 4, shield: 0, speed: 5.1 + w * 0.16, radius: 0.55, height: 1.25, score: 100 };
  } else if (kind === "stinger") {
    e = { ...base, hp: 55 + w * 6, maxHp: 55 + w * 6, shield: 0, speed: 3.7 + w * 0.1, radius: 0.6, height: 1.85, score: 175 };
  } else {
    e = { ...base, hp: 210 + w * 22, maxHp: 210 + w * 22, shield: 80 + w * 8, speed: 2.45 + w * 0.06, radius: 0.95, height: 2.6, score: 450 };
  }
  g.enemies.push(e);
  burst(g, v3(e.x, 1, e.z), "#3fa7a0", 12, 2.6, 0.14, 3);
  ev.sound("jump");
}

/* ---------------- player actions ---------------- */

function doOllie(g: Game, ev: Events) {
  if (g.phase !== "playing") return;
  if (g.grind) {
    g.grind = null;
    g.grounded = false;
    g.vy = 7.6;
    g.airTime = 0;
    ev.sound("ollie");
    return;
  }
  if (!g.grounded) return;
  g.grounded = false;
  g.vy = g.crouched ? 9.8 : 8.4;
  g.airTime = 0;
  g.crouch = 1;
  burst(g, v3(g.x, g.y + 0.15, g.z), "#c9c2a8", 6, 1.6, 0.1, 6);
  ev.sound("ollie");
  if (g.hintStep === 1) g.hintStep = 2;
}

function doTrick(g: Game, kindIndex: number, ev: Events) {
  if (g.phase !== "playing" || g.trick) return;
  if (g.grind || g.grounded) doOllie(g, ev);
  if (g.grounded) return;
  const t = TRICKS[kindIndex % TRICKS.length] ?? TRICKS[0];
  if (!t) return;
  g.trick = { name: t.name, t: 0, dur: 0.52, points: t.points, kind: kindIndex % TRICKS.length };
  g.nextTrick = (kindIndex + 1) % TRICKS.length;
  ev.sound("trick");
  if (g.hintStep === 2) g.hintStep = 3;
}

function doPlaceBlock(g: Game, ev: Events) {
  if (g.phase !== "playing") return;
  const type = g.selected;
  if ((g.inventory[type] ?? 0) <= 0) {
    popup(g, v3(g.x, g.y + 2.4, g.z), `No ${BLOCK_NAMES[type] ?? "block"} left — mine some`, "#d99a2b");
    return;
  }
  const f = fwdOf(g.angle);
  const gx = Math.round((g.x + f.x * 2.4) / 1.6) * 1.6;
  const gz = Math.round((g.z + f.z * 2.4) / 1.6) * 1.6;
  if (Math.abs(gx) > ARENA - 1.6 || Math.abs(gz) > ARENA - 1.6) return;
  const base = supportAt(g, gx, gz, g.y + 0.4, 1.8);
  // refuse if it would intersect an existing solid or the player
  for (const s of g.solids) {
    const overlapX = gx + 0.8 > s.x1 && gx - 0.8 < s.x2;
    const overlapZ = gz + 0.8 > s.z1 && gz - 0.8 < s.z2;
    if (overlapX && overlapZ && base < s.top - 0.01 && base + 1.6 > s.base + 0.01) return;
  }
  if (dist2d(gx, gz, g.x, g.z) < 1.25 && Math.abs(base - g.y) < 1.6) return;
  const mats = ["grass", "dirt", "stone", "wood", "blast"];
  g.solids.push(solid("block", gx, gz, 1.6, 1.6, base, base + 1.6, mats[type] ?? "stone", type, true));
  g.inventory[type] = (g.inventory[type] ?? 0) - 1;
  burst(g, v3(gx, base + 1.7, gz), BLOCK_COLORS[type] ?? "#888", 8, 1.8, 0.12, 8);
  ev.sound("place");
  if (g.hintStep === 4) g.hintStep = 5;
}

function doMine(g: Game, ev: Events) {
  if (g.phase !== "playing") return;
  const f = fwdOf(g.angle);
  let best: Solid | null = null;
  let bestD = 4.2;
  for (const s of g.solids) {
    if (!s.mineable) continue;
    const cx = (s.x1 + s.x2) / 2;
    const cz = (s.z1 + s.z2) / 2;
    const d = dist2d(cx, cz, g.x, g.z);
    if (d > bestD) continue;
    const dot = d > 0.01 ? ((cx - g.x) / d) * f.x + ((cz - g.z) / d) * f.z : 1;
    if (dot < 0.15 && d > 1.8) continue;
    best = s;
    bestD = d;
  }
  if (!best) {
    popup(g, v3(g.x, g.y + 2.4, g.z), "Nothing to mine in reach", "#c9c2a8");
    return;
  }
  const cx = (best.x1 + best.x2) / 2;
  const cz = (best.z1 + best.z2) / 2;
  const midY = best.base + Math.min(1.2, (best.top - best.base) / 2);
  g.solids = g.solids.filter((s) => s.id !== best.id);
  burst(g, v3(cx, midY, cz), MATS[best.mat]?.side ?? "#888", 18, 3.2, 0.17);
  ev.sound("mine");
  if (best.kind === "ore") {
    g.inventory[2] = (g.inventory[2] ?? 0) + 3;
    if (Math.random() < 0.55) {
      g.score += 150;
      popup(g, v3(cx, best.top + 0.8, cz), "Diamond! +150", "#8fd0c8");
      burst(g, v3(cx, midY, cz), "#7fc4bd", 12, 2.6, 0.13, 5);
    } else {
      g.score += 60;
      popup(g, v3(cx, best.top + 0.8, cz), "Gold ore +60 · +3 stone", "#d4ae54");
    }
  } else if (best.kind === "crate") {
    g.inventory[3] = (g.inventory[3] ?? 0) + 2;
    popup(g, v3(cx, best.top + 0.8, cz), "+2 wood", "#c9a878");
  } else if (best.kind === "tree") {
    g.inventory[3] = (g.inventory[3] ?? 0) + 3;
    popup(g, v3(cx, 3, cz), "+3 wood", "#c9a878");
    burst(g, v3(cx, 3.6, cz), "#496636", 20, 3, 0.2);
  } else if (best.blockType >= 0) {
    g.inventory[best.blockType] = (g.inventory[best.blockType] ?? 0) + 1;
    popup(g, v3(cx, best.top + 0.8, cz), `+1 ${(BLOCK_NAMES[best.blockType] ?? "block").toLowerCase()}`, "#e8e3d3");
  }
  if (g.hintStep === 3) g.hintStep = 4;
}

function doMeleeOrTrick(g: Game, ev: Events) {
  if (g.phase !== "playing") return;
  if (!g.grounded || g.grind) {
    doTrick(g, g.nextTrick, ev);
    return;
  }
  if (g.meleeCd > 0) return;
  g.meleeCd = 0.45;
  g.crouch = 1;
  const f = fwdOf(g.angle);
  let hitAny = false;
  for (const e of [...g.enemies]) {
    const dx = e.x - g.x;
    const dz = e.z - g.z;
    const d = Math.hypot(dx, dz);
    if (d < 2.9 + e.radius && (dx * f.x + dz * f.z) / Math.max(0.01, d) > 0.25) {
      hitAny = true;
      e.x += f.x * 1.6;
      e.z += f.z * 1.6;
      burst(g, v3(e.x, e.y + e.height * 0.6, e.z), "#e0a83c", 10, 3, 0.14, 7);
      damageEnemy(g, e, 48, ev);
    }
  }
  popup(g, v3(g.x + f.x * 1.6, g.y + 2.2, g.z + f.z * 1.6), hitAny ? "MELEE!" : "SWING", "#e0a83c");
  ev.sound(hitAny ? "hit" : "trick");
}

function doVent(g: Game, ev: Events) {
  if (g.phase !== "playing" || g.reloadTimer > 0) return;
  if (g.heat < 12 && !g.overheated) return;
  g.reloadTimer = 0.75;
  ev.sound("overheat");
  popup(g, v3(g.x, g.y + 2.4, g.z), "VENTING\u2026", "#8fd0c8");
}

function doSwapBlock(g: Game, ev: Events) {
  if (g.phase !== "playing") return;
  for (let i = 1; i <= BLOCK_NAMES.length; i++) {
    const next = (g.selected + i) % BLOCK_NAMES.length;
    if ((g.inventory[next] ?? 0) > 0) {
      g.selected = next;
      break;
    }
  }
  popup(g, v3(g.x, g.y + 2.4, g.z), `${BLOCK_NAMES[g.selected] ?? "Block"} equipped`, "#e8e3d3");
  ev.sound("jump");
}

function doGrenade(g: Game, ev: Events) {
  if (g.phase !== "playing") return;
  if (g.grenades <= 0) {
    popup(g, v3(g.x, g.y + 2.4, g.z), "No grenades — clear waves / loot drops", "#d99a2b");
    return;
  }
  g.grenades--;
  const f = fwdOf(g.angle);
  g.grenadeList.push({
    pos: v3(g.x + f.x * 0.6, g.y + 1.7, g.z + f.z * 0.6),
    vel: v3(f.x * 15 + g.vx * 0.4, 6.5, f.z * 15 + g.vz * 0.4),
    timer: 1.15,
  });
  ev.sound("trick");
}

function firePlasma(g: Game, ev: Events) {
  const f = fwdOf(g.angle);
  // soft auto-aim: snap to the enemy closest to the aim line
  let dir = { x: f.x, z: f.z };
  let targetY = g.y + 1.45;
  let bestScore = 0.42; // radians of tolerance
  for (const e of g.enemies) {
    const dx = e.x - g.x;
    const dz = e.z - g.z;
    const d = Math.hypot(dx, dz);
    if (d > 34 || d < 0.5) continue;
    const dot = (dx / d) * f.x + (dz / d) * f.z;
    const ang = Math.acos(clamp(dot, -1, 1));
    if (ang < bestScore) {
      bestScore = ang;
      dir = { x: dx / d, z: dz / d };
      targetY = e.y + e.height * 0.62;
    }
  }
  const muzzle = v3(g.x + f.x * 0.85, g.y + 1.45, g.z + f.z * 0.85);
  const dy = targetY - muzzle.y;
  const horiz = Math.max(4, Math.hypot(dir.x, dir.z) * 12);
  const vel = v3(dir.x * 44, (dy / horiz) * 44, dir.z * 44);
  g.projectiles.push({
    pos: muzzle, vel, friendly: true, dmg: 17, life: 1.1, color: "#4db3aa",
  });
  g.muzzle = 0.07;
  g.heat += 8.5;
  if (g.heat >= 100) {
    g.heat = 100;
    g.overheated = true;
    popup(g, v3(g.x, g.y + 2.5, g.z), "OVERHEATED", "#d99a2b");
    ev.sound("overheat");
  }
  ev.sound("shoot");
}

/* ---------------- simulation ---------------- */

type Input = {
  keys: Set<string>;
  joyX: number; joyY: number;
  firing: boolean; pushing: boolean;
};

function updateGame(g: Game, input: Input, dt: number, ev: Events) {
  g.time += dt;
  g.shake = Math.max(0, g.shake - dt * 1.6);
  g.hurtFlash = Math.max(0, g.hurtFlash - dt * 1.8);
  g.muzzle = Math.max(0, g.muzzle - dt);
  g.crouch = Math.max(0, g.crouch - dt * 4);

  // particles & popups always animate (menu backdrop too)
  for (const p of g.particles) {
    p.life += dt;
    p.vel.y -= p.grav * dt;
    p.pos.x += p.vel.x * dt;
    p.pos.y += p.vel.y * dt;
    p.pos.z += p.vel.z * dt;
    if (p.pos.y < 0.08) { p.pos.y = 0.08; p.vel.y *= -0.35; }
  }
  g.particles = g.particles.filter((p) => p.life < p.maxLife);
  for (const p of g.popups) { p.life += dt; p.pos.y += dt * 1.1; }
  g.popups = g.popups.filter((p) => p.life < 1.25);
  for (const pk of g.pickups) pk.t += dt;

  if (g.phase !== "playing") return;

  /* ----- classic Halo twin-stick skating -----
     Left stick / WASD: move & strafe relative to aim.
     Right stick / free mouse move / touch drag / arrow keys: look & aim.
     Mouse look needs no button held (pointer lock, hover fallback). */
  const speed = Math.hypot(g.vx, g.vz);
  const lookInput =
    (input.keys.has("arrowleft") ? -1 : 0) +
    (input.keys.has("arrowright") ? 1 : 0);
  if (lookInput !== 0) g.angle += lookInput * 2.3 * dt;
  if (input.keys.has("arrowup")) g.camPitch = clamp(g.camPitch - dt * 2.2, -1.6, 2.6);
  if (input.keys.has("arrowdown")) g.camPitch = clamp(g.camPitch + dt * 2.2, -1.6, 2.6);
  g.crouched = input.keys.has("shift") || input.keys.has("control");
  g.meleeCd = Math.max(0, g.meleeCd - dt);
  if (g.reloadTimer > 0) {
    g.reloadTimer -= dt;
    if (g.reloadTimer <= 0) {
      g.heat = 0;
      g.overheated = false;
    }
  }
  const forwardInput = clamp(
    (input.keys.has("w") ? 1 : 0) - (input.keys.has("s") ? 1 : 0) +
      (input.pushing ? 1 : 0) - input.joyY,
    -1, 1,
  );
  const strafeInput = clamp(
    (input.keys.has("d") ? 1 : 0) - (input.keys.has("a") ? 1 : 0) + input.joyX,
    -1, 1,
  );
  if (Math.abs(forwardInput) > 0.1 && g.hintStep === 0) g.hintStep = 1;

  if (g.grind) {
    const rail = g.grind.rail;
    const len = dist2d(rail.x1, rail.z1, rail.x2, rail.z2);
    const dx = (rail.x2 - rail.x1) / len;
    const dz = (rail.z2 - rail.z1) / len;
    g.grind.speed = Math.max(3.2, g.grind.speed - dt * 0.7);
    g.grind.t += (g.grind.speed * g.grind.dirSign * dt) / len;
    g.pending += dt * 130;
    if (Math.random() < 0.75) {
      burst(g, v3(g.x, g.y + 0.1, g.z), "#e0a83c", 2, 1.4, 0.07, 9);
    }
    if (g.grind.t <= 0 || g.grind.t >= 1) {
      const exitSign = g.grind.dirSign;
      const exitSpeed = g.grind.speed;
      g.grind = null;
      g.grounded = false;
      g.vy = 3.2;
      g.airTime = 0;
      g.vx = dx * exitSign * exitSpeed;
      g.vz = dz * exitSign * exitSpeed;
    } else {
      g.x = lerp(rail.x1, rail.x2, g.grind.t);
      g.z = lerp(rail.z1, rail.z2, g.grind.t);
      g.y = rail.y;
      g.vx = dx * g.grind.dirSign * g.grind.speed;
      g.vz = dz * g.grind.dirSign * g.grind.speed;
      g.angle = angleLerp(g.angle, Math.atan2(g.vx, -g.vz), Math.min(1, dt * 7));
    }
  } else {
    const f = fwdOf(g.angle);
    const r = rightOf(g.angle);
    let wishX = f.x * forwardInput + r.x * strafeInput;
    let wishZ = f.z * forwardInput + r.z * strafeInput;
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 1) { wishX /= wishLen; wishZ /= wishLen; }
    const maxSpeed = g.crouched ? 6.5 : 12.5;
    const wishVx = wishX * maxSpeed;
    const wishVz = wishZ * maxSpeed;
    if (g.grounded) {
      const grip = wishLen > 0.08 ? 3.4 : 1.9; // skate momentum, not instant stops
      const blend = 1 - Math.exp(-grip * dt);
      g.vx = lerp(g.vx, wishVx, blend);
      g.vz = lerp(g.vz, wishVz, blend);
      if (g.crouched) g.crouch = Math.max(g.crouch, 0.75);
    } else {
      const blend = 1 - Math.exp(-0.55 * dt); // gentle air control
      g.vx = lerp(g.vx, wishVx, blend);
      g.vz = lerp(g.vz, wishVz, blend);
    }
    const lateral = g.vx * r.x + g.vz * r.z;
    g.lean = lerp(g.lean, clamp(lateral / 11, -1, 1), Math.min(1, dt * 8));
    g.x += g.vx * dt;
    g.z += g.vz * dt;
    g.x = clamp(g.x, -ARENA + 1.2, ARENA - 1.2);
    g.z = clamp(g.z, -ARENA + 1.2, ARENA - 1.2);
    const fixed = collideSolids(g, g.x, g.z, g.y, 0.45);
    g.x = fixed.x;
    g.z = fixed.z;
  }

  /* ----- vertical physics, ramps, landing ----- */
  if (!g.grind) {
    const wasGrounded = g.grounded;
    const wasRamp = g.onRamp;
    const prevY = g.y;
    if (!g.grounded) {
      g.vy -= 23 * dt;
      g.y += g.vy * dt;
      g.airTime += dt;
      g.pending += dt * 26; // airtime points
    }
    const support = supportAt(g, g.x, g.z, prevY, wasGrounded ? 0.9 : 0.35);
    g.onRamp = onRampAt(g, g.x, g.z);
    if (g.grounded) {
      if (support >= g.y - 0.02) {
        g.y = support; // ride up ramps / steps
      } else if (g.y - support < 0.95 && !wasRamp) {
        g.y = support; // step down
      } else {
        // rolled off an edge or launched off a ramp lip
        g.grounded = false;
        g.airTime = 0;
        g.vy = wasRamp ? clamp(speed * 0.42, 2.5, 6.4) : 0;
        if (wasRamp && speed > 5) {
          popup(g, v3(g.x, g.y + 2.4, g.z), "LAUNCH!", "#8fd0c8");
          ev.sound("ollie");
        }
      }
    } else if (g.vy <= 0 && g.y <= support) {
      // landing
      g.y = support;
      g.grounded = true;
      const fallSpeed = -g.vy;
      g.vy = 0;
      if (g.trick) {
        // landed mid-trick: bail
        g.trick = null;
        g.pending = 0;
        g.comboTricks = 0;
        g.comboLabel = "";
        g.vx *= 0.35;
        g.vz *= 0.35;
        banner(g, "BAILED!", "Land the trick before you touch down", 1.5);
        burst(g, v3(g.x, g.y + 0.3, g.z), "#c9c2a8", 16, 3, 0.14);
        damagePlayer(g, 7, ev);
        ev.sound("bail");
        g.shake = Math.max(g.shake, 0.35);
      } else {
        if (fallSpeed > 9) g.crouch = 1;
        bankCombo(g, ev);
      }
      g.airTime = 0;
    }
    // grind capture
    if (!g.grounded && g.vy < 1.5 && speed > 3) {
      for (const rail of g.rails) {
        const len = dist2d(rail.x1, rail.z1, rail.x2, rail.z2);
        const dx = (rail.x2 - rail.x1) / len;
        const dz = (rail.z2 - rail.z1) / len;
        const t = clamp(((g.x - rail.x1) * dx + (g.z - rail.z1) * dz) / len, 0, 1);
        const px = lerp(rail.x1, rail.x2, t);
        const pz = lerp(rail.z1, rail.z2, t);
        if (dist2d(g.x, g.z, px, pz) < 0.6 && g.y >= rail.y - 0.15 && g.y <= rail.y + 0.75) {
          const dirSign = g.vx * dx + g.vz * dz >= 0 ? 1 : -1;
          g.grind = { rail, t, dirSign, speed: Math.max(4.5, speed) };
          g.y = rail.y;
          g.vy = 0;
          if (g.trick) {
            g.pending += g.trick.points;
            g.comboTricks++;
            g.tricksLanded++;
            g.comboLabel = g.trick.name;
            g.trick = null;
          }
          g.pending += 120;
          g.comboLabel = "50-50 Grind";
          popup(g, v3(g.x, g.y + 2.4, g.z), "GRIND!", "#e0a83c");
          ev.sound("grind");
          break;
        }
      }
    }
  }

  /* ----- trick progression ----- */
  if (g.trick) {
    g.trick.t += dt;
    if (g.trick.t >= g.trick.dur) {
      g.pending += g.trick.points;
      g.comboTricks++;
      g.tricksLanded++;
      g.comboLabel = g.trick.name;
      popup(g, v3(g.x, g.y + 2.7, g.z), g.trick.name, "#8fd0c8");
      g.trick = null;
    }
  }

  /* ----- plasma rifle ----- */
  g.fireCd -= dt;
  g.heat = Math.max(0, g.heat - dt * (g.overheated ? 34 : 30));
  if (g.overheated && g.heat < 28) g.overheated = false;
  if (input.firing && g.fireCd <= 0 && !g.overheated && g.reloadTimer <= 0) {
    firePlasma(g, ev);
    g.fireCd = 0.14;
  }

  /* ----- shield regen ----- */
  if (g.shield < 100 && g.time - g.lastHurt > 4) {
    g.shield = Math.min(100, g.shield + dt * 16);
  }

  /* ----- waves ----- */
  if (g.intermission > 0) {
    g.intermission -= dt;
    if (g.intermission <= 0) startWave(g, g.wave + 1, ev);
  } else {
    if (g.spawnQueue.length > 0) {
      g.spawnTimer -= dt;
      const cap = 5 + g.wave;
      if (g.spawnTimer <= 0 && g.enemies.length < cap) {
        const kind = g.spawnQueue.shift();
        if (kind) spawnEnemy(g, kind, ev);
        g.spawnTimer = Math.max(0.55, 1.5 - g.wave * 0.09);
      }
    } else if (g.enemies.length === 0 && g.wave > 0) {
      const bonus = 200 + g.wave * 100;
      g.score += bonus;
      g.grenades = Math.min(6, g.grenades + 1);
      g.health = Math.min(100, g.health + 18);
      banner(g, `WAVE ${g.wave} CLEAR`, `+${bonus} bonus · +1 grenade · patched up`, 3);
      ev.sound("wave");
      g.intermission = 3.4;
    }
  }

  /* ----- enemies ----- */
  for (const e of [...g.enemies]) {
    e.flash = Math.max(0, e.flash - dt);
    e.shootCd -= dt;
    e.meleeCd -= dt;
    const dx = g.x - e.x;
    const dz = g.z - e.z;
    const d = Math.hypot(dx, dz) || 0.001;
    const ux = dx / d;
    const uz = dz / d;
    e.angle = angleLerp(e.angle, Math.atan2(ux, -uz), Math.min(1, dt * 5));
    let move = 0;
    if (e.kind === "skitter") move = d > 1.35 ? 1 : 0;
    else if (e.kind === "stinger") move = d > 12 ? 1 : d < 8 ? -0.7 : 0;
    else move = d > 2.1 ? 1 : 0;
    // strafe wobble so they don't march in a line
    const wob = Math.sin(g.time * 1.7 + e.id * 2.3) * 0.35;
    const mx = (ux + -uz * wob) * move;
    const mz = (uz + ux * wob) * move;
    e.x += mx * e.speed * dt;
    e.z += mz * e.speed * dt;
    e.walk += dt * (move !== 0 ? e.speed * 1.9 : 2);
    // separation
    for (const o of g.enemies) {
      if (o.id === e.id) continue;
      const sd = dist2d(e.x, e.z, o.x, o.z);
      const min = e.radius + o.radius + 0.25;
      if (sd > 0.01 && sd < min) {
        e.x += ((e.x - o.x) / sd) * (min - sd) * 0.5;
        e.z += ((e.z - o.z) / sd) * (min - sd) * 0.5;
      }
    }
    const fixedE = collideSolids(g, e.x, e.z, e.y, e.radius);
    e.x = clamp(fixedE.x, -ARENA + 1, ARENA - 1);
    e.z = clamp(fixedE.z, -ARENA + 1, ARENA - 1);
    // vertical: ground / ramps, skitters leap at elevated players
    const support = supportAt(g, e.x, e.z, e.y, 0.9);
    if (e.y > support + 0.02 || e.vy !== 0) {
      e.vy -= 23 * dt;
      e.y += e.vy * dt;
      if (e.y <= support) { e.y = support; e.vy = 0; }
    } else {
      e.y = support;
      if (e.kind === "skitter" && g.y - e.y > 1.8 && d < 4.5 && Math.random() < dt * 0.9) {
        e.vy = 8.5;
        e.y += 0.05;
      }
    }
    // attacks
    const heightDiff = Math.abs(g.y - e.y);
    if (e.kind === "skitter") {
      if (d < 1.7 && heightDiff < 1.8 && e.meleeCd <= 0) {
        e.meleeCd = 0.95;
        damagePlayer(g, 9 + g.wave * 0.5, ev);
        burst(g, v3(g.x, g.y + 1.2, g.z), "#d99a2b", 8, 2.4, 0.12, 6);
      }
    } else {
      const range = e.kind === "brute" ? 26 : 24;
      if (d < range && e.shootCd <= 0) {
        e.shootCd = e.kind === "brute" ? 2.3 : 1.7 + Math.random() * 0.5;
        const shots = e.kind === "brute" ? 3 : 1;
        for (let sIdx = 0; sIdx < shots; sIdx++) {
          const spread = (Math.random() - 0.5) * 0.09;
          const lead = clamp(d / 20, 0, 1.1) * 0.55;
          const tx = g.x + g.vx * lead + spread * d;
          const tz = g.z + g.vz * lead + (Math.random() - 0.5) * 1.2;
          const from = v3(e.x, e.y + e.height * 0.72, e.z);
          const vx = tx - from.x;
          const vz = tz - from.z;
          const vd = Math.hypot(vx, vz) || 1;
          const boltSpeed = 19;
          g.projectiles.push({
            pos: from,
            vel: v3(
              (vx / vd) * boltSpeed,
              ((g.y + 1.25 - from.y) / Math.max(3, d)) * boltSpeed,
              (vz / vd) * boltSpeed,
            ),
            friendly: false,
            dmg: e.kind === "brute" ? 8 : 6.5,
            life: 2.4,
            color: "#d98a3c",
          });
        }
        ev.sound("enemyShoot");
      }
      if (e.kind === "brute" && d < 2.5 && heightDiff < 2.2 && e.meleeCd <= 0) {
        e.meleeCd = 1.3;
        damagePlayer(g, 17, ev);
        g.shake = Math.max(g.shake, 0.45);
      }
    }
  }

  /* ----- projectiles ----- */
  for (const p of [...g.projectiles]) {
    p.life -= dt;
    p.pos.x += p.vel.x * dt;
    p.pos.y += p.vel.y * dt;
    p.pos.z += p.vel.z * dt;
    let dead = p.life <= 0;
    if (!dead && p.pos.y < 0.06) {
      burst(g, p.pos, p.color, 5, 1.8, 0.09, 6);
      dead = true;
    }
    if (!dead) {
      for (const s of g.solids) {
        if (
          p.pos.x > s.x1 - 0.12 && p.pos.x < s.x2 + 0.12 &&
          p.pos.z > s.z1 - 0.12 && p.pos.z < s.z2 + 0.12 &&
          p.pos.y > s.base - 0.1 && p.pos.y < s.top + 0.1
        ) {
          if (s.kind === "block" && s.blockType === 4) {
            g.solids = g.solids.filter((x) => x.id !== s.id);
            explode(g, v3((s.x1 + s.x2) / 2, s.base + 0.8, (s.z1 + s.z2) / 2), 4.8, 90, ev);
          } else {
            burst(g, p.pos, p.color, 5, 1.8, 0.09, 6);
          }
          dead = true;
          break;
        }
      }
    }
    if (!dead && p.friendly) {
      for (const e of [...g.enemies]) {
        if (
          dist2d(p.pos.x, p.pos.z, e.x, e.z) < e.radius + 0.35 &&
          p.pos.y > e.y - 0.2 && p.pos.y < e.y + e.height + 0.25
        ) {
          damageEnemy(g, e, p.dmg, ev);
          dead = true;
          break;
        }
      }
    }
    if (!dead && !p.friendly) {
      if (
        dist2d(p.pos.x, p.pos.z, g.x, g.z) < 0.75 &&
        p.pos.y > g.y - 0.2 && p.pos.y < g.y + 2
      ) {
        damagePlayer(g, p.dmg, ev);
        dead = true;
      }
    }
    if (dead) g.projectiles = g.projectiles.filter((x) => x !== p);
  }

  /* ----- grenades ----- */
  for (const gr of [...g.grenadeList]) {
    gr.timer -= dt;
    gr.vel.y -= 20 * dt;
    gr.pos.x += gr.vel.x * dt;
    gr.pos.y += gr.vel.y * dt;
    gr.pos.z += gr.vel.z * dt;
    const support = supportAt(g, gr.pos.x, gr.pos.z, gr.pos.y, 0.4);
    if (gr.pos.y < support + 0.18) {
      gr.pos.y = support + 0.18;
      gr.vel.y *= -0.42;
      gr.vel.x *= 0.72;
      gr.vel.z *= 0.72;
    }
    if (gr.timer <= 0) {
      g.grenadeList = g.grenadeList.filter((x) => x !== gr);
      explode(g, gr.pos, 5.4, 95, ev);
    }
  }

  /* ----- pickups ----- */
  for (const pk of [...g.pickups]) {
    if (dist2d(pk.x, pk.z, g.x, g.z) < 1.35 && Math.abs(pk.y - g.y) < 2.2) {
      g.pickups = g.pickups.filter((x) => x.id !== pk.id);
      ev.sound("pickup");
      if (pk.kind === "diamond") {
        g.score += 150;
        popup(g, v3(g.x, g.y + 2.5, g.z), "Diamond +150", "#8fd0c8");
      } else if (pk.kind === "health") {
        g.health = Math.min(100, g.health + 32);
        popup(g, v3(g.x, g.y + 2.5, g.z), "+32 health", "#a8c686");
      } else if (pk.kind === "shield") {
        g.shield = 100;
        g.lastHurt = -99;
        popup(g, v3(g.x, g.y + 2.5, g.z), "Shield restored", "#8fd0c8");
      } else if (pk.kind === "blocks") {
        for (let i = 0; i < 4; i++) g.inventory[i] = (g.inventory[i] ?? 0) + 2;
        g.inventory[4] = (g.inventory[4] ?? 0) + 1;
        popup(g, v3(g.x, g.y + 2.5, g.z), "+blocks for the hotbar", "#e8e3d3");
      } else {
        g.grenades = Math.min(6, g.grenades + 2);
        popup(g, v3(g.x, g.y + 2.5, g.z), "+2 grenades", "#e8e3d3");
      }
      burst(g, v3(g.x, g.y + 1.2, g.z), "#e0a83c", 12, 2.6, 0.12, 4);
    }
  }

  // camera yaw eases behind the skater
  g.camYaw = angleLerp(g.camYaw, g.angle, Math.min(1, dt * 5.5));
}

/* ---------------- voxel renderer ---------------- */

type Face = {
  pts: Vec[];
  color: string;
  depth: number;
  screen: Array<{ x: number; y: number }>;
  detail?: string;
  glow?: boolean;
  noStroke?: boolean;
  alpha?: number;
};
type Sprite = {
  pos: Vec; size: number; color: string; glow: boolean; square: boolean; alpha: number;
};

const rgbCache = new Map<string, [number, number, number]>();
function hexRgb(hex: string): [number, number, number] {
  const cached = rgbCache.get(hex);
  if (cached) return cached;
  const n = parseInt(hex.slice(1), 16);
  const rgb: [number, number, number] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  rgbCache.set(hex, rgb);
  return rgb;
}
function fogged(hex: string, depth: number): string {
  if (!hex.startsWith("#")) return hex;
  const t = clamp((depth - 26) / 85, 0, 0.5);
  if (t <= 0) return hex;
  const [r, gg, b] = hexRgb(hex);
  const fr = 188, fg = 201, fb = 184;
  return `rgb(${Math.round(lerp(r, fr, t))},${Math.round(lerp(gg, fg, t))},${Math.round(lerp(b, fb, t))})`;
}
function shade(hex: string, f: number): string {
  if (!hex.startsWith("#")) return hex;
  const [r, gg, b] = hexRgb(hex);
  return `rgb(${clamp(Math.round(r * f), 0, 255)},${clamp(Math.round(gg * f), 0, 255)},${clamp(Math.round(b * f), 0, 255)})`;
}

function renderGame(
  ctx: CanvasRenderingContext2D, w: number, h: number, g: Game,
) {
  const portrait = h > w;
  // camera
  let camPos: Vec;
  let lookAt: Vec;
  if (g.phase === "ready" || g.phase === "over") {
    const sway = Math.sin(g.time * 0.3) * 2.2;
    camPos = v3(g.x + 5.6 + sway, g.y + 4.4, g.z + 10.5);
    lookAt = v3(g.x - 0.6, g.y + 1.25, g.z - 2);
  } else {
    const f = fwdOf(g.camYaw);
    const dist = portrait ? 12.5 : 10.5;
    camPos = v3(
      clamp(g.x - f.x * dist, -ARENA - 6, ARENA + 6),
      g.y + 5.4 + g.camPitch,
      clamp(g.z - f.z * dist, -ARENA - 6, ARENA + 6),
    );
    lookAt = v3(g.x + f.x * 5.5, g.y + 1.1, g.z + f.z * 5.5);
  }
  if (g.shake > 0.01) {
    camPos.x += (Math.random() - 0.5) * g.shake * 0.7;
    camPos.y += (Math.random() - 0.5) * g.shake * 0.5;
  }
  // camera basis
  const zb = norm3(v3(camPos.x - lookAt.x, camPos.y - lookAt.y, camPos.z - lookAt.z));
  const xb = norm3(cross3(v3(0, 1, 0), zb));
  const yb = cross3(zb, xb);
  const focal = Math.max(h, w * 0.62) * 0.92;
  const cx = w / 2;
  const cy = h * 0.52;

  const project = (p: Vec): { x: number; y: number; depth: number } => {
    const dx = p.x - camPos.x;
    const dy = p.y - camPos.y;
    const dz = p.z - camPos.z;
    const vx = dx * xb.x + dy * xb.y + dz * xb.z;
    const vy = dx * yb.x + dy * yb.y + dz * yb.z;
    const vz = dx * zb.x + dy * zb.y + dz * zb.z;
    const depth = -vz;
    return { x: cx + (vx / Math.max(0.1, depth)) * focal, y: cy - (vy / Math.max(0.1, depth)) * focal, depth };
  };

  /* sky, ring, sun, clouds, mountains */
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#93aeb4");
  sky.addColorStop(0.42, "#bcc9b8");
  sky.addColorStop(0.62, "#ddd6ba");
  sky.addColorStop(1, "#8a9a72");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  const yawForSky = g.phase === "playing" || g.phase === "paused" ? g.camYaw : Math.sin(g.time * 0.3) * 0.25;
  const parallax = -Math.sin(yawForSky) * w * 0.22;
  // the great ring arcing overhead
  ctx.save();
  const ringR = portrait ? w * 0.94 : w * 0.56;
  const ringCy = portrait ? h * 0.6 : h * 0.86;
  ctx.strokeStyle = "rgba(88,102,92,0.8)";
  ctx.lineWidth = Math.max(14, w * 0.04);
  ctx.beginPath();
  ctx.arc(cx + parallax, ringCy, ringR, Math.PI * 1.14, Math.PI * 1.86);
  ctx.stroke();
  ctx.strokeStyle = "rgba(63,167,160,0.45)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx + parallax, ringCy, ringR - Math.max(9, w * 0.024), Math.PI * 1.14, Math.PI * 1.86);
  ctx.stroke();
  ctx.strokeStyle = "rgba(40,48,42,0.35)";
  ctx.lineWidth = 2;
  for (let i = 0; i <= 14; i++) {
    const a = Math.PI * (1.14 + (i / 14) * 0.72);
    const r1 = ringR - Math.max(8, w * 0.022);
    const r2 = ringR + Math.max(8, w * 0.022);
    ctx.beginPath();
    ctx.moveTo(cx + parallax + Math.cos(a) * r1, ringCy + Math.sin(a) * r1);
    ctx.lineTo(cx + parallax + Math.cos(a) * r2, ringCy + Math.sin(a) * r2);
    ctx.stroke();
  }
  ctx.restore();
  // square sun
  const sunX = cx + w * 0.34 + parallax * 0.5;
  const sunY = h * 0.13;
  const sunS = Math.min(w, h) * 0.09;
  ctx.fillStyle = "rgba(232,211,160,0.16)";
  ctx.fillRect(sunX - sunS, sunY - sunS, sunS * 2, sunS * 2);
  ctx.fillStyle = "#ecd9a8";
  ctx.fillRect(sunX - sunS / 2, sunY - sunS / 2, sunS, sunS);
  // blocky clouds
  ctx.fillStyle = "rgba(240,238,226,0.5)";
  for (let i = 0; i < 7; i++) {
    const speed = 4 + i * 1.3;
    const cloudX = (((i * 173 + g.time * speed + parallax * (0.4 + i * 0.08)) % (w + 260)) + w + 260) % (w + 260) - 130;
    const cloudY = h * (0.06 + (i % 4) * 0.055);
    const s = 16 + (i % 3) * 9;
    ctx.fillRect(cloudX, cloudY, s * 3.4, s * 0.72);
    ctx.fillRect(cloudX + s * 0.7, cloudY - s * 0.5, s * 1.8, s * 0.55);
  }
  // distant voxel mountains
  ctx.fillStyle = "rgba(96,116,92,0.55)";
  const horizon = h * 0.5;
  ctx.beginPath();
  ctx.moveTo(0, horizon + 6);
  const peaks = [0.02, 0.14, 0.24, 0.38, 0.5, 0.63, 0.74, 0.87, 1.0];
  const heights = [0.1, 0.2, 0.12, 0.24, 0.15, 0.22, 0.11, 0.18, 0.09];
  for (let i = 0; i < peaks.length; i++) {
    const px = ((peaks[i] ?? 0) * w + parallax * 0.35 + w) % (w + 80) - 40;
    ctx.lineTo(px, horizon - (heights[i] ?? 0.1) * h);
    ctx.lineTo(px + w * 0.055, horizon + 6);
  }
  ctx.lineTo(w, horizon + 6);
  ctx.closePath();
  ctx.fill();

  /* collect faces */
  const faces: Face[] = [];
  const sprites: Sprite[] = [];

  const addFace = (
    pts: Vec[], color: string,
    opts: { normal?: Vec; detail?: string; glow?: boolean; noStroke?: boolean; alpha?: number } = {},
  ) => {
    const centroid = pts.reduce(
      (acc, p) => v3(acc.x + p.x / pts.length, acc.y + p.y / pts.length, acc.z + p.z / pts.length),
      v3(0, 0, 0),
    );
    if (opts.normal) {
      const toCam = v3(camPos.x - centroid.x, camPos.y - centroid.y, camPos.z - centroid.z);
      if (opts.normal.x * toCam.x + opts.normal.y * toCam.y + opts.normal.z * toCam.z <= 0) return;
    }
    const screen: Array<{ x: number; y: number }> = [];
    let depthSum = 0;
    for (const p of pts) {
      const s = project(p);
      if (s.depth < 0.55) return;
      screen.push({ x: s.x, y: s.y });
      depthSum += s.depth;
    }
    const depth = depthSum / pts.length;
    if (depth > 130) return;
    // quick off-screen reject
    const xs = screen.map((s) => s.x);
    const ys = screen.map((s) => s.y);
    if (Math.max(...xs) < -60 || Math.min(...xs) > w + 60) return;
    if (Math.max(...ys) < -60 || Math.min(...ys) > h + 60) return;
    faces.push({
      pts, color: opts.glow ? color : fogged(color, depth),
      depth, screen, detail: opts.detail, glow: opts.glow, noStroke: opts.noStroke, alpha: opts.alpha,
    });
  };

  type Basis = { r: Vec; u: Vec; f: Vec };
  const basisOf = (angle: number): Basis => {
    const r = rightOf(angle);
    const f = fwdOf(angle);
    return { r: v3(r.x, 0, r.z), u: v3(0, 1, 0), f: v3(f.x, 0, f.z) };
  };
  const rotateBasis = (b: Basis, axis: Vec, ang: number): Basis => ({
    r: rotAround(b.r, axis, ang),
    u: rotAround(b.u, axis, ang),
    f: rotAround(b.f, axis, ang),
  });

  const addBox = (
    center: Vec, sx: number, sy: number, sz: number,
    matName: string, angle = 0,
    opts: { detail?: string; glow?: boolean; basis?: Basis; tint?: number; alpha?: number } = {},
  ) => {
    const mat = MATS[matName] ?? MATS.stone;
    if (!mat) return;
    const b = opts.basis ?? basisOf(angle);
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const corner = (sr: number, su: number, sf: number): Vec => v3(
      center.x + b.r.x * sr * hx + b.u.x * su * hy + b.f.x * sf * hz,
      center.y + b.r.y * sr * hx + b.u.y * su * hy + b.f.y * sf * hz,
      center.z + b.r.z * sr * hx + b.u.z * su * hy + b.f.z * sf * hz,
    );
    const c = [
      corner(-1, -1, -1), corner(1, -1, -1), corner(1, -1, 1), corner(-1, -1, 1),
      corner(-1, 1, -1), corner(1, 1, -1), corner(1, 1, 1), corner(-1, 1, 1),
    ];
    const pick = (idx: number[]): Vec[] => idx.map((i) => c[i] ?? center);
    const tint = opts.tint ?? 1;
    const col = (hex: string) => (tint === 1 ? hex : shade(hex, tint));
    addFace(pick([4, 5, 6, 7]), col(mat.top), { normal: b.u, detail: opts.detail, glow: opts.glow, alpha: opts.alpha });
    addFace(pick([3, 2, 6, 7]), col(mat.front), { normal: b.f, detail: opts.detail, glow: opts.glow, alpha: opts.alpha });
    addFace(pick([1, 0, 4, 5]), col(mat.side), { normal: v3(-b.f.x, -b.f.y, -b.f.z), detail: opts.detail, glow: opts.glow, alpha: opts.alpha });
    addFace(pick([2, 1, 5, 6]), col(mat.side), { normal: b.r, detail: opts.detail, glow: opts.glow, alpha: opts.alpha });
    addFace(pick([0, 3, 7, 4]), col(mat.front), { normal: v3(-b.r.x, -b.r.y, -b.r.z), detail: opts.detail, glow: opts.glow, alpha: opts.alpha });
  };

  const local = (origin: Vec, angle: number, lx: number, ly: number, lz: number): Vec => {
    const r = rightOf(angle);
    const f = fwdOf(angle);
    return v3(origin.x + r.x * lx + f.x * lz, origin.y + ly, origin.z + r.z * lx + f.z * lz);
  };

  /* ground tiles */
  const tile = 2;
  for (let gx = -ARENA; gx < ARENA; gx += tile) {
    for (let gz = -ARENA; gz < ARENA; gz += tile) {
      const ccx = gx + tile / 2;
      const ccz = gz + tile / 2;
      if (dist2d(ccx, ccz, g.x, g.z) > 52) continue;
      const checker = ((gx / tile + gz / tile) % 2 + 2) % 2 === 0;
      const dc = Math.hypot(ccx, ccz);
      let color: string;
      if (dc < 7.5) color = checker ? "#7d8074" : "#72756a"; // stone plaza
      else if (Math.abs(ccx) < 3.2 || Math.abs(ccz) < 3.2) color = checker ? "#7d5c3e" : "#73553a"; // dirt paths
      else color = checker ? "#6d8f4e" : "#648548";
      addFace(
        [v3(gx, 0, gz), v3(gx + tile, 0, gz), v3(gx + tile, 0, gz + tile), v3(gx, 0, gz + tile)],
        color, { noStroke: true },
      );
    }
  }
  // dirt skirt beyond the walls
  addFace(
    [v3(-70, -0.4, -70), v3(70, -0.4, -70), v3(70, -0.4, 70), v3(-70, -0.4, 70)],
    "#7a8a62", { noStroke: true },
  );

  /* perimeter wall */
  for (let i = -ARENA; i < ARENA; i += 4) {
    const spots: Array<[number, number]> = [
      [i + 2, -ARENA - 1], [i + 2, ARENA + 1], [-ARENA - 1, i + 2], [ARENA + 1, i + 2],
    ];
    for (const [wx, wz] of spots) {
      if (dist2d(wx, wz, camPos.x, camPos.z) < 3.2) continue; // don't block the camera
      addBox(v3(wx, 1.1, wz), 4, 2.2, 2, "stone", Math.abs(wz) > ARENA ? 0 : Math.PI / 2);
      addBox(v3(wx, 2.35, wz), 4, 0.3, 2.2, "darkMetal", Math.abs(wz) > ARENA ? 0 : Math.PI / 2);
    }
  }
  // gate pylons with teal lights
  for (const [gx2, gz2] of [[0, -ARENA - 1], [0, ARENA + 1], [-ARENA - 1, 0], [ARENA + 1, 0]] as const) {
    addBox(v3(gx2, 3, gz2), 2.2, 6, 2.2, "darkMetal");
    addBox(v3(gx2, 5.2, gz2), 2.4, 0.35, 2.4, "teal", 0, { glow: true });
  }

  /* ramps */
  for (const r of g.ramps) {
    const corners: Record<string, { low: [Vec, Vec]; high: [Vec, Vec] }> = {
      n: { low: [v3(r.x1, 0, r.z2), v3(r.x2, 0, r.z2)], high: [v3(r.x1, 0, r.z1), v3(r.x2, 0, r.z1)] },
      s: { low: [v3(r.x2, 0, r.z1), v3(r.x1, 0, r.z1)], high: [v3(r.x2, 0, r.z2), v3(r.x1, 0, r.z2)] },
      e: { low: [v3(r.x1, 0, r.z2), v3(r.x1, 0, r.z1)], high: [v3(r.x2, 0, r.z2), v3(r.x2, 0, r.z1)] },
      w: { low: [v3(r.x2, 0, r.z1), v3(r.x2, 0, r.z2)], high: [v3(r.x1, 0, r.z1), v3(r.x1, 0, r.z2)] },
    };
    const cc = corners[r.dir];
    if (!cc) continue;
    const [l0, l1] = cc.low;
    const [h0, h1] = cc.high;
    const t0 = v3(h0.x, r.h, h0.z);
    const t1 = v3(h1.x, r.h, h1.z);
    addFace([l0, l1, t1, t0], "#96754c", { detail: "planks" }); // slope
    addFace([h0, h1, t1, t0], "#71746a", {}); // back
    addFace([l0, h0, t0], "#66695f", {}); // sides
    addFace([h1, l1, t1], "#66695f", {});
    // glowing lip strip
    const lipMid = v3((t0.x + t1.x) / 2, r.h + 0.06, (t0.z + t1.z) / 2);
    const lipAngle = r.dir === "n" || r.dir === "s" ? 0 : Math.PI / 2;
    addBox(lipMid, Math.abs(t1.x - t0.x) + Math.abs(t1.z - t0.z), 0.12, 0.3, "teal", lipAngle, { glow: true });
  }

  /* rails */
  for (const rail of g.rails) {
    const len = dist2d(rail.x1, rail.z1, rail.x2, rail.z2);
    const ang = Math.atan2(rail.x2 - rail.x1, -(rail.z2 - rail.z1));
    addBox(v3((rail.x1 + rail.x2) / 2, rail.y, (rail.z1 + rail.z2) / 2), 0.22, 0.16, len, "metal", ang);
    for (let t = 0.06; t < 1; t += 0.22) {
      addBox(v3(lerp(rail.x1, rail.x2, t), rail.y / 2, lerp(rail.z1, rail.z2, t)), 0.16, rail.y, 0.16, "darkMetal");
    }
  }

  /* solids */
  for (const s of g.solids) {
    const cxm = (s.x1 + s.x2) / 2;
    const czm = (s.z1 + s.z2) / 2;
    const sw = s.x2 - s.x1;
    const sd = s.z2 - s.z1;
    const sh = s.top - s.base;
    if (s.kind === "tree") {
      addBox(v3(cxm, 1.3, czm), 0.72, 2.6, 0.72, "trunk");
      addBox(v3(cxm, 3.55, czm), 2.7, 2.1, 2.7, "leaves");
      addBox(v3(cxm + 0.3, 4.85, czm - 0.2), 1.8, 1.1, 1.8, "leaves", 0.4);
    } else if (s.kind === "tower") {
      addBox(v3(cxm, s.top / 2, czm), sw, sh, sd, "metal");
      addBox(v3(cxm, s.top - 1.1, czm), sw + 0.24, 0.5, sd + 0.24, "teal", 0, { glow: true });
      addBox(v3(cxm, s.top + 0.35, czm), sw * 0.55, 0.7, sd * 0.55, "darkMetal");
      addBox(v3(cxm, s.top + 1.5, czm), 0.22, 1.8, 0.22, "darkMetal");
      sprites.push({ pos: v3(cxm, s.top + 2.5, czm), size: 0.34, color: "#d99a2b", glow: true, square: false, alpha: 0.65 + 0.35 * Math.sin(g.time * 3 + cxm) });
    } else if (s.kind === "pillar") {
      addBox(v3(cxm, s.top / 2, czm), sw, sh, sd, "darkMetal");
      addBox(v3(cxm, s.top - 0.7, czm), sw + 0.22, 0.4, sd + 0.22, "teal", 0, { glow: true });
      addBox(v3(cxm, 0.35, czm), sw + 0.5, 0.7, sd + 0.5, "metal");
    } else if (s.kind === "crate") {
      addBox(v3(cxm, s.base + sh / 2, czm), sw, sh, sd, "wood", 0, { detail: "crate" });
    } else if (s.kind === "ore") {
      addBox(v3(cxm, s.base + sh / 2, czm), sw, sh, sd, "stone", 0, { detail: "ore" });
      addBox(v3(cxm, s.top + 0.22, czm), 0.42, 0.44, 0.42, "diamond", g.time * 1.4, { glow: true });
    } else if (s.kind === "block" && s.blockType === 0) {
      addBox(v3(cxm, s.base + (sh - 0.32) / 2, czm), sw, sh - 0.32, sd, "dirt");
      addBox(v3(cxm, s.top - 0.16, czm), sw + 0.04, 0.32, sd + 0.04, "grass");
    } else if (s.kind === "block") {
      const detail = s.blockType === 4 ? "blast" : s.blockType === 3 ? "planks" : s.blockType === 2 ? "stone" : undefined;
      addBox(v3(cxm, s.base + sh / 2, czm), sw, sh, sd, s.mat, 0, { detail });
    } else {
      addBox(v3(cxm, s.base + sh / 2, czm), sw, sh, sd, s.mat, 0, {
        detail: s.mat === "wood" ? "planks" : "stone",
      });
    }
  }

  /* pickups */
  for (const pk of g.pickups) {
    const bob = 0.85 + Math.sin(pk.t * 3.2) * 0.16;
    const base = v3(pk.x, pk.y + bob, pk.z);
    // shadow
    addFace(
      [v3(pk.x - 0.4, pk.y + 0.03, pk.z - 0.4), v3(pk.x + 0.4, pk.y + 0.03, pk.z - 0.4),
       v3(pk.x + 0.4, pk.y + 0.03, pk.z + 0.4), v3(pk.x - 0.4, pk.y + 0.03, pk.z + 0.4)],
      "rgba(20,26,18,0.28)", { noStroke: true },
    );
    if (pk.kind === "diamond") {
      const a = pk.t * 2.4;
      const eq: Vec[] = [];
      for (let i = 0; i < 4; i++) {
        const ang = a + (i * Math.PI) / 2;
        eq.push(v3(base.x + Math.sin(ang) * 0.34, base.y, base.z - Math.cos(ang) * 0.34));
      }
      const topP = v3(base.x, base.y + 0.55, base.z);
      const botP = v3(base.x, base.y - 0.55, base.z);
      for (let i = 0; i < 4; i++) {
        const e0 = eq[i];
        const e1 = eq[(i + 1) % 4];
        if (e0 && e1) {
          addFace([e0, e1, topP], i % 2 ? "#8fd0c8" : "#7fc4bd", { glow: true });
          addFace([e1, e0, botP], i % 2 ? "#6fb3ab" : "#7fc4bd", { glow: true });
        }
      }
    } else if (pk.kind === "health") {
      addBox(base, 0.72, 0.72, 0.72, "cream", pk.t * 1.6);
      addBox(v3(base.x, base.y, base.z), 0.78, 0.24, 0.78, "red", pk.t * 1.6);
      addBox(v3(base.x, base.y, base.z), 0.24, 0.78, 0.78, "red", pk.t * 1.6);
    } else if (pk.kind === "shield") {
      addBox(base, 0.62, 0.8, 0.62, "teal", pk.t * 1.8, { glow: true });
    } else if (pk.kind === "blocks") {
      addBox(base, 0.74, 0.74, 0.74, "grass", pk.t * 1.5);
    } else {
      addBox(base, 0.5, 0.66, 0.5, "darkMetal", pk.t * 1.7);
      addBox(v3(base.x, base.y + 0.42, base.z), 0.24, 0.2, 0.24, "gold", pk.t * 1.7);
    }
  }

  /* enemies */
  for (const e of g.enemies) {
    drawEnemy(g, e, addBox, local, addFace);
  }

  /* player */
  drawPlayer(g, addBox, local, addFace, basisOf, rotateBasis);

  /* grenades + projectiles as glowing sprites */
  for (const gr of g.grenadeList) {
    sprites.push({ pos: gr.pos, size: 0.34, color: "#39413c", glow: false, square: true, alpha: 1 });
    sprites.push({ pos: gr.pos, size: 0.16, color: "#d99a2b", glow: true, square: false, alpha: 0.6 + 0.4 * Math.sin(g.time * 26) });
  }
  for (const p of g.projectiles) {
    sprites.push({ pos: p.pos, size: 0.3, color: p.color, glow: true, square: false, alpha: 1 });
    sprites.push({
      pos: v3(p.pos.x - p.vel.x * 0.028, p.pos.y - p.vel.y * 0.028, p.pos.z - p.vel.z * 0.028),
      size: 0.2, color: p.color, glow: true, square: false, alpha: 0.55,
    });
  }
  for (const p of g.particles) {
    sprites.push({
      pos: p.pos, size: p.size, color: p.color, glow: false, square: true,
      alpha: clamp(1 - p.life / p.maxLife, 0, 1),
    });
  }

  /* draw faces far-to-near */
  faces.sort((a, b) => b.depth - a.depth);
  for (const face of faces) {
    ctx.beginPath();
    face.screen.forEach((s, i) => {
      if (i === 0) ctx.moveTo(s.x, s.y);
      else ctx.lineTo(s.x, s.y);
    });
    ctx.closePath();
    ctx.fillStyle = face.color;
    if (face.alpha !== undefined) ctx.globalAlpha = face.alpha;
    ctx.fill();
    if (face.alpha !== undefined) ctx.globalAlpha = 1;
    if (!face.noStroke) {
      ctx.strokeStyle = "rgba(24,30,22,0.22)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    if (face.detail && face.screen.length === 4) {
      drawFaceDetail(ctx, face);
    }
  }

  /* sprites far-to-near */
  const projectedSprites = sprites
    .map((s) => ({ s, p: project(s.pos) }))
    .filter((x) => x.p.depth > 0.55)
    .sort((a, b) => b.p.depth - a.p.depth);
  for (const { s, p } of projectedSprites) {
    const sizePx = Math.max(1.5, (s.size / p.depth) * focal);
    ctx.save();
    ctx.globalAlpha = clamp(s.alpha, 0, 1);
    if (s.glow) {
      ctx.shadowColor = s.color;
      ctx.shadowBlur = sizePx * 1.6;
    }
    ctx.fillStyle = s.color;
    if (s.square) {
      ctx.fillRect(p.x - sizePx / 2, p.y - sizePx / 2, sizePx, sizePx);
    } else {
      ctx.beginPath();
      ctx.arc(p.x, p.y, sizePx / 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /* enemy health pips */
  for (const e of g.enemies) {
    if (e.hp >= e.maxHp && e.shield <= 0) continue;
    const p = project(v3(e.x, e.y + e.height + 0.45, e.z));
    if (p.depth < 0.6 || p.depth > 42) continue;
    const bw = clamp((1.5 / p.depth) * focal, 18, 64);
    const frac = clamp(e.hp / e.maxHp, 0, 1);
    ctx.fillStyle = "rgba(20,26,18,0.65)";
    ctx.fillRect(p.x - bw / 2, p.y, bw, 5);
    ctx.fillStyle = e.shield > 0 ? "#3fa7a0" : "#a8c686";
    ctx.fillRect(p.x - bw / 2, p.y, bw * (e.shield > 0 ? clamp(e.shield / 100, 0, 1) : frac), 5);
  }

  /* aim reticle */
  if (g.phase === "playing") {
    const f = fwdOf(g.angle);
    const aim = project(v3(g.x + f.x * 17, g.y + 1.45, g.z + f.z * 17));
    if (aim.depth > 0.6) {
      ctx.save();
      ctx.strokeStyle = g.overheated ? "rgba(217,154,43,0.95)" : "rgba(143,208,200,0.95)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(aim.x, aim.y, 11, 0, Math.PI * 2);
      ctx.stroke();
      for (const [dx, dy] of [[0, -17], [0, 17], [-17, 0], [17, 0]] as const) {
        ctx.beginPath();
        ctx.moveTo(aim.x + dx * 0.62, aim.y + dy * 0.62);
        ctx.lineTo(aim.x + dx, aim.y + dy);
        ctx.stroke();
      }
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fillRect(aim.x - 1.5, aim.y - 1.5, 3, 3);
      ctx.restore();
    }
  }

  /* floating popups */
  ctx.save();
  ctx.textAlign = "center";
  for (const pop of g.popups) {
    const p = project(pop.pos);
    if (p.depth < 0.6) continue;
    const alpha = clamp(1.25 - pop.life, 0, 1);
    const size = clamp((0.62 / p.depth) * focal, 13, 30);
    ctx.font = `700 ${size}px ui-monospace, Menlo, monospace`;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = "rgba(20,26,18,0.75)";
    ctx.fillText(pop.text, p.x + 1.5, p.y + 1.5);
    ctx.fillStyle = pop.color;
    ctx.fillText(pop.text, p.x, p.y);
  }
  ctx.restore();

  /* banner */
  if (g.banner.text && g.time < g.banner.until && g.phase === "playing") {
    const remain = g.banner.until - g.time;
    const alpha = clamp(Math.min(remain, 0.4) / 0.4, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textAlign = "center";
    const titleSize = clamp(w * 0.085, 30, 58);
    ctx.font = `${titleSize}px Impact, Haettenschweiler, 'Arial Narrow Bold', sans-serif`;
    ctx.fillStyle = "rgba(20,26,18,0.8)";
    ctx.fillText(g.banner.text, cx + 3, h * 0.24 + 3);
    ctx.fillStyle = "#e8e3d3";
    ctx.fillText(g.banner.text, cx, h * 0.24);
    if (g.banner.sub) {
      ctx.font = `600 ${clamp(w * 0.034, 13, 19)}px ui-monospace, Menlo, monospace`;
      ctx.fillStyle = "#cfe0d8";
      ctx.fillText(g.banner.sub, cx, h * 0.24 + titleSize * 0.62);
    }
    ctx.restore();
  }

  /* damage vignette */
  const lowHealth = g.phase === "playing" && g.health < 32;
  const vignette = Math.max(g.hurtFlash * 0.5, lowHealth ? 0.22 + 0.12 * Math.sin(g.time * 5) : 0);
  if (vignette > 0.02) {
    const grad = ctx.createRadialGradient(cx, cy, Math.min(w, h) * 0.36, cx, cy, Math.max(w, h) * 0.72);
    grad.addColorStop(0, "rgba(140,50,32,0)");
    grad.addColorStop(1, `rgba(140,50,32,${clamp(vignette, 0, 0.62)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }
}

function norm3(v: Vec): Vec {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return v3(v.x / len, v.y / len, v.z / len);
}
function cross3(a: Vec, b: Vec): Vec {
  return v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
}
function rotAround(v: Vec, axis: Vec, ang: number): Vec {
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  const dot = v.x * axis.x + v.y * axis.y + v.z * axis.z;
  const cr = cross3(axis, v);
  return v3(
    v.x * cos + cr.x * sin + axis.x * dot * (1 - cos),
    v.y * cos + cr.y * sin + axis.y * dot * (1 - cos),
    v.z * cos + cr.z * sin + axis.z * dot * (1 - cos),
  );
}

function drawFaceDetail(ctx: CanvasRenderingContext2D, face: Face) {
  const s = face.screen;
  const a = s[0], b = s[1], c = s[2], d = s[3];
  if (!a || !b || !c || !d) return;
  const bilinear = (u: number, v: number) => ({
    x: lerp(lerp(a.x, b.x, u), lerp(d.x, c.x, u), v),
    y: lerp(lerp(a.y, b.y, u), lerp(d.y, c.y, u), v),
  });
  ctx.save();
  if (face.detail === "crate") {
    ctx.strokeStyle = "rgba(70,50,28,0.55)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y); ctx.lineTo(c.x, c.y);
    ctx.moveTo(b.x, b.y); ctx.lineTo(d.x, d.y);
    ctx.stroke();
  } else if (face.detail === "planks") {
    ctx.strokeStyle = "rgba(70,50,28,0.4)";
    ctx.lineWidth = 1.5;
    for (const v of [0.33, 0.66]) {
      const p0 = bilinear(0, v);
      const p1 = bilinear(1, v);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
  } else if (face.detail === "blast") {
    const p00 = bilinear(0.08, 0.36), p10 = bilinear(0.92, 0.36);
    const p11 = bilinear(0.92, 0.64), p01 = bilinear(0.08, 0.64);
    ctx.fillStyle = "rgba(232,227,211,0.92)";
    ctx.beginPath();
    ctx.moveTo(p00.x, p00.y); ctx.lineTo(p10.x, p10.y);
    ctx.lineTo(p11.x, p11.y); ctx.lineTo(p01.x, p01.y);
    ctx.closePath();
    ctx.fill();
    const mid = bilinear(0.5, 0.5);
    ctx.fillStyle = "#96402f";
    ctx.beginPath();
    ctx.arc(mid.x, mid.y, Math.max(2, Math.abs(p10.x - p00.x) * 0.07), 0, Math.PI * 2);
    ctx.fill();
  } else if (face.detail === "ore") {
    ctx.fillStyle = "rgba(127,196,189,0.95)";
    for (const [u, v] of [[0.28, 0.3], [0.68, 0.52], [0.4, 0.74]] as const) {
      const p = bilinear(u, v);
      const r = Math.max(1.6, Math.abs(b.x - a.x) * 0.055);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - r);
      ctx.lineTo(p.x + r, p.y);
      ctx.lineTo(p.x, p.y + r);
      ctx.lineTo(p.x - r, p.y);
      ctx.closePath();
      ctx.fill();
    }
  } else if (face.detail === "stone") {
    ctx.strokeStyle = "rgba(40,44,38,0.35)";
    ctx.lineWidth = 1.2;
    const p0 = bilinear(0.15, 0.2);
    const p1 = bilinear(0.45, 0.48);
    const p2 = bilinear(0.38, 0.82);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  }
  ctx.restore();
}

type AddBoxFn = (
  center: Vec, sx: number, sy: number, sz: number, matName: string, angle?: number,
  opts?: { detail?: string; glow?: boolean; basis?: { r: Vec; u: Vec; f: Vec }; tint?: number; alpha?: number },
) => void;
type LocalFn = (origin: Vec, angle: number, lx: number, ly: number, lz: number) => Vec;
type AddFaceFn = (
  pts: Vec[], color: string,
  opts?: { normal?: Vec; detail?: string; glow?: boolean; noStroke?: boolean },
) => void;

function shadowQuad(
  g: Game, x: number, y: number, z: number, size: number, addFace: AddFaceFn,
) {
  const groundY = supportAt(g, x, z, y + 0.1, 3.5);
  const sy = Math.min(y, groundY) + 0.03;
  addFace(
    [v3(x - size, sy, z - size), v3(x + size, sy, z - size),
     v3(x + size, sy, z + size), v3(x - size, sy, z + size)],
    "rgba(20,26,18,0.3)", { noStroke: true },
  );
}

function drawEnemy(
  g: Game, e: Enemy, addBox: AddBoxFn, local: LocalFn, addFace: AddFaceFn,
) {
  const origin = v3(e.x, e.y, e.z);
  const tint = e.flash > 0 ? 1.75 : 1;
  shadowQuad(g, e.x, e.y, e.z, e.radius + 0.25, addFace);
  const swing = Math.sin(e.walk) * 0.34;
  if (e.kind === "skitter") {
    // hunched little scavenger with a glowing eye cluster
    addBox(local(origin, e.angle, -0.22, 0.32, swing * 0.6), 0.26, 0.64, 0.3, "rust", e.angle, { tint });
    addBox(local(origin, e.angle, 0.22, 0.32, -swing * 0.6), 0.26, 0.64, 0.3, "rust", e.angle, { tint });
    addBox(local(origin, e.angle, 0, 0.82, 0.05), 0.78, 0.62, 0.6, "rust", e.angle, { tint });
    addBox(local(origin, e.angle, 0, 1.18, 0.22), 0.52, 0.44, 0.52, "skin", e.angle, { tint });
    addBox(local(origin, e.angle, 0, 1.22, 0.5), 0.4, 0.14, 0.06, "visor", e.angle, { glow: true });
    addBox(local(origin, e.angle, -0.52, 0.78, 0.3), 0.2, 0.2, 0.72, "rust", e.angle, { tint });
    addBox(local(origin, e.angle, 0.52, 0.78, 0.3), 0.2, 0.2, 0.72, "rust", e.angle, { tint });
    addBox(local(origin, e.angle, 0, 0.95, -0.42), 0.5, 0.5, 0.3, "darkMetal", e.angle, { tint });
  } else if (e.kind === "stinger") {
    addBox(local(origin, e.angle, -0.24, 0.45, swing * 0.7), 0.3, 0.9, 0.34, "stinger", e.angle, { tint });
    addBox(local(origin, e.angle, 0.24, 0.45, -swing * 0.7), 0.3, 0.9, 0.34, "stinger", e.angle, { tint });
    addBox(local(origin, e.angle, 0, 1.22, 0), 0.84, 0.78, 0.56, "stinger", e.angle, { tint });
    addBox(local(origin, e.angle, 0, 1.78, 0.08), 0.5, 0.5, 0.62, "skin", e.angle, { tint });
    addBox(local(origin, e.angle, 0, 1.84, 0.42), 0.36, 0.12, 0.06, "visor", e.angle, { glow: true });
    // crest fin
    addBox(local(origin, e.angle, 0, 2.12, -0.05), 0.1, 0.34, 0.7, "teal", e.angle, { tint });
    addBox(local(origin, e.angle, -0.56, 1.3, 0.18), 0.24, 0.24, 0.8, "stinger", e.angle, { tint });
    addBox(local(origin, e.angle, 0.56, 1.3, 0.42), 0.24, 0.24, 0.95, "stinger", e.angle, { tint });
    addBox(local(origin, e.angle, 0.56, 1.34, 1.0), 0.18, 0.18, 0.55, "darkMetal", e.angle, { tint });
    addBox(local(origin, e.angle, 0.56, 1.34, 1.3), 0.12, 0.12, 0.12, "visor", e.angle, { glow: true });
  } else {
    // brute: huge armored block with energy shield shimmer
    addBox(local(origin, e.angle, -0.42, 0.55, swing * 0.55), 0.48, 1.1, 0.55, "brute", e.angle, { tint });
    addBox(local(origin, e.angle, 0.42, 0.55, -swing * 0.55), 0.48, 1.1, 0.55, "brute", e.angle, { tint });
    addBox(local(origin, e.angle, 0, 1.62, 0), 1.5, 1.15, 0.95, "brute", e.angle, { tint });
    addBox(local(origin, e.angle, 0, 1.72, 0.52), 1.15, 0.8, 0.16, "darkMetal", e.angle, { tint });
    addBox(local(origin, e.angle, 0, 2.42, 0.14), 0.62, 0.55, 0.72, "skin", e.angle, { tint });
    addBox(local(origin, e.angle, 0, 2.48, 0.52), 0.44, 0.14, 0.06, "red", e.angle, { glow: true });
    addBox(local(origin, e.angle, -0.95, 1.95, 0), 0.55, 0.55, 0.8, "brute", e.angle, { tint });
    addBox(local(origin, e.angle, 0.95, 1.95, 0), 0.55, 0.55, 0.8, "brute", e.angle, { tint });
    addBox(local(origin, e.angle, -1.0, 1.25, 0.35), 0.42, 0.95, 0.46, "brute", e.angle, { tint });
    addBox(local(origin, e.angle, 1.0, 1.35, 0.55), 0.42, 0.42, 1.25, "brute", e.angle, { tint });
    addBox(local(origin, e.angle, 1.0, 1.42, 1.35), 0.3, 0.3, 0.8, "darkMetal", e.angle, { tint });
    addBox(local(origin, e.angle, 1.0, 1.42, 1.8), 0.18, 0.18, 0.18, "visor", e.angle, { glow: true });
    if (e.shield > 0) {
      const pulse = 0.15 + 0.06 * Math.sin(g.time * 6 + e.id);
      addBox(
        v3(e.x, e.y + 1.35, e.z), 2.5, 2.9, 2.5, "teal", e.angle,
        { glow: true, alpha: pulse },
      );
    }
  }
}

function drawPlayer(
  g: Game, addBox: AddBoxFn, local: LocalFn, addFace: AddFaceFn,
  basisOf: (angle: number) => { r: Vec; u: Vec; f: Vec },
  rotateBasis: (b: { r: Vec; u: Vec; f: Vec }, axis: Vec, ang: number) => { r: Vec; u: Vec; f: Vec },
) {
  const speed = Math.hypot(g.vx, g.vz);
  let spin = 0;
  let boardRoll = 0;
  let boardPitch = 0;
  let grab = 0;
  if (g.trick) {
    const p = clamp(g.trick.t / g.trick.dur, 0, 1);
    if (g.trick.kind === 0) boardRoll = p * Math.PI * 2; // kickflip
    else if (g.trick.kind === 1) boardPitch = Math.sin(p * Math.PI) * 0.9;
    else if (g.trick.kind === 2) grab = Math.sin(p * Math.PI);
    else spin = p * Math.PI * 2; // 360
  }
  const angle = g.angle + spin;
  const origin = v3(g.x, g.y, g.z);
  shadowQuad(g, g.x, g.y, g.z, 0.62, addFace);

  // board
  let boardBasis = basisOf(angle);
  if (boardRoll !== 0) boardBasis = rotateBasis(boardBasis, boardBasis.f, boardRoll);
  if (boardPitch !== 0) boardBasis = rotateBasis(boardBasis, boardBasis.r, boardPitch);
  const boardY = g.grounded || g.grind ? 0.16 : 0.34 + grab * 0.15;
  addBox(local(origin, angle, 0, boardY, 0), 0.58, 0.1, 1.95, "deck", angle, { basis: boardBasis });
  addBox(local(origin, angle, 0, boardY - 0.07, 0), 0.5, 0.05, 1.8, "teal", angle, { basis: boardBasis, glow: true });
  for (const [wx, wz] of [[-0.26, 0.68], [0.26, 0.68], [-0.26, -0.68], [0.26, -0.68]] as const) {
    addBox(local(origin, angle, wx, 0.1, wz), 0.16, 0.2, 0.16, "cream", angle);
  }

  const crouchY = -g.crouch * 0.22 - grab * 0.3 - (g.grounded ? clamp(speed / 40, 0, 0.12) : 0);
  const bob = g.phase === "ready" ? Math.sin(g.time * 2.2) * 0.04 : 0;
  const leanX = g.lean * 0.22;
  const body = (lx: number, ly: number, lz: number) =>
    local(origin, angle, lx + leanX * (ly / 2), ly + crouchY + bob, lz);

  // legs in a skate stance (sideways feet)
  addBox(body(-0.24, 0.55, 0.34), 0.3, 0.78, 0.34, "oliveDark", angle);
  addBox(body(0.24, 0.55, -0.34), 0.3, 0.78, 0.34, "oliveDark", angle);
  addBox(body(-0.24, 0.24, 0.36), 0.34, 0.2, 0.44, "darkMetal", angle);
  addBox(body(0.24, 0.24, -0.36), 0.34, 0.2, 0.44, "darkMetal", angle);
  // torso armor
  addBox(body(0, 1.28, 0), 0.82, 0.78, 0.52, "olive", angle);
  addBox(body(0, 1.36, 0.3), 0.66, 0.56, 0.14, "oliveDark", angle);
  addBox(body(0, 1.3, -0.36), 0.58, 0.66, 0.24, "darkMetal", angle); // backpack
  addBox(body(0, 1.62, -0.36), 0.4, 0.14, 0.26, "teal", angle, { glow: true });
  // shoulder pads
  addBox(body(-0.56, 1.58, 0), 0.36, 0.34, 0.52, "olive", angle);
  addBox(body(0.56, 1.58, 0), 0.36, 0.34, 0.52, "olive", angle);
  // arms: right holds the rifle forward, left balances (or grabs the board)
  const armSwing = g.grounded ? Math.sin(g.time * 3) * clamp(speed / 14, 0, 1) * 0.18 : 0.3;
  if (grab > 0.4) {
    addBox(body(-0.62, 0.95, 0.1), 0.24, 0.85, 0.26, "olive", angle);
  } else {
    addBox(body(-0.64, 1.32, -armSwing), 0.24, 0.24, 0.78, "olive", angle);
  }
  addBox(body(0.58, 1.4, 0.42), 0.24, 0.24, 0.85, "olive", angle);
  addBox(body(-0.2, 1.34, 0.55), 0.22, 0.22, 0.6, "oliveDark", angle);
  // plasma rifle
  addBox(body(0.22, 1.46, 0.85), 0.2, 0.26, 1.05, "darkMetal", angle);
  addBox(body(0.22, 1.58, 0.95), 0.13, 0.13, 0.6, "teal", angle, { glow: true });
  addBox(body(0.22, 1.46, 1.45), 0.14, 0.14, 0.18, "metal", angle);
  // helmet + amber visor
  addBox(body(0, 1.98, 0.02), 0.56, 0.54, 0.6, "olive", angle);
  addBox(body(0, 2.0, 0.34), 0.46, 0.2, 0.08, "visor", angle, { glow: true });
  addBox(body(0, 2.3, 0.1), 0.6, 0.12, 0.66, "oliveDark", angle);
  addBox(body(0, 1.76, 0.3), 0.4, 0.16, 0.12, "oliveDark", angle);
}

/* ---------------- audio (synthesized) ---------------- */

function makeAudio() {
  let ctx: AudioContext | null = null;
  let muted = false;
  const ensure = () => {
    if (!ctx) {
      const AC = window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AC) ctx = new AC();
    }
    if (ctx && ctx.state === "suspended") void ctx.resume();
    return ctx;
  };
  const tone = (
    freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0,
  ) => {
    const ac = ensure();
    if (!ac || muted) return;
    const t0 = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  };
  const noise = (dur: number, vol: number, lowpass: number, delay = 0) => {
    const ac = ensure();
    if (!ac || muted) return;
    const t0 = ac.currentTime + delay;
    const len = Math.max(1, Math.floor(ac.sampleRate * dur));
    const buffer = ac.createBuffer(1, len, ac.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ac.createBufferSource();
    src.buffer = buffer;
    const filter = ac.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = lowpass;
    const gain = ac.createGain();
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter).connect(gain).connect(ac.destination);
    src.start(t0);
  };
  const play = (kind: SoundKind) => {
    if (muted) return;
    switch (kind) {
      case "ollie": noise(0.09, 0.16, 1800); tone(210, 0.12, "triangle", 0.1, 340); break;
      case "trick": tone(520, 0.16, "triangle", 0.08, 880); break;
      case "land": noise(0.1, 0.14, 900); tone(660, 0.14, "sine", 0.09); tone(990, 0.18, "sine", 0.07, undefined, 0.07); break;
      case "bail": noise(0.28, 0.22, 700); tone(160, 0.3, "sawtooth", 0.08, 70); break;
      case "shoot": tone(1180, 0.13, "sawtooth", 0.045, 320); break;
      case "enemyShoot": tone(760, 0.16, "sawtooth", 0.03, 240); break;
      case "hit": tone(300, 0.06, "square", 0.05, 190); break;
      case "kill": tone(420, 0.2, "triangle", 0.1, 90); noise(0.16, 0.1, 1200); break;
      case "hurt": tone(190, 0.14, "square", 0.07, 130); break;
      case "shieldDown": tone(880, 0.35, "sine", 0.11, 220); break;
      case "pickup": tone(784, 0.1, "sine", 0.09); tone(1175, 0.16, "sine", 0.09, undefined, 0.08); break;
      case "place": noise(0.08, 0.18, 600); tone(140, 0.09, "triangle", 0.1, 90); break;
      case "mine": noise(0.14, 0.2, 1400); tone(240, 0.1, "square", 0.05, 150); break;
      case "explode": noise(0.55, 0.34, 420); tone(90, 0.5, "sine", 0.22, 38); break;
      case "grind": noise(0.3, 0.07, 5200); tone(2400, 0.28, "sawtooth", 0.018, 3100); break;
      case "wave": tone(196, 0.32, "triangle", 0.12); tone(294, 0.32, "triangle", 0.12, undefined, 0.16); tone(392, 0.44, "triangle", 0.12, undefined, 0.32); break;
      case "overheat": tone(1400, 0.3, "sine", 0.07, 700); noise(0.25, 0.05, 4000); break;
      case "jump": tone(340, 0.12, "sine", 0.035, 520); break;
    }
  };
  return {
    play,
    unlock: () => { ensure(); },
    setMuted: (m: boolean) => { muted = m; },
    bassPulse: (step: number) => {
      const notes = [55, 55, 65.4, 55, 49, 49, 73.4, 82.4];
      tone(notes[step % notes.length] ?? 55, 0.34, "triangle", 0.035);
    },
  };
}

/* ---------------- React shell ---------------- */

type Hud = {
  shield: number; health: number; heat: number; overheated: boolean;
  score: number; wave: number; enemiesLeft: number; grenades: number;
  pending: number; multiplier: number; comboLabel: string;
  inventory: number[]; selected: number; speed: number;
  intermission: number; hint: string;
  radar: Array<{ x: number; y: number; kind: EnemyKind }>;
};

const HINTS = [
  "Left stick / WASD to move — just move the mouse to look, no holding",
  "A / Space to jump — crouch (Shift) charges a bigger ollie",
  "B in the air for a trick, B on the ground to melee — land clean",
  "Face a crate or ore block and press X to mine it",
  "Middle mouse / E / RB places blocks, Y swaps them — shoot Blast blocks to detonate",
  "",
];

const DISPLAY_FONT = "Impact, Haettenschweiler, 'Arial Narrow Bold', sans-serif";
const MONO_FONT = "ui-monospace, SFMono-Regular, Menlo, monospace";

export function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const gameRef = useRef<Game>(createGame());
  const inputRef = useRef<Input>({ keys: new Set(), joyX: 0, joyY: 0, firing: false, pushing: false });
  // Last mouse position over the canvas, for no-button hover-look fallback.
  const mouseLookRef = useRef<{ x: number; y: number; inside: boolean } | null>(null);
  const audioRef = useRef(makeAudio());
  const [phase, setPhase] = useState<Game["phase"]>("ready");
  const [muted, setMuted] = useState(false);
  const [finalStats, setFinalStats] = useState<{ score: number; wave: number; kills: number; tricks: number; bestCombo: number } | null>(null);
  const [hud, setHud] = useState<Hud>({
    shield: 100, health: 100, heat: 0, overheated: false,
    score: 0, wave: 0, enemiesLeft: 0, grenades: 3,
    pending: 0, multiplier: 1, comboLabel: "",
    inventory: [6, 6, 8, 6, 2], selected: 2, speed: 0,
    intermission: 0, hint: HINTS[0] ?? "", radar: [],
  });

  const queryClient = useQueryClient();
  const bestQuery = useQuery({
    queryKey: ["best-score"],
    queryFn: () => api.getBest({}),
  });
  const saveScore = useMutation({
    mutationFn: (args: { score: number; wave: number; kills: number; tricks: number }) =>
      api.saveScore(args),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["best-score"] });
    },
    onError: () => {},
  });
  const saveRef = useRef(saveScore.mutate);
  saveRef.current = saveScore.mutate;

  /* Free mouse-look: moving the mouse turns the camera, no button held.
     Pointer lock is the primary path on desktop; if the shell blocks it
     (or Chrome's post-Esc cooldown rejects it), plain hover movement over
     the canvas still looks around, so the player never has to hold the
     right button (or any button) to turn. */
  const requestMouseLook = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || document.pointerLockElement === canvas) return;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    try {
      const pending = canvas.requestPointerLock() as unknown as
        | Promise<void>
        | undefined;
      pending?.catch(() => {
        /* hover-look fallback covers this */
      });
    } catch {
      /* hover-look fallback covers this */
    }
  }, []);
  const releaseMouseLook = useCallback(() => {
    if (document.pointerLockElement) document.exitPointerLock();
  }, []);

  const eventsRef = useRef<Events>({
    sound: (k) => audioRef.current.play(k),
    gameOver: (g) => {
      releaseMouseLook();
      inputRef.current.firing = false;
      setFinalStats({
        score: g.score, wave: g.wave, kills: g.kills,
        tricks: g.tricksLanded, bestCombo: g.bestCombo,
      });
      setPhase("over");
      if (!g.saved) {
        g.saved = true;
        saveRef.current({
          score: g.score, wave: Math.max(1, g.wave),
          kills: g.kills, tricks: g.tricksLanded,
        });
      }
    },
  });

  const startGame = useCallback(() => {
    audioRef.current.unlock();
    const g = createGame();
    g.phase = "playing";
    gameRef.current = g;
    inputRef.current.keys.clear();
    inputRef.current.firing = false;
    inputRef.current.pushing = false;
    inputRef.current.joyX = 0;
    inputRef.current.joyY = 0;
    setFinalStats(null);
    setPhase("playing");
    startWave(g, 1, eventsRef.current);
    requestMouseLook();
  }, [requestMouseLook]);

  const togglePause = useCallback(() => {
    const g = gameRef.current;
    if (g.phase === "playing") {
      g.phase = "paused";
      inputRef.current.firing = false;
      setPhase("paused");
      releaseMouseLook();
    } else if (g.phase === "paused") {
      g.phase = "playing";
      setPhase("playing");
      requestMouseLook();
    }
  }, [releaseMouseLook, requestMouseLook]);

  const toggleMute = useCallback(() => {
    setMuted((m) => {
      audioRef.current.setMuted(!m);
      return !m;
    });
  }, []);

  /* main loop */
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    let last = performance.now();
    let frame = 0;
    let bassStep = 0;
    let bassTimer = 0;

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.max(320, Math.floor(rect.width * dpr));
      canvas.height = Math.max(420, Math.floor(rect.height * dpr));
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(wrap);

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = clamp((now - last) / 1000, 0, 1 / 30);
      last = now;
      frame++;
      const g = gameRef.current;
      try {
        /* Hover-look fallback edge turn: without pointer lock the cursor
           stops at the screen edge, so resting it there keeps turning. */
        if (g.phase === "playing" && !document.pointerLockElement) {
          const m = mouseLookRef.current;
          if (m?.inside) {
            const edge = 36;
            const w = window.innerWidth;
            if (m.x < edge) g.angle -= (1 - m.x / edge) * 2.2 * dt;
            else if (m.x > w - edge) g.angle += (1 - (w - m.x) / edge) * 2.2 * dt;
          }
        }
        // fixed-ish substeps for stable physics
        const steps = dt > 1 / 45 ? 2 : 1;
        for (let i = 0; i < steps; i++) {
          updateGame(g, inputRef.current, dt / steps, eventsRef.current);
        }
        if (g.phase === "playing") {
          bassTimer += dt;
          if (bassTimer > 0.46) {
            bassTimer = 0;
            audioRef.current.bassPulse(bassStep++);
          }
        }
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderGame(ctx, canvas.width / dpr, canvas.height / dpr, g);
      } catch (err) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = "#141a12";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = "#e8e3d3";
        ctx.font = "16px monospace";
        ctx.fillText(`Renderer hiccup: ${err instanceof Error ? err.message : String(err)}`, 16, 32);
      }
      if (frame % 5 === 0) {
        const f = fwdOf(g.angle);
        const r = rightOf(g.angle);
        setHud({
          shield: Math.round(g.shield),
          health: Math.round(g.health),
          heat: Math.round(g.heat),
          overheated: g.overheated,
          score: g.score,
          wave: g.wave,
          enemiesLeft: g.enemies.length + g.spawnQueue.length,
          grenades: g.grenades,
          pending: Math.round(g.pending),
          multiplier: comboMultiplier(g),
          comboLabel: g.comboLabel,
          inventory: [...g.inventory],
          selected: g.selected,
          speed: Math.round(Math.hypot(g.vx, g.vz) * 2.2),
          intermission: Math.ceil(g.intermission),
          hint: HINTS[g.hintStep] ?? "",
          radar: g.enemies.map((e) => {
            const dx = e.x - g.x;
            const dz = e.z - g.z;
            const fwd = dx * f.x + dz * f.z;
            const right = dx * r.x + dz * r.z;
            return {
              x: clamp(50 + (right / 34) * 50, 4, 96),
              y: clamp(50 - (fwd / 34) * 50, 4, 96),
              kind: e.kind,
            };
          }),
        });
      }
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, []);

  /* keyboard */
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if ([" ", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)) {
        e.preventDefault();
      }
      if (e.repeat) return;
      const g = gameRef.current;
      const ev = eventsRef.current;
      audioRef.current.unlock();
      if (key === " ") doOllie(g, ev); // A \u2014 jump
      else if (key === "f" || key === "b") doMeleeOrTrick(g, ev); // B \u2014 melee / trick
      else if (key === "t") doTrick(g, g.nextTrick, ev);
      else if (key === "z") doTrick(g, 0, ev);
      else if (key === "c") doTrick(g, 2, ev);
      else if (key === "v") doTrick(g, 3, ev);
      else if (key === "e") doPlaceBlock(g, ev); // RB \u2014 place block
      else if (key === "x") doMine(g, ev); // X \u2014 action / mine
      else if (key === "r") doVent(g, ev); // reload / vent plasma
      else if (key === "q" || key === "y") doSwapBlock(g, ev); // Y \u2014 swap equipped block
      else if (key === "g") doGrenade(g, ev); // LT \u2014 grenade
      else if (key === "p" || key === "escape") togglePause();
      else if (key === "m") toggleMute();
      else if (key === "enter" && g.phase !== "playing" && g.phase !== "paused") startGame();
      else if (["1", "2", "3", "4", "5"].includes(key)) {
        g.selected = Number(key) - 1;
      }
      inputRef.current.keys.add(key === " " ? "space" : key);
      if (e.shiftKey) inputRef.current.keys.add("shift");
      if (e.ctrlKey) inputRef.current.keys.add("control");
    };
    const up = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      inputRef.current.keys.delete(key === " " ? "space" : key);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [startGame, toggleMute, togglePause]);

  /* Esc leaves pointer lock: pause so Resume can re-capture the mouse.
     Intentional releases (pause / game over) already changed the phase,
     so they don't trip this. */
  useEffect(() => {
    const onLockChange = () => {
      if (document.pointerLockElement) return;
      inputRef.current.firing = false;
      const g = gameRef.current;
      if (g.phase === "playing") {
        g.phase = "paused";
        setPhase("paused");
      }
    };
    const onBlur = () => {
      inputRef.current.firing = false;
      inputRef.current.pushing = false;
      inputRef.current.keys.clear();
    };
    document.addEventListener("pointerlockchange", onLockChange);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("pointerlockchange", onLockChange);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  /* Mouse: moving it looks around — no button held. Left button fires,
     middle button places a block, right button throws a grenade; none
     of them is needed to turn. Touch/pen: drag to look, as before. */
  const dragRef = useRef<{ id: number; x: number; y: number } | null>(null);
  const applyLook = (dx: number, dy: number) => {
    const g = gameRef.current;
    if (g.phase !== "playing") return;
    g.angle += clamp(dx, -90, 90) * 0.006;
    g.camPitch = clamp(g.camPitch + clamp(dy, -90, 90) * 0.012, -1.6, 2.6);
  };
  const onCanvasPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    audioRef.current.unlock();
    if (e.pointerType === "mouse") {
      mouseLookRef.current = { x: e.clientX, y: e.clientY, inside: true };
      if (gameRef.current.phase === "playing") {
        // A click also (re)captures the mouse if pointer lock isn't on yet.
        requestMouseLook();
        if (e.button === 2) doGrenade(gameRef.current, eventsRef.current);
        else if (e.button === 1) {
          // Middle mouse places a block (same as E / RB). Prevent the
          // browser's autoscroll so the click only places.
          e.preventDefault();
          doPlaceBlock(gameRef.current, eventsRef.current);
        } else if (e.button === 0) inputRef.current.firing = true;
      }
    } else {
      dragRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
      if (gameRef.current.phase === "playing" && e.button !== 2) {
        inputRef.current.firing = true;
      }
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onCanvasPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "mouse") {
      const locked = document.pointerLockElement === e.currentTarget;
      const last = mouseLookRef.current;
      if (locked) {
        applyLook(e.movementX, e.movementY);
      } else if (last?.inside) {
        // Hover-look: plain movement turns, buttons up or down.
        applyLook(e.clientX - last.x, e.clientY - last.y);
      }
      mouseLookRef.current = { x: e.clientX, y: e.clientY, inside: true };
      return;
    }
    const drag = dragRef.current;
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    applyLook(dx, dy);
  };
  const onCanvasPointerEnter = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "mouse") {
      // Reset the hover baseline so re-entering doesn't jump the camera.
      mouseLookRef.current = { x: e.clientX, y: e.clientY, inside: true };
    }
  };
  const onCanvasPointerLeave = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "mouse" && mouseLookRef.current) {
      mouseLookRef.current.inside = false;
    }
  };
  const endCanvasPointer = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "mouse") {
      if (e.button === 0) inputRef.current.firing = false;
      return;
    }
    if (dragRef.current?.id === e.pointerId) {
      dragRef.current = null;
      inputRef.current.firing = false;
    }
  };

  const g = gameRef.current;
  const best = bestQuery.data?.best ?? null;
  const ev = eventsRef.current;

  return (
    <div
      ref={wrapRef}
      className="fixed inset-0 overflow-hidden bg-[#141a12] text-[#e8e3d3] select-none"
      style={{ touchAction: "none", fontFamily: MONO_FONT }}
    >
      <canvas
        ref={canvasRef}
        aria-label="Ringworld Skate game arena"
        className={`absolute inset-0 block ${phase === "playing" ? "cursor-none" : ""}`}
        style={{ touchAction: "none" }}
        onPointerDown={onCanvasPointerDown}
        onPointerMove={onCanvasPointerMove}
        onPointerEnter={onCanvasPointerEnter}
        onPointerLeave={onCanvasPointerLeave}
        onPointerUp={endCanvasPointer}
        onPointerCancel={endCanvasPointer}
        onContextMenu={(e) => e.preventDefault()}
        onAuxClick={(e) => e.preventDefault()}
      />

      {/* ---------- HUD top band ---------- */}
      {(phase === "playing" || phase === "paused") && (
      <div className="pointer-events-none absolute inset-x-0 top-0 pt-safe" style={{ textShadow: "1px 1px 0 rgba(20,26,18,0.85)" }}>
        <div className="flex items-start justify-between gap-2 px-3 pt-2">
          <div className="min-w-0 flex-1 max-w-[148px] sm:max-w-[240px]">
            <div className="flex items-center gap-2 text-[10px] tracking-[0.18em] text-[#cfe0d8]">
              <span>SHIELD</span>
              <span className="text-[#8fd0c8]">{hud.shield}</span>
            </div>
            <div className="mt-0.5 h-2.5 w-full border border-[#141a12]/70 bg-[#141a12]/55">
              <div
                className="h-full bg-[#3fa7a0] transition-[width] duration-150"
                style={{ width: `${clamp(hud.shield, 0, 100)}%` }}
              />
            </div>
            <div className="mt-1 flex items-center gap-2 text-[10px] tracking-[0.18em] text-[#e8e3d3]">
              <span>HEALTH</span>
              <span className={hud.health < 32 ? "text-[#e08a6a]" : "text-[#a8c686]"}>{hud.health}</span>
              <span className="ml-1 text-[#c9c2a8]">{hud.speed} km/h</span>
            </div>
            <div className="mt-0.5 h-2 w-full border border-[#141a12]/70 bg-[#141a12]/55">
              <div
                className={`h-full transition-[width] duration-150 ${hud.health < 32 ? "bg-[#b0563a]" : "bg-[#a8c686]"}`}
                style={{ width: `${clamp(hud.health, 0, 100)}%` }}
              />
            </div>
            <div className="mt-1 flex items-center gap-2 text-[10px] tracking-[0.18em] text-[#c9c2a8]">
              <span>{hud.overheated ? "VENTING" : "PLASMA"}</span>
              <span>◆×{hud.grenades} grenades</span>
            </div>
            <div className="mt-0.5 h-1.5 w-full border border-[#141a12]/70 bg-[#141a12]/55">
              <div
                className={`h-full ${hud.overheated ? "bg-[#d99a2b]" : "bg-[#8fd0c8]"}`}
                style={{ width: `${clamp(hud.heat, 0, 100)}%` }}
              />
            </div>
          </div>

          <div className="text-center">
            <div
              className="text-[26px] leading-none text-[#e8e3d3] drop-shadow-[2px_2px_0_rgba(20,26,18,0.8)]"
              style={{ fontFamily: DISPLAY_FONT }}
            >
              {hud.score.toLocaleString()}
            </div>
            <div className="mt-0.5 text-[10px] tracking-[0.22em] text-[#cfe0d8]">
              {hud.wave > 0 ? `WAVE ${hud.wave}` : "RINGWORLD"}
              {hud.enemiesLeft > 0 ? ` · ${hud.enemiesLeft} LEFT` : ""}
              {hud.intermission > 0 ? ` · NEXT IN ${hud.intermission}` : ""}
            </div>
            {hud.pending > 0 && (
              <div className="mt-1 inline-block bg-[#141a12]/70 px-2 py-0.5 text-[12px] font-bold text-[#e0a83c]">
                {hud.comboLabel ? `${hud.comboLabel} ` : ""}+{hud.pending}
                {hud.multiplier > 1 ? ` ×${hud.multiplier.toFixed(1)}` : ""} — land it!
              </div>
            )}
          </div>

          <div className="flex flex-col items-end gap-1.5">
            {/* motion tracker */}
            <div
              aria-label="Motion tracker"
              className="relative h-16 w-16 rounded-full border border-[#3fa7a0]/70 bg-[#141a12]/55 sm:h-20 sm:w-20"
            >
              <div className="absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#e8e3d3]" />
              <div className="absolute left-1/2 top-[6%] h-[38%] w-px -translate-x-1/2 bg-[#3fa7a0]/50" />
              <div className="absolute inset-[26%] rounded-full border border-[#3fa7a0]/35" />
              {hud.radar.map((dot, i) => (
                <div
                  key={i}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full ${
                    dot.kind === "brute"
                      ? "h-2.5 w-2.5 bg-[#e08a6a]"
                      : dot.kind === "stinger"
                        ? "h-2 w-2 bg-[#d99a2b]"
                        : "h-1.5 w-1.5 bg-[#d98a3c]"
                  }`}
                  style={{ left: `${dot.x}%`, top: `${dot.y}%` }}
                />
              ))}
            </div>
            <div className="pointer-events-auto flex gap-1.5">
              <button
                type="button"
                aria-label={muted ? "Unmute sound" : "Mute sound"}
                onClick={toggleMute}
                className="flex h-9 w-9 items-center justify-center border border-[#e8e3d3]/35 bg-[#141a12]/65 text-[13px] text-[#e8e3d3] active:bg-[#3fa7a0]/50"
              >
                {muted ? "✕♪" : "♪"}
              </button>
              <button
                type="button"
                aria-label={phase === "paused" ? "Resume game" : "Pause game"}
                onClick={togglePause}
                className="flex h-9 w-9 items-center justify-center border border-[#e8e3d3]/35 bg-[#141a12]/65 text-[13px] text-[#e8e3d3] active:bg-[#3fa7a0]/50"
              >
                {phase === "paused" ? "▶" : "❚❚"}
              </button>
            </div>
          </div>
        </div>
        {phase === "playing" && hud.hint && (
          <div className="mt-1 text-center">
            <span className="bg-[#141a12]/60 px-2.5 py-1 text-[11px] tracking-wide text-[#cfe0d8]">
              {hud.hint}
            </span>
          </div>
        )}
      </div>
      )}

      {/* ---------- hotbar ---------- */}
      {(phase === "playing" || phase === "paused") && (
      <div className="absolute inset-x-0 bottom-0 pb-safe pointer-events-none">
        <div className="flex flex-col items-center gap-1.5 px-3 pb-2">
          <div className="pointer-events-auto flex flex-col items-center gap-1">
            <div className="flex gap-1" role="group" aria-label="Block hotbar">
              {BLOCK_NAMES.map((name, i) => (
                <button
                  key={name}
                  type="button"
                  aria-label={`Select ${name} block, ${hud.inventory[i] ?? 0} available`}
                  aria-pressed={hud.selected === i}
                  onClick={() => {
                    gameRef.current.selected = i;
                    audioRef.current.unlock();
                  }}
                  className={`relative flex h-11 w-11 flex-col items-center justify-center border-2 sm:h-12 sm:w-12 ${
                    hud.selected === i
                      ? "border-[#e0a83c] bg-[#141a12]/80"
                      : "border-[#e8e3d3]/30 bg-[#141a12]/55"
                  }`}
                >
                  <span
                    className="block h-4 w-4 border border-[#141a12]/60"
                    style={{ backgroundColor: BLOCK_COLORS[i] }}
                  />
                  <span className="mt-0.5 text-[10px] leading-none text-[#e8e3d3]">
                    {hud.inventory[i] ?? 0}
                  </span>
                  <span className="absolute left-0.5 top-0 text-[8px] text-[#c9c2a8]">{i + 1}</span>
                </button>
              ))}
            </div>
            <div className="hidden text-[10px] tracking-[0.14em] text-[#c9c2a8] sm:block">
              {BLOCK_NAMES[hud.selected]} · middle mouse / E / RB place · X mine · Y swap
            </div>
          </div>
          <div className="flex w-full items-end justify-between gap-2">
            <Joystick inputRef={inputRef} />
            <div className="pointer-events-auto grid grid-cols-3 gap-1.5">
            <HoldButton
              label="LS·PUSH"
              ariaLabel="Push to build speed"
              onHold={(held) => { inputRef.current.pushing = held; }}
            />
            <TapButton label="A·OLLIE" ariaLabel="Ollie" onTap={() => doOllie(g, ev)} />
            <TapButton
              label="B·TRICK"
              ariaLabel="B button: melee on ground, trick in air"
              accent
              onTap={() => doMeleeOrTrick(g, ev)}
            />
            <TapButton label="X·MINE" ariaLabel="Mine block in front" onTap={() => doMine(g, ev)} />
            <TapButton label="RB·BLOCK" ariaLabel="Place selected block" onTap={() => doPlaceBlock(g, ev)} />
            <HoldButton
              label="RT·FIRE"
              ariaLabel="Fire plasma rifle"
              accent
              big
              onHold={(held) => { inputRef.current.firing = held; }}
            />
            <TapButton label="LT·BOMB" ariaLabel="Throw grenade" onTap={() => doGrenade(g, ev)} />
            <TapButton label="Y·SWAP" ariaLabel="Y button: swap equipped block" onTap={() => doSwapBlock(g, ev)} />
            <div className="flex items-center justify-center text-[9px] tracking-[0.12em] text-[#c9c2a8]">
              move mouse / drag = look
            </div>
            </div>
          </div>
        </div>
      </div>
      )}

      {/* ---------- start overlay ---------- */}
      {phase === "ready" && (
        <div className="absolute inset-0 flex items-end justify-center bg-gradient-to-t from-[#141a12]/88 via-[#141a12]/35 to-transparent sm:items-center">
          <div className="max-h-full w-full max-w-xl overflow-y-auto px-5 pb-6 pt-16 text-center sm:pb-8">
            <div className="text-[11px] tracking-[0.34em] text-[#8fd0c8]">
              SKATE × HALO × MINECRAFT
            </div>
            <h1
              className="mt-1 text-[44px] leading-[0.95] text-[#e8e3d3] drop-shadow-[3px_3px_0_rgba(20,26,18,0.85)] sm:text-[72px]"
              style={{ fontFamily: DISPLAY_FONT }}
            >
              RINGWORLD
              <br />
              SKATE
            </h1>
            <p className="mx-auto mt-2 max-w-md text-[13px] leading-relaxed text-[#d8dcc8]">
              One armored skater. One voxel arena under the great ring.
              Land tricks, drop the swarm, and build your own cover block by block.
            </p>
            <div className="mx-auto mt-4 grid max-w-md grid-cols-3 gap-2 text-left">
              <div className="border border-[#e8e3d3]/25 bg-[#141a12]/70 p-2.5">
                <div className="text-[11px] font-bold tracking-[0.16em] text-[#e0a83c]">SKATE</div>
                <div className="mt-1 text-[11px] leading-snug text-[#d8dcc8]">
                  Push, ollie, kickflip, grind the rails. Combos bank on a clean landing.
                </div>
              </div>
              <div className="border border-[#e8e3d3]/25 bg-[#141a12]/70 p-2.5">
                <div className="text-[11px] font-bold tracking-[0.16em] text-[#8fd0c8]">HALO</div>
                <div className="mt-1 text-[11px] leading-snug text-[#d8dcc8]">
                  Recharging shield, plasma rifle, grenades, and waves that keep coming.
                </div>
              </div>
              <div className="border border-[#e8e3d3]/25 bg-[#141a12]/70 p-2.5">
                <div className="text-[11px] font-bold tracking-[0.16em] text-[#a8c686]">MINECRAFT</div>
                <div className="mt-1 text-[11px] leading-snug text-[#d8dcc8]">
                  Mine crates, ore and trees. Place blocks from your hotbar. Blast blocks go boom.
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={startGame}
              className="mt-5 min-h-[52px] w-full max-w-md border-2 border-[#e0a83c] bg-[#5a6b3f] px-6 text-[20px] tracking-[0.14em] text-[#f2eedd] shadow-[0_4px_0_rgba(20,26,18,0.8)] active:translate-y-0.5"
              style={{ fontFamily: DISPLAY_FONT }}
            >
              DROP IN — WAVE 1
            </button>
            <div className="mt-3 text-[11px] leading-relaxed text-[#c9c2a8]">
              {best
                ? `Best run: ${best.score.toLocaleString()} pts · wave ${best.wave} · ${best.kills} kills`
                : "No runs yet — set the first best score."}
              <br />
              <span className="hidden sm:inline">
                Classic Halo controls — WASD move · just move the mouse to look (no
                holding) · RT (left mouse) fire · LT (right mouse / G) grenade ·
                RB (middle mouse / E) place block · A (Space) jump ·
                B (F) melee/trick · X mine · Y swap block · R vent ·
                Shift crouch · Esc/P pause
              </span>
              <span className="sm:hidden">
                Classic Halo controls — left stick moves, drag right side to look, RT fires, LT grenades, A jumps, B melees
              </span>
            </div>
          </div>
        </div>
      )}

      {/* ---------- pause overlay ---------- */}
      {phase === "paused" && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#141a12]/70 px-5">
          <div className="w-full max-w-sm text-center">
            <div
              className="text-[44px] text-[#e8e3d3]"
              style={{ fontFamily: DISPLAY_FONT }}
            >
              PAUSED
            </div>
            <p className="mt-1 text-[12px] text-[#c9c2a8]">
              Wave {hud.wave} · {hud.score.toLocaleString()} pts
            </p>
            <button
              type="button"
              onClick={togglePause}
              className="mt-4 min-h-[50px] w-full border-2 border-[#e0a83c] bg-[#5a6b3f] text-[18px] tracking-[0.14em] text-[#f2eedd]"
              style={{ fontFamily: DISPLAY_FONT }}
            >
              RESUME
            </button>
            <button
              type="button"
              onClick={startGame}
              className="mt-2 min-h-[46px] w-full border border-[#e8e3d3]/40 bg-[#141a12]/80 text-[15px] tracking-[0.14em] text-[#e8e3d3]"
              style={{ fontFamily: DISPLAY_FONT }}
            >
              RESTART RUN
            </button>
            <div className="mt-4 text-left text-[11.5px] leading-relaxed text-[#c9c2a8]">
              Classic Halo layout — left stick / WASD moves &amp; strafes; just move the
              mouse to look (no button held), or right stick / touch drag / arrows.
              RT fires, LT throws a grenade, A jumps, B melees (or tricks
              mid-air), X mines, Y swaps your block, RB (middle mouse / E) places
              it, R vents the plasma
              rifle, Shift crouches for a charged ollie.
              Land tricks clean to bank the combo — touch down mid-trick and you bail.
            </div>
          </div>
        </div>
      )}

      {/* ---------- game over overlay ---------- */}
      {phase === "over" && finalStats && (
        <div className="absolute inset-0 flex items-end justify-center bg-gradient-to-t from-[#141a12]/90 via-[#141a12]/40 to-transparent sm:items-center">
          <div className="w-full max-w-md px-5 pb-7 pt-16 text-center sm:pb-8">
            <div className="text-[11px] tracking-[0.34em] text-[#e08a6a]">SHIELD GONE · BOARD DOWN</div>
            <div
              className="mt-1 text-[52px] leading-none text-[#e8e3d3] drop-shadow-[3px_3px_0_rgba(20,26,18,0.85)]"
              style={{ fontFamily: DISPLAY_FONT }}
            >
              WIPEOUT
            </div>
            <div
              className="mt-2 text-[40px] leading-none text-[#e0a83c]"
              style={{ fontFamily: DISPLAY_FONT }}
            >
              {finalStats.score.toLocaleString()}
            </div>
            <div className="mt-2 grid grid-cols-4 gap-2 text-center">
              {[
                ["WAVE", String(finalStats.wave)],
                ["KILLS", String(finalStats.kills)],
                ["TRICKS", String(finalStats.tricks)],
                ["BEST COMBO", String(finalStats.bestCombo)],
              ].map(([label, value]) => (
                <div key={label} className="border border-[#e8e3d3]/25 bg-[#141a12]/70 px-1 py-2">
                  <div className="text-[16px] font-bold text-[#e8e3d3]">{value}</div>
                  <div className="text-[9px] tracking-[0.14em] text-[#c9c2a8]">{label}</div>
                </div>
              ))}
            </div>
            <div className="mt-3 text-[12px] text-[#c9c2a8]">
              {saveScore.isPending
                ? "Saving your run…"
                : best
                  ? `Best run: ${best.score.toLocaleString()} pts · wave ${best.wave}`
                  : "Run saved."}
            </div>
            <button
              type="button"
              onClick={startGame}
              className="mt-4 min-h-[52px] w-full border-2 border-[#e0a83c] bg-[#5a6b3f] px-6 text-[20px] tracking-[0.14em] text-[#f2eedd] shadow-[0_4px_0_rgba(20,26,18,0.8)] active:translate-y-0.5"
              style={{ fontFamily: DISPLAY_FONT }}
            >
              SKATE AGAIN
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Joystick({ inputRef }: { inputRef: RefObject<Input> }) {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const activeId = useRef<number | null>(null);
  const baseRef = useRef<HTMLDivElement | null>(null);

  const update = (clientX: number, clientY: number) => {
    const base = baseRef.current;
    if (!base) return;
    const rect = base.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = (clientX - cx) / (rect.width / 2);
    let dy = (clientY - cy) / (rect.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    if (inputRef.current) {
      inputRef.current.joyX = Math.abs(dx) < 0.12 ? 0 : dx;
      inputRef.current.joyY = Math.abs(dy) < 0.12 ? 0 : dy;
    }
    setKnob({ x: dx * 30, y: dy * 30 });
  };
  const release = () => {
    activeId.current = null;
    if (inputRef.current) {
      inputRef.current.joyX = 0;
      inputRef.current.joyY = 0;
    }
    setKnob({ x: 0, y: 0 });
  };

  return (
    <div
      ref={baseRef}
      role="slider"
      aria-label="Left stick: move and strafe"
      aria-valuemin={-1}
      aria-valuemax={1}
      aria-valuenow={0}
      tabIndex={0}
      className="pointer-events-auto relative h-24 w-24 shrink-0 rounded-full border border-[#e8e3d3]/35 bg-[#141a12]/45 sm:h-32 sm:w-32"
      style={{ touchAction: "none" }}
      onPointerDown={(e) => {
        activeId.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        update(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (activeId.current === e.pointerId) update(e.clientX, e.clientY);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onKeyDown={(e) => {
        if (!inputRef.current) return;
        if (e.key === "ArrowUp") inputRef.current.joyY = -1;
        if (e.key === "ArrowDown") inputRef.current.joyY = 1;
        if (e.key === "ArrowLeft") inputRef.current.joyX = -1;
        if (e.key === "ArrowRight") inputRef.current.joyX = 1;
      }}
      onKeyUp={() => release()}
    >
      <div className="absolute left-1/2 top-1 -translate-x-1/2 text-[9px] tracking-[0.16em] text-[#c9c2a8]">
        MOVE
      </div>
      <div
        className="absolute left-1/2 top-1/2 h-12 w-12 rounded-full border-2 border-[#e8e3d3]/50 bg-[#5a6b3f]/85"
        style={{ transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))` }}
      />
    </div>
  );
}

function TapButton({
  label, ariaLabel, onTap, accent = false,
}: {
  label: string; ariaLabel: string; onTap: () => void; accent?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onPointerDown={(e) => {
        e.preventDefault();
        onTap();
      }}
      className={`flex h-11 w-[52px] items-center justify-center border text-[10px] font-bold sm:text-[11px] tracking-[0.08em] active:translate-y-px sm:h-14 sm:w-16 ${
        accent
          ? "border-[#e0a83c] bg-[#5a6b3f]/90 text-[#f2eedd]"
          : "border-[#e8e3d3]/35 bg-[#141a12]/65 text-[#e8e3d3] active:bg-[#3fa7a0]/50"
      }`}
      style={{ touchAction: "none" }}
    >
      {label}
    </button>
  );
}

function HoldButton({
  label, ariaLabel, onHold, accent = false, big = false,
}: {
  label: string; ariaLabel: string; onHold: (held: boolean) => void;
  accent?: boolean; big?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        onHold(true);
      }}
      onPointerUp={() => onHold(false)}
      onPointerCancel={() => onHold(false)}
      onLostPointerCapture={() => onHold(false)}
      className={`flex items-center justify-center border font-bold tracking-[0.08em] active:translate-y-px ${
        big ? "h-11 w-[52px] text-[13px] sm:h-14 sm:w-16" : "h-11 w-[52px] text-[11px] sm:h-14 sm:w-16"
      } ${
        accent
          ? "border-[#8fd0c8] bg-[#2e5a55]/90 text-[#e6f4ef]"
          : "border-[#e8e3d3]/35 bg-[#141a12]/65 text-[#e8e3d3] active:bg-[#3fa7a0]/50"
      }`}
      style={{ touchAction: "none" }}
    >
      {label}
    </button>
  );
}
