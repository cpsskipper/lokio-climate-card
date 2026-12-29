# Lokio Climate Card — beta 3

See [configuration](docs/CONFIGURATION.md) for all settings.

## Diagnostic modes

- `svg`: existing default renderer.
- `canvas`: persistent Canvas 2D element, fixed graph height, incremental label updates.
- `hidden`: same history requests and graph calculations, constant empty placeholder; no graph drawing or label updates.

Room/configuration changes may still rebuild the card. No theme changes. Android WebView behavior requires device testing.

- `disabled`: no history requests, graph calculations or periodic graph refresh; constant empty placeholder.
- Registered build: `customElements.get("lokio-climate-card").version`.
