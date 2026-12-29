# Lokio Climate Card — v0.4.7-beta.5

See [configuration](docs/CONFIGURATION.md) for all settings.

## Diagnostic modes

- `svg`: legacy alternative renderer.
- `canvas`: default; persistent Canvas 2D element, fixed graph height, incremental label updates. Native gradient fades, CSS-pixel strokes, DPR-aware bitmap sizing (cap 3), ResizeObserver redraw. No CSS masks or filters. Horizontal fade stops for both the metric line and ordinary area fill: 0, 0.085, 0.915, 1 (transparent edges, full opacity across the central 83%). The vertical mask remains at 0, 0.65, 1. Activity shading, target line and legacy SVG are unchanged.
- `hidden`: same history requests and graph calculations, constant empty placeholder; no graph drawing or label updates.

Room/configuration changes may still rebuild the card. No theme changes. Android WebView behavior requires device testing.

- `disabled`: no history requests, graph calculations or periodic graph refresh; constant empty placeholder.
- Registered build: `customElements.get("lokio-climate-card").version`.
