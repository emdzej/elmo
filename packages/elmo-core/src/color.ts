// Wire-colour parsing (spec §5.8). Accepts names (`red`), IEC 60757 codes (`RD`),
// `#rgb`/`#rrggbb`, and stripes as `base/stripe` (`white/blue`, `GN/YE`).
//
// Security: only values resolved here (hex strings from the palette or a strict
// hex regex) are ever emitted into SVG attributes — never the raw user string.

export interface WireColor {
  /** Validated `#rrggbb`. */
  base: string;
  /** Validated `#rrggbb` stripe colour, if any. */
  stripe?: string;
  /** Normalised display text, e.g. `white/blue` (raw hex kept as written). */
  label: string;
}

const NAMES: Record<string, string> = {
  black: "#1f1f1f",
  brown: "#7b4a2a",
  red: "#d12b2b",
  orange: "#f08a1c",
  yellow: "#f2d21b",
  green: "#2e9e4a",
  blue: "#2f6fdc",
  violet: "#8a4fc7",
  grey: "#8c8c8c",
  white: "#f5f5f5",
  pink: "#f08ab0",
  turquoise: "#25b5b0",
};

const ALIASES: Record<string, string> = {
  // IEC 60757 codes
  bk: "black",
  bn: "brown",
  rd: "red",
  og: "orange",
  ye: "yellow",
  gn: "green",
  bu: "blue",
  vt: "violet",
  gy: "grey",
  wh: "white",
  pk: "pink",
  tq: "turquoise",
  // common spellings
  gray: "grey",
  purple: "violet",
  cyan: "turquoise",
  or: "orange",
};

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

function one(spec: string): { hex: string; label: string } | null {
  const s = spec.trim().toLowerCase();
  if (HEX.test(s)) {
    const h = s.length === 4 ? "#" + [...s.slice(1)].map((c) => c + c).join("") : s;
    return { hex: h, label: s };
  }
  const name = ALIASES[s] ?? s;
  const hex = NAMES[name];
  return hex ? { hex, label: name } : null;
}

/** Parse a colour spec; returns null when invalid (callers warn and ignore). */
export function parseColor(spec: string | undefined): WireColor | null {
  if (!spec) return null;
  const parts = spec.split("/");
  if (parts.length > 2) return null;
  const base = one(parts[0]!);
  if (!base) return null;
  if (parts.length === 1) return { base: base.hex, label: base.label };
  const stripe = one(parts[1]!);
  if (!stripe) return null;
  return { base: base.hex, stripe: stripe.hex, label: `${base.label}/${stripe.label}` };
}

/** Readable text colour (black/white) for a given `#rrggbb` background. */
export function contrastText(hex: string): string {
  const v = (i: number) => parseInt(hex.slice(i, i + 2), 16) / 255;
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const L = 0.2126 * lin(v(1)) + 0.7152 * lin(v(3)) + 0.0722 * lin(v(5));
  return L > 0.4 ? "#111111" : "#ffffff";
}
