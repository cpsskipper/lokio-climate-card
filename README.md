# Lokio Climate Card — v1.0.0

## Description

A standalone multi-room climate card for Home Assistant. Control the thermostat, switch between rooms and display live temperature, humidity, CO₂ and floor temperature with a Recorder history graph. AC, radiator, underfloor heating and ventilation indicators open Home Assistant More Info.

Tap a sensor to select its graph; hold it to open More Info. Activity mode shades historical operating intervals below the sensor curve and displays the applicable climate setpoint. Room and metric selection are saved locally. Canvas is the default renderer; SVG is also supported. No helper entities or extra frontend cards are required.

**Installation:** in HACS → Dashboard → Custom repositories, add `https://github.com/cpsskipper/lokio-climate-card` as a Dashboard repository, install Lokio Climate Card and reload the dashboard. See [installation instructions](docs/INSTALLATION.md) for manual installation and releases.

## Changelog

**v1.0.0**
- Responsive time axis: prevents overlapping labels on phones, including with the vertical scale enabled. The number of visible labels adapts to the available space.
- First stable release with the combined Canvas/SVG renderers, underfloor heating support, independently configured device indicators, wider temperature buttons and right-aligned header indicators from v0.4.8-beta.2.
- Existing configurations, graph history, smoothing and activity shading remain compatible.

[Full changelog](CHANGELOG.md)

## Full commented example

Replace entity IDs with your own. All device entities and optional sensor definitions can be omitted when not needed.

```yaml
type: custom:lokio-climate-card
storage_key: main_climate              # Local room/metric selection namespace
reset_metric_on_room_change: false     # Keep selected metric when changing rooms
room_columns: 4                        # Room buttons per row

graph:
  renderer: canvas                     # canvas | svg | hidden | disabled
  hours_to_show: 24                    # Rolling window ending now
  points: 120                          # null = all available points
  smoothing: 0.15                      # 0 = linear; 1 = full smoothing
  time_labels: 5                       # Maximum; fewer if the card is narrow
  line_width: 1                        # Sensor line width
  show_extrema: false                  # Show Min/Max values and times
  refresh_seconds: 300                 # History refresh interval (seconds)
  vertical_axis:
    show: true                         # Show upper/lower Y-axis values
    min: null                          # Auto range; set both for a fixed range
    max: null

  activity:
    enabled: true                      # Master switch for device/target history
    ac:
      enabled: true
      opacity: 0.2
      on_color: "#4fc3f7"              # Switch on
      cooling_color: "#4fc3f7"
      heating_color: "#ff9d45"
      drying_color: "#7e8ce0"
      fan_color: "#4dd0e1"
    radiator:
      enabled: true
      opacity: 0.2
      color: "#ff9d45"
    floor_heating:
      enabled: true                    # Only on floor-temperature graph
      opacity: 0.2
      color: "#ff9d45"
    hrv:
      enabled: true
      opacity: 0.2
      on_color: "#66bb6a"
      fan_color: "#4dd0e1"
      cooling_color: "#4fc3f7"
      heating_color: "#ffb74d"
    target_temperature:
      enabled: true                    # Temperature / humidity target, if available
      color: "#00BFFF"
      line_width: 1
      opacity: 0.4

rooms:
  - id: living_room                    # Unique room ID
    name: Living room
    climate: climate.living_room       # Main thermostat
    sensors:
      temperature: sensor.living_room_temperature
      humidity: sensor.living_room_humidity
      co2:                             # Extended sensor syntax
        entity: sensor.living_room_co2
        icon: mdi:molecule-co2
        color: "#66bb6a"
        precision: 0
        unit: ppm
      floor_temperature:               # Optional styling of dedicated floor metric
        entity: sensor.living_room_floor_temperature
        icon: mdi:heating-coil
        color: "#ff9d45"
        precision: 1
        unit: "°C"

    ac: climate.living_room_ac         # switch or climate
    ac_icon: mdi:snowflake             # Optional fixed icon
    # ac_color: "#4fc3f7"              # Optional fixed color in every state
    # ac_icons: {cool: "mdi:snowflake", heat: "mdi:radiator"}
    ac_colors:                         # Optional state-specific icon colors
      cool: "#2196f3"
      heat: "#ff9d45"
      "off": "#9aa0a6"

    radiator: switch.living_room_radiator
    radiator_icon: mdi:radiator
    # radiator_color: "#ff9d45"
    # radiator_icons: {"on": "mdi:radiator", "off": "mdi:radiator"}
    # radiator_colors: {"on": "#ff9d45", "off": "#9aa0a6"}

    floor_heating: climate.living_room_floor
    floor_heating_icon: mdi:heating-coil
    floor_heating_temperature_sensor: sensor.living_room_floor_temperature
    # For climate fallback, omit floor_heating_temperature_sensor and
    # sensors.floor_temperature, or use entity: climate.living_room_floor
    # with attribute: current_temperature in the extended sensor definition.
    floor_heating_temperature_visible: true  # Show temperature under device icon

    hrv: switch.living_room_hrv        # Ventilation: switch or climate
    hrv_icon: mdi:fan
    # hrv_color: "#4fc3f7"
    # hrv_icons: {"on": "mdi:fan", "off": "mdi:fan-off"}
    # hrv_colors: {"on": "#4fc3f7", "off": "#9aa0a6"}

    reason: input_text.living_room_climate_reason # Optional header long press
    target_temperature_visible: true   # Show target and +/- buttons

  - id: bedroom
    name: Bedroom
    climate: climate.bedroom
    sensors:
      temperature: sensor.bedroom_temperature
      humidity: sensor.bedroom_humidity
      floor_temperature: sensor.bedroom_floor_temperature
    floor_heating: switch.bedroom_floor
    radiator: switch.bedroom_radiator
    floor_heating_temperature_visible: false  # Sensor and graph remain visible
    target_temperature_visible: true
```

## Configuration parameters

Options use their defaults when omitted. Each room must have a unique ID, name and climate entity.

| Parameter | Default | Description |
| --- | --- | --- |
| `type` | Required | `custom:lokio-climate-card`. |
| `storage_key` | `default` | Local selection namespace; use different keys for independent cards. |
| `reset_metric_on_room_change` | `true` | Return to temperature on room change. |
| `room_columns` | `4` | Room buttons per row (1–8). |
| `rooms` | Required | List of room definitions; at least one. |
| `graph.renderer` | `canvas` | `canvas`, `svg`, `hidden` (process history without painting), or `disabled` (skip graph history and calculations). |
| `graph.hours_to_show` | `24` | History window in hours ending now (minimum 1). |
| `graph.points` | `null` | Maximum source points; null keeps all available points. |
| `graph.smoothing` | `0.15` | Shape-preserving smoothing, 0–1, without time reversal. |
| `graph.time_labels` | `4` | Maximum time labels, 0–8. Zero hides them; narrow cards automatically show fewer labels if needed. |
| `graph.line_width` | `2` | Sensor line width. |
| `graph.show_extrema` | `true` | Show Min/Max with timestamps. |
| `graph.refresh_seconds` | `300` | History refresh interval, minimum 30 seconds; live values update immediately. |
| `graph.vertical_axis.show` | `false` | Show min/max Y-axis labels. |
| `graph.vertical_axis.min`, `max` | `null`, `null` | Automatic scale; set both to fix a shared range for all metrics. |
| `graph.activity.enabled` | `false` | Enable historical device shading and setpoint history. |
| `graph.activity.ac.enabled`, `opacity` | `true`, `0.12` | AC shading and opacity (0–1). |
| `graph.activity.ac.on_color`, `cooling_color`, `heating_color`, `drying_color`, `fan_color` | `#4fc3f7`, `#4fc3f7`, `#ff9d45`, `#7e8ce0`, `#4dd0e1` | AC activity colors by operating mode. |
| `graph.activity.radiator.enabled`, `opacity`, `color` | `true`, `0.12`, `#ff9d45` | Radiator shading. |
| `graph.activity.floor_heating.enabled`, `opacity`, `color` | `true`, `0.12`, `#ff9d45` | Underfloor heating shading, restricted to the floor graph. |
| `graph.activity.hrv.enabled`, `opacity` | `true`, `0.10` | Ventilation shading. |
| `graph.activity.hrv.on_color`, `fan_color`, `cooling_color`, `heating_color` | `#66bb6a`, `#4dd0e1`, `#4fc3f7`, `#ffb74d` | Ventilation activity colors. |
| `graph.activity.target_temperature.enabled`, `color`, `line_width`, `opacity` | `true`, `#66bb6a`, `1.2`, `0.95` | Setpoint step line on temperature and, if supported, humidity graphs only. |
| `rooms[].id`, `name`, `climate` | Required | Unique ID, display name, main climate entity. |
| `rooms[].sensors` | Optional | Dict of metrics; built-in `temperature`, `humidity`, `co2`, `floor_temperature`, or custom names. |
| `rooms[].sensors.<metric>.entity`, `icon`, `color`, `precision`, `unit` | Entity ID; others automatic | Extended sensor settings, including graph color and decimal places. Short form: entity ID alone. |
| `rooms[].sensors.<metric>.attribute` | Optional | Set to `current_temperature` to read a climate entity’s measured temperature instead of its state. |
| `rooms[].ac`, `radiator`, `hrv`, `floor_heating` | Optional | Equipment entities: `switch` or `climate`. Tap indicator for More Info. |
| `rooms[].ac_icon`, `radiator_icon`, `hrv_icon` | Automatic | Fixed MDI icon overrides. |
| `rooms[].ac_color`, `radiator_color`, `hrv_color` | Automatic | Fixed device icon colors in every state. |
| `rooms[].ac_icons`, `radiator_icons`, `hrv_icons` | Automatic | State-to-icon maps. Fixed overrides take precedence. |
| `rooms[].ac_colors`, `radiator_colors`, `hrv_colors` | Automatic | State-to-color maps. Quote YAML keys such as `"on"` and `"off"`. Fixed overrides take precedence. |
| `rooms[].floor_heating_icon` | `mdi:heating-coil` | Floor device icon; orange when active, grey otherwise. |
| `rooms[].floor_heating_temperature_sensor` | Optional | Explicit measured floor sensor; overrides `sensors.floor_temperature`. Without it, a floor climate may use its `current_temperature` attribute. |
| `rooms[].floor_heating_temperature_visible` | `true` | Show temperature under the floor device icon; does not hide the sensor or graph. |
| `rooms[].reason` | Optional | Entity opened by holding the header. |
| `rooms[].target_temperature_visible` | `true` | Show target-temperature value and adjustment buttons. |

**Activity behavior:** switches use on/off history; climate devices use HVAC mode with action-based coloring for composite modes. Idle does not stop shading for an enabled mode. This represents mode history, not power metering. Activity shading replaces the ordinary gradient fill and is clipped below the metric line.

**Floor temperature:** verify that the floor climate's `current_temperature` actually measures the floor (not room air). If not, specify a real floor sensor. A switch without a temperature source displays only its device indicator.

For more details see [configuration reference](docs/CONFIGURATION.md).
