# Baku City 3D

A 3D model of Baku that runs on the real clock and the real weather: sun position, sky, clouds and rain, lit windows at night, street lights, the Flame Towers burning on their LED facades, and buses, metro and suburban trains moving on their real routes.

**Live demo:** https://nomadical.github.io/baku-city-3d/

![Baku at dusk](docs/dusk.png)

## What's in it

- **City:** about 19,700 buildings, the road network, parks and trees, the Caspian coastline and Baku Bay, all from OpenStreetMap, plus about 177,000 low-rise buildings OSM lacks (mostly private houses) from [GlobalBuildingAtlas](https://github.com/zhu-xlab/GlobalBuildingAtlas).
- **Trees:** about 275,000 trees where the canopy really is: crowns found in Meta and WRI's 1 m canopy height map (imagery about 2018–2020), sized by the canopy each covers and the height map, plus OSM's mapped trees. Tree rows along the avenues stand only where the map has canopy. No public per-tree inventory of Baku exists (agac.az has one, but with no open access).
- **Terrain:** the city rises from the bay to the upland on real topography (SRTM, smoothed to about 60 m; the Flame Towers stand about 75 m above the Caspian). Streets, parks and water drape over it; buildings stand level on the lowest point of their footprint; on a slope they are lifted until the roof clears the highest ground under them by a storey, on a plinth down to the lowest. `?flat` in the URL shows the old flat city.
- **Flame Towers:** lofted from their real footprints in blue glass, standing on their terraced podium (plaza level with the upper street, stepping down a storey at a time to the avenue, with pools, skylights and planters, from aerial imagery). After dark the LED facades cycle like the real show: fire, the national flag waving across the towers, water filling them.
- **Baku Funicular:** the track from Martyrs' Lane down to Bahram Gur, through its tunnel and passing loop, with the two counterbalanced cars on the virtual clock (simulated: a departure every 10 minutes, 4 minutes a trip, during the published opening hours).
- **Port Baku Residences:** three slabs stepping up in terraces from the mall podium to 130 m each (32 floors over the 3-floor retail podium, per the developer), with a stone balcony slab and glass balustrade on every floor in front of a glazed core.
- **Landmarks:** TV Tower, the National Flag Square flagpole (flag follows the real wind), Baku Eye, Crystal Hall's LED facade, the Heydar Aliyev Center, the Crescent Hotel, the Maiden Tower (drum, buttress, window slits, roof terrace and stone from the Maiden Tower simulator), aviation lights on tall roofs. The shapes are hand-modelled from photos and aerial imagery: the Flame Towers keep their full width to half height, then curve to a point over the side facing the other two, with a dark crown band, reflective glass by day and the LED fire at night. The Heydar Aliyev Center peaks in a sharp horn at its north corner, its shell curls over the glazed arch in the south notch and rolls down to the ground on the north sides. The Crescent Hotel is a near-circular glass horseshoe with a centred arched opening, on a banded podium, measured from front-on photos. Positions and outlines are OSM; the shapes are approximations.
- **Old City and more:** the Icherisheher fortress wall with battlements and half-round bastions, traced from the Old City's OSM outline, and the plainer Shirvanshahs' Palace enclosure. Domes and minarets on the mapped mosques, the Carpet Museum as a rolled carpet, and the İçərişəhər metro's Louvre-style glass pyramid (square base fitted inside the plaza OSM maps, Louvre proportions, lit at night). Boats circle Baku Bay with white wakes; like the buses they are simulated, not tracked.
- **Surfaces:** procedural (no texture files) facades with windows, floor slabs, shopfronts and glass curtain walls on towers; rooftop AC units, stair housings and water tanks; textured ground, parks and asphalt; a sea whose chop follows the real wind.
- **Light trails:** every bus and train leaves a fading streak along its route in its line colour, glowing at night.
- **Buses:** about 160 routes from OpenStreetMap. Positions are simulated, not a live feed.
- **Metro:** all lines on real OSM track geometry. Trains are simulated from headways, dwell times and service hours (06:00–01:00 Baku time). It is not a live feed.
- **Railways:** OSM tracks and yards, with Absheron ring suburban trains (Bakı–Sumqayıt via Pirşağı and via Xırdalan). The timetable is assumed (hourly, 06:00–23:00), not data.
- **Weather:** current conditions from [Open-Meteo](https://open-meteo.com), refreshed every 15 minutes: cloud cover, rain or snow, haze from visibility, wind. Weather is always "now", also in time-lapse.
- **Time:** live, or a whole day in 60 seconds (`T`), with a scrubber for any time of day. The sun, shadows, sky and traffic follow the clock.
- **Camera:** free orbit (`1`), a looping drone flight (`2`), or riding a metro train (`3`). Click any bus or train to follow it; the URL (`#follow=bus/<route>:<direction>:<trip>`) links to that vehicle. If the trip has ended when a link is opened, the camera follows the next one on the same route and direction. `Esc` stops following.
- **Sightseeing:** 28 stops in tour order, from the TV Tower and Flame Towers through the Old City and the centre to the Heydar Aliyev Center, the Tofiq Bahramov Stadium and the Olympic Stadium. Pick a landmark from the list (or `[` `]` to step through them): the camera flies there and circles it. `#sight=<id>` links to a landmark, e.g. `#sight=flame-towers`.
- **Sightseeing detail:** stops that are plain blocks in OpenStreetMap are re-modelled from photos (`src/sightDetail.mjs`, footprints from `scripts/build_sight_detail.mjs`):
  - **Facades in each building's style:** classical (Philharmonic, History Museum, Opera, with the Opera's two domed towers), gothic (Palace of Happiness, with turrets and spires), arcaded (Nizami Museum), Stalinist (House of Government, with its stepped central tower) and modern (Mugham Center, Heydar Aliyev Palace).
  - **Old City:** the Shirvanshahs' Palace and the caravanserais in coursed limestone, and the Double Gates' two round towers.
  - **Monuments and spaces:** the Eternal Flame pavilion on Martyrs' Lane, with a flickering flame, at the end of the lane's paved walkway lined with rows of black granite headstones and red carnations (schematic rows along the axis traced from imagery); fountains on Fountains Square; statues, busts and memorials in the parks and squares (about 120 from OSM, 57 of them with their real pose, heights, stone and facing researched from Wikipedia, Commons photos and news reports: Nizami on his 9 m pedestal, Sabir and Üzeyir Hacıbəyov seated, Koroğlu on horseback, the Huseyn Javid arch, the Khojaly memorial, the Turkish Martyrs' obelisk; the figures are low-poly mannequins, `scripts/monument_specs.json`); flower beds round the pedestals and floodlights at night; Bahram Gur on his dragon in its round pool of jets, Tesla before his green glass disc; park fountains with tiered centrepieces, plus basins OSM lacks traced from aerial imagery (`scripts/fountain_extra.json`); park furniture: OSM's lamps and benches, and along the other park paths a cast-iron lamp every ~26 m (lit at night), benches facing the path and bins; on the Seaside Boulevard a seafront row of benches facing the bay with lamps between them and the water, and benches backed against the lawns; ponds in the parks; playgrounds (rubber surface, climbing frame with slide, swings, dome), outdoor gyms, hedges, and sports pitches with their surface, markings and goals, hoops or nets by sport (`scripts/build_park_detail.mjs`); the Olympic Stadium's membrane facade, which cycles colour at night, plus its roof, stands and pitch.
  - **Gənclik:** the Tofiq Bahramov Republican Stadium (single-tier bowl, scalloped white ring roof on V-columns, the main stand's own roof, the 1951 clock tower and the north entrance block, pitch on a levelled pad) and Ganjlik Mall (sandstone with slit windows lit magenta at night, glazed top floor, LED-edged louvred canopy on columns) in `src/stadiumMall.mjs`, laid out from aerial imagery and photos.
  - Shapes are approximate; few openly licensed 3D models of Baku exist, and OSM has almost no 3D tags for these buildings.
- **Walk (`4`):** first person on foot with Half-Life's movement (its run speed, acceleration, friction, gravity, jump, air strafing, ducking, view bob and roll). WASD to move, mouse to look, Space to jump, Ctrl or C to duck, Shift to walk slowly, F to take off, V for noclip. You collide with buildings and the Old City wall and enter the Old City through its gates; `Esc` releases the mouse, `1` goes back to the map. Where the browser won't capture the mouse, drag to look.
- **Fly (`5`, or `F` while walking):** free flight with inertia and banking, faster the higher you are. WASD and the mouse to steer, Space/E to climb, Ctrl/Q to descend, Shift to boost, the wheel sets the cruise speed, `F` lands. Buildings still stop you.
- **Map controls** (bottom right, web-map style): compass that turns with the view (click for north up, `N`), zoom (`+` `−`), rotate (`Q` `E`), 3D or straight down (`G`), reset view (`H`), fullscreen (`F`), and a scale bar.
- **Legend (`L`):** every control per camera mode, the current mode marked, plus what the map shows: metro and suburban lines with their colours, buses, trails, station labels, aviation lights, boats, weather.
- **Vehicles at street level:** buses and metro trains are drawn oversized so they read from altitude, and shrink to real size (buses) or fade out (underground metro) as the camera gets close.

![Flame Towers at night](docs/flame-towers.png)

## Run it

Static files, no build step. Serve the folder and open it:

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

three.js, SunCalc and earcut load from CDNs.

## Buses

The bus simulation is in `src/busSim.mjs`. The page loads `data/bus_routes.json` if it exists (not shipped; bring your own) and otherwise `data/bus_routes_osm.json`, built from OpenStreetMap route relations by `scripts/build_bus_osm.mjs`. Both use this shape:

```json
{ "routes": [ {
  "number": "1",
  "durationMin": 43,
  "directions": [ { "direction": 1, "destination": "...", "geometry": [[49.94, 40.41], [49.93, 40.42]] } ],
  "stops": [ { "direction": 1, "lon": 49.94, "lat": 40.41 } ]
} ] }
```

Buses are interpolated along each route from a fixed timetable, thinned by a daily demand curve.

OSM coverage, compared on 2026-12-09 with the official route list (208 routes): 144 routes match by number, with a median geometry agreement of 99%; inside the rendered city OSM covers about 96% of the streets buses use. Most missing routes are suburban 100/500-series lines. Sumqayıt routes reuse Baku numbers and are filtered out.

## Rebuilding the data

```sh
scripts/fetch_osm.sh   # downloads OSM extracts into raw/ and rebuilds data/
```

Terrain: `node scripts/build_terrain.mjs` fetches the SRTM-derived [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (zoom 13) into `raw/terrain/`, strips building-sized bumps, smooths, pulls the land down to sea level at the OSM coastline, and writes `data/terrain.png` (heights in cm, 30 m grid) and `data/terrain.json`. It reads `data/water.json`, so rerun it after the coastline changes.

Trees: `node --max-old-space-size=8000 scripts/build_trees.mjs` downloads four tiles of the [Meta / WRI High Resolution Canopy Height](https://registry.opendata.aws/dataforgood-fb-forests/) map (~150 MB) into `raw/chm/` and writes `data/trees.bin`. It reads `data/buildings.json`, `data/buildings_gba.json` and `data/green.json`, so rerun it after those change.

Buses, railways and landmarks are built from the Geofabrik Azerbaijan extract with [osmium](https://osmcode.org/osmium-tool/); the commands are at the top of each `scripts/build_*.mjs` and in `fetch_osm.sh`.

OSM buildings keep their `height` or `building:levels` tags. Those without either take their height from GlobalBuildingAtlas (TUM), which estimates heights from satellite imagery (reported RMSE about 6 m in Asia; against OSM-tagged heights here it runs about 2 m high on small buildings and about 13 m low on towers). The few left over get a height estimated from footprint size, a heuristic, not data. The extra footprints in `data/buildings_gba.json` are GBA polygons (Microsoft building footprints) that overlap no OSM building, with GBA heights; those under 1 m are dropped. To rebuild them, download the GBA tile and clip it as described at the top of `scripts/clip_gba.mjs`, then run `scripts/build_detail.mjs`; without `raw/gba_baku.json` it builds OSM only.

## Credits

- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0.
- Building heights and the extra footprints: GlobalBuildingAtlas, Zhu, X. X., Chen, S., Zhang, F., Shi, Y., Wang, Y. (2025), *GlobalBuildingAtlas: an open global and complete dataset of building polygons, heights and LoD1 3D models*, Earth System Science Data 17, 6647–6668, [doi:10.5194/essd-17-6647-2025](https://doi.org/10.5194/essd-17-6647-2025). Heights [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/); footprints from Microsoft Global ML Building Footprints and OSM, ODbL 1.0.
- Trees: Meta and World Resources Institute (2024), High Resolution Canopy Height Maps, [AWS Open Data](https://registry.opendata.aws/dataforgood-fb-forests/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); Tolan, J. et al. (2024), *Very high resolution canopy height maps from RGB imagery using self-supervised vision transformer and convolutional decoder trained on aerial lidar*, Remote Sensing of Environment 300, 113888, [doi:10.1016/j.rse.2023.113888](https://doi.org/10.1016/j.rse.2023.113888).
- Weather data by [Open-Meteo.com](https://open-meteo.com), CC BY 4.0.
- Terrain: SRTM (NASA / USGS, public domain) via [Terrain Tiles on AWS Open Data](https://registry.opendata.aws/terrain-tiles/) (Mapzen / Linux Foundation).
- Maiden Tower geometry from Ramin Nəsrəddinzadə's [Maiden Tower simulator](https://github.com/nasraddinzade/maiden-tower-simulator) ([live](https://maiden-tower-simulator.vercel.app)): code Apache-2.0, dimensional data CC BY 4.0. Exported with its own `buildShellGeometry()` and exterior components (roof terrace with balustrade and stair housing, course bands, window surrounds, entrance arch) and its masonry material, by `scripts/maiden_tower/export.tsx`; placed at a drum centre fitted to the OSM outline.
- Built with [three.js](https://threejs.org), [SunCalc](https://github.com/mourner/suncalc) and [earcut](https://github.com/mapbox/earcut).
- Inspired by real-time city visualizations such as [Mini Tokyo 3D](https://github.com/nagix/mini-tokyo-3d).

Code: MIT. Data: ODbL; data derived from GlobalBuildingAtlas (building heights in `data/buildings.json`, all of `data/buildings_gba.json`) is also under CC BY-NC 4.0, so non-commercial use only.
