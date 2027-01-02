# Changelog

## 1.0.0

- Prevent time label collisions on narrow cards by measuring their rendered widths and adapting their positions to the available axis space.
- Preserve the first-label inset next to the vertical scale when space permits; skip only labels that cannot fit. Restore labels when the card becomes wider.
- Share the responsive axis between Canvas and SVG without changing history intervals, graph geometry, activity or smoothing.
- First stable release of the combined Canvas/SVG, floor-heating and full-width header features from 0.4.8-beta.2.
- Condense README into a description, changelog, commented configuration and parameter table.
- Add four regression tests for mobile time-label layout, varying widths, resizing and renderer parity.

## 0.4.8-beta.2

- Give the room header and device indicators a full-width top row, with the indicators right-aligned above the target controls. Preserve separate layout tracks for the room status and devices so they cannot paint over each other.
- Increase target temperature button width by 50% (38 to 57 px) without changing their height or graph width.
- Keep both graph renderers, data/history logic and the four diagnostic modes unchanged.

## 0.4.8-beta.1

- Merge the 0.4.7-beta.5 Canvas/diagnostic changes from dev with the underfloor-heating changes from main.
- Preserve Canvas as the default, 8.5% horizontal fades, existing SVG and hidden/disabled diagnostic modes.
- Render dedicated floor activity intervals in both Canvas and SVG with the same area clipping and timeline.
- Add optional underfloor heating devices (switch/climate) beside the radiator, with configurable MDI icon and optional current temperature beneath it. Device taps open Home Assistant More Info.
- Add a dedicated floor-temperature sensor metric with the existing graph and long-press behavior. Prefer an explicit numeric sensor; otherwise use the floor climate entity’s current_temperature attribute, including historical attribute changes.
- Add optional floor-only activity shading, clipped below the floor temperature line. Other device overlays and the main thermostat setpoint are excluded from this metric.
- Keep existing rooms and graphs unchanged, load floor history on demand, and wrap the sensor row on narrow cards with floor temperature.
- Add regression tests and configuration examples.
- Add integrated floor/Canvas/diagnostic regression tests.

## 0.4.7

- Add optional underfloor heating devices (switch/climate) beside the radiator, with configurable MDI icon and optional current temperature beneath it. Device taps open Home Assistant More Info.
- Add a dedicated floor-temperature sensor metric with the existing graph and long-press behavior. Prefer an explicit numeric sensor; otherwise use the floor climate entity’s current_temperature attribute, including historical attribute changes.
- Add optional floor-only activity shading, clipped below the floor temperature line. Other device overlays and the main thermostat setpoint are excluded from this metric.
- Keep existing rooms and graphs unchanged, load floor history on demand, and wrap the sensor row on narrow cards with floor temperature.
- Add regression tests and configuration examples.

## 0.4.7-beta.5

- Halve Canvas horizontal edge fading from 17% to 8.5% of graph width per side (gradient stops 0.085 and 0.915), for the metric line and ordinary area fill.
- Keep Canvas as the default. Preserve vertical fading, activity shading, target lines, stroke widths, colors, DPR sizing, layout, and legacy SVG rendering.
- Add regression assertions for both Canvas edge gradients and unchanged SVG/vertical fade stops.

## 0.4.7-beta.4

- Make Canvas the default; retain SVG and diagnostic modes.
- Restore edge and bottom fading with Canvas gradients and bitmap compositing.
- Use CSS-pixel stroke widths and DPR-aware sizing with resize redraw.
- Beta.4 visual changes require Android device testing.

## 0.4.7-beta.3

- Add disabled renderer for diagnostics without history requests, graph calculations or refresh timer.
- Expose registered component version via static getter.
- Retain SVG default and existing hidden/canvas modes.

## 0.4.7-beta.2

- Keep Canvas mounted during history updates and patch graph labels in place.
- Add hidden renderer diagnostic: compute history and graph data without painting or changing graph DOM.
- Fix graph container height in diagnostic modes; SVG default unchanged.

## 0.4.7-beta.1

- Add opt-in `graph.renderer: canvas` for diagnosing Android WebView SVG rendering artifacts.
- Keep SVG as the default. Canvas uses the existing history and interpolation, draws native lines and clipped activity shading, and omits SVG edge masks during the beta.
- Keep dashboard geometry and configuration compatible with 0.4.6. Android behavior is not yet verified.

## 0.4.6

- Replace Catmull–Rom with time-aware, shape-preserving PCHIP interpolation to prevent loops and artificial extrema on irregular sensor histories.
- Preserve the smoothing setting, flat segments, rolling timeline and activity clipping.

## 0.4.5

- Extend the confirmed current sensor value horizontally to the present after varying history, without stretching timestamps or smoothing the flat tail.
- Retain the known start-of-window value when available. Preserve activity timing and target lines.

## 0.4.4

- Use the same rolling `hours_to_show` time window for every metric, activity overlay and target line. Do not stretch sparse sensor history.
- Preserve activity detection, graph geometry and caching.

## 0.4.3

- Fix duplicate whole-hour time labels on short graph intervals by switching to minute precision when needed.
- Generate timeline labels from the actual plotted time range, retaining whole local hours for longer intervals where possible; limit labels to distinct minute positions.
- Raise only the lower edge of the SVG plot by 6 px to leave space for the time labels; preserve its upper edge and move the lower Y-axis label with the plot.
- Preserve the 0.4.2 mask fix and existing YAML settings.

## 0.4.2

- Fix invisible perfectly horizontal sensor paths: use explicit SVG viewport mask bounds instead of the zero-height path bounding box. Preserve edge fading and activity fill.

## 0.4.1

- Fix graphs with a single or absent Recorder sample when the sensor has a known, unchanged numeric state.
- Draw a horizontal line only over the confirmed unchanged interval, using the current HA state and its `last_changed` timestamp.
- Preserve the configured time window, activity fill, target line, and all 0.4.0 cache optimizations. No new configuration is needed.

## 0.4.0

- Performance: retain the room DOM, sensor controls and listeners when HA state changes; update only changed labels, classes and icons.
- Cache graph markup and prepared sensor points; ignore HA updates unrelated to the visible card.
- Cache sensor and activity histories per entity and data type; share requests across rooms and across HRV/target roles.
- Respect `graph.refresh_seconds`: incremental Recorder refresh with a 120-second overlap, periodic complete-window reconciliation, and immediate live updates.
- Keep cached data on request failure, retry with backoff, and prevent stale asynchronous results from replacing another room or configuration.
- Compact identical device snapshots and target setpoints into transitions, preserving continuous activity shading, real OFF periods and sensor detail.
- Keep temperature/humidity setpoints metric-specific, prevent a hidden setpoint from stretching automatic graph scale, and treat null targets as unavailable.
- Keep a known OFF mode through transient unavailable climate readings.
- Preserve the 0.3.37 layout, stacking context, touch behavior and existing YAML configuration. No new required settings or debug/export code.
- Add dependency-free automated regression tests and update configuration documentation.

## 0.3.37
- Isolated card stacking context to prevent sensor controls appearing above external popups.
- Preserved sensor touch priority over the graph.
- Synchronized root and dist JavaScript builds, including activity history loading.

## 0.3.36
- Fixed activity history loading after the debug code was removed from the 0.3.35 release.
- Restored the history API helper used by AC, radiator, HRV and target-temperature activity layers.
- Activity fill is now rendered again without restoring any debug/export functionality.


## 0.3.35

- Removed the temporary HRV history debug exporter and all related debug UI/code.
- Updated README with current release information and complete configuration examples.
- Kept the activity-fill continuity fix from 0.3.34: adjacent active history intervals are rendered as continuous areas without false visual gaps.

## 0.3.34
- Fixed activity fill rendering: consecutive history samples with the same active state are merged into continuous SVG intervals.
- Prevented fractional-pixel seams between adjacent activity rectangles from appearing as false interruptions.
- No changes to activity state detection: climate activity still uses `hvac_mode`/entity state, with `hvac_action` only assisting color selection for composite modes.

# Changelog

## 0.4.7-beta.5

- Halve Canvas horizontal edge fading from 17% to 8.5% of graph width per side (gradient stops 0.085 and 0.915), for the metric line and ordinary area fill.
- Keep Canvas as the default. Preserve vertical fading, activity shading, target lines, stroke widths, colors, DPR sizing, layout, and legacy SVG rendering.
- Add regression assertions for both Canvas edge gradients and unchanged SVG/vertical fade stops.


## 0.3.31

- Activity shading for climate entities is now driven by the climate state (`hvac_mode`) rather than `hvac_action`.
- `hvac_action: idle` no longer creates artificial gaps while the climate remains in an active mode.
- Composite modes such as `auto` and `heat_cool` use the last real `hvac_action` only to choose the activity color.
- Transient `unknown` / `unavailable` climate history rows keep the previous active mode instead of breaking the activity band.
- Explicit `hvac_mode: off` still ends the activity interval.
- Updated documentation to describe the new climate activity logic.

## 0.3.30

- Fixed activity shading so climate devices follow their stable operating mode instead of treating normal `hvac_action: idle` duty-cycle periods as device shutdowns.
- Activity history is cached independently per room.
- Target-temperature history and activity rendering continue to use the selected room cache.

## 0.3.28

- Shifted the first time-axis label farther right when `graph.vertical_axis.show: true`.
- Improved automatic Y-axis scaling: isolated extreme samples no longer flatten the useful graph range.
- Auto scaling uses the central 90% of values when at least 20 samples are available; source graph points and Min/Max extrema remain unchanged.
- Explicit `graph.vertical_axis.min` / `max` values still take absolute priority.

## 0.3.27

- Shifted the first time-axis label to the right when `graph.vertical_axis.show: true`, preventing overlap with the lower Y-axis label.

## 0.3.26

- Target setpoint line is now metric-aware.
- The climate `temperature` setpoint is drawn only on the temperature graph.
- The target line is hidden on CO2 and other non-temperature/non-humidity graphs.
- If the room climate entity exposes a numeric `humidity` attribute, its historical target humidity is drawn on the humidity graph.
- Target temperature and target humidity share the existing `graph.activity.target_temperature` styling settings.

## 0.3.25

- Fixed target-temperature line visibility: it is now rendered as the final SVG layer, above the sensor graph and activity fills.
- Removed the edge mask from the target-temperature line to avoid SVG masking/render-order issues.

## 0.3.24

- Fixed target-temperature line disappearing when multiple rooms are configured.
- Target line now reads the selected room's own cached activity history instead of a shared active buffer.
- Added a live setpoint fallback so the target line is drawn even when Recorder returns no historical temperature attribute rows.
- Included the live setpoint in Y-axis range calculation.

## 0.3.23

- Fixed target-temperature history when switching between multiple rooms.
- Activity/target history is now cached independently per room instead of using one shared global buffer.
- Activity requests for one room no longer block another room, removing a race that could leave the target-temperature line missing.
- Reuses cached activity history immediately when returning to a room.


## 0.3.22

- Added optional fixed vertical graph scale via `graph.vertical_axis.min` and `max`.
- Added `graph.vertical_axis.show` to show/hide the two Y-axis labels.
- Vertical-axis labels use the same typography as the horizontal time scale.

## 0.3.21

- Added a historical target-temperature setpoint line to activity mode.
- The setpoint line is shown only while `graph.activity.enabled: true`, so disabling activity mode also disables its history request and rendering.
- Target history is read from the room's main `climate` entity `temperature` attribute and drawn as a step line.
- Added `graph.activity.target_temperature.enabled`, `color`, `line_width`, and `opacity`.
- Default target-temperature color is green (`#66bb6a`) to remain distinct from cooling blue and heating orange.
- Target values participate in the graph Y range when the line is enabled, preventing the setpoint from being clipped outside the visible chart.

## 0.3.20

- Activity shading is now clipped to the sensor graph area instead of filling the full graph height.
- Active-device colors fill only the area below the sensor line, matching the Home Assistant area-graph style more closely.
- The regular sensor gradient remains disabled while `graph.activity.enabled: true`.

## 0.3.18

- Fixed activity bands not appearing reliably after dashboard/card initialization.
- Activity bands are now rendered above the sensor area fill and below the graph line for better visibility.
- Added HRV activity history and shading via `graph.activity.hrv`.
- `ac`, `radiator`, and `hrv` activity sources support both `switch` and `climate`.
- Added climate-state fallback when historical `hvac_action` is missing.

## 0.3.17

- AC activity shading now supports both `switch` and `climate` entities. Switch activity uses `on` intervals; climate activity uses historical `hvac_action`.
- Radiator activity shading now supports both `switch` and `climate` entities. Climate radiators are shaded only while `hvac_action` is `heating`.
- Added a dedicated optional `hrv` room entity with its own device icon, color overrides and state maps.
- Added `hrv_icon`, `hrv_color`, `hrv_icons` and `hrv_colors`.
- Updated public examples and documentation.

## 0.3.16

- Added optional Home Assistant-style graph background shading for AC and radiator operation.
- Added `graph.activity.enabled` master switch; default is `false`, so no extra activity history requests are made unless explicitly enabled.
- AC shading uses historical `hvac_action` (`cooling`, `heating`, `drying`, `fan`) and radiator shading uses `on` intervals.
- Added per-device enable switches, opacity settings and optional activity colors.
- Activity history is refreshed using the existing `graph.refresh_seconds` interval and cached separately from the selected sensor history.

## 0.3.15

- Restored sensor buttons to their original 25 px touch height.
- Moved the sensors layer above the graph so the graph can no longer intercept sensor taps.
- Removed the enlarged invisible sensor touch extension introduced in 0.3.14.

## 0.3.14

- Expanded the sensor touch target downward by 16 px without moving the visible icon or text.
- Slightly widened the invisible touch target for more reliable mobile taps.

All notable changes to Lokio Climate Card are documented here.


## 0.3.13

- Added `room_columns` to configure the number of room selector buttons per row.
- Default remains 4 columns. Values are clamped to 1–8.

## 0.3.12

- Prepared the project for a public GitHub repository and HACS custom-repository installation.
- Replaced private/example-specific Home Assistant entity IDs with neutral public examples.
- Added HACS validation and JavaScript syntax-check GitHub Actions.
- Added `.gitignore`, `CONTRIBUTING.md`, `SECURITY.md` and GitHub issue templates.
- Expanded README and installation documentation for GitHub Releases and HACS.
- No intended functional UI behavior changes from 0.3.11.

## 0.3.11

- Packaged the existing card as a documented project with README, examples and configuration/install documentation.

## 0.3.10

- Shifted the left-most time-scale label slightly to the right.

## 0.3.9

- Enlarged sensor touch targets and improved pointer handling on touch devices.
- Adjusted the left Min label position.

## 0.3.8

- Restored stable graph behavior and added configurable smoothing and whole-hour time labels.
