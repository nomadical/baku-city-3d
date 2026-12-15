# Baku City 3D

A 3D model of Baku on the real clock and the real weather: sun, sky, rain, lit windows at night, the Flame Towers' LED show, and buses, metro and suburban trains moving on their real routes.

**Live demo:** https://nomadical.github.io/baku-city-3d/

![The Seaside Boulevard, House of Government and Port Baku towers](docs/skyline.png)

## What's in it

- **City:** about 19,700 OSM buildings plus 177,000 low-rise ones from [GlobalBuildingAtlas](https://github.com/zhu-xlab/GlobalBuildingAtlas), roads, parks, the coastline and real terrain (SRTM). About 275,000 trees placed from a 1 m canopy height map.
- **Landmarks:** Flame Towers, Heydar Aliyev Center, Crescent Hotel, Maiden Tower, the Old City wall (its surviving north and west runs) with the Double Gates, the funicular, stadiums, about 120 monuments and more, hand-modelled from photos and aerial imagery. The shapes are approximations.
- **Transit:** about 160 bus routes, all metro lines and the Absheron suburban trains on OSM geometry. Positions are simulated from timetables, not a live feed. Click a vehicle to follow it.
- **Time and weather:** live, or a day in 60 seconds (`T`). Weather from [Open-Meteo](https://open-meteo.com), refreshed every 15 minutes.
- **Cameras:** free orbit (`1`), drone (`2`), ride the metro (`3`), walk (`4`), fly (`5`), and a sightseeing tour of 28 landmarks. `L` shows all controls.

## Run it

Static files, no build step:

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

three.js, SunCalc and earcut load from CDNs.

## Rebuilding the data

`scripts/fetch_osm.sh` downloads the OSM extracts into `raw/` and rebuilds `data/`. Terrain, trees and GBA buildings have their own scripts in `scripts/`; the steps are at the top of each file. Buses use `data/bus_routes.json` if present (not shipped), else `data/bus_routes_osm.json` built from OSM.

## Credits

- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0.
- Building heights and extra footprints: GlobalBuildingAtlas, Zhu et al. (2025), Earth System Science Data 17, 6647–6668, [doi:10.5194/essd-17-6647-2025](https://doi.org/10.5194/essd-17-6647-2025). Heights [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/); footprints from Microsoft Global ML Building Footprints and OSM, ODbL 1.0.
- Trees: Meta and World Resources Institute (2024), [High Resolution Canopy Height Maps](https://registry.opendata.aws/dataforgood-fb-forests/), CC BY 4.0; Tolan et al. (2024), [doi:10.1016/j.rse.2023.113888](https://doi.org/10.1016/j.rse.2023.113888).
- Weather by [Open-Meteo.com](https://open-meteo.com), CC BY 4.0.
- Terrain: SRTM (NASA / USGS, public domain) via [Terrain Tiles on AWS Open Data](https://registry.opendata.aws/terrain-tiles/).
- Maiden Tower geometry from Ramin Nəsrəddinzadə's [Maiden Tower simulator](https://github.com/nasraddinzade/maiden-tower-simulator): code Apache-2.0, data CC BY 4.0.
- Old railway station on 28 May square: ["Baku-Sabunchi-Surakhani Railway Station"](https://sketchfab.com/3d-models/baku-sabunchi-surakhani-railway-station-669ed1acd9554f07a4ceb5aa41c46523) by Karpulya, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); materials converted, compressed.
- Metro car interior: ["Baku metro wagon blender cycles"](https://sketchfab.com/3d-models/baku-metro-wagon-blender-cycles-47f31fe192d74c9fa48dc8cc7cdb9d26) by ruzgvr96, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); simplified, compressed, window panes and outer box hidden.
- Built with [three.js](https://threejs.org), [SunCalc](https://github.com/mourner/suncalc) and [earcut](https://github.com/mapbox/earcut). Inspired by [Mini Tokyo 3D](https://github.com/nagix/mini-tokyo-3d).

Code: MIT. Data: ODbL; data derived from GlobalBuildingAtlas (building heights in `data/buildings.json`, all of `data/buildings_gba.json`) is also under CC BY-NC 4.0, so non-commercial use only.
