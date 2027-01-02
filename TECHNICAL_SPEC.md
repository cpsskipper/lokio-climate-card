# Lokio Climate Card — v0.4.8-beta.2

See [configuration](docs/CONFIGURATION.md) for all settings.

## Previous merge sources (v0.4.8-beta.1)

- dev: `0cb4300929d57ed2f7e7664188aa249e84aab806` (0.4.7-beta.5)
- main: `216f69c558fa01a84292afce9aa8449a9ebcd4f2` (0.4.7 floor heating)
- common ancestor: `01f4135ff722d8a0f37db724db4f1f6f34432a4e` (0.4.6)
- 46 automated regression tests, including both rendering paths and diagnostic modes.
- The duplicate nested copy of the old release under main is excluded from this package; all unique root project files are preserved.

## Header layout (v0.4.8-beta.2)

- Base: main commit `683dd872de701c5d4232ce7f0018be8119d01e25` (0.4.8-beta.1).
- Full-width top row with independently sized header and right-aligned equipment indicators. The target column starts below it; its width remains 96 px.
- Target buttons: 57 × 38 px. Sensor and graph rows retain their existing height and graph horizontal geometry.
- 48 automated tests pass, including the header/target layout and rooms without target/device controls. Actual Home Assistant rendering still requires device testing.

## Diagnostic modes

- `svg`: legacy alternative renderer.
- `canvas`: default; persistent Canvas 2D element, fixed graph height, incremental label updates. Native gradient fades, CSS-pixel strokes, DPR-aware bitmap sizing (cap 3), ResizeObserver redraw. No CSS masks or filters. Horizontal fade stops for both the metric line and ordinary area fill: 0, 0.085, 0.915, 1 (transparent edges, full opacity across the central 83%). The vertical mask remains at 0, 0.65, 1. Activity shading, target line and legacy SVG are unchanged.
- `hidden`: same history requests and graph calculations, constant empty placeholder; no graph drawing or label updates.

Room/configuration changes may still rebuild the card. No theme changes. Android WebView behavior requires device testing.

- `disabled`: no history requests, graph calculations or periodic graph refresh; constant empty placeholder.
- Registered build: `customElements.get("lokio-climate-card").version`.

## Underfloor heating

- Optional room heating device: switch or climate, configurable MDI icon, More Info on tap, and optional current temperature beneath it.
- Optional dedicated floor-temperature metric from an explicit sensor or the floor climate's current_temperature attribute. It uses the same timeline, interpolation, cache and renderer as the other metrics.
- Floor activity uses only the configured floor device, in both Canvas and SVG. The ordinary room climate setpoint is not displayed on the floor graph.
- Floor history is lazy-loaded; disabled mode skips all requests, including floor data.
- The merged build requires validation on the actual Home Assistant tablet/WebView.
