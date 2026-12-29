# Lokio Climate Card — beta 4

See [configuration](docs/CONFIGURATION.md) for all settings.

## Diagnostic modes

- `svg`: legacy alternative renderer.
- `canvas`: default; persistent Canvas 2D element, fixed graph height, incremental label updates. Native gradient fades, CSS-pixel strokes, DPR-aware bitmap sizing (cap 3), ResizeObserver redraw. No CSS masks or filters.
- `hidden`: same history requests and graph calculations, constant empty placeholder; no graph drawing or label updates.

Room/configuration changes may still rebuild the card. No theme changes. Android WebView behavior requires device testing.

- `disabled`: no history requests, graph calculations or periodic graph refresh; constant empty placeholder.
- Registered build: `customElements.get("lokio-climate-card").version`.
