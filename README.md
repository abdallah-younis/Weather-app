# Weather App

A responsive weather dashboard that displays current conditions and forecasts using the OpenWeatherMap API. The interface adapts its colors and weather artwork to the reported conditions and supports both metric and imperial units.

## Features

- Search weather by city name
- Detect weather using the browser geolocation API
- View current temperature and "feels like" temperature
- View daily high and low temperatures
- Browse the next 24 hours in 3-hour intervals
- View a 5-day forecast
- Check humidity, wind, pressure, visibility, clouds, sunrise, and sunset
- Switch between Celsius/kilometers and Fahrenheit/miles
- Keep up to five recent city searches
- Remember the selected unit and last location with local storage
- Automatically change the page theme for clear, cloudy, rainy, snowy, misty, or stormy conditions
- Responsive layout for desktop, tablet, and mobile screens

## Technology Stack

- HTML5
- CSS3
- Vanilla JavaScript
- OpenWeatherMap API
- Docker with Nginx
- GitHub Actions
- Kubernetes

## Project Structure

```text
weather_app/
|-- index.html                 # Application markup
|-- style.css                  # Dashboard styles and weather themes
|-- script.js                  # API requests, UI updates, and local storage
|-- Dockerfile                 # Nginx image configuration
|-- deployment.yaml            # Kubernetes Deployment and NodePort Service
|-- .github/workflows/main.yml # Docker Hub build and push workflow
`-- README.md
```

## OpenWeatherMap Setup

The app sends requests directly from the browser to the OpenWeatherMap `weather` and `forecast` endpoints.

The API key is currently declared in `script.js`:

```javascript
const API_KEY = "your-api-key";
```

Replace the existing value with a valid OpenWeatherMap API key if it stops working. A browser-based app exposes its API key in network requests and source code, so do not use a privileged or production secret here. For a public deployment, consider moving API requests behind a server-side proxy.

## Run Locally

No package installation or build step is required.

1. Clone the repository:

   ```bash
   git clone https://github.com/abdallah-younis/Weather-app.git
   cd Weather-app
   ```

2. Start a local web server:

   ```bash
   python -m http.server 8000
   ```

3. Open `http://localhost:8000` in a browser.

The app defaults to London and restores the last selected location and temperature unit from browser local storage.

Geolocation requires a supported browser and typically requires HTTPS or a local host. If permission is denied, city search remains available.

## Run with Docker

The included Dockerfile uses the lightweight `nginx:alpine` image.

Build the image:

```bash
docker build -t weather-app .
```

Run the container:

```bash
docker run --rm -p 8080:80 weather-app
```

Open `http://localhost:8080`.

Stop the container with `Ctrl+C`.

## Deploy to Kubernetes

`deployment.yaml` creates:

- Three replicas of the weather app
- A Kubernetes `NodePort` Service
- External access through port `30080`

Apply the manifest:

```bash
kubectl apply -f deployment.yaml
```

Open the app on an exposed Kubernetes node:

```text
http://<node-ip>:30080
```

The manifest currently references:

```text
shabayek26/simple-weather-app:1.0
```

Update the container image field in `deployment.yaml` if you build and publish a different image.

## GitHub Actions

The workflow in `.github/workflows/main.yml` runs on every push to `master`. It:

1. Checks out the repository
2. Logs in to Docker Hub
3. Builds a Docker image named `<DOCKER_USERNAME>/os`
4. Pushes the image to Docker Hub

Configure these repository secrets before enabling the workflow:

| Secret | Purpose |
|---|---|
| `DOCKER_USERNAME` | Docker Hub username |
| `DOCKER_PASSWORD` | Docker Hub password or access token |

The deployment manifest is separate from the workflow and must be applied to the Kubernetes cluster explicitly.

## Browser Local Storage

The app stores the following values locally:

| Key | Stored value |
|---|---|
| `weather_app_units` | `metric` or `imperial` |
| `weather_app_location` | Last successful city or coordinate location |
| `weather_app_recent` | Up to five recent searches |

## API and Network Notes

- Current-weather data comes from `/data/2.5/weather`
- Forecast data comes from `/data/2.5/forecast`
- Requests use 3-hour forecast intervals
- The app shows a daily summary calculated from forecast entries
- Failed requests display an accessible status message
- An in-progress request is cancelled if another request starts
