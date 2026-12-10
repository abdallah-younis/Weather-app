(() => {
    const API_KEY = "64f60853740a1ee3ba20d0fb595c97d5";
    const BASE_URL = "https://api.openweathermap.org/data/2.5";
    const STORAGE_KEYS = {
        units: "weather_app_units",
        location: "weather_app_location",
        recent: "weather_app_recent",
    };
    const MAX_RECENT = 5;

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

    function buildQueryUrl(endpoint, location, units) {
        const params = new URLSearchParams({
            appid: API_KEY,
            units,
        });

        if (location.type === "coords") {
            params.set("lat", String(location.lat));
            params.set("lon", String(location.lon));
        } else {
            params.set("q", location.query);
        }

        return `${BASE_URL}/${endpoint}?${params.toString()}`;
    }

    function getErrorMessage(status, apiMessage) {
        if (status === 404) return "City not found. Please check the spelling and try again.";
        if (status === 401) return "Weather service authentication failed.";
        if (status === 429) return "Too many requests right now. Please wait a moment and try again.";
        if (apiMessage) return apiMessage.charAt(0).toUpperCase() + apiMessage.slice(1);
        return "Unable to load weather data. Please try again.";
    }

    // Application state
    const savedUnits = readStorage(STORAGE_KEYS.units, "metric");
    const savedLocation = readStorage(STORAGE_KEYS.location, { type: "city", query: "London" });
    const savedRecent = readStorage(STORAGE_KEYS.recent, []);

    const state = {
        units: savedUnits === "imperial" ? "imperial" : "metric",
        location:
            savedLocation && (savedLocation.type === "coords" || savedLocation.query)
                ? savedLocation
                : { type: "city", query: "London" },
        recentCities: Array.isArray(savedRecent) ? savedRecent : [],
        activeController: null,
        hasLoadedOnce: false,
    };

    // DOM references
    const el = {
        searchForm: document.getElementById("search-form"),
        searchInput: document.getElementById("search-input"),
        clearSearch: document.getElementById("clear-search"),
        geoBtn: document.getElementById("geo-btn"),
        unitMetric: document.getElementById("unit-metric"),
        unitImperial: document.getElementById("unit-imperial"),
        recentBar: document.getElementById("recent-cities"),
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

    function addRecentCity(cityDisplayName, queryName) {
        const cleanQuery = (queryName || cityDisplayName).trim();
        if (!cleanQuery) return;

        const filtered = state.recentCities.filter(
            (item) =>
                item.label.toLowerCase() !== cityDisplayName.toLowerCase() &&
                item.query.toLowerCase() !== cleanQuery.toLowerCase()
        );
        state.recentCities = [{ label: cityDisplayName, query: cleanQuery }, ...filtered].slice(
            0,
            MAX_RECENT
        );
        writeStorage(STORAGE_KEYS.recent, state.recentCities);
        renderRecentCities(cityDisplayName);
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
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "recent-chip";
            if (
                activeLabel &&
                (item.label.toLowerCase() === activeLabel.toLowerCase() ||
                    item.query.toLowerCase() === activeLabel.toLowerCase())
            ) {
                btn.classList.add("is-current");
            }
            btn.textContent = item.label;
            btn.addEventListener("click", () => {
                fetchAndRenderWeather({ type: "city", query: item.query });
            });
            el.recentBar.appendChild(btn);
        }

        el.recentBar.hidden = false;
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

        // Detail cards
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
            iconEl.textContent = getWeatherEmoji(
                item.weather?.[0]?.id,
                item.weather?.[0]?.icon
            );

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
            const weatherUrl = buildQueryUrl("weather", targetLocation, state.units);
            const forecastUrl = buildQueryUrl("forecast", targetLocation, state.units);

            const [weatherResult, forecastResult] = await Promise.allSettled([
                fetch(weatherUrl, { signal: controller.signal }),
                fetch(forecastUrl, { signal: controller.signal }),
            ]);

            if (weatherResult.status === "rejected") {
                if (weatherResult.reason?.name === "AbortError") return;
                throw new Error("Network error. Please check your connection and try again.");
            }

            const weatherRes = weatherResult.value;
            const weatherData = await weatherRes.json().catch(() => ({}));

            if (!weatherRes.ok) {
                throw new Error(getErrorMessage(weatherRes.status, weatherData.message));
            }

            let forecastData = null;
            if (forecastResult.status === "fulfilled" && forecastResult.value.ok) {
                forecastData = await forecastResult.value.json().catch(() => null);
            }

            // Commit location only after successful fetch
            state.location = targetLocation;
            state.hasLoadedOnce = true;
            writeStorage(STORAGE_KEYS.location, state.location);

            const cityLabel = weatherData.sys?.country
                ? `${weatherData.name}, ${weatherData.sys.country}`
                : weatherData.name;
            const cityQuery = weatherData.sys?.country
                ? `${weatherData.name},${weatherData.sys.country}`
                : weatherData.name;
            addRecentCity(cityLabel, cityQuery);

            renderCurrentWeather(weatherData);
            const timezoneOffset = forecastData?.city?.timezone ?? weatherData.timezone ?? 0;
            renderHourlyForecast(forecastData, timezoneOffset);
            renderDailyForecast(forecastData, timezoneOffset, weatherData.dt);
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
    el.searchForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const query = el.searchInput.value.trim();
        if (!query) {
            showStatus("Please enter a city name to search.", "info");
            el.searchInput.focus();
            return;
        }
        fetchAndRenderWeather({ type: "city", query });
        el.searchInput.value = "";
        el.clearSearch.hidden = true;
        el.searchInput.blur();
    });

    el.searchInput.addEventListener("input", () => {
        el.clearSearch.hidden = el.searchInput.value.length === 0;
    });

    el.clearSearch.addEventListener("click", () => {
        el.searchInput.value = "";
        el.clearSearch.hidden = true;
        el.searchInput.focus();
    });

    function switchUnit(nextUnit) {
        if (state.units === nextUnit) return;
        state.units = nextUnit;
        writeStorage(STORAGE_KEYS.units, nextUnit);
        updateUnitButtons();
        fetchAndRenderWeather(state.location);
    }

    el.unitMetric.addEventListener("click", () => switchUnit("metric"));
    el.unitImperial.addEventListener("click", () => switchUnit("imperial"));

    el.geoBtn.addEventListener("click", () => {
        if (!navigator.geolocation) {
            showStatus("Geolocation is not supported by your browser.", "error");
            return;
        }

        el.geoBtn.disabled = true;
        showStatus("Detecting your location...", "info");

        navigator.geolocation.getCurrentPosition(
            (pos) => {
                el.geoBtn.disabled = false;
                fetchAndRenderWeather({
                    type: "coords",
                    lat: Number(pos.coords.latitude.toFixed(4)),
                    lon: Number(pos.coords.longitude.toFixed(4)),
                });
            },
            (err) => {
                el.geoBtn.disabled = false;
                const messages = {
                    1: "Location access was denied. Search for a city instead.",
                    2: "Your location could not be determined.",
                    3: "Location request timed out. Please try again.",
                };
                showStatus(messages[err.code] || "Unable to access your location.", "error");
            },
            { timeout: 10000, maximumAge: 300000 }
        );
    });

    el.statusClose.addEventListener("click", hideStatus);

    // Initialize
    document.addEventListener("DOMContentLoaded", () => {
        updateUnitButtons();
        renderRecentCities(state.location.type === "city" ? state.location.query : "");
        fetchAndRenderWeather(state.location);
    });
})();
