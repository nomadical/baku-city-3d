# Baku City 3D

A 3D model of Baku that runs on the real clock: sun position, sky, lit windows at night, street lights, the Flame Towers burning on their LED facades, and Baku Metro trains moving on their real tracks.

**Live demo:** https://nomadical.github.io/baku-city-3d/

![Baku at dusk](docs/dusk.png)

## What's in it

- **City:** about 19,700 buildings, the road network, parks and trees, the Caspian coastline and Baku Bay, all from OpenStreetMap.
- **Flame Towers:** lofted from their real footprints, with a procedural fire facade after dark.
- **Metro:** all lines on real OSM track geometry. Trains are simulated from headways, dwell times and service hours (06:00–01:00 Baku time). It is not a live feed.
- **Time:** live, or a whole day in 60 seconds (`T`), with a scrubber for any time of day. The sun, shadows, sky and traffic follow the clock.
- **Camera:** free orbit (`1`), a looping drone flight (`2`), or riding a metro train (`3`).

![Flame Towers at night](docs/flame-towers.png)

## Run it

Static files, no build step. Serve the folder and open it:

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

three.js, SunCalc and earcut load from CDNs.

## Buses

The bus simulation is in `src/busSim.mjs`. Bus route data is **not** included in this repo. To enable buses, put a file at `data/bus_routes.json`:

```json
{ "routes": [ {
  "number": "1",
  "durationMin": 43,
  "directions": [ { "direction": 1, "destination": "...", "geometry": [[49.94, 40.41], [49.93, 40.42]] } ],
  "stops": [ { "direction": 1, "lon": 49.94, "lat": 40.41 } ]
} ] }
```

Buses are interpolated along each route from a fixed timetable, thinned by a daily demand curve. Without the file, everything else runs and the bus counter shows "no data".

## Rebuilding the data

```sh
scripts/fetch_osm.sh   # downloads OSM extracts into raw/ and rebuilds data/
```

Untagged buildings (most of them) get a height estimated from footprint size. Those heights are a heuristic, not data.

## Credits

- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0.
- Built with [three.js](https://threejs.org), [SunCalc](https://github.com/mourner/suncalc) and [earcut](https://github.com/mapbox/earcut).
- Inspired by real-time city visualizations such as [Mini Tokyo 3D](https://github.com/nagix/mini-tokyo-3d).

Code: MIT. Data: ODbL.
