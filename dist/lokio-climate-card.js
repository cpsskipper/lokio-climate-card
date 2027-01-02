/*
 * Lokio Climate Card
 * Standalone Lovelace climate dashboard card for Home Assistant.
 * v1.0.0
 */

const CARD_TAG = "lokio-climate-card";
const VERSION = "1.0.0";

const MODE_LABELS = {
  cool: "Охлаждение",
  heat: "Обогрев",
  idle: "Бездействие",
  off: "Выключено",
  auto: "Авто",
  dry: "Осушение",
  fan_only: "Вентиляция",
  heat_cool: "Авто",
};

const ACTION_LABELS = {
  cooling: "Охлаждение",
  heating: "Обогрев",
  idle: "Бездействие",
  off: "Выключено",
  drying: "Осушение",
  fan: "Вентиляция",
};

const PRESET_LABELS = {
  comfort: "Комфорт",
  eco: "Эконом",
  sleep: "Сон",
  away: "Нет дома",
  home: "Дома",
  boost: "Турбо",
  activity: "Активность",
  none: "Обычный",
};

const MODE_ICONS = {
  cool: "mdi:snowflake",
  heat: "mdi:radiator",
  auto: "mdi:thermostat",
  off: "mdi:power",
  dry: "mdi:water-percent",
  fan_only: "mdi:fan",
  heat_cool: "mdi:thermostat",
};

const MODE_COLORS = {
  off: "#9aa0a6",
  cool: "#4fc3f7",
  heat: "#ff9d45",
  auto: "#66bb6a",
  dry: "#7e8ce0",
  fan_only: "#4dd0e1",
  heat_cool: "#ffca5c",
};

const SENSOR_META = {
  temperature: { icon: "mdi:thermometer", color: "#ff9d45", digits: 1, fallbackUnit: "°C" },
  humidity: { icon: "mdi:water-percent", color: "#4fc3f7", digits: 0, fallbackUnit: "%" },
  co2: { icon: "mdi:molecule-co2", color: "#66bb6a", digits: 0, fallbackUnit: "ppm" },
  floor_temperature: { icon: "mdi:heating-coil", color: "#ff9d45", digits: 1, fallbackUnit: "°C" },
};

class LokioClimateCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config = null;
    this._hass = null;
    this._selectedRoomId = null;
    this._selectedMetric = "temperature";
    this._history = [];
    this._historyLoading = false;
    this._activityHistory = { ac: [], radiator: [], hrv: [], floor_heating: [], target: [] };
    this._activityHistoryRoomId = null;
    // One cache per entity and data type, shared by every room in this card.
    this._historyCache = new Map();
    this._activityHistoryByRoom = new Map();
    this._floorActivityHistoryByRoom = new Map();
    this._emptyRows = [];
    this._renderQueued = false;
    this._renderRoom = null;
    this._graphCache = null;
    this._preparedCache = null;
    this._uiSignature = null;
    this._refreshTimer = null;
    this._holdTimer = null;
    this._holdTriggered = false;
  }

  setConfig(config) {
    if (!config || !Array.isArray(config.rooms) || config.rooms.length === 0) {
      throw new Error("Lokio Climate Card: укажите хотя бы одну комнату в rooms:");
    }

    const activityConfig = config.graph?.activity || {};
    const normalized = {
      storage_key: "default",
      reset_metric_on_room_change: true,
      room_columns: 4,
      ...config,
      graph: {
        renderer: "canvas",
        hours_to_show: 24,
        points: null,
        smoothing: 0.15,
        time_labels: 4,
        line_width: 2,
        show_extrema: true,
        refresh_seconds: 300,
        ...(config.graph || {}),
        vertical_axis: {
          show: false,
          min: null,
          max: null,
          ...(config.graph?.vertical_axis || {}),
        },
        activity: {
          enabled: false,
          ...activityConfig,
          ac: {
            enabled: true,
            opacity: 0.12,
            on_color: "#4fc3f7",
            cooling_color: "#4fc3f7",
            heating_color: "#ff9d45",
            drying_color: "#7e8ce0",
            fan_color: "#4dd0e1",
            ...(activityConfig.ac || {}),
          },
          radiator: {
            enabled: true,
            opacity: 0.12,
            color: "#ff9d45",
            ...(activityConfig.radiator || {}),
          },
          floor_heating: {
            enabled: true,
            opacity: 0.12,
            color: "#ff9d45",
            ...(activityConfig.floor_heating || {}),
          },
          hrv: {
            enabled: true,
            opacity: 0.10,
            on_color: "#66bb6a",
            fan_color: "#4dd0e1",
            cooling_color: "#4fc3f7",
            heating_color: "#ffb74d",
            ...(activityConfig.hrv || {}),
          },
          target_temperature: {
            enabled: true,
            color: "#66bb6a",
            line_width: 1.2,
            opacity: 0.95,
            ...(activityConfig.target_temperature || {}),
          },
        },
      },
      rooms: config.rooms.map((room, index) => this._normalizeRoom(room, index)),
    };

    normalized.graph.renderer = ["svg", "canvas", "hidden", "disabled"].includes(normalized.graph.renderer) ? normalized.graph.renderer : "canvas";
    this._config = normalized;
    // Configuration changes invalidate requests from the previous configuration.
    this._historyCache = new Map();
    this._activityHistoryByRoom = new Map();
    this._floorActivityHistoryByRoom = new Map();
    this._history = this._emptyRows;
    this._historyLoading = false;
    this._activityHistory = { ac: [], radiator: [], hrv: [], floor_heating: [], target: [] };
    this._activityHistoryRoomId = null;
    this._renderRoom = null;
    this._graphCache = null;
    this._preparedCache = null;
    this._uiSignature = null;
    this._restoreUiState();
    this._ensureValidSelection();
    this._startRefreshTimer();
    this._refreshSelected();
    this._queueRender();
  }

  connectedCallback() {
    this._layoutTimeAxis();
    this._startRefreshTimer();
    this._refreshSelected();
    this._queueRender();
  }

  disconnectedCallback() {
    this._canvasResizeObserver?.disconnect();
    this._observedCanvas = null;
    this._timeAxisResizeObserver?.disconnect();
    this._observedTimeAxis = null;
    clearInterval(this._refreshTimer);
    this._refreshTimer = null;
    clearTimeout(this._holdTimer);
    this._holdTimer = null;
    this._holdTriggered = false;
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    if (!hass) {
      this._uiSignature = null;
      this._queueRender();
      return;
    }
    this._ensureValidSelection();
    // Update only entities that have already been requested (lazy cache).
    // High-frequency attribute updates that do not change relevant data are
    // ignored, including climate entities with rapidly changing diagnostics.
    for (const entry of this._historyCache.values()) this._captureLive(entry);
    this._refreshSelected();
    const signature = this._visibleSignature();
    if (signature !== this._uiSignature) {
      this._uiSignature = signature;
      this._queueRender();
    }
  }

  _refreshMs() {
    return Math.max(30, Number(this._config?.graph?.refresh_seconds) || 300) * 1000;
  }

  _windowMs() {
    return Math.max(1, Number(this._config?.graph?.hours_to_show) || 24) * 3600000;
  }

  _startRefreshTimer() {
    clearInterval(this._refreshTimer);
    this._refreshTimer = null;
    if (!this.isConnected || !this._config || this._config.graph.renderer === "disabled") return;
    // The timer also refreshes the rolling time axis if HA sends no events.
    this._refreshTimer = setInterval(() => {
      this._refreshSelected();
      this._queueRender();
    }, Math.min(30000, this._refreshMs()));
  }

  getCardSize() {
    return this._config?.rooms?.length > 1 ? 6 : 5;
  }

  getGridOptions() {
    return { columns: 12, min_columns: 6, rows: "auto" };
  }

  static get version() { return VERSION; }

  static getStubConfig() {
    return {
      storage_key: "main_climate",
      rooms: [
        {
          id: "living_room",
          name: "Гостиная",
          climate: "climate.living_room",
          sensors: {
            temperature: "sensor.living_room_temperature",
            humidity: "sensor.living_room_humidity",
          },
          target_temperature_visible: true,
        },
      ],
    };
  }

  _normalizeRoom(room, index) {
    if (!room || !room.id) throw new Error(`Lokio Climate Card: у комнаты #${index + 1} отсутствует id`);
    if (!room.name) throw new Error(`Lokio Climate Card: у комнаты ${room.id} отсутствует name`);
    if (!room.climate) throw new Error(`Lokio Climate Card: у комнаты ${room.id} отсутствует climate`);

    const sensors = {};
    for (const [metric, value] of Object.entries(room.sensors || {})) {
      if (!value) continue;
      sensors[metric] = typeof value === "string" ? { entity: value } : { ...value };
    }

    // The explicit floor sensor wins; otherwise use a configured floor metric,
    // or the climate entity's current_temperature attribute (never its setpoint).
    if (room.floor_heating_temperature_sensor) {
      sensors.floor_temperature = {
        ...(sensors.floor_temperature || {}),
        entity: room.floor_heating_temperature_sensor,
      };
      delete sensors.floor_temperature.attribute;
    } else if (!sensors.floor_temperature?.entity &&
        this._entityDomain(room.floor_heating) === "climate") {
      sensors.floor_temperature = { entity: room.floor_heating, attribute: "current_temperature" };
    }
    return {
      target_temperature_visible: true,
      floor_heating_temperature_visible: true,
      ...room,
      sensors,
    };
  }

  _storageKey() {
    const user = this._hass?.user?.id || this._hass?.user?.name || "local";
    return `lokio-climate-card:${user}:${this._config?.storage_key || "default"}`;
  }

  _restoreUiState() {
    try {
      const raw = localStorage.getItem(this._storageKey());
      if (!raw) return;
      const state = JSON.parse(raw);
      if (state?.selectedRoomId) this._selectedRoomId = state.selectedRoomId;
      if (state?.selectedMetric) this._selectedMetric = state.selectedMetric;
    } catch (_) {
      // Ignore malformed or blocked storage.
    }
  }

  _saveUiState() {
    try {
      localStorage.setItem(
        this._storageKey(),
        JSON.stringify({
          selectedRoomId: this._selectedRoomId,
          selectedMetric: this._selectedMetric,
        })
      );
    } catch (_) {
      // Storage is optional; card still works in memory.
    }
  }

  _ensureValidSelection() {
    if (!this._config) return;
    const room = this._config.rooms.find((r) => r.id === this._selectedRoomId) || this._config.rooms[0];
    this._selectedRoomId = room.id;

    const available = Object.keys(room.sensors || {});
    if (!available.includes(this._selectedMetric)) {
      this._selectedMetric = available.includes("temperature") ? "temperature" : available[0] || "temperature";
    }
  }

  _currentRoom() {
    return this._config?.rooms?.find((r) => r.id === this._selectedRoomId) || this._config?.rooms?.[0];
  }

  _selectedSensorConfig() {
    return this._currentRoom()?.sensors?.[this._selectedMetric];
  }

  _selectedSensorEntity() {
    return this._selectedSensorConfig()?.entity || null;
  }

  _sensorKind(sensor) {
    return sensor?.attribute === "current_temperature" ? "sensor:current_temperature" : "sensor";
  }

  _isSensorKind(kind) {
    return kind === "sensor" || kind === "sensor:current_temperature";
  }

  _selectedSensorEntry() {
    const sensor = this._selectedSensorConfig();
    return this._entry(sensor?.entity, this._sensorKind(sensor));
  }

  _sensorState(sensor) {
    const raw = this._entity(sensor?.entity);
    if (!raw || this._sensorKind(sensor) === "sensor") return raw;
    const value = ["unknown", "unavailable"].includes(raw.state)
      ? NaN : this._numeric(raw.attributes?.current_temperature);
    const entry = this._historyCache.get(this._historyKey(sensor.entity, this._sensorKind(sensor)));
    // Climate last_changed describes the HVAC mode, not the temperature.
    // Keep the last observed temperature timestamp across unrelated updates.
    const since = entry?.lastLive?.v === value
      ? new Date(entry.lastLive.t).toISOString()
      : raw.last_updated || raw.last_changed;
    return {
      state: value,
      last_changed: since,
      attributes: { unit_of_measurement: raw.attributes?.temperature_unit || this._hass?.config?.unit_system?.temperature },
    };
  }

  _floorButtonTemperature(room) {
    return this._formatSensor("floor_temperature", room.sensors?.floor_temperature);
  }

  _selectRoom(roomId) {
    if (roomId === this._selectedRoomId) return;
    this._selectedRoomId = roomId;
    const room = this._currentRoom();

    if (this._config.reset_metric_on_room_change !== false) {
      this._selectedMetric = room?.sensors?.temperature ? "temperature" : Object.keys(room?.sensors || {})[0] || "temperature";
    } else if (!room?.sensors?.[this._selectedMetric]) {
      this._selectedMetric = room?.sensors?.temperature ? "temperature" : Object.keys(room?.sensors || {})[0] || "temperature";
    }

    this._saveUiState();
    this._refreshSelected();
    this._queueRender();
  }

  _selectMetric(metric) {
    const room = this._currentRoom();
    if (!room?.sensors?.[metric] || metric === this._selectedMetric) return;
    this._selectedMetric = metric;
    this._saveUiState();
    this._refreshSelected();
    this._queueRender();
  }

  _activityEnabled() {
    return this._config?.graph?.activity?.enabled === true;
  }

  _entityDomain(entityId) {
    return String(entityId || "").split(".", 1)[0] || "";
  }

  _numeric(value) {
    return value == null || value === "" ? NaN : Number(value);
  }

  _historyKey(entityId, kind) {
    return entityId ? `${kind}:${entityId}` : null;
  }

  _entry(entityId, kind) {
    const key = this._historyKey(entityId, kind);
    if (!key) return null;
    let entry = this._historyCache.get(key);
    if (!entry) {
      entry = {
        key, entityId, kind, rows: [], live: [], observed: null,
        fetchedAt: 0, requestEnd: 0, lastFull: 0, retryAt: 0, pending: null,
      };
      this._historyCache.set(key, entry);
      this._captureLive(entry);
    }
    return entry;
  }

  _rowFromState(row, kind, fallbackTime) {
    if (!row) return null;
    const t = Date.parse(kind === "sensor"
      ? (row.last_changed || row.last_updated || fallbackTime)
      : (row.last_updated || row.last_changed || fallbackTime));
    if (!Number.isFinite(t)) return null;
    if (this._isSensorKind(kind)) {
      const v = kind === "sensor"
        ? this._numeric(row.state)
        : ["unknown", "unavailable"].includes(row.state)
          ? NaN : this._numeric(row.attributes?.current_temperature);
      return Number.isFinite(v) ? { t, v } : null;
    }
    return {
      t,
      state: String(row.state || "").trim().toLowerCase(),
      action: String(row.attributes?.hvac_action || "").trim().toLowerCase(),
      temperature: this._numeric(row.attributes?.temperature),
      humidity: this._numeric(row.attributes?.humidity),
    };
  }

  _sameRow(a, b, kind) {
    if (!a || !b) return false;
    if (this._isSensorKind(kind)) return a.v === b.v;
    return a.state === b.state && a.action === b.action &&
      Object.is(a.temperature, b.temperature) && Object.is(a.humidity, b.humidity);
  }

  _sortRows(rows, kind) {
    // Recorder normally returns chronological rows. Sorting here makes the
    // cache robust to duplicate timestamps and out-of-order historical data.
    const sorted = rows.slice().sort((a, b) => a.t - b.t);
    const result = [];
    for (const row of sorted) {
      if (result.length && result[result.length - 1].t === row.t) result[result.length - 1] = row;
      else result.push(row);
    }
    return this._isSensorKind(kind) ? result : this._compactRows(result, kind);
  }

  _compactRows(rows, kind) {
    // Device/target snapshots are step functions. Repeated identical snapshots
    // add no detail and must not introduce tiny rectangles or SVG path segments.
    const result = [];
    for (const row of rows) {
      if (!this._sameRow(result[result.length - 1], row, kind)) result.push(row);
    }
    return result;
  }

  _trimRows(rows, now = Date.now()) {
    // Retain one state before the visible window to seed active intervals.
    const start = now - this._windowMs();
    let lo = 0, hi = rows.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (rows[mid].t < start) lo = mid + 1;
      else hi = mid;
    }
    let cut = Math.max(0, lo - 1);
    // For climate data, an initial unknown/idle snapshot may rely on the
    // preceding mode/action. Preserve that context, not just the last row.
    if (cut && "state" in rows[cut] && !["on", "off"].includes(rows[cut].state)) {
      let modeKnown = false, actionKnown = false;
      for (let i = cut; i >= 0; i--) {
        const row = rows[i];
        if (row.state === "off" || row.state === "on") { cut = i; break; }
        if (row.state && row.state !== "unknown" && row.state !== "unavailable") modeKnown = true;
        if (row.action && row.action !== "idle" && row.action !== "off") actionKnown = true;
        cut = i;
        if (modeKnown && actionKnown) break;
      }
    }
    return cut ? rows.slice(cut) : rows;
  }

  _mergeRows(oldRows, newRows, kind, now = Date.now()) {
    if (!newRows.length) return this._trimRows(oldRows, now);
    // Fast path for chronological live changes, avoiding a sort of the history.
    if (!oldRows.length || newRows[0].t > oldRows[oldRows.length - 1].t) {
      const rows = newRows.filter((row, i) => this._isSensorKind(kind) ||
        !this._sameRow(i ? newRows[i - 1] : oldRows[oldRows.length - 1], row, kind));
      return this._trimRows(rows.length ? oldRows.concat(rows) : oldRows, now);
    }
    return this._trimRows(this._sortRows(oldRows.concat(newRows), kind), now);
  }

  _captureLive(entry) {
    const raw = this._entity(entry.entityId);
    if (raw === entry.observed) return;
    entry.observed = raw;
    const row = this._rowFromState(raw, entry.kind);
    // A cached state can precede the window; Recorder supplies the initial seed.
    if (!row) {
      entry.lastLive = null;
      return;
    }
    if (row.t < Date.now() - this._windowMs() || row.t > Date.now() + 1000) return;
    const previous = entry.lastLive;
    if (this._sameRow(previous, row, entry.kind)) return;
    entry.lastLive = row;
    entry.live = this._mergeRows(entry.live, [row], entry.kind);
    entry.rows = this._mergeRows(entry.rows, [row], entry.kind);
  }

  async _fetchHistoryRows(entityId, start, end, includeAttributes = false) {
    if (!entityId) return [];
    const noAttributes = includeAttributes ? "" : "&no_attributes";
    const path = `history/period/${encodeURIComponent(start.toISOString())}?filter_entity_id=${encodeURIComponent(entityId)}&end_time=${encodeURIComponent(end.toISOString())}${noAttributes}`;
    const response = await this._hass.callApi("GET", path);
    return Array.isArray(response?.[0]) ? response[0] : [];
  }

  _loadEntry(entry) {
    if (!entry || !this._hass || entry.pending) return;
    const now = Date.now();
    if (now < entry.retryAt || (entry.fetchedAt && now - entry.fetchedAt < this._refreshMs())) return;

    // First request covers the complete window. Subsequent requests fetch only
    // the recent tail, with a two-minute overlap for Recorder's write delay.
    // Reconcile the entire window at least hourly when it is being viewed.
    const full = !entry.requestEnd || now - entry.lastFull >= 3600000 ||
      entry.requestEnd <= now - this._windowMs();
    const startMs = full ? now - this._windowMs() : Math.max(now - this._windowMs(), entry.requestEnd - 120000);
    const start = new Date(startMs);
    const end = new Date(now);
    const kind = entry.kind;
    const includeAttributes = kind === "sensor:current_temperature" ||
      (kind === "state" && this._entityDomain(entry.entityId) !== "switch");
    const request = this._fetchHistoryRows(entry.entityId, start, end, includeAttributes);
    entry.pending = request;
    request.then((rawRows) => {
      if (this._historyCache.get(entry.key) !== entry) return;
      let rows = this._sortRows(rawRows.map((row) => this._rowFromState(row, kind, start.toISOString())).filter(Boolean), kind);
      if (!full && rows.length) {
        // HA returns an initial state at the query boundary. If the cache
        // already knows the same state, do not add a synthetic sensor sample.
        const first = rows[0];
        let lo = 0, hi = entry.rows.length;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          if (entry.rows[mid].t <= startMs) lo = mid + 1;
          else hi = mid;
        }
        if (first.t <= startMs + 1 && this._sameRow(entry.rows[lo - 1], first, kind)) rows = rows.slice(1);
      }
      // Preserve last good history on an empty incremental reply and preserve
      // live updates that arrived while an in-flight Recorder request ran.
      const base = full && rows.length ? rows : this._mergeRows(entry.rows, rows, kind, now);
      entry.live = this._trimRows(entry.live);
      entry.rows = this._mergeRows(base, entry.live, kind);
      entry.fetchedAt = Date.now();
      entry.requestEnd = now;
      if (full) entry.lastFull = now;
      entry.retryAt = 0;
    }).catch((err) => {
      if (this._historyCache.get(entry.key) !== entry) return;
      console.warn("Lokio Climate Card: history request failed", entry.entityId, err);
      // A failure is not an OFF state; retain cached data and back off.
      entry.retryAt = Date.now() + Math.min(this._refreshMs(), 30000);
    }).finally(() => {
      if (this._historyCache.get(entry.key) !== entry) return;
      entry.pending = null;
      this._syncHistory();
    });
  }

  _activityEntries(room) {
    if (!room || !this._activityEnabled()) return {};
    const cfg = this._config.graph.activity;
    // The floor graph shows only its own heating periods. Do not fetch
    // unrelated devices or the room's air-temperature setpoint for it.
    if (this._selectedMetric === "floor_temperature") {
      return { floor_heating: cfg.floor_heating?.enabled !== false
        ? this._entry(room.floor_heating, "state") : null };
    }
    return {
      ac: cfg.ac?.enabled !== false ? this._entry(room.ac, "state") : null,
      radiator: cfg.radiator?.enabled !== false ? this._entry(room.radiator, "state") : null,
      hrv: cfg.hrv?.enabled !== false ? this._entry(room.hrv, "state") : null,
      target: cfg.target_temperature?.enabled !== false ? this._entry(room.climate, "state") : null,
    };
  }

  _refreshSelected() {
    if (!this._hass || !this._config || !this.isConnected || this._config.graph.renderer === "disabled") return;
    const sensor = this._selectedSensorEntry();
    const devices = this._activityEntries(this._currentRoom());
    // The same climate can supply HRV activity and target attributes; the
    // cache and in-flight request are shared across roles and across rooms.
    for (const entry of new Set([sensor, ...Object.values(devices)])) this._loadEntry(entry);
    this._syncHistory();
  }

  _activityProjection(entry) {
    if (!entry) return this._emptyRows;
    if (entry.activitySource === entry.rows) return entry.activityRows;
    const domain = this._entityDomain(entry.entityId);
    let lastAction = "", lastMode = "";
    const result = [];
    for (const row of entry.rows) {
      let state = row.state, action = row.action;
      if (domain === "climate") {
        if (state === "off") {
          lastMode = "off";
          lastAction = "off";
        } else {
          if (state && state !== "unknown" && state !== "unavailable") lastMode = state;
          else if (lastMode) state = lastMode;
          if (action && action !== "idle" && action !== "off") lastAction = action;
          else action = lastAction;
        }
      }
      const last = result[result.length - 1];
      if (!last || last.state !== state || last.action !== action) {
        result.push({ t: row.t, state, action, domain });
      }
    }
    entry.activitySource = entry.rows;
    if (!entry.activityRows || result.length !== entry.activityRows.length ||
        result.some((row, i) => row.t !== entry.activityRows[i].t || row.state !== entry.activityRows[i].state || row.action !== entry.activityRows[i].action)) {
      entry.activityRows = result;
    }
    return entry.activityRows;
  }

  _targetProjection(entry) {
    if (!entry) return this._emptyRows;
    if (entry.targetSource === entry.rows) return entry.targetRows;
    const result = [];
    for (const row of entry.rows) {
      const last = result[result.length - 1];
      if (!last || !Object.is(last.temperature, row.temperature) || !Object.is(last.humidity, row.humidity)) {
        result.push({ t: row.t, temperature: row.temperature, humidity: row.humidity });
      }
    }
    entry.targetSource = entry.rows;
    if (!entry.targetRows || result.length !== entry.targetRows.length ||
        result.some((row, i) => row.t !== entry.targetRows[i].t || !Object.is(row.temperature, entry.targetRows[i].temperature) || !Object.is(row.humidity, entry.targetRows[i].humidity))) {
      entry.targetRows = result;
    }
    return entry.targetRows;
  }

  _syncHistory() {
    if (!this._config || this._config.graph.renderer === "disabled") return;
    const room = this._currentRoom();
    const sensor = this._selectedSensorEntry();
    const rows = sensor?.rows || this._emptyRows;
    const loading = Boolean(sensor?.pending);
    let dirty = this._history !== rows || this._historyLoading !== loading;
    this._history = rows;
    this._historyLoading = loading;
    if (room && this._activityEnabled()) {
      const entries = this._activityEntries(room);
      const sources = [entries.ac?.rows, entries.radiator?.rows, entries.hrv?.rows,
        entries.floor_heating?.rows, entries.target?.rows];
      // Distinguish the floor-only projection from the ordinary room graph.
      const cache = this._selectedMetric === "floor_temperature"
        ? this._floorActivityHistoryByRoom : this._activityHistoryByRoom;
      let cached = cache.get(room.id);
      if (!cached || sources.some((source, i) => source !== cached.sources[i])) {
        const projected = {
          ac: this._activityProjection(entries.ac),
          radiator: this._activityProjection(entries.radiator),
          hrv: this._activityProjection(entries.hrv),
          floor_heating: this._activityProjection(entries.floor_heating),
          target: this._targetProjection(entries.target),
        };
        const unchanged = cached && Object.keys(projected).every((key) => projected[key] === cached.history[key]);
        cached = { sources, history: unchanged ? cached.history : projected };
        cache.set(room.id, cached);
      }
      dirty ||= this._activityHistory !== cached.history || this._activityHistoryRoomId !== room.id;
      this._activityHistory = cached.history;
      this._activityHistoryRoomId = room.id;
    }
    if (dirty) this._queueRender();
  }

  _activityRects(minT, maxT, w, h, asData = false) {
    if (!this._activityEnabled()) return asData ? [] : "";
    const room = this._currentRoom();
    if (!room || this._activityHistoryRoomId !== room.id) return asData ? [] : "";

    const cfg = this._config.graph.activity || {};
    const span = Math.max(1, maxT - minT);
    const x = (t) => ((Math.max(minT, Math.min(maxT, t)) - minT) / span) * w;
    const rects = [];

    const addIntervals = (rows, getStyle) => {
      if (!Array.isArray(rows) || rows.length === 0) return;
      const sorted = rows; // Ordered and compacted once in the history cache.

      // History rows are state snapshots: a state remains valid until the next
      // snapshot. Drawing one SVG rect per recorder row creates thousands of
      // adjacent semi-transparent rectangles. At fractional pixel boundaries
      // those rectangles can show hairline seams, which look like false
      // activity interruptions. Build continuous intervals first and merge
      // consecutive rows that resolve to the same visual style.
      let active = null;
      const flush = () => {
        if (!active) return;
        const from = Math.max(minT, active.from);
        const to = Math.min(maxT, active.to);
        if (to > from) {
          const x1 = x(from);
          const x2 = x(to);
          const width = Math.max(0, x2 - x1);
          if (width >= 0.2) {
            if (asData) {
              rects.push({ x: x1, y: 0, width, height: h, fill: active.style.color, opacity: active.style.opacity });
            } else {
              rects.push(`<rect x="${x1.toFixed(2)}" y="0" width="${width.toFixed(2)}" height="${h}" fill="${this._escape(active.style.color)}" fill-opacity="${active.style.opacity.toFixed(3)}" />`);
            }
          }
        }
        active = null;
      };

      for (let i = 0; i < sorted.length; i += 1) {
        const row = sorted[i];
        const nextT = i + 1 < sorted.length ? sorted[i + 1].t : maxT;
        const from = Math.max(minT, row.t);
        const to = Math.min(maxT, nextT);
        if (to <= from) continue;

        const style = getStyle(row);
        if (!style) {
          flush();
          continue;
        }

        const styleKey = `${style.color}|${style.opacity.toFixed(3)}`;
        if (active && active.styleKey === styleKey && from <= active.to + 1) {
          active.to = to;
        } else {
          flush();
          active = { from, to, style, styleKey };
        }
      }

      flush();
    };

    if (this._selectedMetric === "floor_temperature") {
      if (cfg.floor_heating?.enabled !== false && room.floor_heating) {
        const opacity = Math.max(0, Math.min(1, Number(cfg.floor_heating?.opacity) || 0));
        addIntervals(this._activityHistory.floor_heating, (row) =>
          this._floorIsOn(row.state, row.domain)
            ? { color: cfg.floor_heating.color || "#ff9d45", opacity } : null);
      }
      if (asData) return rects;
      return rects.length ? `<g class="activity-layer" pointer-events="none">${rects.join("")}</g>` : "";
    }

    if (cfg.ac?.enabled !== false && room.ac) {
      const opacity = Math.max(0, Math.min(1, Number(cfg.ac?.opacity) || 0));
      addIntervals(this._activityHistory.ac, (row) => {
        if (row.domain === "switch") {
          return row.state === "on" ? { color: cfg.ac.on_color || cfg.ac.cooling_color || "#4fc3f7", opacity } : null;
        }

        // Climate activity follows hvac_mode (the entity state). hvac_action is
        // used only to select the color for composite modes. An `idle` action
        // never creates a gap while the climate mode itself remains active.
        if (row.state === "off") return null;
        if (row.state === "cool") return { color: cfg.ac.cooling_color || "#4fc3f7", opacity };
        if (row.state === "heat") return { color: cfg.ac.heating_color || "#ff9d45", opacity };
        if (row.state === "dry") return { color: cfg.ac.drying_color || "#7e8ce0", opacity };
        if (row.state === "fan_only") return { color: cfg.ac.fan_color || "#4dd0e1", opacity };

        // For auto / heat_cool, use the last real hvac_action when available.
        // If HA reports idle, keep the band continuous with a neutral activity
        // color instead of leaving the interval empty.
        const action = row.action || "";
        if (action === "cooling") return { color: cfg.ac.cooling_color || "#4fc3f7", opacity };
        if (action === "heating") return { color: cfg.ac.heating_color || "#ff9d45", opacity };
        if (action === "drying") return { color: cfg.ac.drying_color || "#7e8ce0", opacity };
        if (action === "fan") return { color: cfg.ac.fan_color || "#4dd0e1", opacity };
        if (["auto", "heat_cool"].includes(row.state)) {
          return { color: cfg.ac.fan_color || "#4dd0e1", opacity };
        }
        return null;
      });
    }

    if (cfg.radiator?.enabled !== false && room.radiator) {
      const opacity = Math.max(0, Math.min(1, Number(cfg.radiator?.opacity) || 0));
      addIntervals(this._activityHistory.radiator, (row) => {
        if (row.domain === "switch") {
          return row.state === "on" ? { color: cfg.radiator.color || "#ff9d45", opacity } : null;
        }
        if (row.state === "off") return null;
        if (row.state === "heat") return { color: cfg.radiator.color || "#ff9d45", opacity };
        // A climate radiator can remain in an active composite mode while
        // hvac_action temporarily reports idle. Keep the activity continuous.
        if (["auto", "heat_cool"].includes(row.state)) {
          return { color: cfg.radiator.color || "#ff9d45", opacity };
        }
        return (row.action || "") === "heating" ? { color: cfg.radiator.color || "#ff9d45", opacity } : null;
      });
    }

    if (cfg.hrv?.enabled !== false && room.hrv) {
      const opacity = Math.max(0, Math.min(1, Number(cfg.hrv?.opacity) || 0));
      addIntervals(this._activityHistory.hrv, (row) => {
        if (row.domain === "switch") {
          return row.state === "on" ? { color: cfg.hrv.on_color || cfg.hrv.fan_color || "#66bb6a", opacity } : null;
        }
        if (["off", "", "unknown", "unavailable"].includes(row.state)) return null;
        if (["fan_only", "auto", "heat_cool"].includes(row.state)) {
          return { color: cfg.hrv.fan_color || cfg.hrv.on_color || "#66bb6a", opacity };
        }
        const action = row.action || "";
        if (action === "cooling") return { color: cfg.hrv.cooling_color || "#4fc3f7", opacity };
        if (action === "heating") return { color: cfg.hrv.heating_color || "#ffb74d", opacity };
        if (action === "fan") return { color: cfg.hrv.fan_color || "#4dd0e1", opacity };
        // Any non-off climate mode is considered active for HRV. This avoids
        // artificial gaps when hvac_action is idle between ventilation cycles.
        return { color: cfg.hrv.fan_color || cfg.hrv.on_color || "#66bb6a", opacity };
      });
    }

    if (asData) return rects;
    return rects.length ? `<g class="activity-layer" pointer-events="none">${rects.join("")}</g>` : "";
  }

  _targetTemperaturePath(minT, maxT, x, y, asData = false) {
    if (!this._activityEnabled()) return "";
    const room = this._currentRoom();
    if (!room) return "";
    const cfg = this._config.graph.activity?.target_temperature || {};
    if (cfg.enabled === false || !room.climate) return "";

    // A target line only makes sense for the metric currently being graphed.
    // Temperature uses climate.attributes.temperature. Humidity uses
    // climate.attributes.humidity, but only when the thermostat exposes it.
    // CO2 and custom metrics intentionally have no climate target line.
    let targetKey = null;
    if (this._selectedMetric === "temperature") targetKey = "temperature";
    if (this._selectedMetric === "humidity") targetKey = "humidity";
    if (!targetKey) return "";

    const climateAttrs = this._hass?.states?.[room.climate]?.attributes || {};
    const currentTarget = this._numeric(climateAttrs[targetKey]);
    const hasCurrentTarget = Number.isFinite(currentTarget);

    // For humidity, the presence of a finite `humidity` attribute is what tells
    // us this climate entity supports a target humidity. Do not draw a line on
    // ordinary thermostats that only expose current humidity elsewhere.
    if (targetKey === "humidity" && !hasCurrentTarget) return "";

    const cached = this._activityHistoryByRoom.get(room.id)?.history;
    const sourceRows = Array.isArray(cached?.target)
      ? cached.target
      : (this._activityHistoryRoomId === room.id && Array.isArray(this._activityHistory.target)
          ? this._activityHistory.target
          : []);

    const rows = sourceRows
      .map((row) => ({ t: row.t, v: this._numeric(row?.[targetKey]) }))
      .filter((row) => Number.isFinite(row.v));

    if (!rows.length && !hasCurrentTarget) return "";

    let startValue = hasCurrentTarget ? currentTarget : null;
    for (const row of rows) {
      if (row.t <= minT) startValue = row.v;
      else break;
    }
    if (!Number.isFinite(startValue) && rows.length) startValue = rows[0].v;
    if (!Number.isFinite(startValue)) return "";

    const segments = [{ t: minT, v: startValue }];
    let value = startValue;
    for (const row of rows) {
      if (row.t <= minT) {
        value = row.v;
        continue;
      }
      if (row.t > maxT) break;
      if (row.v === value) continue;
      segments.push({ t: row.t, v: value });
      value = row.v;
      segments.push({ t: row.t, v: value });
    }

    segments.push({ t: maxT, v: value });
    if (hasCurrentTarget && currentTarget !== value) segments.push({ t: maxT, v: currentTarget });

    const d = segments
      .map((p, i) => `${i === 0 ? "M" : "L"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`)
      .join(" ");
    if (!d) return "";

    const color = cfg.color || "#66bb6a";
    const width = Math.max(0.5, Number(cfg.line_width) || 1.2);
    const opacity = Math.max(0, Math.min(1, Number(cfg.opacity) || 0.95));
    if (asData) return { d, color, width, opacity };
    return `<path class="target-temperature-line" d="${d}" fill="none" stroke="${this._escape(color)}" stroke-opacity="${opacity.toFixed(3)}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" pointer-events="none" />`;
  }

  _queueRender() {
    if (this._renderQueued) return;
    this._renderQueued = true;
    requestAnimationFrame(() => {
      this._renderQueued = false;
      if (this.isConnected) this._render();
    });
  }

  _entity(entityId) {
    return entityId ? this._hass?.states?.[entityId] : null;
  }

  _escape(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  _formatSensor(metric, sensorConfig) {
    const st = this._sensorState(sensorConfig);
    const value = this._numeric(st?.state);
    if (!Number.isFinite(value)) return "—";
    const meta = SENSOR_META[metric] || {};
    const digits = Number.isInteger(sensorConfig?.precision) ? sensorConfig.precision : (meta.digits ?? 1);
    const unit = sensorConfig?.unit ?? st?.attributes?.unit_of_measurement ?? meta.fallbackUnit ?? "";
    return `${value.toFixed(digits)}${unit ? ` ${unit}` : ""}`;
  }

  _modeIcon(state) {
    return MODE_ICONS[state] || "mdi:thermostat";
  }

  _modeColor(state) {
    return MODE_COLORS[state] || MODE_COLORS.off;
  }

  _floorIsOn(state, domain) {
    if (domain === "climate") return ["heat", "auto", "heat_cool"].includes(state);
    return domain === "switch" && state === "on";
  }

  _deviceIcon(room, kind) {
    const entityId = room?.[kind];
    const st = this._entity(entityId);
    const state = st?.state || "off";

    if (kind === "floor_heating") return room.floor_heating_icon || "mdi:heating-coil";

    if (kind === "radiator") {
      const defaults = { on: "mdi:radiator", off: "mdi:radiator", heat: "mdi:radiator", auto: "mdi:radiator" };
      return room.radiator_icon || room.radiator_icons?.[state] || defaults[state] || "mdi:radiator";
    }

    if (kind === "hrv") {
      const defaults = {
        on: "mdi:air-filter",
        off: "mdi:air-filter",
        auto: "mdi:air-filter",
        fan_only: "mdi:air-filter",
        cool: "mdi:air-filter",
        heat: "mdi:air-filter",
      };
      return room.hrv_icon || room.hrv_icons?.[state] || defaults[state] || "mdi:air-filter";
    }

    const defaults = {
      on: "mdi:fan",
      off: "mdi:snowflake",
      fan_only: "mdi:fan",
      cool: "mdi:snowflake",
      heat: "mdi:radiator",
    };
    return room.ac_icon || room.ac_icons?.[state] || defaults[state] || defaults.off;
  }

  _deviceColor(room, kind) {
    const entityId = room?.[kind];
    const st = this._entity(entityId);
    const state = st?.state || "off";

    if (kind === "floor_heating") {
      return this._floorIsOn(state, this._entityDomain(entityId)) ? "#ff9d45" : "#9aa0a6";
    }

    if (kind === "radiator") {
      const defaults = { on: "#ff9d45", off: "#9aa0a6", heat: "#ff9d45", auto: "#ff9d45" };
      return room.radiator_color || room.radiator_colors?.[state] || defaults[state] || defaults.off;
    }

    if (kind === "hrv") {
      const defaults = {
        on: "#4fc3f7",
        off: "#9aa0a6",
        auto: "#4fc3f7",
        fan_only: "#4fc3f7",
        cool: "#4fc3f7",
        heat: "#ff9d45",
      };
      return room.hrv_color || room.hrv_colors?.[state] || defaults[state] || defaults.off;
    }

    const defaults = {
      on: "#4fc3f7",
      off: "#9aa0a6",
      fan_only: "#4fc3f7",
      cool: "#2196f3",
      heat: "#ff9d45",
    };
    return room.ac_color || room.ac_colors?.[state] || defaults[state] || defaults.off;
  }

  _fireMoreInfo(entityId) {
    if (!entityId) return;
    this.dispatchEvent(new CustomEvent("hass-more-info", {
      bubbles: true,
      composed: true,
      detail: { entityId },
    }));
  }

  _bindLongPress(el, onTap, onHold) {
    if (!el) return;

    let pointerId = null;
    let startX = 0;
    let startY = 0;
    let moved = false;

    const cancelTimer = () => {
      if (this._holdTimer) clearTimeout(this._holdTimer);
      this._holdTimer = null;
    };

    const finish = () => {
      cancelTimer();
      pointerId = null;
      moved = false;
      this._holdTriggered = false;
    };

    el.onpointerdown = (ev) => {
      if (ev.button !== undefined && ev.button !== 0) return;

      this._holdTriggered = false;
      moved = false;
      pointerId = ev.pointerId;
      startX = ev.clientX;
      startY = ev.clientY;
      cancelTimer();

      try { el.setPointerCapture?.(ev.pointerId); } catch (_) {}

      this._holdTimer = setTimeout(() => {
        if (moved) return;
        this._holdTriggered = true;
        onHold?.();
      }, 550);
    };

    el.onpointermove = (ev) => {
      if (pointerId !== ev.pointerId) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (Math.hypot(dx, dy) > 14) {
        moved = true;
        cancelTimer();
      }
    };

    el.onpointerup = (ev) => {
      if (pointerId !== null && pointerId !== ev.pointerId) return;
      cancelTimer();

      if (!this._holdTriggered && !moved) onTap?.();

      try { el.releasePointerCapture?.(ev.pointerId); } catch (_) {}
      finish();
    };

    el.onpointercancel = finish;
    el.onlostpointercapture = () => {
      if (pointerId !== null) finish();
    };
    el.oncontextmenu = (ev) => ev.preventDefault();
  }

  async _changeTarget(delta) {
    const room = this._currentRoom();
    const climate = this._entity(room?.climate);
    const current = this._numeric(climate?.attributes?.temperature);
    const base = Number.isFinite(current) ? current : 20;
    const temperature = Math.round((base + delta) * 10) / 10;
    try {
      await this._hass.callService("climate", "set_temperature", {
        entity_id: room.climate,
        temperature,
      });
    } catch (err) {
      console.warn("Lokio Climate Card: set_temperature failed", err);
    }
  }

  _downsampleLttb(data, threshold) {
    if (!Array.isArray(data) || data.length <= threshold || threshold < 3) {
      return Array.isArray(data) ? data.slice() : [];
    }

    const sampled = [data[0]];
    const every = (data.length - 2) / (threshold - 2);
    let a = 0;

    for (let i = 0; i < threshold - 2; i += 1) {
      const avgRangeStart = Math.floor((i + 1) * every) + 1;
      const avgRangeEnd = Math.min(Math.floor((i + 2) * every) + 1, data.length);

      let avgX = 0;
      let avgY = 0;
      let avgRangeLength = Math.max(1, avgRangeEnd - avgRangeStart);

      for (let j = avgRangeStart; j < avgRangeEnd; j += 1) {
        avgX += data[j].t;
        avgY += data[j].v;
      }

      if (avgRangeEnd <= avgRangeStart) {
        const fallback = data[Math.min(data.length - 1, avgRangeStart)];
        avgX = fallback.t;
        avgY = fallback.v;
        avgRangeLength = 1;
      }

      avgX /= avgRangeLength;
      avgY /= avgRangeLength;

      const rangeOffs = Math.floor(i * every) + 1;
      const rangeTo = Math.min(Math.floor((i + 1) * every) + 1, data.length - 1);

      const pointA = data[a];
      let maxArea = -1;
      let maxAreaPoint = data[rangeOffs];
      let nextA = rangeOffs;

      for (let j = rangeOffs; j < rangeTo; j += 1) {
        const area = Math.abs(
          (pointA.t - avgX) * (data[j].v - pointA.v) -
          (pointA.t - data[j].t) * (avgY - pointA.v)
        );

        if (area > maxArea) {
          maxArea = area;
          maxAreaPoint = data[j];
          nextA = j;
        }
      }

      sampled.push(maxAreaPoint);
      a = nextA;
    }

    sampled.push(data[data.length - 1]);
    return sampled;
  }

  _cachedGraphPoints(points) {
    const key = [points, this._selectedMetric, Math.floor(Date.now() / 60000)];
    const cached = this._preparedCache;
    if (cached && key.every((part, i) => part === cached.key[i])) return cached.points;
    const result = this._prepareGraphPoints(points);
    this._preparedCache = { key, points: result };
    return result;
  }

  _prepareGraphPoints(points) {
    if (!Array.isArray(points) || !points.length) return [];

    // History can contain duplicate timestamps and isolated bad values after
    // restarts. mini-graph-card effectively hides much of that through its
    // aggregation/smoothing, so do the same here before drawing.
    const sorted = points; // Sorted, numeric cache rows.

    const deduped = [];
    for (const p of sorted) {
      const last = deduped[deduped.length - 1];
      if (last && last.t === p.t) last.v = p.v;
      else deduped.push({ t: p.t, v: p.v });
    }
    if (deduped.length < 3) return deduped;

    const metric = this._selectedMetric;
    const absoluteSpike = metric === "temperature" ? 2.5 : metric === "humidity" ? 18 : metric === "co2" ? 650 : Infinity;
    const cleaned = [deduped[0]];
    for (let i = 1; i < deduped.length - 1; i += 1) {
      const prev = deduped[i - 1];
      const cur = deduped[i];
      const next = deduped[i + 1];
      const neighborDelta = Math.abs(next.v - prev.v);
      const expected = prev.v + ((cur.t - prev.t) / Math.max(1, next.t - prev.t)) * (next.v - prev.v);
      const deviation = Math.abs(cur.v - expected);
      // Remove only an isolated spike: neighbors must agree with each other.
      if (Number.isFinite(absoluteSpike) && neighborDelta < absoluteSpike * 0.45 && deviation > absoluteSpike) continue;
      cleaned.push(cur);
    }
    cleaned.push(deduped[deduped.length - 1]);

    // Keep all cleaned Recorder state changes by default. `graph.points` is only
    // an optional upper limit for very dense histories; it never creates or
    // averages samples. If a limit is needed, LTTB is used internally because
    // it preserves peaks and turns much better than simple averaging.
    const hours = Math.max(1, Number(this._config?.graph?.hours_to_show) || 24);
    const end = Date.now();
    const start = end - hours * 3600000;
    const inWindow = cleaned.filter((p) => p.t >= start && p.t <= end);
    const source = inWindow.length >= 2 ? inWindow : cleaned;

    const requestedPoints = Number(this._config?.graph?.points);
    if (!Number.isFinite(requestedPoints) || requestedPoints < 3) return source;

    const totalPoints = Math.max(3, Math.round(requestedPoints));
    if (source.length <= totalPoints) return source;

    return this._downsampleLttb(source, totalPoints);
  }

  _graphPath(coords) {
    if (!coords.length) return "";
    if (coords.length === 1) return `M${coords[0].x.toFixed(1)},${coords[0].y.toFixed(1)}`;

    const smoothing = Math.max(0, Math.min(1, Number(this._config?.graph?.smoothing) || 0));
    if (smoothing <= 0.001 || coords.length === 2) {
      return coords.reduce((d, p, i) =>
        `${d}${i === 0 ? "M" : " L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`, "");
    }

    // Shape-preserving PCHIP on the actual time (x) intervals.
    // Fixed one-third x controls make x linear in the Bezier parameter.
    // Blend PCHIP with the straight segment for partial smoothing.
    const n = coords.length;
    const widths = [], slopes = [], tangents = new Array(n).fill(0);
    for (let i = 0; i < n - 1; i += 1) {
      widths.push(coords[i + 1].x - coords[i].x);
      slopes.push(widths[i] > 0 ? (coords[i + 1].y - coords[i].y) / widths[i] : 0);
    }
    const endpoint = (h0, h1, d0, d1) => {
      if (!(h0 > 0 && h1 > 0) || !d0) return 0;
      const m = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
      if (Math.sign(m) !== Math.sign(d0)) return 0;
      return Math.sign(d0) * Math.min(Math.abs(m), 3 * Math.abs(d0));
    };
    tangents[0] = endpoint(widths[0], widths[1], slopes[0], slopes[1]);
    tangents[n - 1] = endpoint(widths[n - 2], widths[n - 3], slopes[n - 2], slopes[n - 3]);
    for (let i = 1; i < n - 1; i += 1) {
      const a = slopes[i - 1], b = slopes[i];
      if (widths[i - 1] <= 0 || widths[i] <= 0 || !a || !b || Math.sign(a) !== Math.sign(b)) continue;
      const w1 = 2 * widths[i] + widths[i - 1];
      const w2 = widths[i] + 2 * widths[i - 1];
      tangents[i] = (w1 + w2) / (w1 / a + w2 / b);
    }
    let d = `M${coords[0].x.toFixed(1)},${coords[0].y.toFixed(1)}`;
    for (let i = 0; i < n - 1; i += 1) {
      const p1 = coords[i], p2 = coords[i + 1], h = widths[i];
      if (!(h > 0) || p1.y === p2.y) {
        d += ` L${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
        continue;
      }
      const slope = slopes[i];
      const m1 = slope + smoothing * (tangents[i] - slope);
      const m2 = slope + smoothing * (tangents[i + 1] - slope);
      const lo = Math.min(p1.y, p2.y), hi = Math.max(p1.y, p2.y);
      const clampY = v => Math.max(lo, Math.min(hi, v));
      const cp1y = clampY(p1.y + h * m1 / 3);
      const cp2y = clampY(p2.y - h * m2 / 3);
      d += ` C${(p1.x + h / 3).toFixed(1)},${cp1y.toFixed(1)} ${(p2.x - h / 3).toFixed(1)},${cp2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
    }
    return d;
  }

  _timeTicks(minT, maxT, requestedCount) {
    if (!requestedCount || !Number.isFinite(minT) || !Number.isFinite(maxT) || maxT < minT) return [];

    const minute = 60000;
    const hour = 60 * minute;
    const span = maxT - minT;
    const format = (t) => new Date(t).toLocaleTimeString([], {
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    });

    // Prefer actual whole local hours for long ranges, but only when enough
    // distinct hour ticks fit inside the displayed (not merely configured)
    // time range. Short ranges use minute precision so one hour with four
    // labels never rounds to 09:00, 09:00, 10:00, 10:00.
    const localHourFloor = (t) => {
      const offset = new Date(t).getTimezoneOffset() * minute;
      return Math.floor((t - offset) / hour) * hour + offset;
    };
    const hourlyStart = localHourFloor(minT);
    const firstHour = hourlyStart < minT ? hourlyStart + hour : hourlyStart;
    const lastHour = localHourFloor(maxT);
    const hourlySlots = Math.max(0, Math.floor((lastHour - firstHour) / hour) + 1);
    const useHours = span >= hour * Math.max(1, requestedCount - 1) &&
      hourlySlots >= requestedCount;

    const unit = useHours ? hour : minute;
    // Include the actual endpoints in minute mode, even if they fall between
    // minute boundaries; show their minute rather than rounding to a future time.
    const first = useHours ? firstHour : Math.floor(minT / minute) * minute;
    const last = useHours ? lastHour : Math.floor(maxT / minute) * minute;
    const slots = Math.max(1, Math.floor((last - first) / unit) + 1);
    const count = Math.min(requestedCount, slots);
    return Array.from({ length: count }, (_, i) => {
      const slot = count === 1 ? Math.round((slots - 1) / 2) : Math.round(i * (slots - 1) / (count - 1));
      const tick = first + slot * unit;
      let t = Math.max(minT, Math.min(maxT, tick));
      if (!useHours && count > 1) {
        if (i === 0) t = minT;
        if (i === count - 1) t = maxT;
      }
      const ratio = count === 1 ? 0.5 : span > 0 ? (t - minT) / span : 0.5;
      return { t, ratio, label: format(t) };
    });
  }

  _timeLabelLayout(ticks, width, hasYAxis) {
    // All coordinates are CSS pixels, in the time axis's own coordinate
    // system. Keep timestamps unchanged; only position or hide their labels.
    const positions = ticks.map(() => null);
    if (!Number.isFinite(width) || width <= 0 || !ticks.length) return positions;
    const inset = 3;
    const gap = 4;
    const items = ticks.map((tick, index) => {
      const half = Math.max(1, Number(tick.width) || 26) / 2;
      const ratio = Math.max(0, Math.min(1, Number(tick.ratio) || 0));
      const edge = half + inset;
      return { index, half, ratio, x: Math.max(edge, Math.min(width - edge, ratio * width)) };
    }).filter(item => item.half * 2 + inset * 2 <= width);
    if (!items.length) return positions;

    const fits = (a, b) => b.x - a.x >= a.half + b.half + gap;
    const first = items[0], last = items[items.length - 1];
    if (items.length === 1 || !fits(first, last)) {
      // Only a single readable time fits: keep the actual central tick.
      const middle = items.reduce((best, item) =>
        Math.abs(item.ratio - 0.5) < Math.abs(best.ratio - 0.5) ? item : best, first);
      positions[middle.index] = width / 2;
      return positions;
    }

    // Retain both ends when possible. Keep interior labels at their
    // real tick positions, skipping only labels that would overlap.
    const chosen = [first];
    for (let i = 1; i < items.length - 1; i++) {
      const item = items[i];
      if (fits(chosen[chosen.length - 1], item) && fits(item, last)) chosen.push(item);
    }
    chosen.push(last);

    // Keep the familiar rightward inset on the first label next to the
    // vertical axis only when the following actual tick leaves enough room.
    // On a phone the previous hard-coded 56px minimum could cover tick #2.
    const next = chosen[1];
    const preferred = Math.max(first.x, hasYAxis ? 56 : 18);
    first.x = Math.min(preferred, next.x - first.half - next.half - gap);
    for (const item of chosen) positions[item.index] = item.x;
    return positions;
  }

  _layoutTimeAxis() {
    // This runs after the initial render / a changed graph overlay and on
    // actual axis resizing, never on unrelated HA state updates.
    const axis = this.shadowRoot?.querySelector?.(".graph-time-axis");
    if (!axis || typeof axis.querySelectorAll !== "function") {
      this._timeAxisResizeObserver?.disconnect();
      this._observedTimeAxis = null;
      return;
    }
    if (this._observedTimeAxis !== axis) {
      this._timeAxisResizeObserver?.disconnect();
      if (typeof ResizeObserver !== "undefined") {
        this._timeAxisResizeObserver = new ResizeObserver(() => this._layoutTimeAxis());
        this._timeAxisResizeObserver.observe(axis);
      }
      this._observedTimeAxis = axis;
    }
    const width = axis.clientWidth;
    if (!width) return;
    const labels = Array.from(axis.querySelectorAll("span"));
    const ticks = labels.map(el => ({
      ratio: parseFloat(el.style.getPropertyValue("--time-x")) / 100,
      // Visibility:hidden preserves the label's natural width on resize.
      // Round up and leave a safety pixel so fractional glyphs do not touch.
      width: Math.ceil(el.offsetWidth || 26) + 1,
    }));
    const positions = this._timeLabelLayout(ticks, width, axis.classList.contains("has-y-axis"));
    labels.forEach((el, i) => {
      const visible = positions[i] !== null;
      const visibility = visible ? "visible" : "hidden";
      if (el.style.visibility !== visibility) el.style.visibility = visibility;
      if (visible) {
        const pos = `${positions[i].toFixed(2)}px`;
        if (el.style.getPropertyValue("--time-position") !== pos) el.style.setProperty("--time-position", pos);
      }
    });
  }

  _graphSvg(accent) {
    this._canvasGraphData = null;
    const useCanvas = this._config.graph.renderer !== "svg";
    let points = this._cachedGraphPoints(this._history);
    const w = 640;
    const h = 124;
    const padX = 0;
    const padY = 6;
    const hours = Math.max(1, Number(this._config.graph.hours_to_show) || 24);
    const configuredEndT = Date.now();
    const configuredStartT = configuredEndT - hours * 3600000;

    // Recorder stores state changes, not periodic duplicates. A sensor that
    // has remained unchanged for the full period can have a single boundary
    // row, or no rows at all. The current HA state and its last_changed time
    // establish the interval during which the value has remained constant.
    // Extend only that verified interval; do not make up earlier values or
    // replace a real varying history. These are display endpoints only.
    const liveSensor = this._sensorState(this._selectedSensorConfig());
    const liveValue = this._numeric(liveSensor?.state);
    const liveSince = Date.parse(liveSensor?.last_changed);
    const agreesWithHistory = !points.length || points[points.length - 1].v === liveValue;
    if (Number.isFinite(liveValue) && Number.isFinite(liveSince) &&
        liveSince < configuredEndT && agreesWithHistory &&
        (points.length < 2 ||
          (liveSince <= configuredStartT && points.every((point) => point.v === liveValue))) &&
        (!this._historyLoading || points.length || liveSince <= configuredStartT)) {
      points = [
        { t: Math.max(configuredStartT, liveSince), v: liveValue },
        { t: configuredEndT, v: liveValue },
      ];
    }

    // Keep the last known boundary sample even when downsampling removed it.
    const seed = this._history.findLast(p => p.t <= configuredStartT);
    points = points.filter(p => p.t >= configuredStartT && p.t <= configuredEndT);
    if (seed && (!points.length || points[0].t > configuredStartT)) {
      points = [{ t: configuredStartT, v: seed.v }, ...points];
    }
    // Extend only the confirmed current numeric state. Never extrapolate an
    // unavailable sensor or bridge a mismatch with stale Recorder history.
    const lastSample = points[points.length - 1];
    const extendToNow = lastSample && Number.isFinite(liveValue) &&
      Number.isFinite(liveSince) && liveSince <= lastSample.t &&
      lastSample.v === liveValue && lastSample.t < configuredEndT;
    if (extendToNow && points.length === 1) {
      points = [...points, { t: configuredEndT, v: liveValue }];
    }

    if (!points || points.length < 2) {
      return `<div class="graph-empty">${this._historyLoading ? "Загрузка истории…" : "Нет данных графика"}</div>`;
    }

    // All metrics and activity layers share the same rolling time window.
    // Sparse history retains its actual timestamps instead of stretching.
    const minT = configuredStartT;
    const maxT = configuredEndT;

    // Keep the real extrema for the Min/Max labels, but use a robust range for
    // automatic Y scaling. A single bad Recorder sample must not flatten the
    // useful part of the graph. The source points themselves are NOT filtered.
    const graphValuePoints = points.filter((p) => p.t >= minT && p.t <= maxT);
    const scaleValues = (graphValuePoints.length >= 2 ? graphValuePoints : points)
      .map((p) => p.v)
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    const minPoint = points.reduce((a, b) => b.v < a.v ? b : a, points[0]);
    const maxPoint = points.reduce((a, b) => b.v > a.v ? b : a, points[0]);
    const rawMinV = minPoint.v;
    const rawMaxV = maxPoint.v;
    const percentile = (values, q) => {
      if (!values.length) return NaN;
      if (values.length === 1) return values[0];
      const pos = (values.length - 1) * q;
      const lo = Math.floor(pos);
      const hi = Math.ceil(pos);
      if (lo === hi) return values[lo];
      const f = pos - lo;
      return values[lo] + (values[hi] - values[lo]) * f;
    };
    // With enough samples, trim only the outer 5% for scale calculation.
    // Small histories keep their exact range to avoid surprising zoom.
    let minV = scaleValues.length >= 20 ? percentile(scaleValues, 0.05) : scaleValues[0];
    let maxV = scaleValues.length >= 20 ? percentile(scaleValues, 0.95) : scaleValues[scaleValues.length - 1];
    if (!Number.isFinite(minV) || !Number.isFinite(maxV)) {
      minV = rawMinV;
      maxV = rawMaxV;
    }
    const targetCfg = this._config.graph.activity?.target_temperature || {};
    const currentRoom = this._currentRoom();
    const targetKey = this._selectedMetric === "temperature"
      ? "temperature"
      : (this._selectedMetric === "humidity" ? "humidity" : null);
    const cachedTargetRows = this._activityHistoryByRoom.get(currentRoom?.id)?.history?.target || [];
    const liveTarget = targetKey
      ? this._numeric(this._hass?.states?.[currentRoom?.climate]?.attributes?.[targetKey])
      : NaN;
    // Only the actually displayed target may influence automatic Y scaling.
    const canUseTarget = this._activityEnabled() && targetCfg.enabled !== false && targetKey &&
      (targetKey === "temperature" || Number.isFinite(liveTarget));
    if (canUseTarget) {
      let previous = NaN;
      for (const point of cachedTargetRows) {
        const value = this._numeric(point[targetKey]);
        if (!Number.isFinite(value)) continue;
        if (point.t <= minT) { previous = value; continue; }
        if (point.t > maxT) break;
        minV = Math.min(minV, value);
        maxV = Math.max(maxV, value);
      }
      if (Number.isFinite(previous)) {
        minV = Math.min(minV, previous);
        maxV = Math.max(maxV, previous);
      }
      if (Number.isFinite(liveTarget)) {
        minV = Math.min(minV, liveTarget);
        maxV = Math.max(maxV, liveTarget);
      }
    }

    const verticalAxis = this._config.graph.vertical_axis || {};
    const configuredMinV = Number(verticalAxis.min);
    const configuredMaxV = Number(verticalAxis.max);
    const hasConfiguredMin = verticalAxis.min !== null && verticalAxis.min !== "" && Number.isFinite(configuredMinV);
    const hasConfiguredMax = verticalAxis.max !== null && verticalAxis.max !== "" && Number.isFinite(configuredMaxV);
    const validConfiguredRange = hasConfiguredMin && hasConfiguredMax && configuredMinV < configuredMaxV;

    if (validConfiguredRange) {
      minV = configuredMinV;
      maxV = configuredMaxV;
    } else {
      const valueRange = maxV - minV;
      const visualPad = valueRange > 0 ? valueRange * 0.10 : 0.5;
      minV -= visualPad;
      maxV += visualPad;
    }

    const x = (t) => padX + ((t - minT) / Math.max(1, maxT - minT)) * (w - padX * 2);
    const y = (v) => h - padY - ((v - minV) / Math.max(0.0001, maxV - minV)) * (h - padY * 2);
    const coords = points
      .filter((p) => p.t >= minT && p.t <= maxT)
      .map((p) => ({ x: x(p.t), y: y(p.v), t: p.t, v: p.v }));

    if (coords.length < 2) {
      return `<div class="graph-empty">Нет данных графика</div>`;
    }

    let line = this._graphPath(coords);
    const first = coords[0];
    let last = coords[coords.length - 1];
    // Append a straight segment AFTER smoothing to avoid overshoot on a
    // long unchanged tail. The same path bounds the activity fill.
    if (extendToNow && last.t < maxT) {
      last = { ...last, x: x(maxT), t: maxT };
      line += ` L${last.x.toFixed(1)},${last.y.toFixed(1)}`;
    }
    const area = `${line} L${last.x.toFixed(1)},${h} L${first.x.toFixed(1)},${h} Z`;
    const metricMeta = SENSOR_META[this._selectedMetric] || {};
    const sensor = this._currentRoom()?.sensors?.[this._selectedMetric];
    const state = this._sensorState(sensor);
    const unit = sensor?.unit ?? state?.attributes?.unit_of_measurement ?? metricMeta.fallbackUnit ?? "";
    const digits = Number.isInteger(sensor?.precision) ? sensor.precision : (metricMeta.digits ?? 1);
    const formatValue = (value) => {
      const fixed = Number(value).toFixed(digits);
      const trimmed = fixed.replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1");
      return `${trimmed}${unit ? ` ${unit}` : ""}`;
    };
    const formatTime = (t) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    const color = accent || "var(--climate-accent)";
    const showExtrema = this._config.graph.show_extrema !== false;
    const activityEnabled = this._activityEnabled();
    const activityRects = this._activityRects(minT, maxT, w, h, useCanvas);
    const targetTemperaturePath = activityEnabled ? this._targetTemperaturePath(minT, maxT, x, y, useCanvas) : "";
    if (useCanvas) {
      this._canvasGraphData = {
        w, h, line, area, color, activityEnabled, activityRects,
        target: targetTemperaturePath,
        lineWidth: Number(this._config.graph.line_width) || 2,
      };
    }

    const timeLabelCountRaw = Number(this._config.graph.time_labels);
    const timeLabelCount = Number.isFinite(timeLabelCountRaw)
      ? Math.max(0, Math.min(8, Math.round(timeLabelCountRaw)))
      : 4;
    const ticks = this._timeTicks(minT, maxT, timeLabelCount);
    const timeLabels = ticks.map((tick) =>
      `<span style="--time-x:${(tick.ratio * 100).toFixed(3)}%">${this._escape(tick.label)}</span>`
    ).join("");

    const showVerticalAxis = verticalAxis.show === true;
    const verticalAxisLabels = showVerticalAxis
      ? `<div class="graph-y-axis"><span class="y-max">${this._escape(formatValue(maxV))}</span><span class="y-min">${this._escape(formatValue(minV))}</span></div>`
      : "";

    return `
      ${showExtrema ? `<div class="graph-extrema">
        <div class="extrema-block min-block"><span class="extrema-label">Min</span><span class="extrema-value">${this._escape(formatValue(rawMinV))}</span><span class="extrema-time">${this._escape(formatTime(minPoint.t))}</span></div>
        <div class="extrema-block max-block"><span class="extrema-label">Max</span><span class="extrema-value">${this._escape(formatValue(rawMaxV))}</span><span class="extrema-time">${this._escape(formatTime(maxPoint.t))}</span></div>
      </div>` : ""}
      ${useCanvas ? `<canvas class="graph-canvas" width="1280" height="248" role="img" aria-label="График"></canvas>` : `<svg class="graph-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-label="График">
        <defs>
          <linearGradient id="lokio-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${color}" stop-opacity="0.18" />
            <stop offset="100%" stop-color="${color}" stop-opacity="0" />
          </linearGradient>
          <linearGradient id="lokio-x-mask" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="white" stop-opacity="0" />
            <stop offset="17%" stop-color="white" stop-opacity="1" />
            <stop offset="83%" stop-color="white" stop-opacity="1" />
            <stop offset="100%" stop-color="white" stop-opacity="0" />
          </linearGradient>
          <linearGradient id="lokio-y-mask" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="white" stop-opacity="1" />
            <stop offset="65%" stop-color="white" stop-opacity="1" />
            <stop offset="100%" stop-color="white" stop-opacity="0" />
          </linearGradient>
          <mask id="lokio-edge-mask" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}">
            <rect width="100%" height="100%" fill="url(#lokio-x-mask)" />
          </mask>
          <mask id="lokio-bottom-mask" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}">
            <rect width="100%" height="100%" fill="url(#lokio-y-mask)" />
          </mask>
          <clipPath id="lokio-graph-area-clip">
            <path d="${area}" />
          </clipPath>
        </defs>
        ${activityEnabled ? "" : `<g mask="url(#lokio-edge-mask)">
          <g mask="url(#lokio-bottom-mask)">
            <path d="${area}" fill="url(#lokio-fill)" />
          </g>
        </g>`}
        ${activityRects ? `<g clip-path="url(#lokio-graph-area-clip)">${activityRects}</g>` : ""}
        <g mask="url(#lokio-edge-mask)">
          <path d="${line}" fill="none" stroke="${color}" stroke-width="${Number(this._config.graph.line_width) || 2}" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
        </g>
        ${targetTemperaturePath ? `<g class="target-temperature-layer">${targetTemperaturePath}</g>` : ""}
      </svg>`}
      ${verticalAxisLabels}
      ${timeLabels ? `<div class="graph-time-axis${showVerticalAxis ? " has-y-axis" : ""}" style="--time-label-count:${ticks.length}">${timeLabels}</div>` : ""}`;
  }

  _drawCanvasGraph() {
    const data = this._canvasGraphData;
    if (this._config.graph.renderer !== "canvas") {
      this._canvasResizeObserver?.disconnect();
      this._observedCanvas = null;
      return;
    }
    const canvas = this.shadowRoot.querySelector(".graph-canvas");
    if (!canvas) return;
    if (typeof ResizeObserver !== "undefined" && this._observedCanvas !== canvas) {
      this._canvasResizeObserver?.disconnect();
      this._canvasResizeObserver = new ResizeObserver(() => this._drawCanvasGraph());
      this._canvasResizeObserver.observe(canvas);
      this._observedCanvas = canvas;
    }
    const cssWidth = canvas.clientWidth || 640;
    const cssHeight = canvas.clientHeight || 102;
    const dpr = Math.min(3, Math.max(1, globalThis.devicePixelRatio || 1));
    const pixelWidth = Math.max(1, Math.round(cssWidth * dpr));
    const pixelHeight = Math.max(1, Math.round(cssHeight * dpr));
    const resized = canvas.width !== pixelWidth || canvas.height !== pixelHeight;
    if (canvas === this._lastCanvas && data === this._lastCanvasData && !resized) return;
    if (resized) { canvas.width = pixelWidth; canvas.height = pixelHeight; }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    if (!data) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      this._lastCanvas = canvas;
      this._lastCanvasData = null;
      return;
    }
    const { w, h, line, area, activityEnabled, activityRects, target, lineWidth } = data;
    const colorStyle = getComputedStyle(canvas);
    const resolveColor = (value, fallback = "#ff9d45") => {
      let color = String(value || fallback).trim();
      for (let i = 0; i < 5; i++) {
        const match = color.match(/^var\(\s*(--[\w-]+)\s*(?:,\s*(.*))?\)$/);
        if (!match) break;
        color = colorStyle.getPropertyValue(match[1]).trim() || match[2] || fallback;
      }
      return color;
    };
    const color = resolveColor(data.color);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const areaPath = new Path2D(area);
    const linePath = new Path2D(line);

    if (activityEnabled) {
      ctx.save();
      ctx.clip(areaPath);
      for (const rect of activityRects) {
        ctx.globalAlpha = rect.opacity;
        ctx.fillStyle = resolveColor(rect.fill);
        ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
      }
      ctx.restore();
    } else {
      ctx.save();
      const fill = ctx.createLinearGradient(0, 0, 0, h);
      fill.addColorStop(0, color);
      fill.addColorStop(1, "transparent");
      ctx.globalAlpha = 0.18;
      ctx.fillStyle = fill;
      ctx.fill(areaPath);
      ctx.restore();
    }
    // Fade only the ordinary fill; Canvas uses a narrower horizontal fade than SVG.
    if (!activityEnabled) {
      ctx.save();
      ctx.globalCompositeOperation = "destination-in";
      const bottom = ctx.createLinearGradient(0, 0, 0, h);
      bottom.addColorStop(0, "white");
      bottom.addColorStop(0.65, "white");
      bottom.addColorStop(1, "transparent");
      ctx.fillStyle = bottom;
      ctx.fillRect(0, 0, w, h);
      const edge = ctx.createLinearGradient(0, 0, w, 0);
      for (const [offset, alpha] of [[0, 0], [0.085, 1], [0.915, 1], [1, 0]]) {
        edge.addColorStop(offset, alpha ? "white" : "transparent");
      }
      ctx.fillStyle = edge;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
    // Transform geometry into CSS pixels, not the stroke width.
    ctx.setTransform(canvas.width / cssWidth, 0, 0, canvas.height / cssHeight, 0, 0);
    const scaledPath = (path) => {
      const result = new Path2D();
      result.addPath(path, new DOMMatrix([cssWidth / w, 0, 0, cssHeight / h, 0, 0]));
      return result;
    };
    ctx.save();
    const stroke = ctx.createLinearGradient(0, 0, cssWidth, 0);
    stroke.addColorStop(0, "transparent");
    stroke.addColorStop(0.085, color);
    stroke.addColorStop(0.915, color);
    stroke.addColorStop(1, "transparent");
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke(scaledPath(linePath));
    ctx.restore();

    if (target) {
      ctx.save();
      ctx.strokeStyle = resolveColor(target.color, "#66bb6a");
      ctx.globalAlpha = target.opacity;
      ctx.lineWidth = target.width;
      ctx.stroke(scaledPath(new Path2D(target.d)));
      ctx.restore();
    }
    this._lastCanvas = canvas;
    this._lastCanvasData = data;
  }

  _visibleSignature() {
    const room = this._currentRoom();
    if (!room || !this._hass) return "";
    const climate = this._entity(room.climate);
    const attrs = climate?.attributes || {};
    const values = [room.id, this._selectedMetric, climate?.state, attrs.hvac_action,
      attrs.preset_mode, attrs.temperature,
      room.target_temperature_visible !== false ? this._entity(room.sensors?.temperature?.entity)?.state : null,
      this._selectedMetric === "humidity" && this._activityEnabled() ? attrs.humidity : null];
    for (const [metric, sensor] of Object.entries(room.sensors || {})) {
      values.push(this._formatSensor(metric, sensor));
      if (metric === this._selectedMetric) {
        const entity = this._sensorState(sensor);
        values.push(entity?.attributes?.unit_of_measurement, entity?.state, entity?.last_changed);
      }
    }
    for (const kind of ["ac", "radiator", "floor_heating", "hrv"]) {
      if (room[kind]) values.push(this._entity(room[kind])?.state);
    }
    for (const r of this._config.rooms) {
      const temp = this._numeric(this._entity(r.sensors?.temperature?.entity)?.state);
      values.push(this._entity(r.climate)?.state, Number.isFinite(temp) ? temp.toFixed(1) : null);
    }
    return JSON.stringify(values);
  }

  _graphMarkup(color) {
    if (this._config.graph.renderer === "disabled") {
      this._canvasGraphData = null;
      return `<div class="graph-diagnostic-hidden" aria-hidden="true"></div>`;
    }
    const room = this._currentRoom();
    const sensor = room?.sensors?.[this._selectedMetric];
    const attrs = this._entity(room?.climate)?.attributes || {};
    const targetKey = ["temperature", "humidity"].includes(this._selectedMetric) ? this._selectedMetric : null;
    const target = this._activityEnabled() && this._config.graph.activity.target_temperature.enabled !== false && targetKey
      ? attrs[targetKey] : null;
    const sensorState = this._sensorState(sensor);
    const key = [room, this._selectedMetric, color, this._history,
      this._activityEnabled() ? this._activityHistory : null, target,
      sensor?.unit ?? sensorState?.attributes?.unit_of_measurement,
      sensorState?.state, sensorState?.last_changed,
      this._history.length < 2 && this._historyLoading, Math.floor(Date.now() / 60000)];
    const cached = this._graphCache;
    if (cached && key.every((part, i) => Object.is(part, cached.key[i]))) return cached.html;
    const computed = this._graphSvg(color);
    const html = this._config.graph.renderer === "hidden" ? `<div class="graph-diagnostic-hidden" aria-hidden="true"></div>` : computed;
    this._graphCache = { key, html };
    return html;
  }

  _setText(el, value) {
    if (el && el.textContent.trim() !== value) el.textContent = value;
  }

  _setAttr(el, name, value) {
    if (el && el.getAttribute(name) !== value) el.setAttribute(name, value);
  }

  _canvasShell() {
    return `<canvas class="graph-canvas" width="1280" height="248" role="img" aria-label="График"></canvas><div class="graph-overlay"></div>`;
  }

  _patchGraphNodes(parent, desired) {
    // Reconcile labels in place; only add/remove nodes when their structure changes.
    for (let i = 0; i < desired.childNodes.length; i++) {
      const next = desired.childNodes[i];
      let current = parent.childNodes[i];
      if (!current || current.nodeType !== next.nodeType || current.nodeName !== next.nodeName) {
        const copy = next.cloneNode(true);
        if (current) parent.replaceChild(copy, current);
        else parent.appendChild(copy);
        continue;
      }
      if (current.nodeType === 3) {
        if (current.nodeValue !== next.nodeValue) current.nodeValue = next.nodeValue;
      } else if (current.nodeType === 1) {
        for (const attr of Array.from(current.attributes)) {
          if (!next.hasAttribute(attr.name)) current.removeAttribute(attr.name);
        }
        for (const attr of Array.from(next.attributes)) this._setAttr(current, attr.name, attr.value);
        this._patchGraphNodes(current, next);
      }
    }
    while (parent.childNodes.length > desired.childNodes.length) parent.removeChild(parent.lastChild);
  }

  _updateCanvasOverlay(markup) {
    const overlay = this.shadowRoot.querySelector(".graph-overlay");
    if (!overlay) return;
    const template = document.createElement("template");
    template.innerHTML = markup;
    template.content.querySelector("canvas")?.remove();
    this._patchGraphNodes(overlay, template.content);
  }

  _patchView(room, mode, action, preset, target, difference, accent, graphColor) {
    // Keep controls and icons mounted. In particular a sensor must not be
    // removed from the DOM between pointerdown and pointerup/long press.
    const root = this.shadowRoot;
    this._setAttr(root.querySelector(".root-card"), "style", `--climate-accent:${accent}`);
    this._setAttr(root.querySelector(".climate-icon-wrap ha-icon"), "icon", this._modeIcon(mode));
    const statusText = `${MODE_LABELS[mode] || mode || "—"} • ${ACTION_LABELS[action] || action || "—"}`;
    const statusElement = root.querySelector(".status");
    this._setText(statusElement, statusText);
    this._setAttr(statusElement, "title", statusText);
    this._setText(root.querySelector(".preset"), PRESET_LABELS[preset] || preset || "—");
    root.querySelectorAll(".sensor").forEach((el) => {
      const metric = el.dataset.metric;
      el.classList.toggle("active", metric === this._selectedMetric);
      this._setText(el.querySelector("span"), this._formatSensor(metric, room.sensors[metric]));
    });
    root.querySelectorAll("[data-device-kind]").forEach((el) => {
      const kind = el.dataset.deviceKind;
      const icon = el.querySelector("ha-icon");
      this._setAttr(icon, "icon", this._deviceIcon(room, kind));
      this._setAttr(icon, "style", `color:${this._deviceColor(room, kind)}`);
      if (kind === "floor_heating" && room.floor_heating_temperature_visible !== false) {
        this._setText(el.querySelector(".floor-device-temperature"), this._floorButtonTemperature(room));
      }
    });
    if (room.target_temperature_visible !== false) {
      this._setText(root.querySelector(".target-value"), Number.isFinite(target) ? `${target.toFixed(1)}°C` : "—");
      const el = root.querySelector(".difference");
      this._setAttr(el, "class", `difference ${Number.isFinite(difference) && difference > 0 ? "positive" : Number.isFinite(difference) && difference < 0 ? "negative" : "neutral"}`);
      this._setText(el, Number.isFinite(difference) ? `${difference > 0 ? "+" : ""}${difference.toFixed(1)}°C` : "—");
    }
    root.querySelectorAll("[data-room]").forEach((el) => {
      const r = this._config.rooms.find((candidate) => candidate.id === el.dataset.room);
      if (!r) return;
      const state = this._entity(r.climate)?.state || "off";
      const temp = this._numeric(this._entity(r.sensors?.temperature?.entity)?.state);
      el.classList.toggle("selected", room.id === r.id);
      const icon = el.querySelector("ha-icon");
      this._setAttr(icon, "icon", this._modeIcon(state));
      this._setAttr(icon, "style", `color:${this._modeColor(state)}`);
      this._setText(el.querySelector(".room-temp"), Number.isFinite(temp) ? `${temp.toFixed(1)}°` : "—");
    });
    const markup = this._graphMarkup(graphColor);
    if (markup !== this._renderedGraph) {
      if (this._config.graph.renderer === "canvas") this._updateCanvasOverlay(markup);
      else root.querySelector(".graph").innerHTML = markup;
      this._renderedGraph = markup;
      this._layoutTimeAxis();
    }
    this._drawCanvasGraph();
  }

  _render() {
    if (!this.shadowRoot || !this._config) return;
    if (!this._hass) {
      this.shadowRoot.innerHTML = `<ha-card><div style="padding:16px">Lokio Climate Card: ожидание Home Assistant…</div></ha-card>`;
      this._layoutTimeAxis();
      this._renderRoom = null;
      return;
    }

    const room = this._currentRoom();
    if (!room) return;
    const climate = this._entity(room.climate);
    const mode = climate?.state || "off";
    const action = climate?.attributes?.hvac_action || "off";
    const preset = climate?.attributes?.preset_mode || "none";
    const targetVisible = room.target_temperature_visible !== false;
    const target = this._numeric(climate?.attributes?.temperature);
    const currentTemp = this._numeric(this._entity(room.sensors?.temperature?.entity)?.state);
    const difference = Number.isFinite(target) && Number.isFinite(currentTemp) ? target - currentTemp : NaN;
    const accent = this._modeColor(mode);
    const selectedSensor = room.sensors?.[this._selectedMetric];
    const selectedSensorMeta = SENSOR_META[this._selectedMetric] || {};
    const graphColor = selectedSensor?.color || selectedSensorMeta.color || accent;
    this._uiSignature = this._visibleSignature();

    if (this._renderRoom === room && this.shadowRoot.querySelector(".root-card")) {
      this._patchView(room, mode, action, preset, target, difference, accent, graphColor);
      return;
    }
    // A different room/configuration can change the structure of the card.
    clearTimeout(this._holdTimer);
    this._holdTimer = null;
    this._holdTriggered = false;
    this._renderRoom = room;
    this._renderedGraph = this._graphMarkup(graphColor);

    const sensorsHtml = Object.entries(room.sensors || {}).map(([metric, sensor]) => {
      if (!sensor?.entity) return "";
      const meta = SENSOR_META[metric] || {};
      const active = metric === this._selectedMetric;
      const icon = sensor.icon || meta.icon || "mdi:gauge";
      const color = sensor.color || meta.color || "var(--primary-color)";
      return `
        <button class="sensor ${active ? "active" : ""}" data-metric="${this._escape(metric)}" data-entity="${this._escape(sensor.entity)}" style="--sensor-color:${color}"${metric === "floor_temperature" ? ' title="Температура тёплого пола" aria-label="График температуры тёплого пола"' : ''}>
          <ha-icon icon="${this._escape(icon)}"></ha-icon>
          <span>${this._escape(this._formatSensor(metric, sensor))}</span>
        </button>`;
    }).join("");

    const deviceDefs = [
      { kind: "ac", entity: room.ac, title: "Кондиционер" },
      { kind: "radiator", entity: room.radiator, title: "Радиатор" },
      { kind: "floor_heating", entity: room.floor_heating, title: "Тёплый пол" },
      { kind: "hrv", entity: room.hrv, title: "Вентиляция / HRV" },
    ].filter((item) => Boolean(item.entity));
    const devices = deviceDefs.map((item, index) => {
      const floor = item.kind === "floor_heating";
      const floorTemp = floor && room.floor_heating_temperature_visible !== false && room.sensors.floor_temperature?.entity;
      return `${index ? '<span class="device-separator"></span>' : ''}<button class="device${floorTemp ? " floor-with-temperature" : ""}" data-device-kind="${item.kind}" data-device-entity="${this._escape(item.entity)}" title="${this._escape(item.title)}"><ha-icon icon="${this._escape(this._deviceIcon(room, item.kind))}" style="color:${this._deviceColor(room, item.kind)}"></ha-icon>${floorTemp ? `<span class="floor-device-temperature">${this._escape(this._floorButtonTemperature(room))}</span>` : ""}</button>`;
    }).join("");

    const roomButtons = this._config.rooms.length > 1 ? `
      <div class="room-grid" style="--room-columns:${Math.max(1, Math.min(8, Math.round(Number(this._config.room_columns) || 4)))}">
        ${this._config.rooms.map((r) => {
          const st = this._entity(r.climate);
          const temp = this._numeric(this._entity(r.sensors?.temperature?.entity)?.state);
          return `<button class="room-button ${r.id === room.id ? "selected" : ""}" data-room="${this._escape(r.id)}">
            <span class="room-name">${this._escape(r.name)}</span>
            <ha-icon icon="${this._escape(this._modeIcon(st?.state || "off"))}" style="color:${this._modeColor(st?.state || "off")}"></ha-icon>
            <span class="room-temp">${Number.isFinite(temp) ? `${temp.toFixed(1)}°` : "—"}</span>
          </button>`;
        }).join("")}
      </div>` : "";

    this.shadowRoot.innerHTML = `
      <style>${this._styles()}</style>
      <ha-card class="root-card${room.sensors.floor_temperature?.entity ? " has-floor-sensor" : ""}" style="--climate-accent:${accent}">
        <div class="main ${targetVisible ? "with-target" : "without-target"}${room.floor_heating ? " has-floor-heating" : ""}${room.sensors.floor_temperature?.entity ? " has-floor-sensor" : ""}">
          <div class="top${deviceDefs.length ? "" : " no-devices"}">
            <button class="header" id="header">
              <span class="climate-icon-wrap"><ha-icon icon="${this._escape(this._modeIcon(mode))}"></ha-icon></span>
              <span class="header-text">
                <span class="title">${this._escape(room.name)}</span>
                <span class="status" title="${this._escape(MODE_LABELS[mode] || mode || "—")} • ${this._escape(ACTION_LABELS[action] || action || "—")}">${this._escape(MODE_LABELS[mode] || mode || "—")} • ${this._escape(ACTION_LABELS[action] || action || "—")}</span>
                <span class="preset">${this._escape(PRESET_LABELS[preset] || preset || "—")}</span>
              </span>
            </button>
            <div class="devices device-count-${deviceDefs.length}">${devices}</div>
          </div>
          <div class="sensors">${sensorsHtml}</div>
          <div class="graph${this._config.graph.renderer !== "svg" ? " graph-fixed" : ""}">${this._config.graph.renderer === "canvas" ? this._canvasShell() : this._renderedGraph}</div>

          ${targetVisible ? `
            <div class="target">
              <button class="target-btn" data-target-delta="0.5"><ha-icon icon="mdi:chevron-up"></ha-icon></button>
              <div class="target-value">${Number.isFinite(target) ? `${target.toFixed(1)}°C` : "—"}</div>
              <div class="difference ${Number.isFinite(difference) ? (difference > 0 ? "positive" : difference < 0 ? "negative" : "neutral") : "neutral"}">
                ${Number.isFinite(difference) ? `${difference > 0 ? "+" : ""}${difference.toFixed(1)}°C` : "—"}
              </div>
              <button class="target-btn" data-target-delta="-0.5"><ha-icon icon="mdi:chevron-down"></ha-icon></button>
            </div>` : ""}
        </div>
      </ha-card>
      ${roomButtons}
    `;

    if (this._config.graph.renderer === "canvas") this._updateCanvasOverlay(this._renderedGraph);
    this._layoutTimeAxis();
    this._drawCanvasGraph();
    this.shadowRoot.querySelectorAll("[data-room]").forEach((el) => {
      el.onclick = () => this._selectRoom(el.dataset.room);
    });

    this.shadowRoot.querySelectorAll(".sensor").forEach((el) => {
      this._bindLongPress(
        el,
        () => this._selectMetric(el.dataset.metric),
        () => this._fireMoreInfo(el.dataset.entity)
      );
    });

    this.shadowRoot.querySelectorAll("[data-device-entity]").forEach((el) => {
      el.onclick = () => this._fireMoreInfo(el.dataset.deviceEntity);
    });

    this.shadowRoot.querySelectorAll("[data-target-delta]").forEach((el) => {
      el.onclick = () => this._changeTarget(Number(el.dataset.targetDelta));
    });


    this._bindLongPress(
      this.shadowRoot.getElementById("header"),
      () => this._fireMoreInfo(room.climate),
      () => this._fireMoreInfo(room.reason)
    );

  }

  _styles() {
    return `
      :host { display:block; isolation:isolate; container-type:inline-size; }
      * { box-sizing:border-box; }
      button { font:inherit; color:inherit; -webkit-tap-highlight-color:transparent; }
      .root-card {
        height:230px;
        padding:14px 18px 4px 18px;
        border-radius:20px;
        background:var(--lokio-button-card-background-color, var(--ha-card-background, var(--card-background-color)));
        border:1px solid var(--lokio-climate-control-border, var(--divider-color));
        box-shadow:none;
        overflow:hidden;
      }
      .main { height:100%; display:grid; column-gap:2px; row-gap:0; }
      .main.with-target {
        grid-template-areas:"top top" "sensors target" "graph target";
        grid-template-columns:minmax(0,1fr) 96px;
        grid-template-rows:44px 48px 1fr;
      }
      .main.without-target {
        grid-template-areas:"top" "sensors" "graph";
        grid-template-columns:minmax(0,1fr);
        grid-template-rows:44px 48px 1fr;
      }
      /* The top row owns the full card width; device icons never occupy
         the room status or target-control grid area. */
      .top { grid-area:top; display:grid; grid-template-columns:minmax(0,1fr) max-content; column-gap:8px; align-items:start; min-width:0; }
      .top.no-devices { grid-template-columns:minmax(0,1fr); column-gap:0; }
      .top.no-devices .devices { display:none; }
      .header {
        min-width:0; width:100%; border:0; background:transparent; padding:0; margin:0;
        display:grid; grid-template-areas:"icon title" "icon status" "icon preset";
        grid-template-columns:40px minmax(0,1fr); grid-template-rows:18px 13px 13px;
        column-gap:8px; align-items:center; text-align:left; cursor:pointer;
      }
      .climate-icon-wrap {
        grid-area:icon; width:36px; height:36px; border-radius:12px;
        display:flex; align-items:center; justify-content:center;
        background:color-mix(in srgb, var(--climate-accent) 15%, transparent);
        border:1px solid color-mix(in srgb, var(--climate-accent) 45%, transparent);
      }
      .climate-icon-wrap ha-icon { width:21px; height:21px; color:var(--climate-accent); display:block; margin:0; --mdc-icon-size:21px; }
      .header-text { display:contents; }
      .title { grid-area:title; align-self:end; font-size:14px; font-weight:500; line-height:18px; color:var(--lokio-climate-text-color, var(--primary-text-color)); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .status { grid-area:status; font-size:10px; line-height:13px; color:var(--lokio-button-card-state-color, var(--secondary-text-color)); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .preset { grid-area:preset; font-size:10px; line-height:13px; color:var(--lokio-button-card-state-color, var(--secondary-text-color)); opacity:.8; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .devices { height:44px; display:flex; align-items:center; justify-content:flex-end; justify-self:end; gap:6px; transform:translateY(-6px); }
      .devices.device-count-3 { gap:2px; }
      .device { width:30px; height:30px; padding:0; border:0; background:transparent; display:flex; align-items:center; justify-content:center; cursor:pointer; }
      .devices.device-count-3 .device { width:21px; }
      .has-floor-heating .devices { gap:3px; }
      .has-floor-heating .devices .device { width:25px; flex-shrink:0; }
      .has-floor-heating .devices.device-count-4 .device { width:21px; }
      .has-floor-heating .devices .floor-with-temperature, .has-floor-heating .devices.device-count-4 .floor-with-temperature { position:relative; width:46px; height:44px; }
      .floor-device-temperature { position:absolute; top:calc(50% + 11px); left:50%; transform:translateX(-50%); font-size:10px; line-height:11px; white-space:nowrap; color:var(--lokio-climate-text-color, var(--primary-text-color)); pointer-events:none; }
      .main.has-floor-sensor .sensors { gap:7px; flex-wrap:wrap; align-content:center; }
      .main.has-floor-sensor .sensor { grid-template-columns:18px auto; column-gap:3px; }
      @container (max-width:430px) {
        .root-card.has-floor-sensor { height:252px; }
        .main.has-floor-sensor { grid-template-rows:44px 70px 1fr; }
        .main.has-floor-sensor .sensors { gap:0 7px; }
      }
      .device ha-icon { width:21px; height:21px; display:block; margin:0; --mdc-icon-size:21px; }
      .device-separator { width:1px; height:18px; background:var(--lokio-climate-control-border, var(--divider-color)); opacity:.8; }
      .sensors { grid-area:sensors; position:relative; z-index:2; transform:translateY(-5px); display:flex; align-items:center; gap:12px; min-width:0; overflow:visible; }
      .sensor { position:relative; height:25px; padding:0; border:0; background:transparent; display:grid; grid-template-columns:20px auto; column-gap:5px; align-items:center; cursor:pointer; white-space:nowrap; touch-action:manipulation; user-select:none; -webkit-user-select:none; }
      .sensor ha-icon { width:18px; height:18px; color:var(--lokio-climate-icon-color, var(--secondary-text-color)); display:block; margin:0; --mdc-icon-size:18px; transform:translateY(-2px); pointer-events:none; }
      .sensor:active { background:color-mix(in srgb, var(--primary-text-color) 5%, transparent); }
      .sensor.active ha-icon { color:var(--sensor-color); }
      .sensor span { font-size:14px; line-height:24px; color:var(--lokio-climate-text-color, var(--primary-text-color)); pointer-events:none; }
      .graph { grid-area:graph; align-self:start; position:relative; z-index:1; transform:translateY(-32px); min-width:0; height:155px; overflow:visible; }
      .graph-fixed { min-height:155px; max-height:155px; }
      .graph-overlay, .graph-diagnostic-hidden { position:absolute; inset:0; pointer-events:none; }
      .graph-extrema { position:absolute; left:0; right:30px; top:18px; height:30px; display:flex; justify-content:space-between; align-items:flex-start; padding:0; pointer-events:none; z-index:2; }
      .extrema-block { display:flex; flex-direction:column; gap:0; color:var(--lokio-button-card-state-color, var(--secondary-text-color)); font-family:inherit; font-size:8px; font-weight:400; line-height:10px; opacity:.9; }
      .max-block { align-items:flex-end; text-align:right; }
      .extrema-label, .extrema-value, .extrema-time { display:block; }
      .graph-svg { position:absolute; left:-14px; right:-18px; bottom:18px; width:calc(100% + 32px); height:102px; display:block; overflow:visible; }
      .graph-canvas { position:absolute; left:-14px; right:-18px; bottom:18px; width:calc(100% + 32px); height:102px; display:block; overflow:visible; }
      .graph-y-axis { position:absolute; left:-8px; top:35px; bottom:23px; display:flex; flex-direction:column; justify-content:space-between; align-items:flex-start; pointer-events:none; color:var(--lokio-button-card-state-color, var(--secondary-text-color)); font-size:9px; font-weight:400; line-height:10px; opacity:.82; z-index:3; }
      .graph-y-axis span { white-space:nowrap; }
      .graph-time-axis { position:absolute; left:-8px; right:-12px; bottom:4px; height:10px; display:block; pointer-events:none; color:var(--lokio-button-card-state-color, var(--secondary-text-color)); font-size:9px; font-weight:400; line-height:10px; opacity:.82; z-index:3; }
      .graph-time-axis span { position:absolute; bottom:0; left:var(--time-position, clamp(13px, var(--time-x), calc(100% - 13px))); transform:translateX(-50%); text-align:center; white-space:nowrap; }
      .graph-time-axis span:first-child { left:var(--time-position, clamp(18px, var(--time-x), calc(100% - 13px))); }
      .graph-time-axis span:only-child { left:var(--time-position, 50%); }
      .graph-empty { height:145px; display:flex; align-items:center; justify-content:center; color:var(--secondary-text-color); font-size:11px; opacity:.7; }
      .target { grid-area:target; transform:translateX(8px); height:145px; align-self:start; display:grid; grid-template-rows:38px 38px 25px 38px; row-gap:2px; justify-items:center; align-items:center; }
      .target-btn { width:57px; height:38px; padding:0; border-radius:12px; background:var(--lokio-climate-control-background, color-mix(in srgb, var(--primary-text-color) 6%, transparent)); border:1px solid var(--lokio-climate-control-border, var(--divider-color)); box-shadow:none; cursor:pointer; display:grid; place-items:center; line-height:0; }
      .target-btn ha-icon { width:18px; height:18px; color:var(--lokio-climate-control-icon-color, var(--secondary-text-color)); display:block; margin:0; --mdc-icon-size:18px; }
      .target-value { font-size:30px; font-weight:400; line-height:38px; color:var(--lokio-climate-text-color, var(--primary-text-color)); white-space:nowrap; }
      .difference { height:25px; min-width:55px; padding:0 8px; border-radius:12px; display:flex; align-items:center; justify-content:center; font-size:12px; font-weight:500; }
      .difference.negative { color:#4fc3f7; background:color-mix(in srgb, #4fc3f7 22%, transparent); }
      .difference.positive { color:#ff9d45; background:color-mix(in srgb, #ff9d45 25%, transparent); }
      .difference.neutral { color:var(--lokio-climate-difference-color, var(--secondary-text-color)); background:var(--lokio-climate-difference-background, color-mix(in srgb, var(--primary-text-color) 6%, transparent)); }
      .room-grid { margin-top:8px; display:grid; grid-template-columns:repeat(var(--room-columns, 4), minmax(0,1fr)); gap:8px; }
      .room-button { height:50px; padding:6px; border-radius:10px; background:var(--lokio-button-card-background-color, var(--ha-card-background, var(--card-background-color))); box-shadow:none; border:1px solid var(--lokio-climate-control-border, var(--divider-color)); display:grid; grid-template-areas:"name icon" "temp temp"; grid-template-columns:minmax(0,1fr) 26px; grid-template-rows:20px 1fr; row-gap:2px; cursor:pointer; text-align:left; }
      .room-button.selected { border:2px solid var(--primary-color); }
      .room-name { grid-area:name; align-self:start; font-size:10px; font-weight:600; line-height:14px; color:var(--lokio-climate-text-color, var(--primary-text-color)); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .room-button ha-icon { grid-area:icon; justify-self:center; align-self:center; width:16px; height:16px; display:block; margin:0; --mdc-icon-size:16px; }
      .room-temp { grid-area:temp; align-self:end; font-size:14px; font-weight:400; line-height:18px; color:var(--lokio-climate-text-color, var(--primary-text-color)); }
      @media (max-width:420px) {
        .root-card { padding-left:14px; padding-right:14px; }
        .sensors { gap:9px; }
        .sensor span { font-size:13px; }
      }
    `;
  }
}

if (!customElements.get(CARD_TAG)) {
  customElements.define(CARD_TAG, LokioClimateCard);
}

window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === CARD_TAG)) {
  window.customCards.push({
    type: CARD_TAG,
    name: "Lokio Climate Card",
    description: "Автономная многокомнатная климатическая карточка с локальным UI-состоянием.",
    preview: true,
  });
}

console.info(`%c LOKIO-CLIMATE-CARD %c v${VERSION} `, "color:white;background:#03a9f4;font-weight:700", "color:#03a9f4;background:#111");
