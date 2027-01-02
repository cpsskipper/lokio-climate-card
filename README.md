# Lokio Climate Card

Standalone multi-room climate card for Home Assistant dashboards.

**Current development version: 0.4.8-beta.2**

Lokio Climate Card combines room selection, climate state, temperature/humidity/CO₂ sensors, target-temperature controls, device status and a Recorder history graph in one custom card. Selected room and graph metric are stored locally in the browser, so no helper entities or synchronization automation are required.

## Features

- multiple rooms in one card;
- room selector automatically hidden when only one room is configured;
- browser-local selected room and graph metric;
- temperature, humidity, CO₂ and optional floor-temperature sensors, plus custom sensor definitions;
- tap a sensor to switch the graph, hold for Home Assistant `more-info`;
- built-in Recorder history graph with Min/Max, smoothing and time labels;
- optional Home Assistant-style graph activity shading for AC, radiator and HRV, plus dedicated underfloor heating shading on the floor-temperature graph (`switch` or `climate`);
- target-temperature controls, optionally hidden per room;
- separate AC, radiator, underfloor heating and HRV/ventilation device indicators, aligned on the right of the full-width header;
- 57 px wide target-temperature buttons (38 px high), positioned below the device indicators;
- fixed or state-dependent MDI icons and colors;
- lazy in-memory history cache, shared entity requests and incremental Recorder refreshes;
- no `input_select` helpers required;
- no `button-card`, `mini-graph-card`, `config-template-card` or `card-mod` dependency.

## Install with HACS as a custom repository

1. Publish this repository on GitHub as a **public** repository named `lokio-climate-card`.
2. In Home Assistant open **HACS → Dashboard**.
3. Open the HACS menu and choose **Custom repositories**.
4. Add `https://github.com/<github-username>/lokio-climate-card` and select category **Dashboard**.
5. Open **Lokio Climate Card** in HACS and click **Download**.
6. Reload the browser after installation.

HACS should register the dashboard resource automatically. If you manage Lovelace resources manually, use:

```yaml
url: /hacsfiles/lokio-climate-card/lokio-climate-card.js
type: module
```

See [`docs/INSTALLATION.md`](docs/INSTALLATION.md) for GitHub release and manual installation instructions.

## Minimal configuration

```yaml
type: custom:lokio-climate-card
storage_key: living_room_climate
room_columns: 4  # Number of room buttons per row (1–8)

rooms:
  - id: living_room
    name: Living room
    climate: climate.living_room
    sensors:
      temperature: sensor.living_room_temperature
      humidity: sensor.living_room_humidity
    ac: climate.living_room_ac
    radiator: switch.living_room_radiator
    hrv: switch.living_room_hrv
    target_temperature_visible: true
```

All entity IDs above are examples. Replace them with entities from your Home Assistant instance.

## Experimental Canvas renderer (beta)

Canvas 2D remains the default in beta.5. To select it explicitly:

```yaml
graph:
  renderer: canvas
```

All existing history, scaling, smoothing, activity shading and target-line settings still apply. Canvas uses native gradients and bitmap compositing for edge and bottom fading, CSS-pixel stroke widths and device-pixel-ratio sizing (capped at 3). Beta.5 halves the horizontal fade zone from 17% to 8.5% of the graph width at each edge, for both the temperature/metric line and the ordinary area fill. Vertical fading, activity shading, target lines and legacy SVG are unchanged. Beta.4 Canvas passed the tablet test without rendering artifacts; the merged beta build still requires device testing. To revert, use `renderer: svg`.

## Recommended graph configuration

```yaml
graph:
  hours_to_show: 24
  points: null
  smoothing: 0
  time_labels: 5
  line_width: 2
  show_extrema: true

  # Optional fixed vertical scale. `show` controls only the labels.
  vertical_axis:
    show: false
    min: null
    max: null

  refresh_seconds: 300

  # Optional. Disabled by default, so it adds no extra history requests unless enabled.
  activity:
    enabled: false
```

`points: null` uses all available Recorder state changes after the card's built-in cleanup. Increasing `points` cannot create measurements that are not present in Recorder.

Omit `vertical_axis.min` and `vertical_axis.max` (or use `null`) to keep automatic scaling for temperature, humidity and CO₂. A fixed range applies to every metric.

`smoothing: 0` draws the unsmoothed line. Values from `0.1` to `0.25` provide light smoothing; `1` is full shape-preserving PCHIP smoothing. All levels preserve time order, sample extrema and flat segments. `time_labels: 0` hides the time scale. For long intervals, labels use whole local hours where possible; for short intervals, they use minutes (for example 09:26, 09:46, 10:06, 10:26 for a one-hour graph). All metrics share the rolling `hours_to_show` window ending at the current time; sparse history is not stretched. A confirmed unchanged current sensor value continues horizontally to the present; unavailable values are not extrapolated. `vertical_axis.min` and `vertical_axis.max` set a fixed Y range; `vertical_axis.show` shows or hides the two Y-axis labels.

### Performance and history refresh

Version 0.4.0 changes the way the card updates, without requiring any new YAML options:

- The displayed sensor and climate values update immediately from Home Assistant's live state. The room's existing DOM and touch handlers are retained while its values change.
- History is loaded on demand for the selected room/metric, then cached in memory per entity and data type. Returning to a previously visited graph can display its cached history immediately.
- If the same climate entity is used for HRV and the target setpoint, or in several rooms, the card reuses the same cache and in-flight request.
- `refresh_seconds` (default 300, minimum 30) controls how often Recorder is refreshed, rather than refetching the whole window after every state change.
- After the first full-window request, regular requests fetch only the recent tail with a 120-second overlap. A full-window reconciliation occurs on the next refresh after an hour; a longer inactive period can also require a full refresh. This is intended to recover delayed Recorder writes.
- Live changes are appended while requests are running; a failed refresh retains the last cached history and backs off before retrying.
- Repeated identical device snapshots and setpoints are compressed into transitions. Sensor history keeps its measurements and the same optional point limit/smoothing settings. The graph model is regenerated only when its input or rolling time window changes.

The history cache exists only for the lifetime of the card instance, not in localStorage. Reloading the dashboard starts a new cache. Activity mode still requires additional history for configured devices, but disabled features do not make those requests.

For normal use, keep `refresh_seconds: 300`. You may lower it if historical corrections need to appear sooner or raise it to reduce Recorder queries; current sensor values and live activity remain responsive either way.

### Sensors with an unchanged value

Recorder stores state changes, so an unchanged sensor might have just one recorded value for the whole graph period. Version 0.4.1 uses the current numeric state and its `last_changed` timestamp to draw a horizontal line over the known unchanged interval. The line can cover the full period if the value has not changed since before the window began. Missing or unavailable values do not produce a fabricated line. Version 0.4.2 uses explicit SVG viewport mask bounds so a perfectly horizontal sensor line remains visible even with a zero-height geometric bounding box. This also allows the existing activity fill and setpoint line to be displayed for a constant temperature, humidity or CO₂ sensor.

### Device activity shading

Activity mode is disabled by default. When enabled, the card requests additional Recorder history for configured AC/radiator/HRV activity and for the main climate target-temperature setpoint, then paints active intervals behind the sensor graph and draws the target setpoint as a step line.

```yaml
graph:
  activity:
    enabled: true
    ac:
      enabled: true
      opacity: 0.12
    radiator:
      enabled: true
      opacity: 0.12
    floor_heating:
      enabled: true
      opacity: 0.12
      color: "#ff9d45"
    hrv:
      enabled: true
      opacity: 0.10
    target_temperature:
      enabled: true
      color: "#66bb6a"
      line_width: 1.2
      opacity: 0.95
```

`ac`, `radiator` and `hrv` may each point to either a `switch` or a `climate` entity. For a switch, only `on` intervals are shaded. For climate entities, the entity state (HVAC mode) takes priority: an explicit `off` ends activity; `hvac_action: idle` does not end an active mode. For composite modes such as `auto` and `heat_cool`, the last real action can select the activity color. Transient missing/unknown/unavailable values carry forward the known mode, including OFF, where possible. If activity mode is disabled, these extra history requests and activity layers are not used.

Activity colors are clipped below the selected sensor line; the ordinary gradient fill is not drawn at the same time. Consecutive identical states are combined before drawing so dense Recorder snapshots cannot create artificial seams or gaps.

While activity mode is enabled, the card draws a metric-aware climate setpoint step line. On the temperature graph it uses the room climate entity's `temperature` attribute. On the humidity graph it uses the `humidity` attribute only when that attribute is exposed by the climate entity. No setpoint line is drawn on CO2 or other sensor graphs. The line is enabled by default inside activity mode and uses green (`#66bb6a`) by default. Configure it with `activity.target_temperature.enabled`, `color`, `line_width`, and `opacity`.

Optional AC colors are `on_color`, `cooling_color`, `heating_color`, `drying_color` and `fan_color`. `on_color` is used when `ac` is a switch. `activity.radiator.color` is used for both switch `on` intervals and climate `heating` intervals. HRV colors can be customized with `on_color`, `fan_color`, `cooling_color` and `heating_color`.

## Underfloor heating (v0.4.8-beta.1)

See also [examples/floor-heating.yaml](examples/floor-heating.yaml) for a complete two-room example.

Add these options to an existing room:

```yaml
floor_heating: climate.living_room_floor
floor_heating_icon: mdi:heating-coil
floor_heating_temperature_sensor: sensor.living_room_floor_temperature
floor_heating_temperature_visible: true
```

- `floor_heating` accepts a `switch.*` or `climate.*` entity. The device button appears next to the radiator, orange when on and grey when off; tap it to open the device's More Info dialog.
- `floor_heating_icon` overrides the default MDI icon.
- `floor_heating_temperature_sensor` is the preferred source for the real floor temperature. If omitted with a climate device, its `current_temperature` attribute is used instead (check that your thermostat exposes floor temperature rather than room air temperature). A switch without a temperature source displays only the device button.
- `floor_heating_temperature_visible: false` hides the small temperature under the device button only. The dedicated floor-temperature sensor remains visible in the sensor row. Tap the sensor or its icon to select the floor history graph; hold to open its source entity. The optional fourth sensor can wrap to a second row on narrow cards.
- To customize the floor sensor's own icon, graph color or precision, use `sensors.floor_temperature` in the same room, with the regular extended sensor syntax. If both temperature entity settings are provided, `floor_heating_temperature_sensor` takes precedence for the source.

To shade periods of underfloor heating on its graph, enable activity mode:

```yaml
graph:
  activity:
    enabled: true
    floor_heating:
      enabled: true
      opacity: 0.20
      color: "#ff9d45"
```

Only floor-heating intervals are shaded on the floor-temperature graph, below the temperature line. Both Canvas (default) and SVG show the same clipped overlay. AC, radiator and HRV activity and the main room setpoint are not displayed on this graph. The floor overlay follows switch `on` or climate `heat`, `auto`, `heat_cool` modes; an explicit `off` ends activity, but `hvac_action: idle` does not. This represents enabled mode, not necessarily actual electrical consumption. Floor history is loaded only when its graph is selected; rooms without floor configuration work as before. Global `activity.enabled: false` restores the ordinary gradient fill and disables activity requests.

## Full room example

```yaml
- id: living_room
  name: Living room
  climate: climate.living_room

  sensors:
    temperature:
      entity: sensor.living_room_temperature
      icon: mdi:thermometer
      color: "#ff9d45"
      precision: 1
    humidity:
      entity: sensor.living_room_humidity
      icon: mdi:water-percent
      color: "#4fc3f7"
      precision: 0
    co2:
      entity: sensor.living_room_co2
      icon: mdi:molecule-co2
      color: "#66bb6a"
      precision: 0

  ac: climate.living_room_ac
  radiator: switch.living_room_radiator
  hrv: switch.living_room_hrv
  reason: input_text.living_room_climate_reason
  target_temperature_visible: true
```

The short sensor syntax is also supported:

```yaml
sensors:
  temperature: sensor.living_room_temperature
  humidity: sensor.living_room_humidity
  co2: sensor.living_room_co2
```

## Device icons and colors

Fixed values:

```yaml
ac_icon: mdi:air-conditioner
ac_color: "#4fc3f7"
radiator_icon: mdi:radiator
radiator_color: "#ff9d45"
hrv_icon: mdi:air-filter
hrv_color: "#4fc3f7"
```

State-dependent values:

```yaml
ac_icons:
  "on": mdi:fan
  "off": mdi:fan-off
  cool: mdi:snowflake
  heat: mdi:radiator

ac_colors:
  "on": "#4fc3f7"
  "off": "#9aa0a6"
  cool: "#2196f3"
  heat: "#ff9d45"

radiator_icons:
  "on": mdi:radiator
  "off": mdi:radiator

radiator_colors:
  "on": "#ff9d45"
  "off": "#9aa0a6"

hrv_icons:
  "on": mdi:air-filter
  "off": mdi:air-filter
hrv_colors:
  "on": "#4fc3f7"
  "off": "#9aa0a6"
```

Fixed `ac_icon`/`ac_color` values take priority over the state maps. Radiator and HRV options behave the same way.

## Complete example

The following example enables the time axis, vertical axis, activity shading, target setpoint line, and all four device types, with both `climate` and `switch` entities.

```yaml
type: custom:lokio-climate-card
storage_key: main_climate
room_columns: 4
reset_metric_on_room_change: false

graph:
  hours_to_show: 24
  points: 120
  smoothing: 0.1
  time_labels: 5
  line_width: 1
  show_extrema: true
  vertical_axis:
    show: true
    min: null
    max: null
  activity:
    enabled: true
    target_temperature:
      enabled: true
      color: "#00BFFF"
      line_width: 1
      opacity: 0.4
    ac:
      enabled: true
      opacity: 0.12
    radiator:
      enabled: true
      opacity: 0.12
    floor_heating:
      enabled: true
      opacity: 0.12
      color: "#ff9d45"
    hrv:
      enabled: true
      opacity: 0.12

rooms:
  - id: living_room
    name: Living room
    climate: climate.living_room
    sensors:
      temperature: sensor.living_room_temperature
      humidity: sensor.living_room_humidity
      co2: sensor.living_room_co2
    ac: climate.living_room_ac
    ac_icon: mdi:snowflake
    radiator: switch.living_room_radiator
    radiator_icon: mdi:radiator
    floor_heating: climate.living_room_floor
    floor_heating_icon: mdi:heating-coil
    floor_heating_temperature_sensor: sensor.living_room_floor_temperature
    floor_heating_temperature_visible: true
    hrv: switch.living_room_hrv
    hrv_icon: mdi:fan
    reason: input_text.living_room_climate_reason
    target_temperature_visible: true

  - id: bedroom
    name: Bedroom
    climate: climate.bedroom
    sensors:
      temperature: sensor.bedroom_temperature
      humidity: sensor.bedroom_humidity
    ac: climate.bedroom_ac
    radiator: climate.bedroom_radiator
    floor_heating: switch.bedroom_floor
    floor_heating_temperature_sensor: sensor.bedroom_floor_temperature
    floor_heating_temperature_visible: false
    target_temperature_visible: true

  - id: ventilation
    name: Ventilation
    climate: climate.ventilation
    sensors:
      temperature: sensor.ventilation_temperature
      humidity: sensor.ventilation_humidity
    hrv: climate.ventilation
    hrv_icon: mdi:fan
    target_temperature_visible: false
```

For a single-room card, simply configure one item under `rooms`; the room selector is hidden automatically.

## Local UI state

The card stores only the selected room and selected graph metric in browser `localStorage`. The key is scoped by the Home Assistant user and `storage_key`.

Use a different `storage_key` for each independent card instance:

```yaml
storage_key: first_floor
```

## Tap and hold behavior

- header tap → `more-info` for the room climate entity;
- header hold → `more-info` for `reason`, when configured;
- sensor tap → select that metric for the graph;
- sensor hold → sensor `more-info`;
- AC/radiator/floor heating/HRV tap → device `more-info`;
- target arrows → change the target temperature by 0.5 °C.

Sensor controls use their normal visual touch area and are kept above the graph layer so the graph cannot intercept sensor taps.

## Documentation

- [`docs/INSTALLATION.md`](docs/INSTALLATION.md) — GitHub, HACS and manual installation;
- [`docs/CONFIGURATION.md`](docs/CONFIGURATION.md) — configuration reference;
- [`examples/full-example.yaml`](examples/full-example.yaml) — fully commented multi-room example;
- [`examples/one-room.yaml`](examples/one-room.yaml) — single-room example;
- [`examples/custom-icons.yaml`](examples/custom-icons.yaml) — icon/color customization;
- [`CHANGELOG.md`](CHANGELOG.md) — release history.

## Repository structure

```text
lokio-climate-card/
├── .github/
│   ├── ISSUE_TEMPLATE/
│   └── workflows/validate.yaml
├── dist/
│   └── lokio-climate-card.js
├── docs/
│   ├── CONFIGURATION.md
│   └── INSTALLATION.md
├── examples/
│   ├── custom-icons.yaml
│   ├── diagnostic-disabled.yaml
│   ├── diagnostic-hidden.yaml
│   ├── floor-heating.yaml
│   ├── full-example.yaml
│   └── one-room.yaml
├── tests/
│   └── history.test.cjs
├── .gitignore
├── CHANGELOG.md
├── CONTRIBUTING.md
├── LICENSE
├── README.md
├── SECURITY.md
├── TECHNICAL_SPEC.md
├── example-card.yaml
├── example_2.md
├── hacs.json
├── lokio-climate-card.js
└── package.json
```

## Development checks

With Node.js 22 or later, run `npm run check` to validate both JavaScript copies and run the dependency-free automated history, graph and UI-update regression tests. No Home Assistant credentials or real history files are needed.

## License

MIT. See [`LICENSE`](LICENSE).

### Activity graph fill

> When activity mode is enabled, activity colors are clipped to the area below the selected sensor graph line; they do not fill the entire graph height.

## Activity shading

When `graph.activity.enabled: true`, climate activity is determined primarily from the climate entity state (`hvac_mode`). This avoids false gaps caused by short `hvac_action: idle` periods between heater/compressor cycles. For `auto` and `heat_cool`, `hvac_action` is used only to select the activity color; it is not treated as an on/off signal.

### Beta 2 diagnostic modes

`graph.renderer: canvas` retains the canvas element across history updates and patches labels in place. `graph.renderer: hidden` computes history, paths and activity data but mounts only a constant empty graph placeholder, without drawing or updating graph labels. Both modes retain the 155px graph container. Test hidden first, then canvas, keeping the dashboard unchanged.

### Diagnostic modes

`graph.renderer: disabled` skips history requests, graph calculations and the graph refresh timer while retaining the card layout. `hidden` still processes history. Verify the registered build in the browser console with `customElements.get("lokio-climate-card").version` (expected `0.4.8-beta.2`). Canvas is the default.
