import * as THREE from "three";

export type Phase = "title" | "playing" | "paused" | "dead" | "victory";
export type WeaponId = "rifle" | "pistol";
export type Difficulty = "easy" | "normal" | "heroic" | "legendary";

export interface RadarDot { x: number; y: number; kind: string }
export interface HudState {
  phase: Phase;
  runId: number;
  shield: number;
  health: number;
  ammo: number;
  reserve: number;
  weapon: WeaponId;
  grenades: number;
  wave: number;
  enemiesLeft: number;
  kills: number;
  score: number;
  objective: string;
  message: string;
  reloading: boolean;
  scoped: boolean;
  crouching: boolean;
  hitmarkSeq: number;
  hitmarkKill: boolean;
  damage: number;
  lowShield: boolean;
  radar: RadarDot[];
  timeSec: number;
}

const DIFF: Record<Difficulty, { hp: number; dmg: number; acc: number; score: number }> = {
  easy: { hp: 0.75, dmg: 0.55, acc: 1.6, score: 0.8 },
  normal: { hp: 1, dmg: 1, acc: 1, score: 1 },
  heroic: { hp: 1.35, dmg: 1.45, acc: 0.75, score: 1.5 },
  legendary: { hp: 1.8, dmg: 2, acc: 0.55, score: 2.5 },
};

function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const rand = mulberry32(1337);

export function terrainHeight(x: number, z: number): number {
  const d = Math.max(Math.abs(x), Math.abs(z));
  const edge = d > 58 ? 17 * (1 - Math.exp(-Math.pow((d - 58) / 20, 2))) : 0;
  const gentle = 0.35 * Math.sin(x * 0.07) * Math.cos(z * 0.055) + 0.2 * Math.sin((x + z) * 0.045);
  const flat = clamp((Math.hypot(x, z + 8) - 14) / 22, 0, 1);
  return edge + gentle * flat;
}

interface Aabb { minX: number; maxX: number; minZ: number; maxZ: number; minY: number; maxY: number }
interface Surface { minX: number; maxX: number; minZ: number; maxZ: number; h0: number; h1: number; axis: "flat" | "z" | "x" }
interface CircleCol { x: number; z: number; r: number }

type EnemyKind = "grunt" | "jackal" | "elite" | "gold";
interface Enemy {
  id: number; kind: EnemyKind; group: THREE.Group;
  hp: number; maxHp: number; shield: number; maxShield: number;
  speed: number; range: number; dmg: number; score: number;
  shootCd: number; burst: number; strafeDir: number; strafeT: number;
  flash: number; shieldFlash: number; lastHit: number; panic: number;
  meleeCd: number; dead: boolean; deathT: number; fallV: number; landed: boolean;
  walkPhase: number; bubble: THREE.Mesh | null; mats: THREE.MeshStandardMaterial[];
  baseEmissive: { m: THREE.MeshStandardMaterial; e: THREE.Color; i: number }[];
}
interface Bolt { mesh: THREE.Mesh; vel: THREE.Vector3; dmg: number; life: number; active: boolean }
interface Grenade { mesh: THREE.Mesh; vel: THREE.Vector3; fuse: number; bounced: boolean; active: boolean }
interface Pickup { group: THREE.Group; kind: "health" | "ammo" | "grenade"; active: boolean; respawn: number; baseY: number }

class Sfx {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  muted = false;
  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.45;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }
  setMuted(m: boolean) { this.muted = m; if (this.master && this.ctx) this.master.gain.setValueAtTime(m ? 0 : 0.45, this.ctx.currentTime); }
  private noise(dur: number, freq: number, gain: number, type: BiquadFilterType = "lowpass") {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master); src.start();
  }
  private tone(freq0: number, freq1: number, dur: number, gain: number, type: OscillatorType = "sine", delay = 0) {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(freq0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, freq1), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }
  shot(pistol: boolean) { this.noise(pistol ? 0.16 : 0.09, pistol ? 3200 : 2200, pistol ? 0.5 : 0.32); this.tone(pistol ? 180 : 140, 55, 0.08, 0.25, "square"); }
  dry() { this.tone(900, 500, 0.04, 0.08, "square"); }
  reload() { this.tone(500, 300, 0.05, 0.12, "square"); this.tone(700, 400, 0.05, 0.12, "square", 0.35); this.tone(1000, 600, 0.06, 0.16, "square", 0.9); }
  swap() { this.noise(0.12, 1200, 0.12, "bandpass"); }
  plasma(dist: number) { const g = clamp(0.16 - dist * 0.003, 0.02, 0.16); this.tone(1400, 500, 0.18, g, "sawtooth"); }
  hitShield() { this.tone(1800, 900, 0.12, 0.2, "sawtooth"); }
  hitHealth() { this.noise(0.15, 500, 0.4); this.tone(120, 60, 0.15, 0.3, "sine"); }
  shieldBreak() { this.tone(2400, 300, 0.4, 0.25, "sawtooth"); }
  shieldUp() { this.tone(500, 1400, 0.7, 0.1, "sine"); }
  explosion() { this.noise(0.7, 300, 0.8); this.tone(90, 30, 0.6, 0.6, "sine"); }
  throwG() { this.noise(0.2, 900, 0.1, "bandpass"); }
  melee() { this.noise(0.15, 700, 0.25, "bandpass"); }
  meleeHit() { this.noise(0.12, 400, 0.45); this.tone(200, 70, 0.12, 0.3, "square"); }
  pickup() { this.tone(700, 700, 0.08, 0.15, "sine"); this.tone(1050, 1050, 0.12, 0.15, "sine", 0.09); }
  gruntDie() { this.tone(900, 300, 0.3, 0.12, "square"); }
  eliteDie() { this.tone(220, 60, 0.7, 0.25, "sawtooth"); }
  horn() { this.tone(196, 196, 1.4, 0.14, "sawtooth"); this.tone(294, 294, 1.4, 0.1, "sawtooth", 0.05); this.tone(392, 392, 1.2, 0.07, "sawtooth", 0.1); }
  checkpoint() { this.tone(660, 660, 0.15, 0.12, "sine"); this.tone(880, 880, 0.25, 0.12, "sine", 0.16); }
  jump() { this.noise(0.12, 600, 0.06, "bandpass"); }
  land() { this.noise(0.1, 350, 0.18); }
}

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d"); if (g) draw(g);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function softSprite(): THREE.Texture {
  return canvasTexture(64, 64, (g) => {
    const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.4, "rgba(255,255,255,0.55)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  });
}
const MAT = {
  std: (color: number, rough = 0.75, metal = 0.05) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }),
};
function box(w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
  return m;
}
function cyl(rt: number, rb: number, h: number, mat: THREE.Material, x = 0, y = 0, z = 0, seg = 10): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
  return m;
}
function sph(r: number, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), mat);
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
  return m;
}

export class Game {
  private container: HTMLElement;
  private onHud: (h: HudState) => void;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private raf = 0;
  private last = performance.now();
  private disposed = false;
  private sfx = new Sfx();
  private raycaster = new THREE.Raycaster();
  private shootables: THREE.Object3D[] = [];
  private staticBlockers: THREE.Object3D[] | null = null;
  private aabbs: Aabb[] = [];
  private surfaces: Surface[] = [];
  private circles: CircleCol[] = [];
  private enemies: Enemy[] = [];
  private bolts: Bolt[] = [];
  private grenades: Grenade[] = [];
  private pickups: Pickup[] = [];
  private tracers: { line: THREE.Line; life: number }[] = [];
  private nextId = 1;
  private difficulty: Difficulty = "normal";

  phase: Phase = "title";
  private runId = 0;
  private time = 0;
  private runTime = 0;
  private hudT = 0;
  private message = "";
  private messageT = 0;
  private objective = "Clear the valley";

  // player
  private pos = new THREE.Vector3(0, 0, 46);
  private velY = 0;
  private grounded = true;
  private yaw = 0; // facing -z
  private pitch = 0;
  private shield = 100;
  private health = 100;
  private lastDamage = -99;
  private shieldWasDown = false;
  private damageFlash = 0;
  private bobPhase = 0;
  private landDip = 0;
  private shake = 0;
  private keys = new Set<string>();
  private joyX = 0; private joyY = 0;
  private firing = false;
  // classic Halo control state: crouch (LS / Ctrl), gamepad sticks + triggers
  private touchCrouch = false;
  private padCrouch = false;
  private crouchAmt = 0;
  private padMoveX = 0; private padMoveY = 0;
  private padFiring = false;
  private padPrev: boolean[] = [];
  onRequestStart: (() => void) | null = null;
  private fireCd = 0;
  private weapon: WeaponId = "rifle";
  private ammo: Record<WeaponId, number> = { rifle: 32, pistol: 12 };
  private reserve: Record<WeaponId, number> = { rifle: 192, pistol: 60 };
  private grenadeCount = 4;
  private reloadT = 0;
  private swapT = 0;
  private meleeT = 0;
  private recoil = 0;
  private scoped = false;
  private kills = 0;
  private score = 0;
  private wave = 0;
  private spawnQueue: EnemyKind[] = [];
  private spawnT = 0;
  private intermission = 0;
  private deathT = 0;
  private hitmarkSeq = 0;
  private hitmarkKill = false;
  private muzzleLight: THREE.PointLight;
  private viewModel = new THREE.Group();
  private rifleModel = new THREE.Group();
  private pistolModel = new THREE.Group();
  private ammoCanvas: HTMLCanvasElement | null = null;
  private ammoTexture: THREE.CanvasTexture | null = null;
  private dropship: THREE.Group | null = null;
  private dropshipT = -1;
  private smokeT = 0;
  private podPos = new THREE.Vector3(-16, 0, 34);

  // particles
  private pCount = 1200;
  private pPos = new Float32Array(1200 * 3);
  private pCol = new Float32Array(1200 * 3);
  private pVel = new Float32Array(1200 * 3);
  private pLife = new Float32Array(1200);
  private pMaxLife = new Float32Array(1200);
  private pGrav = new Float32Array(1200);
  private pHead = 0;
  private pGeo = new THREE.BufferGeometry();

  constructor(container: HTMLElement, onHud: (h: HudState) => void) {
    this.container = container;
    this.onHud = onHud;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.45;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;";
    container.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.08, 900);
    this.scene.add(this.camera);
    this.muzzleLight = new THREE.PointLight(0xffc266, 0, 9, 1.8);
    this.scene.add(this.muzzleLight);
    this.buildWorld();
    this.buildViewModel();
    this.buildParticles();
    this.resize();
    window.addEventListener("resize", this.resize);
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    this.renderer.domElement.addEventListener("pointerdown", this.onPointerDown);
    this.renderer.domElement.addEventListener("wheel", this.onWheel, { passive: false });
    window.addEventListener("pointermove", this.onPointerMove);
    window.addEventListener("pointerup", this.onPointerUp);
    document.addEventListener("pointerlockchange", this.onLockChange);
    this.pos.y = terrainHeight(this.pos.x, this.pos.z);
    this.emitHud();
    this.last = performance.now();
    const loop = (now: number) => {
      if (this.disposed) return;
      try {
        const dt = clamp((now - this.last) / 1000, 0, 0.05);
        this.last = now;
        this.update(dt);
        this.renderer.render(this.scene, this.camera);
      } catch (err) {
        console.error(err);
      } finally {
        this.raf = requestAnimationFrame(loop);
      }
    };
    this.raf = requestAnimationFrame(loop);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.resize);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("pointermove", this.onPointerMove);
    window.removeEventListener("pointerup", this.onPointerUp);
    this.renderer.domElement.removeEventListener("wheel", this.onWheel);
    document.removeEventListener("pointerlockchange", this.onLockChange);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private resize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };

  setDifficulty(d: Difficulty) { this.difficulty = d; }
  setMuted(m: boolean) { this.sfx.ensure(); this.sfx.setMuted(m); }
  setJoystick(x: number, y: number) { this.joyX = x; this.joyY = y; }
  setFiring(f: boolean) { this.firing = f; if (f) this.sfx.ensure(); }
  setCrouch(c: boolean) { this.touchCrouch = c; this.emitHud(); }
  private isCrouching() {
    return this.phase === "playing" && (this.touchCrouch || this.padCrouch || this.keys.has("control") || this.keys.has("c"));
  }
  look(dx: number, dy: number) {
    if (this.phase !== "playing") return;
    const s = this.scoped ? 0.0016 : 0.0034;
    this.yaw -= dx * s;
    this.pitch = clamp(this.pitch - dy * s, -1.35, 1.35);
  }

  // ---------- world ----------
  private addShootable(obj: THREE.Object3D) { this.shootables.push(obj); }
  private addBoxCollider(cx: number, cy: number, cz: number, w: number, h: number, d: number, surface = true) {
    this.aabbs.push({ minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, minY: cy - h / 2, maxY: cy + h / 2 });
    if (surface) this.surfaces.push({ minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, h0: cy + h / 2, h1: cy + h / 2, axis: "flat" });
  }

  private buildWorld() {
    const scene = this.scene;
    scene.fog = new THREE.Fog(0xa8c8e0, 90, 340);
    // sky dome
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(760, 24, 14),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false,
        vertexShader: "varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
        fragmentShader: `varying vec3 vP; void main(){
          float h = normalize(vP).y;
          vec3 horizon = vec3(0.74,0.87,0.96);
          vec3 zenith = vec3(0.14,0.44,0.86);
          vec3 c = mix(horizon, zenith, smoothstep(0.0,0.55,h));
          gl_FragColor = vec4(c,1.0);
        }`,
      }),
    );
    scene.add(sky);

    const hemi = new THREE.HemisphereLight(0xcfe6ff, 0x4a5d33, 1.35);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff2d8, 3.2);
    sun.position.set(60, 90, 30);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -85; sun.shadow.camera.right = 85;
    sun.shadow.camera.top = 85; sun.shadow.camera.bottom = -85;
    sun.shadow.camera.far = 260;
    sun.shadow.bias = -0.0006;
    scene.add(sun);
    scene.add(new THREE.AmbientLight(0xffffff, 0.22));

    // the ring arcing across the sky
    const ringTex = canvasTexture(1024, 128, (g) => {
      g.fillStyle = "#7fae56"; g.fillRect(0, 0, 1024, 128);
      const r = mulberry32(42);
      for (let i = 0; i < 260; i++) {
        g.fillStyle = ["#5d8f3e", "#93bd68", "#4d7a34", "#a8c47e"][Math.floor(r() * 4)] ?? "#5d8f3e";
        g.beginPath(); g.ellipse(r() * 1024, r() * 128, 12 + r() * 46, 5 + r() * 14, 0, 0, Math.PI * 2); g.fill();
      }
      for (let i = 0; i < 40; i++) {
        g.fillStyle = "rgba(70,130,190,0.85)";
        g.beginPath(); g.ellipse(r() * 1024, r() * 128, 10 + r() * 34, 4 + r() * 9, 0, 0, Math.PI * 2); g.fill();
      }
      for (let i = 0; i < 90; i++) {
        g.fillStyle = "rgba(255,255,255,0.75)";
        g.beginPath(); g.ellipse(r() * 1024, r() * 128, 14 + r() * 40, 3 + r() * 7, 0, 0, Math.PI * 2); g.fill();
      }
      g.fillStyle = "rgba(60,64,70,0.9)"; g.fillRect(0, 0, 1024, 7); g.fillRect(0, 121, 1024, 7);
    });
    ringTex.wrapS = THREE.RepeatWrapping; ringTex.repeat.set(10, 1);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(285, 12, 8, 90, 2.5),
      new THREE.MeshBasicMaterial({ map: ringTex, fog: false }),
    );
    ring.position.set(10, -198, -210);
    ring.rotation.set(0.1, 0, (Math.PI - 2.5) / 2);
    ring.scale.set(1, 1, 0.45);
    scene.add(ring);
    const ringEdge = new THREE.Mesh(
      new THREE.TorusGeometry(285, 12.7, 4, 90, 2.5),
      new THREE.MeshBasicMaterial({ color: 0x9fd8e8, transparent: true, opacity: 0.13, fog: false }),
    );
    ringEdge.position.copy(ring.position); ringEdge.rotation.copy(ring.rotation); ringEdge.scale.copy(ring.scale);
    scene.add(ringEdge);

    // clouds
    const cloudTex = softSprite();
    for (let i = 0; i < 26; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, transparent: true, opacity: 0.5, depthWrite: false, fog: false }));
      const a = rand() * Math.PI * 2;
      sp.position.set(Math.cos(a) * (180 + rand() * 220), 70 + rand() * 90, Math.sin(a) * (180 + rand() * 220));
      sp.scale.set(90 + rand() * 110, 18 + rand() * 20, 1);
      scene.add(sp);
    }

    // terrain with vertex colors
    const size = 300, seg = 100;
    const geo = new THREE.PlaneGeometry(size, size, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const posAttr = geo.attributes.position;
    if (!posAttr) throw new Error("terrain geometry missing position attribute");
    const colors = new Float32Array(posAttr.count * 3);
    const cGrass = new THREE.Color(0x47702f), cGrass2 = new THREE.Color(0x5c8a3c);
    const cDirt = new THREE.Color(0x7a6a4c), cRock = new THREE.Color(0x6e6e68), cSand = new THREE.Color(0xb3a67e);
    const tmp = new THREE.Color();
    const nr = mulberry32(7);
    const noiseGrid: number[] = [];
    for (let i = 0; i < 64 * 64; i++) noiseGrid.push(nr());
    const noiseAt = (x: number, z: number) => {
      const gx = clamp(Math.floor((x + 150) / 300 * 63), 0, 63);
      const gz = clamp(Math.floor((z + 150) / 300 * 63), 0, 63);
      return noiseGrid[gz * 64 + gx] ?? 0.5;
    };
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i), z = posAttr.getZ(i);
      const h = terrainHeight(x, z);
      posAttr.setY(i, h);
      const n = noiseAt(x, z);
      tmp.copy(cGrass).lerp(cGrass2, n);
      if (n > 0.82) tmp.lerp(cDirt, 0.55);
      const pathDist = Math.abs(x + Math.sin(z * 0.05) * 3);
      if (pathDist < 3.2 && z > -20 && z < 58) tmp.lerp(cSand, 0.5 * (1 - pathDist / 3.2));
      if (h > 3.5) tmp.lerp(cRock, clamp((h - 3.5) / 7, 0, 0.9));
      colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const terrain = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, flatShading: true }));
    terrain.receiveShadow = true;
    terrain.name = "terrain";
    scene.add(terrain);
    this.addShootable(terrain);

    // pond
    const pond = new THREE.Mesh(new THREE.CircleGeometry(7, 24), new THREE.MeshStandardMaterial({ color: 0x3d7ea6, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.88 }));
    pond.rotation.x = -Math.PI / 2;
    pond.position.set(24, terrainHeight(24, 18) + 0.06, 18);
    pond.receiveShadow = true;
    scene.add(pond);

    this.buildStructure();
    this.buildNature();
    this.buildProps();
    this.buildPickups();
    this.buildDropship();
  }

  private buildStructure() {
    const g = new THREE.Group();
    const stoneTex = canvasTexture(256, 256, (c) => {
      c.fillStyle = "#a7adb5"; c.fillRect(0, 0, 256, 256);
      const r = mulberry32(11);
      for (let i = 0; i < 500; i++) { c.fillStyle = `rgba(${125 + r() * 65},${130 + r() * 65},${135 + r() * 65},0.22)`; c.fillRect(r() * 256, r() * 256, 3 + r() * 14, 3 + r() * 14); }
      c.strokeStyle = "rgba(40,44,50,0.65)"; c.lineWidth = 3;
      c.strokeRect(4, 4, 248, 248); c.beginPath(); c.moveTo(0, 128); c.lineTo(256, 128); c.moveTo(128, 0); c.lineTo(128, 256); c.stroke();
      c.strokeStyle = "rgba(90,200,225,0.5)"; c.lineWidth = 2;
      c.beginPath(); c.moveTo(20, 236); c.lineTo(120, 236); c.lineTo(150, 206); c.stroke();
    });
    stoneTex.wrapS = stoneTex.wrapT = THREE.RepeatWrapping;
    stoneTex.repeat.set(2, 2);
    const stone = new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.55, metalness: 0.35 });
    const darkMetal = MAT.std(0x3c4249, 0.4, 0.7);
    const glow = new THREE.MeshStandardMaterial({ color: 0x11333d, emissive: 0x53c8e8, emissiveIntensity: 2.2, roughness: 0.3 });

    const topY = 1.5;
    const platform = box(22, 2.6, 17, stone, 0, topY - 1.3, -8);
    g.add(platform);
    this.addShootable(platform);
    this.addBoxCollider(0, topY - 1.3, -8, 22, 2.6, 17);
    // glowing trim around platform edge
    const trim = box(22.3, 0.14, 17.3, glow, 0, topY - 0.25, -8);
    trim.castShadow = false;
    g.add(trim);
    // front steps
    for (let i = 0; i < 4; i++) {
      const h = topY - i * 0.375;
      const step = box(7, h + 1, 1.1, stone, 0, (h - 1) / 2 + 0.0, 1.05 + i * 1.05);
      step.position.y = h / 2 - 0.5;
      g.add(step); this.addShootable(step);
      this.surfaces.push({ minX: -3.5, maxX: 3.5, minZ: 0.5 + i * 1.05, maxZ: 1.6 + i * 1.05, h0: h, h1: h, axis: "flat" });
    }
    // side ramps
    for (const side of [-1, 1]) {
      const ramp = box(3.4, 0.35, 10, stone, side * 12.6, topY / 2, -3);
      ramp.rotation.x = Math.atan2(topY, 10);
      g.add(ramp); this.addShootable(ramp);
      this.surfaces.push({ minX: side * 12.6 - 1.7, maxX: side * 12.6 + 1.7, minZ: -8, maxZ: 2, h0: topY, h1: 0, axis: "z" });
    }
    // back wall with glowing doorway
    const wallL = box(8, 9, 1.4, stone, -6.5, topY + 4.5, -15.8);
    const wallR = box(8, 9, 1.4, stone, 6.5, topY + 4.5, -15.8);
    const lintel = box(5.4, 3.4, 1.4, stone, 0, topY + 7.3, -15.8);
    g.add(wallL, wallR, lintel);
    for (const w of [wallL, wallR, lintel]) this.addShootable(w);
    this.addBoxCollider(-6.5, topY + 4.5, -15.8, 8, 9, 1.4, false);
    this.addBoxCollider(6.5, topY + 4.5, -15.8, 8, 9, 1.4, false);
    const doorGlow = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 5.6), new THREE.MeshBasicMaterial({ color: 0x2b7d99, transparent: true, opacity: 0.75 }));
    doorGlow.position.set(0, topY + 2.8, -16.6);
    g.add(doorGlow);
    const doorFrame = box(5.2, 0.25, 0.3, glow, 0, topY + 5.7, -15.1);
    g.add(doorFrame);
    // tall slanted pillars + beam
    for (const side of [-1, 1]) {
      const pillar = box(1.8, 15, 2.6, stone, side * 8.6, topY + 6.8, -13.5);
      pillar.rotation.z = side * -0.1;
      g.add(pillar); this.addShootable(pillar);
      this.addBoxCollider(side * 8.6, topY + 6.8, -13.5, 2.4, 15, 2.8, false);
      const strip = box(0.22, 11, 0.22, glow, side * 7.55, topY + 6.2, -12.1);
      strip.rotation.z = side * -0.1;
      g.add(strip);
      const fin = box(0.5, 6, 3.4, darkMetal, side * 10.6, topY + 2.6, -6);
      fin.rotation.z = side * 0.16;
      g.add(fin); this.addShootable(fin);
      this.circles.push({ x: side * 10.6, z: -6, r: 1.1 });
    }
    const beam = box(19, 1.6, 2.4, stone, 0, topY + 13.6, -13.5);
    g.add(beam); this.addShootable(beam);
    const beamGlow = box(17, 0.22, 0.22, glow, 0, topY + 12.75, -12.2);
    g.add(beamGlow);
    // holo pedestal center platform
    const ped = cyl(0.7, 1.0, 1.1, darkMetal, 0, topY + 0.55, -9, 8);
    g.add(ped); this.addShootable(ped);
    this.circles.push({ x: 0, z: -9, r: 1.0 });
    const holo = new THREE.Mesh(new THREE.OctahedronGeometry(0.55), new THREE.MeshStandardMaterial({ color: 0x1a4a5a, emissive: 0x53c8e8, emissiveIntensity: 1.6, transparent: true, opacity: 0.9 }));
    holo.position.set(0, topY + 1.9, -9);
    holo.name = "holo";
    g.add(holo);
    this.scene.add(g);
  }

  private buildNature() {
    const r = mulberry32(99);
    const treePos: { x: number; z: number; s: number }[] = [];
    let guard = 0;
    while (treePos.length < 85 && guard++ < 3000) {
      const x = (r() * 2 - 1) * 72;
      const z = (r() * 2 - 1) * 72;
      if (Math.abs(x) < 16 && z > -24 && z < 58) continue;
      if (Math.hypot(x, z - 46) < 9) continue;
      if (Math.hypot(x - 24, z - 18) < 10) continue;
      if (treePos.some((t) => Math.hypot(t.x - x, t.z - z) < 5)) continue;
      treePos.push({ x, z, s: 0.8 + r() * 0.9 });
    }
    const dummy = new THREE.Object3D();
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.38, 2.6, 7), MAT.std(0x5a4230, 0.95), treePos.length);
    const coneMats = [MAT.std(0x2e5d33, 0.9), MAT.std(0x38693a, 0.9), MAT.std(0x2a5230, 0.9)];
    const cones = coneMats.map((m, i) => new THREE.InstancedMesh(new THREE.ConeGeometry(2.1 - i * 0.55, 3.4, 8), m, treePos.length));
    treePos.forEach((t, i) => {
      const y = terrainHeight(t.x, t.z);
      dummy.rotation.set(0, r() * Math.PI * 2, 0);
      dummy.position.set(t.x, y + 1.3 * t.s, t.z);
      dummy.scale.setScalar(t.s);
      dummy.updateMatrix(); trunk.setMatrixAt(i, dummy.matrix);
      cones.forEach((c, layer) => {
        dummy.position.set(t.x, y + (3.1 + layer * 1.7) * t.s, t.z);
        dummy.updateMatrix(); c.setMatrixAt(i, dummy.matrix);
      });
      if (Math.abs(t.x) < 66 && Math.abs(t.z) < 66) this.circles.push({ x: t.x, z: t.z, r: 0.55 });
    });
    trunk.castShadow = true;
    cones.forEach((c) => { c.castShadow = true; this.scene.add(c); this.addShootable(c); });
    this.scene.add(trunk);
    this.addShootable(trunk);

    // rocks
    const rockCount = 46;
    const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), MAT.std(0x77776f, 0.95), rockCount);
    for (let i = 0; i < rockCount; i++) {
      let x = (r() * 2 - 1) * 68, z = (r() * 2 - 1) * 68;
      if (Math.abs(x) < 15 && z > -22 && z < 56) { x += x < 0 ? -16 : 16; }
      const s = 0.5 + r() * 1.7;
      dummy.position.set(x, terrainHeight(x, z) + s * 0.3, z);
      dummy.rotation.set(r() * 3, r() * 3, r() * 3);
      dummy.scale.set(s, s * (0.6 + r() * 0.5), s);
      dummy.updateMatrix(); rocks.setMatrixAt(i, dummy.matrix);
      if (s > 0.9) this.circles.push({ x, z, r: s * 0.85 });
    }
    rocks.castShadow = true; rocks.receiveShadow = true;
    this.scene.add(rocks);
    this.addShootable(rocks);

    // cliff ring silhouettes
    const cliffMat = MAT.std(0x5d6b52, 1);
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * Math.PI * 2 + r() * 0.15;
      const dist = 125 + r() * 55;
      const h = 16 + r() * 22;
      const cliff = new THREE.Mesh(new THREE.ConeGeometry(15 + r() * 16, h, 7), cliffMat);
      cliff.position.set(Math.cos(a) * dist, h / 2 - 4, Math.sin(a) * dist);
      cliff.rotation.y = r() * 3;
      this.scene.add(cliff);
    }
    // grass tufts
    const tuftCount = 500;
    const tufts = new THREE.InstancedMesh(new THREE.ConeGeometry(0.16, 0.55, 5), MAT.std(0x4c7a34, 0.95), tuftCount);
    for (let i = 0; i < tuftCount; i++) {
      const x = (r() * 2 - 1) * 66, z = (r() * 2 - 1) * 66;
      dummy.position.set(x, terrainHeight(x, z) + 0.24, z);
      dummy.rotation.set((r() - 0.5) * 0.4, r() * 3, (r() - 0.5) * 0.4);
      dummy.scale.setScalar(0.8 + r() * 1.1);
      dummy.updateMatrix(); tufts.setMatrixAt(i, dummy.matrix);
    }
    this.scene.add(tufts);
  }

  private buildProps() {
    const crateTex = canvasTexture(128, 128, (c) => {
      c.fillStyle = "#5c6647"; c.fillRect(0, 0, 128, 128);
      c.strokeStyle = "#39402c"; c.lineWidth = 8; c.strokeRect(4, 4, 120, 120);
      c.beginPath(); c.moveTo(0, 0); c.lineTo(128, 128); c.moveTo(128, 0); c.lineTo(0, 128); c.stroke();
      c.fillStyle = "#d8dcc8"; c.font = "bold 20px monospace"; c.fillText("UNSC", 38, 70);
    });
    const crateMat = new THREE.MeshStandardMaterial({ map: crateTex, roughness: 0.8 });
    const grayMat = MAT.std(0x6a7076, 0.6, 0.4);
    const crateSpots: [number, number, number][] = [
      [-6, 8, 0], [-4.7, 8, 0], [-5.4, 8, 1], [7, 14, 0], [8.3, 14, 0],
      [-9, -2, 0], [9.5, 2, 0], [4, 30, 0], [-4, 36, 0], [12, -14, 0], [-13, -16, 0],
      [6, -11, 0], [-7, -12, 0],
    ];
    for (const [x, z, lvl] of crateSpots) {
      const onPlatform = Math.abs(x) < 11 && z > -16.5 && z < 0.5;
      const baseY = onPlatform ? 1.5 : terrainHeight(x, z);
      const y = baseY + 0.65 + lvl * 1.3;
      const crate = box(1.3, 1.3, 1.3, crateMat, x, y, z);
      crate.rotation.y = rand() * 0.5;
      this.scene.add(crate); this.addShootable(crate);
      this.addBoxCollider(x, y, z, 1.35, 1.3, 1.35);
    }
    // low barriers
    const barrierSpots: [number, number, number][] = [[0, 20, 0], [-8, 24, 0.5], [9, 26, -0.4], [0, -26, 0], [-14, 4, 1.2], [15, -6, 1.4]];
    for (const [x, z, rot] of barrierSpots) {
      const y = terrainHeight(x, z);
      const b = box(3.6, 1.05, 0.5, grayMat, x, y + 0.52, z);
      b.rotation.y = rot;
      this.scene.add(b); this.addShootable(b);
      const w = Math.abs(Math.cos(rot)) * 3.6 + Math.abs(Math.sin(rot)) * 0.5;
      const d = Math.abs(Math.sin(rot)) * 3.6 + Math.abs(Math.cos(rot)) * 0.5;
      this.addBoxCollider(x, y + 0.52, z, w, 1.05, d);
      const stripe = box(3.62, 0.16, 0.52, MAT.std(0xc7a23a, 0.6), x, y + 0.92, z);
      stripe.rotation.y = rot;
      this.scene.add(stripe);
    }
    // crashed escape pod
    const pod = new THREE.Group();
    const hull = MAT.std(0x707880, 0.45, 0.65);
    const body = cyl(1.5, 1.9, 5.2, hull, 0, 0, 0, 12);
    body.rotation.z = Math.PI / 2.4;
    pod.add(body);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(1.5, 2.2, 12), MAT.std(0x556b2f, 0.5, 0.4));
    nose.position.set(2.9, 1.5, 0); nose.rotation.z = -Math.PI / 2.4;
    nose.castShadow = true;
    pod.add(nose);
    const window_ = box(1.1, 0.7, 0.15, new THREE.MeshStandardMaterial({ color: 0x10222e, emissive: 0x2b6d8a, emissiveIntensity: 0.8, roughness: 0.2 }), 1.6, 1.3, 1.15);
    pod.add(window_);
    const finM = box(0.18, 1.6, 1.1, MAT.std(0x556b2f, 0.5, 0.4), -2.4, 0.9, 0);
    pod.add(finM);
    const py = terrainHeight(this.podPos.x, this.podPos.z);
    pod.position.set(this.podPos.x, py + 1.1, this.podPos.z);
    pod.rotation.y = 0.7;
    pod.traverse((o) => { if (o instanceof THREE.Mesh) this.addShootable(o); });
    this.scene.add(pod);
    this.circles.push({ x: this.podPos.x, z: this.podPos.z, r: 2.6 });
    // scorch + dirt mound
    const scorch = new THREE.Mesh(new THREE.CircleGeometry(4.6, 20), new THREE.MeshStandardMaterial({ color: 0x2e2a24, roughness: 1 }));
    scorch.rotation.x = -Math.PI / 2;
    scorch.position.set(this.podPos.x, py + 0.05, this.podPos.z);
    scorch.receiveShadow = true;
    this.scene.add(scorch);
  }

  private makePickup(kind: Pickup["kind"], x: number, z: number, yOverride?: number): Pickup {
    const group = new THREE.Group();
    if (kind === "health") {
      group.add(box(0.62, 0.24, 0.62, MAT.std(0xe8e8e4, 0.5), 0, 0, 0));
      const red = MAT.std(0xb03030, 0.5);
      group.add(box(0.44, 0.26, 0.15, red, 0, 0.01, 0));
      group.add(box(0.15, 0.26, 0.44, red, 0, 0.01, 0));
    } else if (kind === "ammo") {
      group.add(box(0.66, 0.3, 0.44, MAT.std(0x556b2f, 0.6, 0.3), 0, 0, 0));
      group.add(box(0.68, 0.08, 0.46, MAT.std(0xc7a23a, 0.5, 0.4), 0, 0.14, 0));
    } else {
      const gm = MAT.std(0x3f4a35, 0.45, 0.5);
      for (let i = -1; i <= 1; i++) group.add(sph(0.17, gm, i * 0.34, 0, 0));
    }
    const baseY = (yOverride ?? terrainHeight(x, z)) + 0.55;
    group.position.set(x, baseY, z);
    this.scene.add(group);
    const p: Pickup = { group, kind, active: true, respawn: 0, baseY };
    this.pickups.push(p);
    return p;
  }

  private buildPickups() {
    this.makePickup("health", -8, -13, 1.5);
    this.makePickup("health", this.podPos.x + 3.4, this.podPos.z + 1);
    this.makePickup("ammo", 8, -13, 1.5);
    this.makePickup("ammo", 5, 24);
    this.makePickup("grenade", 0, -13.5, 1.5);
    this.makePickup("grenade", -6, 18);
  }

  private buildDropship() {
    const ship = new THREE.Group();
    const hull = MAT.std(0x7d689c, 0.4, 0.35);
    const body = sph(3.2, hull, 0, 0, 0);
    body.scale.set(2.4, 0.75, 1.05);
    ship.add(body);
    for (const side of [-1, 1]) {
      const prong = box(7.5, 0.7, 1.1, hull, 6.5, -0.4, side * 2.1);
      prong.rotation.y = side * -0.06;
      ship.add(prong);
      const glowStrip = box(6.5, 0.18, 0.3, new THREE.MeshStandardMaterial({ color: 0x221133, emissive: 0x9a6ae8, emissiveIntensity: 2 }), 6.5, -0.85, side * 2.1);
      ship.add(glowStrip);
    }
    const cockpit = sph(1.1, new THREE.MeshStandardMaterial({ color: 0x1a2430, emissive: 0x53c8e8, emissiveIntensity: 0.7, roughness: 0.2 }), 4.6, 0.9, 0);
    ship.add(cockpit);
    ship.visible = false;
    this.scene.add(ship);
    this.dropship = ship;
  }

  private buildViewModel() {
    const gunmetal = MAT.std(0x5a646e, 0.42, 0.3);
    const gunDark = MAT.std(0x33383e, 0.5, 0.25);
    const olive = MAT.std(0x556b2f, 0.55, 0.35);
    const glove = MAT.std(0x4a5d33, 0.7, 0.2);
    // assault rifle
    const r = this.rifleModel;
    const body = box(0.075, 0.13, 0.52, gunmetal, 0, 0, -0.1);
    r.add(body);
    r.add(box(0.06, 0.09, 0.3, gunDark, 0, 0.045, -0.42)); // handguard
    const barrel = cyl(0.016, 0.016, 0.22, gunDark, 0, 0.03, -0.66, 8);
    barrel.rotation.x = Math.PI / 2;
    r.add(barrel);
    r.add(box(0.05, 0.07, 0.1, gunDark, 0, 0.03, -0.78)); // muzzle brake
    r.add(box(0.07, 0.16, 0.22, gunmetal, 0, -0.02, 0.22)); // stock
    const grip = box(0.055, 0.15, 0.07, gunDark, 0, -0.13, 0.1);
    grip.rotation.x = 0.35; r.add(grip);
    const mag = box(0.055, 0.2, 0.09, gunDark, 0, -0.15, -0.14);
    mag.rotation.x = -0.18; r.add(mag);
    r.add(box(0.05, 0.05, 0.34, gunDark, 0, 0.095, -0.12)); // top rail / carry handle
    const sightPost = box(0.012, 0.05, 0.012, gunDark, 0, 0.1, -0.52);
    r.add(sightPost);
    // ammo counter display
    this.ammoCanvas = document.createElement("canvas");
    this.ammoCanvas.width = 128; this.ammoCanvas.height = 64;
    this.ammoTexture = new THREE.CanvasTexture(this.ammoCanvas);
    this.ammoTexture.colorSpace = THREE.SRGBColorSpace;
    const counter = new THREE.Mesh(
      new THREE.PlaneGeometry(0.085, 0.045),
      new THREE.MeshBasicMaterial({ map: this.ammoTexture }),
    );
    counter.position.set(0, 0.125, 0.02);
    counter.rotation.x = -0.5;
    r.add(counter);
    const handR = box(0.075, 0.09, 0.11, glove, 0, -0.16, 0.12);
    handR.rotation.x = 0.35; r.add(handR);
    const handL = box(0.075, 0.08, 0.12, glove, 0, -0.045, -0.42);
    r.add(handL);
    const armL = box(0.09, 0.09, 0.34, olive, -0.03, -0.13, -0.24);
    armL.rotation.x = 0.5; r.add(armL);
    r.position.set(0.125, -0.21, -0.5);
    r.scale.setScalar(0.92);
    r.rotation.y = 0.03;
    r.traverse((o) => { o.castShadow = false; o.receiveShadow = false; });
    this.viewModel.add(r);

    // pistol
    const p = this.pistolModel;
    p.add(box(0.05, 0.075, 0.3, gunmetal, 0, 0.02, -0.08));
    p.add(box(0.045, 0.05, 0.34, gunDark, 0, 0.075, -0.1)); // slide + scope rail
    const scope = cyl(0.026, 0.026, 0.13, gunDark, 0, 0.125, -0.08, 10);
    scope.rotation.x = Math.PI / 2; p.add(scope);
    const lens = cyl(0.02, 0.02, 0.01, new THREE.MeshStandardMaterial({ color: 0x0d2a38, emissive: 0x53c8e8, emissiveIntensity: 1.2 }), 0, 0.125, -0.15, 10);
    lens.rotation.x = Math.PI / 2; p.add(lens);
    const pgrip = box(0.05, 0.17, 0.075, gunDark, 0, -0.1, 0.05);
    pgrip.rotation.x = 0.28; p.add(pgrip);
    const phand = box(0.07, 0.1, 0.1, glove, 0, -0.13, 0.07);
    phand.rotation.x = 0.28; p.add(phand);
    p.position.set(0.115, -0.195, -0.46);
    p.visible = false;
    p.traverse((o) => { o.castShadow = false; o.receiveShadow = false; });
    this.viewModel.add(p);
    this.viewModel.visible = false;
    this.camera.add(this.viewModel);
    this.updateAmmoCounter();
  }

  private updateAmmoCounter() {
    if (!this.ammoCanvas || !this.ammoTexture) return;
    const g = this.ammoCanvas.getContext("2d");
    if (!g) return;
    g.fillStyle = "#0a1418"; g.fillRect(0, 0, 128, 64);
    g.fillStyle = this.ammo.rifle === 0 ? "#e85a4a" : "#6fd3e7";
    g.font = "bold 44px monospace";
    g.textAlign = "center";
    g.fillText(String(this.ammo.rifle).padStart(2, "0"), 64, 47);
    this.ammoTexture.needsUpdate = true;
  }

  private buildParticles() {
    this.pPos.fill(9999);
    this.pGeo.setAttribute("position", new THREE.BufferAttribute(this.pPos, 3));
    this.pGeo.setAttribute("color", new THREE.BufferAttribute(this.pCol, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.22, map: softSprite(), vertexColors: true, transparent: true,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
    });
    const points = new THREE.Points(this.pGeo, mat);
    points.frustumCulled = false;
    this.scene.add(points);
    // bolt pool
    for (let i = 0; i < 60; i++) {
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(0.13, 8, 6),
        new THREE.MeshBasicMaterial({ color: 0x7ee787 }),
      );
      m.scale.set(1, 1, 2.6);
      m.visible = false;
      this.scene.add(m);
      this.bolts.push({ mesh: m, vel: new THREE.Vector3(), dmg: 0, life: 0, active: false });
    }
    for (let i = 0; i < 6; i++) {
      const m = sph(0.11, MAT.std(0x3f4a35, 0.4, 0.5));
      m.visible = false;
      this.scene.add(m);
      this.grenades.push({ mesh: m, vel: new THREE.Vector3(), fuse: 0, bounced: false, active: false });
    }
  }

  private burst(at: THREE.Vector3, color: THREE.Color, count: number, speed: number, life: number, grav = 6, up = 0.4) {
    for (let n = 0; n < count; n++) {
      const i = this.pHead;
      this.pHead = (this.pHead + 1) % this.pCount;
      this.pPos[i * 3] = at.x; this.pPos[i * 3 + 1] = at.y; this.pPos[i * 3 + 2] = at.z;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      const sp = speed * (0.3 + Math.random() * 0.9);
      this.pVel[i * 3] = Math.sin(ph) * Math.cos(th) * sp;
      this.pVel[i * 3 + 1] = Math.cos(ph) * sp + up * speed;
      this.pVel[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * sp;
      const jitter = 0.75 + Math.random() * 0.45;
      this.pCol[i * 3] = color.r * jitter; this.pCol[i * 3 + 1] = color.g * jitter; this.pCol[i * 3 + 2] = color.b * jitter;
      this.pLife[i] = life * (0.5 + Math.random() * 0.8);
      this.pMaxLife[i] = this.pLife[i] ?? life;
      this.pGrav[i] = grav;
    }
  }

  private updateParticles(dt: number) {
    for (let i = 0; i < this.pCount; i++) {
      const life = this.pLife[i] ?? 0;
      if (life <= 0) continue;
      this.pLife[i] = life - dt;
      if (life - dt <= 0) { this.pPos[i * 3 + 1] = 9999; continue; }
      this.pVel[i * 3 + 1] = (this.pVel[i * 3 + 1] ?? 0) - (this.pGrav[i] ?? 0) * dt;
      this.pPos[i * 3] = (this.pPos[i * 3] ?? 0) + (this.pVel[i * 3] ?? 0) * dt;
      this.pPos[i * 3 + 1] = (this.pPos[i * 3 + 1] ?? 0) + (this.pVel[i * 3 + 1] ?? 0) * dt;
      this.pPos[i * 3 + 2] = (this.pPos[i * 3 + 2] ?? 0) + (this.pVel[i * 3 + 2] ?? 0) * dt;
    }
    const posAttr = this.pGeo.attributes.position;
    const colAttr = this.pGeo.attributes.color;
    if (posAttr) posAttr.needsUpdate = true;
    if (colAttr) colAttr.needsUpdate = true;
  }

  // ---------- enemies ----------
  private tagEnemy(group: THREE.Group, id: number) {
    group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.userData.enemyId = id;
        if (!o.userData.part) o.userData.part = "body";
        if (o.userData.part !== "bubble") this.addShootable(o);
      }
    });
  }

  private buildEnemyMesh(kind: EnemyKind, id: number): { group: THREE.Group; bubble: THREE.Mesh | null } {
    const g = new THREE.Group();
    let bubble: THREE.Mesh | null = null;
    if (kind === "grunt") {
      const armor = MAT.std(0xb06a2e, 0.6, 0.3);
      const skin = MAT.std(0x7a6a4a, 0.85);
      const body = sph(0.42, armor, 0, 0.72, 0); body.scale.set(1, 1.1, 0.9); g.add(body);
      const belly = sph(0.34, skin, 0, 0.55, 0.14); g.add(belly);
      const tank = cyl(0.17, 0.2, 0.62, MAT.std(0x8a8f96, 0.4, 0.7), 0, 1.05, -0.34, 10);
      tank.rotation.x = 0.25; g.add(tank);
      const head = sph(0.27, skin, 0, 1.28, 0.08); head.userData.part = "head"; g.add(head);
      const mask = box(0.34, 0.2, 0.16, MAT.std(0x3c4249, 0.4, 0.6), 0, 1.2, 0.3);
      mask.userData.part = "head"; g.add(mask);
      const eyeM = new THREE.MeshStandardMaterial({ color: 0x1a0d00, emissive: 0xe8a33d, emissiveIntensity: 1.6 });
      g.add(sph(0.045, eyeM, -0.11, 1.36, 0.3));
      g.add(sph(0.045, eyeM, 0.11, 1.36, 0.3));
      for (const side of [-1, 1]) {
        const leg = cyl(0.11, 0.14, 0.5, skin, side * 0.2, 0.25, 0, 8);
        leg.name = side < 0 ? "legL" : "legR"; g.add(leg);
        const arm = cyl(0.08, 0.1, 0.55, skin, side * 0.48, 0.85, 0.08, 8);
        arm.rotation.z = side * 0.5; arm.name = side < 0 ? "armL" : "armR"; g.add(arm);
        g.add(sph(0.2, armor, side * 0.44, 1.08, 0));
      }
      const gun = box(0.09, 0.13, 0.34, MAT.std(0x3f7a4a, 0.35, 0.5), 0.42, 0.78, 0.34);
      g.add(gun);
      const gunGlow = box(0.1, 0.05, 0.2, new THREE.MeshStandardMaterial({ color: 0x0d2a12, emissive: 0x4ae86a, emissiveIntensity: 1.8 }), 0.42, 0.86, 0.34);
      g.add(gunGlow);
    } else if (kind === "jackal") {
      const armor = MAT.std(0x6a7a8a, 0.5, 0.5);
      const skin = MAT.std(0x8a7a5c, 0.85);
      const torso = cyl(0.2, 0.3, 0.85, armor, 0, 1.0, 0, 9);
      torso.rotation.x = 0.22; g.add(torso);
      const neck = cyl(0.09, 0.12, 0.45, skin, 0, 1.62, 0.14, 8);
      neck.rotation.x = 0.4; g.add(neck);
      const head = sph(0.19, skin, 0, 1.86, 0.3); head.scale.set(0.85, 0.9, 1.35); head.userData.part = "head"; g.add(head);
      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.42, 8), MAT.std(0x5c4a34, 0.8));
      beak.position.set(0, 1.8, 0.62); beak.rotation.x = Math.PI / 2.15; beak.castShadow = true;
      beak.userData.part = "head"; g.add(beak);
      const crest = box(0.04, 0.3, 0.34, MAT.std(0x9a4a3a, 0.7), 0, 2.02, 0.18);
      crest.rotation.x = -0.4; g.add(crest);
      for (const side of [-1, 1]) {
        const leg = cyl(0.07, 0.1, 0.75, skin, side * 0.17, 0.38, 0, 8);
        leg.name = side < 0 ? "legL" : "legR"; g.add(leg);
        const arm = cyl(0.055, 0.07, 0.6, skin, side * 0.34, 1.1, 0.15, 8);
        arm.rotation.x = -0.9; arm.name = side < 0 ? "armL" : "armR"; g.add(arm);
      }
      const gun = box(0.08, 0.12, 0.32, MAT.std(0x3f7a4a, 0.35, 0.5), 0.36, 1.02, 0.44);
      g.add(gun);
      // energy shield disc on left arm
      const shieldMat = new THREE.MeshStandardMaterial({
        color: 0x3fa8c8, emissive: 0x2b8ab0, emissiveIntensity: 0.9,
        transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false,
      });
      const disc = new THREE.Mesh(new THREE.CircleGeometry(0.72, 22), shieldMat);
      disc.position.set(-0.18, 1.05, 0.42);
      disc.userData.part = "shield";
      disc.name = "jackalShield";
      g.add(disc);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.03, 6, 28), new THREE.MeshStandardMaterial({ color: 0x11333d, emissive: 0x53c8e8, emissiveIntensity: 1.6 }));
      rim.position.copy(disc.position);
      rim.userData.part = "shield";
      g.add(rim);
      const notch = box(0.16, 0.16, 0.05, shieldMat, 0.62, 1.05, 0.42);
      notch.userData.part = "shield";
      g.add(notch);
    } else {
      const gold = kind === "gold";
      const armor = MAT.std(gold ? 0xb08a2e : 0x3a4a8a, 0.35, 0.65);
      const armor2 = MAT.std(gold ? 0x8a6a24 : 0x2c3866, 0.4, 0.6);
      const skin = MAT.std(0x5c5a6e, 0.8);
      const torso = sph(0.46, armor, 0, 1.55, 0); torso.scale.set(1.05, 1.25, 0.85); g.add(torso);
      g.add(box(0.62, 0.3, 0.5, armor2, 0, 1.05, 0));
      const head = sph(0.26, skin, 0, 2.28, 0.1); head.scale.set(0.85, 1.15, 1.3); head.userData.part = "head"; g.add(head);
      const helm = sph(0.3, armor, 0, 2.42, -0.04); helm.scale.set(0.95, 0.85, 1.25); helm.userData.part = "head"; g.add(helm);
      for (const side of [-1, 1]) {
        const mand = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.34, 6), skin);
        mand.position.set(side * 0.16, 2.08, 0.34); mand.rotation.x = 1.1; mand.rotation.z = side * 0.5;
        mand.castShadow = true; g.add(mand);
        const thigh = cyl(0.15, 0.12, 0.72, armor2, side * 0.26, 0.72, 0.05, 9);
        thigh.rotation.x = -0.35; thigh.name = side < 0 ? "legL" : "legR"; g.add(thigh);
        const shin = cyl(0.11, 0.09, 0.66, armor, side * 0.26, 0.3, -0.12, 9);
        shin.rotation.x = 0.4; g.add(shin);
        g.add(sph(0.27, armor, side * 0.58, 1.92, 0));
        const arm = cyl(0.11, 0.09, 0.78, skin, side * 0.62, 1.45, 0.1, 9);
        arm.rotation.z = side * 0.25; arm.rotation.x = -0.5;
        arm.name = side < 0 ? "armL" : "armR"; g.add(arm);
      }
      const gun = box(0.11, 0.17, 0.52, MAT.std(0x3a5a9a, 0.3, 0.6), 0.52, 1.42, 0.42);
      g.add(gun);
      const gunGlow = box(0.12, 0.06, 0.34, new THREE.MeshStandardMaterial({ color: 0x0d1a3a, emissive: 0x5a8ae8, emissiveIntensity: 2 }), 0.52, 1.53, 0.42);
      g.add(gunGlow);
      bubble = new THREE.Mesh(
        new THREE.SphereGeometry(1.25, 18, 12),
        new THREE.MeshBasicMaterial({ color: 0x6ab8e8, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
      );
      bubble.position.y = 1.35;
      bubble.scale.set(0.85, 1.15, 0.85);
      bubble.userData.part = "bubble";
      g.add(bubble);
    }
    this.tagEnemy(g, id);
    return { group: g, bubble };
  }

  // ---------- game flow ----------
  start() {
    this.sfx.ensure();
    for (const e of this.enemies) this.removeEnemyMeshes(e);
    this.enemies = [];
    for (const b of this.bolts) { b.active = false; b.mesh.visible = false; }
    for (const gr of this.grenades) { gr.active = false; gr.mesh.visible = false; }
    for (const p of this.pickups) { p.active = true; p.group.visible = true; }
    this.runId++;
    this.phase = "playing";
    this.pos.set(0, terrainHeight(0, 46), 46);
    this.velY = 0; this.yaw = 0; this.pitch = 0;
    this.shield = 100; this.health = 100;
    this.weapon = "rifle";
    this.ammo = { rifle: 32, pistol: 12 };
    this.reserve = { rifle: 192, pistol: 60 };
    this.grenadeCount = 4;
    this.kills = 0; this.score = 0; this.wave = 0;
    this.runTime = 0; this.damageFlash = 0; this.scoped = false;
    this.reloadT = 0; this.swapT = 0; this.firing = false;
    this.touchCrouch = false; this.padCrouch = false; this.crouchAmt = 0; this.padFiring = false;
    this.viewModel.visible = true;
    this.rifleModel.visible = true;
    this.pistolModel.visible = false;
    this.updateAmmoCounter();
    this.objective = "Clear the valley";
    this.nextWave();
    this.emitHud();
  }

  quitToTitle() {
    this.phase = "title";
    this.firing = false;
    this.viewModel.visible = false;
    if (document.pointerLockElement) document.exitPointerLock();
    this.emitHud();
  }

  togglePause() {
    if (this.phase === "playing") {
      this.phase = "paused";
      this.firing = false;
      if (document.pointerLockElement) document.exitPointerLock();
    } else if (this.phase === "paused") {
      this.phase = "playing";
    }
    this.emitHud();
  }

  private removeEnemyMeshes(e: Enemy) {
    e.group.traverse((o) => {
      const idx = this.shootables.indexOf(o);
      if (idx >= 0) this.shootables.splice(idx, 1);
    });
    this.scene.remove(e.group);
  }

  private setMessage(msg: string, dur = 3.2) {
    this.message = msg;
    this.messageT = dur;
    this.emitHud();
  }

  private nextWave() {
    this.wave++;
    const waves: EnemyKind[][] = [
      ["grunt", "grunt", "grunt", "grunt", "jackal", "grunt"],
      ["grunt", "grunt", "jackal", "grunt", "elite", "grunt", "jackal", "grunt"],
      ["grunt", "jackal", "grunt", "elite", "grunt", "grunt", "jackal", "elite", "grunt", "jackal"],
      ["grunt", "grunt", "elite", "jackal", "grunt", "elite", "grunt", "jackal", "gold", "grunt", "grunt"],
    ];
    this.spawnQueue = [...(waves[this.wave - 1] ?? waves[3] ?? [])];
    this.spawnT = 1.2;
    this.intermission = 0;
    this.objective = this.wave >= 4 ? "Final wave — kill the gold Elite" : `Wave ${this.wave} — clear the valley`;
    this.setMessage(this.wave >= 4 ? "FINAL WAVE INBOUND" : `WAVE ${this.wave} INBOUND`, 3);
    this.sfx.horn();
    this.dropshipT = 0;
    if (this.dropship) this.dropship.visible = true;
  }

  private spawnEnemy(kind: EnemyKind) {
    const id = this.nextId++;
    const { group, bubble } = this.buildEnemyMesh(kind, id);
    const gates: [number, number][] = [[-14, -48], [0, -54], [14, -48], [-38, -24], [38, -24], [-30, -42], [30, -42]];
    const gate = gates[Math.floor(Math.random() * gates.length)] ?? [0, -50];
    const x = gate[0] + (Math.random() - 0.5) * 8;
    const z = gate[1] + (Math.random() - 0.5) * 6;
    group.position.set(x, terrainHeight(x, z) + 7, z);
    this.scene.add(group);
    const diff = DIFF[this.difficulty];
    const stats = {
      grunt: { hp: 34, shield: 0, speed: 3.4, range: 13, dmg: 6, score: 100 },
      jackal: { hp: 46, shield: 0, speed: 2.9, range: 19, dmg: 10, score: 150 },
      elite: { hp: 80, shield: 70, speed: 3.1, range: 16, dmg: 8, score: 300 },
      gold: { hp: 170, shield: 140, speed: 3.5, range: 15, dmg: 11, score: 750 },
    }[kind];
    const mats: THREE.MeshStandardMaterial[] = [];
    const baseEmissive: Enemy["baseEmissive"] = [];
    group.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) {
        o.material = o.material.clone();
        mats.push(o.material);
        baseEmissive.push({ m: o.material, e: o.material.emissive.clone(), i: o.material.emissiveIntensity });
      }
    });
    const e: Enemy = {
      id, kind, group,
      hp: stats.hp * diff.hp, maxHp: stats.hp * diff.hp,
      shield: stats.shield * diff.hp, maxShield: stats.shield * diff.hp,
      speed: stats.speed, range: stats.range, dmg: stats.dmg * diff.dmg, score: stats.score,
      shootCd: 1 + Math.random() * 1.5, burst: 0,
      strafeDir: Math.random() < 0.5 ? -1 : 1, strafeT: 2 + Math.random() * 2,
      flash: 0, shieldFlash: 0, lastHit: -99, panic: 0, meleeCd: 0,
      dead: false, deathT: 0, fallV: 0, landed: false, walkPhase: Math.random() * 6,
      bubble, mats, baseEmissive,
    };
    this.enemies.push(e);
    this.burst(new THREE.Vector3(x, terrainHeight(x, z) + 1, z), new THREE.Color(0x9a6ae8), 14, 2.2, 0.7, -2);
  }

  // ---------- input: classic Halo CE scheme ----------
  // Xbox layout: LT grenade · RT fire · A jump · B melee · X reload/action ·
  // Y swap weapon · LS-click crouch · RS-click zoom · Start pause.
  // Keyboard/mouse equivalents: WASD + mouse look, LMB fire (RT), MMB/G
  // grenade (LT), Space jump (A), F melee (B), R/X/E reload (X),
  // Q/Tab/wheel swap (Y), Ctrl/C crouch (LS), RMB/Z zoom (RS), Esc pause.
  private onKeyDown = (ev: KeyboardEvent) => {
    const k = ev.key.toLowerCase();
    this.keys.add(k);
    if (k === "tab") ev.preventDefault();
    if (ev.repeat) return;
    if (this.phase === "playing") {
      if (k === " ") { ev.preventDefault(); this.jump(); }
      if (k === "r" || k === "x" || k === "e") this.reload();
      if (k === "q" || k === "tab" || k === "1" || k === "2") this.swapWeapon(k === "1" ? "rifle" : k === "2" ? "pistol" : undefined);
      if (k === "g") this.throwGrenade();
      if (k === "f" || k === "v") this.melee();
      if (k === "z") this.toggleScope();
      if (k === "p" || k === "escape") this.togglePause();
    } else if (this.phase === "paused" && (k === "p" || k === "escape" || k === "enter")) {
      this.togglePause();
    } else if ((this.phase === "title" || this.phase === "dead" || this.phase === "victory") && k === "enter") {
      this.onRequestStart?.();
    }
  };
  private onKeyUp = (ev: KeyboardEvent) => { this.keys.delete(ev.key.toLowerCase()); };

  private dragLook: { id: number; x: number; y: number } | null = null;
  private onPointerDown = (ev: PointerEvent) => {
    this.sfx.ensure();
    if (this.phase !== "playing") return;
    if (ev.pointerType === "mouse") {
      if (ev.button === 2) { this.toggleScope(); return; } // RS-click zoom
      if (ev.button === 1) { ev.preventDefault(); this.throwGrenade(); return; } // LT grenade
      if (ev.button === 3) { this.melee(); return; } // B melee (side button)
      if (ev.button === 4) { this.swapWeapon(); return; } // Y swap (side button)
      if (document.pointerLockElement === this.renderer.domElement) {
        this.firing = true;
      } else {
        // first click grabs the mouse; drag-look still works if lock is refused
        this.dragLook = { id: ev.pointerId, x: ev.clientX, y: ev.clientY };
        try {
          const p = this.renderer.domElement.requestPointerLock() as unknown as Promise<void> | undefined;
          if (p && typeof p.catch === "function") p.catch(() => undefined);
        } catch { /* drag look fallback */ }
      }
    } else {
      this.dragLook = { id: ev.pointerId, x: ev.clientX, y: ev.clientY };
    }
  };
  private onPointerMove = (ev: PointerEvent) => {
    if (this.phase !== "playing") return;
    if (document.pointerLockElement === this.renderer.domElement) {
      this.look(ev.movementX, ev.movementY);
    } else if (this.dragLook && ev.pointerId === this.dragLook.id) {
      this.look((ev.clientX - this.dragLook.x) * 1.6, (ev.clientY - this.dragLook.y) * 1.6);
      this.dragLook.x = ev.clientX; this.dragLook.y = ev.clientY;
    }
  };
  private onPointerUp = (ev: PointerEvent) => {
    if (ev.pointerType === "mouse" && ev.button === 0) this.firing = false;
    if (this.dragLook && ev.pointerId === this.dragLook.id) this.dragLook = null;
  };
  private onLockChange = () => {
    if (!document.pointerLockElement) this.firing = false;
  };
  private onWheel = (ev: WheelEvent) => {
    if (this.phase !== "playing") return;
    ev.preventDefault();
    this.swapWeapon(); // Y swap weapon
  };

  // Classic Halo controller layout (standard gamepad mapping).
  private pollGamepad(dt: number) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let pad: Gamepad | null = null;
    for (const p of pads) { if (p && p.connected) { pad = p; break; } }
    if (!pad) { this.padMoveX = 0; this.padMoveY = 0; this.padFiring = false; this.padCrouch = false; return; }
    const btn = (i: number) => pad.buttons[i]?.pressed ?? false;
    const edge = (i: number) => btn(i) && !this.padPrev[i];
    const dead = (v: number) => {
      const d = 0.18;
      if (Math.abs(v) < d) return 0;
      return Math.sign(v) * ((Math.abs(v) - d) / (1 - d));
    };
    if (this.phase === "playing") {
      // left stick move, right stick look (classic squared look curve)
      this.padMoveX = dead(pad.axes[0] ?? 0);
      this.padMoveY = dead(pad.axes[1] ?? 0);
      const lx = dead(pad.axes[2] ?? 0);
      const ly = dead(pad.axes[3] ?? 0);
      const curve = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), 1.6);
      const lookScale = this.scoped ? 0.45 : 1;
      this.yaw -= curve(lx) * 2.7 * lookScale * dt;
      this.pitch = clamp(this.pitch - curve(ly) * 2.0 * lookScale * dt, -1.35, 1.35);
      this.padFiring = btn(7) || (pad.buttons[7]?.value ?? 0) > 0.35; // RT fire
      if (edge(6)) this.throwGrenade(); // LT grenade
      if (edge(0)) this.jump(); // A
      if (edge(1)) this.melee(); // B
      if (edge(2)) this.reload(); // X reload/action
      if (edge(3)) this.swapWeapon(); // Y
      this.padCrouch = btn(10); // LS-click crouch (hold)
      if (edge(11)) this.toggleScope(); // RS-click zoom
      if (edge(9) || edge(8)) this.togglePause(); // Start / Back
    } else {
      this.padMoveX = 0; this.padMoveY = 0; this.padFiring = false; this.padCrouch = false;
      if (this.phase === "paused" && (edge(9) || edge(0))) this.togglePause();
      else if ((this.phase === "title" || this.phase === "dead" || this.phase === "victory") && (edge(0) || edge(9))) {
        this.onRequestStart?.();
      }
    }
    this.padPrev = pad.buttons.map((b) => b.pressed);
  }

  jump() {
    if (this.phase !== "playing" || !this.grounded) return;
    this.velY = 6.4;
    this.grounded = false;
    this.sfx.ensure(); this.sfx.jump();
  }
  reload() {
    if (this.phase !== "playing" || this.reloadT > 0) return;
    const magSize = this.weapon === "rifle" ? 32 : 12;
    if (this.ammo[this.weapon] >= magSize || this.reserve[this.weapon] <= 0) return;
    this.reloadT = this.weapon === "rifle" ? 1.55 : 1.25;
    this.scoped = false;
    this.sfx.ensure(); this.sfx.reload();
    this.emitHud();
  }
  swapWeapon(to?: WeaponId) {
    if (this.phase !== "playing" || this.swapT > 0) return;
    const next = to ?? (this.weapon === "rifle" ? "pistol" : "rifle");
    if (next === this.weapon) return;
    this.weapon = next;
    this.swapT = 0.42;
    this.reloadT = 0;
    this.scoped = false;
    this.rifleModel.visible = next === "rifle";
    this.pistolModel.visible = next === "pistol";
    this.sfx.ensure(); this.sfx.swap();
    this.emitHud();
  }
  toggleScope() {
    if (this.phase !== "playing" || this.weapon !== "pistol") return;
    this.scoped = !this.scoped;
    this.emitHud();
  }
  throwGrenade() {
    if (this.phase !== "playing" || this.grenadeCount <= 0) return;
    const g = this.grenades.find((x) => !x.active);
    if (!g) return;
    this.grenadeCount--;
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    g.mesh.position.copy(this.pos).add(new THREE.Vector3(0, 1.55, 0)).addScaledVector(dir, 0.5);
    g.vel.copy(dir).multiplyScalar(17);
    g.vel.y += 4.2;
    g.fuse = 2.4; g.bounced = false; g.active = true;
    g.mesh.visible = true;
    this.sfx.ensure(); this.sfx.throwG();
    this.emitHud();
  }
  melee() {
    if (this.phase !== "playing" || this.meleeT > 0) return;
    this.meleeT = 0.45;
    this.sfx.ensure(); this.sfx.melee();
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    let best: Enemy | null = null; let bestD = 2.6;
    for (const e of this.enemies) {
      if (e.dead || !e.landed) continue;
      const to = e.group.position.clone().sub(this.pos); to.y = 0;
      const d = to.length();
      if (d < bestD && to.normalize().dot(fwd) > 0.35) { best = e; bestD = d; }
    }
    if (best) {
      this.sfx.meleeHit();
      this.shake = Math.max(this.shake, 0.12);
      const at = best.group.position.clone().add(new THREE.Vector3(0, 1, 0));
      this.damageEnemy(best, 70, false, at);
    }
  }

  // ---------- combat ----------
  private shoot() {
    const w = this.weapon;
    if (this.ammo[w] <= 0) {
      this.sfx.dry();
      this.fireCd = 0.3;
      this.reload();
      return;
    }
    this.ammo[w]--;
    if (w === "rifle") this.updateAmmoCounter();
    this.fireCd = w === "rifle" ? 0.11 : 0.32;
    this.recoil = Math.min(1, this.recoil + (w === "rifle" ? 0.45 : 0.8));
    this.pitch = clamp(this.pitch + (w === "rifle" ? 0.0035 : 0.01), -1.35, 1.35);
    this.sfx.shot(w === "pistol");
    const origin = this.camera.position.clone();
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    const spread = (w === "rifle" ? 0.021 : this.scoped ? 0.0015 : 0.006) * (this.grounded ? 1 : 1.6);
    dir.x += (Math.random() - 0.5) * 2 * spread;
    dir.y += (Math.random() - 0.5) * 2 * spread;
    dir.z += (Math.random() - 0.5) * 2 * spread;
    dir.normalize();
    this.raycaster.set(origin, dir);
    this.raycaster.far = 220;
    const hits = this.raycaster.intersectObjects(this.shootables, false);
    const hit = hits[0];
    const end = hit ? hit.point : origin.clone().addScaledVector(dir, 160);
    // tracer from muzzle
    const muzzle = new THREE.Vector3();
    (w === "rifle" ? this.rifleModel : this.pistolModel).getWorldPosition(muzzle);
    muzzle.addScaledVector(dir, 0.55);
    muzzle.y += 0.03;
    this.addTracer(muzzle, end);
    this.muzzleLight.position.copy(muzzle);
    this.muzzleLight.intensity = 14;
    this.burst(muzzle, new THREE.Color(0xffc266), 3, 1.4, 0.12, 0, 0);
    if (hit) {
      const enemyId = hit.object.userData.enemyId as number | undefined;
      const part = (hit.object.userData.part as string | undefined) ?? "body";
      if (enemyId !== undefined) {
        const e = this.enemies.find((x) => x.id === enemyId);
        if (e && !e.dead) {
          if (part === "shield") {
            this.burst(hit.point, new THREE.Color(0x6fd3e7), 8, 2.4, 0.35, 2);
            this.sfx.hitShield();
            this.hitmarkSeq++; this.hitmarkKill = false;
          } else {
            const base = w === "rifle" ? 10 : 27;
            const dmg = part === "head" ? base * 2.4 : base;
            this.damageEnemy(e, dmg, part === "head", hit.point);
          }
        }
      } else {
        this.burst(hit.point, new THREE.Color(0xd8c9a0), 5, 1.8, 0.4, 7);
      }
    }
    this.emitHud();
  }

  private addTracer(from: THREE.Vector3, to: THREE.Vector3) {
    const geo = new THREE.BufferGeometry().setFromPoints([from, to]);
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.75 }));
    this.scene.add(line);
    this.tracers.push({ line, life: 0.055 });
  }

  private damageEnemy(e: Enemy, dmg: number, headshot: boolean, at: THREE.Vector3) {
    if (e.dead) return;
    e.flash = 1;
    e.lastHit = this.time;
    let remaining = dmg;
    if (e.shield > 0) {
      const absorbed = Math.min(e.shield, remaining);
      e.shield -= absorbed;
      remaining -= absorbed;
      e.shieldFlash = 1;
      this.burst(at, new THREE.Color(0x6ab8e8), 7, 2.2, 0.35, 1);
      if (e.shield <= 0) {
        this.sfx.shieldBreak();
        this.burst(e.group.position.clone().add(new THREE.Vector3(0, 1.4, 0)), new THREE.Color(0x6ab8e8), 26, 4, 0.6, 1);
      } else {
        this.sfx.hitShield();
      }
    }
    if (remaining > 0) {
      e.hp -= remaining;
      this.burst(at, new THREE.Color(e.kind === "grunt" ? 0x4ae86a : 0x9a6ae8), 8, 2.4, 0.45, 6);
    }
    this.hitmarkSeq++;
    if (e.hp <= 0) {
      this.killEnemy(e, headshot);
      this.hitmarkKill = true;
    } else {
      this.hitmarkKill = false;
    }
    this.emitHud();
  }

  private killEnemy(e: Enemy, headshot: boolean) {
    e.dead = true;
    e.deathT = 0;
    this.kills++;
    const gained = Math.round((e.score + (headshot ? 50 : 0)) * DIFF[this.difficulty].score);
    this.score += gained;
    if (e.kind === "grunt" || e.kind === "jackal") this.sfx.gruntDie();
    else this.sfx.eliteDie();
    if (e.kind === "elite" || e.kind === "gold") {
      for (const other of this.enemies) {
        if (!other.dead && other.kind === "grunt" && other.group.position.distanceTo(e.group.position) < 20) {
          other.panic = 3.5;
        }
      }
    }
    const at = e.group.position.clone().add(new THREE.Vector3(0, 0.9, 0));
    this.burst(at, new THREE.Color(e.kind === "grunt" ? 0x4ae86a : 0x9a6ae8), 22, 3.4, 0.7, 7);
    // occasional drops
    const roll = Math.random();
    if (roll < 0.16) this.makePickup("health", e.group.position.x, e.group.position.z);
    else if (roll < 0.3) this.makePickup("ammo", e.group.position.x, e.group.position.z);
    else if (roll < 0.38) this.makePickup("grenade", e.group.position.x, e.group.position.z);
    this.emitHud();
  }

  private damagePlayer(dmg: number) {
    if (this.phase !== "playing") return;
    this.lastDamage = this.time;
    this.damageFlash = Math.min(1, this.damageFlash + 0.45 + dmg * 0.012);
    this.shake = Math.max(this.shake, 0.1);
    let remaining = dmg;
    if (this.shield > 0) {
      const absorbed = Math.min(this.shield, remaining);
      this.shield -= absorbed;
      remaining -= absorbed;
      this.sfx.hitShield();
      if (this.shield <= 0 && !this.shieldWasDown) {
        this.shieldWasDown = true;
        this.sfx.shieldBreak();
        this.setMessage("SHIELD DOWN", 1.4);
      }
    }
    if (remaining > 0) {
      this.health -= remaining;
      this.sfx.hitHealth();
    }
    if (this.health <= 0) {
      this.health = 0;
      this.phase = "dead";
      this.deathT = 0;
      this.firing = false;
      this.scoped = false;
      if (document.pointerLockElement) document.exitPointerLock();
    }
    this.emitHud();
  }

  private explode(at: THREE.Vector3) {
    this.sfx.explosion();
    this.burst(at, new THREE.Color(0xffa040), 46, 8, 0.8, 5, 0.7);
    this.burst(at, new THREE.Color(0xff5a30), 26, 5, 0.6, 3, 0.5);
    this.burst(at, new THREE.Color(0x555555), 20, 3, 1.4, -1, 0.8);
    const light = new THREE.PointLight(0xff9040, 60, 18, 1.8);
    light.position.copy(at).add(new THREE.Vector3(0, 0.6, 0));
    this.scene.add(light);
    window.setTimeout(() => this.scene.remove(light), 140);
    const distP = this.pos.clone().add(new THREE.Vector3(0, 0.9, 0)).distanceTo(at);
    this.shake = Math.max(this.shake, clamp(0.55 - distP * 0.04, 0, 0.55));
    if (distP < 5.5) this.damagePlayer((1 - distP / 5.5) * 55);
    for (const e of [...this.enemies]) {
      if (e.dead) continue;
      const d = e.group.position.clone().add(new THREE.Vector3(0, 0.8, 0)).distanceTo(at);
      if (d < 6.5) this.damageEnemy(e, (1 - d / 6.5) * 130 + 25, false, e.group.position.clone().add(new THREE.Vector3(0, 1, 0)));
    }
  }

  // ---------- simulation ----------
  private groundAt(x: number, z: number, feetY: number): number {
    let g = terrainHeight(x, z);
    for (const s of this.surfaces) {
      if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
      let h = s.h0;
      if (s.axis === "z") h = s.h0 + (s.h1 - s.h0) * ((z - s.minZ) / Math.max(0.001, s.maxZ - s.minZ));
      if (s.axis === "x") h = s.h0 + (s.h1 - s.h0) * ((x - s.minX) / Math.max(0.001, s.maxX - s.minX));
      if (h <= feetY + 0.62 && h > g) g = h;
    }
    return g;
  }

  private collide(pos: THREE.Vector3, radius: number, height: number) {
    for (const b of this.aabbs) {
      if (pos.y >= b.maxY - 0.45 || pos.y + height <= b.minY) continue;
      const cx = clamp(pos.x, b.minX, b.maxX);
      const cz = clamp(pos.z, b.minZ, b.maxZ);
      const dx = pos.x - cx, dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < radius * radius) {
        if (d2 < 0.0001) {
          const pushL = pos.x - b.minX, pushR = b.maxX - pos.x;
          const pushB = pos.z - b.minZ, pushF = b.maxZ - pos.z;
          const m = Math.min(pushL, pushR, pushB, pushF);
          if (m === pushL) pos.x = b.minX - radius;
          else if (m === pushR) pos.x = b.maxX + radius;
          else if (m === pushB) pos.z = b.minZ - radius;
          else pos.z = b.maxZ + radius;
        } else {
          const d = Math.sqrt(d2);
          pos.x = cx + (dx / d) * radius;
          pos.z = cz + (dz / d) * radius;
        }
      }
    }
    for (const c of this.circles) {
      const dx = pos.x - c.x, dz = pos.z - c.z;
      const rr = c.r + radius;
      const d2 = dx * dx + dz * dz;
      if (d2 < rr * rr && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        pos.x = c.x + (dx / d) * rr;
        pos.z = c.z + (dz / d) * rr;
      }
    }
    pos.x = clamp(pos.x, -66, 66);
    pos.z = clamp(pos.z, -66, 66);
  }

  private update(dt: number) {
    this.time += dt;
    if (this.messageT > 0) {
      this.messageT -= dt;
      if (this.messageT <= 0) { this.message = ""; this.emitHud(); }
    }
    // ambient life
    const holo = this.scene.getObjectByName("holo");
    if (holo) { holo.rotation.y += dt * 1.4; holo.position.y = 3.4 + Math.sin(this.time * 1.8) * 0.14; }
    this.smokeT -= dt;
    if (this.smokeT <= 0) {
      this.smokeT = 0.22;
      const py = terrainHeight(this.podPos.x, this.podPos.z);
      this.burst(new THREE.Vector3(this.podPos.x + 1, py + 2.6, this.podPos.z), new THREE.Color(0x3a3a3a), 2, 0.5, 2.2, -1.6, 1);
    }
    if (this.dropship && this.dropshipT >= 0) {
      this.dropshipT += dt;
      const t = this.dropshipT;
      const x = -95 + t * 26;
      this.dropship.position.set(x, 26 + Math.sin(t * 0.8) * 1.5, -52);
      this.dropship.rotation.y = -Math.PI / 2 + 0.12;
      if (x > 110) { this.dropshipT = -1; this.dropship.visible = false; }
    }
    this.updateParticles(dt);
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      if (!tr) continue;
      tr.life -= dt;
      const mat = tr.line.material as THREE.LineBasicMaterial;
      mat.opacity = Math.max(0, tr.life / 0.055) * 0.75;
      if (tr.life <= 0) {
        this.scene.remove(tr.line);
        tr.line.geometry.dispose();
        mat.dispose();
        this.tracers.splice(i, 1);
      }
    }
    this.muzzleLight.intensity = Math.max(0, this.muzzleLight.intensity - dt * 160);
    this.pollGamepad(dt);

    if (this.phase === "title") {
      const a = this.time * 0.045;
      this.camera.position.set(Math.sin(a) * 30, 6.5 + Math.sin(this.time * 0.13) * 2, 38 + Math.cos(a) * 10);
      this.camera.lookAt(0, 9, -20);
      this.updateEnemiesIdle(dt);
      return;
    }
    if (this.phase === "paused") return;

    if (this.phase === "playing") {
      this.runTime += dt;
      this.updatePlayer(dt);
      this.updateSpawning(dt);
    } else if (this.phase === "dead") {
      this.deathT += dt;
    }
    this.updateEnemies(dt);
    this.updateBolts(dt);
    this.updateGrenades(dt);
    this.updatePickups(dt);
    this.updateCamera(dt);

    this.hudT -= dt;
    if (this.hudT <= 0) { this.hudT = 0.08; this.emitHud(); }
  }

  private updateEnemiesIdle(dt: number) {
    for (const e of this.enemies) {
      if (e.dead) continue;
      e.group.rotation.y += dt * 0.2;
    }
  }

  private updateSpawning(dt: number) {
    if (this.spawnQueue.length > 0) {
      this.spawnT -= dt;
      if (this.spawnT <= 0) {
        this.spawnT = 0.85;
        const kind = this.spawnQueue.shift();
        if (kind) this.spawnEnemy(kind);
        this.emitHud();
      }
      return;
    }
    const alive = this.enemies.some((e) => !e.dead);
    if (!alive && this.phase === "playing") {
      if (this.wave >= 4) {
        this.phase = "victory";
        this.firing = false;
        this.score += Math.round((1000 + this.health * 5) * DIFF[this.difficulty].score);
        if (document.pointerLockElement) document.exitPointerLock();
        this.sfx.checkpoint();
        this.emitHud();
        return;
      }
      this.intermission += dt;
      if (this.intermission === dt) {
        this.setMessage("CHECKPOINT... DONE", 2.6);
        this.sfx.checkpoint();
        this.score += Math.round(250 * DIFF[this.difficulty].score);
        this.objective = "Hold the valley — more inbound";
        this.emitHud();
      }
      if (this.intermission > 4) this.nextWave();
    }
  }

  private updatePlayer(dt: number) {
    let fwd = 0, strafe = 0;
    if (this.keys.has("w") || this.keys.has("arrowup")) fwd += 1;
    if (this.keys.has("s") || this.keys.has("arrowdown")) fwd -= 1;
    if (this.keys.has("a") || this.keys.has("arrowleft")) strafe -= 1;
    if (this.keys.has("d") || this.keys.has("arrowright")) strafe += 1;
    fwd += -this.joyY;
    strafe += this.joyX;
    fwd += -this.padMoveY;
    strafe += this.padMoveX;
    const len = Math.hypot(fwd, strafe);
    if (len > 1) { fwd /= len; strafe /= len; }
    // classic Halo: no sprint, crouch-walk slow, backpedal/strafe a touch slower
    const crouching = this.isCrouching();
    const speed = this.scoped ? 3.4 : crouching && this.grounded ? 2.9 : 6.6;
    const fwdScale = fwd < 0 ? 0.82 : 1;
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const vx = (-sin * fwd * fwdScale + cos * strafe * 0.92) * speed;
    const vz = (-cos * fwd * fwdScale - sin * strafe * 0.92) * speed;
    this.pos.x += vx * dt;
    this.pos.z += vz * dt;
    this.collide(this.pos, 0.45, 1.8);
    const ground = this.groundAt(this.pos.x, this.pos.z, this.pos.y);
    if (!this.grounded || this.pos.y > ground + 0.02) {
      this.velY -= 17 * dt;
      this.pos.y += this.velY * dt;
      if (this.pos.y <= ground) {
        if (!this.grounded && this.velY < -4) { this.landDip = 0.16; this.sfx.land(); }
        this.pos.y = ground;
        this.velY = 0;
        this.grounded = true;
      } else {
        this.grounded = false;
      }
    } else {
      this.pos.y = ground;
      this.velY = 0;
      this.grounded = true;
    }
    const moving = Math.hypot(vx, vz);
    if (moving > 0.5 && this.grounded) this.bobPhase += dt * moving * 1.55;

    // shield recharge
    if (this.shield < 100 && this.time - this.lastDamage > 4.5) {
      if (this.shieldWasDown && this.shield <= 0) this.sfx.shieldUp();
      this.shield = Math.min(100, this.shield + 26 * dt);
      if (this.shield >= 100) this.shieldWasDown = false;
    }
    this.damageFlash = Math.max(0, this.damageFlash - dt * 1.5);

    // weapons
    this.fireCd -= dt;
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) {
        const magSize = this.weapon === "rifle" ? 32 : 12;
        const need = magSize - this.ammo[this.weapon];
        const take = Math.min(need, this.reserve[this.weapon]);
        this.ammo[this.weapon] += take;
        this.reserve[this.weapon] -= take;
        if (this.weapon === "rifle") this.updateAmmoCounter();
        this.emitHud();
      }
    }
    this.swapT = Math.max(0, this.swapT - dt);
    this.meleeT = Math.max(0, this.meleeT - dt);
    this.recoil = Math.max(0, this.recoil - dt * 7);
    if ((this.firing || this.padFiring) && this.fireCd <= 0 && this.reloadT <= 0 && this.swapT <= 0) this.shoot();
  }

  private updateCamera(dt: number) {
    const bobY = Math.sin(this.bobPhase * 2) * 0.045;
    const bobX = Math.cos(this.bobPhase) * 0.03;
    this.landDip = Math.max(0, this.landDip - dt * 0.55);
    this.shake = Math.max(0, this.shake - dt * 1.6);
    const shakeX = (Math.random() - 0.5) * this.shake * 0.14;
    const shakeY = (Math.random() - 0.5) * this.shake * 0.14;
    const crouchTarget = this.isCrouching() ? 1 : 0;
    this.crouchAmt += (crouchTarget - this.crouchAmt) * Math.min(1, dt * 10);
    let eyeY = this.pos.y + 1.66 - this.crouchAmt * 0.55 + bobY * (1 - this.crouchAmt * 0.6) - this.landDip;
    let roll = 0;
    if (this.phase === "dead") {
      const t = clamp(this.deathT / 1.4, 0, 1);
      eyeY = this.pos.y + 1.66 - t * 1.25;
      roll = t * 0.9;
    }
    this.camera.position.set(this.pos.x + bobX * Math.cos(this.yaw) + shakeX, eyeY + shakeY, this.pos.z - bobX * Math.sin(this.yaw));
    this.camera.rotation.order = "YXZ";
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    this.camera.rotation.z = roll;
    const targetFov = this.scoped ? 36 : 72;
    if (Math.abs(this.camera.fov - targetFov) > 0.1) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 14);
      this.camera.updateProjectionMatrix();
    }
    // view model animation
    const vm = this.viewModel;
    const swapDip = this.swapT > 0 ? Math.sin((this.swapT / 0.42) * Math.PI) * 0.34 : 0;
    const reloadDip = this.reloadT > 0 ? Math.sin(clamp(1 - this.reloadT / 1.55, 0, 1) * Math.PI) * 0.16 : 0;
    const meleeSwing = this.meleeT > 0 ? Math.sin((1 - this.meleeT / 0.45) * Math.PI) : 0;
    vm.position.set(
      Math.cos(this.bobPhase) * 0.012 - meleeSwing * 0.16,
      Math.sin(this.bobPhase * 2) * 0.012 - swapDip - reloadDip + meleeSwing * 0.1,
      this.recoil * 0.055 - meleeSwing * 0.22,
    );
    vm.rotation.set(
      this.recoil * 0.09 + reloadDip * 1.6 - meleeSwing * 0.7,
      meleeSwing * 0.85,
      meleeSwing * 0.4,
    );
    vm.visible = this.phase !== "title" && !this.scoped;
  }

  private updateEnemies(dt: number) {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (!e) continue;
      const p = e.group.position;
      if (e.dead) {
        e.deathT += dt;
        e.group.rotation.x = -Math.min(1, e.deathT * 3.2) * (Math.PI / 2) * 0.92;
        const ground = this.groundAt(p.x, p.z, p.y + 1);
        p.y = Math.max(ground + 0.25, p.y - dt * 2.2);
        if (e.deathT > 4.5) {
          p.y -= dt * 0.5;
          if (e.deathT > 6) {
            this.removeEnemyMeshes(e);
            this.enemies.splice(i, 1);
          }
        }
        continue;
      }
      // drop-in
      const ground = this.groundAt(p.x, p.z, p.y + 2);
      if (!e.landed) {
        e.fallV = Math.min(e.fallV + dt * 7, 5.5);
        p.y -= e.fallV * dt;
        if (Math.random() < 0.5) this.burst(p.clone().add(new THREE.Vector3(0, 0.4, 0)), new THREE.Color(0x9a6ae8), 1, 0.6, 0.5, -1);
        if (p.y <= ground) {
          p.y = ground;
          e.landed = true;
          this.burst(p.clone().add(new THREE.Vector3(0, 0.2, 0)), new THREE.Color(0xb8a888), 10, 2.4, 0.5, 6);
        }
        e.group.lookAt(this.pos.x, p.y, this.pos.z);
        continue;
      }
      const toPlayer = this.pos.clone().sub(p); toPlayer.y = 0;
      const dist = toPlayer.length();
      const dir = dist > 0.01 ? toPlayer.clone().divideScalar(dist) : new THREE.Vector3(0, 0, 1);
      e.group.rotation.y = Math.atan2(dir.x, dir.z);
      e.panic = Math.max(0, e.panic - dt);
      e.strafeT -= dt;
      if (e.strafeT <= 0) { e.strafeT = 1.6 + Math.random() * 2.2; e.strafeDir *= -1; }
      e.meleeCd = Math.max(0, e.meleeCd - dt);

      let move = new THREE.Vector3();
      if (this.phase === "playing") {
        if (e.panic > 0) {
          move = dir.clone().multiplyScalar(-1.25);
          e.group.rotation.y = Math.atan2(-dir.x, -dir.z);
        } else if (dist > e.range + 2) {
          move = dir.clone();
        } else if (dist < e.range - 4 && e.kind !== "grunt") {
          move = dir.clone().multiplyScalar(-0.7);
        }
        if (e.panic <= 0 && dist < e.range + 7) {
          const side = new THREE.Vector3(dir.z, 0, -dir.x).multiplyScalar(e.strafeDir * (e.kind === "elite" || e.kind === "gold" ? 0.75 : 0.4));
          move.add(side);
        }
        // separation
        for (const other of this.enemies) {
          if (other === e || other.dead) continue;
          const d = p.distanceTo(other.group.position);
          if (d < 1.6 && d > 0.01) {
            move.add(p.clone().sub(other.group.position).setY(0).normalize().multiplyScalar((1.6 - d) * 0.9));
          }
        }
        if (move.lengthSq() > 0.001) {
          move.normalize().multiplyScalar(e.speed * (e.panic > 0 ? 1.35 : 1));
          p.x += move.x * dt;
          p.z += move.z * dt;
          e.walkPhase += dt * e.speed * 2.6;
        }
        this.collide(p, 0.5, 1.9);
        p.y = this.groundAt(p.x, p.z, p.y + 0.4);

        // melee
        if (dist < 2.1 && e.meleeCd <= 0 && e.panic <= 0) {
          e.meleeCd = 1.5;
          this.damagePlayer(e.kind === "grunt" ? 12 : 26);
          this.burst(this.pos.clone().add(new THREE.Vector3(0, 1.3, 0)), new THREE.Color(0xe8a33d), 10, 2.6, 0.4, 4);
        }
        // shooting
        e.shootCd -= dt;
        if (e.panic <= 0 && dist < 42 && e.shootCd <= 0 && !this.hasLineOfSight(e)) {
          e.shootCd = 0.45;
        } else if (e.panic <= 0 && dist < 42 && e.shootCd <= 0) {
          this.enemyShoot(e, dist);
          e.burst--;
          if (e.burst <= 0) {
            e.burst = e.kind === "grunt" ? 3 : e.kind === "jackal" ? 1 : 5;
            e.shootCd = (e.kind === "jackal" ? 1.7 : 1.1) + Math.random() * 1.1;
          } else {
            e.shootCd = e.kind === "elite" || e.kind === "gold" ? 0.16 : 0.34;
          }
        }
      }
      // limb animation
      const swing = Math.sin(e.walkPhase) * 0.55;
      const legL = e.group.getObjectByName("legL");
      const legR = e.group.getObjectByName("legR");
      const armL = e.group.getObjectByName("armL");
      const armR = e.group.getObjectByName("armR");
      if (legL) legL.rotation.x = swing;
      if (legR) legR.rotation.x = -swing;
      if (e.panic > 0) {
        if (armL) armL.rotation.z = 2.6;
        if (armR) armR.rotation.z = -2.6;
      } else {
        if (armL && e.kind !== "jackal") armL.rotation.x = -swing * 0.7;
        if (armR) armR.rotation.x = e.kind === "grunt" ? -0.4 : -0.5;
      }
      // shield regen + flash visuals
      if (e.maxShield > 0 && e.shield < e.maxShield && this.time - e.lastHit > 5) {
        e.shield = Math.min(e.maxShield, e.shield + 14 * dt);
      }
      e.flash = Math.max(0, e.flash - dt * 7);
      e.shieldFlash = Math.max(0, e.shieldFlash - dt * 3.2);
      for (const b of e.baseEmissive) {
        if (e.flash > 0) {
          b.m.emissive.setRGB(0.9 * e.flash, 0.25 * e.flash, 0.15 * e.flash);
          b.m.emissiveIntensity = 1;
        } else {
          b.m.emissive.copy(b.e);
          b.m.emissiveIntensity = b.i;
        }
      }
      if (e.bubble) {
        const mat = e.bubble.material as THREE.MeshBasicMaterial;
        mat.opacity = e.shieldFlash * 0.4;
      }
    }
  }

  private hasLineOfSight(e: Enemy): boolean {
    const from = e.group.position.clone().add(new THREE.Vector3(0, 1.4, 0));
    const to = this.pos.clone().add(new THREE.Vector3(0, 1.35, 0));
    const dir = to.clone().sub(from);
    const dist = dir.length();
    this.raycaster.set(from, dir.normalize());
    this.raycaster.far = dist - 0.6;
    if (!this.staticBlockers) {
      this.staticBlockers = this.shootables.filter((o) => o.userData.enemyId === undefined);
    }
    return this.raycaster.intersectObjects(this.staticBlockers, false).length === 0;
  }

  private enemyShoot(e: Enemy, dist: number) {
    const bolt = this.bolts.find((b) => !b.active);
    if (!bolt) return;
    const from = e.group.position.clone().add(new THREE.Vector3(0, e.kind === "grunt" ? 0.85 : 1.45, 0));
    const fwd = new THREE.Vector3(Math.sin(e.group.rotation.y), 0, Math.cos(e.group.rotation.y));
    from.addScaledVector(fwd, 0.55);
    const target = this.pos.clone().add(new THREE.Vector3(0, 1.25, 0));
    const acc = DIFF[this.difficulty].acc;
    const err = (0.35 + dist * 0.028) * acc;
    target.x += (Math.random() - 0.5) * 2 * err;
    target.y += (Math.random() - 0.5) * 1.4 * err;
    target.z += (Math.random() - 0.5) * 2 * err;
    const vel = target.sub(from).normalize().multiplyScalar(e.kind === "jackal" ? 26 : 21);
    bolt.mesh.position.copy(from);
    bolt.mesh.lookAt(from.clone().add(vel));
    const mat = bolt.mesh.material as THREE.MeshBasicMaterial;
    mat.color.set(e.kind === "grunt" || e.kind === "jackal" ? 0x5ae86a : 0x5a9ae8);
    bolt.vel.copy(vel);
    bolt.dmg = e.dmg;
    bolt.life = 3.2;
    bolt.active = true;
    bolt.mesh.visible = true;
    this.sfx.plasma(dist);
  }

  private updateBolts(dt: number) {
    for (const b of this.bolts) {
      if (!b.active) continue;
      b.life -= dt;
      const prev = b.mesh.position.clone();
      b.mesh.position.addScaledVector(b.vel, dt);
      const p = b.mesh.position;
      let dead = b.life <= 0;
      // hit player
      if (this.phase === "playing") {
        const center = this.pos.clone().add(new THREE.Vector3(0, 1.05, 0));
        if (p.distanceTo(center) < 0.78) {
          this.damagePlayer(b.dmg);
          this.burst(p, new THREE.Color(0x7ee787), 8, 2.2, 0.35, 2);
          dead = true;
        }
      }
      if (!dead && p.y <= terrainHeight(p.x, p.z) + 0.05) {
        this.burst(p, new THREE.Color(0x7ee787), 6, 1.8, 0.35, 4);
        dead = true;
      }
      if (!dead) {
        for (const box of this.aabbs) {
          if (p.x > box.minX && p.x < box.maxX && p.z > box.minZ && p.z < box.maxZ && p.y > box.minY && p.y < box.maxY) {
            this.burst(p, new THREE.Color(0x7ee787), 6, 1.8, 0.35, 4);
            dead = true;
            break;
          }
        }
      }
      if (dead) { b.active = false; b.mesh.visible = false; }
      void prev;
    }
  }

  private updateGrenades(dt: number) {
    for (const g of this.grenades) {
      if (!g.active) continue;
      g.fuse -= dt;
      g.vel.y -= 16 * dt;
      g.mesh.position.addScaledVector(g.vel, dt);
      const p = g.mesh.position;
      const ground = this.groundAt(p.x, p.z, p.y + 0.5) + 0.11;
      if (p.y < ground) {
        p.y = ground;
        if (Math.abs(g.vel.y) > 2.2) {
          g.vel.y = -g.vel.y * 0.42;
          g.vel.x *= 0.65; g.vel.z *= 0.65;
          if (!g.bounced) { g.bounced = true; g.fuse = Math.min(g.fuse, 0.85); }
          this.sfx.dry();
        } else {
          g.vel.y = 0;
          g.vel.x *= 0.8; g.vel.z *= 0.8;
          if (!g.bounced) { g.bounced = true; g.fuse = Math.min(g.fuse, 0.85); }
        }
      }
      if (g.fuse <= 0) {
        g.active = false;
        g.mesh.visible = false;
        this.explode(p.clone());
      }
    }
  }

  private updatePickups(dt: number) {
    for (const p of this.pickups) {
      if (!p.active) {
        p.respawn -= dt;
        if (p.respawn <= 0) { p.active = true; p.group.visible = true; }
        continue;
      }
      p.group.rotation.y += dt * 1.8;
      p.group.position.y = p.baseY + Math.sin(this.time * 2.4 + p.group.position.x) * 0.12;
      if (this.phase !== "playing") continue;
      const d = Math.hypot(p.group.position.x - this.pos.x, p.group.position.z - this.pos.z);
      if (d < 1.25 && Math.abs(p.group.position.y - (this.pos.y + 0.8)) < 1.8) {
        let used = false;
        if (p.kind === "health" && this.health < 100) {
          this.health = Math.min(100, this.health + 50);
          this.setMessage("HEALTH PACK", 1.4);
          used = true;
        } else if (p.kind === "ammo") {
          this.reserve.rifle += 96;
          this.reserve.pistol += 36;
          this.setMessage("AMMO", 1.4);
          used = true;
        } else if (p.kind === "grenade" && this.grenadeCount < 8) {
          this.grenadeCount = Math.min(8, this.grenadeCount + 2);
          this.setMessage("FRAG GRENADES", 1.4);
          used = true;
        }
        if (used) {
          p.active = false;
          p.group.visible = false;
          p.respawn = 24;
          this.sfx.pickup();
          this.burst(p.group.position.clone(), new THREE.Color(0x6fd3e7), 12, 2, 0.5, 1);
          this.emitHud();
        }
      }
    }
  }

  private emitHud() {
    const radar: RadarDot[] = [];
    if (this.phase === "playing" || this.phase === "paused") {
      for (const e of this.enemies) {
        if (e.dead) continue;
        const dx = e.group.position.x - this.pos.x;
        const dz = e.group.position.z - this.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 32) continue;
        const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
        const rx = dx * cos - dz * sin;
        const rz = dx * sin + dz * cos;
        radar.push({ x: rx / 32, y: rz / 32, kind: e.kind });
      }
    }
    this.onHud({
      phase: this.phase,
      runId: this.runId,
      shield: Math.round(this.shield),
      health: Math.round(this.health),
      ammo: this.ammo[this.weapon],
      reserve: this.reserve[this.weapon],
      weapon: this.weapon,
      grenades: this.grenadeCount,
      wave: Math.max(1, this.wave),
      enemiesLeft: this.enemies.filter((e) => !e.dead).length + this.spawnQueue.length,
      kills: this.kills,
      score: this.score,
      objective: this.objective,
      message: this.message,
      reloading: this.reloadT > 0,
      scoped: this.scoped,
      crouching: this.isCrouching(),
      hitmarkSeq: this.hitmarkSeq,
      hitmarkKill: this.hitmarkKill,
      damage: this.damageFlash,
      lowShield: this.shield <= 0 && this.phase === "playing",
      radar,
      timeSec: Math.floor(this.runTime),
    });
  }
}
