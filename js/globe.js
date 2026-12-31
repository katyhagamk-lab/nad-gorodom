/* Над городом — глобус: спутниковая Земля с городами, маршрутами и экран перелёта между городами.
   Снимки: NASA Blue Marble NG (день, рельеф и глубины), NASA Black Marble 2016 (ночные огни), облака Blue Marble,
   высоты GEBCO (через NASA), берега и озёра Natural Earth — всё общественное достояние, подробности в assets/earth/README.md.
   Текстуры лежат в .js-файлах (base64), чтобы игра работала и с диска (file://): data/earth_base.js — основа 4096×2048,
   data/earth/t1_*.js и t2_*.js — плитки 8k и 16k, data/earth/c_<город>.js — окрестности городов (500 м на пиксель).
   Плитки грузятся, только когда глобус приближают или во время перелёта. Очертания стран — data/earth.js (Natural Earth 1:110m). */
'use strict';

(function () {
  const D2R = Math.PI / 180;
  const R_KM = 6371;
  // CITIES и AIRCRAFT объявлены через const в config.js — в window их нет
  const allCities = () => (typeof CITIES !== 'undefined' ? CITIES : (window.CITIES || null));
  const allAircraft = () => (typeof AIRCRAFT !== 'undefined' ? AIRCRAFT : (window.AIRCRAFT || null));
  const cityOrder = () => (typeof CITY_ORDER !== 'undefined' ? CITY_ORDER : (window.CITY_ORDER || null));
  const acDefOf = (a) => (typeof a === 'string' ? (allAircraft() || {})[a] : a);
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };

  /* ---------- география ---------- */
  function cityOf(a) {
    if (!a) return null;
    if (typeof a === 'string') { const c = (allCities() || {})[a]; return c ? Object.assign({}, c, { id: a }) : null; }
    if (Array.isArray(a)) return { lat: a[0], lon: a[1] };
    return Object.assign({}, a);
  }
  function distanceKm(a, b) {
    a = cityOf(a); b = cityOf(b);
    if (!a || !b) return 0;
    const dLat = (b.lat - a.lat) * D2R, dLon = (b.lon - a.lon) * D2R;
    const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * D2R) * Math.cos(b.lat * D2R) * Math.sin(dLon / 2) ** 2;
    return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(s)));
  }
  /* начальный курс по дуге большого круга, градусы 0–360 от севера по часовой стрелке */
  function bearing(a, b) {
    a = cityOf(a); b = cityOf(b);
    if (!a || !b) return 0;
    const f1 = a.lat * D2R, f2 = b.lat * D2R, dl = (b.lon - a.lon) * D2R;
    const y = Math.sin(dl) * Math.cos(f2), x = Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl);
    return (Math.atan2(y, x) / D2R + 360) % 360;
  }
  function ll2v(lat, lon, r) {
    const cl = Math.cos(lat * D2R);
    return new THREE.Vector3(cl * Math.cos(lon * D2R), Math.sin(lat * D2R), -cl * Math.sin(lon * D2R)).multiplyScalar(r || 1);
  }
  function v2ll(v) {
    const n = v.clone().normalize();
    return { lat: Math.asin(Math.max(-1, Math.min(1, n.y))) / D2R, lon: Math.atan2(-n.z, n.x) / D2R };
  }
  /* точка на дуге большого круга, t от 0 до 1 */
  function gcPoint(a, b, t) {
    a = cityOf(a); b = cityOf(b);
    const va = ll2v(a.lat, a.lon), vb = ll2v(b.lat, b.lon);
    const ang = va.angleTo(vb);
    if (ang < 1e-6) return v2ll(va);
    const s = Math.sin(ang);
    const p = va.multiplyScalar(Math.sin((1 - t) * ang) / s).add(vb.multiplyScalar(Math.sin(t * ang) / s));
    return v2ll(p);
  }
  function cruiseKmh(aircraft) {
    const d = acDefOf(aircraft);
    if (!d) return 800;
    if (d.real && d.real.cruiseKmh) return d.real.cruiseKmh;
    const v = d.v && d.v.cruise ? d.v.cruise * 1.852 : 0;
    return d.kind === 'jet' ? Math.max(v, 800) : (v || 200);
  }
  function flightHours(a, b, aircraft) { return distanceKm(a, b) / cruiseKmh(aircraft); }
  function fmtKm(km) { return String(Math.round(km)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' км'; }
  function fmtHours(h) {
    const m = Math.max(1, Math.round(h * 60));
    const hh = Math.floor(m / 60), mm = m % 60;
    return hh ? hh + ' ч ' + (mm < 10 ? '0' : '') + mm + ' мин' : mm + ' мин';
  }

  /* ---------- страны и океаны (подписи «летим над…») ---------- */
  let countries = null;
  function loadCountries() {
    if (countries) return countries;
    countries = [];
    const E = window.EARTH;
    if (!E || !E.c) return countries;
    const q = E.q || 100;
    for (const [name, rings] of E.c) {
      const out = [];
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const r of rings) {
        const pts = new Float32Array(r.length);
        let x = 0, y = 0, prev = null, shift = 0;
        for (let i = 0; i < r.length; i += 2) {
          x += r[i]; y += r[i + 1];
          let lon = x / q;
          const lat = y / q;
          // кольцо, пересекающее линию перемены дат, разворачиваем в непрерывную ленту (долгота может выйти за ±180)
          if (prev !== null) { if (lon + shift - prev > 180) shift -= 360; else if (lon + shift - prev < -180) shift += 360; }
          lon += shift; prev = lon;
          pts[i] = lon; pts[i + 1] = lat;
          if (lon < x0) x0 = lon; if (lon > x1) x1 = lon; if (lat < y0) y0 = lat; if (lat > y1) y1 = lat;
        }
        out.push(pts);
      }
      countries.push({ name, rings: out, box: [x0, y0, x1, y1] });
    }
    return countries;
  }
  function inRing(r, lon, lat) {
    let inside = false;
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
      if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi + 1e-12) + xi) inside = !inside;
    }
    return inside;
  }
  function countryAt(lat, lon) {
    for (const c of loadCountries()) {
      const b = c.box;
      if (lat < b[1] || lat > b[3]) continue;
      for (const L of (b[0] < -180 || b[2] > 180 ? [lon, lon - 360, lon + 360] : [lon])) {
        if (L < b[0] || L > b[2]) continue;
        let inside = false;
        for (const r of c.rings) if (inRing(r, L, lat)) inside = !inside;
        if (inside) return c.name;
      }
    }
    return null;
  }
  function seaAt(lat, lon) {
    const box = (a0, a1, o0, o1) => lat >= a0 && lat <= a1 && lon >= o0 && lon <= o1;
    if (lat > 72) return 'Северный Ледовитый океан';
    if (lat < -60) return 'Южный океан';
    if (box(53, 66, 10, 30)) return 'Балтийское море';
    if (box(51, 61, -4, 10)) return 'Северное море';
    if (box(40.5, 47, 27, 42)) return 'Чёрное море';
    if (box(36, 47.5, 46.5, 55)) return 'Каспийское море';
    if (box(30, 46, -6, 36)) return 'Средиземное море';
    if (box(34, 52, 127, 142)) return 'Японское море';
    if (box(51, 62, 142, 157)) return 'Охотское море';
    if (box(66, 72, 15, 60)) return 'Баренцево море';
    if (lat < 30 && lon > 20 && lon < 120) return 'Индийский океан';
    if (lat < -10 && lon >= 120 && lon < 147) return 'Индийский океан';
    if (lon >= 120 || lon < -100 || (lat < 9 && lon < -70)) return 'Тихий океан';
    return 'Атлантический океан';
  }
  /* что под нами: название страны или моря */
  function placeAt(lat, lon) {
    const c = countryAt(lat, lon);
    return c ? { land: true, name: c } : { land: false, name: seaAt(lat, lon) };
  }

  /* ---------- качество ---------- */
  const QP = {
    low: { pr: 1, relief: false, detail: false, maxLevel: 1, maxTiles: 8, city: false, atmoN: 4, aniso: 2, upMs: 3 },
    medium: { pr: 1.5, relief: true, detail: true, maxLevel: 2, maxTiles: 16, city: true, atmoN: 6, aniso: 4, upMs: 4 },
    high: { pr: 2, relief: true, detail: true, maxLevel: 2, maxTiles: 26, city: true, atmoN: 8, aniso: 8, upMs: 5 },
  };
  function qualityName() {
    try {
      const p = typeof Save !== 'undefined' && Save.current && Save.current();
      const q = p && p.settings && p.settings.quality;
      return q === 'low' || q === 'medium' ? q : 'high';
    } catch (e) { return 'high'; }
  }

  /* ---------- загрузка текстур: .js с base64 → ImageBitmap (декодирование вне главного потока) ---------- */
  const scripts = {};
  function loadScript(src, keep) {
    if (keep && scripts[src]) return scripts[src];
    const p = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src; s.async = true;
      s.onload = () => { s.remove(); res(); };
      s.onerror = () => { s.remove(); delete scripts[src]; rej(new Error('нет файла ' + src)); };
      document.head.appendChild(s);
    });
    if (keep) scripts[src] = p;
    return p;
  }
  const canBitmap = typeof createImageBitmap === 'function' && typeof fetch === 'function';
  async function decodeImg(url) {
    if (canBitmap) {
      try {
        const blob = await (await fetch(url)).blob();
        return await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      } catch (e) { /* ниже — обычная картинка */ }
    }
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    if (img.decode) await img.decode(); else await new Promise((res, rej) => { img.onload = res; img.onerror = rej; });
    return img;
  }
  const closeImg = (im) => { try { if (im && im.close) im.close(); } catch (e) { /* уже закрыт */ } };

  const BASE_KEYS = ['day', 'aux', 'clouds'];
  const BASE = { p: null, imgs: null, prevP: null, prev: null };
  function loadBase() {
    if (BASE.p) return BASE.p;
    BASE.p = (async () => {
      if (!(window.EARTH_TEX && window.EARTH_TEX.base)) await loadScript('data/earth_base.js', true);
      const B = window.EARTH_TEX.base, out = {};
      await Promise.all(BASE_KEYS.map(async (k) => { out[k] = await decodeImg(B[k]); }));
      BASE.imgs = out;
      return out;
    })();
    BASE.p.catch(() => { BASE.p = null; });
    return BASE.p;
  }
  function loadPreview() {
    if (!BASE.prevP) BASE.prevP = window.EARTH_PREVIEW ? decodeImg(window.EARTH_PREVIEW).then((im) => (BASE.prev = im)) : Promise.reject(new Error('нет превью'));
    BASE.prevP.catch(() => {});
    return BASE.prevP;
  }
  // главный экран появляется сразу после загрузки страницы — начинаем грузить основу заранее, в свободное время
  // но только когда игра не занята: во время загрузки города и в полёте лишние 30–40 мс разбора скрипта дали бы рывок
  function busy() {
    const g = window.game, ld = document.getElementById('loading');
    return !!(g && (g.flying || g.transit)) || !!(ld && !ld.classList.contains('hidden'));
  }
  function prefetch(force) {
    if (force === true) { loadBase().catch(() => {}); return; }
    const idle = window.requestIdleCallback || ((f) => setTimeout(f, 1));
    idle(() => { if (!busy()) loadBase().catch(() => {}); }, { timeout: 4000 });
  }
  if (document.readyState === 'complete') setTimeout(prefetch, 600);
  else window.addEventListener('load', () => setTimeout(prefetch, 600), { once: true });

  /* ---------- плитки ---------- */
  const TILE_LV = { 1: { cols: 8, rows: 4, seg: 32 }, 2: { cols: 16, rows: 8, seg: 16 } };
  const CITY_PATCH = ['moscow', 'nyc', 'spb', 'paris', 'london', 'tokyo', 'dubai', 'istanbul', 'rome', 'sydney'];
  const CITY_HALF = 1024 / 240;   // полширины окрестности, градусы (2048 пикселей по 1/240°)
  const tileInfo = {};
  function infoFor(key) {
    if (tileInfo[key]) return tileInfo[key];
    let rect, lv, file, seg;
    if (key.startsWith('c/')) {
      const c = (allCities() || {})[key.slice(2)];
      if (!c) return null;
      rect = [c.lon - CITY_HALF, c.lat - CITY_HALF, c.lon + CITY_HALF, c.lat + CITY_HALF];
      lv = 4; file = 'data/earth/c_' + key.slice(2) + '.js'; seg = 24;
    } else {
      const [l, x, y] = key.split('/').map(Number), L = TILE_LV[l];
      const w = 360 / L.cols, h = 180 / L.rows;
      rect = [-180 + x * w, 90 - (y + 1) * h, -180 + (x + 1) * w, 90 - y * h];
      lv = l; file = 'data/earth/t' + l + '_' + x + '_' + y + '.js'; seg = L.seg;
    }
    const cLat = (rect[1] + rect[3]) / 2, cLon = (rect[0] + rect[2]) / 2;
    const cv = ll2v(cLat, cLon);
    let rad = 0;
    for (const [a, o] of [[rect[1], rect[0]], [rect[1], rect[2]], [rect[3], rect[0]], [rect[3], rect[2]], [rect[1], cLon], [rect[3], cLon]]) rad = Math.max(rad, cv.angleTo(ll2v(a, o)));
    return (tileInfo[key] = { key, rect, lv, file, seg, cv, rad });
  }
  const geoCache = {};
  function patchGeo(rect, seg, key) {
    const k = key + ':' + rect.join(',');
    if (!geoCache[k]) {
      const segW = Math.max(4, seg), segH = Math.max(4, Math.round(seg * (rect[3] - rect[1]) / (rect[2] - rect[0])));
      geoCache[k] = new THREE.SphereGeometry(1, segW, segH, (rect[0] + 180) * D2R, (rect[2] - rect[0]) * D2R, (90 - rect[3]) * D2R, (rect[3] - rect[1]) * D2R);
    }
    return geoCache[k];
  }
  let baseGeo = null;
  const sphereGeo = () => baseGeo || (baseGeo = new THREE.SphereGeometry(1, 256, 128));

  /* ---------- общий WebGL-контекст: глобус на главном экране, в «Полёте», в выборе города и в перелёте ----------
     Один рендерер на всех: не создаём контекст и не грузим текстуры в видеокарту заново при каждом открытии. */
  let SHARED = null, liveCtx = 0;
  function makeCtx() {
    const canvas = document.createElement('canvas');
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setClearColor(0x000000, 0);
    const ctx = { renderer, canvas, busy: false, base: null, prev: null, tiles: new Map(), uploads: [], loading: 0, gl2: !!renderer.capabilities.isWebGL2, lost: false, idle: 0, frame: 0 };
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); ctx.lost = true; });
    liveCtx++;
    return ctx;
  }
  function acquireCtx() {
    if (SHARED && !SHARED.busy && !SHARED.lost) { clearTimeout(SHARED.idle); SHARED.busy = true; return SHARED; }
    const ctx = makeCtx();
    if (!SHARED || SHARED.lost) { if (SHARED && !SHARED.busy) destroyCtx(SHARED); SHARED = ctx; } else ctx.private = true;
    ctx.busy = true;
    return ctx;
  }
  function destroyCtx(ctx) {
    if (ctx.dead) return;
    ctx.dead = true;
    for (const k in ctx.base || {}) ctx.base[k].dispose();
    if (ctx.prev) ctx.prev.dispose();
    for (const e of ctx.tiles.values()) dropTile(ctx, e);
    ctx.tiles.clear();
    ctx.renderer.dispose();
    try { ctx.renderer.forceContextLoss(); } catch (e) { /* не страшно */ }
    ctx.canvas.remove();
    if (SHARED === ctx) SHARED = null;
    if (--liveCtx <= 0 && BASE.imgs) { for (const k in BASE.imgs) closeImg(BASE.imgs[k]); BASE.imgs = null; BASE.p = null; }   // строки base64 остаются — расшифруем снова
  }
  function releaseCtx(ctx) {
    ctx.busy = false;
    ctx.canvas.remove();
    if (ctx.private || ctx.lost) { destroyCtx(ctx); return; }
    trimTiles(ctx, 6, null);
    // минуту держим контекст на случай, если глобус откроют снова, потом освобождаем память
    ctx.idle = setTimeout(() => { if (!ctx.busy) destroyCtx(ctx); }, 60000);
  }
  function texFrom(ctx, img, kind, repeat) {
    const t = new THREE.Texture(img);
    t.flipY = false;
    t.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    // sRGB раскодируем в шейдере: выгрузка в формат SRGB8 из ImageBitmap в Chrome идёт в 10 раз дольше (≈250 мс на 4096×2048)
    if (kind === 'day') t.anisotropy = Math.min(ctx.aniso || 4, ctx.renderer.capabilities.getMaxAnisotropy());
    else if (kind === 'gray' && ctx.gl2) t.format = THREE.RedFormat;
    t.needsUpdate = true;
    return t;
  }
  /* выгрузка в видеокарту — понемногу за кадр, чтобы не было рывков */
  function pumpUploads(ctx, ms) {
    const t0 = performance.now();
    while (ctx.uploads.length && (performance.now() - t0 < ms)) {
      const job = ctx.uploads.shift();
      if (!job.gone || !job.gone()) {
        try { ctx.renderer.initTexture(job.tex); } catch (e) { /* выгрузим при отрисовке */ }
        if (job.close) closeImg(job.tex.image);
      }
      if (job.done) job.done();
    }
  }
  /* Фоновая компиляция шейдера Земли (KHR_parallel_shader_compile): тот же текст, что соберёт three.js для RawShaderMaterial,
     поэтому настоящая компиляция при первом кадре берёт готовую программу из кэша браузера, без подвисания на 50–120 мс. */
  function warmEarth(ctx, defines) {
    const key = Object.keys(defines).join(',');
    ctx.warm = ctx.warm || {};
    if (ctx.warm[key]) return ctx.warm[key];
    const gl = ctx.renderer.getContext();
    const ext = gl.getExtension('KHR_parallel_shader_compile');
    const w = ctx.warm[key] = { done: !ext, poll() { return true; } };
    if (!ext) return w;
    let pre = Object.keys(defines).map((k) => '#define ' + k + ' ' + defines[k]).join('\n');
    if (pre) pre += '\n';
    const mk = (type, src) => { const sh = gl.createShader(type); gl.shaderSource(sh, pre + src); gl.compileShader(sh); return sh; };
    const vs = mk(gl.VERTEX_SHADER, EARTH_VS), fs = mk(gl.FRAGMENT_SHADER, EARTH_FS);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    const t0 = performance.now();
    w.poll = () => {
      if (w.done) return true;
      if (gl.getProgramParameter(prog, ext.COMPLETION_STATUS_KHR) || performance.now() - t0 > 4000) {
        w.done = true;
        gl.deleteProgram(prog); gl.deleteShader(vs); gl.deleteShader(fs);
      }
      return w.done;
    };
    return w;
  }
  function ensureBase(ctx, imgs) {
    if (ctx.base || ctx.baseQ) return;
    ctx.baseQ = true;
    const b = {};
    let left = BASE_KEYS.length;
    for (const k of BASE_KEYS) {
      b[k] = texFrom(ctx, imgs[k], k === 'clouds' ? 'gray' : k, true);
      ctx.uploads.push({ tex: b[k], done: () => { if (--left === 0) { ctx.base = b; ctx.baseQ = false; } } });
    }
  }
  function dropTile(ctx, e) {
    e.gone = true;
    if (e.tex) for (const k in e.tex) e.tex[k].dispose();
    e.tex = null;
  }
  function trimTiles(ctx, max, keep) {
    if (ctx.tiles.size <= max) return;
    const list = [...ctx.tiles.values()].filter((e) => e.state !== 'load' && !(keep && keep.has(e.key))).sort((a, b) => a.used - b.used);
    for (const e of list) { if (ctx.tiles.size <= max) break; dropTile(ctx, e); ctx.tiles.delete(e.key); }
  }
  function requestTile(ctx, info) {
    const e = { key: info.key, info, state: 'load', tex: null, used: performance.now(), gone: false };
    ctx.tiles.set(info.key, e);
    ctx.loading++;
    (async () => {
      try {
        await loadScript(info.file, false);
        const T = window.EARTH_TILES && window.EARTH_TILES[info.key];
        if (!T) throw new Error('пустая плитка');
        delete window.EARTH_TILES[info.key];
        const keys = ['d', 'a'].filter((k) => T[k]);
        const imgs = {};
        await Promise.all(keys.map(async (k) => { imgs[k] = await decodeImg(T[k]); }));
        if (e.gone || ctx.dead) { for (const k in imgs) closeImg(imgs[k]); return; }
        if (T.rect) e.rect = T.rect;
        e.tex = {};
        let left = keys.length;
        for (const k of keys) {
          e.tex[k] = texFrom(ctx, imgs[k], k === 'd' ? 'day' : 'aux', false);
          ctx.uploads.push({ tex: e.tex[k], close: true, gone: () => e.gone, done: () => { if (--left === 0 && !e.gone) { e.state = 'ready'; } } });
        }
      } catch (err) { e.state = 'fail'; }
      finally { ctx.loading--; }
    })();
    return e;
  }

  /* ---------- стили подписей и экрана перелёта ---------- */
  function injectCss() {
    if (document.getElementById('globe-css')) return;
    const st = document.createElement('style');
    st.id = 'globe-css';
    st.textContent = `
      .gl-wrap{position:relative;overflow:hidden;width:100%;height:100%;min-height:120px;touch-action:none;user-select:none;-webkit-user-select:none;
        background:radial-gradient(120% 90% at 50% 45%,#0a1628 0%,#050b17 55%,#020409 100%)}
      .gl-wrap canvas{position:absolute;inset:0;width:100%;height:100%;display:block;cursor:grab;transition:opacity .5s ease}
      .gl-wrap.drag canvas{cursor:grabbing}
      .gl-wrap.hot canvas{cursor:pointer}
      .gl-labels{position:absolute;inset:0;pointer-events:none;transition:opacity .4s}
      .gl-lab{position:absolute;left:0;top:0;white-space:nowrap;padding:3px 9px 3px 7px;border-radius:999px;font:700 13px/1.25 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;
        color:#fff;background:rgba(6,14,28,.74);border:1px solid rgba(255,255,255,.22);pointer-events:auto;cursor:pointer;will-change:transform;transition:background .2s}
      .gl-lab:hover{background:rgba(20,44,80,.94)}
      .gl-lab.cur{background:#ffd24a;color:#1a1300;border-color:#fff3c4}
      .gl-lab .fl{margin-right:5px}
      .gl-cruise{position:absolute;inset:0;color:#fff;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}
      .gl-haze{position:absolute;inset:0;pointer-events:none;opacity:0;will-change:opacity}
      .gl-card{position:absolute;top:18px;left:50%;transform:translateX(-50%);width:min(720px,calc(100% - 28px));box-sizing:border-box;padding:14px 20px;border-radius:18px;
        background:rgba(6,14,28,.8);border:1px solid rgba(255,255,255,.18);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);text-align:center}
      .gl-route{font-size:clamp(19px,3.2vw,28px);font-weight:800;letter-spacing:.01em}
      .gl-route i{font-style:normal;opacity:.7;margin:0 10px}
      .gl-facts{display:flex;flex-wrap:wrap;justify-content:center;gap:6px 22px;margin-top:8px;font-size:15px;color:#cfe0f5}
      .gl-facts b{color:#fff}
      .gl-under{margin-top:8px;font-size:16px;font-weight:700;color:#ffd98a;min-height:1.3em}
      .gl-bar{height:6px;border-radius:3px;background:rgba(255,255,255,.16);margin-top:10px;overflow:hidden}
      .gl-bar div{height:100%;width:0;background:linear-gradient(90deg,#5ec8ff,#ffd24a);border-radius:3px}
      .gl-status{position:absolute;left:50%;bottom:84px;transform:translateX(-50%);font-size:15px;font-weight:700;color:#cfe0f5;text-shadow:0 1px 4px #000;white-space:nowrap}
      .gl-skip{position:absolute;left:50%;bottom:26px;transform:translateX(-50%);padding:12px 26px;border-radius:14px;border:1px solid rgba(255,255,255,.3);
        background:rgba(10,24,46,.85);color:#fff;font:700 16px system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;cursor:pointer}
      .gl-skip:hover{background:#17375f}
    `;
    document.head.appendChild(st);
  }

  function glowTexture(inner, outer) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, inner); gr.addColorStop(0.28, inner); gr.addColorStop(0.45, outer); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }

  /* силуэт самолёта (вид сверху), нос смотрит в +Y */
  function planeGeometry() {
    const s = new THREE.Shape();
    const P = [[0, 1], [0.1, 0.78], [0.12, 0.3], [1, -0.18], [1, -0.36], [0.12, -0.12], [0.09, -0.62], [0.4, -0.88], [0.4, -1], [0, -0.86]];
    s.moveTo(P[0][0], P[0][1]);
    for (let i = 1; i < P.length; i++) s.lineTo(P[i][0], P[i][1]);
    for (let i = P.length - 2; i >= 1; i--) s.lineTo(-P[i][0], P[i][1]);
    s.closePath();
    return new THREE.ShapeGeometry(s);
  }

  /* ---------- шейдеры ---------- */
  // шейдер Земли «сырой» (RawShaderMaterial): его итоговый текст известен заранее, и его можно скомпилировать в фоне, см. warmEarth
  const EARTH_VS = `precision highp float;
    uniform mat4 modelViewMatrix, projectionMatrix; uniform mat3 normalMatrix;
    attribute vec3 position; attribute vec2 uv;
    varying vec2 vUv; varying vec3 vN; varying vec3 vT; varying vec3 vB; varying vec3 vP; varying vec3 vO;
    void main() {
      vUv = uv;
      vec3 o = normalize(position);
      vO = o;
      vec3 t = normalize(vec3(o.z, 0.0, -o.x) + vec3(0.0, 0.0, 1e-5));   // на восток
      vN = normalize(normalMatrix * o);
      vT = normalize(normalMatrix * t);
      vB = normalize(normalMatrix * cross(o, t));                        // на север
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vP = mv.xyz;
      gl_Position = projectionMatrix * mv;
    }`;
  const EARTH_FS = `precision highp float;
    uniform sampler2D uDay, uAux, uClouds;   // uAux: R — высота суши, G — вода, B — ночные огни
    uniform vec4 uXfD, uXfA, uRect;
    uniform vec2 uHStep, uHRad;
    uniform vec3 uSun;
    uniform float uRelief, uCloudU, uCloudAmt, uOpacity, uLightK, uExpo;
    varying vec2 vUv; varying vec3 vN; varying vec3 vT; varying vec3 vB; varying vec3 vP; varying vec3 vO;
    float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float vnoise(vec2 p, float period) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      vec2 i1 = i + 1.0;
      i.x = mod(i.x, period); i1.x = mod(i1.x, period);
      return mix(mix(hash(i), hash(vec2(i1.x, i.y)), f.x), mix(hash(vec2(i.x, i1.y)), hash(i1), f.x), f.y);
    }
    float cloudAt(vec2 uv) {
      float c = texture2D(uClouds, uv).r;
    #ifdef DETAIL
      float n = vnoise(uv * vec2(2048.0, 1024.0) * 2.0, 4096.0) * 0.65 + vnoise(uv * vec2(2048.0, 1024.0) * 5.0, 10240.0) * 0.35;
      c += (n - 0.5) * 0.12 * smoothstep(0.05, 0.45, c);
    #endif
      return smoothstep(0.32, 0.88, c);
    }
    void main() {
      vec2 tuv = vec2(vUv.x, 1.0 - vUv.y);
      vec2 guv = uRect.xy + tuv * uRect.zw;
      vec3 N = normalize(vN), V = normalize(-vP), L = normalize(uSun);
      vec3 T = normalize(vT), B = normalize(vB);
      float mu = dot(N, L);
      vec3 albedo = pow(texture2D(uDay, uXfD.xy + tuv * uXfD.zw).rgb, vec3(2.2));
      vec2 auv = uXfA.xy + tuv * uXfA.zw;
      vec3 aux = texture2D(uAux, auv).rgb;
      float water = smoothstep(0.15, 0.85, aux.g);
      float cl = max(length(vO.xz), 0.06);
      vec3 Nr = N;
    #ifdef RELIEF
      float hE = texture2D(uAux, auv + vec2(uHStep.x, 0.0)).r, hW = texture2D(uAux, auv - vec2(uHStep.x, 0.0)).r;
      float hN = texture2D(uAux, auv - vec2(0.0, uHStep.y)).r, hS = texture2D(uAux, auv + vec2(0.0, uHStep.y)).r;
      vec2 g = vec2((hE - hW) / (2.0 * uHRad.x * cl), (hN - hS) / (2.0 * uHRad.y)) * uRelief * (1.0 - water);
      Nr = normalize(N - g.x * T - g.y * B);
    #endif
      // облака: дрейфуют по долготе, отбрасывают тень в сторону от солнца
      vec2 cuv = vec2(guv.x + uCloudU, guv.y);
      float polar = 1.0 - 0.75 * smoothstep(0.82, 0.97, abs(vO.y));
      float cloud = cloudAt(cuv) * uCloudAmt * polar;
      float shadow = 0.0;
    #ifdef RELIEF
      vec2 sh = vec2(dot(L, T) / (6.2832 * cl), -dot(L, B) / 3.1416) * (0.0045 / max(mu, 0.22));
      shadow = smoothstep(0.32, 0.88, texture2D(uClouds, cuv + sh).r) * uCloudAmt * polar;
    #endif
      float dayF = smoothstep(-0.10, 0.20, mu);
      vec3 sunCol = mix(vec3(1.0, 0.46, 0.22), vec3(1.0, 0.97, 0.93), smoothstep(-0.04, 0.38, mu));
      float lam = clamp(dot(Nr, L) * 0.88 + 0.12, 0.0, 1.0) * smoothstep(-0.12, 0.08, mu);
      vec3 col = albedo * sunCol * lam * uExpo * (1.0 - 0.42 * shadow);
      // блик солнца на воде
      vec3 H = normalize(L + V);
      float nh = max(dot(N, H), 0.0), nv = max(dot(N, V), 0.0);
      float fres = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
      // блик солнца на воде; вблизи слабее — иначе озёра и заливы заливает белой пеленой
      float spec = pow(nh, 900.0) * 1.3 + pow(nh, 140.0) * 0.05;
      col += water * spec * (0.25 + fres) * mix(0.35, 1.0, uCloudAmt) * sunCol * smoothstep(0.0, 0.12, mu) * (1.0 - 0.85 * max(shadow, cloud));
      // облака поверх
      float clam = clamp(mu * 0.9 + 0.1, 0.0, 1.0) * smoothstep(-0.14, 0.1, mu);
      vec3 cloudCol = sunCol * clam * 1.02 + vec3(0.012, 0.018, 0.03);
      col = mix(col, cloudCol, cloud * 0.93);
      // огни городов на ночной стороне
      float li = aux.b;
      vec3 lc = mix(vec3(1.0, 0.50, 0.15), vec3(1.0, 0.87, 0.62), smoothstep(0.35, 0.95, li));
      col += lc * pow(li, 1.35) * uLightK * (1.0 - dayF) * (1.0 - 0.7 * cloud);
      col += albedo * vec3(0.012, 0.018, 0.034) * (1.0 - dayF);      // чуть-чуть лунного света
      // атмосфера: дымка к краю диска, закат у терминатора
      float haze = pow(1.0 - nv, 2.4);
      vec3 sky = mix(vec3(1.0, 0.42, 0.18), vec3(0.30, 0.55, 1.0), smoothstep(-0.02, 0.32, mu));
      float skyF = smoothstep(-0.18, 0.2, mu);
      col = mix(col, sky * skyF * 0.95, haze * 0.68 * skyF) + vec3(0.30, 0.52, 1.0) * 0.022 * skyF;
      col = 1.0 - exp(-col * 1.55);
      gl_FragColor = vec4(pow(col, vec3(1.0 / 2.2)), uOpacity);
    }`;
  const ATMO_VS = `varying vec3 vP; varying vec3 vC;
    void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vP = mv.xyz; vC = (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz; gl_Position = projectionMatrix * mv; }`;
  const ATMO_FS = `uniform vec3 uSun; uniform float uRa, uK;
    varying vec3 vP; varying vec3 vC;
    void main() {
      vec3 rd = normalize(vP), oc = -vC;
      float b = dot(oc, rd), disc = b * b - (dot(oc, oc) - uRa * uRa);
      if (disc <= 0.0) discard;
      float sq = sqrt(disc), t0 = max(-b - sq, 0.0), t1 = -b + sq;
      float dp = b * b - (dot(oc, oc) - 1.0);
      if (dp > 0.0) { float tp = -b - sqrt(dp); if (tp > 0.0) t1 = min(t1, tp); }
      if (t1 <= t0) discard;
      vec3 L = normalize(uSun);
      float ds = (t1 - t0) / float(NS);
      vec3 sum = vec3(0.0); float od = 0.0;
      for (int i = 0; i < NS; i++) {
        vec3 p = oc + rd * (t0 + (float(i) + 0.5) * ds);
        float r = length(p);
        float dens = exp(-max(r - 1.0, 0.0) / (uRa - 1.0) * 6.5);
        float smu = dot(p / r, L);
        float lit = smoothstep(-0.20, 0.10, smu);
        vec3 tint = mix(vec3(1.0, 0.40, 0.16), vec3(1.0), smoothstep(-0.04, 0.28, smu));
        od += dens * ds;
        sum += dens * ds * lit * tint * exp(-od * 5.0 * vec3(0.32, 0.55, 1.0));
      }
      float ct = dot(rd, L);
      vec3 col = sum * vec3(0.32, 0.56, 1.0) * (0.75 * (1.0 + ct * ct)) * uK;
      col += sum * vec3(1.0, 0.88, 0.72) * pow(max(ct, 0.0), 10.0) * uK * 0.7;
      col = 1.0 - exp(-col);
      gl_FragColor = vec4(pow(col, vec3(1.0 / 2.2)), 1.0);
    }`;

  function normCities(cities) {
    let list = [];
    if (!cities && allCities()) cities = cityOrder() || Object.keys(allCities());
    if (Array.isArray(cities)) list = cities.map((c) => (typeof c === 'string' ? cityOf(c) : c));
    else if (cities && typeof cities === 'object') list = Object.keys(cities).map((k) => Object.assign({}, cities[k], { id: k }));
    return list.filter((c) => c && typeof c.lat === 'number' && typeof c.lon === 'number').map((c) => ({ id: c.id, name: c.name || c.id, lat: c.lat, lon: c.lon, flag: c.flag || '', country: c.country || '' }));
  }

  /* ---------- сам глобус ---------- */
  function createGlobe(container, opts) {
    injectCss();
    opts = opts || {};
    const Q = QP[opts.quality || qualityName()];
    const interactive = opts.interactive !== false;
    const wrap = document.createElement('div');
    wrap.className = 'gl-wrap';
    const labels = document.createElement('div');
    labels.className = 'gl-labels';
    wrap.appendChild(labels);
    container.appendChild(wrap);

    let ctx;
    try { ctx = acquireCtx(); } catch (e) { wrap.remove(); throw e; }
    ctx.aniso = Q.aniso;
    const renderer = ctx.renderer, canvas = ctx.canvas;
    canvas.style.opacity = '0';
    wrap.insertBefore(canvas, labels);

    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(32, 1, 0.05, 200);
    const world = new THREE.Group();   // всё, что вращается вместе с Землёй
    scene.add(world);

    /* --- Земля: основа + плитки поверх, один и тот же шейдер --- */
    const blank = (v) => { const t = new THREE.DataTexture(new Uint8Array([v[0], v[1], v[2], 255]), 1, 1); t.needsUpdate = true; return t; };
    const black = blank([0, 0, 0]), ocean = blank([8, 22, 52]);
    const G = {   // общие для всех кусочков Земли
      uSun: { value: new THREE.Vector3(-0.5, 0.3, 0.8).normalize() }, uClouds: { value: black }, uCloudU: { value: 0 }, uCloudAmt: { value: 0 },
      uExpo: { value: 1.18 }, uLightK: { value: 1.7 },
    };
    const defines = {};
    if (Q.relief) defines.RELIEF = 1;
    if (Q.detail) defines.DETAIL = 1;
    const warm = warmEarth(ctx, defines);
    const FULL = new THREE.Vector4(0, 0, 1, 1);
    function earthMat(t, e) {
      // t — текстуры кусочка {d, a}, недостающие берём из основы; e — плитка (её прямоугольник) или null для основы
      const b = ctx.base || {};
      const rect = e ? e.info.rect : null;
      const R = rect ? new THREE.Vector4((rect[0] + 180) / 360, (90 - rect[3]) / 180, (rect[2] - rect[0]) / 360, (rect[3] - rect[1]) / 180) : FULL.clone();
      const ownD = !!(t && t.d), ownA = !!(t && t.a);
      const aImg = ownA && t.a.image ? t.a.image : null;
      const aw = ownA ? ((aImg && aImg.width) || 1024) : 4096, ah = ownA ? ((aImg && aImg.height) || 1024) : 2048;
      const spanX = ownA ? (rect[2] - rect[0]) * D2R : 2 * Math.PI, spanY = ownA ? (rect[3] - rect[1]) * D2R : Math.PI;
      const hRad = new THREE.Vector2(spanX / aw, spanY / ah);
      const relief = 0.016 * Math.pow(hRad.y / (Math.PI / 2048), 0.45);
      return new THREE.RawShaderMaterial({
        uniforms: Object.assign({}, G, {
          uDay: { value: ownD ? t.d : (b.day || ocean) }, uAux: { value: ownA ? t.a : (b.aux || black) },
          uXfD: { value: ownD ? FULL : R }, uXfA: { value: ownA ? FULL : R },
          uRect: { value: R }, uHStep: { value: new THREE.Vector2(1 / aw, 1 / ah) }, uHRad: { value: hRad }, uRelief: { value: relief },
          uOpacity: { value: 1 },
        }),
        defines, vertexShader: EARTH_VS, fragmentShader: EARTH_FS,
      });
    }
    const earth = new THREE.Mesh(sphereGeo(), earthMat(null, null));
    earth.renderOrder = -1;
    earth.visible = false;
    world.add(earth);
    let prevMesh = null;   // превью 512×256, пока грузится основа
    const atmoMat = new THREE.ShaderMaterial({
      uniforms: { uSun: G.uSun, uRa: { value: 1.045 }, uK: { value: 34 } }, defines: { NS: Q.atmoN },
      vertexShader: ATMO_VS, fragmentShader: ATMO_FS, side: THREE.BackSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const atmo = new THREE.Mesh(new THREE.SphereGeometry(1.045, 96, 48), atmoMat);
    atmo.renderOrder = 2;
    scene.add(atmo);

    // звёзды
    const stars = new THREE.Group();
    {
      const n = 2600, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
      let seed = 12345;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      for (let i = 0; i < n; i++) {
        const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - u * u);
        pos[i * 3] = r * Math.cos(a) * 60; pos[i * 3 + 1] = u * 60; pos[i * 3 + 2] = r * Math.sin(a) * 60;
        const b = Math.pow(rnd(), 2.2) * 0.85 + 0.12, w = rnd();
        col[i * 3] = b * (0.82 + 0.18 * w); col[i * 3 + 1] = b * 0.9; col[i * 3 + 2] = b * (1 - 0.12 * w);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      stars.add(new THREE.Points(geo, new THREE.PointsMaterial({ size: 1.5, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false })));
      scene.add(stars);
    }

    const S = {
      lat: 30, lon: 20, dist: opts.dist || 3.9, distT: opts.dist || 3.9, vLat: 0, vLon: 0, tilt: 0, heading: 0,
      minDist: opts.minDist || (Q.city ? 1.2 : 1.34), maxDist: 5.5, anim: null, disposed: false, W: 0, H: 0, fit: 1,
      current: opts.current || null, hoverCity: null, hoverRoute: null, sun: null, ready: false, shown: false,
    };

    /* --- города --- */
    let cities = normCities(opts.cities);
    const cityById = {};
    const dotTex = glowTexture('rgba(255,255,255,1)', 'rgba(120,200,255,.55)');
    const curTex = glowTexture('rgba(255,246,200,1)', 'rgba(255,200,60,.7)');
    const cityGroup = new THREE.Group();
    world.add(cityGroup);
    const disposables = [dotTex, curTex, black, ocean, earth.material, atmo.geometry, atmo.material];
    function pick(c) { if (opts.onPick) opts.onPick(c.id); }
    function buildCities() {
      cityGroup.children.forEach((s) => s.material.dispose());
      while (cityGroup.children.length) cityGroup.remove(cityGroup.children[0]);
      labels.innerHTML = '';
      for (const k in cityById) delete cityById[k];
      for (const c of cities) {
        c.v = ll2v(c.lat, c.lon, 1);
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: c.id === S.current ? curTex : dotTex, transparent: true, depthWrite: false, depthTest: false }));
        sp.position.copy(c.v).multiplyScalar(1.006);
        sp.renderOrder = 5;
        cityGroup.add(sp);
        c.sprite = sp;
        const el = document.createElement('div');
        el.className = 'gl-lab' + (c.id === S.current ? ' cur' : '');
        el.innerHTML = (c.flag ? '<span class="fl"></span>' : '') + '<span class="nm"></span>';
        if (c.flag) el.querySelector('.fl').textContent = c.flag;
        el.querySelector('.nm').textContent = c.name;
        el.dataset.city = c.id;
        if (interactive) el.addEventListener('click', (e) => { e.stopPropagation(); pick(c); });
        else el.style.pointerEvents = 'none';
        labels.appendChild(el);
        c.el = el; c.w = 0; c.h = 0;
        cityById[c.id] = c;
      }
    }

    /* --- маршруты: трубки тоньше при приближении (сдвиг вершин к оси в шейдере) --- */
    const routeGroup = new THREE.Group();
    world.add(routeGroup);
    let routes = [];
    const COL = { done: 0x62e08c, open: 0xffd24a, locked: 0x9fb2c9 };
    const planeGeo = planeGeometry();
    disposables.push(planeGeo);
    const tubeK = { value: 1 };
    function arcPoints(a, b, n, lift) {
      const va = ll2v(a.lat, a.lon), vb = ll2v(b.lat, b.lon);
      const ang = Math.max(1e-4, va.angleTo(vb)), s = Math.sin(ang);
      const h = lift !== undefined ? lift : Math.min(0.2, Math.max(0.012, ang * 0.1));
      const pts = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const p = va.clone().multiplyScalar(Math.sin((1 - t) * ang) / s).add(vb.clone().multiplyScalar(Math.sin(t * ang) / s)).normalize();
        pts.push(p.multiplyScalar(1.008 + h * Math.sin(Math.PI * t)));
      }
      return pts;
    }
    function tube(pts, radius, color, opacity) {
      const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), Math.max(4, (pts.length - 1) * 2), radius, 6, false);
      const m = new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity });
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uTubeK = tubeK; sh.uniforms.uTubeR = { value: radius };
        sh.vertexShader = 'uniform float uTubeK, uTubeR;\n' + sh.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = vec3(position) - normal * uTubeR * (1.0 - uTubeK);');
      };
      m.customProgramCacheKey = () => 'gl-tube';
      return new THREE.Mesh(geo, m);
    }
    function clearRoutes() {
      routeGroup.traverse((o) => { if (o.geometry && o.geometry !== planeGeo) o.geometry.dispose(); if (o.material) o.material.dispose(); });
      while (routeGroup.children.length) routeGroup.remove(routeGroup.children[0]);
    }
    function buildRoutes(list) {
      clearRoutes();
      const k = opts.lineScale || 1;
      routes = (list || []).map((r) => Object.assign({}, r, { src: r })).filter((r) => cityById[r.from] && cityById[r.to]);
      routes.forEach((r, ri) => {
        const a = cityById[r.from], b = cityById[r.to];
        const N = 48;
        r.pts = arcPoints(a, b, N, r.lift);
        r.curve = new THREE.CatmullRomCurve3(r.pts);
        const g = new THREE.Group();
        if (r.locked) {
          for (let i = 0; i < N; i += 4) g.add(tube(r.pts.slice(i, i + 3), 0.0028 * k, COL.locked, 0.8));
        } else {
          const m = tube(r.pts, (r.done ? 0.0036 : 0.0044) * k, r.done ? COL.done : COL.open, 1);
          g.add(m); r.tube = m;
          if (!r.done || r.plane) {
            const pl = new THREE.Mesh(planeGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
            const edge = new THREE.Mesh(planeGeo, new THREE.MeshBasicMaterial({ color: 0x10233f, side: THREE.DoubleSide }));
            edge.scale.set(1.22, 1.12, 1); edge.position.z = -0.02;
            pl.add(edge);
            pl.matrixAutoUpdate = false;
            g.add(pl); r.planeMesh = pl; r.phase = (ri * 0.37) % 1;
          }
        }
        routeGroup.add(g); r.group = g;
      });
    }
    const _f = new THREE.Vector3(), _u = new THREE.Vector3(), _r = new THREE.Vector3(), _p = new THREE.Vector3(), _m = new THREE.Matrix4(), _s = new THREE.Vector3();
    function placePlane(r, t, size) {
      t = Math.max(0, Math.min(1, t));
      r.curve.getPoint(t, _p);
      r.curve.getPoint(Math.min(1, t + 0.01), _f).sub(r.curve.getPoint(Math.max(0, t - 0.01), _r)).normalize();
      _u.copy(_p).normalize();
      _r.crossVectors(_f, _u).normalize();
      _u.crossVectors(_r, _f).normalize();
      _m.makeBasis(_r, _f, _u);
      _m.scale(_s.set(size, size, size));
      _m.setPosition(_p.addScaledVector(_u, size * 0.2));
      r.planeMesh.matrix.copy(_m);
      r.planeMesh.matrixWorldNeedsUpdate = true;
    }

    /* --- камера и размер --- */
    function resize(force) {
      const w = Math.max(1, wrap.clientWidth), h = Math.max(1, wrap.clientHeight);
      if (!force && w === S.W && h === S.H) return;
      S.W = w; S.H = h;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q.pr));
      renderer.setSize(w, h, false);
      cam.aspect = w / h;
      S.fit = w < h ? h / w : 1;   // на узком экране отодвигаем камеру, чтобы шар помещался
      cam.updateProjectionMatrix();
    }
    let ro = null;
    if (window.ResizeObserver) { ro = new ResizeObserver(() => resize()); ro.observe(wrap); }
    const onWinResize = () => resize();
    window.addEventListener('resize', onWinResize);

    const _qz = new THREE.Quaternion(), _e = new THREE.Euler(), _zAxis = new THREE.Vector3(0, 0, 1);
    function applyView() {
      _e.set(S.lat * D2R, (-S.lon - 90) * D2R, 0, 'XYZ');
      world.quaternion.setFromEuler(_e);
      if (S.heading) world.quaternion.premultiply(_qz.setFromAxisAngle(_zAxis, S.heading * D2R));
      stars.quaternion.copy(world.quaternion);
      const h = (S.dist - 1) * S.fit;
      cam.position.set(0, -Math.sin(S.tilt) * h, 1 + Math.cos(S.tilt) * h);
      cam.up.set(0, 1, 0);
      cam.lookAt(0, S.tilt ? 0.12 * Math.sin(S.tilt) * h : 0, 1);
      const near = clamp(h * 0.3, 0.0004, 0.05);
      if (Math.abs(near - cam.near) > near * 0.05) { cam.near = near; cam.updateProjectionMatrix(); }
      cam.updateMatrixWorld();
    }

    /* --- подписи и поиск под курсором --- */
    const _v = new THREE.Vector3();
    function project(v) {
      _v.copy(v).applyQuaternion(world.quaternion);
      const front = _v.dot(cam.position) > 1 + 0.03 * cam.position.length();   // точка на видимой стороне шара
      _v.project(cam);
      return { x: (_v.x * 0.5 + 0.5) * S.W, y: (-_v.y * 0.5 + 0.5) * S.H, front: front && _v.z < 1 };
    }
    function layoutLabels() {
      const placed = [];
      const order = cities.slice().sort((a, b) => (b.id === S.current) - (a.id === S.current));
      for (const c of order) {
        const p = project(c.v);
        c.sx = p.x; c.sy = p.y; c.front = p.front;
        const el = c.el;
        if (!p.front) { if (el.style.display !== 'none') el.style.display = 'none'; continue; }
        if (el.style.display === 'none') el.style.display = '';
        if (!c.w) { c.w = el.offsetWidth; c.h = el.offsetHeight; }
        const w = c.w, h = c.h, gap = 9;
        const cand = [[p.x + gap, p.y - h / 2], [p.x - gap - w, p.y - h / 2], [p.x - w / 2, p.y - gap - h], [p.x - w / 2, p.y + gap], [p.x + gap, p.y - h - 4], [p.x - gap - w, p.y + 4]];
        let best = cand[0];
        for (const q of cand) {
          let hit = false;
          for (const r of placed) if (q[0] < r[0] + r[2] + 3 && q[0] + w + 3 > r[0] && q[1] < r[1] + r[3] + 2 && q[1] + h + 2 > r[1]) { hit = true; break; }
          if (!hit) { best = q; break; }
        }
        placed.push([best[0], best[1], w, h]);
        placed.push([p.x - 6, p.y - 6, 12, 12]);
        el.style.transform = 'translate(' + best[0].toFixed(1) + 'px,' + best[1].toFixed(1) + 'px)';
      }
    }
    function cityAtScreen(x, y) {
      let best = null, bd = 24;
      for (const c of cities) { if (!c.front) continue; const d = Math.hypot(c.sx - x, c.sy - y); if (d < bd) { bd = d; best = c; } }
      return best;
    }
    function routeAtScreen(x, y) {
      let best = null, bd = 12;
      for (const r of routes) {
        for (let i = 0; i < r.pts.length; i += 2) {
          const p = project(r.pts[i]);
          if (!p.front) continue;
          const d = Math.hypot(p.x - x, p.y - y);
          if (d < bd) { bd = d; best = r; }
        }
      }
      return best;
    }

    /* --- мышь и пальцы --- */
    const ptrs = new Map();
    let moved = 0, pinch0 = 0, lastMoveT = 0;
    // точка под пальцем едет вместе с пальцем: градусов на пиксель = 57,3 / радиус шара в пикселях
    const degPerPx = () => 57.3 / Math.max(40, (S.H / 2) * Math.tan(Math.asin(1 / Math.max(1.0001, cam.position.length()))) / Math.tan(16 * D2R));
    function onDown(e) {
      if (!interactive) return;
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* не страшно */ }
      moved = 0; S.vLat = S.vLon = 0; S.anim = null;
      wrap.classList.add('drag');
      if (ptrs.size === 2) { const a = [...ptrs.values()]; pinch0 = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y); }
    }
    function onMove(e) {
      if (!interactive) return;
      const rect = canvas.getBoundingClientRect();
      const p = ptrs.get(e.pointerId);
      if (!p) {
        if (e.pointerType === 'mouse') {
          const c = cityAtScreen(e.clientX - rect.left, e.clientY - rect.top);
          const r = c ? null : routeAtScreen(e.clientX - rect.left, e.clientY - rect.top);
          S.hoverCity = c; S.hoverRoute = r;
          wrap.classList.toggle('hot', !!((c && opts.onPick) || (r && opts.onRoute)));
        }
        return;
      }
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (ptrs.size === 2) {
        const a = [...ptrs.values()];
        const d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
        if (pinch0 > 0) S.distT = S.dist = clamp(1 + (S.dist - 1) * pinch0 / Math.max(1, d), S.minDist, S.maxDist);
        pinch0 = d; moved += 10;
        return;
      }
      moved += Math.abs(dx) + Math.abs(dy);
      const k = degPerPx();
      const now = performance.now(), dt = Math.max(0.008, (now - lastMoveT) / 1000);
      lastMoveT = now;
      S.lon -= dx * k; S.lat = Math.max(-85, Math.min(85, S.lat + dy * k));
      S.vLon = S.vLon * 0.5 + (-dx * k / dt) * 0.5; S.vLat = S.vLat * 0.5 + (dy * k / dt) * 0.5;
    }
    function onUp(e) {
      if (!interactive) return;
      const had = ptrs.delete(e.pointerId);
      if (ptrs.size === 0) wrap.classList.remove('drag');
      if (ptrs.size < 2) pinch0 = 0;
      if (!had) return;
      if (performance.now() - lastMoveT > 120) { S.vLat = S.vLon = 0; }
      S.vLon = Math.max(-240, Math.min(240, S.vLon)); S.vLat = Math.max(-240, Math.min(240, S.vLat));
      if (moved < 7 && e.type === 'pointerup') {
        const rect = canvas.getBoundingClientRect();
        const x = e.clientX - rect.left, y = e.clientY - rect.top;
        const c = cityAtScreen(x, y);
        if (c) { pick(c); return; }
        const r = routeAtScreen(x, y);
        if (r && opts.onRoute) opts.onRoute(r.src);
      }
    }
    function onWheel(e) {
      if (!interactive) return;
      e.preventDefault();
      if (S.anim) { S.anim.dist1 = 0; }
      const k = Math.pow(1.0018, clamp(e.deltaY, -120, 120));   // колёсико и тачпад: плавный шаг
      S.distT = clamp(1 + (S.distT - 1) * k, S.minDist, S.maxDist);
    }
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    /* --- основа и превью --- */
    function useBase() {
      const b = ctx.base;
      const u = earth.material.uniforms;
      u.uDay.value = b.day; u.uAux.value = b.aux;
      G.uClouds.value = b.clouds;
      earth.visible = true;
      S.ready = true;
      if (prevMesh) prevMesh.userData.fade = true;
    }
    function startBase() {
      if (ctx.base) { useBase(); return; }
      loadBase().then((imgs) => { if (!S.disposed) ensureBase(ctx, imgs); }).catch((e) => console.warn('Глобус: нет текстуры Земли', e));
      // если основа задерживается (первая загрузка по сети) — сначала показываем маленький снимок
      setTimeout(() => {
        if (S.disposed || ctx.base) return;
        loadPreview().then(async (im) => {
          while (!warm.poll() && !S.disposed) await new Promise((r) => setTimeout(r, 50));
          if (S.disposed || ctx.base || prevMesh) return;
          if (!ctx.prev) { ctx.prev = texFrom(ctx, im, 'day', true); ctx.prev.anisotropy = 1; }
          const m = earthMat(null, null);
          m.uniforms.uDay.value = ctx.prev;
          m.transparent = true;
          prevMesh = new THREE.Mesh(sphereGeo(), m);
          prevMesh.renderOrder = 1;
          world.add(prevMesh);
          S.shown = true;
          canvas.style.opacity = '1';
        }).catch(() => {});
      }, 220);
    }

    /* --- плитки: выбор по масштабу и видимой области --- */
    const patches = new Map();   // key → mesh этого глобуса
    const _ray = new THREE.Vector3(), _o = new THREE.Vector3(), _camE = new THREE.Vector3(), _iq = new THREE.Quaternion();
    let lodN = 0, wantSet = new Set();
    function viewCap() {
      // угловой радиус видимой части шара вокруг точки в центре экрана
      const camD = cam.position.length(), horizon = Math.acos(clamp(1 / camD, -1, 1));
      let maxA = 0;
      _iq.copy(world.quaternion).invert();
      const cz = _o.copy(cam.position).normalize().z;
      for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 1], [0, -1], [-1, 0], [1, 0]]) {
        _ray.set(x, y, 0.5).unproject(cam).sub(cam.position).normalize();
        const o = cam.position, b = o.dot(_ray), c = o.lengthSq() - 1, disc = b * b - c;
        if (disc < 0) { maxA = Math.max(maxA, horizon + Math.acos(clamp(cz, -1, 1))); continue; }
        const t = -b - Math.sqrt(disc);
        _p.copy(o).addScaledVector(_ray, t);
        maxA = Math.max(maxA, Math.acos(clamp(_p.z, -1, 1)));
      }
      return maxA;
    }
    function lodUpdate() {
      if (!ctx.base) return;
      // пикселей экрана на радиан поверхности на расстоянии 1 от камеры
      const kPx = (S.H * renderer.getPixelRatio() / 2) / Math.tan(cam.fov / 2 * D2R);
      const camE = _camE.copy(cam.position).applyQuaternion(_iq.copy(world.quaternion).invert());
      const camD = camE.length(), horizon = Math.acos(clamp(1 / camD, -1, 1));
      const near = Math.max(1e-3, camD - 1);
      let top = kPx / near > 652 * 1.9 ? (kPx / near > 1304 * 1.9 ? 2 : 1) : 0;
      top = Math.min(top, Q.maxLevel, opts.maxLevel === undefined ? 9 : opts.maxLevel);
      const want = [];
      if (top > 0) {
        const cap = viewCap() + 0.02;
        const ce = ll2v(S.lat, S.lon), cdir = _ray.copy(camE).normalize();
        const consider = (key, need) => {
          const inf = infoFor(key); if (!inf) return;
          if (ce.angleTo(inf.cv) > cap + inf.rad || cdir.angleTo(inf.cv) > horizon + inf.rad) return;   // за краем экрана или за горизонтом
          const d = Math.max(near, camE.distanceTo(inf.cv) - inf.rad);   // до ближней точки плитки
          if (kPx / d > need) want.push([inf, d]);
        };
        for (let lv = 1; lv <= top; lv++) { const L = TILE_LV[lv]; for (let y = 0; y < L.rows; y++) for (let x = 0; x < L.cols; x++) consider(lv + '/' + x + '/' + y, (lv === 1 ? 652 : 1304) * 1.9); }
        if (Q.city && opts.maxLevel === undefined && top >= 2) for (const id of CITY_PATCH) consider('c/' + id, 2608 * 1.3);
      }
      want.sort((a, b) => a[1] - b[1]);
      if (want.length > Q.maxTiles - 2) want.length = Q.maxTiles - 2;
      want.sort((a, b) => (a[0].lv - b[0].lv) || (a[1] - b[1]));
      wantSet = new Set(want.map((w) => w[0].key));
      const now = performance.now();
      for (const [inf] of want) {
        let e = ctx.tiles.get(inf.key);
        if (!e || e.gone) {
          if (ctx.loading >= 3) continue;
          e = requestTile(ctx, inf);
        }
        e.used = now;
      }
      trimTiles(ctx, Q.maxTiles, wantSet);
      // свои меши: добавить готовые, спрятать ненужные, убрать выгруженные
      for (const [key, mesh] of patches) {
        const e = mesh.userData.entry;
        if (e.gone || !ctx.tiles.has(key)) { world.remove(mesh); mesh.material.dispose(); patches.delete(key); continue; }
        mesh.visible = wantSet.has(key);
      }
      for (const key of wantSet) {
        const e = ctx.tiles.get(key);
        if (!e || e.state !== 'ready' || patches.has(key)) continue;
        const inf = e.info, rect = e.rect || inf.rect;
        if (e.rect && e.rect !== inf.rect) inf.rect = e.rect;
        const m = earthMat(e.tex, e);
        m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2 * inf.lv;
        m.transparent = true; m.uniforms.uOpacity.value = 0;
        const mesh = new THREE.Mesh(patchGeo(rect, inf.seg, key), m);
        mesh.renderOrder = -1 - inf.lv;
        mesh.userData = { entry: e, fade: 0 };
        world.add(mesh);
        patches.set(key, mesh);
      }
    }

    /* --- солнце --- */
    const STUDIO_SUN = new THREE.Vector3(-0.52, 0.34, 0.78).normalize();
    const _sun = new THREE.Vector3();
    function updateSun() {
      if (S.sun) {
        _sun.copy(ll2v(S.sun.lat, S.sun.lon)).applyQuaternion(world.quaternion).transformDirection(cam.matrixWorldInverse);
      } else _sun.copy(STUDIO_SUN);
      G.uSun.value.copy(_sun);
    }

    /* --- кадр --- */
    let last = performance.now(), raf = 0, clock = 0, gone = 0;
    const ftimes = [];
    function frame(now) {
      if (S.disposed) return;
      raf = requestAnimationFrame(frame);
      const fs0 = performance.now();
      if (!wrap.isConnected) { if (++gone > 30) api.dispose(); return; }   // экран убрали без dispose — освобождаем сами
      gone = 0;
      const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
      last = now; clock += dt;
      resize();
      pumpUploads(ctx, Q.upMs);
      if (ctx.base && !S.ready && warm.poll()) useBase();
      if (S.anim) {
        const a = S.anim;
        a.t = Math.min(1, a.t + dt / a.dur);
        const e = a.t < 0.5 ? 4 * a.t * a.t * a.t : 1 - Math.pow(-2 * a.t + 2, 3) / 2;
        S.lat = a.lat0 + (a.lat1 - a.lat0) * e; S.lon = a.lon0 + a.dLon * e;
        if (a.dist1) S.dist = S.distT = a.dist0 + (a.dist1 - a.dist0) * e;
        if (a.t >= 1) S.anim = null;
      } else if (ptrs.size === 0 && (Math.abs(S.vLon) > 0.01 || Math.abs(S.vLat) > 0.01)) {
        S.lon += S.vLon * dt; S.lat = Math.max(-85, Math.min(85, S.lat + S.vLat * dt));
        const damp = Math.exp(-2.6 * dt);
        S.vLon *= damp; S.vLat *= damp;
      } else if (opts.autoRotate && ptrs.size === 0) S.lon += opts.autoRotate * dt;
      if (Math.abs(S.distT - S.dist) > 1e-5) S.dist += (S.distT - S.dist) * (1 - Math.exp(-dt * 9));
      if (S.lon > 180) S.lon -= 360; if (S.lon < -180) S.lon += 360;
      if (opts.onFrame) opts.onFrame(dt, api);
      if (S.disposed) return;
      applyView();
      world.updateMatrixWorld(true);
      updateSun();
      if (S.ready && ((++lodN) % 6 === 1)) lodUpdate();
      // проявление новых плиток и уход превью
      for (const mesh of patches.values()) {
        const u = mesh.material.uniforms.uOpacity;
        if (u.value < 1) { u.value = Math.min(1, u.value + dt / 0.45); if (u.value >= 1) mesh.material.transparent = false; }
      }
      if (prevMesh && prevMesh.userData.fade) {
        const u = prevMesh.material.uniforms.uOpacity;
        u.value -= dt / 0.5;
        if (u.value <= 0) { world.remove(prevMesh); prevMesh.material.dispose(); prevMesh = null; }
      }
      if (S.ready && !S.shown) { S.shown = true; canvas.style.opacity = '1'; }
      // облака дрейфуют; вблизи их становится меньше, чтобы было видно землю
      const camD = cam.position.length(), h = camD - 1;
      G.uCloudU.value = (clock * 0.0006) % 1;
      G.uCloudAmt.value = 0.06 + 0.94 * smooth((camD - 1.35) / 1.4);
      // размеры точек, трубок и самолётиков следуют за масштабом, чтобы не разрастались вблизи
      const zk = clamp(Math.pow(h / 2.9, 0.9), 0.03, 1.25);
      tubeK.value = Math.min(1, zk * 1.1);
      for (const c of cities) {
        const cur = c.id === S.current, hov = S.hoverCity === c;
        const pulse = cur ? 1 + 0.18 * Math.sin(clock * 4) : 1;
        const s = (cur ? 0.085 : 0.06) * (hov ? 1.3 : 1) * pulse * Math.max(0.04, zk);
        c.sprite.scale.set(s, s, 1);
      }
      layoutLabels();
      for (const c of cities) c.sprite.visible = !!c.front;
      for (const r of routes) {
        if (r.planeMesh && r.auto !== false) {
          const t = (clock / (r.period || 7) + r.phase) % 1.15;
          r.planeMesh.visible = t <= 1;
          if (t <= 1) placePlane(r, t, 0.03 * Math.max(0.12, zk) * (opts.planeScale || 1));
        }
        if (r.tube) r.tube.material.color.setHex(S.hoverRoute === r && opts.onRoute ? 0xffffff : (r.done ? COL.done : COL.open));
      }
      renderer.render(scene, cam);
      if (ftimes.length < 600) ftimes.push(Math.round((performance.now() - fs0) * 10) / 10);
    }

    const api = {
      el: wrap,
      /* плавно повернуть глобус к городу (или к точке {lat, lon}) */
      focus(target, o) {
        const c = typeof target === 'string' ? cityById[target] || cityOf(target) : target;
        if (!c) return;
        o = o || {};
        const dLon = ((c.lon - S.lon + 540) % 360) - 180;
        S.vLat = S.vLon = 0;
        if (o.instant) { S.lat = c.lat; S.lon = c.lon; if (o.dist) S.dist = S.distT = o.dist; S.anim = null; return; }
        S.anim = { t: 0, dur: o.dur || 0.9, lat0: S.lat, lat1: Math.max(-85, Math.min(85, c.lat)), lon0: S.lon, dLon, dist0: S.dist, dist1: o.dist || 0 };
      },
      setRoutes(r) { buildRoutes(r || []); },
      setCurrent(id) { S.current = id; for (const c of cities) { c.sprite.material.map = c.id === id ? curTex : dotTex; c.el.classList.toggle('cur', c.id === id); c.w = 0; } },
      setCities(list) { const rs = routes.map((r) => r.src); cities = normCities(list); buildCities(); buildRoutes(rs); },
      view() { return { lat: S.lat, lon: S.lon, dist: S.dist, tilt: S.tilt, heading: S.heading }; },
      setView(lat, lon, dist) { S.lat = lat; S.lon = lon; if (dist) S.dist = S.distT = dist; S.anim = null; S.vLat = S.vLon = 0; },
      /* солнце: {lat, lon} — точка, где оно в зените; null — «студийный» свет, лицевая сторона всегда днём */
      setSun(s) { S.sun = s && typeof s.lat === 'number' ? { lat: s.lat, lon: s.lon } : null; },
      /* наклон камеры (радианы) и поворот карты (курс вверх экрана, градусы) — для перелёта */
      setCamera(o) { if (o.tilt !== undefined) S.tilt = o.tilt; if (o.heading !== undefined) S.heading = o.heading; },
      showLabels(on) { labels.style.opacity = on ? '1' : '0'; },
      ready() { return S.ready; },
      stats() { return { ready: S.ready, tiles: [...patches.keys()].filter((k) => patches.get(k).visible), gpuTiles: ctx.tiles.size, loading: ctx.loading, uploads: ctx.uploads.length, quality: Q === QP.low ? 'low' : Q === QP.medium ? 'medium' : 'high', pr: renderer.getPixelRatio(), calls: renderer.info.render.calls, frameMs: ftimes.slice(0, 12), slowFrames: ftimes.filter((x) => x > 20) }; },
      _routes() { return routes; },
      _placePlane: placePlane,
      /* заранее подгрузить плитки (например, окрестности города прилёта перед снижением) и не выгружать их ~40 с */
      _preload(keys) {
        if (!Q.city) return;
        for (const key of keys) {
          if (key.startsWith('c/') && !CITY_PATCH.includes(key.slice(2))) continue;
          const inf = infoFor(key); if (!inf) continue;
          let e = ctx.tiles.get(key);
          if (!e || e.gone) e = requestTile(ctx, inf);
          e.used = performance.now() + 40000;
        }
      },
      dispose() {
        if (S.disposed) return;
        S.disposed = true;
        cancelAnimationFrame(raf);
        window.removeEventListener('resize', onWinResize);
        if (ro) ro.disconnect();
        canvas.removeEventListener('pointerdown', onDown);
        canvas.removeEventListener('pointermove', onMove);
        canvas.removeEventListener('pointerup', onUp);
        canvas.removeEventListener('pointercancel', onUp);
        canvas.removeEventListener('wheel', onWheel);
        clearRoutes();
        cityGroup.children.forEach((s) => s.material.dispose());
        stars.children.forEach((s) => { s.geometry.dispose(); s.material.dispose(); });
        for (const mesh of patches.values()) mesh.material.dispose();
        patches.clear();
        if (prevMesh) prevMesh.material.dispose();
        disposables.forEach((d) => d.dispose());
        renderer.renderLists.dispose();
        canvas.style.opacity = '0';
        releaseCtx(ctx);
        wrap.remove();
      },
    };

    buildCities();
    buildRoutes(opts.routes || []);
    resize(true);
    const start = (S.current && cityById[S.current]) || cities[0];
    if (start) { S.lat = Math.max(-60, Math.min(60, start.lat)); S.lon = start.lon; }
    applyView();
    startBase();
    raf = requestAnimationFrame(frame);
    return api;
  }

  /* Globe.mount(containerEl, { cities, current, routes: [{from,to,done,locked}], onPick(cityId), onRoute(route) })
     → { focus(cityId), setRoutes(r), setCurrent(cityId), setCities(list), setSun({lat,lon}|null), ready(), dispose() } */
  function mount(container, opts) {
    return createGlobe(container, opts || {});
  }

  /* ---------- экран перелёта ----------
     Globe.cruise(overlayEl, { from, to, aircraft, duration?, hold?, hours?, depHours?, onDone }) → { skip(), setStatus(text), dispose(), distanceKm, hours, duration }
     hold: true — экран не закрывается сам после onDone (его закрывает вызвавший через dispose).
     hours / depHours — местное время прилёта и вылета: по ним стоит солнце (прилёт ночью — садимся на ночную сторону с огнями).
     Сцена: взлёт — камера низко над городом вылета смотрит вперёд по курсу и набирает высоту; перелёт по дуге;
     снижение — камера опускается и наклоняется к горизонту над городом прилёта, затем всё уходит в дымку цвета неба
     этого города, и игра проявляет город из той же дымки (без чёрного кадра). */
  function cruise(overlay, o) {
    injectCss();
    o = o || {};
    const A = cityOf(o.from), B = cityOf(o.to);
    if (!A || !B) throw new Error('Globe.cruise: неизвестный город');
    A.id = A.id || (typeof o.from === 'string' ? o.from : 'from'); B.id = B.id || (typeof o.to === 'string' ? o.to : 'to');
    const acDef = acDefOf(o.aircraft);
    const km = distanceKm(A, B), hours = km / cruiseKmh(acDef);
    const dur = o.duration || (15 + Math.min(1, km / 9000) * 10);     // 15–25 секунд
    const ang = km / R_KM;

    const root = document.createElement('div');
    root.className = 'gl-cruise';
    root.innerHTML = `<div class="gl-globe" style="position:absolute;inset:0"></div>
      <div class="gl-haze"></div>
      <div class="gl-card">
        <div class="gl-route"><span class="a"></span><i>✈</i><span class="b"></span></div>
        <div class="gl-facts"><span>Расстояние: <b class="km"></b></span><span>В пути: <b class="tm"></b></span><span class="acw">Самолёт: <b class="ac"></b></span></div>
        <div class="gl-under"></div>
        <div class="gl-bar"><div></div></div>
      </div>
      <div class="gl-status"></div>
      <button class="gl-skip" type="button">Пропустить ▶</button>`;
    overlay.appendChild(root);
    const q = (s) => root.querySelector(s);
    q('.a').textContent = (A.flag ? A.flag + ' ' : '') + (A.name || '');
    q('.b').textContent = (B.flag ? B.flag + ' ' : '') + (B.name || '');
    q('.km').textContent = fmtKm(km);
    q('.tm').textContent = fmtHours(hours);
    if (acDef) q('.ac').textContent = (acDef.short || acDef.name || '') + ' · ' + Math.round(cruiseKmh(acDef)) + ' км/ч'; else q('.acw').style.display = 'none';

    // время суток на вылете и прилёте (если игра их не передала — спрашиваем у неё сами)
    let depH = typeof o.depHours === 'number' ? o.depHours : null, arrH = typeof o.hours === 'number' ? o.hours : null;
    try {
      const gm = window.game;
      if (depH === null && gm && gm.world && gm.world.cityId === A.id && typeof gm.world.hours === 'number') depH = gm.world.hours;
      if (arrH === null && gm && gm.arrivalHours && allCities() && allCities()[A.id] && allCities()[B.id]) arrH = gm.arrivalHours(A.id, B.id);
    } catch (e) { /* без времени — солнце над самолётом */ }
    const DECL = 12;
    const sunLon = (lon, h) => lon - (h - 12) * 15;
    const s0 = depH !== null ? sunLon(A.lon, depH) : null, s1 = arrH !== null ? sunLon(B.lon, arrH) : null;
    // цвет дымки в конце — цвет горизонта города прилёта: берём у загруженного города, иначе считаем как js/world.js (setTime)
    const skyAt = (h) => {
      const e = Math.sin(Math.sin((h - 6) / 12 * Math.PI) * 58 * D2R);
      const day = clamp((e + 0.08) / 0.3, 0, 1), golden = clamp(1 - Math.abs(e - 0.08) / 0.22, 0, 1), night = 1 - clamp((e + 0.12) / 0.2, 0, 1);
      return new THREE.Color(0.72, 0.8, 0.9).lerp(new THREE.Color(0.95, 0.62, 0.42), golden * 0.8).multiplyScalar(0.1 + day * 0.9).lerp(new THREE.Color(0.06, 0.07, 0.12), night * 0.9);
    };
    let hazeEnd = null;
    const arrivalSky = () => {
      if (hazeEnd) return hazeEnd;
      let c = null;
      try { const w = window.game && window.game.world; if (w && w.cityId === B.id && w.U && w.U.uFogCol) c = w.U.uFogCol.value.clone(); } catch (e) { /* города ещё нет */ }
      if (!c && arrH !== null) c = skyAt(arrH);
      hazeEnd = c ? c.getStyle() : '#c8dbee';
      return hazeEnd;
    };
    const haze = q('.gl-haze');
    let bg0 = '#03070f';
    try { const c = getComputedStyle(overlay).backgroundColor; if (c && c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') bg0 = c; } catch (e) { /* по умолчанию */ }
    haze.style.background = bg0; haze.style.opacity = '1';
    let hazeOp = 1, hazeCol = bg0;
    const setHaze = (op, col) => {
      if (col !== hazeCol) { hazeCol = col; haze.style.background = col; }
      if (Math.abs(op - hazeOp) > 0.004 || (op === 0) !== (hazeOp === 0) || (op === 1) !== (hazeOp === 1)) { hazeOp = op; haze.style.opacity = op.toFixed(3); }
    };

    const st = { t: 0, done: false, finished: false, disposed: false, underT: 0, started: false, wait: 0, fade0: 0, ff: 0 };
    const dist = Math.max(2.0, Math.min(3.4, 1.85 + ang * 0.75));
    const dLow = 1.12, tiltUp = 0.62, tiltDown = 0.86;
    const brgEnd = bearing(gcPoint(A, B, 0.985), B);
    let globe = null;
    const handle = {
      el: root,
      /* «Пропустить»: не обрываем, а быстро доигрываем снижение (≈1,6 с) */
      skip() { if (st.done || st.ff) return; st.ff = Math.max(1 / dur, (1 - st.t) / 1.6); q('.gl-skip').style.display = 'none'; if (!globe) { st.done = true; q('.gl-bar div').style.width = '100%'; finish(); } },
      setStatus(text) { q('.gl-status').textContent = text || ''; },
      dispose() { if (st.disposed) return; st.disposed = true; st.done = true; if (globe) globe.dispose(); root.remove(); },
      distanceKm: km, hours, duration: dur,
    };
    function finish() {
      if (st.finished) return;
      st.finished = true;
      // фон слоя перелёта — цвет дымки: когда игра уберёт глобус и начнёт проявлять город, чёрного кадра не будет
      overlay.style.background = arrivalSky();
      if (!o.hold) handle.dispose();
      if (o.onDone) o.onDone();
    }
    const tick = (dt, g) => {
      if (st.done) return;
      if (!st.started) {
        st.wait += dt;
        if ((g.ready && g.ready()) || !g.ready || st.wait > 2.5) st.started = true;
      }
      if (st.started) {
        st.fade0 = Math.min(1, st.fade0 + dt / 0.9);
        st.t = Math.min(1, st.t + dt * (st.ff || 1 / dur));
      }
      const t = st.t;
      const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;   // разгон в начале, торможение в конце
      const up = smooth(t / 0.16), down = smooth((t - 0.8) / 0.2);
      const cruiseD = dist + 0.25 * Math.sin(Math.PI * e) * Math.min(1, ang);
      const d = dLow + (cruiseD - dLow) * up * (1 - down);
      const tilt = tiltUp * (1 - up) + tiltDown * down;
      const r = g._routes()[0];
      if (r && r.planeMesh) {
        g._placePlane(r, e, 0.034 * (d - 1) / 1.6);
        if (r.tube) r.tube.geometry.setDrawRange(0, Math.floor(r.tube.geometry.index.count * e / 36) * 36);
      }
      const p = gcPoint(A, B, e);
      const hd = e < 0.985 ? bearing(p, B) : brgEnd;
      g.setView(Math.max(-80, Math.min(80, p.lat)), p.lon, d);
      if (g.setCamera) g.setCamera({ tilt, heading: hd * clamp(tilt / 0.5, 0, 1) });
      if (g.setSun) g.setSun(s0 !== null && s1 !== null ? { lat: DECL, lon: s0 + (((s1 - s0 + 540) % 360) - 180) * e } : null);
      // дымка: в начале — из цвета затемнения, в конце — в цвет неба города прилёта
      const endF = smooth((t - 0.9) / 0.1);
      if (endF > 0) setHaze(endF, arrivalSky()); else setHaze(1 - smooth(st.fade0), bg0);
      q('.gl-bar div').style.width = (e * 100).toFixed(1) + '%';
      st.underT -= dt;
      if (st.underT <= 0) {
        st.underT = 0.35;
        const pl = placeAt(p.lat, p.lon);
        q('.gl-under').textContent = (t < 0.14 ? 'Набираем высоту' : t > 0.82 ? 'Снижаемся' : (pl.land ? 'Летим над страной: ' : 'Под нами ') + pl.name) + ' · осталось ' + fmtHours(hours * (1 - e));
      }
      if (t >= 1) { st.done = true; q('.gl-under').textContent = 'Прилетели! ' + (B.name || ''); q('.gl-skip').style.display = 'none'; finish(); }
    };
    try {
      const lift = Math.min(0.1, Math.max(0.01, ang * 0.06));
      globe = createGlobe(q('.gl-globe'), {
        cities: [A, B], current: B.id, interactive: false, dist: dLow, lineScale: (dist - 1) / 2.1, onFrame: tick,
        routes: [{ from: A.id, to: B.id, plane: true, auto: false, lift }, { from: A.id, to: B.id, locked: true, lift }],
      });
      globe.setView(A.lat, A.lon, dLow);
      setTimeout(() => { if (!st.disposed && globe) globe._preload(['c/' + B.id]); }, 1500);
    } catch (err) {
      // нет WebGL — тот же экран без шара, только с полосой прогресса
      globe = null;
      let last = performance.now();
      const fake = { _routes: () => [], _placePlane() {}, setView() {} };
      const loop = (now) => { if (st.disposed || st.done) return; tick(Math.min(0.05, (now - last) / 1000), fake); last = now; requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    }
    q('.gl-skip').addEventListener('click', () => handle.skip());
    return handle;
  }

  window.Globe = {
    mount, cruise, distanceKm, bearing, prefetch,
    cruiseKmh, flightHours, placeAt, greatCircle: gcPoint, formatKm: fmtKm, formatHours: fmtHours,
  };
})();
