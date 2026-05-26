

const DEFAULTS = {
  lat: 28.47892,
  lon: -81.44926,
  label: "Orlando, Orange County",
  zoom: 11,
};

const CACHE_SECONDS = 300;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === "/api/weather") {
      return handleWeatherApi(request, ctx);
    }

    if (url.pathname === "/health") {
      return json({ ok: true, service: "weather-dashboard" });
    }

    return new Response(renderHtml(), {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=60",
        "x-content-type-options": "nosniff",
        "referrer-policy": "strict-origin-when-cross-origin",
      },
    });
  },
};

async function handleWeatherApi(request, ctx) {
  const requestUrl = new URL(request.url);
  const lat = clampNumber(requestUrl.searchParams.get("lat"), -90, 90, DEFAULTS.lat);
  const lon = clampNumber(requestUrl.searchParams.get("lon"), -180, 180, DEFAULTS.lon);

  const cacheKey = new Request(
    requestUrl.origin + "/api/weather?lat=" + lat.toFixed(4) + "&lon=" + lon.toFixed(4),
    request
  );

  const cached = await caches.default.match(cacheKey);
  if (cached) return cached;

  const weatherUrl = new URL("https://api.open-meteo.com/v1/forecast");
  weatherUrl.searchParams.set("latitude", String(lat));
  weatherUrl.searchParams.set("longitude", String(lon));
  weatherUrl.searchParams.set("timezone", "auto");
  weatherUrl.searchParams.set("temperature_unit", "fahrenheit");
  weatherUrl.searchParams.set("wind_speed_unit", "mph");
  weatherUrl.searchParams.set("precipitation_unit", "inch");
  weatherUrl.searchParams.set("current", [
    "temperature_2m",
    "apparent_temperature",
    "precipitation",
    "weather_code",
    "is_day",
    "wind_speed_10m",
  ].join(","));
  weatherUrl.searchParams.set("hourly", [
    "temperature_2m",
    "apparent_temperature",
    "precipitation_probability",
    "weather_code",
  ].join(","));
  weatherUrl.searchParams.set("daily", [
    "weather_code",
    "temperature_2m_max",
    "temperature_2m_min",
    "precipitation_probability_max",
  ].join(","));
  weatherUrl.searchParams.set("forecast_days", "10");

  const upstream = await fetch(weatherUrl, {
    cf: { cacheTtl: CACHE_SECONDS, cacheEverything: true },
    headers: { accept: "application/json" },
  });

  if (!upstream.ok) {
    return json({ error: "Weather provider request failed.", status: upstream.status }, 502);
  }

  const raw = await upstream.json();
  const payload = normalizeWeather(raw);

  const response = json(payload, 200, {
    "cache-control": "public, max-age=" + CACHE_SECONDS,
  });

  if (ctx && ctx.waitUntil) {
    ctx.waitUntil(caches.default.put(cacheKey, response.clone()));
  }

  return response;
}

function normalizeWeather(raw) {
  const nowMs = Date.now();
  const current = raw.current || {};

  const hourly = [];
  const times = raw.hourly && raw.hourly.time ? raw.hourly.time : [];
  const temps = raw.hourly && raw.hourly.temperature_2m ? raw.hourly.temperature_2m : [];
  const feels = raw.hourly && raw.hourly.apparent_temperature ? raw.hourly.apparent_temperature : [];
  const precip = raw.hourly && raw.hourly.precipitation_probability ? raw.hourly.precipitation_probability : [];
  const codes = raw.hourly && raw.hourly.weather_code ? raw.hourly.weather_code : [];

  let startIndex = times.findIndex((t) => new Date(t).getTime() >= nowMs);
  if (startIndex < 0) startIndex = 0;

  for (let i = startIndex; i < Math.min(startIndex + 10, times.length); i++) {
    hourly.push({
      time: times[i],
      temp: round(temps[i]),
      feels: round(feels[i]),
      precip: safePercent(precip[i]),
      code: codes[i],
      summary: weatherText(codes[i]),
      icon: weatherIcon(codes[i], current.is_day),
    });
  }

  const daily = [];
  const days = raw.daily && raw.daily.time ? raw.daily.time : [];
  const highs = raw.daily && raw.daily.temperature_2m_max ? raw.daily.temperature_2m_max : [];
  const lows = raw.daily && raw.daily.temperature_2m_min ? raw.daily.temperature_2m_min : [];
  const dayPrecip = raw.daily && raw.daily.precipitation_probability_max ? raw.daily.precipitation_probability_max : [];
  const dayCodes = raw.daily && raw.daily.weather_code ? raw.daily.weather_code : [];

  for (let i = 0; i < days.length; i++) {
    daily.push({
      date: days[i],
      high: round(highs[i]),
      low: round(lows[i]),
      precip: safePercent(dayPrecip[i]),
      code: dayCodes[i],
      summary: weatherText(dayCodes[i]),
      icon: weatherIcon(dayCodes[i], 1),
    });
  }

  return {
    generatedAt: new Date().toISOString(),
    timezone: raw.timezone || "local",
    current: {
      time: current.time || null,
      temp: round(current.temperature_2m),
      feels: round(current.apparent_temperature),
      precipNow: Number.isFinite(current.precipitation) ? current.precipitation : 0,
      wind: round(current.wind_speed_10m),
      code: current.weather_code,
      summary: weatherText(current.weather_code),
      icon: weatherIcon(current.weather_code, current.is_day),
      isDay: Boolean(current.is_day),
    },
    hourly,
    daily,
  };
}

function renderHtml() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Weather + Traffic Dashboard</title>
<style>
:root {
  color-scheme: dark;
  --bg: #070b10;
  --panel: #111821;
  --panel-2: #0d141d;
  --line: rgba(255,255,255,.08);
  --text: #edf4ff;
  --muted: #94a3b8;
  --soft: #c7d2e1;
  --accent: #70a7ff;
  --warn: #f7c76b;
  --shadow: 0 18px 45px rgba(0,0,0,.35);
  --radius: 22px;
}

* { box-sizing: border-box; }

html, body {
  margin: 0;
  min-height: 100%;
  background:
    radial-gradient(circle at 10% 0%, rgba(112,167,255,.14), transparent 32rem),
    radial-gradient(circle at 90% 20%, rgba(82,214,195,.10), transparent 30rem),
    var(--bg);
  color: var(--text);
  font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  overflow: hidden;
}

body { height: 100vh; }

.shell {
  height: 100vh;
  display: grid;
  grid-template-rows: auto 1fr auto;
  gap: 14px;
  padding: 18px;
}

.app-header {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 14px;
  align-items: center;
  padding: 4px 2px 0;
}

.brand { display: flex; align-items: center; gap: 14px; min-width: 0; }

.logo {
  width: 46px;
  height: 46px;
  border-radius: 16px;
  display: grid;
  place-items: center;
  background: linear-gradient(135deg, rgba(112,167,255,.32), rgba(82,214,195,.22));
  border: 1px solid var(--line);
  box-shadow: var(--shadow);
  font-size: 1.55rem;
}

h1 {
  margin: 0;
  line-height: 1.05;
  font-size: clamp(1.35rem, 2.2vw, 2.2rem);
  letter-spacing: -.035em;
}

.header-subtitle {
  margin-top: 4px;
  color: var(--muted);
  font-size: .98rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.status {
  display: flex;
  gap: 10px;
  align-items: center;
  color: var(--soft);
  font-size: .92rem;
  white-space: nowrap;
}

.status-chip {
  border: 1px solid var(--line);
  background: rgba(255,255,255,.045);
  border-radius: 999px;
  padding: 8px 11px;
}

.grid {
  min-height: 0;
  display: grid;
  gap: 14px;
  transition: all .18s ease;
}

/* Auto-expanding layouts based on visible card count. */
.grid[data-open-count="4"] {
  grid-template-columns: minmax(360px, .95fr) minmax(460px, 1.25fr);
  grid-template-rows: minmax(260px, .88fr) minmax(300px, 1.12fr);
}

.grid[data-open-count="3"] {
  grid-template-columns: repeat(3, minmax(280px, 1fr));
  grid-template-rows: 1fr;
}

.grid[data-open-count="2"] {
  grid-template-columns: repeat(2, minmax(320px, 1fr));
  grid-template-rows: 1fr;
}

.grid[data-open-count="1"] {
  grid-template-columns: 1fr;
  grid-template-rows: 1fr;
}

.grid[data-open-count="0"] {
  display: none;
}

.card {
  min-width: 0;
  min-height: 0;
  border: 1px solid var(--line);
  background: linear-gradient(180deg, rgba(255,255,255,.045), rgba(255,255,255,.025)), var(--panel);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
  overflow: hidden;
}

.card.is-collapsed {
  display: none;
}

.card-inner {
  height: 100%;
  display: grid;
  grid-template-rows: auto 1fr;
  min-height: 0;
}

.card-head {
  padding: 16px 18px 12px;
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  border-bottom: 1px solid var(--line);
  cursor: pointer;
  user-select: none;
}

.card-head:hover {
  background: rgba(255,255,255,.04);
}

.card-head:focus {
  outline: 2px solid rgba(112,167,255,.8);
  outline-offset: -2px;
}

.card-title {
  margin: 0;
  font-size: 1.02rem;
  letter-spacing: -.015em;
}

.card-note {
  color: var(--muted);
  font-size: .86rem;
}

.collapse-hint {
  margin-left: 8px;
  color: var(--muted);
  font-size: .78rem;
}

.current-card {
  display: grid;
  grid-template-rows: auto 1fr;
}

.current-body {
  padding: 18px;
  min-height: 0;
  display: grid;
  grid-template-rows: auto auto 1fr;
  gap: 16px;
}

.current-main {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 16px;
  align-items: center;
}

.current-icon {
  width: 82px;
  height: 82px;
  border-radius: 26px;
  display: grid;
  place-items: center;
  background: rgba(112,167,255,.13);
  border: 1px solid rgba(112,167,255,.22);
  font-size: 3rem;
}

.current-temp {
  font-size: clamp(3.25rem, 6vw, 5.6rem);
  line-height: .9;
  letter-spacing: -.08em;
  font-weight: 800;
}

.current-summary {
  margin-top: 8px;
  color: var(--soft);
  font-size: 1.02rem;
}

.metrics {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}

.metric {
  background: rgba(255,255,255,.04);
  border: 1px solid var(--line);
  border-radius: 16px;
  padding: 12px;
}

.metric-label {
  color: var(--muted);
  font-size: .8rem;
  margin-bottom: 5px;
}

.metric-value {
  font-weight: 750;
  font-size: 1.08rem;
}

.hourly {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 9px;
  min-height: 0;
  align-content: start;
}

.hour-tile {
  border: 1px solid var(--line);
  background: rgba(255,255,255,.035);
  border-radius: 17px;
  padding: 10px;
  min-width: 0;
}

.hour-time { color: var(--muted); font-size: .82rem; }

.hour-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 6px 0;
}

.hour-icon { font-size: 1.25rem; }
.hour-temp { font-weight: 800; font-size: 1.22rem; }

.hour-summary {
  color: var(--soft);
  font-size: .82rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hour-rain { margin-top: 4px; color: var(--muted); font-size: .8rem; }

.forecast-body {
  overflow: auto;
  min-height: 0;
  padding: 8px 14px 14px;
}

.day-row {
  display: grid;
  grid-template-columns: 92px 1fr 130px 74px;
  gap: 12px;
  align-items: center;
  padding: 10px 4px;
  border-bottom: 1px solid var(--line);
}

.day-row:last-child { border-bottom: 0; }
.day-date { color: var(--soft); font-weight: 650; }

.day-summary {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 10px;
}

.day-summary-text {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.temp-labels {
  display: flex;
  justify-content: space-between;
  color: var(--soft);
  font-size: .84rem;
  margin-bottom: 5px;
}

.range-track {
  height: 8px;
  border-radius: 999px;
  background: rgba(255,255,255,.09);
  overflow: hidden;
}

.range-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--accent), var(--warn));
}

.rain-pill {
  justify-self: end;
  border: 1px solid var(--line);
  background: rgba(255,255,255,.04);
  color: var(--soft);
  padding: 5px 8px;
  border-radius: 999px;
  font-size: .82rem;
  font-weight: 700;
}

.rain-pill.is-wet {
  color: #111821;
  background: var(--warn);
  border-color: transparent;
}

.map-card { position: relative; }

.map-frame {
  width: 100%;
  height: 100%;
  border: 0;
  display: block;
  background: var(--panel-2);
}

.map-wrap {
  min-height: 0;
  position: relative;
}

.map-source {
  position: absolute;
  left: 12px;
  bottom: 12px;
  z-index: 2;
  color: var(--soft);
  background: rgba(7,11,16,.72);
  border: 1px solid var(--line);
  backdrop-filter: blur(10px);
  border-radius: 999px;
  padding: 6px 10px;
  font-size: .78rem;
}

.collapsed-dock {
  display: none;
  gap: 10px;
  flex-wrap: wrap;
  min-height: 0;
}

.collapsed-dock.has-items {
  display: flex;
}

.restore-chip {
  appearance: none;
  border: 1px solid var(--line);
  background: rgba(255,255,255,.06);
  color: var(--text);
  border-radius: 999px;
  padding: 9px 12px;
  cursor: pointer;
  font: inherit;
  font-size: .9rem;
}

.restore-chip:hover {
  background: rgba(255,255,255,.11);
}

.error {
  margin: 0;
  padding: 12px;
  border: 1px solid rgba(255,138,138,.35);
  background: rgba(255,138,138,.1);
  color: #ffd6d6;
  border-radius: 16px;
}

.loading {
  color: var(--muted);
  display: grid;
  place-items: center;
  height: 100%;
  padding: 22px;
}

@media (max-width: 1100px), (orientation: portrait) {
  html, body { overflow: auto; }
  body { height: auto; min-height: 100vh; }
  .shell { height: auto; min-height: 100vh; }
  .app-header { grid-template-columns: 1fr; }
  .status { flex-wrap: wrap; }
  .grid,
  .grid[data-open-count="4"],
  .grid[data-open-count="3"],
  .grid[data-open-count="2"],
  .grid[data-open-count="1"] {
    grid-template-columns: 1fr;
    grid-template-rows: none;
  }
  .card { min-height: 320px; }
  .map-card { min-height: 430px; }
  .current-card { min-height: 0; }
}

@media (max-width: 680px) {
  .shell { padding: 12px; }
  .current-main { grid-template-columns: 1fr; }
  .current-icon { width: 68px; height: 68px; font-size: 2.4rem; }
  .metrics { grid-template-columns: 1fr; }
  .hourly { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .day-row { grid-template-columns: 78px 1fr 64px; }
  .temp-range { display: none; }
}
</style>
</head>
<body>
<div class="shell">
  <header class="app-header">
    <div class="brand">
      <div class="logo" aria-hidden="true">🌦️</div>
      <div>
        <h1>Local Dashboard</h1>
        <div class="header-subtitle" id="place">Loading location…</div>
      </div>
    </div>
    <div class="status">
      <span class="status-chip" id="clock">--:--:--</span>
      <span class="status-chip">Refresh in <span id="refresh">300</span>s</span>
    </div>
  </header>

  <main class="grid" id="grid" data-open-count="4">
    <section class="card current-card" data-section="current" data-title="Current + Hourly">
      <div class="card-head" role="button" tabindex="0" aria-expanded="true">
        <h2 class="card-title">Current + Next 10 Hours</h2>
        <span class="card-note">Click to collapse <span class="collapse-hint">▾</span></span>
      </div>
      <div class="current-body">
        <div class="current-main">
          <div class="current-icon" id="currentIcon">⛅</div>
          <div>
            <div class="current-temp" id="currentTemp">--°</div>
            <div class="current-summary" id="currentSummary">Loading current conditions…</div>
          </div>
        </div>

        <div class="metrics">
          <div class="metric"><div class="metric-label">Feels like</div><div class="metric-value" id="feelsLike">--°</div></div>
          <div class="metric"><div class="metric-label">Wind</div><div class="metric-value" id="wind">-- mph</div></div>
          <div class="metric"><div class="metric-label">Now precip</div><div class="metric-value" id="precipNow">-- in</div></div>
        </div>

        <div class="hourly" id="hourly"><div class="loading">Loading hourly forecast…</div></div>
      </div>
    </section>

    <section class="card map-card" data-section="radar" data-title="Weather Radar">
      <div class="card-inner">
        <div class="card-head" role="button" tabindex="0" aria-expanded="true">
          <h2 class="card-title">Weather Radar</h2>
          <span class="card-note">Click to collapse <span class="collapse-hint">▾</span></span>
        </div>
        <div class="map-wrap">
          <iframe class="map-frame" id="radar" title="Weather radar" loading="lazy" allowfullscreen></iframe>
          <div class="map-source">Source: Windy</div>
        </div>
      </div>
    </section>

    <section class="card" data-section="daily" data-title="10-Day Forecast">
      <div class="card-inner">
        <div class="card-head" role="button" tabindex="0" aria-expanded="true">
          <h2 class="card-title">10-Day Forecast</h2>
          <span class="card-note" id="updated">Updated -- · Click to collapse <span class="collapse-hint">▾</span></span>
        </div>
        <div class="forecast-body" id="daily"><div class="loading">Loading forecast…</div></div>
      </div>
    </section>

    <section class="card map-card" data-section="traffic" data-title="Traffic">
      <div class="card-inner">
        <div class="card-head" role="button" tabindex="0" aria-expanded="true">
          <h2 class="card-title">Traffic</h2>
          <span class="card-note">Click to collapse <span class="collapse-hint">▾</span></span>
        </div>
        <div class="map-wrap">
          <iframe class="map-frame" id="traffic" title="Traffic" loading="lazy"></iframe>
          <div class="map-source">Source: Waze</div>
        </div>
      </div>
    </section>
  </main>

  <div class="collapsed-dock" id="collapsedDock" aria-label="Collapsed sections"></div>
</div>

<script>
const DEFAULTS = ${JSON.stringify(DEFAULTS)};
const REFRESH_SECONDS = 300;
let remaining = REFRESH_SECONDS;

const WMO = {
  0: ["Clear", "☀️"], 1: ["Mainly clear", "🌤️"], 2: ["Partly cloudy", "⛅"], 3: ["Overcast", "☁️"],
  45: ["Fog", "🌫️"], 48: ["Rime fog", "🌫️"],
  51: ["Light drizzle", "🌦️"], 53: ["Drizzle", "🌦️"], 55: ["Heavy drizzle", "🌧️"],
  56: ["Freezing drizzle", "🌧️"], 57: ["Freezing drizzle", "🌧️"],
  61: ["Light rain", "🌧️"], 63: ["Rain", "🌧️"], 65: ["Heavy rain", "⛈️"],
  66: ["Freezing rain", "🌧️"], 67: ["Freezing rain", "🌧️"],
  71: ["Light snow", "🌨️"], 73: ["Snow", "🌨️"], 75: ["Heavy snow", "❄️"],
  77: ["Snow grains", "❄️"],
  80: ["Light showers", "🌦️"], 81: ["Showers", "🌧️"], 82: ["Heavy showers", "⛈️"],
  85: ["Snow showers", "🌨️"], 86: ["Snow showers", "🌨️"],
  95: ["Thunderstorm", "⛈️"], 96: ["Thunder w/ hail", "⛈️"], 99: ["Severe t-storm", "⛈️"]
};

const $ = (id) => document.getElementById(id);

function getOptions() {
  const params = new URLSearchParams(location.search);
  const lat = clamp(Number.parseFloat(params.get("lat")), -90, 90, DEFAULTS.lat);
  const lon = clamp(Number.parseFloat(params.get("lon")), -180, 180, DEFAULTS.lon);
  const zoom = clamp(Number.parseInt(params.get("zoom") || DEFAULTS.zoom, 10), 3, 18, DEFAULTS.zoom);
  const label = (params.get("label") || DEFAULTS.label).slice(0, 90);
  return { lat, lon, zoom, label };
}

function clamp(value, min, max, fallback) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function fmtTemp(value) {
  return Number.isFinite(value) ? Math.round(value) + "°F" : "—";
}

function fmtShortTime(iso) {
  return new Intl.DateTimeFormat([], { hour: "numeric" }).format(new Date(iso));
}

function fmtDay(iso) {
  return new Intl.DateTimeFormat([], { weekday: "short", month: "short", day: "numeric" }).format(new Date(iso + "T12:00:00"));
}

function iconFor(code) {
  return WMO[code] ? WMO[code][1] : "•";
}

function buildMaps(opts) {
  const windy = new URL("https://embed.windy.com/embed2.html");
  windy.searchParams.set("lat", opts.lat.toFixed(4));
  windy.searchParams.set("lon", opts.lon.toFixed(4));
  windy.searchParams.set("zoom", String(opts.zoom));
  windy.searchParams.set("overlay", "rain");
  windy.searchParams.set("level", "surface");
  windy.searchParams.set("marker", "true");
  windy.searchParams.set("menu", "false");
  windy.searchParams.set("message", "false");
  windy.searchParams.set("calendar", "now");
  windy.searchParams.set("pressure", "true");
  windy.searchParams.set("product", "ecmwf");
  windy.searchParams.set("type", "map");
  windy.searchParams.set("playAnimation", "true");
  windy.searchParams.set("animation", "rain");
  $("radar").src = windy.toString();

  const waze = new URL("https://embed.waze.com/iframe");
  waze.searchParams.set("zoom", String(opts.zoom));
  waze.searchParams.set("lat", opts.lat.toFixed(5));
  waze.searchParams.set("lon", opts.lon.toFixed(5));
  $("traffic").src = waze.toString();
}

async function loadWeather(opts) {
  const url = new URL("/api/weather", location.origin);
  url.searchParams.set("lat", opts.lat.toFixed(5));
  url.searchParams.set("lon", opts.lon.toFixed(5));
  const response = await fetch(url);
  if (!response.ok) throw new Error("Weather API failed with status " + response.status);
  return response.json();
}

function renderWeather(data) {
  $("currentIcon").textContent = data.current.icon || iconFor(data.current.code);
  $("currentTemp").textContent = fmtTemp(data.current.temp);
  $("currentSummary").textContent = data.current.summary || "Current conditions";
  $("feelsLike").textContent = fmtTemp(data.current.feels);
  $("wind").textContent = Number.isFinite(data.current.wind) ? Math.round(data.current.wind) + " mph" : "—";
  $("precipNow").textContent = Number.isFinite(data.current.precipNow) ? data.current.precipNow.toFixed(2) + " in" : "—";

  $("hourly").innerHTML = data.hourly.map((h) => \`
    <article class="hour-tile">
      <div class="hour-time">\${fmtShortTime(h.time)}</div>
      <div class="hour-row">
        <span class="hour-icon">\${h.icon || iconFor(h.code)}</span>
        <span class="hour-temp">\${fmtTemp(h.temp)}</span>
      </div>
      <div class="hour-summary">\${h.summary}</div>
      <div class="hour-rain">Rain \${h.precip ?? 0}%</div>
    </article>
  \`).join("");

  const highs = data.daily.map((d) => d.high).filter(Number.isFinite);
  const lows = data.daily.map((d) => d.low).filter(Number.isFinite);
  const min = lows.length ? Math.min(...lows) : 0;
  const max = highs.length ? Math.max(...highs) : 100;
  const span = Math.max(1, max - min);

  $("daily").innerHTML = data.daily.map((d) => {
    const width = Math.max(8, ((d.high - d.low) / span) * 100);
    const wet = (d.precip || 0) >= 60;
    return \`
      <article class="day-row">
        <div class="day-date">\${fmtDay(d.date)}</div>
        <div class="day-summary">
          <span>\${d.icon || iconFor(d.code)}</span>
          <span class="day-summary-text">\${d.summary}</span>
        </div>
        <div class="temp-range">
          <div class="temp-labels"><span>\${fmtTemp(d.low)}</span><span>\${fmtTemp(d.high)}</span></div>
          <div class="range-track"><div class="range-fill" style="width:\${width}%"></div></div>
        </div>
        <div class="rain-pill \${wet ? "is-wet" : ""}">\${d.precip ?? 0}%</div>
      </article>
    \`;
  }).join("");

  $("updated").innerHTML = "Updated " + new Intl.DateTimeFormat([], {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit"
  }).format(new Date(data.generatedAt)) + ' · Click to collapse <span class="collapse-hint">▾</span>';
}

function renderError(error) {
  $("hourly").innerHTML = '<p class="error">' + error.message + '</p>';
  $("daily").innerHTML = '<p class="error">' + error.message + '</p>';
  $("currentSummary").textContent = "Could not load weather.";
}

function updateClock() {
  $("clock").textContent = new Intl.DateTimeFormat([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  }).format(new Date());
}

function startRefreshTimer() {
  $("refresh").textContent = String(remaining);
  setInterval(() => {
    remaining -= 1;
    $("refresh").textContent = String(Math.max(0, remaining));
    if (remaining <= 0) location.reload();
  }, 1000);
}

function setupCollapsibleSections() {
  const grid = $("grid");
  const dock = $("collapsedDock");
  const cards = Array.from(document.querySelectorAll("[data-section]"));
  const collapsed = new Set();

  function renderDock() {
    dock.innerHTML = "";
    collapsed.forEach((sectionId) => {
      const card = cards.find((item) => item.dataset.section === sectionId);
      if (!card) return;

      const button = document.createElement("button");
      button.className = "restore-chip";
      button.type = "button";
      button.textContent = "Show " + card.dataset.title;
      button.addEventListener("click", () => setCollapsed(sectionId, false));
      dock.appendChild(button);
    });

    dock.classList.toggle("has-items", collapsed.size > 0);
  }

  function updateGrid() {
    const openCount = cards.length - collapsed.size;
    grid.dataset.openCount = String(openCount);
    renderDock();
  }

  function setCollapsed(sectionId, shouldCollapse) {
    const card = cards.find((item) => item.dataset.section === sectionId);
    if (!card) return;

    if (shouldCollapse) {
      collapsed.add(sectionId);
      card.classList.add("is-collapsed");
      const head = card.querySelector(".card-head");
      if (head) head.setAttribute("aria-expanded", "false");
    } else {
      collapsed.delete(sectionId);
      card.classList.remove("is-collapsed");
      const head = card.querySelector(".card-head");
      if (head) head.setAttribute("aria-expanded", "true");
    }

    updateGrid();
  }

  cards.forEach((card) => {
    const head = card.querySelector(".card-head");
    if (!head) return;

    head.addEventListener("click", (event) => {
      event.preventDefault();
      setCollapsed(card.dataset.section, !collapsed.has(card.dataset.section));
    });

    head.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        setCollapsed(card.dataset.section, !collapsed.has(card.dataset.section));
      }
    });
  });

  updateGrid();
}

async function init() {
  const options = getOptions();
  $("place").textContent = options.label;
  setupCollapsibleSections();
  buildMaps(options);
  updateClock();
  setInterval(updateClock, 1000);
  startRefreshTimer();

  try {
    const data = await loadWeather(options);
    renderWeather(data);
  } catch (error) {
    renderError(error);
  }
}

init();
</script>
</body>
</html>`;
}

function clampNumber(value, min, max, fallback) {
  const number = Number.parseFloat(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function round(value) {
  return Number.isFinite(value) ? Math.round(value) : null;
}

function safePercent(value) {
  return Number.isFinite(value) ? Math.round(value) : 0;
}

function weatherText(code) {
  return WEATHER[code] ? WEATHER[code][0] : "Unknown";
}

function weatherIcon(code, isDay) {
  if (code === 0) return isDay ? "☀️" : "🌙";
  return WEATHER[code] ? WEATHER[code][1] : "•";
}

const WEATHER = {
  0: ["Clear", "☀️"],
  1: ["Mainly clear", "🌤️"],
  2: ["Partly cloudy", "⛅"],
  3: ["Overcast", "☁️"],
  45: ["Fog", "🌫️"],
  48: ["Rime fog", "🌫️"],
  51: ["Light drizzle", "🌦️"],
  53: ["Drizzle", "🌦️"],
  55: ["Heavy drizzle", "🌧️"],
  56: ["Freezing drizzle", "🌧️"],
  57: ["Freezing drizzle", "🌧️"],
  61: ["Light rain", "🌧️"],
  63: ["Rain", "🌧️"],
  65: ["Heavy rain", "⛈️"],
  66: ["Freezing rain", "🌧️"],
  67: ["Freezing rain", "🌧️"],
  71: ["Light snow", "🌨️"],
  73: ["Snow", "🌨️"],
  75: ["Heavy snow", "❄️"],
  77: ["Snow grains", "❄️"],
  80: ["Light showers", "🌦️"],
  81: ["Showers", "🌧️"],
  82: ["Heavy showers", "⛈️"],
  85: ["Snow showers", "🌨️"],
  86: ["Snow showers", "🌨️"],
  95: ["Thunderstorm", "⛈️"],
  96: ["Thunder w/ hail", "⛈️"],
  99: ["Severe t-storm", "⛈️"],
};

function json(value, status = 200, headers = {}) {
  return new Response(JSON.stringify(value, null, 2), {
    status,
    headers: Object.assign(
      { "content-type": "application/json; charset=utf-8" },
      headers
    ),
  });
}
