# MetaBaku

MetaBaku is a 3D model of Baku on the real clock and the real weather: sun, sky, rain, lit windows at night, the Flame Towers' LED show, and buses, metro and suburban trains moving on their real routes.

**Live demo:** https://nomadical.github.io/baku-city-3d/

![The Seaside Boulevard, House of Government and Port Baku towers](docs/skyline.png)

## What's in it

- **City:** about 20,600 OSM buildings plus 185,500 low-rise ones from [GlobalBuildingAtlas](https://github.com/zhu-xlab/GlobalBuildingAtlas), roads, parks, the coastline and real terrain (SRTM). About 71,000 trees from the national greenery register, each at its registered position, shaped by species and sized by its measured height and trunk; click one for its inventory card. The woods the register skips (the western forests, the Botanical Garden) keep about 15,500 trees from a 1 m canopy height map.
- **Landmarks:** Flame Towers, Heydar Aliyev Center, Crescent Hotel, Maiden Tower, the Old City wall (its surviving north and west runs) with the Double Gates, the funicular, stadiums, about 120 monuments and more, hand-modelled from photos and aerial imagery. The shapes are approximations.
- **Black City and the refinery:** about 350 oil tanks, the refinery's process units, columns and stack, and the larger sheds the building data lacks, traced on aerial imagery. Positions and sizes are approximate.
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
- Trees: [Greenery Inventory Portal](https://agac.az) (agac.az), Ministry of Ecology and Natural Resources of Azerbaijan and IDEA Public Union, non-commercial use. Built by `scripts/fetch_tree_inventory.mjs` and `scripts/build_tree_inventory.mjs`.
- Trees in those woods (`scripts/build_forest_trees.mjs`), and everywhere when `data/tree_inventory.json` is absent: Meta and World Resources Institute (2024), [High Resolution Canopy Height Maps](https://registry.opendata.aws/dataforgood-fb-forests/), CC BY 4.0; Tolan et al. (2024), [doi:10.1016/j.rse.2023.113888](https://doi.org/10.1016/j.rse.2023.113888).
- Weather by [Open-Meteo.com](https://open-meteo.com), CC BY 4.0.
- Terrain: SRTM (NASA / USGS, public domain) via [Terrain Tiles on AWS Open Data](https://registry.opendata.aws/terrain-tiles/).
- Maiden Tower geometry from Ramin Nəsrəddinzadə's [Maiden Tower simulator](https://github.com/nasraddinzade/maiden-tower-simulator): code Apache-2.0, data CC BY 4.0.
- Old railway station on 28 May square: ["Baku-Sabunchi-Surakhani Railway Station"](https://sketchfab.com/3d-models/baku-sabunchi-surakhani-railway-station-669ed1acd9554f07a4ceb5aa41c46523) by Karpulya, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); materials converted, compressed.
- Metro trains: ["81-717 numbered / 81-717 номерной"](https://sketchfab.com/3d-models/81-717-numbered-81-717-c89b6fd4794e4e319e40025b7e579928) by gildermanvladimir089, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); textures compressed, a middle car repeated for Baku's five-car trains.
- Karabakh Horses square: ["The Horse"](https://sketchfab.com/3d-models/the-horse-ecfe459c6baa4377b487f89c57569d5c) by aaadragon, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); three frames of its gallop posed as static bronze figures, textures removed.
- Metro car interior: ["Baku metro wagon blender cycles"](https://sketchfab.com/3d-models/baku-metro-wagon-blender-cycles-47f31fe192d74c9fa48dc8cc7cdb9d26) by ruzgvr96, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); simplified, compressed, window panes and outer box hidden.
- Eyyub Yaqubov walking the boulevard: ["Eyyub Yaqubov's head"](https://sketchfab.com/3d-models/eyyub-yaqubovs-head-0bcd15da9900446aa42b52e5712b4c8d) by Murad Nabiyev, Sketchfab Standard licence; simplified, glasses lenses removed, texture reduced, with a body grown from it (`scripts/build_eyyub.mjs`).
- Buildings from [SketchUp 3D Warehouse](https://3dwarehouse.sketchup.com/), used under its [General Model License](https://3dwarehouse.sketchup.com/tos), geolocated by their authors; ground plates (old Google Earth snapshots) removed, compressed by `scripts/import_warehouse.mjs`:
  - Baku State Circus: [model](https://3dwarehouse.sketchup.com/model/61628569261d092e9c3aa586bd5727ed) by Optimus
  - International Mugham Center: [model](https://3dwarehouse.sketchup.com/model/dd12cf86a2dc10ba6229f60fe81cd946) by Tural C.
  - Flame Towers: [model](https://3dwarehouse.sketchup.com/model/e5b5277172156f41d386679d3b6d812c) by Alili Ramiz (its glass and LED show are the project's own)
  - JW Marriott Absheron: [model](https://3dwarehouse.sketchup.com/model/eb011468bcc03beccdd1e08b2b03eec) by Tural C.
  - Baku Business Centre: [model](https://3dwarehouse.sketchup.com/model/d79a1d0f7fad628c3b57208c4baa6192) by Tural C.
  - ISR Plaza: [model](https://3dwarehouse.sketchup.com/model/10be70c04927ec5f678d1c31d6fc8b20) by Tural C.
  - Kapital Bank: [model](https://3dwarehouse.sketchup.com/model/e5897266b193c0a7678d1c31d6fc8b20) by Tural C.
  - 28 May metro station: [model](https://3dwarehouse.sketchup.com/model/b345e901084a729d02961446ff0cd83) by Tural C.
  - Hajibeyov Baku Music Academy: [model](https://3dwarehouse.sketchup.com/model/6dee648e05bcb68d2a3a2d6c0c07d411) by Teymur H.
  - State Property Committee: [model](https://3dwarehouse.sketchup.com/model/3d257bb40f9c684c28d9312cf8e19ede) by Teymur H.
  - Turkish Martyrs' Mosque: [model](https://3dwarehouse.sketchup.com/model/b259de9846dc5af46f1a3a6335ac330b) by Alili Ramiz
  - Siniqqala Mosque (Muhammad Mosque): [model](https://3dwarehouse.sketchup.com/model/2195162d7dccb58a778dcb5523c590ef) by Murad A.
  - Supreme Court: [model](https://3dwarehouse.sketchup.com/model/6e99f3cadab3c3f82a3a2d6c0c07d411) by Teymur H.
  - State Russian Drama Theatre: [model](https://3dwarehouse.sketchup.com/model/2c2c8c33375a462c2a3a2d6c0c07d411) by Teymur H.
  - Central Bank of Azerbaijan: [model](https://3dwarehouse.sketchup.com/model/22c8812f37b5689354bb66a999543af2) by Alili Ramiz
  - Chirag Plaza: [model](https://3dwarehouse.sketchup.com/model/46e7dd92804c082a2a3a2d6c0c07d411) by Teymur H.
  - Baku City Police Department: [model](https://3dwarehouse.sketchup.com/model/b27e1a4df26a0b6728d9312cf8e19ede) by Teymur H.
  - Azerbaijan Railways headquarters: [model](https://3dwarehouse.sketchup.com/model/6d3bdec6085a02d72a3a2d6c0c07d411) by Teymur H.
  - Baku City Executive Power: [model](https://3dwarehouse.sketchup.com/model/2f17cf65347c740c2a3a2d6c0c07d411) by Teymur H.
  - Altes Plaza: [model](https://3dwarehouse.sketchup.com/model/90e58a8b45003f1dce9383f68b37e018) by Tural C.
  - Park Bulvar (English: Park Boulevard): [model](https://3dwarehouse.sketchup.com/model/2838f1b8-5975-47bc-8569-c72e2c46ed61) by Teymur H.
  - Museum Center: [model](https://3dwarehouse.sketchup.com/model/419dc42cd9c2a1d128d9312cf8e19ede) by Teymur H.
  - RESPUBLIKA Hotel: [model](https://3dwarehouse.sketchup.com/model/44cb4fdc6ae41ef42a3a2d6c0c07d411) by Teymur H.
  - 225 school: [model](https://3dwarehouse.sketchup.com/model/f39c75c0a49eda76b5b21fc4e69ab2b4) by Huseyn
  - B.Nuriyev 16a: [model](https://3dwarehouse.sketchup.com/model/915278828ade16cc23df0e0c2781f4d6) by Nanit
  - Neftqaztikinti tresti: [model](https://3dwarehouse.sketchup.com/model/4494a651-434e-4635-a906-f597b93fc244) by Qorkhmaz Jav
  - School #6, Baku: [model](https://3dwarehouse.sketchup.com/model/6485e67ac39d87dff93fac323458d3d5) by Murad A.
  - House 2: [model](https://3dwarehouse.sketchup.com/model/a0d99ec9f63b0fdcf4f80fe701a4967c) by Alili Ramiz
  - DEDRX: [model](https://3dwarehouse.sketchup.com/model/accec840b35dd7e3c8bfb224ac35a952) by Rustam Kazim
  - Residential complex: [model](https://3dwarehouse.sketchup.com/model/17f17a81ccc532ee28d9312cf8e19ede) by Teymur H.
  - INFORMATION TECHNOLOGIES AND DATA MANAGE: [model](https://3dwarehouse.sketchup.com/model/86f7b80f-8c16-4fab-8854-d2c3a01c3618) by Teymur H.
  - Elmalr29: [model](https://3dwarehouse.sketchup.com/model/f05d383e53044c3a3356da06127cf844) by mlgroup.az
  - 267 Nömrəli orta məktəb: [model](https://3dwarehouse.sketchup.com/model/2b28282170672b30a4542e706891a889) by Sabuhi
  - 15 mərtəbə: [model](https://3dwarehouse.sketchup.com/model/ade58d9e4248767ef34ddbca80cde56b) by Optimus
  - AzeriQaz (SOCAR): [model](https://3dwarehouse.sketchup.com/model/1b8f6be1112241882a3a2d6c0c07d411) by Teymur H.
  - Central Election Commission: [model](https://3dwarehouse.sketchup.com/model/153fa54995c30be92a3a2d6c0c07d411) by Teymur H.
  - Residential block: [model](https://3dwarehouse.sketchup.com/model/c4847cd5f07cbe7728d9312cf8e19ede) by Teymur H.
  - "Icheri Sheher" Subway Station: [model](https://3dwarehouse.sketchup.com/model/1b75e35bcdfbff282a3a2d6c0c07d411) by Teymur H.
  - Elmlar2: [model](https://3dwarehouse.sketchup.com/model/77a3a87d8da2f716306fccccdbefb2aa) by mlgroup.az
  - Nəsirəddin Tusi adına Klinika: [model](https://3dwarehouse.sketchup.com/model/348b72130b106dfb17161c5721dfa78f) by N.TUSI KLINI
  - H.Cavid pr.54: [model](https://3dwarehouse.sketchup.com/model/599b63cd86b2d9ac49f171d4bc6dd66) by mlgroup.az
  - Respublika Perinatal Mərkəzi: [model](https://3dwarehouse.sketchup.com/model/592b4f636c880fa428d9312cf8e19ede) by Teymur H.
  - Puppet Theatre: [model](https://3dwarehouse.sketchup.com/model/80d8bc6224eeb4d52a3a2d6c0c07d411) by Teymur H.
  - Дом Гаджинского: [model](https://3dwarehouse.sketchup.com/model/9da1253366f5697928d9312cf8e19ede) by Teymur H.
  - Дом около гостиницы "Бакы": [model](https://3dwarehouse.sketchup.com/model/aea02f8a9c32800f2a3a2d6c0c07d411) by Teymur H.
  - Жилой комплекс Azinko Holdinq (дом1): [model](https://3dwarehouse.sketchup.com/model/b8001f987534482c2a3a2d6c0c07d411) by Teymur H.
  - Kindergarden at Yasamal: [model](https://3dwarehouse.sketchup.com/model/e6ac346e8d93abe642dbb1ff8e17ac2) by Huseyn
  - "Mirvari" kafesi ( кафе "Жемчужина"): [model](https://3dwarehouse.sketchup.com/model/5970b54bdc238b0228d9312cf8e19ede) by Teymur H.
  - House 3: [model](https://3dwarehouse.sketchup.com/model/cf1c6e78a7daaa744be97e2e28b1927d) by Alili Ramiz
  - Azerbaijan Republic State Migration Serv: [model](https://3dwarehouse.sketchup.com/model/a7bed5bc24a89b012a3a2d6c0c07d411) by Teymur H.
  - Жилой комплекс AZINKO: [model](https://3dwarehouse.sketchup.com/model/201d3b40a8fd237928d9312cf8e19ede) by Teymur H.
  - AZINKO: [model](https://3dwarehouse.sketchup.com/model/32f46273a19bd4f428d9312cf8e19ede) by Teymur H.
  - Дом возле Гагаринсокого моста: [model](https://3dwarehouse.sketchup.com/model/c894cb02c8f17ea62a3a2d6c0c07d411) by Teymur H.
  - ARAL GROUP  ,ESRA PLAZA,   BAKI  AZERBAY: [model](https://3dwarehouse.sketchup.com/model/aec702aeb0476f997ea30b45d1e6f8c4) by Tural C.
  - Lutheran Church of the Saviour: [model](https://3dwarehouse.sketchup.com/model/55fa18010af0e7092a3a2d6c0c07d411) by Teymur H.
  - Residential block: [model](https://3dwarehouse.sketchup.com/model/10ed808d6b2ebd962a3a2d6c0c07d411) by Teymur H.
  - Boulevard carousel: [model](https://3dwarehouse.sketchup.com/model/a24b5f02dfb59d092a3a2d6c0c07d411) by Teymur H.
  - HEYDƏR ƏLİYEV FONDU: [model](https://3dwarehouse.sketchup.com/model/dde1b72434cc7ed2a3a2d6c0c07d411) by Teymur H.
  - Azerbaijan Carpet Museum: [model](https://3dwarehouse.sketchup.com/model/efcc0966f8184da2798ee3cdd88f081c) by Tural C. (its carpet pattern redrawn for this project)
  - Heydar Aliyev Center: [model](https://3dwarehouse.sketchup.com/model/09448072-d32f-4e94-8401-20454470de9c) by R'chitectural D'
  - Heydar Aliyev Palace: [model](https://3dwarehouse.sketchup.com/model/1bc968a34ab04ce28d9312cf8e19ede) by Teymur H.
  - Ministry of Labour and Social Protection: [model](https://3dwarehouse.sketchup.com/model/b4de3e41343f1c162a3a2d6c0c07d411) by Teymur H.
  - AZURE Yeni Həyat: [model](https://3dwarehouse.sketchup.com/model/89b1b5d0c346f36aafbf15b2d31b847d) by MikeIvy
  - Five-storey blocks on Həsən Seyidzadə street and school 247: models [1](https://3dwarehouse.sketchup.com/model/10ecef5a22b9495df916c17a8d98e70f), [2](https://3dwarehouse.sketchup.com/model/463288910530620072ee4c4f3ac8b65c), [3](https://3dwarehouse.sketchup.com/model/5f7ff21a0ea99b3436077ce90075654), [4](https://3dwarehouse.sketchup.com/model/619ae682fd418a95fbf820c512881b2f), [5](https://3dwarehouse.sketchup.com/model/68c71ae1c3513ab372ee4c4f3ac8b65c), [6](https://3dwarehouse.sketchup.com/model/7cea962541bfa8e372ee4c4f3ac8b65c), [7](https://3dwarehouse.sketchup.com/model/b1c11c3415a970ff9ce0540938cd2c0c), [8](https://3dwarehouse.sketchup.com/model/bfdacb29b5dd7f8636077ce90075654), [9](https://3dwarehouse.sketchup.com/model/c85696aed60a1d9e72ee4c4f3ac8b65c), [10](https://3dwarehouse.sketchup.com/model/e4ba5c904aec0a67fe73d96ae7421cd5), [11](https://3dwarehouse.sketchup.com/model/e8cd4464438f0aaf20adeb7cc3d0a86e), [12](https://3dwarehouse.sketchup.com/model/f11d04bd025a614cfe73d96ae7421cd5), [13](https://3dwarehouse.sketchup.com/model/u4dcd9cbf-8d97-4659-99b3-7f97e80e2712) by Shaig Agayev
  - Courtyard blocks on Hazi Aslanov: models [1](https://3dwarehouse.sketchup.com/model/42e8f113f45f791e709162b0ce6fb796), [2](https://3dwarehouse.sketchup.com/model/50aacb26539e10eb709162b0ce6fb796), [3](https://3dwarehouse.sketchup.com/model/60d2ce173a155c9c709162b0ce6fb796), [4](https://3dwarehouse.sketchup.com/model/9a6cbd3dabc55606709162b0ce6fb796) by sendercorp
  - University of Economics, second teaching building: [model](https://3dwarehouse.sketchup.com/model/394801d2e590bcb757743d8980cc36ed) by Tural C.
  - AFEN Plaza: [model](https://3dwarehouse.sketchup.com/model/11ef962d202dba0030929c39ef04fbc5) by SH M.
  - Dalğa Plaza: [model](https://3dwarehouse.sketchup.com/model/69aecbbc531cbcc32a3a2d6c0c07d411) by Teymur H.
  - Crystal Plaza: [model](https://3dwarehouse.sketchup.com/model/d8d5584613efe65428d9312cf8e19ede) by Teymur H.
  - Azinko residential complex, tower 2: [model](https://3dwarehouse.sketchup.com/model/ef27eef7d01b1e612a3a2d6c0c07d411) by Teymur H.
  - School No. 141: [model](https://3dwarehouse.sketchup.com/model/f550d5122d1554c7e6098c2979f51258) by Optimus
  - Office building: [model](https://3dwarehouse.sketchup.com/model/ua1d8d1e7-dab1-46c1-8edf-bffe8d2b4f69) by Fuad K.
  - Baku International Bus Terminal: [model](https://3dwarehouse.sketchup.com/model/df81db47-c142-4e8b-a623-7346e83302e4) by Ismayil Z. (not geolocated by its author: placed on its OSM outline by best overlap, its forecourt and approach roads cut off)
  - Bibi-Heybat Mosque: [model](https://3dwarehouse.sketchup.com/model/35efd423bc02993628d9312cf8e19ede) by Teymur H. (in place of the one drawn from photos)
  - Hajinski House: [model](https://3dwarehouse.sketchup.com/model/f0fec575-3ee4-47a4-93be-6fcecc17fd97) by Isayeva Naida (not geolocated by its author: scaled to life size, the model is six times too big, and placed on its OSM outline)
  - Murad Hotel: [model](https://3dwarehouse.sketchup.com/model/u3f41b8cd-1150-4ddd-a967-cc186c0a62e8) by Shaig Agayev
  - Copies of the two five-storey block models (House 2, House 3) also stand on 50 other blocks of the same outline (`scripts/reuse_blocks.mjs`)
- Built with [three.js](https://threejs.org), [SunCalc](https://github.com/mourner/suncalc) and [earcut](https://github.com/mapbox/earcut). Inspired by [Mini Tokyo 3D](https://github.com/nagix/mini-tokyo-3d).

Code: MIT. Data: ODbL; data derived from GlobalBuildingAtlas (building heights in `data/buildings.json`, all of `data/buildings_gba.json`) is also under CC BY-NC 4.0, so non-commercial use only.

---

Made by [Alex Zeynalov](https://nomadic.al/). More about this project: [nomadic.al/projects/baku-city-3d](https://nomadic.al/projects/baku-city-3d/).
