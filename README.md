# Tent Designer App

This repo now includes a small runnable app wrapper around the legacy Cesium tent viewer.

## What changed

- `public/index.html` is the host app shell
- `public/legacy/tent-designer/` contains the isolated viewer
- `server.js` serves the app and provides lightweight API endpoints
- `/api/tent-designer/geocode` proxies Google geocoding so the geocode key is not hard-coded in the client
- `/api/tent-designs` saves simple design snapshots to `data/designs/`

## Run

1. Copy `.env.example` values into your shell environment.
2. Start the server:

```bash
npm start
```

3. Open [http://localhost:3000](http://localhost:3000)

## Required environment variables

- `GOOGLE_MAPS_API_KEY`
- `CESIUM_ION_TOKEN`

## Notes

- The Google 3D Tiles key still reaches the browser because the tiles are loaded directly by Cesium from Google. Restrict that key by domain in production.
- The original source file remains at `cesium_100x510_tent_en.html` for reference.
