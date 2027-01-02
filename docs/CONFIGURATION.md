# Configuration reference

## Top-level options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `type` | string | — | Must be `custom:lokio-climate-card` |
| `storage_key` | string | `default` | Browser-local state namespace |
| `reset_metric_on_room_change` | boolean | `true` | Reset graph metric to temperature when changing room |
| `room_columns` | integer | `4` | Room buttons per row (1–8) |
| `graph` | object | — | Graph options |
| `rooms` | array | — | Room definitions; at least one required |

## Graph

```yaml
graph:
  renderer: canvas
  hours_to_show: 24
  points: null
  smoothing: 0
  time_labels: 5
  line_width: 2
  show_extrema: true
  vertical_axis:
    show: false
    min: null
    max: null
  refresh_seconds: 300
  activity:
    enabled: false
    ac:
      enabled: true
      opacity: 0.12
    radiator:
      enabled: true
      opacity: 0.12
      color: "#ff9d45"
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

| Option | Description |
| --- | --- |
| `renderer` | `canvas` (default) or `svg` / `hidden` / `disabled`. Disabled skips history requests, graph calculations and the refresh timer. Hidden computes graph data without drawing or updating labels; canvas retains its DOM element across history updates. Canvas uses native gradients and bitmap compositing for edge and bottom fading, CSS-pixel stroke widths and DPR-aware sizing (up to 3). The horizontal fade covers 8.5% of the graph width per side for the metric line and ordinary area fill. The vertical fade, activity shading, target line and legacy SVG are unchanged. |
| `hours_to_show` | Rolling history window in hours ending at the current time, shared by all metrics; confirmed unchanged values extend to the present |
| `points` | Optional maximum number of source points; `null` keeps all available points |
| `smoothing` | Shape-preserving PCHIP smoothing from `0` (linear) to `1` (full); no time reversal or overshoot |
| `time_labels` | Maximum number of time labels (0–8); `0` hides the time scale. Short intervals use minute precision; longer intervals use whole local hours where possible. Labels automatically adapt to measured axis width to prevent overlap; narrow cards can show fewer than requested. |
| `line_width` | Graph line width |
| `show_extrema` | Show Min/Max values and times |
| `vertical_axis.show` | Show the vertical scale labels |
| `vertical_axis.min` | Fixed minimum of the graph Y scale |
| `vertical_axis.max` | Fixed maximum of the graph Y scale |
| `refresh_seconds` | Recorder refresh interval in seconds (default 300, minimum 30); live changes are applied immediately |
| `activity` | Optional AC/radiator/HRV and dedicated floor-heating activity shading; supports `switch` and `climate`; disabled by default |

If a sensor has not changed during the graph window, the card displays a horizontal line over the known unchanged interval based on its current numeric state and `last_changed` timestamp, even when Recorder provides only one value. Unavailable or unknown states do not create synthetic current values.

### Vertical scale

The vertical scale can use a fixed minimum and maximum. `show` only controls whether the two labels are visible; configured `min`/`max` still define the Y range when labels are hidden. The labels use the same font size as the horizontal time scale.

```yaml
graph:
  vertical_axis:
    show: true
    min: 18
    max: 28
```

If `min` and `max` are omitted or invalid, the graph keeps its automatic Y range. A valid fixed range applies to all metrics, so omit the bounds when switching between temperature, humidity and CO₂.

### History cache and refresh

History is requested on demand and cached per entity within the current card. After the initial complete time window, updates request the recent tail with a 120-second overlap. A complete-window refresh runs on the next refresh after an hour to reconcile Recorder history. Live values are appended immediately, cached data survives a temporary API failure, and shared climate entities reuse requests. No additional settings are required.

### Graph activity shading

`graph.activity.enabled` is the master switch. It defaults to `false`; while disabled, the card does not request AC/radiator/HRV/floor-heating activity history or main-climate target-temperature history.

```yaml
graph:
  activity:
    enabled: true
    ac:
      enabled: true
      opacity: 0.12
      cooling_color: "#4fc3f7"
      heating_color: "#ff9d45"
      drying_color: "#7e8ce0"
      fan_color: "#4dd0e1"
    radiator:
      enabled: true
      opacity: 0.12
      color: "#ff9d45"
    floor_heating:
      enabled: true
      opacity: 0.12
      color: "#ff9d45"
    hrv:
      enabled: true
      opacity: 0.10
      on_color: "#66bb6a"
      fan_color: "#4dd0e1"
      cooling_color: "#4fc3f7"
      heating_color: "#ffb74d"
    target_temperature:
      enabled: true
      color: "#66bb6a"
      line_width: 1.2
      opacity: 0.95
```

| Option | Default | Description |
| --- | --- | --- |
| `activity.enabled` | `false` | Enables activity history requests and graph shading |
| `activity.ac.enabled` | `true` | Enables AC shading when the room has `ac` configured |
| `activity.ac.opacity` | `0.12` | AC background opacity from `0` to `1` |
| `activity.ac.cooling_color` | `#4fc3f7` | Color for historical `hvac_action: cooling` |
| `activity.ac.heating_color` | `#ff9d45` | Color for historical `hvac_action: heating` |
| `activity.ac.drying_color` | `#7e8ce0` | Color for historical `hvac_action: drying` |
| `activity.ac.fan_color` | `#4dd0e1` | Color for historical `hvac_action: fan` |
| `activity.ac.on_color` | `#4fc3f7` | Color for `on` intervals when `ac` is a switch |
| `activity.radiator.enabled` | `true` | Enables radiator shading when the room has `radiator` configured |
| `activity.radiator.opacity` | `0.12` | Radiator background opacity from `0` to `1` |
| `activity.floor_heating.enabled` | `true` | Enables shading on the floor-temperature graph only |
| `activity.floor_heating.opacity` | `0.12` | Floor shading opacity from `0` to `1` |
| `activity.floor_heating.color` | `#ff9d45` | Floor activity shading color |
| `activity.hrv.enabled` | `true` | Enables HRV shading when the room has `hrv` configured |
| `activity.hrv.opacity` | `0.10` | HRV background opacity from `0` to `1` |
| `activity.hrv.on_color` / `fan_color` / `cooling_color` / `heating_color` | `#66bb6a` / `#4dd0e1` / `#4fc3f7` / `#ffb74d` | HRV activity colors |
| `activity.radiator.color` | `#ff9d45` | Color for switch `on` or climate `hvac_action: heating` intervals |
| `activity.target_temperature.enabled` | `true` | Draw the matching climate setpoint while activity mode is enabled: temperature on temperature graph, humidity on humidity graph when supported |
| `activity.target_temperature.color` | `#66bb6a` | Target setpoint line color |
| `activity.target_temperature.line_width` | `1.2` | Target setpoint line width |
| `activity.target_temperature.opacity` | `0.95` | Target setpoint line opacity |

The target line uses the `temperature` attribute of the room's climate entity on the temperature graph, or `humidity` on the humidity graph when the current climate entity provides a numeric target. CO₂ and other metrics do not display a target. The line is a step line, and is requested and displayed only in enabled activity mode.

AC, radiator and HRV accept both `switch` and `climate` entities. Switch shading follows `on`/`off`. Climate activity is driven primarily by the climate state (HVAC mode): explicit `off` ends an interval; `hvac_action: idle` does not end an active mode. Composite modes can use the last active action for color. Transient unknown/unavailable snapshots retain the previously known mode where possible. Climate history including attributes is shared when the same entity is used in multiple roles. Activity colors are clipped below the selected sensor graph; ordinary gradient fill is disabled in this mode.

## Room

```yaml
- id: living_room
  name: Living room
  climate: climate.living_room
  sensors:
    temperature: sensor.living_room_temperature
    humidity: sensor.living_room_humidity
    co2: sensor.living_room_co2
  ac: climate.living_room_ac
  radiator: switch.living_room_radiator
  floor_heating: climate.living_room_floor
  floor_heating_icon: mdi:heating-coil
  floor_heating_temperature_sensor: sensor.living_room_floor_temperature
  floor_heating_temperature_visible: true
  hrv: switch.living_room_hrv
  reason: input_text.living_room_climate_reason
  target_temperature_visible: true
```

Common room options:

| Option | Description |
| --- | --- |
| `id` | Unique room ID used by local UI state |
| `name` | Display name |
| `climate` | Main Home Assistant climate entity |
| `sensors` | Sensor definitions |
| `ac` | Optional AC entity (`switch` or `climate`) shown as a device icon |
| `radiator` | Optional radiator entity (`switch` or `climate`) shown as a device icon |
| `floor_heating` | Optional underfloor heating device (`switch` or `climate`); tap opens More Info |
| `floor_heating_icon` | Fixed MDI icon, default `mdi:heating-coil` |
| `floor_heating_temperature_sensor` | Numeric floor temperature sensor; takes precedence over climate current_temperature |
| `floor_heating_temperature_visible` | Boolean, default `true`; controls only the temperature under the device icon |
| `hrv` | Optional separate HRV/ventilation entity shown as a device icon |
| `reason` | Optional entity opened by holding the header |
| `target_temperature_visible` | Show/hide target-temperature controls |
| `ac_icon` / `ac_color` | Fixed AC icon/color override |
| `ac_icons` / `ac_colors` | AC icons/colors mapped by entity state |
| `radiator_icon` / `radiator_color` | Fixed radiator icon/color override |
| `radiator_icons` / `radiator_colors` | Radiator icons/colors mapped by entity state |
| `hrv_icon` / `hrv_color` | Fixed HRV icon/color override |
| `hrv_icons` / `hrv_colors` | HRV icons/colors mapped by entity state |

### Underfloor heating

For a switch, configure the corresponding measured floor-temperature sensor:

```yaml
floor_heating: switch.bedroom_floor
floor_heating_icon: mdi:heating-coil
floor_heating_temperature_sensor: sensor.bedroom_floor_temperature
floor_heating_temperature_visible: false
```

With a climate device, the explicit sensor is optional. The fallback reads the historical and current `current_temperature` attribute (not the target `temperature` attribute). Verify that it represents floor temperature. If it is unavailable, the metric displays a dash. A switch without a configured temperature source has no temperature metric.

The dedicated `floor_temperature` sensor is automatically added. It accepts regular sensor options via `sensors.floor_temperature`; an explicit `floor_heating_temperature_sensor` overrides its entity. The toggle for temperature visibility under the device button does not hide the sensor or its graph.

The device is orange during switch `on` or climate `heat`, `auto`, `heat_cool` modes, otherwise grey. With activity enabled the floor graph shows only the floor device's historical on intervals, clipped under the measured floor-temperature curve in Canvas and SVG. A climate's `idle` action does not interrupt an enabled heating mode; this is mode history, not power metering. No air-temperature target line is drawn. Neither its sensor history nor its activity history is requested until the floor graph is selected.

## Sensors

Short form:

```yaml
sensors:
  temperature: sensor.living_room_temperature
  humidity: sensor.living_room_humidity
  co2: sensor.living_room_co2
```

Extended form:

```yaml
sensors:
  temperature:
    entity: sensor.living_room_temperature
    icon: mdi:thermometer
    color: "#ff9d45"
    precision: 1
```

Extended sensor fields:

| Option | Description |
| --- | --- |
| `entity` | Home Assistant sensor entity ID |
| `icon` | Optional MDI icon override |
| `color` | Optional sensor/graph color override |
| `precision` | Optional number of decimal places |
| `unit` | Optional displayed unit override |

The built-in defaults are temperature `#ff9d45`, humidity `#4fc3f7`, CO₂ `#66bb6a`, and floor temperature `#ff9d45` (`mdi:heating-coil`).

### `room_columns`

Number of room selector buttons in one row. Default: `4`. Allowed practical range: `1`–`8`.

```yaml
room_columns: 3
```


### Activity graph fill

> When activity mode is enabled, activity colors are clipped to the area below the selected sensor graph line; they do not fill the entire graph height.


### Target temperature and humidity

When `graph.activity.enabled` and `graph.activity.target_temperature.enabled` are both true, the setpoint line follows the selected graph metric. The temperature graph uses `climate.attributes.temperature`. The humidity graph uses `climate.attributes.humidity` only when that attribute is present and numeric. CO2 and other metrics do not show a climate setpoint line.
