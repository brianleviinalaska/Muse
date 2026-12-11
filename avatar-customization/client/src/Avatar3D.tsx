import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { AvatarConfig } from "../../server/src/actions";

export type Avatar3DHandle = {
  /** PNG data URL of the current camera angle, 1024×1024. */
  snapshotCurrent: () => string | null;
  /** PNG data URL from straight in front, 1024×1024 (for Muse's avatar). */
  snapshotFront: () => string | null;
};

type Animated = {
  root: THREE.Group;
  baseY: number;
  head: THREE.Group | null;
  wingL: THREE.Group | null;
  wingR: THREE.Group | null;
  wingLBase: number;
  wingRBase: number;
  tail: THREE.Group | null;
  eyes: THREE.Group[];
};

/* ---------------- material / shape helpers ---------------- */

const materialCache = new Map<string, THREE.MeshStandardMaterial>();

function mat(color: string, rough = 0.9, metal = 0.0): THREE.MeshStandardMaterial {
  const key = `${color.toLowerCase()}|${rough}|${metal}`;
  const cached = materialCache.get(key);
  if (cached) return cached;
  if (materialCache.size > 400) materialCache.clear();
  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    roughness: metal > 0.3 ? Math.max(0.48, rough) : Math.max(0.86, rough),
    metalness: Math.min(metal, 0.22),
  });
  material.userData.shared = true;
  materialCache.set(key, material);
  return material;
}

function shade(hex: string, f: number): string {
  const c = new THREE.Color(hex);
  c.multiplyScalar(f);
  return `#${c.getHexString()}`;
}

function blend(a: string, b: string, t: number): string {
  return `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;
}

function darkerMaterial(material: THREE.Material, f: number): THREE.MeshStandardMaterial {
  const source = material as THREE.MeshStandardMaterial;
  const color = source.color ? `#${source.color.clone().multiplyScalar(f).getHexString()}` : "#6b4a35";
  return mat(color, 0.92);
}

function add(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  material: THREE.Material,
  pos: [number, number, number] = [0, 0, 0],
  rot: [number, number, number] = [0, 0, 0],
  scale: [number, number, number] = [1, 1, 1],
): THREE.Mesh {
  const m = new THREE.Mesh(geo, material);
  m.position.set(...pos);
  m.rotation.set(...rot);
  m.scale.set(...scale);
  m.castShadow = true;
  m.receiveShadow = false;
  parent.add(m);
  return m;
}

const geometryCache = new Map<string, THREE.BufferGeometry>();

function cachedGeometry<T extends THREE.BufferGeometry>(key: string, make: () => T): T {
  const cached = geometryCache.get(key);
  if (cached) return cached as T;
  if (geometryCache.size > 600) geometryCache.clear();
  const geo = make();
  geo.userData.shared = true;
  geometryCache.set(key, geo);
  return geo;
}

const sphere = (r = 1) =>
  cachedGeometry(`s|${r.toFixed(3)}`, () => new THREE.SphereGeometry(r, 26, 18));
const capsule = (r: number, len: number) =>
  cachedGeometry(`c|${r.toFixed(3)}|${len.toFixed(3)}`, () => new THREE.CapsuleGeometry(r, len, 8, 18));
const cyl = (rt: number, rb: number, h: number) =>
  cachedGeometry(`y|${rt.toFixed(3)}|${rb.toFixed(3)}|${h.toFixed(3)}`, () => new THREE.CylinderGeometry(rt, rb, h, 28));
const torus = (r: number, t: number, arc = Math.PI * 2) =>
  cachedGeometry(`t|${r.toFixed(3)}|${t.toFixed(3)}|${arc.toFixed(3)}`, () => new THREE.TorusGeometry(r, t, 14, 42, arc));
const rbox = (w: number, h: number, d: number, r = 0.06) =>
  cachedGeometry(
    `b|${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}|${r.toFixed(3)}`,
    () => new RoundedBoxGeometry(w, h, d, 5, Math.min(r, Math.min(w, h, d) / 2.01)),
  );

/** Plump sculpted petal/feather volume: rounded base, soft point, thick bevel. */
function petalGeometry(len: number, width: number, depth: number): THREE.ExtrudeGeometry {
  return cachedGeometry(`p|${len.toFixed(3)}|${width.toFixed(3)}|${depth.toFixed(3)}`, () => {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.bezierCurveTo(width * 0.92, -len * 0.06, width * 1.04, -len * 0.46, 0, -len);
  shape.bezierCurveTo(-width * 1.04, -len * 0.46, -width * 0.92, -len * 0.06, 0, 0);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    steps: 1,
    curveSegments: 10,
    bevelEnabled: true,
    bevelThickness: depth * 0.48,
    bevelSize: Math.min(width * 0.14, depth * 0.42),
    bevelSegments: 2,
  });
  geo.translate(0, 0, -depth / 2);
  return geo;
  });
}

/**
 * A layered clay feather. Origin at the base, tip pointing down (-Y).
 * A slightly larger darker petal sits behind it, giving the incised,
 * overlapping-scale edge seen in the reference render.
 */
function feather(
  parent: THREE.Object3D,
  len: number,
  width: number,
  material: THREE.Material,
  pos: [number, number, number],
  rotZ = 0,
  rotX = 0,
  rotY = 0,
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(...pos);
  g.rotation.set(rotX, rotY, rotZ);
  const depth = Math.max(0.065, width * 0.44);
  const geo = petalGeometry(len, width, depth);
  const outline = add(g, geo, darkerMaterial(material, 0.7), [0, 0.004, -0.02], [0, 0, 0], [1.09, 1.015, 0.9]);
  outline.castShadow = false;
  add(g, geo, material);
  if (len > 0.58) {
    const groove = add(
      g,
      capsule(Math.max(0.011, width * 0.065), len * 0.52),
      darkerMaterial(material, 0.78),
      [0, -len * 0.47, depth * 0.72],
      [0, 0, 0],
      [1, 1, 0.32],
    );
    groove.castShadow = false;
  }
  parent.add(g);
  return g;
}

function starGeo(r: number, depth: number): THREE.ExtrudeGeometry {
  return cachedGeometry(`star|${r.toFixed(3)}|${depth.toFixed(3)}`, () => {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.46;
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const x = Math.cos(a) * rad;
    const y = Math.sin(a) * rad;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: r * 0.08, bevelThickness: depth * 0.4, bevelSegments: 2 });
  });
}

function heartGeo(r: number, depth: number): THREE.ExtrudeGeometry {
  return cachedGeometry(`heart|${r.toFixed(3)}|${depth.toFixed(3)}`, () => {
  const s = new THREE.Shape();
  s.moveTo(0, -r * 0.85);
  s.bezierCurveTo(-r * 1.25, -r * 0.05, -r * 0.72, r * 0.95, 0, r * 0.38);
  s.bezierCurveTo(r * 0.72, r * 0.95, r * 1.25, -r * 0.05, 0, -r * 0.85);
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: r * 0.1, bevelThickness: depth * 0.4, bevelSegments: 2 });
  });
}

/* ---------------- model builder ---------------- */

function buildAvatar(c: AvatarConfig): Animated {
  const root = new THREE.Group();
  const isBird = c.character === "phoenix" || c.character === "owl";
  const isRobot = c.character === "robot";
  const hs = c.headSize / 100;
  const es = c.eyeSize / 100;
  const R = 0.85 * hs; // broad, merged clay head
  const headY = 2.2;
  const metal = isRobot ? 0.32 : 0.0;
  const rough = isRobot ? 0.58 : 0.92;

  // Keep the user's hues, but pull the parts toward one tonal clay family.
  const bellyHex = isRobot ? c.bellyColor : blend(c.bellyColor, c.bodyColor, 0.34);
  const accentHex = isRobot ? c.accentColor : blend(c.accentColor, c.bodyColor, 0.14);
  const detailHex = isRobot ? c.detailColor : blend(c.detailColor, c.bodyColor, 0.12);
  const body = mat(c.bodyColor, rough, metal);
  const bodyDark = mat(shade(c.bodyColor, 0.79), rough, metal);
  const bodyLight = mat(shade(c.bodyColor, 1.13), rough, metal);
  const belly = mat(bellyHex, rough, metal);
  const bellyDark = mat(shade(bellyHex, 0.86), rough, metal);
  const accent = mat(accentHex, rough, metal);
  const accentDark = mat(shade(accentHex, 0.74), rough, metal);
  const accentLight = mat(shade(accentHex, 1.17), rough, metal);
  const detail = mat(detailHex, 0.88, metal);
  const dark = mat("#241812", 0.72, 0.02);

  /* ----- tail (behind body) ----- */
  const tail = new THREE.Group();
  root.add(tail);
  if (c.tail === "fanned") {
    const spread = 0.08 + (c.tailFan / 100) * 0.2;
    for (let i = -3; i <= 3; i++) {
      const len = 1.52 - Math.abs(i) * 0.09;
      const m = i === 0 ? accentLight : i % 2 === 0 ? accent : bodyDark;
      feather(tail, len, 0.28, m, [i * 0.11, 0.5, -0.58 - Math.abs(i) * 0.025], Math.PI - i * spread, -0.14);
      const dirX = Math.sin(i * spread);
      const dirY = Math.cos(i * spread);
      add(
        tail,
        sphere(0.085),
        belly,
        [i * 0.11 + dirX * (len - 0.34), 0.5 + dirY * (len - 0.34), -0.47 - Math.abs(i) * 0.025],
        [0, 0, -i * spread],
        [1, 1.65, 0.38],
      );
    }
  } else if (c.tail === "long") {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.35, 0.75, -0.55),
      new THREE.Vector3(1.05, 0.55, -0.75),
      new THREE.Vector3(1.3, 1.15, -0.6),
      new THREE.Vector3(1.22, 1.85, -0.45),
    ]);
    add(tail, new THREE.TubeGeometry(curve, 36, 0.31, 22), accent);
    feather(tail, 0.62, 0.27, belly, [1.22, 1.72, -0.42], Math.PI - 0.18, -0.08);
  } else if (c.tail === "curled") {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.4, 0.7, -0.5),
      new THREE.Vector3(1.15, 0.75, -0.55),
      new THREE.Vector3(1.35, 1.5, -0.4),
      new THREE.Vector3(1.0, 2.0, -0.3),
    ]);
    add(tail, new THREE.TubeGeometry(curve, 36, 0.17, 18), accent);
    add(tail, sphere(0.2), belly, [0.97, 2.05, -0.3], [0, 0, 0], [1, 1.12, 1]);
  } else if (c.tail === "short") {
    add(tail, sphere(0.38), accent, [0, 0.72, -0.72], [0, 0, 0], [1.05, 0.82, 0.82]);
  }

  /* ----- legs & feet ----- */
  for (const s of [-1, 1]) {
    if (isRobot) {
      add(root, cyl(0.13, 0.15, 0.42), bodyDark, [s * 0.34, 0.32, 0]);
      add(root, rbox(0.42, 0.16, 0.62, 0.06), accentDark, [s * 0.34, 0.08, 0.1]);
    } else if (isBird) {
      add(root, capsule(0.115, 0.24), detail, [s * 0.31, 0.3, 0.04]);
      add(root, sphere(0.19), detail, [s * 0.31, 0.1, 0.15], [0, 0, 0], [1.2, 0.42, 1.45]);
      for (let t = -1; t <= 1; t++) {
        add(
          root,
          capsule(0.052, 0.17),
          detail,
          [s * 0.31 + t * 0.115, 0.075, 0.34],
          [Math.PI / 2.15, 0, -t * 0.42],
          [1, 1, 0.72],
        );
      }
    } else {
      add(root, capsule(0.21, 0.3), bodyDark, [s * 0.37, 0.34, 0.02]);
      add(root, sphere(0.27), belly, [s * 0.37, 0.13, 0.17], [0, 0, 0], [1.05, 0.52, 1.38]);
      for (let t = -1; t <= 1; t++) {
        add(root, sphere(0.075), bellyDark, [s * 0.37 + t * 0.13, 0.1, 0.46], [0, 0, 0], [1, 0.62, 0.8]);
      }
    }
  }

  /* ----- body ----- */
  if (isRobot) {
    add(root, rbox(1.72, 1.56, 1.22, 0.42), body, [0, 1.18, 0]);
    add(root, sphere(0.52), body, [0, 1.82, 0], [0, 0, 0], [1.12, 0.72, 0.92]);
    add(root, rbox(1.04, 0.96, 0.2, 0.18), belly, [0, 1.2, 0.58]);
    const lightCols = [c.accentColor, c.detailColor, c.accentColor];
    lightCols.forEach((col, i) => {
      const m = new THREE.MeshStandardMaterial({
        color: new THREE.Color(col),
        emissive: new THREE.Color(col),
        emissiveIntensity: 0.85,
        roughness: 0.3,
      });
      add(root, sphere(0.1), m, [(i - 1) * 0.3, 1.42, 0.66], [0, 0, 0], [1, 1, 0.5]);
    });
    add(root, rbox(0.62, 0.13, 0.06, 0.05), mat(shade(c.bellyColor, 1.5), 0.4, 0.3), [0, 1.08, 0.66]);
    add(root, cyl(0.3, 0.34, 0.3), bodyDark, [0, 2.02, 0]);
  } else {
    // One pear-shaped clay mass: the head sits into the shoulders with no neck gap.
    add(root, sphere(1), body, [0, 1.08, 0], [0, 0, 0], [0.99, 1.05, 0.85]);
    add(root, sphere(1), belly, [0, 0.96, 0.45], [0, 0, 0], [0.58, 0.7, 0.42]);
    add(root, sphere(0.54), body, [0, 1.8, 0.01], [0, 0, 0], [1.08, 0.8, 0.92]);
    add(root, sphere(0.46), bodyLight, [0, 1.68, 0.34], [0, 0, 0], [1.02, 0.72, 0.66]);
    if (isBird && (c.outfit === "none" || c.outfit === "scarf" || c.outfit === "bowtie")) {
      // Sculpted scallops wrap the chest and shoulders, as in the reference.
      const rows: { y: number; xs: number[]; len: number; width: number }[] = [
        { y: 1.9, xs: [-0.48, -0.24, 0, 0.24, 0.48], len: 0.34, width: 0.155 },
        { y: 1.66, xs: [-0.62, -0.38, -0.13, 0.13, 0.38, 0.62], len: 0.37, width: 0.17 },
        { y: 1.4, xs: [-0.68, -0.42, -0.15, 0.15, 0.42, 0.68], len: 0.39, width: 0.18 },
      ];
      rows.forEach((row, rowIndex) => {
        row.xs.forEach((x, i) => {
          const inside = Math.max(0.08, 1 - Math.pow(x / 1.02, 2) - Math.pow((row.y - 1.08) / 1.12, 2));
          const z = 0.86 * Math.sqrt(inside) + 0.035;
          const m = (i + rowIndex) % 3 === 0 ? accentLight : (i + rowIndex) % 2 ? bodyLight : body;
          feather(root, row.len, row.width, m, [x, row.y, z], -x * 0.2, -0.2, x * 0.34);
        });
      });
    }
  }

  /* ----- body pattern ----- */
  if (!isRobot && c.pattern !== "none" && c.outfit === "none") {
    if (c.pattern === "feathers") {
      const rows: { y: number; xs: number[] }[] = [
        { y: 1.18, xs: [-0.55, -0.28, 0, 0.28, 0.55] },
        { y: 0.92, xs: [-0.62, -0.35, -0.08, 0.2, 0.48] },
        { y: 0.66, xs: [-0.5, -0.24, 0.04, 0.32, 0.56] },
      ];
      rows.forEach((row, rowIndex) => {
        row.xs.forEach((x, i) => {
          const inside = Math.max(0.08, 1 - Math.pow(x / 1.0, 2) - Math.pow((row.y - 1.02) / 1.08, 2));
          const z = 0.87 * Math.sqrt(inside) + 0.04;
          const m = (i + rowIndex) % 2 ? belly : bellyDark;
          feather(root, 0.35, 0.165, m, [x, row.y, z], -x * 0.18, -0.16, x * 0.3);
        });
      });
    } else if (c.pattern === "spots") {
      const spots: [number, number, number, number][] = [
        [-0.55, 1.55, 0.58, 0.17], [0.6, 1.35, 0.52, 0.14], [-0.72, 0.95, 0.4, 0.13],
        [0.45, 0.72, 0.62, 0.16], [0.78, 1.7, 0.25, 0.12], [-0.3, 0.6, 0.7, 0.11],
      ];
      for (const [x, y, z, r] of spots) {
        add(root, sphere(r), accent, [x, y, z], [0, Math.atan2(x, z), 0], [1, 1, 0.35]);
      }
    } else if (c.pattern === "stripes") {
      for (let i = 0; i < 4; i++) {
        const y = 0.68 + i * 0.34;
        const rr = 0.9 * Math.sqrt(Math.max(0.15, 1 - Math.pow((y - 1.14) / 1.05, 2))) + 0.015;
        add(root, torus(rr, 0.055), accent, [0, y, 0], [Math.PI / 2, 0, 0], [1, 0.87, 1]);
      }
    } else if (c.pattern === "stars") {
      const pts: [number, number, number][] = [[-0.4, 1.45, 0.72], [0.42, 1.28, 0.7], [-0.18, 0.88, 0.8], [0.3, 0.66, 0.72], [0, 1.68, 0.66]];
      for (const [x, y, z] of pts) add(root, starGeo(0.13, 0.04), belly, [x, y, z - 0.02]);
    }
  }

  /* ----- outfit ----- */
  const outfitM = mat(c.outfitColor, 0.94, 0.0);
  const outfitDark = mat(shade(c.outfitColor, 0.72), 0.94, 0.0);
  if (c.outfit === "hoodie" || c.outfit === "tee") {
    add(root, sphere(1), outfitM, [0, 1.07, 0], [0, 0, 0], [1.03, 0.97, 0.89]);
    if (c.outfit === "tee") {
      add(root, torus(0.97, 0.1), belly, [0, 0.9, 0], [Math.PI / 2, 0, 0], [1, 0.88, 1]);
      add(root, torus(0.46, 0.085), outfitDark, [0, 1.84, 0.12], [Math.PI / 2.4, 0, 0]);
    } else {
      add(root, torus(0.55, 0.2), outfitDark, [0, 1.96, -0.18], [Math.PI / 2.6, 0, 0], [1, 1, 1.15]);
      add(root, rbox(0.76, 0.44, 0.18, 0.09), outfitDark, [0, 0.7, 0.78], [-0.18, 0, 0]);
      for (const s of [-1, 1]) {
        add(root, capsule(0.042, 0.3), belly, [s * 0.17, 1.6, 0.84], [0.15, 0, s * 0.12]);
        add(root, sphere(0.065), belly, [s * 0.2, 1.4, 0.86]);
      }
    }
  } else if (c.outfit === "jacket" || c.outfit === "vest") {
    // open-front shell: sphere with a phi gap at the front (+Z is phi = PI/2 in three.js sphere coords)
    const gap = c.outfit === "jacket" ? 0.62 : 0.85;
    const shell = new THREE.SphereGeometry(1, 48, 32, Math.PI / 2 + gap, Math.PI * 2 - gap * 2, 0.55, 2.15);
    const shellMaterial = outfitM.clone();
    shellMaterial.userData.shared = false;
    shellMaterial.side = THREE.DoubleSide;
    add(root, shell, shellMaterial, [0, 1.1, 0], [0, 0, 0], [1.04, 1.0, 0.9]);
    if (c.outfit === "jacket") {
      for (const s of [-1, 1]) {
        add(root, rbox(0.3, 0.72, 0.09, 0.04), outfitDark, [s * 0.42, 1.6, 0.66], [-0.15, s * 0.5, s * 0.25]);
      }
      add(root, capsule(0.03, 0.85), dark, [0, 1.05, 0.84], [0.1, 0, 0]);
    } else {
      for (let i = 0; i < 3; i++) add(root, sphere(0.055), detail, [0.3, 1.42 - i * 0.34, 0.78 - i * 0.04]);
    }
  } else if (c.outfit === "scarf") {
    add(root, torus(0.54, 0.22), outfitM, [0, 1.9, 0.02], [Math.PI / 2, 0, 0], [1, 0.92, 1]);
    add(root, torus(0.54, 0.07), belly, [0, 1.9, 0.02], [Math.PI / 2, 0, 0.5], [1, 0.92, 1]);
    add(root, rbox(0.38, 0.88, 0.16, 0.08), outfitDark, [0.44, 1.4, 0.68], [-0.12, -0.15, 0.1]);
    for (let i = 0; i < 4; i++) {
      add(root, capsule(0.032, 0.12), outfitDark, [0.33 + i * 0.085, 0.92, 0.72]);
    }
  } else if (c.outfit === "bowtie") {
    for (const s of [-1, 1]) {
      feather(root, 0.46, 0.22, outfitM, [s * 0.06, 1.88, 0.72], s * Math.PI / 2, -0.08);
    }
    add(root, sphere(0.15), outfitDark, [0, 1.88, 0.76], [0, 0, 0], [1, 1, 0.72]);
  }
  if (c.necklace && c.outfit !== "scarf" && c.outfit !== "bowtie") {
    add(root, torus(0.5, 0.042), detail, [0, 1.84, 0.1], [Math.PI / 2.5, 0, 0]);
    feather(root, 0.3, 0.15, accent, [0, 1.66, 0.82], 0, -0.12);
  }

  /* ----- wings / arms ----- */
  const makeWing = (side: number): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(side * 0.8, 1.68, 0.02);
    if (isBird) {
      // Broad clay wing-arms: three overlapping rows, every tip rounded.
      for (let i = 0; i < 5; i++) {
        feather(
          g,
          0.8 + i * 0.04,
          0.26,
          i % 2 ? accent : bodyDark,
          [side * (0.04 + i * 0.115), -0.2 - i * 0.035, -0.08 - i * 0.018],
          side * (0.08 + i * 0.105),
          -0.08,
          -side * 0.12,
        );
      }
      for (let i = 0; i < 4; i++) {
        feather(
          g,
          0.7,
          0.225,
          i % 2 ? bodyLight : accentLight,
          [side * (0.0 + i * 0.145), 0.06 - i * 0.035, 0.08],
          side * (0.05 + i * 0.1),
          -0.12,
          -side * 0.1,
        );
      }
      add(g, sphere(0.42), body, [side * 0.13, 0.18, 0.02], [0, 0, side * 0.38], [1.18, 0.88, 0.62]);
      for (let i = 0; i < 4; i++) {
        feather(
          g,
          0.48,
          0.19,
          i % 2 ? accentLight : bodyLight,
          [side * (-0.02 + i * 0.14), 0.3 - i * 0.025, 0.19],
          side * (0.03 + i * 0.11),
          -0.16,
          -side * 0.08,
        );
      }
    } else if (isRobot) {
      add(g, sphere(0.29), accent, [0, 0.05, 0], [0, 0, 0], [1, 1, 0.9]);
      add(g, capsule(0.19, 0.52), body, [side * 0.13, -0.43, 0], [0, 0, side * 0.18]);
      add(g, sphere(0.21), bodyDark, [side * 0.26, -0.88, 0.03], [0, 0, 0], [1, 1.08, 1]);
      for (let i = -1; i <= 1; i++) {
        add(g, capsule(0.055, 0.15), bodyDark, [side * 0.26 + i * 0.11, -1.1, 0.05], [0.3, 0, i * 0.3]);
      }
    } else {
      add(g, sphere(0.36), body, [side * 0.05, 0.08, 0], [0, 0, side * 0.3], [1.05, 0.9, 0.72]);
      add(g, capsule(0.25, 0.54), bodyDark, [side * 0.12, -0.42, 0.03], [0, 0, side * 0.16]);
      for (let i = 0; i < 3; i++) {
        feather(g, 0.42, 0.16, i % 2 ? bodyLight : bodyDark,
          [side * (0.0 + i * 0.13), 0.12 - i * 0.04, 0.2], side * (0.05 + i * 0.12), -0.14);
      }
      add(g, sphere(0.26), belly, [side * 0.22, -0.94, 0.07], [0, 0, 0], [1.02, 1.12, 1]);
      for (let i = -1; i <= 1; i++) {
        add(g, sphere(0.07), bellyDark, [side * 0.22 + i * 0.11, -1.14, 0.16], [0, 0, 0], [1, 0.9, 0.8]);
      }
    }
    root.add(g);
    return g;
  };
  let wingL: THREE.Group | null = null;
  let wingR: THREE.Group | null = null;
  let wingLBase = 0;
  let wingRBase = 0;
  if (c.wings !== "hidden") {
    const spreadAngle = 0.18 + (c.wingSpread / 100) * 0.5;
    const angleFor = (side: number) => {
      if (c.wings === "spread") return side * spreadAngle;
      if (c.wings === "wave") return side > 0 ? 2.45 : -0.1;
      return side * 0.1;
    };
    wingL = makeWing(-1);
    wingR = makeWing(1);
    wingLBase = angleFor(-1);
    wingRBase = angleFor(1);
    wingL.rotation.z = wingLBase;
    wingR.rotation.z = wingRBase;
  }

  /* ----- head ----- */
  const head = new THREE.Group();
  head.position.set(0, headY, 0);
  root.add(head);

  // ears (behind head sphere where needed)
  if (c.character === "fox" || c.character === "cat") {
    const tall = (c.character === "fox" ? 0.78 : 0.62) * hs;
    for (const s of [-1, 1]) {
      feather(head, tall, 0.34 * hs, body, [s * R * 0.58, R * 0.46, -0.06], Math.PI - s * 0.24, -0.06);
      feather(head, tall * 0.62, 0.19 * hs, accent, [s * R * 0.56, R * 0.52, 0.08], Math.PI - s * 0.24, -0.04);
    }
  } else if (c.character === "bear") {
    for (const s of [-1, 1]) {
      add(head, sphere(0.34 * hs), body, [s * R * 0.78, R * 0.7, -0.06]);
      add(head, sphere(0.18 * hs), accent, [s * R * 0.78, R * 0.7, 0.18], [0, 0, 0], [1, 1, 0.48]);
    }
  } else if (c.character === "owl") {
    for (const s of [-1, 1]) {
      feather(head, 0.62 * hs, 0.2 * hs, accent, [s * R * 0.66, R * 0.58, -0.08], Math.PI - s * 0.48, -0.08);
      feather(head, 0.46 * hs, 0.16 * hs, bodyLight, [s * R * 0.52, R * 0.66, 0.02], Math.PI - s * 0.3, -0.1);
    }
  } else if (isRobot) {
    for (const s of [-1, 1]) {
      add(head, sphere(0.22 * hs), accent, [s * (R + 0.08), 0, 0], [0, 0, 0], [0.62, 1, 1]);
      add(head, sphere(0.11 * hs), detail, [s * (R + 0.2), 0, 0], [0, 0, 0], [0.5, 1, 1]);
    }
  }

  if (isRobot) {
    add(head, rbox(R * 2.08, R * 1.96, R * 1.82, 0.36), body, [0, 0, 0]);
    add(head, rbox(R * 1.68, R * 1.52, 0.18, 0.26), mat("#1b2026", 0.62, 0.12), [0, -0.02, R * 0.87]);
    add(head, sphere(R * 0.42), bodyLight, [0, -R * 0.78, R * 0.34], [0, 0, 0], [1.15, 0.55, 0.7]);
  } else {
    add(head, sphere(R), body, [0, 0, 0], [0, 0, 0], [1.05, 0.95, 0.94]);
    // Full cheeks and a soft jaw, modeled as overlapping clay masses.
    for (const s of [-1, 1]) {
      add(head, sphere(R * 0.4), bodyLight, [s * R * 0.58, -R * 0.38, R * 0.46], [0, s * 0.25, s * 0.08], [1, 0.8, 0.64]);
    }
    add(head, sphere(R * 0.5), bodyLight, [0, -R * 0.64, R * 0.36], [0, 0, 0], [1.08, 0.64, 0.72]);
    if (c.character === "phoenix") {
      for (const s of [-1, 1]) {
        feather(head, 0.46 * hs, 0.18 * hs, bodyLight, [s * R * 0.7, -R * 0.18, R * 0.48], s * 0.34, -0.34, s * 0.28);
        feather(head, 0.38 * hs, 0.16 * hs, accentLight, [s * R * 0.82, R * 0.02, R * 0.34], s * 0.5, -0.28, s * 0.34);
      }
    }
    if (c.character === "owl") {
      for (const s of [-1, 1]) {
        add(head, sphere(R * 0.48), belly, [s * R * 0.36, R * 0.08, R * 0.68], [0, s * 0.3, 0], [1, 1.1, 0.42]);
        feather(head, 0.34 * hs, 0.15 * hs, bellyDark, [s * R * 0.62, -R * 0.28, R * 0.62], s * 0.28, -0.3, s * 0.2);
      }
    }
    if (c.character === "fox" || c.character === "bear") {
      add(head, sphere(R * 0.55), belly, [0, -R * 0.42, R * 0.6], [0, 0, 0], [1.08, 0.74, 0.88]);
    }
    if (c.character === "cat") {
      for (const s of [-1, 1]) {
        add(head, sphere(R * 0.36), belly, [s * R * 0.27, -R * 0.45, R * 0.68], [0, 0, 0], [1, 0.76, 0.62]);
      }
    }
  }

  /* crest / antenna */
  const topY = R * 0.8;
  if (c.crest !== "none") {
    if (isRobot) {
      if (c.crest === "mohawk") {
        add(head, rbox(0.14, 0.55, R * 1.3, 0.06), accent, [0, topY + 0.18, 0], [-0.1, 0, 0]);
      } else if (c.crest === "spiky") {
        for (const dx of [-0.4, 0, 0.4]) {
          add(head, cyl(0.035, 0.035, 0.5), detail, [dx, topY + 0.22, 0], [0, 0, -dx * 0.5]);
          add(head, sphere(0.08), accent, [dx * 1.25, topY + 0.48, 0]);
        }
      } else if (c.crest === "curly") {
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, topY, 0), new THREE.Vector3(-0.22, topY + 0.3, 0),
          new THREE.Vector3(0.16, topY + 0.5, 0), new THREE.Vector3(0.02, topY + 0.28, 0.08),
        ]);
        add(head, new THREE.TubeGeometry(curve, 24, 0.05, 10), detail);
        add(head, sphere(0.1), accent, [0.02, topY + 0.28, 0.08]);
      } else if (c.crest === "horns") {
        for (const s of [-1, 1]) {
          const curve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(s * R * 0.7, topY - 0.1, 0),
            new THREE.Vector3(s * (R + 0.22), topY + 0.15, 0),
            new THREE.Vector3(s * (R + 0.1), topY + 0.5, 0),
          ]);
          add(head, new THREE.TubeGeometry(curve, 20, 0.07, 12), detail);
        }
      } else {
        add(head, cyl(0.04, 0.04, 0.52), detail, [0, topY + 0.24, 0]);
        const bulb = new THREE.MeshStandardMaterial({
          color: new THREE.Color(c.accentColor),
          emissive: new THREE.Color(c.accentColor),
          emissiveIntensity: 0.9,
          roughness: 0.3,
        });
        add(head, sphere(0.14), bulb, [0, topY + 0.58, 0]);
      }
    } else if (c.crest === "tuft") {
      // Thick flame locks swept to one side, layered front-to-back.
      const locks: [number, number, number, number, number, THREE.Material][] = [
        [-0.46, -0.14, 1.02, 0.28, Math.PI + 0.92, accentDark],
        [-0.27, 0.0, 1.14, 0.31, Math.PI + 0.72, accent],
        [-0.04, 0.13, 1.1, 0.32, Math.PI + 0.52, accentLight],
        [0.2, 0.05, 0.94, 0.29, Math.PI + 0.34, accent],
        [0.4, -0.08, 0.74, 0.25, Math.PI + 0.16, accentDark],
        [0.08, 0.32, 0.64, 0.23, Math.PI + 0.58, detail],
      ];
      for (const [x, z, len, width, rotZ, m] of locks) {
        feather(head, len * hs, width * hs, m, [x * hs, topY - 0.24 * hs, z * hs], rotZ, -0.18, -0.08);
      }
    } else if (c.crest === "mohawk") {
      for (let i = 0; i < 6; i++) {
        const z = R * 0.62 - i * R * 0.26;
        const len = (0.8 - Math.abs(i - 2) * 0.07) * hs;
        feather(head, len, 0.22 * hs, i % 2 ? accent : accentLight, [0, topY - 0.14, z], Math.PI + 0.12, -0.28);
      }
    } else if (c.crest === "spiky") {
      for (let i = -2; i <= 2; i++) {
        feather(
          head,
          (0.72 - Math.abs(i) * 0.07) * hs,
          0.2 * hs,
          i % 2 ? accent : accentLight,
          [i * R * 0.3, topY - 0.16, -Math.abs(i) * 0.05],
          Math.PI - i * 0.3,
          -0.14,
        );
      }
    } else if (c.crest === "curly") {
      for (let i = -2; i <= 2; i++) {
        add(head, sphere(0.25 * hs), i % 2 ? accent : accentLight,
          [i * R * 0.32, topY + 0.08 + (i % 2 === 0 ? 0.1 : 0), 0], [0, 0, i * 0.2], [1, 0.92, 0.9]);
      }
      add(head, sphere(0.24 * hs), accent, [0, topY + 0.34, -0.12]);
      feather(head, 0.5 * hs, 0.18 * hs, detail, [0.12 * hs, topY + 0.18, 0.18], Math.PI + 0.42, -0.2);
    } else if (c.crest === "horns") {
      for (const s of [-1, 1]) {
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(s * R * 0.62, topY - 0.05, -0.05),
          new THREE.Vector3(s * (R + 0.3), topY + 0.18, -0.1),
          new THREE.Vector3(s * (R + 0.18), topY + 0.62, -0.05),
        ]);
        add(head, new THREE.TubeGeometry(curve, 24, 0.11 * hs, 16), detail);
        feather(head, 0.34 * hs, 0.12 * hs, detail, [s * (R + 0.18), topY + 0.52, -0.05], Math.PI - s * 0.16, -0.06);
      }
    }
  }

  /* face */
  const eyeDX = R * 0.37;
  const eyeY = R * 0.09;
  const eyeZ = isRobot ? R * 0.99 : R * 0.85;
  const eyeGroups: THREE.Group[] = [];
  const makeEye = (side: number) => {
    const g = new THREE.Group();
    g.position.set(side * eyeDX, eyeY, eyeZ);
    const style = c.eyes === "wink" && side > 0 ? "happy" : c.eyes;
    const ink = isRobot
      ? new THREE.MeshStandardMaterial({
          color: new THREE.Color(c.eyeColor),
          emissive: new THREE.Color(c.eyeColor),
          emissiveIntensity: 1.1,
          roughness: 0.3,
        })
      : mat(c.eyeColor === "#2b1a10" ? "#241812" : c.eyeColor, 0.35);
    if (style === "happy" || style === "sleepy") {
      const arc = add(g, torus(0.11 * es, 0.04 * es, Math.PI), ink, [0, 0, 0.035],
        [0, 0, style === "happy" ? 0 : Math.PI]);
      arc.castShadow = false;
    } else if (style === "dot") {
      add(g, sphere(0.055 * es), ink, [0, 0, 0.025], [0, 0, 0], [1, 1.12, 0.62]);
      add(g, sphere(0.016 * es), mat("#ffffff", 0.35), [0.018 * es, 0.025 * es, 0.065]);
    } else if (style === "star" || style === "heart") {
      const col = c.eyeColor === "#2b1a10" ? (style === "star" ? "#c98a3a" : "#a8503a") : c.eyeColor;
      const geo = style === "star" ? starGeo(0.14 * es, 0.07) : heartGeo(0.13 * es, 0.07);
      add(g, geo, mat(col, 0.82), [0, 0, 0.01]);
    } else if (isRobot) {
      add(g, sphere(0.14 * es), ink, [0, 0, 0.02], [0, 0, 0], [1, 1.18, 0.52]);
      add(g, sphere(0.04 * es), mat("#ffffff", 0.35), [0.045 * es, 0.065 * es, 0.09]);
    } else {
      // Small dark bead eyes set into the clay face — no white sclera.
      const bead = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(blend(c.eyeColor, "#1d120c", 0.58)),
        roughness: 0.24,
        clearcoat: 0.55,
        clearcoatRoughness: 0.32,
      });
      add(g, sphere(0.084 * es), bead, [0, 0, 0.025], [0, 0, 0], [1, 1.1, 0.64]);
      add(g, sphere(0.021 * es), mat("#ffffff", 0.3), [-0.026 * es, 0.034 * es, 0.082 * es]);
    }
    head.add(g);
    eyeGroups.push(g);
  };
  makeEye(-1);
  makeEye(1);

  if (c.brows !== "none" && !isRobot) {
    const browM = mat(shade(c.bodyColor, 0.45), 0.7);
    const w = c.brows === "bold" ? 0.05 : 0.034;
    const lift = c.brows === "raised" ? 0.09 : 0;
    for (const s of [-1, 1]) {
      const tilt = c.brows === "worried" ? s * 0.45 : -s * 0.12;
      add(head, capsule(w, 0.2 * es), browM,
        [s * eyeDX, eyeY + 0.3 * es + lift, eyeZ + 0.02], [0.2, s * 0.25, Math.PI / 2 + tilt]);
    }
  }

  // beak / nose: small, rounded, and tucked into the cheeks
  if (c.character === "phoenix") {
    add(head, sphere(0.3 * hs), detail, [0, -R * 0.22, R * 0.76], [0.12, 0, 0], [0.74, 0.6, 1.22]);
    add(head, sphere(0.2 * hs), detail, [0, -R * 0.37, R * 1.0], [0.48, 0, 0], [0.58, 0.52, 1.12]);
    add(head, sphere(0.21 * hs), mat(shade(detailHex, 0.82), 0.9), [0, -R * 0.5, R * 0.76], [0.18, 0, 0], [0.78, 0.42, 1]);
    add(head, torus(0.14 * hs, 0.016 * hs, Math.PI), mat(shade(detailHex, 0.58), 0.9),
      [0, -R * 0.4, R * 0.97], [0.18, 0, Math.PI], [1.05, 0.72, 1]);
  } else if (c.character === "owl") {
    add(head, sphere(0.17 * hs), detail, [0, -R * 0.24, R * 0.86], [0.25, 0, 0], [1, 0.78, 0.95]);
    add(head, sphere(0.11 * hs), detail, [0, -R * 0.38, R * 0.94], [0.45, 0, 0], [0.82, 0.72, 0.9]);
  } else if (c.character === "fox" || c.character === "bear") {
    add(head, sphere(0.16 * hs), detail, [0, -R * 0.3, R * 1.04], [0, 0, 0], [1.3, 0.82, 0.78]);
    add(head, sphere(0.035 * hs), mat("#ffffff", 0.35), [-0.05 * hs, -R * 0.24, R * 1.16]);
  } else if (c.character === "cat") {
    add(head, sphere(0.12 * hs), detail, [0, -R * 0.34, R * 0.96], [0.15, 0, 0], [1.28, 0.72, 0.62]);
  }

  // mouth (birds show it only for grin/open, tucked under the beak)
  const mouthY = isBird ? -R * 0.52 : -R * 0.58;
  const mouthZ = isRobot ? R * 0.98 : R * (isBird ? 0.72 : 0.92);
  const mouthM = isRobot
    ? new THREE.MeshStandardMaterial({
        color: new THREE.Color(c.eyeColor),
        emissive: new THREE.Color(c.eyeColor),
        emissiveIntensity: 0.9,
        roughness: 0.35,
      })
    : mat("#5d3423", 0.55);
  if (!isBird || c.mouth === "grin" || c.mouth === "open") {
    if (c.mouth === "grin") {
      add(head, sphere(0.2), mat("#6b3226", 0.55), [0, mouthY, mouthZ - 0.05], [0, 0, 0], [1.25, 0.75, 0.5]);
      add(head, rbox(0.34, 0.11, 0.06, 0.03), mat("#ffffff", 0.3), [0, mouthY + 0.07, mouthZ + 0.04]);
    } else if (c.mouth === "open") {
      add(head, sphere(0.13), mat("#6b3226", 0.55), [0, mouthY, mouthZ], [0, 0, 0], [0.95, 1.25, 0.45]);
      add(head, sphere(0.07), mat("#b06a52", 0.55), [0, mouthY - 0.06, mouthZ + 0.03], [0, 0, 0], [1, 0.6, 0.4]);
    } else if (c.mouth === "flat") {
      add(head, capsule(0.032, 0.26), mouthM, [0, mouthY, mouthZ], [0, 0, Math.PI / 2]);
    } else if (c.mouth === "smirk") {
      add(head, torus(0.17, 0.032, Math.PI * 0.75), mouthM, [0.05, mouthY + 0.06, mouthZ], [0, 0, Math.PI * 1.12]);
    } else if (c.mouth === "cat") {
      for (const s of [-1, 1]) {
        add(head, torus(0.1, 0.03, Math.PI), mouthM, [s * 0.1, mouthY + 0.05, mouthZ], [0, 0, Math.PI]);
      }
    } else {
      add(head, torus(0.19, 0.036, Math.PI), mouthM, [0, mouthY + 0.08, mouthZ], [0, 0, Math.PI]);
    }
  }

  if (c.blush && !isRobot) {
    const blushM = new THREE.MeshStandardMaterial({
      color: new THREE.Color("#c97b5a"), roughness: 0.8, transparent: true, opacity: 0.6,
    });
    for (const s of [-1, 1]) {
      add(head, sphere(0.15), blushM, [s * R * 0.62, -R * 0.32, R * 0.62], [0, s * 0.6, 0], [1.15, 0.65, 0.3]);
    }
  }
  if (c.freckles && !isRobot) {
    const fm = mat(shade(c.bodyColor, 0.45), 0.7);
    for (const dx of [-0.42, -0.3, -0.2, 0.2, 0.3, 0.42]) {
      add(head, sphere(0.028), fm, [dx * hs, -R * 0.3 + (Math.abs(dx) > 0.35 ? 0.05 : 0), R * 0.82]);
    }
  }
  if (c.whiskers && (c.character === "cat" || c.character === "fox")) {
    const wm = mat(shade(c.bellyColor, 0.6), 0.6);
    for (const s of [-1, 1]) {
      for (const dy of [0.05, -0.07]) {
        add(head, capsule(0.014, 0.55), wm, [s * R * 0.95, -R * 0.38 + dy, R * 0.55],
          [0, s * 0.5, Math.PI / 2 + (dy > 0 ? -s * 0.14 : s * 0.14)]);
      }
    }
  }

  /* headwear */
  const hw = mat(c.headwearColor, 0.94, 0.0);
  const hwDark = mat(shade(c.headwearColor, 0.72), 0.94, 0.0);
  if (c.headwear === "cap") {
    add(head, sphere(R * 1.06), hw, [0, R * 0.22, -0.03], [0, 0, 0], [1.03, 0.78, 0.96]);
    add(head, sphere(R * 0.72), hwDark, [0, R * 0.34, R * 0.88], [0.16, 0, 0], [1.18, 0.16, 0.92]);
    add(head, sphere(0.11), hwDark, [0, R * 1.03, -0.03]);
  } else if (c.headwear === "beanie") {
    add(head, sphere(R * 1.07), hw, [0, R * 0.26, -0.02], [0, 0, 0], [1.03, 0.82, 0.97]);
    add(head, torus(R * 1.0, 0.16), hwDark, [0, R * 0.34, 0], [Math.PI / 2, 0, 0], [1.03, 0.95, 1]);
    add(head, sphere(0.22), belly, [0, R * 1.14, -0.02]);
  } else if (c.headwear === "crown") {
    const gold = mat(c.headwearColor, 0.62, 0.42);
    add(head, cyl(R * 0.66, R * 0.73, 0.36), gold, [0, topY + 0.12, 0]);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      feather(head, 0.36, 0.13, gold, [Math.sin(a) * R * 0.64, topY + 0.24, Math.cos(a) * R * 0.64], Math.PI, 0, -a);
      add(head, sphere(0.065), i % 2 ? accent : belly, [Math.sin(a) * R * 0.72, topY + 0.1, Math.cos(a) * R * 0.72]);
    }
  } else if (c.headwear === "bow") {
    const g = new THREE.Group();
    g.position.set(R * 0.62, topY + 0.05, R * 0.3);
    g.rotation.z = 0.3;
    for (const s of [-1, 1]) {
      feather(g, 0.48, 0.24, hw, [s * 0.04, 0, 0], s * Math.PI / 2, -0.06);
    }
    add(g, sphere(0.15), hwDark, [0, 0, 0.05], [0, 0, 0], [1, 1, 0.72]);
    head.add(g);
  } else if (c.headwear === "flower") {
    const g = new THREE.Group();
    g.position.set(R * 0.68, topY - 0.02, R * 0.42);
    g.rotation.set(-0.3, 0.5, 0);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      add(g, sphere(0.14), hw, [Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0], [0, 0, 0], [1, 1, 0.45]);
    }
    add(g, sphere(0.11), detail, [0, 0, 0.05], [0, 0, 0], [1, 1, 0.6]);
    head.add(g);
  }

  /* eyewear */
  const ew = mat(c.eyewearColor, 0.78, 0.12);
  if (c.eyewear === "glasses" || c.eyewear === "monocle") {
    const sides = c.eyewear === "glasses" ? [-1, 1] : [1];
    const lensM = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color("#ffffff"), transparent: true, opacity: 0.16,
      roughness: 0.08, metalness: 0, depthWrite: false,
    });
    for (const s of sides) {
      add(head, torus(0.24 * es, 0.035), ew, [s * eyeDX, eyeY, eyeZ + 0.1]);
      const lens = add(head, cyl(0.23 * es, 0.23 * es, 0.015), lensM, [s * eyeDX, eyeY, eyeZ + 0.1], [Math.PI / 2, 0, 0]);
      lens.castShadow = false;
      lens.renderOrder = 3;
      if (c.eyewear === "glasses") {
        add(head, capsule(0.028, R * 0.72), ew, [s * (eyeDX + 0.3 * es + R * 0.3), eyeY + 0.1, eyeZ - R * 0.32],
          [Math.PI / 2, 0, 0]);
      }
    }
    if (c.eyewear === "glasses") {
      add(head, capsule(0.03, eyeDX * 2 - 0.3), ew, [0, eyeY + 0.08, eyeZ + 0.1], [0, 0, Math.PI / 2]);
    } else {
      for (let i = 0; i < 7; i++) {
        add(head, sphere(0.032), ew, [eyeDX + 0.2 + i * 0.045, eyeY - 0.22 - i * 0.13, eyeZ + 0.02 - i * 0.03]);
      }
    }
  } else if (c.eyewear === "sunglasses") {
    for (const s of [-1, 1]) {
      add(head, rbox(0.52 * es, 0.4 * es, 0.1, 0.09), ew, [s * eyeDX, eyeY, eyeZ + 0.09], [0, s * 0.12, 0]);
      add(head, rbox(0.3 * es, 0.07, 0.03, 0.03), mat("#ffffff", 0.2),
        [s * eyeDX - 0.05, eyeY + 0.08, eyeZ + 0.15], [0, 0, -0.5]);
      add(head, capsule(0.03, R * 0.72), ew, [s * (eyeDX + 0.34 * es + R * 0.28), eyeY + 0.12, eyeZ - R * 0.32],
        [Math.PI / 2, 0, 0]);
    }
    add(head, capsule(0.035, eyeDX * 2 - 0.34), ew, [0, eyeY + 0.12, eyeZ + 0.1], [0, 0, Math.PI / 2]);
  }

  /* headphones */
  if (c.headphones) {
    const hp = mat(c.headphoneColor, 0.88, 0.04);
    const hpLight = mat(shade(c.headphoneColor, 1.55), 0.9, 0.02);
    const hpDark = mat(shade(c.headphoneColor, 0.68), 0.92, 0.02);
    // Thick clay headband with a softer inner cushion.
    add(head, torus(R + 0.17, 0.135, Math.PI), hp, [0, 0.01, 0], [0, 0, 0]);
    add(head, torus(R + 0.1, 0.075, Math.PI * 0.72), hpDark, [0, 0.01, 0], [0, 0, Math.PI * 0.14]);
    for (const s of [-1, 1]) {
      add(head, capsule(0.07, 0.34), hp, [s * (R + 0.17), 0.3 * hs, 0], [0, 0, s * 0.08]);
      // Oval ear cup, inset ring, and center cap.
      add(head, sphere(0.39 * hs), hp, [s * (R + 0.16), -0.04, 0], [0, 0, s * 0.04], [0.58, 1.06, 0.94]);
      add(head, torus(0.25 * hs, 0.07 * hs), hpDark, [s * (R + 0.02), -0.04, 0], [0, Math.PI / 2, 0], [1, 1.12, 1]);
      add(head, torus(0.21 * hs, 0.045 * hs), hpLight, [s * (R + 0.37), -0.04, 0], [0, Math.PI / 2, 0], [1, 1.14, 1]);
      add(head, sphere(0.13 * hs), hpLight, [s * (R + 0.39), -0.04, 0], [0, 0, 0], [0.38, 1, 1]);
    }
  }

  const baseY = -c.offsetY / 55;
  root.position.y = baseY;
  const s = c.scale / 100;
  root.scale.setScalar(s);
  return { root, baseY, head, wingL, wingR, wingLBase, wingRBase, tail, eyes: eyeGroups };
}

function disposeGroup(g: THREE.Object3D) {
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      if (!o.geometry.userData.shared) o.geometry.dispose();
      const m = o.material;
      if (Array.isArray(m)) m.forEach((x) => { if (!x.userData.shared) x.dispose(); });
      else if (!m.userData.shared) m.dispose();
    }
  });
}

/* ---------------- background texture ---------------- */

function backgroundTexture(c: AvatarConfig): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.CanvasTexture(canvas);
  if (c.bgType === "gradient") {
    const grad = ctx.createLinearGradient(0, 0, 0, size);
    grad.addColorStop(0, shade(c.bgColor, 1.35));
    grad.addColorStop(1, c.bgColor2);
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = c.bgColor;
  }
  ctx.fillRect(0, 0, size, size);
  // Soft studio backdrop: a gentle pool of light behind the clay figure.
  const glow = ctx.createRadialGradient(256, 238, 40, 256, 262, 340);
  glow.addColorStop(0, "rgba(255,244,226,0.17)");
  glow.addColorStop(0.55, "rgba(255,244,226,0.05)");
  glow.addColorStop(1, "rgba(0,0,0,0.16)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = c.bgColor2;
  ctx.strokeStyle = c.bgColor2;
  if (c.bgType === "dots") {
    ctx.globalAlpha = 0.5;
    for (let r = 0; r < 8; r++)
      for (let col = 0; col < 8; col++) {
        ctx.beginPath();
        ctx.arc(36 + col * 64 + (r % 2 ? 32 : 0), 36 + r * 64, 8, 0, Math.PI * 2);
        ctx.fill();
      }
  } else if (c.bgType === "stars") {
    const pts: [number, number][] = [[66, 76], [154, 44], [384, 62], [450, 140], [84, 192], [432, 268], [56, 342], [456, 410], [122, 450], [360, 456], [256, 38], [204, 108], [330, 150], [110, 300]];
    pts.forEach(([x, y], i) => {
      ctx.globalAlpha = 0.5 + (i % 3) * 0.22;
      ctx.beginPath();
      ctx.moveTo(x, y - 14); ctx.lineTo(x + 4, y - 4); ctx.lineTo(x + 14, y); ctx.lineTo(x + 4, y + 4);
      ctx.lineTo(x, y + 14); ctx.lineTo(x - 4, y + 4); ctx.lineTo(x - 14, y); ctx.lineTo(x - 4, y - 4);
      ctx.closePath(); ctx.fill();
    });
  } else if (c.bgType === "rings") {
    ctx.globalAlpha = 0.42;
    ctx.lineWidth = 13;
    for (const r of [76, 134, 192, 250]) {
      ctx.beginPath(); ctx.arc(256, 262, r, 0, Math.PI * 2); ctx.stroke();
    }
  } else if (c.bgType === "rays") {
    ctx.globalAlpha = 0.32;
    for (let i = 0; i < 12; i++) {
      const a1 = (i * 30 * Math.PI) / 180;
      const a2 = ((i * 30 + 15) * Math.PI) / 180;
      ctx.beginPath();
      ctx.moveTo(256, 262);
      ctx.lineTo(256 + 410 * Math.cos(a1), 262 + 410 * Math.sin(a1));
      ctx.lineTo(256 + 410 * Math.cos(a2), 262 + 410 * Math.sin(a2));
      ctx.closePath(); ctx.fill();
    }
  } else if (c.bgType === "checker") {
    ctx.globalAlpha = 0.38;
    for (let r = 0; r < 8; r++)
      for (let col = 0; col < 8; col++)
        if ((r + col) % 2 === 0) ctx.fillRect(col * 64, r * 64, 64, 64);
  } else if (c.bgType === "hills") {
    ctx.globalAlpha = 0.92;
    ctx.beginPath(); ctx.arc(404, 94, 44, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = shade(c.bgColor, 0.72);
    ctx.beginPath(); ctx.ellipse(90, 552, 282, 154, 0, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = c.bgColor2;
    ctx.beginPath(); ctx.ellipse(436, 570, 294, 166, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* ---------------- component ---------------- */

type Stage = {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  avatar: Animated | null;
  bgTex: THREE.Texture | null;
  groundDisc: THREE.Mesh;
};

const frameRadius: Record<AvatarConfig["frame"], string> = {
  rounded: "28px",
  circle: "50%",
  squircle: "34%",
  square: "6px",
  arch: "999px 999px 24px 24px",
};

export const Avatar3D = forwardRef<Avatar3DHandle, { config: AvatarConfig }>(
  function Avatar3D({ config }, ref) {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const stageRef = useRef<Stage | null>(null);
    const configRef = useRef(config);
    configRef.current = config;
    const [failed, setFailed] = useState(false);
    const [spinning, setSpinning] = useState(false);
    const spinningRef = useRef(false);
    spinningRef.current = spinning;

    useImperativeHandle(ref, () => ({
      snapshotCurrent: () => snapshot(false),
      snapshotFront: () => snapshot(true),
    }));

    const snapshot = (front: boolean): string | null => {
      const st = stageRef.current;
      const mount = mountRef.current;
      if (!st || !mount) return null;
      const savedPos = st.camera.position.clone();
      const savedTarget = st.controls.target.clone();
      if (front) {
        st.camera.position.set(0, 1.98, 6.85);
        st.controls.target.set(0, 1.58, 0);
        st.camera.lookAt(st.controls.target);
      }
      st.renderer.setSize(1024, 1024, false);
      st.camera.aspect = 1;
      st.camera.updateProjectionMatrix();
      st.renderer.render(st.scene, st.camera);
      const url = st.renderer.domElement.toDataURL("image/png");
      st.camera.position.copy(savedPos);
      st.controls.target.copy(savedTarget);
      const w = mount.clientWidth || 512;
      const h = mount.clientHeight || 512;
      st.renderer.setSize(w, h, false);
      st.camera.aspect = w / h;
      st.camera.updateProjectionMatrix();
      st.controls.update();
      return url;
    };

    const setView = (pos: [number, number, number]) => {
      const st = stageRef.current;
      if (!st) return;
      st.camera.position.set(...pos);
      st.controls.target.set(0, 1.58, 0);
      st.controls.update();
    };

    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
      const st = stageRef.current;
      if (!st) return;
      const offset = st.camera.position.clone().sub(st.controls.target);
      const spherical = new THREE.Spherical().setFromVector3(offset);
      if (e.key === "ArrowLeft") spherical.theta -= Math.PI / 12;
      else if (e.key === "ArrowRight") spherical.theta += Math.PI / 12;
      else if (e.key === "ArrowUp") spherical.phi = Math.max(0.35, spherical.phi - Math.PI / 16);
      else if (e.key === "ArrowDown") spherical.phi = Math.min(1.65, spherical.phi + Math.PI / 16);
      else if (e.key === "+" || e.key === "=") spherical.radius = Math.max(3.2, spherical.radius * 0.88);
      else if (e.key === "-") spherical.radius = Math.min(9, spherical.radius * 1.14);
      else return;
      e.preventDefault();
      st.camera.position.copy(st.controls.target).add(new THREE.Vector3().setFromSpherical(spherical));
      st.controls.update();
    };

    // stage setup (once)
    useEffect(() => {
      const mount = mountRef.current;
      if (!mount) return;
      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
      } catch {
        setFailed(true);
        return;
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.05));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      // The avatar only bobs gently; re-rendering the shadow map every frame
      // is wasted work (and very slow under software WebGL).
      renderer.shadowMap.autoUpdate = false;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.02;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";
      renderer.domElement.style.display = "block";
      renderer.domElement.style.touchAction = "none";
      mount.appendChild(renderer.domElement);

      const scene = new THREE.Scene();

      const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 60);
      camera.position.set(1.85, 2.12, 6.55);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.target.set(0, 1.58, 0);
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.enablePan = false;
      controls.minDistance = 3.2;
      controls.maxDistance = 10.5;
      controls.minPolarAngle = 0.35;
      controls.maxPolarAngle = 1.65;
      controls.autoRotateSpeed = 2.4;
      controls.update();

      scene.add(new THREE.HemisphereLight(0xfff2e0, 0x3a2c20, 0.68));
      const key = new THREE.DirectionalLight(0xffe8cc, 2.05);
      key.position.set(3.5, 6, 4.5);
      key.castShadow = true;
      key.shadow.mapSize.set(512, 512);
      key.shadow.camera.left = -3; key.shadow.camera.right = 3;
      key.shadow.camera.top = 4; key.shadow.camera.bottom = -1;
      key.shadow.radius = 4;
      scene.add(key);
      const rim = new THREE.DirectionalLight(0xffb37a, 1.05);
      rim.position.set(-4, 3.5, -4.5);
      scene.add(rim);
      const fill = new THREE.DirectionalLight(0xdfe8ff, 0.34);
      fill.position.set(-3.5, 2, 4);
      scene.add(fill);

      // Low grey studio platform, like the oval floor in the reference.
      const groundDisc = new THREE.Mesh(
        new THREE.CylinderGeometry(1.62, 1.72, 0.09, 64),
        new THREE.MeshStandardMaterial({ color: 0x8f8f8f, roughness: 0.96, metalness: 0 }),
      );
      groundDisc.position.y = -0.045;
      groundDisc.scale.set(1, 1, 0.82);
      groundDisc.receiveShadow = true;
      scene.add(groundDisc);
      const shadowCatcher = new THREE.Mesh(
        new THREE.CircleGeometry(2.1, 48),
        new THREE.ShadowMaterial({ opacity: 0.24 }),
      );
      shadowCatcher.rotation.x = -Math.PI / 2;
      shadowCatcher.position.y = 0.006;
      shadowCatcher.receiveShadow = true;
      scene.add(shadowCatcher);

      const stage: Stage = { renderer, scene, camera, controls, avatar: null, bgTex: null, groundDisc };
      stageRef.current = stage;

      const resize = () => {
        const w = mount.clientWidth || 512;
        const h = mount.clientHeight || 512;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      };
      resize();
      const ro = new ResizeObserver(resize);
      ro.observe(mount);

      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const clock = new THREE.Clock();
      let raf = 0;
      let lastFrame = 0;
      const loop = () => {
        raf = requestAnimationFrame(loop);
        const nowMs = performance.now();
        if (nowMs - lastFrame < 42) return; // ~24fps is plenty for idle motion
        lastFrame = nowMs;
        const t = clock.getElapsedTime();
        const av = stage.avatar;
        if (av && !reduced) {
          av.root.position.y = av.baseY + Math.sin(t * 1.55) * 0.018;
          if (av.head) av.head.rotation.z = Math.sin(t * 0.85) * 0.024;
          if (av.wingL) av.wingL.rotation.z = av.wingLBase - Math.sin(t * 1.55) * 0.03;
          if (av.wingR) av.wingR.rotation.z = av.wingRBase + Math.sin(t * 1.55) * 0.03;
          if (av.tail) av.tail.rotation.z = Math.sin(t * 1.05) * 0.02;
          const blinkPhase = t % 3.6;
          const blink = blinkPhase > 3.42 ? Math.max(0.12, Math.abs(blinkPhase - 3.51) / 0.09) : 1;
          for (const eye of av.eyes) eye.scale.y = blink;
        }
        controls.autoRotate = spinningRef.current && !reduced;
        controls.update();
        renderer.render(scene, camera);
      };
      loop();

      return () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
        controls.dispose();
        if (stage.avatar) disposeGroup(stage.avatar.root);
        stage.bgTex?.dispose();
        renderer.dispose();
        mount.removeChild(renderer.domElement);
        stageRef.current = null;
      };
    }, []);

    // rebuild model + background when the design changes
    useEffect(() => {
      const st = stageRef.current;
      if (!st) return;
      if (st.avatar) {
        st.scene.remove(st.avatar.root);
        disposeGroup(st.avatar.root);
      }
      const avatar = buildAvatar(config);
      st.avatar = avatar;
      st.scene.add(avatar.root);
      st.renderer.shadowMap.needsUpdate = true;
      const tex = backgroundTexture(config);
      st.bgTex?.dispose();
      st.bgTex = tex;
      st.scene.background = tex;
      const bg = new THREE.Color(config.bgColor);
      const luminance = 0.2126 * bg.r + 0.7152 * bg.g + 0.0722 * bg.b;
      (st.groundDisc.material as THREE.MeshStandardMaterial).color.set(
        luminance < 0.32 ? "#8f8f8f" : shade(config.bgColor, 0.78),
      );
    }, [config]);

    if (failed) {
      return (
        <div className="flex h-full w-full items-center justify-center bg-[var(--surface)] px-6 text-center text-sm font-semibold text-[var(--dim)]"
          style={{ borderRadius: frameRadius[config.frame] }}>
          3D preview isn't available on this device (WebGL is off). Your design still saves and downloads below.
        </div>
      );
    }

    const viewBtn =
      "rounded-full bg-black/55 px-3 py-1.5 text-xs font-bold text-white backdrop-blur-sm active:bg-black/75";

    return (
      <div
        className="relative h-full w-full overflow-hidden"
        style={{ borderRadius: frameRadius[config.frame] }}
      >
        <div
          ref={mountRef}
          className="h-full w-full cursor-grab active:cursor-grabbing"
          role="application"
          aria-label={`3D ${config.character} avatar. Drag to rotate, pinch or scroll to zoom. Arrow keys rotate when focused.`}
          tabIndex={0}
          onKeyDown={onKeyDown}
        />
        <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-black/55 px-3 py-1.5 text-xs font-bold text-white backdrop-blur-sm">
          Drag to spin · pinch to zoom
        </span>
        {config.showName && config.displayName.trim() && (
          <span className="pointer-events-none absolute bottom-14 left-1/2 -translate-x-1/2 rounded-full bg-black/55 px-4 py-1.5 text-base font-bold text-white backdrop-blur-sm">
            {config.displayName}
          </span>
        )}
        <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-1.5">
          <button type="button" className={viewBtn} onClick={() => setView([0, 1.98, 6.85])}>
            Front
          </button>
          <button type="button" className={viewBtn} onClick={() => setView([6.85, 1.98, 0])}>
            Side
          </button>
          <button type="button" className={viewBtn} onClick={() => setView([0, 1.98, -6.85])}>
            Back
          </button>
          <button
            type="button"
            className={viewBtn}
            aria-pressed={spinning}
            onClick={() => setSpinning((v) => !v)}
          >
            {spinning ? "Stop spin" : "Spin"}
          </button>
        </div>
      </div>
    );
  },
);
