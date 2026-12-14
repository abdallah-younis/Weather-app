(() => {
    const API_BASE = "/api";
    const API_KEY = "64f60853740a1ee3ba20d0fb595c97d5";
    const OWM_BASE_URL = "https://api.openweathermap.org/data/2.5";
    const OWM_GEO_URL = "https://api.openweathermap.org/geo/1.0";
    const DEFAULT_LOCATION = { type: "city", query: "London" };
    const STORAGE_KEYS = {
        units: "weather_app_units",
        location: "weather_app_location",
        recent: "weather_app_recent",
        saved: "weather_app_saved",
    };
    const MAX_RECENT = 5;
    const GEO_ERROR_MESSAGES = {
        1: "Location access was denied. Search for a place instead.",
        2: "Your location could not be determined.",
        3: "Location request timed out. Please try again.",
    };

    // Safe localStorage helpers
    function readStorage(key, fallback) {
        try {
            const raw = localStorage.getItem(key);
            return raw ? JSON.parse(raw) : fallback;
        } catch {
            return fallback;
        }
    }

    function writeStorage(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch {
            // Ignore storage errors (e.g., private mode quota)
        }
    }

    async function apiFetchJson(url, options = {}) {
        const res = await fetch(url, {
            headers: { "Content-Type": "application/json", ...(options.headers || {}) },
            ...options,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            const message =
                data && typeof data.error === "string"
                    ? data.error
                    : `Request failed (${res.status})`;
            const err = new Error(message);
            err.status = res.status;
            err.data = data;
            throw err;
        }
        return data;
    }

    function hasBackend() {
        return window.location.protocol === "http:" || window.location.protocol === "https:";
    }

    async function fetchJsonDirect(url) {
        const res = await fetch(url);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            const message = (data && typeof data.message === "string" && data.message) ? data.message : `Request failed (${res.status})`;
            const err = new Error(message);
            err.status = res.status;
            throw err;
        }
        return data;
    }

    // Pure formatting & logic helpers
    function formatLocalDateTime(unixSeconds, timezoneOffsetSeconds, options) {
        const shiftedDate = new Date((unixSeconds + timezoneOffsetSeconds) * 1000);
        return shiftedDate.toLocaleString("en-US", {
            ...options,
            timeZone: "UTC",
        });
    }

    function getLocalDateKey(unixSeconds, timezoneOffsetSeconds) {
        const shiftedDate = new Date((unixSeconds + timezoneOffsetSeconds) * 1000);
        const year = shiftedDate.getUTCFullYear();
        const month = String(shiftedDate.getUTCMonth() + 1).padStart(2, "0");
        const day = String(shiftedDate.getUTCDate()).padStart(2, "0");
        return `${year}-${month}-${day}`;
    }

    function getLocalHour(unixSeconds, timezoneOffsetSeconds) {
        return new Date((unixSeconds + timezoneOffsetSeconds) * 1000).getUTCHours();
    }

    function convertCountryCode(countryCode) {
        if (!countryCode) return "";
        try {
            const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
            return regionNames.of(countryCode) || countryCode;
        } catch {
            return countryCode;
        }
    }

    function getCompassDirection(degrees) {
        if (typeof degrees !== "number" || Number.isNaN(degrees)) return "";
        const directions = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
        const index = Math.round((((degrees % 360) + 360) % 360) / 45) % 8;
        return directions[index];
    }

    function formatWindSpeed(speed, units) {
        if (typeof speed !== "number" || Number.isNaN(speed)) return "--";
        if (units === "imperial") {
            return `${Math.round(speed)} mph`;
        }
        return `${Math.round(speed * 3.6)} km/h`;
    }

    function formatVisibility(meters, units) {
        if (typeof meters !== "number" || Number.isNaN(meters)) return "--";
        if (units === "imperial") {
            const miles = meters / 1609.34;
            return `${miles >= 6 ? Math.round(miles) : miles.toFixed(1)} mi`;
        }
        const km = meters / 1000;
        return `${km >= 10 ? Math.round(km) : km.toFixed(1)} km`;
    }

    function getWeatherTheme(weatherId, iconCode) {
        const isNight = typeof iconCode === "string" && iconCode.endsWith("n");
        if (weatherId >= 200 && weatherId < 300) return "thunderstorm";
        if (weatherId >= 300 && weatherId < 600) return "rain";
        if (weatherId >= 600 && weatherId < 700) return "snow";
        if (weatherId >= 700 && weatherId < 800) return "mist";
        if (weatherId === 800) return isNight ? "clear-night" : "clear-day";
        if (weatherId > 800) return isNight ? "clouds-night" : "clouds-day";
        return isNight ? "clear-night" : "clear-day";
    }

    function getWeatherEmoji(weatherId, iconCode) {
        const isNight = typeof iconCode === "string" && iconCode.endsWith("n");
        if (weatherId >= 200 && weatherId < 300) {
            return weatherId >= 210 && weatherId <= 221 ? "🌩️" : "⛈️";
        }
        if (weatherId >= 300 && weatherId < 400) return isNight ? "🌧️" : "🌦️";
        if (weatherId >= 500 && weatherId < 600) {
            if (weatherId === 511) return "🌨️";
            if (weatherId === 500 && !isNight) return "🌦️";
            return "🌧️";
        }
        if (weatherId >= 600 && weatherId < 700) {
            return weatherId >= 611 ? "🌨️" : "❄️";
        }
        if (weatherId >= 700 && weatherId < 800) {
            return weatherId === 781 ? "🌪️" : "🌫️";
        }
        if (weatherId === 800) return isNight ? "🌙" : "☀️";
        if (weatherId === 801) return isNight ? "☁️" : "🌤️";
        if (weatherId === 802) return isNight ? "☁️" : "⛅";
        if (weatherId >= 803) return "☁️";
        return isNight ? "🌙" : "☀️";
    }

    function describeFeelsLike(feelsLike, actual) {
        const diff = Math.round(feelsLike - actual);
        if (Math.abs(diff) <= 1) return "Similar to actual temp";
        return diff > 0 ? "Feels warmer than actual" : "Feels cooler than actual";
    }

    function describeHumidity(humidity) {
        if (humidity < 30) return "Dry air";
        if (humidity <= 60) return "Comfortable";
        return "Humid";
    }

    function describePressure(pressure) {
        if (pressure < 1005) return "Low pressure";
        if (pressure <= 1020) return "Normal pressure";
        return "High pressure";
    }

    function describeVisibility(meters) {
        if (typeof meters !== "number") return "--";
        if (meters >= 10000) return "Clear visibility";
        if (meters >= 5000) return "Moderate visibility";
        return "Reduced visibility";
    }

    function describeClouds(clouds) {
        if (clouds <= 15) return "Mostly clear sky";
        if (clouds <= 50) return "Partly cloudy";
        if (clouds <= 85) return "Mostly cloudy";
        return "Overcast sky";
    }

    function aggregateDailyForecast(forecastList, timezoneOffsetSeconds, currentDt) {
        if (!Array.isArray(forecastList) || forecastList.length === 0) return [];

        const todayKey = getLocalDateKey(currentDt, timezoneOffsetSeconds);
        const groups = new Map();

        for (const item of forecastList) {
            const key = getLocalDateKey(item.dt, timezoneOffsetSeconds);
            if (!groups.has(key)) {
                groups.set(key, []);
            }
            groups.get(key).push(item);
        }

        const days = [];
        for (const [key, items] of groups.entries()) {
            let minTemp = Infinity;
            let maxTemp = -Infinity;
            let bestItem = items[0];
            let bestDistance = Infinity;

            for (const entry of items) {
                const tMin = entry.main?.temp_min ?? entry.main?.temp;
                const tMax = entry.main?.temp_max ?? entry.main?.temp;
                if (typeof tMin === "number" && tMin < minTemp) minTemp = tMin;
                if (typeof tMax === "number" && tMax > maxTemp) maxTemp = tMax;

                const hour = getLocalHour(entry.dt, timezoneOffsetSeconds);
                const distanceToMidday = Math.abs(hour - 13);
                if (distanceToMidday < bestDistance) {
                    bestDistance = distanceToMidday;
                    bestItem = entry;
                }
            }

            const label =
                key === todayKey
                    ? "Today"
                    : formatLocalDateTime(bestItem.dt, timezoneOffsetSeconds, { weekday: "short" });

            const rawIcon = bestItem.weather?.[0]?.icon || "01d";
            const dayIcon = rawIcon.endsWith("n") ? `${rawIcon.slice(0, -1)}d` : rawIcon;

            days.push({
                key,
                label,
                minTemp,
                maxTemp,
                weatherId: bestItem.weather?.[0]?.id ?? 800,
                icon: dayIcon,
                condition: bestItem.weather?.[0]?.main || "",
                description: bestItem.weather?.[0]?.description || "",
            });
        }

        return days.slice(0, 5);
    }

    function parseCoordinateQuery(query) {
        const match = query.match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)$/);
        if (!match) return null;
        const lat = Number(match[1]);
        const lon = Number(match[2]);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
        if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
        return { lat, lon };
    }

    function parseZipQuery(query) {
        const match = query.match(/^(\d{5}(?:-\d{4})?)(?:\s*,\s*([a-zA-Z]{2}))?$/);
        if (!match) return null;
        return { zip: match[1], country: (match[2] || "us").toLowerCase() };
    }

    function buildPlaceLabel(place) {
        return [place.name, place.state, convertCountryCode(place.country)]
            .map((part) => (part || "").trim())
            .filter(Boolean)
            .join(", ");
    }

    function describePlace(place) {
        return [place.state, convertCountryCode(place.country)]
            .map((part) => (part || "").trim())
            .filter(Boolean)
            .join(", ");
    }

    function buildLocationFromPlace(place) {
        return {
            type: "coords",
            lat: place.lat,
            lon: place.lon,
            label: buildPlaceLabel(place),
            query: [place.name, place.state, place.country].filter(Boolean).join(","),
        };
    }

    async function geocodePlaces(query, signal) {
        const params = new URLSearchParams({ q: query, limit: "5", appid: API_KEY });
        let results = [];
        if (hasBackend()) {
            try {
                const data = await apiFetchJson(`${API_BASE}/geocode?q=${encodeURIComponent(query)}`, { signal });
                results = Array.isArray(data.results) ? data.results : [];
            } catch (err) {
                if (err?.name === "AbortError") throw err;
                // fall back to direct OpenWeather call
                try {
                    results = await fetchJsonDirect(`${OWM_GEO_URL}/direct?${params.toString()}`);
                } catch (err2) {
                    if (err2?.name === "AbortError") throw err2;
                    results = [];
                }
            }
        } else {
            try {
                results = await fetchJsonDirect(`${OWM_GEO_URL}/direct?${params.toString()}`);
            } catch (err) {
                if (err?.name === "AbortError") throw err;
                results = [];
            }
        }

        const seen = new Set();
        const places = [];
        for (const place of Array.isArray(results) ? results : []) {
            if (!place || typeof place.lat !== "number" || typeof place.lon !== "number") continue;
            const key = `${place.lat.toFixed(2)},${place.lon.toFixed(2)},${place.name}`;
            if (seen.has(key)) continue;
            seen.add(key);
            places.push(place);
        }
        return places;
    }

    function buildWeatherApiUrl(location, units) {
        const params = new URLSearchParams({ units });
        if (location.type === "coords") {
            params.set("type", "coords");
            params.set("lat", String(location.lat));
            params.set("lon", String(location.lon));
        } else if (location.type === "zip") {
            params.set("type", "zip");
            params.set("zip", location.zip);
            params.set("country", location.country || "us");
        } else {
            params.set("type", "city");
            params.set("q", location.query);
        }
        if (location.label) params.set("label", location.label);
        return `${API_BASE}/weather?${params.toString()}`;
    }

    // Application state
    const savedUnits = readStorage(STORAGE_KEYS.units, "metric");
    const storedLocation = readStorage(STORAGE_KEYS.location, null);
    const savedRecent = readStorage(STORAGE_KEYS.recent, []);
    const savedLocationsLocal = readStorage(STORAGE_KEYS.saved, []);

    function isValidLocation(location) {
        if (!location) return false;
        if (
            location.type === "coords" &&
            typeof location.lat === "number" &&
            typeof location.lon === "number"
        ) {
            return true;
        }
        if (location.type === "zip" && typeof location.zip === "string") {
            return true;
        }
        return typeof location.query === "string" && location.query.trim().length > 0;
    }

    const state = {
        units: savedUnits === "imperial" ? "imperial" : "metric",
        location: isValidLocation(storedLocation) ? storedLocation : DEFAULT_LOCATION,
        hasStoredLocation: isValidLocation(storedLocation),
        recentCities: Array.isArray(savedRecent) ? savedRecent : [],
        savedLocations: Array.isArray(savedLocationsLocal) ? savedLocationsLocal : [],
        activeController: null,
        hasLoadedOnce: false,
        suggestions: [],
        activeSuggestion: -1,
        geocodeController: null,
        geocodeTimer: null,
        searching: false,
    };

    // DOM references
    const el = {
        searchForm: document.getElementById("search-form"),
        searchInput: document.getElementById("search-input"),
        searchSubmit: document.getElementById("search-submit"),
        searchSuggestions: document.getElementById("search-suggestions"),
        clearSearch: document.getElementById("clear-search"),
        geoBtn: document.getElementById("geo-btn"),
        unitMetric: document.getElementById("unit-metric"),
        unitImperial: document.getElementById("unit-imperial"),
        recentBar: document.getElementById("recent-cities"),
        savedList: document.getElementById("saved-list"),
        saveLocationBtn: document.getElementById("save-location-btn"),
        statusBanner: document.getElementById("status-banner"),
        statusText: document.getElementById("status-text"),
        statusClose: document.getElementById("status-close"),
        dashboard: document.getElementById("dashboard"),
        cityName: document.getElementById("city-name"),
        localDatetime: document.getElementById("local-datetime"),
        weatherBadge: document.getElementById("weather-badge"),
        weatherDescription: document.getElementById("weather-description"),
        weatherIcon: document.getElementById("weather-icon"),
        temperature: document.getElementById("temperature"),
        tempMinmax: document.getElementById("temp-minmax"),
        heroFeelsLike: document.getElementById("hero-feels-like"),
        sunriseTime: document.getElementById("sunrise-time"),
        sunsetTime: document.getElementById("sunset-time"),
        hourlyList: document.getElementById("hourly-list"),
        dailyList: document.getElementById("daily-list"),
        detailFeelsLike: document.getElementById("detail-feels-like"),
        detailFeelsNote: document.getElementById("detail-feels-note"),
        detailHumidity: document.getElementById("detail-humidity"),
        detailHumidityNote: document.getElementById("detail-humidity-note"),
        detailWind: document.getElementById("detail-wind"),
        detailWindNote: document.getElementById("detail-wind-note"),
        detailPressure: document.getElementById("detail-pressure"),
        detailPressureNote: document.getElementById("detail-pressure-note"),
        detailVisibility: document.getElementById("detail-visibility"),
        detailVisibilityNote: document.getElementById("detail-visibility-note"),
        detailClouds: document.getElementById("detail-clouds"),
        detailCloudsNote: document.getElementById("detail-clouds-note"),
    };

    function showStatus(message, variant = "error") {
        el.statusText.textContent = message;
        el.statusBanner.classList.toggle("status-banner--info", variant === "info");
        el.statusBanner.hidden = false;
    }

    function hideStatus() {
        el.statusBanner.hidden = true;
    }

    function setLoading(isLoading) {
        el.dashboard.classList.toggle("is-loading", isLoading);
        el.dashboard.setAttribute("aria-busy", String(isLoading));
    }

    function updateUnitButtons() {
        const isMetric = state.units === "metric";
        el.unitMetric.classList.toggle("is-active", isMetric);
        el.unitMetric.setAttribute("aria-pressed", String(isMetric));
        el.unitImperial.classList.toggle("is-active", !isMetric);
        el.unitImperial.setAttribute("aria-pressed", String(!isMetric));
    }

    function getLocationKey(item) {
        if (typeof item?.lat === "number" && typeof item?.lon === "number") {
            return `coords:${item.lat.toFixed(3)},${item.lon.toFixed(3)}`;
        }
        return `city:${String(item?.query || item?.label || "").trim().toLowerCase()}`;
    }

    function locationFromEntry(item) {
        if (!item) return null;
        if (typeof item.lat === "number" && typeof item.lon === "number") {
            return { type: "coords", lat: item.lat, lon: item.lon, label: item.label, query: item.query };
        }
        const query = String(item.query || item.label || "").trim();
        return query ? { type: "city", query, label: item.label } : null;
    }

    function normalizeLocationEntry(entry) {
        const loc = locationFromEntry(entry);
        if (!loc) return null;
        return {
            label: String(entry.label || loc.label || loc.query || "Unknown").trim(),
            query: loc.query || undefined,
            lat: typeof loc.lat === "number" ? loc.lat : undefined,
            lon: typeof loc.lon === "number" ? loc.lon : undefined,
        };
    }

    function setRecentCities(items) {
        const normalized = [];
        const seen = new Set();
        for (const item of Array.isArray(items) ? items : []) {
            const entry = normalizeLocationEntry(item);
            if (!entry) continue;
            const key = getLocationKey(entry);
            if (seen.has(key)) continue;
            seen.add(key);
            normalized.push(entry);
            if (normalized.length >= MAX_RECENT) break;
        }
        state.recentCities = normalized;
        writeStorage(STORAGE_KEYS.recent, state.recentCities);
    }

    function addRecentCity(entry) {
        const normalized = normalizeLocationEntry(entry);
        if (!normalized) return;
        const newKey = getLocationKey(normalized);
        const filtered = state.recentCities.filter((item) => getLocationKey(item) !== newKey);
        setRecentCities([normalized, ...filtered]);
        renderRecentCities(normalized.label);
    }

    function renderRecentCities(activeLabel = "") {
        el.recentBar.innerHTML = "";
        if (state.recentCities.length === 0) {
            el.recentBar.hidden = true;
            return;
        }

        const label = document.createElement("span");
        label.className = "recent-bar__label";
        label.textContent = "Recent:";
        el.recentBar.appendChild(label);

        for (const item of state.recentCities) {
            const location = locationFromEntry(item);
            if (!location) continue;

            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "recent-chip";
            if (
                activeLabel &&
                (item.label.toLowerCase() === activeLabel.toLowerCase() ||
                    (item.query || "").toLowerCase() === activeLabel.toLowerCase())
            ) {
                btn.classList.add("is-current");
            }
            btn.textContent = item.label;
            btn.addEventListener("click", () => {
                hideSuggestions();
                fetchAndRenderWeather(location);
            });
            el.recentBar.appendChild(btn);
        }

        el.recentBar.hidden = false;
    }

    // Saved locations (DB-backed via backend, localStorage fallback)
    function setSavedLocations(items) {
        const normalized = [];
        const seen = new Set();
        for (const item of Array.isArray(items) ? items : []) {
            const entry = normalizeLocationEntry(item);
            if (!entry) continue;
            const key = getLocationKey(entry);
            if (seen.has(key)) continue;
            seen.add(key);
            normalized.push(entry);
        }
        state.savedLocations = normalized.slice(0, 10);
        writeStorage(STORAGE_KEYS.saved, state.savedLocations);
    }

    function isCurrentLocationSaved() {
        const key = getLocationKey(state.location);
        return state.savedLocations.some((item) => getLocationKey(item) === key);
    }

    function updateSaveButton() {
        if (!el.saveLocationBtn) return;
        const saved = isCurrentLocationSaved();
        el.saveLocationBtn.classList.toggle("is-active", saved);
        el.saveLocationBtn.querySelector(".icon-btn__label").textContent = saved ? "Saved" : "Save current";
        el.saveLocationBtn.title = saved ? "Remove this location from saved places" : "Save this location";
        el.saveLocationBtn.setAttribute("aria-pressed", String(saved));
    }

    function renderSavedLocations() {
        if (!el.savedList) return;
        el.savedList.innerHTML = "";

        if (state.savedLocations.length === 0) {
            const empty = document.createElement("p");
            empty.className = "empty-note";
            empty.textContent = "No saved locations yet. Search for a place and save it.";
            el.savedList.appendChild(empty);
            updateSaveButton();
            return;
        }

        for (const item of state.savedLocations) {
            const location = locationFromEntry(item);
            if (!location) continue;

            const pill = document.createElement("div");
            pill.className = "saved-pill";
            if (getLocationKey(item) === getLocationKey(state.location)) {
                pill.classList.add("is-current");
            }

            const openBtn = document.createElement("button");
            openBtn.type = "button";
            openBtn.className = "saved-pill__open";
            openBtn.textContent = item.label;
            openBtn.title = `Open ${item.label}`;
            openBtn.addEventListener("click", () => {
                hideSuggestions();
                fetchAndRenderWeather(location);
            });

            const removeBtn = document.createElement("button");
            removeBtn.type = "button";
            removeBtn.className = "saved-pill__remove";
            removeBtn.setAttribute("aria-label", `Remove ${item.label}`);
            removeBtn.textContent = "×";
            removeBtn.addEventListener("click", async (event) => {
                event.stopPropagation();
                await removeSavedLocation(item);
            });

            pill.append(openBtn, removeBtn);
            el.savedList.appendChild(pill);
        }

        updateSaveButton();
    }

    async function loadSavedFromServer() {
        try {
            const data = await apiFetchJson(`${API_BASE}/saved`);
            if (Array.isArray(data.items)) {
                setSavedLocations(data.items);
            }
        } catch {
            // keep local saved locations
        }
        renderSavedLocations();
    }

    async function saveCurrentLocation() {
        const entry = normalizeLocationEntry({
            label: state.location.label || state.location.query || "Saved location",
            query: state.location.query,
            lat: state.location.lat,
            lon: state.location.lon,
        });
        if (!entry) return;

        if (isCurrentLocationSaved()) {
            await removeSavedLocation(entry);
            return;
        }

        // Optimistic local update
        setSavedLocations([entry, ...state.savedLocations]);
        renderSavedLocations();

        try {
            const data = await apiFetchJson(`${API_BASE}/saved`, {
                method: "POST",
                body: JSON.stringify({ location: entry }),
            });
            if (Array.isArray(data.items)) {
                setSavedLocations(data.items);
                renderSavedLocations();
            }
        } catch {
            // Local copy is already saved; show a soft message
            showStatus("Saved locally. The server could not be reached to store it in the database.", "info");
        }
    }

    async function removeSavedLocation(entry) {
        const key = getLocationKey(entry);
        setSavedLocations(state.savedLocations.filter((item) => getLocationKey(item) !== key));
        renderSavedLocations();

        try {
            const data = await apiFetchJson(`${API_BASE}/saved/delete`, {
                method: "POST",
                body: JSON.stringify({ location: entry }),
            });
            if (Array.isArray(data.items)) {
                setSavedLocations(data.items);
                renderSavedLocations();
            }
        } catch {
            // Local removal already applied
        }
    }

    // Preferences sync (DB-backed)
    async function loadPreferencesFromServer() {
        try {
            const data = await apiFetchJson(`${API_BASE}/preferences`);
            if (data.units === "metric" || data.units === "imperial") {
                state.units = data.units;
                writeStorage(STORAGE_KEYS.units, state.units);
            }
            if (isValidLocation(data.lastLocation)) {
                state.location = data.lastLocation;
                state.hasStoredLocation = true;
                writeStorage(STORAGE_KEYS.location, state.location);
            }
        } catch {
            // fall back to localStorage
        }
    }

    async function savePreferencesToServer(partial) {
        try {
            await apiFetchJson(`${API_BASE}/preferences`, {
                method: "POST",
                body: JSON.stringify(partial),
            });
        } catch {
            // localStorage fallback already written
        }
    }

    async function loadRecentFromServer() {
        try {
            const data = await apiFetchJson(`${API_BASE}/recent`);
            if (Array.isArray(data.items) && data.items.length > 0) {
                setRecentCities(data.items);
            }
        } catch {
            // keep local recent list
        }
        renderRecentCities(state.location.label || state.location.query || "");
    }

    // Place search suggestions
    function hideSuggestions() {
        state.suggestions = [];
        state.activeSuggestion = -1;
        el.searchSuggestions.hidden = true;
        el.searchSuggestions.innerHTML = "";
        el.searchInput.setAttribute("aria-expanded", "false");
        el.searchInput.removeAttribute("aria-activedescendant");
    }

    function renderSuggestions(places) {
        el.searchSuggestions.innerHTML = "";
        state.suggestions = places;
        state.activeSuggestion = -1;
        el.searchInput.removeAttribute("aria-activedescendant");

        if (places.length === 0) {
            el.searchSuggestions.hidden = true;
            el.searchInput.setAttribute("aria-expanded", "false");
            return;
        }

        places.forEach((place, index) => {
            const item = document.createElement("li");
            item.className = "search__suggestion";
            item.id = `search-suggestion-${index}`;
            item.setAttribute("role", "option");
            item.setAttribute("aria-selected", "false");

            const name = document.createElement("span");
            name.className = "search__suggestion-name";
            name.textContent = place.name;

            const meta = document.createElement("span");
            meta.className = "search__suggestion-meta";
            meta.textContent =
                describePlace(place) || `${place.lat.toFixed(2)}, ${place.lon.toFixed(2)}`;

            item.append(name, meta);
            item.addEventListener("mousedown", (event) => event.preventDefault());
            item.addEventListener("click", () => selectSuggestion(index));
            el.searchSuggestions.appendChild(item);
        });

        el.searchSuggestions.hidden = false;
        el.searchInput.setAttribute("aria-expanded", "true");
    }

    function setActiveSuggestion(nextIndex) {
        const count = state.suggestions.length;
        if (count === 0) return;

        state.activeSuggestion = ((nextIndex % count) + count) % count;
        const items = el.searchSuggestions.querySelectorAll(".search__suggestion");
        items.forEach((item, index) => {
            const isActive = index === state.activeSuggestion;
            item.classList.toggle("is-active", isActive);
            item.setAttribute("aria-selected", String(isActive));
        });

        const active = items[state.activeSuggestion];
        if (active) {
            el.searchInput.setAttribute("aria-activedescendant", active.id);
            active.scrollIntoView({ block: "nearest" });
        }
    }

    function selectSuggestion(index) {
        const place = state.suggestions[index];
        if (!place) return;

        hideSuggestions();
        el.searchInput.value = "";
        el.clearSearch.hidden = true;
        el.searchInput.blur();
        fetchAndRenderWeather(buildLocationFromPlace(place));
    }

    async function loadSuggestions(query) {
        if (state.geocodeController) state.geocodeController.abort();
        const controller = new AbortController();
        state.geocodeController = controller;

        try {
            const places = await geocodePlaces(query, controller.signal);
            if (state.geocodeController !== controller) return;
            renderSuggestions(places);
        } catch (err) {
            if (err?.name !== "AbortError") hideSuggestions();
        } finally {
            if (state.geocodeController === controller) {
                state.geocodeController = null;
            }
        }
    }

    function setSearchBusy(isBusy) {
        state.searching = isBusy;
        el.searchSubmit.disabled = isBusy;
        el.searchSubmit.textContent = isBusy ? "Searching…" : "Search";
    }

    async function runSearch(rawQuery) {
        const query = rawQuery.trim();
        if (!query) {
            showStatus("Please enter a city or place to search.", "info");
            el.searchInput.focus();
            return;
        }

        if (state.geocodeTimer) {
            clearTimeout(state.geocodeTimer);
            state.geocodeTimer = null;
        }
        if (state.geocodeController) {
            state.geocodeController.abort();
            state.geocodeController = null;
        }
        hideSuggestions();

        el.searchInput.value = "";
        el.clearSearch.hidden = true;
        el.searchInput.blur();

        const coordinates = parseCoordinateQuery(query);
        if (coordinates) {
            fetchAndRenderWeather({ type: "coords", ...coordinates, label: query });
            return;
        }

        const zipLocation = parseZipQuery(query);
        if (zipLocation) {
            fetchAndRenderWeather({ type: "zip", ...zipLocation, label: query.toUpperCase() });
            return;
        }

        setSearchBusy(true);
        try {
            const places = await geocodePlaces(query);
            if (places.length > 0) {
                fetchAndRenderWeather(buildLocationFromPlace(places[0]));
                return;
            }
        } catch {
            // Fall through to plain lookup below.
        } finally {
            setSearchBusy(false);
        }

        fetchAndRenderWeather({ type: "city", query });
    }

    function readGeolocation() {
        return new Promise((resolve) => {
            if (!navigator.geolocation) {
                resolve({ error: { code: 0 } });
                return;
            }

            navigator.geolocation.getCurrentPosition(
                (pos) =>
                    resolve({
                        location: {
                            type: "coords",
                            lat: Number(pos.coords.latitude.toFixed(4)),
                            lon: Number(pos.coords.longitude.toFixed(4)),
                            label: "My location",
                            source: "device",
                        },
                    }),
                (error) => resolve({ error }),
                { timeout: 10000, maximumAge: 300000, enableHighAccuracy: false }
            );
        });
    }

    function renderCurrentWeather(data) {
        const weather = data.weather?.[0] || {};
        const timezone = data.timezone || 0;
        const countryName = convertCountryCode(data.sys?.country);
        const locationTitle = countryName ? `${data.name}, ${countryName}` : data.name;

        document.body.dataset.theme = getWeatherTheme(weather.id, weather.icon);
        document.title = `${Math.round(data.main.temp)}° ${data.name} — Weather App`;

        el.cityName.textContent = locationTitle;
        el.localDatetime.textContent = formatLocalDateTime(data.dt, timezone, {
            weekday: "long",
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
            hour12: true,
        });

        el.weatherBadge.textContent = weather.main || "--";
        el.weatherDescription.textContent = weather.description || "";

        el.weatherIcon.textContent = getWeatherEmoji(weather.id, weather.icon);
        el.weatherIcon.setAttribute(
            "aria-label",
            weather.description || weather.main || "Weather condition"
        );

        el.temperature.textContent = `${Math.round(data.main.temp)}°`;
        el.tempMinmax.textContent = `${Math.round(data.main.temp_max)}° / ${Math.round(data.main.temp_min)}°`;
        el.heroFeelsLike.textContent = `${Math.round(data.main.feels_like)}°`;

        if (data.sys?.sunrise && data.sys?.sunset) {
            el.sunriseTime.textContent = formatLocalDateTime(data.sys.sunrise, timezone, {
                hour: "numeric",
                minute: "2-digit",
                hour12: true,
            });
            el.sunsetTime.textContent = formatLocalDateTime(data.sys.sunset, timezone, {
                hour: "numeric",
                minute: "2-digit",
                hour12: true,
            });
        } else {
            el.sunriseTime.textContent = "--";
            el.sunsetTime.textContent = "--";
        }

        const feelsLike = Math.round(data.main.feels_like);
        el.detailFeelsLike.textContent = `${feelsLike}°`;
        el.detailFeelsNote.textContent = describeFeelsLike(data.main.feels_like, data.main.temp);

        el.detailHumidity.textContent = `${data.main.humidity}%`;
        el.detailHumidityNote.textContent = describeHumidity(data.main.humidity);

        const windDir = getCompassDirection(data.wind?.deg);
        el.detailWind.textContent = formatWindSpeed(data.wind?.speed, state.units);
        const gustText =
            typeof data.wind?.gust === "number"
                ? ` • Gusts ${formatWindSpeed(data.wind.gust, state.units)}`
                : "";
        el.detailWindNote.textContent = windDir
            ? `From ${windDir} (${data.wind.deg}°)${gustText}`
            : `Wind speed${gustText}`;

        el.detailPressure.textContent = `${data.main.pressure} hPa`;
        el.detailPressureNote.textContent = describePressure(data.main.pressure);

        el.detailVisibility.textContent = formatVisibility(data.visibility, state.units);
        el.detailVisibilityNote.textContent = describeVisibility(data.visibility);

        const cloudPct = data.clouds?.all ?? 0;
        el.detailClouds.textContent = `${cloudPct}%`;
        el.detailCloudsNote.textContent = describeClouds(cloudPct);
    }

    function renderHourlyForecast(forecastData, timezoneOffsetSeconds) {
        el.hourlyList.innerHTML = "";
        const items = forecastData?.list?.slice(0, 8) || [];

        if (items.length === 0) {
            const msg = document.createElement("p");
            msg.className = "empty-note";
            msg.textContent = "Hourly forecast unavailable right now.";
            el.hourlyList.appendChild(msg);
            return;
        }

        for (const item of items) {
            const card = document.createElement("div");
            card.className = "hourly__item";

            const timeEl = document.createElement("span");
            timeEl.className = "hourly__time";
            timeEl.textContent = formatLocalDateTime(item.dt, timezoneOffsetSeconds, {
                hour: "numeric",
                hour12: true,
            });

            const iconEl = document.createElement("span");
            iconEl.className = "hourly__icon";
            iconEl.setAttribute("role", "img");
            iconEl.setAttribute("aria-label", item.weather?.[0]?.description || "Weather");
            iconEl.textContent = getWeatherEmoji(item.weather?.[0]?.id, item.weather?.[0]?.icon);

            const tempEl = document.createElement("span");
            tempEl.className = "hourly__temp";
            tempEl.textContent = `${Math.round(item.main.temp)}°`;

            const popEl = document.createElement("span");
            popEl.className = "hourly__pop";
            const popPct = Math.round((item.pop || 0) * 100);
            popEl.textContent = popPct >= 10 ? `${popPct}% rain` : "";

            card.append(timeEl, iconEl, tempEl, popEl);
            el.hourlyList.appendChild(card);
        }
    }

    function renderDailyForecast(forecastData, timezoneOffsetSeconds, currentDt) {
        el.dailyList.innerHTML = "";
        const days = aggregateDailyForecast(forecastData?.list, timezoneOffsetSeconds, currentDt);

        if (days.length === 0) {
            const msg = document.createElement("p");
            msg.className = "empty-note";
            msg.textContent = "5-day forecast unavailable right now.";
            el.dailyList.appendChild(msg);
            return;
        }

        const overallMin = Math.min(...days.map((d) => d.minTemp));
        const overallMax = Math.max(...days.map((d) => d.maxTemp));
        const span = overallMax - overallMin;

        for (const day of days) {
            const row = document.createElement("div");
            row.className = "daily__row";

            const dayEl = document.createElement("span");
            dayEl.className = "daily__day";
            dayEl.textContent = day.label;

            const iconEl = document.createElement("span");
            iconEl.className = "daily__icon";
            iconEl.setAttribute("role", "img");
            iconEl.setAttribute("aria-label", day.description || day.condition || "Weather");
            iconEl.textContent = getWeatherEmoji(day.weatherId, day.icon);

            const rangeWrap = document.createElement("div");
            rangeWrap.className = "daily__range";

            const minEl = document.createElement("span");
            minEl.className = "daily__min";
            minEl.textContent = `${Math.round(day.minTemp)}°`;

            const track = document.createElement("div");
            track.className = "daily__bar-track";
            const fill = document.createElement("div");
            fill.className = "daily__bar-fill";

            const leftPct = span > 0 ? ((day.minTemp - overallMin) / span) * 100 : 0;
            const widthPct = span > 0 ? Math.max(((day.maxTemp - day.minTemp) / span) * 100, 10) : 100;
            fill.style.left = `${leftPct}%`;
            fill.style.width = `${Math.min(widthPct, 100 - leftPct)}%`;
            track.appendChild(fill);

            const maxEl = document.createElement("span");
            maxEl.className = "daily__max";
            maxEl.textContent = `${Math.round(day.maxTemp)}°`;

            rangeWrap.append(minEl, track, maxEl);

            const condEl = document.createElement("span");
            condEl.className = "daily__cond";
            condEl.textContent = day.condition;

            row.append(dayEl, iconEl, rangeWrap, condEl);
            el.dailyList.appendChild(row);
        }
    }

    async function fetchAndRenderWeather(targetLocation) {
        if (state.activeController) {
            state.activeController.abort();
        }
        const controller = new AbortController();
        state.activeController = controller;

        hideStatus();
        setLoading(true);

        try {
            let weatherData = null;
            let forecastData = null;
            let resolved = { ...targetLocation };
            let warning = "";

            if (hasBackend()) {
                try {
                    const url = buildWeatherApiUrl(targetLocation, state.units);
                    const data = await apiFetchJson(url, { signal: controller.signal });
                    weatherData = data.current;
                    forecastData = data.forecast;
                    if (isValidLocation(data.resolvedLocation)) {
                        resolved = { ...data.resolvedLocation, source: targetLocation.source };
                    }
                    if (data.stale && data.warning) warning = `${data.warning} Showing the last saved data.`;
                    else if (data.warning) warning = data.warning;
                } catch (backendErr) {
                    if (backendErr?.name === "AbortError") throw backendErr;
                    // Fallback: fetch directly from OpenWeather so the app still works
                    const params = new URLSearchParams({ appid: API_KEY, units: state.units });
                    if (targetLocation.type === "coords") {
                        params.set("lat", String(targetLocation.lat));
                        params.set("lon", String(targetLocation.lon));
                    } else if (targetLocation.type === "zip") {
                        params.set("zip", `${targetLocation.zip},${targetLocation.country || "us"}`);
                    } else {
                        params.set("q", targetLocation.query);
                    }
                    const [w, f] = await Promise.all([
                        fetchJsonDirect(`${OWM_BASE_URL}/weather?${params.toString()}`),
                        fetchJsonDirect(`${OWM_BASE_URL}/forecast?${params.toString()}`),
                    ]);
                    weatherData = w;
                    forecastData = f;
                    resolved = {
                        type: "coords",
                        lat: w.coord?.lat ?? targetLocation.lat,
                        lon: w.coord?.lon ?? targetLocation.lon,
                        label: w.sys?.country ? `${w.name}, ${w.sys.country}` : (w.name || targetLocation.label),
                        query: w.sys?.country ? `${w.name},${w.sys.country}` : (w.name || targetLocation.query || ""),
                        source: targetLocation.source,
                    };
                }
            } else {
                const params = new URLSearchParams({ appid: API_KEY, units: state.units });
                if (targetLocation.type === "coords") {
                    params.set("lat", String(targetLocation.lat));
                    params.set("lon", String(targetLocation.lon));
                } else if (targetLocation.type === "zip") {
                    params.set("zip", `${targetLocation.zip},${targetLocation.country || "us"}`);
                } else {
                    params.set("q", targetLocation.query);
                }
                const [w, f] = await Promise.all([
                    fetchJsonDirect(`${OWM_BASE_URL}/weather?${params.toString()}`),
                    fetchJsonDirect(`${OWM_BASE_URL}/forecast?${params.toString()}`),
                ]);
                weatherData = w;
                forecastData = f;
                resolved = {
                    type: "coords",
                    lat: w.coord?.lat ?? targetLocation.lat,
                    lon: w.coord?.lon ?? targetLocation.lon,
                    label: w.sys?.country ? `${w.name}, ${w.sys.country}` : (w.name || targetLocation.label),
                    query: w.sys?.country ? `${w.name},${w.sys.country}` : (w.name || targetLocation.query || ""),
                    source: targetLocation.source,
                };
            }

            if (!weatherData || !weatherData.main || !weatherData.weather) {
                throw new Error("Weather data was incomplete. Please try again.");
            }

            // Commit location only after successful fetch
            state.location = resolved;
            state.hasLoadedOnce = true;
            writeStorage(STORAGE_KEYS.location, state.location);
            savePreferencesToServer({ lastLocation: state.location, units: state.units });

            const cityLabel = weatherData.sys?.country
                ? `${weatherData.name}, ${weatherData.sys.country}`
                : weatherData.name;
            const cityQuery = weatherData.sys?.country
                ? `${weatherData.name},${weatherData.sys.country}`
                : weatherData.name;
            addRecentCity({
                label: cityLabel,
                query: cityQuery,
                ...(typeof resolved.lat === "number" && typeof resolved.lon === "number"
                    ? { lat: resolved.lat, lon: resolved.lon }
                    : {}),
            });
            renderSavedLocations();
            // Refresh recent list from server (server also records it in DB)
            loadRecentFromServer().catch(() => {});

            renderCurrentWeather(weatherData);
            const timezoneOffset = forecastData?.city?.timezone ?? weatherData.timezone ?? 0;
            renderHourlyForecast(forecastData, timezoneOffset);
            renderDailyForecast(forecastData, timezoneOffset, weatherData.dt);

            if (warning) {
                showStatus(warning, "info");
            }
        } catch (err) {
            if (err?.name === "AbortError") return;
            showStatus(err.message || "Something went wrong loading weather data.", "error");
            if (!state.hasLoadedOnce) {
                el.cityName.textContent = "Unable to load weather";
            }
        } finally {
            if (state.activeController === controller) {
                state.activeController = null;
                setLoading(false);
            }
        }
    }

    // Event bindings
    el.searchForm.addEventListener("submit", (event) => {
        event.preventDefault();
        if (state.searching) return;

        if (state.activeSuggestion >= 0 && state.suggestions[state.activeSuggestion]) {
            selectSuggestion(state.activeSuggestion);
            return;
        }

        runSearch(el.searchInput.value);
    });

    el.searchInput.addEventListener("input", () => {
        const value = el.searchInput.value.trim();
        el.clearSearch.hidden = el.searchInput.value.length === 0;

        if (state.geocodeTimer) {
            clearTimeout(state.geocodeTimer);
            state.geocodeTimer = null;
        }
        if (state.geocodeController) {
            state.geocodeController.abort();
            state.geocodeController = null;
        }

        if (value.length < 2 || parseZipQuery(value) || parseCoordinateQuery(value)) {
            hideSuggestions();
            return;
        }

        state.geocodeTimer = setTimeout(() => loadSuggestions(value), 280);
    });

    el.searchInput.addEventListener("keydown", (event) => {
        if (el.searchSuggestions.hidden || state.suggestions.length === 0) return;

        if (event.key === "ArrowDown") {
            event.preventDefault();
            setActiveSuggestion(state.activeSuggestion + 1);
        } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActiveSuggestion(state.activeSuggestion - 1);
        } else if (event.key === "Escape") {
            hideSuggestions();
        }
    });

    el.searchInput.addEventListener("blur", () => {
        window.setTimeout(hideSuggestions, 140);
    });

    el.clearSearch.addEventListener("click", () => {
        el.searchInput.value = "";
        el.clearSearch.hidden = true;
        hideSuggestions();
        el.searchInput.focus();
    });

    function switchUnit(nextUnit) {
        if (state.units === nextUnit) return;
        state.units = nextUnit;
        writeStorage(STORAGE_KEYS.units, nextUnit);
        updateUnitButtons();
        savePreferencesToServer({ units: nextUnit, lastLocation: state.location });
        fetchAndRenderWeather(state.location);
    }

    el.unitMetric.addEventListener("click", () => switchUnit("metric"));
    el.unitImperial.addEventListener("click", () => switchUnit("imperial"));

    el.geoBtn.addEventListener("click", async () => {
        el.geoBtn.disabled = true;
        showStatus("Detecting your location...", "info");

        const { location, error } = await readGeolocation();
        el.geoBtn.disabled = false;

        if (!location) {
            showStatus(
                GEO_ERROR_MESSAGES[error?.code] || "Unable to access your location.",
                "error"
            );
            return;
        }

        fetchAndRenderWeather(location);
    });

    if (el.saveLocationBtn) {
        el.saveLocationBtn.addEventListener("click", saveCurrentLocation);
    }

    el.statusClose.addEventListener("click", hideStatus);

    // Initialize
    async function init() {
        await loadPreferencesFromServer();
        updateUnitButtons();
        renderRecentCities(state.location.label || state.location.query || "");
        renderSavedLocations();

        // Load DB-backed data in parallel (non-blocking for weather render)
        loadRecentFromServer().catch(() => {});
        loadSavedFromServer().catch(() => {});

        // First visit: ask the browser for the visitor's location and use it.
        if (!state.hasStoredLocation) {
            showStatus("Requesting your location...", "info");
            setLoading(true);
            const { location } = await readGeolocation();
            fetchAndRenderWeather(location || DEFAULT_LOCATION);
            return;
        }

        fetchAndRenderWeather(state.location);

        // If the last chosen spot was the device location, keep it up to date.
        if (state.location.source === "device") {
            const { location } = await readGeolocation();
            if (location) fetchAndRenderWeather(location);
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
