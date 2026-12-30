/* Над городом — глобус: Земля с городами, маршрутами и экран перелёта между городами.
   Очертания стран — data/earth.js (Natural Earth 1:110m, общественное достояние). Внешних картинок нет. */
'use strict';

(function () {
  const D2R = Math.PI / 180;
  const R_KM = 6371;
  const OCEAN = '#1f5f9e';
  // CITIES и AIRCRAFT объявлены через const в config.js — в window их нет
  const allCities = () => (typeof CITIES !== 'undefined' ? CITIES : (window.CITIES || null));
  const allAircraft = () => (typeof AIRCRAFT !== 'undefined' ? AIRCRAFT : (window.AIRCRAFT || null));
  const cityOrder = () => (typeof CITY_ORDER !== 'undefined' ? CITY_ORDER : (window.CITY_ORDER || null));
  const acDefOf = (a) => (typeof a === 'string' ? (allAircraft() || {})[a] : a);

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

  /* ---------- страны и океаны ---------- */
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

  /* ---------- текстура Земли (рисуется один раз) ---------- */
  let earthCanvas = null;
  const LAND = ['#5fa45a', '#6aae5e', '#78b262', '#8ab866', '#9dbf6c', '#b3c274', '#c6c07a', '#7fa860', '#56985a'];
  const ICE = '#eef3f6';
  function buildEarthCanvas() {
    if (earthCanvas) return earthCanvas;
    const small = Math.min(window.innerWidth, window.innerHeight) < 600;
    const W = small ? 2048 : 4096, H = W / 2;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    g.fillStyle = OCEAN;
    g.fillRect(0, 0, W, H);
    const X = (lon) => (lon + 180) / 360 * W, Y = (lat) => (90 - lat) / 180 * H;
    const list = loadCountries();
    const shifts = (c) => (c.box[0] < -180 ? [0, 360] : c.box[2] > 180 ? [0, -360] : [0]);
    g.lineJoin = 'round';
    list.forEach((c, ci) => {
      const icy = c.name === 'Антарктида' || c.name === 'Гренландия';
      g.fillStyle = icy ? ICE : LAND[(ci * 7 + c.name.length * 3) % LAND.length];
      for (const dx of shifts(c)) {
        g.beginPath();
        for (const r of c.rings) {
          for (let i = 0; i < r.length; i += 2) { const x = X(r[i] + dx), y = Y(r[i + 1]); if (i) g.lineTo(x, y); else g.moveTo(x, y); }
          g.closePath();
        }
        g.fill('evenodd');
      }
    });
    // границы и берега; отрезки по линии перемены дат и по нижнему краю не рисуем, чтобы не было шва
    g.strokeStyle = 'rgba(255,255,255,0.55)';
    g.lineWidth = W / 4096 * 2.2;
    g.beginPath();
    const onSeam = (lon) => Math.abs(Math.abs(lon) - 180) < 0.1;
    for (const c of list) for (const dx of shifts(c)) for (const r of c.rings) {
      const n = r.length;
      for (let i = 0; i < n; i += 2) {
        const j = (i + 2) % n;
        const seam = (onSeam(r[i]) && onSeam(r[j])) || (r[i + 1] < -85 && r[j + 1] < -85) || Math.abs(r[i] - r[j]) > 180;
        if (seam) continue;
        g.moveTo(X(r[i] + dx), Y(r[i + 1])); g.lineTo(X(r[j] + dx), Y(r[j + 1]));
      }
    }
    g.stroke();
    // южнее данных — лёд Антарктиды до самого полюса
    g.fillStyle = ICE;
    g.fillRect(0, Y(-85.5), W, H);
    earthCanvas = cv;
    return cv;
  }

  /* ---------- стили подписей и экрана перелёта ---------- */
  function injectCss() {
    if (document.getElementById('globe-css')) return;
    const st = document.createElement('style');
    st.id = 'globe-css';
    st.textContent = `
      .gl-wrap{position:relative;overflow:hidden;width:100%;height:100%;min-height:120px;touch-action:none;user-select:none;-webkit-user-select:none;
        background:radial-gradient(120% 90% at 50% 45%,#10233f 0%,#081326 55%,#03070f 100%)}
      .gl-wrap canvas{position:absolute;inset:0;width:100%;height:100%;display:block;cursor:grab}
      .gl-wrap.drag canvas{cursor:grabbing}
      .gl-wrap.hot canvas{cursor:pointer}
      .gl-labels{position:absolute;inset:0;pointer-events:none}
      .gl-lab{position:absolute;left:0;top:0;white-space:nowrap;padding:3px 9px 3px 7px;border-radius:999px;font:700 13px/1.25 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;
        color:#fff;background:rgba(6,14,28,.74);border:1px solid rgba(255,255,255,.22);pointer-events:auto;cursor:pointer;will-change:transform;transition:background .2s}
      .gl-lab:hover{background:rgba(20,44,80,.94)}
      .gl-lab.cur{background:#ffd24a;color:#1a1300;border-color:#fff3c4}
      .gl-lab .fl{margin-right:5px}
      .gl-cruise{position:absolute;inset:0;color:#fff;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}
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

  const EARTH_VS = `varying vec2 vUv; varying vec3 vN;
    void main(){ vUv = uv; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
  const EARTH_FS = `uniform sampler2D map; varying vec2 vUv; varying vec3 vN;
    void main(){
      vec3 c = texture2D(map, vUv).rgb;
      float f = clamp(vN.z, 0., 1.);
      c *= mix(0.62, 1.0, pow(f, 0.55));
      c = mix(c, vec3(0.50, 0.75, 1.0), pow(1. - f, 3.6) * 0.5);
      gl_FragColor = vec4(c, 1.);
    }`;
  const ATMO_VS = `varying vec3 vN; void main(){ vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
  const ATMO_FS = `varying vec3 vN; void main(){ float i = pow(clamp(0.62 - vN.z, 0., 1.), 3.0) * 2.4; gl_FragColor = vec4(0.30, 0.58, 1.0, 1.) * i; }`;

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
    const interactive = opts.interactive !== false;
    const wrap = document.createElement('div');
    wrap.className = 'gl-wrap';
    const canvas = document.createElement('canvas');
    const labels = document.createElement('div');
    labels.className = 'gl-labels';
    wrap.appendChild(canvas); wrap.appendChild(labels);
    container.appendChild(wrap);

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    } catch (e) {
      wrap.remove();
      throw e;
    }
    renderer.setClearColor(0x000000, 0);
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(32, 1, 0.05, 200);
    const world = new THREE.Group();   // всё, что вращается вместе с Землёй
    scene.add(world);

    const tex = new THREE.CanvasTexture(buildEarthCanvas());
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    tex.wrapS = THREE.RepeatWrapping;
    const earth = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), new THREE.ShaderMaterial({ uniforms: { map: { value: tex } }, vertexShader: EARTH_VS, fragmentShader: EARTH_FS }));
    world.add(earth);
    const atmo = new THREE.Mesh(new THREE.SphereGeometry(1.13, 64, 32), new THREE.ShaderMaterial({ vertexShader: ATMO_VS, fragmentShader: ATMO_FS, side: THREE.BackSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    scene.add(atmo);

    // звёзды
    const stars = new THREE.Group();
    {
      const n = 1400, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
      let seed = 12345;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      for (let i = 0; i < n; i++) {
        const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - u * u);
        pos[i * 3] = r * Math.cos(a) * 60; pos[i * 3 + 1] = u * 60; pos[i * 3 + 2] = r * Math.sin(a) * 60;
        const b = 0.35 + rnd() * 0.65, w = rnd();
        col[i * 3] = b * (0.8 + 0.2 * w); col[i * 3 + 1] = b * 0.9; col[i * 3 + 2] = b * (1 - 0.15 * w);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      stars.add(new THREE.Points(geo, new THREE.PointsMaterial({ size: 1.7, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false })));
      scene.add(stars);
    }

    const S = {
      lat: 30, lon: 20, dist: opts.dist || 3.9, vLat: 0, vLon: 0,
      minDist: 1.45, maxDist: 5.5, anim: null, disposed: false, W: 0, H: 0, fit: 1,
      current: opts.current || null, hoverCity: null, hoverRoute: null,
    };

    /* --- города --- */
    let cities = normCities(opts.cities);
    const cityById = {};
    const dotTex = glowTexture('rgba(255,255,255,1)', 'rgba(120,200,255,.55)');
    const curTex = glowTexture('rgba(255,246,200,1)', 'rgba(255,200,60,.7)');
    const cityGroup = new THREE.Group();
    world.add(cityGroup);
    const disposables = [tex, dotTex, curTex, earth.geometry, earth.material, atmo.geometry, atmo.material];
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

    /* --- маршруты --- */
    const routeGroup = new THREE.Group();
    world.add(routeGroup);
    let routes = [];
    const COL = { done: 0x62e08c, open: 0xffd24a, locked: 0x9fb2c9 };
    const planeGeo = planeGeometry();
    disposables.push(planeGeo);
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
      return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity }));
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
    function resize() {
      const w = Math.max(1, wrap.clientWidth), h = Math.max(1, wrap.clientHeight);
      if (w === S.W && h === S.H) return;
      S.W = w; S.H = h;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
      cam.aspect = w / h;
      S.fit = w < h ? h / w : 1;   // на узком экране отодвигаем камеру, чтобы шар помещался
      cam.updateProjectionMatrix();
    }
    let ro = null;
    if (window.ResizeObserver) { ro = new ResizeObserver(() => resize()); ro.observe(wrap); }
    window.addEventListener('resize', resize);

    function applyView() {
      world.rotation.set(S.lat * D2R, (-S.lon - 90) * D2R, 0, 'XYZ');
      stars.rotation.copy(world.rotation);
      cam.position.set(0, 0, 1 + (S.dist - 1) * S.fit);
      cam.lookAt(0, 0, 0);
      cam.updateMatrixWorld();
    }

    /* --- подписи и поиск под курсором --- */
    const _v = new THREE.Vector3();
    function project(v) {
      _v.copy(v).applyQuaternion(world.quaternion);
      const front = _v.z > 1 / cam.position.z + 0.03;   // точка на видимой стороне шара
      _v.project(cam);
      return { x: (_v.x * 0.5 + 0.5) * S.W, y: (-_v.y * 0.5 + 0.5) * S.H, front };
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
    const degPerPx = () => 57.3 / Math.max(40, (S.H / 2) * Math.tan(Math.asin(1 / cam.position.z)) / Math.tan(16 * D2R));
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
        if (pinch0 > 0) S.dist = Math.max(S.minDist, Math.min(S.maxDist, 1 + (S.dist - 1) * pinch0 / Math.max(1, d)));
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
      S.anim = null;
      S.dist = Math.max(S.minDist, Math.min(S.maxDist, 1 + (S.dist - 1) * (e.deltaY > 0 ? 1.12 : 0.89)));
    }
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    /* --- кадр --- */
    let last = performance.now(), raf = 0, clock = 0, gone = 0;
    function frame(now) {
      if (S.disposed) return;
      raf = requestAnimationFrame(frame);
      if (!wrap.isConnected) { if (++gone > 30) api.dispose(); return; }   // экран убрали без dispose — освобождаем сами
      gone = 0;
      const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
      last = now; clock += dt;
      resize();
      if (S.anim) {
        const a = S.anim;
        a.t = Math.min(1, a.t + dt / a.dur);
        const e = a.t < 0.5 ? 4 * a.t * a.t * a.t : 1 - Math.pow(-2 * a.t + 2, 3) / 2;
        S.lat = a.lat0 + (a.lat1 - a.lat0) * e; S.lon = a.lon0 + a.dLon * e;
        if (a.dist1) S.dist = a.dist0 + (a.dist1 - a.dist0) * e;
        if (a.t >= 1) S.anim = null;
      } else if (ptrs.size === 0 && (Math.abs(S.vLon) > 0.01 || Math.abs(S.vLat) > 0.01)) {
        S.lon += S.vLon * dt; S.lat = Math.max(-85, Math.min(85, S.lat + S.vLat * dt));
        const damp = Math.exp(-2.6 * dt);
        S.vLon *= damp; S.vLat *= damp;
      } else if (opts.autoRotate && ptrs.size === 0) S.lon += opts.autoRotate * dt;
      if (S.lon > 180) S.lon -= 360; if (S.lon < -180) S.lon += 360;
      if (opts.onFrame) opts.onFrame(dt, api);
      if (S.disposed) return;
      applyView();
      world.updateMatrixWorld(true);
      layoutLabels();
      // размеры точек и самолётиков зависят от масштаба, чтобы не разрастались вблизи
      const z = (S.dist - 1) / 2.5;
      for (const c of cities) {
        const cur = c.id === S.current, hov = S.hoverCity === c;
        const pulse = cur ? 1 + 0.18 * Math.sin(clock * 4) : 1;
        const s = (cur ? 0.085 : 0.06) * (hov ? 1.3 : 1) * pulse * (0.45 + 0.55 * z);
        c.sprite.scale.set(s, s, 1);
        c.sprite.visible = !!c.front;
      }
      for (const r of routes) {
        if (r.planeMesh && r.auto !== false) {
          const t = (clock / (r.period || 7) + r.phase) % 1.15;
          r.planeMesh.visible = t <= 1;
          if (t <= 1) placePlane(r, t, 0.03 * (0.5 + 0.5 * z) * (opts.planeScale || 1));
        }
        if (r.tube) r.tube.material.color.setHex(S.hoverRoute === r && opts.onRoute ? 0xffffff : (r.done ? COL.done : COL.open));
      }
      renderer.render(scene, cam);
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
        if (o.instant) { S.lat = c.lat; S.lon = c.lon; if (o.dist) S.dist = o.dist; S.anim = null; return; }
        S.anim = { t: 0, dur: o.dur || 0.9, lat0: S.lat, lat1: Math.max(-85, Math.min(85, c.lat)), lon0: S.lon, dLon, dist0: S.dist, dist1: o.dist || 0 };
      },
      setRoutes(r) { buildRoutes(r || []); },
      setCurrent(id) { S.current = id; for (const c of cities) { c.sprite.material.map = c.id === id ? curTex : dotTex; c.el.classList.toggle('cur', c.id === id); c.w = 0; } },
      setCities(list) { const rs = routes.map((r) => r.src); cities = normCities(list); buildCities(); buildRoutes(rs); },
      view() { return { lat: S.lat, lon: S.lon, dist: S.dist }; },
      setView(lat, lon, dist) { S.lat = lat; S.lon = lon; if (dist) S.dist = dist; S.anim = null; S.vLat = S.vLon = 0; },
      _routes() { return routes; },
      _placePlane: placePlane,
      dispose() {
        if (S.disposed) return;
        S.disposed = true;
        cancelAnimationFrame(raf);
        window.removeEventListener('resize', resize);
        if (ro) ro.disconnect();
        clearRoutes();
        cityGroup.children.forEach((s) => s.material.dispose());
        stars.children.forEach((s) => { s.geometry.dispose(); s.material.dispose(); });
        disposables.forEach((d) => d.dispose());
        renderer.dispose();
        try { renderer.forceContextLoss(); } catch (e) { /* не страшно */ }
        wrap.remove();
      },
    };

    buildCities();
    buildRoutes(opts.routes || []);
    resize();
    const start = (S.current && cityById[S.current]) || cities[0];
    if (start) { S.lat = Math.max(-60, Math.min(60, start.lat)); S.lon = start.lon; }
    applyView();
    raf = requestAnimationFrame(frame);
    return api;
  }

  /* Globe.mount(containerEl, { cities, current, routes: [{from,to,done,locked}], onPick(cityId), onRoute(route) })
     → { focus(cityId), setRoutes(r), setCurrent(cityId), setCities(list), dispose() } */
  function mount(container, opts) {
    return createGlobe(container, opts || {});
  }

  /* ---------- экран перелёта ----------
     Globe.cruise(overlayEl, { from, to, aircraft, duration?, hold?, onDone }) → { skip(), setStatus(text), dispose(), distanceKm, hours, duration }
     hold: true — экран не закрывается сам после onDone (его закрывает вызвавший через dispose). */
  function cruise(overlay, o) {
    injectCss();
    o = o || {};
    const A = cityOf(o.from), B = cityOf(o.to);
    if (!A || !B) throw new Error('Globe.cruise: неизвестный город');
    A.id = A.id || 'from'; B.id = B.id || 'to';
    const acDef = acDefOf(o.aircraft);
    const km = distanceKm(A, B), hours = km / cruiseKmh(acDef);
    const dur = o.duration || (15 + Math.min(1, km / 9000) * 10);     // 15–25 секунд
    const ang = km / R_KM;

    const root = document.createElement('div');
    root.className = 'gl-cruise';
    root.innerHTML = `<div class="gl-globe" style="position:absolute;inset:0"></div>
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

    const st = { t: 0, done: false, finished: false, disposed: false, underT: 0 };
    const dist = Math.max(2.0, Math.min(3.4, 1.85 + ang * 0.75));
    let globe = null;
    const handle = {
      el: root,
      skip() { if (st.done) return; st.done = true; q('.gl-skip').style.display = 'none'; q('.gl-bar div').style.width = '100%'; finish(); },
      setStatus(text) { q('.gl-status').textContent = text || ''; },
      dispose() { if (st.disposed) return; st.disposed = true; st.done = true; if (globe) globe.dispose(); root.remove(); },
      distanceKm: km, hours, duration: dur,
    };
    function finish() {
      if (st.finished) return;
      st.finished = true;
      if (!o.hold) handle.dispose();
      if (o.onDone) o.onDone();
    }
    const tick = (dt, g) => {
      if (st.done) return;
      st.t = Math.min(1, st.t + dt / dur);
      const t = st.t;
      const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;   // разгон в начале, торможение в конце
      const r = g._routes()[0];
      if (r && r.planeMesh) {
        g._placePlane(r, e, 0.034 * (dist - 1) / 1.6);
        if (r.tube) r.tube.geometry.setDrawRange(0, Math.floor(r.tube.geometry.index.count * e / 36) * 36);
      }
      const p = gcPoint(A, B, e);
      g.setView(Math.max(-80, Math.min(80, p.lat)), p.lon, dist + 0.25 * Math.sin(Math.PI * e) * Math.min(1, ang));
      q('.gl-bar div').style.width = (e * 100).toFixed(1) + '%';
      st.underT -= dt;
      if (st.underT <= 0) {
        st.underT = 0.35;
        const pl = placeAt(p.lat, p.lon);
        q('.gl-under').textContent = (t < 0.04 ? 'Набираем высоту' : t > 0.96 ? 'Снижаемся' : (pl.land ? 'Летим над страной: ' : 'Под нами ') + pl.name) + ' · осталось ' + fmtHours(hours * (1 - e));
      }
      if (t >= 1) { st.done = true; q('.gl-under').textContent = 'Прилетели! ' + (B.name || ''); q('.gl-skip').style.display = 'none'; finish(); }
    };
    try {
      const lift = Math.min(0.1, Math.max(0.01, ang * 0.06));
      globe = createGlobe(q('.gl-globe'), {
        cities: [A, B], current: B.id, interactive: false, dist, lineScale: (dist - 1) / 2.1, onFrame: tick,
        routes: [{ from: A.id, to: B.id, plane: true, auto: false, lift }, { from: A.id, to: B.id, locked: true, lift }],
      });
      globe.setView(A.lat, A.lon, dist);
    } catch (err) {
      // нет WebGL — тот же экран без шара, только с полосой прогресса
      let last = performance.now();
      const fake = { _routes: () => [], _placePlane() {}, setView() {} };
      const loop = (now) => { if (st.disposed || st.done) return; tick(Math.min(0.05, (now - last) / 1000), fake); last = now; requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    }
    q('.gl-skip').addEventListener('click', () => handle.skip());
    return handle;
  }

  window.Globe = {
    mount, cruise, distanceKm, bearing,
    cruiseKmh, flightHours, placeAt, greatCircle: gcPoint, formatKm: fmtKm, formatHours: fmtHours,
  };
})();
