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
- Metro trains: ["81-717 numbered / 81-717 номерной"](https://sketchfab.com/3d-models/81-717-numbered-81-717-c89b6fd4794e4e319e40025b7e579928) by gildermanvladimir089, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); textures compressed, a middle car repeated for Baku's five-car trains.
- Karabakh Horses square: ["The Horse"](https://sketchfab.com/3d-models/the-horse-ecfe459c6baa4377b487f89c57569d5c) by aaadragon, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); three frames of its gallop posed as static bronze figures, textures removed.
- Metro car interior: ["Baku metro wagon blender cycles"](https://sketchfab.com/3d-models/baku-metro-wagon-blender-cycles-47f31fe192d74c9fa48dc8cc7cdb9d26) by ruzgvr96, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); simplified, compressed, window panes and outer box hidden.
- Buildings from [SketchUp 3D Warehouse](https://3dwarehouse.sketchup.com/), used under its [General Model License](https://3dwarehouse.sketchup.com/tos), geolocated by their authors; ground plates (old Google Earth snapshots) removed, compressed by `scripts/import_warehouse.mjs`:
  - Baku State Circus: [model](https://3dwarehouse.sketchup.com/model/61628569261d092e9c3aa586bd5727ed) by Optimus
  - JW Marriott Absheron: [model](https://3dwarehouse.sketchup.com/model/eb011468bcc03beccdd1e08b2b03eec) by Tural C.
  - Baku Business Centre: [model](https://3dwarehouse.sketchup.com/model/d79a1d0f7fad628c3b57208c4baa6192) by Tural C.
  - ISR Plaza: [model](https://3dwarehouse.sketchup.com/model/10be70c04927ec5f678d1c31d6fc8b20) by Tural C.
  - Kapital Bank: [model](https://3dwarehouse.sketchup.com/model/e5897266b193c0a7678d1c31d6fc8b20) by Tural C.
  - 28 May metro station: [model](https://3dwarehouse.sketchup.com/model/b345e901084a729d02961446ff0cd83) by Tural C.
  - Hajibeyov Baku Music Academy: [model](https://3dwarehouse.sketchup.com/model/6dee648e05bcb68d2a3a2d6c0c07d411) by Teymur H.
  - State Property Committee: [model](https://3dwarehouse.sketchup.com/model/3d257bb40f9c684c28d9312cf8e19ede) by Teymur H.
  - Turkish Martyrs' Mosque: [model](https://3dwarehouse.sketchup.com/model/b259de9846dc5af46f1a3a6335ac330b) by Alili Ramiz
- Built with [three.js](https://threejs.org), [SunCalc](https://github.com/mourner/suncalc) and [earcut](https://github.com/mapbox/earcut). Inspired by [Mini Tokyo 3D](https://github.com/nagix/mini-tokyo-3d).

Code: MIT. Data: ODbL; data derived from GlobalBuildingAtlas (building heights in `data/buildings.json`, all of `data/buildings_gba.json`) is also under CC BY-NC 4.0, so non-commercial use only.
