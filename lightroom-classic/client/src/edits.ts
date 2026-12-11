// Develop settings model + rendering pipeline.
// Settings mirror Lightroom Classic's Basic / Tone Curve / HSL / Color
// Grading / Detail / Lens Corrections / Transform / Effects / Calibration
// panels. Rendering is a real per-pixel pipeline on canvas.

export const HSL_COLORS = [
  "red",
  "orange",
  "yellow",
  "green",
  "aqua",
  "blue",
  "purple",
  "magenta",
] as const;
export type HslColor = (typeof HSL_COLORS)[number];

const HSL_CENTERS: Record<HslColor, number> = {
  red: 0,
  orange: 30,
  yellow: 60,
  green: 120,
  aqua: 180,
  blue: 240,
  purple: 280,
  magenta: 320,
};

export interface HslBand {
  h: number;
  s: number;
  l: number;
}

export interface Edits {
  treatment: "color" | "bw";
  temp: number;
  tint: number;
  exposure: number;
  contrast: number;
  highlights: number;
  shadows: number;
  whites: number;
  blacks: number;
  texture: number;
  clarity: number;
  dehaze: number;
  vibrance: number;
  saturation: number;
  curve: "linear" | "medium" | "strong";
  hsl: Record<HslColor, HslBand>;
  gradeShadowHue: number;
  gradeShadowSat: number;
  gradeMidHue: number;
  gradeMidSat: number;
  gradeHighHue: number;
  gradeHighSat: number;
  sharpen: number;
  noise: number;
  lensVignette: number;
  vignette: number;
  grain: number;
  cropAspect: string;
  angle: number;
  rotate90: number;
  flipH: boolean;
  flipV: boolean;
  calibRedHue: number;
  calibGreenHue: number;
  calibBlueHue: number;
}

function emptyHsl(): Record<HslColor, HslBand> {
  const out = {} as Record<HslColor, HslBand>;
  for (const c of HSL_COLORS) out[c] = { h: 0, s: 0, l: 0 };
  return out;
}

export const DEFAULT_EDITS: Edits = {
  treatment: "color",
  temp: 0,
  tint: 0,
  exposure: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  whites: 0,
  blacks: 0,
  texture: 0,
  clarity: 0,
  dehaze: 0,
  vibrance: 0,
  saturation: 0,
  curve: "linear",
  hsl: emptyHsl(),
  gradeShadowHue: 220,
  gradeShadowSat: 0,
  gradeMidHue: 40,
  gradeMidSat: 0,
  gradeHighHue: 45,
  gradeHighSat: 0,
  sharpen: 40,
  noise: 0,
  lensVignette: 0,
  vignette: 0,
  grain: 0,
  cropAspect: "original",
  angle: 0,
  rotate90: 0,
  flipH: false,
  flipV: false,
  calibRedHue: 0,
  calibGreenHue: 0,
  calibBlueHue: 0,
};

export function parseEdits(json: string): Edits {
  try {
    const raw = JSON.parse(json) as Partial<Edits>;
    const merged: Edits = { ...DEFAULT_EDITS, ...raw, hsl: emptyHsl() };
    if (raw.hsl) {
      for (const c of HSL_COLORS) {
        const band = raw.hsl[c];
        if (band) merged.hsl[c] = { h: band.h ?? 0, s: band.s ?? 0, l: band.l ?? 0 };
      }
    }
    return merged;
  } catch {
    return { ...DEFAULT_EDITS, hsl: emptyHsl() };
  }
}

export function isEdited(e: Edits): boolean {
  return JSON.stringify(e) !== JSON.stringify(DEFAULT_EDITS);
}

export interface Preset {
  name: string;
  group: string;
  apply: Partial<Edits>;
}

export const PRESETS: Preset[] = [
  { name: "Adobe Color", group: "Color", apply: { treatment: "color", contrast: 10, vibrance: 15 } },
  { name: "Adobe Vivid", group: "Color", apply: { treatment: "color", contrast: 25, vibrance: 35, saturation: 10, clarity: 15 } },
  { name: "Adobe Landscape", group: "Color", apply: { treatment: "color", contrast: 20, vibrance: 30, dehaze: 20, clarity: 20, shadows: 15 } },
  { name: "Adobe Portrait", group: "Color", apply: { treatment: "color", contrast: 5, highlights: -20, shadows: 20, clarity: -10, vibrance: 10 } },
  { name: "Adobe Neutral", group: "Color", apply: { treatment: "color", contrast: -10, saturation: -15, vibrance: -5 } },
  { name: "Adobe Monochrome", group: "B&W", apply: { treatment: "bw", contrast: 20, clarity: 15 } },
  { name: "B&W High Contrast", group: "B&W", apply: { treatment: "bw", contrast: 55, blacks: -30, whites: 25, clarity: 30 } },
  { name: "B&W Low Contrast", group: "B&W", apply: { treatment: "bw", contrast: -25, blacks: 30, highlights: -15 } },
  { name: "B&W Sepia", group: "B&W", apply: { treatment: "bw", contrast: 15, gradeShadowHue: 35, gradeShadowSat: 35, gradeHighHue: 40, gradeHighSat: 20 } },
  { name: "Warm Vintage", group: "Creative", apply: { treatment: "color", temp: 25, tint: 8, contrast: -10, blacks: 25, saturation: -20, vignette: -25, grain: 25 } },
  { name: "Cool Matte", group: "Creative", apply: { treatment: "color", temp: -25, contrast: -15, blacks: 35, saturation: -25, gradeShadowHue: 220, gradeShadowSat: 20 } },
  { name: "Golden Hour", group: "Creative", apply: { treatment: "color", temp: 35, tint: 12, vibrance: 30, highlights: -25, shadows: 20, gradeHighHue: 40, gradeHighSat: 25 } },
  { name: "Punchy", group: "Creative", apply: { treatment: "color", contrast: 35, clarity: 35, vibrance: 40, dehaze: 15 } },
  { name: "Soft & Airy", group: "Creative", apply: { treatment: "color", exposure: 0.4, contrast: -20, highlights: -30, shadows: 35, blacks: 20, clarity: -15 } },
  { name: "Moody Dark", group: "Creative", apply: { treatment: "color", exposure: -0.5, contrast: 30, shadows: -30, blacks: -25, saturation: -20, vignette: -40 } },
];

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function smoothstep(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

/** Per-channel tone LUT: exposure is applied before, this handles the rest. */
function buildToneLut(e: Edits): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256);
  const contrastAmt =
    e.contrast / 100 + e.clarity / 100 * 0.35 + e.texture / 100 * 0.15 + e.dehaze / 100 * 0.3;
  const curveAmt = e.curve === "medium" ? 0.18 : e.curve === "strong" ? 0.38 : 0;
  for (let i = 0; i < 256; i++) {
    let x = i / 255;
    // Highlights / shadows (region-weighted)
    x += (e.highlights / 100) * 0.28 * smoothstep(0.45, 1, x) * (1 - x * 0.35);
    x += (e.shadows / 100) * 0.28 * (1 - smoothstep(0, 0.55, x)) * (0.35 + x);
    // Whites / blacks endpoints
    x += (e.whites / 100) * 0.18 * smoothstep(0.6, 1, x);
    x += (e.blacks / 100) * 0.18 * (1 - smoothstep(0, 0.4, x));
    // Dehaze lifts the black point down / adds depth
    x -= (e.dehaze / 100) * 0.06 * (1 - x);
    // Contrast + point curve (S-curve)
    const k = contrastAmt + curveAmt;
    x = x + k * Math.sin((x - 0.5) * Math.PI) * 0.32;
    x = (x - 0.5) * (1 + contrastAmt * 0.55) + 0.5;
    lut[i] = Math.round(clamp01(x) * 255);
  }
  return lut;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hn = (((h % 360) + 360) % 360) / 360;
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const conv = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [conv(hn + 1 / 3), conv(hn), conv(hn - 1 / 3)];
}

function hueWeight(hue: number, center: number): number {
  let d = Math.abs(hue - center) % 360;
  if (d > 180) d = 360 - d;
  return Math.max(0, 1 - d / 60);
}

function gradeColor(hue: number): [number, number, number] {
  return hslToRgb(hue, 1, 0.5);
}

export const CROP_ASPECTS: Record<string, number | null> = {
  original: null,
  "1:1": 1,
  "4:5": 4 / 5,
  "5:4": 5 / 4,
  "3:2": 3 / 2,
  "2:3": 2 / 3,
  "16:9": 16 / 9,
  "9:16": 9 / 16,
};

/**
 * Render the edited photo onto a fresh canvas, longest edge capped at maxDim.
 * Source may be an HTMLImageElement that has finished loading.
 */
export function renderEdited(
  img: HTMLImageElement,
  e: Edits,
  maxDim: number,
): HTMLCanvasElement {
  const sw = img.naturalWidth || img.width;
  const sh = img.naturalHeight || img.height;
  // Center-crop rectangle in source space
  let cropW = sw;
  let cropH = sh;
  const aspect = CROP_ASPECTS[e.cropAspect] ?? null;
  if (aspect !== null) {
    if (sw / sh > aspect) cropW = Math.round(sh * aspect);
    else cropH = Math.round(sw / aspect);
  }
  const cropX = Math.round((sw - cropW) / 2);
  const cropY = Math.round((sh - cropH) / 2);

  const rotated = e.rotate90 === 90 || e.rotate90 === 270;
  const outW0 = rotated ? cropH : cropW;
  const outH0 = rotated ? cropW : cropH;
  const scale = Math.min(1, maxDim / Math.max(outW0, outH0));
  const outW = Math.max(1, Math.round(outW0 * scale));
  const outH = Math.max(1, Math.round(outH0 * scale));

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  ctx.save();
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate(((e.rotate90 + e.angle) * Math.PI) / 180);
  ctx.scale((e.flipH ? -1 : 1) * scale, (e.flipV ? -1 : 1) * scale);
  // Slight overscale when straightening so corners don't show empty wedges
  const straightenScale = e.angle !== 0 ? 1 + Math.abs(e.angle) / 90 : 1;
  ctx.scale(straightenScale, straightenScale);
  ctx.drawImage(img, cropX, cropY, cropW, cropH, -cropW / 2, -cropH / 2, cropW, cropH);
  ctx.restore();

  const needsPixelWork =
    isEdited(e) || e.sharpen !== DEFAULT_EDITS.sharpen;
  if (!needsPixelWork) return canvas;

  const imageData = ctx.getImageData(0, 0, outW, outH);
  const data = imageData.data;
  const lut = buildToneLut(e);
  const exposureGain = Math.pow(2, e.exposure);
  const tempR = 1 + (e.temp / 100) * 0.22;
  const tempB = 1 - (e.temp / 100) * 0.22;
  const tintG = 1 - (e.tint / 100) * 0.14;
  const tintRB = 1 + (e.tint / 100) * 0.07;
  const satAmt = e.saturation / 100;
  const vibAmt = e.vibrance / 100;
  const hslActive = HSL_COLORS.some((c) => {
    const b = e.hsl[c];
    return b.h !== 0 || b.s !== 0 || b.l !== 0;
  });
  const calibActive = e.calibRedHue !== 0 || e.calibGreenHue !== 0 || e.calibBlueHue !== 0;
  const gradeActive =
    e.gradeShadowSat !== 0 || e.gradeMidSat !== 0 || e.gradeHighSat !== 0;
  const shadowTint = gradeColor(e.gradeShadowHue);
  const midTint = gradeColor(e.gradeMidHue);
  const highTint = gradeColor(e.gradeHighHue);
  const cx = outW / 2;
  const cy = outH / 2;
  const maxDist = Math.sqrt(cx * cx + cy * cy) || 1;
  const vignetteAmt = e.vignette / 100;
  const lensVigAmt = e.lensVignette / 100;
  const grainAmt = e.grain / 100;

  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const i = (y * outW + x) * 4;
      let r = (data[i] ?? 0) / 255;
      let g = (data[i + 1] ?? 0) / 255;
      let b = (data[i + 2] ?? 0) / 255;

      // White balance + exposure, then tone LUT per channel
      r = clamp01(r * tempR * tintRB * exposureGain);
      g = clamp01(g * tintG * exposureGain);
      b = clamp01(b * tempB * tintRB * exposureGain);
      r = (lut[Math.round(r * 255)] ?? 0) / 255;
      g = (lut[Math.round(g * 255)] ?? 0) / 255;
      b = (lut[Math.round(b * 255)] ?? 0) / 255;

      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;

      if (e.treatment === "bw") {
        r = lum;
        g = lum;
        b = lum;
      } else if (satAmt !== 0 || vibAmt !== 0 || hslActive || calibActive) {
        let [h, s, l] = rgbToHsl(r, g, b);
        if (hslActive && s > 0.01) {
          for (const c of HSL_COLORS) {
            const band = e.hsl[c];
            if (band.h === 0 && band.s === 0 && band.l === 0) continue;
            const w = hueWeight(h, HSL_CENTERS[c]);
            if (w === 0) continue;
            h += band.h * 0.6 * w;
            s = clamp01(s * (1 + (band.s / 100) * w));
            l = clamp01(l + (band.l / 100) * 0.25 * w * s);
          }
        }
        if (calibActive && s > 0.01) {
          // Shift hue toward the dominant primary's calibration
          const wR = hueWeight(h, 0);
          const wG = hueWeight(h, 120);
          const wB = hueWeight(h, 240);
          h += (e.calibRedHue * wR + e.calibGreenHue * wG + e.calibBlueHue * wB) * 0.4;
        }
        if (satAmt !== 0) s = clamp01(s * (1 + satAmt));
        if (vibAmt !== 0) s = clamp01(s * (1 + vibAmt * (1 - s)));
        [r, g, b] = hslToRgb(h, s, l);
      }

      if (gradeActive) {
        const lumNow = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const wShadow = Math.pow(1 - lumNow, 2) * (e.gradeShadowSat / 100) * 0.35;
        const wMid = (1 - Math.abs(lumNow - 0.5) * 2) * (e.gradeMidSat / 100) * 0.3;
        const wHigh = Math.pow(lumNow, 2) * (e.gradeHighSat / 100) * 0.35;
        r = clamp01(r + (shadowTint[0] - 0.5) * wShadow + (midTint[0] - 0.5) * wMid + (highTint[0] - 0.5) * wHigh);
        g = clamp01(g + (shadowTint[1] - 0.5) * wShadow + (midTint[1] - 0.5) * wMid + (highTint[1] - 0.5) * wHigh);
        b = clamp01(b + (shadowTint[2] - 0.5) * wShadow + (midTint[2] - 0.5) * wMid + (highTint[2] - 0.5) * wHigh);
      }

      if (vignetteAmt !== 0 || lensVigAmt !== 0) {
        const dx = x - cx;
        const dy = y - cy;
        const dist = Math.sqrt(dx * dx + dy * dy) / maxDist;
        const fall = smoothstep(0.45, 1, dist);
        const factor = 1 + vignetteAmt * fall * 0.85 + lensVigAmt * fall * 0.6;
        r = clamp01(r * factor);
        g = clamp01(g * factor);
        b = clamp01(b * factor);
      }

      if (grainAmt !== 0) {
        const n = (Math.random() - 0.5) * grainAmt * 0.35;
        r = clamp01(r + n);
        g = clamp01(g + n);
        b = clamp01(b + n);
      }

      data[i] = Math.round(r * 255);
      data[i + 1] = Math.round(g * 255);
      data[i + 2] = Math.round(b * 255);
    }
  }
  ctx.putImageData(imageData, 0, 0);

  // Detail: noise reduction (blend a blurred copy), then sharpening
  if (e.noise > 0) {
    const blurCanvas = document.createElement("canvas");
    blurCanvas.width = outW;
    blurCanvas.height = outH;
    const bctx = blurCanvas.getContext("2d");
    if (bctx) {
      bctx.filter = `blur(${Math.max(1, e.noise / 25)}px)`;
      bctx.drawImage(canvas, 0, 0);
      ctx.save();
      ctx.globalAlpha = Math.min(0.85, e.noise / 120);
      ctx.drawImage(blurCanvas, 0, 0);
      ctx.restore();
    }
  }
  if (e.sharpen > 0) {
    sharpenCanvas(ctx, outW, outH, e.sharpen / 100);
  }
  return canvas;
}

function sharpenCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  amount: number,
): void {
  if (w < 3 || h < 3) return;
  const src = ctx.getImageData(0, 0, w, h);
  const out = ctx.createImageData(w, h);
  const s = src.data;
  const o = out.data;
  const k = amount * 0.6;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const up = (Math.max(0, y - 1) * w + x) * 4;
      const down = (Math.min(h - 1, y + 1) * w + x) * 4;
      const left = (y * w + Math.max(0, x - 1)) * 4;
      const right = (y * w + Math.min(w - 1, x + 1)) * 4;
      for (let c = 0; c < 3; c++) {
        const center = s[i + c] ?? 0;
        const blur =
          ((s[up + c] ?? 0) + (s[down + c] ?? 0) + (s[left + c] ?? 0) + (s[right + c] ?? 0)) / 4;
        o[i + c] = Math.max(0, Math.min(255, center + (center - blur) * k * 2));
      }
      o[i + 3] = s[i + 3] ?? 255;
    }
  }
  ctx.putImageData(out, 0, 0);
}

/** RGB histogram bins (64 per channel) from a rendered canvas. */
export function histogramBins(canvas: HTMLCanvasElement): {
  r: number[];
  g: number[];
  b: number[];
} {
  const bins = 64;
  const r = new Array<number>(bins).fill(0);
  const g = new Array<number>(bins).fill(0);
  const b = new Array<number>(bins).fill(0);
  const ctx = canvas.getContext("2d");
  if (!ctx || canvas.width === 0) return { r, g, b };
  try {
    const step = Math.max(1, Math.floor(Math.max(canvas.width, canvas.height) / 400));
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let y = 0; y < canvas.height; y += step) {
      for (let x = 0; x < canvas.width; x += step) {
        const i = (y * canvas.width + x) * 4;
        const ri = Math.min(bins - 1, Math.floor(((data[i] ?? 0) / 256) * bins));
        const gi = Math.min(bins - 1, Math.floor(((data[i + 1] ?? 0) / 256) * bins));
        const bi = Math.min(bins - 1, Math.floor(((data[i + 2] ?? 0) / 256) * bins));
        r[ri] = (r[ri] ?? 0) + 1;
        g[gi] = (g[gi] ?? 0) + 1;
        b[bi] = (b[bi] ?? 0) + 1;
      }
    }
  } catch {
    // Tainted or unreadable canvas: return empty bins.
  }
  return { r, g, b };
}

/** Cheap CSS filter approximation of the edits, for grid/filmstrip thumbs. */
export function thumbFilter(e: Edits): string {
  const brightness = Math.pow(2, e.exposure * 0.7) * (1 + e.shadows / 400);
  const contrast = 1 + e.contrast / 160 + e.clarity / 300;
  const saturate =
    e.treatment === "bw" ? 0 : Math.max(0, 1 + e.saturation / 100 + e.vibrance / 160);
  const sepia = Math.max(0, e.temp) / 220;
  const hue = e.temp < 0 ? e.temp / 6 : 0;
  return `brightness(${brightness.toFixed(3)}) contrast(${contrast.toFixed(3)}) saturate(${saturate.toFixed(3)}) sepia(${sepia.toFixed(3)}) hue-rotate(${hue.toFixed(1)}deg)`;
}
