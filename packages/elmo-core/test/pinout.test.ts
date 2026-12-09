import { describe, expect, it } from "vitest";
import { buildGeometry, parse, parseColor, render, validate } from "../src/index.js";

describe("parseColor", () => {
  it("parses names, IEC codes, hex and stripes", () => {
    expect(parseColor("red")?.base).toBe("#d12b2b");
    expect(parseColor("RD")?.label).toBe("red");
    expect(parseColor("#F80")?.base).toBe("#ff8800");
    expect(parseColor("white/blue")).toMatchObject({ label: "white/blue", stripe: "#2f6fdc" });
    expect(parseColor("GN/YE")?.label).toBe("green/yellow");
  });
  it("rejects anything else (no raw passthrough into SVG)", () => {
    for (const bad of ["", "nope", "red/blue/green", 'red" onload="x', "#12", "url(#x)", "red/"]) expect(parseColor(bad)).toBeNull();
  });
});

describe("pinout parsing", () => {
  it("parses entries, colours and notes; hex is not a comment", () => {
    const { schematic, diagnostics } = parse('pinout J1 "T" layout=header-2x2 {\n 1:VCC color=#f80 "power"\n 2:GND color=black\n}');
    expect(diagnostics).toEqual([]);
    const po = schematic.pinouts![0]!;
    expect(po).toMatchObject({ ref: "J1", title: "T", layout: "header-2x2" });
    expect(po.pins[0]).toMatchObject({ id: "1", signal: "VCC", color: "#f80", note: "power" });
  });
  it("parses custom rows by line", () => {
    const po = parse("pinout X layout=custom {\n row 1 2 3\n row _ 4\n 1:A\n}").schematic.pinouts![0]!;
    expect(po.rows).toEqual([["1", "2", "3"], ["_", "4"]]);
    expect(po.pins).toHaveLength(1);
  });
  it("accepts color= on wire statements", () => {
    const { schematic } = parse("part R1 res 1k\npart R2 res 1k\nwire R1.2 -- R2.1 color=red");
    expect(schematic.nets[0]!.attrs.color).toBe("red");
  });
});

describe("pinout geometry", () => {
  const geo = (src: string) => buildGeometry(parse(src).schematic.pinouts![0]!);
  it("numbers row-major by default and column-major on request", () => {
    const row = geo("pinout J layout=header-2x3 {}");
    const col = geo("pinout J layout=header-2x3 numbering=column {}");
    if ("error" in row || "error" in col) throw new Error("unexpected");
    const at = (g: typeof row, id: string) => g.slots.find((s) => s.id === id)!;
    expect(at(row, "2").x).toBeGreaterThan(at(row, "1").x); // across the row first
    expect(at(col, "2").y).toBeGreaterThan(at(col, "1").y); // down the column first
    expect(at(col, "2").x).toBe(at(col, "1").x);
  });
  it("lays out D-sub rows (5+4) and mirrors for female", () => {
    const m = geo("pinout J layout=dsub-9 {}");
    const f = geo("pinout J layout=dsub-9 gender=female {}");
    if ("error" in m || "error" in f) throw new Error("unexpected");
    expect(m.slots).toHaveLength(9);
    expect(m.slots.find((s) => s.id === "1")!.x).toBeLessThan(m.slots.find((s) => s.id === "5")!.x);
    expect(f.slots.find((s) => s.id === "1")!.x).toBeGreaterThan(f.slots.find((s) => s.id === "5")!.x);
  });
  it("supports circular presets with a centre pin", () => {
    const g = geo("pinout J layout=m12-5 {}");
    if ("error" in g) throw new Error("unexpected");
    expect(g.slots).toHaveLength(5);
  });
  it("reports errors for unknown layouts and oversize grids", () => {
    expect(geo("pinout J layout=bogus {}")).toHaveProperty("error");
    expect(geo("pinout J layout=grid cols=100 rows=100 {}")).toHaveProperty("error");
    expect(geo("pinout J layout=custom {}")).toHaveProperty("error");
  });
});

describe("pinout validation & rendering", () => {
  it("warns on unknown positions, duplicates and bad colours", () => {
    const { schematic } = parse("pinout J layout=header-1x2 {\n 1:A color=nope\n 1:B\n 9:C\n}");
    const msgs = validate(schematic).map((d) => d.message).join("\n");
    expect(msgs).toContain("unknown colour");
    expect(msgs).toContain("assigned twice");
    expect(msgs).toContain("no position '9'");
  });
  it("errors on an unknown layout", async () => {
    await expect(render("pinout J layout=bogus {}")).rejects.toThrow(/unknown layout/);
  });
  it("renders a pinout-only document without a schematic", async () => {
    const { svg } = await render('pinout J1 "X" layout=dsub-9 {\n 1:TX color=red\n 2:RX color=white/blue "twisted"\n}');
    expect(svg).toContain("elmo-pinout");
    expect(svg).toContain("fill:#d12b2b");
    expect(svg).toContain("twisted");
  });
  it("escapes user text and never emits raw colour strings", async () => {
    const { svg } = await render('pinout J1 layout=header-1x1 {\n 1:"<script>" color=red\n}'.replace('"<script>"', "<b>&"));
    expect(svg).not.toContain("<b>");
    expect(svg).toContain("&lt;b&gt;&amp;");
  });
  it("binds names and net colours from a matching connector part", async () => {
    const { svg } = await render(
      'part J1 connector "UART" { 1:GND 2:TX }\npart R1 res 1k\nwire J1.TX -- R1.1 color=orange\npinout J1 layout=header-1x2 {}',
    );
    expect(svg).toContain("TX");
    expect(svg).toContain("fill:#f08a1c"); // orange from the net, shown on the cavity
  });
  it("renders a pinout below a schematic", async () => {
    const { svg } = await render("part R1 res 1k\npart R2 res 1k\nwire R1.2 -- R2.1\npinout J layout=header-1x1 { 1:A }");
    expect(svg).toContain("elmo-part");
    expect(svg).toContain("elmo-pinout");
  });
});

describe("wire colour on schematics", () => {
  it("draws coloured and striped wires", async () => {
    const { svg } = await render("part R1 res 1k\npart R2 res 1k\nwire R1.2 -- R2.1 color=white/blue");
    expect(svg).toContain("elmo-wirecol");
    expect(svg).toContain("stroke:#2f6fdc");
    expect(svg).toContain("elmo-wirestripe");
  });
  it("warns on an unknown colour and ignores it", async () => {
    const { schematic } = parse("part R1 res 1k\npart R2 res 1k\nwire R1.2 -- R2.1 color=chartreuse");
    expect(validate(schematic).some((d) => d.message.includes("unknown colour"))).toBe(true);
    const { svg } = await render("part R1 res 1k\npart R2 res 1k\nwire R1.2 -- R2.1 color=chartreuse");
    expect(svg).not.toContain("elmo-wirecol\"");
  });
});
