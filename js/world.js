/* Над городом — мир: земля, здания, аэропорты, мосты, небо, облака, время суток. */
'use strict';

(function () {
  const loadScript = (src) => new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error('Не удалось загрузить ' + src));
    document.head.appendChild(s);
  });
  const loadImage = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()));

  /* Файлы города (14–28 МБ) читаются в фоновом потоке (Worker): разбор, раскодирование base64 кварталов в двоичные массивы
     и снимков земли в готовые картинки (ImageBitmap) идут не в главном потоке — игра и глобус перелёта не замирают на
     1–2 с. Работает по http(s) (GitHub Pages, локальный сервер). С диска (file://) браузер не даёт потоку читать файлы —
     тогда, как раньше, обычный <script>. Любая ошибка потока — тоже обычный <script>. */
  const DATA_WORKER = `
    const B64 = (s) => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; };
    const img = async (u, tr) => { const b = await (await fetch(u)).blob(); const bm = await createImageBitmap(b); tr.push(bm); return bm; };
    self.onmessage = async (e) => {
      const { id, url, kind } = e.data;
      try {
        const r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status);
        const t = await r.text();
        const i = t.indexOf('"]='), j = t.lastIndexOf('}');
        if (i < 0 || j < i) throw new Error('формат');
        const d = JSON.parse(t.slice(i + 3, j + 1)), tr = [];
        if (kind === 'data' && d.chunks) for (const ch of d.chunks) for (const k of ['meta', 'rings', 'pts', 'ext']) if (typeof ch[k] === 'string') { ch[k] = B64(ch[k]); tr.push(ch[k]); }
        if (kind === 'tex' && typeof createImageBitmap === 'function') {
          for (const k of ['wide', 'wideMask', 'core', 'coreMask']) if (typeof d[k] === 'string') d[k] = await img(d[k], tr);
          for (const p of d.patches || []) { if (typeof p.img === 'string') p.img = await img(p.img, tr); if (typeof p.mask === 'string') p.mask = await img(p.mask, tr); }
        }
        self.postMessage({ id, d }, tr);
      } catch (err) { self.postMessage({ id, err: String(err && err.message || err) }); }
    };`;
  let dataWorker = null, dataWorkerFail = false, dataSeq = 0, dataIdle = 0;
  const dataWait = new Map();
  function workerLoad(src, kind) {
    if (dataWorkerFail || !/^https?:$/.test(location.protocol) || typeof Worker === 'undefined' || /[?&]worker=0/.test(location.search)) return null;
    try {
      if (!dataWorker) {
        dataWorker = new Worker(URL.createObjectURL(new Blob([DATA_WORKER], { type: 'text/javascript' })));
        dataWorker.onmessage = (e) => {
          const w = dataWait.get(e.data.id); if (w) { dataWait.delete(e.data.id); e.data.err ? w.rej(new Error(e.data.err)) : w.res(e.data.d); }
          // всё загружено — поток закрываем, его память (сотни МБ разобранного текста) освобождается сразу
          clearTimeout(dataIdle);
          if (!dataWait.size) dataIdle = setTimeout(() => { if (!dataWait.size && dataWorker) { dataWorker.terminate(); dataWorker = null; } }, 2000);
        };
        dataWorker.onerror = () => { dataWorkerFail = true; for (const w of dataWait.values()) w.rej(new Error('worker')); dataWait.clear(); };
      }
    } catch (e) { dataWorkerFail = true; return null; }
    const id = ++dataSeq;
    clearTimeout(dataIdle);
    return new Promise((res, rej) => {
      dataWait.set(id, { res, rej });
      dataWorker.postMessage({ id, url: new URL(src, location.href).href, kind });
    });
  }
  /* window[G][id] из файла src: сначала фоновым потоком, при неудаче — <script> */
  async function loadCityFile(src, G, id, kind) {
    const p = workerLoad(src, kind);
    if (p) {
      try { const d = await p; window[G] = window[G] || {}; window[G][id] = d; return; }
      catch (e) { console.warn('Фоновая загрузка не удалась, читаю обычным способом:', src, e.message); }
    }
    await loadScript(src);
  }

  function b64(str, Type) {
    if (typeof str !== 'string') return new Type(str); // уже раскодировано фоновым потоком (ArrayBuffer)
    const bin = atob(str);
    const buf = new ArrayBuffer(bin.length);
    const u8 = new Uint8Array(buf);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Type(buf);
  }

  /* ---------- общие куски шейдеров ---------- */
  const COMMON = `
    uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uSkyCol; uniform vec3 uGroundCol;
    uniform vec3 uFogCol; uniform float uFogDens; uniform float uNight; uniform float uTime; uniform float uHdr;
    uniform vec3 uCamPos; uniform vec3 uLLPos; uniform vec3 uLLDir; uniform float uLLOn;
    float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
    float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
      return mix(mix(hash12(i),hash12(i+vec2(1,0)),f.x), mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),f.x), f.y); }
    vec3 applyFog(vec3 c, vec3 wp){ float d = length(wp - uCamPos); float f = 1.0 - exp(-pow(d * uFogDens, 1.35));
      vec3 fc = uFogCol; return mix(c, fc, clamp(f, 0., 1.)); }
    vec3 landingLight(vec3 wp, vec3 n){
      if (uLLOn < 0.5) return vec3(0.);
      vec3 L = wp - uLLPos; float d = length(L); L /= d;
      float cone = smoothstep(0.93, 0.985, dot(L, uLLDir));
      return vec3(1.0, 0.95, 0.85) * cone * clamp(140.0 / (d + 10.0), 0., 3.) * max(dot(n, -L), 0.0);
    }
  `;

  function commonUniforms() {
    return {
      uSunDir: { value: new THREE.Vector3(0.3, 0.8, 0.2).normalize() },
      uSunCol: { value: new THREE.Color(1, 0.96, 0.9) },
      uSkyCol: { value: new THREE.Color(0.55, 0.65, 0.8) },
      uGroundCol: { value: new THREE.Color(0.35, 0.33, 0.3) },
      uFogCol: { value: new THREE.Color(0.7, 0.78, 0.86) },
      uFogDens: { value: 1 / 30000 },
      uNight: { value: 0 },
      uHdr: { value: 1 },   // множитель ночных огней: 1 без постобработки, больше 1 — HDR для свечения (js/post.js)
      uTime: { value: 0 },
      uCamPos: { value: new THREE.Vector3() },
      uLLPos: { value: new THREE.Vector3() },
      uLLDir: { value: new THREE.Vector3(0, 0, -1) },
      uLLOn: { value: 0 },
    };
  }

  const LOGV = `#include <common>\n#include <logdepthbuf_pars_vertex>\n`;
  const LOGF = `#include <logdepthbuf_pars_fragment>\n`;

  /* ---------- земля ---------- */
  const GROUND_VS = LOGV + `
    varying vec3 vW;
    void main(){ vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
    #include <logdepthbuf_vertex>
    }`;
  const GROUND_FS = LOGF + COMMON + `
    uniform sampler2D tWide, mWide, tCore, mCore, tP0, mP0, tP1, mP1, tP2, mP2;
    uniform vec4 rWide, rCore, rP0, rP1, rP2; uniform float nP; uniform sampler2D tDet; uniform float uDetK;
    varying vec3 vW;
    vec2 uvIn(vec4 r, vec2 p){ return (p - r.xy) / (r.zw - r.xy); }
    float inside(vec2 uv, float e){ vec2 a = smoothstep(vec2(0.), vec2(e), uv) * smoothstep(vec2(0.), vec2(e), 1.-uv); return a.x*a.y; }
    void main(){
      #include <logdepthbuf_fragment>
      vec2 p = vW.xz;
      // Общая карта не обрывается на краю: за границей данных поверхность продолжается
      // размытым продолжением крайней полосы (вода остаётся водой, земля — землёй того же тона).
      vec2 sz = rWide.zw - rWide.xy;
      vec2 u = uvIn(rWide, p);
      vec2 o = max(max(-u, u - 1.), 0.) * sz;
      float dOut = length(o);                               // метров за краем карты
      vec2 qi = min(u, 1. - u) * sz;
      float dIn = min(qi.x, qi.y);                           // метров до края изнутри
      float edge = 1. - smoothstep(0., 2200., dIn);          // 0 в глубине карты, 1 на краю и за ним
      vec3 col; vec3 m; float k;
      if (edge <= 0.) { col = texture2D(tWide, u).rgb; m = texture2D(mWide, u).rgb; }
      else {
        // искривляем продолжение, чтобы берега и кварталы за краем не тянулись прямыми полосами
        vec2 wv = (vec2(vnoise(p / 2600.), vnoise(p / 2600. + 41.7)) - .5) * 2.;
        vec2 uc = clamp(u, 0., 1.) + wv * (min(dOut, 12000.) * 0.4 + smoothstep(0., 400., dOut) * 700. + edge * 180.) / sz;
        float farK = clamp(dOut / 2200., 0., 1.);
        col = texture2D(tWide, uc, edge * 5.5 + farK * 4.5).rgb;
        m = texture2D(mWide, uc, edge * 3.0 + farK * 2.0).rgb;
        if (edge < 1.) { col = mix(texture2D(tWide, u).rgb, col, edge); m = mix(texture2D(mWide, u).rgb, m, edge); }
        // за краем нет рисунка улиц — добавляем мягкую «мозаику» полей и кварталов
        float f1 = vnoise(p / 950.), f2 = vnoise(p / 240. + 13.);
        vec3 pat = col * (0.90 + 0.12 * f1 + 0.08 * f2);
        pat = mix(pat, pat * vec3(0.80, 0.93, 0.72), smoothstep(0.3, 0.8, wv.x * 0.5 + 0.5) * 0.5);
        col = mix(col, pat, edge);
        m.g *= 1. - 0.6 * farK;
      }
      u = uvIn(rCore, p); k = inside(u, 0.02);
      if (k > 0.) { col = mix(col, texture2D(tCore, u).rgb, k); m = mix(m, texture2D(mCore, u).rgb, k); }
      if (nP > 0.5) { u = uvIn(rP0, p); k = inside(u, 0.03); if (k > 0.) { col = mix(col, texture2D(tP0, u).rgb, k); m = mix(m, texture2D(mP0, u).rgb, k); } }
      if (nP > 1.5) { u = uvIn(rP1, p); k = inside(u, 0.03); if (k > 0.) { col = mix(col, texture2D(tP1, u).rgb, k); m = mix(m, texture2D(mP1, u).rgb, k); } }
      if (nP > 2.5) { u = uvIn(rP2, p); k = inside(u, 0.03); if (k > 0.) { col = mix(col, texture2D(tP2, u).rgb, k); m = mix(m, texture2D(mP2, u).rgb, k); } }
      float dist = length(vW - uCamPos);
      // мелкая деталь вблизи. «Среднее» и «Высокое»: плиточная текстура зерна в трёх масштабах — снимок местности
      // с малой высоты размыт, а зерно даёт резкость (у травы — пятна зелени, у остального — мелкая шероховатость).
      // «Низкое»: прежний лёгкий шум.
      float nearK = clamp(1.0 - dist / 2500.0, 0., 1.);
      if (uDetK > 0.5) {
        float d1 = texture2D(tDet, p / 23.).r, d2 = texture2D(tDet, p / 5.3 + 0.37).r, d3 = texture2D(tDet, p / 1.37 + 0.71).r;
        float k2 = clamp(1. - dist / 900., 0., 1.), k3 = clamp(1. - dist / 260., 0., 1.);
        float det = d1 * 0.5 + mix(0.5, d2, k2) * 0.32 + mix(0.5, d3, k3) * 0.18;
        float grass = m.b * (1. - smoothstep(0.35, 0.65, m.r));
        vec3 dc = mix(vec3(0.80 + det * 0.40), mix(vec3(0.84, 0.92, 0.76), vec3(1.10, 1.07, 0.92), det), grass * 0.8);
        col *= mix(vec3(1.0), dc, nearK);
      } else {
        float det = vnoise(p * 0.35) * 0.6 + vnoise(p * 1.7) * 0.4;
        col *= mix(1.0, 0.86 + det * 0.28, nearK);
      }
      col = pow(col, vec3(2.2));
      vec3 n = vec3(0., 1., 0.);
      float water = smoothstep(0.35, 0.65, m.r);
      vec3 lit = col * (uSkyCol * 0.55 + uSunCol * max(dot(n, uSunDir), 0.) * 0.95);
      if (water > 0.) {
        // Вода везде считается одной формулой — в городе, у края карты и за ним.
        // Рябь видна только вблизи: вдали поверхность ровная, без «зерна» и светлых пятен.
        float wd = clamp(1. - dist / 6000., 0., 1.);
        // мелкая рябь гаснет, когда она мельче пикселя (иначе белая «соль» бликов); блик вдали — шире и мягче
        // размер пикселя на воде — по расстоянию и углу взгляда (fwidth у самого горизонта ненадёжен: соседний пиксель «за небом»)
        float fp = dist * 0.0016 * (1. + 0.6 / max(abs(uCamPos.y - vW.y) / max(dist, 1.), 0.004));
        float o1 = clamp(1.5 - fp / 2.5, 0., 1.), o2 = clamp(1.5 - fp / 0.7, 0., 1.);
        vec2 wp = p * 0.06 + vec2(uTime * 0.05, uTime * 0.03);
        vec3 wn = normalize(vec3(((vnoise(wp * 3.) - .5) * 0.12 * o1 + (vnoise(wp * 11. + 4.) - .5) * 0.06 * o2) * wd, 1., ((vnoise(wp * 3. + 7.) - .5) * 0.12 * o1 + (vnoise(wp * 13. + 2.) - .5) * 0.06 * o2) * wd));
        float lod = clamp(fp / 3., 0., 1.);
        vec3 V = normalize(uCamPos - vW);
        float fres = 0.03 + 0.42 * pow(1. - max(dot(V, wn), 0.), 5.);
        vec3 R = reflect(-V, wn);
        float spec = pow(max(dot(R, uSunDir), 0.), mix(220., 40., lod)) * mix(6.0, 0.9, lod) * (1. - uNight) * (0.25 + 0.75 * wd);
        float swell = (vnoise(p / 420. + uTime * 0.02) - .5) * 0.10;
        vec3 deep = pow(vec3(0.075, 0.185, 0.265), vec3(2.2)) * (1. + swell) * (uSkyCol * 0.6 + uSunCol * 0.4);
        vec3 refl = mix(uFogCol * uFogCol, uSkyCol, clamp(R.y * 2., 0., 1.));
        vec3 wc = mix(deep, refl, fres) + uSunCol * spec;
        lit = mix(lit, wc, water);
      }
      lit += landingLight(vW, n) * col * 2.0;
      // ночные огни города
      float lights = m.g * (1. - water);
      float sparkle = 0.75 + 0.5 * hash12(floor(p / 9.));
      lit += vec3(1.0, 0.62, 0.30) * pow(lights, 1.6) * uNight * 0.55 * sparkle * mix(1., uHdr, 0.6);
      lit = pow(lit, vec3(1./2.2));
      gl_FragColor = vec4(applyFog(lit, vW), 1.);
    }`;

  /* ---------- здания ----------
     aUV: x — метры вдоль стены, y — высота над землёй, z — стиль (целая часть) + случайное число (дробная).
     aF:  x — высота этажа по данным (0 — по стилю), y — флаги: 1 витрина на первом этаже, 2 высокий первый этаж.
     Стили стен: 0 без окон, 1 простые окна, 2 обычные, 3 стекло, 4 старый кирпич (Нью-Йорк), 9 Париж (Осман),
     10 панельный дом, 11 ленточные окна (офисы), 12 юг Европы (ставни), 13 лондонский кирпич, 14 склад,
     15 мансарда со слуховыми окнами. 5–8 — знаковые сооружения (js/landmarks.js).
     Яркость ночных окон, витрин и вывесок задаётся множителями WIN_GLOW, SHOP_GLOW, SIGN_GLOW (могут быть > 1 — для свечения). */
  const BLD_VS = LOGV + `
    attribute vec4 aCol; attribute vec3 aUV; attribute vec2 aF;
    varying vec3 vW; varying vec3 vN; varying vec3 vCol; varying vec3 vUV; varying vec2 vF; varying float vTop;
    void main(){ vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; vN = normal; vCol = aCol.rgb; vUV = aUV; vF = vec2(aF.x * 0.1, aF.y);
      vTop = aCol.a * 255.;   // метры до верха стены (у верхних вершин 0, у нижних — высота стены; 255 — неизвестно)
      gl_Position = projectionMatrix * viewMatrix * w;
      #include <logdepthbuf_vertex>
    }`;
  const BLD_FS = LOGF + COMMON + `
    #define WIN_GLOW 1.35
    #define SHOP_GLOW 1.9
    #define SIGN_GLOW 2.4
    varying vec3 vW; varying vec3 vN; varying vec3 vCol; varying vec3 vUV; varying vec2 vF; varying float vTop;
    float boxc(float x, float a, float b, float fw){ return clamp((x - a) / fw + 0.5, 0., 1.) - clamp((x - b) / fw + 0.5, 0., 1.); }
    float trainI(float x, float P, float Wd){ return floor(x / P) * Wd + min(mod(x, P), Wd); }
    float train(float x, float P, float Wd, float fw){ return (trainI(x + fw * 0.5, P, Wd) - trainI(x - fw * 0.5, P, Wd)) / fw; }
    #ifdef FACADE
    /* Материал стены вблизи (ближе FACADE_D м): кирпич, бетонные панели, камень, штукатурка, профлист, плитка.
       Из данных (aF.y, биты 2–4: 1 кирпич, 2 бетон, 3 стекло, 4 камень, 5 штукатурка, 6 металл, 7 дерево), иначе по стилю,
       цвету и городу (CITY: 0 Нью-Йорк, 1 Москва, 2 Петербург, 3 Париж, 4 Лондон, 5 Токио, 6 Дубай, 7 Стамбул, 8 Рим, 9 Сидней).
       Вдали множитель материала в среднем 1 — дальний вид не меняется. */
    float wallMat(float style, float mc, vec3 c, float seed){
      if (mc > 0.5 && mc < 7.5 && abs(mc - 3.) > 0.5) return mc > 6.5 ? 5. : mc;
      if ((style > 3.5 && style < 4.5) || (style > 12.5 && style < 13.5)) return 1.;
      if (style > 8.5 && style < 9.5) return 4.;
      if (style > 9.5 && style < 11.5) return 2.;
      if (style > 11.5 && style < 12.5) return 5.;
      if (style > 13.5 && style < 14.5) return 6.;
      bool red = c.r > c.g * 1.12 && c.r > c.b * 1.3 && c.r < 0.8;
      #if CITY == 0
      return red || c.r < 0.62 ? 1. : 4.;
      #elif CITY == 3
      return red ? 1. : 4.;
      #elif CITY == 4 || CITY == 9
      return red || c.r < 0.6 ? 1. : 5.;
      #elif CITY == 5
      return seed < 0.5 ? 7. : 2.;
      #else
      return red ? 1. : 5.;
      #endif
    }
    #endif
    // отражение в стекле: небо, дымка у горизонта и силуэты соседних домов
    vec3 envRefl(vec3 R, float seed){
      float up = R.y;
      vec3 skyc = mix(uFogCol * 1.02, uSkyCol * 1.25, smoothstep(0.02, 0.55, up));
      float ang = atan(R.z, R.x);
      float sky = vnoise(vec2(ang * 7. + seed * 50., seed * 3.)) * 0.16 + vnoise(vec2(ang * 23. + seed * 9., 1.)) * 0.06;
      float isSky = smoothstep(sky - 0.01, sky + 0.01, up + 0.03);
      vec3 city = mix(uGroundCol * 0.55, uFogCol * 0.55, 0.45) + uSunCol * 0.04;
      return mix(city, skyc, isSky);
    }
    // вдали отдельные окна не различить: горят группы (3 окна × 2 этажа, ещё дальше 6 × 3), совсем далеко — тусклый средний свет
    float farLit(vec2 cell, vec2 fw, float seed, float avgLit, float up){
      float aaB = clamp(1. - max(fw.x / 3., fw.y / 2.) * 2., 0., 1.), aaC = clamp(1. - max(fw.x / 6., fw.y / 3.) * 2., 0., 1.);
      float r = avgLit * 0.35;
      if (aaC > 0.) { float hC = hash12(floor(cell / vec2(6., 3.)) + seed * 29.); r = mix(r, step(0.74, hC) * (0.5 + 0.8 * fract(hC * 5.1)) * avgLit * 1.4 * up, aaC); }
      if (aaB > 0.) { float hB = hash12(floor(cell / vec2(3., 2.)) + seed * 53.); r = mix(r, step(0.7, hB) * (0.5 + 0.8 * fract(hB * 7.3)) * avgLit * 1.5 * up, aaB); }
      return r;
    }
    void main(){
      #include <logdepthbuf_fragment>
      vec3 n = normalize(vN);
      float style = floor(vUV.z + 0.001); float seed = fract(vUV.z);
      vec3 base = pow(vCol, vec3(2.2));
      float sun = max(dot(n, uSunDir), 0.);
      float sky = 0.55 + 0.45 * n.y;
      vec3 V = normalize(uCamPos - vW);
      vec3 emis = vec3(0.);
      vec3 col = base;
      float dist = length(uCamPos - vW);
      vec3 lightW = uSkyCol * sky * 0.75 + uSunCol * sun * 0.95 + uGroundCol * 0.15;
      bool landmark = style > 4.5 && style < 8.5;
      if (abs(n.y) < 0.5 && style > 0.5 && !landmark) {
        float u = vUV.x, y = vUV.y;
        float fl = vF.y;
        bool shop = mod(fl, 2.) > 0.5;
        bool tallG = mod(floor(fl * 0.5), 2.) > 0.5;
        // размеры окон по стилю
        float fh = 3.3, cw = 3.1, wx = 0.55, wy0 = 0.28, wy1 = 0.82, glassy = 0.;
        if (style < 1.5) { wx = 0.5; wy0 = 0.3; wy1 = 0.78; }
        else if (style < 2.5) { }
        else if (style < 3.5) { fh = 3.9; cw = 1.6; glassy = 1.; }
        else if (style < 4.5) { fh = 3.4; wx = 0.42; wy0 = 0.25; wy1 = 0.8; }
        else if (style < 9.5) { fh = 3.3; cw = 2.7; wx = 0.46; wy0 = 0.14; wy1 = 0.86; }
        else if (style < 10.5) { fh = 2.8; cw = 3.0; wx = 0.5; wy0 = 0.3; wy1 = 0.76; }
        else if (style < 11.5) { fh = 3.8; cw = 1.5; wx = 0.94; wy0 = 0.34; wy1 = 0.95; glassy = 0.6; }
        else if (style < 12.5) { fh = 3.4; cw = 3.4; wx = 0.3; wy0 = 0.26; wy1 = 0.8; }
        else if (style < 13.5) { fh = 3.3; cw = 2.8; wx = 0.36; wy0 = 0.18; wy1 = 0.82; }
        else if (style < 14.5) { fh = 6.0; cw = 4.0; wx = 0.82; wy0 = 0.62; wy1 = 0.86; }
        else { fh = 30.; cw = 2.7; wx = 0.36; wy0 = 0.2; wy1 = 0.72; }
        if (vF.x > 2.2 && style < 14.5) fh = vF.x;
        float gf = tallG ? 4.4 : 0.;
        bool inShop = shop && y < gf;
        float yy = y - gf;
        if (style > 14.5) { yy = y - vF.x; fh = 3.2; }   // мансарда: окна от низа ската
        vec2 cell = vec2(u / cw, yy / fh);
        vec2 fw = fwidth(cell);
        float aa = clamp(1.0 - max(fw.x, fw.y) * 1.6, 0., 1.);  // вдали — средний цвет без ряби
        float winAvg = (style > 2.5 && style < 3.5) ? 0.8 : (style > 10.5 && style < 11.5) ? 0.58 : style > 14.5 ? 0.1 : wx * (wy1 - wy0);
        float office = glassy > 0.3 ? 1. : 0.;
        float pOn = office > 0.5 ? 0.5 : 0.6;
        float lvl = office > 0.5 ? 0.5 : 0.85;   // стеклянные офисы светятся слабее: свет виден сквозь тонированное стекло
        float avgLit = winAvg * (1. - pOn) * lvl * 0.65;
        float distK = mix(1.0, 0.65, clamp(dist / 7000., 0., 1.));
        float farK = mix(1., uHdr, 0.4) / uHdr;   // дальние группы окон в HDR усиливаются меньше, чем отдельные окна вблизи
        if (aa < 0.002 && !inShop) {
          // дальний фасад: средний цвет стены и окон, без расчёта отдельных окон (дешевле)
          vec3 R = reflect(-V, n);
          float fres = 0.05 + 0.95 * pow(1. - max(dot(V, n), 0.), 4.);
          vec3 tint;
          if (glassy > 0.5) {
            tint = seed < 0.25 ? vec3(0.16, 0.24, 0.29) : seed < 0.45 ? vec3(0.12, 0.17, 0.26) : seed < 0.6 ? vec3(0.27, 0.22, 0.17) : seed < 0.8 ? vec3(0.3, 0.33, 0.35) : vec3(0.15, 0.26, 0.25);
            if (glassy < 0.9) tint *= 0.8;
          } else tint = vec3(0.13, 0.135, 0.14);
          tint = pow(tint, vec3(2.2)) * 4.2;
          vec3 env = glassy > 0.5 ? envRefl(R, seed) : mix(uGroundCol * 0.5 + uFogCol * 0.25, uSkyCol * 1.1, clamp(R.y * 2. + 0.5, 0., 1.));
          float spec = pow(max(dot(R, uSunDir), 0.), glassy > 0.5 ? 260. : 90.) * (glassy > 0.5 ? 7.0 : 3.0) * (1. - uNight);
          vec3 wcol = mix(tint * (uSkyCol * 0.55 + uSunCol * 0.12), env, fres * (glassy > 0.5 ? 0.92 : 0.7)) + uSunCol * spec;
          col = mix(base * lightW, wcol, winAvg);
          if (style < 2.5 && !tallG && y < 3.6) col = mix(col, base * lightW * 0.75, 0.5);
          if (uNight > 0.001) emis = vec3(1.0, 0.74, 0.46) * farLit(cell, fw, seed, avgLit, step(0.0, yy)) * farK * uNight * WIN_GLOW * distK;
        } else {
        vec2 id = floor(cell), fc = fract(cell);
        float hx = wx * 0.5;
        float rw = hash12(id + seed * 137.);
        // окна со сглаженными краями (без ряби на средних расстояниях)
        float win = train(cell.x - 0.5 + hx, 1., wx, fw.x) * train(cell.y - wy0, 1., wy1 - wy0, fw.y);
        vec3 wallC = base;
        float frame = 0.;
        vec3 frameC = vec3(0.85);
        float fk = 0., shadeW = 1.;
        #ifdef FACADE
        fk = clamp((FACADE_D - dist) / (FACADE_D * 0.35), 0., 1.) * aa;
        #endif
        if (style > 2.5 && style < 3.5) {
          // стеклянный фасад: импосты и перекрытия
          win = train(cell.x, 1., 0.93, fw.x) * train(cell.y, 1., 0.86, fw.y);
        } else if (style > 10.5 && style < 11.5) {
          win = train(cell.y - wy0, 1., wy1 - wy0, fw.y) * train(cell.x, 1., 0.95, fw.x);
        } else if (style > 8.5 && style < 9.5) {
          // Осман: кованые балконы на 2-м и 5-м этажах, руст камня
          float bal = (abs(id.y - 1.) < 0.5 || abs(id.y - 4.) < 0.5) ? 1. : 0.;
          wallC *= mix(1., 0.93 + 0.07 * step(0.09, fract(y / 0.62)), aa * (1. - fk));
          frame = bal * step(0.04, fc.y) * step(fc.y, 0.16) * (1. - fk); frameC = vec3(0.03);
        } else if (style > 9.5 && style < 10.5) {
          // панель: швы и застеклённые лоджии
          float seam = max(1. - step(0.025, fc.x), 1. - step(0.04, fc.y));
          wallC *= mix(1., 1. - 0.18 * seam, aa);
          float lg = step(0.68, hash12(vec2(id.x * 1.3, seed * 31.)));
          float lr = lg * step(0.06, fc.x) * step(fc.x, 0.94) * step(0.04, fc.y) * step(fc.y, 0.5);
          wallC = mix(wallC, wallC * vec3(0.92, 0.94, 0.97) * (0.8 + 0.3 * hash12(id + 3.)), lr);
        } else if (style > 11.5 && style < 12.5) {
          // ставни у окон, часть закрыта
          float sh = (step(0.5 - hx - 0.14, fc.x) * step(fc.x, 0.5 - hx) + step(0.5 + hx, fc.x) * step(fc.x, 0.5 + hx + 0.14)) * step(wy0, fc.y) * step(fc.y, wy1);
          float closed = step(0.72, rw) * win;
          vec3 shc = seed < 0.35 ? vec3(0.2, 0.32, 0.22) : seed < 0.6 ? vec3(0.42, 0.26, 0.16) : seed < 0.8 ? vec3(0.16, 0.26, 0.3) : vec3(0.78, 0.76, 0.7);
          frame = max(sh, closed); frameC = shc; win *= 1. - closed;
        } else if (style > 12.5 && style < 13.5) {
          // белые рамы подъёмных окон
          float fr = step(0.5 - hx - 0.05, fc.x) * step(fc.x, 0.5 + hx + 0.05) * step(wy0 - 0.04, fc.y) * step(fc.y, wy1 + 0.03);
          frame = fr * (1. - win) + win * (1. - step(0.06, abs(fc.y - (wy0 + wy1) * 0.5))) ; frameC = vec3(0.88, 0.87, 0.84);
        } else if (style > 13.5 && style < 14.5) {
          wallC *= mix(1., 0.9 + 0.1 * step(0.5, fract(u * 1.6)), aa * (1. - fk));
        } else if (style > 14.5) {
          // слуховые окна в мансарде
          frame = step(0.5 - hx - 0.06, fc.x) * step(fc.x, 0.5 + hx + 0.06) * step(wy0 - 0.05, fc.y) * step(fc.y, wy1 + 0.12) * (1. - win) * step(-0.5, id.y) * step(id.y, 0.5);
          win *= step(-0.5, id.y) * step(id.y, 0.5);
          frameC = vec3(0.86, 0.84, 0.8);
        }
        // рельеф окна вблизи (FACADE): проём в толще стены, рама на плоскости стекла, комната за стеклом
        float relief = 0., dR = 0., frm = 0., gshd = 0., roomK = 1.; vec2 gp = vec2(0.), rt = vec2(0.); vec3 frmC = vec3(0.8);
        #ifdef FACADE
        if (fk > 0.) {
          vec2 mw = max(fwidth(vec2(u, y)), vec2(0.001));
          float mat = wallMat(style, floor(fl / 4. + 0.01), vCol, seed);
          float lx = fc.x * cw, ly = fc.y * fh;                       // метры внутри ячейки окна
          float x0 = (0.5 - hx) * cw, x1 = (0.5 + hx) * cw, y0 = wy0 * fh, y1 = wy1 * fh;
          bool plain = (style < 2.5 || (style > 3.5 && style < 4.5) || (style > 8.5 && style < 10.5) || (style > 11.5 && style < 13.5)) && yy >= 0.;
          vec3 m = wallC;
          if (mat < 1.5) {
            // кирпич: перевязка в полкирпича, светлый шов, кирпичи разного тона
            float row = floor(y / 0.077), off = mod(row, 2.) * 0.115;
            float kb = clamp(1.3 - max(mw.x / 0.23, mw.y / 0.077) * 1.6, 0., 1.);
            m *= 1. + (hash12(vec2(floor((u + off) / 0.23), row) + seed * 7.) - 0.5) * 0.28 * kb;
            float mor = max(train(y, 0.077, 0.012, mw.y), train(u + off, 0.23, 0.012, mw.x)) * kb;
            m = mix(m, vec3(0.34, 0.32, 0.29), mor * 0.8);
          } else if (mat < 2.5) {
            // бетонные панели: плиты разного тона, потёки под швами
            float pw = style > 9.5 && style < 10.5 ? cw : 3.;
            vec2 pid = floor(vec2(u / pw, (y - 0.04) / fh));
            m *= 0.95 + 0.1 * hash12(pid + seed * 3.);
            m *= 1. - 0.09 * smoothstep(0.3, 0., fract((y - 0.04) / fh)) * vnoise(vec2(u * 1.7, pid.y));
          } else if (mat < 4.5) {
            // камень: блоки 1.1×0.55 м, тонкие швы; у первого этажа — руст; потёки
            float row = floor(y / 0.55), off = hash12(vec2(row, seed)) * 1.1;
            float kb = clamp(1.3 - max(mw.x / 1.1, mw.y / 0.55) * 2., 0., 1.);
            m *= 1. + (hash12(vec2(floor((u + off) / 1.1), row) + seed * 5.) - 0.5) * 0.06 * kb;
            float jt = max(train(y, 0.55, 0.012, mw.y), train(u + off, 1.1, 0.012, mw.x)) * kb;
            if (y < 4.2) jt = max(jt, train(y, 0.55, 0.07, mw.y) * 1.6);
            m *= 1. - 0.11 * jt;
            m *= 1. - 0.07 * smoothstep(0.55, 0.85, vnoise(vec2(u * 0.9, y * 0.08) + seed * 4.));
          } else if (mat < 5.5) {
            // штукатурка: пятна и разводы
            m *= 0.95 + 0.1 * vnoise(vec2(u, y) * 0.45 + seed * 9.);
          } else if (mat < 6.5) {
            // профлист: рёбра через 0.25 м
            float kr = clamp(1.3 - mw.x / 0.25 * 2., 0., 1.);
            m *= 1. + 0.24 * kr * (train(u, 0.25, 0.08, mw.x) - 0.32);
          } else {
            // плитка 10 см со светлыми швами
            float kt = clamp(1.3 - max(mw.x, mw.y) / 0.1 * 2., 0., 1.);
            m *= 1. + (hash12(floor(vec2(u, y) / 0.1) + seed) - 0.5) * 0.08 * kt;
            m = mix(m, vec3(0.55), max(train(u, 0.1, 0.008, mw.x), train(y, 0.1, 0.008, mw.y)) * kt * 0.6);
          }
          m *= mix(0.84, 1., smoothstep(0.1, 0.9, y));                 // грязь у земли
          float sunUp = clamp(uSunDir.y, 0., 1.);
          if (plain && mat > 3.5 && mat < 5.5) {
            // междуэтажная тяга: светлый выступ и тень под ним (тем длиннее, чем выше солнце)
            float pv = mod(yy, fh);
            m = mix(m, m * 1.16 + 0.012, boxc(pv, fh - 0.3, fh, mw.y));
            m *= 1. - 0.38 * boxc(pv, 0., 0.05 + 0.13 * sunUp, mw.y);
          }
          if (vTop < 1.5 && mat != 6. && glassy < 0.5) {
            // карниз: верхний пояс, сухарики (у камня и штукатурки), полочка и тень под выносом
            bool classic = mat > 3.5 && mat < 5.5;
            m = mix(m, m * 1.22 + 0.025, boxc(vTop, 0., 0.3, mw.y));
            if (classic) m = mix(m, m * 0.7, boxc(vTop, 0.32, 0.5, mw.y) * (1. - train(u, 0.3, 0.16, mw.x)));
            else m = mix(m, m * 0.85, boxc(vTop, 0.32, 0.4, mw.y));
            m = mix(m, m * 1.12 + 0.01, boxc(vTop, 0.5, 0.62, mw.y));
            m *= 1. - 0.58 * boxc(vTop, 0.62, 0.62 + 0.2 + 0.45 * sunUp, mw.y);
          }
          // рельеф считаем только возле окна (откосы, рама, подоконник, перемычка) — на глухой стене не тратим время
          bool nearW = lx > x0 - 0.22 && lx < x1 + 0.22 && ly > y0 - 0.5 && ly < y1 + 0.3;
          if (plain && !nearW) { relief = fk; win *= 1. - fk; }
          if (plain && nearW) {
            // окно — проём в толще стены. Луч от камеры уходит в проём на глубину dR: где он упирается в откос,
            // виден откос (освещён по своей нормали), где доходит до стекла — стекло, рама и импосты на плоскости стекла.
            vec3 T0 = vec3(-n.z, 0., n.x);
            float sgT = dot(dFdx(vW), T0) * dFdx(u) + dot(dFdy(vW), T0) * dFdy(u);
            vec3 Tw = sgT < 0. ? -T0 : T0;                                // вдоль стены, туда, где растёт u
            float kz = max(dot(V, n), 0.08);
            rt = -vec2(dot(V, Tw), V.y) / kz;                             // сдвиг по стене на метр глубины
            dR = mat < 1.5 ? 0.25 : mat < 2.5 ? 0.12 : mat < 4.5 ? 0.32 : 0.2;
            gp = vec2(lx, ly) + rt * dR;
            float inO = boxc(lx, x0, x1, mw.x) * boxc(ly, y0, y1, mw.y);
            float inG = boxc(gp.x, x0, x1, mw.x) * boxc(gp.y, y0, y1, mw.y);
            vec2 ov = max(vec2(x0, y0) - gp, 0.) - max(gp - vec2(x1, y1), 0.);   // > 0 — луч ушёл влево/вниз
            vec3 rn = abs(ov.x) > abs(ov.y) ? (ov.x > 0. ? Tw : -Tw) : vec3(0., ov.y > 0. ? 1. : -1., 0.);
            vec3 rL = uSkyCol * (0.42 + 0.3 * rn.y) + uSunCol * max(dot(rn, uSunDir), 0.) * 0.95 + uGroundCol * 0.15;
            m = mix(m, m * 0.9 * rL / max(lightW, vec3(0.02)), inO * (1. - inG));
            // тень от откосов на стекле: луч от стекла к солнцу выходит из проёма
            float sz = dot(uSunDir, n);
            vec2 sp = gp + vec2(dot(uSunDir, Tw), uSunDir.y) / max(sz, 0.08) * dR;
            gshd = (1. - boxc(sp.x, x0, x1, 0.05) * boxc(sp.y, y0, y1, 0.05)) * step(0., sz) * (1. - uNight);
            // рама и импосты
            float ww = x1 - x0, hh = y1 - y0, fwd = 0.055;
            frm = 1. - boxc(gp.x, x0 + fwd, x1 - fwd, mw.x) * boxc(gp.y, y0 + fwd, y1 - fwd, mw.y);
            if (style > 12.5 && style < 13.5) frm = max(frm, boxc(gp.y, y0 + hh * 0.5 - 0.04, y0 + hh * 0.5 + 0.04, mw.y));   // подъёмное окно
            else {
              if (ww > 1.05) frm = max(frm, boxc(gp.x, x0 + ww * 0.5 - 0.03, x0 + ww * 0.5 + 0.03, mw.x));
              if (hh > 1.3) frm = max(frm, boxc(gp.y, y0 + hh * 0.72 - 0.03, y0 + hh * 0.72 + 0.03, mw.y));
            }
            frm *= inO * inG;
            frmC = (mat > 1.5 && mat < 2.5) ? vec3(0.86) : (style > 8.5 && style < 9.5) ? vec3(0.66, 0.64, 0.6) : (style > 12.5 && style < 13.5) ? vec3(0.9, 0.89, 0.86) : seed < 0.55 ? vec3(0.8, 0.79, 0.76) : vec3(0.1, 0.12, 0.11);
            relief = fk;
            win = mix(win, inO * inG, fk);
            // наличник у камня и штукатурки, перемычка у кирпича, подоконник с тенью
            if (mat < 1.5) m = mix(m, vec3(0.5, 0.47, 0.4), boxc(lx, x0 - 0.12, x1 + 0.12, mw.x) * boxc(ly, y1, y1 + 0.24, mw.y));
            else if (mat > 3.5 && mat < 5.5) m = mix(m, m * 1.14 + 0.01, boxc(lx, x0 - 0.16, x1 + 0.16, mw.x) * boxc(ly, y0, y1 + 0.16, mw.y) * (1. - inO));
            float sx = boxc(lx, x0 - 0.14, x1 + 0.14, mw.x);
            m = mix(m, vec3(0.5, 0.48, 0.44), sx * boxc(ly, y0 - 0.1, y0, mw.y));
            m *= 1. - 0.42 * sx * boxc(ly, y0 - 0.2 - 0.15 * sunUp, y0 - 0.1, mw.y);
          }
          // балконы: плита с тенью под ней и кованая решётка (Осман — 2-й и 5-й этажи, у части жилых домов — все этажи)
          bool balc = (style > 8.5 && style < 9.5) ? (abs(id.y - 1.) < 0.5 || abs(id.y - 4.) < 0.5) : (style > 0.5 && style < 2.5 && seed > 0.62 && id.y > 0.5);
          if (balc && yy >= 0.) {
            float bx0 = style < 2.5 ? x0 - 0.3 : -0.5, bx1 = style < 2.5 ? x1 + 0.3 : cw + 0.5;
            float inB = style < 2.5 ? boxc(lx, bx0, bx1, mw.x) : 1.;
            m = mix(m, m * 1.1 + 0.02, inB * boxc(ly, -0.12, 0.06, mw.y));
            m *= 1. - 0.45 * inB * boxc(ly, -0.4, -0.12, mw.y);
            float rail = max(boxc(ly, 0.9, 0.98, mw.y), train(u, 0.13, 0.025, mw.x) * boxc(ly, 0.06, 0.9, mw.y) * 0.9);
            m = mix(m, vec3(0.012), rail * inB);
            win *= 1. - rail * inB * 0.8;
          }
          wallC = mix(wallC, m, fk);
        }
        #elif defined(HQ)
        if ((style > 3.5 && style < 4.5) || (style > 12.5 && style < 13.5)) {
          // кирпичная кладка вблизи
          float row = floor(y * 13.);
          float bk = hash12(vec2(floor(u * 4. + mod(row, 2.) * 0.5), row));
          wallC *= mix(1., 0.9 + 0.2 * bk, aa * 0.7);
        }
        #endif
        if (style < 9.5 && style > 0.5 && style < 2.5) {
          // балконы у части домов
          float bl = step(0.62, seed) * step(1.5, cell.y) * step(0.02, fc.y) * step(fc.y, 0.12) * step(0.06, fc.x) * step(fc.x, 0.94);
          wallC = mix(wallC, wallC * 0.62, bl * aa * (1. - fk));
        }
        wallC = mix(wallC, pow(frameC, vec3(2.2)), frame * aa);
        // стекло окна
        vec3 nn = n;
        if (glassy > 0.5) { nn = normalize(n + vec3(hash12(id * 1.37 + seed * 11.) - .5, 0., hash12(id.yx * 1.91 + 3.1) - .5) * 0.05); }
        float fres = 0.05 + 0.95 * pow(1. - max(dot(V, nn), 0.), 4.);
        vec3 R = reflect(-V, nn);
        // отражение: у стекла — небо с силуэтами домов, у обычных окон — простой градиент (дешевле)
        vec3 env = glassy > 0.3 ? envRefl(R, seed) : mix(uGroundCol * 0.5 + uFogCol * 0.25, uSkyCol * 1.1, clamp(R.y * 2. + 0.5, 0., 1.));
        float spec = pow(max(dot(R, uSunDir), 0.), glassy > 0.5 ? 260. : 90.) * (glassy > 0.5 ? 7.0 : 3.0) * (1. - uNight);
        vec3 tint;
        if (glassy > 0.5) {
          tint = seed < 0.25 ? vec3(0.16, 0.24, 0.29) : seed < 0.45 ? vec3(0.12, 0.17, 0.26) : seed < 0.6 ? vec3(0.27, 0.22, 0.17) : seed < 0.8 ? vec3(0.3, 0.33, 0.35) : vec3(0.15, 0.26, 0.25);
          if (glassy < 0.9) tint *= 0.8;
        } else {
          tint = vec3(0.1, 0.11, 0.12) * (0.75 + 0.5 * hash12(id * 2.3 + seed));
          tint = mix(tint, vec3(0.42, 0.4, 0.36), step(0.86, hash12(id * 3.7 + seed * 5.)) * 0.6);  // шторы
        }
        tint = pow(tint, vec3(2.2)) * 4.2;
        vec3 wcol = mix(tint * (uSkyCol * 0.55 + uSunCol * 0.12), env, fres * (glassy > 0.5 ? 0.92 : 0.7)) + uSunCol * spec;
        #ifdef FACADE
        float ik = relief * clamp((FACADE_D * 0.62 - dist) / (FACADE_D * 0.12), 0., 1.);   // комната видна ближе ~260 м
        if (ik > 0. && glassy < 0.3 && win > 0.002) {
          // комната за стеклом (interior mapping): по лучу — задняя стена с мебелью, боковые стены, пол или потолок
          vec3 ro = vec3(gp, 0.), rd3 = vec3(mix(vec2(1e-4), rt, step(1e-4, abs(rt))), 1.);
          vec3 tt = (mix(vec3(0., 0.02, 0.), vec3(cw, fh - 0.3, 3.6), step(0., rd3)) - ro) / rd3;
          float t = max(min(min(tt.x, tt.y), tt.z), 0.);
          vec3 hp = ro + rd3 * t;
          float hr = hash12(id * 1.7 + seed * 3.), fx = hp.x / cw;
          vec3 wr = hr < 0.3 ? vec3(0.78, 0.74, 0.66) : hr < 0.55 ? vec3(0.72, 0.73, 0.7) : hr < 0.8 ? vec3(0.8, 0.7, 0.58) : vec3(0.62, 0.68, 0.74);
          vec3 rc = wr * 0.82;
          if (t == tt.z) {
            rc = wr;
            rc = mix(rc, vec3(0.24, 0.17, 0.12), step(hp.y, 0.85) * step(0.12 + 0.3 * fract(hr * 7.), fx) * step(fx, 0.55 + 0.4 * fract(hr * 7.)));
            rc = mix(rc, vec3(0.28, 0.3, 0.34), step(1.35, hp.y) * step(hp.y, 1.9) * step(abs(fx - 0.3 - 0.4 * fract(hr * 13.)), 0.1) * step(0.45, fract(hr * 3.)));
          } else if (t == tt.y) rc = rd3.y < 0. ? vec3(0.4, 0.28, 0.18) : vec3(0.88, 0.87, 0.84);
          rc = mix(pow(rc, vec3(2.2)), pow(vec3(0.7, 0.62, 0.5), vec3(2.2)), step(0.7, fract(hr * 11.)) * (1. - boxc(gp.x, (0.5 - hx * 0.55) * cw, (0.5 + hx * 0.55) * cw, 0.05)));
          float dk = 1. - 0.55 * clamp(t / 3.6, 0., 1.);
          roomK = dk * dot(rc, vec3(0.33)) * 2.4;
          vec3 envW = envRefl(R, seed + id.x * 0.071);
          // в отражении ниже линии неба — окна домов напротив
          float ra = atan(R.z, R.x);
          envW *= 1. - 0.35 * step(R.y, 0.18) * step(0.45, fract(ra * 38.)) * step(0.4, fract(R.y * 22. + 0.3));
          vec3 wR = mix(rc * dk * (uSkyCol * 0.22 + uSunCol * 0.06) * (1. - 0.5 * gshd), envW, fres * 0.62) + uSunCol * spec * (1. - gshd);
          wR = mix(wR, pow(frmC, vec3(2.2)) * lightW * (1. - 0.5 * gshd), frm);
          wcol = mix(wcol, wR, ik);
        }
        #endif
        float winA = mix(winAvg, win, aa);
        col = mix(wallC * lightW, wcol * shadeW, winA);
        if (style < 2.5 && !tallG && y < 3.6) col = mix(col, wallC * lightW * 0.75, 0.5);
        // окна ночью: квартиры и офисы горят группами
        if (uNight > 0.001) {
          float grp = hash12(vec2(floor(id.x / 3.), id.y) + seed * 71.);
          float on = step(pOn, mix(rw, grp, 0.6)) * step(0.0, yy);
          vec3 lc = office > 0.5 ? mix(vec3(0.82, 0.9, 1.0), vec3(1.0, 0.86, 0.64), step(0.72, rw)) : mix(vec3(1.0, 0.7, 0.4), vec3(1.0, 0.86, 0.66), rw);
          float lit = on * win * lvl * (0.7 + 0.6 * hash12(id + 9.));
          #ifdef UHQ
          if (office < 0.5 && aa > 0.3) {
            float iy = (fc.y - wy0) / max(wy1 - wy0, 0.01), ix = abs(fc.x - 0.5) / max(hx, 0.01);
            float hr = hash12(id * 1.7 + seed * 3.);
            lit *= 0.62 + 0.5 * smoothstep(0.05, 0.95, iy);                               // свет от люстры у потолка
            lit *= 1. - 0.5 * step(iy, 0.28) * step(0.45, hr) * step(fract(fc.x * 3.1 + hr * 5.), 0.6);   // мебель на фоне окна
            lit *= 1. - 0.45 * step(0.6, fract(hr * 13.)) * step(0.62, ix);              // шторы по краям
            if (hr > 0.965) lc = vec3(0.45, 0.6, 1.0) * (0.75 + 0.25 * sin(uTime * 6. + id.x * 3.));   // телевизор
          }
          #endif
          #ifdef FACADE
          if (relief > 0. && glassy < 0.3) lit = mix(lit, on * win * lvl * (0.6 + 0.4 * hash12(id + 9.)) * roomK * 0.85 * (1. - frm), relief);
          #endif
          lit = mix(farLit(cell, fw, seed, avgLit, step(0.0, yy)) * farK, lit, aa);
          lc = mix(vec3(1.0, 0.74, 0.46), lc, aa);
          emis = lc * lit * uNight * WIN_GLOW * distK;
        }
        // витрины и вывески первого этажа
        if (inShop) {
          float sxc = u / 4.6; float sid = floor(sxc); float sx = fract(sxc);
          vec2 sfw = fwidth(vec2(sxc, y));
          float saa = clamp(1. - max(sfw.x, sfw.y * 0.25) * 1.6, 0., 1.);
          float sg = step(0.06, sx) * step(sx, 0.94) * step(0.25, y) * step(y, 3.15);
          float sgn2 = step(3.3, y) * step(y, 4.05) * step(0.03, sx) * step(sx, 0.97);
          float hs = hash12(vec2(sid, seed * 17.));
          vec3 sc = hs < 0.2 ? vec3(0.75, 0.12, 0.1) : hs < 0.38 ? vec3(0.1, 0.42, 0.25) : hs < 0.55 ? vec3(0.12, 0.25, 0.6) : hs < 0.7 ? vec3(0.9, 0.7, 0.15) : hs < 0.85 ? vec3(0.92, 0.9, 0.86) : vec3(0.18, 0.18, 0.2);
          vec3 inside = pow(vec3(0.55, 0.45, 0.35), vec3(2.2));
          vec3 shopGlass = mix(inside * (uSkyCol * 0.5 + uSunCol * 0.2), env, fres * 0.75) + uSunCol * spec;
          vec3 sh = mix(wallC * lightW * 0.85, shopGlass, mix(0.62, sg, saa));
          sh = mix(sh, pow(sc, vec3(2.2)) * lightW, mix(0.18, sgn2, saa));
          col = sh;
          float shopOn = step(0.22, hs);
          emis = (vec3(1.0, 0.82, 0.58) * mix(0.5, sg, saa) * shopOn * SHOP_GLOW + pow(sc, vec3(2.2)) * mix(0.15, sgn2, saa) * SIGN_GLOW) * uNight;
          #ifdef FACADE
          if (fk > 0.) {
            // витрина вблизи: пилястры, цоколь, стекло с магазином внутри, дверь, вывеска с буквами, у части — маркиза
            vec2 mw = max(fwidth(vec2(u, y)), vec2(0.001));
            float sxm = sx * 4.6, hs2 = fract(hs * 7.31);
            float dX = hs < 0.5 ? 0.55 : 2.95;
            float inDoor = boxc(sxm, dX, dX + 1.1, mw.x) * boxc(y, 0., 2.45, mw.y);
            float inBay = boxc(sxm, 0.28, 4.32, mw.x);
            float inWin = inBay * (boxc(y, 0.45, 2.72, mw.y) + boxc(y, 2.82, 3.18, mw.y)) * (1. - inDoor);
            float glassA = max(inWin, inDoor * boxc(sxm, dX + 0.07, dX + 1.03, mw.x) * boxc(y, 0.07, 2.38, mw.y));
            vec3 T0 = vec3(-n.z, 0., n.x);
            float sgT = dot(dFdx(vW), T0) * dFdx(u) + dot(dFdy(vW), T0) * dFdy(u);
            vec3 Tw = sgT < 0. ? -T0 : T0;
            vec2 r2 = -vec2(dot(V, Tw), V.y) / max(dot(V, n), 0.08);
            vec3 ro = vec3(sxm, y, 0.12), rd3 = vec3(mix(vec2(1e-4), r2, step(1e-4, abs(r2))), 1.);
            vec3 tt = (mix(vec3(0.28, 0., 0.), vec3(4.32, 3.3, 6.), step(0., rd3)) - ro) / rd3;
            float t = max(min(min(tt.x, tt.y), tt.z), 0.);
            vec3 hp = ro + rd3 * t;
            vec3 rc = vec3(0.8, 0.78, 0.74);
            float lamp = 0.;
            if (t != tt.y) {
              // стены магазина — стеллажи с товаром (задняя — по x, боковые — по глубине)
              float hx2 = t == tt.z ? hp.x : hp.z + 7.;
              float shf = floor(hp.y / 0.5), it = hash12(vec2(floor(hx2 / 0.3), shf) + sid * 3.1 + seed);
              vec3 ic = it < 0.2 ? vec3(0.8, 0.22, 0.16) : it < 0.4 ? vec3(0.92, 0.85, 0.6) : it < 0.6 ? vec3(0.2, 0.36, 0.72) : it < 0.8 ? vec3(0.3, 0.6, 0.32) : vec3(0.15, 0.14, 0.13);
              rc = mix(vec3(0.82, 0.8, 0.76), ic, step(fract(hp.y / 0.5), 0.74) * step(0.3, hp.y) * step(hp.y, 2.3) * step(0.12, fract(hx2 / 0.3)));
              rc *= 1. - 0.5 * step(0.74, fract(hp.y / 0.5)) * step(0.3, hp.y) * step(hp.y, 2.3);   // тень под полкой
            } else {
              if (rd3.y < 0.) rc = mix(vec3(0.74, 0.71, 0.66), vec3(0.58, 0.56, 0.52), step(0.5, fract((floor(hp.x / 0.6) + floor(hp.z / 0.6)) * 0.5)));
              else { rc = vec3(0.9); lamp = step(fract(hp.z / 1.5), 0.22) * boxc(hp.x, 1., 3.6, 0.05); }
            }
            rc = pow(rc, vec3(2.2));
            float dk = 1. - 0.4 * clamp(t / 6., 0., 1.);
            vec3 envS = envRefl(R, seed + sid * 0.37);
            vec3 gcol = mix(rc * dk * (uSkyCol * 0.12 + 0.08 + 0.3 * lamp), envS, fres * 0.5) + uSunCol * spec;
            float awn = step(0.45, hs2);
            float shY = 2.45 - 1.3 * clamp(uSunDir.y, 0., 1.);
            gcol *= 1. - 0.45 * awn * smoothstep(shY - 0.3, shY + 0.3, y) * (1. - uNight);
            vec3 wallS = wallC * lightW;
            vec3 metal = pow(vec3(0.12, 0.12, 0.13), vec3(2.2)) * lightW * 2.;
            vec3 c2 = mix(wallS * 0.92, metal, max(inWin, inDoor));
            c2 = mix(c2, gcol, glassA);
            c2 = mix(c2, pow(vec3(0.16, 0.15, 0.15), vec3(2.2)) * lightW * 1.6, inBay * boxc(y, 0., 0.45, mw.y) * (1. - inDoor));
            c2 = mix(c2, wallS * 1.1, (1. - inBay) * boxc(y, 0., 3.25, mw.y));
            float fasc = boxc(sxm, 0.1, 4.5, mw.x) * boxc(y, 3.3, 4.0, mw.y);
            // буквы: в клетке 0.31 × 0.38 м — узор 3 × 5 точек по хешу, похожий на надпись
            float nl = 4. + floor(hash12(vec2(sid, 5.1)) * 6.), lx0 = 2.3 - nl * 0.155;
            vec2 gq = vec2((sxm - lx0) / 0.31, (y - 3.46) / 0.38);
            vec2 gi = floor(gq), gg = floor(fract(gq) * vec2(4., 5.));
            float ltr = step(0.38, hash12(vec2(gi.x * 7. + gg.x, gg.y) + sid * 13.1 + seed)) * step(gg.x, 2.5) * step(0., gq.x) * step(gq.x, nl) * step(0., gq.y) * step(gq.y, 1.);
            ltr *= clamp(1.5 - max(mw.x / 0.06, mw.y / 0.06), 0., 1.);
            vec3 scl = pow(sc, vec3(2.2)), ltc = dot(sc, vec3(0.33)) > 0.55 ? vec3(0.02) : vec3(0.85, 0.83, 0.77);
            c2 = mix(c2, mix(scl, ltc, ltr) * lightW, fasc);
            c2 = mix(c2, wallS * 1.18, boxc(y, 4.0, 4.14, mw.y));
            c2 *= 1. - 0.4 * boxc(y, 3.86 - 0.12 * clamp(uSunDir.y, 0., 1.), 4.0, mw.y) * (1. - uNight);
            float inA = 0.;
            if (awn > 0.5) {
              // маркиза: полосатая ткань, сверху светлее (скат к солнцу), фестоны по нижнему краю
              float ay = clamp((y - 2.62) / 0.63, 0., 1.);
              float val = max(step(2.74, y), step(length(vec2(fract(sxm / 0.29) - 0.5, (y - 2.74) / 0.12)), 0.5));
              inA = boxc(sxm, 0.15, 4.45, mw.x) * boxc(y, 2.62, 3.25, mw.y) * val;
              vec3 ac = pow(mix(sc, vec3(0.93, 0.91, 0.85), train(sxm, 0.5, 0.25, mw.x) * step(0.35, fract(hs2 * 5.))), vec3(2.2));
              c2 = mix(c2, ac * (uSkyCol * (0.45 + 0.35 * ay) + uSunCol * (0.25 + 0.75 * clamp(uSunDir.y, 0., 1.)) * (0.3 + 0.7 * ay) + uGroundCol * 0.1), inA);
            }
            float on2 = step(0.22, hs);
            vec3 e2 = (rc * vec3(1., 0.88, 0.7) * dk * (0.3 + 1.2 * lamp) * glassA * on2 * SHOP_GLOW * 0.24 * (1. - inA) + scl * fasc * (1. - ltr) * SIGN_GLOW * 0.35 + ltc * ltr * fasc * SIGN_GLOW * 1.2) * uNight;
            col = mix(col, c2, fk);
            emis = mix(emis, e2, fk);
          }
          #endif
        }
        }
      } else if (landmark) {
        // Знаковые сооружения (js/landmarks.js): 5 — камень с ночной подсветкой, 6 — светится сам,
        // 7 — металл и позолота (блик и отражение неба), 8 — стекло без рисунка окон.
        col = base * (uSkyCol * sky * 0.75 + uSunCol * sun * 0.95 + uGroundCol * 0.15);
        if (style > 6.5) {
          vec3 R = reflect(-V, n);
          float fres = 0.08 + 0.92 * pow(1. - max(dot(V, n), 0.), 4.);
          vec3 env = mix(uGroundCol * 0.7, uSkyCol * 1.15, clamp(R.y * 1.5 + 0.5, 0., 1.));
          float sp = pow(max(dot(R, uSunDir), 0.), style > 7.5 ? 120. : 28.) * (style > 7.5 ? 3.0 : 1.3) * (1. - uNight);
          if (style > 7.5) {
            col = mix(base * (uSkyCol * 0.8 + uSunCol * 0.25), env, 0.25 + fres * 0.6);
            float lit8 = 0.3;
            if (abs(n.y) < 0.5) {
              // перекрытия и импосты стеклянного фасада, ночью — освещённые этажи
              vec2 cell = vec2(vUV.x / 3.4, vUV.y / 3.7); vec2 id = floor(cell); vec2 fc = fract(cell);
              vec2 fw = fwidth(cell); float aa = clamp(1.0 - max(fw.x, fw.y) * 1.6, 0., 1.);
              col *= mix(0.95, 0.80 + 0.20 * step(0.12, fc.y) * step(0.07, fc.x), aa);
              lit8 = mix(0.3, step(0.58, hash12(id + seed * 137.)) * (0.45 + 0.55 * hash12(id + 9.)) * step(0.12, fc.y), aa);
            }
            col += uSunCol * sp;
            emis = vec3(1.0, 0.84, 0.58) * lit8 * 0.75 * uNight;
          }
          else { col = mix(col, env * base * 1.6, 0.35) + uSunCol * base * sp; emis = base * vec3(1.0, 0.85, 0.6) * 0.42 * uNight; }
        } else if (style > 5.5) emis = base * 1.25 * uNight;
        else emis = base * vec3(1.0, 0.86, 0.66) * 0.36 * uNight;
      } else {
        // крыши и глухие стены
        float roofN = vnoise(vW.xz * 0.5) * 0.12 + 0.94;
        col = base * lightW;
        if (n.y > 0.5) {
          col *= roofN;
          #ifdef HQ
          if (n.y < 0.985) {
            // скат: ряды черепицы или фальцы — линии одной высоты
            float rows = vW.y * 3.3;
            float raa = clamp(1. - fwidth(rows) * 1.5, 0., 1.);
            col *= mix(1., 0.84 + 0.16 * smoothstep(0.0, 0.3, fract(rows)), raa);
            col *= mix(1., 0.9 + 0.2 * vnoise(vW.xz * 0.9), raa);
          } else {
            // плоская: гравий и заплатки
            col *= 0.9 + 0.2 * vnoise(vW.xz * 0.11 + seed * 10.);
          }
          #endif
        }
      }
      // затенение у земли
      float ao = mix(0.55, 1.0, clamp(vUV.y / 9.0, 0., 1.));
      col *= ao;
      col += landingLight(vW, n) * base * 1.5;
      col += emis * (landmark && style < 5.5 ? mix(1., uHdr, 0.35) : uHdr);   // подсветка камня — слабее, окна и вывески — в полную силу
      col = pow(col, vec3(1./2.2));
      gl_FragColor = vec4(applyFog(col, vW), 1.);
    }`;

  /* ---------- огни (ВПП, PAPI, глиссада) ---------- */
  const LIGHT_VS = LOGV + `
    attribute vec3 aCol; attribute float aSize; attribute float aDir;
    uniform float uNight; uniform float uScale; uniform float uTime; uniform vec3 uCamPos;
    varying vec3 vCol; varying float vA;
    void main(){
      vec4 mv = viewMatrix * modelMatrix * vec4(position, 1.);
      float d = -mv.z;
      vCol = aCol;
      float strobe = 1.0;
      if (aDir > 1.5) { float ph = fract(uTime * 2.0 - aDir * 0.0); strobe = step(fract(uTime * 2.0 + (aDir - 2.0)), 0.08); }
      float vis = mix(0.35, 1.0, uNight) * strobe;
      vA = vis;
      gl_PointSize = clamp(aSize * uScale * (0.5 + uNight) * 900.0 / max(d, 1.0), 1.0, 26.0) * (aDir > 1.5 ? 2.0 : 1.0);
      gl_Position = projectionMatrix * mv;
      #include <logdepthbuf_vertex>
    }`;
  const LIGHT_FS = LOGF + `
    varying vec3 vCol; varying float vA;
    void main(){
      #include <logdepthbuf_fragment>
      vec2 c = gl_PointCoord - 0.5; float r = length(c);
      float a = smoothstep(0.5, 0.0, r);
      a = pow(a, 1.6) * vA;
      if (a < 0.01) discard;
      gl_FragColor = vec4(vCol * (1.0 + 2.0 * smoothstep(0.25, 0.0, r)), a);
    }`;

  /* ---------- деревья и фонарные столбы (общая сетка-образец, копии по точкам) ----------
     iPos: x, z, высота, поворот; iCol: цвет кроны (sRGB), ширина кроны. aPart: 0 ствол, 1 крона, 2 тёмная середина кроны,
     3 металл столба, 4 плафон фонаря (ночью светится). Копии ближе uRange.x и дальше uRange.y не рисуются. */
  const TREE_VS = LOGV + `
    attribute float aPart; attribute vec4 iPos; attribute vec4 iCol;
    uniform vec3 uCamPos; uniform float uTime; uniform vec2 uRange;
    varying vec3 vW; varying vec3 vN; varying vec3 vC; varying float vPart; varying float vY;
    void main(){
      vec3 tp = vec3(iPos.x, 0., iPos.y);
      float d = distance(tp, uCamPos);
      vW = vec3(0.); vN = vec3(0., 1., 0.); vC = vec3(0.); vPart = 0.; vY = 0.;
      if (d < uRange.x || d >= uRange.y) { gl_Position = vec4(0., 0., -2., 1.); return; }
      float c = cos(iPos.w), s = sin(iPos.w);
      vec3 p = position;
      p.xz = vec2(c * p.x - s * p.z, s * p.x + c * p.z);
      float w = iCol.a;
      float sway = (aPart > 0.5 && aPart < 2.5) ? sin(uTime * 1.1 + iPos.x * 0.07 + iPos.y * 0.05) * 0.012 * p.y * p.y : 0.;
      vec3 wp = vec3(iPos.x + (p.x * w + sway) * iPos.z, p.y * iPos.z, iPos.y + p.z * w * iPos.z);
      vec3 nn = normal; nn.xz = vec2(c * nn.x - s * nn.z, s * nn.x + c * nn.z); nn.xz /= max(w, 0.3);
      vN = normalize(nn); vW = wp; vC = iCol.rgb; vPart = aPart; vY = position.y;
      gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.);
      #include <logdepthbuf_vertex>
    }`;
  const TREE_FS = LOGF + COMMON + `
    varying vec3 vW; varying vec3 vN; varying vec3 vC; varying float vPart; varying float vY;
    void main(){
      #include <logdepthbuf_fragment>
      vec3 n = normalize(vN);
      if (!gl_FrontFacing) n = -n;
      float leaf = (vPart > 0.5 && vPart < 2.5) ? 1. : 0.;
      vec3 base = vPart < 0.5 ? vec3(0.32, 0.26, 0.21) : vPart < 1.5 ? vC : vPart < 2.5 ? vC * 0.62 : vPart < 3.5 ? vC : vec3(0.9, 0.88, 0.8);
      base = pow(base, vec3(2.2));
      vec3 V = normalize(uCamPos - vW);
      float dist = length(uCamPos - vW);
      float sd = dot(n, uSunDir);
      float wrap = leaf > 0.5 ? clamp((sd + 0.4) / 1.4, 0., 1.) : max(sd, 0.);
      float ln = vnoise(vW.xz * 0.9 + vW.y * 0.6) * 0.55 + vnoise(vW.xz * 2.6 - vW.y * 2.1) * 0.45;
      float lk = leaf * clamp(1. - dist / 900., 0., 1.);
      float tex = mix(1., 0.7 + 0.6 * ln, lk);
      if (vPart < 0.5 && dist < 120.) tex *= 0.78 + 0.4 * vnoise(vec2((vW.x + vW.z) * 9., vW.y * 1.3));   // кора
      float ao = leaf > 0.5 ? mix(0.5, 1.08, smoothstep(0.25, 0.95, vY)) : mix(0.55, 1.0, clamp(vY * 3., 0., 1.));
      vec3 col = base * tex * ao * (uSkyCol * (0.5 + 0.35 * n.y) + uSunCol * wrap * 0.85 + uGroundCol * 0.12);
      col += base * uSunCol * pow(max(dot(-V, uSunDir), 0.), 6.) * 0.3 * leaf;   // листва на просвет
      if (vPart > 3.5) col += vec3(1.0, 0.82, 0.55) * 2.2 * uNight * uHdr;                // плафон фонаря ночью
      col += landingLight(vW, n) * base;
      col = pow(col, vec3(1. / 2.2));
      gl_FragColor = vec4(applyFog(col, vW), 1.);
    }`;
  /* листва ближних деревьев: карточки с текстурой веток и листьев поверх кроны (js: leafCards, leafTexture).
     Нормаль карточки — от центра кроны, поэтому крона освещена как объём, а край у неё рваный, а не гранёный.
     У границы ближней зоны карточки растворяются по альфе (без щелчка при смене детализации). */
  const LEAF_VS = TREE_VS.replace('varying float vY;', 'varying float vY; varying vec2 vUv; varying float vD;')
    .replace('vY = position.y;', 'vY = position.y; vUv = uv; vD = d / uRange.y;');
  const LEAF_FS = LOGF + COMMON + `
    uniform sampler2D uLeaf;
    varying vec3 vW; varying vec3 vN; varying vec3 vC; varying float vPart; varying float vY; varying vec2 vUv; varying float vD;
    void main(){
      #include <logdepthbuf_fragment>
      vec4 tx = texture2D(uLeaf, vUv);
      vec2 tsz = fwidth(vUv) * 256.;
      float a = tx.a * (1. + max(0., log2(max(tsz.x, tsz.y))) * 0.32);   // на дальних мипах листья не редеют
      if (a < mix(0.5, 1.02, smoothstep(0.72, 1., vD))) discard;
      vec3 n = normalize(vN);
      vec3 base = pow(vC, vec3(2.2)) * (0.62 + 0.62 * tx.r) * mix(vec3(1.), vec3(1.08, 1.02, 0.86), tx.g);
      vec3 V = normalize(uCamPos - vW);
      float sd = dot(n, uSunDir);
      float wrap = clamp((sd + 0.5) / 1.5, 0., 1.);
      float ao = mix(0.55, 1.1, smoothstep(0.3, 0.95, vY));
      vec3 col = base * ao * (uSkyCol * (0.5 + 0.35 * n.y) + uSunCol * wrap * 0.85 + uGroundCol * 0.12);
      col += base * uSunCol * pow(max(dot(-V, uSunDir), 0.), 5.) * 0.45;   // листва на просвет
      col += landingLight(vW, n) * base;
      col = pow(col, vec3(1. / 2.2));
      gl_FragColor = vec4(applyFog(col, vW), 1.);
    }`;
  /* дальние деревья — точки-кроны (один вершинный вызов на дерево) */
  const TREEPT_VS = LOGV + `
    attribute vec4 aC;
    uniform vec3 uCamPos; uniform vec2 uRange; uniform float uPx;
    varying vec3 vC; varying vec3 vW;
    void main(){
      float d = distance(vec3(position.x, 0., position.z), uCamPos);
      vC = aC.rgb; vW = position;
      if (d < uRange.x || d >= uRange.y) { gl_Position = vec4(0., 0., -2., 1.); gl_PointSize = 0.; return; }
      vec3 c = vec3(position.x, position.y * 0.62, position.z);
      vW = c;
      vec4 mv = viewMatrix * vec4(c, 1.);
      float fade = smoothstep(uRange.y, uRange.y * 0.86, d);
      gl_PointSize = max(aC.w * uPx / max(-mv.z, 1.) * fade, 0.);
      gl_Position = projectionMatrix * mv;
      #include <logdepthbuf_vertex>
    }`;
  const TREEPT_FS = LOGF + COMMON + `
    varying vec3 vC; varying vec3 vW;
    void main(){
      #include <logdepthbuf_fragment>
      vec2 pc = gl_PointCoord * 2. - 1.;
      float r2 = dot(pc, pc);
      if (r2 > 1.) discard;
      vec3 base = pow(vC, vec3(2.2));
      float sh = 0.7 + 0.32 * (-pc.y) - 0.2 * r2;
      vec3 col = base * sh * (uSkyCol * 0.65 + uSunCol * (0.35 + 0.5 * max(uSunDir.y, 0.)) + uGroundCol * 0.1);
      col = pow(col, vec3(1. / 2.2));
      gl_FragColor = vec4(applyFog(col, vW), 1.);
    }`;
  /* мягкая тень под кроной, вытянутая от солнца (умножается на цвет земли) */
  const SHADOW_VS = LOGV + `
    attribute vec4 iS;
    uniform vec3 uCamPos; uniform vec3 uSunDir; uniform vec2 uRange;
    varying vec2 vQ; varying float vF;
    void main(){
      vec3 tp = vec3(iS.x, 0., iS.y);
      float d = distance(tp, uCamPos);
      vQ = vec2(2.); vF = 0.;
      if (d >= uRange.y || uSunDir.y < 0.04) { gl_Position = vec4(0., 0., -2., 1.); return; }
      vec2 sd = -uSunDir.xz / max(uSunDir.y, 0.3);
      float L = length(sd);
      vec2 dir = L > 0.001 ? sd / L : vec2(1., 0.);
      vec2 perp = vec2(-dir.y, dir.x);
      float rad = iS.w;
      float len = rad + iS.z * L * 0.42;
      vec2 ctr = tp.xz + dir * iS.z * L * 0.5;
      vec2 wp = ctr + dir * position.x * len + perp * position.z * rad;
      vQ = position.xz; vF = smoothstep(uRange.y, uRange.y * 0.8, d);
      gl_Position = projectionMatrix * viewMatrix * vec4(wp.x, 0.22, wp.y, 1.);
      #include <logdepthbuf_vertex>
    }`;
  const SHADOW_FS = LOGF + `
    uniform float uNight;
    varying vec2 vQ; varying float vF;
    void main(){
      #include <logdepthbuf_fragment>
      float r = length(vQ);
      float a = smoothstep(1.0, 0.3, r) * vF * (1. - uNight) * 0.45;
      if (a < 0.003) discard;
      gl_FragColor = vec4(vec3(1. - a), 1.);
    }`;
  /* уличные фонари ночью: светящиеся точки вдоль магистралей */
  const LAMP_VS = LOGV + `
    attribute vec3 aCol;
    uniform float uNight; uniform float uPx;
    varying vec3 vCol; varying float vA;
    void main(){
      vec4 mv = viewMatrix * vec4(position, 1.);
      float d = -mv.z;
      vCol = aCol;
      vA = uNight * smoothstep(6500., 2200., d);
      if (vA < 0.01 || d < 1.) { gl_Position = vec4(0., 0., -2., 1.); gl_PointSize = 0.; return; }
      gl_PointSize = clamp(2.6 * uPx / d, 1.6, 16.);
      gl_Position = projectionMatrix * mv;
      #include <logdepthbuf_vertex>
    }`;
  const LAMP_FS = LOGF + `
    uniform float uHdr;
    varying vec3 vCol; varying float vA;
    void main(){
      #include <logdepthbuf_fragment>
      vec2 c = gl_PointCoord - 0.5; float r = length(c);
      float a = pow(smoothstep(0.5, 0.0, r), 1.5) * vA;
      if (a < 0.01) discard;
      gl_FragColor = vec4(vCol * (1.3 + 2.6 * smoothstep(0.22, 0.0, r)) * uHdr, a);
    }`;
  /* разметка дорог: сплошные и прерывистые линии, видны только вблизи */
  const MARK_VS = LOGV + `
    attribute vec3 aM;
    varying vec3 vW; varying vec3 vM;
    void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vM = aM;
      gl_Position = projectionMatrix * viewMatrix * w;
      #include <logdepthbuf_vertex>
    }`;
  const MARK_FS = LOGF + COMMON + `
    varying vec3 vW; varying vec3 vM;
    void main(){
      #include <logdepthbuf_fragment>
      if (vM.y > 0.5 && fract(vM.x / 9.) > 0.38) discard;
      float d = length(uCamPos - vW);
      bool asph = vM.z > 3.5, walk = !asph && vM.z > 1.5;
      float a = asph ? smoothstep(1500., 800., d) : walk ? smoothstep(1800., 600., d) * 0.62 : smoothstep(900., 250., d) * 0.8;
      if (a < 0.01) discard;
      vec3 c = vM.z > 0.5 ? vec3(0.85, 0.66, 0.2) : vec3(0.86, 0.86, 0.82);
      if (asph) {
        // асфальт: тёмный, с зерном и пятнами заплаток; зерно гаснет вдали
        float gk = smoothstep(500., 60., d);
        float g1 = vnoise(vW.xz * 2.3), g2 = vnoise(vW.xz * 0.09 + 3.1), g3 = vnoise(vW.xz * 0.6 + 7.7);
        c = vec3(0.25, 0.25, 0.26) * (0.9 + 0.2 * g2) * mix(1., 0.88 + 0.24 * g1, gk) * mix(1., 0.92 + 0.12 * step(0.72, g3), gk);
      }
      if (walk) {
        // тротуар: светлый бордюр у дороги, плитка, у домов темнее
        float t = vM.z - 2.;
        c = mix(vec3(0.6, 0.59, 0.56), vec3(0.5, 0.49, 0.47), smoothstep(0.5, 1., t));
        c = mix(c, vec3(0.8, 0.79, 0.76), smoothstep(0.1, 0.0, t));
        float tl = step(0.92, fract(vM.x / 1.8)) * smoothstep(400., 120., d);
        c *= 1. - 0.12 * tl;
      }
      vec3 alb = pow(c, vec3(2.2));
      c = alb * (uSkyCol * 0.55 + uSunCol * max(uSunDir.y, 0.) * 0.95) + landingLight(vW, vec3(0., 1., 0.)) * 0.6;
      // ночью улица в свете фонарей: пятна света вдоль дороги (фонари через ~34 м), как у огней на снимке под полосами
      if (uNight > 0.01) { float pool = 0.3 + 0.7 * pow(0.5 + 0.5 * cos(vM.x * 0.185), 2.); c += alb * vec3(1.0, 0.68, 0.38) * uNight * 2.4 * pool * mix(1., uHdr, 0.6); }
      gl_FragColor = vec4(applyFog(pow(c, vec3(1. / 2.2)), vW), a);
    }`;

  /* ---------- копии коробок на крышах (кондиционеры, трубы, будки): единичная коробка, у копии — место, поворот, размер, цвет ---------- */
  const BOXI_VS = LOGV + `
    attribute vec4 iP; attribute vec3 iS; attribute vec3 iC;
    varying vec3 vW; varying vec3 vN; varying vec3 vCol; varying float vY;
    void main(){
      float c = cos(iP.w), s = sin(iP.w);
      vec3 p = position * vec3(iS.x, iS.z, iS.y);
      vec3 w = vec3(iP.x + p.x * c - p.z * s, iP.y + p.y, iP.z + p.x * s + p.z * c);
      vN = vec3(normal.x * c - normal.z * s, normal.y, normal.x * s + normal.z * c);
      vW = w; vCol = iC; vY = p.y;
      gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
      #include <logdepthbuf_vertex>
    }`;
  const BOXI_FS = LOGF + COMMON + `
    varying vec3 vW; varying vec3 vN; varying vec3 vCol; varying float vY;
    void main(){
      #include <logdepthbuf_fragment>
      vec3 n = normalize(vN);
      vec3 base = pow(vCol, vec3(2.2));
      vec3 col = base * (uSkyCol * (0.55 + 0.45 * n.y) * 0.75 + uSunCol * max(dot(n, uSunDir), 0.) * 0.95 + uGroundCol * 0.15);
      col *= mix(0.72, 1., clamp(vY / 1.2, 0., 1.));
      col += landingLight(vW, n) * base * 1.5;
      gl_FragColor = vec4(applyFog(pow(col, vec3(1. / 2.2)), vW), 1.);
    }`;

  /* ---------- ограды парков и кладбищ («Высокое»): aE.x — метры вдоль ограды, aE.y — высота (меньше 0 — каменная стенка) ---------- */
  const FENCE_VS = LOGV + `
    attribute vec2 aE;
    varying vec3 vW; varying vec2 vE; varying vec3 vN;
    void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vE = aE; vN = normal;
      gl_Position = projectionMatrix * viewMatrix * w;
      #include <logdepthbuf_vertex>
    }`;
  const FENCE_FS = LOGF + COMMON + `
    varying vec3 vW; varying vec2 vE; varying vec3 vN;
    void main(){
      #include <logdepthbuf_fragment>
      float y = vW.y, H = abs(vE.y);
      bool stone = vE.y < 0.;
      float cb = vE.x / 0.15;
      float aaB = clamp(1. - fwidth(cb) * 1.5, 0., 1.);
      float solid = stone ? 1. : max(step(y, 0.35), max(step(H - 0.08, y), step(abs(y - H * 0.6), 0.035)));
      if (solid < 0.5 && aaB > 0.5 && fract(cb) > 0.3) discard;            // прутья решётки (вдали — сплошная полоса)
      vec3 c = stone ? vec3(0.5, 0.48, 0.44) * (0.9 + 0.2 * hash12(floor(vec2(vE.x / 0.9, y / 0.3)))) : y < 0.36 ? vec3(0.52, 0.5, 0.47) : vec3(0.07, 0.08, 0.075);
      vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
      c = pow(c, vec3(2.2));
      vec3 col = c * (uSkyCol * 0.7 + uSunCol * max(dot(n, uSunDir), 0.) * 0.9 + uGroundCol * 0.15) + landingLight(vW, n) * c * 1.5;
      gl_FragColor = vec4(applyFog(pow(col, vec3(1. / 2.2)), vW), 1.);
    }`;

  /* ---------- небо ---------- */
  /* ---------- вывески на фасадах: щит с надписью, освещён как стена, ночью светятся буквы ---------- */
  const SIGN_VS = LOGV + `
    varying vec2 vUv; varying vec3 vW;
    void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
      #include <logdepthbuf_vertex>
    }`;
  const SIGN_FS = LOGF + COMMON + `
    uniform sampler2D map; uniform float uOp; uniform vec3 uNrm;
    varying vec2 vUv; varying vec3 vW;
    void main(){
      #include <logdepthbuf_fragment>
      vec4 t = texture2D(map, vUv);
      vec3 c = pow(t.rgb, vec3(2.2));
      float glow = smoothstep(0.55, 0.85, max(t.r, max(t.g, t.b)));   // светлые буквы и рамка
      vec3 lit = c * (uSkyCol * 0.6 + uSunCol * max(dot(uNrm, uSunDir), 0.) * 0.9 + 0.03);
      lit += c * uNight * (glow * 1.5 * uHdr + 0.06);
      gl_FragColor = vec4(applyFog(pow(lit, vec3(1. / 2.2)), vW), uOp);
    }`;

  const SKY_VS = `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_Position = p.xyww; }`;
  const SKY_FS = `
    uniform vec3 uSunDir; uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uSunCol; uniform float uNight; uniform vec3 uFogCol;
    varying vec3 vD;
    float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453); }
    void main(){
      vec3 d = normalize(vD);
      float t = clamp(d.y, 0., 1.);
      vec3 col = mix(uHorizon, uZenith, pow(t, 0.55));
      col = mix(uFogCol, col, smoothstep(0.0, 0.07, d.y));
      float sd = max(dot(d, uSunDir), 0.);
      col += uSunCol * (pow(sd, 900.) * 18. + pow(sd, 18.) * 0.18 + pow(sd, 4.) * 0.08) * (1. - uNight * 0.85);
      if (uNight > 0.3 && d.y > 0.) {
        vec3 g = floor(d * 380.);
        float s = step(0.9975, h(g)) * (0.5 + 0.5 * h(g + 1.));
        col += vec3(s) * (uNight - 0.3) * 1.4 * t;
      }
      gl_FragColor = vec4(col, 1.);
    }`;

  /* ---------- облака ---------- */
  const CLOUD_VS = LOGV + `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
    #include <logdepthbuf_vertex>
  }`;
  const CLOUD_FS = LOGF + `
    uniform float uCover; uniform float uTime; uniform vec3 uSunCol; uniform vec3 uSkyCol; uniform vec3 uCamPos; uniform vec3 uFogCol; uniform float uFogDens; uniform float uShade;
    varying vec3 vW;
    float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
    float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash12(i),hash12(i+vec2(1,0)),f.x), mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),f.x), f.y); }
    float fbm(vec2 p){ float s=0., a=0.5; for(int i=0;i<5;i++){ s += a*vn(p); p = p*2.03 + 17.1; a *= 0.5; } return s; }
    void main(){
      #include <logdepthbuf_fragment>
      vec2 p = vW.xz / 2600. + vec2(uTime * 0.004, uTime * 0.002);
      float n = fbm(p);
      float a = smoothstep(1.0 - uCover, 1.0 - uCover + 0.22, n);
      if (a < 0.01) discard;
      float d = length(vW - uCamPos);
      float fade = 1.0 - smoothstep(25000., 42000., d);
      vec3 c = mix(uSkyCol * 0.85, uSunCol * 1.05, 0.55 + 0.45 * (n - 0.5)) * uShade;
      float f = 1.0 - exp(-pow(d * uFogDens * 0.6, 1.3));
      c = mix(c, uFogCol, clamp(f, 0., 1.));
      gl_FragColor = vec4(c, a * 0.92 * fade);
    }`;

  class World {
    constructor(renderer, scene, cityId, settings) {
      this.renderer = renderer;
      this.scene = scene;
      this.city = CITIES[cityId];
      this.cityId = cityId;
      this.settings = settings;
      this.U = commonUniforms();
      this.chunks = [];
      this.runways = [];
      this.lightMats = [];
      this.time = 0;
      this.hours = 12;
      this.weather = { vis: 30000, cover: 0.25, base: 1500, wind: [0, 0], gust: 0, turb: 0 };
      // постройка по кусочкам во время полёта (см. BuildQueue внизу файла): не больше ~3 мс на кадр
      this.buildQueue = new BuildQueue(3);
    }

    async load(progress) {
      const p = progress || (() => {});
      // шаг с показом: полоса загрузки успевает перерисоваться (иначе последние шаги идут одним куском и полоса стоит)
      const pf = async (f, msg) => { p(f, msg); await frame(); };
      p(0.02, 'Загружаем карту города…');
      // все три файла читаются одновременно (в фоновом потоке, если можно), ждём по порядку
      const id = this.cityId, F = this.city.files;
      const need = (G) => !(window[G] && window[G][id]);
      const xf = F && F[2];
      const pData = need('CITY_DATA') ? loadCityFile(F[0], 'CITY_DATA', id, 'data') : null;
      const pTex = need('CITY_TEX') ? loadCityFile(F[1], 'CITY_TEX', id, 'tex') : null;
      const pExtra = xf && need('CITY_EXTRA') ? loadCityFile(xf, 'CITY_EXTRA', id, 'extra') : null;
      if (pTex) pTex.catch(() => {}); if (pExtra) pExtra.catch(() => {});
      if (pData) await pData;
      p(0.12, 'Загружаем снимки земли…');
      if (pTex) await pTex;
      // деревья, парки, дороги и заметные места (data/<город>_extra.js) — по желанию: без них город строится как раньше
      if (pExtra) {
        p(0.16, 'Загружаем парки и улицы…');
        try { await pExtra; } catch (e) { console.warn('Нет данных о парках и улицах', e.message); }
      }
      this.data = window.CITY_DATA[this.cityId];
      this.tex = window.CITY_TEX[this.cityId];
      this.extra = (window.CITY_EXTRA && window.CITY_EXTRA[this.cityId]) || null;
      this.qLevel = qLevelOf(this.settings);
      this.look = cityLook(this.cityId);
      const o = this.data.origin;
      this.kx = Math.cos(o[0] * DEG) * 111320;
      this.kz = 110574;
      // знаковые сооружения: какие дома из OpenStreetMap и какие мосты заменяются моделями
      this.lmPlan = null;
      try { this.lmPlan = window.Landmarks && Landmarks.prepare ? Landmarks.prepare(this, this.cityId) : null; } catch (e) { console.warn('Landmarks.prepare', e); }
      p(0.2, 'Раскладываем землю и воду…');
      await this.buildGround();
      p(0.3, 'Строим кварталы…');
      await this.buildBuildings((f) => p(0.3 + f * 0.55, 'Строим кварталы… ' + Math.round(f * 100) + '%'));
      await pf(0.87, 'Размечаем полосы аэропортов…');
      this.buildAirports();
      await pf(0.9, 'Наводим мосты…');
      await this.buildBridges();
      await pf(0.92, 'Размечаем улицы и ставим фонари…');
      try { this.buildStreets(); } catch (e) { console.warn('Улицы', e); }
      try { this.buildFences(); } catch (e) { console.warn('Ограды', e); }
      await pf(0.94, 'Ставим знаменитые здания…');
      try { this.landmarks = window.Landmarks ? Landmarks.build(this, this.cityId) : null; } catch (e) { console.warn('Landmarks.build', e); this.landmarks = null; }
      await pf(0.95, 'Сажаем деревья…');
      try { this.trees = new TreeSys(this); } catch (e) { console.warn('Деревья', e); this.trees = null; }
      try { this.buildPlaces(); } catch (e) { console.warn('Вывески', e); }
      await pf(0.96, 'Зажигаем небо…');
      this.buildSky();
      this.setTime(12);
      await pf(0.97, 'Запускаем машины и катера…');
      // машины, люди и катера (js/life.js) — если модуль подключён
      try { this.life = window.Life && Life.build ? Life.build(this, this.cityId) : null; } catch (e) { console.warn('Life.build', e); this.life = null; }
      p(1, 'Готово');
    }

    project(lat, lon) {
      const o = this.data.origin;
      return { x: (lon - o[1]) * this.kx, z: -(lat - o[0]) * this.kz };
    }
    unproject(x, z) {
      const o = this.data.origin;
      return { lat: o[0] - z / this.kz, lon: o[1] + x / this.kx };
    }

    /* ---------- земля ---------- */
    async buildGround() {
      const t = this.tex, d = this.data;
      const mk = async (src, rect) => {
        let img = typeof src === 'string' ? await loadImage(src) : src; // ImageBitmap — уже раскодировано фоновым потоком
        if (rect && SEA_FIX[this.cityId]) img = this.seaFix(img, rect, SEA_FIX[this.cityId]);
        const tx = new THREE.Texture(img);
        tx.flipY = false; // строки картинки идут с севера на юг — как ось Z мира
        tx.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
        tx.minFilter = THREE.LinearMipmapLinearFilter;
        tx.needsUpdate = true;
        // раскодированная картинка (ImageBitmap, ~15–60 МБ) после загрузки в видеокарту не нужна — кроме снимка для карт (wide)
        if (src !== t.wide && typeof ImageBitmap !== 'undefined') tx.onUpdate = () => { for (const q of [src, img]) if (q instanceof ImageBitmap) try { q.close(); } catch (e) { /* уже */ } };
        return { tx, img };
      };
      const wide = await mk(t.wide), wideM = await mk(t.wideMask, d.wide), core = await mk(t.core), coreM = await mk(t.coreMask, d.core);
      this.wideImg = wide.img;
      const U = Object.assign({}, this.U, {
        tWide: { value: wide.tx }, mWide: { value: wideM.tx }, tCore: { value: core.tx }, mCore: { value: coreM.tx },
        rWide: { value: new THREE.Vector4(...d.wide) }, rCore: { value: new THREE.Vector4(...d.core) },
        nP: { value: 0 },
      });
      const blank = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1); blank.needsUpdate = true;
      for (let i = 0; i < 3; i++) {
        U['tP' + i] = { value: blank }; U['mP' + i] = { value: blank }; U['rP' + i] = { value: new THREE.Vector4(1e9, 1e9, 1e9 + 1, 1e9 + 1) };
      }
      this.patchMasks = [];
      for (let i = 0; i < Math.min(3, d.patches.length); i++) {
        const pt = d.patches[i];
        const a = await mk(t.patches[i].img), b = await mk(t.patches[i].mask, [pt.x0, pt.z0, pt.x1, pt.z1]);
        U['tP' + i].value = a.tx; U['mP' + i].value = b.tx; U['rP' + i].value = new THREE.Vector4(pt.x0, pt.z0, pt.x1, pt.z1);
        this.patchMasks.push({ rect: [pt.x0, pt.z0, pt.x1, pt.z1], data: this.maskData(b.img) });
      }
      U.nP.value = Math.min(3, d.patches.length);
      U.tDet = { value: this.detailTexture() }; U.uDetK = { value: this.qLevel >= 1 ? 1 : 0 };
      this.groundMat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: GROUND_VS, fragmentShader: GROUND_FS, extensions: { derivatives: true } });
      const size = 300000;
      // сетка вместо одного квадрата: у огромных треугольников глубина считается неточно,
      // и земля «вылезает» поверх самолёта и разметки. Возле камеры ячейки по 250 м, дальше крупнее.
      const ax = [0]; for (let v = 250; v <= 4000; v += 250) ax.push(v);
      for (let v = 6000; v < size / 2; v *= 1.5) ax.push(Math.round(v)); ax.push(size / 2);
      const line = ax.slice(1).reverse().map((v) => -v).concat(ax), N = line.length;
      const gp = new Float32Array(N * N * 3), gi = [];
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = (j * N + i) * 3; gp[k] = line[i]; gp[k + 1] = 0; gp[k + 2] = line[j]; }
      for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) { const q = j * N + i; gi.push(q, q + N, q + 1, q + 1, q + N, q + N + 1); }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(gp, 3));
      geo.setIndex(gi);
      const mesh = new THREE.Mesh(geo, this.groundMat);
      mesh.frustumCulled = false;
      mesh.renderOrder = -1;
      this.scene.add(mesh);
      this.groundMesh = mesh;
      // маски воды на CPU (для посадки на воду)
      this.wideMask = { rect: d.wide, data: this.maskData(wideM.img) };
      this.coreMask = { rect: d.core, data: this.maskData(coreM.img) };
    }

    /* В данных части городов море у края карты не залито (там кончается выгрузка OpenStreetMap):
       внутри заданного контура всё, что не похоже на сушу с дорогами и аэродромом, считаем водой. */
    seaFix(img, rect, fix) {
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      const poly = fix.poly.map((q) => this.project(q[0], q[1]));
      const W = c.width, H = c.height, sx = (rect[2] - rect[0]) / W, sz = (rect[3] - rect[1]) / H;
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (const q of poly) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); z0 = Math.min(z0, q.z); z1 = Math.max(z1, q.z); }
      const R = Math.max(1, Math.round(fix.close / sx));
      const px0 = Math.max(0, Math.floor((x0 - rect[0]) / sx) - R), px1 = Math.min(W, Math.ceil((x1 - rect[0]) / sx) + R);
      const pz0 = Math.max(0, Math.floor((z0 - rect[1]) / sz) - R), pz1 = Math.min(H, Math.ceil((z1 - rect[1]) / sz) + R);
      const w = px1 - px0, h = pz1 - pz0;
      if (w <= 0 || h <= 0) return c;
      const id = g.getImageData(px0, pz0, w, h), d = id.data;
      let a = new Uint8Array(w * h), b = new Uint8Array(w * h);
      for (let i = 0; i < w * h; i++) a[i] = (d[i * 4 + 1] > 70 || d[i * 4 + 2] > 70) ? 1 : 0;
      // «закрытие»: расширяем размеченную сушу и сжимаем обратно, чтобы перроны и рулёжки аэродрома остались сушей
      const pass = (src, dst, horiz, need) => {
        const n = horiz ? w : h, m = horiz ? h : w;
        for (let j = 0; j < m; j++) {
          let cnt = 0;
          const at = (i) => (i < 0 || i >= n) ? (need ? 1 : 0) : src[horiz ? j * w + i : i * w + j];
          for (let i = -R; i <= R; i++) cnt += at(i);
          for (let i = 0; i < n; i++) {
            dst[horiz ? j * w + i : i * w + j] = need ? (cnt === 2 * R + 1 ? 1 : 0) : (cnt > 0 ? 1 : 0);
            cnt += at(i + R + 1) - at(i - R);
          }
        }
      };
      pass(a, b, true, false); pass(b, a, false, false); pass(a, b, true, true); pass(b, a, false, true);
      const inPoly = (x, z) => { let ins = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const pi = poly[i], pj = poly[j]; if ((pi.z > z) !== (pj.z > z) && x < (pj.x - pi.x) * (z - pi.z) / (pj.z - pi.z) + pi.x) ins = !ins; } return ins; };
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const k = j * w + i;
        if (a[k] || d[k * 4] > 140) continue;
        if (!inPoly(rect[0] + (px0 + i + 0.5) * sx, rect[1] + (pz0 + j + 0.5) * sz)) continue;
        d[k * 4] = 255; d[k * 4 + 1] = 0; d[k * 4 + 2] = 0;
      }
      g.putImageData(id, px0, pz0);
      return c;
    }

    /* плиточная текстура мелкого зерна земли (256×256, повторяется без швов): несколько октав периодического шума */
    detailTexture() {
      const N = 256, out = new Uint8Array(N * N * 4), oct = [[8, 0.42], [16, 0.26], [32, 0.17], [64, 0.1], [128, 0.05]];
      const h = (x, y, f) => { const v = Math.sin(((x % f + f) % f) * 127.1 + ((y % f + f) % f) * 311.7 + f * 74.7) * 43758.5453; return v - Math.floor(v); };
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        let v = 0;
        for (const [f, a] of oct) {
          const fx = x / N * f, fy = y / N * f, ix = Math.floor(fx), iy = Math.floor(fy);
          let tx = fx - ix, ty = fy - iy; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
          const a0 = h(ix, iy, f), a1 = h(ix + 1, iy, f), b0 = h(ix, iy + 1, f), b1 = h(ix + 1, iy + 1, f);
          v += a * (a0 + (a1 - a0) * tx + (b0 - a0 + (a0 - a1 - b0 + b1) * tx) * ty);
        }
        const c = Math.max(0, Math.min(255, Math.round((v - 0.5) * 1.8 * 255 + 128)));
        const i = (y * N + x) * 4; out[i] = out[i + 1] = out[i + 2] = c; out[i + 3] = 255;
      }
      const t = new THREE.DataTexture(out, N, N);
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true; t.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy()); t.needsUpdate = true;
      return t;
    }

    maskData(img) {
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      return { w: c.width, h: c.height, px: g.getImageData(0, 0, c.width, c.height).data };
    }

    sampleMask(m, x, z) {
      const r = m.rect;
      const u = (x - r[0]) / (r[2] - r[0]), v = (z - r[1]) / (r[3] - r[1]);
      if (u < 0 || v < 0 || u >= 1 || v >= 1) return null;
      const d = m.data;
      const i = ((Math.floor(v * d.h) * d.w) + Math.floor(u * d.w)) * 4;
      return [d.px[i], d.px[i + 1], d.px[i + 2]];
    }

    isWater(x, z) {
      for (const pm of this.patchMasks) { const s = this.sampleMask(pm, x, z); if (s) return s[0] > 140; }
      let s = this.sampleMask(this.coreMask, x, z);
      if (s) return s[0] > 140;
      s = this.sampleMask(this.wideMask, x, z);
      return s ? s[0] > 140 : false;
    }

    /* маска земли в точке: out = [вода, дороги и ночные огни, зелень] 0…255 из самой подробной карты; false — за картой */
    maskInto(x, z, out) {
      const ms = this._masks || (this._masks = this.patchMasks.concat([this.coreMask, this.wideMask]));
      for (let k = 0; k < ms.length; k++) {
        const m = ms[k], r = m.rect;
        const u = (x - r[0]) / (r[2] - r[0]), v = (z - r[1]) / (r[3] - r[1]);
        if (u < 0 || v < 0 || u >= 1 || v >= 1) continue;
        const d = m.data, i = ((Math.floor(v * d.h) * d.w) + Math.floor(u * d.w)) * 4;
        out[0] = d.px[i]; out[1] = d.px[i + 1]; out[2] = d.px[i + 2];
        return true;
      }
      return false;
    }

    /* ---------- здания ---------- */
    async buildBuildings(progress) {
      const d = this.data;
      this.bldMat = new THREE.ShaderMaterial({ uniforms: this.U, vertexShader: BLD_VS, fragmentShader: BLD_FS, extensions: { derivatives: true }, defines: bldDefines(this.qLevel, this.cityId) });
      // у моделей знаковых зданий нет атрибута aF — подставляем нули
      this.bldMat.defaultAttributeValues = Object.assign({}, this.bldMat.defaultAttributeValues, { aF: [0, 0] });
      this.boxMat = new THREE.ShaderMaterial({ uniforms: this.U, vertexShader: BOXI_VS, fragmentShader: BOXI_FS });
      this.grid = new Map();
      this.blds = [];
      // два слоя данных: основной (первые n0 зданий чанка) и дальние районы; дальние — только на «Высоком» и при памяти больше 4 ГБ
      const dm = navigator.deviceMemory;
      this.coreOnly = this.qLevel < 2 || (dm !== undefined && dm <= 4);
      this.bldStat = { bytes: 0, verts: 0, tris: 0, n: 0, t0: performance.now() };
      const G = 100;
      const total = d.chunks.length;
      let t0 = performance.now();
      for (let ci = 0; ci < total; ci++) {
        const ch = d.chunks[ci];
        let mesh = null;
        try { mesh = this.buildChunk(ch, G); } catch (e) { console.warn('Квартал не построен', ci, e); }
        if (mesh) { this.scene.add(mesh); this.chunks.push({ mesh, cx: ch.cx, cz: ch.cz }); }
        if (performance.now() - t0 > (this.sliceMs || 40)) { progress(ci / total); await frame(); t0 = performance.now(); }
      }
      progress(1);
      this.bldStat.ms = Math.round(performance.now() - this.bldStat.t0);
    }

    buildChunk(ch, G) {
      const meta = b64(ch.meta, Uint8Array);
      const rings = b64(ch.rings, Uint16Array);
      const pts = b64(ch.pts, Int16Array);
      const ext = ch.ext ? b64(ch.ext, Uint8Array) : null;
      const ES = this.data.extStride || 8;
      const dv = new DataView(meta.buffer);
      const BIG = new GB(), SMALL = new GB(), DET = this.qLevel >= 1 ? new GB() : null, BX = this.qLevel >= 1 ? new IB() : null;
      let ri = 0, pi = 0;
      const cx = ch.cx, cz = ch.cz;
      const city = this.cityId, LK = this.look, Q = this.qLevel;
      const skipB = this.lmPlan && this.lmPlan.skipBuilding;
      const mk = [0, 0, 0];
      const core = this.data.core;
      const nB = this.coreOnly && ch.n0 !== undefined ? Math.min(ch.n, ch.n0) : ch.n;
      const stat = this.bldStat;
      for (let b = 0; b < nB; b++) {
        const o = b * 14;
        const f0 = meta[o];
        const outer = ch.n0 !== undefined && b >= ch.n0;   // дальний район: простые призмы без деталей
        const roof = f0 & 7, facade = (f0 >> 3) & 3;
        let roofH = meta[o + 1] / 2;
        const h = dv.getUint16(o + 2, true) / 10;
        const minh = dv.getUint16(o + 4, true) / 10;
        let wr = meta[o + 6] / 255, wg = meta[o + 7] / 255, wb = meta[o + 8] / 255;
        const rr = meta[o + 9], rg = meta[o + 10], rb = meta[o + 11];
        const nr = meta[o + 12];
        const e = b * ES;
        const kind = ext ? ext[e] : 0, levels = ext ? ext[e + 1] : 0, roofX = ext ? ext[e + 2] : -1;
        const wmat = ext ? ext[e + 3] : 0, flags = ext ? ext[e + 5] : 0, rmat = ext ? ext[e + 6] : 0, rori = ext ? ext[e + 7] : 0;
        const ringsXZ = [];
        for (let k = 0; k < nr; k++) {
          const n = rings[ri++];
          const arr = new Float32Array(n * 2);
          for (let j = 0; j < n; j++) { arr[j * 2] = pts[pi++] / 4 + cx; arr[j * 2 + 1] = pts[pi++] / 4 + cz; }
          ringsXZ.push(arr);
        }
        const r0 = ringsXZ[0], n0 = r0.length / 2;
        if (n0 < 3) continue;
        let A2 = 0, per = 0, mx = 0, mz = 0;
        for (let j = 0; j < n0; j++) {
          const j2 = (j + 1) % n0;
          A2 += r0[j * 2] * r0[j2 * 2 + 1] - r0[j2 * 2] * r0[j * 2 + 1];
          per += Math.hypot(r0[j2 * 2] - r0[j * 2], r0[j2 * 2 + 1] - r0[j * 2 + 1]);
          mx += r0[j * 2]; mz += r0[j * 2 + 1];
        }
        mx /= n0; mz /= n0;
        if (skipB && skipB(mx, mz, h, minh)) continue;
        const area = Math.abs(A2) / 2;
        if (area < 12 && h < 6) continue;   // будки и сараи меньше 12 м² не видны с самолёта
        stat.n++;
        const T = (h >= 22 || area >= 900) ? BIG : SMALL;
        const seed = ((b * 2654435761) % 1000) / 1000;
        const s2 = frac(seed * 7.13 + 0.37), s3 = frac(seed * 13.7 + 0.71);
        const isPart = (flags & 16) !== 0;
        const halfW = area / Math.max(per, 1);   // примерно половина ширины дома
        // терминалы, ангары и прочие большие здания на аэродроме: стекло и металл, плоская металлическая крыша
        const aero = area > 800 && h - minh > 3.5 && (kind === 13 || kind === 0 || kind === 3 || kind === 4 || kind === 5 || kind === 11) && this.inAerodrome(mx, mz);
        // стиль фасада и цвет стен (если цвет не настоящий — палитра города)
        const st = aero ? (h - minh > 16 ? 3 : 11) : pickStyle(city, facade, kind, h, area, per * per / Math.max(area, 1), seed, minh);
        if (aero) { const c = seed < 0.5 ? [0.74, 0.77, 0.8] : seed < 0.8 ? [0.62, 0.67, 0.72] : [0.82, 0.82, 0.8]; wr = c[0]; wg = c[1]; wb = c[2]; }
        else if (ext && !(flags & 4)) { const c = wallColor(LK, st, kind, wmat, h, s2); const vary = 0.94 + seed * 0.1; wr = c[0] * vary; wg = c[1] * vary; wb = c[2] * vary; }
        else { const vary = 0.88 + seed * 0.2; wr *= vary; wg *= vary; wb *= vary; }
        const wcol = [wr, wg, wb];
        // форма крыши: точная из данных, иначе старый код, иначе — по обычаю города
        let shape = ext ? roofX : OLD_ROOF[roof] || 0;
        if (!ext && roof === 1 && roofH > 0.8 * Math.sqrt(area)) shape = 3;
        if (shape === 6) shape = 0;
        // Дубай: виллы почти все с плоскими светлыми крышами — угаданные сборкой скаты оставляем лишь у пятой части
        if (city === 'dubai' && ext && !(flags & 64) && (shape === 1 || shape === 2 || shape === 8 || shape === 10) && s3 >= 0.2) shape = 0;
        if ((outer || (Q === 0 && !(flags & 64))) && shape !== 4 && shape !== 5 && shape !== 7) shape = 0;
        if (aero && shape !== 4 && shape !== 11) { shape = 0; roofH = 0; }
        let addRoof = false, autoH = roofH < 0.6;
        if (shape === 0 && !aero && !outer && Q >= 1 && roofH < 0.6 && !(flags & 64) && minh < 1 && !isPart && h > 3.5 && h < 60) {
          const a = autoRoof(city, kind, h, area, st, s3);
          if (a) { shape = a; addRoof = true; }
        }
        if (shape && roofH < 0.6) roofH = defRoofH(shape, h - minh, halfW, city, s3);
        if (addRoof) roofH = Math.min(roofH, Math.max(1.2, h * 0.45));
        const wallTop = shape ? (addRoof ? h : Math.max(minh + 0.5, h - roofH)) : h;
        const top = addRoof ? h + roofH : h;
        let roofCol;
        // цвет из данных — только настоящий (roof:colour) или в старых данных без ext; угаданный сборкой — по палитре города
        if (aero) roofCol = s3 < 0.6 ? [0.76, 0.78, 0.8] : [0.62, 0.66, 0.7];
        else if ((rr || rg || rb) && (!ext || (flags & 8))) roofCol = [rr / 255, rg / 255, rb / 255];
        else roofCol = roofColor(LK, shape, rmat, s2, s3, city, kind);
        // витрины на стенах вдоль заметных улиц (по маске дорог), высокий первый этаж
        let shopW = null;
        if (!outer && minh < 1 && h >= 6 && SHOP_KIND[kind] && st !== 0 && st !== 1 && st !== 3 && st !== 14) {
          const s = A2 > 0 ? 1 : -1;
          for (let j = 0; j < n0; j++) {
            const j2 = (j + 1) % n0;
            const x1 = r0[j * 2], z1 = r0[j * 2 + 1], dx = r0[j2 * 2] - x1, dz = r0[j2 * 2 + 1] - z1, L = Math.hypot(dx, dz);
            if (L < 5) continue;
            const nx = s * dz / L, nz = -s * dx / L;
            if (this.maskInto(x1 + dx * 0.5 + nx * 7, z1 + dz * 0.5 + nz * 7, mk) && mk[0] < 140 && (mk[1] >= 178 || (kind === 4 && mk[1] >= 105))) {
              if (!shopW) shopW = new Uint8Array(n0);
              shopW[j] = 1;
            }
          }
        }
        const tallG = minh < 1 && (st === 9 || shopW !== null);
        let fh = 0;
        if (levels > 0) {
          const lv = levels - (tallG ? 1 : 0), hh = wallTop - minh - (tallG ? 4.4 : 0);
          if (lv >= 1) { const f = hh / lv; if (f >= 2.5 && f <= 6.5) fh = f; }
        }
        const fBase = tallG ? 2 : 0;
        const wallStyle = st + seed * 0.9;
        // стены
        for (let k = 0; k < ringsXZ.length; k++) {
          const r = ringsXZ[k];
          const n = r.length / 2;
          const s = (ringArea2(r) > 0 ? 1 : -1) * (k > 0 ? -1 : 1);
          let pu = 0;
          for (let j = 0; j < n; j++) {
            const j2 = (j + 1) % n;
            const x1 = r[j * 2], z1 = r[j * 2 + 1], x2 = r[j2 * 2], z2 = r[j2 * 2 + 1];
            const dx = x2 - x1, dz = z2 - z1;
            const L = Math.hypot(dx, dz);
            if (L < 0.05) continue;
            const nx = s * dz / L, nz = -s * dx / L;
            const fl = fBase + (k === 0 && shopW && shopW[j] ? 1 : 0) + (WMAT_CLS[wmat] || 0) * 4;
            T.wall(x1, z1, x2, z2, minh, wallTop, nx, nz, s, wcol, pu, pu + L, wallStyle, fh, fl);
            pu += L;
          }
        }
        // крыша
        let done = false, ridge = null;
        if (shape === 9) {
          // мансарда: крутой скат со слуховыми окнами, сверху плоская площадка
          const d1 = Math.min(1.1 + s3 * 0.5, halfW * 0.6);
          done = !!this.bandRoof(T, ringsXZ, wallTop, d1, roofH, roofCol, city === 'paris' || st === 9 ? 15 + seed * 0.9 : 0.5, true);
        } else if (shape === 1 || shape === 10 || shape === 2 || shape === 8 || shape === 11) {
          const hip = shape === 2 || shape === 8;
          const ob = ringsXZ.length === 1 && n0 <= 24 ? obbOf(r0) : null;
          if (ob && area / (4 * ob.a * ob.b) > 0.78 && ob.b > 1.5) {
            const across = rori === 2;
            const bb = across ? ob.a : ob.b;
            const rise = autoH ? clamp(bb * PITCH[city] , 1.0, 10) : roofH;
            this.gableRoof(T, ob, wallTop, rise, hip, roofCol, wcol, across);
            done = true; ridge = { ob, rise, across, hip };
          } else {
            const d = Math.min(halfW * 0.85, Math.max(roofH, 1.5) / PITCH[city]);
            done = !!this.bandRoof(T, ringsXZ, wallTop, d, Math.min(roofH, d * PITCH[city] * 1.15), roofCol, 0.5, true);
          }
        } else if (shape === 3 || shape === 4 || shape === 5 || shape === 7) {
          let prof;
          if (shape === 4) prof = [[1, 0], [0.92, 0.38], [0.71, 0.71], [0.38, 0.92], [0, 1]];
          else if (shape === 5) prof = [[1, 0], [1.22, 0.18], [1.2, 0.36], [0.9, 0.56], [0.45, 0.76], [0.12, 0.9], [0, 1]];
          else prof = [[1, 0], [0, 1]];
          this.profileRoof(T, r0, mx, mz, wallTop, roofH, prof, roofCol);
          done = true;
        }
        if (!done) {
          this.flatRoof(T, ringsXZ, wallTop, roofCol);
          // у высоких башен — техническая надстройка (уступ наверху)
          if (Q >= 1 && h > (Q >= 2 ? 70 : 110) && !isPart && shape === 0 && (st === 3 || st === 11 || st === 2)) {
            const ins = this.bandRoof(T, [r0], h, Math.min(4, halfW * 0.3), 0.01, roofCol, 0.5, false);
            if (ins) {
              const cc = [wr * 0.8, wg * 0.8, wb * 0.82];
              const hc = 4 + s3 * 5, q = ins[0], nq = q.length / 2, sq = ringArea2(q) > 0 ? 1 : -1;
              let pu = 0;
              for (let j = 0; j < nq; j++) {
                const j2 = (j + 1) % nq; const x1 = q[j * 2], z1 = q[j * 2 + 1], x2 = q[j2 * 2], z2 = q[j2 * 2 + 1];
                const L = Math.hypot(x2 - x1, z2 - z1); if (L < 0.05) continue;
                BIG.wall(x1, z1, x2, z2, h, h + hc, sq * (z2 - z1) / L, -sq * (x2 - x1) / L, sq, cc, pu, pu + L, 0.5, 0, 0);
                pu += L;
              }
              this.flatRoof(BIG, ins, h + hc, roofCol);
            }
          }
          // на крышах: вентиляция и кондиционеры, в Нью-Йорке — деревянные баки для воды
          if (DET && !outer && !isPart && h >= 10 && area >= 220 && NO_DETAIL[kind] !== 1 && st !== 3) {
            let ang = 0, best = 0;
            for (let j = 0; j < n0; j++) { const j2 = (j + 1) % n0, dx = r0[j2 * 2] - r0[j * 2], dz = r0[j2 * 2 + 1] - r0[j * 2 + 1], L = dx * dx + dz * dz; if (L > best) { best = L; ang = Math.atan2(dz, dx); } }
            const ca = Math.cos(ang), sa = Math.sin(ang), sp = Math.sqrt(area) * 0.32;
            const nb = Q >= 2 ? (area > 2500 ? 7 : area > 900 ? 4 : 2) : (area > 2500 ? 3 : area > 900 ? 2 : 1);
            for (let i = 0; i < nb; i++) {
              const a = (frac(seed * 31.7 + i * 0.37) - 0.5) * 2 * sp, c = (frac(seed * 17.3 + i * 0.61) - 0.5) * 2 * sp;
              const bx = mx + a * ca - c * sa, bz = mz + a * sa + c * ca;
              if (!pipF(bx, bz, r0)) continue;
              const g = 0.55 + frac(seed * 5.1 + i) * 0.25;
              BX.box(bx, bz, h, h + 1.4 + frac(seed * 9.3 + i) * 1.8, 1 + frac(seed * 3.3 + i) * 2.2, 0.8 + frac(seed * 4.7 + i) * 1.6, ang, [g, g, g * 1.02]);
            }
            if (Q >= 2) {
              // «Высокое»: будка выхода на крышу и антенны/мачты на высоких домах
              if (h > 14 && s2 < 0.75) {
                const a = (frac(seed * 57.1) - 0.5) * sp * 1.2, c = (frac(seed * 61.7) - 0.5) * sp * 1.2;
                const bx = mx + a * ca - c * sa, bz = mz + a * sa + c * ca;
                if (pipF(bx, bz, r0)) BX.box(bx, bz, h, h + 2.6 + s3 * 0.6, 1.2 + s2 * 0.8, 1.6 + s3, ang, [wr * 0.85, wg * 0.85, wb * 0.87]);
              }
              if (h > 40 && s3 < 0.6) {
                const na = 1 + (s2 < 0.35 ? 1 : 0) + (s2 < 0.12 ? 1 : 0);
                for (let i = 0; i < na; i++) {
                  const a = (frac(seed * 71.3 + i * 0.29) - 0.5) * sp, c = (frac(seed * 83.9 + i * 0.47) - 0.5) * sp;
                  const bx = mx + a * ca - c * sa, bz = mz + a * sa + c * ca;
                  if (!pipF(bx, bz, r0)) continue;
                  const ah = (i ? 3 : 6) + frac(seed * 9.7 + i) * (h > 120 ? 22 : 10);
                  DET.cyl(bx, bz, h, h + ah, i ? 0.12 : 0.3, 0.06, 5, [0.55, 0.55, 0.57], false);
                }
              }
            }
            if (city === 'nyc' && h > 18 && h < 110 && area > 250 && area < 5000 && s3 < (Q >= 2 ? 0.55 : 0.42) && st !== 11 && mx > core[0] && mx < core[2] && mz > core[1] && mz < core[3]) {
              const a = (frac(seed * 41.3) - 0.5) * sp, c = (frac(seed * 23.9) - 0.5) * sp;
              const bx = mx + a * ca - c * sa, bz = mz + a * sa + c * ca;
              if (pipF(bx, bz, r0)) {
                const rt = 1.7 + s2 * 0.8, y0 = h + 3.2;
                for (const [lx, lz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) BX.box(bx + lx * rt * 0.6, bz + lz * rt * 0.6, h, y0, 0.12, 0.12, 0, [0.16, 0.15, 0.14]);
                BX.box(bx, bz, y0 - 0.15, y0, rt * 0.75, rt * 0.75, 0, [0.2, 0.19, 0.18]);
                DET.cyl(bx, bz, y0, y0 + 3.8 + s3 * 1.5, rt, rt, 10, [0.43, 0.32, 0.23], false);
                DET.cyl(bx, bz, y0 + 3.8 + s3 * 1.5, y0 + 5.6 + s3 * 1.5, rt * 1.04, 0.15, 10, [0.24, 0.22, 0.2], false);
              }
            }
          }
        }
        // «Высокое»: печные трубы на скатных и мансардных крышах старых домов
        const CH = CHIMNEY[city];
        if (Q >= 2 && DET && done && CH && !outer && !isPart && minh < 1 && h < 60 && st !== 3 && st !== 11 && s2 < CH.p && (shape === 9 || shape === 1 || shape === 2 || shape === 8 || shape === 10)) {
          const ccol = pick(CH.c, s3);
          if (ridge) {
            // на коньке: у торцов (двускатная) или посередине (вальмовая)
            const o = ridge.ob, ux = ridge.across ? o.vx : o.ux, uz = ridge.across ? o.vz : o.uz, a = ridge.across ? o.b : o.a;
            const y1 = wallTop + ridge.rise, nn = ridge.hip || a < 4 ? 1 : 2;
            for (let i = 0; i < nn; i++) {
              const t = nn === 1 ? (s3 - 0.5) * a * 0.6 : (i ? 1 : -1) * a * (0.55 + s3 * 0.25);
              BX.box(o.cx + ux * t, o.cz + uz * t, y1 - Math.min(1.5, ridge.rise * 0.5), y1 + 0.8 + frac(seed * 4.3 + i) * 0.7, 0.35 + s2 * 0.3, 0.3, Math.atan2(uz, ux), ccol);
            }
          } else {
            // по краю плоской площадки мансарды или ломаной крыши — ряд труб на стенах между домами
            const sgn = A2 > 0 ? 1 : -1;
            const dB = Math.min(halfW * 0.85, Math.max(roofH, 1.5) / PITCH[city]);
            const inset = shape === 9 ? Math.min(1.1 + s3 * 0.5, halfW * 0.6) + 0.45 : dB + 0.3;
            const ytop = wallTop + (shape === 9 ? roofH : Math.min(roofH, dB * PITCH[city] * 1.15));
            const maxN = Math.min(city === 'paris' ? 14 : 8, 2 + Math.floor(per / 12));
            let placed = 0;
            for (let j = 0; j < n0 && placed < maxN; j++) {
              const j2 = (j + 1) % n0, x1 = r0[j * 2], z1 = r0[j * 2 + 1], dx = r0[j2 * 2] - x1, dz = r0[j2 * 2 + 1] - z1, L = Math.hypot(dx, dz);
              if (L < 4) continue;
              const nx = sgn * dz / L, nz = -sgn * dx / L;
              // трубы стоят группами вдоль стены, примерно через 8–10 м
              for (let q = 0, nq = Math.max(1, Math.floor(L / 9)); q < nq && placed < maxN; q++) {
                const hq = frac(seed * 13.1 + j * 0.618 + q * 0.271);
                if (hq > 0.62) continue;
                const t = (q + 0.2 + 0.6 * frac(hq * 7.7)) / nq;
                const px = x1 + dx * t - nx * inset, pz = z1 + dz * t - nz * inset;
                if (!pipF(px, pz, r0)) continue;
                BX.box(px, pz, ytop - 1.2, ytop + 1.0 + frac(hq * 3.9) * 1.1, 0.35 + frac(hq * 5.3) * 0.75, 0.28, Math.atan2(dz, dx), ccol);
                placed++;
              }
            }
          }
        }
        // сетка столкновений
        const rec = { r: r0, top, minh, x0: 1e9, z0: 1e9, x1: -1e9, z1: -1e9, area, kind };
        if (minh < 1 && !isPart && (kind === 2 || ((kind === 0 || !ext) && h < 11 && area < 320 && area > 25))) rec.house = 1;
        if (wallTop < top - 0.5) rec.wt = wallTop; // верх стены (для вывесок), если над ней скатная крыша
        for (let j = 0; j < n0; j++) { const x = r0[j * 2], z = r0[j * 2 + 1]; if (x < rec.x0) rec.x0 = x; if (x > rec.x1) rec.x1 = x; if (z < rec.z0) rec.z0 = z; if (z > rec.z1) rec.z1 = z; }
        const id = this.blds.length;
        this.blds.push(rec);
        for (let gx = Math.floor(rec.x0 / G); gx <= Math.floor(rec.x1 / G); gx++) for (let gz = Math.floor(rec.z0 / G); gz <= Math.floor(rec.z1 / G); gz++) {
          const key = gx * 100003 + gz;
          let l = this.grid.get(key); if (!l) this.grid.set(key, (l = [])); l.push(id);
        }
      }
      const big = BIG.mesh(this.bldMat, stat), small = SMALL.mesh(this.bldMat, stat), det = DET ? DET.mesh(this.bldMat, stat) : null, boxes = BX ? BX.mesh(this.boxMat) : null;
      if (boxes) stat.bytes += boxes.geometry.attributes.iP.data.array.byteLength;
      if (!big && !small) return null;
      const grp = new THREE.Group();
      if (big) grp.add(big);
      if (small) grp.add(small);
      if (det) grp.add(det);
      if (boxes) grp.add(boxes);
      grp.userData = { big, small, det, boxes };
      return grp;
    }

    /* плоская крыша (с дворами) */
    flatRoof(T, rings, y, col) {
      const outer = rings[0], n = outer.length / 2;
      const contour = [];
      for (let j = 0; j < n; j++) contour.push(new THREE.Vector2(outer[j * 2], outer[j * 2 + 1]));
      const holes = rings.slice(1).map((r) => { const a = []; for (let j = 0; j < r.length / 2; j++) a.push(new THREE.Vector2(r[j * 2], r[j * 2 + 1])); return a; });
      let faces;
      try { faces = THREE.ShapeUtils.triangulateShape(contour, holes); } catch (e) { faces = []; }
      const all = contour.concat(...holes);
      if (!faces.length) return;
      const id = all.map((v) => T.vx(v.x, y, v.y, 0, 1, 0, col, 0, y, 0.5, 0, 0));
      for (const fc of faces) {
        const a = all[fc[0]], bb = all[fc[1]], c = all[fc[2]];
        const ny = (bb.y - a.y) * (c.x - a.x) - (bb.x - a.x) * (c.y - a.y);
        if (ny > 0) T.idx.push(id[fc[0]], id[fc[1]], id[fc[2]]); else T.idx.push(id[fc[0]], id[fc[2]], id[fc[1]]);
      }
    }

    /* «пояс» крыши: каждое кольцо сдвигается внутрь здания на d и поднимается на rise; сверху — плоская площадка.
       Подходит для любых контуров и дворов: вальмы, мансарды. Возвращает сдвинутые кольца или null, если дом слишком узкий. */
    bandRoof(T, rings, y0, d, rise, col, st, top) {
      const ins = [];
      for (let k = 0; k < rings.length; k++) {
        const r = rings[k], A = ringArea2(r);
        const q = insetRing(r, d, (A > 0 ? 1 : -1) * (k ? -1 : 1));
        if (k === 0) { const Aq = ringArea2(q); if (Aq * A <= 0 || Math.abs(Aq) < Math.abs(A) * 0.12) return null; }
        ins.push(q);
      }
      const y1 = y0 + rise;
      for (let k = 0; k < rings.length; k++) {
        const r = rings[k], q = ins[k], n = r.length / 2;
        let u = 0;
        for (let j = 0; j < n; j++) {
          const j2 = (j + 1) % n;
          const a = [r[j * 2], y0, r[j * 2 + 1]], b = [r[j2 * 2], y0, r[j2 * 2 + 1]], c = [q[j2 * 2], y1, q[j2 * 2 + 1]], dd = [q[j * 2], y1, q[j * 2 + 1]];
          const L = Math.hypot(b[0] - a[0], b[2] - a[2]);
          if (L < 0.05) continue;
          const ex = b[0] - a[0], ez = b[2] - a[2], fx = dd[0] - a[0], fy = rise, fz = dd[2] - a[2];
          let nx = -ez * fy, ny = ez * fx - ex * fz, nz = ex * fy;
          if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
          const nl = Math.hypot(nx, ny, nz) || 1; const nn = [nx / nl, ny / nl, nz / nl];
          T.tri(a, b, c, nn, col, st, u, u + L, u + L, y0, 0);
          T.tri(a, c, dd, nn, col, st, u, u + L, u, y0, 0);
          u += L;
        }
      }
      if (top) this.flatRoof(T, ins, y1, col);
      return ins;
    }

    /* двускатная или вальмовая крыша над прямоугольником ob (конёк вдоль длинной стороны) */
    gableRoof(T, ob, y0, rise, hip, col, wcol, across) {
      let ux = ob.ux, uz = ob.uz, vx = ob.vx, vz = ob.vz, a = ob.a, b = ob.b;
      if (across) { [ux, uz, vx, vz] = [vx, vz, -ux, -uz]; [a, b] = [b, a]; }
      const bo = b + 0.4, ao = hip ? a + 0.4 : a;   // свес кровли
      const P = (s, t, y) => [ob.cx + ux * s + vx * t, y, ob.cz + uz * s + vz * t];
      const P1 = P(-ao, -bo, y0), P2 = P(ao, -bo, y0), P3 = P(ao, bo, y0), P4 = P(-ao, bo, y0);
      const y1 = y0 + rise;
      const k = hip ? Math.max(0, a - b) : ao;
      const R1 = P(-k, 0, y1), R2 = P(k, 0, y1);
      const up = (p, q, r) => { const ex = q[0] - p[0], ey = q[1] - p[1], ez = q[2] - p[2], fx = r[0] - p[0], fy = r[1] - p[1], fz = r[2] - p[2];
        let nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx; if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; } const l = Math.hypot(nx, ny, nz) || 1; return [nx / l, ny / l, nz / l]; };
      let n = up(P1, P2, R1); T.tri(P1, P2, R2, n, col, 0.5); T.tri(P1, R2, R1, n, col, 0.5);
      n = up(P3, P4, R2); T.tri(P3, P4, R1, n, col, 0.5); T.tri(P3, R1, R2, n, col, 0.5);
      if (hip) {
        n = up(P4, P1, R1); T.tri(P4, P1, R1, n, col, 0.5);
        n = up(P2, P3, R2); T.tri(P2, P3, R2, n, col, 0.5);
      } else {
        T.tri(P1, R1, P4, [-ux, 0, -uz], wcol, 0.5);
        T.tri(P2, P3, R2, [ux, 0, uz], wcol, 0.5);
      }
    }

    /* купол, луковица, шатёр, игла: кольца, стягивающиеся к центру */
    profileRoof(T, outer, mx, mz, y0, rh, prof, col) {
      const n = outer.length / 2;
      const lv = (s, t) => { const a = []; for (let j = 0; j < n; j++) a.push([mx + (outer[j * 2] - mx) * s, y0 + rh * t, mz + (outer[j * 2 + 1] - mz) * s]); return a; };
      let prev = lv(prof[0][0], prof[0][1]);
      for (let k = 1; k < prof.length; k++) {
        const cur = lv(prof[k][0], prof[k][1]);
        for (let j = 0; j < n; j++) {
          const j2 = (j + 1) % n;
          const a = prev[j], bq = prev[j2], c = cur[j2], dq = cur[j];
          const e1 = [bq[0] - a[0], bq[1] - a[1], bq[2] - a[2]], e2 = [dq[0] - a[0], dq[1] - a[1], dq[2] - a[2]];
          let nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
          // наружу: от оси здания
          const ox = (a[0] + bq[0]) * 0.5 - mx, oz = (a[2] + bq[2]) * 0.5 - mz;
          if (nx * ox + nz * oz < 0 || (Math.abs(nx * ox + nz * oz) < 1e-6 && ny < 0)) { nx = -nx; ny = -ny; nz = -nz; }
          const nl = Math.hypot(nx, ny, nz) || 1; const nn = [nx / nl, ny / nl, nz / nl];
          T.tri(a, bq, c, nn, col, 0.5); T.tri(a, c, dq, nn, col, 0.5);
        }
        prev = cur;
      }
    }

    /* высота препятствия в точке (крыша здания) */
    obstacleAt(x, z, y) {
      const l = this.grid.get(Math.floor(x / 100) * 100003 + Math.floor(z / 100)) || NO_BLD;
      let best = 0;
      for (const id of l) {
        const b = this.blds[id];
        if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1 || b.top <= best) continue;
        if (y !== undefined && (y > b.top || y < b.minh)) continue;
        if (pipF(x, z, b.r)) best = b.top;
      }
      const pc = this.placeColliders;
      if (pc) for (let i = 0; i < pc.length; i++) {
        const c = pc[i];
        if (c.top <= best || (y !== undefined && (y > c.top || y < c.min))) continue;
        const dx = x - c.x, dz = z - c.z;
        if (dx * dx + dz * dz < c.r * c.r) best = c.top;
      }
      const lc = this.landmarks && this.landmarks.colliders;
      if (lc) for (let i = 0; i < lc.length; i++) {
        const c = lc[i];
        if (c.top <= best || (y !== undefined && (y > c.top || y < c.min))) continue;
        const dx = x - c.x, dz = z - c.z;
        if (c.r !== undefined) { if (dx * dx + dz * dz < c.r * c.r) best = c.top; }
        else if (Math.abs(dx * c.cos + dz * c.sin) < c.hw && Math.abs(dz * c.cos - dx * c.sin) < c.hd) best = c.top;
      }
      return best;
    }

    buildingHit(ac) {
      const pts = ac.def.hard;
      const q = ac.q;
      const v = new THREE.Vector3();
      for (let i = -1; i < pts.length; i++) {
        if (i >= 0) v.set(pts[i].pos[0], pts[i].pos[1], pts[i].pos[2]).applyQuaternion(q).add(ac.p);
        else v.copy(ac.p);
        if (v.y > 700) continue;
        if (this.obstacleAt(v.x, v.z, v.y) > 0) return { name: '' };
      }
      return null;
    }

    groundInfo(x, z) { return { h: 0, water: this.isWater(x, z) }; }

    /* ---------- аэропорты ---------- */
    buildAirports() {
      const mv = this.city.magVar;
      this.airports = {};
      const lights = { pos: [], col: [], size: [], dir: [] };
      const addL = (x, y, z, c, s, dir = 0) => { lights.pos.push(x, y, z); lights.col.push(c[0], c[1], c[2]); lights.size.push(s); lights.dir.push(dir); };
      const WHITE = [1, 0.95, 0.85], YEL = [1, 0.8, 0.35], GRN = [0.3, 1, 0.45], RED = [1, 0.15, 0.1], BLUE = [0.3, 0.45, 1];
      this.papi = [];
      for (const ap of this.data.airports) {
        const A = { icao: ap.icao, name: ap.name, nameEn: ap.name_en, runways: [], ends: {} };
        this.airports[ap.icao] = A;
        const seen = new Set();
        for (const r of ap.runways) {
          const key = r.ref + Math.round(r.x1);
          if (seen.has(r.ref)) continue; // дубли в OSM
          seen.add(r.ref);
          const dx = r.x2 - r.x1, dz = r.z2 - r.z1, L = Math.hypot(dx, dz);
          const h12 = wrap360(Math.atan2(dx, -dz) / DEG);
          const ids = (r.ref || '').split('/').map((s) => s.trim().replace(/^0+(?=\d)/, ''));
          let id1 = ids[0] || '', id2 = ids[1] || '';
          const num1 = parseInt(id1, 10);
          if (!isNaN(num1) && Math.abs(angDiff(h12 - mv, num1 * 10)) > 60) [id1, id2] = [id2, id1];
          const ux = dx / L, uz = dz / L;
          const rw = { icao: ap.icao, ref: r.ref, x1: r.x1, z1: r.z1, x2: r.x2, z2: r.z2, w: r.w, len: L, ux, uz, h12 };
          A.runways.push(rw);
          const e1 = { icao: ap.icao, ident: id1, x: r.x1, z: r.z1, hdg: h12, len: L, w: r.w, ux, uz, rw, airport: A };
          const e2 = { icao: ap.icao, ident: id2, x: r.x2, z: r.z2, hdg: wrap360(h12 + 180), len: L, w: r.w, ux: -ux, uz: -uz, rw, airport: A };
          e1.opp = e2; e2.opp = e1;
          A.ends[id1] = e1; A.ends[id2] = e2;
          for (const e of [e1, e2]) {
            const f = (ILS_FREQ[ap.icao] || {})[e.ident];
            e.ils = { freq: f || null, courseTrue: e.hdg, courseMag: wrap360(e.hdg - mv), gsAngle: 3, locX: e.opp.x + e.ux * 300, locZ: e.opp.z + e.uz * 300, gsX: e.x + e.ux * 300, gsZ: e.z + e.uz * 300 };
          }
          this.runways.push(rw);
          // покрытие и разметку полос рисует js/airports.js (одна сетка на город); без него — прежние текстуры
          (this._rwPend || (this._rwPend = [])).push([rw, e1, e2]);
          // огни
          const nx = -uz, nz = ux;
          const hw = r.w / 2 + 1.5;
          for (let s = 0; s <= L; s += 60) {
            const c = (s > L - 600 || s < 600) ? YEL : WHITE;
            for (const sd of [-1, 1]) addL(r.x1 + ux * s + nx * hw * sd, 0.4, r.z1 + uz * s + nz * hw * sd, s < 600 ? (sd ? YEL : YEL) : c, 1.1);
          }
          for (let s = 0; s <= L; s += 30) addL(r.x1 + ux * s, 0.15, r.z1 + uz * s, (s < 300 || s > L - 300) ? RED : (s < 900 || s > L - 900) ? [1, (Math.floor(s / 30) % 2) ? 0.2 : 0.95, 0.2] : WHITE, 0.7);
          for (const e of [e1, e2]) {
            const enx = -e.uz, enz = e.ux;
            for (let k = -r.w / 2; k <= r.w / 2; k += 3) { addL(e.x + enx * k, 0.3, e.z + enz * k, GRN, 1.0); addL(e.x - e.ux * 1 + enx * k, 0.3, e.z - e.uz * 1 + enz * k, RED, 0.6); }
            // огни приближения (ALS) — 900 м
            for (let s = 30; s <= 900; s += 30) {
              const bx = e.x - e.ux * s, bz = e.z - e.uz * s;
              for (let k = -2; k <= 2; k++) addL(bx + enx * k * 1.2, 0.8, bz + enz * k * 1.2, WHITE, 1.0);
              if (s === 300) for (let k = -12; k <= 12; k++) addL(bx + enx * k * 1.5, 0.8, bz + enz * k * 1.5, WHITE, 1.0);
              if (s >= 300) addL(bx, 1.2, bz, [1, 1, 1], 1.4, 2 + (900 - s) / 900 * 0.9);
            }
            // PAPI слева в 300 м от торца
            const papi = { e, lights: [] };
            for (let k = 0; k < 4; k++) {
              const px = e.x + e.ux * 300 - enx * (r.w / 2 + 15 + k * 9), pz = e.z + e.uz * 300 - enz * (r.w / 2 + 15 + k * 9);
              papi.lights.push({ idx: lights.pos.length / 3, x: px, z: pz, ang: [3.5, 3.17, 2.83, 2.5][k] });
              addL(px, 1.0, pz, WHITE, 1.6);
            }
            this.papi.push(papi);
          }
        }
      }
      // рулёжки, перроны, знаки, огни рулёжек, вышка — js/airports.js
      this.apx = null;
      try { if (window.Airports) this.apx = Airports.build(this); } catch (e) { console.warn('Аэропорты', e); this.apx = null; }
      if (!this.apx) for (const q of this._rwPend || []) this.buildRunwayMesh(q[0], q[1], q[2]);
      this._rwPend = null;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(lights.pos, 3));
      geo.setAttribute('aCol', new THREE.Float32BufferAttribute(lights.col, 3));
      geo.setAttribute('aSize', new THREE.Float32BufferAttribute(lights.size, 1));
      geo.setAttribute('aDir', new THREE.Float32BufferAttribute(lights.dir, 1));
      this.lightGeo = geo;
      const mat = new THREE.ShaderMaterial({
        uniforms: { uNight: this.U.uNight, uTime: this.U.uTime, uCamPos: this.U.uCamPos, uScale: { value: 1 } },
        vertexShader: LIGHT_VS, fragmentShader: LIGHT_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      });
      this.lightMat = mat;
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      pts.renderOrder = 5;
      this.scene.add(pts);
    }

    runwayTexture(ident, w, len) {
      // разметка торца: 600 м секция
      const W = 256, H = 1536, mpp = 600 / H, wpp = (w + 0) / W;
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const g = c.getContext('2d');
      this.asphalt(g, W, H, true);
      const X = (m) => W / 2 + m / wpp, Y = (m) => H - m / mpp;
      g.fillStyle = 'rgba(240,240,235,0.92)';
      // боковые полосы
      g.fillRect(X(-w / 2 + 0.6), 0, 0.9 / wpp, H); g.fillRect(X(w / 2 - 1.5), 0, 0.9 / wpp, H);
      // порог: «пианино»
      const nStr = w >= 45 ? 16 : w >= 30 ? 12 : 8;
      const sw = 1.8, gap = (w - 6 - nStr * sw) / (nStr - 1 + 2);
      let xx = -w / 2 + 3;
      for (let i = 0; i < nStr; i++) {
        if (i === nStr / 2) xx += gap * 2;
        g.fillRect(X(xx), Y(36), sw / wpp, 30 / mpp);
        xx += sw + gap;
      }
      // номер полосы
      const num = ident.replace(/[LRC]/, ''), letter = (ident.match(/[LRC]/) || [''])[0];
      g.save();
      g.translate(X(0), Y(50));
      g.scale(1 / wpp, 1 / mpp);
      g.font = 'bold 6px Arial'; g.textAlign = 'center'; g.textBaseline = 'bottom';
      g.save(); g.scale(1, 2.1); g.fillText(num.padStart(2, '0'), 0, 0); g.restore();
      if (letter) { g.save(); g.translate(0, -16); g.scale(1, 2.1); g.fillText(letter, 0, 0); g.restore(); }
      g.restore();
      // ось
      for (let s = 100; s < 600; s += 50) g.fillRect(X(-0.45), Y(s + 30), 0.9 / wpp, 30 / mpp);
      // зона приземления и точка прицеливания
      const tdz = (s, n) => { for (const sd of [-1, 1]) for (let i = 0; i < n; i++) g.fillRect(X(sd * (3 + i * 3.2) - (sd < 0 ? 1.8 : 0)), Y(s + 22.5), 1.8 / wpp, 22.5 / mpp); };
      if (len > 1500) { tdz(150, 3); tdz(450, 2); tdz(550, 2); }
      for (const sd of [-1, 1]) g.fillRect(X(sd * 6 - (sd < 0 ? 9 : 0)), Y(345), 9 / wpp, 45 / mpp);
      // следы шин
      g.fillStyle = 'rgba(20,20,20,0.22)';
      for (let i = 0; i < 60; i++) { const s = 250 + Math.random() * 320; g.fillRect(X((Math.random() - 0.5) * 12), Y(s), (0.4 + Math.random()) / wpp, (10 + Math.random() * 40) / mpp); }
      const tx = new THREE.CanvasTexture(c);
      tx.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      return tx;
    }

    asphalt(g, W, H, rough) {
      g.fillStyle = '#4a4b4d'; g.fillRect(0, 0, W, H);
      const id = g.getImageData(0, 0, W, H); const d = id.data;
      for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 18; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
      g.putImageData(id, 0, 0);
    }

    buildRunwayMesh(rw, e1, e2) {
      const L = rw.len, w = rw.w;
      const t1 = this.runwayTexture(e1.ident, w, L), t2 = this.runwayTexture(e2.ident, w, L);
      // середина
      const c = document.createElement('canvas'); c.width = 256; c.height = 128;
      const g = c.getContext('2d');
      this.asphalt(g, 256, 128);
      const wpp = w / 256;
      g.fillStyle = 'rgba(240,240,235,0.92)';
      g.fillRect(128 + (-w / 2 + 0.6) / wpp, 0, 0.9 / wpp, 128); g.fillRect(128 + (w / 2 - 1.5) / wpp, 0, 0.9 / wpp, 128);
      g.fillRect(128 - 0.45 / wpp, 128 - 30 / 50 * 128, 0.9 / wpp, 30 / 50 * 128);
      const tm = new THREE.CanvasTexture(c);
      tm.wrapT = THREE.RepeatWrapping;
      tm.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      const mkMat = (tx) => {
        const m = new THREE.ShaderMaterial({
          uniforms: Object.assign({ tMap: { value: tx } }, this.U),
          vertexShader: LOGV + `varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
            #include <logdepthbuf_vertex>
          }`,
          fragmentShader: LOGF + COMMON + `uniform sampler2D tMap; varying vec2 vUv; varying vec3 vW;
            void main(){
              #include <logdepthbuf_fragment>
              vec3 c = pow(texture2D(tMap, vUv).rgb, vec3(2.2));
              vec3 n = vec3(0.,1.,0.);
              vec3 lit = c * (uSkyCol * 0.55 + uSunCol * max(uSunDir.y, 0.) * 0.95) + landingLight(vW, n) * c * 2.5;
              lit = pow(lit, vec3(1./2.2));
              gl_FragColor = vec4(applyFog(lit, vW), 1.); }`,
          polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
        });
        return m;
      };
      const seg = (s0, s1, mat, v0, v1) => {
        const nx = -rw.uz, nz = rw.ux;
        const p = (s, sd) => [rw.x1 + rw.ux * s + nx * sd * w / 2, 0.06, rw.z1 + rw.uz * s + nz * sd * w / 2];
        const a = p(s0, -1), b = p(s0, 1), cc = p(s1, 1), d = p(s1, -1);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...cc, ...a, ...cc, ...d], 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(v0.concat(v1), 2));
        const m = new THREE.Mesh(geo, mat);
        m.renderOrder = 1;
        this.scene.add(m);
        // ориентация треугольников: проверим нормаль
        geo.computeVertexNormals();
        if (geo.attributes.normal.getY(0) < 0) { mat.side = THREE.DoubleSide; }
      };
      const endLen = Math.min(600, L / 2);
      // от торца 1: v=0 у торца (низ текстуры) → v=1 через 600 м
      seg(0, endLen, mkMat(t1), [0, 0, 1, 0, 1, endLen / 600], [0, 0, 1, endLen / 600, 0, endLen / 600]);
      if (L > 1200) seg(endLen, L - endLen, mkMat(tm), [0, 0, 1, 0, 1, (L - 2 * endLen) / 50], [0, 0, 1, (L - 2 * endLen) / 50, 0, (L - 2 * endLen) / 50]);
      // от торца 2: текстура развёрнута
      seg(L - endLen, L, mkMat(t2), [1, endLen / 600, 0, endLen / 600, 0, 0], [1, endLen / 600, 0, 0, 1, 0]);
    }

    findRunway(icao, ident) {
      const A = this.airports[icao];
      if (!A) return null;
      if (ident && A.ends[ident]) return A.ends[ident];
      return Object.values(A.ends)[0];
    }

    nearestRunwayEnd(x, z, hdg) {
      let best = null, bd = 1e12;
      for (const A of Object.values(this.airports)) for (const e of Object.values(A.ends)) {
        const d = Math.hypot(e.x - x, e.z - z);
        const ok = hdg === undefined || Math.abs(angDiff(e.hdg, hdg)) < 60;
        if (ok && d < bd) { bd = d; best = e; }
      }
      return best;
    }

    /* ---------- улицы: фонари и разметка (по data/<город>_extra.js) ---------- */
    buildStreets() {
      const X = this.extra;
      this.lampSpots = null; this.markChunks = []; this.lampChunks = [];
      if (!X || !X.roads || !X.roads.length) return;
      const Q = this.qLevel, core = this.data.core, city = this.cityId;
      const inCore = (x, z, m) => x > core[0] - m && x < core[2] + m && z > core[1] - m && z < core[3] + m;
      const spots = [];
      const MK = new Map();
      const CH = 1500;
      const chunkOf = (map, x, z, mk) => { const k = Math.floor(x / CH) * 100003 + Math.floor(z / CH); let c = map.get(k); if (!c) map.set(k, (c = mk(Math.floor(x / CH), Math.floor(z / CH)))); return c; };
      const yellow = city === 'nyc' || city === 'tokyo';
      // yel: 0 белая линия, 1 жёлтая, [2, 3] тротуар, 4 — асфальт всей проезжей части (рисуется первым, под разметкой)
      const line = (p, off, w, dashed, yel) => {
        let u = 0; const asp = yel === 4;
        for (let k = 0; k + 3 < p.length; k += 2) {
          const ax = p[k], az = p[k + 1], bx = p[k + 2], bz = p[k + 3], dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
          if (L < 0.5) continue;
          const nx = -dz / L, nz = dx / L;
          const ox = nx * off, oz = nz * off, hx = nx * w / 2, hz = nz * w / 2;
          const c = chunkOf(MK, (ax + bx) / 2, (az + bz) / 2, () => ({ pos: [], m: [], apos: [], am: [] }));
          // у асфальта куски чуть заходят друг на друга — на изгибах нет щелей
          const ex = asp ? Math.min(w * 0.35, L * 0.5) * dx / L : 0, ez = asp ? Math.min(w * 0.35, L * 0.5) * dz / L : 0;
          const A = [ax + ox - hx - ex, az + oz - hz - ez], B = [ax + ox + hx - ex, az + oz + hz - ez], C = [bx + ox + hx + ex, bz + oz + hz + ez], D = [bx + ox - hx + ex, bz + oz - hz + ez];
          const P = asp ? c.apos : c.pos, M = asp ? c.am : c.m;
          // обход A-B-C, A-C-D — лицевой стороной вверх (раньше полосы смотрели вниз и не рисовались)
          // у тротуара yel — [у дороги, у домов]: сторона A/D ближе к оси дороги, если off > 0
          const yA = Array.isArray(yel) ? (off > 0 ? yel[0] : yel[1]) : yel, yB = Array.isArray(yel) ? (off > 0 ? yel[1] : yel[0]) : yel;
          for (const [q, uu, yy] of [[A, u, yA], [B, u, yB], [C, u + L, yB], [A, u, yA], [C, u + L, yB], [D, u + L, yA]]) { P.push(q[0], yy > 3.5 ? 0.05 : yy > 1.5 ? 0.07 : 0.09, q[1]); M.push(uu, dashed, yy); }
          u += L;
        }
      };
      for (const rd of X.roads) {
        const p = rd.p, c = rd.c;
        if (!p || p.length < 4) continue;
        const lanes = rd.l || (c === 0 ? (rd.o ? 3 : 6) : c === 1 ? (rd.o ? 2 : 4) : 2);
        const half = Math.max(2.8, lanes * 1.65);
        // фонари вдоль магистралей и главных улиц
        if (!rd.b && (c <= 1 || (c === 2 && inCore(p[0], p[1], 0)))) {
          const step = c === 0 ? 42 : 34;
          let carry = step * 0.5;
          for (let k = 0; k + 3 < p.length; k += 2) {
            const ax = p[k], az = p[k + 1], dx = p[k + 2] - ax, dz = p[k + 3] - az, L = Math.hypot(dx, dz);
            if (L < 1) continue;
            const ux = dx / L, uz = dz / L, rx = -uz, rz = ux;
            let s = carry;
            for (; s < L; s += step) {
              const x = ax + ux * s, z = az + uz * s, off = half + 1.2;
              if (rd.o) spots.push(x + rx * off, z + rz * off, -rx, -rz);
              else { spots.push(x + rx * off, z + rz * off, -rx, -rz); spots.push(x - rx * off, z - rz * off, rx, rz); }
            }
            carry = s - L;
          }
        }
        // асфальт проезжей части вблизи («Среднее» — главные улицы, «Высокое» — все, кроме мостов)
        if (Q >= 1 && c <= (Q >= 2 ? 3 : 2) && !rd.b && inCore(p[0], p[1], 1000)) line(p, 0, half * 2, 0, 4);
        // разметка — только у подробной части карты
        if (Q >= 1 && c <= 2 && !rd.b && inCore(p[0], p[1], 2500)) {
          if (!rd.o) { if (yellow) { line(p, -0.2, 0.15, 0, 1); line(p, 0.2, 0.15, 0, 1); } else line(p, 0, 0.16, c === 2 ? 1 : 0, 0); }
          const nd = rd.o ? lanes : Math.floor(lanes / 2);
          for (let k = 1; k < nd; k++) {
            if (rd.o) line(p, (k - nd / 2) * 3.3, 0.14, 1, 0);
            else { line(p, k * 3.3, 0.14, 1, 0); line(p, -k * 3.3, 0.14, 1, 0); }
          }
          if (c === 0) { line(p, half - 0.5, 0.18, 0, 0); line(p, -(half - 0.5), 0.18, 0, 0); }
        }
        // «Высокое»: тротуары с бордюром вдоль городских улиц
        if (Q >= 2 && c >= 1 && !rd.b && inCore(p[0], p[1], 1500)) {
          const sw = c === 1 ? 3.2 : 2.4;
          line(p, half + 0.2 + sw / 2, sw, 0, [2, 3]); line(p, -(half + 0.2 + sw / 2), sw, 0, [2, 3]);
        }
      }
      this.lampSpots = spots.length ? new Float32Array(spots) : null;
      // разметка: куски 1,5×1,5 км, видны вблизи
      if (MK.size) {
        this.markMat = new THREE.ShaderMaterial({ uniforms: this.U, vertexShader: MARK_VS, fragmentShader: MARK_FS, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
        for (const [k, c] of MK) {
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(c.apos.concat(c.pos), 3));
          g.setAttribute('aM', new THREE.Float32BufferAttribute(c.am.concat(c.m), 3));
          g.computeBoundingSphere();
          for (const k in g.attributes) g.attributes[k].onUpload(dropArray); // после загрузки в GPU копия в памяти не нужна
          const m = new THREE.Mesh(g, this.markMat); m.renderOrder = 1; m.visible = false;
          this.scene.add(m);
          this.markChunks.push({ mesh: m, cx: g.boundingSphere.center.x, cz: g.boundingSphere.center.z });
        }
      }
      // ночные огни фонарей
      if (spots.length) {
        const LC = { moscow: [1, 0.66, 0.3], spb: [1, 0.66, 0.3], istanbul: [1, 0.68, 0.34], rome: [1, 0.7, 0.36], paris: [1, 0.76, 0.46], london: [1, 0.8, 0.55], tokyo: [0.92, 0.95, 1], dubai: [0.95, 0.92, 0.82], sydney: [1, 0.84, 0.62], nyc: [1, 0.78, 0.5] };
        const base = LC[city] || [1, 0.8, 0.5];
        const LM = new Map();
        for (let i = 0; i < spots.length; i += 4) {
          const x = spots[i] + spots[i + 2] * 1.4, z = spots[i + 1] + spots[i + 3] * 1.4;
          const c = chunkOf(LM, x, z, () => ({ pos: [], col: [] }));
          const led = city === 'nyc' && hh3(i, 3, 5) < 0.4;
          const v = 0.85 + hh3(i, 1, 2) * 0.3;
          c.pos.push(x, 8.6, z);
          if (led) c.col.push(0.92 * v, 0.94 * v, 1 * v); else c.col.push(base[0] * v, base[1] * v, base[2] * v);
        }
        this.lampU = { uNight: this.U.uNight, uHdr: this.U.uHdr, uPx: { value: 800 } };
        this.lampMat = new THREE.ShaderMaterial({ uniforms: this.lampU, vertexShader: LAMP_VS, fragmentShader: LAMP_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
        for (const [k, c] of LM) {
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(c.pos, 3));
          g.setAttribute('aCol', new THREE.Float32BufferAttribute(c.col, 3));
          g.computeBoundingSphere();
          const pts = new THREE.Points(g, this.lampMat); pts.renderOrder = 4;
          this.scene.add(pts);
          this.lampChunks.push({ mesh: pts, cx: g.boundingSphere.center.x, cz: g.boundingSphere.center.z });
        }
      }
    }

    /* ---------- ограды парков и кладбищ (только «Высокое»): решётки, в Нью-Йорке — низкая каменная стенка ---------- */
    buildFences() {
      this.fenceChunks = [];
      const X = this.extra, city = this.cityId;
      const FS = { nyc: -1.0, london: 1.5, paris: 1.6, moscow: 1.7, spb: 1.7, rome: 1.5, istanbul: 1.4, tokyo: 1.1, sydney: 1.2 };
      if (this.qLevel < 2 || !X || !X.woods || !FS[city]) return;
      const core = this.data.core, CH = 1500, M = new Map(), mk = [0, 0, 0];
      const inC = (x, z) => x > core[0] - 300 && x < core[2] + 300 && z > core[1] - 300 && z < core[3] + 300;
      for (const wd of X.woods) {
        if (wd.k !== 'park' && wd.k !== 'cemetery') continue;
        const p = wd.p; if (!p || p.length < 8 || !inC(p[0], p[1])) continue;
        let A2 = 0; const n = p.length / 2;
        for (let i = 0; i < n; i++) { const j = (i + 1) % n; A2 += p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1]; }
        if (Math.abs(A2) / 2 < 2500) continue;
        const H = wd.k === 'cemetery' ? (FS[city] < 0 ? -1.6 : 1.9) : FS[city];
        let u = 0;
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n, x1 = p[i * 2], z1 = p[i * 2 + 1], x2 = p[j * 2], z2 = p[j * 2 + 1], L = Math.hypot(x2 - x1, z2 - z1);
          if (L < 0.5) continue;
          const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;
          if (L > 400 || (this.maskInto(mx, mz, mk) && mk[0] > 110) || this.obstacleAt(mx, mz) > 0) { u += L; continue; }
          const k = Math.floor(mx / CH) * 100003 + Math.floor(mz / CH);
          let c = M.get(k); if (!c) M.set(k, (c = { pos: [], nor: [], e: [] }));
          const nx = -(z2 - z1) / L, nz = (x2 - x1) / L, h = Math.abs(H);
          for (const [x, y, z, uu] of [[x1, 0, z1, u], [x2, 0, z2, u + L], [x2, h, z2, u + L], [x1, 0, z1, u], [x2, h, z2, u + L], [x1, h, z1, u]]) {
            c.pos.push(x, y, z); c.nor.push(nx, 0, nz); c.e.push(uu, H);
          }
          u += L;
        }
      }
      if (!M.size) return;
      this.fenceMat = new THREE.ShaderMaterial({ uniforms: this.U, vertexShader: FENCE_VS, fragmentShader: FENCE_FS, side: THREE.DoubleSide, extensions: { derivatives: true } });
      for (const c of M.values()) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(c.pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(c.nor, 3));
        g.setAttribute('aE', new THREE.Float32BufferAttribute(c.e, 2));
        g.computeBoundingSphere();
        const m = new THREE.Mesh(g, this.fenceMat); m.visible = false;
        this.scene.add(m);
        this.fenceChunks.push({ mesh: m, cx: g.boundingSphere.center.x, cz: g.boundingSphere.center.z });
      }
    }

    /* ближайшее заметное здание к точке (для вывесок) */
    buildingNear(x, z, r) {
      let best = null, bd = 1e9;
      for (let gx = Math.floor((x - r) / 100); gx <= Math.floor((x + r) / 100); gx++) for (let gz = Math.floor((z - r) / 100); gz <= Math.floor((z + r) / 100); gz++) {
        const l = this.grid.get(gx * 100003 + gz); if (!l) continue;
        for (const id of l) {
          const b = this.blds[id];
          if (b.minh > 1) continue;
          if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && pipF(x, z, b.r)) return b;
          const d = Math.hypot((b.x0 + b.x1) / 2 - x, (b.z0 + b.z1) / 2 - z) - Math.sqrt(b.area) * 0.3;
          if (b.area > 250 && d < bd && d < r) { bd = d; best = b; }
        }
      }
      return best;
    }

    /* ---------- заметные места: вывески над торговыми центрами, вокзалами, стадионами, музеями; колёса обозрения ---------- */
    buildPlaces() {
      const X = this.extra;
      this.signs = []; this.signGroup = new THREE.Group(); this.signGroup.name = 'signs'; this.scene.add(this.signGroup);
      this.placeColliders = []; this.wheels = [];
      const pois = (X && X.pois) || [];
      // вывески — только у крупных мест: торговые центры, стадионы, вокзалы, театры, большие магазины и рынки.
      // Щит висит на фасаде самого здания (у края крыши или над входом у высоких), размер — как у настоящей вывески.
      const want = { mall: 0, stadium: 0, station: 400, theatre: 0, supermarket: 1800, market: 2500 };
      const SH = { stadium: 3.6, mall: 3.0, station: 2.4, theatre: 2.1, supermarket: 2.2, market: 2.2 };
      const seen = [];
      for (const p of pois) {
        if (!p || !p.n || want[p.k] === undefined || !(Math.abs(p.x) < 1e6)) continue;
        const b = this.buildingNear(p.x, p.z, 70);
        if (!b || b.area < Math.max(want[p.k], 300)) continue;
        const n = String(p.n).slice(0, 48);
        if (seen.some((q) => Math.abs(q[0] - p.x) < 150 && Math.abs(q[1] - p.z) < 150 && q[2] === n)) continue;
        const lay = this.signLayout(n, p.k);
        const spot = this.signSpot(b, p.x, p.z, SH[p.k], lay.aspect);
        if (!spot) continue;
        seen.push([p.x, p.z, n]);
        this.signs.push(Object.assign(spot, { n, k: p.k, lay, mesh: null, d: 1e9 }));
      }
      this.signT = 0;
      // колёса обозрения: по данным и известные
      const wheelNames = /колес|колёс|wheel|ferris|dönme|観覧車|riesenrad/i;
      const cand = [];
      for (const p of pois) if (p && p.n && p.k === 'attraction' && wheelNames.test(p.n)) cand.push({ x: p.x, z: p.z, d: /diamond|大観覧車|giant|солнце/i.test(p.n) ? 110 : 45, n: p.n });
      for (const kw of KNOWN_WHEELS[this.cityId] || []) { const q = this.project(kw[0], kw[1]); cand.push({ x: q.x, z: q.z, d: kw[2], n: kw[3] }); }
      const lc = (this.landmarks && this.landmarks.colliders) || [];
      for (const c of cand) {
        if (lc.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < 180)) continue;
        if (this.wheels.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < 200)) continue;
        if (this.isWater(c.x, c.z)) continue;
        try { this.buildWheel(c.x, c.z, c.d); } catch (e) { console.warn('Колесо обозрения', e); }
      }
    }

    /* колесо обозрения: опоры, обод, спицы, кабинки; медленно крутится, ночью обод светится */
    buildWheel(x, z, D) {
      const g = new THREE.Group(); g.name = 'wheel';
      const R = D / 2, hub = R + 4;
      const white = new THREE.MeshLambertMaterial({ color: 0xe8e6e0 });
      const ang = hh3(Math.round(x), Math.round(z), 1) * Math.PI;
      g.position.set(x, 0, z); g.rotation.y = ang;
      // опоры (А-образные)
      for (const sz of [-1, 1]) for (const sx of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, Math.hypot(hub, R * 0.45), 6), white);
        leg.position.set(sx * R * 0.225, hub / 2, sz * 2.2);
        leg.rotation.z = -sx * Math.atan2(R * 0.45, hub);
        g.add(leg);
      }
      const wheel = new THREE.Group(); wheel.position.set(0, hub, 0); g.add(wheel);
      for (const sz of [-1.6, 1.6]) {
        const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.28, 5, 48), white); rim.position.z = sz; wheel.add(rim);
      }
      const N = Math.max(12, Math.round(D / 3.2));
      const spokeG = new THREE.CylinderGeometry(0.09, 0.09, R, 4);
      const cols = [0xd8453a, 0x3a7bd8, 0xe8c040, 0x48b060, 0xe07ab0, 0xf0f0f0];
      const lightsP = [];
      const cabins = [];
      for (let i = 0; i < N; i++) {
        const a = i / N * Math.PI * 2;
        for (const sz of [-1.6, 1.6]) {
          const s = new THREE.Mesh(spokeG, white); s.position.set(Math.cos(a) * R / 2, Math.sin(a) * R / 2, sz); s.rotation.z = a - Math.PI / 2; wheel.add(s);
        }
        const cab = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.4, 2.2), new THREE.MeshLambertMaterial({ color: cols[i % cols.length] }));
        cab.position.set(Math.cos(a) * R, Math.sin(a) * R - 1.6, 0);
        wheel.add(cab); cabins.push(cab);
        for (let k = 0; k < 3; k++) { const b = a + k / 3 / N * Math.PI * 2; lightsP.push(Math.cos(b) * R, Math.sin(b) * R, 1.9, Math.cos(b) * R, Math.sin(b) * R, -1.9); }
      }
      const axle = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 5, 10), white); axle.rotation.x = Math.PI / 2; wheel.add(axle);
      // огни обода ночью (через материал огней ВПП: точки светятся ночью)
      if (this.lightMat) {
        const lg = new THREE.BufferGeometry();
        lg.setAttribute('position', new THREE.Float32BufferAttribute(lightsP, 3));
        const nL = lightsP.length / 3, cc = [], ss = [], dd = [];
        for (let i = 0; i < nL; i++) { const t = i / nL; cc.push(1, 0.55 + 0.4 * Math.sin(t * 12.6), 0.5 + 0.5 * Math.cos(t * 6.3)); ss.push(0.9); dd.push(0); }
        lg.setAttribute('aCol', new THREE.Float32BufferAttribute(cc, 3)); lg.setAttribute('aSize', new THREE.Float32BufferAttribute(ss, 1)); lg.setAttribute('aDir', new THREE.Float32BufferAttribute(dd, 1));
        const pts = new THREE.Points(lg, this.lightMat); pts.frustumCulled = false; pts.renderOrder = 5; wheel.add(pts);
      }
      this.scene.add(g);
      this.wheels.push({ x, z, g, wheel, cabins, speed: 0.035 });
      this.placeColliders.push({ x, z, r: R + 2, top: hub + R + 2, min: 0 });
    }

    /* вывеска: табличка с названием (текст рисуется на холсте) */
    /* разбивка названия на строки и пропорции щита (ширина / высота) */
    signLayout(name, k) {
      const g = (this._sgc || (this._sgc = document.createElement('canvas').getContext('2d')));
      const F = 64; g.font = `bold ${F}px "Segoe UI", Arial, sans-serif`;
      const words = name.split(/\s+/), full = g.measureText(name).width;
      let lines = [name];
      if (full > F * 11 && words.length > 1) {
        // две строки примерно поровну
        let best = null;
        for (let i = 1; i < words.length; i++) {
          const a = words.slice(0, i).join(' '), b = words.slice(i).join(' '), w = Math.max(g.measureText(a).width, g.measureText(b).width);
          if (!best || w < best.w) best = { a, b, w };
        }
        lines = [best.a, best.b];
      }
      const tw = Math.max(...lines.map((l) => g.measureText(l).width));
      const W = Math.ceil(tw + F * 1.2), H = Math.ceil(lines.length * F * 1.2 + F * 0.5);
      return { lines, W, H, F, aspect: W / H };
    }

    /* место для щита: длинная открытая стена (перед ней нет соседнего дома), по возможности со стороны точки из данных */
    signSpot(b, px, pz, H0, aspect) {
      const r = b.r, n = r.length / 2, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
      const wt = b.wt || b.top, dp = Math.hypot(px - cx, pz - cz);
      let best = null, bs = 0;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, x1 = r[i * 2], z1 = r[i * 2 + 1], x2 = r[j * 2], z2 = r[j * 2 + 1];
        const L = Math.hypot(x2 - x1, z2 - z1);
        if (L < 9) continue;
        let nx = (z2 - z1) / L, nz = -(x2 - x1) / L;
        const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;
        if (pipF(mx + nx * 0.6, mz + nz * 0.6, r)) { nx = -nx; nz = -nz; }
        // размер: высота по типу места, ширина по надписи, не шире 80 % стены
        let H = H0, W = H * aspect;
        if (W > L * 0.8) { W = L * 0.8; H = W / aspect; }
        if (H < 0.9) continue;
        // высота: у края крыши; у высоких зданий — над входом; у низких — на парапете
        let y = wt > 30 ? 8.5 + H / 2 : wt - 0.5 - H / 2;
        if (y - H / 2 < 3.6) y = wt + 0.15 + H / 2;
        if (this.obstacleAt(mx + nx * 4, mz + nz * 4) > y - H / 2) continue; // стена закрыта соседним домом
        const tow = dp > 4 ? ((px - cx) * nx + (pz - cz) * nz) / dp : 0;
        const sc = Math.min(L, 60) * (1.2 + 0.8 * tow);
        if (sc > bs) { bs = sc; best = { x: mx + nx * 0.3, y, z: mz + nz * 0.3, nx, nz, W, H }; }
      }
      return best;
    }

    /* текстура щита: строгий прямоугольник цвета места, светлые буквы, тонкая рамка */
    signTexture(s) {
      const C = { mall: ['#7d1d18', '#fff4e6'], supermarket: ['#1d5a2e', '#ffffff'], stadium: ['#17284a', '#ffffff'], station: ['#123f86', '#ffffff'], theatre: ['#2a160f', '#ffe2a0'], market: ['#5e4012', '#fff1cf'] };
      const [bg, fg] = C[s.k] || ['#333333', '#ffffff'];
      const L = s.lay, cv = document.createElement('canvas'); cv.width = L.W; cv.height = L.H;
      const x = cv.getContext('2d');
      x.fillStyle = bg; x.fillRect(0, 0, L.W, L.H);
      x.strokeStyle = 'rgba(255,255,255,0.35)'; x.lineWidth = Math.max(3, L.F * 0.06); x.strokeRect(x.lineWidth, x.lineWidth, L.W - x.lineWidth * 2, L.H - x.lineWidth * 2);
      x.fillStyle = fg; x.font = `bold ${L.F}px "Segoe UI", Arial, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
      L.lines.forEach((l, i) => x.fillText(l, L.W / 2, L.H / 2 + (i - (L.lines.length - 1) / 2) * L.F * 1.2));
      const t = new THREE.CanvasTexture(cv);
      t.anisotropy = 4;
      return t;
    }

    makeSign(s) {
      if (!this.signGeo) this.signGeo = new THREE.PlaneGeometry(1, 1);
      const m = new THREE.ShaderMaterial({
        uniforms: Object.assign({}, this.U, { map: { value: this.signTexture(s) }, uOp: { value: 0 }, uNrm: { value: new THREE.Vector3(s.nx, 0, s.nz) } }),
        vertexShader: SIGN_VS, fragmentShader: SIGN_FS, transparent: true, depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.signGeo, m);
      mesh.position.set(s.x, s.y, s.z); mesh.rotation.y = Math.atan2(s.nx, s.nz); mesh.scale.set(s.W, s.H, 1);
      mesh.renderOrder = 2;
      this.signGroup.add(mesh);
      s.mesh = mesh;
    }

    dropSign(s) {
      this.signGroup.remove(s.mesh);
      s.mesh.material.uniforms.map.value.dispose(); s.mesh.material.dispose();
      s.mesh = null;
    }

    updatePlaces(dt, camera) {
      if (this.wheels) for (const wl of this.wheels) {
        wl.wheel.rotation.z += wl.speed * dt;
        for (const c of wl.cabins) c.rotation.z = -wl.wheel.rotation.z;
      }
      if (!this.signs || !this.signs.length) return;
      // видны вблизи (гаснут к нескольким сотням метров), не больше maxN сразу, только с лицевой стороны
      const ql = this.qLevel, far = ql === 0 ? 300 : ql === 1 ? 450 : 600, maxN = ql === 0 ? 6 : ql === 1 ? 10 : 14;
      const cp = camera.position;
      this.signT -= dt;
      if (this.signT <= 0) {
        this.signT = 0.3;
        const vis = [];
        for (const s of this.signs) {
          s.d = Math.hypot(s.x - cp.x, s.y - cp.y, s.z - cp.z);
          if (s.d < far && (cp.x - s.x) * s.nx + (cp.z - s.z) * s.nz > 0) vis.push(s);
        }
        vis.sort((a, b) => a.d - b.d); if (vis.length > maxN) vis.length = maxN;
        for (const s of this.signs) if (s.mesh && !vis.includes(s)) { s.mesh.visible = false; if (s.d > far * 2) this.dropSign(s); }
        for (const s of vis) { if (!s.mesh) this.makeSign(s); s.mesh.visible = true; }
      }
      for (const s of this.signs) {
        if (!s.mesh || !s.mesh.visible) continue;
        const d = Math.hypot(s.x - cp.x, s.y - cp.y, s.z - cp.z);
        s.mesh.material.uniforms.uOp.value = clamp((far - d) / (far * 0.35), 0, 1);
      }
    }

    /* ---------- мосты ---------- */
    async buildBridges() {
      const pos = [], nor = [], col = [], uvw = [];
      const quad = (a, b, c, d, n, cl) => {
        for (const v of [a, b, c, a, c, d]) { pos.push(v[0], v[1], v[2]); nor.push(n[0], n[1], n[2]); col.push(cl[0], cl[1], cl[2]); uvw.push(0, v[1], 0.5); }
      };
      const list = this.data.bridges.slice();
      const X = this.extra;
      if (X && X.roads) {
        const have = new Set();
        const mark = (x, z) => have.add(Math.floor(x / 30) * 100003 + Math.floor(z / 30));
        for (const br of this.data.bridges) for (let i = 1; i < br.p.length; i++) {
          const a = br.p[i - 1], b = br.p[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
          for (let s = 0; s <= L; s += 15) { const t = L ? s / L : 0; mark(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t); }
        }
        // отрезки мостов из дорог склеиваем в цепочки по общим концам (мост в данных часто разрезан, бывают куски по 5 м)
        const segs = [], em = new Map(), kk = (q) => Math.round(q[0] * 2) * 1000003 + Math.round(q[1] * 2);
        for (const rd of X.roads) {
          const p = rd.p;
          if (!rd.b || !p || p.length < 4) continue;
          const pp = []; for (let i = 0; i < p.length; i += 2) pp.push([p[i], p[i + 1]]);
          for (const q of [pp[0], pp[pp.length - 1]]) { const k = kk(q); let e = em.get(k); if (!e) em.set(k, (e = [])); e.push(segs.length); }
          segs.push({ pp, rd });
        }
        const used = new Uint8Array(segs.length);
        const chains = [];
        for (let i0 = 0; i0 < segs.length; i0++) {
          if (used[i0]) continue;
          used[i0] = 1;
          let pp = segs[i0].pp.slice();
          for (let side = 0; side < 2; side++) {
            for (let guard = 0; guard < 50; guard++) {
              const e = em.get(kk(pp[pp.length - 1]));
              if (!e || e.length !== 2) break;
              const j = used[e[0]] ? e[1] : e[0];
              if (used[j]) break;
              used[j] = 1;
              const q = segs[j].pp, fwd = kk(q[0]) === kk(pp[pp.length - 1]);
              pp = pp.concat((fwd ? q : q.slice().reverse()).slice(1));
            }
            pp.reverse();
          }
          chains.push({ pp, rd: segs[i0].rd });
        }
        for (const { pp, rd } of chains) {
          let L = 0;
          for (let i = 1; i < pp.length; i++) L += Math.hypot(pp[i][0] - pp[i - 1][0], pp[i][1] - pp[i - 1][1]);
          if (L < 12 || L > 600) continue;
          let wet = 0;
          for (let k = 1; k < 6; k++) { const t = k / 6, i = Math.min(pp.length - 2, Math.floor(t * (pp.length - 1))), f = t * (pp.length - 1) - i; if (this.isWater(pp[i][0] + (pp[i + 1][0] - pp[i][0]) * f, pp[i][1] + (pp[i + 1][1] - pp[i][1]) * f)) wet++; }
          if (!wet) continue;
          const mid = pp[Math.floor(pp.length / 2)];
          if (have.has(Math.floor(mid[0] / 30) * 100003 + Math.floor(mid[1] / 30))) continue;
          list.push({ p: pp, w: rd.l ? rd.l * 3.4 + 2 : [22, 15, 11, 8][rd.c] || 8, l: 1, rail: 0, small: 1 });
        }
      }
      // старые каменные мосты через реку: арки, опоры с волнорезами, парапеты, карниз (цвет камня по городу)
      const ARCH = { paris: [0.76, 0.71, 0.62], london: [0.68, 0.66, 0.62], spb: [0.58, 0.52, 0.5], rome: [0.8, 0.74, 0.63], moscow: [0.64, 0.62, 0.59] }[this.cityId];
      // четырёхугольник с нормалью по треугольнику, повёрнутой в сторону h (наружу); без h — центр грани от оси (hc)
      const UP = [0, 1, 0], DN = [0, -1, 0];
      const add = (a, b, c, d, cl, h) => {
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const nl = Math.hypot(nx, ny, nz) || 1;
        if (h && nx * h[0] + ny * h[1] + nz * h[2] < 0) { nx = -nx; ny = -ny; nz = -nz; }
        quad(a, b, c, d, [nx / nl, ny / nl, nz / nl], cl);
      };
      const rng = [];   // начало вершин каждого моста и его середина — для разбивки на куски (отсечение по пирамиде видимости)
      // мост в данных часто разрезан на несколько отрезков: склеиваем их по общим концам, чтобы высота была общей,
      // а съезды были только на настоящих концах (иначе посреди реки настил ныряет к воде)
      const ekey = (q) => Math.round(q[0] * 2) * 1000003 + Math.round(q[1] * 2);
      const par = list.map((_, i) => i), fnd = (i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
      const ends = new Map(), gLen = new Float64Array(list.length), gWet = new Uint8Array(list.length);
      list.forEach((br, i) => {
        if (br.p.length < 2) return;
        for (const q of [br.p[0], br.p[br.p.length - 1]]) { const k = ekey(q), a = ends.get(k); if (a) { for (const j of a) par[fnd(j)] = fnd(i); a.push(i); } else ends.set(k, [i]); }
      });
      list.forEach((br, i) => {
        const p = br.p; let l = 0, wt = 0;
        for (let k = 1; k < p.length; k++) {
          const sl = Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]); l += sl;
          for (let ss = 0; ss < sl && !wt; ss += 10) { const t = ss / sl; if (this.isWater(p[k - 1][0] + (p[k][0] - p[k - 1][0]) * t, p[k - 1][1] + (p[k][1] - p[k - 1][1]) * t)) wt = 1; }
        }
        const g = fnd(i); gLen[g] += l; if (wt) gWet[g] = 1;
      });
      let tY = performance.now();
      for (let bi = 0; bi < list.length; bi++) {
        // порциями: при перелёте по глобусу ~10 мс, за экраном загрузки ~40 мс (полоса и глобус не замирают)
        if (performance.now() - tY > (this.sliceMs || 40)) { await frame(); tY = performance.now(); }
        const br = list[bi], p = br.p;
        if (p.length < 2) continue;
        if (this.lmPlan && this.lmPlan.skipBridge && this.lmPlan.skipBridge(br)) continue;
        let L = 0; const acc = [0];
        for (let i = 1; i < p.length; i++) { L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); acc.push(L); }
        if (L < 1) continue;
        rng.push(pos.length, (p[0][0] + p[p.length - 1][0]) / 2, (p[0][1] + p[p.length - 1][1]) / 2);
        // точка и направление на расстоянии s от начала
        const at = (s) => {
          let i = 1; while (i < acc.length - 1 && acc[i] < s) i++;
          const a = p[i - 1], b = p[i], l = (acc[i] - acc[i - 1]) || 1, t = clamp((s - acc[i - 1]) / l, 0, 1);
          return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (b[0] - a[0]) / l, (b[1] - a[1]) / l];
        };
        // над водой ли и где берега: точки через ~10 м вдоль пролёта
        let wet = 0, s0 = -1, s1 = -1;
        const NS = Math.max(8, Math.ceil(L / 10));
        for (let k = 0; k <= NS; k++) { const ss = L * k / NS, q = at(ss); if (this.isWater(q[0], q[1])) { wet++; if (s0 < 0) s0 = ss; s1 = ss; } }
        const overWater = wet > 0;
        // высота и съезды — по всему мосту (склеенные отрезки): GL — общая длина, ow — где-то над водой
        const g = fnd(bi), GL = Math.max(L, gLen[g]), ow = overWater || gWet[g] > 0;
        const j0 = ends.get(ekey(p[0])).length > 1, j1 = ends.get(ekey(p[p.length - 1])).length > 1;
        // малые мосты над водой — не ниже 6.5 м (под ними ходят катера), съезды короче
        const H = br.small ? (ow ? clamp(3 + GL * 0.05, 6.5, 10) : clamp(2.5 + GL * 0.03, 3, 8)) : ow ? clamp(GL * 0.035, 10, 42) : 6 + 1.5 * (br.l - 1);
        const ramp = Math.max(1, Math.min(br.small && ow ? Math.min(GL / 5, 40) : Math.min(GL / 3, ow ? 260 : 60), L * (j0 || j1 ? 0.95 : 0.5)));
        const hy = (ss) => { const t = Math.min(j0 ? 1 : clamp(ss / ramp, 0, 1), j1 ? 1 : clamp((L - ss) / ramp, 0, 1)); return 0.3 + (H - 0.3) * (t * t * (3 - 2 * t)); };
        const w = br.w / 2;
        const stone = !!ARCH && overWater && !br.rail && L < 320 && s1 - s0 > 8 && this.qLevel >= 1;   // на «Низком» — без арок
        const deck = br.rail ? [0.36, 0.33, 0.3] : [0.33, 0.33, 0.34];
        const side = stone ? ARCH : [0.58, 0.56, 0.52];
        const edge = side.map((v) => Math.min(1, v * 1.1));
        const ring = side.map((v) => v * 0.88);
        const th = stone ? 1.2 : 1.6, pH = stone ? 1.0 : 1.05, pT = stone ? 0.45 : 0.3;
        // арки (каменные) или опоры в воде
        const arches = [], piers = [];
        if (overWater && H > 4) {
          const z0 = Math.max(s0 - 3, 2), z1 = Math.min(s1 + 3, L - 2), len = z1 - z0;
          if (stone && len > 6) {
            const n = Math.max(1, Math.round(len / clamp(len / 5, 12, 26))), sp = len / n, pt = clamp(sp * 0.2, 2.2, 4.5);
            for (let k = 0; k < n; k++) {
              const a = z0 + k * sp + (k ? pt / 2 : 0), b = z0 + (k + 1) * sp - (k < n - 1 ? pt / 2 : 0);
              let mn = 1e9; for (let q = 0; q <= 8; q++) mn = Math.min(mn, hy(a + (b - a) * q / 8));
              const rise = Math.min(mn - th - 1.3, (b - a) * 0.5);
              if (rise > 1.2) arches.push([a, b, rise]);
              if (k) piers.push([z0 + k * sp, pt, 1]);
            }
          } else if (len > 50) {
            const n = Math.max(1, Math.round(len / 45));
            for (let k = 1; k < n; k++) piers.push([z0 + len * k / n, 2.4, 0]);
          }
        } else if (H > 4) for (let ss = 40; ss < L - 25; ss += 40) if (hy(ss) > 4.5) piers.push([ss, 2.8, 2]);
        const spring = 0.6;
        const archY = (ss) => { for (const [a, b, r] of arches) if (ss > a && ss < b) { const u = (2 * ss - a - b) / (b - a); return spring + r * Math.sqrt(Math.max(0, 1 - u * u)); } return null; };
        // точки вдоль моста: изломы, несколько точек на съездах, по своду арки — через ~2 м (мостов в городе тысячи — без лишних вершин)
        const S = acc.slice();
        const nr = stone ? 4 : overWater ? 2 : 1;
        for (let k = 1; k <= nr; k++) S.push(Math.min(L, ramp * k / nr), Math.max(0, L - ramp * k / nr));
        for (const [a, b] of arches) { const n = Math.max(5, Math.ceil((b - a) / 3.2)); for (let k = 0; k <= n; k++) S.push(a + 0.01 + (b - a - 0.02) * k / n); }
        S.sort((a, b) => a - b);
        const rich = stone || (overWater && !br.small);   // карниз и толстый парапет — у каменных и больших мостов через реку
        for (let k = 0; k < S.length - 1; k++) {
          const sa = S[k], sb = S[k + 1];
          if (sb - sa < 0.05) continue;
          const qa = at(sa), qb = at(sb + 1e-3 > L ? L : sb), ya = hy(sa), yb = hy(sb);
          const na = [-qa[3], qa[2]], nb = [-qb[3], qb[2]];
          const P = (q, nn, off, y) => [q[0] + nn[0] * off, y, q[1] + nn[1] * off];
          // настил
          add(P(qa, na, -w, ya), P(qb, nb, -w, yb), P(qb, nb, w, yb), P(qa, na, w, ya), deck, UP);
          const ra = archY(sa + 0.02), rb = archY(sb - 0.02), inArch = ra !== null && rb !== null;
          for (const sd of [1, -1]) {
            const o = sd * w, OUT = [sd * na[0], 0, sd * na[1]], IN = [-OUT[0], 0, -OUT[2]];
            if (!rich) {
              // малый мост: боковая грань до верха парапета, верх и внутренняя грань парапета
              const ii = o - sd * pT;
              add(P(qa, na, o, ya - th), P(qb, nb, o, yb - th), P(qb, nb, o, yb + pH), P(qa, na, o, ya + pH), side, OUT);
              add(P(qa, na, o, ya + pH), P(qb, nb, o, yb + pH), P(qb, nb, ii, yb + pH), P(qa, na, ii, ya + pH), edge, UP);
              add(P(qa, na, ii, ya), P(qb, nb, ii, yb), P(qb, nb, ii, yb + pH), P(qa, na, ii, ya + pH), side, IN);
              continue;
            }
            // нижний край стены: свод арки, у каменного моста вне арок — до воды, у обычного — низ балки
            const ba = inArch ? ra : stone ? -1 : ya - th, bb = inArch ? rb : stone ? -1 : yb - th;
            // стена от свода (или низа) до верха парапета; у свода — полоса клинчатых камней
            if (inArch) {
              add(P(qa, na, o, ba), P(qb, nb, o, bb), P(qb, nb, o, bb + 0.9), P(qa, na, o, ba + 0.9), ring, OUT);
              add(P(qa, na, o, ba + 0.9), P(qb, nb, o, bb + 0.9), P(qb, nb, o, yb + pH), P(qa, na, o, ya + pH), side, OUT);
            } else add(P(qa, na, o, ba), P(qb, nb, o, bb), P(qb, nb, o, yb + pH), P(qa, na, o, ya + pH), side, OUT);
            // карниз по краю настила: выступ 0.22 м (лицевая грань и верх)
            const e = o + sd * 0.22;
            add(P(qa, na, e, ya - 0.5), P(qb, nb, e, yb - 0.5), P(qb, nb, e, yb - 0.08), P(qa, na, e, ya - 0.08), edge, OUT);
            add(P(qa, na, o, ya - 0.08), P(qb, nb, o, yb - 0.08), P(qb, nb, e, yb - 0.08), P(qa, na, e, ya - 0.08), edge, UP);
            // парапет: верх (светлый) и внутренняя грань
            const ii = o - sd * pT;
            add(P(qa, na, o, ya + pH), P(qb, nb, o, yb + pH), P(qb, nb, ii, yb + pH), P(qa, na, ii, ya + pH), edge, UP);
            add(P(qa, na, ii, ya), P(qb, nb, ii, yb), P(qb, nb, ii, yb + pH), P(qa, na, ii, ya + pH), side.map((v) => v * 0.94), IN);
          }
          // низ: свод арки или низ балки
          if (inArch) add(P(qa, na, -w, ra), P(qb, nb, -w, rb), P(qb, nb, w, rb), P(qa, na, w, ra), ring.map((v) => v * 0.85), DN);
          else if (!stone) add(P(qa, na, -w, ya - th), P(qb, nb, -w, yb - th), P(qb, nb, w, yb - th), P(qa, na, w, ya - th), side.map((v) => v * 0.8), DN);
        }
        // опоры: каменные — с волнорезами вверх и вниз по течению, в воде — стенка поперёк моста, на суше — столбы
        for (const [ss, pt, kind] of piers) {
          const q = at(ss), nn = [-q[3], q[2]], dd = [q[2], q[3]], top = kind === 1 ? spring + 0.4 : hy(ss) - th;
          const pp = (a, c, y) => [q[0] + dd[0] * a + nn[0] * c, y, q[1] + dd[1] * a + nn[1] * c];
          const pa = (a, b2, c, d, cl) => add(a, b2, c, d, cl, [(a[0] + b2[0] + c[0] + d[0]) / 4 - q[0], 0.3, (a[2] + b2[2] + c[2] + d[2]) / 4 - q[1]]);
          if (kind === 1) {
            for (const sd of [1, -1]) {
              const c0 = sd * w, c1 = sd * (w + pt * 0.9);
              pa(pp(-pt / 2, c0, -1), pp(0, c1, -1), pp(0, c1, top), pp(-pt / 2, c0, top), ring);
              pa(pp(0, c1, -1), pp(pt / 2, c0, -1), pp(pt / 2, c0, top), pp(0, c1, top), ring);
              const cap = pp(0, c0, top + pt * 0.7);                                                         // шапка волнореза
              pa(pp(-pt / 2, c0, top), pp(0, c1, top), cap, cap, edge);
              pa(pp(0, c1, top), pp(pt / 2, c0, top), cap, cap, edge);
            }
            // грани опоры под сводами
            for (const sg of [-1, 1]) pa(pp(sg * pt / 2, -w, -1), pp(sg * pt / 2, w, -1), pp(sg * pt / 2, w, top), pp(sg * pt / 2, -w, top), ring);
          } else {
            const hw = kind === 0 ? w * 0.75 : 1.4, ht = kind === 0 ? pt / 2 : 1.4;
            const cs = [[-ht, -hw], [ht, -hw], [ht, hw], [-ht, hw]];
            for (let m = 0; m < 4; m++) { const a = cs[m], b = cs[(m + 1) % 4]; pa(pp(a[0], a[1], -1), pp(b[0], b[1], -1), pp(b[0], b[1], top), pp(a[0], a[1], top), side); }
          }
        }
      }
      if (!pos.length) return;
      const mat = this.bldMat.clone();
      mat.uniforms = this.U;
      mat.side = THREE.DoubleSide;
      // куски по 2 км: мосты вне кадра не рисуются
      const CH = new Map();
      for (let i = 0; i < rng.length; i += 3) {
        const a = rng[i], b = i + 3 < rng.length ? rng[i + 3] : pos.length;
        if (b <= a) continue;
        const k = Math.floor(rng[i + 1] / 2000) * 100003 + Math.floor(rng[i + 2] / 2000);
        let c = CH.get(k); if (!c) CH.set(k, (c = [])); c.push(a, b);
      }
      for (const r of CH.values()) {
        let n = 0; for (let i = 0; i < r.length; i += 2) n += r[i + 1] - r[i];
        const P = new Float32Array(n), N = new Float32Array(n), C = new Float32Array(n), U = new Float32Array(n);
        let o = 0;
        for (let i = 0; i < r.length; i += 2) for (let j = r[i]; j < r[i + 1]; j++, o++) { P[o] = pos[j]; N[o] = nor[j]; C[o] = col[j]; U[o] = uvw[j]; }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
        geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
        geo.setAttribute('aCol', new THREE.BufferAttribute(C, 3));
        geo.setAttribute('aUV', new THREE.BufferAttribute(U, 3));
        geo.computeBoundingSphere();
        for (const k in geo.attributes) geo.attributes[k].onUpload(dropArray);
        this.scene.add(new THREE.Mesh(geo, mat));
      }
    }

    /* ---------- небо и облака ---------- */
    buildSky() {
      this.skyU = {
        uSunDir: this.U.uSunDir, uSunCol: this.U.uSunCol, uNight: this.U.uNight, uFogCol: this.U.uFogCol,
        uZenith: { value: new THREE.Color(0.25, 0.45, 0.8) }, uHorizon: { value: new THREE.Color(0.7, 0.8, 0.9) },
      };
      const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 16), new THREE.ShaderMaterial({ uniforms: this.skyU, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false }));
      sky.frustumCulled = false;
      sky.renderOrder = -10;
      this.sky = sky;
      this.scene.add(sky);
      this.cloudU = {
        uCover: { value: 0.3 }, uTime: this.U.uTime, uSunCol: this.U.uSunCol, uSkyCol: this.U.uSkyCol, uCamPos: this.U.uCamPos,
        uFogCol: this.U.uFogCol, uFogDens: this.U.uFogDens, uShade: { value: 1 },
      };
      const cmat = new THREE.ShaderMaterial({ uniforms: this.cloudU, vertexShader: CLOUD_VS, fragmentShader: CLOUD_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide });
      const cgeo = new THREE.PlaneGeometry(90000, 90000, 1, 1); cgeo.rotateX(-Math.PI / 2);
      this.clouds = [];
      for (let i = 0; i < 2; i++) {
        const m = new THREE.Mesh(cgeo, i ? cmat.clone() : cmat);
        if (i) { m.material.uniforms = Object.assign({}, this.cloudU, { uShade: { value: 0.78 } }); }
        m.frustumCulled = false;
        m.renderOrder = 8;
        this.scene.add(m);
        this.clouds.push(m);
      }
    }

    /* время суток (часы, местное) */
    setTime(hours) {
      this.hours = hours;
      const ang = (hours - 6) / 12 * Math.PI; // 6 — восход, 18 — закат
      const elev = Math.sin(ang) * 58 * DEG;
      const az = (hours / 24) * 2 * Math.PI + Math.PI;
      const sd = new THREE.Vector3(Math.sin(az) * Math.cos(elev), Math.sin(elev), -Math.cos(az) * Math.cos(elev)).normalize();
      this.U.uSunDir.value.copy(sd);
      const e = Math.sin(elev);
      const day = clamp((e + 0.08) / 0.3, 0, 1);
      const golden = clamp(1 - Math.abs(e - 0.08) / 0.22, 0, 1);
      const night = 1 - clamp((e + 0.12) / 0.2, 0, 1);
      this.night = night;
      this.U.uNight.value = night;
      const sunCol = new THREE.Color().setRGB(1, 0.96, 0.9).lerp(new THREE.Color(1, 0.62, 0.32), golden * 0.85).multiplyScalar(day * 1.05 + 0.02);
      this.U.uSunCol.value.copy(sunCol);
      const skyCol = new THREE.Color(0.48, 0.6, 0.78).lerp(new THREE.Color(0.55, 0.45, 0.45), golden * 0.5).multiplyScalar(0.12 + day * 0.88);
      skyCol.lerp(new THREE.Color(0.04, 0.05, 0.09), night);
      this.U.uSkyCol.value.copy(skyCol);
      this.U.uGroundCol.value.setRGB(0.3, 0.28, 0.25).multiplyScalar(0.15 + day * 0.85);
      const hor = new THREE.Color(0.72, 0.8, 0.9).lerp(new THREE.Color(0.95, 0.62, 0.42), golden * 0.8);
      hor.multiplyScalar(0.1 + day * 0.9).lerp(new THREE.Color(0.06, 0.07, 0.12), night * 0.9);
      const zen = new THREE.Color(0.18, 0.38, 0.75).multiplyScalar(0.12 + day * 0.88).lerp(new THREE.Color(0.01, 0.015, 0.04), night);
      if (this.skyU) { this.skyU.uHorizon.value.copy(hor); this.skyU.uZenith.value.copy(zen); }
      this.horizon = hor;
      this.applyFog();
    }

    setWeather(w) {
      Object.assign(this.weather, w);
      if (this.cloudU) this.cloudU.uCover.value = this.weather.cover;
      this.applyFog();
    }

    applyFog() {
      const vis = this.weather.vis || 30000;
      this.baseFogDens = 2.2 / vis;
      this.U.uFogDens.value = this.baseFogDens;
      if (this.horizon) this.U.uFogCol.value.copy(this.horizon).lerp(new THREE.Color(0.6, 0.62, 0.65).multiplyScalar(0.15 + (1 - this.night) * 0.8), clamp(1 - vis / 15000, 0, 0.6));
    }

    update(dt, camera, ac) {
      this.buildQueue.begin();
      this.time += dt;
      // ночные огни в HDR, когда кадр идёт через постобработку (js/post.js выключена на «Низком» и без «кино»)
      const S = this.settings;
      this.U.uHdr.value = window.Post && S && S.quality !== 'low' && S.cinematic !== false ? 2.5 : 1;
      this.U.uTime.value = this.time;
      this.U.uCamPos.value.copy(camera.position);
      this.sky.position.copy(camera.position);
      // облака: нижняя и верхняя кромка слоя
      const base = this.weather.base, top = base + 350;
      this.clouds[0].position.set(camera.position.x, base, camera.position.z);
      this.clouds[1].position.set(camera.position.x, top, camera.position.z);
      const vis = this.weather.cover > 0.05 ? this.weather.cover : 0;
      this.clouds.forEach((c) => (c.visible = vis > 0));
      // внутри облака — молоко
      const cy = camera.position.y;
      const inCloud = vis > 0.35 && cy > base && cy < top;
      this.inCloud = inCloud;
      this.U.uFogDens.value = inCloud ? 1 / 120 : this.baseFogDens;
      // посадочные фары
      if (ac) {
        const on = ac.sys.landing && ac.powered();
        this.U.uLLOn.value = on ? 1 : 0;
        if (on) {
          this.U.uLLPos.value.copy(ac.p);
          this.U.uLLDir.value.set(0, -0.12, -1).normalize().applyQuaternion(ac.q);
        }
        // PAPI
        const colA = this.lightGeo.attributes.aCol;
        for (const pp of this.papi) {
          const d = Math.hypot(ac.p.x - pp.e.x, ac.p.z - pp.e.z);
          if (d > 15000) continue;
          for (const l of pp.lights) {
            const dd = Math.hypot(ac.p.x - l.x, ac.p.z - l.z);
            const ang = Math.atan2(ac.p.y - 1, dd) / DEG;
            const white = ang > l.ang;
            colA.setXYZ(l.idx, 1, white ? 0.95 : 0.12, white ? 0.88 : 0.1);
          }
        }
        colA.needsUpdate = true;
      }
      this.groundMesh.position.set(Math.round(camera.position.x / 2000) * 2000, 0, Math.round(camera.position.z / 2000) * 2000);
      if (this.landmarks) this.landmarks.update(dt, camera, this);
      // дальность прорисовки
      const dd = this.settings.drawDistance || 22000;
      const cx = camera.position.x, cz = camera.position.z;
      const smallD = (this.settings.quality === 'low' ? 2200 : this.settings.quality === 'medium' ? 3200 : 6000) + cy * 1.5;
      const detD = (this.settings.quality === 'medium' ? 1500 : 3800) + cy * 0.8;
      for (const c of this.chunks) {
        const d = Math.hypot(c.cx - cx, c.cz - cz);
        c.mesh.visible = d < dd + 1100 * (1 + cy / 2000);
        const u = c.mesh.userData;
        if (u.small) u.small.visible = d < smallD + 1100;
        if (u.det) u.det.visible = d < detD + 1100;
        if (u.boxes) u.boxes.visible = d < detD + 1100;
      }
      // разметка улиц — только вблизи, фонари — по размеру экрана
      const markD = this.qLevel >= 2 ? 2600 : 1900;
      if (this.markChunks) for (const m of this.markChunks) m.mesh.visible = cy < (this.qLevel >= 2 ? 1000 : 700) && Math.hypot(m.cx - cx, m.cz - cz) < markD;
      if (this.fenceChunks) for (const m of this.fenceChunks) m.mesh.visible = cy < 900 && Math.hypot(m.cx - cx, m.cz - cz) < 2200;
      if (this.lampU) { const v = this._v2 || (this._v2 = new THREE.Vector2()); this.lampU.uPx.value = this.renderer.getDrawingBufferSize(v).y / (2 * Math.tan(camera.fov * DEG / 2)); }
      if (this.lampChunks && this.night < 0.02) for (const m of this.lampChunks) m.mesh.visible = false;
      else if (this.lampChunks) for (const m of this.lampChunks) m.mesh.visible = Math.hypot(m.cx - cx, m.cz - cz) < 7500;
      // деревья (при смене качества — заново)
      if (this.trees && this.trees.q !== this.settings.quality) { try { this.trees.dispose(); } catch (e) {} this.trees = null; this.qLevel = qLevelOf(this.settings); try { this.trees = new TreeSys(this); } catch (e) { console.warn('Деревья', e); } }
      if (this.trees) { try { this.trees.update(camera, this.renderer); } catch (e) { console.warn('Деревья', e); this.trees.dispose(); this.trees = null; } }
      try { this.updatePlaces(dt, camera); } catch (e) { console.warn('Вывески', e); this.signs = null; }
      // машины, люди, катера
      if (this.life) { try { this.life.update(dt, camera, this, ac); } catch (e) { console.warn('Life.update', e); try { this.life.dispose(); } catch (e2) {} this.life = null; } }
      if (this.apx) { try { this.apx.update(dt, camera); } catch (e) { console.warn('Аэропорты', e); this.apx = null; } }
      // отложенные постройки — в остаток бюджета кадра (хотя бы одна задача за кадр)
      this.buildQueue.run(camera);
    }

    /* Подготовить город к первому кадру, пока закрыт экран загрузки: деревья, вывески и машины вокруг камеры,
       все шейдеры (в том числе ночные огни, которые иначе собирались бы посреди полёта рывком) и загрузка
       геометрии и текстур в видеокарту. camera уже стоит на месте старта; render() рисует обычный кадр. */
    async prewarm(camera, ac, render) {
      const t0 = performance.now();
      const bq = this.buildQueue;
      // между шагами отдаём кадр: экран загрузки не замирает (и вкладка в фоне не мешает — запасной таймер)
      const yieldF = () => new Promise((r) => { let d = false; const f = () => { if (!d) { d = true; setTimeout(r, 0); } }; requestAnimationFrame(f); setTimeout(f, 120); });
      // деревья: первая порция вокруг камеры без ограничения по времени (как раньше на первом кадре — но до показа)
      // при перелёте по глобусу (sliceMs ≤ 12) — те же объёмы, но порциями по ~12 мс: глобус остаётся плавным
      const fine = this.sliceMs <= 12, slice = fine ? 12 : 60;
      for (let i = 0, n = fine ? 30 : 3; i < n; i++) { bq.boost = slice; this.update(0, camera, ac); await yieldF(); }
      for (let i = 0, n = fine ? 40 : 8; i < n && bq.size; i++) { bq.flush(fine ? 10 : 50, camera); await yieldF(); }
      // шейдеры — порциями по ~10 мс (каждая порция — отдельная задача: глобус при перелёте и полоса загрузки не замирают).
      // compile получает «сцену-заместитель»: свет и туман те же (через прототип), а обходит она только свою порцию объектов
      const objs = [];
      this.scene.traverse((o) => { if (o.material) objs.push(o); });
      let i = 0;
      while (i < objs.length) {
        const t1 = performance.now(), from = i, proxy = Object.create(this.scene);
        proxy.traverse = (cb) => { for (let k = from; k < objs.length; k++) { i = k + 1; cb(objs[k]); if (performance.now() - t1 > 10) break; } };
        try { this.renderer.compile(proxy, camera); } catch (e) { console.warn('prewarm compile', e); break; }
        if (i <= from) break;
        await yieldF();
      }
      // загрузка в видеокарту того, что видно со старта, — тоже порциями: кадр в маленькую цель, где видна только часть объектов
      // (видимость возвращается сразу, в той же задаче). Цель — как кадр сцены (sRGB), чтобы шейдеры были те же
      const r = this.renderer, rt = new THREE.WebGLRenderTarget(64, 64);
      rt.texture.encoding = THREE.sRGBEncoding; rt.isXRRenderTarget = true;
      const vis = objs.map((o) => o.visible), prevRT = r.getRenderTarget(), sm = r.shadowMap, sc = this.scene;
      let k = 0, n = 24;
      while (k < objs.length) {
        const t1 = performance.now();
        for (let j = 0; j < objs.length; j++) objs[j].visible = vis[j] && j >= k && j < k + n;
        // без карты теней (иначе каждая порция перерисовывает её целиком) и без пересчёта матриц всей сцены после первой порции;
        // шейдеры те же — включённость теней в них не меняется
        const au = sm.autoUpdate, nu = sm.needsUpdate, ma = sc.matrixWorldAutoUpdate;
        if (k > 0) { sm.autoUpdate = false; sm.needsUpdate = false; sc.matrixWorldAutoUpdate = false; }
        try { r.setRenderTarget(rt); r.render(sc, camera); } catch (e) { k = objs.length; }
        finally {
          for (let j = 0; j < objs.length; j++) objs[j].visible = vis[j];
          r.setRenderTarget(prevRT); sm.autoUpdate = au; sm.needsUpdate = nu; sc.matrixWorldAutoUpdate = ma;
        }
        k += n;
        const dt = performance.now() - t1;
        n = dt < 4 ? n * 2 : dt > 12 ? Math.max(4, n >> 1) : n;
        await yieldF();
      }
      rt.dispose();
      // добор шейдеров (тени, свет — почти всё уже готово) и настоящий кадр
      try { this.renderer.compile(this.scene, camera); } catch (e) { console.warn('prewarm compile', e); }
      await yieldF();
      try { if (render) render(); } catch (e) { console.warn('prewarm render', e); }
      await yieldF();
      try { if (render) render(); } catch (e) { /* нарисуется в обычном кадре */ }
      this.prewarmMs = Math.round(performance.now() - t0);
    }

    /* в границах аэродрома (bbox из данных) — для стиля терминалов и ангаров */
    inAerodrome(x, z) {
      const A = this._aeroBB || (this._aeroBB = (this.data.airports || []).filter((a) => a.bbox).map((a) => a.bbox));
      for (const b of A) if (x > b[0] && x < b[2] && z > b[1] && z < b[3]) return true;
      return false;
    }

    /* ILS: отклонения для выбранной полосы */
    ilsFor(ac, end) {
      if (!end) { ac.nav.locValid = ac.nav.gsValid = false; return; }
      const ils = end.ils;
      const dx = ac.p.x - ils.locX, dz = ac.p.z - ils.locZ;
      const dist = Math.hypot(dx, dz);
      const brgFromLoc = wrap360(Math.atan2(dx, -dz) / DEG); // направление от маяка на самолёт
      const back = wrap360(ils.courseTrue + 180);
      const dev = angDiff(brgFromLoc, back); // + если самолёт справа от оси (смотря на полосу)
      const along = -(dx * end.ux + dz * end.uz);
      const cross = dx * (-end.uz) + dz * end.ux; // + вправо от оси по направлению посадки
      ac.nav.ils = ils;
      ac.nav.end = end;
      ac.nav.crossM = cross;
      ac.nav.locDev = clamp(-dev / 1.25, -2.5, 2.5) * -1;
      ac.nav.locValid = dist < 33000 && Math.abs(dev) < 35 && along > 0;
      const gdx = ac.p.x - ils.gsX, gdz = ac.p.z - ils.gsZ;
      const gd = Math.hypot(gdx, gdz);
      const elevAng = Math.atan2(ac.p.y - 0, gd) / DEG;
      ac.nav.gsDev = clamp((elevAng - ils.gsAngle) / 0.35, -2.5, 2.5);
      ac.nav.gsErrM = ac.p.y - gd * Math.tan(ils.gsAngle * DEG);
      ac.nav.gsValid = ac.nav.locValid && Math.abs(dev) < 10 && gd < 20000 && gd > 50;
      ac.nav.dme = dist / 1852;
      ac.nav.distThr = Math.hypot(ac.p.x - end.x, ac.p.z - end.z);
    }

    /* keep — массив: материалы не освобождать, а сложить туда (их шейдеры пригодятся следующему городу) */
    dispose(keep) {
      if (this.life) { try { this.life.dispose(); } catch (e) {} this.life = null; }
      if (this.apx) { try { this.apx.dispose(); } catch (e) {} this.apx = null; }
      if (this.trees) { try { this.trees.dispose(); } catch (e) {} this.trees = null; }
      if (this.signs) for (const s of this.signs) if (s.mesh) this.dropSign(s);
      if (this.signGeo) this.signGeo.dispose();
      if (this.landmarks) { try { this.landmarks.dispose(); } catch (e) {} this.landmarks = null; }
      this.scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { for (const k in m.uniforms || {}) { const v = m.uniforms[k].value; if (v && v.isTexture) v.dispose(); } for (const k in m) { const v = m[k]; if (v && v.isTexture) v.dispose(); } if (keep) { if (!keep.includes(m)) keep.push(m); } else m.dispose(); }); } });
      while (this.scene.children.length) this.scene.remove(this.scene.children[0]);
      this.buildQueue.clear();
      // данные города (≈40 МБ строк) больше не держим: при возвращении в город файл прочитается заново
      const id = this.cityId;
      for (const G of ['CITY_DATA', 'CITY_TEX', 'CITY_EXTRA']) if (window[G] && window[G][id]) delete window[G][id];
      for (const f of (this.city.files || [])) document.querySelectorAll('script[src="' + f + '"]').forEach((el) => el.remove());
      this.data = this.tex = this.extra = null;
      this.blds = null; this.grid = null; this.chunks = [];
    }
  }


  /* ---------- облик городов ---------- */
  const qLevelOf = (s) => { const q = s && s.quality; return q === 'low' ? 0 : q === 'medium' ? 1 : 2; };
  const frac = (x) => x - Math.floor(x);
  const pick = (a, s) => a[Math.min(a.length - 1, Math.floor(s * a.length))];
  // старый код крыши (meta) → точная форма (ext): 0 плоская, 1 двускатная, 2 вальмовая, 3 шатёр, 4 купол, 5 луковица, 7 игла
  const OLD_ROOF = [0, 2, 4, 5, 1, 7, 0, 0];
  // у каких типов зданий бывают витрины (ext[0]): неизвестно, жилой, офис, торговый, гостиница
  const SHOP_KIND = [1, 1, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0];
  // без вентиляции на крыше: храмы, башни, стройки
  const NO_DETAIL = [0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0];
  // уклон скатов (тангенс) по городам
  const PITCH = { nyc: 0.7, moscow: 0.55, spb: 0.5, paris: 0.6, london: 0.8, tokyo: 0.5, dubai: 0.42, istanbul: 0.45, rome: 0.4, sydney: 0.5 };
  // печные трубы («Высокое»): доля домов с трубами и цвета
  const BRICK_CH = [[0.55, 0.34, 0.27], [0.62, 0.42, 0.32], [0.5, 0.36, 0.3]];
  const CHIMNEY = {
    paris: { p: 0.9, c: [[0.8, 0.68, 0.56], [0.74, 0.62, 0.52], [0.84, 0.78, 0.7], [0.62, 0.42, 0.34]] },
    london: { p: 0.85, c: BRICK_CH.concat([[0.82, 0.8, 0.74]]) },
    nyc: { p: 0.55, c: BRICK_CH }, sydney: { p: 0.45, c: BRICK_CH },
    moscow: { p: 0.4, c: [[0.6, 0.38, 0.3], [0.76, 0.73, 0.68]] }, spb: { p: 0.55, c: [[0.6, 0.38, 0.3], [0.78, 0.74, 0.68]] },
    rome: { p: 0.45, c: [[0.82, 0.66, 0.5], [0.74, 0.52, 0.4]] }, istanbul: { p: 0.3, c: [[0.8, 0.7, 0.58], [0.6, 0.4, 0.32]] },
  };
  const ROOFS = {
    tile: [[0.63, 0.35, 0.25], [0.69, 0.41, 0.29], [0.56, 0.31, 0.23], [0.71, 0.47, 0.34], [0.6, 0.37, 0.28]],
    slate: [[0.31, 0.32, 0.35], [0.27, 0.28, 0.31], [0.37, 0.36, 0.37], [0.34, 0.33, 0.33], [0.55, 0.33, 0.26]],
    zinc: [[0.5, 0.53, 0.57], [0.45, 0.48, 0.53], [0.55, 0.57, 0.6], [0.42, 0.45, 0.5]],
    metalM: [[0.33, 0.45, 0.38], [0.46, 0.29, 0.23], [0.52, 0.52, 0.51], [0.36, 0.35, 0.34], [0.32, 0.4, 0.37]],
    metalS: [[0.5, 0.5, 0.49], [0.47, 0.31, 0.25], [0.39, 0.39, 0.4], [0.35, 0.45, 0.4], [0.56, 0.55, 0.53]],
    jtile: [[0.33, 0.35, 0.39], [0.27, 0.29, 0.32], [0.45, 0.32, 0.27], [0.4, 0.42, 0.45]],
    villa: [[0.84, 0.79, 0.7], [0.9, 0.87, 0.8], [0.66, 0.46, 0.34], [0.78, 0.7, 0.58], [0.93, 0.92, 0.88]],
    shingle: [[0.36, 0.34, 0.32], [0.42, 0.38, 0.34], [0.31, 0.31, 0.33], [0.47, 0.36, 0.29]],
    dome: [[0.8, 0.64, 0.27], [0.42, 0.6, 0.52], [0.5, 0.52, 0.55], [0.36, 0.47, 0.62]],
    spire: [[0.3, 0.31, 0.33], [0.42, 0.6, 0.52], [0.36, 0.34, 0.33]],
  };
  const FLAT = {
    grey: [[0.44, 0.43, 0.42], [0.52, 0.51, 0.49], [0.38, 0.38, 0.38], [0.6, 0.6, 0.58], [0.47, 0.45, 0.42]],
    nyc: [[0.42, 0.41, 0.4], [0.5, 0.49, 0.47], [0.36, 0.36, 0.36], [0.7, 0.7, 0.68], [0.46, 0.43, 0.4]],
    sand: [[0.8, 0.76, 0.68], [0.86, 0.83, 0.76], [0.74, 0.7, 0.62], [0.9, 0.89, 0.86]],
    light: [[0.62, 0.62, 0.6], [0.7, 0.7, 0.68], [0.55, 0.55, 0.55], [0.78, 0.78, 0.76]],
  };
  const GLASS_FRAME = [[0.62, 0.64, 0.66], [0.4, 0.42, 0.44], [0.75, 0.76, 0.76], [0.5, 0.46, 0.4], [0.3, 0.32, 0.34]];
  const INDUSTRIAL = [[0.66, 0.66, 0.64], [0.56, 0.58, 0.6], [0.72, 0.7, 0.64], [0.6, 0.52, 0.46], [0.48, 0.52, 0.56]];
  const MATERIAL = {
    2: [[0.74, 0.73, 0.7], [0.66, 0.66, 0.64], [0.8, 0.79, 0.76]],
    4: [[0.8, 0.77, 0.7], [0.74, 0.71, 0.64], [0.84, 0.82, 0.76]],
    5: [[0.88, 0.84, 0.74], [0.84, 0.78, 0.66], [0.9, 0.88, 0.84]],
    6: [[0.62, 0.64, 0.66], [0.55, 0.56, 0.58]],
    7: [[0.55, 0.42, 0.3], [0.48, 0.37, 0.27]],
    8: [[0.82, 0.7, 0.52], [0.78, 0.66, 0.48]],
    9: [[0.86, 0.82, 0.72], [0.82, 0.78, 0.68]],
    10: [[0.9, 0.88, 0.84], [0.86, 0.85, 0.82]],
    11: [[0.6, 0.57, 0.55], [0.55, 0.52, 0.5]],
  };
  /* палитры стен: old — старые дома, modern — новые, house — частные, brick — кирпич, panel — панельки */
  const LOOKS = {
    nyc: { old: [[0.74, 0.64, 0.5], [0.8, 0.76, 0.68], [0.6, 0.38, 0.3], [0.68, 0.6, 0.52], [0.56, 0.42, 0.34], [0.78, 0.72, 0.62]],
      modern: [[0.72, 0.72, 0.7], [0.62, 0.63, 0.64], [0.8, 0.78, 0.74], [0.55, 0.56, 0.58], [0.68, 0.64, 0.58]],
      house: [[0.78, 0.74, 0.66], [0.7, 0.62, 0.52], [0.85, 0.84, 0.8], [0.62, 0.4, 0.32], [0.72, 0.76, 0.78]],
      brick: [[0.6, 0.36, 0.28], [0.52, 0.34, 0.27], [0.66, 0.46, 0.35], [0.58, 0.42, 0.34]], flat: FLAT.nyc, pitch: 'shingle' },
    moscow: { old: [[0.86, 0.74, 0.5], [0.86, 0.67, 0.6], [0.9, 0.85, 0.76], [0.74, 0.8, 0.7], [0.72, 0.76, 0.8], [0.88, 0.87, 0.84], [0.8, 0.66, 0.52]],
      modern: [[0.82, 0.78, 0.7], [0.72, 0.6, 0.5], [0.85, 0.85, 0.83], [0.7, 0.72, 0.75], [0.62, 0.42, 0.34]],
      panel: [[0.88, 0.88, 0.86], [0.85, 0.8, 0.7], [0.74, 0.79, 0.85], [0.88, 0.84, 0.68], [0.86, 0.72, 0.64], [0.76, 0.76, 0.75], [0.82, 0.86, 0.8]],
      house: [[0.8, 0.72, 0.6], [0.7, 0.55, 0.45], [0.86, 0.84, 0.78]],
      brick: [[0.66, 0.4, 0.32], [0.74, 0.62, 0.5], [0.85, 0.84, 0.8]], flat: FLAT.grey, pitch: 'metalM' },
    spb: { old: [[0.9, 0.8, 0.56], [0.86, 0.68, 0.46], [0.72, 0.8, 0.72], [0.88, 0.71, 0.66], [0.7, 0.77, 0.85], [0.76, 0.75, 0.73], [0.9, 0.88, 0.84]],
      modern: [[0.8, 0.78, 0.74], [0.7, 0.66, 0.6], [0.85, 0.85, 0.83], [0.66, 0.68, 0.72]],
      panel: [[0.86, 0.86, 0.84], [0.82, 0.8, 0.72], [0.76, 0.8, 0.84], [0.74, 0.74, 0.73]],
      house: [[0.8, 0.72, 0.6], [0.86, 0.84, 0.78]], brick: [[0.64, 0.4, 0.32], [0.72, 0.6, 0.5]], flat: FLAT.grey, pitch: 'metalS' },
    paris: { old: [[0.87, 0.83, 0.73], [0.9, 0.86, 0.77], [0.83, 0.79, 0.69], [0.88, 0.85, 0.8], [0.85, 0.8, 0.7]],
      modern: [[0.84, 0.83, 0.8], [0.72, 0.72, 0.72], [0.9, 0.89, 0.86], [0.66, 0.64, 0.6]],
      house: [[0.88, 0.84, 0.76], [0.84, 0.78, 0.68]], brick: [[0.66, 0.42, 0.32], [0.72, 0.5, 0.38]], flat: FLAT.light, pitch: 'zinc' },
    london: { old: [[0.68, 0.57, 0.42], [0.62, 0.37, 0.29], [0.9, 0.88, 0.84], [0.84, 0.81, 0.73], [0.52, 0.38, 0.31], [0.74, 0.62, 0.46]],
      modern: [[0.8, 0.79, 0.76], [0.66, 0.67, 0.68], [0.86, 0.84, 0.8], [0.58, 0.5, 0.44]],
      house: [[0.68, 0.57, 0.42], [0.62, 0.38, 0.3], [0.9, 0.88, 0.84], [0.56, 0.42, 0.34]],
      brick: [[0.66, 0.55, 0.4], [0.6, 0.36, 0.28], [0.52, 0.38, 0.3], [0.72, 0.6, 0.45]], flat: FLAT.grey, pitch: 'slate' },
    tokyo: { old: [[0.86, 0.86, 0.84], [0.78, 0.78, 0.76], [0.82, 0.77, 0.68], [0.62, 0.53, 0.45], [0.9, 0.9, 0.88], [0.72, 0.74, 0.76]],
      modern: [[0.84, 0.85, 0.85], [0.7, 0.72, 0.74], [0.9, 0.9, 0.88], [0.6, 0.6, 0.62], [0.78, 0.74, 0.68]],
      house: [[0.86, 0.84, 0.8], [0.74, 0.7, 0.64], [0.62, 0.56, 0.5], [0.9, 0.9, 0.9]],
      brick: [[0.62, 0.42, 0.34], [0.7, 0.56, 0.46]], flat: FLAT.light, pitch: 'jtile' },
    dubai: { old: [[0.86, 0.79, 0.64], [0.9, 0.85, 0.72], [0.93, 0.92, 0.88], [0.82, 0.74, 0.6], [0.8, 0.63, 0.49]],
      modern: [[0.88, 0.86, 0.8], [0.78, 0.76, 0.72], [0.92, 0.9, 0.86], [0.7, 0.66, 0.6], [0.84, 0.78, 0.66]],
      house: [[0.9, 0.85, 0.74], [0.93, 0.91, 0.86], [0.85, 0.76, 0.62], [0.88, 0.8, 0.7]],
      brick: [[0.82, 0.7, 0.55]], flat: FLAT.sand, pitch: 'villa' },
    istanbul: { old: [[0.9, 0.85, 0.72], [0.85, 0.7, 0.5], [0.85, 0.66, 0.6], [0.9, 0.9, 0.87], [0.72, 0.78, 0.82], [0.9, 0.82, 0.56], [0.82, 0.8, 0.76]],
      modern: [[0.86, 0.85, 0.82], [0.74, 0.72, 0.7], [0.9, 0.88, 0.84], [0.64, 0.66, 0.7]],
      house: [[0.88, 0.82, 0.7], [0.84, 0.66, 0.56], [0.9, 0.9, 0.86]], brick: [[0.66, 0.44, 0.34]], flat: FLAT.light, pitch: 'tile' },
    rome: { old: [[0.83, 0.63, 0.4], [0.77, 0.5, 0.34], [0.88, 0.75, 0.5], [0.85, 0.61, 0.49], [0.88, 0.8, 0.66], [0.68, 0.4, 0.3], [0.86, 0.7, 0.46]],
      modern: [[0.86, 0.82, 0.74], [0.78, 0.72, 0.62], [0.9, 0.88, 0.84], [0.7, 0.66, 0.6]],
      house: [[0.86, 0.72, 0.52], [0.84, 0.64, 0.5], [0.9, 0.84, 0.72]], brick: [[0.66, 0.42, 0.32], [0.72, 0.5, 0.38]], flat: FLAT.light, pitch: 'tile' },
    sydney: { old: [[0.82, 0.7, 0.5], [0.62, 0.39, 0.3], [0.88, 0.84, 0.74], [0.9, 0.9, 0.88], [0.7, 0.7, 0.7]],
      modern: [[0.84, 0.84, 0.82], [0.7, 0.72, 0.74], [0.9, 0.88, 0.84], [0.6, 0.58, 0.56]],
      house: [[0.62, 0.39, 0.3], [0.86, 0.82, 0.72], [0.9, 0.9, 0.88], [0.7, 0.5, 0.38], [0.78, 0.74, 0.68]],
      brick: [[0.62, 0.38, 0.3], [0.68, 0.46, 0.34], [0.56, 0.36, 0.3]], flat: FLAT.grey, pitch: 'tile' },
  };
  const cityLook = (id) => LOOKS[id] || LOOKS.nyc;
  /* дефайны шейдера зданий: HQ/UHQ — по качеству; FACADE — материалы стен вблизи (ближе FACADE_D м), CITY — палитра материалов */
  const CITY_CODE = { nyc: 0, moscow: 1, spb: 2, paris: 3, london: 4, tokyo: 5, dubai: 6, istanbul: 7, rome: 8, sydney: 9 };
  function bldDefines(q, city, off) {
    const d = q >= 2 ? { HQ: 1, UHQ: 1 } : q >= 1 ? { HQ: 1 } : {};
    if (q >= 1 && !off) Object.assign(d, { FACADE: 1, FACADE_D: q >= 2 ? '420.0' : '260.0', CITY: CITY_CODE[city] || 0 });
    return d;
  }
  // материал стен из данных (ext[3]) → класс для шейдера (aF.y, биты 2–4): 1 кирпич, 2 бетон, 3 стекло, 4 камень, 5 штукатурка, 6 металл, 7 дерево
  const WMAT_CLS = [0, 1, 2, 3, 4, 5, 6, 7, 4, 4, 4, 4];

  /* стиль фасада по типу здания и городу (номера стилей — в шапке шейдера зданий) */
  function pickStyle(city, facade, kind, h, area, elong, seed, minh) {
    if (h - minh < 3.5) return 0;
    if (kind === 6 || kind === 7 || kind === 8 || kind === 15 || kind === 16) return 0;
    if (facade === 2) return (h < 90 && seed < 0.3) ? 11 : 3;
    if (kind === 5 || kind === 17 || kind === 20) return 14;
    if (kind === 13 || kind === 14) return h > 25 ? 3 : 11;
    if (kind === 2) return city === 'london' || city === 'sydney' ? 13 : city === 'nyc' ? (seed < 0.5 ? 4 : 1) : 1;
    if (facade === 0) return 1;
    if (facade === 3) return city === 'london' || city === 'sydney' ? 13 : 4;
    switch (city) {
      case 'paris': return h <= 40 ? 9 : h > 60 ? 11 : 2;
      case 'moscow': case 'spb':
        if (kind === 3) return 11;
        if (h >= 24 && h <= 90 && elong > (city === 'moscow' ? 24 : 26) && seed < (city === 'moscow' ? 0.8 : 0.6)) return 10;
        if (h > 90) return 11;
        return 2;
      case 'london': return h <= 24 ? (seed < 0.7 ? 13 : 2) : (kind === 3 || seed < 0.4 ? 11 : 2);
      case 'rome': case 'istanbul': return h <= 30 ? 12 : (kind === 3 ? 11 : 2);
      case 'tokyo': return (kind === 3 || h > 45) ? (seed < 0.6 ? 11 : 2) : 2;
      case 'dubai': return h > 40 ? (seed < 0.5 ? 11 : 2) : 2;
      case 'nyc': return h <= 30 ? (seed < 0.55 ? 4 : 2) : (kind === 3 || seed < 0.35 ? 11 : 2);
      case 'sydney': return h <= 15 ? 13 : h > 40 ? 11 : 2;
    }
    return 2;
  }
  function wallColor(LK, st, kind, wmat, h, s) {
    if (wmat === 1) return pick(LK.brick, s);
    if (wmat === 3) return pick(GLASS_FRAME, s);
    if (MATERIAL[wmat]) return pick(MATERIAL[wmat], s);
    if (st === 3) return pick(GLASS_FRAME, s);
    if (st === 10) return pick(LK.panel || LK.modern, s);
    if (st === 11) return pick(LK.modern, s);
    if (st === 4 || st === 13) return pick(LK.brick, s);
    if (st === 14) return pick(INDUSTRIAL, s);
    if (kind === 2) return pick(LK.house, s);
    return pick(h > 40 ? LK.modern : LK.old, s);
  }
  function roofColor(LK, shape, rmat, s2, s3, city, kind) {
    // Париж: серо-синий цинк и сланец; черепица — только у части частных домов на окраинах
    if (city === 'paris' && !rmat && shape && shape !== 4 && shape !== 5 && shape !== 11) return kind === 2 && s3 < 0.4 ? pick(ROOFS.tile, s2) : s3 < 0.75 ? pick(ROOFS.zinc, s2) : pick(ROOFS.slate.slice(0, 4), s2);
    switch (rmat) {
      case 1: return pick(ROOFS.tile, s2);
      case 2: return pick(ROOFS.slate, s2);
      case 3: return pick(LK.pitch === 'metalS' ? ROOFS.metalS : ROOFS.metalM, s2);
      case 4: return [0.42, 0.62, 0.52];
      case 5: return pick(FLAT.grey, s2);
      case 6: return [0.45, 0.55, 0.6];
      case 7: return pick(FLAT.grey, s2);
      case 8: return [0.36, 0.46, 0.26];
      case 9: return [0.45, 0.35, 0.25];
      case 10: return [0.6, 0.52, 0.35];
    }
    if (shape === 4 || shape === 5 || shape === 11) return pick(ROOFS.dome, s3);
    if (shape === 3 || shape === 7) return pick(ROOFS.spire, s3);
    if (shape) return pick(ROOFS[LK.pitch] || ROOFS.slate, s2);
    return pick(LK.flat, s2);
  }
  /* скатная крыша там, где в данных её нет, но в этом городе такие дома обычно с крышей */
  function autoRoof(city, kind, h, area, st, s) {
    if (!(kind <= 4 || kind === 9 || kind === 10 || kind === 11 || kind === 12 || kind === 18 || kind === 20)) return 0;
    if (st === 3 || st === 11 || st === 14 && kind !== 20) return 0;
    switch (city) {
      case 'paris': if (h >= 9 && h <= 45 && area > 50) return 9; return kind === 2 ? 2 : 0;
      case 'london': if (kind === 2 || (h <= 13 && area < 280)) return 1; return h <= 24 && area < 3000 && s < 0.75 ? 2 : 0;
      case 'moscow': return h <= 26 && area < 5000 && st !== 10 && s < 0.8 ? 2 : 0;
      case 'spb': return h <= 30 && area < 9000 && st !== 10 && s < 0.85 ? 2 : 0;
      case 'rome': return h <= 32 && s < 0.85 ? 2 : 0;
      case 'istanbul': return h <= 30 && s < 0.8 ? 2 : 0;
      case 'sydney': return kind === 2 || (h <= 12 && area < 800) ? (s < 0.7 ? 2 : 1) : 0;
      case 'tokyo': return kind === 2 || (h <= 10 && area < 260) ? (s < 0.6 ? 2 : 1) : 0;
      case 'dubai': return kind === 2 && s < 0.2 ? 2 : 0;
      case 'nyc': return kind === 2 || (h <= 11 && area < 220) ? 1 : 0;
    }
    return kind === 2 ? 2 : 0;
  }
  function defRoofH(shape, hh, halfW, city, s) {
    switch (shape) {
      case 9: return clamp(Math.min(3.0 + s * 1.3, hh * 0.35), 1.2, 5);
      case 3: return Math.min(halfW * 1.4, hh * 0.45);
      case 7: return Math.min(halfW * 2.5, hh * 0.5);
      case 4: case 11: return Math.min(12, hh * 0.35, halfW * 1.3);
      case 5: return Math.min(12, hh * 0.35, halfW * 1.6);
      default: return clamp(halfW * (PITCH[city] || 0.6), 1.0, 9);
    }
  }

  /* ---------- геометрия ---------- */
  const ringArea2 = (r) => { let A = 0; const n = r.length / 2; for (let j = 0; j < n; j++) { const j2 = (j + 1) % n; A += r[j * 2] * r[j2 * 2 + 1] - r[j2 * 2] * r[j * 2 + 1]; } return A; };
  /* кольцо, сдвинутое на d внутрь (sg = +1, если тело здания слева от рёбер) */
  function insetRing(r, d, sg) {
    const n = r.length / 2, out = new Float32Array(n * 2);
    for (let j = 0; j < n; j++) {
      const jp = (j + n - 1) % n, jn = (j + 1) % n;
      let ax = r[j * 2] - r[jp * 2], az = r[j * 2 + 1] - r[jp * 2 + 1]; const la = Math.hypot(ax, az) || 1; ax /= la; az /= la;
      let bx = r[jn * 2] - r[j * 2], bz = r[jn * 2 + 1] - r[j * 2 + 1]; const lb = Math.hypot(bx, bz) || 1; bx /= lb; bz /= lb;
      const n1x = -az * sg, n1z = ax * sg, n2x = -bz * sg, n2z = bx * sg;
      let mx = n1x + n2x, mz = n1z + n2z; const ml = Math.hypot(mx, mz);
      if (ml < 1e-3) { mx = n1x; mz = n1z; } else { mx /= ml; mz /= ml; }
      const k = d / Math.max(mx * n1x + mz * n1z, 0.4);
      out[j * 2] = r[j * 2] + mx * k; out[j * 2 + 1] = r[j * 2 + 1] + mz * k;
    }
    return out;
  }
  /* наименьший описанный прямоугольник (по направлениям рёбер); ось u — вдоль длинной стороны */
  function obbOf(r) {
    const n = r.length / 2; let best = null;
    for (let j = 0; j < n; j++) {
      const j2 = (j + 1) % n; let dx = r[j2 * 2] - r[j * 2], dz = r[j2 * 2 + 1] - r[j * 2 + 1]; const L = Math.hypot(dx, dz);
      if (L < 0.5) continue; dx /= L; dz /= L;
      let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
      for (let k = 0; k < n; k++) {
        const x = r[k * 2], z = r[k * 2 + 1], a = x * dx + z * dz, b = -x * dz + z * dx;
        if (a < a0) a0 = a; if (a > a1) a1 = a; if (b < b0) b0 = b; if (b > b1) b1 = b;
      }
      const ar = (a1 - a0) * (b1 - b0);
      if (!best || ar < best.ar) best = { ar, dx, dz, a0, a1, b0, b1 };
    }
    if (!best) return null;
    const { dx, dz } = best;
    let ha = (best.a1 - best.a0) / 2, hb = (best.b1 - best.b0) / 2;
    const ca = (best.a0 + best.a1) / 2, cb = (best.b0 + best.b1) / 2;
    let ux = dx, uz = dz, vx = -dz, vz = dx;
    if (hb > ha) { [ha, hb] = [hb, ha]; [ux, uz, vx, vz] = [vx, vz, -ux, -uz]; }
    return { cx: ca * dx - cb * dz, cz: ca * dz + cb * dx, ux, uz, vx, vz, a: ha, b: hb };
  }

  function dropArray() { this.array = null; }
  /* единичная коробка без дна: x, z от -1 до 1, y от 0 до 1 */
  let UNIT_BOX = null;
  function unitBox() {
    if (UNIT_BOX) return UNIT_BOX;
    const P = [], N = [], I = [];
    const face = (pts, n) => { const b = P.length / 3; for (const q of pts) { P.push(q[0], q[1], q[2]); N.push(n[0], n[1], n[2]); } I.push(b, b + 1, b + 2, b, b + 2, b + 3); };
    face([[-1, 0, 1], [1, 0, 1], [1, 1, 1], [-1, 1, 1]], [0, 0, 1]);
    face([[1, 0, -1], [-1, 0, -1], [-1, 1, -1], [1, 1, -1]], [0, 0, -1]);
    face([[1, 0, 1], [1, 0, -1], [1, 1, -1], [1, 1, 1]], [1, 0, 0]);
    face([[-1, 0, -1], [-1, 0, 1], [-1, 1, 1], [-1, 1, -1]], [-1, 0, 0]);
    face([[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]], [0, 1, 0]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setIndex(I);
    return (UNIT_BOX = g);
  }
  /* накопитель копий коробок (в 30 раз легче, чем отдельные вершины): тот же вызов box(), что у GB */
  class IB {
    constructor() { this.a = []; }
    box(cx, cz, y0, y1, hw, hd, ang, c) { this.a.push(cx, y0, cz, ang, hw, hd, y1 - y0, c[0], c[1], c[2]); }
    mesh(mat) {
      const a = this.a, n = a.length / 10; this.a = null;
      if (!n) return null;
      const ib = new THREE.InstancedInterleavedBuffer(new Float32Array(a), 10, 1);
      const g = new THREE.InstancedBufferGeometry(), b = unitBox();
      g.index = b.index; g.setAttribute('position', b.attributes.position); g.setAttribute('normal', b.attributes.normal);
      g.setAttribute('iP', new THREE.InterleavedBufferAttribute(ib, 4, 0));
      g.setAttribute('iS', new THREE.InterleavedBufferAttribute(ib, 3, 4));
      g.setAttribute('iC', new THREE.InterleavedBufferAttribute(ib, 3, 7));
      g.instanceCount = n;
      let x0 = 1e9, z0 = 1e9, y0 = 1e9, x1 = -1e9, z1 = -1e9, y1 = -1e9;
      for (let i = 0; i < a.length; i += 10) { const x = a[i], y = a[i + 1], z = a[i + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; if (y < y0) y0 = y; if (y + a[i + 6] > y1) y1 = y + a[i + 6]; }
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + 5);
      return new THREE.Mesh(g, mat);
    }
  }

  /* накопитель вершин для домов: позиция, нормаль, цвет, aUV, aF */
  class GB {
    constructor() { this.pos = []; this.nor = []; this.col = []; this.uvw = []; this.ff = []; this.tp = []; this.idx = []; this.n = 0; }
    /* вершина без треугольника (для общих вершин стен и плоских крыш); возвращает её номер */
    vx(x, y, z, nx, ny, nz, c, u, w, st, f0, f1) {
      this.pos.push(x, y, z); this.nor.push(nx, ny, nz); this.col.push(c[0], c[1], c[2]); this.uvw.push(u, w, st); this.ff.push(f0, f1); this.tp.push(255);
      return this.n++;
    }
    /* отдельная вершина очередного треугольника */
    v(x, y, z, nx, ny, nz, c, u, w, st, f0, f1) { this.idx.push(this.vx(x, y, z, nx, ny, nz, c, u, w, st, f0, f1)); }
    /* треугольник; обход выбирается так, чтобы лицевая сторона смотрела по нормали n */
    tri(a, b, c, n, col, st, ua, ub, uc, f0, f1) {
      ua = ua || 0; ub = ub || 0; uc = uc || 0; f0 = f0 || 0; f1 = f1 || 0;
      const ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2], fx = c[0] - a[0], fy = c[1] - a[1], fz = c[2] - a[2];
      const g = (ey * fz - ez * fy) * n[0] + (ez * fx - ex * fz) * n[1] + (ex * fy - ey * fx) * n[2];
      this.v(a[0], a[1], a[2], n[0], n[1], n[2], col, ua, a[1], st, f0, f1);
      if (g >= 0) { this.v(b[0], b[1], b[2], n[0], n[1], n[2], col, ub, b[1], st, f0, f1); this.v(c[0], c[1], c[2], n[0], n[1], n[2], col, uc, c[1], st, f0, f1); }
      else { this.v(c[0], c[1], c[2], n[0], n[1], n[2], col, uc, c[1], st, f0, f1); this.v(b[0], b[1], b[2], n[0], n[1], n[2], col, ub, b[1], st, f0, f1); }
    }
    /* стена от (x1,z1) до (x2,z2) между высотами y0 и y1 */
    wall(x1, z1, x2, z2, y0, y1, nx, nz, s, c, u1, u2, st, f0, f1) {
      // 4 общие вершины и 2 треугольника (раньше — 6 отдельных вершин)
      const a = this.vx(x1, y0, z1, nx, 0, nz, c, u1, y0, st, f0, f1), b = this.vx(x2, y0, z2, nx, 0, nz, c, u2, y0, st, f0, f1);
      const d = this.vx(x2, y1, z2, nx, 0, nz, c, u2, y1, st, f0, f1), e = this.vx(x1, y1, z1, nx, 0, nz, c, u1, y1, st, f0, f1);
      // метры до верха стены (для карниза в шейдере): у верхних вершин 0, у нижних — высота стены
      this.tp[a] = this.tp[b] = Math.min(254, y1 - y0); this.tp[d] = this.tp[e] = 0;
      if (s > 0) this.idx.push(a, d, b, a, e, d); else this.idx.push(a, b, d, a, d, e);
    }
    /* коробка без дна (повёрнута на угол ang вокруг вертикали) */
    box(cx, cz, y0, y1, hw, hd, ang, c) {
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const P = (a, b, y) => [cx + a * ca - b * sa, y, cz + a * sa + b * ca];
      const cs = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
      for (let k = 0; k < 4; k++) {
        const a = cs[k], b = cs[(k + 1) % 4];
        const mxl = (a[0] + b[0]) / 2, mzl = (a[1] + b[1]) / 2, l = Math.hypot(mxl, mzl) || 1;
        const n = [(mxl * ca - mzl * sa) / l, 0, (mxl * sa + mzl * ca) / l];
        const p0 = P(a[0], a[1], y0), p1 = P(b[0], b[1], y0), p2 = P(b[0], b[1], y1), p3 = P(a[0], a[1], y1);
        this.tri(p0, p1, p2, n, c, 0.5); this.tri(p0, p2, p3, n, c, 0.5);
      }
      const t = cs.map((q) => P(q[0], q[1], y1));
      this.tri(t[0], t[1], t[2], [0, 1, 0], c, 0.5); this.tri(t[0], t[2], t[3], [0, 1, 0], c, 0.5);
    }
    /* усечённый конус / цилиндр */
    cyl(cx, cz, y0, y1, r0, r1, seg, c, cap) {
      const slope = (r0 - r1) / Math.max(y1 - y0, 0.01);
      for (let k = 0; k < seg; k++) {
        const a0 = k / seg * Math.PI * 2, a1 = (k + 1) / seg * Math.PI * 2, am = (a0 + a1) / 2;
        const n = [Math.cos(am), slope, Math.sin(am)]; const l = Math.hypot(n[0], n[1], n[2]); n[0] /= l; n[1] /= l; n[2] /= l;
        const p0 = [cx + Math.cos(a0) * r0, y0, cz + Math.sin(a0) * r0], p1 = [cx + Math.cos(a1) * r0, y0, cz + Math.sin(a1) * r0];
        const p2 = [cx + Math.cos(a1) * r1, y1, cz + Math.sin(a1) * r1], p3 = [cx + Math.cos(a0) * r1, y1, cz + Math.sin(a0) * r1];
        this.tri(p0, p1, p2, n, c, 0.5); if (r1 > 0.01) this.tri(p0, p2, p3, n, c, 0.5);
        if (cap && r1 > 0.01) this.tri([cx, y1, cz], p3, p2, [0, 1, 0], c, 0.5);
      }
    }
    mesh(mat, stat) {
      if (!this.n) return null;
      // сжатые атрибуты: нормаль и цвет — байтами, этаж и флаги — байтами; индексы — 16 бит, если вершин мало (34 байта на вершину вместо 56)
      const n = this.n, N = this.nor, C = this.col, F = this.ff, TP = this.tp;
      const nor = new Int8Array(n * 4), col = new Uint8Array(n * 4), ff = new Uint8Array(n * 2);
      for (let i = 0; i < n; i++) {
        nor[i * 4] = Math.round(N[i * 3] * 127); nor[i * 4 + 1] = Math.round(N[i * 3 + 1] * 127); nor[i * 4 + 2] = Math.round(N[i * 3 + 2] * 127);
        col[i * 4] = Math.min(255, Math.max(0, Math.round(C[i * 3] * 255))); col[i * 4 + 1] = Math.min(255, Math.max(0, Math.round(C[i * 3 + 1] * 255))); col[i * 4 + 2] = Math.min(255, Math.max(0, Math.round(C[i * 3 + 2] * 255)));
        ff[i * 2] = Math.min(255, Math.round(F[i * 2] * 10)); ff[i * 2 + 1] = F[i * 2 + 1]; col[i * 4 + 3] = Math.round(TP[i]);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
      geo.setAttribute('aCol', new THREE.BufferAttribute(col, 4, true));
      geo.setAttribute('aUV', new THREE.Float32BufferAttribute(this.uvw, 3));
      geo.setAttribute('aF', new THREE.BufferAttribute(ff, 2, false));
      geo.setIndex(new THREE.BufferAttribute(n < 65536 ? new Uint16Array(this.idx) : new Uint32Array(this.idx), 1));
      geo.computeBoundingSphere();
      if (stat) { for (const k in geo.attributes) stat.bytes += geo.attributes[k].array.byteLength; stat.bytes += geo.index.array.byteLength; stat.verts += n; stat.tris += this.idx.length / 3; }
      geo.index.onUpload(dropArray);
      // после загрузки в видеокарту копия вершин в памяти страницы не нужна (сотни мегабайт на большом городе)
      for (const k in geo.attributes) geo.attributes[k].onUpload(dropArray);
      this.pos = this.nor = this.col = this.uvw = this.ff = this.tp = this.idx = null;
      return new THREE.Mesh(geo, mat);
    }
  }

  /* ---------- деревья ----------
     Деревья растут клетками 400×400 м вокруг камеры (клетки считаются по мере полёта и забываются вдали).
     Вблизи (до RA) — объёмные кроны из нескольких шаров/конусов, дальше (до RB) — простые, ещё дальше (до RC) —
     точки-кроны, совсем далеко — ничего: парк уже зелёный на карте. Под кронами — мягкие тени от солнца. */
  // породы: 0 лиственное, 1 ель/сосна, 2 пальма, 3 пиния-«зонтик», 4 кипарис, 5 сакура, 6 эвкалипт, 7 берёза, 8 фонарный столб
  const SP_GEO = [0, 1, 2, 3, 4, 0, 0, 0, 5];
  const SP_COL = [
    [[0.3, 0.42, 0.18], [0.26, 0.38, 0.16], [0.34, 0.45, 0.2], [0.23, 0.35, 0.15], [0.37, 0.46, 0.22], [0.29, 0.4, 0.2]],
    [[0.16, 0.27, 0.16], [0.2, 0.3, 0.18], [0.14, 0.24, 0.15], [0.18, 0.28, 0.2]],
    [[0.36, 0.45, 0.2], [0.42, 0.5, 0.24], [0.33, 0.42, 0.2], [0.4, 0.46, 0.22]],
    [[0.22, 0.32, 0.16], [0.26, 0.36, 0.18], [0.24, 0.33, 0.17]],
    [[0.16, 0.24, 0.13], [0.19, 0.27, 0.15]],
    [[0.93, 0.74, 0.8], [0.95, 0.8, 0.85], [0.9, 0.68, 0.76]],
    [[0.42, 0.48, 0.33], [0.38, 0.45, 0.3], [0.45, 0.5, 0.36]],
    [[0.42, 0.52, 0.24], [0.46, 0.55, 0.26]],
    [[0.2, 0.21, 0.22]],
  ];
  const SP_H = [[9, 18], [12, 24], [7, 13], [11, 19], [9, 17], [6, 10], [14, 26], [12, 20], [8.5, 10]];
  const SP_W = [[0.9, 1.35], [0.8, 1.1], [0.9, 1.1], [1.0, 1.3], [0.8, 1.1], [1.0, 1.3], [0.85, 1.25], [0.75, 1.0], [1, 1]];
  const SP_CROWN = [0.3, 0.22, 0.26, 0.38, 0.11, 0.32, 0.3, 0.24, 0];   // радиус кроны / высота
  const TREE_MIX = {
    nyc: { def: [[0, 0.93], [1, 0.07]] },
    moscow: { def: [[0, 0.62], [7, 0.18], [1, 0.2]], forest: [[0, 0.35], [7, 0.15], [1, 0.5]] },
    spb: { def: [[0, 0.6], [7, 0.2], [1, 0.2]], forest: [[0, 0.3], [7, 0.2], [1, 0.5]] },
    paris: { def: [[0, 0.95], [1, 0.05]] },
    london: { def: [[0, 0.93], [1, 0.07]] },
    tokyo: { def: [[0, 0.7], [1, 0.18], [5, 0.12]], street: [[0, 0.9], [5, 0.1]] },
    dubai: { def: [[2, 0.78], [0, 0.22]], street: [[2, 0.94], [0, 0.06]] },
    istanbul: { def: [[0, 0.6], [3, 0.14], [4, 0.12], [1, 0.14]], cemetery: [[4, 0.85], [0, 0.15]] },
    rome: { def: [[0, 0.5], [3, 0.32], [4, 0.1], [1, 0.08]], street: [[0, 0.6], [3, 0.4]] },
    sydney: { def: [[6, 0.55], [0, 0.3], [2, 0.15]], street: [[0, 0.5], [6, 0.3], [2, 0.2]] },
  };
  // шаг посадки (м) и нужна ли зелень под деревом на маске
  const WOOD = { forest: { sp: 7, green: false }, park: { sp: 10, green: true }, garden: { sp: 9, green: true }, cemetery: { sp: 8, green: true }, grass: { sp: 30, green: true } };
  const WOOD_X = { forest: 1, cemetery: 2, beach: 3, farmland: 3, grass: 4, park: 5, garden: 5 };
  // доля частных домов с садом
  const GARDEN = { nyc: 0.5, moscow: 0.5, spb: 0.4, paris: 0.45, london: 0.7, tokyo: 0.3, dubai: 0.85, istanbul: 0.45, rome: 0.5, sydney: 0.85 };
  const cellKey = (i, j) => (i + 32768) * 65536 + (j + 32768);
  const hh3 = (a, b, c) => { let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2246822519); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
  const vn2 = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y); let fx = x - xi, fy = y - yi; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const a = hh3(xi, yi, 9), b = hh3(xi + 1, yi, 9), c = hh3(xi, yi + 1, 9), d = hh3(xi + 1, yi + 1, 9);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  /* отрезки строки z, лежащие внутри многоугольника p ([x,z,…]) */
  function rowSpans(p, z) {
    const xs = []; const n = p.length / 2;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const zi = p[i * 2 + 1], zj = p[j * 2 + 1];
      if ((zi > z) !== (zj > z)) xs.push(p[i * 2] + (z - zi) / (zj - zi) * (p[j * 2] - p[i * 2]));
    }
    return xs.sort((a, b) => a - b);
  }
  const inSpans = (s, x) => { let ins = false; for (let k = 0; k < s.length && s[k] <= x; k++) ins = !ins; return ins; };

  /* образцы деревьев: высота 1, ствол от y=0 */
  function treeGeos() {
    const out = [[], []];
    const M = new THREE.Matrix4(), Mt = new THREE.Matrix4(), Ms = new THREE.Matrix4();
    const make = (build) => {
      const P = [], N = [], A = [], I = [];
      const add = (geo, m, part, own, clus, blend) => {
        if (m) geo.applyMatrix4(m);
        const pos = geo.attributes.position, nor = geo.attributes.normal, idx = geo.index ? geo.index.array : null;
        const keys = idx ? null : new Map(), loc = [];
        for (let k = 0; k < pos.count; k++) {
          const x = pos.getX(k), y = pos.getY(k), z = pos.getZ(k);
          let key;
          if (keys) { key = Math.round(x * 2000) + '_' + Math.round(y * 2000) + '_' + Math.round(z * 2000); const f = keys.get(key); if (f !== undefined) { loc.push(f); continue; } }
          let nx = nor ? nor.getX(k) : 0, ny = nor ? nor.getY(k) : 1, nz = nor ? nor.getZ(k) : 0;
          if (own) {
            let ax = x - own[0], ay = y - own[1], az = z - own[2]; let l = Math.hypot(ax, ay, az) || 1; ax /= l; ay /= l; az /= l;
            let bx = x - clus[0], by = y - clus[1], bz = z - clus[2]; l = Math.hypot(bx, by, bz) || 1; bx /= l; by /= l; bz /= l;
            const t = blend === undefined ? 0.45 : blend;
            nx = ax * (1 - t) + bx * t; ny = ay * (1 - t) + by * t + 0.15; nz = az * (1 - t) + bz * t;
            l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
          }
          const id = P.length / 3; P.push(x, y, z); N.push(nx, ny, nz); A.push(part);
          if (keys) keys.set(key, id);
          loc.push(id);
        }
        if (idx) for (let k = 0; k < idx.length; k++) I.push(loc[idx[k]]); else for (let k = 0; k < pos.count; k++) I.push(loc[k]);
        geo.dispose();
      };
      build(add);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
      g.setAttribute('aPart', new THREE.Float32BufferAttribute(A, 1));
      g.setIndex(I);
      return g;
    };
    const T = (x, y, z) => M.makeTranslation(x, y, z);
    const TS = (x, y, z, sx, sy, sz) => Mt.makeTranslation(x, y, z).multiply(Ms.makeScale(sx, sy, sz));
    const ico = (r, d) => new THREE.IcosahedronGeometry(r, d);
    const cyl = (r1, r0, h, s) => new THREE.CylinderGeometry(r1, r0, h, s, 1, true);
    const blob = (add, r, d, x, y, z, clus, part, sx, sy, sz) => add(ico(r, d), TS(x, y, z, sx || 1, sy || 1, sz || 1), part || 1, [x, y, z], clus);
    // 0 лиственное
    out[0][0] = make((add) => {
      add(cyl(0.022, 0.034, 0.52, 6), T(0, 0.26, 0), 0);
      // сучья от верха ствола к частям кроны (видны снизу и в просветах листвы)
      for (const [bx, by, bz] of [[0.15, 0.6, 0.06], [-0.12, 0.62, -0.1], [0.02, 0.8, -0.03], [-0.05, 0.58, 0.15]]) {
        const dx = bx, dy = by - 0.45, dz = bz, L = Math.hypot(dx, dy, dz), br = cyl(0.007, 0.016, L, 5);
        br.translate(0, L / 2, 0);
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / L, dy / L, dz / L));
        add(br, new THREE.Matrix4().compose(new THREE.Vector3(0, 0.45, 0), q, new THREE.Vector3(1, 1, 1)), 0);
      }
      // внутренний объём кроны (тёмнее); силуэт и листву дают карточки (leafCards)
      const c = [0, 0.62, 0], kb = 0.74;
      blob(add, 0.27 * kb, 1, 0, 0.64, 0, c, 2);
      blob(add, 0.19 * kb, 0, 0.15, 0.56, 0.06, c, 2); blob(add, 0.19 * kb, 0, -0.12, 0.58, -0.1, c, 2);
      blob(add, 0.17 * kb, 0, 0.02, 0.81, -0.03, c, 2); blob(add, 0.17 * kb, 0, -0.05, 0.54, 0.15, c, 2);
    });
    out[1][0] = make((add) => { add(cyl(0.02, 0.03, 0.46, 3), T(0, 0.23, 0), 0); blob(add, 0.3, 0, 0, 0.64, 0, [0, 0.6, 0], 1, 1, 0.92, 1); });
    // 1 ель
    out[0][1] = make((add) => {
      add(cyl(0.02, 0.03, 0.3, 5), T(0, 0.15, 0), 0);
      // конусы чуть меньше силуэта: снаружи — карточки лапника (out[2][1])
      add(new THREE.ConeGeometry(0.2, 0.42, 8), T(0, 0.38, 0), 2);
      add(new THREE.ConeGeometry(0.15, 0.36, 8), T(0, 0.62, 0), 2);
      add(new THREE.ConeGeometry(0.095, 0.3, 7), T(0, 0.84, 0), 1);
    });
    out[1][1] = make((add) => { add(cyl(0.02, 0.03, 0.2, 3), T(0, 0.1, 0), 0); add(new THREE.ConeGeometry(0.23, 0.86, 6), T(0, 0.57, 0), 1); });
    // 2 пальма: изогнутый ствол и поникшие листья
    const palm = (add, nf, segs, lod) => {
      const tr = new THREE.CylinderGeometry(0.022, 0.032, 0.9, lod ? 3 : 6, lod ? 1 : 4, true); tr.translate(0, 0.45, 0);
      const p = tr.attributes.position; for (let k = 0; k < p.count; k++) { const y = p.getY(k); p.setX(k, p.getX(k) + 0.06 * (y / 0.9) * (y / 0.9)); }
      add(tr, null, 0);
      const P = [], I = [], NN = [];
      for (let f = 0; f < nf; f++) {
        const a = f / nf * Math.PI * 2 + (f % 2) * 0.3, ca = Math.cos(a), sa = Math.sin(a), L = 0.4 + (f % 3) * 0.03, lift = f % 2 ? 0.16 : 0.1;
        const base = P.length / 3;
        for (let k = 0; k <= segs; k++) {
          const t = k / segs, r = L * t, y = 0.9 + lift * t - 0.42 * t * t, wd = Math.sin(Math.PI * Math.min(1, t * 1.15)) * 0.075 + 0.006;
          const cx = 0.06 + ca * r, cz = sa * r;
          P.push(cx - sa * wd, y - 0.012, cz + ca * wd, cx, y + 0.012, cz, cx + sa * wd, y - 0.012, cz - ca * wd);
          for (let q = 0; q < 3; q++) NN.push(ca * 0.25, 0.95, sa * 0.25);
          if (k) { const o = base + (k - 1) * 3; I.push(o, o + 3, o + 1, o + 1, o + 3, o + 4, o + 1, o + 4, o + 2, o + 2, o + 4, o + 5); }
        }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(NN, 3)); g.setIndex(I);
      add(g, null, 1);
      add(ico(0.05, 0), T(0.06, 0.89, 0), 2);
    };
    out[0][2] = make((add) => palm(add, 9, 4, 0));
    out[1][2] = make((add) => palm(add, 6, 2, 1));
    // 3 пиния: высокий ствол и плоская крона-зонтик
    out[0][3] = make((add) => {
      const tr = cyl(0.022, 0.036, 0.76, 6); tr.translate(0, 0.38, 0); tr.rotateZ(0.06); add(tr, null, 0);
      const c = [0.03, 0.8, 0];
      blob(add, 0.3 * 0.8, 1, 0.03, 0.8, 0, c, 2, 1, 0.33, 1);
      blob(add, 0.2 * 0.8, 0, 0.21, 0.77, 0.08, c, 2, 1, 0.42, 1); blob(add, 0.2 * 0.8, 0, -0.16, 0.78, -0.1, c, 2, 1, 0.42, 1);
    });
    out[1][3] = make((add) => { add(cyl(0.022, 0.034, 0.74, 3), T(0, 0.37, 0), 0); blob(add, 0.36, 0, 0, 0.8, 0, [0, 0.8, 0], 1, 1, 0.3, 1); });
    // 4 кипарис: узкая свеча
    const cyp = (d) => { const g = ico(1, d); const p = g.attributes.position; for (let k = 0; k < p.count; k++) { const y = p.getY(k), s = 1 - Math.max(0, y) * 0.55; p.setX(k, p.getX(k) * s); p.setZ(k, p.getZ(k) * s); } return g; };
    out[0][4] = make((add) => { add(cyl(0.015, 0.02, 0.12, 5), T(0, 0.06, 0), 0); add(cyp(1), TS(0, 0.53, 0, 0.11, 0.47, 0.11), 1, [0, 0.53, 0], [0, 0.5, 0], 0.2); });
    out[1][4] = make((add) => { add(cyp(0), TS(0, 0.53, 0, 0.12, 0.47, 0.12), 1, [0, 0.53, 0], [0, 0.5, 0], 0.2); });
    // 5 фонарный столб: стойка, кронштейн к дороге (+x), плафон
    out[0][5] = make((add) => {
      add(cyl(0.009, 0.014, 1, 6), T(0, 0.5, 0), 3);
      add(new THREE.BoxGeometry(0.17, 0.008, 0.008), T(0.08, 0.985, 0), 3);
      add(new THREE.BoxGeometry(0.06, 0.012, 0.028), T(0.16, 0.972, 0), 4);
    });
    out[1][5] = make((add) => { add(cyl(0.01, 0.014, 1, 3), T(0, 0.5, 0), 3); add(new THREE.BoxGeometry(0.17, 0.014, 0.02), T(0.08, 0.98, 0), 4); });
    // карточки листвы для ближних крон: лиственное и пиния
    out[2] = [];
    out[2][0] = leafCards([[0, 0.64, 0, 0.27, 40], [0.15, 0.56, 0.06, 0.19, 16], [-0.12, 0.58, -0.1, 0.19, 16], [0.02, 0.81, -0.03, 0.17, 15], [-0.05, 0.54, 0.15, 0.17, 13]], [0, 0.62, 0], 0.115, 1);
    out[2][1] = coneCards([[0.16, 0.24, 0.44, 34], [0.40, 0.18, 0.38, 24], [0.68, 0.11, 0.32, 14]], 0.075);
    out[2][3] = leafCards([[0.03, 0.8, 0, 0.3, 36], [0.21, 0.77, 0.08, 0.2, 14], [-0.16, 0.78, -0.1, 0.2, 14]], [0.03, 0.8, 0], 0.11, 0.36);
    return out;
  }
  /* карточки листвы: по count штук на поверхности каждой части кроны [x, y, z, r, count]; размер карточки sz (в долях высоты) */
  /* карточки лапника по поверхности ярусов ели: [низ яруса, радиус, высота, число] */
  function coneCards(tiers, sz) {
    const P = [], N = [], UV = [], A = [], I = [];
    let sd = 4271, k = 0;
    const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
    for (const [y0, R, Hc, cnt] of tiers) for (let c = 0; c < cnt; c++, k++) {
      const v = Math.pow(rnd(), 1.4) * 0.85, th = (c + rnd() * 0.6) / cnt * 6.283 * 2.618;
      const r = R * (1 - v) * (0.86 + 0.18 * rnd()), ca = Math.cos(th), sa = Math.sin(th);
      const cx = ca * r, cy = y0 + v * Hc, cz = sa * r;
      // нормаль конуса наружу-вверх; карточка — лапа, свисающая вниз-наружу
      const sl = R / Hc, nl = Math.hypot(1, sl);
      const n = [ca / nl, sl / nl, sa / nl];
      const t = [-sa, 0, ca], b = [ca * 0.45, -0.89, sa * 0.45];   // вдоль и вниз по лапе
      const s = sz * (0.8 + 0.45 * rnd()) * (1.1 - v * 0.5);
      const u0 = (k % 2) * 0.5, v0 = (Math.floor(k / 2) % 2) * 0.5, base = P.length / 3;
      for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        P.push(cx + (t[0] * i + b[0] * j) * s, cy + (t[1] * i + b[1] * j) * s * 0.7, cz + (t[2] * i + b[2] * j) * s);
        N.push(n[0], n[1], n[2]); UV.push(u0 + (i + 1) * 0.25, v0 + (j + 1) * 0.25); A.push(1);
      }
      I.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(A, 1));
    g.setIndex(I);
    return g;
  }
  function leafCards(parts, cc, sz, flat) {
    const P = [], N = [], UV = [], A = [], I = [];
    let sd = 977;
    const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
    const nrm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    let k = 0;
    for (const [bx, by, bz, r, cnt] of parts) for (let c = 0; c < cnt; c++, k++) {
      const d = nrm([rnd() * 2 - 1, (rnd() * 2 - 1) * flat + 0.15, rnd() * 2 - 1]);
      const rr = r * (0.62 + 0.3 * rnd());
      const cx = bx + d[0] * rr, cy = by + d[1] * rr * Math.max(flat, 0.5), cz = bz + d[2] * rr;
      const pn = nrm([d[0] + (rnd() - 0.5) * 1.6, d[1] + (rnd() - 0.5) * 1.6, d[2] + (rnd() - 0.5) * 1.6]);
      let t = nrm(cross(Math.abs(pn[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], pn)), b = cross(pn, t);
      const an = rnd() * 6.283, ca = Math.cos(an), sa = Math.sin(an);
      const t2 = [t[0] * ca + b[0] * sa, t[1] * ca + b[1] * sa, t[2] * ca + b[2] * sa];
      b = cross(pn, t2); t = t2;
      const s = sz * (0.75 + 0.5 * rnd());
      // нормаль для света — между направлением от центра кроны и от центра части (объёмная крона)
      const sh = nrm([(cx - cc[0]) * 0.6 + d[0] * 0.4, (cy - cc[1]) * 0.6 + d[1] * 0.4 + 0.12, (cz - cc[2]) * 0.6 + d[2] * 0.4]);
      const u0 = (k % 2) * 0.5, v0 = (Math.floor(k / 2) % 2) * 0.5, base = P.length / 3;
      for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        P.push(cx + (t[0] * i + b[0] * j) * s, cy + (t[1] * i + b[1] * j) * s, cz + (t[2] * i + b[2] * j) * s);
        N.push(sh[0], sh[1], sh[2]); UV.push(u0 + (i + 1) * 0.25, v0 + (j + 1) * 0.25); A.push(1);
      }
      I.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(A, 1));
    g.setIndex(I);
    return g;
  }
  /* текстура листвы 256×256: 4 пучка веток с листьями (R — тон листа, G — желтизна, A — форма); рисуется один раз */
  let LEAF_TEX = null;
  function leafTexture() {
    if (LEAF_TEX) return LEAF_TEX;
    const cv = document.createElement('canvas'); cv.width = cv.height = 256;
    const g = cv.getContext('2d');
    let sd = 4242; const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
    for (let q = 0; q < 4; q++) {
      const ox = (q % 2) * 128 + 64, oy = Math.floor(q / 2) * 128 + 64;
      g.save(); g.beginPath(); g.rect(ox - 64, oy - 64, 128, 128); g.clip();
      // веточки
      g.strokeStyle = 'rgba(60,40,0,1)'; g.lineWidth = 2;
      for (let b = 0; b < 5; b++) { const a = rnd() * 6.283; g.beginPath(); g.moveTo(ox, oy); g.lineTo(ox + Math.cos(a) * 50, oy + Math.sin(a) * 50); g.stroke(); }
      // листья: гуще к центру, по краю — редкие (рваный край кроны)
      for (let l = 0; l < 280; l++) {
        const rr = Math.pow(rnd(), 0.6) * 60, a = rnd() * 6.283;
        const x = ox + Math.cos(a) * rr, y = oy + Math.sin(a) * rr, sz = 4.5 + rnd() * 5.5;
        const v = Math.round(110 + rnd() * 145), yl = Math.round(rnd() * rnd() * 255);
        g.fillStyle = 'rgb(' + v + ',' + yl + ',0)';
        g.beginPath(); g.ellipse(x, y, sz, sz * 0.5, rnd() * 3.14, 0, 6.283); g.fill();
      }
      g.restore();
    }
    const t = new THREE.CanvasTexture(cv);
    t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4;
    return (LEAF_TEX = t);
  }

  class TreeSys {
    constructor(w) {
      this.w = w;
      this.q = w.settings.quality;
      const ql = qLevelOf(w.settings);
      this.cfg = ql === 0 ? { RA: 0, RB: 0, RC: 1500, dens: 0.45 } : ql === 1 ? { RA: 150, RB: 650, RC: 2500, dens: 0.75 } : { RA: 340, RB: 1300, RC: 5000, dens: 1.2 };
      this.ql = ql;
      this.S = 400;
      this.cells = new Map();
      this.group = new THREE.Group(); this.group.name = 'trees';
      w.scene.add(this.group);
      this.mix = TREE_MIX[w.cityId] || TREE_MIX.nyc;
      this.patchRects = (w.data.patches || []).map((p) => [p.x0, p.z0, p.x1, p.z1]);
      this.prepare();
      this.makeMaterials();
      this.tiers = [];
      if (this.cfg.RB > 0) {
        this.geos = treeGeos();
        this.tiers.push(this.makeTier(0, this.cfg.RA, 25));
        this.tiers.push(this.makeTier(1, this.cfg.RB, 110));
      }
      this.first = true;
      this.count = 0;
    }

    pickSp(ctx, r) {
      const m = this.mix[ctx] || this.mix.def;
      let acc = 0;
      for (const [sp, p] of m) { acc += p; if (r < acc) return sp; }
      return m[m.length - 1][0];
    }

    prepare() {
      const w = this.w, X = w.extra, S = this.S;
      this.single = new Map();
      // фонари и деревья врозь: дерево ближе 5.5 м к фонарю не ставим (иначе плафон торчит из кроны)
      const LG = new Map(), lsp = w.lampSpots;
      if (lsp) for (let i = 0; i < lsp.length; i += 4) { const k = Math.floor(lsp[i] / 6) * 100003 + Math.floor(lsp[i + 1] / 6); let a = LG.get(k); if (!a) LG.set(k, (a = [])); a.push(lsp[i], lsp[i + 1]); }
      const nearLamp = (x, z) => {
        const gx = Math.floor(x / 6), gz = Math.floor(z / 6);
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const l = LG.get((gx + a) * 100003 + gz + b); if (l) for (let i = 0; i < l.length; i += 2) if ((l[i] - x) ** 2 + (l[i + 1] - z) ** 2 < 30.25) return true; }
        return false;
      };
      const put = (x, z, h, sp, fl, rot) => {
        if (sp !== 8 && LG.size && nearLamp(x, z)) return;
        const k = cellKey(Math.floor(x / S), Math.floor(z / S));
        let a = this.single.get(k); if (!a) this.single.set(k, (a = []));
        a.push(x, z, h, sp, fl, rot);
      };
      // деревья из OpenStreetMap (отдельные и аллеи)
      const tr = X && X.trees;
      const nOSM = tr && tr.length ? Math.floor(tr.length / 3) : 0;
      for (let i = 0; i < nOSM; i++) put(tr[i * 3], tr[i * 3 + 1], tr[i * 3 + 2], -1, 0, NaN);
      // полигоны зелени
      this.woods = []; this.wIndex = new Map();
      if (X && X.woods) for (const wd of X.woods) {
        const p = wd.p; if (!p || p.length < 6 || !WOOD_X[wd.k]) continue;
        let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
        for (let i = 0; i < p.length; i += 2) { if (p[i] < x0) x0 = p[i]; if (p[i] > x1) x1 = p[i]; if (p[i + 1] < z0) z0 = p[i + 1]; if (p[i + 1] > z1) z1 = p[i + 1]; }
        if ((x1 - x0) * (z1 - z0) < 60) continue;
        const id = this.woods.length;
        this.woods.push({ p, k: wd.k, x0, z0, x1, z1, id });
        for (let i = Math.floor(x0 / S); i <= Math.floor(x1 / S); i++) for (let j = Math.floor(z0 / S); j <= Math.floor(z1 / S); j++) {
          const k = cellKey(i, j); let l = this.wIndex.get(k); if (!l) this.wIndex.set(k, (l = [])); l.push(id);
        }
      }
      this.maskMode = this.woods.length === 0;
      // фонарные столбы (места считает buildStreets) — только в пределах подробной карты
      const ls = w.lampSpots, core = w.data.core;
      if (ls && this.cfg.RB > 0) for (let i = 0; i < ls.length; i += 4) {
        const x = ls[i], z = ls[i + 1];
        if (x < core[0] - 3000 || x > core[2] + 3000 || z < core[1] - 3000 || z > core[3] + 3000) continue;
        put(x, z, 0, 8, 2, Math.atan2(ls[i + 3], ls[i + 2]));
      }
      // аллеи вдоль улиц, если в данных мало деревьев; на «Высоком» — и там, где их средне (без повторов рядом с настоящими)
      const rowsK = nOSM < 15000 ? 1 : (this.ql >= 2 && nOSM < 150000 ? 0.6 : 0);
      let near8 = null;
      if (rowsK > 0 && nOSM >= 15000) { near8 = new Set(); for (let i = 0; i < nOSM; i++) near8.add(Math.floor(tr[i * 3] / 8) * 1000003 + Math.floor(tr[i * 3 + 1] / 8)); }
      const free = (x, z) => { if (!near8) return true; const gx = Math.floor(x / 8), gz = Math.floor(z / 8); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (near8.has((gx + a) * 1000003 + gz + b)) return false; return true; };
      if (X && X.roads && rowsK > 0) {
        const city = w.cityId, palms = city === 'dubai';
        for (let ri = 0; ri < X.roads.length; ri++) {
          const rd = X.roads[ri], c = rd.c, p = rd.p;
          if (!p || p.length < 4 || rd.b) continue;
          const ok = palms ? (c === 1 || c === 2) : (c === 2 || c === 3);
          if (!ok || hh3(ri, 5, 77) > (palms ? 0.8 : 0.3) * rowsK) continue;
          if (p[0] < core[0] || p[0] > core[2] || p[1] < core[1] || p[1] > core[3]) continue;
          const half = (rd.l ? rd.l * 1.7 : c === 1 ? 7 : c === 2 ? 5.5 : 4) + (palms && c === 1 ? 4 : 2.5);
          let carry = 0;
          for (let k = 0; k + 3 < p.length; k += 2) {
            const ax = p[k], az = p[k + 1], dx = p[k + 2] - ax, dz = p[k + 3] - az, L = Math.hypot(dx, dz);
            if (L < 1) continue;
            const ux = dx / L, uz = dz / L;
            for (let s = carry; s < L; s += 11) for (const sd of [-1, 1]) { const x = ax + ux * s - uz * half * sd, z = az + uz * s + ux * half * sd; if (free(x, z)) put(x, z, 0, -1, 1, NaN); }
            carry = (carry - L) % 11; if (carry < 0) carry += 11;
          }
        }
      }
    }

    makeMaterials() {
      const U = this.w.U, C = this.cfg;
      const mk = (vs, fs, extra, opts) => new THREE.ShaderMaterial(Object.assign({ uniforms: Object.assign({}, U, extra), vertexShader: vs, fragmentShader: fs }, opts || {}));
      this.mats = [];
      for (let lod = 0; lod < 2; lod++) {
        const rng = { value: lod === 0 ? new THREE.Vector2(0, C.RA) : new THREE.Vector2(C.RA, C.RB) };
        const solid = mk(TREE_VS, TREE_FS, { uRange: rng }), dbl = mk(TREE_VS, TREE_FS, { uRange: rng }, { side: THREE.DoubleSide });
        this.mats.push([solid, solid, dbl, solid, solid, solid]);
      }
      // листва ближних крон (только «Среднее» и «Высокое»)
      if (C.RA > 0) this.leafMat = mk(LEAF_VS, LEAF_FS, { uRange: { value: new THREE.Vector2(0, C.RA) }, uLeaf: { value: leafTexture() } }, { side: THREE.DoubleSide });
      this.shMat = mk(SHADOW_VS, SHADOW_FS, { uRange: { value: new THREE.Vector2(0, C.RB) } }, {
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending,
        blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendEquation: THREE.AddEquation,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      });
      this.ptU = { uRange: { value: new THREE.Vector2(C.RB, C.RC) }, uPx: { value: 800 } };
      this.ptMat = mk(TREEPT_VS, TREEPT_FS, this.ptU);
    }

    makeTier(lod, R, step) {
      const t = { lod, R, step, last: null, bufs: [], shadow: null };
      for (let g = 0; g < 6; g++) {
        const b = { n: 0, cap: 0, data: null, geo: null, mesh: null, base: this.geos[lod][g], stride: 8, mat: this.mats[lod][g] };
        if (lod === 0 && this.leafMat && this.geos[2][g]) b.cards = this.geos[2][g];
        this.grow(b, lod ? 4096 : 1024);
        t.bufs.push(b);
      }
      if (lod === 1) {
        const q = new THREE.BufferGeometry();
        q.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3));
        q.setIndex([0, 2, 1, 0, 3, 2]);
        t.shadow = { n: 0, cap: 0, data: null, geo: null, mesh: null, base: q, stride: 4, mat: this.shMat };
        this.grow(t.shadow, 4096);
        t.shadow.mesh.renderOrder = 2;
      }
      return t;
    }

    grow(b, cap) {
      const old = b.data;
      b.cap = cap; b.data = new Float32Array(cap * b.stride);
      if (old) b.data.set(old.subarray(0, b.n * b.stride));
      const ib = new THREE.InstancedInterleavedBuffer(b.data, b.stride, 1);
      ib.setUsage(THREE.DynamicDrawUsage);
      const geo = new THREE.InstancedBufferGeometry();
      geo.index = b.base.index;
      for (const k in b.base.attributes) geo.setAttribute(k, b.base.attributes[k]);
      if (b.stride === 8) { geo.setAttribute('iPos', new THREE.InterleavedBufferAttribute(ib, 4, 0)); geo.setAttribute('iCol', new THREE.InterleavedBufferAttribute(ib, 4, 4)); }
      else geo.setAttribute('iS', new THREE.InterleavedBufferAttribute(ib, 4, 0));
      geo.instanceCount = 0;
      if (b.mesh) { b.geo.dispose(); b.mesh.geometry = geo; }
      else { b.mesh = new THREE.Mesh(geo, b.mat); b.mesh.frustumCulled = false; b.mesh.visible = false; this.group.add(b.mesh); }
      b.geo = geo; b.ib = ib;
      if (b.cards) {
        // карточки листвы — те же копии (iPos, iCol), другая сетка-образец
        const cg = new THREE.InstancedBufferGeometry();
        cg.index = b.cards.index;
        for (const k in b.cards.attributes) cg.setAttribute(k, b.cards.attributes[k]);
        cg.setAttribute('iPos', geo.attributes.iPos); cg.setAttribute('iCol', geo.attributes.iCol);
        cg.instanceCount = 0;
        if (b.cmesh) { b.cgeo.dispose(); b.cmesh.geometry = cg; }
        else { b.cmesh = new THREE.Mesh(cg, this.leafMat); b.cmesh.frustumCulled = false; b.cmesh.visible = false; this.group.add(b.cmesh); }
        b.cgeo = cg;
      }
    }

    /* одна клетка: деревья из данных, посадки в парках и лесах, сады у домов */
    genCell(i, j) {
      const S = this.S, x0 = i * S, z0 = j * S, x1 = x0 + S, z1 = z0 + S;
      const w = this.w, C = this.cfg, dens = C.dens, mk = this._mk || (this._mk = [0, 0, 0]);
      let seed = (Math.imul(i + 7919, 73856093) ^ Math.imul(j + 104729, 19349663)) >>> 0;
      const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      const T = [], SPc = [];
      const pr = this.patchRects;
      const blocked = (x, z, road, green) => {
        if (w.maskInto(x, z, mk)) { if (mk[0] > 110) return true; if (road && mk[1] > 105) return true; if (green && mk[2] < 90) return true; }
        for (let k = 0; k < pr.length; k++) { const r = pr[k]; if (x > r[0] && x < r[2] && z > r[1] && z < r[3]) return true; }
        return w.obstacleAt(x, z) > 0;
      };
      const add = (x, z, h, sp, rot, hs) => {
        const hr = SP_H[sp];
        h = h > 2.5 ? Math.min(h, 40) : (hr[0] + (hr[1] - hr[0]) * rnd()) * (hs || 1);
        const pal = SP_COL[sp], c = pal[Math.floor(rnd() * pal.length)], v = sp === 8 ? 1 : 0.86 + rnd() * 0.28;
        const wr = SP_W[sp]; let ww = wr[0] + (wr[1] - wr[0]) * rnd();
        if (sp === 2) ww *= clamp(10 / h, 0.7, 1.3);
        T.push(x, z, h, rot === rot ? rot : rnd() * 6.2832, c[0] * v, c[1] * v, c[2] * v * (0.92 + rnd() * 0.16), ww);
        SPc.push(sp);
      };
      // одиночные деревья, аллеи и столбы
      const sl = this.single.get(cellKey(i, j));
      if (sl) for (let k = 0; k < sl.length; k += 6) {
        const x = sl[k], z = sl[k + 1], fl = sl[k + 4];
        let sp = sl[k + 3];
        if (fl !== 2 && dens < 1 && rnd() > dens + 0.2) continue;
        if (blocked(x, z, fl === 1, false)) continue;
        if (sp < 0) sp = this.pickSp('street', rnd());
        add(x, z, sl[k + 2], sp, sl[k + 5]);
      }
      // парки, леса, кладбища, газоны
      const list = this.wIndex.get(cellKey(i, j));
      if (list) for (const wi of list) {
        const wd = this.woods[wi], cf = WOOD[wd.k];
        if (!cf) continue;
        const s = cf.sp / Math.sqrt(dens);
        const xs = Math.max(x0, wd.x0), xe = Math.min(x1, wd.x1), zs = Math.max(z0, wd.z0), ze = Math.min(z1, wd.z1);
        if (xs >= xe || zs >= ze) continue;
        const kx = WOOD_X[wd.k];
        // что вычитается из этого участка: в парке — леса (там свои деревья), газоны (поляны), пляжи
        const exc = [];
        for (const oi of list) {
          if (oi === wi) continue;
          const o = this.woods[oi], ox = WOOD_X[o.k];
          if (o.x1 < xs || o.x0 > xe || o.z1 < zs || o.z0 > ze) continue;
          if (ox === 3 || (kx === 5 && (ox === 1 || ox === 2 || ox === 4)) || (kx === 4 && ox !== 4) || (kx === 2 && ox === 1)) exc.push(o);
        }
        const ctx = wd.k === 'forest' ? 'forest' : wd.k === 'cemetery' ? 'cemetery' : 'def';
        const hs = wd.k === 'garden' ? 0.7 : wd.k === 'forest' ? 1.15 : 1;
        for (let kz = Math.floor(zs / s); (kz + 0.5) * s < ze; kz++) {
          const zr = (kz + 0.5) * s; if (zr < zs) continue;
          const iv = rowSpans(wd.p, zr); if (!iv.length) continue;
          const ev = exc.length ? exc.map((o) => [o, rowSpans(o.p, zr)]) : null;
          const off = (kz & 1) * 0.5;
          for (let kq = Math.floor(xs / s - off - 0.5); (kq + 0.5 + off) * s < xe; kq++) {
            const xr = (kq + 0.5 + off) * s; if (xr < xs) continue;
            if (!inSpans(iv, xr)) continue;
            const hz = hh3(kq, kz, wd.id + 17);
            let keep = 1;
            if (ev) for (const [o, sp] of ev) if (inSpans(sp, xr)) { keep = o.k === 'grass' && kx === 5 ? 0.07 : 0; break; }
            if (!keep) continue;
            const px = xr + (hh3(kq, kz, 101) - 0.5) * 0.85 * s, pz = zr + (hh3(kq, kz, 202) - 0.5) * 0.85 * s;
            let p = keep;
            if (kx === 5) p *= sstep(0.22, 0.5, vn2(px / 110, pz / 110)) * 0.9 + 0.08;
            else if (kx === 1) p *= 0.8 + 0.2 * vn2(px / 60, pz / 60);
            else if (kx === 4) p *= 0.5;
            else p *= 0.8;
            if (hz > p) continue;
            if (blocked(px, pz, true, cf.green)) continue;
            add(px, pz, 0, this.pickSp(ctx, hh3(kq, kz, 303)), NaN, hs);
          }
        }
      }
      // без данных о парках: деревья по зелёной маске карты
      if (this.maskMode) {
        const s = 12 / Math.sqrt(dens);
        for (let kz = Math.floor(z0 / s); (kz + 0.5) * s < z1; kz++) {
          const zr = (kz + 0.5) * s; if (zr < z0) continue;
          const off = (kz & 1) * 0.5;
          for (let kq = Math.floor(x0 / s - off - 0.5); (kq + 0.5 + off) * s < x1; kq++) {
            const xr = (kq + 0.5 + off) * s; if (xr < x0) continue;
            const px = xr + (hh3(kq, kz, 101) - 0.5) * 0.85 * s, pz = zr + (hh3(kq, kz, 202) - 0.5) * 0.85 * s;
            if (!w.maskInto(px, pz, mk) || mk[2] < 170 || mk[0] > 100 || mk[1] > 95) continue;
            if (hh3(kq, kz, 17) > sstep(0.25, 0.52, vn2(px / 110, pz / 110)) * 0.85 + 0.05) continue;
            if (blocked(px, pz, false, false)) continue;
            add(px, pz, 0, this.pickSp('def', hh3(kq, kz, 303)), NaN, 1);
          }
        }
      }
      // сады у частных домов
      const gp = (GARDEN[w.cityId] || 0.5) * dens;
      for (let gx = Math.floor(x0 / 100); gx < Math.ceil(x1 / 100); gx++) for (let gz = Math.floor(z0 / 100); gz < Math.ceil(z1 / 100); gz++) {
        const l = w.grid.get(gx * 100003 + gz); if (!l) continue;
        for (const id of l) {
          const r = w.blds[id]; if (!r.house) continue;
          const hx = (r.x0 + r.x1) / 2, hz = (r.z0 + r.z1) / 2;
          if (Math.floor(hx / 100) !== gx || Math.floor(hz / 100) !== gz) continue;
          const hs = hh3(id, 7, 3); if (hs > gp) continue;
          const nt = 1 + (hs < gp * 0.55 ? 1 : 0) + (hs < gp * 0.2 ? 1 : 0);
          const rad = Math.sqrt(r.area) * 0.55 + 2.5;
          for (let t = 0; t < nt; t++) {
            const a = hh3(id, t, 11) * 6.2832, d = rad + hh3(id, t, 13) * 7, x = hx + Math.cos(a) * d, z = hz + Math.sin(a) * d;
            if (blocked(x, z, true, false)) continue;
            add(x, z, 0, this.pickSp('def', hh3(id, t, 19)), NaN, 0.65);
          }
        }
      }
      return { t: new Float32Array(T), sp: new Uint8Array(SPc), n: SPc.length, i, j, pts: null };
    }

    addCell(i, j) {
      const c = this.genCell(i, j);
      this.cells.set(cellKey(i, j), c);
      this.count += c.n;
      if (this.cfg.RC <= this.cfg.RB || !c.n) return;
      // дальние кроны — точки
      const all = this.cfg.RB === 0, P = [], A = [];
      for (let k = 0; k < c.n; k++) {
        if (c.sp[k] === 8 || (!all && (k & 1))) continue;
        const o = k * 8, d = SP_CROWN[c.sp[k]] * 2 * c.t[o + 2] * c.t[o + 7] * (all ? 1 : 1.35);
        P.push(c.t[o], c.t[o + 2], c.t[o + 1]); A.push(c.t[o + 4], c.t[o + 5], c.t[o + 6], Math.max(d, 2));
      }
      if (!P.length) return;
      // все дальние кроны — в одном общем буфере (один вызов отрисовки вместо сотни); дальность режет шейдер
      c.fp = new Float32Array(P); c.fa = new Float32Array(A);
      this.farDirty = true;
    }

    fillFar() {
      let n = 0;
      for (const c of this.cells.values()) if (c.fp) n += c.fp.length / 3;
      let F = this.far;
      if (!F || n > F.cap) {
        const cap = Math.max(4096, Math.ceil(n * 1.3));
        const geo = new THREE.BufferGeometry();
        const ap = new THREE.BufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
        const ac = new THREE.BufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute('position', ap); geo.setAttribute('aC', ac);
        if (F) { F.geo.dispose(); F.mesh.geometry = geo; }
        else { const mesh = new THREE.Points(geo, this.ptMat); mesh.frustumCulled = false; this.group.add(mesh); F = this.far = { mesh }; }
        Object.assign(F, { geo, ap, ac, cap });
      }
      let o = 0;
      for (const c of this.cells.values()) if (c.fp) { F.ap.array.set(c.fp, o * 3); F.ac.array.set(c.fa, o * 4); o += c.fp.length / 3; }
      F.geo.setDrawRange(0, o);
      F.ap.updateRange.offset = 0; F.ap.updateRange.count = o * 3; F.ap.needsUpdate = true;
      F.ac.updateRange.offset = 0; F.ac.updateRange.count = o * 4; F.ac.needsUpdate = true;
      F.mesh.visible = o > 0;
      this.farDirty = false; this.farT = 0;
    }

    dropCell(k, c) {
      if (c.fp) this.farDirty = true;
      this.count -= c.n;
      this.cells.delete(k);
    }

    fill(t, cx, cz) {
      const R = t.R + t.step, R2 = R * R, S = this.S;
      for (const b of t.bufs) b.n = 0;
      const sh = t.shadow; if (sh) sh.n = 0;
      for (let i = Math.floor((cx - R) / S); i <= Math.floor((cx + R) / S); i++) for (let j = Math.floor((cz - R) / S); j <= Math.floor((cz + R) / S); j++) {
        const c = this.cells.get(cellKey(i, j)); if (!c) continue;
        const tt = c.t, sp = c.sp;
        for (let k = 0; k < c.n; k++) {
          const o = k * 8, dx = tt[o] - cx, dz = tt[o + 1] - cz;
          if (dx * dx + dz * dz > R2) continue;
          const s = sp[k], b = t.bufs[SP_GEO[s]];
          if (b.n >= b.cap) this.grow(b, b.cap * 2);
          const d = b.data, q = b.n * 8;
          for (let m = 0; m < 8; m++) d[q + m] = tt[o + m];
          b.n++;
          if (sh && SP_CROWN[s] > 0) {
            if (sh.n >= sh.cap) this.grow(sh, sh.cap * 2);
            const e = sh.data, r = sh.n * 4;
            e[r] = tt[o]; e[r + 1] = tt[o + 1]; e[r + 2] = tt[o + 2]; e[r + 3] = SP_CROWN[s] * tt[o + 2] * tt[o + 7] * 1.05;
            sh.n++;
          }
        }
      }
      const upd = (b) => {
        b.geo.instanceCount = b.n; b.mesh.visible = b.n > 0;
        if (b.cmesh) { b.cgeo.instanceCount = b.n; b.cmesh.visible = b.n > 0; }
        if (b.n) { b.ib.updateRange.offset = 0; b.ib.updateRange.count = b.n * b.stride; b.ib.needsUpdate = true; }
      };
      t.bufs.forEach(upd); if (sh) upd(sh);
      t.last = [cx, cz];
    }

    update(cam, renderer) {
      const C = this.cfg, cx = cam.position.x, cz = cam.position.z, cy = Math.max(0, cam.position.y);
      const v2 = this._v2 || (this._v2 = new THREE.Vector2());
      this.ptU.uPx.value = renderer.getDrawingBufferSize(v2).y / (2 * Math.tan(cam.fov * DEG / 2));
      const Rh = C.RC > cy ? Math.sqrt(C.RC * C.RC - cy * cy) : 0;
      this.group.visible = Rh > 0;
      if (Rh <= 0) return;
      const S = this.S, need = [];
      for (let i = Math.floor((cx - Rh) / S); i <= Math.floor((cx + Rh) / S); i++) for (let j = Math.floor((cz - Rh) / S); j <= Math.floor((cz + Rh) / S); j++) {
        if (this.cells.has(cellKey(i, j))) continue;
        const dx = Math.max(0, Math.abs((i + 0.5) * S - cx) - S / 2), dz = Math.max(0, Math.abs((j + 0.5) * S - cz) - S / 2);
        const d = Math.hypot(dx, dz);
        if (d < Rh) need.push([d, i, j]);
      }
      let near = false;
      if (need.length) {
        need.sort((a, b) => a[0] - b[0]);
        // доля общего бюджета построек кадра (world.buildQueue): обычно до 4 мс, при подготовке города — больше
        const bq = this.w.buildQueue, t0 = performance.now(), budget = this.first ? (this.w.sliceMs <= 12 ? 12 : 150) : Math.min(bq.frameBudget > 10 ? bq.frameBudget : 4, Math.max(0.5, bq.left()));
        for (const [d, i, j] of need) {
          this.addCell(i, j);
          if (d < C.RB + 150) near = true;
          if (performance.now() - t0 > budget) break;
        }
      }
      this.first = false;
      if (((this._gc = (this._gc || 0) + 1) % 40) === 0) {
        for (const [k, c] of this.cells) if (Math.hypot((c.i + 0.5) * S - cx, (c.j + 0.5) * S - cz) > C.RC * 1.3 + S) this.dropCell(k, c);
      }
      for (const t of this.tiers) if (near || !t.last || Math.hypot(cx - t.last[0], cz - t.last[1]) > t.step) this.fill(t, cx, cz);
      // общий буфер дальних крон — не чаще раза в 20 кадров (сразу, если он ещё пуст)
      this.farT = (this.farT || 0) + 1;
      if (this.farDirty && (!this.far || !this.far.mesh.visible || this.farT >= 20)) this.fillFar();
    }

    dispose() {
      if (this.group.parent) this.group.parent.remove(this.group);
      this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
      if (this.geos) for (const l of this.geos) for (const g of l) if (g) g.dispose();
      for (const l of this.mats) for (const m of l) m.dispose();
      if (this.leafMat) this.leafMat.dispose();
      this.shMat.dispose(); this.ptMat.dispose();
      this.cells.clear();
    }
  }

  /* колёса обозрения, которых может не быть в данных: широта, долгота, диаметр (м), название */
  const KNOWN_WHEELS = {
    nyc: [[40.57415, -73.97875, 45, 'Колесо чудес']],
    sydney: [[-33.84775, 151.20985, 35, 'Луна-парк']],
  };

  const NO_BLD = [];
  /* Где у края карты не залито море (контур в широте и долготе; close — метров «закрытия» суши). */
  const SEA_FIX = {
    tokyo: { close: 460, poly: [[35.5722, 139.7545], [35.5722, 139.97], [35.50, 139.97], [35.50, 139.8075], [35.5196, 139.7985], [35.5274, 139.7858], [35.5447, 139.7545]] },
  };

  function pipF(x, z, r) {
    let inside = false;
    const n = r.length / 2;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = r[i * 2], zi = r[i * 2 + 1], xj = r[j * 2], zj = r[j * 2 + 1];
      if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi + 1e-12) + xi) inside = !inside;
    }
    return inside;
  }

  World.SH = { COMMON, LOGV, LOGF };   // общие куски шейдеров для js/airports.js
  /* Очередь построек по кусочкам — чтобы тяжёлые постройки во время полёта не давали рывков.
     world.buildQueue.push(fn, priority, x, z) — fn() выполнится в одном из ближайших кадров, в остатке бюджета кадра
       (по умолчанию 3 мс на кадр вместе с потоковыми системами мира). Порядок: больше priority — раньше; если заданы x, z —
       ещё и ближе к камере — раньше (priority − расстояние/1000). Возвращает задание: job.cancel() отменяет.
       За кадр выполняется хотя бы одно задание, поэтому одно задание должно укладываться в ~2–3 мс: большое дробите.
     world.buildQueue.left() — сколько мс бюджета осталось в этом кадре (для систем, которые стримят сами: деревья).
     world.buildQueue.flush(ms) — выполнить всё (или ms миллисекунд) сразу: при подготовке города за экраном загрузки.
     Задания одного города: при смене города очередь очищается (world.dispose). */
  class BuildQueue {
    constructor(budget) { this.budget = budget; this.q = []; this.t0 = 0; this.frameBudget = budget; this.boost = 0; this.done = 0; }
    push(fn, priority, x, z) {
      const j = { fn, p: priority || 0, x, z, dead: false, cancel() { this.dead = true; } };
      this.q.push(j); this.dirty = true; // новые задания встают по своему месту при следующем run
      return j;
    }
    get size() { return this.q.length; }
    begin(ms) { this.t0 = performance.now(); this.frameBudget = ms || this.boost || this.budget; this.boost = 0; }
    left() { return this.frameBudget - (performance.now() - this.t0); }
    order(cam) {
      const cx = cam ? cam.position.x : 0, cz = cam ? cam.position.z : 0;
      for (const j of this.q) j.k = j.p - (j.x !== undefined ? Math.hypot(j.x - cx, j.z - cz) / 1000 : 0);
      this.q.sort((a, b) => a.k - b.k);
    }
    run(cam) {
      if (!this.q.length) return;
      if (this.dirty || (this._n = (this._n || 0) + 1) % 15 === 1) { this.order(cam); this.dirty = false; }
      let first = true;
      while (this.q.length && (first || this.left() > 0)) {
        const j = this.q.pop();
        if (j.dead) continue;
        first = false;
        try { j.fn(); } catch (e) { console.warn('Отложенная постройка', e); }
        this.done++;
      }
    }
    flush(ms, cam) {
      const t = performance.now();
      this.order(cam);
      while (this.q.length && (!ms || performance.now() - t < ms)) {
        const j = this.q.pop();
        if (j.dead) continue;
        try { j.fn(); } catch (e) { console.warn('Отложенная постройка', e); }
        this.done++;
      }
    }
    clear() { for (const j of this.q) j.dead = true; this.q.length = 0; }
  }

  window.World = World;
  window.World.BuildQueue = BuildQueue;
})();
