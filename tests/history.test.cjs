const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname, "../lokio-climate-card.js"), "utf8");

const START = Date.parse("2026-01-02T12:00:00Z");
const MIN = 60000;
const tick = () => new Promise(resolve => setImmediate(resolve));
const state = (value, t, attributes = {}) => ({
  state: String(value), last_changed: new Date(t).toISOString(),
  last_updated: new Date(t).toISOString(), attributes,
});

function harness() {
  let now = START, Card, intervalCount = 0;
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  class Host {
    constructor() { this.isConnected = true; }
    attachShadow() { this.shadowRoot = {}; }
  }
  const context = {
    Date: Clock, HTMLElement: Host, window: {},
    customElements: { get: () => undefined, define: (_, ctor) => { Card = ctor; } },
    localStorage: { getItem: () => null, setItem: () => {} },
    requestAnimationFrame: () => 1,
    setInterval: () => ++intervalCount, clearInterval: () => {},
    setTimeout, clearTimeout, console: { info() {}, warn() {} },
    Path2D: class { constructor(d) { this.d = d; } addPath(path, matrix) { this.path = path; this.matrix = matrix; } },
    DOMMatrix: class { constructor(values) { this.values = values; } },
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
  };
  vm.runInNewContext(source, context);
  return { card: new Card(), advance: ms => { now += ms; }, now: () => now,
    intervals: () => intervalCount };
}

const setup = (activity = true, renderer = "svg") => {
  const h = harness();
  const t = h.now();
  const climate = "climate.vent", temp = "sensor.temp", humidity = "sensor.humidity", co2 = "sensor.co2";
  const config = {
    reset_metric_on_room_change: false,
    graph: { renderer, refresh_seconds: 300, points: 120, activity: { enabled: activity } },
    rooms: [
      { id: "one", name: "One", climate, hrv: climate, radiator: "switch.rad",
        sensors: { temperature: temp, humidity, co2 } },
      { id: "two", name: "Two", climate, hrv: climate,
        sensors: { temperature: "sensor.temp2" } },
    ],
  };
  const db = {
    [temp]: Array.from({ length: 10 }, (_, i) => state(20 + i / 10, t - (600 - i * 60) * MIN)),
    "sensor.temp2": [state(22, t - 600 * MIN), state(23, t - 60 * MIN)],
    [humidity]: [state(40, t - 600 * MIN), state(42, t - MIN)],
    [co2]: [state(600, t - 600 * MIN), state(700, t - MIN)],
    [climate]: [
      state("fan_only", t - 600 * MIN, { hvac_action: "fan", temperature: 22, humidity: 45 }),
      ...Array.from({ length: 100 }, (_, i) =>
        state("fan_only", t - (599 - i * 5) * MIN, { hvac_action: i % 2 ? "idle" : "fan", temperature: 22, humidity: 45 })),
      state("off", t - 90 * MIN, { hvac_action: "off", temperature: 22, humidity: 45 }),
      state("fan_only", t - 60 * MIN, { hvac_action: "fan", temperature: 23, humidity: 46 }),
    ],
    "switch.rad": [state("on", t - 600 * MIN), state("off", t - MIN)],
  };
  let requests = [], failure = false;
  const states = Object.fromEntries(Object.entries(db).map(([id, rows]) => [id, rows.at(-1)]));
  const callApi = async (_, url) => {
    const u = new URL(url, "http://ha.test/");
    const id = u.searchParams.get("filter_entity_id");
    const start = Date.parse(decodeURIComponent(u.pathname.split("/").at(-1)));
    const end = Date.parse(u.searchParams.get("end_time"));
    requests.push({ id, start, end, attrs: !u.searchParams.has("no_attributes") });
    if (failure) throw Error("Recorder temporarily unavailable");
    const rows = db[id] || [];
    const seed = rows.filter(r => Date.parse(r.last_updated) < start).at(-1);
    return [[...(seed ? [{ ...seed, last_updated: new Date(start).toISOString(), last_changed: new Date(start).toISOString() }] : []),
      ...rows.filter(r => {
        const time = Date.parse(r.last_updated);
        return time >= start && time <= end;
      })]];
  };
  const hass = () => ({ states: { ...states }, callApi, callService: async () => {} });
  h.card.setConfig(config);
  h.card.hass = hass();
  return { ...h, config, db, states, requests, hass, climate, temp, humidity, co2,
    fail: v => { failure = v; } };
};

test("one request for shared HRV and target; no full reload on sensor/HA updates", async () => {
  const h = setup();
  await tick();
  assert.equal(h.requests.length, 3); // sensor, HRV/target, radiator
  assert.equal(h.requests.filter(r => r.id === h.climate).length, 1);
  assert.equal(h.requests.find(r => r.id === h.climate).attrs, true);
  assert.equal(h.requests.find(r => r.id === h.temp).attrs, false);
  assert.equal(h.requests.find(r => r.id === "switch.rad").attrs, false);
  for (let i = 0; i < 50; i++) {
    h.advance(1000);
    h.states[h.temp] = state(21 + i / 100, h.now());
    h.states["sensor.unrelated"] = state(i, h.now());
    h.card.hass = h.hass();
  }
  await tick();
  assert.equal(h.requests.length, 3);
  assert.equal(h.card._history.at(-1).v, 21.49);
  assert.equal(h.card._historyLoading, false);
});

test("cached graphs show immediately on room and metric changes", async () => {
  const h = setup();
  await tick();
  const original = h.card._history;
  h.card._selectMetric("humidity");
  await tick();
  const wet = h.card._history;
  assert.equal(wet.at(-1).v, 42);
  h.card._selectMetric("temperature");
  assert.equal(h.card._history, original);
  h.card._selectRoom("two");
  await tick();
  assert.equal(h.card._history.at(-1).v, 23);
  h.card._selectRoom("one");
  assert.equal(h.card._history, original);
  h.card._selectMetric("humidity");
  assert.equal(h.card._history, wet);
  assert.equal(h.requests.length, 5);
  assert.equal(h.requests.filter(r => r.id === h.climate).length, 1);
});

test("incremental requests overlap by two minutes; hourly full reconciliation", async () => {
  const h = setup();
  await tick();
  const initial = h.requests[0];
  const oldLength = h.card._history.length;
  h.advance(5 * MIN);
  const recent = state(21.3, h.now() - 1000);
  h.states[h.temp] = recent;
  h.db[h.temp].push(recent);
  h.card.hass = h.hass();
  await tick();
  const delta = h.requests.filter(r => r.id === h.temp).at(-1);
  assert.equal(delta.start, initial.end - 2 * MIN);
  assert.equal(delta.end - delta.start, 7 * MIN);
  assert.equal(h.card._history.length, oldLength + 1); // no extra boundary point
  assert.equal(h.card._history.at(-1).v, 21.3);
  h.advance(60 * MIN);
  h.card.hass = h.hass();
  await tick();
  const full = h.requests.filter(r => r.id === h.temp).at(-1);
  assert.equal(full.end - full.start, 24 * 60 * MIN);
});

test("activity and target preserve changes and continuous climate modes", async () => {
  const h = setup();
  await tick();
  const ac = h.card._activityHistory.hrv;
  assert.equal(ac.length, 3);
  assert.equal(ac[1].state, "off");
  const rects = h.card._activityRects(h.now() - 24 * 60 * MIN, h.now(), 640, 124);
  // Two HRV blocks with a real OFF between; one radiator block.
  assert.equal((rects.match(/<rect /g) || []).length, 3);
  const graph = h.card._graphSvg("#fff");
  assert.match(graph, /clip-path="url\(#lokio-graph-area-clip\)"/);
  assert.match(graph, /target-temperature-line/);
  h.card._selectMetric("humidity");
  await tick();
  assert.match(h.card._graphSvg("#fff"), /target-temperature-line/);
  h.card._selectMetric("co2");
  await tick();
  assert.doesNotMatch(h.card._graphSvg("#fff"), /target-temperature-line/);
  h.card._selectMetric("humidity");
  h.states[h.climate] = state("fan_only", h.now(), { hvac_action: "fan", temperature: 23, humidity: null });
  h.card.hass = h.hass();
  assert.doesNotMatch(h.card._graphSvg("#fff"), /target-temperature-line/);
});

test("disabled activity makes only a sensor request and restores ordinary fill", async () => {
  const h = setup(false);
  await tick();
  assert.equal(h.requests.length, 1);
  const graph = h.card._graphSvg("#fff");
  assert.match(graph, /fill="url\(#lokio-fill\)"/);
  assert.doesNotMatch(graph, /class="activity-layer"/);
  assert.doesNotMatch(graph, /target-temperature-line/);
});

test("failed refresh retains last history and does not retry each HA event", async () => {
  const h = setup();
  await tick();
  const first = h.card._history;
  const activity = h.card._activityHistory;
  h.advance(5 * MIN);
  h.fail(true);
  h.card.hass = h.hass();
  await tick();
  assert.equal(h.card._history, first);
  assert.equal(h.card._activityHistory, activity);
  const total = h.requests.length;
  h.card.hass = h.hass();
  await tick();
  assert.equal(h.requests.length, total);
});

test("rapid selection and config changes do not publish outdated requests", async () => {
  const h = harness();
  const pending = new Map();
  const callApi = (_, url) => new Promise(resolve => {
    const id = new URL(url, "http://ha.test/").searchParams.get("filter_entity_id");
    pending.set(id, resolve);
  });
  const config = { rooms: [{ id: "a", name: "A", climate: "climate.a", sensors: { temperature: "sensor.a", humidity: "sensor.b" } }] };
  h.card.setConfig(config);
  h.card.hass = { states: {}, callApi };
  h.card._selectMetric("humidity");
  pending.get("sensor.b")([[state(41, h.now() - MIN), state(42, h.now())]]);
  await tick();
  assert.equal(h.card._history.at(-1).v, 42);
  pending.get("sensor.a")([[state(20, h.now() - MIN), state(21, h.now())]]);
  await tick();
  assert.equal(h.card._history.at(-1).v, 42);
  h.card._selectMetric("temperature");
  assert.equal(h.card._history.at(-1).v, 21);
  h.card.setConfig({ rooms: [{ id: "c", name: "C", climate: "climate.c", sensors: { temperature: "sensor.c" } }] });
  const obsolete = pending.get("sensor.c");
  h.card.setConfig({ rooms: [{ id: "d", name: "D", climate: "climate.d", sensors: { temperature: "sensor.d" } }] });
  obsolete([[state(11, h.now() - MIN), state(12, h.now())]]);
  pending.get("sensor.d")([[state(30, h.now() - MIN), state(31, h.now())]]);
  await tick();
  assert.equal(h.card._history.at(-1).v, 31);
});

test("graph cache bypasses SVG generation for unchanged inputs", async () => {
  const h = setup(false);
  await tick();
  const original = h.card._graphSvg.bind(h.card);
  let calls = 0;
  h.card._graphSvg = color => { calls++; return original(color); };
  h.card._graphMarkup("#fff");
  h.card._graphMarkup("#fff");
  h.states["sensor.unrelated"] = state(100, h.now());
  h.card.hass = h.hass();
  h.card._graphMarkup("#fff");
  assert.equal(calls, 1);
  h.states[h.temp] = state(23, h.now() + 1);
  h.card.hass = h.hass();
  h.card._graphMarkup("#fff");
  assert.equal(calls, 2);
});

test("live device stop and target change appear without another network request", async () => {
  const h = setup();
  await tick();
  h.advance(MIN);
  h.states[h.climate] = state("off", h.now(), { hvac_action: "off", temperature: 24, humidity: 48 });
  h.card.hass = h.hass();
  assert.equal(h.card._activityHistory.hrv.at(-1).state, "off");
  assert.equal(h.card._activityHistory.target.at(-1).temperature, 24);
  assert.equal(h.requests.length, 3);
});

test("regular UI updates preserve sensor button and event handler identity", async () => {
  const h = setup();
  await tick();
  // Minimal DOM model: validate the card's actual update/handler code without
  // requiring Chromium or installing dependencies in the HACS repository.
  class Node {
    constructor(dataset = {}) {
      this.dataset = dataset;
      this.attributes = new Map();
      this.classes = new Set();
      this.classList = { toggle: (cls, active) => active ? this.classes.add(cls) : this.classes.delete(cls) };
      this.textContent = "";
      this.children = new Map();
      this.htmlWrites = 0;
    }
    set innerHTML(html) { this.html = html; this.htmlWrites++; }
    get innerHTML() { return this.html || ""; }
    getAttribute(name) { return this.attributes.get(name) || null; }
    setAttribute(name, val) { this.attributes.set(name, val); }
    querySelector(selector) {
      if (!this.children.has(selector)) this.children.set(selector, new Node());
      return this.children.get(selector);
    }
  }
  const dom = new Node();
  const sensor = new Node({ metric: "temperature", entity: h.temp });
  const humidity = new Node({ metric: "humidity", entity: h.humidity });
  const device = new Node({ deviceKind: "hrv", deviceEntity: h.climate });
  const selectors = {
    ".sensor": [sensor, humidity],
    "[data-device-kind]": [device],
    "[data-device-entity]": [device],
    "[data-room]": [new Node({ room: "one" }), new Node({ room: "two" })],
    "[data-target-delta]": [new Node({ targetDelta: "0.5" })],
  };
  dom.querySelectorAll = selector => selectors[selector] || [];
  dom.getElementById = () => dom.querySelector("#header");
  h.card.shadowRoot = dom;
  h.card._render();
  assert.equal(dom.htmlWrites, 1);
  assert.match(dom.innerHTML, /isolation:isolate/);
  const handler = sensor.onpointerdown;
  const up = sensor.onpointerup;
  assert.equal(typeof handler, "function");
  h.advance(1000);
  h.states[h.temp] = state(21.3, h.now());
  h.card.hass = h.hass();
  h.card._render();
  assert.equal(dom.htmlWrites, 1);
  assert.equal(sensor.onpointerdown, handler);
  assert.equal(sensor.onpointerup, up);
  assert.match(sensor.querySelector("span").textContent, /21\.3/);
  // Tap the other sensor: graph/active class change, not the DOM structure.
  humidity.onpointerdown({ button: 0, pointerId: 1, clientX: 0, clientY: 0 });
  humidity.onpointerup({ pointerId: 1 });
  await tick();
  h.card._render();
  assert.equal(h.card._selectedMetric, "humidity");
  assert.equal(dom.htmlWrites, 1);
  assert.equal(humidity.classes.has("active"), true);
  assert.equal(sensor.classes.has("active"), false);
  assert.equal(sensor.onpointerdown, handler);
  assert.equal(dom.querySelector(".graph").htmlWrites, 2);
});

test("hidden setpoint does not stretch the automatic temperature scale", async () => {
  const h = setup(false);
  await tick();
  h.card._config.graph.vertical_axis.show = true;
  h.states[h.climate] = state("fan_only", h.now(), { temperature: 90 });
  h.card.hass = h.hass();
  const html = h.card._graphSvg("#fff");
  const max = /class="y-max">([^<]+)</.exec(html)[1];
  assert.ok(Number.parseFloat(max) < 30);
});

test("unknown climate snapshots after explicit OFF do not create phantom HRV activity", async () => {
  const h = setup();
  await tick();
  h.advance(MIN);
  h.states[h.climate] = state("off", h.now(), { hvac_action: "off" });
  h.card.hass = h.hass();
  h.advance(MIN);
  h.states[h.climate] = state("unavailable", h.now());
  h.card.hass = h.hass();
  assert.equal(h.card._activityHistory.hrv.at(-1).state, "off");
});

test("live samples arriving during the first Recorder request are retained", async () => {
  const h = harness();
  let resolve;
  const callApi = () => new Promise(r => { resolve = r; });
  h.card.setConfig({ rooms: [{ id: "a", name: "A", climate: "climate.a", sensors: { temperature: "sensor.a" } }] });
  const first = state(21, h.now() - MIN);
  h.card.hass = { states: { "sensor.a": first }, callApi };
  h.advance(MIN);
  h.card.hass = { states: { "sensor.a": state(22, h.now()) }, callApi };
  resolve([[state(20, h.now() - 3 * MIN), first]]);
  await tick();
  assert.equal(h.card._history.at(-1).v, 22);
  assert.equal(h.card._history.length, 3);
});

function flatSetup({ history = "seed", since = 48 * 60 * MIN, value = 23.8, activity = true } = {}) {
  const h = harness();
  const t = h.now();
  const sensor = "sensor.flat";
  const climate = "climate.room";
  const radiator = "switch.radiator";
  const states = {
    [sensor]: state(value, t - since),
    [climate]: state("heat", t - 48 * 60 * MIN, { hvac_action: "heating", temperature: 22 }),
    [radiator]: state("on", t - 48 * 60 * MIN),
  };
  const requests = [];
  const callApi = async (_, url) => {
    const u = new URL(url, "http://ha.test/");
    const id = u.searchParams.get("filter_entity_id");
    requests.push(id);
    if (id === sensor && history === "empty") return [[]];
    if (id === sensor && history === "varying") {
      return [[state(22, t - 12 * 60 * MIN), state(value, t - since)]];
    }
    const row = states[id];
    if (!row) return [[]];
    const start = Date.parse(decodeURIComponent(u.pathname.split("/").at(-1)));
    const sampleTime = Math.max(start, Date.parse(row.last_changed));
    return [[{ ...row, last_changed: new Date(sampleTime).toISOString(), last_updated: new Date(sampleTime).toISOString() }]];
  };
  const hass = () => ({ states: { ...states }, callApi });
  h.card.setConfig({
    graph: { renderer: "svg", hours_to_show: 24, points: 40, smoothing: 0.8, activity: { enabled: activity } },
    rooms: [{ id: "flat", name: "Flat", climate, radiator, sensors: { temperature: sensor } }],
  });
  h.card.hass = hass();
  return { ...h, states, hass, sensor, requests };
}
function horizontalPath(html) {
  return /<path d="M([\d.]+),([-\d.]+) L([\d.]+),([-\d.]+)" fill="none" stroke="#fff"/.exec(html);
}

test("single Recorder sample for a stable 48-hour sensor draws a full-day horizontal graph", async () => {
  const h = flatSetup();
  await tick();
  assert.equal(h.card._history.length, 1);
  const html = h.card._graphSvg("#fff");
  const m = horizontalPath(html);
  assert.ok(m, "expected a horizontal graph path");
  assert.equal(m[1], "0.0");
  assert.equal(m[3], "640.0");
  assert.equal(m[2], m[4]);
  assert.match(html, /class="activity-layer"/);
  assert.match(html, /class="target-temperature-line"/);
  assert.match(html, /23\.8 °C/);
  assert.equal(h.card._history.length, 1, "display endpoints must not pollute Recorder cache");
});

test("stable current state without Recorder rows can draw its confirmed interval", async () => {
  const h = flatSetup({ history: "empty", activity: false });
  await tick();
  assert.equal(h.card._history.length, 0);
  const html = h.card._graphMarkup("#fff");
  assert.equal(horizontalPath(html)[1], "0.0");
  assert.equal(horizontalPath(html)[3], "640.0");
  assert.match(html, /fill="url\(#lokio-fill\)"/);
  const count = h.requests.length;
  h.states[h.sensor] = state("unavailable", h.now());
  h.card.hass = h.hass();
  assert.match(h.card._graphMarkup("#fff"), /Нет данных графика/);
  assert.equal(h.requests.length, count, "availability changes must not force new Recorder requests");
});

test("single recently changed sensor draws only its confirmed six-hour interval", async () => {
  const h = flatSetup({ since: 6 * 60 * MIN, activity: false });
  await tick();
  const m = horizontalPath(h.card._graphSvg("#fff"));
  assert.ok(m);
  assert.equal(m[1], "480.0"); // six hours of a 24-hour window
  assert.equal(m[3], "640.0");
  assert.equal(m[2], m[4]);
});

test("unavailable sensor with one old numeric history row does not invent a current value", async () => {
  const h = flatSetup({ activity: false });
  await tick();
  h.states[h.sensor] = state("unknown", h.now());
  h.card.hass = h.hass();
  assert.match(h.card._graphSvg("#fff"), /Нет данных графика/);
});

test("real varying history is not replaced by a horizontal line", async () => {
  const h = flatSetup({ history: "varying", since: 6 * 60 * MIN, activity: false });
  await tick();
  const html = h.card._graphSvg("#fff");
  assert.match(html, /<path d="M320\.0,([-\d.]+) L480\.0,([-\d.]+) L640\.0,\2" fill="none" stroke="#fff"/);
  assert.equal(h.card._history.length, 2);
});


test("flat sensor line uses nondegenerate viewport mask bounds", async () => {
  const h = flatSetup();
  await tick();
  const html = h.card._graphSvg("#ff9d45");
  assert.match(html, /<mask id="lokio-edge-mask" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" x="0" y="0" width="640" height="124">/);
  assert.match(html, /<g mask="url\(#lokio-edge-mask\)">\s*<path d="M0\.0,([\d.]+) L640\.0,\1" fill="none" stroke="#ff9d45"/);
});

test("one-hour timeline uses distinct minute labels instead of duplicate whole hours", () => {
  const { card } = harness();
  const end = new Date(2026, 0, 2, 10, 26, 12).getTime();
  const start = end - 60 * MIN;
  const ticks = card._timeTicks(start, end, 4);
  assert.deepEqual(Array.from(ticks, t => t.label), ["09:26", "09:46", "10:06", "10:26"]);
  assert.equal(ticks[0].ratio, 0);
  assert.equal(ticks[3].ratio, 1);
  for (const n of [2, 3, 5, 8]) {
    const labels = Array.from(card._timeTicks(start, end, n), t => t.label);
    assert.equal(labels.length, n);
    assert.equal(new Set(labels).size, n);
  }
});

test("long timeline keeps whole local hours and actual in-range tick positions", () => {
  const { card } = harness();
  const end = new Date(2026, 0, 2, 10, 26, 12).getTime();
  const start = end - 24 * 60 * MIN;
  const ticks = card._timeTicks(start, end, 5);
  assert.equal(ticks.length, 5);
  assert.ok(ticks.every(t => t.label.endsWith(":00") && t.t >= start && t.t <= end));
  assert.ok(ticks.every(t => Math.abs(t.ratio - (t.t - start) / (end - start)) < 1e-10));
  assert.equal(new Set(Array.from(ticks, t => t.label)).size, 5);
});

test("very short history uses fewer unique labels and midnight is 00:00", () => {
  const { card } = harness();
  const start = new Date(2026, 0, 2, 23, 59, 15).getTime();
  const end = start + 2 * MIN;
  const ticks = card._timeTicks(start, end, 8);
  assert.deepEqual(Array.from(ticks, t => t.label), ["23:59", "00:00", "00:01"]);
  assert.equal(card._timeTicks(start, end, 0).length, 0);
  const tiny = card._timeTicks(start, start + 5000, 8);
  assert.equal(tiny.length, 1);
  assert.equal(tiny[0].ratio, 0.5);
});

test("sparse data retains its position in the shared rolling timeline", async () => {
  const h = setup(false);
  await tick();
  const end = new Date(2026, 0, 2, 10, 26, 12).getTime();
  h.advance(end - h.now());
  h.card._config.graph.hours_to_show = 1;
  h.card._config.graph.time_labels = 4;
  h.card._history = [
    { t: end - 9 * MIN, v: 23.9 },
    { t: end - 6 * MIN, v: 24.2 },
    { t: end - 3 * MIN, v: 24.4 },
    { t: end, v: 24.6 },
  ];
  const svg = h.card._graphSvg("#fff");
  const timeline = /class="graph-time-axis"[^>]*>(.*?)<\/div>/s.exec(svg)[1];
  assert.deepEqual([...timeline.matchAll(/>([^<]+)<\/span>/g)].map(m => m[1]), ["09:26", "09:46", "10:06", "10:26"]);
  assert.match(timeline, /--time-x:0\.000%/);
  assert.match(timeline, /--time-x:100\.000%/);
  assert.match(svg, /<path d="M544\.0,/);
  h.card._selectedMetric = "humidity";
  h.card._history = [{ t: end - 60 * MIN, v: 48 }, { t: end, v: 47 }];
  const humidity = h.card._graphSvg("#fff");
  assert.equal(/class="graph-time-axis"[^>]*>(.*?)<\/div>/s.exec(humidity)[1], timeline);

});

test("plot lower edge rises six pixels without moving upper edge or time labels", () => {
  const rule = /\.graph-svg \{([^}]+)\}/.exec(source)[1];
  const bottom = Number(/bottom:(\d+)px/.exec(rule)[1]);
  const height = Number(/height:(\d+)px/.exec(rule)[1]);
  assert.equal(bottom, 18);
  assert.equal(height, 102);
  assert.equal(bottom + height, 12 + 108);
  const timeline = /\.graph-time-axis \{([^}]+)\}/.exec(source)[1];
  assert.match(timeline, /bottom:4px; height:10px/);
  assert.ok(bottom - (4 + 10) >= 4);
  assert.match(source, /\.graph-y-axis \{[^}]*top:35px; bottom:23px/);
});

 test("varying history extends flat to now even with smoothing, but unavailable state does not", async () => {
  const h = flatSetup({ history: "varying", since: 6 * 60 * MIN, activity: false });
  await tick();
  h.card._history = [{t:h.now()-12*60*MIN,v:22},{t:h.now()-9*60*MIN,v:23},{t:h.now()-6*60*MIN,v:23.8}];
  const html = h.card._graphSvg("#fff");
  assert.match(html, /<path d="M320\.0,[^"]*480\.0,([-\d.]+) L640\.0,\1" fill="none" stroke="#fff"/);
  h.states[h.sensor] = state("unavailable", h.now());
  h.card.hass = h.hass();
  assert.doesNotMatch(h.card._graphSvg("#fff"), /<path d="M320\.0,[^"]* L640\.0,[^"]*" fill="none" stroke="#fff"/);
});

// Check the actual serialized SVG controls, including coordinate rounding.
for (const smoothing of [0, 0.1, 0.5, 0.8, 1]) {
  test(`shape-preserving graph at smoothing ${smoothing}`, () => {
    const { card } = harness();
    card._config = { graph: { smoothing } };
    const series = [
      [[0,80],[380,79],[381,65],[382,40],[640,70]],
      [[0,20],[1,90],[300,90],[301,10],[640,10]],
      [[0,50],[0.02,49],[0.04,48],[640,10]],
      [[0,10],[1,20],[2,30],[640,40]],
      [[0,40],[10,40],[640,40]],
    ];
    let seed = 12345;
    const random = () => ((seed = (Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    for (let k=0;k<100;k++) {
      let x=0;
      series.push(Array.from({length:12},()=>[x+=10**(random()*4-2),random()*120]));
    }
    for (const pairs of series) {
      const coords = pairs.map(([x,y])=>({x,y}));
      const commands = card._graphPath(coords).match(/[MLC][^MLC]*/g);
      assert.equal(commands.length, coords.length);
      const round = x=>Number(x.toFixed(1));
      for(let i=1;i<commands.length;i++) {
        const nums=commands[i].slice(1).trim().split(/[ ,]+/).map(Number);
        const [x0,y0]=pairs[i-1].map(round), [x1,y1]=pairs[i].map(round);
        assert.deepEqual(nums.slice(-2),[x1,y1]);
        if(commands[i][0]==='C') {
          const [a,b,c,d]=nums;
          assert.ok(x0<=a && a<=c && c<=x1);
          assert.ok([b,d].every(y=>y>=Math.min(y0,y1)&&y<=Math.max(y0,y1)));
          for(let j=0;j<=20;j++) {
            const t=j/20,u=1-t;
            const dy=3*(u*u*(b-y0)+2*u*t*(d-b)+t*t*(y1-d));
            assert.ok(dy*Math.sign(y1-y0)>=-0.31);
          }
        } else if(smoothing===0 || y0===y1) assert.equal(commands[i][0],'L');
      }
    }
  });
}

test("Canvas is default; geometry and graph data match SVG", async () => {
  const h = setup(true, undefined);
  const { renderer, ...graph } = h.config.graph;
  h.card.setConfig({ ...h.config, graph });
  await tick();
  assert.equal(h.card._config.graph.renderer, "canvas");
  h.card._config.graph.renderer = "svg";
  const svg = h.card._graphSvg("#fff");
  assert.match(svg, /<svg class="graph-svg"/);
  assert.match(svg, /<stop offset="17%" stop-color="white" stop-opacity="1"/);
  assert.match(svg, /<stop offset="83%" stop-color="white" stop-opacity="1"/);
  assert.equal(h.card._canvasGraphData, null);

  h.card._config.graph.renderer = "canvas";
  const canvas = h.card._graphSvg("#fff");
  assert.match(canvas, /<canvas class="graph-canvas"/);
  assert.doesNotMatch(canvas, /<svg|<mask|<clipPath/);
  const data = h.card._canvasGraphData;
  assert.ok(data.line && data.area && data.activityRects.length && data.target.d);
  assert.ok(svg.includes(data.line));
  assert.ok(svg.includes(data.target.d));
  assert.equal(data.w, 640);
  assert.equal(data.h, 124);
  const svgRule = /\.graph-svg \{([^}]+)\}/.exec(source)[1];
  const canvasRule = /\.graph-canvas \{([^}]+)\}/.exec(source)[1];
  assert.equal(canvasRule, svgRule);

  const calls = [];
  const ctx = new Proxy({}, { get: (_, name) => (...args) => { calls.push([name, ...args]); if (name === "createLinearGradient") return { addColorStop: (...stop) => calls.push(["stop", ...stop]) }; } });
  const el = { width: 1280, height: 248, getContext: type => { assert.equal(type, "2d"); return ctx; } };
  h.card.shadowRoot = { querySelector: selector => selector === ".graph-canvas" ? el : null };
  h.card._drawCanvasGraph();
  assert.ok(calls.some(([name]) => name === "clip"));
  assert.ok(calls.some(([name]) => name === "fillRect"));
  assert.equal(calls.filter(([name]) => name === "stroke").length, 2);
  const count = calls.length;
  h.card._drawCanvasGraph();
  assert.equal(calls.length, count);
  const gradientOffsets = recorded => {
    const gradients = [];
    for (const [name, offset] of recorded) {
      if (name === "createLinearGradient") gradients.push([]);
      if (name === "stop") gradients.at(-1).push(offset);
    }
    return gradients;
  };
  assert.deepEqual(gradientOffsets(calls), [[0, 0.085, 0.915, 1]]);
  el.clientWidth = 400;
  el.clientHeight = 102;
  h.card._drawCanvasGraph();
  assert.equal(el.width, 400);
  assert.equal(el.height, 102);
  assert.ok(calls.length > count);
  calls.length = 0;
  h.card._canvasGraphData = { ...data, activityEnabled: false, target: null };
  h.card._drawCanvasGraph();
  assert.deepEqual(gradientOffsets(calls), [
    [0, 1],               // ordinary area fill
    [0, 0.65, 1],         // unchanged vertical mask
    [0, 0.085, 0.915, 1], // horizontal mask
    [0, 0.085, 0.915, 1], // metric stroke
  ]);
});

test("unknown graph renderer falls back to Canvas", () => {
  const h = setup();
  h.card.setConfig({ ...h.config, graph: { ...h.config.graph, renderer: "invalid" } });
  assert.equal(h.card._config.graph.renderer, "canvas");
  h.card.setConfig({ ...h.config, graph: { ...h.config.graph, renderer: "canvas" } });
  assert.equal(h.card._config.graph.renderer, "canvas");
});

test("hidden mode computes graph data but returns constant placeholder", async () => {
  const h = setup();
  await tick();
  h.card.setConfig({ ...h.config, graph: { ...h.config.graph, renderer: "hidden" } });
  await tick();
  assert.equal(h.card._config.graph.renderer, "hidden");
  const markup = h.card._graphMarkup("#fff");
  assert.match(markup, /graph-diagnostic-hidden/);
  assert.doesNotMatch(markup, /<canvas|<svg|graph-time-axis/);
  assert.ok(h.card._canvasGraphData?.line);
  assert.equal(h.card._graphMarkup("#000"), markup);
});

test("disabled mode skips history, timer and graph computation", async () => {
  const h = setup();
  await tick();
  const count = h.requests.length;
  const intervals = h.intervals();
  h.card.setConfig({ ...h.config, graph: { ...h.config.graph, renderer: "disabled" } });
  h.card.hass = h.hass();
  h.card.connectedCallback();
  h.card._graphSvg = () => { throw Error("graph computation must not run"); };
  await tick();
  assert.equal(h.card.constructor.version, "1.0.0");
  assert.equal(h.card._config.graph.renderer, "disabled");
  assert.equal(h.requests.length, count);
  assert.equal(h.intervals(), intervals);
  assert.equal(h.card._refreshTimer, null);
  assert.equal(h.card._historyCache.size, 0);
  assert.match(h.card._graphMarkup("#fff"), /graph-diagnostic-hidden/);
});

async function setupFloor({ climate = false, explicit = true, activity = true, visible = true, floorActivity = true } = {}) {
  const h = setup(activity);
  await tick();
  const floor = climate ? "climate.floor" : "switch.floor";
  const floorSensor = "sensor.floor";
  const t = h.now();
  h.config.rooms[0].floor_heating = floor;
  h.config.rooms[0].floor_heating_icon = "mdi:heating-coil";
  h.config.rooms[0].floor_heating_temperature_visible = visible;
  if (explicit) h.config.rooms[0].floor_heating_temperature_sensor = floorSensor;
  h.config.graph.hours_to_show = 1;
  h.config.graph.activity.floor_heating = { enabled: floorActivity, opacity: 0.25, color: "#cc5500" };
  h.db[floorSensor] = [
    state(25, t - 60 * MIN, { unit_of_measurement: "°C" }),
    state(26, t - 30 * MIN, { unit_of_measurement: "°C" }),
    state(27, t - MIN, { unit_of_measurement: "°C" }),
  ];
  h.db[floor] = climate ? [
    state("off", t - 60 * MIN, { current_temperature: 25, temperature: 29, hvac_action: "off" }),
    state("heat", t - 45 * MIN, { current_temperature: 25.5, temperature: 29, hvac_action: "heating" }),
    state("heat", t - 35 * MIN, { current_temperature: 26, temperature: 29, hvac_action: "idle" }),
    state("off", t - 15 * MIN, { current_temperature: 27, temperature: 29, hvac_action: "off" }),
  ] : [
    state("off", t - 60 * MIN),
    state("on", t - 45 * MIN),
    state("off", t - 15 * MIN),
  ];
  h.states[floor] = h.db[floor].at(-1);
  h.states[floorSensor] = h.db[floorSensor].at(-1);
  h.card.setConfig(h.config);
  h.card.hass = h.hass();
  await tick();
  h.requests.length = 0;
  return { ...h, floor, floorSensor };
}

test("floor switch: dedicated metric, correctly timed fill, no room setpoint or other device shading", async () => {
  const h = await setupFloor();
  const room = h.card._currentRoom();
  assert.equal(room.sensors.floor_temperature.entity, h.floorSensor);
  assert.equal(h.card._floorButtonTemperature(room), "27.0 °C");
  assert.equal(h.card._deviceColor(room, "floor_heating"), "#9aa0a6");
  assert.equal(h.card._deviceIcon(room, "floor_heating"), "mdi:heating-coil");
  assert.equal(h.card._historyCache.has("state:" + h.floor), false);
  h.card._selectMetric("floor_temperature");
  await tick();
  assert.equal(h.card._history.at(-1).v, 27);
  assert.equal(h.requests.length, 2);
  assert.equal(h.requests.find(r => r.id === h.floor).attrs, false);
  const rects = h.card._activityRects(h.now() - 60 * MIN, h.now(), 640, 124);
  assert.equal((rects.match(/<rect /g) || []).length, 1);
  assert.match(rects, /x="160\.00" y="0" width="320\.00".*fill="#cc5500" fill-opacity="0\.250"/);
  const graph = h.card._graphSvg("#ff9d45");
  assert.match(graph, /clip-path="url\(#lokio-graph-area-clip\)"/);
  assert.match(graph, /fill="none" stroke="#ff9d45"/);
  assert.doesNotMatch(graph, /target-temperature-line|fill="url\(#lokio-fill\)"/);
  // Current floor device state and metric change independently of the air sensor.
  h.advance(MIN);
  h.states[h.floor] = state("on", h.now());
  h.states[h.floorSensor] = state(27.5, h.now(), { unit_of_measurement: "°C" });
  h.card.hass = h.hass();
  assert.equal(h.card._deviceColor(room, "floor_heating"), "#ff9d45");
  assert.equal(h.card._floorButtonTemperature(room), "27.5 °C");
  assert.match(h.card._activityRects(h.now() - 60 * MIN, h.now() + MIN, 640, 124), /#cc5500/);
  h.card._selectMetric("temperature");
  assert.doesNotMatch(h.card._graphSvg("#ff9d45"), /#cc5500/);
  assert.match(h.card._graphSvg("#ff9d45"), /target-temperature-line/);
  h.card._selectMetric("floor_temperature");
  assert.equal(h.card._history.at(-1).v, 27.5);
  assert.equal(h.requests.length, 2);
  h.card._selectRoom("two");
  assert.equal(h.card._selectedMetric, "temperature");
  assert.equal(h.card._currentRoom().sensors.floor_temperature, undefined);
});

test("climate floor fallback reads current_temperature not setpoint, idle does not interrupt active mode", async () => {
  const h = await setupFloor({ climate: true, explicit: false });
  const room = h.card._currentRoom();
  assert.equal(room.sensors.floor_temperature.entity, h.floor);
  assert.equal(room.sensors.floor_temperature.attribute, "current_temperature");
  assert.equal(h.card._floorButtonTemperature(room), "27.0 °C");
  h.card._selectMetric("floor_temperature");
  await tick();
  assert.ok(h.requests.every(r => r.id === h.floor && r.attrs));
  assert.deepEqual(Array.from(h.card._history, r => r.v), [25, 25.5, 26, 27]);
  const rects = h.card._activityRects(h.now() - 60 * MIN, h.now(), 640, 124);
  assert.equal((rects.match(/<rect /g) || []).length, 1);
  assert.match(rects, /x="160\.00" y="0" width="320\.00"/);
  h.advance(MIN);
  h.states[h.floor] = state("heat", h.now(), { current_temperature: 27.8, temperature: 31, hvac_action: "idle" });
  h.card.hass = h.hass();
  assert.equal(h.card._history.at(-1).v, 27.8);
  assert.equal(h.card._floorButtonTemperature(room), "27.8 °C");
  assert.equal(h.card._deviceColor(room, "floor_heating"), "#ff9d45");
  h.advance(MIN);
  h.states[h.floor] = state("heat", h.now(), { current_temperature: 27.8, temperature: 32, hvac_action: "idle" });
  h.card.hass = h.hass();
  assert.equal(h.card._history.at(-1).v, 27.8);
  assert.equal(h.card._history.at(-1).t, h.now() - MIN);
  h.states[h.floor] = state("unavailable", h.now(), { current_temperature: 27.8 });
  h.card.hass = h.hass();
  assert.equal(h.card._floorButtonTemperature(room), "—");
  assert.equal(h.card._deviceColor(room, "floor_heating"), "#9aa0a6");
});

test("explicit sensor takes precedence over climate current_temperature; disabled shading makes no device request", async () => {
  const h = await setupFloor({ climate: true, activity: false });
  h.card._selectMetric("floor_temperature");
  await tick();
  assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].id, h.floorSensor);
  assert.equal(h.card._history.at(-1).v, 27);
  assert.match(h.card._graphSvg("#ff9d45"), /fill="url\(#lokio-fill\)"/);
  assert.doesNotMatch(h.card._graphSvg("#ff9d45"), /class="activity-layer"/);
});

test("floor-specific shading option suppresses only floor overlay", async () => {
  const h = await setupFloor({ floorActivity: false });
  h.card._selectMetric("floor_temperature");
  await tick();
  assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].id, h.floorSensor);
  assert.doesNotMatch(h.card._graphSvg("#ff9d45"), /class="activity-layer"/);
  h.card._selectMetric("temperature");
  assert.match(h.card._graphSvg("#ff9d45"), /class="activity-layer"/);
});

test("floor button opens More Info; sensor tap selects floor history and live updates retain DOM", async () => {
  const h = await setupFloor();
  class Node {
    constructor(dataset = {}) {
      this.dataset = dataset;
      this.children = new Map();
      this.attributes = new Map();
      this.textContent = "";
      this.htmlWrites = 0;
      this.classList = { toggle() {} };
    }
    set innerHTML(html) { this.html = html; this.htmlWrites++; }
    get innerHTML() { return this.html || ""; }
    querySelector(selector) {
      if (!this.children.has(selector)) this.children.set(selector, new Node());
      return this.children.get(selector);
    }
    setAttribute(name, val) { this.attributes.set(name, val); }
    getAttribute(name) { return this.attributes.get(name); }
  }
  const dom = new Node();
  const device = new Node({ deviceKind: "floor_heating", deviceEntity: h.floor });
  const sensor = new Node({ metric: "floor_temperature", entity: h.floorSensor });
  dom.querySelectorAll = selector => ({
    ".sensor": [sensor],
    "[data-device-kind]": [device],
    "[data-device-entity]": [device],
  })[selector] || [];
  dom.getElementById = () => dom.querySelector("#header");
  h.card.shadowRoot = dom;
  const opened = [];
  h.card._fireMoreInfo = entity => opened.push(entity);
  h.card._render();
  assert.match(dom.innerHTML, /data-device-kind="floor_heating"/);
  assert.match(dom.innerHTML, /class="floor-device-temperature">27\.0 °C/);
  assert.match(dom.innerHTML, /data-metric="floor_temperature"/);
  device.onclick();
  assert.deepEqual(opened, [h.floor]);
  sensor.onpointerdown({ button: 0, pointerId: 1, clientX: 0, clientY: 0 });
  sensor.onpointerup({ pointerId: 1 });
  await tick();
  assert.equal(h.card._selectedMetric, "floor_temperature");
  h.advance(MIN);
  h.states[h.floorSensor] = state(28, h.now(), { unit_of_measurement: "°C" });
  h.card.hass = h.hass();
  h.card._render();
  assert.equal(dom.htmlWrites, 1);
  assert.equal(device.querySelector(".floor-device-temperature").textContent, "28.0 °C");
  assert.equal(sensor.querySelector("span").textContent, "28.0 °C");
  h.config.rooms[0].floor_heating_temperature_visible = false;
  h.card.setConfig(h.config);
  h.card._render();
  assert.doesNotMatch(dom.innerHTML, /<span class="floor-device-temperature">/);
  assert.match(dom.innerHTML, /data-metric="floor_temperature"/);
  assert.match(dom.innerHTML, /data-device-kind="floor_heating"/);
});

test("switch without a configured temperature source shows the device only", async () => {
  const h = await setupFloor({ explicit: false });
  assert.equal(h.card._currentRoom().sensors.floor_temperature, undefined);
  assert.equal(h.card._floorButtonTemperature(h.card._currentRoom()), "—");
  assert.equal(h.card._deviceIcon(h.card._currentRoom(), "floor_heating"), "mdi:heating-coil");
});

test("extended floor sensor syntax supplies custom icon, precision and measured sensor", async () => {
  const h = await setupFloor({ explicit: false, visible: false });
  h.config.rooms[0].sensors.floor_temperature = {
    entity: h.floorSensor, icon: "mdi:thermometer", precision: 2, color: "#ffaa00",
  };
  h.card.setConfig(h.config);
  h.card.hass = h.hass();
  const room = h.card._currentRoom();
  assert.equal(room.sensors.floor_temperature.icon, "mdi:thermometer");
  assert.equal(room.sensors.floor_temperature.color, "#ffaa00");
  assert.equal(h.card._floorButtonTemperature(room), "27.00 °C");
  h.card._selectMetric("floor_temperature");
  await tick();
  assert.equal(h.card._history.at(-1).v, 27);
  assert.equal(room.floor_heating_temperature_visible, false);
});

test("climate floor remains OFF after an unavailable snapshot carrying stale heating action", async () => {
  const h = await setupFloor({ climate: true });
  h.card._selectMetric("floor_temperature");
  await tick();
  h.advance(MIN);
  h.states[h.floor] = state("unavailable", h.now(), { hvac_action: "heating" });
  h.card.hass = h.hass();
  h.advance(MIN);
  const rects = h.card._activityRects(h.now() - 60 * MIN, h.now(), 640, 124);
  assert.equal((rects.match(/<rect /g) || []).length, 1);
  // One old heating period, not an additional interval at the right edge.
  assert.match(rects, /width="320\.00"/);
});

test("merged floor renderer: Canvas uses the same floor path and clipped intervals as SVG", async () => {
  const h = await setupFloor({ climate: true, explicit: false });
  h.card._selectMetric("floor_temperature");
  await tick();
  const svg = h.card._graphSvg("#ff9d45");
  assert.match(svg, /x="160\.00" y="0" width="320\.00".*fill="#cc5500"/);
  assert.doesNotMatch(svg, /target-temperature-line/);
  h.card._config.graph.renderer = "canvas";
  const canvas = h.card._graphSvg("#ff9d45");
  const data = h.card._canvasGraphData;
  assert.match(canvas, /<canvas class="graph-canvas"/);
  assert.doesNotMatch(canvas, /<svg/);
  assert.ok(svg.includes(data.line));
  assert.ok(svg.includes(data.area));
  assert.equal(data.target, "");
  assert.equal(Array.isArray(data.activityRects), true);
  assert.deepEqual(JSON.parse(JSON.stringify(data.activityRects)), [
    { x: 160, y: 0, width: 320, height: 124, fill: "#cc5500", opacity: 0.25 },
  ]);
  const calls = [];
  const ctx = new Proxy({}, { get: (_, name) => (...args) => {
    calls.push([name, ...args]);
    if (name === "createLinearGradient") {
      return { addColorStop: (...stop) => calls.push(["stop", ...stop]) };
    }
  }});
  const el = { width: 640, height: 124, clientWidth: 640, clientHeight: 124, getContext: () => ctx };
  h.card.shadowRoot = { querySelector: selector => selector === ".graph-canvas" ? el : null };
  h.card._drawCanvasGraph();
  const clip = calls.findIndex(([name]) => name === "clip");
  const fill = calls.findIndex(([name, x, y, w, height]) => name === "fillRect" && x === 160 && y === 0 && w === 320 && height === 124);
  const stroke = calls.findIndex(([name]) => name === "stroke");
  assert.ok(clip >= 0 && fill > clip && stroke > fill);
  assert.equal(calls.filter(([name]) => name === "stroke").length, 1);
  assert.deepEqual(calls.filter(([name]) => name === "stop").map(([, offset]) => offset), [0, 0.085, 0.915, 1]);
  // Metric switches back to the full room activity + room target.
  h.card._selectMetric("temperature");
  h.card._graphSvg("#ff9d45");
  const ordinary = h.card._canvasGraphData;
  assert.ok(ordinary.target?.d);
  assert.ok(ordinary.activityRects.every(rect => rect.fill !== "#cc5500"));
});

test("merged floor renderer: Canvas gets an empty interval list when floor overlay is disabled", async () => {
  const h = await setupFloor({ floorActivity: false });
  h.card._selectMetric("floor_temperature");
  await tick();
  h.card._config.graph.renderer = "canvas";
  h.card._graphSvg("#ff9d45");
  const data = h.card._canvasGraphData;
  assert.equal(Array.isArray(data.activityRects), true);
  assert.equal(data.activityRects.length, 0);
  assert.equal(data.activityEnabled, true);
  assert.equal(data.target, "");
  assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].id, h.floorSensor);
});

test("merged floor renderer: hidden computes floor intervals, disabled does not load floor history", async () => {
  const h = await setupFloor({ climate: true, explicit: false });
  h.config.graph.renderer = "hidden";
  h.card.setConfig(h.config);
  h.card.hass = h.hass();
  h.card._selectMetric("floor_temperature");
  await tick();
  assert.match(h.card._graphMarkup("#ff9d45"), /graph-diagnostic-hidden/);
  assert.equal(h.card._canvasGraphData.activityRects.length, 1);
  assert.equal(h.card._canvasGraphData.activityRects[0].fill, "#cc5500");
  assert.equal(h.card._canvasGraphData.target, "");
  const count = h.requests.length;
  const intervals = h.intervals();
  h.config.graph.renderer = "disabled";
  h.card.setConfig(h.config);
  h.card.hass = h.hass();
  h.card._selectMetric("temperature");
  h.card._selectMetric("floor_temperature");
  h.card._graphSvg = () => { throw Error("disabled: floor calculation must not run"); };
  await tick();
  assert.equal(h.requests.length, count);
  assert.equal(h.intervals(), intervals);
  assert.equal(h.card._historyCache.size, 0);
  assert.match(h.card._graphMarkup("#ff9d45"), /graph-diagnostic-hidden/);
  assert.equal(h.card._floorButtonTemperature(h.card._currentRoom()), "27.0 °C");
});

test("merged floor renderer: disabled master activity retains normal Canvas fill", async () => {
  const h = await setupFloor({ activity: false });
  h.card._selectMetric("floor_temperature");
  await tick();
  h.card._config.graph.renderer = "canvas";
  h.card._graphSvg("#ff9d45");
  const data = h.card._canvasGraphData;
  assert.equal(data.activityEnabled, false);
  assert.equal(Array.isArray(data.activityRects), true);
  assert.equal(data.activityRects.length, 0);
  assert.equal(data.target, "");
  assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].id, h.floorSensor);
});

test("full-width header separates climate text and right-aligned device controls above targets", async () => {
  const h = await setupFloor();
  h.config.rooms[0].ac = "switch.ac";
  h.states["switch.ac"] = state("on", h.now());
  h.card.setConfig(h.config);
  h.card.hass = h.hass();
  await tick();
  const root = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [], getElementById: () => null };
  h.card.shadowRoot = root;
  h.card._render();
  const markup = root.innerHTML.slice(root.innerHTML.indexOf("<ha-card"));
  const head = /<div class="top">([\s\S]*?)<\/div>\s*<div class="sensors">/.exec(markup);
  assert.ok(head, "header and devices are inside the full-width top row");
  assert.match(head[1], /class="header" id="header"/);
  assert.match(head[1], /class="status" title="[^"]+">/);
  assert.match(head[1], /class="devices device-count-4"/);
  for (const kind of ["ac", "radiator", "floor_heating", "hrv"]) assert.match(head[1], new RegExp('data-device-kind="' + kind + '"'));
  assert.doesNotMatch(head[1], /class="target-btn"/);
  assert.equal((markup.match(/class="target-btn"/g) || []).length, 2);
  assert.match(head[1], /class="floor-device-temperature">27\.0 °C/);
  assert.match(source, /\.main\.with-target\s*\{[^}]*grid-template-areas:"top top" "sensors target" "graph target";\s*grid-template-columns:minmax\(0,1fr\) 96px;/);
  assert.match(source, /\.top \{[^}]*grid-template-columns:minmax\(0,1fr\) max-content/);
  assert.match(source, /\.devices \{[^}]*justify-content:flex-end; justify-self:end/);
  assert.match(source, /\.status \{[^}]*overflow:hidden; text-overflow:ellipsis/);
  assert.doesNotMatch(source, /\.main\.has-floor-heating\.with-target\s*\{/);
  assert.match(source, /\.target \{[^}]*align-self:start/);
  assert.match(source, /\.target-btn \{\s*width:57px; height:38px;/);
});

test("rooms without targets or device entities retain the full-width header and graph", async () => {
  const h = setup(false);
  await tick();
  const room = h.config.rooms[1];
  delete room.hrv;
  room.target_temperature_visible = false;
  h.card.setConfig({ ...h.config, rooms: [room] });
  h.card.hass = h.hass();
  const root = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [], getElementById: () => null };
  h.card.shadowRoot = root;
  h.card._render();
  const markup = root.innerHTML.slice(root.innerHTML.indexOf("<ha-card"));
  assert.match(markup, /class="main without-target"/);
  assert.match(markup, /class="top no-devices"/);
  assert.match(markup, /class="devices device-count-0"><\/div>/);
  assert.doesNotMatch(markup, /class="target-btn"/);
  assert.match(source, /\.main\.without-target\s*\{[^}]*grid-template-areas:"top" "sensors" "graph";\s*grid-template-columns:minmax\(0,1fr\);/);
  assert.match(source, /\.top\.no-devices \.devices \{ display:none; \}/);
});

function assertReadableTimePositions(ticks, positions, width) {
  let prevEnd = -Infinity;
  positions.forEach((x, i) => {
    if (x === null) return;
    const half = ticks[i].width / 2;
    assert.ok(x - half >= 2.98, "left label fits inside axis");
    assert.ok(x + half <= width - 2.98, "right label fits inside axis");
    assert.ok(x - half - prevEnd >= 3.98, "adjacent labels have at least 4 CSS px of space");
    prevEnd = x + half;
  });
}

test("mobile timeline with vertical scale prevents the 14:00 / 20:00 overlap", () => {
  const { card } = harness();
  const end = new Date(2027, 0, 2, 13, 30).getTime();
  const ticks = Array.from(card._timeTicks(end - 24 * 60 * MIN, end, 5), t => ({ ...t, width: 26 }));
  assert.deepEqual(ticks.map(t => t.label), ["14:00", "20:00", "02:00", "07:00", "13:00"]);
  const narrowWidth = 250, wideWidth = 600;
  const narrow = card._timeLabelLayout(ticks, narrowWidth, true);
  assert.equal(narrow.filter(x => x !== null).length, 5);
  assert.ok(narrow[0] < 56);
  assertReadableTimePositions(ticks, narrow, narrowWidth);
  const wide = card._timeLabelLayout(ticks, wideWidth, true);
  assert.equal(wide.filter(x => x !== null).length, 5);
  assert.equal(wide[0], 56);
  assertReadableTimePositions(ticks, wide, wideWidth);
  assert.doesNotMatch(source, /\.has-y-axis span:first-child[^}]*56px/);
});

test("responsive time axis never overlaps with 0–8 requested labels at different widths", () => {
  const { card } = harness();
  const end = new Date(2027, 0, 2, 13, 17).getTime();
  for (const hours of [1, 2, 6, 24, 48, 168]) {
    for (let count = 0; count <= 8; count++) {
      const ticks = Array.from(card._timeTicks(end - hours * 60 * MIN, end, count),
        (t, i) => ({ ...t, width: 23 + i % 3 * 3 }));
      for (const width of [20, 45, 80, 110, 150, 200, 250, 320, 500, 640]) {
        for (const yAxis of [false, true]) {
          const positions = card._timeLabelLayout(ticks, width, yAxis);
          assert.equal(positions.length, ticks.length);
          assertReadableTimePositions(ticks, positions, width);
          if (width >= 640) assert.equal(positions.filter(x => x !== null).length, ticks.length);
        }
      }
    }
  }
});

test("time-axis labels recover when resized, retaining their original times and ratios", () => {
  const { card } = harness();
  const ticks = Array.from({ length: 8 }, (_, i) => ({ ratio: i / 7, width: 27 }));
  const labels = ticks.map((t, i) => {
    const properties = new Map([["--time-x", (100 * t.ratio) + "%"]]);
    return { textContent: String(i).padStart(2, "0") + ":00", offsetWidth: 26,
      style: { getPropertyValue: k => properties.get(k), setProperty: (k, v) => properties.set(k, v) } };
  });
  const axis = { clientWidth: 150, classList: { contains: () => true }, querySelectorAll: () => labels };
  card.shadowRoot = { querySelector: () => axis };
  const initial = labels.map(l => [l.textContent, l.style.getPropertyValue("--time-x")]);
  card._layoutTimeAxis();
  assert.ok(labels.some(l => l.style.visibility === "hidden"));
  assertReadableTimePositions(ticks, labels.map(l => l.style.visibility === "hidden" ? null : parseFloat(l.style.getPropertyValue("--time-position"))), 150);
  axis.clientWidth = 420;
  card._layoutTimeAxis();
  assert.ok(labels.every(l => l.style.visibility === "visible"));
  assertReadableTimePositions(ticks, labels.map(l => parseFloat(l.style.getPropertyValue("--time-position"))), 420);
  assert.deepEqual(labels.map(l => [l.textContent, l.style.getPropertyValue("--time-x")]), initial);
  card.disconnectedCallback();
  assert.equal(card._observedTimeAxis, null);
  card.connectedCallback();
  assert.equal(card._observedTimeAxis, axis);
});

test("Canvas and SVG expose identical real time ticks for the responsive label layout", async () => {
  const h = setup(false, "canvas");
  h.card.setConfig({ ...h.config, graph: { ...h.config.graph, time_labels: 8, vertical_axis: { show: true } } });
  h.card.hass = h.hass();
  await tick();
  const extract = markup => /class="graph-time-axis has-y-axis"[^>]*>(.*?)<\/div>/s.exec(markup)[1];
  const canvas = extract(h.card._graphSvg("#fff"));
  h.card._config.graph.renderer = "svg";
  const svg = extract(h.card._graphSvg("#fff"));
  assert.equal(canvas, svg);
});
