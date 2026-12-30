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
  function b64(str, Type) {
    const bin = atob(str);
    const buf = new ArrayBuffer(bin.length);
    const u8 = new Uint8Array(buf);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Type(buf);
  }

  /* ---------- общие куски шейдеров ---------- */
  const COMMON = `
    uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uSkyCol; uniform vec3 uGroundCol;
    uniform vec3 uFogCol; uniform float uFogDens; uniform float uNight; uniform float uTime;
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
    uniform vec4 rWide, rCore, rP0, rP1, rP2; uniform float nP;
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
      // мелкая деталь вблизи
      float det = vnoise(p * 0.35) * 0.6 + vnoise(p * 1.7) * 0.4;
      col *= mix(1.0, 0.86 + det * 0.28, clamp(1.0 - dist / 2500.0, 0., 1.));
      col = pow(col, vec3(2.2));
      vec3 n = vec3(0., 1., 0.);
      float water = smoothstep(0.35, 0.65, m.r);
      vec3 lit = col * (uSkyCol * 0.55 + uSunCol * max(dot(n, uSunDir), 0.) * 0.95);
      if (water > 0.) {
        // Вода везде считается одной формулой — в городе, у края карты и за ним.
        // Рябь видна только вблизи: вдали поверхность ровная, без «зерна» и светлых пятен.
        float wd = clamp(1. - dist / 6000., 0., 1.);
        vec2 wp = p * 0.06 + vec2(uTime * 0.05, uTime * 0.03);
        vec3 wn = normalize(vec3(((vnoise(wp * 3.) - .5) * 0.12 + (vnoise(wp * 11. + 4.) - .5) * 0.06) * wd, 1., ((vnoise(wp * 3. + 7.) - .5) * 0.12 + (vnoise(wp * 13. + 2.) - .5) * 0.06) * wd));
        vec3 V = normalize(uCamPos - vW);
        float fres = 0.03 + 0.42 * pow(1. - max(dot(V, wn), 0.), 5.);
        vec3 R = reflect(-V, wn);
        float spec = pow(max(dot(R, uSunDir), 0.), 220.) * 6.0 * (1. - uNight) * (0.25 + 0.75 * wd);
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
      lit += vec3(1.0, 0.62, 0.30) * pow(lights, 1.6) * uNight * 0.55 * sparkle;
      lit = pow(lit, vec3(1./2.2));
      gl_FragColor = vec4(applyFog(lit, vW), 1.);
    }`;

  /* ---------- здания ---------- */
  const BLD_VS = LOGV + `
    attribute vec3 aCol; attribute vec3 aUV;
    varying vec3 vW; varying vec3 vN; varying vec3 vCol; varying vec3 vUV;
    void main(){ vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; vN = normal; vCol = aCol; vUV = aUV;
      gl_Position = projectionMatrix * viewMatrix * w;
      #include <logdepthbuf_vertex>
    }`;
  const BLD_FS = LOGF + COMMON + `
    varying vec3 vW; varying vec3 vN; varying vec3 vCol; varying vec3 vUV;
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
      if (style > 0.5 && style < 4.5 && abs(n.y) < 0.5) {
        float fh = style > 2.5 && style < 3.5 ? 3.9 : (style > 3.5 ? 3.4 : 3.3);
        float cw = style > 2.5 && style < 3.5 ? 1.6 : 3.1;
        vec2 cell = vec2(vUV.x / cw, vUV.y / fh);
        vec2 fc = fract(cell); vec2 id = floor(cell);
        vec2 fw = fwidth(cell);
        float aa = clamp(1.0 - max(fw.x, fw.y) * 1.6, 0., 1.);  // убираем муар вдали
        float win;
        if (style > 2.5 && style < 3.5) {
          // стеклянный фасад: тонкие импосты
          win = (1. - step(0.92, fc.x)) * (1. - step(0.88, fc.y));
          win = mix(0.86, win, aa);
        } else {
          float wx = style > 3.5 ? 0.42 : 0.55;
          win = step(0.5 - wx * 0.5, fc.x) * step(fc.x, 0.5 + wx * 0.5) * step(0.28, fc.y) * step(fc.y, 0.82);
          win = mix(0.28, win, aa);
        }
        if (vUV.y < 4.0 && style < 2.5) win *= 0.6;
        float fres = 0.06 + 0.94 * pow(1. - max(dot(V, n), 0.), 4.);
        vec3 R = reflect(-V, n);
        vec3 refl = mix(uGroundCol * 0.6, uSkyCol * 1.1, clamp(R.y * 1.5 + 0.5, 0., 1.));
        float spec = pow(max(dot(R, uSunDir), 0.), 90.) * 3.0 * (1. - uNight);
        vec3 glass = style > 2.5 && style < 3.5 ? pow(vec3(0.20, 0.27, 0.32), vec3(2.2)) + base * 0.15 : pow(vec3(0.12, 0.14, 0.16), vec3(2.2));
        vec3 wcol = mix(glass * (uSkyCol * 0.8 + uSunCol * 0.2), refl, fres * 0.85) + uSunCol * spec;
        col = mix(base * (uSkyCol * sky * 0.75 + uSunCol * sun * 0.95 + uGroundCol * 0.15), wcol, win);
        // окна ночью
        float r = hash12(id + seed * 137.);
        float on = step(0.52, r) * step(1.0, vUV.y / fh);
        vec3 lc = mix(vec3(1.0, 0.78, 0.45), vec3(0.85, 0.92, 1.0), step(0.85, hash12(id * 1.7 + 3.)));
        float lit = on * win * (0.6 + 0.6 * hash12(id + 9.));
        float avgLit = (style > 2.5 && style < 3.5 ? 0.86 : 0.28) * 0.48 * 0.9;
        lit = mix(avgLit, lit, aa);
        lc = mix(vec3(1.0, 0.8, 0.52), lc, aa);
        emis = lc * lit * uNight * mix(1.0, 0.7, clamp(dist / 9000., 0., 1.));
      } else {
        float roofN = vnoise(vW.xz * 0.5) * 0.12 + 0.94;
        col = base * roofN * (uSkyCol * sky * 0.75 + uSunCol * sun * 0.95 + uGroundCol * 0.12);
        if (n.y < 0.5) col = base * (uSkyCol * sky * 0.75 + uSunCol * sun * 0.95 + uGroundCol * 0.15);
        // Знаковые сооружения (js/landmarks.js): 5 — камень с ночной подсветкой, 6 — светится сам,
        // 7 — металл и позолота (блик и отражение неба), 8 — стекло без рисунка окон.
        if (style > 4.5) {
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
        }
      }
      // затенение у земли
      float ao = mix(0.55, 1.0, clamp(vUV.y / 9.0, 0., 1.));
      col *= ao;
      col += landingLight(vW, n) * base * 1.5;
      col += emis;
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

  /* ---------- небо ---------- */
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
    }

    async load(progress) {
      const p = progress || (() => {});
      p(0.02, 'Загружаем карту города…');
      if (!(window.CITY_DATA && window.CITY_DATA[this.cityId])) await loadScript(this.city.files[0]);
      p(0.12, 'Загружаем снимки земли…');
      if (!(window.CITY_TEX && window.CITY_TEX[this.cityId])) await loadScript(this.city.files[1]);
      this.data = window.CITY_DATA[this.cityId];
      this.tex = window.CITY_TEX[this.cityId];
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
      p(0.87, 'Размечаем полосы аэропортов…');
      this.buildAirports();
      p(0.92, 'Наводим мосты…');
      this.buildBridges();
      p(0.94, 'Ставим знаменитые здания…');
      try { this.landmarks = window.Landmarks ? Landmarks.build(this, this.cityId) : null; } catch (e) { console.warn('Landmarks.build', e); this.landmarks = null; }
      p(0.96, 'Зажигаем небо…');
      this.buildSky();
      this.setTime(12);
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
        let img = await loadImage(src);
        if (rect && SEA_FIX[this.cityId]) img = this.seaFix(img, rect, SEA_FIX[this.cityId]);
        const tx = new THREE.Texture(img);
        tx.flipY = false; // строки картинки идут с севера на юг — как ось Z мира
        tx.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
        tx.minFilter = THREE.LinearMipmapLinearFilter;
        tx.needsUpdate = true;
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
      this.groundMat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: GROUND_VS, fragmentShader: GROUND_FS });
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

    /* ---------- здания ---------- */
    async buildBuildings(progress) {
      const d = this.data;
      this.bldMat = new THREE.ShaderMaterial({ uniforms: this.U, vertexShader: BLD_VS, fragmentShader: BLD_FS, extensions: { derivatives: true } });
      this.grid = new Map();
      this.blds = [];
      const G = 100;
      const total = d.chunks.length;
      let t0 = performance.now();
      for (let ci = 0; ci < total; ci++) {
        const ch = d.chunks[ci];
        const mesh = this.buildChunk(ch, G);
        if (mesh) { this.scene.add(mesh); this.chunks.push({ mesh, cx: ch.cx, cz: ch.cz }); }
        if (performance.now() - t0 > 40) { progress(ci / total); await frame(); t0 = performance.now(); }
      }
      progress(1);
    }

    buildChunk(ch, G) {
      const meta = b64(ch.meta, Uint8Array);
      const rings = b64(ch.rings, Uint16Array);
      const pts = b64(ch.pts, Int16Array);
      const dv = new DataView(meta.buffer);
      const BIG = { pos: [], nor: [], col: [], uvw: [] }, SMALL = { pos: [], nor: [], col: [], uvw: [] };
      let pos, nor, col, uvw;
      let ri = 0, pi = 0;
      const cx = ch.cx, cz = ch.cz;
      const isMos = this.cityId === 'moscow';
      const skipB = this.lmPlan && this.lmPlan.skipBuilding;
      for (let b = 0; b < ch.n; b++) {
        const o = b * 14;
        const f0 = meta[o];
        const roof = f0 & 7, facade = (f0 >> 3) & 3;
        const roofH = meta[o + 1] / 2;
        const h = dv.getUint16(o + 2, true) / 10;
        const minh = dv.getUint16(o + 4, true) / 10;
        let wr = meta[o + 6] / 255, wg = meta[o + 7] / 255, wb = meta[o + 8] / 255;
        let rr = meta[o + 9], rg = meta[o + 10], rb = meta[o + 11];
        const nr = meta[o + 12];
        const ringsXZ = [];
        for (let k = 0; k < nr; k++) {
          const n = rings[ri++];
          const arr = new Float32Array(n * 2);
          for (let j = 0; j < n; j++) { arr[j * 2] = pts[pi++] / 4 + cx; arr[j * 2 + 1] = pts[pi++] / 4 + cz; }
          ringsXZ.push(arr);
        }
        if (skipB) { const r0 = ringsXZ[0], n0 = r0.length / 2; let mx = 0, mz = 0; for (let j = 0; j < n0; j++) { mx += r0[j * 2]; mz += r0[j * 2 + 1]; } if (skipB(mx / n0, mz / n0, h, minh)) continue; }
        // площадь основания — для деления на «крупные» и «мелкие» дома
        { const r0 = ringsXZ[0]; let A = 0; const n0 = r0.length / 2; for (let j = 0; j < n0; j++) { const j2 = (j + 1) % n0; A += r0[j * 2] * r0[j2 * 2 + 1] - r0[j2 * 2] * r0[j * 2 + 1]; }
          const T = (h >= 22 || Math.abs(A) / 2 >= 900) ? BIG : SMALL; pos = T.pos; nor = T.nor; col = T.col; uvw = T.uvw; }
        const seed = ((b * 2654435761) % 1000) / 1000;
        const vary = 0.88 + seed * 0.2;
        wr *= vary; wg *= vary; wb *= vary;
        const wallTop = Math.max(minh + 0.5, h - roofH);
        let roofCol;
        if (rr || rg || rb) roofCol = [rr / 255, rg / 255, rb / 255];
        else if (roof === 3) roofCol = [0.78, 0.62, 0.25];
        else if (roof === 2) roofCol = [0.45, 0.55, 0.5];
        else if (roof && isMos) roofCol = seed < 0.45 ? [0.3, 0.42, 0.33] : seed < 0.75 ? [0.45, 0.28, 0.22] : [0.5, 0.5, 0.5];
        else if (roof) roofCol = [0.34, 0.3, 0.28];
        else { const g = 0.30 + seed * 0.16; roofCol = [g, g * 0.98, g * 0.96]; }
        const style = (facade === 0 ? 0 : facade === 1 ? 2 : facade === 2 ? 3 : 4) + seed * 0.9;
        const wallStyle = facade === 0 ? 1 + seed * 0.9 : style;
        // стены
        for (let k = 0; k < ringsXZ.length; k++) {
          const r = ringsXZ[k];
          const n = r.length / 2;
          let A = 0;
          for (let j = 0; j < n; j++) { const j2 = (j + 1) % n; A += r[j * 2] * r[j2 * 2 + 1] - r[j2 * 2] * r[j * 2 + 1]; }
          let s = A > 0 ? 1 : -1;
          if (k > 0) s = -s;
          let per = 0;
          for (let j = 0; j < n; j++) {
            const j2 = (j + 1) % n;
            const x1 = r[j * 2], z1 = r[j * 2 + 1], x2 = r[j2 * 2], z2 = r[j2 * 2 + 1];
            const dx = x2 - x1, dz = z2 - z1;
            const L = Math.hypot(dx, dz);
            if (L < 0.05) continue;
            const nx = s * dz / L, nz = -s * dx / L;
            const u1 = per, u2 = per + L;
            per = u2;
            const A0 = [x1, minh, z1], B0 = [x2, minh, z2], C0 = [x2, wallTop, z2], D0 = [x1, wallTop, z1];
            const ua = [u1, minh], ub = [u2, minh], uc = [u2, wallTop], ud = [u1, wallTop];
            const tri = s > 0 ? [[A0, ua], [C0, uc], [B0, ub], [A0, ua], [D0, ud], [C0, uc]] : [[A0, ua], [B0, ub], [C0, uc], [A0, ua], [C0, uc], [D0, ud]];
            for (const [P, UV] of tri) { pos.push(P[0], P[1], P[2]); nor.push(nx, 0, nz); col.push(wr, wg, wb); uvw.push(UV[0], UV[1], wallStyle); }
          }
        }
        // крыша
        const outer = ringsXZ[0];
        const n = outer.length / 2;
        if (roof === 0 || roofH < 0.6) {
          const contour = [];
          for (let j = 0; j < n; j++) contour.push(new THREE.Vector2(outer[j * 2], outer[j * 2 + 1]));
          const holes = ringsXZ.slice(1).map((r) => { const a = []; for (let j = 0; j < r.length / 2; j++) a.push(new THREE.Vector2(r[j * 2], r[j * 2 + 1])); return a; });
          let faces;
          try { faces = THREE.ShapeUtils.triangulateShape(contour, holes); } catch (e) { faces = []; }
          const all = contour.concat(...holes);
          for (const fc of faces) {
            const a = all[fc[0]], bb = all[fc[1]], c = all[fc[2]];
            // нормаль треугольника (a,b,c) по y: (b−a).z·(c−a).x − (b−a).x·(c−a).z; нужна вверх
            const ny = (bb.y - a.y) * (c.x - a.x) - (bb.x - a.x) * (c.y - a.y);
            const seq = ny > 0 ? [a, bb, c] : [a, c, bb];
            for (const v of seq) { pos.push(v.x, wallTop, v.y); nor.push(0, 1, 0); col.push(roofCol[0], roofCol[1], roofCol[2]); uvw.push(0, h, 0.5); }
          }
        } else {
          let mx = 0, mz = 0;
          for (let j = 0; j < n; j++) { mx += outer[j * 2]; mz += outer[j * 2 + 1]; }
          mx /= n; mz /= n;
          let prof;
          if (roof === 2) prof = [[1, 0], [0.92, 0.38], [0.71, 0.71], [0.38, 0.92], [0, 1]];
          else if (roof === 3) prof = [[1, 0], [1.22, 0.18], [1.2, 0.36], [0.9, 0.56], [0.45, 0.76], [0.12, 0.9], [0, 1]];
          else if (roof === 4) prof = [[1, 0], [0.35, 1]];
          else prof = [[1, 0], [0, 1]];
          const lv = (s, t) => { const a = []; for (let j = 0; j < n; j++) a.push([mx + (outer[j * 2] - mx) * s, wallTop + roofH * t, mz + (outer[j * 2 + 1] - mz) * s]); return a; };
          let prev = lv(prof[0][0], prof[0][1]);
          let A = 0;
          for (let j = 0; j < n; j++) { const j2 = (j + 1) % n; A += outer[j * 2] * outer[j2 * 2 + 1] - outer[j2 * 2] * outer[j * 2 + 1]; }
          const sgn = A > 0 ? 1 : -1;
          for (let k = 1; k < prof.length; k++) {
            const cur = lv(prof[k][0], prof[k][1]);
            for (let j = 0; j < n; j++) {
              const j2 = (j + 1) % n;
              const a = prev[j], bq = prev[j2], c = cur[j2], dq = cur[j];
              const quads = sgn > 0 ? [a, c, bq, a, dq, c] : [a, bq, c, a, c, dq];
              const e1 = [quads[1][0] - quads[0][0], quads[1][1] - quads[0][1], quads[1][2] - quads[0][2]];
              const e2 = [quads[2][0] - quads[0][0], quads[2][1] - quads[0][1], quads[2][2] - quads[0][2]];
              let nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
              const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
              if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
              for (const v of quads) { pos.push(v[0], v[1], v[2]); nor.push(nx, ny, nz); col.push(roofCol[0], roofCol[1], roofCol[2]); uvw.push(0, h, 0.5); }
            }
            prev = cur;
          }
          if (roof === 4) {
            // верх «двускатной» — плоская площадка
            const top = prev;
            for (let j = 1; j < n - 1; j++) for (const v of (sgn > 0 ? [top[0], top[j + 1], top[j]] : [top[0], top[j], top[j + 1]])) { pos.push(v[0], v[1], v[2]); nor.push(0, 1, 0); col.push(roofCol[0], roofCol[1], roofCol[2]); uvw.push(0, h, 0.5); }
          }
        }
        // сетка столкновений
        const rec = { r: outer, top: h, minh, x0: 1e9, z0: 1e9, x1: -1e9, z1: -1e9 };
        for (let j = 0; j < n; j++) { const x = outer[j * 2], z = outer[j * 2 + 1]; if (x < rec.x0) rec.x0 = x; if (x > rec.x1) rec.x1 = x; if (z < rec.z0) rec.z0 = z; if (z > rec.z1) rec.z1 = z; }
        const id = this.blds.length;
        this.blds.push(rec);
        for (let gx = Math.floor(rec.x0 / G); gx <= Math.floor(rec.x1 / G); gx++) for (let gz = Math.floor(rec.z0 / G); gz <= Math.floor(rec.z1 / G); gz++) {
          const key = gx * 100003 + gz;
          let l = this.grid.get(key); if (!l) this.grid.set(key, (l = [])); l.push(id);
        }
      }
      const mk = (T) => {
        if (!T.pos.length) return null;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(T.pos, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(T.nor, 3));
        geo.setAttribute('aCol', new THREE.Float32BufferAttribute(T.col, 3));
        geo.setAttribute('aUV', new THREE.Float32BufferAttribute(T.uvw, 3));
        geo.computeBoundingSphere();
        return new THREE.Mesh(geo, this.bldMat);
      };
      const big = mk(BIG), small = mk(SMALL);
      if (!big && !small) return null;
      const grp = new THREE.Group();
      if (big) grp.add(big);
      if (small) grp.add(small);
      grp.userData = { big, small };
      return grp;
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
          this.buildRunwayMesh(rw, e1, e2);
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
      // рулёжные огни: синие по краям не рисуем (нет данных), только ВПП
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

    /* ---------- мосты ---------- */
    buildBridges() {
      const pos = [], nor = [], col = [], uvw = [];
      const quad = (a, b, c, d, n, cl) => {
        for (const v of [a, b, c, a, c, d]) { pos.push(v[0], v[1], v[2]); nor.push(n[0], n[1], n[2]); col.push(cl[0], cl[1], cl[2]); uvw.push(0, v[1], 0.5); }
      };
      for (const br of this.data.bridges) {
        const p = br.p;
        if (p.length < 2) continue;
        if (this.lmPlan && this.lmPlan.skipBridge && this.lmPlan.skipBridge(br)) continue;
        let L = 0; const acc = [0];
        for (let i = 1; i < p.length; i++) { L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); acc.push(L); }
        let wet = 0;
        for (let i = 0; i < p.length; i++) if (this.isWater(p[i][0], p[i][1])) wet++;
        const overWater = wet > 0;
        const H = overWater ? clamp(L * 0.035, 10, 42) : 6 + 1.5 * (br.l - 1);
        const ramp = Math.min(L / 3, overWater ? 260 : 60);
        const hy = (s) => { const t = clamp(Math.min(s, L - s) / ramp, 0, 1); return 0.3 + (H - 0.3) * (t * t * (3 - 2 * t)); };
        const w = br.w / 2;
        const deck = br.rail ? [0.36, 0.33, 0.3] : [0.33, 0.33, 0.34];
        const side = [0.58, 0.56, 0.52];
        for (let i = 0; i < p.length - 1; i++) {
          const [x1, z1] = p[i], [x2, z2] = p[i + 1];
          const dx = x2 - x1, dz = z2 - z1, l = Math.hypot(dx, dz) || 1;
          const nx = -dz / l * w, nz = dx / l * w;
          const y1 = hy(acc[i]), y2 = hy(acc[i + 1]);
          const th = 1.6;
          const A = [x1 - nx, y1, z1 - nz], B = [x1 + nx, y1, z1 + nz], C = [x2 + nx, y2, z2 + nz], D = [x2 - nx, y2, z2 - nz];
          quad(A, D, C, B, [0, 1, 0], deck);
          const Ab = [A[0], y1 - th, A[2]], Bb = [B[0], y1 - th, B[2]], Cb = [C[0], y2 - th, C[2]], Db = [D[0], y2 - th, D[2]];
          quad(Ab, A, B, Bb, [0, 0, 0].map((_, k) => [ -dx / l, 0, -dz / l][k]), side);
          quad(B, C, Cb, Bb, [nx / w, 0, nz / w], side);
          quad(D, A, Ab, Db, [-nx / w, 0, -nz / w], side);
          quad(Ab, Bb, Cb, Db, [0, -1, 0], side);
          // перила
          const rh = 1.1;
          quad([B[0], y1, B[2]], [C[0], y2, C[2]], [C[0], y2 + rh, C[2]], [B[0], y1 + rh, B[2]], [nx / w, 0, nz / w], side);
          quad([D[0], y2, D[2]], [A[0], y1, A[2]], [A[0], y1 + rh, A[2]], [D[0], y2 + rh, D[2]], [-nx / w, 0, -nz / w], side);
          // опоры
          if (y1 > 4 && i % 2 === 0) {
            const s = 1.4;
            const px = x1, pz = z1;
            const cs = [[px - s, pz - s], [px + s, pz - s], [px + s, pz + s], [px - s, pz + s]];
            for (let k = 0; k < 4; k++) {
              const a = cs[k], b = cs[(k + 1) % 4];
              const ex = b[0] - a[0], ez = b[1] - a[1], el = Math.hypot(ex, ez);
              quad([a[0], 0, a[1]], [a[0], y1 - th, a[1]], [b[0], y1 - th, b[1]], [b[0], 0, b[1]], [ez / el, 0, -ex / el], side);
            }
          }
        }
      }
      if (!pos.length) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      geo.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3));
      geo.setAttribute('aUV', new THREE.Float32BufferAttribute(uvw, 3));
      const mat = this.bldMat.clone();
      mat.uniforms = this.U;
      mat.side = THREE.DoubleSide;
      const mesh = new THREE.Mesh(geo, mat);
      this.scene.add(mesh);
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
      this.time += dt;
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
      const smallD = (this.settings.quality === 'low' ? 2200 : this.settings.quality === 'medium' ? 3200 : 4500) + cy * 1.5;
      for (const c of this.chunks) {
        const d = Math.hypot(c.cx - cx, c.cz - cz);
        c.mesh.visible = d < dd + 1100 * (1 + cy / 2000);
        if (c.mesh.userData.small) c.mesh.userData.small.visible = d < smallD + 1100;
      }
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

    dispose() {
      if (this.landmarks) { try { this.landmarks.dispose(); } catch (e) {} this.landmarks = null; }
      this.scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { for (const k in m.uniforms || {}) { const v = m.uniforms[k].value; if (v && v.isTexture) v.dispose(); } m.dispose(); }); } });
      while (this.scene.children.length) this.scene.remove(this.scene.children[0]);
    }
  }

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

  window.World = World;
})();
