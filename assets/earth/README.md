# Текстуры глобуса: источники и лицензии

Все снимки и данные — общественное достояние (материалы NASA и Natural Earth). NASA просит подписывать: «NASA Earth Observatory».

| Слой | Источник | Файл | Лицензия |
|---|---|---|---|
| День: Земля с рельефом и глубинами океана (июль 2004) | NASA Earth Observatory, Blue Marble: Next Generation w/ Topography and Bathymetry (Reto Stöckli, NASA GSFC) | `world.topo.bathy.200407.3x21600x10800.jpg`, для окрестностей городов — плитки 500 м `world.topo.bathy.200407.3x21600x21600.{B1,C1,D1,D2}.jpg` | общественное достояние (NASA) |
| Высоты суши (тени гор от солнца) | NASA Earth Observatory, Blue Marble NG «Topography» по данным GEBCO_08 | `gebco_08_rev_elev_21600x10800.jpg` | общественное достояние (NASA; сетка GEBCO передана в общественное достояние) |
| Шельфовые ледники Антарктиды (маска воды) | NASA Earth Observatory, Blue Marble NG «Bathymetry» по данным GEBCO_08 | `gebco_08_rev_bath_5400x2700.jpg` | общественное достояние |
| Вода для бликов солнца: берега и озёра | Natural Earth, 1:10m Physical: Land, Lakes | `ne_10m_land.shp`, `ne_10m_lakes.shp` | общественное достояние |
| Ночь: огни городов | NASA Earth Observatory, Earth at Night (Black Marble) 2016 | `BlackMarble_2016_3km_gray.jpg`, для окрестностей городов — `BlackMarble_2016_{B1,C1,D1,D2}.jpg` | общественное достояние (NASA) |
| Облака | NASA Earth Observatory, The Blue Marble (2002), Clouds | `cloud_combined_2048.jpg` | общественное достояние (NASA) |
| Превью 512×256 (показывается, пока грузится основа) | уменьшенный слой «День» | в `data/earth.js` | общественное достояние |

Ссылки для скачивания:
- https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography-bathymetry/ (файлы лежат на assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography-bathymetry/july/)
- https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/topography-bathymetry-maps/
- https://science.nasa.gov/earth/earth-observatory/earth-at-night/maps/
- https://science.nasa.gov/earth/earth-observatory/the-blue-marble-true-color-global-imagery-at-1km-resolution/
- https://www.naturalearthdata.com/downloads/10m-physical-vectors/

## Что получается

Сборка: `uv run --with pillow --with numpy --with pyshp python assets/earth/build_earth.py ПАПКА_С_ИСХОДНИКАМИ`.

- `data/earth_base.js` (3,6 МБ) — основа 4096×2048: цвет дня (JPEG), служебный слой (высота, вода, огни — три канала одного JPEG без смешения каналов) и облака 2048×1024. Грузится вместе с главным экраном.
- `data/earth/t1_X_Y.js` — 32 плитки 1024×1024 (вся Земля 8192×4096, всего 9 МБ), `data/earth/t2_X_Y.js` — 128 плиток (16384×8192, 28 МБ). Грузятся только при приближении глобуса и во время перелёта.
- `data/earth/c_<город>.js` — окрестности 10 городов игры, 2048×2048 по 500 м на пиксель (около 950 км в поперечнике), 0,9–2 МБ каждая. Нужны при снижении к городу.

Текстуры упакованы в .js (base64), потому что из файла (file://) Chrome не даёт загружать картинки в WebGL.
