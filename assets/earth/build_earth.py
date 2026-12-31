"""Сборка текстур глобуса из открытых данных NASA и Natural Earth (источники и лицензии — README.md рядом).
Запуск:  uv run --with pillow --with numpy --with pyshp python assets/earth/build_earth.py ПАПКА_С_ИСХОДНИКАМИ [base] [tiles] [cities]
В папке с исходниками лежат файлы, скачанные по ссылкам из README.md:
  world.topo.bathy.200407.3x21600x10800.jpg        (Blue Marble NG, июль, с рельефом и батиметрией)
  world.topo.bathy.200407.3x21600x21600.{B1,C1,D1,D2}.jpg   (то же, 500 м — для окрестностей городов)
  gebco_08_rev_elev_21600x10800.jpg  gebco_08_rev_bath_5400x2700.jpg   (высоты суши и глубины)
  BlackMarble_2016_3km_gray.jpg  BlackMarble_2016_{B1,C1,D1,D2}.jpg      (ночные огни)
  cloud_combined_2048.jpg                                                 (облака)
  ne/ne_10m_land.shp  ne/ne_10m_lakes.shp                                 (берега и озёра)
Результат: data/earth_base.js (основа 4096×2048), data/earth/t1_*.js и t2_*.js (плитки 8k и 16k),
data/earth/c_<город>.js (окрестности городов, 500 м на пиксель)."""
import sys, os, io, json, base64, math
import numpy as np
from PIL import Image, ImageDraw
import shapefile

Image.MAX_IMAGE_PIXELS = None
DL = sys.argv[1]
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
STEPS = sys.argv[2:] or ['base', 'tiles', 'cities']
OUT_TILES = os.path.join(ROOT, 'data', 'earth')
os.makedirs(OUT_TILES, exist_ok=True)
f = lambda name: os.path.join(DL, name)
SRC = {
    'day': 'world.topo.bathy.200407.3x21600x10800.jpg', 'elev': 'gebco_08_rev_elev_21600x10800.jpg',
    'bath': 'gebco_08_rev_bath_5400x2700.jpg', 'night': 'BlackMarble_2016_3km_gray.jpg', 'clouds': 'cloud_combined_2048.jpg',
}
if not os.path.exists(f(SRC['day'])) and os.path.exists(f('topo_bathy_07.jpg')): SRC['day'] = 'topo_bathy_07.jpg'
CITIES = {  # центры окрестностей; совпадают с CITIES в js/config.js
    'moscow': (55.7558, 37.6173), 'nyc': (40.7128, -74.0060), 'spb': (59.9386, 30.3141), 'paris': (48.8566, 2.3522), 'london': (51.5074, -0.1278),
    'tokyo': (35.6762, 139.6503), 'dubai': (25.2048, 55.2708), 'istanbul': (41.0082, 28.9784), 'rome': (41.9028, 12.4964), 'sydney': (-33.8688, 151.2093),
}
QD, QG = 84, 82   # качество JPEG: цвет, серые слои

def jpeg(img, q, gray=False):
    b = io.BytesIO()
    if gray: img.convert('L').save(b, 'JPEG', quality=q, optimize=True)
    else: img.convert('RGB').save(b, 'JPEG', quality=q, optimize=True, subsampling=2)
    return 'data:image/jpeg;base64,' + base64.b64encode(b.getvalue()).decode('ascii')

_QT = {}
def luma_table(q):
    if q not in _QT:
        b = io.BytesIO(); Image.new('L', (8, 8)).save(b, 'JPEG', quality=q); _QT[q] = Image.open(io.BytesIO(b.getvalue())).quantization[0]
    return _QT[q]

def jpeg_aux(height, water, night, q):
    """Три серых слоя в одном JPEG без перевода в YCbCr (keep_rgb) и без прореживания цвета: каналы не смешиваются.
    R — высота суши, G — вода (255 — вода), B — ночные огни."""
    im = Image.merge('RGB', (height.convert('L'), water.convert('L'), night.convert('L')))
    t = luma_table(q)
    b = io.BytesIO()
    im.save(b, 'JPEG', keep_rgb=True, subsampling=0, qtables=[t, t], optimize=True)
    return 'data:image/jpeg;base64,' + base64.b64encode(b.getvalue()).decode('ascii')

def write_js(path, glob, key, obj):
    s = 'window.%s=window.%s||{};window.%s[%s]=%s;\n' % (glob, glob, glob, json.dumps(key), json.dumps(obj, separators=(',', ':')))
    with open(path, 'w', encoding='ascii') as fh: fh.write(s)
    return len(s)

# ---------- маска воды: суша Natural Earth минус озёра; шельфовые ледники Антарктиды — суша ----------
def rings_of(shp_path):
    r = shapefile.Reader(shp_path)
    for sh in r.shapes():
        pts, parts = sh.points, list(sh.parts) + [len(sh.points)]
        for i in range(len(parts) - 1):
            ring = pts[parts[i]:parts[i + 1]]
            if len(ring) < 3: continue
            a = sum(ring[j][0] * ring[j + 1][1] - ring[j + 1][0] * ring[j][1] for j in range(len(ring) - 1))
            yield ring, a < 0   # по часовой стрелке (a < 0) — внешний контур, иначе дыра

_RINGS = None
def ne_rings():
    global _RINGS
    if _RINGS is None:
        _RINGS = (list(rings_of(f('ne/ne_10m_land.shp'))), list(rings_of(f('ne/ne_10m_lakes.shp'))))
    return _RINGS

def _parity(rings, W, H, lon0, lat1, sx, sy, shifts):
    """Растр по правилу чётности: каждое кольцо инвертирует пиксели внутри себя (направление обхода неважно)."""
    m = np.zeros((H, W), bool)
    for ring in rings:
        for s in shifts:
            pts = [((x + s - lon0) * sx, (lat1 - y) * sy) for x, y in ring]
            xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
            x0, x1 = max(0, int(math.floor(min(xs)))), min(W, int(math.ceil(max(xs))) + 1)
            y0, y1 = max(0, int(math.floor(min(ys)))), min(H, int(math.ceil(max(ys))) + 1)
            if x0 >= x1 or y0 >= y1: continue
            im = Image.new('1', (x1 - x0, y1 - y0), 0)
            ImageDraw.Draw(im).polygon([(x - x0, y - y0) for x, y in pts], fill=1)
            m[y0:y1, x0:x1] ^= np.asarray(im, dtype=bool)
    return m

def land_mask(W, H, lon0=-180.0, lat1=90.0, dlon=360.0, dlat=180.0):
    """Растр суши W×H для прямоугольника [lon0, lon0+dlon] × [lat1-dlat, lat1]; 255 — суша."""
    land, lakes = ne_rings()
    sx, sy = W / dlon, H / dlat
    shifts = [0] if dlon >= 360 else [0, -360, 360]
    lm = _parity([r for r, _ in land], W, H, lon0, lat1, sx, sy, shifts)
    lk = _parity([r for r, _ in lakes], W, H, lon0, lat1, sx, sy, shifts)
    m = np.where(lm & ~lk, 255, 0).astype(np.uint8)
    # шельфовые ледники Антарктиды: там, где на карте глубин суша/лёд, а Natural Earth рисует воду
    bath = Image.open(f(SRC['bath'])).convert('L')
    bw, bh = bath.size
    x0, y0 = (lon0 + 180) / 360 * bw, (90 - lat1) / 180 * bh
    crop = bath.transform((W, H), Image.EXTENT, (x0, y0, x0 + dlon / 360 * bw, y0 + dlat / 180 * bh), Image.BILINEAR)
    lat = lat1 - (np.arange(H) + 0.5) / sy
    ice = (np.asarray(crop) >= 250) & (lat[:, None] < -60)
    m[ice] = 255
    return Image.fromarray(m)

def water_from_land(land):  # 255 — вода
    return Image.fromarray(255 - np.asarray(land))

# ---------- слои ----------
_cache = {}
def src(name):
    if name not in _cache:
        im = Image.open(f(SRC[name]))
        if name == 'elev': im = im.getchannel(0)
        elif name in ('clouds',): im = im.convert('L')
        im.load(); _cache[name] = im
    return _cache[name]

def night_levels(im):
    a = np.asarray(im.convert('L')).astype(np.float32) / 255
    a = np.clip((a - 0.02) / 0.98, 0, 1) ** 0.9
    return Image.fromarray((a * 255 + 0.5).astype(np.uint8))

def step_base():
    W, H = 4096, 2048
    day = src('day').resize((W, H), Image.LANCZOS)
    night = night_levels(src('night').resize((W, H), Image.BOX).point(lambda v: min(255, int(v * 1.25))))
    height = src('elev').resize((W, H), Image.BOX)
    water = water_from_land(land_mask(W * 2, H * 2)).resize((W, H), Image.BOX)
    clouds = src('clouds')
    obj = {'w': W, 'h': H, 'day': jpeg(day, QD), 'aux': jpeg_aux(height, water, night, QG), 'clouds': jpeg(clouds, 84, True)}
    sizes = {k: len(v) for k, v in obj.items() if isinstance(v, str)}
    n = write_js(os.path.join(ROOT, 'data', 'earth_base.js'), 'EARTH_TEX', 'base', obj)
    # крошечное превью для мгновенного показа, пока грузится основа
    prev = jpeg(src('day').resize((512, 256), Image.LANCZOS), 70)
    print('base', n, sizes, 'preview', len(prev))
    with open(os.path.join(DL, '..', 'preview.txt'), 'w') as fh: fh.write(prev)

def step_tiles():
    for lv, (W, H) in ((1, (8192, 4096)), (2, (16384, 8192))):
        day = src('day').resize((W, H), Image.LANCZOS)
        nsrc = src('night').point(lambda v: min(255, int(v * 1.1)))
        night = night_levels(nsrc.resize((W, H), Image.BOX if W < nsrc.size[0] else Image.BICUBIC))
        height = src('elev').resize((W, H), Image.BOX if W < 21600 else Image.LANCZOS)
        water = water_from_land(land_mask(W, H))
        T = 1024; cols, rows = W // T, H // T
        tot = 0
        for ty in range(rows):
            for tx in range(cols):
                box = (tx * T, ty * T, tx * T + T, ty * T + T)
                obj = {'d': jpeg(day.crop(box), QD), 'a': jpeg_aux(height.crop(box), water.crop(box), night.crop(box), QG)}
                tot += write_js(os.path.join(OUT_TILES, 't%d_%d_%d.js' % (lv, tx, ty)), 'EARTH_TILES', '%d/%d/%d' % (lv, tx, ty), obj)
        print('level', lv, cols, 'x', rows, 'total', tot)

# ---------- окрестности городов, 500 м на пиксель ----------
TILE500 = {'A': -180, 'B': -90, 'C': 0, 'D': 90}
def crop500(prefix, lon0, lat1, w, h, ppd=240):
    """Вырезать w×h пикселей из плиток 21600×21600 (90°×90°) с левым верхним углом (lon0, lat1)."""
    out = None
    for col, L in TILE500.items():
        for row, T in (('1', 90), ('2', 0)):
            # пересечение с плиткой [L, L+90] × [T-90, T]
            ax0, ax1 = max(lon0, L), min(lon0 + w / ppd, L + 90)
            ay1, ay0 = min(lat1, T), max(lat1 - h / ppd, T - 90)
            if ax0 >= ax1 or ay0 >= ay1: continue
            name = f(prefix % (col + row))
            im = Image.open(name)
            box = (round((ax0 - L) * ppd), round((T - ay1) * ppd), round((ax1 - L) * ppd), round((T - ay0) * ppd))
            part = im.crop(box)
            if out is None: out = Image.new(part.mode, (w, h))
            out.paste(part, (round((ax0 - lon0) * ppd), round((lat1 - ay1) * ppd)))
    return out

def step_cities():
    S = 2048; half = S / 2 / 240
    for cid, (lat, lon) in CITIES.items():
        lon0, lat1 = lon - half, lat + half
        day = crop500('world.topo.bathy.200407.3x21600x21600.%s.jpg', lon0, lat1, S, S)
        nraw = crop500('BlackMarble_2016_%s.jpg', lon0, lat1, S, S).convert('L')
        a = np.asarray(nraw).astype(np.float32)
        bg = np.percentile(a, 35)   # фон цветной «Чёрной Земли» — тёмная суша, убираем
        a = np.clip((a - bg - 6) / (255 - bg - 6), 0, 1) ** 1.1
        night = Image.fromarray((a * 255 + 0.5).astype(np.uint8))
        water = water_from_land(land_mask(S, S, lon0, lat1, S / 240, S / 240))
        height = src('elev').transform((S, S), Image.EXTENT, ((lon0 + 180) * 60, (90 - lat1) * 60, (lon0 + 180 + S / 240) * 60, (90 - lat1 + S / 240) * 60), Image.BICUBIC)
        obj = {'rect': [lon0, lat1 - S / 240, lon0 + S / 240, lat1], 'd': jpeg(day, QD), 'a': jpeg_aux(height, water, night, QG)}
        n = write_js(os.path.join(OUT_TILES, 'c_%s.js' % cid), 'EARTH_TILES', 'c/' + cid, obj)
        print('city', cid, n, {k: len(v) for k, v in obj.items() if isinstance(v, str)})

if 'base' in STEPS: step_base()
if 'tiles' in STEPS: step_tiles()
if 'cities' in STEPS: step_cities()
