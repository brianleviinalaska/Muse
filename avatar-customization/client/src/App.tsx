import { useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import { Avatar3D, type Avatar3DHandle } from "./Avatar3D";

const FIELDS = actionFields<typeof Actions>();

type AvatarConfig = ApiResponse<typeof api, "listSaved">["avatars"][number]["config"];
type SavedAvatar = ApiResponse<typeof api, "listSaved">["avatars"][number];

const DEFAULT_CONFIG: AvatarConfig = {
  character: "phoenix",
  bodyColor: "#d97832",
  bellyColor: "#e79a4e",
  accentColor: "#b65320",
  detailColor: "#dd843c",
  eyeColor: "#24150d",
  crest: "tuft",
  wings: "down",
  tail: "fanned",
  pattern: "feathers",
  eyes: "round",
  brows: "none",
  mouth: "smile",
  blush: false,
  freckles: false,
  whiskers: false,
  outfit: "none",
  outfitColor: "#2e4057",
  headwear: "none",
  headwearColor: "#5f7350",
  eyewear: "none",
  eyewearColor: "#24211e",
  headphones: false,
  headphoneColor: "#1c1c1e",
  necklace: false,
  bgType: "solid",
  bgColor: "#0d0d0f",
  bgColor2: "#3a2c20",
  frame: "rounded",
  showName: false,
  displayName: "Phoenix",
  scale: 100,
  headSize: 100,
  eyeSize: 100,
  wingSpread: 55,
  tailFan: 65,
  offsetY: 0,
};

const PRESETS: { name: string; note: string; config: AvatarConfig }[] = [
  {
    name: "Phoenix — Call",
    note: "Sculpted clay phoenix, black background, no headphones",
    config: { ...DEFAULT_CONFIG },
  },
  {
    name: "Phoenix — Working",
    note: "Sculpted clay phoenix with black headphones",
    config: { ...DEFAULT_CONFIG, headphones: true, headphoneColor: "#1c1c1e" },
  },
  {
    name: "Forest Owl",
    note: "Moss and bark, wide awake",
    config: {
      ...DEFAULT_CONFIG, character: "owl", bodyColor: "#6b543a", bellyColor: "#d9c39a",
      accentColor: "#47543a", detailColor: "#c98a3a", tail: "short", wings: "down",
      bgType: "hills", bgColor: "#22301f", bgColor2: "#c9a86a", pattern: "feathers",
      outfit: "scarf", outfitColor: "#7a4a2b", displayName: "Owl",
    },
  },
  {
    name: "Midnight Fox",
    note: "Navy night, long tail",
    config: {
      ...DEFAULT_CONFIG, character: "fox", bodyColor: "#b45a28", bellyColor: "#efe0c8",
      accentColor: "#5d3a22", detailColor: "#2b1a10", tail: "long", wings: "down",
      whiskers: true, bgType: "stars", bgColor: "#1d2a3d", bgColor2: "#d9c39a",
      pattern: "none", displayName: "Fox",
    },
  },
  {
    name: "Studio Cat",
    note: "Grey coat, headphones on",
    config: {
      ...DEFAULT_CONFIG, character: "cat", bodyColor: "#6e6a63", bellyColor: "#cfc8ba",
      accentColor: "#45413c", detailColor: "#8a5a44", tail: "curled", wings: "wave",
      whiskers: true, headphones: true, headphoneColor: "#24211e", bgType: "dots",
      bgColor: "#2e2a26", bgColor2: "#8ba374", pattern: "stripes", displayName: "Cat",
    },
  },
  {
    name: "Workshop Robot",
    note: "Slate metal, moss lights",
    config: {
      ...DEFAULT_CONFIG, character: "robot", bodyColor: "#5b6670", bellyColor: "#39424b",
      accentColor: "#8ba374", detailColor: "#c98a3a", eyeColor: "#a8c686", tail: "none",
      wings: "wave", crest: "tuft", pattern: "none", bgType: "rings",
      bgColor: "#20262c", bgColor2: "#46525c", displayName: "Robot",
    },
  },
  {
    name: "Campfire Bear",
    note: "Brown coat, flannel vest",
    config: {
      ...DEFAULT_CONFIG, character: "bear", bodyColor: "#7a5a3e", bellyColor: "#d9bd93",
      accentColor: "#543d29", detailColor: "#33241a", tail: "short", wings: "down",
      bgType: "gradient", bgColor: "#2c2118", bgColor2: "#7a4a2b", pattern: "none",
      outfit: "vest", outfitColor: "#6e3b2a", displayName: "Bear",
    },
  },
];

const SWATCHES = [
  "#0d0d0f", "#24211e", "#45413c", "#6e6a63", "#a89f93", "#efe0c8", "#ffffff",
  "#a83e12", "#c75b26", "#d2691e", "#e8893a", "#f2b25c", "#c98a3a", "#7a4a2b",
  "#543d29", "#7a5a3e", "#d9bd93", "#47543a", "#5f7350", "#8ba374", "#2e4057",
  "#46586e", "#5b6670", "#6e3b2a", "#8a5a44", "#33241a", "#22301f", "#1d2a3d",
];

function darken(hex: string, amt = 0.22): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.round(((n >> 16) & 255) * (1 - amt)));
  const g = Math.max(0, Math.round(((n >> 8) & 255) * (1 - amt)));
  const b = Math.max(0, Math.round((n & 255) * (1 - amt)));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}
function lighten(hex: string, amt = 0.25): string {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c: number) => Math.min(255, Math.round(c + (255 - c) * amt));
  const r = mix((n >> 16) & 255), g = mix((n >> 8) & 255), b = mix(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

/* ---------------- Avatar renderer (layered SVG) ---------------- */

function AvatarSVG({
  config: c,
  svgRef,
  label,
}: {
  config: AvatarConfig;
  svgRef?: RefObject<SVGSVGElement | null>;
  label: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const hs = c.headSize / 100;
  const es = c.eyeSize / 100;
  const headR = 81 * hs;
  const headCy = 146;
  const eyeY = headCy + 2;
  const eyeDX = 29 * hs;
  const isBird = c.character === "phoenix" || c.character === "owl";
  const isRobot = c.character === "robot";
  const bodyDark = darken(c.bodyColor);
  const accentDark = darken(c.accentColor);

  const frameClip =
    c.frame === "circle" ? (
      <circle cx="200" cy="200" r="196" />
    ) : c.frame === "arch" ? (
      <path d="M24 396 L24 190 A176 176 0 0 1 376 190 L376 396 Z" />
    ) : (
      <rect x="4" y="4" width="392" height="392" rx={c.frame === "square" ? 6 : c.frame === "squircle" ? 110 : 44} />
    );

  const bgPattern = () => {
    switch (c.bgType) {
      case "dots":
        return (
          <g fill={c.bgColor2} opacity="0.5">
            {Array.from({ length: 8 }, (_, r) =>
              Array.from({ length: 8 }, (_, col) => (
                <circle key={`${r}-${col}`} cx={28 + col * 50 + (r % 2 ? 25 : 0)} cy={28 + r * 50} r="6" />
              )),
            )}
          </g>
        );
      case "stars":
        return (
          <g fill={c.bgColor2}>
            {[[52, 60], [120, 34], [300, 48], [352, 110], [66, 150], [338, 210], [44, 268], [356, 320], [96, 352], [282, 356], [200, 30], [160, 84]].map(([x = 0, y = 0], i) => (
              <path key={i} d={`M${x} ${y - 11} L${x + 3} ${y - 3} L${x + 11} ${y} L${x + 3} ${y + 3} L${x} ${y + 11} L${x - 3} ${y + 3} L${x - 11} ${y} L${x - 3} ${y - 3} Z`} opacity={0.55 + (i % 3) * 0.2} />
            ))}
          </g>
        );
      case "rings":
        return (
          <g fill="none" stroke={c.bgColor2} strokeWidth="10" opacity="0.45">
            {[60, 105, 150, 195].map((r) => (
              <circle key={r} cx="200" cy="205" r={r} />
            ))}
          </g>
        );
      case "rays":
        return (
          <g fill={c.bgColor2} opacity="0.35">
            {Array.from({ length: 12 }, (_, i) => {
              const a1 = (i * 30 * Math.PI) / 180;
              const a2 = ((i * 30 + 15) * Math.PI) / 180;
              return (
                <polygon
                  key={i}
                  points={`200,205 ${200 + 320 * Math.cos(a1)},${205 + 320 * Math.sin(a1)} ${200 + 320 * Math.cos(a2)},${205 + 320 * Math.sin(a2)}`}
                />
              );
            })}
          </g>
        );
      case "checker":
        return (
          <g fill={c.bgColor2} opacity="0.4">
            {Array.from({ length: 8 }, (_, r) =>
              Array.from({ length: 8 }, (_, col) =>
                (r + col) % 2 === 0 ? <rect key={`${r}-${col}`} x={col * 50} y={r * 50} width="50" height="50" /> : null,
              ),
            )}
          </g>
        );
      case "hills":
        return (
          <g>
            <circle cx="316" cy="74" r="34" fill={c.bgColor2} opacity="0.9" />
            <ellipse cx="70" cy="430" rx="220" ry="120" fill={darken(c.bgColor, 0.25)} />
            <ellipse cx="340" cy="445" rx="230" ry="130" fill={c.bgColor2} opacity="0.35" />
          </g>
        );
      default:
        return null;
    }
  };

  const tail = () => {
    if (c.tail === "none") return null;
    if (c.tail === "fanned") {
      const spread = 10 + c.tailFan * 0.38;
      return (
        <g>
          {[-3, -2, -1, 0, 1, 2, 3].map((i) => (
            <g key={i} transform={`rotate(${i * spread} 200 348)`}>
              <ellipse cx="200" cy="300" rx="19" ry="108" fill={i % 2 ? `url(#accent-${uid})` : `url(#body-${uid})`} />
              <ellipse cx="200" cy="228" rx="8" ry="30" fill={c.bellyColor} opacity="0.75" />
            </g>
          ))}
        </g>
      );
    }
    if (c.tail === "long")
      return (
        <g transform="rotate(24 306 322)">
          <ellipse cx="306" cy="318" rx="40" ry="92" fill={`url(#accent-${uid})`} />
          <ellipse cx="306" cy="252" rx="30" ry="42" fill={c.bellyColor} />
        </g>
      );
    if (c.tail === "curled")
      return (
        <g>
          <path d="M278 338 C 352 330 362 238 308 218" fill="none" stroke={c.accentColor} strokeWidth="20" strokeLinecap="round" />
          <circle cx="306" cy="216" r="15" fill={c.bellyColor} />
        </g>
      );
    return <ellipse cx="200" cy="372" rx="36" ry="24" fill={`url(#accent-${uid})`} />;
  };

  const wingPath = (
    <g>
      {[0, 1, 2, 3, 4].map((i) => (
        <ellipse
          key={`p-${i}`}
          cx={104 - i * 7}
          cy={292 + i * 9}
          rx="27"
          ry={66 - i * 3}
          transform={`rotate(${-14 - i * 7} ${104 - i * 7} ${292 + i * 9})`}
          fill={i % 2 ? `url(#accent-${uid})` : bodyDark}
          stroke={accentDark}
          strokeWidth="3"
        />
      ))}
      {[0, 1, 2, 3].map((i) => (
        <ellipse
          key={`s-${i}`}
          cx={116 - i * 8}
          cy={272 + i * 10}
          rx="25"
          ry="52"
          transform={`rotate(${-10 - i * 8} ${116 - i * 8} ${272 + i * 10})`}
          fill={i % 2 ? lighten(c.bodyColor, 0.14) : `url(#accent-${uid})`}
          stroke={accentDark}
          strokeWidth="3"
        />
      ))}
      <ellipse cx="126" cy="240" rx="42" ry="34" transform="rotate(-24 126 240)" fill={`url(#body-${uid})`} />
      {[0, 1, 2].map((i) => (
        <ellipse
          key={`c-${i}`}
          cx={122 - i * 13}
          cy={252 + i * 8}
          rx="20"
          ry="36"
          transform={`rotate(${-8 - i * 9} ${122 - i * 13} ${252 + i * 8})`}
          fill={i % 2 ? lighten(c.accentColor, 0.16) : lighten(c.bodyColor, 0.12)}
          stroke={accentDark}
          strokeWidth="2.5"
        />
      ))}
    </g>
  );
  const armShape = (
    <g>
      <ellipse cx="106" cy="300" rx="31" ry="62" transform="rotate(8 106 300)" fill={bodyDark} />
      {[0, 1, 2].map((i) => (
        <ellipse key={i} cx={116 - i * 12} cy={258 + i * 10} rx="17" ry="34" transform={`rotate(${-6 - i * 8} ${116 - i * 12} ${258 + i * 10})`} fill={i % 2 ? lighten(c.bodyColor, 0.12) : bodyDark} stroke={darken(c.bodyColor, 0.34)} strokeWidth="2.5" />
      ))}
      <ellipse cx="104" cy="354" rx="23" ry="20" fill={`url(#belly-${uid})`} />
    </g>
  );
  const limbs = () => {
    if (c.wings === "hidden") return null;
    const spreadAngle = 8 + c.wingSpread * 0.42;
    const leftAngle = c.wings === "spread" ? spreadAngle : -12;
    const rightAngle = c.wings === "spread" ? spreadAngle : c.wings === "wave" ? 128 : -12;
    const shape = isBird ? wingPath : armShape;
    return (
      <g>
        <g transform={`rotate(${leftAngle} 126 252)`}>{shape}</g>
        <g transform="translate(400 0) scale(-1 1)">
          <g transform={`rotate(${rightAngle} 126 252)`}>{shape}</g>
        </g>
      </g>
    );
  };

  const ears = () => {
    const top = headCy - headR;
    if (c.character === "fox" || c.character === "cat") {
      const tall = c.character === "fox" ? 58 : 46;
      return (
        <g>
          {[-1, 1].map((s) => (
            <g key={s}>
              <ellipse
                cx={200 + s * headR * 0.62}
                cy={top + 4}
                rx={headR * 0.34}
                ry={tall * 0.62}
                transform={`rotate(${s * 18} ${200 + s * headR * 0.62} ${top + 4})`}
                fill={`url(#body-${uid})`}
              />
              <ellipse
                cx={200 + s * headR * 0.6}
                cy={top + 8}
                rx={headR * 0.18}
                ry={tall * 0.38}
                transform={`rotate(${s * 18} ${200 + s * headR * 0.6} ${top + 8})`}
                fill={`url(#accent-${uid})`}
              />
            </g>
          ))}
        </g>
      );
    }
    if (c.character === "bear")
      return (
        <g>
          {[-1, 1].map((s) => (
            <g key={s}>
              <circle cx={200 + s * headR * 0.78} cy={top + 14} r={headR * 0.36} fill={`url(#body-${uid})`} />
              <circle cx={200 + s * headR * 0.78} cy={top + 14} r={headR * 0.18} fill={c.accentColor} />
            </g>
          ))}
        </g>
      );
    if (c.character === "owl")
      return (
        <g fill={c.accentColor}>
          {[-1, 1].map((s) => (
            <ellipse
              key={s}
              cx={200 + s * headR * 0.72}
              cy={top + 2}
              rx={headR * 0.24}
              ry={headR * 0.52}
              transform={`rotate(${s * 28} ${200 + s * headR * 0.72} ${top + 2})`}
            />
          ))}
        </g>
      );
    if (isRobot)
      return (
        <g fill={c.accentColor}>
          {[-1, 1].map((s) => (
            <rect key={s} x={200 + s * headR * 1.08 - 9} y={headCy - 26} width="18" height="52" rx="9" />
          ))}
        </g>
      );
    return null;
  };

  const crest = () => {
    const top = headCy - headR;
    if (c.crest === "none") return null;
    if (isRobot) {
      if (c.crest === "mohawk")
        return <path d={`M188 ${top + 6} Q200 ${top - 52} 212 ${top + 6} Z`} fill={c.accentColor} />;
      if (c.crest === "spiky")
        return (
          <g stroke={c.detailColor} strokeWidth="6" strokeLinecap="round">
            <line x1="168" y1={top + 4} x2="156" y2={top - 34} />
            <line x1="200" y1={top} x2="200" y2={top - 42} />
            <line x1="232" y1={top + 4} x2="244" y2={top - 34} />
          </g>
        );
      if (c.crest === "curly")
        return <path d={`M200 ${top} c-26 -6 -26 -34 0 -34 c22 0 22 24 2 26`} fill="none" stroke={c.detailColor} strokeWidth="7" strokeLinecap="round" />;
      if (c.crest === "horns")
        return (
          <g stroke={c.detailColor} strokeWidth="8" strokeLinecap="round" fill="none">
            <path d={`M146 ${top + 22} Q118 ${top - 8} 128 ${top - 36}`} />
            <path d={`M254 ${top + 22} Q282 ${top - 8} 272 ${top - 36}`} />
          </g>
        );
      return (
        <g>
          <line x1="200" y1={top + 2} x2="200" y2={top - 36} stroke={c.detailColor} strokeWidth="7" strokeLinecap="round" />
          <circle cx="200" cy={top - 44} r="12" fill={c.accentColor} />
        </g>
      );
    }
    if (c.crest === "mohawk")
      return (
        <g fill={`url(#accent-${uid})`} stroke={accentDark} strokeWidth="3">
          {[-24, -8, 8, 24].map((dx, i) => (
            <ellipse key={i} cx={200 + dx} cy={top - 18} rx="17" ry={44 - Math.abs(i - 1.5) * 5} transform={`rotate(${-18 + i * 5} ${200 + dx} ${top - 18})`} />
          ))}
        </g>
      );
    if (c.crest === "spiky")
      return (
        <g fill={`url(#accent-${uid})`} stroke={accentDark} strokeWidth="3">
          {[-42, -16, 12, 38].map((dx, i) => (
            <ellipse key={i} cx={200 + dx} cy={top - 14} rx="16" ry={42 - (i % 2) * 6} transform={`rotate(${(i - 1.5) * 16} ${200 + dx} ${top - 14})`} />
          ))}
        </g>
      );
    if (c.crest === "curly")
      return (
        <g fill={c.accentColor}>
          {[-40, -16, 10, 34].map((dx, i) => (
            <circle key={i} cx={200 + dx} cy={top + 2 - (i % 2) * 10} r="19" />
          ))}
        </g>
      );
    if (c.crest === "horns")
      return (
        <g fill="none" stroke={c.detailColor} strokeWidth="13" strokeLinecap="round">
          <path d={`M${200 - headR * 0.62} ${top + 26} Q${200 - headR * 1.05} ${top - 6} ${200 - headR * 0.92} ${top - 44}`} />
          <path d={`M${200 + headR * 0.62} ${top + 26} Q${200 + headR * 1.05} ${top - 6} ${200 + headR * 0.92} ${top - 44}`} />
        </g>
      );
    // tuft: thick flame locks swept to one side
    return (
      <g stroke={accentDark} strokeWidth="3">
        {[
          { x: 164, y: top - 22, rx: 19, ry: 52, a: -52, fill: darken(c.accentColor, 0.08) },
          { x: 184, y: top - 34, rx: 21, ry: 60, a: -38, fill: `url(#accent-${uid})` },
          { x: 206, y: top - 38, rx: 22, ry: 62, a: -24, fill: lighten(c.accentColor, 0.16) },
          { x: 228, y: top - 30, rx: 20, ry: 54, a: -12, fill: `url(#accent-${uid})` },
          { x: 246, y: top - 16, rx: 17, ry: 44, a: -2, fill: darken(c.accentColor, 0.05) },
          { x: 214, y: top - 18, rx: 16, ry: 42, a: -34, fill: `url(#detail-${uid})` },
        ].map((lock, i) => (
          <ellipse key={i} cx={lock.x} cy={lock.y} rx={lock.rx} ry={lock.ry} transform={`rotate(${lock.a} ${lock.x} ${lock.y})`} fill={lock.fill} />
        ))}
      </g>
    );
  };

  const eye = (side: -1 | 1) => {
    const x = 200 + side * eyeDX;
    const style = c.eyes === "wink" && side === 1 ? "happy" : c.eyes;
    if (style === "happy" || style === "sleepy") {
      const d = style === "happy" ? `M${x - 13 * es} ${eyeY + 4} Q${x} ${eyeY - 14 * es} ${x + 13 * es} ${eyeY + 4}` : `M${x - 13 * es} ${eyeY - 4} Q${x} ${eyeY + 10 * es} ${x + 13 * es} ${eyeY - 4}`;
      return <path d={d} fill="none" stroke={isRobot ? c.eyeColor : "#2b1a10"} strokeWidth={5.5 * es} strokeLinecap="round" />;
    }
    if (style === "dot")
      return (
        <g>
          <circle cx={x} cy={eyeY} r={5.5 * es} fill={isRobot ? c.eyeColor : "#24150d"} />
          <circle cx={x - 1.6} cy={eyeY - 2} r={1.4 * es} fill="#ffffff" />
        </g>
      );
    if (style === "star")
      return (
        <path
          transform={`translate(${x} ${eyeY}) scale(${es})`}
          d="M0 -15 L4 -5 L15 -4 L6 3 L9 14 L0 7 L-9 14 L-6 3 L-15 -4 L-4 -5 Z"
          fill={c.eyeColor === "#2b1a10" ? "#c98a3a" : c.eyeColor}
        />
      );
    if (style === "heart")
      return (
        <path
          transform={`translate(${x} ${eyeY}) scale(${es})`}
          d="M0 12 C -16 0 -13 -14 -5 -14 C -1 -14 0 -10 0 -8 C 0 -10 1 -14 5 -14 C 13 -14 16 0 0 12 Z"
          fill={c.eyeColor === "#2b1a10" ? "#a8503a" : c.eyeColor}
        />
      );
    if (isRobot)
      return (
        <g>
          <circle cx={x} cy={eyeY} r={13 * es} fill={c.eyeColor} opacity="0.28" />
          <circle cx={x} cy={eyeY} r={8 * es} fill={c.eyeColor} />
          <circle cx={x + 3} cy={eyeY - 3} r={2.6 * es} fill="#ffffff" />
        </g>
      );
    return (
      <g>
        <ellipse cx={x} cy={eyeY} rx={8.5 * es} ry={9.5 * es} fill="#24150d" />
        <circle cx={x - 2.6} cy={eyeY - 3.4} r={2.1 * es} fill="#ffffff" />
      </g>
    );
  };

  const brows = () => {
    if (c.brows === "none" || isRobot) return null;
    const y = eyeY - 26 * es;
    const w = c.brows === "bold" ? 8 : 5;
    const lift = c.brows === "raised" ? -7 : 0;
    return (
      <g stroke={darken(c.bodyColor, 0.45)} strokeWidth={w} strokeLinecap="round" fill="none">
        {[-1, 1].map((s) => {
          const x = 200 + s * eyeDX;
          const inner = c.brows === "worried" ? -8 : 3;
          return <path key={s} d={`M${x - s * 14} ${y + lift + inner} Q${x} ${y - 6 + lift} ${x + s * 14} ${y + lift + 3}`} />;
        })}
      </g>
    );
  };

  const mouth = () => {
    const y = headCy + (isBird ? 58 : 50) * hs;
    const col = isRobot ? c.eyeColor : "#5d3423";
    switch (c.mouth) {
      case "grin":
        return (
          <g>
            <path d={`M176 ${y - 8} Q200 ${y + 26} 224 ${y - 8} Q200 ${y + 2} 176 ${y - 8} Z`} fill="#6b3226" />
            <path d={`M182 ${y - 6} Q200 ${y + 2} 218 ${y - 6} L214 ${y + 3} Q200 ${y + 8} 186 ${y + 3} Z`} fill="#ffffff" />
          </g>
        );
      case "open":
        return <ellipse cx="200" cy={y} rx="12" ry="15" fill="#6b3226" />;
      case "flat":
        return <line x1="184" y1={y} x2="216" y2={y} stroke={col} strokeWidth="5" strokeLinecap="round" />;
      case "smirk":
        return <path d={`M182 ${y - 2} Q206 ${y + 10} 220 ${y - 8}`} fill="none" stroke={col} strokeWidth="5" strokeLinecap="round" />;
      case "cat":
        return (
          <path d={`M200 ${y - 8} Q192 ${y + 4} 180 ${y - 4} M200 ${y - 8} Q208 ${y + 4} 220 ${y - 4}`} fill="none" stroke={col} strokeWidth="5" strokeLinecap="round" />
        );
      default:
        return <path d={`M178 ${y - 8} Q200 ${y + 14} 222 ${y - 8}`} fill="none" stroke={col} strokeWidth="5.5" strokeLinecap="round" />;
    }
  };

  const face = () => (
    <g>
      {c.character === "owl" && (
        <g fill={c.bellyColor} opacity="0.92">
          <circle cx={200 - eyeDX} cy={eyeY} r={33 * hs} />
          <circle cx={200 + eyeDX} cy={eyeY} r={33 * hs} />
        </g>
      )}
      {(c.character === "fox" || c.character === "bear") && (
        <ellipse cx="200" cy={headCy + 40 * hs} rx={44 * hs} ry={30 * hs} fill={c.bellyColor} />
      )}
      {c.character === "cat" && (
        <g fill={c.bellyColor} opacity="0.9">
          <ellipse cx={200 - 20 * hs} cy={headCy + 42 * hs} rx={24 * hs} ry={17 * hs} />
          <ellipse cx={200 + 20 * hs} cy={headCy + 42 * hs} rx={24 * hs} ry={17 * hs} />
        </g>
      )}
      {brows()}
      {eye(-1)}
      {eye(1)}
      {c.character === "phoenix" && (
        <g>
          <ellipse cx="200" cy={headCy + 30} rx="27" ry="17" fill={`url(#detail-${uid})`} />
          <ellipse cx="200" cy={headCy + 42} rx="18" ry="12" fill={darken(c.detailColor, 0.08)} />
          <path d={`M180 ${headCy + 38} Q200 ${headCy + 48} 220 ${headCy + 38}`} fill="none" stroke={darken(c.detailColor, 0.34)} strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="191" cy={headCy + 24} r="2" fill={darken(c.detailColor, 0.42)} />
          <circle cx="209" cy={headCy + 24} r="2" fill={darken(c.detailColor, 0.42)} />
        </g>
      )}
      {c.character === "owl" && (
        <polygon points={`200,${headCy + 20} 216,${headCy + 34} 200,${headCy + 52} 184,${headCy + 34}`} fill={c.detailColor} />
      )}
      {(c.character === "fox" || c.character === "bear") && (
        <ellipse cx="200" cy={headCy + 28 * hs} rx={13 * hs} ry={9 * hs} fill={c.detailColor} />
      )}
      {c.character === "cat" && (
        <polygon points={`200,${headCy + 36} 210,${headCy + 28} 190,${headCy + 28}`} fill={c.detailColor} />
      )}
      {(!isBird || c.mouth === "grin" || c.mouth === "open") && mouth()}
      {c.blush && (
        <g fill="#c97b5a" opacity="0.55">
          <ellipse cx={200 - headR * 0.58} cy={headCy + 34} rx="15" ry="9" />
          <ellipse cx={200 + headR * 0.58} cy={headCy + 34} rx="15" ry="9" />
        </g>
      )}
      {c.freckles && (
        <g fill={darken(c.bodyColor, 0.4)} opacity="0.7">
          {[-46, -34, -24, 24, 34, 46].map((dx, i) => (
            <circle key={i} cx={200 + dx * hs} cy={headCy + 30 + (i % 2) * 7} r="2.6" />
          ))}
        </g>
      )}
      {c.whiskers && (c.character === "cat" || c.character === "fox") && (
        <g stroke={darken(c.bellyColor, 0.35)} strokeWidth="3" strokeLinecap="round" opacity="0.85">
          {[-1, 1].map((s) => (
            <g key={s}>
              <line x1={200 + s * 34} y1={headCy + 38} x2={200 + s * 86} y2={headCy + 30} />
              <line x1={200 + s * 34} y1={headCy + 46} x2={200 + s * 84} y2={headCy + 52} />
            </g>
          ))}
        </g>
      )}
    </g>
  );

  const patternOverlay = () => {
    if (c.pattern === "none") return null;
    if (c.pattern === "spots")
      return (
        <g fill={c.accentColor} opacity="0.5">
          {[[150, 258, 14], [248, 246, 11], [132, 318, 10], [262, 322, 15], [200, 352, 9]].map(([x = 0, y = 0, r = 0], i) => (
            <circle key={i} cx={x} cy={y} r={r} />
          ))}
        </g>
      );
    if (c.pattern === "stripes")
      return (
        <g stroke={c.accentColor} strokeWidth="10" opacity="0.45">
          {[248, 282, 316, 350].map((y) => (
            <line key={y} x1="104" y1={y} x2="296" y2={y - 14} />
          ))}
        </g>
      );
    if (c.pattern === "stars")
      return (
        <g fill={c.bellyColor} opacity="0.8">
          {[[152, 272], [246, 262], [176, 330], [238, 338], [200, 296]].map(([x = 0, y = 0], i) => (
            <path key={i} transform={`translate(${x} ${y})`} d="M0 -12 L3 -4 L12 -3 L5 3 L7 11 L0 6 L-7 11 L-5 3 L-12 -3 L-3 -4 Z" />
          ))}
        </g>
      );
    // feathers: filled overlapping scallops with incised edges
    return (
      <g stroke={darken(c.bellyColor, 0.3)} strokeWidth="2.5">
        {[252, 282, 312, 340].map((y, row) =>
          [-58, -30, 0, 30, 58].map((dx, i) => (
            <path
              key={`${y}-${dx}`}
              d={`M${200 + dx - 19} ${y} Q${200 + dx} ${y - 10} ${200 + dx + 19} ${y} Q${200 + dx + 14} ${y + 26} ${200 + dx} ${y + 30} Q${200 + dx - 14} ${y + 26} ${200 + dx - 19} ${y} Z`}
              fill={(i + row) % 2 ? `url(#belly-${uid})` : darken(c.bellyColor, 0.07)}
            />
          )),
        )}
      </g>
    );
  };

  const outfit = () => {
    const col = c.outfitColor;
    const dark = darken(col);
    switch (c.outfit) {
      case "hoodie":
        return (
          <g>
            <path d="M104 396 L104 300 Q104 238 200 232 Q296 238 296 300 L296 396 Z" fill={col} />
            <path d="M168 238 Q200 268 232 238 L224 222 Q200 240 176 222 Z" fill={dark} />
            <line x1="188" y1="252" x2="184" y2="282" stroke={c.bellyColor} strokeWidth="5" strokeLinecap="round" />
            <line x1="212" y1="252" x2="216" y2="282" stroke={c.bellyColor} strokeWidth="5" strokeLinecap="round" />
            <path d="M158 344 L242 344 L230 384 L170 384 Z" fill={dark} opacity="0.8" />
          </g>
        );
      case "tee":
        return (
          <g>
            <path d="M104 396 L104 292 Q104 240 162 232 Q200 262 238 232 Q296 240 296 292 L296 396 Z" fill={col} />
            <rect x="104" y="316" width="192" height="16" fill={c.bellyColor} opacity="0.85" />
          </g>
        );
      case "jacket":
        return (
          <g>
            <path d="M104 396 L104 292 Q104 236 176 230 L196 396 Z" fill={col} />
            <path d="M296 396 L296 292 Q296 236 224 230 L204 396 Z" fill={col} />
            <polygon points="176,230 200,272 186,300 158,244" fill={dark} />
            <polygon points="224,230 200,272 214,300 242,244" fill={dark} />
            <line x1="200" y1="276" x2="200" y2="396" stroke={dark} strokeWidth="5" />
          </g>
        );
      case "vest":
        return (
          <g>
            <path d="M104 396 L104 300 Q104 244 168 234 L188 396 Z" fill={col} />
            <path d="M296 396 L296 300 Q296 244 232 234 L212 396 Z" fill={col} />
            {[292, 326, 360].map((y) => (
              <circle key={y} cx="196" cy={y} r="5" fill={c.detailColor} />
            ))}
          </g>
        );
      default:
        return null;
    }
  };

  const neckwear = () => {
    if (c.outfit === "scarf")
      return (
        <g>
          <rect x="238" y="238" width="34" height="92" rx="14" fill={darken(c.outfitColor, 0.12)} transform="rotate(8 255 284)" />
          <rect x="128" y="212" width="144" height="40" rx="20" fill={c.outfitColor} />
          <rect x="150" y="212" width="12" height="40" fill={c.bellyColor} opacity="0.7" />
          <rect x="238" y="212" width="12" height="40" fill={c.bellyColor} opacity="0.7" />
        </g>
      );
    if (c.outfit === "bowtie")
      return (
        <g fill={c.outfitColor}>
          <polygon points="200,232 152,212 152,254" />
          <polygon points="200,232 248,212 248,254" />
          <circle cx="200" cy="233" r="13" fill={darken(c.outfitColor)} />
        </g>
      );
    if (c.necklace)
      return (
        <g>
          <path d="M152 222 Q200 272 248 222" fill="none" stroke={c.detailColor} strokeWidth="5" />
          <circle cx="200" cy="258" r="11" fill={c.accentColor} stroke={c.detailColor} strokeWidth="4" />
        </g>
      );
    return null;
  };

  const headwear = () => {
    const top = headCy - headR;
    const col = c.headwearColor;
    switch (c.headwear) {
      case "cap":
        return (
          <g>
            <path d={`M${200 - headR * 0.92} ${top + 34} A${headR * 0.95} ${headR * 0.95} 0 0 1 ${200 + headR * 0.92} ${top + 34} Z`} fill={col} />
            <ellipse cx="200" cy={top + 38} rx={headR * 1.08} ry="13" fill={darken(col)} />
            <circle cx="200" cy={top - headR * 0.55} r="9" fill={darken(col)} />
          </g>
        );
      case "beanie":
        return (
          <g>
            <path d={`M${200 - headR * 0.95} ${top + 30} A${headR} ${headR} 0 0 1 ${200 + headR * 0.95} ${top + 30} Z`} fill={col} />
            <rect x={200 - headR * 0.98} y={top + 18} width={headR * 1.96} height="30" rx="14" fill={darken(col)} />
            <circle cx="200" cy={top - headR * 0.62} r="17" fill={c.bellyColor} />
          </g>
        );
      case "crown":
        return (
          <g>
            <polygon
              points={`${200 - 52},${top + 16} ${200 - 52},${top - 34} ${200 - 24},${top - 8} 200,${top - 46} ${200 + 24},${top - 8} ${200 + 52},${top - 34} ${200 + 52},${top + 16}`}
              fill={col}
            />
            <circle cx="200" cy={top + 2} r="8" fill={c.accentColor} />
            <circle cx={200 - 32} cy={top + 2} r="6" fill={c.bellyColor} />
            <circle cx={200 + 32} cy={top + 2} r="6" fill={c.bellyColor} />
          </g>
        );
      case "bow":
        return (
          <g transform={`translate(${200 + headR * 0.62} ${top + 6}) rotate(18)`} fill={col}>
            <ellipse cx="-30" cy="0" rx="32" ry="20" transform="rotate(-24)" />
            <ellipse cx="30" cy="0" rx="32" ry="20" transform="rotate(24)" />
            <circle cx="0" cy="0" r="13" fill={darken(col)} />
          </g>
        );
      case "flower":
        return (
          <g transform={`translate(${200 + headR * 0.68} ${top + 16})`}>
            {[0, 72, 144, 216, 288].map((a) => (
              <circle key={a} cx={20 * Math.cos((a * Math.PI) / 180)} cy={20 * Math.sin((a * Math.PI) / 180)} r="15" fill={col} />
            ))}
            <circle cx="0" cy="0" r="12" fill={c.detailColor} />
          </g>
        );
      default:
        return null;
    }
  };

  const eyewear = () => {
    const col = c.eyewearColor;
    if (c.eyewear === "glasses")
      return (
        <g fill="#ffffff" fillOpacity="0.1" stroke={col} strokeWidth="6">
          <circle cx={200 - eyeDX} cy={eyeY} r={24 * es} />
          <circle cx={200 + eyeDX} cy={eyeY} r={24 * es} />
          <path d={`M${200 - eyeDX + 24 * es} ${eyeY - 4} Q200 ${eyeY - 14} ${200 + eyeDX - 24 * es} ${eyeY - 4}`} fill="none" />
          <line x1={200 - eyeDX - 24 * es} y1={eyeY - 6} x2={200 - headR - 2} y2={eyeY - 14} />
          <line x1={200 + eyeDX + 24 * es} y1={eyeY - 6} x2={200 + headR + 2} y2={eyeY - 14} />
        </g>
      );
    if (c.eyewear === "sunglasses")
      return (
        <g>
          <path
            d={`M${200 - eyeDX - 30 * es} ${eyeY - 16 * es} L${200 + eyeDX + 30 * es} ${eyeY - 16 * es} L${200 + eyeDX + 24 * es} ${eyeY + 18 * es} Q${200 + eyeDX} ${eyeY + 30 * es} ${200 + eyeDX - 22 * es} ${eyeY + 16 * es} L${200 + 8} ${eyeY - 6} L${200 - 8} ${eyeY - 6} L${200 - eyeDX + 22 * es} ${eyeY + 16 * es} Q${200 - eyeDX} ${eyeY + 30 * es} ${200 - eyeDX - 24 * es} ${eyeY + 18 * es} Z`}
            fill={col}
          />
          <path d={`M${200 - eyeDX - 16} ${eyeY + 12} L${200 - eyeDX + 4} ${eyeY - 12} M${200 + eyeDX - 8} ${eyeY + 12} L${200 + eyeDX + 12} ${eyeY - 12}`} stroke="#ffffff" strokeWidth="6" opacity="0.35" strokeLinecap="round" />
        </g>
      );
    if (c.eyewear === "monocle")
      return (
        <g fill="#ffffff" fillOpacity="0.1" stroke={col} strokeWidth="5">
          <circle cx={200 + eyeDX} cy={eyeY} r={25 * es} />
          <path d={`M${200 + eyeDX + 18} ${eyeY + 20} Q${200 + headR * 0.9} ${eyeY + 84} ${200 + 40} ${eyeY + 118}`} fill="none" strokeDasharray="2 7" strokeLinecap="round" />
        </g>
      );
    return null;
  };

  const headphones = () => {
    if (!c.headphones) return null;
    const col = c.headphoneColor;
    const x = headR + 4;
    return (
      <g>
        <path
          d={`M${200 - x} ${headCy + 6} A${x + 10} ${headR + 30} 0 0 1 ${200 + x} ${headCy + 6}`}
          fill="none"
          stroke={col}
          strokeWidth="24"
          strokeLinecap="round"
        />
        {[-1, 1].map((s) => (
          <g key={s}>
            <rect x={200 + s * x - 22} y={headCy - 38} width="44" height="88" rx="22" fill={col} />
            <rect x={200 + s * x - 22 + (s < 0 ? 27 : 3)} y={headCy - 24} width="12" height="60" rx="6" fill={darken(col, 0.22)} />
            <ellipse cx={200 + s * x} cy={headCy + 6} rx="11" ry="17" fill="none" stroke={lighten(col, 0.3)} strokeWidth="4" />
            <circle cx={200 + s * x} cy={headCy + 6} r="6" fill={lighten(col, 0.35)} />
          </g>
        ))}
      </g>
    );
  };

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 400 400"
      role="img"
      aria-label={label}
      xmlns="http://www.w3.org/2000/svg"
      className="h-full w-full"
    >
      <defs>
        <clipPath id={`frame-${uid}`}>{frameClip}</clipPath>
        <clipPath id={`bodyclip-${uid}`}>
          {isRobot ? <rect x="112" y="216" width="176" height="158" rx="38" /> : <ellipse cx="200" cy="294" rx="92" ry="86" />}
        </clipPath>
        <linearGradient id={`bg-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={lighten(c.bgColor, 0.18)} />
          <stop offset="100%" stopColor={c.bgColor2} />
        </linearGradient>
        <radialGradient id={`body-${uid}`} cx="38%" cy="26%" r="82%">
          <stop offset="0%" stopColor={lighten(c.bodyColor, 0.2)} />
          <stop offset="58%" stopColor={c.bodyColor} />
          <stop offset="100%" stopColor={darken(c.bodyColor, 0.18)} />
        </radialGradient>
        <radialGradient id={`belly-${uid}`} cx="40%" cy="24%" r="82%">
          <stop offset="0%" stopColor={lighten(c.bellyColor, 0.16)} />
          <stop offset="62%" stopColor={c.bellyColor} />
          <stop offset="100%" stopColor={darken(c.bellyColor, 0.14)} />
        </radialGradient>
        <radialGradient id={`accent-${uid}`} cx="38%" cy="24%" r="84%">
          <stop offset="0%" stopColor={lighten(c.accentColor, 0.2)} />
          <stop offset="60%" stopColor={c.accentColor} />
          <stop offset="100%" stopColor={darken(c.accentColor, 0.18)} />
        </radialGradient>
        <radialGradient id={`detail-${uid}`} cx="38%" cy="24%" r="84%">
          <stop offset="0%" stopColor={lighten(c.detailColor, 0.18)} />
          <stop offset="62%" stopColor={c.detailColor} />
          <stop offset="100%" stopColor={darken(c.detailColor, 0.14)} />
        </radialGradient>
      </defs>
      <g clipPath={`url(#frame-${uid})`}>
        <rect x="0" y="0" width="400" height="400" fill={c.bgType === "gradient" ? `url(#bg-${uid})` : c.bgColor} />
        {bgPattern()}
        <ellipse cx="200" cy="204" rx="150" ry="158" fill="#fff4e2" opacity="0.07" />
        <g transform={`translate(0 ${c.offsetY}) translate(200 212) scale(${c.scale / 100}) translate(-200 -212)`}>
          <ellipse cx="200" cy="374" rx="122" ry="25" fill="#8f8f8f" />
          <ellipse cx="200" cy="368" rx="112" ry="20" fill="#a3a3a3" />
          {tail()}
          {limbs()}
          {ears()}
          {c.outfit === "hoodie" && (
            <path d={`M${200 - headR - 16} 252 A${headR + 22} ${headR + 22} 0 0 1 ${200 + headR + 16} 252 L${200 + headR - 6} 252 A${headR} ${headR} 0 0 0 ${200 - headR + 6} 252 Z`} fill={darken(c.outfitColor)} />
          )}
          {isRobot ? (
            <g>
              <rect x="108" y="212" width="184" height="164" rx="46" fill={`url(#body-${uid})`} />
              <rect x="146" y="252" width="108" height="82" rx="20" fill={`url(#belly-${uid})`} />
              <circle cx="172" cy="278" r="9" fill={c.accentColor} />
              <circle cx="200" cy="278" r="9" fill={c.detailColor} />
              <circle cx="228" cy="278" r="9" fill={c.accentColor} />
              <rect x="166" y="302" width="68" height="12" rx="6" fill={lighten(c.bellyColor, 0.3)} />
            </g>
          ) : (
            <g>
              <ellipse cx="200" cy="292" rx="99" ry="90" fill={`url(#body-${uid})`} />
              <ellipse cx="200" cy="222" rx="66" ry="42" fill={`url(#body-${uid})`} />
              <ellipse cx="200" cy="312" rx="56" ry="62" fill={`url(#belly-${uid})`} />
              {isBird && (c.outfit === "none" || c.outfit === "scarf" || c.outfit === "bowtie") && (
                <g stroke={darken(c.bodyColor, 0.3)} strokeWidth="2.5">
                  {[218, 244].map((y, row) =>
                    [-52, -26, 0, 26, 52].map((dx, i) => (
                      <path
                        key={`${y}-${dx}`}
                        d={`M${200 + dx - 18} ${y} Q${200 + dx} ${y - 9} ${200 + dx + 18} ${y} Q${200 + dx + 13} ${y + 24} ${200 + dx} ${y + 28} Q${200 + dx - 13} ${y + 24} ${200 + dx - 18} ${y} Z`}
                        fill={(i + row) % 2 ? lighten(c.bodyColor, 0.13) : `url(#accent-${uid})`}
                      />
                    )),
                  )}
                </g>
              )}
            </g>
          )}
          <g clipPath={`url(#bodyclip-${uid})`}>
            {patternOverlay()}
            {outfit()}
          </g>
          {isRobot ? (
            <g fill={bodyDark}>
              <rect x="140" y="372" width="46" height="18" rx="8" />
              <rect x="214" y="372" width="46" height="18" rx="8" />
            </g>
          ) : (
            <g fill={c.detailColor}>
              <ellipse cx="162" cy="376" rx="29" ry="13" />
              <ellipse cx="238" cy="376" rx="29" ry="13" />
            </g>
          )}
          {isRobot ? (
            <g>
              <rect x={200 - headR - 8} y={headCy - headR} width={(headR + 8) * 2} height={headR * 2} rx="44" fill={`url(#body-${uid})`} />
              <rect x={200 - headR + 14} y={headCy - headR + 18} width={(headR - 14) * 2} height={headR * 2 - 36} rx="32" fill="#20242a" />
            </g>
          ) : (
            <g>
              <ellipse cx="200" cy={headCy} rx={headR * 1.05} ry={headR * 0.96} fill={`url(#body-${uid})`} />
              <ellipse cx={200 - headR * 0.56} cy={headCy + headR * 0.42} rx={headR * 0.38} ry={headR * 0.3} fill={lighten(c.bodyColor, 0.12)} opacity="0.72" />
              <ellipse cx={200 + headR * 0.56} cy={headCy + headR * 0.42} rx={headR * 0.38} ry={headR * 0.3} fill={lighten(c.bodyColor, 0.12)} opacity="0.72" />
              <ellipse cx="200" cy={headCy + headR * 0.72} rx={headR * 0.5} ry={headR * 0.3} fill={lighten(c.bodyColor, 0.1)} opacity="0.66" />
            </g>
          )}
          {c.character === "phoenix" && (
            <g fill={lighten(c.bodyColor, 0.16)} opacity="0.8">
              <ellipse cx="200" cy={headCy + headR * 0.72} rx={headR * 0.42} ry={headR * 0.3} />
            </g>
          )}
          {face()}
          {crest()}
          {neckwear()}
          {headwear()}
          {eyewear()}
          {headphones()}
        </g>
        {c.showName && c.displayName.trim() && (
          <g>
            <rect x="104" y="346" width="192" height="38" rx="19" fill="#000000" opacity="0.55" />
            <text x="200" y="372" textAnchor="middle" fontSize="20" fontWeight="700" fill="#ffffff" fontFamily="system-ui, sans-serif">
              {c.displayName}
            </text>
          </g>
        )}
      </g>
    </svg>
  );
}

/* ---------------- Controls ---------------- */

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="py-4">
      <h3 className="mb-3 text-base font-bold text-[var(--text)]">{title}</h3>
      {children}
    </section>
  );
}

function OptionGrid<T extends string>({
  label,
  value,
  options,
  onChange,
  columns = 3,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  columns?: number;
}) {
  return (
    <div className="mb-4">
      <p className="mb-2 text-sm font-semibold text-[var(--dim)]">{label}</p>
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0,1fr))` }} role="group" aria-label={label}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
            className={`rounded-xl border px-2 py-2.5 text-sm font-semibold transition-colors ${
              value === o.value
                ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="mb-4">
      <div className="mb-2 flex items-center justify-between gap-3">
        <label className="text-sm font-semibold text-[var(--dim)]" htmlFor={`color-${label}`}>
          {label}
        </label>
        <span className="flex items-center gap-2">
          <span className="text-xs font-mono uppercase text-[var(--dim)]">{value}</span>
          <input
            id={`color-${label}`}
            aria-label={`${label} custom color`}
            type="color"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="h-9 w-12"
          />
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={`${label} swatches`}>
        {SWATCHES.map((hex) => (
          <button
            key={hex}
            type="button"
            aria-label={`${label} ${hex}`}
            aria-pressed={value.toLowerCase() === hex}
            onClick={() => onChange(hex)}
            className={`h-9 w-9 rounded-full border-2 ${value.toLowerCase() === hex ? "border-[var(--accent)] scale-110" : "border-[var(--border)]"}`}
            style={{ backgroundColor: hex }}
          />
        ))}
      </div>
    </div>
  );
}

function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={value}
      aria-label={label}
      onClick={() => onChange(!value)}
      className="mb-2 flex w-full items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-left"
    >
      <span className="text-sm font-semibold text-[var(--text)]">{label}</span>
      <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${value ? "bg-[var(--accent)]" : "bg-[var(--surface2)]"}`}>
        <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${value ? "left-6" : "left-1"}`} />
      </span>
    </button>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  unit = "%",
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  unit?: string;
  onChange: (v: number) => void;
}) {
  return (
    <div className="mb-3">
      <div className="mb-1 flex items-center justify-between">
        <label className="text-sm font-semibold text-[var(--dim)]" htmlFor={`slider-${label}`}>
          {label}
        </label>
        <span className="text-sm font-bold text-[var(--text)]">
          {value}
          {unit}
        </span>
      </div>
      <input
        id={`slider-${label}`}
        aria-label={label}
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full py-2"
      />
    </div>
  );
}

/* ---------------- App ---------------- */

const TABS = ["Character", "Face", "Style", "Scene", "Saved"] as const;
type Tab = (typeof TABS)[number];

const RANDOM_PALETTES: Partial<AvatarConfig>[] = [
  { bodyColor: "#d97832", bellyColor: "#e79a4e", accentColor: "#b65320", detailColor: "#dd843c", bgColor: "#0d0d0f", bgColor2: "#3a2c20" },
  { bodyColor: "#5f7350", bellyColor: "#d9c39a", accentColor: "#39492f", detailColor: "#c98a3a", bgColor: "#22301f", bgColor2: "#8ba374" },
  { bodyColor: "#46586e", bellyColor: "#cfd6dd", accentColor: "#2e4057", detailColor: "#c98a3a", bgColor: "#1d2a3d", bgColor2: "#d9c39a" },
  { bodyColor: "#7a5a3e", bellyColor: "#efe0c8", accentColor: "#543d29", detailColor: "#33241a", bgColor: "#2c2118", bgColor2: "#a89f93" },
  { bodyColor: "#6e6a63", bellyColor: "#efe0c8", accentColor: "#45413c", detailColor: "#8a5a44", bgColor: "#24211e", bgColor2: "#5f7350" },
  { bodyColor: "#8a5a44", bellyColor: "#f2d5ae", accentColor: "#5d3a22", detailColor: "#33241a", bgColor: "#33241a", bgColor2: "#c98a3a" },
];

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)] ?? arr[0] as T;
}

export function App() {
  const queryClient = useQueryClient();
  const [config, setConfig] = useState<AvatarConfig>(DEFAULT_CONFIG);
  const [past, setPast] = useState<AvatarConfig[]>([]);
  const [future, setFuture] = useState<AvatarConfig[]>([]);
  const [tab, setTab] = useState<Tab>("Character");
  const [saveName, setSaveName] = useState("Phoenix — Call");
  const [loadedId, setLoadedId] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [codeText, setCodeText] = useState("");
  const svgRef = useRef<SVGSVGElement | null>(null);
  const avatar3dRef = useRef<Avatar3DHandle | null>(null);
  const lastRecordRef = useRef(0);

  const saved = useQuery({ queryKey: ["saved-avatars"], queryFn: () => api.listSaved({}) });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["saved-avatars"] });

  const saveMutation = useMutation({
    mutationFn: (args: { id: number | null; name: string; config: AvatarConfig }) => api.saveAvatar(args),
    onSuccess: ({ avatar }) => {
      setLoadedId(avatar.id);
      setSaveName(avatar.name);
      setError("");
      setNotice(`Saved “${avatar.name}”.`);
      invalidate();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not save this look."),
  });
  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.deleteAvatar({ id }),
    onSuccess: (_data, id) => {
      if (loadedId === id) setLoadedId(null);
      setConfirmDeleteId(null);
      setNotice("Deleted that saved look.");
      invalidate();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not delete that look."),
  });

  const museStatus = useQuery({
    queryKey: ["muse-avatar-status"],
    queryFn: () => api.getMuseAvatarStatus({}),
    refetchInterval: (query) => (query.state.data?.status === "pending" ? 4000 : false),
  });
  const applyToMuseMutation = useMutation({
    mutationFn: (args: { config: AvatarConfig; imagePngBase64: string }) => api.applyToMuse(args),
    onSuccess: () => {
      setError("");
      setNotice("Sent to Muse — it's updating its avatar to this look now.");
      queryClient.invalidateQueries({ queryKey: ["muse-avatar-status"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not send this look to Muse."),
  });
  const useForMuse = () => {
    const dataUrl = avatar3dRef.current?.snapshotFront();
    if (!dataUrl) {
      setError("The 3D preview isn't ready yet — give it a second and try again.");
      return;
    }
    applyToMuseMutation.mutate({
      config,
      imagePngBase64: dataUrl.replace(/^data:image\/png;base64,/, ""),
    });
  };
  const musePending = applyToMuseMutation.isPending || museStatus.data?.status === "pending";

  const apply = (next: AvatarConfig) => {
    setPast((p) => [...p.slice(-59), config]);
    setFuture([]);
    setConfig(next);
  };
  const update = (patch: Partial<AvatarConfig>) => apply({ ...config, ...patch });
  // Sliders and color pickers fire continuously; record one undo step per burst.
  const updateContinuous = (patch: Partial<AvatarConfig>) => {
    const now = Date.now();
    if (now - lastRecordRef.current > 900) {
      setPast((p) => [...p.slice(-59), config]);
      setFuture([]);
      lastRecordRef.current = now;
    }
    setConfig({ ...config, ...patch });
  };
  const undo = () => {
    const prev = past[past.length - 1];
    if (!prev) return;
    setPast(past.slice(0, -1));
    setFuture([config, ...future]);
    setConfig(prev);
  };
  const redo = () => {
    const next = future[0];
    if (!next) return;
    setFuture(future.slice(1));
    setPast([...past, config]);
    setConfig(next);
  };

  const setCharacter = (character: AvatarConfig["character"]) => {
    const defaults: Record<AvatarConfig["character"], Partial<AvatarConfig>> = {
      phoenix: { tail: "fanned", wings: "down", whiskers: false },
      owl: { tail: "short", wings: "down", whiskers: false },
      fox: { tail: "long", wings: "down", whiskers: true },
      cat: { tail: "curled", wings: "down", whiskers: true },
      robot: { tail: "none", wings: "down", whiskers: false },
      bear: { tail: "short", wings: "down", whiskers: false },
    };
    update({ character, ...defaults[character] });
  };

  const randomize = () => {
    const character = pick(["phoenix", "owl", "fox", "cat", "robot", "bear"] as const);
    apply({
      ...config,
      ...pick(RANDOM_PALETTES),
      character,
      crest: pick(["tuft", "mohawk", "spiky", "curly", "horns", "none"] as const),
      wings: pick(["spread", "down", "wave"] as const),
      tail: character === "phoenix" ? "fanned" : character === "fox" ? "long" : character === "cat" ? "curled" : character === "robot" ? "none" : "short",
      pattern: pick(["none", "feathers", "spots", "stripes", "stars"] as const),
      eyes: pick(["round", "happy", "wink", "star", "heart", "dot"] as const),
      mouth: pick(["smile", "grin", "smirk", "cat"] as const),
      outfit: pick(["none", "hoodie", "tee", "jacket", "vest", "scarf", "bowtie"] as const),
      outfitColor: pick(["#2e4057", "#5f7350", "#6e3b2a", "#45413c", "#7a4a2b"]),
      headwear: pick(["none", "none", "cap", "beanie", "bow", "flower"] as const),
      eyewear: pick(["none", "none", "glasses", "sunglasses"] as const),
      headphones: Math.random() < 0.35,
      headphoneColor: pick(["#1c1c1e", "#24211e", "#45413c", "#2e4057"]),
      bgType: pick(["solid", "gradient", "dots", "stars", "rings", "rays", "hills"] as const),
      blush: Math.random() < 0.3,
    });
    setNotice("Random look rolled. Undo brings the last one back.");
  };

  const fileBase = () =>
    (saveName.trim() || "avatar").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "avatar";

  const downloadSVG = () => {
    const node = svgRef.current;
    if (!node) return;
    const blob = new Blob([new XMLSerializer().serializeToString(node)], { type: "image/svg+xml" });
    triggerDownload(URL.createObjectURL(blob), `${fileBase()}.svg`);
    setNotice("SVG downloaded.");
  };
  const downloadPNG = () => {
    const dataUrl = avatar3dRef.current?.snapshotCurrent();
    if (!dataUrl) {
      setError("The 3D preview isn't ready yet — give it a second and try again.");
      return;
    }
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `${fileBase()}-3d.png`;
    a.click();
    setError("");
    setNotice("3D PNG downloaded (1024 × 1024), from the angle you're viewing.");
  };
  const triggerDownload = (url: string, name: string) => {
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const save = (asNew: boolean) => {
    const name = saveName.trim();
    if (!name) {
      setError("Give this look a name first, then save.");
      return;
    }
    saveMutation.mutate({ id: asNew ? null : loadedId, name, config });
  };

  const loadSaved = (avatar: SavedAvatar) => {
    apply(avatar.config);
    setLoadedId(avatar.id);
    setSaveName(avatar.name);
    setNotice(`Loaded “${avatar.name}”.`);
    setError("");
  };

  const copyCode = async () => {
    const code = btoa(unescape(encodeURIComponent(JSON.stringify(config))));
    setCodeText(code);
    try {
      await navigator.clipboard.writeText(code);
      setNotice("Look code copied — paste it anywhere to recreate this design.");
    } catch {
      setNotice("Look code is in the box below — copy it from there.");
    }
  };
  const loadCode = () => {
    try {
      const parsed = JSON.parse(decodeURIComponent(escape(atob(codeText.trim())))) as Record<string, unknown>;
      const merged = { ...DEFAULT_CONFIG };
      for (const key of Object.keys(DEFAULT_CONFIG) as (keyof AvatarConfig)[]) {
        if (key in parsed) {
          (merged as Record<string, unknown>)[key] = parsed[key];
        }
      }
      apply(merged);
      setLoadedId(null);
      setNotice("Look code loaded.");
      setError("");
    } catch {
      setError("That look code could not be read. Check it and try again.");
    }
  };

  const c = config;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto grid max-w-6xl gap-2 px-4 pb-10 lg:grid-cols-[minmax(360px,470px)_1fr] lg:gap-8">
        {/* Preview column */}
        <section aria-label="Avatar preview" className="sticky top-0 z-20 -mx-4 bg-[var(--bg)] px-4 pb-3 pt-3 lg:mx-0 lg:self-start lg:px-0 lg:pt-6">
          <div className="mx-auto aspect-square max-h-[42vh] w-full max-w-[470px] lg:max-h-none">
            <Avatar3D ref={avatar3dRef} config={c} />
          </div>
          {/* Flat version kept only for the SVG download. */}
          <div aria-hidden="true" className="pointer-events-none absolute h-0 w-0 overflow-hidden">
            <AvatarSVG config={c} svgRef={svgRef} label="" />
          </div>
          <div className="mx-auto mt-3 flex max-w-[470px] items-center gap-2">
            <button type="button" onClick={undo} disabled={past.length === 0} aria-label="Undo" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-bold disabled:opacity-40">
              ↩ Undo
            </button>
            <button type="button" onClick={redo} disabled={future.length === 0} aria-label="Redo" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-bold disabled:opacity-40">
              Redo ↪
            </button>
            <button type="button" onClick={randomize} className="flex-1 rounded-xl bg-[var(--moss)] px-3 py-2 text-sm font-bold text-white">
              Shuffle
            </button>
            <button
              type="button"
              onClick={() => { apply(DEFAULT_CONFIG); setLoadedId(null); setSaveName("Phoenix — Call"); }}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-bold"
            >
              Reset
            </button>
          </div>
          <div className="mx-auto mt-2 flex max-w-[470px] gap-2">
            <input
              aria-label="Name for this look"
              {...FIELDS.saveAvatar.name}
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              placeholder="Name this look"
              className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-semibold"
            />
            <button type="button" onClick={() => save(false)} disabled={saveMutation.isPending} className="rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-bold text-[var(--on-accent)] disabled:opacity-50">
              {loadedId != null ? "Update" : "Save"}
            </button>
          </div>
          <div className="mx-auto mt-2 flex max-w-[470px] gap-2">
            <button type="button" onClick={downloadPNG} className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-bold">
              Download 3D PNG
            </button>
            <button type="button" onClick={downloadSVG} className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-bold">
              Download flat SVG
            </button>
            {loadedId != null && (
              <button type="button" onClick={() => save(true)} disabled={saveMutation.isPending} className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-bold disabled:opacity-50">
                Save as new
              </button>
            )}
          </div>
          <div className="mx-auto mt-2 max-w-[470px]">
            <button
              type="button"
              onClick={useForMuse}
              disabled={musePending}
              className="w-full rounded-xl bg-[var(--accent)] px-4 py-3 text-base font-bold text-[var(--on-accent)] disabled:opacity-60"
            >
              {musePending ? "Muse is updating its avatar…" : "Use this avatar for Muse"}
            </button>
            {museStatus.data?.status === "applied" && (
              <p role="status" className="mt-2 px-1 text-sm font-semibold text-[var(--moss)]">
                Done — Muse's avatar now uses the look you sent.
                {museStatus.data.message ? ` ${museStatus.data.message}` : ""}
              </p>
            )}
            {museStatus.data?.status === "failed" && (
              <p role="alert" className="mt-2 px-1 text-sm font-semibold text-[var(--accent)]">
                Muse couldn't change its avatar{museStatus.data.message ? `: ${museStatus.data.message}` : "."} You can tap the button to try again.
              </p>
            )}
            {museStatus.data?.status === "pending" && (
              <p role="status" className="mt-2 px-1 text-sm font-semibold text-[var(--dim)]">
                Muse got your design and is applying it — this updates here when it's done.
              </p>
            )}
          </div>
          {error && (
            <p role="alert" className="mx-auto mt-2 max-w-[470px] rounded-xl bg-[#6e3b2a] px-3 py-2 text-sm font-semibold text-white">
              {error}
            </p>
          )}
          {notice && !error && (
            <p role="status" className="mx-auto mt-2 max-w-[470px] px-1 text-sm font-semibold text-[var(--dim)]">
              {notice}
            </p>
          )}
        </section>

        {/* Controls column */}
        <section aria-label="Customization controls" className="min-w-0 lg:pt-6">
          <div className="grid grid-cols-5 gap-1.5" role="tablist" aria-label="Customization sections">
            {TABS.map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={`rounded-xl px-1 py-2.5 text-sm font-bold ${
                  tab === t ? "bg-[var(--text)] text-[var(--bg)]" : "bg-[var(--surface)] text-[var(--dim)] border border-[var(--border)]"
                }`}
              >
                {t === "Character" ? "Body" : t}
              </button>
            ))}
          </div>

          {tab === "Character" && (
            <div>
              <Section title="Who is it?">
                <OptionGrid
                  label="Character"
                  value={c.character}
                  onChange={setCharacter}
                  options={[
                    { value: "phoenix", label: "Phoenix" },
                    { value: "owl", label: "Owl" },
                    { value: "fox", label: "Fox" },
                    { value: "cat", label: "Cat" },
                    { value: "robot", label: "Robot" },
                    { value: "bear", label: "Bear" },
                  ]}
                />
                <OptionGrid
                  label={c.character === "robot" ? "Antenna" : "Crest / hair"}
                  value={c.crest}
                  onChange={(v) => update({ crest: v })}
                  options={[
                    { value: "tuft", label: "Tuft" },
                    { value: "mohawk", label: "Mohawk" },
                    { value: "spiky", label: "Spiky" },
                    { value: "curly", label: "Curly" },
                    { value: "horns", label: "Horns" },
                    { value: "none", label: "None" },
                  ]}
                />
                <OptionGrid
                  label={c.character === "phoenix" || c.character === "owl" ? "Wings" : "Arms"}
                  value={c.wings}
                  onChange={(v) => update({ wings: v })}
                  columns={4}
                  options={[
                    { value: "spread", label: "Spread" },
                    { value: "down", label: "Down" },
                    { value: "wave", label: "Wave" },
                    { value: "hidden", label: "Hidden" },
                  ]}
                />
                <OptionGrid
                  label="Tail"
                  value={c.tail}
                  onChange={(v) => update({ tail: v })}
                  columns={5}
                  options={[
                    { value: "fanned", label: "Fanned" },
                    { value: "long", label: "Long" },
                    { value: "curled", label: "Curled" },
                    { value: "short", label: "Short" },
                    { value: "none", label: "None" },
                  ]}
                />
                <OptionGrid
                  label="Body pattern"
                  value={c.pattern}
                  onChange={(v) => update({ pattern: v })}
                  columns={5}
                  options={[
                    { value: "none", label: "None" },
                    { value: "feathers", label: "Feathers" },
                    { value: "spots", label: "Spots" },
                    { value: "stripes", label: "Stripes" },
                    { value: "stars", label: "Stars" },
                  ]}
                />
              </Section>
              <Section title="Colors">
                <ColorField label="Body color" value={c.bodyColor} onChange={(v) => updateContinuous({ bodyColor: v })} />
                <ColorField label="Belly color" value={c.bellyColor} onChange={(v) => updateContinuous({ bellyColor: v })} />
                <ColorField label="Accent color" value={c.accentColor} onChange={(v) => updateContinuous({ accentColor: v })} />
                <ColorField label={c.character === "phoenix" || c.character === "owl" ? "Beak color" : "Nose / detail color"} value={c.detailColor} onChange={(v) => updateContinuous({ detailColor: v })} />
              </Section>
              <Section title="Proportions">
                <Slider label="Overall size" value={c.scale} min={70} max={115} onChange={(v) => updateContinuous({ scale: v })} />
                <Slider label="Head size" value={c.headSize} min={80} max={122} onChange={(v) => updateContinuous({ headSize: v })} />
                <Slider label="Wing / arm spread" value={c.wingSpread} min={0} max={100} onChange={(v) => updateContinuous({ wingSpread: v })} />
                <Slider label="Tail fan" value={c.tailFan} min={0} max={100} onChange={(v) => updateContinuous({ tailFan: v })} />
                <Slider label="Vertical position" value={c.offsetY} min={-30} max={30} unit="px" onChange={(v) => updateContinuous({ offsetY: v })} />
              </Section>
            </div>
          )}

          {tab === "Face" && (
            <div>
              <Section title="Expression">
                <OptionGrid
                  label="Eyes"
                  value={c.eyes}
                  onChange={(v) => update({ eyes: v })}
                  columns={4}
                  options={[
                    { value: "round", label: "Round" },
                    { value: "happy", label: "Happy" },
                    { value: "wink", label: "Wink" },
                    { value: "sleepy", label: "Sleepy" },
                    { value: "star", label: "Star" },
                    { value: "heart", label: "Heart" },
                    { value: "dot", label: "Dot" },
                  ]}
                />
                <OptionGrid
                  label="Mouth"
                  value={c.mouth}
                  onChange={(v) => update({ mouth: v })}
                  columns={3}
                  options={[
                    { value: "smile", label: "Smile" },
                    { value: "grin", label: "Grin" },
                    { value: "open", label: "Open" },
                    { value: "flat", label: "Flat" },
                    { value: "smirk", label: "Smirk" },
                    { value: "cat", label: "Cat mouth" },
                  ]}
                />
                <OptionGrid
                  label="Brows"
                  value={c.brows}
                  onChange={(v) => update({ brows: v })}
                  columns={5}
                  options={[
                    { value: "none", label: "None" },
                    { value: "soft", label: "Soft" },
                    { value: "bold", label: "Bold" },
                    { value: "raised", label: "Raised" },
                    { value: "worried", label: "Worried" },
                  ]}
                />
                <Slider label="Eye size" value={c.eyeSize} min={70} max={140} onChange={(v) => updateContinuous({ eyeSize: v })} />
              </Section>
              <Section title="Details">
                <Toggle label="Blush" value={c.blush} onChange={(v) => update({ blush: v })} />
                <Toggle label="Freckles" value={c.freckles} onChange={(v) => update({ freckles: v })} />
                <Toggle label="Whiskers (cat & fox)" value={c.whiskers} onChange={(v) => update({ whiskers: v })} />
                <div className="mt-4">
                  <ColorField label="Eye color" value={c.eyeColor} onChange={(v) => updateContinuous({ eyeColor: v })} />
                </div>
              </Section>
            </div>
          )}

          {tab === "Style" && (
            <div>
              <Section title="Headphones">
                <Toggle label="Headphones" value={c.headphones} onChange={(v) => update({ headphones: v })} />
                {c.headphones && (
                  <>
                    <div className="mb-3 flex gap-2">
                      <button type="button" onClick={() => update({ headphoneColor: "#1c1c1e" })} className="flex-1 rounded-xl border border-[var(--border)] bg-[#1c1c1e] px-3 py-2.5 text-sm font-bold text-white">
                        Black headphones
                      </button>
                      <button type="button" onClick={() => update({ headphoneColor: "#d97832" })} className="flex-1 rounded-xl border border-[var(--border)] bg-[#d97832] px-3 py-2.5 text-sm font-bold text-white">
                        Orange headphones
                      </button>
                    </div>
                    <ColorField label="Headphone color" value={c.headphoneColor} onChange={(v) => updateContinuous({ headphoneColor: v })} />
                  </>
                )}
              </Section>
              <Section title="Outfit">
                <OptionGrid
                  label="Outfit"
                  value={c.outfit}
                  onChange={(v) => update({ outfit: v })}
                  columns={4}
                  options={[
                    { value: "none", label: "None" },
                    { value: "hoodie", label: "Hoodie" },
                    { value: "tee", label: "Tee" },
                    { value: "jacket", label: "Jacket" },
                    { value: "vest", label: "Vest" },
                    { value: "scarf", label: "Scarf" },
                    { value: "bowtie", label: "Bowtie" },
                  ]}
                />
                {c.outfit !== "none" && (
                  <ColorField label="Outfit color" value={c.outfitColor} onChange={(v) => updateContinuous({ outfitColor: v })} />
                )}
                <Toggle label="Necklace" value={c.necklace} onChange={(v) => update({ necklace: v })} />
              </Section>
              <Section title="Hat & eyewear">
                <OptionGrid
                  label="Headwear"
                  value={c.headwear}
                  onChange={(v) => update({ headwear: v })}
                  columns={3}
                  options={[
                    { value: "none", label: "None" },
                    { value: "cap", label: "Cap" },
                    { value: "beanie", label: "Beanie" },
                    { value: "crown", label: "Crown" },
                    { value: "bow", label: "Bow" },
                    { value: "flower", label: "Flower" },
                  ]}
                />
                {c.headwear !== "none" && (
                  <ColorField label="Headwear color" value={c.headwearColor} onChange={(v) => updateContinuous({ headwearColor: v })} />
                )}
                <OptionGrid
                  label="Eyewear"
                  value={c.eyewear}
                  onChange={(v) => update({ eyewear: v })}
                  columns={4}
                  options={[
                    { value: "none", label: "None" },
                    { value: "glasses", label: "Glasses" },
                    { value: "sunglasses", label: "Shades" },
                    { value: "monocle", label: "Monocle" },
                  ]}
                />
                {c.eyewear !== "none" && (
                  <ColorField label="Eyewear color" value={c.eyewearColor} onChange={(v) => updateContinuous({ eyewearColor: v })} />
                )}
              </Section>
            </div>
          )}

          {tab === "Scene" && (
            <div>
              <Section title="Background">
                <OptionGrid
                  label="Background style"
                  value={c.bgType}
                  onChange={(v) => update({ bgType: v })}
                  columns={4}
                  options={[
                    { value: "solid", label: "Solid" },
                    { value: "gradient", label: "Gradient" },
                    { value: "dots", label: "Dots" },
                    { value: "stars", label: "Stars" },
                    { value: "rings", label: "Rings" },
                    { value: "rays", label: "Rays" },
                    { value: "checker", label: "Checker" },
                    { value: "hills", label: "Hills" },
                  ]}
                />
                <div className="mb-3 flex gap-2">
                  <button type="button" onClick={() => update({ bgType: "solid", bgColor: "#0d0d0f" })} className="flex-1 rounded-xl bg-black px-3 py-2.5 text-sm font-bold text-white">
                    Black background
                  </button>
                  <button type="button" onClick={() => update({ bgType: "solid", bgColor: "#ffffff" })} className="flex-1 rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 text-sm font-bold text-neutral-800">
                    White background
                  </button>
                </div>
                <ColorField label="Background color" value={c.bgColor} onChange={(v) => updateContinuous({ bgColor: v })} />
                {c.bgType !== "solid" && (
                  <ColorField label="Second background color" value={c.bgColor2} onChange={(v) => updateContinuous({ bgColor2: v })} />
                )}
              </Section>
              <Section title="Frame & name">
                <OptionGrid
                  label="Frame shape"
                  value={c.frame}
                  onChange={(v) => update({ frame: v })}
                  columns={5}
                  options={[
                    { value: "rounded", label: "Rounded" },
                    { value: "circle", label: "Circle" },
                    { value: "squircle", label: "Squircle" },
                    { value: "square", label: "Square" },
                    { value: "arch", label: "Arch" },
                  ]}
                />
                <Toggle label="Show name on avatar" value={c.showName} onChange={(v) => update({ showName: v })} />
                {c.showName && (
                  <input
                    aria-label="Name shown on avatar"
                    {...FIELDS.saveAvatar.config.displayName}
                    value={c.displayName}
                    onChange={(e) => updateContinuous({ displayName: e.target.value })}
                    placeholder="Phoenix"
                    className="mt-2 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-sm font-semibold"
                  />
                )}
              </Section>
            </div>
          )}

          {tab === "Saved" && (
            <div>
              <Section title="Start from a preset">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {PRESETS.map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      aria-label={`Use preset ${preset.name}`}
                      onClick={() => {
                        apply(preset.config);
                        setLoadedId(null);
                        setSaveName(preset.name);
                        setNotice(`Preset loaded: ${preset.name}.`);
                      }}
                      className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-left"
                    >
                      <span className="block aspect-square">
                        <AvatarSVG config={preset.config} label={preset.name} />
                      </span>
                      <span className="block px-3 py-2">
                        <span className="block text-sm font-bold">{preset.name}</span>
                        <span className="block text-xs text-[var(--dim)]">{preset.note}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </Section>
              <Section title="Your saved looks">
                {saved.isPending && <p className="text-sm text-[var(--dim)]">Loading saved looks…</p>}
                {saved.error && (
                  <p role="alert" className="text-sm font-semibold text-[var(--accent)]">
                    Saved looks could not be loaded. {saved.error instanceof Error ? saved.error.message : ""}
                  </p>
                )}
                {saved.data && saved.data.avatars.length === 0 && (
                  <p className="rounded-2xl border border-dashed border-[var(--border)] px-4 py-5 text-sm text-[var(--dim)]">
                    Nothing saved yet. Design a look, name it under the preview, and tap Save — it will live here.
                  </p>
                )}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {saved.data?.avatars.map((avatar) => (
                    <div key={avatar.id} className={`overflow-hidden rounded-2xl border bg-[var(--surface)] ${loadedId === avatar.id ? "border-[var(--accent)]" : "border-[var(--border)]"}`}>
                      <button type="button" aria-label={`Load saved look ${avatar.name}`} onClick={() => loadSaved(avatar)} className="block w-full text-left">
                        <span className="block aspect-square">
                          <AvatarSVG config={avatar.config} label={avatar.name} />
                        </span>
                        <span className="block px-3 pt-2 text-sm font-bold">{avatar.name}</span>
                        <span className="block px-3 pb-1 text-xs text-[var(--dim)]">
                          {new Date(avatar.updated_at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
                        </span>
                      </button>
                      <div className="flex gap-1.5 px-3 pb-3">
                        <button
                          type="button"
                          aria-label={`Duplicate ${avatar.name}`}
                          onClick={() => saveMutation.mutate({ id: null, name: `${avatar.name} copy`, config: avatar.config })}
                          className="flex-1 rounded-lg border border-[var(--border)] px-2 py-1.5 text-xs font-bold"
                        >
                          Duplicate
                        </button>
                        <button
                          type="button"
                          aria-label={confirmDeleteId === avatar.id ? `Confirm delete ${avatar.name}` : `Delete ${avatar.name}`}
                          onClick={() => (confirmDeleteId === avatar.id ? deleteMutation.mutate(avatar.id) : setConfirmDeleteId(avatar.id))}
                          className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-bold ${confirmDeleteId === avatar.id ? "bg-[#6e3b2a] text-white" : "border border-[var(--border)]"}`}
                        >
                          {confirmDeleteId === avatar.id ? "Tap again" : "Delete"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </Section>
              <Section title="Look code">
                <p className="mb-2 text-sm text-[var(--dim)]">
                  Copy a code for this exact design, or paste one to load it.
                </p>
                <textarea
                  aria-label="Look code"
                  value={codeText}
                  onChange={(e) => setCodeText(e.target.value)}
                  placeholder="Paste a look code here"
                  rows={3}
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-mono"
                />
                <div className="mt-2 flex gap-2">
                  <button type="button" onClick={copyCode} className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-sm font-bold">
                    Copy this look's code
                  </button>
                  <button type="button" onClick={loadCode} disabled={!codeText.trim()} className="flex-1 rounded-xl bg-[var(--accent)] px-3 py-2.5 text-sm font-bold text-[var(--on-accent)] disabled:opacity-50">
                    Load code
                  </button>
                </div>
              </Section>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
