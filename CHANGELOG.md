# Changelog

All notable changes to elmo are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project adheres
to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.4.0] - 2026-12-09

### Added

- **Connector pinout diagrams** — new `pinout` statement: numbered cavities
  filled with wire colours beside a pin/colour/signal/note table. Layouts:
  `header-CxR`, `grid`, `dsub-9/15/25/37`, `dt-N`, `microfit-CxR`, `rj45`,
  `usb-a`, `m8-*`/`m12-*`, `circular-N`, and `custom` rows. A pinout whose ref
  matches a `part` fills signal names and wire colours from it. See spec §8.1.
- `elmo pinout <file> [--csv]` and `pinoutTable`/`pinoutToCsv` export the pin/colour/signal table.
- **Wire colour** — `color=` on `net`/`wire` (names, IEC codes, hex, `a/b`
  stripes) tints routed wires and adds a swatch to net labels. See spec §5.8.
- `key=#rrggbb` is now a hex value rather than the start of a comment.
- `wire` accepts trailing `key=value` attributes.
- **`signal` net symbol** — a labelled hollow circle, a lightweight named
  node/test point you can wire to without a connector.
- **`routable` flag** on `power`/`gnd`/`signal` nets — draws one symbol and
  routes wires to every member (with junction dots) instead of one symbol per
  pin. Default stays per-pin (backward compatible).

### Changed

- Internal net kind for a plain `net` is now `"net"` (was `"signal"`), freeing
  `signal` for the new symbol. Affects the `kind` field of exported netlist
  entries.

## [0.3.1] - 2026-07-21

### Fixed

- The validator now warns on an unknown kind (a typo'd or out-of-scope template
  that would otherwise render silently as an empty box).
- Docs: the `show`/`hide` spec example is self-contained (it was missing its
  `def`, so it rendered as empty boxes).

## [0.3.0] - 2026-07-21

### Added

- **Per-instance pin visibility**: `show="…"` / `hide="…"` draw only (or all but)
  the listed pins — trim a large template to the pins in use. Wired pins are
  always kept (with a warning); hidden pins stay in the IR so netlist/BOM are
  unaffected.

### Fixed

- Layout reserves the correct label space per component, so labels of packed
  (disconnected) parts no longer overlap the row above.

### Changed

- Build tooling moved to **Turborepo** (cached, topological `build`/`typecheck`).
- Documented the reserved attributes (`link`, `show`, `hide`, `pol`, `sym`, `as`)
  in the language spec.

## [0.2.0] - 2026-07-21

### Added

- **Reusable part templates** (`@emdzej/elmo-core`): `def <name> <kind> …`
  defines a pinout once; instantiate it as `part <ref> <name>`. Instances inherit
  the template's pins and attrs, default their label to the template name, allow
  per-instance attr/label overrides, and are shareable across files via imports
  (`import … as lib` → `part U1 lib.NE555`).

### Docs

- Interactive in-browser playground on the home page, an elmo mascot icon and
  matching red/orange theme, and each documentation example now shows its source
  alongside the rendered diagram (with reliable, escaping-proof rendering).

## [0.1.0] - 2026-07-20

First public release. elmo (ELectronics MOdeling, Schematics as a code) is a text
DSL that renders circuits as schematics, embeddable in Markdown.

### Added

- **Language & core (`@emdzej/elmo-core`)**
  - Hand-written parser for the elmo DSL → intermediate representation.
  - Single `part <ref> <kind> [value] [attrs] [{ pins }]` component form; `ic`,
    `connector`, and `mod`/`module` render as pin-labelled boxes.
  - Nets: `wire`, `net` (auto wire/label by fan-out with a configurable
    `set labelThreshold=N`, plus `as=wire|label` override), `power`, and `gnd`
    (rendered as rail/ground symbols, never routed).
  - `import "file" [as ns]` — split designs across files; namespaces prefix refs
    and signal nets while power/ground rails stay global; transitive imports are
    flattened, re-declarations are last-wins with a warning, cycles are broken.
  - Shared-pin connectivity merge so tee'd wires form one electrical net.
  - Layout and orthogonal routing via [elkjs](https://github.com/kieler/elkjs),
    with junction dots, clean pin legs, and readable label halos.
  - ~45 iconic symbols: passives, diodes (incl. zener/schottky/tvs/bridge),
    transistors and FETs (BJT/Darlington/IGBT/MOSFET/JFET), sources, switches,
    relay, antenna, and more.
  - Orientation: `rotate` and `mirror` hints plus connection-driven
    auto-rotation, via an affine local-frame transform (labels stay upright).
  - Placement hints: `place` (left/right/above/below), `near`, and `group`
    (a labelled box drawn around a subsystem).
  - Theming: `theme dark|light|mono` directive (or `render(src, { theme })`);
    otherwise diagrams follow the viewer's colour-scheme preference.
  - `link="uri"` attribute renders a part's ref as a hyperlink.
  - Opaque pass-through metadata (`pkg`, `mpn`, `footprint`, …).
  - Netlist and BOM exporters (`netlist`, `netlistToText`, `bom`, `bomToCsv`).
  - Async `render(source)` returning SVG plus diagnostics.
- **Plugins**
  - `@emdzej/elmo-markdown-it` — two-phase (`renderElmo`) markdown-it plugin.
  - `@emdzej/elmo-remark` — async remark/unified plugin for MDX pipelines.
  - `@emdzej/elmo-browser` — client-side bundle that renders `elmo` blocks on load.
- **Tooling**
  - `@emdzej/elmo-cli` — the `elmo` command (`render`, `check`, `netlist`, `bom`).
  - VitePress documentation site with live in-browser diagrams.
  - GitHub Actions: CI, npm trusted publishing on release, and Pages deploy.

[0.4.0]: https://github.com/emdzej/elmo/releases/tag/0.4.0
[0.3.1]: https://github.com/emdzej/elmo/releases/tag/0.3.1
[0.3.0]: https://github.com/emdzej/elmo/releases/tag/0.3.0
[0.2.0]: https://github.com/emdzej/elmo/releases/tag/0.2.0
[0.1.0]: https://github.com/emdzej/elmo/releases/tag/0.1.0
