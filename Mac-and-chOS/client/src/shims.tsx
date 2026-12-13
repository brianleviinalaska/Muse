// Standalone replacements for Muse space SDK helpers, so Mac-and-chOS
// runs on Brian's own Mac with public dependencies only.
import type { CSSProperties } from "react";

export async function fileToBase64(
  file: File,
): Promise<{ dataBase64: string; mimeType: string }> {
  const buf = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < buf.length; i += chunk) {
    binary += String.fromCharCode(...buf.subarray(i, i + chunk));
  }
  return {
    dataBase64: btoa(binary),
    mimeType: file.type || "application/octet-stream",
  };
}

// Form-field metadata stand-in: password fields get the right input type
// and autocomplete hints; everything else is a plain text field.
type FieldProps = {
  type?: string;
  autoComplete?: string;
  name?: string;
};
export function actionFields(): Record<string, Record<string, any>> {
  const field = (name: string): any =>
    new Proxy(
      /password/i.test(name)
        ? {
            type: "password",
            name,
            autoComplete: /new/i.test(name)
              ? "new-password"
              : "current-password",
          }
        : { name },
      {
        get: (target, prop) =>
          prop in target ? (target as any)[prop] : field(String(prop)),
      },
    );
  return new Proxy(
    {},
    {
      get: () =>
        new Proxy({}, { get: (_t, prop) => field(String(prop)) }),
    },
  ) as Record<string, Record<string, any>>;
}

export interface MapPlace {
  label: string;
  lat: number;
  lng: number;
}

// Simple schematic map: pins positioned relative to the center, with a
// link out to Apple Maps for the real thing. No third-party map tiles.
export function MapViewer(props: {
  places: MapPlace[];
  center: { lat: number; lng: number };
  zoom?: number;
  baseStyle?: "light" | "dark";
  selectedIndex?: number | null;
  onSelectPlace?: (index: number | null) => void;
  onUnavailable?: () => void;
  className?: string;
  style?: CSSProperties;
}) {
  const { places, center, selectedIndex, onSelectPlace } = props;
  const span = 0.08; // degrees shown across the view
  const pos = (p: MapPlace) => ({
    left: `${Math.min(96, Math.max(4, 50 + ((p.lng - center.lng) / span) * 100))}%`,
    top: `${Math.min(92, Math.max(8, 50 - ((p.lat - center.lat) / span) * 100))}%`,
  });
  const dark = props.baseStyle === "dark";
  return (
    <div
      className={props.className}
      style={{
        ...props.style,
        position: "relative",
        overflow: "hidden",
        background: dark
          ? "linear-gradient(160deg,#1c2733,#243447 55%,#1a2a24)"
          : "linear-gradient(160deg,#dcead8,#eef3e4 55%,#d7e6f2)",
      }}
    >
      {places.map((p, i) => (
        <button
          key={`${p.label}-${i}`}
          type="button"
          title={p.label}
          onClick={() => onSelectPlace?.(i)}
          style={{
            position: "absolute",
            ...pos(p),
            transform: "translate(-50%,-100%)",
            background: "none",
            border: "none",
            cursor: "pointer",
            fontSize: selectedIndex === i ? 30 : 22,
            lineHeight: 1,
            filter: "drop-shadow(0 2px 3px rgba(0,0,0,.35))",
          }}
        >
          📍
        </button>
      ))}
      <a
        href={`https://maps.apple.com/?ll=${center.lat},${center.lng}&z=${props.zoom ?? 12}`}
        target="_blank"
        rel="noreferrer"
        style={{
          position: "absolute",
          right: 10,
          bottom: 10,
          fontSize: 12,
          padding: "4px 10px",
          borderRadius: 999,
          background: "rgba(255,255,255,.85)",
          color: "#1d4ed8",
          textDecoration: "none",
        }}
      >
        Open in Apple Maps
      </a>
    </div>
  );
}

export function PdfViewer(props: {
  src: string;
  ariaLabel?: string;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <iframe
      src={props.src}
      title={props.ariaLabel ?? "PDF"}
      className={props.className}
      style={{ border: "none", ...props.style }}
    />
  );
}
