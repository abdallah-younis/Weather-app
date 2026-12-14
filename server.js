const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { URL } = require("node:url");
const { DatabaseSync } = require("node:sqlite");

const PORT = Number(process.env.PORT) || 3000;
const API_KEY = process.env.OPENWEATHER_API_KEY || "64f60853740a1ee3ba20d0fb595c97d5";
const BASE_URL = "https://api.openweathermap.org/data/2.5";
const GEO_URL = "https://api.openweathermap.org/geo/1.0";
const DB_PATH = path.join(__dirname, "weather.db");
const PUBLIC_DIR = __dirname;

const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS recent_searches (
    location_key TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    query TEXT,
    lat REAL,
    lon REAL,
    last_used_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS saved_locations (
    location_key TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    query TEXT,
    lat REAL,
    lon REAL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS preferences (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS weather_cache (
    cache_key TEXT PRIMARY KEY,
    payload TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`);

const stmts = {
  getRecent: db.prepare(
    "SELECT label, query, lat, lon, last_used_at FROM recent_searches ORDER BY last_used_at DESC LIMIT 5"
  ),
  upsertRecent: db.prepare(`
    INSERT INTO recent_searches (location_key, label, query, lat, lon, last_used_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(location_key) DO UPDATE SET
      label = excluded.label,
      query = excluded.query,
      lat = excluded.lat,
      lon = excluded.lon,
      last_used_at = excluded.last_used_at
  `),
  getSaved: db.prepare(
    "SELECT label, query, lat, lon, created_at FROM saved_locations ORDER BY created_at DESC LIMIT 10"
  ),
  upsertSaved: db.prepare(`
    INSERT INTO saved_locations (location_key, label, query, lat, lon, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(location_key) DO UPDATE SET
      label = excluded.label,
      query = excluded.query,
      lat = excluded.lat,
      lon = excluded.lon
  `),
  deleteSaved: db.prepare("DELETE FROM saved_locations WHERE location_key = ?"),
  getPref: db.prepare("SELECT value FROM preferences WHERE key = ?"),
  setPref: db.prepare(`
    INSERT INTO preferences (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `),
  getCache: db.prepare("SELECT payload, updated_at FROM weather_cache WHERE cache_key = ?"),
  setCache: db.prepare(`
    INSERT INTO weather_cache (cache_key, payload, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(cache_key) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at
  `),
};

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function sendText(res, status, text) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(text);
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > 20000) {
        req.destroy();
        resolve(null);
      }
    });
    req.on("end", () => {
      if (!data) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch {
        resolve(null);
      }
    });
    req.on("error", () => resolve(null));
  });
}

function locationKey(location) {
  if (!location) return "";
  if (typeof location.lat === "number" && typeof location.lon === "number") {
    return `coords:${location.lat.toFixed(3)},${location.lon.toFixed(3)}`;
  }
  const q = String(location.query || location.label || "").trim().toLowerCase();
  return q ? `q:${q}` : "";
}

function normalizeLocation(input) {
  if (!input || typeof input !== "object") return null;
  const type = input.type;
  const label = typeof input.label === "string" ? input.label.slice(0, 120) : "";

  if (type === "coords") {
    const lat = Number(input.lat);
    const lon = Number(input.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      return null;
    }
    return { type: "coords", lat, lon, label: label || `${lat.toFixed(2)}, ${lon.toFixed(2)}` };
  }

  if (type === "zip") {
    const zip = String(input.zip || "").trim();
    const country = String(input.country || "us").trim().toLowerCase().slice(0, 2);
    if (!/^\d{5}(?:-\d{4})?$/.test(zip)) return null;
    return { type: "zip", zip, country: country || "us", label: label || `${zip.toUpperCase()}` };
  }

  if (type === "city" || typeof input.query === "string") {
    const query = String(input.query || input.label || "").trim().slice(0, 120);
    if (!query) return null;
    return { type: "city", query, label: label || query };
  }
  return null;
}

function buildQueryParams(location, units) {
  const params = new URLSearchParams({
    appid: API_KEY,
    units: units === "imperial" ? "imperial" : "metric",
  });
  if (location.type === "coords") {
    params.set("lat", String(location.lat));
    params.set("lon", String(location.lon));
  } else if (location.type === "zip") {
    params.set("zip", `${location.zip},${location.country || "us"}`);
  } else {
    params.set("q", location.query);
  }
  return params;
}

async function fetchUpstreamJson(url) {
  const res = await fetch(url);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data && data.message ? String(data.message) : "Upstream request failed");
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data;
}

function getErrorMessage(status, apiMessage) {
  if (status === 404) return "City not found. Please check the spelling and try again.";
  if (status === 401) return "Weather service authentication failed.";
  if (status === 429) return "Too many requests right now. Please wait a moment and try again.";
  if (apiMessage) return apiMessage.charAt(0).toUpperCase() + apiMessage.slice(1);
  return "Unable to load weather data. Please try again.";
}

function readCache(cacheKey, maxAgeMs) {
  const row = stmts.getCache.get(cacheKey);
  if (!row) return null;
  if (Date.now() - row.updated_at > maxAgeMs) return null;
  try {
    return JSON.parse(row.payload);
  } catch {
    return null;
  }
}

function writeCache(cacheKey, payload) {
  try {
    stmts.setCache.run(cacheKey, JSON.stringify(payload), Date.now());
  } catch {
    // cache write failure should not break the app
  }
}

async function handleWeather(reqUrl, res) {
  const units = reqUrl.searchParams.get("units") === "imperial" ? "imperial" : "metric";
  const type = reqUrl.searchParams.get("type") || "city";
  const location = normalizeLocation({
    type,
    q: reqUrl.searchParams.get("q"),
    query: reqUrl.searchParams.get("q"),
    lat: reqUrl.searchParams.get("lat"),
    lon: reqUrl.searchParams.get("lon"),
    zip: reqUrl.searchParams.get("zip"),
    country: reqUrl.searchParams.get("country"),
    label: reqUrl.searchParams.get("label"),
  });

  if (!location) {
    return sendJson(res, 400, { error: "Invalid location parameters." });
  }

  const params = buildQueryParams(location, units);
  const cacheKey = `weather:${units}:${params.toString()}`;
  const cached = readCache(cacheKey, 5 * 60 * 1000);
  if (cached) {
    return sendJson(res, 200, { ...cached, cached: true });
  }

  try {
    const [current, forecast] = await Promise.all([
      fetchUpstreamJson(`${BASE_URL}/weather?${params.toString()}`),
      fetchUpstreamJson(`${BASE_URL}/forecast?${params.toString()}`),
    ]);

    const resolvedLabel = current.sys?.country
      ? `${current.name}, ${current.sys.country}`
      : current.name || location.label || "Unknown location";
    const resolvedLocation = {
      type: "coords",
      lat: current.coord?.lat ?? location.lat,
      lon: current.coord?.lon ?? location.lon,
      label: resolvedLabel,
      query: current.sys?.country ? `${current.name},${current.sys.country}` : current.name || location.query || "",
    };

    const key = locationKey(resolvedLocation);
    if (key) {
      try {
        stmts.upsertRecent.run(
          key,
          resolvedLocation.label,
          resolvedLocation.query || null,
          typeof resolvedLocation.lat === "number" ? resolvedLocation.lat : null,
          typeof resolvedLocation.lon === "number" ? resolvedLocation.lon : null,
          Date.now()
        );
      } catch {
        // ignore DB write issues; weather response is still useful
      }
    }

    const payload = { current, forecast, resolvedLocation, units };
    writeCache(cacheKey, payload);
    return sendJson(res, 200, payload);
  } catch (err) {
    const status = err && err.status ? err.status : 502;
    const message = getErrorMessage(status, err && err.message);
    // Serve stale cache as a safe fallback on transient/upstream issues.
    const staleRow = stmts.getCache.get(cacheKey);
    if (staleRow) {
      try {
        const stale = JSON.parse(staleRow.payload);
        return sendJson(res, 200, { ...stale, cached: true, stale: true, warning: message });
      } catch {
        // ignore parse error
      }
    }
    return sendJson(res, status >= 400 && status < 600 ? status : 502, { error: message });
  }
}

async function handleGeocode(reqUrl, res) {
  const q = String(reqUrl.searchParams.get("q") || "").trim();
  if (q.length < 2) return sendJson(res, 200, { results: [] });

  const cacheKey = `geo:${q.toLowerCase()}`;
  const cached = readCache(cacheKey, 24 * 60 * 60 * 1000);
  if (cached) return sendJson(res, 200, cached);

  try {
    const params = new URLSearchParams({ q, limit: "5", appid: API_KEY });
    const data = await fetchUpstreamJson(`${GEO_URL}/direct?${params.toString()}`);
    const results = (Array.isArray(data) ? data : [])
      .filter((p) => p && typeof p.lat === "number" && typeof p.lon === "number")
      .map((p) => ({
        name: p.name,
        state: p.state || "",
        country: p.country || "",
        lat: p.lat,
        lon: p.lon,
      }));
    const payload = { results };
    writeCache(cacheKey, payload);
    return sendJson(res, 200, payload);
  } catch (err) {
    const status = err && err.status ? err.status : 502;
    return sendJson(res, status >= 400 && status < 600 ? status : 502, {
      error: getErrorMessage(status, err && err.message),
      results: [],
    });
  }
}

function handleGetRecent(res) {
  try {
    const items = stmts.getRecent.all().map((row) => ({
      label: row.label,
      query: row.query || undefined,
      lat: typeof row.lat === "number" ? row.lat : undefined,
      lon: typeof row.lon === "number" ? row.lon : undefined,
    }));
    return sendJson(res, 200, { items });
  } catch {
    return sendJson(res, 200, { items: [] });
  }
}

function handleGetSaved(res) {
  try {
    const items = stmts.getSaved.all().map((row) => ({
      label: row.label,
      query: row.query || undefined,
      lat: typeof row.lat === "number" ? row.lat : undefined,
      lon: typeof row.lon === "number" ? row.lon : undefined,
    }));
    return sendJson(res, 200, { items });
  } catch {
    return sendJson(res, 200, { items: [] });
  }
}

async function handleSaveLocation(req, res) {
  const body = await readBody(req);
  if (body === null) return sendJson(res, 400, { error: "Invalid JSON body." });
  const location = normalizeLocation(body.location || body);
  if (!location) return sendJson(res, 400, { error: "Invalid location." });
  const key = locationKey(location);
  if (!key) return sendJson(res, 400, { error: "Could not determine location key." });

  try {
    const existing = db.prepare("SELECT created_at FROM saved_locations WHERE location_key = ?").get(key);
    stmts.upsertSaved.run(
      key,
      location.label,
      location.query || null,
      typeof location.lat === "number" ? location.lat : null,
      typeof location.lon === "number" ? location.lon : null,
      existing ? existing.created_at : Date.now()
    );
  } catch {
    // ignore write error and return current list
  }
  return handleGetSaved(res);
}

async function handleDeleteSaved(req, res, reqUrl) {
  const body = await readBody(req);
  const source = body && Object.keys(body).length ? body : Object.fromEntries(reqUrl.searchParams.entries());
  const location = normalizeLocation(source.location || source);
  const key = source.key || locationKey(location);
  if (!key) return sendJson(res, 400, { error: "Missing location key." });
  try {
    stmts.deleteSaved.run(String(key));
  } catch {
    // ignore
  }
  return handleGetSaved(res);
}

function handleGetPreferences(res) {
  try {
    const unitsRow = stmts.getPref.get("units");
    const lastRow = stmts.getPref.get("last_location");
    let lastLocation = null;
    if (lastRow && lastRow.value) {
      try {
        lastLocation = JSON.parse(lastRow.value);
      } catch {
        lastLocation = null;
      }
    }
    return sendJson(res, 200, {
      units: unitsRow && unitsRow.value === "imperial" ? "imperial" : "metric",
      lastLocation,
    });
  } catch {
    return sendJson(res, 200, { units: "metric", lastLocation: null });
  }
}

async function handleSavePreferences(req, res) {
  const body = await readBody(req);
  if (body === null) return sendJson(res, 400, { error: "Invalid JSON body." });

  try {
    if (body.units === "metric" || body.units === "imperial") {
      stmts.setPref.run("units", body.units);
    }

    if (Object.prototype.hasOwnProperty.call(body, "lastLocation")) {
      const loc = body.lastLocation === null ? null : normalizeLocation(body.lastLocation);
      if (body.lastLocation === null) {
        db.prepare("DELETE FROM preferences WHERE key = ?").run("last_location");
      } else if (loc) {
        stmts.setPref.run("last_location", JSON.stringify(loc));
      }
    }
  } catch {
    // ignore and return current prefs
  }

  return handleGetPreferences(res);
}

function serveStatic(reqUrl, res) {
  let pathname = decodeURIComponent(reqUrl.pathname);
  if (pathname === "/") pathname = "/index.html";

  const allowed = new Map([
    ["/index.html", "index.html"],
    ["/style.css", "style.css"],
    ["/script.js", "script.js"],
  ]);

  const fileName = allowed.get(pathname);
  if (!fileName) {
    return sendText(res, 404, "Not found");
  }

  const filePath = path.join(PUBLIC_DIR, fileName);
  fs.readFile(filePath, (err, data) => {
    if (err) {
      if (err.code === "ENOENT") return sendText(res, 404, "Not found");
      return sendText(res, 500, "Internal server error");
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Content-Length": data.length,
      "Cache-Control": ext === ".html" ? "no-store" : "public, max-age=3600",
    });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const { pathname } = reqUrl;

  try {
    if (req.method === "GET" && pathname === "/api/health") {
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === "GET" && pathname === "/api/weather") {
      return await handleWeather(reqUrl, res);
    }
    if (req.method === "GET" && pathname === "/api/geocode") {
      return await handleGeocode(reqUrl, res);
    }
    if (req.method === "GET" && pathname === "/api/recent") {
      return handleGetRecent(res);
    }
    if (req.method === "GET" && pathname === "/api/saved") {
      return handleGetSaved(res);
    }
    if (req.method === "POST" && pathname === "/api/saved") {
      return await handleSaveLocation(req, res);
    }
    if ((req.method === "DELETE" || req.method === "POST") && pathname === "/api/saved/delete") {
      return await handleDeleteSaved(req, res, reqUrl);
    }
    if (req.method === "GET" && pathname === "/api/preferences") {
      return handleGetPreferences(res);
    }
    if (req.method === "POST" && pathname === "/api/preferences") {
      return await handleSavePreferences(req, res);
    }

    if (req.method === "GET" || req.method === "HEAD") {
      return serveStatic(reqUrl, res);
    }

    return sendJson(res, 405, { error: "Method not allowed" });
  } catch (err) {
    console.error("Server error:", err);
    if (!res.headersSent) {
      return sendJson(res, 500, { error: "Internal server error" });
    }
  }
});

server.on("error", (err) => {
  if (err && err.code === "EADDRINUSE") {
    console.error(`Port ${PORT} is already in use. Close the other app or run with a different port (example: set PORT=3001 then node server.js).`);
    process.exit(1);
  }
  console.error("Server error:", err);
  process.exit(1);
});

server.listen(PORT, () => {
  console.log(`Weather app running at http://localhost:${PORT}`);
});
