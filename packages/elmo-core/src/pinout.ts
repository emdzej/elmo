// Connector pinout diagrams (spec §8.1). A `pinout` statement lays numbered
// cavities out on a connector face (generic grid, D-sub, circular, or custom
// rows) and renders them as wire-coloured circles beside a signal table.
//
// Geometry is computed in a local frame (origin = top-left of the outline); the
// renderer only ever emits colours that passed `parseColor` (validated hex).

import type { Diagnostic, Pinout, Schematic } from "./types.js";
import { contrastText, parseColor, type WireColor } from "./color.js";
import { matchPins } from "./pins.js";
import { escapeHtml, round2 as n } from "./util.js";

const P = 30; // cavity pitch
const R = 11; // cavity radius
const PAD = R + 9; // outline margin around the outermost cavity centres
const MAX_CAVITIES = 256; // work cap: untrusted source

export interface Slot {
  id: string;
  x: number;
  y: number;
}

export interface Geometry {
  slots: Slot[];
  /** SVG for the connector outline, in the local frame. */
  outline: string;
  w: number;
  h: number;
  caption: string;
}

const DSUB_ROWS: Record<string, [number, number]> = { "9": [5, 4], "15": [8, 7], "25": [13, 12], "37": [19, 18] };
const DSUB_ALIAS: Record<string, string> = { de9: "dsub-9", da15: "dsub-15", db25: "dsub-25", dc37: "dsub-37" };
// circular connectors: [ring pins, has centre pin]
const CIRCULAR: Record<string, [number, boolean]> = {
  "m8-3": [3, false],
  "m8-4": [4, false],
  "m8-8": [7, true],
  "m12-4": [4, false],
  "m12-5": [4, true],
  "m12-8": [7, true],
  "m12-12": [11, true],
};
// Deutsch DT: columns × rows
const DT: Record<string, [number, number]> = { "2": [2, 1], "3": [3, 1], "4": [2, 2], "6": [3, 2], "8": [4, 2], "12": [6, 2] };
const SINGLE_ROW: Record<string, number> = { rj45: 8, "usb-a": 4, "usb-micro-b": 5 };

/** Names accepted for `layout=` (for docs/diagnostics). */
export const PINOUT_LAYOUTS = [
  "header-CxR",
  "grid (cols= rows=)",
  "dsub-9|15|25|37 (de9, da15, db25, dc37)",
  "dt-2|3|4|6|8|12",
  "microfit-CxR",
  "rj45",
  "usb-a",
  "usb-micro-b",
  "m8-3|4|8",
  "m12-4|5|8|12",
  "circular-N",
  "custom",
] as const;

const posInt = (v: string | undefined): number | undefined => (v && /^[1-9][0-9]{0,2}$/.test(v) ? Number(v) : undefined);

function gridSlots(cols: number, rows: number, numbering: string, start: string): Slot[] {
  const out: Slot[] = [];
  for (let k = 1; k <= cols * rows; k++) {
    const idx = k - 1;
    let c: number, r: number;
    if (numbering === "column") {
      c = Math.floor(idx / rows);
      r = idx % rows;
    } else {
      r = Math.floor(idx / cols);
      c = idx % cols;
    }
    if (start.endsWith("r")) c = cols - 1 - c;
    if (start.startsWith("b")) r = rows - 1 - r;
    out.push({ id: String(k), x: c * P, y: r * P });
  }
  return out;
}

/** Build the geometry for a pinout, or an error message. */
export function buildGeometry(po: Pinout): Geometry | { error: string } {
  const a = po.attrs;
  const name = (DSUB_ALIAS[po.layout.toLowerCase()] ?? po.layout).toLowerCase();
  const numbering = a.numbering ?? "row";
  const start = a.start ?? "tl";
  if (!["row", "column"].includes(numbering)) return { error: `numbering must be 'row' or 'column', got '${numbering}'` };
  if (!["tl", "tr", "bl", "br"].includes(start)) return { error: `start must be tl|tr|bl|br, got '${start}'` };

  let raw: Slot[];
  let shape = a.shape ?? "rect";
  let mirror = a.mirror === "yes" || a.gender === "female";
  let circular: { ring: number; center: boolean } | undefined;
  let m: RegExpMatchArray | null;

  if (name === "custom") {
    const rows = po.rows ?? [];
    if (!rows.length) return { error: "layout=custom needs at least one `row` line" };
    const widest = Math.max(...rows.map((r) => r.length));
    raw = [];
    rows.forEach((row, j) =>
      row.forEach((id, i) => {
        if (id === "_" || id === "-") return; // gap
        raw.push({ id, x: (i - (row.length - 1) / 2) * P + ((widest - 1) / 2) * P, y: j * P });
      }),
    );
  } else if ((m = name.match(/^(?:header|microfit|ph)-(\d+)x(\d+)$/))) {
    const cols = posInt(m[1]), rows = posInt(m[2]);
    if (!cols || !rows) return { error: `bad size in layout '${po.layout}'` };
    raw = gridSlots(cols, rows, numbering, start);
    if (name.startsWith("microfit") && !a.shape) shape = "round";
  } else if (name === "grid") {
    const cols = posInt(a.cols), rows = posInt(a.rows);
    if (!cols || !rows) return { error: "layout=grid needs cols= and rows= (positive integers)" };
    raw = gridSlots(cols, rows, numbering, start);
  } else if ((m = name.match(/^dt-(\d+)$/)) && DT[m[1]!]) {
    const [cols, rows] = DT[m[1]!]!;
    raw = gridSlots(cols, rows, numbering, start);
    if (!a.shape) shape = "round";
  } else if (name in SINGLE_ROW) {
    raw = gridSlots(SINGLE_ROW[name]!, 1, numbering, start);
  } else if ((m = name.match(/^dsub-(\d+)$/)) && DSUB_ROWS[m[1]!]) {
    const [n1, n2] = DSUB_ROWS[m[1]!]!;
    raw = [];
    for (let i = 0; i < n1; i++) raw.push({ id: String(i + 1), x: i * P, y: 0 });
    for (let i = 0; i < n2; i++) raw.push({ id: String(n1 + i + 1), x: i * P + P / 2, y: P * 0.9 });
    if (!a.shape) shape = "trapezoid";
  } else if (CIRCULAR[name] || (m = name.match(/^circular-(\d+)$/))) {
    const def = CIRCULAR[name] ?? [posInt(m![1]), a.center === "yes"];
    const ring = def[0] as number | undefined;
    if (!ring || ring < 2 || ring > 48) return { error: `circular layout needs 2–48 ring pins, got '${po.layout}'` };
    circular = { ring, center: Boolean(def[1]) };
    raw = [];
    shape = "circle";
  } else {
    return { error: `unknown layout '${po.layout}' (try ${PINOUT_LAYOUTS.join(", ")})` };
  }

  if (raw.length > MAX_CAVITIES) return { error: `too many cavities (${raw.length} > ${MAX_CAVITIES})` };

  const caption = [po.layout, a.gender].filter(Boolean).join(" · ");

  if (circular) {
    const ringR = Math.max(circular.center ? 36 : 26, (circular.ring * (2 * R + 4)) / (2 * Math.PI));
    const c = ringR + PAD;
    const slots: Slot[] = [];
    for (let k = 0; k < circular.ring; k++) {
      const ang = -Math.PI / 2 + (k * 2 * Math.PI) / circular.ring;
      slots.push({ id: String(k + 1), x: c + ringR * Math.cos(ang), y: c + ringR * Math.sin(ang) });
    }
    if (circular.center) slots.push({ id: String(circular.ring + 1), x: c, y: c });
    const d = 2 * c;
    const outline =
      `<circle class="elmo-body" cx="${n(c)}" cy="${n(c)}" r="${n(c)}"/>` +
      `<rect class="elmo-key" x="${n(c - 6)}" y="-3" width="12" height="7" rx="2"/>`;
    return { slots, outline, w: d, h: d, caption };
  }

  if (mirror) raw = raw.map((s) => ({ ...s, x: -s.x }));
  const minX = Math.min(...raw.map((s) => s.x));
  const maxX = Math.max(...raw.map((s) => s.x));
  const minY = Math.min(...raw.map((s) => s.y));
  const maxY = Math.max(...raw.map((s) => s.y));
  const slots = raw.map((s) => ({ ...s, x: s.x - minX + PAD, y: s.y - minY + PAD }));
  const w = maxX - minX + 2 * PAD;
  const h = maxY - minY + 2 * PAD;

  let outline: string;
  if (shape === "trapezoid") {
    const pts = [[0, 0], [w, 0], [w - P / 2, h], [P / 2, h]].map(([x, y]) => `${n(x!)},${n(y!)}`).join(" ");
    outline = `<polygon class="elmo-body" points="${pts}" stroke-linejoin="round"/>`;
  } else if (shape === "none") {
    outline = "";
  } else {
    const rx = shape === "round" ? 16 : 5;
    outline = `<rect class="elmo-body" x="0" y="0" width="${n(w)}" height="${n(h)}" rx="${rx}"/>`;
  }
  return { slots, outline, w, h, caption };
}

// ── binding & validation ────────────────────────────────────────────────

/** Fill a pinout's blanks from the schematic part with the same ref (pin names)
 * and from `color=` on nets touching that part's pins. `bind=no` opts out. */
export function bindPinouts(sch: Schematic): Pinout[] {
  const comps = new Map(sch.components.map((c) => [c.ref, c]));
  return (sch.pinouts ?? []).map((po) => {
    const comp = comps.get(po.ref);
    if (!comp || po.attrs.bind === "no") return po;
    const pins = po.pins.map((p) => ({ ...p }));
    const byId = new Map(pins.map((p) => [p.id, p]));
    for (const pin of comp.pins) {
      const id = pin.number ?? pin.id;
      let entry = byId.get(id);
      if (!entry) {
        entry = { id };
        pins.push(entry);
        byId.set(id, entry);
      }
      if (!entry.signal && pin.name !== id) entry.signal = pin.name;
    }
    for (const net of sch.nets) {
      if (!net.attrs.color) continue;
      for (const mem of net.members) {
        if (mem.ref !== po.ref) continue;
        const hit = matchPins(comp, mem.pin)[0];
        const entry = hit && byId.get(hit.number ?? hit.id);
        if (entry && !entry.color) entry.color = net.attrs.color;
      }
    }
    return { ...po, pins };
  });
}

export function validatePinouts(sch: Schematic): Diagnostic[] {
  const diags: Diagnostic[] = [];
  const seenRefs = new Set<string>();
  for (const po of sch.pinouts ?? []) {
    const at = { line: po.line ?? 0, col: po.col ?? 0 };
    if (seenRefs.has(po.ref)) diags.push({ severity: "warning", message: `pinout '${po.ref}' is declared more than once`, ...at });
    seenRefs.add(po.ref);
    const geo = buildGeometry(po);
    if ("error" in geo) {
      diags.push({ severity: "error", message: `pinout ${po.ref}: ${geo.error}`, ...at });
      continue;
    }
    const ids = new Set(geo.slots.map((s) => s.id));
    const seen = new Set<string>();
    for (const p of po.pins) {
      const pat = { line: p.line ?? at.line, col: p.col ?? at.col };
      if (!ids.has(p.id)) diags.push({ severity: "warning", message: `pinout ${po.ref}: layout has no position '${p.id}'`, ...pat });
      if (seen.has(p.id)) diags.push({ severity: "warning", message: `pinout ${po.ref}: position '${p.id}' is assigned twice`, ...pat });
      seen.add(p.id);
      if (p.color && !parseColor(p.color))
        diags.push({ severity: "warning", message: `pinout ${po.ref}: unknown colour '${p.color}' on pin ${p.id}`, ...pat });
    }
  }
  return diags;
}

// ── rendering ───────────────────────────────────────────────────────────

const MONO = 6.2; // approx. glyph advance for the 10px monospace table text

export function stripePath(cx: number, cy: number, r: number, width = 0.3): string {
  // diagonal band across the circle, between two parallel chords (45°)
  const ang = Math.PI / 4;
  const d = { x: Math.cos(ang), y: Math.sin(ang) };
  const nrm = { x: -Math.sin(ang), y: Math.cos(ang) };
  const o = r * width;
  const h = Math.sqrt(r * r - o * o);
  const pt = (along: number, off: number) => `${n(cx + d.x * along + nrm.x * off)} ${n(cy + d.y * along + nrm.y * off)}`;
  return (
    `M${pt(-h, -o)}L${pt(h, -o)}A${n(r)} ${n(r)} 0 0 1 ${pt(h, o)}L${pt(-h, o)}A${n(r)} ${n(r)} 0 0 1 ${pt(-h, -o)}Z`
  );
}

function fillStyle(hex: string): string {
  return `style="fill:${hex}"`;
}

function swatch(c: WireColor, x: number, y: number): string {
  const out = [`<rect class="elmo-swatch" x="${n(x)}" y="${n(y)}" width="26" height="10" rx="2" ${fillStyle(c.base)}/>`];
  if (c.stripe) out.push(`<rect x="${n(x + 9)}" y="${n(y + 0.75)}" width="8" height="8.5" ${fillStyle(c.stripe)}/>`);
  return out.join("");
}

function tx(s: string, x: number, y: number, cls: string, anchor?: string): string {
  const a = anchor ? ` text-anchor="${anchor}"` : "";
  return `<text class="${cls}" x="${n(x)}" y="${n(y)}"${a} dominant-baseline="middle">${escapeHtml(s)}</text>`;
}

export interface PinoutBlock {
  svg: string;
  width: number;
  height: number;
}

function renderOne(po: Pinout): PinoutBlock {
  const geo = buildGeometry(po);
  if ("error" in geo) return { svg: "", width: 0, height: 0 };
  const byId = new Map(po.pins.map((p) => [p.id, p]));
  const top = 30;

  const g: string[] = [];
  g.push(tx(po.ref, 0, 10, "elmo-ref"));
  if (po.title) g.push(tx(po.title, po.ref.length * 8 + 12, 10, "elmo-value"));

  // connector face
  g.push(`<g transform="translate(0 ${top})">${geo.outline}`);
  for (const s of geo.slots) {
    const p = byId.get(s.id);
    const used = Boolean(p && (p.signal || p.color || p.note));
    const col = parseColor(p?.color);
    if (!used) {
      g.push(`<circle class="elmo-cavity-empty" cx="${n(s.x)}" cy="${n(s.y)}" r="${R}"/>`);
      g.push(tx(s.id, s.x, s.y, "elmo-cavnum elmo-cavnum-empty", "middle"));
      continue;
    }
    g.push(`<circle class="elmo-cavity" cx="${n(s.x)}" cy="${n(s.y)}" r="${R}" ${col ? fillStyle(col.base) : ""}/>`);
    if (col?.stripe) g.push(`<path d="${stripePath(s.x, s.y, R, 0.38)}" ${fillStyle(col.stripe)}/>`);
    // number takes the contrast of the base colour; on stripes a base-coloured halo keeps it legible
    const ink = col ? contrastText(col.base) : "";
    const halo = col?.stripe ? `;stroke:${col.base};stroke-width:3px;paint-order:stroke` : "";
    g.push(
      `<text class="elmo-cavnum" x="${n(s.x)}" y="${n(s.y)}" text-anchor="middle" dominant-baseline="middle"${ink ? ` style="fill:${ink}${halo}"` : ""}>${escapeHtml(s.id)}</text>`,
    );
  }
  g.push(`</g>`);
  g.push(tx(geo.caption, 0, top + geo.h + 14, "elmo-pinnum"));

  // table of assigned pins, in layout order
  const rows = geo.slots.map((s) => ({ s, p: byId.get(s.id) })).filter((r): r is { s: Slot; p: NonNullable<typeof r.p> } => Boolean(r.p && (r.p.signal || r.p.color || r.p.note)));
  const cw = {
    pin: Math.max(3, ...rows.map((r) => r.p.id.length)) * MONO + 14,
    col: Math.max(6, ...rows.map((r) => (parseColor(r.p.color)?.label ?? "").length)) * MONO + 40,
    sig: Math.max(6, ...rows.map((r) => (r.p.signal ?? "").length)) * MONO + 16,
    note: Math.max(0, ...rows.map((r) => (r.p.note ?? "").length)) * MONO,
  };
  const tx0 = geo.w + 28;
  const rowH = 20;
  const xs = { pin: tx0, col: tx0 + cw.pin, sig: tx0 + cw.pin + cw.col, note: tx0 + cw.pin + cw.col + cw.sig };
  g.push(tx("PIN", xs.pin, top + 8, "elmo-pinnum"), tx("COLOUR", xs.col, top + 8, "elmo-pinnum"), tx("SIGNAL", xs.sig, top + 8, "elmo-pinnum"));
  if (cw.note) g.push(tx("NOTE", xs.note, top + 8, "elmo-pinnum"));
  g.push(`<line class="elmo-dash" x1="${n(tx0)}" y1="${top + 18}" x2="${n(xs.note + cw.note)}" y2="${top + 18}"/>`);
  rows.forEach((r, i) => {
    const y = top + 18 + rowH * (i + 1) - rowH / 2 + 4;
    const col = parseColor(r.p.color);
    g.push(tx(r.p.id, xs.pin, y, "elmo-pinname"));
    if (col) {
      g.push(swatch(col, xs.col, y - 5));
      g.push(tx(col.label, xs.col + 34, y, "elmo-pinnum"));
    }
    if (r.p.signal) g.push(tx(r.p.signal, xs.sig, y, "elmo-pinname"));
    if (r.p.note) g.push(tx(r.p.note, xs.note, y, "elmo-value"));
  });

  const tableH = 18 + rowH * rows.length + 8;
  const width = xs.note + cw.note;
  const height = top + Math.max(geo.h + 22, tableH);
  return { svg: g.join(""), width, height };
}

/** Render all pinouts stacked vertically. Returns an SVG fragment (to be placed
 * inside a translated <g>) plus its overall size. */
export function renderPinouts(pinouts: Pinout[]): PinoutBlock {
  const gap = 36;
  let y = 0;
  let width = 0;
  const parts: string[] = [];
  for (const po of pinouts) {
    const b = renderOne(po);
    if (!b.svg) continue;
    parts.push(`<g class="elmo-pinout" transform="translate(0 ${n(y)})">${b.svg}</g>`);
    y += b.height + gap;
    width = Math.max(width, b.width);
  }
  return { svg: parts.join(""), width, height: Math.max(0, y - gap) };
}

export const PINOUT_STYLE = `
.elmo .elmo-cavity{stroke:var(--elmo-fg);stroke-width:1.5;fill:var(--elmo-tag);}
.elmo .elmo-cavity-empty{stroke:var(--elmo-muted);stroke-width:1;stroke-dasharray:2 2;fill:none;}
.elmo .elmo-cavnum{fill:var(--elmo-fg);font:700 10px ui-monospace,monospace;stroke:none;}
.elmo .elmo-cavnum-empty{fill:var(--elmo-muted);font-weight:400;}
.elmo .elmo-swatch{stroke:var(--elmo-fg);stroke-width:1;}
.elmo .elmo-key{fill:var(--elmo-bg);stroke:var(--elmo-fg);stroke-width:1.5;}
.elmo .elmo-pinout text{stroke:none;}
`.trim();
