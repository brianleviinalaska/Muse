import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { OneScreen } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";

const FIELDS = actionFields<typeof Actions>();

/* ---------------- types ---------------- */

type Screen = "menu" | "playing" | "paused" | "intermission" | "dead" | "victory";
type Difficulty = "easy" | "normal" | "hard";
type EnemyKind = "zombie" | "imp" | "pinky" | "baron" | "caco" | "soul";
type PickupKind =
  | "stimpack" | "medkit" | "armor" | "bullets" | "shells" | "cells"
  | "shotgun" | "chaingun" | "plasma" | "key";
type WeaponId = 1 | 2 | 3 | 4;

interface Enemy {
  x: number; y: number; kind: EnemyKind;
  hp: number; maxHp: number;
  state: "idle" | "chase" | "pain" | "dead";
  alerted: boolean; attackCd: number; painT: number; deathT: number;
  walkPhase: number; strafeDir: number; strafeT: number;
  /** Infighting: a demon hit by another demon turns on its attacker. */
  target: Enemy | null;
}
interface Particle {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number; maxLife: number; color: string; size: number; grav: number;
}
interface Pickup { x: number; y: number; kind: PickupKind; taken: boolean }
interface Barrel { x: number; y: number; hp: number; dead: boolean }
interface Projectile {
  x: number; y: number; vx: number; vy: number;
  dmg: number; life: number; kind: "fireball" | "bullet" | "plasma";
  owner: Enemy | null; friendly: boolean;
}
interface Door { x: number; y: number; open: number; locked: boolean; msgCd: number }
interface Snapshot {
  score: number; kills: number; health: number; armor: number;
  bullets: number; shells: number; cells: number; weapons: WeaponId[]; weapon: WeaponId;
}

interface Game {
  levelIdx: number;
  grid: string[][];
  mapW: number; mapH: number;
  px: number; py: number; angle: number;
  health: number; armor: number; bullets: number; shells: number; cells: number;
  weapons: Set<WeaponId>; weapon: WeaponId; hasKey: boolean;
  enemies: Enemy[]; pickups: Pickup[]; barrels: Barrel[]; particles: Particle[];
  projectiles: Projectile[]; doors: Door[];
  exitX: number; exitY: number;
  score: number; kills: number; totalEnemies: number; itemsGot: number; totalItems: number;
  levelKills: number; levelItems: number; levelTime: number; totalTime: number;
  fireCd: number; recoil: number; muzzle: number; bobPhase: number; bobAmt: number; weaponRaise: number;
  hurtFlash: number; pickupFlash: number; pickupFlashColor: string; deathT: number;
  message: string; messageT: number; banner: string; bannerT: number;
  automap: boolean; visited: Set<string>; snapshot: Snapshot;
  runId: number;
}

const DIFF: Record<Difficulty, { label: string; hpMul: number; dmgMul: number; scoreMul: number }> = {
  easy: { label: "I'm Too Young To Die", hpMul: 0.7, dmgMul: 0.5, scoreMul: 1 },
  normal: { label: "Hurt Me Plenty", hpMul: 1, dmgMul: 1, scoreMul: 1.5 },
  hard: { label: "Ultra-Violence", hpMul: 1.4, dmgMul: 1.6, scoreMul: 2.5 },
};

const ENEMY_STATS: Record<EnemyKind, { hp: number; speed: number; melee: number; score: number; radius: number; height: number; name: string }> = {
  zombie: { hp: 40, speed: 0.9, melee: 6, score: 100, radius: 0.32, height: 0.95, name: "Zombie" },
  imp: { hp: 70, speed: 1.25, melee: 10, score: 200, radius: 0.32, height: 0.95, name: "Imp" },
  pinky: { hp: 130, speed: 1.9, melee: 16, score: 300, radius: 0.42, height: 0.72, name: "Pinky" },
  baron: { hp: 420, speed: 1.05, melee: 24, score: 1000, radius: 0.48, height: 1.45, name: "Baron of Hell" },
  caco: { hp: 230, speed: 1.0, melee: 18, score: 400, radius: 0.46, height: 1.05, name: "Cacodemon" },
  soul: { hp: 60, speed: 2.7, melee: 12, score: 150, radius: 0.3, height: 0.58, name: "Lost Soul" },
};

const WEAPONS: Record<WeaponId, { name: string; ammo: "bullets" | "shells" | "cells"; rate: number; pellets: number; dmg: [number, number]; spread: number }> = {
  1: { name: "PISTOL", ammo: "bullets", rate: 0.34, pellets: 1, dmg: [9, 18], spread: 0.012 },
  2: { name: "SHOTGUN", ammo: "shells", rate: 0.85, pellets: 7, dmg: [6, 14], spread: 0.055 },
  3: { name: "CHAINGUN", ammo: "bullets", rate: 0.1, pellets: 1, dmg: [8, 16], spread: 0.035 },
  4: { name: "PLASMA", ammo: "cells", rate: 0.11, pellets: 1, dmg: [16, 30], spread: 0.006 },
};

function ammoOf(g: Game, id: WeaponId): number {
  const kind = WEAPONS[id].ammo;
  return kind === "bullets" ? g.bullets : kind === "shells" ? g.shells : g.cells;
}

/* ---------------- levels ---------------- */

const LEVELS: { name: string; sub: string; map: string[] }[] = [
  {
    name: "E1M1 · HANGAR",
    sub: "Find the exit. Try not to die.",
    map: [
      "######################",
      "#P....#......#.......#",
      "#.....D..z...D...i...#",
      "#..h..#......#.......#",
      "#.....#..o...#..s....#",
      "##.####.######.#####.#",
      "#.....#......#.....#.#",
      "#.z...D..i...D..h..#.#",
      "#.....#......#.....#.#",
      "#.#####.####.#####.#.#",
      "#.....#....#.......#.#",
      "#..a..D.w..D...z...D.#",
      "#.....#....#.......#.#",
      "#####.######.#######.#",
      "#....i......o......X.#",
      "######################",
    ],
  },
  {
    name: "E1M2 · REACTOR",
    sub: "The UniFi key card opens the exit door.",
    map: [
      "########################",
      "#P.....#.......#...k...#",
      "#......D...z...D.......#",
      "#..v...#.......#...i...#",
      "#......#...o...#####.###",
      "###.####.#####.....#...#",
      "#......#.....#.p...D.i.#",
      "#.i....D..c..#.....#...#",
      "#......#.....#######.###",
      "#.######.#####.....#####",
      "#......#.....#..z..L.X.#",
      "#..s...D..h..D.....#####",
      "#......#.....#.....#####",
      "#####.######.#####.....#",
      "#....p......o....f...m.#",
      "#..e......i......o.....#",
      "########################",
    ],
  },
  {
    name: "E1M3 · HELL KEEP",
    sub: "Something big is waiting in the keep.",
    map: [
      "########################",
      "#P......#......#.......#",
      "#.......D..p...D...i...#",
      "#..m....#......#.......#",
      "#.......#..o...###.#####",
      "##.######.####.....#...#",
      "#......#.....#.b...D.z.#",
      "#.z....D..i..#.....#...#",
      "#......#.....#######.###",
      "#.######.#####.....#####",
      "#......#.....#..C..L.X.#",
      "#..g...D..v..D.....#####",
      "#......#.....#..k..#####",
      "#####.######.#####.....#",
      "#....i......o....f...m.#",
      "#..a......z......o.....#",
      "#......h......C......e.#",
      "########################",
    ],
  },
];

/* ---------------- procedural art ---------------- */

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
}

// deterministic pseudo-random for texture grime
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function roundedRectPath(
  g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number,
) {
  const rr = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + rr, y);
  g.lineTo(x + w - rr, y);
  g.arcTo(x + w, y, x + w, y + rr, rr);
  g.lineTo(x + w, y + h - rr);
  g.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  g.lineTo(x + rr, y + h);
  g.arcTo(x, y + h, x, y + h - rr, rr);
  g.lineTo(x, y + rr);
  g.arcTo(x, y, x + rr, y, rr);
  g.closePath();
}

/*
 * The UniFi key card: deliberately clean, modern and corporate — bright
 * white, UniFi blue, smooth anti-aliased vector shapes and a tidy sans —
 * so it clashes hard with the gritty pixel-art hellscape around it.
 */
function drawUniFiCard(
  g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, detail: boolean,
) {
  const r = h * 0.14;
  // card body
  const body = g.createLinearGradient(x, y, x + w, y + h);
  body.addColorStop(0, "#ffffff");
  body.addColorStop(0.55, "#f4f8fc");
  body.addColorStop(1, "#dde9f4");
  roundedRectPath(g, x, y, w, h, r);
  g.fillStyle = body;
  g.fill();
  g.strokeStyle = "#b9cddd";
  g.lineWidth = Math.max(1, h * 0.018);
  g.stroke();

  g.save();
  roundedRectPath(g, x, y, w, h, r);
  g.clip();
  // blue wave along the bottom edge
  const wave = g.createLinearGradient(x, y + h * 0.68, x + w, y + h);
  wave.addColorStop(0, "#006fff");
  wave.addColorStop(1, "#00a8ff");
  g.fillStyle = wave;
  g.beginPath();
  g.moveTo(x, y + h * 0.82);
  g.bezierCurveTo(x + w * 0.3, y + h * 0.66, x + w * 0.62, y + h * 0.98, x + w, y + h * 0.78);
  g.lineTo(x + w, y + h);
  g.lineTo(x, y + h);
  g.closePath();
  g.fill();
  // glossy glint
  g.fillStyle = "rgba(255,255,255,0.35)";
  g.beginPath();
  g.moveTo(x + w * 0.55, y);
  g.lineTo(x + w * 0.78, y);
  g.lineTo(x + w * 0.42, y + h);
  g.lineTo(x + w * 0.24, y + h);
  g.closePath();
  g.fill();
  g.restore();

  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  if (detail) {
    g.fillStyle = "#006fff";
    g.font = `700 ${Math.round(h * 0.3)}px Helvetica, Arial, sans-serif`;
    g.fillText("UniFi", x + w * 0.08, y + h * 0.4);
    g.fillStyle = "#7d8da1";
    g.font = `600 ${Math.round(h * 0.125)}px Helvetica, Arial, sans-serif`;
    g.fillText("ACCESS CARD", x + w * 0.085, y + h * 0.6);
    g.fillStyle = "#ffffff";
    g.font = `700 ${Math.round(h * 0.115)}px Helvetica, Arial, sans-serif`;
    g.fillText("TAP TO UNLOCK", x + w * 0.08, y + h * 0.93);
    g.font = `500 ${Math.round(h * 0.085)}px Helvetica, Arial, sans-serif`;
    g.fillStyle = "rgba(255,255,255,0.85)";
    g.textAlign = "right";
    g.fillText("UA-CARD · 0042", x + w * 0.94, y + h * 0.93);
    g.textAlign = "left";
    // smart-card chip, brushed gold with contact lines
    const chipX = x + w * 0.085, chipY = y + h * 0.66, chipW = w * 0.17, chipH = h * 0.17;
    const chipGrad = g.createLinearGradient(chipX, chipY, chipX + chipW, chipY + chipH);
    chipGrad.addColorStop(0, "#f2d98c");
    chipGrad.addColorStop(0.5, "#d9b45c");
    chipGrad.addColorStop(1, "#b98f3a");
    roundedRectPath(g, chipX, chipY, chipW, chipH, h * 0.03);
    g.fillStyle = chipGrad;
    g.fill();
    g.strokeStyle = "rgba(120,90,30,0.65)";
    g.lineWidth = Math.max(1, h * 0.008);
    g.stroke();
    g.beginPath();
    g.moveTo(chipX, chipY + chipH * 0.5);
    g.lineTo(chipX + chipW, chipY + chipH * 0.5);
    g.moveTo(chipX + chipW * 0.5, chipY);
    g.lineTo(chipX + chipW * 0.5, chipY + chipH);
    g.stroke();
    // fine printed lines beside the chip, like a real access card
    g.fillStyle = "#c3d2e2";
    for (let i = 0; i < 3; i++) {
      g.fillRect(x + w * 0.3, y + h * (0.68 + i * 0.055), w * (0.34 - i * 0.09), Math.max(1, h * 0.016));
    }
    // crisp top edge highlight so the card reads as glossy plastic
    g.strokeStyle = "rgba(255,255,255,0.9)";
    g.lineWidth = Math.max(1, h * 0.012);
    g.beginPath();
    g.moveTo(x + r, y + h * 0.012);
    g.lineTo(x + w - r, y + h * 0.012);
    g.stroke();
    // NFC waves, top right
    const nx = x + w * 0.82, ny = y + h * 0.3;
    g.strokeStyle = "#006fff";
    g.lineCap = "round";
    for (const rr of [0.1, 0.18, 0.26]) {
      g.lineWidth = Math.max(1.4, h * 0.045);
      g.beginPath();
      g.arc(nx, ny, h * rr, -0.85, 0.85);
      g.stroke();
    }
    g.fillStyle = "#006fff";
    g.beginPath();
    g.arc(nx, ny, Math.max(1.6, h * 0.045), 0, Math.PI * 2);
    g.fill();
  } else {
    // miniature: a bold blue U is all that stays legible at HUD size
    g.fillStyle = "#006fff";
    g.font = `700 ${Math.round(h * 0.62)}px Helvetica, Arial, sans-serif`;
    g.fillText("U", x + w * 0.12, y + h * 0.68);
    g.fillStyle = "#ffffff";
    g.beginPath();
    g.arc(x + w * 0.86, y + h * 0.86, Math.max(1.2, h * 0.07), 0, Math.PI * 2);
    g.fill();
  }
}

function wallTexture(kind: string): HTMLCanvasElement {
  // The locked door (with its pristine UniFi reader) renders at 4x and the
  // plain door at 2x, so the corporate hardware stays crisp against the
  // 64px pixel-art walls. Drawing coordinates stay in 64px space.
  const scale = kind === "locked" ? 4 : kind === "door" ? 2 : 1;
  const c = makeCanvas(64 * scale, 64 * scale);
  const g = c.getContext("2d")!;
  g.scale(scale, scale);
  const r = rng(kind.length * 977 + kind.charCodeAt(0) * 131);
  const speckle = (colors: string[], n: number) => {
    for (let i = 0; i < n; i++) {
      g.fillStyle = colors[Math.floor(r() * colors.length)] ?? colors[0]!;
      g.fillRect(Math.floor(r() * 64), Math.floor(r() * 64), 2, 2);
    }
  };
  if (kind === "brick") {
    g.fillStyle = "#4a3226"; g.fillRect(0, 0, 64, 64);
    for (let row = 0; row < 8; row++) {
      const off = row % 2 ? 16 : 0;
      for (let col = -1; col < 3; col++) {
        const shades = ["#6e4a33", "#7d5540", "#5d3d2b", "#75503a"];
        g.fillStyle = shades[Math.floor(r() * shades.length)]!;
        g.fillRect(col * 32 + off + 1, row * 8 + 1, 30, 6);
        g.fillStyle = "rgba(255,220,180,0.12)";
        g.fillRect(col * 32 + off + 1, row * 8 + 1, 30, 1);
      }
    }
    speckle(["#3a281c", "#2c1e14", "#86644a"], 260);
  } else if (kind === "tech") {
    g.fillStyle = "#3d4440"; g.fillRect(0, 0, 64, 64);
    g.fillStyle = "#4c554f"; g.fillRect(2, 2, 60, 60);
    g.strokeStyle = "#232825"; g.lineWidth = 2; g.strokeRect(2, 2, 60, 60);
    g.strokeStyle = "#5d6a61"; g.lineWidth = 1; g.strokeRect(6, 6, 52, 52);
    g.fillStyle = "#2e3531"; g.fillRect(10, 26, 44, 12);
    g.fillStyle = "#7a9a3d";
    for (let i = 0; i < 5; i++) g.fillRect(13 + i * 9, 30, 5, 4);
    g.fillStyle = "#1c201d";
    for (const [x, y] of [[5, 5], [55, 5], [5, 55], [55, 55]] as const) {
      g.beginPath(); g.arc(x, y, 2.4, 0, Math.PI * 2); g.fill();
    }
    speckle(["#333a36", "#57635a", "#262b28"], 200);
  } else if (kind === "marble") {
    g.fillStyle = "#2e4034"; g.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 26; i++) {
      g.strokeStyle = `rgba(${140 + r() * 60},${180 + r() * 40},${140},${0.12 + r() * 0.2})`;
      g.lineWidth = 1;
      g.beginPath();
      let x = r() * 64, y = 0;
      g.moveTo(x, y);
      while (y < 64) { y += 6 + r() * 8; x += (r() - 0.5) * 14; g.lineTo(x, y); }
      g.stroke();
    }
    g.strokeStyle = "#16211a"; g.lineWidth = 3; g.strokeRect(0, 0, 64, 64);
    g.strokeStyle = "rgba(200,230,190,0.25)"; g.lineWidth = 1; g.strokeRect(3, 3, 58, 58);
    speckle(["#24352a", "#3a5242"], 160);
  } else if (kind === "hell") {
    g.fillStyle = "#3a1712"; g.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 40; i++) {
      const shades = ["#54231a", "#47201a", "#5f2c1e", "#33150f"];
      g.fillStyle = shades[Math.floor(r() * shades.length)]!;
      const x = Math.floor(r() * 56), y = Math.floor(r() * 56);
      g.fillRect(x, y, 6 + r() * 10, 5 + r() * 8);
    }
    // glowing cracks
    for (let i = 0; i < 7; i++) {
      g.strokeStyle = i % 2 ? "#e85d1e" : "#c93a12";
      g.lineWidth = 1.4;
      g.beginPath();
      let x = r() * 64, y = r() * 20;
      g.moveTo(x, y);
      while (y < 64) { y += 5 + r() * 7; x += (r() - 0.5) * 16; g.lineTo(x, y); }
      g.stroke();
    }
    speckle(["#2a100c", "#6b3524"], 180);
  } else if (kind.startsWith("floor")) {
    const lvl = kind.slice(5);
    const base = lvl === "2" ? "#3a2018" : lvl === "1" ? "#39423c" : "#453322";
    const plate = lvl === "2" ? "#4a2a1e" : lvl === "1" ? "#46524a" : "#54402c";
    g.fillStyle = base; g.fillRect(0, 0, 64, 64);
    for (const [ox, oy] of [[0, 0], [32, 0], [0, 32], [32, 32]] as const) {
      g.fillStyle = plate; g.fillRect(ox + 1, oy + 1, 30, 30);
      g.fillStyle = "rgba(255,235,200,0.08)"; g.fillRect(ox + 1, oy + 1, 30, 2);
      g.fillStyle = "rgba(0,0,0,0.35)"; g.fillRect(ox + 1, oy + 29, 30, 2);
      g.fillStyle = "#1c150e";
      for (const [rx, ry] of [[4, 4], [26, 4], [4, 26], [26, 26]] as const) {
        g.beginPath(); g.arc(ox + rx, oy + ry, 1.6, 0, Math.PI * 2); g.fill();
      }
    }
    if (lvl === "1") {
      // reactor coolant glow seeping between plates
      g.fillStyle = "rgba(90,220,120,0.5)";
      g.fillRect(31, 0, 2, 64); g.fillRect(0, 31, 64, 2);
    } else if (lvl === "2") {
      g.strokeStyle = "#e85d1e"; g.lineWidth = 1.4;
      for (let i = 0; i < 4; i++) {
        g.beginPath();
        let x = r() * 64, y = r() * 24;
        g.moveTo(x, y);
        while (y < 64) { y += 6 + r() * 8; x += (r() - 0.5) * 18; g.lineTo(x, y); }
        g.stroke();
      }
    }
    speckle(["rgba(0,0,0,0.4)", "rgba(255,230,190,0.1)", "#2a1c12"], 320);
  } else if (kind.startsWith("ceil")) {
    const lvl = kind.slice(4);
    g.fillStyle = lvl === "2" ? "#2c1a14" : "#2e2a26"; g.fillRect(0, 0, 64, 64);
    g.fillStyle = lvl === "2" ? "#38221a" : "#3a352f"; g.fillRect(3, 3, 58, 58);
    g.strokeStyle = "#171310"; g.lineWidth = 2; g.strokeRect(3, 3, 58, 58);
    g.strokeStyle = "rgba(255,240,210,0.12)"; g.lineWidth = 1; g.strokeRect(7, 7, 50, 50);
    // ceiling light fixture
    const light = g.createRadialGradient(32, 32, 2, 32, 32, 26);
    light.addColorStop(0, lvl === "2" ? "rgba(255,140,60,0.95)" : "rgba(255,244,200,0.95)");
    light.addColorStop(0.35, lvl === "2" ? "rgba(232,93,30,0.45)" : "rgba(240,220,160,0.4)");
    light.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = light; g.fillRect(0, 0, 64, 64);
    g.fillStyle = "#f4ead0"; g.fillRect(24, 28, 16, 8);
    g.fillStyle = "#8a7a5a"; g.fillRect(24, 28, 16, 2);
    speckle(["rgba(0,0,0,0.45)", "#241f1a"], 200);
  } else if (kind === "door" || kind === "locked") {
    g.fillStyle = kind === "locked" ? "#5a1d16" : "#4c4438"; g.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 6; i++) {
      g.fillStyle = i % 2 ? "rgba(0,0,0,0.22)" : "rgba(255,240,210,0.07)";
      g.fillRect(i * 11, 0, 5, 64);
    }
    g.fillStyle = kind === "locked" ? "#8c2b1d" : "#66593f";
    g.fillRect(0, 26, 64, 12);
    g.fillStyle = "#191410";
    for (let i = 0; i < 8; i++) g.fillRect(3 + i * 8, 30, 4, 4);
    if (kind === "locked") {
      // the pristine UniFi reader panel is drawn after the grime speckle
      // below, so it stays clean against the rusty door
    } else {
      g.fillStyle = "#c9a83d";
      g.fillRect(0, 0, 64, 4); g.fillRect(0, 60, 64, 4);
      g.fillStyle = "#191410";
      for (let i = 0; i < 8; i++) { g.fillRect(2 + i * 8, 0, 4, 4); g.fillRect(6 + i * 8, 60, 4, 4); }
    }
    speckle(["rgba(0,0,0,0.3)", "rgba(255,230,190,0.12)"], 140);
    if (kind === "locked") {
      // pristine white UniFi Access reader bolted onto the rusty door
      g.save();
      g.shadowColor = "rgba(0,111,255,0.85)";
      g.shadowBlur = 7;
      roundedRectPath(g, 41, 9, 17, 30, 3);
      g.fillStyle = "#ffffff";
      g.fill();
      g.restore();
      roundedRectPath(g, 41, 9, 17, 30, 3);
      g.strokeStyle = "#b9cddd";
      g.lineWidth = 1;
      g.stroke();
      // glowing blue tap ring
      g.strokeStyle = "#006fff";
      g.lineWidth = 2.2;
      g.beginPath();
      g.arc(49.5, 20, 5.2, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = "#006fff";
      g.beginPath();
      g.arc(49.5, 20, 1.7, 0, Math.PI * 2);
      g.fill();
      // tidy grey label lines + status LED
      g.fillStyle = "#9fb2c6";
      g.fillRect(45, 29.5, 9, 1.6);
      g.fillRect(46.5, 32.5, 6, 1.6);
      g.fillStyle = "#00c853";
      g.beginPath();
      g.arc(49.5, 36.4, 1.3, 0, Math.PI * 2);
      g.fill();
    }
  }
  // shared wall dressing: trim, a light strip, old blood (never on doors,
  // floors or ceilings — and never over the UniFi reader)
  if (!kind.startsWith("floor") && !kind.startsWith("ceil") && kind !== "door" && kind !== "locked") {
    g.fillStyle = "rgba(0,0,0,0.5)"; g.fillRect(0, 0, 64, 4);
    g.fillStyle = "rgba(255,235,200,0.14)"; g.fillRect(0, 4, 64, 1.5);
    g.fillStyle = "rgba(0,0,0,0.55)"; g.fillRect(0, 58, 64, 6);
    if (r() < 0.55) {
      g.fillStyle = kind === "hell" ? "#ff7a2a" : "#e8d38a";
      g.fillRect(10 + r() * 36, 7, 12, 2.4);
      g.fillStyle = "rgba(255,240,200,0.18)";
      g.fillRect(8 + r() * 36, 9.4, 16, 5);
    }
    if (r() < 0.5) {
      g.fillStyle = "rgba(140,18,12,0.75)";
      const bx = 8 + r() * 44, by = 26 + r() * 24;
      for (let i = 0; i < 14; i++) {
        g.beginPath();
        g.arc(bx + (r() - 0.5) * 18, by + (r() - 0.5) * 16, 1 + r() * 3.4, 0, Math.PI * 2);
        g.fill();
      }
      g.fillRect(bx - 1, by, 2.4, 10 + r() * 14);
    }
  }
  // grime at bottom
  const grad = g.createLinearGradient(0, 44, 0, 64);
  grad.addColorStop(0, "rgba(0,0,0,0)");
  grad.addColorStop(1, "rgba(0,0,0,0.45)");
  g.fillStyle = grad; g.fillRect(0, 44, 64, 20);
  return c;
}

const TEXTURES: Record<string, HTMLCanvasElement> = {};
function tex(kind: string): HTMLCanvasElement {
  let t = TEXTURES[kind];
  if (!t) { t = wallTexture(kind); TEXTURES[kind] = t; }
  return t;
}

/* raw pixels for floor/ceiling casting */
const TEX_PIXELS: Record<string, Uint8ClampedArray> = {};
function texPixels(kind: string): Uint8ClampedArray {
  let px = TEX_PIXELS[kind];
  if (!px) {
    const t = tex(kind);
    px = t.getContext("2d")!.getImageData(0, 0, t.width, t.height).data;
    TEX_PIXELS[kind] = px;
  }
  return px;
}
let floorCanvas: HTMLCanvasElement | null = null;
let floorImage: ImageData | null = null;

/* pixel sprites */
function spriteFromMap(rows: string[], palette: Record<string, string>): HTMLCanvasElement {
  const w = Math.max(...rows.map((r) => r.length));
  const c = makeCanvas(w, rows.length);
  const g = c.getContext("2d")!;
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const ch = row[x]!;
      const col = palette[ch];
      if (col) { g.fillStyle = col; g.fillRect(x, y, 1, 1); }
    }
  });
  return c;
}

const IMP_MAP = [
  "....KK......KK....",
  "...KSSK....KSSK...",
  "...KSSSKKKKSSSK...",
  "....KBBBBBBBBK....",
  "...KBBBKBBKBBBK...",
  "...KBRRKBBKRRBK...",
  "...KBBBBBBBBBBK...",
  "....KBBTTTTBBK....",
  "..KK.KBBBBBBK.KK..",
  ".KBBKKBBBBBBKKBBK.",
  ".KBBBKDDDDDDBKBBK.",
  ".KCC.KDDDDDDK.CCK.",
  ".....KDDDDDDK.....",
  "....KBBK..KBBK....",
  "....KBBK..KBBK....",
  "...KBBBK..KBBBK...",
  "...KCCCK..KCCCK...",
];
const ZOMBIE_MAP = [
  "......KKKK......",
  ".....KSSSSK.....",
  "....KSSSSSSK....",
  "....KSRKRS SK....".replace(" ", "S"),
  "....KSSSSSSK....",
  ".....KTTTTK.....",
  "..KKKGGGGGGKKK..",
  ".KGGKGGGGGGKGGK.",
  ".KSSKGGDDGGKSSK.",
  ".KSSKGDDDDGKSSK.",
  "..KK.KDDDDK.KK..",
  ".....KDDDDK.....",
  "....KPPKPPK.....",
  "....KPPKPPK.....",
  "....KPPKPPK.....",
  "...KBBBKBBBK....",
];
const PINKY_MAP = [
  "..KK..........KK..",
  ".KSSK........KSSK.",
  ".KSSSKKKKKKKKSSSK.",
  "..KPPPPPPPPPPPPK..",
  ".KPPRRKPPPPKRRPPK.",
  ".KPPPPPPPPPPPPPPK.",
  "KPPKTTTTTTTTTTKPPK",
  "KPPKTWTWTWTWTKPPK.",
  ".KPPKTTTTTTTTKPPK.",
  "..KPPPPPPPPPPPPK..",
  "...KDDDDDDDDDDK...",
  "..KPPK.KPPK.KPPK..",
  "..KPPK.KPPK.KPPK..",
  ".KCCCK.KCCK.KCCCK.",
];
const BARON_MAP = [
  ".KK..............KK.",
  "KSSK............KSSK",
  "KSSSK..........KSSSK",
  ".KSSSKKKKKKKKKKSSSK.",
  "..KTTTTTTTTTTTTTTK..",
  "..KTTRRKTTTTKRRTTK..",
  "..KTTTTTTTTTTTTTTK..",
  "...KTTTWWWWWWTTTK...",
  ".KK.KTTTTTTTTTTK.KK.",
  "KTTKKTTTTTTTTTTKKTTK",
  "KTTK.KGGGGGGGGK.KTTK",
  "KCCK.KGGGGGGGGK.KCCK",
  ".....KGGGGGGGGK.....",
  "....KTTK....KTTK....",
  "....KTTK....KTTK....",
  "...KTTTK....KTTTK...",
  "...KCCCK....KCCCK...",
];

const CACO_MAP = [
  ".....KKKKKKKKKK.....",
  "...KKRRRRRRRRRRKK...",
  "..KRRRRRRRRRRRRRRK..",
  ".KRRRRKWWWWWWKRRRRK.",
  ".KRRRKWWKKKKWWKRRRK.",
  "KRRRRKWKGGGGKWKRRRRK",
  "KRRRRKWWKKKKWWKRRRRK",
  ".KRRRKWWWWWWKRRRK...",
  ".KRRRRRRRRRRRRRRK...",
  "..KRRKTTTTTTTTKRRK..",
  "..KRKTWTWTWTWTKRRK..",
  "...KRRTTTTTTTTRRK...",
  "....KRRRRRRRRRRK....",
  ".....KKKKKKKKKK.....",
];
const SOUL_MAP = [
  "....KKKKKKKK....",
  "..KKSSSSSSSSKK..",
  ".KSSSKSSSSKSSSK.",
  ".KSSKKSSSSKKSSK.",
  "KSSSSSSSSSSSSSSK",
  "KSSKRRKSSKRRKSSK",
  ".KSSSSKKKKSSSSK.",
  "..KSSKTTTTKSSK..",
  "...KSTWTWTWSK...",
  "....KSSSSSSK....",
  ".....K.KK.K.....",
];

function enemySprite(kind: EnemyKind, pain: boolean): HTMLCanvasElement {
  const key = `${kind}-${pain ? "pain" : "norm"}`;
  const cached = TEXTURES[key];
  if (cached) return cached;
  let map: string[]; let pal: Record<string, string>;
  if (kind === "imp") {
    map = IMP_MAP;
    pal = { K: "#1c0f08", B: "#96602f", D: "#6e4220", R: "#ff3524", T: "#e8dcc0", C: "#d8c9a0", S: "#c9b18a" };
  } else if (kind === "zombie") {
    map = ZOMBIE_MAP;
    pal = { K: "#141a12", S: "#b9bfa4", R: "#c22a1a", T: "#8a7a5a", G: "#4d5c3a", D: "#39452c", P: "#3a3f35", B: "#241c14" };
  } else if (kind === "pinky") {
    map = PINKY_MAP;
    pal = { K: "#200d0d", P: "#9c4a44", D: "#74332f", R: "#ffd23d", T: "#e8dcc0", W: "#5a1410", C: "#d8c9a0", S: "#c9b18a" };
  } else if (kind === "caco") {
    map = CACO_MAP;
    pal = { K: "#2a0d0d", R: "#a83226", W: "#e8e4d2", G: "#3d7a2e", T: "#e8dcc0" };
  } else if (kind === "soul") {
    map = SOUL_MAP;
    pal = { K: "#1c1410", S: "#d8cdb2", R: "#ff6a1e", T: "#e8dcc0", W: "#5a1410" };
  } else {
    map = BARON_MAP;
    pal = { K: "#1a1408", T: "#b39b6b", R: "#ff3524", W: "#e8dcc0", G: "#5c6e3d", C: "#d8c9a0", S: "#8a7a52" };
  }
  if (pain) {
    const p2: Record<string, string> = {};
    for (const [k, v] of Object.entries(pal)) p2[k] = k === "K" ? v : "#e8e0d0";
    pal = p2;
  }
  const c = spriteFromMap(map, pal);
  TEXTURES[key] = c;
  return c;
}

function pickupSprite(kind: PickupKind): HTMLCanvasElement {
  const key = `pick-${kind}`;
  const cached = TEXTURES[key];
  if (cached) return cached;
  if (kind === "key") {
    // The UniFi card gets a big, high-resolution sprite — smooth vector
    // art with a blue glow, nothing like the chunky pixel pickups.
    // Rendered at 768x560 — far above display size — so the card stays
    // razor sharp even when the player walks right up to it, while every
    // demon and wall around it is chunky 64px pixel art.
    const c = makeCanvas(768, 560);
    const g = c.getContext("2d")!;
    const halo = g.createRadialGradient(384, 280, 30, 384, 280, 370);
    halo.addColorStop(0, "rgba(0,140,255,0.5)");
    halo.addColorStop(0.55, "rgba(0,111,255,0.22)");
    halo.addColorStop(1, "rgba(0,111,255,0)");
    g.fillStyle = halo;
    g.fillRect(0, 0, 768, 560);
    g.save();
    g.translate(384, 280);
    g.rotate(-0.07);
    g.shadowColor = "rgba(0,90,220,0.75)";
    g.shadowBlur = 72;
    g.shadowOffsetY = 22;
    drawUniFiCard(g, -300, -189, 600, 378, true);
    g.restore();
    TEXTURES[key] = c;
    return c;
  }
  const c = makeCanvas(24, 24);
  const g = c.getContext("2d")!;
  const box = (fill: string, edge: string) => {
    g.fillStyle = edge; g.fillRect(3, 9, 18, 13);
    g.fillStyle = fill; g.fillRect(4, 10, 16, 11);
  };
  if (kind === "stimpack" || kind === "medkit") {
    box("#e8e2d2", "#5a5142");
    g.fillStyle = "#c22a1a";
    g.fillRect(10, 12, 4, 8); g.fillRect(7, 14, 10, 4);
    if (kind === "medkit") { g.fillStyle = "#5a5142"; g.fillRect(4, 10, 16, 2); }
  } else if (kind === "armor") {
    g.fillStyle = "#2c3a22"; g.fillRect(5, 6, 14, 15);
    g.fillStyle = "#5c7a3d"; g.fillRect(6, 7, 12, 13);
    g.fillStyle = "#7a9a3d"; g.fillRect(8, 9, 8, 5);
    g.fillStyle = "#39452c"; g.fillRect(6, 15, 12, 2); g.fillRect(11, 7, 2, 13);
  } else if (kind === "bullets") {
    box("#4d5c3a", "#232b1a");
    g.fillStyle = "#c9a83d";
    for (let i = 0; i < 4; i++) g.fillRect(7 + i * 3, 12, 2, 6);
  } else if (kind === "cells") {
    box("#2e3a4a", "#141c26");
    g.fillStyle = "#4dd8ff";
    for (let i = 0; i < 3; i++) g.fillRect(7 + i * 4, 12, 3, 6);
    g.fillStyle = "#c8f4ff";
    for (let i = 0; i < 3; i++) g.fillRect(7 + i * 4, 12, 3, 2);
  } else if (kind === "shells") {
    box("#7a2a1e", "#3d140d");
    g.fillStyle = "#d42a1a";
    for (let i = 0; i < 4; i++) g.fillRect(7 + i * 3, 12, 2, 6);
    g.fillStyle = "#c9a83d";
    for (let i = 0; i < 4; i++) g.fillRect(7 + i * 3, 17, 2, 2);
  } else {
    // weapons on the floor
    g.fillStyle = "#191410";
    if (kind === "plasma") {
      g.fillRect(2, 11, 17, 6); g.fillRect(18, 12, 4, 4);
      g.fillStyle = "#3d4a5a"; g.fillRect(3, 12, 15, 4);
      g.fillStyle = "#4dd8ff";
      for (let i = 0; i < 4; i++) g.fillRect(5 + i * 4, 13, 2, 2);
      g.fillStyle = "#232b36"; g.fillRect(9, 17, 4, 5);
    } else if (kind === "shotgun") {
      g.fillRect(2, 13, 15, 3); g.fillRect(15, 12, 7, 5);
      g.fillStyle = "#6e4220"; g.fillRect(3, 15, 7, 3); g.fillRect(17, 14, 5, 4);
      g.fillStyle = "#8a9296"; g.fillRect(2, 13, 15, 1);
    } else {
      g.fillRect(2, 12, 18, 4); g.fillRect(18, 11, 4, 6);
      g.fillStyle = "#8a9296";
      for (let i = 0; i < 3; i++) g.fillRect(3, 11 + i * 2, 14, 1);
      g.fillStyle = "#4d5c3a"; g.fillRect(8, 16, 4, 5);
    }
  }
  TEXTURES[key] = c;
  return c;
}

function barrelSprite(): HTMLCanvasElement {
  const cached = TEXTURES["barrel"];
  if (cached) return cached;
  const c = makeCanvas(20, 24);
  const g = c.getContext("2d")!;
  g.fillStyle = "#232b1a"; g.fillRect(3, 2, 14, 21);
  g.fillStyle = "#4d5c3a"; g.fillRect(4, 3, 12, 19);
  g.fillStyle = "#5c6e45"; g.fillRect(5, 3, 3, 19);
  g.fillStyle = "#39452c"; g.fillRect(4, 7, 12, 2); g.fillRect(4, 16, 12, 2);
  g.fillStyle = "#c9a83d";
  g.beginPath();
  g.moveTo(10, 9); g.lineTo(13, 14); g.lineTo(7, 14); g.closePath(); g.fill();
  TEXTURES["barrel"] = c;
  return c;
}

/* ---------------- sound (synth) ---------------- */

/*
 * The soundtrack: original synth-metal tracks composed for this game in the
 * spirit of classic DOOM — palm-muted thrash riffs, power chords, double-kick
 * drums and a screaming lead, all synthesized live with WebAudio. One track
 * per level plus a title theme. Patterns are 16th-note steps; riff/lead
 * values are semitone offsets (null = rest), bars are chord-root offsets.
 */
type TrackId = "menu" | "hangar" | "reactor" | "keep";

interface Track {
  title: string;
  where: string;
  bpm: number;
  rootMidi: number;
  bars: number[];
  riff: (number | null)[];
  lead: (number | null)[];
  kick: number[];
  snare: number[];
  hatEvery: number;
  intensity: number;
}

const TRACKS: Record<TrackId, Track> = {
  menu: {
    title: "Hell Awaits",
    where: "Title theme",
    bpm: 112,
    rootMidi: 33, // A1
    bars: [0, -4, 3, -2],
    riff: [0, null, null, null, 12, null, null, 10, null, null, 7, null, null, null, 3, null],
    lead: [
      12, null, null, null, null, null, 15, null, null, null, 14, null, null, null, null, null,
      12, null, null, null, null, null, 10, null, 7, null, null, null, null, null, null, null,
    ],
    kick: [0, 8],
    snare: [4, 12],
    hatEvery: 4,
    intensity: 0.55,
  },
  hangar: {
    title: "Hangar Assault",
    where: "E1M1 · Hangar",
    bpm: 152,
    rootMidi: 40, // E2
    bars: [0, 0, -4, -2],
    riff: [0, 0, null, 0, 12, null, 0, 0, 10, null, 0, 0, 12, null, 15, 14],
    lead: [
      12, null, null, 15, null, null, 12, null, 10, null, 12, null, null, null, 7, null,
      12, null, null, 15, null, 17, null, 15, 12, null, 10, null, 7, null, null, null,
    ],
    kick: [0, 8, 11],
    snare: [4, 12],
    hatEvery: 2,
    intensity: 1,
  },
  reactor: {
    title: "Reactor Meltdown",
    where: "E1M2 · Reactor",
    bpm: 136,
    rootMidi: 38, // D2
    bars: [0, -4, 3, -2],
    riff: [0, null, 0, null, 12, null, 10, null, 0, null, 0, 7, null, 10, null, 12],
    lead: [
      null, null, 12, null, null, 15, null, null, 14, null, null, 12, null, null, null, null,
      null, null, 17, null, null, 15, null, 14, 12, null, null, 10, null, null, null, null,
    ],
    kick: [0, 6, 8, 14],
    snare: [4, 12],
    hatEvery: 2,
    intensity: 0.9,
  },
  keep: {
    title: "Baron's Keep",
    where: "E1M3 · Hell Keep",
    bpm: 164,
    rootMidi: 42, // F#2
    bars: [0, 0, -2, 3],
    riff: [0, 0, 0, null, 12, 0, 0, 10, 0, 0, 0, null, 15, 14, 12, 10],
    lead: [
      19, null, null, 17, null, 15, null, 12, null, null, 15, null, 17, null, null, null,
      19, null, null, 22, null, 19, null, 17, 15, null, 12, null, null, null, null, null,
    ],
    kick: [0, 3, 6, 8, 11, 14],
    snare: [4, 12],
    hatEvery: 1,
    intensity: 1.1,
  },
};

const TRACK_ORDER: TrackId[] = ["menu", "hangar", "reactor", "keep"];
const LEVEL_TRACKS: TrackId[] = ["hangar", "reactor", "keep"];

function midiFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

class SoundEngine {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  sfxGain: GainNode | null = null;
  musicGain: GainNode | null = null;
  guitarBus: GainNode | null = null;
  leadBus: GainNode | null = null;
  noiseBuffer: AudioBuffer | null = null;
  enabled = true;
  musicEnabled = true;
  musicTimer: number | null = null;
  currentTrack: TrackId | null = null;
  musicStep = 0;
  nextNoteTime = 0;

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;
      // master chain with a compressor so gunfire + full band don't clip
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 6;
      comp.connect(ctx.destination);
      this.master = ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(comp);
      this.sfxGain = ctx.createGain();
      this.sfxGain.gain.value = 0.55;
      this.sfxGain.connect(this.master);
      this.musicGain = ctx.createGain();
      this.musicGain.gain.value = 0.8;
      this.musicGain.connect(this.master);
      // distorted guitar bus: waveshaper -> lowpass -> music
      const shaper = ctx.createWaveShaper();
      const curve = new Float32Array(256);
      for (let i = 0; i < 256; i++) {
        const x = (i / 128) - 1;
        curve[i] = Math.tanh(3.2 * x);
      }
      shaper.curve = curve;
      const guitarFilter = ctx.createBiquadFilter();
      guitarFilter.type = "lowpass";
      guitarFilter.frequency.value = 3800;
      this.guitarBus = ctx.createGain();
      this.guitarBus.gain.value = 0.9;
      this.guitarBus.connect(shaper);
      shaper.connect(guitarFilter);
      guitarFilter.connect(this.musicGain);
      // lead bus with a feedback delay for that arena-metal echo
      this.leadBus = ctx.createGain();
      this.leadBus.gain.value = 1;
      this.leadBus.connect(this.musicGain);
      const delay = ctx.createDelay(1);
      delay.delayTime.value = 0.27;
      const feedback = ctx.createGain();
      feedback.gain.value = 0.28;
      const echoGain = ctx.createGain();
      echoGain.gain.value = 0.35;
      this.leadBus.connect(delay);
      delay.connect(feedback);
      feedback.connect(delay);
      delay.connect(echoGain);
      echoGain.connect(this.musicGain);
      // shared noise buffer for drums
      const len = ctx.sampleRate;
      this.noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0) {
    if (!this.enabled) return;
    this.ensure();
    if (!this.ctx || !this.sfxGain) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const gn = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    gn.gain.setValueAtTime(vol, t);
    gn.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(gn); gn.connect(this.sfxGain);
    o.start(t); o.stop(t + dur + 0.02);
  }

  noise(dur: number, vol: number, cutoff: number, delay = 0) {
    if (!this.enabled) return;
    this.ensure();
    if (!this.ctx || !this.sfxGain) return;
    const t = this.ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const f = this.ctx.createBiquadFilter();
    f.type = "lowpass"; f.frequency.value = cutoff;
    const gn = this.ctx.createGain();
    gn.gain.setValueAtTime(vol, t);
    gn.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(gn); gn.connect(this.sfxGain);
    src.start(t);
  }

  shoot(weapon: WeaponId) {
    if (weapon === 2) { this.noise(0.35, 0.9, 900); this.tone(90, 0.25, "triangle", 0.5, 40); }
    else if (weapon === 3) { this.noise(0.09, 0.45, 2400); }
    else if (weapon === 4) { this.tone(1400, 0.16, "sawtooth", 0.16, 320); this.tone(2100, 0.1, "square", 0.06, 700); }
    else { this.noise(0.16, 0.6, 1800); this.tone(150, 0.1, "triangle", 0.3, 60); }
  }
  empty() { this.tone(1200, 0.05, "square", 0.12, 700); }
  demonHit() { this.tone(300 + Math.random() * 120, 0.12, "sawtooth", 0.18, 140); }
  demonDie(kind?: EnemyKind) {
    const base = kind === "baron" || kind === "caco" ? 130 : kind === "soul" ? 520 : 220;
    this.tone(base, 0.55, "sawtooth", 0.3, Math.max(35, base * 0.22));
    this.noise(0.3, 0.25, 500);
  }
  growl(kind?: EnemyKind) {
    if (kind === "soul") { this.tone(900 + Math.random() * 300, 0.35, "sawtooth", 0.1, 1500); return; }
    if (kind === "caco") { this.tone(160, 0.45, "sawtooth", 0.18, 90); this.tone(240, 0.4, "square", 0.07, 130, 0.05); return; }
    if (kind === "baron") { this.tone(65, 0.7, "sawtooth", 0.24, 45); return; }
    this.tone(85 + Math.random() * 40, 0.4, "sawtooth", 0.16, 60);
  }
  fireball() { this.noise(0.3, 0.2, 700); this.tone(400, 0.3, "sine", 0.12, 900); }
  hurt() { this.tone(180, 0.18, "square", 0.28, 90); }
  pickup() { this.tone(660, 0.09, "square", 0.16); this.tone(990, 0.14, "square", 0.16, undefined, 0.08); }
  weaponPickup() { this.tone(440, 0.1, "square", 0.2); this.tone(660, 0.1, "square", 0.2, undefined, 0.1); this.tone(880, 0.2, "square", 0.2, undefined, 0.2); }
  door() { this.noise(0.5, 0.18, 320); this.tone(70, 0.5, "triangle", 0.14, 50); }
  locked() {
    // clean modern reader denial: two low sine beeps, no chiptune buzz
    this.tone(233, 0.13, "sine", 0.22);
    this.tone(185, 0.2, "sine", 0.22, undefined, 0.16);
  }
  cardBeep() {
    // access-granted chirp, straight out of a tidy office lobby
    this.tone(1318, 0.09, "sine", 0.18);
    this.tone(1760, 0.16, "sine", 0.18, undefined, 0.1);
  }
  explosion() { this.noise(0.8, 1, 420); this.tone(60, 0.7, "sine", 0.7, 28); }
  secret() { this.tone(523, 0.12, "square", 0.18); this.tone(784, 0.22, "square", 0.18, undefined, 0.12); }

  /* ----- soundtrack sequencer ----- */

  startMusic(trackId: TrackId) {
    if (!this.enabled || !this.musicEnabled) return;
    this.ensure();
    if (!this.ctx) return;
    if (this.musicTimer !== null && this.currentTrack === trackId) return;
    this.stopMusic();
    this.currentTrack = trackId;
    this.musicStep = 0;
    this.nextNoteTime = this.ctx.currentTime + 0.06;
    this.musicTimer = window.setInterval(() => this.scheduleMusic(), 25);
    this.scheduleMusic();
  }

  stopMusic() {
    if (this.musicTimer !== null) { clearInterval(this.musicTimer); this.musicTimer = null; }
    this.currentTrack = null;
  }

  private scheduleMusic() {
    if (!this.ctx || !this.currentTrack) return;
    const track = TRACKS[this.currentTrack];
    const stepDur = 60 / track.bpm / 4; // 16th notes
    while (this.nextNoteTime < this.ctx.currentTime + 0.14) {
      this.playStep(track, this.musicStep, this.nextNoteTime, stepDur);
      this.nextNoteTime += stepDur;
      this.musicStep = (this.musicStep + 1) % 64;
    }
  }

  private playStep(track: Track, step: number, t: number, stepDur: number) {
    const bar = Math.floor(step / 16);
    const inBar = step % 16;
    const chord = track.bars[bar] ?? 0;
    const root = track.rootMidi + chord;
    const vol = track.intensity;

    // palm-muted riff guitar
    const riffNote = track.riff[inBar];
    if (riffNote !== null && riffNote !== undefined) {
      this.guitar(midiFreq(root + riffNote), t, stepDur * 0.95, 0.2 * vol);
    }
    // power-chord stab on the downbeat and the "and" of 3
    if (inBar === 0 || inBar === 8) {
      this.guitar(midiFreq(root + 7), t, stepDur * 3.2, 0.13 * vol);
      this.guitar(midiFreq(root + 12), t, stepDur * 3.2, 0.1 * vol);
    }
    // bass follows the chord root in 8ths
    if (inBar % 2 === 0) {
      this.bass(midiFreq(root - 12), t, stepDur * 1.8, 0.24 * vol);
    }
    // lead line (32-step phrase, repeated)
    const leadNote = track.lead[step % 32];
    if (leadNote !== null && leadNote !== undefined) {
      this.lead(midiFreq(track.rootMidi + 12 + leadNote), t, stepDur * 2.6, 0.075 * vol);
    }
    // drums
    if (track.kick.includes(inBar)) this.kick(t, 0.55 * vol);
    if (track.snare.includes(inBar)) this.snare(t, 0.2 * vol);
    if (inBar % track.hatEvery === 0) {
      this.hat(t, (inBar % 4 === 2 ? 0.07 : 0.045) * vol, inBar === 14);
    }
    if (step === 0) this.crash(t, 0.12 * vol);
  }

  private guitar(freq: number, t: number, dur: number, vol: number) {
    if (!this.ctx || !this.guitarBus) return;
    const gn = this.ctx.createGain();
    gn.gain.setValueAtTime(vol, t);
    gn.gain.exponentialRampToValueAtTime(0.001, t + dur);
    gn.connect(this.guitarBus);
    for (const detune of [-7, 7]) {
      const o = this.ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = freq;
      o.detune.value = detune;
      const og = this.ctx.createGain();
      og.gain.value = 0.5;
      o.connect(og);
      og.connect(gn);
      o.start(t);
      o.stop(t + dur + 0.02);
    }
  }

  private bass(freq: number, t: number, dur: number, vol: number) {
    if (!this.ctx || !this.musicGain) return;
    const o = this.ctx.createOscillator();
    o.type = "triangle";
    o.frequency.value = freq;
    const gn = this.ctx.createGain();
    gn.gain.setValueAtTime(vol, t);
    gn.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(gn);
    gn.connect(this.musicGain);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private lead(freq: number, t: number, dur: number, vol: number) {
    if (!this.ctx || !this.leadBus) return;
    const o = this.ctx.createOscillator();
    o.type = "sawtooth";
    o.frequency.value = freq;
    const f = this.ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 2600;
    const gn = this.ctx.createGain();
    gn.gain.setValueAtTime(0.001, t);
    gn.gain.exponentialRampToValueAtTime(vol, t + 0.02);
    gn.gain.setValueAtTime(vol, t + Math.max(0.02, dur - 0.06));
    gn.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(f);
    f.connect(gn);
    gn.connect(this.leadBus);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private drumNoise(t: number, dur: number, vol: number, filterType: BiquadFilterType, freq: number) {
    if (!this.ctx || !this.musicGain || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = filterType;
    f.frequency.value = freq;
    const gn = this.ctx.createGain();
    gn.gain.setValueAtTime(vol, t);
    gn.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f);
    f.connect(gn);
    gn.connect(this.musicGain);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  private kick(t: number, vol: number) {
    if (!this.ctx || !this.musicGain) return;
    const o = this.ctx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.11);
    const gn = this.ctx.createGain();
    gn.gain.setValueAtTime(vol, t);
    gn.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    o.connect(gn);
    gn.connect(this.musicGain);
    o.start(t);
    o.stop(t + 0.2);
  }

  private snare(t: number, vol: number) {
    this.drumNoise(t, 0.13, vol, "bandpass", 1900);
    if (!this.ctx || !this.musicGain) return;
    const o = this.ctx.createOscillator();
    o.type = "triangle";
    o.frequency.value = 190;
    const gn = this.ctx.createGain();
    gn.gain.setValueAtTime(vol * 0.6, t);
    gn.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    o.connect(gn);
    gn.connect(this.musicGain);
    o.start(t);
    o.stop(t + 0.09);
  }

  private hat(t: number, vol: number, open: boolean) {
    this.drumNoise(t, open ? 0.22 : 0.045, vol, "highpass", 7500);
  }

  private crash(t: number, vol: number) {
    this.drumNoise(t, 0.9, vol, "highpass", 5200);
  }
}

/* ---------------- game setup ---------------- */

function freshSnapshot(): Snapshot {
  return { score: 0, kills: 0, health: 100, armor: 0, bullets: 50, shells: 0, cells: 0, weapons: [1], weapon: 1 };
}

function loadLevel(idx: number, snap: Snapshot, diff: Difficulty, runId: number): Game {
  const level = LEVELS[idx]!;
  const grid = level.map.map((row) => row.split(""));
  const mapH = grid.length;
  const mapW = grid[0]!.length;
  const enemies: Enemy[] = [];
  const pickups: Pickup[] = [];
  const barrels: Barrel[] = [];
  const doors: Door[] = [];
  let px = 1.5, py = 1.5, exitX = mapW - 1.5, exitY = 1.5;
  const hpMul = DIFF[diff].hpMul;
  for (let y = 0; y < mapH; y++) {
    for (let x = 0; x < mapW; x++) {
      const ch = grid[y]![x]!;
      const cx = x + 0.5, cy = y + 0.5;
      if (ch === "P") { px = cx; py = cy; grid[y]![x] = "."; }
      else if (ch === "X") { exitX = cx; exitY = cy; grid[y]![x] = "."; }
      else if (ch === "D" || ch === "L") { doors.push({ x, y, open: 0, locked: ch === "L", msgCd: 0 }); }
      else if (ch === "z" || ch === "i" || ch === "p" || ch === "b" || ch === "C" || ch === "f") {
        const kind: EnemyKind =
          ch === "z" ? "zombie" : ch === "i" ? "imp" : ch === "p" ? "pinky" :
          ch === "b" ? "baron" : ch === "C" ? "caco" : "soul";
        const st = ENEMY_STATS[kind];
        enemies.push({
          x: cx, y: cy, kind, hp: Math.round(st.hp * hpMul), maxHp: Math.round(st.hp * hpMul),
          state: "idle", alerted: false, attackCd: 0.5 + Math.random(), painT: 0, deathT: 0,
          walkPhase: Math.random() * 6, strafeDir: Math.random() < 0.5 ? -1 : 1, strafeT: 0, target: null,
        });
        grid[y]![x] = ".";
      } else if (ch === "o") { barrels.push({ x: cx, y: cy, hp: 20, dead: false }); grid[y]![x] = "."; }
      else if ("hmvaswckge".includes(ch)) {
        const kind: PickupKind =
          ch === "h" ? "stimpack" : ch === "m" ? "medkit" : ch === "v" ? "armor" :
          ch === "a" ? "bullets" : ch === "s" ? "shells" : ch === "w" ? "shotgun" :
          ch === "c" ? "chaingun" : ch === "g" ? "plasma" : ch === "e" ? "cells" : "key";
        pickups.push({ x: cx, y: cy, kind, taken: false });
        grid[y]![x] = ".";
      }
    }
  }
  return {
    levelIdx: idx, grid, mapW, mapH, px, py, angle: 0,
    health: snap.health, armor: snap.armor, bullets: snap.bullets, shells: snap.shells, cells: snap.cells,
    weapons: new Set(snap.weapons), weapon: snap.weapon, hasKey: false,
    enemies, pickups, barrels, particles: [], projectiles: [], doors, exitX, exitY,
    score: snap.score, kills: snap.kills,
    totalEnemies: enemies.length, itemsGot: 0, totalItems: pickups.length,
    levelKills: 0, levelItems: 0, levelTime: 0, totalTime: 0,
    fireCd: 0, recoil: 0, muzzle: 0, bobPhase: 0, bobAmt: 0, weaponRaise: 1,
    hurtFlash: 0, pickupFlash: 0, pickupFlashColor: "232,196,90", deathT: 0,
    message: "", messageT: 0, banner: level.name, bannerT: 2.6,
    automap: false, visited: new Set<string>(), snapshot: { ...snap, weapons: [...snap.weapons] }, runId,
  };
}

function cellAt(g: Game, x: number, y: number): string {
  const ix = Math.floor(x), iy = Math.floor(y);
  if (ix < 0 || iy < 0 || ix >= g.mapW || iy >= g.mapH) return "#";
  return g.grid[iy]![ix]!;
}

function isSolid(g: Game, x: number, y: number): boolean {
  const ch = cellAt(g, x, y);
  if (ch === "#") return true;
  if (ch === "D" || ch === "L") {
    const door = g.doors.find((d) => d.x === Math.floor(x) && d.y === Math.floor(y));
    return !door || door.open < 0.72;
  }
  return false;
}

function canStand(g: Game, x: number, y: number, r: number): boolean {
  return (
    !isSolid(g, x - r, y - r) && !isSolid(g, x + r, y - r) &&
    !isSolid(g, x - r, y + r) && !isSolid(g, x + r, y + r) &&
    !isSolid(g, x, y)
  );
}

function moveEntity(g: Game, e: { x: number; y: number }, dx: number, dy: number, r: number) {
  if (canStand(g, e.x + dx, e.y, r)) e.x += dx;
  if (canStand(g, e.x, e.y + dy, r)) e.y += dy;
}

interface RayHit { dist: number; side: number; mapX: number; mapY: number; wallX: number; ch: string }

function castRay(g: Game, ox: number, oy: number, dx: number, dy: number): RayHit {
  let mapX = Math.floor(ox), mapY = Math.floor(oy);
  const deltaX = dx === 0 ? 1e30 : Math.abs(1 / dx);
  const deltaY = dy === 0 ? 1e30 : Math.abs(1 / dy);
  const stepX = dx < 0 ? -1 : 1;
  const stepY = dy < 0 ? -1 : 1;
  let sideX = dx < 0 ? (ox - mapX) * deltaX : (mapX + 1 - ox) * deltaX;
  let sideY = dy < 0 ? (oy - mapY) * deltaY : (mapY + 1 - oy) * deltaY;
  let side = 0;
  for (let i = 0; i < 64; i++) {
    if (sideX < sideY) { sideX += deltaX; mapX += stepX; side = 0; }
    else { sideY += deltaY; mapY += stepY; side = 1; }
    if (mapX < 0 || mapY < 0 || mapX >= g.mapW || mapY >= g.mapH) break;
    const ch = g.grid[mapY]![mapX]!;
    if (ch === "#") break;
    if (ch === "D" || ch === "L") {
      const door = g.doors.find((d) => d.x === mapX && d.y === mapY);
      if (!door || door.open < 0.95) break;
    }
  }
  const dist = side === 0 ? sideX - deltaX : sideY - deltaY;
  const wallXRaw = side === 0 ? oy + dist * dy : ox + dist * dx;
  const wallX = wallXRaw - Math.floor(wallXRaw);
  const ch = mapX >= 0 && mapY >= 0 && mapX < g.mapW && mapY < g.mapH ? g.grid[mapY]![mapX]! : "#";
  return { dist: Math.max(0.0001, dist), side, mapX, mapY, wallX, ch };
}

function hasLOS(g: Game, x0: number, y0: number, x1: number, y1: number): boolean {
  const dx = x1 - x0, dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.001) return true;
  const hit = castRay(g, x0, y0, dx / dist, dy / dist);
  return hit.dist >= dist - 0.15;
}

/* ---------------- particles ---------------- */

function spawnParticles(
  g: Game, x: number, y: number, z: number, n: number,
  colors: string[], speed: number, size: number, grav: number, life = 0.55,
) {
  for (let i = 0; i < n; i++) {
    if (g.particles.length > 420) return;
    const ang = Math.random() * Math.PI * 2;
    const sp = speed * (0.3 + Math.random() * 0.9);
    g.particles.push({
      x, y, z: z + (Math.random() - 0.5) * 0.25,
      vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp,
      vz: (Math.random() - 0.25) * speed * 1.5,
      life: life * (0.5 + Math.random()), maxLife: life,
      color: colors[Math.floor(Math.random() * colors.length)] ?? colors[0]!,
      size: size * (0.6 + Math.random() * 0.9), grav,
    });
  }
}
const BLOOD = ["#a8160f", "#c22a1a", "#7a100a", "#d42a1a"];
const SPARKS = ["#e8c45a", "#fff3c4", "#c9a83d"];
const FIRE = ["#ff7a2a", "#e85d1e", "#ffc45a", "#8a8a8a"];

function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/* ---------------- app ---------------- */

interface FinalStats { score: number; kills: number; level: number; won: boolean; time: number }
interface InterStats { kills: number; totalEnemies: number; items: number; totalItems: number; time: number; bonus: number; score: number }

export function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const gameRef = useRef<Game>(loadLevel(0, freshSnapshot(), "normal", 0));
  const screenRef = useRef<Screen>("menu");
  const diffRef = useRef<Difficulty>("normal");
  const soundRef = useRef<SoundEngine>(new SoundEngine());
  const inputRef = useRef({ keys: new Set<string>(), joyX: 0, joyY: 0, firing: false, queuedShot: false, lookId: -1, lookButton: -1, lastX: 0, lastY: 0 });
  const timeRef = useRef(0);

  const [screen, setScreenState] = useState<Screen>("menu");
  const [difficulty, setDifficulty] = useState<Difficulty>("normal");
  const [soundOn, setSoundOn] = useState(() => {
    try { return window.localStorage.getItem("doom-sound-on") !== "0"; } catch { return true; }
  });
  const [musicOn, setMusicOn] = useState(() => {
    try { return window.localStorage.getItem("doom-music-on") !== "0"; } catch { return true; }
  });
  const [playingTrack, setPlayingTrack] = useState<TrackId | null>(null);
  const [nowPlaying, setNowPlaying] = useState<string | null>(null);
  const desiredTrackRef = useRef<TrackId | null>(null);
  const nowPlayingTimer = useRef<number | null>(null);
  const [weaponUi, setWeaponUi] = useState<{ weapon: WeaponId; owned: WeaponId[] }>({ weapon: 1, owned: [1] });
  const [finalStats, setFinalStats] = useState<FinalStats | null>(null);
  const [interStats, setInterStats] = useState<InterStats | null>(null);
  const [playerName, setPlayerName] = useState("DOOMGUY");
  const [submittedRun, setSubmittedRun] = useState(-1);
  const [submitError, setSubmitError] = useState("");
  const [knob, setKnob] = useState({ x: 0, y: 0, active: false });

  const queryClient = useQueryClient();
  const scores = useQuery({ queryKey: ["scores"], queryFn: () => api.listScores({ limit: 10 }) });
  const submit = useMutation({
    mutationFn: (args: { name: string; score: number; kills: number; level: number; difficulty: Difficulty; won: boolean }) =>
      api.submitScore(args),
    onSuccess: () => {
      setSubmittedRun(gameRef.current.runId);
      setSubmitError("");
      void queryClient.invalidateQueries({ queryKey: ["scores"] });
    },
    onError: (e) => setSubmitError(e instanceof Error ? e.message : "Could not save score."),
  });

  const setScreen = useCallback((s: Screen) => {
    screenRef.current = s;
    setScreenState(s);
  }, []);

  const syncWeaponUi = useCallback(() => {
    const g = gameRef.current;
    setWeaponUi({ weapon: g.weapon, owned: [...g.weapons].sort() as WeaponId[] });
  }, []);

  const say = useCallback((g: Game, msg: string) => {
    g.message = msg;
    g.messageT = 2.6;
  }, []);

  /* ----- soundtrack control ----- */

  // Sync persisted sound/music preferences into the engine on first mount.
  useEffect(() => {
    soundRef.current.enabled = soundOn;
    soundRef.current.musicEnabled = musicOn;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const requestMusic = useCallback((track: TrackId | null, announce = false, defer = false) => {
    desiredTrackRef.current = track;
    setPlayingTrack(track);
    const snd = soundRef.current;
    if (track && !defer && snd.enabled && snd.musicEnabled) {
      snd.ensure();
      snd.startMusic(track);
      if (announce) {
        setNowPlaying(`♪ ${TRACKS[track].title.toUpperCase()} — ${TRACKS[track].where.toUpperCase()}`);
        if (nowPlayingTimer.current !== null) window.clearTimeout(nowPlayingTimer.current);
        nowPlayingTimer.current = window.setTimeout(() => setNowPlaying(null), 3000);
      }
    } else if (!track) {
      snd.stopMusic();
      setNowPlaying(null);
    }
  }, []);

  const persistPref = (key: string, on: boolean) => {
    try { window.localStorage.setItem(key, on ? "1" : "0"); } catch { /* private mode */ }
  };

  const toggleSound = () => {
    const snd = soundRef.current;
    const next = !soundOn;
    snd.enabled = next;
    setSoundOn(next);
    persistPref("doom-sound-on", next);
    if (!next) snd.stopMusic();
    else {
      snd.ensure();
      if (desiredTrackRef.current) requestMusic(desiredTrackRef.current, false, screenRef.current === "paused");
    }
  };

  const toggleMusic = () => {
    const snd = soundRef.current;
    const next = !musicOn;
    snd.musicEnabled = next;
    setMusicOn(next);
    persistPref("doom-music-on", next);
    if (!next) {
      snd.stopMusic();
      setNowPlaying(null);
    } else {
      snd.ensure();
      const track = desiredTrackRef.current
        ?? (screenRef.current === "playing" || screenRef.current === "paused"
          ? LEVEL_TRACKS[gameRef.current.levelIdx]!
          : "menu");
      requestMusic(track, screenRef.current === "playing", screenRef.current === "paused");
    }
  };

  const previewTrack = (track: TrackId) => {
    const snd = soundRef.current;
    if (desiredTrackRef.current === track && snd.currentTrack === track) {
      requestMusic(null);
      return;
    }
    // Pressing play means "I want to hear this" — turn sound + music on.
    if (!soundOn) { snd.enabled = true; setSoundOn(true); persistPref("doom-sound-on", true); }
    if (!musicOn) { snd.musicEnabled = true; setMusicOn(true); persistPref("doom-music-on", true); }
    snd.ensure();
    requestMusic(track);
  };

  /* ----- run control ----- */

  const startRun = useCallback((diff: Difficulty) => {
    diffRef.current = diff;
    const runId = gameRef.current.runId + 1;
    gameRef.current = loadLevel(0, freshSnapshot(), diff, runId);
    inputRef.current.firing = false;
    inputRef.current.keys.clear();
    setFinalStats(null);
    setInterStats(null);
    setSubmitError("");
    syncWeaponUi();
    soundRef.current.ensure();
    requestMusic(LEVEL_TRACKS[0]!, true);
    setScreen("playing");
  }, [requestMusic, setScreen, syncWeaponUi]);

  const retryLevel = useCallback(() => {
    const g = gameRef.current;
    const idx = g.levelIdx;
    const snap = g.snapshot;
    const totalTime = g.totalTime - g.levelTime;
    gameRef.current = loadLevel(idx, snap, diffRef.current, g.runId + 1);
    gameRef.current.totalTime = Math.max(0, totalTime);
    inputRef.current.firing = false;
    setFinalStats(null);
    syncWeaponUi();
    requestMusic(LEVEL_TRACKS[idx]!, true);
    setScreen("playing");
  }, [requestMusic, setScreen, syncWeaponUi]);

  const nextLevel = useCallback(() => {
    const g = gameRef.current;
    const snap: Snapshot = {
      score: g.score, kills: g.kills,
      health: Math.max(g.health, 30), armor: g.armor,
      bullets: Math.max(g.bullets, 20), shells: g.shells, cells: g.cells,
      weapons: [...g.weapons], weapon: g.weapon,
    };
    const totalTime = g.totalTime;
    gameRef.current = loadLevel(g.levelIdx + 1, snap, diffRef.current, g.runId);
    gameRef.current.totalTime = totalTime;
    inputRef.current.firing = false;
    syncWeaponUi();
    requestMusic(LEVEL_TRACKS[gameRef.current.levelIdx]!, true);
    setScreen("playing");
  }, [requestMusic, setScreen, syncWeaponUi]);

  const quitToMenu = useCallback(() => {
    gameRef.current = loadLevel(0, freshSnapshot(), diffRef.current, gameRef.current.runId);
    inputRef.current.firing = false;
    requestMusic("menu");
    setScreen("menu");
  }, [requestMusic, setScreen]);

  const pauseGame = useCallback(() => {
    if (screenRef.current !== "playing") return;
    soundRef.current.stopMusic();
    inputRef.current.firing = false;
    inputRef.current.lookId = -1;
    inputRef.current.lookButton = -1;
    setScreen("paused");
  }, [setScreen]);

  const resumeGame = useCallback(() => {
    requestMusic(desiredTrackRef.current ?? LEVEL_TRACKS[gameRef.current.levelIdx]!);
    setScreen("playing");
  }, [requestMusic, setScreen]);

  /* ----- combat ----- */

  const damagePlayer = useCallback((g: Game, raw: number) => {
    if (g.health <= 0) return;
    let dmg = raw * DIFF[diffRef.current].dmgMul;
    if (g.armor > 0) {
      const absorbed = Math.min(g.armor, dmg / 3);
      g.armor -= absorbed;
      dmg -= absorbed;
    }
    g.health -= dmg;
    g.hurtFlash = Math.min(1, g.hurtFlash + 0.55);
    soundRef.current.hurt();
    if (g.health <= 0) {
      g.health = 0;
      g.deathT = 0.0001;
      inputRef.current.firing = false;
    }
  }, []);

  const explodeBarrel = useCallback((g: Game, b: Barrel) => {
    if (b.dead) return;
    b.dead = true;
    soundRef.current.explosion();
    spawnParticles(g, b.x, b.y, 0.4, 46, FIRE, 3.2, 0.07, 1.6, 0.8);
    g.muzzle = Math.max(g.muzzle, 0.12);
    const R = 2.3;
    for (const e of g.enemies) {
      if (e.state === "dead") continue;
      const d = Math.hypot(e.x - b.x, e.y - b.y);
      if (d < R) hurtEnemyRef.current(g, e, 90 * (1 - d / R) + 25);
    }
    const pd = Math.hypot(g.px - b.x, g.py - b.y);
    if (pd < R) damagePlayer(g, 55 * (1 - pd / R) + 8);
    for (const other of g.barrels) {
      if (!other.dead && other !== b && Math.hypot(other.x - b.x, other.y - b.y) < R) {
        other.hp -= 60;
        if (other.hp <= 0) explodeBarrel(g, other);
      }
    }
  }, [damagePlayer]);

  const hurtEnemy = useCallback((g: Game, e: Enemy, dmg: number, source: Enemy | null = null) => {
    if (e.state === "dead") return;
    e.hp -= dmg;
    e.alerted = true;
    // classic DOOM infighting: turn on the demon that hurt you
    if (source && source !== e && source.state !== "dead") e.target = source;
    spawnParticles(g, e.x, e.y, 0.55, e.hp <= 0 ? 34 : 9, BLOOD, 1.7, 0.045, 3.2, 0.6);
    if (e.hp <= 0) {
      e.state = "dead";
      e.deathT = 0;
      g.kills++;
      g.levelKills++;
      const pts = Math.round(ENEMY_STATS[e.kind].score * DIFF[diffRef.current].scoreMul);
      g.score += pts;
      soundRef.current.demonDie(e.kind);
      if (e.kind === "baron") say(g, "THE BARON OF HELL IS DEAD!");
      if (e.kind === "caco") say(g, "Cacodemon down.");
    } else {
      soundRef.current.demonHit();
      if (Math.random() < 0.55) { e.state = "pain"; e.painT = 0.28; }
      else if (e.state === "idle") e.state = "chase";
    }
  }, [say]);
  const hurtEnemyRef = useRef(hurtEnemy);
  hurtEnemyRef.current = hurtEnemy;

  const switchWeapon = useCallback((id: WeaponId) => {
    const g = gameRef.current;
    if (!g.weapons.has(id) || g.weapon === id) return;
    g.weapon = id;
    g.fireCd = Math.max(g.fireCd, 0.22);
    g.recoil = 0.5;
    g.weaponRaise = 1;
    soundRef.current.tone(500, 0.07, "square", 0.14, 800);
    syncWeaponUi();
  }, [syncWeaponUi]);

  const shoot = useCallback((g: Game) => {
    const w = WEAPONS[g.weapon];
    const ammo = ammoOf(g, g.weapon);
    if (ammo <= 0) {
      soundRef.current.empty();
      g.fireCd = 0.3;
      say(g, `NO ${w.ammo.toUpperCase()}!`);
      // auto-switch to something loaded
      const alt = ([4, 3, 2, 1] as WeaponId[]).find(
        (id) => g.weapons.has(id) && ammoOf(g, id) > 0,
      );
      if (alt) switchWeapon(alt);
      return;
    }
    if (w.ammo === "bullets") g.bullets--; else if (w.ammo === "shells") g.shells--; else g.cells--;
    g.fireCd = w.rate;
    g.muzzle = 0.07;
    g.recoil = 1;
    soundRef.current.shoot(g.weapon);
    if (g.weapon === 4) {
      // plasma gun: a fast blue bolt, not hitscan
      const ang = g.angle + (Math.random() - 0.5) * 0.012;
      g.projectiles.push({
        x: g.px + Math.cos(ang) * 0.3, y: g.py + Math.sin(ang) * 0.3,
        vx: Math.cos(ang) * 10, vy: Math.sin(ang) * 10,
        dmg: w.dmg[0] + Math.random() * (w.dmg[1] - w.dmg[0]),
        life: 3, kind: "plasma", owner: null, friendly: true,
      });
    }
    // gunfire wakes the neighbourhood
    for (const e of g.enemies) {
      if (e.state !== "dead" && Math.hypot(e.x - g.px, e.y - g.py) < 8 && hasLOS(g, g.px, g.py, e.x, e.y)) {
        if (!e.alerted) { e.alerted = true; soundRef.current.growl(e.kind); }
      }
    }
    if (g.weapon === 4) return;
    for (let p = 0; p < w.pellets; p++) {
      const ang = g.angle + (Math.random() - 0.5) * 2 * w.spread * 8;
      const dx = Math.cos(ang), dy = Math.sin(ang);
      const wall = castRay(g, g.px, g.py, dx, dy);
      let bestT = wall.dist;
      let bestEnemy: Enemy | null = null;
      let bestBarrel: Barrel | null = null;
      for (const e of g.enemies) {
        if (e.state === "dead") continue;
        const rx = e.x - g.px, ry = e.y - g.py;
        const t = rx * dx + ry * dy;
        if (t < 0.25 || t > bestT) continue;
        const perp = Math.abs(rx * dy - ry * dx);
        if (perp < ENEMY_STATS[e.kind].radius + 0.06) { bestT = t; bestEnemy = e; bestBarrel = null; }
      }
      for (const b of g.barrels) {
        if (b.dead) continue;
        const rx = b.x - g.px, ry = b.y - g.py;
        const t = rx * dx + ry * dy;
        if (t < 0.25 || t > bestT) continue;
        const perp = Math.abs(rx * dy - ry * dx);
        if (perp < 0.34) { bestT = t; bestBarrel = b; bestEnemy = null; }
      }
      const dmg = w.dmg[0] + Math.random() * (w.dmg[1] - w.dmg[0]);
      if (bestEnemy) {
        const falloff = g.weapon === 2 ? Math.max(0.35, 1 - bestT / 14) : 1;
        hurtEnemy(g, bestEnemy, dmg * falloff);
      } else if (bestBarrel) {
        bestBarrel.hp -= dmg;
        spawnParticles(g, bestBarrel.x, bestBarrel.y, 0.4, 4, SPARKS, 1.2, 0.03, 2.5, 0.35);
        if (bestBarrel.hp <= 0) explodeBarrel(g, bestBarrel);
      } else {
        // bullet chewing into the wall
        spawnParticles(g, g.px + dx * bestT, g.py + dy * bestT, 0.55, 3, SPARKS, 0.9, 0.028, 2.2, 0.3);
      }
    }
  }, [explodeBarrel, hurtEnemy, say, switchWeapon]);

  const completeLevel = useCallback((g: Game) => {
    const timeBonus = Math.max(0, Math.round(300 - g.levelTime * 2));
    const bonus = Math.round((500 + g.health * 2 + timeBonus) * DIFF[diffRef.current].scoreMul);
    g.score += bonus;
    requestMusic("menu");
    soundRef.current.secret();
    inputRef.current.firing = false;
    if (g.levelIdx >= LEVELS.length - 1) {
      setFinalStats({ score: Math.round(g.score), kills: g.kills, level: g.levelIdx + 1, won: true, time: g.totalTime });
      setScreen("victory");
    } else {
      setInterStats({
        kills: g.levelKills, totalEnemies: g.totalEnemies,
        items: g.levelItems, totalItems: g.totalItems,
        time: g.levelTime, bonus, score: Math.round(g.score),
      });
      setScreen("intermission");
    }
  }, [requestMusic, setScreen]);

  const applyPickup = useCallback((g: Game, p: Pickup): boolean => {
    const snd = soundRef.current;
    switch (p.kind) {
      case "stimpack":
        if (g.health >= 100) return false;
        g.health = Math.min(100, g.health + 10); say(g, "Picked up a stimpack."); break;
      case "medkit":
        if (g.health >= 100) return false;
        g.health = Math.min(100, g.health + 25); say(g, "Picked up a medkit."); break;
      case "armor":
        if (g.armor >= 100) return false;
        g.armor = Math.min(100, g.armor + 50); say(g, "Picked up armor."); break;
      case "bullets":
        if (g.bullets >= 200) return false;
        g.bullets = Math.min(200, g.bullets + 20); say(g, "Picked up a clip."); break;
      case "shells":
        if (g.shells >= 50) return false;
        g.shells = Math.min(50, g.shells + 8); say(g, "Picked up shotgun shells."); break;
      case "cells":
        if (g.cells >= 300) return false;
        g.cells = Math.min(300, g.cells + 40); say(g, "Picked up an energy cell."); break;
      case "plasma":
        g.weapons.add(4); g.cells = Math.min(300, g.cells + 40);
        say(g, "You got the plasma gun!"); snd.weaponPickup(); switchWeapon(4); break;
      case "shotgun":
        g.weapons.add(2); g.shells = Math.min(50, g.shells + 8);
        say(g, "You got the shotgun!"); snd.weaponPickup(); switchWeapon(2); break;
      case "chaingun":
        g.weapons.add(3); g.bullets = Math.min(200, g.bullets + 40);
        say(g, "You got the chaingun!"); snd.weaponPickup(); switchWeapon(3); break;
      case "key":
        g.hasKey = true; say(g, "Picked up a UniFi key card."); snd.cardBeep(); break;
    }
    if (p.kind !== "shotgun" && p.kind !== "chaingun" && p.kind !== "plasma" && p.kind !== "key") snd.pickup();
    g.pickupFlashColor = p.kind === "key" ? "64,156,255" : "232,196,90";
    g.pickupFlash = 0.5;
    g.itemsGot++;
    g.levelItems++;
    g.score += 25;
    return true;
  }, [say, switchWeapon]);

  /* ----- simulation ----- */

  const update = useCallback((dt: number) => {
    const g = gameRef.current;
    const input = inputRef.current;
    timeRef.current += dt;
    if (g.messageT > 0) g.messageT -= dt;
    if (g.bannerT > 0) g.bannerT -= dt;
    g.hurtFlash = Math.max(0, g.hurtFlash - dt * 1.8);
    g.pickupFlash = Math.max(0, g.pickupFlash - dt * 2.2);
    g.muzzle = Math.max(0, g.muzzle - dt);
    g.recoil = Math.max(0, g.recoil - dt * 7);
    g.weaponRaise = Math.max(0, g.weaponRaise - dt * 3.2);
    g.fireCd -= dt;

    if (screenRef.current === "menu") {
      g.angle += dt * 0.14;
      return;
    }
    if (screenRef.current !== "playing") return;

    g.levelTime += dt;
    g.totalTime += dt;

    if (g.health <= 0) {
      g.deathT += dt;
      if (g.deathT > 1.4) {
        requestMusic(null);
        setFinalStats({ score: Math.round(g.score), kills: g.kills, level: g.levelIdx + 1, won: false, time: g.totalTime });
        setScreen("dead");
      }
      return;
    }

    /* player movement */
    const keys = input.keys;
    let fwd = 0, strafe = 0;
    if (keys.has("w") || keys.has("arrowup")) fwd += 1;
    if (keys.has("s") || keys.has("arrowdown")) fwd -= 1;
    if (keys.has("a")) strafe -= 1;
    if (keys.has("d")) strafe += 1;
    if (keys.has("arrowleft") || keys.has("q")) g.angle -= 2.4 * dt;
    if (keys.has("arrowright")) g.angle += 2.4 * dt;
    fwd += -input.joyY;
    strafe += input.joyX;
    const mag = Math.hypot(fwd, strafe);
    if (mag > 1) { fwd /= mag; strafe /= mag; }
    const running = keys.has("shift");
    const speed = (running ? 5.1 : 3.4) * dt;
    const cos = Math.cos(g.angle), sin = Math.sin(g.angle);
    const dx = (cos * fwd - sin * strafe) * speed;
    const dy = (sin * fwd + cos * strafe) * speed;
    const player = { x: g.px, y: g.py };
    moveEntity(g, player, dx, dy, 0.22);
    g.px = player.x; g.py = player.y;
    const moving = Math.min(1, Math.hypot(fwd, strafe));
    g.bobAmt += (moving - g.bobAmt) * Math.min(1, dt * 8);
    g.bobPhase += dt * (running ? 11 : 8) * moving;

    if ((input.firing || input.queuedShot || keys.has(" ") || keys.has("control")) && g.fireCd <= 0) { input.queuedShot = false; shoot(g); }

    /* doors */
    for (const door of g.doors) {
      door.msgCd = Math.max(0, door.msgCd - dt);
      const dcx = door.x + 0.5, dcy = door.y + 0.5;
      const pd = Math.hypot(g.px - dcx, g.py - dcy);
      const enemyNear = g.enemies.some(
        (e) => e.state !== "dead" && e.alerted && Math.hypot(e.x - dcx, e.y - dcy) < 1.15,
      );
      let target = 0;
      if (pd < 1.4 || enemyNear) {
        if (door.locked && !g.hasKey && pd < 1.4) {
          if (door.msgCd <= 0) {
            say(g, "You need a UniFi key card.");
            soundRef.current.locked();
            door.msgCd = 2.2;
          }
        } else {
          target = 1;
          if (door.open === 0) {
            if (door.locked && pd < 1.4) {
              soundRef.current.cardBeep();
              say(g, "Access granted.");
            }
            soundRef.current.door();
          }
        }
      }
      if (target === 1) door.open = Math.min(1, door.open + dt * 1.7);
      else if (pd > 1.1 && !enemyNear) door.open = Math.max(0, door.open - dt * 1.7);
    }

    /* pickups */
    for (const p of g.pickups) {
      if (p.taken) continue;
      if (Math.hypot(g.px - p.x, g.py - p.y) < 0.5) {
        if (applyPickup(g, p)) p.taken = true;
      }
    }

    /* exit */
    if (Math.hypot(g.px - g.exitX, g.py - g.exitY) < 0.55) {
      completeLevel(g);
      return;
    }

    /* enemies */
    for (const e of g.enemies) {
      if (e.state === "dead") { e.deathT += dt; continue; }
      // infighting target dies -> back to hunting the player
      if (e.target && e.target.state === "dead") e.target = null;
      const tx = e.target ? e.target.x : g.px;
      const ty = e.target ? e.target.y : g.py;
      const distP = Math.hypot(g.px - e.x, g.py - e.y);
      const distT = Math.hypot(tx - e.x, ty - e.y);
      const losPlayer = distP < 11 && hasLOS(g, e.x, e.y, g.px, g.py);
      const los = distT < 11 && hasLOS(g, e.x, e.y, tx, ty);
      if (!e.alerted && losPlayer && distP < 9) {
        e.alerted = true;
        soundRef.current.growl(e.kind);
      }
      if (e.state === "pain") {
        e.painT -= dt;
        if (e.painT <= 0) e.state = "chase";
        continue;
      }
      if (!e.alerted) { e.state = "idle"; continue; }
      e.state = "chase";
      e.attackCd -= dt;
      const st = ENEMY_STATS[e.kind];
      const angTo = Math.atan2(ty - e.y, tx - e.x);
      const fire = (kind: Projectile["kind"], speed: number, dmg: number, spread = 0) => {
        g.projectiles.push({
          x: e.x, y: e.y,
          vx: Math.cos(angTo + spread) * speed, vy: Math.sin(angTo + spread) * speed,
          dmg, life: 4, kind, owner: e, friendly: false,
        });
      };

      // ranged attacks
      if (los && e.attackCd <= 0 && distT > 1.25) {
        if (e.kind === "imp" && Math.random() < 0.75) {
          e.attackCd = 1.5 + Math.random() * 0.9;
          fire("fireball", 4.6, 10 + Math.random() * 10);
          soundRef.current.fireball();
        } else if (e.kind === "zombie") {
          e.attackCd = 1.3 + Math.random();
          fire("bullet", 10, 5 + Math.random() * 7, (Math.random() - 0.5) * 0.09);
          soundRef.current.noise(0.12, 0.3, 1600);
        } else if (e.kind === "caco") {
          e.attackCd = 1.6 + Math.random() * 0.8;
          fire("plasma", 5.2, 12 + Math.random() * 12);
          soundRef.current.fireball();
        } else if (e.kind === "baron") {
          e.attackCd = 1.7 + Math.random() * 0.7;
          fire("plasma", 5.4, 16 + Math.random() * 14, -0.06);
          fire("plasma", 5.4, 16 + Math.random() * 14, 0.06);
          soundRef.current.fireball();
        }
      }
      // melee (lost souls charge-bite)
      const meleeRange = e.kind === "soul" ? 0.95 : 1.15;
      if (distT < meleeRange && e.attackCd <= 0) {
        e.attackCd = 0.85 + Math.random() * 0.4;
        const dmg = st.melee * (0.6 + Math.random() * 0.8);
        if (e.target) hurtEnemy(g, e.target, dmg, e);
        else damagePlayer(g, dmg);
        e.walkPhase += 2;
      }
      // move toward target (with a little strafing so they don't queue up)
      if (distT > 0.62) {
        e.strafeT -= dt;
        if (e.strafeT <= 0) { e.strafeT = 0.7 + Math.random(); e.strafeDir = Math.random() < 0.5 ? -1 : 1; }
        const weave = e.kind === "pinky" || e.kind === "soul" ? 0.12 : 0.3;
        const moveAng = angTo + Math.sin(timeRef.current * 2.1 + e.walkPhase) * weave * e.strafeDir;
        const sp = st.speed * dt * (los ? 1 : 0.75);
        const before = { x: e.x, y: e.y };
        moveEntity(g, e, Math.cos(moveAng) * sp, Math.sin(moveAng) * sp, st.radius * 0.8);
        if (Math.hypot(e.x - before.x, e.y - before.y) < sp * 0.25) {
          // blocked: slide sideways along the wall
          moveEntity(g, e, Math.cos(angTo + Math.PI / 2) * sp * e.strafeDir, Math.sin(angTo + Math.PI / 2) * sp * e.strafeDir, st.radius * 0.8);
        }
        e.walkPhase += dt * 7;
      }
      // separation
      for (const o of g.enemies) {
        if (o === e || o.state === "dead") continue;
        const d = Math.hypot(e.x - o.x, e.y - o.y);
        if (d > 0.001 && d < 0.55) {
          e.x += ((e.x - o.x) / d) * (0.55 - d) * 0.4;
          e.y += ((e.y - o.y) / d) * (0.55 - d) * 0.4;
        }
      }
    }

    /* projectiles */
    for (const pr of g.projectiles) {
      pr.life -= dt;
      const steps = 4;
      for (let i = 0; i < steps && pr.life > 0; i++) {
        pr.x += (pr.vx * dt) / steps;
        pr.y += (pr.vy * dt) / steps;
        if (isSolid(g, pr.x, pr.y)) {
          spawnParticles(g, pr.x, pr.y, 0.55, 5,
            pr.kind === "plasma" ? ["#4dd8ff", "#7ac74d"] : FIRE, 1.1, 0.035, 1.5, 0.35);
          pr.life = 0;
          break;
        }
        if (pr.friendly) {
          // player's plasma bolt
          let hit = false;
          for (const e of g.enemies) {
            if (e.state === "dead") continue;
            if (Math.hypot(e.x - pr.x, e.y - pr.y) < ENEMY_STATS[e.kind].radius + 0.14) {
              hurtEnemy(g, e, pr.dmg);
              hit = true;
              break;
            }
          }
          if (!hit) {
            for (const b of g.barrels) {
              if (!b.dead && Math.hypot(b.x - pr.x, b.y - pr.y) < 0.36) {
                b.hp -= pr.dmg;
                if (b.hp <= 0) explodeBarrel(g, b);
                hit = true;
                break;
              }
            }
          }
          if (hit) { pr.life = 0; break; }
        } else {
          if (Math.hypot(g.px - pr.x, g.py - pr.y) < 0.36) {
            damagePlayer(g, pr.dmg);
            pr.life = 0;
            break;
          }
          // stray demon fire hits other demons -> infighting
          let hit = false;
          for (const e of g.enemies) {
            if (e.state === "dead" || e === pr.owner) continue;
            if (Math.hypot(e.x - pr.x, e.y - pr.y) < ENEMY_STATS[e.kind].radius + 0.1) {
              hurtEnemy(g, e, pr.dmg, pr.owner);
              hit = true;
              break;
            }
          }
          if (hit) { pr.life = 0; break; }
        }
      }
    }
    g.projectiles = g.projectiles.filter((p) => p.life > 0);

    /* particles */
    for (const pt of g.particles) {
      pt.life -= dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.z += pt.vz * dt;
      pt.vz -= pt.grav * dt;
      if (pt.z < 0.02) { pt.z = 0.02; pt.vz = 0; pt.vx *= 0.7; pt.vy *= 0.7; }
    }
    g.particles = g.particles.filter((pt) => pt.life > 0);

    /* automap exploration */
    const pcx = Math.floor(g.px), pcy = Math.floor(g.py);
    for (let yy = pcy - 2; yy <= pcy + 2; yy++) {
      for (let xx = pcx - 2; xx <= pcx + 2; xx++) {
        g.visited.add(`${xx},${yy}`);
      }
    }
  }, [applyPickup, completeLevel, damagePlayer, explodeBarrel, hurtEnemy, requestMusic, say, setScreen, shoot]);

  /* ----- rendering ----- */

  const draw = useCallback((ctx: CanvasRenderingContext2D, W: number, H: number) => {
    const g = gameRef.current;
    const t = timeRef.current;
    const hudH = Math.round(Math.min(78, Math.max(50, H * 0.17)));
    const viewH = H - hudH;
    const deathSink = g.health <= 0 ? Math.min(1, g.deathT) * viewH * 0.32 : 0;
    const horizon = viewH / 2 + deathSink + g.recoil * 3;
    const s = Math.min(1.25, Math.max(0.62, W / 680));

    /* ceiling + floor: true textured floor casting at half resolution,
       the way the original engine drew them */
    const dirX = Math.cos(g.angle), dirY = Math.sin(g.angle);
    const planeLen = 0.66 * Math.min(1, Math.max(0.72, W / viewH / 1.45));
    const planeX = -dirY * planeLen, planeY = dirX * planeLen;
    {
      const fw = Math.max(160, Math.floor(W / 2));
      const fh = Math.max(120, Math.floor(viewH / 2));
      if (!floorCanvas || floorCanvas.width !== fw || floorCanvas.height !== fh) {
        floorCanvas = makeCanvas(fw, fh);
        floorImage = new ImageData(fw, fh);
      }
      const img = floorImage!;
      const data = img.data;
      const floorPx = texPixels(`floor${g.levelIdx}`);
      const ceilPx = texPixels(`ceil${g.levelIdx}`);
      const rayX0 = dirX - planeX, rayY0 = dirY - planeY;
      const rayX1 = dirX + planeX, rayY1 = dirY + planeY;
      const horizonHalf = horizon / 2;
      // light flicker: reactor and hell keep sputtering
      const flicker = g.levelIdx === 0 ? 1 : 0.92 + 0.08 * Math.sin(t * 23) * Math.sin(t * 7.3);
      const muzzleLight = g.muzzle > 0 ? 0.35 : 0;
      for (let y = 0; y < fh; y++) {
        const isFloor = y >= horizonHalf;
        const p = isFloor ? y - horizonHalf : horizonHalf - y;
        const rowDist = p < 0.5 ? 24 : (viewH * 0.25) / p;
        const stepX = (rowDist * (rayX1 - rayX0)) / fw;
        const stepY = (rowDist * (rayY1 - rayY0)) / fw;
        let fx = g.px + rowDist * rayX0;
        let fy = g.py + rowDist * rayY0;
        const shade = Math.max(0.12, Math.min(1, 1.15 - rowDist / 13 + muzzleLight)) * flicker * (isFloor ? 1 : 0.72);
        const src = isFloor ? floorPx : ceilPx;
        let di = y * fw * 4;
        for (let x = 0; x < fw; x++) {
          const tx = Math.floor((fx - Math.floor(fx)) * 64) & 63;
          const ty = Math.floor((fy - Math.floor(fy)) * 64) & 63;
          const si = (ty * 64 + tx) * 4;
          data[di] = (src[si] ?? 0) * shade;
          data[di + 1] = (src[si + 1] ?? 0) * shade;
          data[di + 2] = (src[si + 2] ?? 0) * shade;
          data[di + 3] = 255;
          di += 4;
          fx += stepX;
          fy += stepY;
        }
      }
      const fctx = floorCanvas.getContext("2d")!;
      fctx.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(floorCanvas, 0, 0, W, viewH);
      ctx.imageSmoothingEnabled = true;
    }
    // hell glow on the horizon
    const glow = ctx.createRadialGradient(W / 2, horizon, 10, W / 2, horizon, W * 0.7);
    glow.addColorStop(0, g.levelIdx === 2 ? "rgba(232,93,30,0.16)" : "rgba(185,28,28,0.08)");
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, viewH);

    /* walls */
    const cols = Math.min(560, Math.max(160, Math.floor(W / 2)));
    const colW = W / cols;
    const zbuf = new Float32Array(cols);
    for (let col = 0; col < cols; col++) {
      const cameraX = (2 * col) / cols - 1;
      const rayX = dirX + planeX * cameraX;
      const rayY = dirY + planeY * cameraX;
      const hit = castRay(g, g.px, g.py, rayX, rayY);
      zbuf[col] = hit.dist;
      const lineH = viewH / hit.dist;
      let top = horizon - lineH / 2;
      let drawH = lineH;
      let kind: string;
      if (hit.ch === "D" || hit.ch === "L") {
        kind = hit.ch === "L" ? "locked" : "door";
        const door = g.doors.find((d) => d.x === hit.mapX && d.y === hit.mapY);
        const open = door ? door.open : 0;
        drawH = lineH * (1 - open * 0.92);
        top = horizon + lineH / 2 - drawH;
      } else if (g.levelIdx === 0) {
        kind = (hit.mapX * 7 + hit.mapY * 13) % 5 === 0 ? "tech" : "brick";
      } else if (g.levelIdx === 1) {
        kind = (hit.mapX * 7 + hit.mapY * 13) % 4 === 0 ? "tech" : "marble";
      } else {
        kind = (hit.mapX * 7 + hit.mapY * 13) % 5 === 0 ? "brick" : "hell";
      }
      const texture = tex(kind);
      const texX = Math.min(texture.width - 1, Math.floor(hit.wallX * texture.width));
      const texColW = Math.max(1, texture.width / 64);
      ctx.imageSmoothingEnabled = kind === "locked" || kind === "door";
      ctx.drawImage(texture, texX, 0, texColW, texture.height, col * colW, top, colW + 1, drawH);
      ctx.imageSmoothingEnabled = true;
      const flick = g.levelIdx === 0 ? 0 : (1 - (0.92 + 0.08 * Math.sin(t * 23) * Math.sin(t * 7.3))) * 0.5;
      const shade = Math.max(0, Math.min(0.85,
        hit.dist / 15 + (hit.side === 1 ? 0.16 : 0) + flick - (g.muzzle > 0 ? 0.22 : 0)));
      if (shade > 0.02) {
        ctx.fillStyle = `rgba(8,4,2,${shade.toFixed(3)})`;
        ctx.fillRect(col * colW, top, colW + 1, drawH);
      }
    }

    /* sprites */
    interface Spr {
      x: number; y: number; img: HTMLCanvasElement | null;
      scaleH: number; bob: number; dist: number; portal?: boolean; glow?: string; glowR?: number;
      unifi?: boolean; shadow?: number; squash?: number;
    }
    const sprites: Spr[] = [];
    sprites.push({ x: g.exitX, y: g.exitY, img: null, scaleH: 1, bob: 0, dist: 0, portal: true });
    for (const p of g.pickups) {
      if (p.taken) continue;
      sprites.push({
        x: p.x, y: p.y, img: pickupSprite(p.kind),
        // the UniFi card looms larger and bobs higher than every other pickup
        scaleH: p.kind === "key" ? 0.68 : 0.4,
        bob: (p.kind === "key" ? 0.1 : 0) + Math.sin(t * 3.2 + p.x * 2 + p.y) * (p.kind === "key" ? 0.065 : 0.035),
        dist: 0, unifi: p.kind === "key", shadow: p.kind === "key" ? 0.5 : 0.34,
      });
    }
    for (const b of g.barrels) {
      if (b.dead) continue;
      sprites.push({ x: b.x, y: b.y, img: barrelSprite(), scaleH: 0.62, bob: 0, dist: 0, shadow: 0.42 });
    }
    for (const e of g.enemies) {
      const st = ENEMY_STATS[e.kind];
      const dead = e.state === "dead";
      const walkBob = e.state === "chase" ? Math.abs(Math.sin(e.walkPhase)) * 0.045 : 0;
      // cacodemons and lost souls hover like they should
      const hover = dead ? 0
        : e.kind === "caco" ? 0.17 + Math.sin(t * 2.4 + e.walkPhase) * 0.05
        : e.kind === "soul" ? 0.36 + Math.sin(t * 6.5 + e.walkPhase * 3) * 0.07
        : walkBob;
      sprites.push({
        x: e.x, y: e.y,
        img: enemySprite(e.kind, e.state === "pain"),
        scaleH: dead ? st.height * 0.3 : st.height,
        bob: hover, dist: 0,
        shadow: e.kind === "caco" || e.kind === "soul" ? 0.3 : 0.44,
        squash: e.state === "chase" && e.kind !== "caco" && e.kind !== "soul"
          ? 1 + Math.sin(e.walkPhase * 2) * 0.025 : 1,
      });
    }
    for (const pr of g.projectiles) {
      sprites.push({
        x: pr.x, y: pr.y, img: null, scaleH: 0.22, bob: 0.42, dist: 0,
        glow: pr.kind === "plasma" ? (pr.friendly ? "#4dd8ff" : "#7ac74d") : pr.kind === "bullet" ? "#e8d38a" : "#ff7a2a",
        glowR: pr.kind === "bullet" ? 0.05 : 0.13,
      });
    }
    for (const sp of sprites) sp.dist = Math.hypot(sp.x - g.px, sp.y - g.py);
    sprites.sort((a, b) => b.dist - a.dist);

    const invDet = 1 / (planeX * dirY - dirX * planeY);
    for (const sp of sprites) {
      const relX = sp.x - g.px, relY = sp.y - g.py;
      const transX = invDet * (dirY * relX - dirX * relY);
      const transY = invDet * (-planeY * relX + planeX * relY);
      if (transY < 0.18) continue;
      const screenX = (W / 2) * (1 + transX / transY);
      const unit = viewH / transY;
      const floorY = horizon + unit / 2;
      const sizeH = unit * sp.scaleH * (sp.unifi ? 1 + Math.sin(t * 4.2) * 0.045 : 1) * (sp.squash ?? 1);
      const bottom = floorY - sp.bob * unit;
      const top = bottom - sizeH;

      if (sp.portal) {
        const wPortal = unit * 0.62;
        const left = screenX - wPortal / 2;
        const col = Math.floor(screenX / colW);
        if (col < 0 || col >= cols || transY > (zbuf[col] ?? 0)) continue;
        const pulse = 0.75 + Math.sin(t * 5) * 0.25;
        const grad = ctx.createLinearGradient(0, top, 0, bottom);
        grad.addColorStop(0, `rgba(122,199,77,${0.85 * pulse})`);
        grad.addColorStop(0.5, `rgba(46,110,46,${0.9 * pulse})`);
        grad.addColorStop(1, `rgba(20,60,26,${0.95 * pulse})`);
        ctx.fillStyle = "#101408";
        ctx.fillRect(left - 3, top - unit * 0.14, wPortal + 6, sizeH + unit * 0.14);
        ctx.fillStyle = grad;
        ctx.fillRect(left, top, wPortal, sizeH);
        ctx.fillStyle = "rgba(220,255,200,0.5)";
        for (let i = 0; i < 4; i++) {
          const yy = top + ((t * 0.55 + i / 4) % 1) * sizeH;
          ctx.fillRect(left + 2, yy, wPortal - 4, Math.max(1.5, unit * 0.02));
        }
        ctx.fillStyle = "#e8dcc0";
        ctx.font = `bold ${Math.max(9, unit * 0.13)}px Impact, sans-serif`;
        ctx.textAlign = "center";
        ctx.fillText("EXIT", screenX, top - unit * 0.035);
        continue;
      }
      if (sp.glow) {
        const col = Math.floor(screenX / colW);
        if (col < 0 || col >= cols || transY > (zbuf[col] ?? 0)) continue;
        const cy = floorY - unit * (0.42 + sp.bob * 0);
        const r = Math.max(2, unit * (sp.glowR ?? 0.1));
        const grad = ctx.createRadialGradient(screenX, cy, 0, screenX, cy, r * 2.4);
        grad.addColorStop(0, "#fff6dd");
        grad.addColorStop(0.35, sp.glow);
        grad.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(screenX, cy, r * 2.4, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      if (!sp.img) continue;
      const img = sp.img;
      const sizeW = sizeH * (img.width / img.height);
      const left = screenX - sizeW / 2;
      if (sp.shadow) {
        const col = Math.floor(screenX / colW);
        if (col >= 0 && col < cols && transY <= (zbuf[col] ?? 0)) {
          ctx.fillStyle = `rgba(0,0,0,${Math.max(0.12, 0.42 - transY / 40).toFixed(3)})`;
          ctx.beginPath();
          ctx.ellipse(screenX, floorY + unit * 0.015, sizeW * sp.shadow, Math.max(2, unit * 0.045), 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // the UniFi card never dims with distance — it stays showroom-bright
      const brightness = sp.unifi ? 1 : Math.max(0.35, 1 - transY / 16);
      ctx.filter = `brightness(${brightness.toFixed(2)})`;
      // demons stay chunky pixel art; the UniFi card renders smooth + sharp
      ctx.imageSmoothingEnabled = !!sp.unifi;
      ctx.imageSmoothingQuality = "high";
      const strip = sp.unifi ? 2 : 4;
      for (let sx = Math.max(0, left); sx < Math.min(W, left + sizeW); sx += strip) {
        const col = Math.floor(sx / colW);
        if (transY > (zbuf[col] ?? 0)) continue;
        const srcX = ((sx - left) / sizeW) * img.width;
        const srcW = (strip / sizeW) * img.width;
        ctx.drawImage(img, srcX, 0, Math.max(0.5, srcW), img.height, sx, top, strip + 0.5, sizeH);
      }
      ctx.filter = "none";
      ctx.imageSmoothingEnabled = true;
    }

    /* blood, sparks and fire particles */
    for (const pt of g.particles) {
      const relX = pt.x - g.px, relY = pt.y - g.py;
      const transX = invDet * (dirY * relX - dirX * relY);
      const transY = invDet * (-planeY * relX + planeX * relY);
      if (transY < 0.15) continue;
      const screenX = (W / 2) * (1 + transX / transY);
      if (screenX < -8 || screenX > W + 8) continue;
      const col = Math.floor(screenX / colW);
      if (col < 0 || col >= cols || transY > (zbuf[col] ?? 0)) continue;
      const unit = viewH / transY;
      const cy = horizon + unit * (0.5 - pt.z);
      const r = Math.max(1, unit * pt.size);
      ctx.globalAlpha = Math.max(0, Math.min(1, pt.life / pt.maxLife));
      ctx.fillStyle = pt.color;
      ctx.fillRect(screenX - r / 2, cy - r / 2, r, r);
    }
    ctx.globalAlpha = 1;

    /* weapon */
    if (screenRef.current === "playing" || screenRef.current === "paused") {
      drawWeapon(ctx, W, viewH, g, t, s);
      // crosshair
      ctx.strokeStyle = "rgba(232,220,192,0.85)";
      ctx.lineWidth = 1.6;
      const cx = W / 2, cy = viewH / 2;
      ctx.beginPath();
      ctx.moveTo(cx - 9, cy); ctx.lineTo(cx - 3, cy);
      ctx.moveTo(cx + 3, cy); ctx.lineTo(cx + 9, cy);
      ctx.moveTo(cx, cy - 9); ctx.lineTo(cx, cy - 3);
      ctx.moveTo(cx, cy + 3); ctx.lineTo(cx, cy + 9);
      ctx.stroke();
    }

    /* flashes + vignette */
    if (g.hurtFlash > 0.01) {
      ctx.fillStyle = `rgba(185,28,28,${(g.hurtFlash * 0.42).toFixed(3)})`;
      ctx.fillRect(0, 0, W, viewH);
    }
    if (g.pickupFlash > 0.01) {
      ctx.fillStyle = `rgba(${g.pickupFlashColor},${(g.pickupFlash * 0.2).toFixed(3)})`;
      ctx.fillRect(0, 0, W, viewH);
    }
    if (g.health > 0 && g.health < 32 && screenRef.current === "playing") {
      const a = 0.16 + Math.sin(t * 5) * 0.09;
      const vg = ctx.createRadialGradient(W / 2, viewH / 2, viewH * 0.32, W / 2, viewH / 2, viewH * 0.85);
      vg.addColorStop(0, "rgba(120,10,10,0)");
      vg.addColorStop(1, `rgba(120,10,10,${a.toFixed(3)})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, W, viewH);
    }

    /* message + banner */
    ctx.textAlign = "center";
    if (g.messageT > 0 && g.message && screenRef.current === "playing") {
      ctx.font = `bold ${Math.round(17 * s + 4)}px ui-monospace, monospace`;
      ctx.fillStyle = "rgba(0,0,0,0.75)";
      ctx.fillText(g.message, W / 2 + 1.5, 30 * s + 13.5);
      ctx.fillStyle = "#e8c45a";
      ctx.fillText(g.message, W / 2, 30 * s + 12);
    }
    if (g.bannerT > 0 && screenRef.current === "playing") {
      const a = Math.min(1, g.bannerT / 0.7);
      ctx.globalAlpha = a;
      ctx.font = `${Math.round(44 * s + 10)}px Impact, Haettenschweiler, sans-serif`;
      ctx.fillStyle = "#0d0805";
      ctx.fillText(LEVELS[g.levelIdx]!.name, W / 2 + 3, viewH * 0.3 + 3);
      ctx.fillStyle = "#c22a1a";
      ctx.fillText(LEVELS[g.levelIdx]!.name, W / 2, viewH * 0.3);
      ctx.font = `${Math.round(15 * s + 4)}px ui-monospace, monospace`;
      ctx.fillStyle = "#e8dcc0";
      ctx.fillText(LEVELS[g.levelIdx]!.sub, W / 2, viewH * 0.3 + 30 * s + 8);
      ctx.globalAlpha = 1;
    }

    if (g.automap && screenRef.current === "playing") drawAutomap(ctx, W, viewH, g);

    drawHud(ctx, W, H, hudH, g, s);
  }, []);

  /* ----- loop + resize ----- */

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      // Render at (near) native resolution so the UniFi card and HUD stay
      // sharp; cap the total pixels and keep the aspect ratio exact.
      let scale = Math.min(window.devicePixelRatio || 1, 1.75);
      const maxW = 1280, maxH = 960;
      if (rect.width * scale > maxW) scale = maxW / rect.width;
      if (rect.height * scale > maxH) scale = Math.min(scale, maxH / rect.height);
      canvas.width = Math.max(320, Math.round(rect.width * scale));
      canvas.height = Math.max(300, Math.round(rect.height * scale));
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      update(dt);
      draw(ctx, canvas.width, canvas.height);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, [draw, update]);

  /* ----- keyboard ----- */

  useEffect(() => {
    const down = (ev: KeyboardEvent) => {
      if (ev.target instanceof HTMLInputElement || ev.target instanceof HTMLTextAreaElement) return;
      const key = ev.key.toLowerCase();
      if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)) ev.preventDefault();
      if (ev.repeat) return;
      inputRef.current.keys.add(key);
      const scr = screenRef.current;
      if (key === "n" && (scr === "playing" || scr === "paused" || scr === "menu")) {
        toggleMusic();
      } else if (scr === "playing") {
        if (key === "1" || key === "2" || key === "3" || key === "4") switchWeapon(Number(key) as WeaponId);
        else if (key === "m") gameRef.current.automap = !gameRef.current.automap;
        else if (key === "p" || key === "escape") pauseGame();
      } else if (scr === "paused" && (key === "p" || key === "escape")) {
        resumeGame();
      } else if (scr === "menu" && key === "enter") {
        startRun(diffRef.current);
      }
    };
    const up = (ev: KeyboardEvent) => {
      inputRef.current.keys.delete(ev.key.toLowerCase());
    };
    const blur = () => {
      inputRef.current.keys.clear();
      inputRef.current.firing = false;
      inputRef.current.lookId = -1;
      inputRef.current.lookButton = -1;
      if (screenRef.current === "playing") pauseGame();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [pauseGame, resumeGame, startRun, switchWeapon, toggleMusic]);

  /* ----- pointer look / fire ----- */

  // Right mouse button turns the camera; left mouse button fires — including
  // both held at once, in either order. Pointer Events only fire
  // pointerdown for the first button pressed and pointerup for the last one
  // released, so a second button pressed mid-hold never gets its own event.
  // Instead, derive both states from the `buttons` bitmask (1 = left,
  // 2 = right) carried by every mouse/pointer event, which always reflects
  // what is physically held right now.
  const syncMouseButtons = (ev: { buttons: number; clientX: number; clientY: number }, pointerId?: number) => {
    const input = inputRef.current;
    const leftHeld = (ev.buttons & 1) !== 0;
    const rightHeld = (ev.buttons & 2) !== 0;
    if (leftHeld && !input.firing) {
      soundRef.current.ensure();
      input.firing = true;
      input.queuedShot = true;
    } else if (!leftHeld) {
      input.firing = false;
    }
    if (rightHeld && input.lookButton !== 2) {
      // Looking just started (possibly while already firing): anchor here
      // so the view does not jump.
      if (pointerId !== undefined) input.lookId = pointerId;
      input.lookButton = 2;
      input.lastX = ev.clientX;
      input.lastY = ev.clientY;
    } else if (!rightHeld && input.lookButton === 2) {
      input.lookId = -1;
      input.lookButton = -1;
    }
  };

  const onCanvasPointerDown = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    if (screenRef.current !== "playing") return;
    const input = inputRef.current;
    if (ev.pointerType === "mouse") {
      if (ev.button !== 0 && ev.button !== 2) return;
      if (ev.button === 2) ev.preventDefault();
      syncMouseButtons(ev, ev.pointerId);
    } else {
      // Touch / pen: dragging the view looks around.
      soundRef.current.ensure();
      input.lookId = ev.pointerId;
      input.lookButton = ev.button;
      input.lastX = ev.clientX;
      input.lastY = ev.clientY;
    }
    ev.currentTarget.setPointerCapture(ev.pointerId);
  };
  // Mouse events fire for every individual button press/release, even while
  // another button is already held — exactly the chord Pointer Events skip.
  const onCanvasMouseDown = (ev: React.MouseEvent<HTMLCanvasElement>) => {
    if (screenRef.current !== "playing") return;
    if (ev.button === 2) ev.preventDefault();
    syncMouseButtons(ev);
  };
  const onCanvasMouseUp = (ev: React.MouseEvent<HTMLCanvasElement>) => {
    if (screenRef.current !== "playing") return;
    syncMouseButtons(ev);
    // Re-anchor after a button change so releasing one button mid-drag
    // does not make the view jump on the next move.
    const input = inputRef.current;
    if (input.lookButton === 2) {
      input.lastX = ev.clientX;
      input.lastY = ev.clientY;
    }
  };
  const onCanvasPointerMove = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const input = inputRef.current;
    if (screenRef.current !== "playing") return;
    if (ev.pointerType === "mouse") {
      // Pick up chorded button changes reported only via `buttons`, then
      // turn only while the right button is actually held.
      syncMouseButtons(ev, ev.pointerId);
      if (input.lookButton !== 2) return;
    } else if (input.lookId !== ev.pointerId) {
      return;
    }
    const dx = ev.clientX - input.lastX;
    input.lastX = ev.clientX;
    input.lastY = ev.clientY;
    gameRef.current.angle += dx * (ev.pointerType === "mouse" ? 0.0038 : 0.0052);
  };
  const onCanvasPointerUp = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const input = inputRef.current;
    if (ev.type === "pointercancel") {
      if (input.lookId === ev.pointerId) { input.lookId = -1; input.lookButton = -1; }
      if (ev.pointerType === "mouse") input.firing = false;
      return;
    }
    if (ev.pointerType === "mouse") {
      // `buttons` here is what remains held after this release, so letting
      // go of one button keeps the other (fire or look) going.
      syncMouseButtons(ev, ev.pointerId);
    } else if (input.lookId === ev.pointerId) {
      input.lookId = -1;
      input.lookButton = -1;
    }
  };

  const cycleWeapon = () => {
    const g = gameRef.current;
    const owned = ([1, 2, 3, 4] as WeaponId[]).filter((id) => g.weapons.has(id));
    const idx = owned.indexOf(g.weapon);
    const next = owned[(idx + 1) % owned.length];
    if (next) switchWeapon(next);
  };

  /* ----- joystick ----- */

  const joyRef = useRef<HTMLDivElement | null>(null);
  const joyPointer = useRef(-1);
  const handleJoy = (ev: React.PointerEvent<HTMLDivElement>, phase: "down" | "move" | "up") => {
    const el = joyRef.current;
    if (!el) return;
    if (phase === "up") {
      if (joyPointer.current !== ev.pointerId) return;
      joyPointer.current = -1;
      inputRef.current.joyX = 0;
      inputRef.current.joyY = 0;
      setKnob({ x: 0, y: 0, active: false });
      return;
    }
    if (phase === "down") {
      joyPointer.current = ev.pointerId;
      el.setPointerCapture(ev.pointerId);
    }
    if (joyPointer.current !== ev.pointerId) return;
    const rect = el.getBoundingClientRect();
    let dx = (ev.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
    let dy = (ev.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
    const mag = Math.hypot(dx, dy);
    if (mag > 1) { dx /= mag; dy /= mag; }
    inputRef.current.joyX = dx;
    inputRef.current.joyY = dy;
    setKnob({ x: dx * 30, y: dy * 30, active: true });
  };

  /* ----- score submit ----- */

  const handleSubmitScore = () => {
    if (!finalStats) return;
    const name = playerName.trim();
    if (!name) { setSubmitError("Enter a name for the score table."); return; }
    submit.mutate({
      name, score: finalStats.score, kills: finalStats.kills,
      level: finalStats.level, difficulty: diffRef.current, won: finalStats.won,
    });
  };

  const scoreList = (
    <div className="w-full">
      <h3 className="font-doom text-lg tracking-widest text-[#e8c45a]">HIGH SCORES</h3>
      {scores.isPending ? (
        <p className="font-hud text-sm text-[#a89878]">Loading…</p>
      ) : scores.isError ? (
        <p className="font-hud text-sm text-[#e07856]">Scores unavailable right now.</p>
      ) : scores.data.scores.length === 0 ? (
        <p className="font-hud text-sm text-[#a89878]">No runs yet. Be the first to rip and tear.</p>
      ) : (
        <ol className="font-hud text-sm">
          {scores.data.scores.map((row, i) => (
            <li key={row.id} className="flex items-baseline gap-2 border-b border-[#3a2a1c] py-1">
              <span className="w-6 text-[#a89878]">{i + 1}.</span>
              <span className="flex-1 truncate font-bold text-[#e8dcc0]">{row.name}</span>
              <span className="text-[#a89878]">{row.won ? "CLEARED" : `E1M${row.level}`}</span>
              <span className="w-16 text-right font-bold text-[#e8c45a]">{row.score.toLocaleString()}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );

  const finalPanel = (won: boolean) => (
    <div className="absolute inset-0 z-30 flex items-center justify-center overflow-y-auto bg-black/70 p-4">
      <div className="w-full max-w-md border-2 border-[#7a1d12] bg-[#1c130d]/95 p-5 shadow-[0_0_60px_rgba(185,28,28,0.35)]">
        <h2 className="font-doom text-center text-5xl text-[#c22a1a]" style={{ textShadow: "3px 3px 0 #000" }}>
          {won ? "YOU WIN" : "YOU DIED"}
        </h2>
        <p className="mt-1 text-center font-hud text-sm text-[#a89878]">
          {won
            ? "Hell is empty. The exit portal spits you back home."
            : "The demons drag your corpse through the hangar."}
        </p>
        {finalStats && (
          <div className="mt-4 grid grid-cols-3 gap-2 text-center font-hud">
            <div className="border border-[#3a2a1c] bg-black/40 p-2">
              <div className="text-[11px] tracking-widest text-[#a89878]">SCORE</div>
              <div className="text-xl font-bold text-[#e8c45a]">{finalStats.score.toLocaleString()}</div>
            </div>
            <div className="border border-[#3a2a1c] bg-black/40 p-2">
              <div className="text-[11px] tracking-widest text-[#a89878]">KILLS</div>
              <div className="text-xl font-bold text-[#e8dcc0]">{finalStats.kills}</div>
            </div>
            <div className="border border-[#3a2a1c] bg-black/40 p-2">
              <div className="text-[11px] tracking-widest text-[#a89878]">TIME</div>
              <div className="text-xl font-bold text-[#e8dcc0]">{fmtTime(finalStats.time)}</div>
            </div>
          </div>
        )}
        {submittedRun === gameRef.current.runId ? (
          <p className="mt-4 text-center font-hud text-sm text-[#7a9a3d]">Score saved to the table.</p>
        ) : (
          <div className="mt-4">
            <label htmlFor="doom-name" className="font-hud text-xs tracking-widest text-[#a89878]">
              NAME FOR THE SCORE TABLE
            </label>
            <div className="mt-1 flex gap-2">
              <input
                id="doom-name"
                {...FIELDS.submitScore.name}
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value.toUpperCase())}
                className="min-w-0 flex-1 border border-[#4a3826] bg-black/60 px-3 py-2 font-hud font-bold tracking-widest text-[#e8dcc0] outline-none focus:border-[#c22a1a]"
              />
              <button
                type="button"
                onClick={handleSubmitScore}
                disabled={submit.isPending}
                className="shrink-0 border border-[#7a1d12] bg-[#7a1d12] px-4 font-doom tracking-widest text-[#fff7e6] disabled:opacity-50"
              >
                {submit.isPending ? "SAVING" : "SAVE SCORE"}
              </button>
            </div>
            {submitError && <p className="mt-1 font-hud text-sm text-[#e07856]">{submitError}</p>}
          </div>
        )}
        <div className="mt-4">{scoreList}</div>
        <div className="mt-5 flex flex-col gap-2">
          {!won && (
            <button type="button" onClick={retryLevel} className="w-full border border-[#7a1d12] bg-[#b91c1c] py-3 font-doom text-xl tracking-widest text-[#fff7e6]">
              RETRY LEVEL
            </button>
          )}
          <button type="button" onClick={() => startRun(diffRef.current)} className="w-full border border-[#4a3826] bg-[#2a1d13] py-3 font-doom text-xl tracking-widest text-[#e8dcc0]">
            NEW GAME
          </button>
          <button type="button" onClick={quitToMenu} className="w-full py-2 font-hud text-sm tracking-widest text-[#a89878]">
            Back to menu
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <OneScreen maxWidth="100%" className="bg-[#14100d] text-[#e8dcc0]">
      <OneScreen.Fill>
        <div ref={wrapRef} className="relative h-full w-full overflow-hidden bg-black select-none">
          <canvas
            ref={canvasRef}
            aria-label="DOOM game view"
            className="game-canvas absolute inset-0 h-full w-full cursor-crosshair"
            onPointerDown={onCanvasPointerDown}
            onPointerMove={onCanvasPointerMove}
            onPointerUp={onCanvasPointerUp}
            onPointerCancel={onCanvasPointerUp}
            onMouseDown={onCanvasMouseDown}
            onMouseUp={onCanvasMouseUp}
            onContextMenu={(e) => e.preventDefault()}
            onWheel={(e) => { if (screen === "playing") cycleWeapon(); void e; }}
          />

          {/* top-right controls */}
          {screen === "playing" && (
            <div className="absolute right-2 top-2 z-20 flex gap-2 pt-safe">
              <button
                type="button" aria-label="Toggle automap"
                onClick={() => { gameRef.current.automap = !gameRef.current.automap; }}
                className="flex h-11 w-11 items-center justify-center border border-[#4a3826] bg-black/60 font-doom text-[#e8dcc0]"
              >
                MAP
              </button>
              <button
                type="button" aria-label={soundOn ? "Mute sound" : "Unmute sound"}
                onClick={toggleSound}
                className="flex h-11 w-11 items-center justify-center border border-[#4a3826] bg-black/60 font-doom text-[#e8dcc0]"
              >
                {soundOn ? "SND" : "OFF"}
              </button>
              <button
                type="button" aria-label={musicOn ? "Turn music off" : "Turn music on"}
                aria-pressed={musicOn}
                onClick={toggleMusic}
                className={`flex h-11 w-11 items-center justify-center border border-[#4a3826] bg-black/60 font-doom ${musicOn ? "text-[#e8c45a]" : "text-[#8a7a5a] line-through"}`}
              >
                MUS
              </button>
              <button
                type="button" aria-label="Pause game"
                onClick={pauseGame}
                className="flex h-11 w-11 items-center justify-center border border-[#4a3826] bg-black/60 font-doom text-lg text-[#e8dcc0]"
              >
                ❚❚
              </button>
            </div>
          )}

          {/* now playing */}
          {screen === "playing" && nowPlaying && (
            <div className="pointer-events-none absolute left-1/2 top-40 z-20 -translate-x-1/2 whitespace-nowrap border border-[#7a1d12] bg-black/75 px-3 py-1.5 font-hud text-[13px] font-bold tracking-wider text-[#e8c45a]">
              {nowPlaying}
            </div>
          )}

          {/* weapon switch */}
          {screen === "playing" && (
            <div className="absolute left-2 top-2 z-20 flex flex-col gap-1.5 pt-safe">
              {([1, 2, 3, 4] as WeaponId[]).map((id) => {
                const owned = weaponUi.owned.includes(id);
                const active = weaponUi.weapon === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-label={`Switch to ${WEAPONS[id].name.toLowerCase()}`}
                    disabled={!owned}
                    onClick={() => switchWeapon(id)}
                    className={`px-2.5 py-1.5 font-hud text-[11px] font-bold tracking-wider ${
                      active
                        ? "border border-[#c22a1a] bg-[#7a1d12] text-[#fff7e6]"
                        : owned
                          ? "border border-[#4a3826] bg-black/60 text-[#e8dcc0]"
                          : "border border-[#2c2118] bg-black/40 text-[#5a4a36]"
                    }`}
                  >
                    {id} {WEAPONS[id].name}
                  </button>
                );
              })}
            </div>
          )}

          {/* touch controls */}
          {screen === "playing" && (
            <>
              <div
                ref={joyRef}
                role="button"
                aria-label="Move joystick"
                className="absolute bottom-24 left-4 z-20 flex h-28 w-28 items-center justify-center rounded-full border-2 border-[#4a3826]/80 bg-black/35 [@media(pointer:fine)]:hidden"
                style={{ touchAction: "none" }}
                onPointerDown={(e) => handleJoy(e, "down")}
                onPointerMove={(e) => handleJoy(e, "move")}
                onPointerUp={(e) => handleJoy(e, "up")}
                onPointerCancel={(e) => handleJoy(e, "up")}
              >
                <div
                  className={`h-12 w-12 rounded-full border border-[#7a1d12] ${knob.active ? "bg-[#b91c1c]/80" : "bg-[#2a1d13]/90"}`}
                  style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
                />
              </div>
              <div className="absolute bottom-24 right-4 z-20 flex flex-col items-center gap-2 [@media(pointer:fine)]:hidden">
                <button
                  type="button" aria-label="Cycle weapon"
                  onClick={cycleWeapon}
                  className="flex h-12 w-12 items-center justify-center rounded-full border border-[#4a3826] bg-black/50 font-doom text-sm text-[#e8dcc0]"
                >
                  GUN
                </button>
                <button
                  type="button" aria-label="Fire"
                  className="flex h-20 w-20 items-center justify-center rounded-full border-2 border-[#7a1d12] bg-[#b91c1c]/70 font-doom text-xl tracking-widest text-[#fff7e6] active:bg-[#d42a1a]/90"
                  style={{ touchAction: "none" }}
                  onPointerDown={(e) => { e.preventDefault(); soundRef.current.ensure(); inputRef.current.firing = true; inputRef.current.queuedShot = true; }}
                  onPointerUp={() => { inputRef.current.firing = false; }}
                  onPointerLeave={() => { inputRef.current.firing = false; }}
                  onPointerCancel={() => { inputRef.current.firing = false; }}
                  onContextMenu={(e) => e.preventDefault()}
                >
                  FIRE
                </button>
              </div>
            </>
          )}

          {/* menu */}
          {screen === "menu" && (
            <div className="absolute inset-0 z-30 overflow-y-auto bg-gradient-to-b from-black/55 via-black/35 to-black/80">
              <div className="mx-auto flex min-h-full w-full max-w-lg flex-col items-center justify-center px-4 py-6">
                <h1
                  className="font-doom text-center text-[92px] leading-none text-[#c22a1a] sm:text-[120px]"
                  style={{ textShadow: "5px 5px 0 #000, 0 0 44px rgba(185,28,28,0.55)" }}
                >
                  DOOM
                </h1>
                <p className="mt-1 text-center font-hud text-sm tracking-[0.3em] text-[#e8c45a]">
                  RIP AND TEAR · 3 LEVELS
                </p>

                <div className="mt-5 w-full border border-[#4a3826] bg-[#1c130d]/90 p-4">
                  <div className="font-hud text-xs tracking-widest text-[#a89878]">DIFFICULTY</div>
                  <div className="mt-2 flex flex-col gap-1.5" role="radiogroup" aria-label="Difficulty">
                    {(Object.keys(DIFF) as Difficulty[]).map((d) => (
                      <button
                        key={d}
                        type="button"
                        role="radio"
                        aria-checked={difficulty === d}
                        onClick={() => { setDifficulty(d); diffRef.current = d; }}
                        className={`px-3 py-2 text-left font-doom text-lg tracking-wider ${
                          difficulty === d
                            ? "border border-[#c22a1a] bg-[#7a1d12] text-[#fff7e6]"
                            : "border border-[#3a2a1c] bg-black/40 text-[#cbb995]"
                        }`}
                      >
                        {difficulty === d ? "▸ " : ""}{DIFF[d].label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => startRun(difficulty)}
                    className="mt-4 w-full border-2 border-[#7a1d12] bg-[#b91c1c] py-3.5 font-doom text-3xl tracking-[0.2em] text-[#fff7e6] shadow-[0_0_34px_rgba(185,28,28,0.45)] active:bg-[#d42a1a]"
                  >
                    START GAME
                  </button>
                  <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-1 font-hud text-[13px] text-[#c9b995]">
                    <span><b className="text-[#e8dcc0]">WASD</b> move</span>
                    <span><b className="text-[#e8dcc0]">Right mouse drag</b> look</span>
                    <span><b className="text-[#e8dcc0]">Hold left / Space</b> fire</span>
                    <span className="col-span-2"><b className="text-[#e8dcc0]">Hold both</b> fire while turning</span>
                    <span><b className="text-[#e8dcc0]">1 · 2 · 3 · 4</b> weapons</span>
                    <span><b className="text-[#e8dcc0]">Shift</b> run</span>
                    <span><b className="text-[#e8dcc0]">M</b> automap · <b className="text-[#e8dcc0]">P</b> pause</span>
                    <span><b className="text-[#e8dcc0]">N</b> music on/off</span>
                  </div>
                  <p className="mt-3 font-hud text-[13px] leading-relaxed text-[#a89878]">
                    On touch: left stick moves, drag the view to look, hold FIRE.
                    Grab the shotgun, find the{" "}
                    <span className="mx-0.5 inline-block -rotate-2 rounded-md bg-white px-2 py-0.5 align-middle font-sans text-[13px] font-bold tracking-tight text-[#006fff] shadow-[0_0_14px_rgba(0,111,255,0.65)]">
                      UniFi{" "}
                      <span className="text-[9px] font-semibold tracking-[0.14em] text-[#7d8da1]">ACCESS CARD</span>
                    </span>
                    , blow up barrels, reach the EXIT portal.
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={toggleSound}
                      aria-label={soundOn ? "Mute sound" : "Unmute sound"}
                      aria-pressed={soundOn}
                      className="border border-[#4a3826] bg-black/50 px-3 py-1.5 font-hud text-sm text-[#e8dcc0]"
                    >
                      Sound: {soundOn ? "ON" : "OFF"}
                    </button>
                    <button
                      type="button"
                      onClick={toggleMusic}
                      aria-label={musicOn ? "Turn music off" : "Turn music on"}
                      aria-pressed={musicOn}
                      className="border border-[#4a3826] bg-black/50 px-3 py-1.5 font-hud text-sm text-[#e8dcc0]"
                    >
                      ♪ Music: {musicOn ? "ON" : "OFF"}
                    </button>
                  </div>
                </div>

                <div className="mt-4 w-full border border-[#4a3826] bg-[#1c130d]/90 p-4">
                  <h3 className="font-doom text-lg tracking-widest text-[#e8c45a]">♪ SOUNDTRACK</h3>
                  <p className="mt-0.5 font-hud text-[13px] text-[#a89878]">
                    A different track for every level. Tap play to hear one.
                  </p>
                  <ul className="mt-2">
                    {TRACK_ORDER.map((id) => {
                      const track = TRACKS[id];
                      const active = playingTrack === id && musicOn && soundOn;
                      return (
                        <li
                          key={id}
                          className={`flex items-center gap-3 border-b border-[#3a2a1c] py-2 last:border-b-0 ${active ? "text-[#e8c45a]" : ""}`}
                        >
                          <button
                            type="button"
                            onClick={() => previewTrack(id)}
                            aria-label={active ? `Stop ${track.title}` : `Play ${track.title}`}
                            aria-pressed={active}
                            className={`flex h-11 w-14 shrink-0 items-center justify-center border font-doom tracking-widest ${
                              active
                                ? "border-[#c22a1a] bg-[#7a1d12] text-[#fff7e6]"
                                : "border-[#4a3826] bg-black/50 text-[#e8dcc0]"
                            }`}
                          >
                            {active ? "■ STOP" : "▶ PLAY"}
                          </button>
                          <div className="min-w-0 flex-1">
                            <div className={`truncate font-doom text-lg leading-tight tracking-wider ${active ? "text-[#e8c45a]" : "text-[#e8dcc0]"}`}>
                              {track.title}
                            </div>
                            <div className="font-hud text-xs text-[#a89878]">
                              {track.where} · {track.bpm} BPM
                            </div>
                          </div>
                          {active && <span className="shrink-0 font-hud text-xs font-bold tracking-widest text-[#c22a1a]">PLAYING</span>}
                        </li>
                      );
                    })}
                  </ul>
                </div>

                <div className="mt-4 w-full border border-[#4a3826] bg-[#1c130d]/90 p-4">
                  {scoreList}
                </div>
              </div>
            </div>
          )}

          {/* pause */}
          {screen === "paused" && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/70 p-4">
              <div className="w-full max-w-sm border-2 border-[#4a3826] bg-[#1c130d]/95 p-5">
                <h2 className="font-doom text-center text-5xl tracking-widest text-[#e8dcc0]" style={{ textShadow: "3px 3px 0 #000" }}>
                  PAUSED
                </h2>
                <div className="mt-5 flex flex-col gap-2">
                  <button type="button" onClick={resumeGame} className="w-full border border-[#7a1d12] bg-[#b91c1c] py-3 font-doom text-xl tracking-widest text-[#fff7e6]">
                    RESUME
                  </button>
                  <button type="button" onClick={retryLevel} className="w-full border border-[#4a3826] bg-[#2a1d13] py-3 font-doom text-xl tracking-widest text-[#e8dcc0]">
                    RESTART LEVEL
                  </button>
                  <button type="button" onClick={toggleSound} className="w-full border border-[#4a3826] bg-[#2a1d13] py-3 font-doom text-xl tracking-widest text-[#e8dcc0]">
                    SOUND: {soundOn ? "ON" : "OFF"}
                  </button>
                  <button type="button" onClick={toggleMusic} aria-pressed={musicOn} className="w-full border border-[#4a3826] bg-[#2a1d13] py-3 font-doom text-xl tracking-widest text-[#e8dcc0]">
                    ♪ MUSIC: {musicOn ? "ON" : "OFF"}
                  </button>
                  <button type="button" onClick={quitToMenu} className="w-full py-2 font-hud text-sm tracking-widest text-[#a89878]">
                    Quit to menu
                  </button>
                </div>
                <p className="mt-3 text-center font-hud text-[13px] text-[#a89878]">
                  WASD move · right-mouse drag to look · hold left/Space to fire (hold both to fire while turning) · 1-4 weapons · M map · N music
                </p>
              </div>
            </div>
          )}

          {/* intermission */}
          {screen === "intermission" && interStats && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/70 p-4">
              <div className="w-full max-w-md border-2 border-[#4a3826] bg-[#1c130d]/95 p-5">
                <h2 className="font-doom text-center text-4xl tracking-wider text-[#c22a1a]" style={{ textShadow: "3px 3px 0 #000" }}>
                  {LEVELS[gameRef.current.levelIdx]!.name} FINISHED
                </h2>
                <div className="mt-4 space-y-2 font-hud text-base">
                  <div className="flex justify-between border-b border-[#3a2a1c] pb-1">
                    <span className="text-[#a89878]">KILLS</span>
                    <span className="font-bold">{interStats.kills} / {interStats.totalEnemies}</span>
                  </div>
                  <div className="flex justify-between border-b border-[#3a2a1c] pb-1">
                    <span className="text-[#a89878]">ITEMS</span>
                    <span className="font-bold">{interStats.items} / {interStats.totalItems}</span>
                  </div>
                  <div className="flex justify-between border-b border-[#3a2a1c] pb-1">
                    <span className="text-[#a89878]">TIME</span>
                    <span className="font-bold">{fmtTime(interStats.time)}</span>
                  </div>
                  <div className="flex justify-between border-b border-[#3a2a1c] pb-1">
                    <span className="text-[#a89878]">LEVEL BONUS</span>
                    <span className="font-bold text-[#7a9a3d]">+{interStats.bonus.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#a89878]">SCORE</span>
                    <span className="font-bold text-[#e8c45a]">{interStats.score.toLocaleString()}</span>
                  </div>
                </div>
                <button type="button" onClick={nextLevel} className="mt-5 w-full border border-[#7a1d12] bg-[#b91c1c] py-3.5 font-doom text-2xl tracking-widest text-[#fff7e6]">
                  ENTER {LEVELS[gameRef.current.levelIdx + 1]!.name}
                </button>
              </div>
            </div>
          )}

          {screen === "dead" && finalPanel(false)}
          {screen === "victory" && finalPanel(true)}
        </div>
      </OneScreen.Fill>
    </OneScreen>
  );
}

/* ---------------- canvas helpers ---------------- */

function drawWeapon(ctx: CanvasRenderingContext2D, W: number, viewH: number, g: Game, t: number, s: number) {
  const bobX = Math.sin(g.bobPhase) * 14 * s * g.bobAmt;
  const bobY = Math.abs(Math.cos(g.bobPhase)) * 10 * s * g.bobAmt;
  const cx = W / 2 + bobX;
  // weapon rises into frame on switch, like the original
  const baseY = viewH + bobY + g.recoil * 16 * s + g.weaponRaise * g.weaponRaise * 130 * s;
  const u = 1.45 * Math.max(s, Math.min(1.15, viewH / 640)); // unit scale, grows in portrait
  const rect = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(cx + x * u, baseY + y * u, w * u, h * u);
  };
  void t;

  if (g.weapon === 1) {
    // pistol
    rect(-13, -118, 26, 62, "#2c2f33");
    rect(-13, -118, 8, 62, "#454a4f");
    rect(-4, -132, 8, 16, "#1c1e20");
    rect(-16, -62, 32, 14, "#3a3e42");
    rect(-15, -52, 30, 52, "#5a4632"); // grip
    rect(-15, -52, 9, 52, "#6e5840");
    rect(-24, -34, 48, 34, "#c99a72"); // hands
    rect(-24, -34, 48, 8, "#b5855c");
  } else if (g.weapon === 2) {
    // shotgun (pump slides back after each shot)
    const pump = g.fireCd > 0.45 ? 12 : g.fireCd > 0.2 ? 5 : 0;
    rect(-11, -150, 22, 96, "#33373b");
    rect(-11, -150, 7, 96, "#4c5257");
    rect(-7, -162, 14, 14, "#1c1e20");
    rect(-17, -84 + pump, 34, 30, "#6e4220"); // pump
    rect(-17, -84 + pump, 34, 6, "#8a5a30");
    rect(-15, -56, 30, 56, "#54331a"); // stock
    rect(-26, -40, 20, 40, "#c99a72");
    rect(8, -30, 20, 30, "#c99a72");
  } else if (g.weapon === 4) {
    // plasma gun: chunky housing, glowing blue coils
    rect(-20, -128, 40, 78, "#333a44");
    rect(-20, -128, 12, 78, "#4a5566");
    rect(-13, -142, 26, 16, "#232b36");
    for (let i = 0; i < 3; i++) {
      rect(-16, -118 + i * 22, 32, 9, "#12303f");
      rect(-16, -116 + i * 22, 32, 5, g.muzzle > 0 ? "#bdf2ff" : "#4dd8ff");
    }
    rect(-24, -56, 48, 56, "#2c333d");
    rect(-24, -56, 48, 8, "#46525f");
    rect(-38, -38, 18, 38, "#c99a72");
    rect(22, -38, 18, 38, "#c99a72");
  } else {
    // chaingun: triple barrels (they judder while firing)
    const spin = g.muzzle > 0 ? (Math.random() - 0.5) * 4 : 0;
    for (const off of [-26 + spin, -9 - spin, 8 + spin]) {
      rect(off, -138, 15, 84, "#2c2f33");
      rect(off, -138, 5, 84, "#4c5257");
      rect(off + 2, -148, 11, 12, "#14161a");
    }
    rect(-34, -66, 68, 40, "#3d4440");
    rect(-34, -66, 68, 9, "#57635a");
    rect(-28, -30, 56, 30, "#4d5c3a");
    rect(-40, -36, 18, 36, "#c99a72");
    rect(24, -36, 18, 36, "#c99a72");
  }

  if (g.muzzle > 0) {
    const my = baseY + (g.weapon === 1 ? -140 : g.weapon === 2 ? -172 : g.weapon === 4 ? -150 : -158) * u;
    const r = (g.weapon === 2 ? 44 : 30) * u * (0.8 + Math.random() * 0.45);
    ctx.fillStyle = g.weapon === 4 ? "rgba(77,216,255,0.9)" : "rgba(255,150,40,0.9)";
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + Math.random() * 0.3;
      const rr = i % 2 === 0 ? r : r * 0.42;
      const x = cx + Math.cos(ang) * rr;
      const y = my + Math.sin(ang) * rr * 0.8;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#fff3c4";
    ctx.beginPath();
    ctx.arc(cx, my, r * 0.34, 0, Math.PI * 2);
    ctx.fill();
    // light the room
    ctx.fillStyle = g.weapon === 4 ? "rgba(77,216,255,0.10)" : "rgba(255,170,60,0.10)";
    ctx.fillRect(0, 0, W, viewH);
  }
}

function drawHud(ctx: CanvasRenderingContext2D, W: number, H: number, hudH: number, g: Game, s: number) {
  const y0 = H - hudH;
  ctx.fillStyle = "#211912";
  ctx.fillRect(0, y0, W, hudH);
  ctx.fillStyle = "#7a1d12";
  ctx.fillRect(0, y0, W, 3);
  ctx.fillStyle = "rgba(255,230,190,0.06)";
  ctx.fillRect(0, y0 + 3, W, 2);

  const ammo = ammoOf(g, g.weapon);
  const label = (text: string, x: number, align: CanvasTextAlign = "center") => {
    ctx.font = `bold ${Math.round(10 * s + 2)}px ui-monospace, monospace`;
    ctx.fillStyle = "#a89878";
    ctx.textAlign = align;
    ctx.fillText(text, x, y0 + hudH - 7 * s - 2);
  };
  const big = (text: string, x: number, color: string, align: CanvasTextAlign = "center") => {
    ctx.font = `${Math.round(34 * s + 8)}px Impact, Haettenschweiler, sans-serif`;
    ctx.fillStyle = "#000";
    ctx.textAlign = align;
    ctx.fillText(text, x + 2, y0 + hudH * 0.66 + 2);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y0 + hudH * 0.66);
  };

  const colW = W / 5;
  // ammo
  big(String(ammo), colW * 0.5, ammo === 0 ? "#c22a1a" : "#e8c45a");
  label(WEAPONS[g.weapon].ammo.toUpperCase(), colW * 0.5);
  // health
  const hpColor = g.health > 50 ? "#e8dcc0" : g.health > 25 ? "#e8c45a" : "#d42a1a";
  big(`${Math.ceil(g.health)}%`, colW * 1.5, hpColor);
  label("HEALTH", colW * 1.5);
  // face
  drawFace(ctx, colW * 2.5, y0 + hudH / 2 - 4 * s, hudH * 0.72, g);
  label(g.hasKey ? "UniFi CARD" : "MARINE", colW * 2.5);
  if (g.hasKey) {
    // a spotless little UniFi card pinned over the marine's portrait
    const faceW = hudH * 0.72 * 0.78;
    const cardW = Math.max(34, 48 * s);
    const cardH = cardW * 0.63;
    ctx.save();
    ctx.translate(colW * 2.5 + faceW / 2 - cardW * 0.32, y0 + hudH / 2 - 4 * s - hudH * 0.36 + cardH * 0.3);
    ctx.rotate(-0.1);
    ctx.shadowColor = "rgba(0,111,255,0.8)";
    ctx.shadowBlur = 8;
    drawUniFiCard(ctx, -cardW / 2, -cardH / 2, cardW, cardH, true);
    ctx.restore();
  }
  // armor
  big(`${Math.floor(g.armor)}%`, colW * 3.5, g.armor > 0 ? "#7a9a3d" : "#8a7a5a");
  label("ARMOR", colW * 3.5);
  // arms + score
  ctx.textAlign = "center";
  ctx.font = `bold ${Math.round(15 * s + 4)}px ui-monospace, monospace`;
  for (const id of [1, 2, 3, 4] as WeaponId[]) {
    const x = colW * 4.5 + (id - 2.5) * 24 * s;
    ctx.fillStyle = g.weapon === id ? "#e8c45a" : g.weapons.has(id) ? "#e8dcc0" : "#4a3a28";
    ctx.fillText(String(id), x, y0 + hudH * 0.42);
  }
  ctx.font = `bold ${Math.round(10 * s + 2)}px ui-monospace, monospace`;
  ctx.fillStyle = "#a89878";
  ctx.textAlign = "right";
  ctx.fillText(`B${g.bullets} S${g.shells} C${g.cells}`, W - 8, y0 + hudH * 0.6);
  ctx.textAlign = "center";
  ctx.font = `bold ${Math.round(13 * s + 3)}px ui-monospace, monospace`;
  ctx.fillStyle = "#e8dcc0";
  ctx.fillText(Math.round(g.score).toLocaleString(), colW * 4.5, y0 + hudH * 0.78);
  label(`E1M${g.levelIdx + 1} · ${fmtTime(g.levelTime)}`, W - 8, "right");
}

function drawFace(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, g: Game) {
  const w = size * 0.78, h = size;
  const x = cx - w / 2, y = cy - h / 2;
  ctx.fillStyle = "#120d09";
  ctx.fillRect(x - 3, y - 3, w + 6, h + 6);
  ctx.fillStyle = g.health <= 0 ? "#8a7a6a" : "#c99a72";
  ctx.fillRect(x, y, w, h);
  // hair / helmet band
  ctx.fillStyle = "#4d5c3a";
  ctx.fillRect(x, y, w, h * 0.2);
  ctx.fillStyle = "#39452c";
  ctx.fillRect(x, y + h * 0.16, w, h * 0.06);
  // eyes (glance with bob)
  const glance = Math.sin(g.bobPhase * 0.5) * w * 0.05;
  const eyeY = y + h * 0.42;
  if (g.health <= 0) {
    ctx.strokeStyle = "#241a12";
    ctx.lineWidth = Math.max(1.6, w * 0.05);
    for (const ex of [x + w * 0.3, x + w * 0.7]) {
      ctx.beginPath();
      ctx.moveTo(ex - w * 0.08, eyeY - w * 0.08); ctx.lineTo(ex + w * 0.08, eyeY + w * 0.08);
      ctx.moveTo(ex + w * 0.08, eyeY - w * 0.08); ctx.lineTo(ex - w * 0.08, eyeY + w * 0.08);
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = "#f2ead8";
    ctx.fillRect(x + w * 0.18, eyeY - h * 0.06, w * 0.22, h * 0.12);
    ctx.fillRect(x + w * 0.6, eyeY - h * 0.06, w * 0.22, h * 0.12);
    ctx.fillStyle = "#1c1410";
    ctx.fillRect(x + w * 0.26 + glance, eyeY - h * 0.035, w * 0.07, h * 0.07);
    ctx.fillRect(x + w * 0.68 + glance, eyeY - h * 0.035, w * 0.07, h * 0.07);
    // angry brows
    ctx.fillStyle = "#3a2a1a";
    ctx.save();
    ctx.translate(x + w * 0.29, eyeY - h * 0.12);
    ctx.rotate(0.35);
    ctx.fillRect(-w * 0.13, -h * 0.025, w * 0.26, h * 0.05);
    ctx.restore();
    ctx.save();
    ctx.translate(x + w * 0.71, eyeY - h * 0.12);
    ctx.rotate(-0.35);
    ctx.fillRect(-w * 0.13, -h * 0.025, w * 0.26, h * 0.05);
    ctx.restore();
  }
  // nose + grimace
  ctx.fillStyle = "#a87a52";
  ctx.fillRect(cx - w * 0.045, y + h * 0.52, w * 0.09, h * 0.16);
  ctx.fillStyle = "#5a2e22";
  ctx.fillRect(x + w * 0.28, y + h * 0.78, w * 0.44, h * 0.1);
  ctx.fillStyle = "#e8dcc0";
  for (let i = 0; i < 4; i++) ctx.fillRect(x + w * (0.3 + i * 0.11), y + h * 0.78, w * 0.07, h * 0.045);
  // blood as health drops
  if (g.health < 70) {
    ctx.fillStyle = "rgba(160,22,16,0.85)";
    ctx.fillRect(x + w * 0.08, y + h * 0.2, w * 0.1, h * (g.health < 40 ? 0.55 : 0.3));
  }
  if (g.health < 45) {
    ctx.fillStyle = "rgba(160,22,16,0.8)";
    ctx.fillRect(x + w * 0.82, y + h * 0.22, w * 0.09, h * 0.42);
    ctx.fillRect(x + w * 0.4, y + h * 0.86, w * 0.2, h * 0.12);
  }
}

function drawAutomap(ctx: CanvasRenderingContext2D, W: number, viewH: number, g: Game) {
  ctx.fillStyle = "rgba(8,6,4,0.88)";
  ctx.fillRect(0, 0, W, viewH);
  const cell = Math.min((W * 0.92) / g.mapW, (viewH * 0.86) / g.mapH);
  const ox = (W - cell * g.mapW) / 2;
  const oy = (viewH - cell * g.mapH) / 2 + 8;
  for (let y = 0; y < g.mapH; y++) {
    for (let x = 0; x < g.mapW; x++) {
      if (!g.visited.has(`${x},${y}`)) continue;
      const ch = g.grid[y]![x]!;
      if (ch === "#") {
        ctx.fillStyle = "#8a6a48";
        ctx.fillRect(ox + x * cell, oy + y * cell, cell - 1, cell - 1);
      } else if (ch === "D" || ch === "L") {
        ctx.fillStyle = ch === "L" ? "#1e90ff" : "#e8c45a";
        ctx.fillRect(ox + x * cell, oy + y * cell, cell - 1, cell - 1);
      }
    }
  }
  // exit (only once you've been near it)
  if (g.visited.has(`${Math.floor(g.exitX)},${Math.floor(g.exitY)}`)) {
  ctx.fillStyle = "#7ac74d";
  ctx.beginPath();
  ctx.arc(ox + g.exitX * cell, oy + g.exitY * cell, cell * 0.42, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#0d1408";
  ctx.font = `bold ${Math.max(8, cell * 0.62)}px ui-monospace, monospace`;
  ctx.textAlign = "center";
  ctx.fillText("X", ox + g.exitX * cell, oy + g.exitY * cell + cell * 0.22);
  }
  // player arrow
  const px = ox + g.px * cell, py = oy + g.py * cell;
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(g.angle);
  ctx.fillStyle = "#e8dcc0";
  ctx.beginPath();
  ctx.moveTo(cell * 0.55, 0);
  ctx.lineTo(-cell * 0.4, -cell * 0.34);
  ctx.lineTo(-cell * 0.4, cell * 0.34);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = "#e8c45a";
  ctx.font = `bold ${Math.max(11, cell * 0.8)}px Impact, sans-serif`;
  ctx.fillText(LEVELS[g.levelIdx]!.name, W / 2, oy - 8);
}
