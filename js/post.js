/* Над городом — кинематографичная картинка: HDR-кадр, тонмаппинг ACES, адаптация глаза, многоуровневое свечение (bloom),
   лучи и блики солнца, цветокоррекция по времени суток, отражения неба на самолёте (PMREM) и мягкая тень самолёта;
   на «Высоком» ещё тени домов от солнца и затенение в уголках (по глубине кадра) и воздушная дымка, тёплая в сторону солнца.

   Как подключено
   - game.js создаёт Post.create(renderer, game) сразу после рендерера. Post подменяет renderer.render: когда рисуется
     сцена мира (game.scene + game.cam) прямо на экран, кадр идёт через конвейер; всё остальное (PMREM, чужие сцены,
     рендер в текстуру) — как обычно. Поэтому фоторежим (extras.js), предварительный кадр нового города и обычный кадр
     получают одну и ту же обработанную картинку без правок в других файлах.
   - Режим: settings.quality = 'low' или settings.cinematic === false — постобработка выключена, всё как раньше
     (settings.cinematic пока нет в меню: по умолчанию не задан = включено; false — выключить, не трогая качество);
     'medium' — облегчённо (bloom с 1/4 разрешения, MSAA 2×, без лучей, бликов линзы, аберрации, теней домов и дымки);
     'high' — всё: bloom с 1/2, лучи, блики линзы, тени домов, уголки, дымка, MSAA 4× (на плотном экране 2×).
   - Мир (world.js) пишет в кадр значения с гаммой 2.2 (небо — прямо в «экранных» цветах), поэтому кадр хранится в той же
     гамме: встроенные материалы three.js (самолёт) тоже кодируют вывод в sRGB (флаг isXRRenderTarget у цели), а конвейер
     раскодирует кадр в линейный свет, считает свечение и экспозицию и тонмаппит. Значения ярче 1 (солнце, блики) сохраняются.
   - Нужен WebGL2. Цель кадра — R11F_G11F_B10F (или RGBA16F) с MSAA, если видеокарта умеет рисовать в float; иначе
     UnsignedByte + FXAA (без адаптации глаза). Глубина — текстурой 24 бита; если цель не собирается, упрощаемся сами.
   - Окружение для отражений одно на всю сцену: scene.environment (отсюда); models.js своё простое небо включает, только
     когда scene.environment пуст (то есть на «Низком»). */
'use strict';

(function () {
  if (typeof THREE === 'undefined') return;

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const lerp = (a, b, t) => a + (b - a) * t;

  /* ---------- шейдеры ---------- */
  const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;
  /* кадр мира хранится с гаммой 2.2; выше 1 — продолжаем линейно (иначе солнце 18 → 577) */
  const DEC = `
    vec3 dec(vec3 c){ c = max(c, vec3(0.)); vec3 lo = pow(min(c, vec3(1.)), vec3(2.2)); vec3 hi = 1. + (c - 1.) * 2.2; return mix(lo, hi, step(vec3(1.), c)); }
    float luma(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
    uniform sampler2D tAdapt; uniform float uExpBase; uniform float uLref; uniform float uAutoK;
    float exposure(){ float La = max(texture2D(tAdapt, vec2(0.5)).r, 1e-4); return uExpBase * clamp(pow(uLref / La, uAutoK), 0.75, 1.3); }
  `;

  /* масштаб отрисовки: сцена рисуется в левый нижний угол кадра размером uSS.xy (доля), SC() переводит экранные uv
     в uv кадра сцены и не даёт брать пиксели за краем нарисованного (uSS.zw — последний целый texel) */
  const SS = `
    uniform vec4 uSS;
    vec2 SC(vec2 uv){ return clamp(uv * uSS.xy, vec2(0.), uSS.zw); }
  `;

  /* яркие части + первое уменьшение (13 выборок, «среднее Кариса» против мерцающих искр) */
  const PREFILTER_FS = DEC + SS + `
    uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThr; uniform float uKnee; uniform float uClampMax;
    varying vec2 vUv;
    vec3 tap(vec2 o, float e){
      vec3 c = dec(texture2D(tSrc, SC(vUv + o * uTexel)).rgb) * e;
      float br = max(c.r, max(c.g, c.b));
      float soft = clamp(br - uThr + uKnee, 0., 2. * uKnee); soft = soft * soft / (4. * uKnee + 1e-5);
      float k = max(soft, br - uThr) / max(br, 1e-5);
      c *= max(k, 0.);
      return min(c, vec3(uClampMax));
    }
    float kw(vec3 c){ return 1. / (1. + luma(c)); }
    void main(){
      float e = exposure();
      vec3 a = tap(vec2(-2., -2.), e), b = tap(vec2(0., -2.), e), c = tap(vec2(2., -2.), e);
      vec3 d = tap(vec2(-2., 0.), e), f = tap(vec2(0., 0.), e), g = tap(vec2(2., 0.), e);
      vec3 h = tap(vec2(-2., 2.), e), i = tap(vec2(0., 2.), e), j = tap(vec2(2., 2.), e);
      vec3 k = tap(vec2(-1., -1.), e), l = tap(vec2(1., -1.), e), m = tap(vec2(-1., 1.), e), n = tap(vec2(1., 1.), e);
      vec3 g0 = (k + l + m + n) * 0.25, g1 = (a + b + d + f) * 0.25, g2 = (b + c + f + g) * 0.25, g3 = (d + f + h + i) * 0.25, g4 = (f + g + i + j) * 0.25;
      float w0 = kw(g0) * 0.5, w1 = kw(g1) * 0.125, w2 = kw(g2) * 0.125, w3 = kw(g3) * 0.125, w4 = kw(g4) * 0.125;
      vec3 o = (g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4) / (w0 + w1 + w2 + w3 + w4);
      gl_FragColor = vec4(o, 1.);
    }`;

  const DOWN_FS = `
    uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
    vec3 s(float x, float y){ return texture2D(tSrc, vUv + vec2(x, y) * uTexel).rgb; }
    void main(){
      vec3 o = s(0., 0.) * 0.125
        + (s(-2., -2.) + s(2., -2.) + s(-2., 2.) + s(2., 2.)) * 0.03125
        + (s(0., -2.) + s(-2., 0.) + s(2., 0.) + s(0., 2.)) * 0.0625
        + (s(-1., -1.) + s(1., -1.) + s(-1., 1.) + s(1., 1.)) * 0.125;
      gl_FragColor = vec4(o, 1.);
    }`;

  /* увеличение «палаткой» 3×3 и сложение с уровнем крупнее */
  const UP_FS = `
    uniform sampler2D tLow; uniform sampler2D tCur; uniform vec2 uTexel; uniform float uScatter; varying vec2 vUv;
    vec3 s(float x, float y){ return texture2D(tLow, vUv + vec2(x, y) * uTexel).rgb; }
    void main(){
      vec3 u = (s(-1., -1.) + s(1., -1.) + s(-1., 1.) + s(1., 1.)) + (s(0., -1.) + s(-1., 0.) + s(1., 0.) + s(0., 1.)) * 2. + s(0., 0.) * 4.;
      gl_FragColor = vec4(texture2D(tCur, vUv).rgb + u * (uScatter / 16.), 1.);
    }`;

  /* лучи солнца: радиальное размытие ярких частей к солнцу (только при взгляде в его сторону) */
  const RAYS_FS = `
    #define N 48
    uniform sampler2D tSrc; uniform vec2 uSun; uniform float uAspect; uniform float uDensity; uniform float uDecay; varying vec2 vUv;
    void main(){
      vec2 d = (vUv - uSun) * (uDensity / float(N));
      vec2 uv = vUv;
      float ill = 1.; vec3 acc = vec3(0.);
      for (int i = 0; i < N; i++) {
        uv -= d;
        vec2 q = (uv - uSun) * vec2(uAspect, 1.);
        acc += texture2D(tSrc, uv).rgb * ill * exp(-dot(q, q) * 14.);
        ill *= uDecay;
      }
      gl_FragColor = vec4(acc / float(N), 1.);
    }`;

  /* яркость кадра для адаптации глаза: 32×18 клеток, в каждой 4×4 выборки, логарифм яркости */
  const LUM_FS = DEC + SS + `
    uniform sampler2D tSrc; uniform vec2 uCell; varying vec2 vUv;
    void main(){
      float s = 0.;
      for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
        vec2 o = (vec2(float(x), float(y)) + 0.5) / 4. - 0.5;
        s += log2(clamp(luma(dec(texture2D(tSrc, SC(vUv + o * uCell)).rgb)), 1. / 4096., 64.));
      }
      gl_FragColor = vec4(s / 16., 0., 0., 1.);
    }`;

  /* 1×1: адаптированная яркость (r), видимость солнца (g); плавно от прошлого кадра */
  const ADAPT_FS = SS + `
    uniform sampler2D tLum; uniform sampler2D tPrev; uniform sampler2D tSrc;
    uniform float uRate; uniform float uSunRate; uniform float uFirst; uniform vec2 uSun; uniform float uAspect; uniform float uSunRef; uniform float uSunR;
    void main(){
      float s = 0., ws = 0.;
      for (int y = 0; y < 18; y++) for (int x = 0; x < 32; x++) {
        vec2 uv = (vec2(float(x), float(y)) + 0.5) / vec2(32., 18.);
        vec2 q = (uv - vec2(0.5, 0.45)) * vec2(1.6, 1.);
        float w = 1. + 2. * exp(-dot(q, q) * 6.);
        s += texture2D(tLum, uv).r * w; ws += w;
      }
      float L = exp2(s / ws);
      float v = 0.;
      for (int i = 0; i < 12; i++) {
        float a = float(i) * 2.39996, r = uSunR * sqrt((float(i) + 0.5) / 12.);
        vec2 uv = uSun + vec2(cos(a) / uAspect, sin(a)) * r;
        vec3 c = texture2D(tSrc, SC(clamp(uv, vec2(0.001), vec2(0.999)))).rgb;
        v += step(uSunRef, max(c.r, max(c.g, c.b)));
      }
      v /= 12.;
      vec4 p = texture2D(tPrev, vec2(0.5));
      float La = uFirst > 0.5 ? L : exp2(mix(log2(max(p.r, 1e-4)), log2(L), uRate));
      float sv = uFirst > 0.5 ? v : mix(p.g, v, uSunRate);
      gl_FragColor = vec4(La, sv, L, 1.);
    }`;

  /* глубина → w, расстояние вдоль взгляда. Обратная глубина (uRZ = n, f): d = n (f − w) / ((f − n) w);
     прежняя логарифмическая (uRZ.x = 0): d = log2(1 + w) / log2(far + 1) */
  const DEPTH = SS + `
    uniform sampler2D tDepth; uniform float uLogFar; uniform float uFar; uniform vec2 uPinv; uniform vec2 uRZ;
    float W(vec2 uv){ float d = texture2D(tDepth, SC(uv)).r; return uRZ.x > 0. ? uRZ.x * uRZ.y / (d * (uRZ.y - uRZ.x) + uRZ.x) : exp2(d * uLogFar) - 1.; }
    vec3 VP(vec2 uv, float w){ return vec3((uv * 2. - 1.) * uPinv * w, -w); }
  `;

  /* затенение в уголках (SSAO) и тени от солнца по глубине кадра (лучом к солнцу по экрану) — с половинного разрешения.
     Мир рисуется своими шейдерами без карт теней, поэтому тени домов на улицах и друг на друге считаем здесь.
     Выход: r — открытость (1 — не затенено), g — солнце видно (1 — светло), b — расстояние (для аккуратного размытия) */
  const SSAO_FS = DEPTH + `
    uniform vec2 uProj; uniform vec2 uSrcTexel; uniform float uAspect; uniform vec3 uSunV; uniform float uShOn; uniform float uShLen;
    varying vec2 vUv;
    const float B[16] = float[16](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
    vec2 proj(vec3 p){ return p.xy * uProj / (-p.z) * 0.5 + 0.5; }
    void main(){
      float w = W(vUv);
      if (w > uFar * 0.5) { gl_FragColor = vec4(1., 1., w, 1.); return; }
      vec3 P = VP(vUv, w);
      vec2 dx = vec2(uSrcTexel.x, 0.), dy = vec2(0., uSrcTexel.y);
      float wr = W(vUv + dx), wl = W(vUv - dx), wu = W(vUv + dy), wd = W(vUv - dy);
      vec3 ex = abs(wr - w) < abs(wl - w) ? VP(vUv + dx, wr) - P : P - VP(vUv - dx, wl);
      vec3 ey = abs(wu - w) < abs(wd - w) ? VP(vUv + dy, wu) - P : P - VP(vUv - dy, wd);
      vec3 N = normalize(cross(ex, ey));
      if (dot(N, P) > 0.) N = -N;
      ivec2 q = ivec2(mod(gl_FragCoord.xy, 4.));
      float nz = (B[q.x + q.y * 4] + 0.5) / 16.;
      float nearF = smoothstep(4., 14., w);
      // затенение в уголках: средний «косинус» к соседним точкам в полусфере (радиус в метрах, растёт с расстоянием)
      float R = clamp(w * 0.025, 1.2, 28.), rUv = min(R * uProj.y / w * 0.5, 0.1);
      float occ = 0.;
      for (int i = 0; i < 10; i++) {
        float t = (float(i) + nz) / 10.;
        float a = (float(i) * 2.39996 + nz * 6.2832);
        vec2 uv = vUv + vec2(cos(a) / uAspect, sin(a)) * rUv * (0.15 + 0.85 * t);
        vec3 v = VP(uv, W(uv)) - P;
        float vv = dot(v, v), fall = max(0., 1. - vv / (R * R));
        occ += fall * max(0., dot(v, N) * inversesqrt(vv + 1e-4) - 0.15);
      }
      float ao = clamp(1. - occ / 10. * 3.2, 0., 1.);
      ao = mix(1., ao, nearF * (1. - smoothstep(2500., 6000., w)));
      // тень: шагаем от точки к солнцу, смотрим, не закрыта ли точка луча чем-то ближе к камере
      float vis = 1.;
      float ndl = dot(N, uSunV);
      if (uShOn > 0. && ndl > 0.0) {
        vec3 O = P + N * (0.25 + w * 0.0025);
        float tMin = max(1.2, w * 0.006), tMax = max(uShLen, tMin * 4.);
        float sh = 0.;
        for (int i = 0; i < 20; i++) {
          float t = tMin * pow(tMax / tMin, (float(i) + nz) / 20.);
          vec3 Q = O + uSunV * t;
          if (Q.z > -1.) break;
          vec2 uv = proj(Q);
          if (uv.x < 0. || uv.x > 1. || uv.y < 0. || uv.y > 1.) break;
          float dz = -Q.z - W(uv);
          float thick = clamp(10. + t * 0.3, 10., 140.);
          if (dz > 0.4 + t * 0.01 && dz < thick) { sh = 1.; break; }
        }
        vis = 1. - sh * smoothstep(0.0, 0.2, ndl) * smoothstep(25., 90., w) * (1. - smoothstep(4500., 9000., w));
      }
      gl_FragColor = vec4(ao, vis, w, 1.);
    }`;

  /* размытие 4×4 с учётом глубины: убирает узор шума 4×4 и смягчает края теней (полутень) */
  const AOBLUR_FS = `
    uniform sampler2D tAO; uniform vec2 uTexel; varying vec2 vUv;
    void main(){
      float w0 = texture2D(tAO, vUv).b;
      vec2 acc = vec2(0.); float ws = 0.;
      for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) {
        vec4 s = texture2D(tAO, vUv + vec2(float(x), float(y)) * uTexel);
        float k = max(0., 1. - abs(s.b - w0) / (w0 * 0.04 + 0.3));
        acc += s.rg * k; ws += k;
      }
      gl_FragColor = vec4(ws > 1e-3 ? acc / ws : vec2(1.), w0, 1.);
    }`;

  /* итог: экспозиция, свечение, лучи, блики линзы, ACES, цветокоррекция, виньетка, зерно */
  const COMPOSITE_FS = DEC + DEPTH + `
    uniform sampler2D tSrc; uniform sampler2D tBloom; uniform sampler2D tRays;
    uniform float uDepthFx; uniform sampler2D tAO; uniform vec2 uAORes; uniform float uAO; uniform vec3 uShadowMul;
    uniform mat3 uViewRot; uniform vec3 uCamPos; uniform vec3 uSunW; uniform float uHazeB; uniform float uHazeH; uniform vec3 uHazeCol; uniform vec3 uHazeSun; uniform float uFogDens;
    uniform float uBloom; uniform float uRays; uniform float uCA; uniform float uGrain; uniform float uVig; uniform float uTime;
    uniform vec3 uWB; uniform vec3 uShadowTint; uniform vec3 uHighTint; uniform float uContrast; uniform float uSat; uniform float uLift;
    uniform vec2 uSun; uniform float uAspect; uniform float uFlare; uniform vec3 uSunCol; uniform vec2 uRes;
    uniform float uSharp; uniform vec2 uSrcTx;
    varying vec2 vUv;
    vec3 RRTAndODTFit(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
    vec3 aces(vec3 c){
      const mat3 I = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
      const mat3 O = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
      c = I * (c / 0.6); c = RRTAndODTFit(c); return clamp(O * c, 0., 1.);
    }
    /* ACES с белой точкой 4 (белое не сереет) и наполовину по яркости — небо и закат не теряют насыщенность;
       «носок» ACES обнуляет совсем тёмное (ночное небо) — снизу ограничиваем линейной частью */
    vec3 tonemap(vec3 c){
      vec3 a = aces(c) / 0.952;
      float L = luma(c), Lt = RRTAndODTFit(vec3(L / 0.6)).x / 0.952;
      vec3 b = c * (Lt / max(L, 1e-5));
      return clamp(max(mix(a, b, 0.5), c * 0.72), 0., 1.);
    }
    float h(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
    float disc(vec2 p, vec2 c, float r, float soft){ return smoothstep(r, r * (1. - soft), length(p - c)); }
    vec3 flare(vec2 uv){
      float vis = texture2D(tAdapt, vec2(0.5)).g * uFlare;
      if (vis < 0.002) return vec3(0.);
      vec2 p = (uv - 0.5) * vec2(uAspect, 1.), s = (uSun - 0.5) * vec2(uAspect, 1.);
      vec3 sc = uSunCol / max(max(uSunCol.r, max(uSunCol.g, uSunCol.b)), 1e-3);
      vec2 q = p - s; float d = length(q);
      vec3 c = sc * (exp(-d * 7.) * 0.10 + exp(-d * 22.) * 0.35);
      float a = atan(q.y, q.x);
      c += sc * pow(abs(cos(a * 3. + 0.4)), 90.) * exp(-d * 9.) * 0.045;
      c += sc * exp(-abs(q.y) * 160.) * exp(-abs(q.x) * 2.2) * 0.12;
      vec2 ax = -s;
      c += vec3(0.30, 0.55, 1.00) * disc(p, s + ax * 0.55, 0.035, 0.6) * 0.07;
      c += vec3(1.00, 0.60, 0.25) * disc(p, s + ax * 1.25, 0.06, 0.5) * 0.06;
      c += vec3(0.45, 1.00, 0.55) * disc(p, s + ax * 1.55, 0.022, 0.7) * 0.08;
      c += vec3(0.75, 0.45, 1.00) * disc(p, s + ax * 1.95, 0.10, 0.35) * 0.035;
      c += vec3(1.00, 0.85, 0.55) * disc(p, s + ax * 2.40, 0.045, 0.6) * 0.06;
      float rr = length(p - s - ax * 0.85); c += vec3(0.55, 0.75, 1.0) * smoothstep(0.012, 0.0, abs(rr - 0.20)) * 0.035;
      return c * vis;
    }
    /* затенение с половинного разрешения: 4 соседних texel, вес — по близости их глубины к глубине пикселя */
    vec2 aoUp(vec2 uv, float w){
      vec2 tc = uv * uAORes - 0.5, f = fract(tc), b = (floor(tc) + 0.5) / uAORes, o = 1. / uAORes;
      vec4 s0 = texture2D(tAO, b), s1 = texture2D(tAO, b + vec2(o.x, 0.)), s2 = texture2D(tAO, b + vec2(0., o.y)), s3 = texture2D(tAO, b + o);
      vec4 bw = vec4((1. - f.x) * (1. - f.y), f.x * (1. - f.y), (1. - f.x) * f.y, f.x * f.y);
      vec4 dw = 1. / (vec4(abs(s0.b - w), abs(s1.b - w), abs(s2.b - w), abs(s3.b - w)) / w + 0.004);
      vec4 k = bw * dw; float ks = dot(k, vec4(1.));
      return (s0.rg * k.x + s1.rg * k.y + s2.rg * k.z + s3.rg * k.w) / ks;
    }
    /* тени, уголки и воздушная дымка (гуще у земли и вдали, тёплая в сторону солнца) — в линейном свете до экспозиции */
    vec3 depthFx(vec3 col, vec2 uv){
      float w = W(uv);
      if (w > uFar * 0.5) return col;
      vec2 a = aoUp(uv, w);
      col *= mix(1., a.r, uAO);
      col *= mix(uShadowMul, vec3(1.), a.g);
      vec3 rv = vec3((uv * 2. - 1.) * uPinv, -1.);
      float dist = w * length(rv);
      vec3 V = normalize(uViewRot * rv);
      float k = V.y * dist / uHazeH;
      float od = uHazeB * dist * exp(-max(uCamPos.y, 0.) / uHazeH) * (abs(k) > 1e-3 ? (1. - exp(-k)) / k : 1. - 0.5 * k);
      float T = exp(-od);
      float mu = max(dot(V, uSunW), 0.);
      // свет солнца в дымке; вдали, где мир уже залил всё своим туманом (цвет горизонта), не добавляем — иначе шов с небом
      float fw = 1. - exp(-pow(dist * uFogDens, 1.35));
      vec3 hz = uHazeCol + uHazeSun * (0.12 + 1.6 * pow(mu, 10.) + 0.5 * pow(mu, 3.)) * (1. - fw);
      return col * T + hz * (1. - T);
    }
    void main(){
      vec2 dc = vUv - 0.5;
      vec3 col;
      if (uCA > 0.) {
        vec2 o = dc * dot(dc, dc) * uCA;
        col = vec3(dec(texture2D(tSrc, SC(vUv - o)).rgb).r, dec(texture2D(tSrc, SC(vUv)).rgb).g, dec(texture2D(tSrc, SC(vUv + o)).rgb).b);
      } else col = dec(texture2D(tSrc, SC(vUv)).rgb);
      // кадр сцены нарисован мельче экрана — возвращаем чёткость краям (лёгкое «нерезкое маскирование» по 4 соседям)
      if (uSharp > 0.) {
        vec3 nb = dec(texture2D(tSrc, SC(vUv + vec2(uSrcTx.x, 0.))).rgb) + dec(texture2D(tSrc, SC(vUv - vec2(uSrcTx.x, 0.))).rgb)
          + dec(texture2D(tSrc, SC(vUv + vec2(0., uSrcTx.y))).rgb) + dec(texture2D(tSrc, SC(vUv - vec2(0., uSrcTx.y))).rgb);
        vec3 d = col - nb * 0.25;
        col = max(col + clamp(d, -0.5 * col - 0.02, vec3(0.6)) * uSharp, vec3(0.));
      }
      if (uDepthFx > 0.) col = depthFx(col, vUv);
      col *= exposure();
      col += texture2D(tBloom, vUv).rgb * uBloom;
      if (uRays > 0.) col += texture2D(tRays, vUv).rgb * uRays;
      if (uFlare > 0.) col += flare(vUv);
      col = tonemap(col * uWB);
      vec3 g = pow(col, vec3(1. / 2.2));
      g = (g - 0.42) * uContrast + 0.42;
      float l = luma(max(g, vec3(0.)));
      float sw = 1. - smoothstep(0.0, 0.5, l), hw = smoothstep(0.42, 1.0, l);
      g += uShadowTint * sw + uHighTint * hw + uLift * (1. - l);
      l = luma(max(g, vec3(0.)));
      float chroma = max(g.r, max(g.g, g.b)) - min(g.r, min(g.g, g.b));
      g = mix(vec3(l), g, uSat - chroma * (uSat - 1.) * 0.8);
      vec2 vq = dc * vec2(uAspect * 0.62, 1.);
      g *= mix(1., smoothstep(0.88, 0.22, length(vq)), uVig);
      float n = h(vUv * uRes + fract(uTime * 7.31) * vec2(113.1, 71.7)) + h(vUv * uRes * 1.37 + fract(uTime * 3.17) * vec2(41.3, 97.9)) - 1.;
      g += n * uGrain * (1. - 0.6 * l);
      gl_FragColor = vec4(clamp(g, 0., 1.), 1.);
    }`;

  /* перенос кадра сцены на экран как есть (без «кино»: кадр нужен из-за буфера глубины float32) */
  const COPY_FS = SS + `
    uniform sampler2D tSrc; varying vec2 vUv;
    void main(){ gl_FragColor = vec4(texture2D(tSrc, SC(vUv)).rgb, 1.); }`;

  /* FXAA (упрощённый вариант 3.11), когда нет MSAA */
  const FXAA_FS = `
    uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
    float L(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
    void main(){
      vec3 rgbNW = texture2D(tSrc, vUv + vec2(-1., -1.) * uTexel).rgb, rgbNE = texture2D(tSrc, vUv + vec2(1., -1.) * uTexel).rgb;
      vec3 rgbSW = texture2D(tSrc, vUv + vec2(-1., 1.) * uTexel).rgb, rgbSE = texture2D(tSrc, vUv + vec2(1., 1.) * uTexel).rgb;
      vec3 rgbM = texture2D(tSrc, vUv).rgb;
      float lNW = L(rgbNW), lNE = L(rgbNE), lSW = L(rgbSW), lSE = L(rgbSE), lM = L(rgbM);
      float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE))), lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
      vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), ((lNW + lSW) - (lNE + lSE)));
      float red = max((lNW + lNE + lSW + lSE) * 0.03125, 1. / 128.);
      float rcp = 1. / (min(abs(dir.x), abs(dir.y)) + red);
      dir = clamp(dir * rcp, vec2(-8.), vec2(8.)) * uTexel;
      vec3 A = 0.5 * (texture2D(tSrc, vUv + dir * (1. / 3. - 0.5)).rgb + texture2D(tSrc, vUv + dir * (2. / 3. - 0.5)).rgb);
      vec3 B = A * 0.5 + 0.25 * (texture2D(tSrc, vUv - dir * 0.5).rgb + texture2D(tSrc, vUv + dir * 0.5).rgb);
      float lB = L(B);
      gl_FragColor = vec4((lB < lMin || lB > lMax) ? A : B, 1.);
    }`;

  /* небо для отражений на самолёте (PMREM): линейные цвета */
  const ENV_VS = `varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
  const ENV_FS = `
    uniform vec3 uZen; uniform vec3 uHor; uniform vec3 uFog; uniform vec3 uGround; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform float uNight;
    varying vec3 vD;
    void main(){
      vec3 d = normalize(vD);
      vec3 sky = pow(mix(uHor, uZen, pow(clamp(d.y, 0., 1.), 0.55)), vec3(2.2));
      vec3 hz = pow(uFog, vec3(2.2));
      vec3 gnd = mix(hz, uGround * 0.55 + vec3(0.09, 0.05, 0.02) * uNight, smoothstep(0.0, -0.3, d.y));
      vec3 c = mix(gnd, mix(hz, sky, smoothstep(0.0, 0.08, d.y)), smoothstep(-0.03, 0.01, d.y));
      float sd = max(dot(d, uSunDir), 0.);
      c += uSunCol * (pow(sd, 400.) * 14. + pow(sd, 12.) * 0.25) * (1. - uNight);
      gl_FragColor = vec4(c, 1.);
    }`;

  /* «ловец тени» самолёта: прозрачный, темнеет только там, где тень (с логарифмической глубиной, как у мира) */
  const CATCH_VS = `
    #include <common>
    #include <shadowmap_pars_vertex>
    #include <logdepthbuf_pars_vertex>
    void main(){
      #include <beginnormal_vertex>
      #include <defaultnormal_vertex>
      #include <begin_vertex>
      #include <project_vertex>
      #include <logdepthbuf_vertex>
      #include <worldpos_vertex>
      #include <shadowmap_vertex>
    }`;
  const CATCH_FS = `
    uniform float uOpacity;
    #include <common>
    #include <packing>
    #include <bsdfs>
    #include <lights_pars_begin>
    #include <shadowmap_pars_fragment>
    #include <shadowmask_pars_fragment>
    #include <logdepthbuf_pars_fragment>
    void main(){
      #include <logdepthbuf_fragment>
      gl_FragColor = vec4(0.0, 0.0, 0.0, uOpacity * (1.0 - getShadowMask()));
    }`;

  /* ---------- пресеты цвета по времени суток ---------- */
  const PRESETS = {
    day: {
      exp: 0.95, lref: 0.18, bloom: 0.045, thr: 1.4, knee: 0.5, contrast: 1.08, sat: 1.12, lift: 0.0,
      wb: [1.015, 1.0, 0.985], sh: [-0.012, 0.002, 0.016], hi: [0.018, 0.008, -0.012], vig: 0.22, rays: 0.10, flare: 0.9, grain: 0.012,
      ao: 0.75, shMul: [0.46, 0.51, 0.63], hazeB: 3.3e-5, hazeSun: 0.35,
    },
    morning: {
      exp: 1.0, lref: 0.14, bloom: 0.06, thr: 1.2, knee: 0.5, contrast: 1.05, sat: 1.08, lift: 0.003,
      wb: [1.02, 0.995, 0.985], sh: [-0.008, 0.004, 0.020], hi: [0.020, 0.008, 0.002], vig: 0.25, rays: 0.20, flare: 1.0, grain: 0.012,
      ao: 0.75, shMul: [0.43, 0.49, 0.64], hazeB: 5e-5, hazeSun: 0.8,
    },
    golden: {
      exp: 1.0, lref: 0.12, bloom: 0.07, thr: 1.1, knee: 0.55, contrast: 1.10, sat: 1.15, lift: 0.0,
      wb: [1.05, 1.0, 0.94], sh: [-0.010, 0.005, 0.022], hi: [0.028, 0.011, -0.018], vig: 0.28, rays: 0.24, flare: 1.0, grain: 0.014,
      ao: 0.75, shMul: [0.38, 0.44, 0.62], hazeB: 5.5e-5, hazeSun: 1.0,
    },
    night: {
      exp: 1.35, lref: 0.012, bloom: 0.17, thr: 0.6, knee: 0.4, contrast: 1.05, sat: 1.06, lift: 0.012,
      wb: [0.95, 0.98, 1.08], sh: [-0.006, 0.004, 0.030], hi: [0.030, 0.012, -0.015], vig: 0.30, rays: 0.0, flare: 0.0, grain: 0.014,
      ao: 0.5, shMul: [1, 1, 1], hazeB: 2.5e-5, hazeSun: 0.0,
    },
  };
  const KEYS = ['exp', 'bloom', 'thr', 'knee', 'contrast', 'sat', 'lift', 'vig', 'rays', 'flare', 'grain', 'ao', 'hazeB', 'hazeSun'];
  const VKEYS = ['wb', 'sh', 'hi', 'shMul'];

  function mixPresets(w) {
    let sum = 0;
    for (const k in w) sum += w[k];
    if (sum < 1e-4) { w = { day: 1 }; sum = 1; }
    const out = { wb: [0, 0, 0], sh: [0, 0, 0], hi: [0, 0, 0], shMul: [0, 0, 0], lref: 0 };
    for (const k of KEYS) out[k] = 0;
    let lg = 0;
    for (const name in w) {
      const P = PRESETS[name], f = w[name] / sum;
      if (!f) continue;
      for (const k of KEYS) out[k] += P[k] * f;
      for (const k of VKEYS) for (let i = 0; i < 3; i++) out[k][i] += P[k][i] * f;
      lg += Math.log(P.lref) * f;
    }
    out.lref = Math.exp(lg);
    return out;
  }

  /* ---------- обратная глубина (reversed-Z) вместо логарифмической ----------
     Зачем. Логарифмическая глубина three.js пишет gl_FragDepth во фрагментном шейдере. Это выключает раннюю отбраковку
     закрытых пикселей (на Apple M — HSR): каждый пиксель каждого дома за другими домами считается целиком, кадр города
     на Retina в 3–4 раза дороже (замер: 61 мс → 15 мс на M5, 3024×1964, Манхэттен).
     Как. Буфер глубины float32, ближняя плоскость = 1, дальняя = 0, клип 0…1 (EXT_clip_control). Точность — миллиметры
     на 20 км, gl_FragDepth не пишется. Матрица проекции камеры НЕ меняется (отсечение по пирамиде, project(), солнце на
     экране — как раньше): z пересчитывается в вершинном шейдере в куске logdepthbuf_vertex, который уже стоит во всех
     шейдерах мира, жизни, достопримечательностей и three.js сразу после gl_Position. Кусок включён только у рендерера
     игры (logarithmicDepthBuffer: true даёт USE_LOGDEPTHBUF); у ангара и глобуса его нет — у них всё как было.
     Функции сравнения глубины (LESS↔GREATER), значение очистки (1→0) и сдвиг полигонов (знак) переворачиваются на уровне
     WebGL. На время карты теней (ортокамера самолёта) всё возвращается к обычной глубине.
     Нет EXT_clip_control или WebGL2 — остаётся прежняя логарифмическая глубина. */
  const RZ = {
    on: false,
    probe() {
      if (RZ._probe !== undefined) return RZ._probe;
      let ok = false;
      try {
        if (/[?&]rz=0/.test(location.search)) throw new Error('off');
        const c = document.createElement('canvas'), gl = c.getContext('webgl2');
        ok = !!(gl && gl.getExtension('EXT_clip_control'));
        const lose = gl && gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
      } catch (e) { ok = false; }
      return (RZ._probe = ok);
    },
    install(renderer) {
      const gl = renderer.getContext();
      const ext = renderer.capabilities.isWebGL2 && renderer.capabilities.logarithmicDepthBuffer ? gl.getExtension('EXT_clip_control') : null;
      if (!ext) return false;
      const C = THREE.ShaderChunk;
      C.logdepthbuf_pars_vertex = '';
      C.logdepthbuf_pars_fragment = '';
      C.logdepthbuf_fragment = '';
      // d = n (f − w) / ((f − n) w): w = n → 1, w = f → 0; n и f — из матрицы проекции (одинаково во всех шейдерах кадра)
      C.logdepthbuf_vertex = [
        '#ifdef USE_LOGDEPTHBUF',
        '\tif ( projectionMatrix[ 2 ][ 3 ] == - 1.0 ) {',
        '\t\tfloat rzA = projectionMatrix[ 2 ][ 2 ], rzB = projectionMatrix[ 3 ][ 2 ];',
        '\t\tfloat rzN = rzB / ( rzA - 1.0 ), rzF = rzB / ( rzA + 1.0 );',
        '\t\tgl_Position.z = rzN * ( rzF - gl_Position.w ) / ( rzF - rzN );',
        '\t}',
        '#endif'].join('\n');
      const FLIP = { 513: 516, 516: 513, 515: 518, 518: 515 }; // LESS↔GREATER, LEQUAL↔GEQUAL
      const dF = gl.depthFunc.bind(gl), cD = gl.clearDepth.bind(gl), pO = gl.polygonOffset.bind(gl);
      const last = { f: 515, d: 1, po: [0, 0] };
      const apply = () => { dF(RZ.on ? (FLIP[last.f] || last.f) : last.f); cD(RZ.on ? 1 - last.d : last.d); pO(RZ.on ? -last.po[0] : last.po[0], RZ.on ? -last.po[1] : last.po[1]); };
      gl.depthFunc = (f) => { last.f = f; dF(RZ.on ? (FLIP[f] || f) : f); };
      gl.clearDepth = (d) => { last.d = d; cD(RZ.on ? 1 - d : d); };
      gl.polygonOffset = (a, b) => { last.po = [a, b]; pO(RZ.on ? -a : a, RZ.on ? -b : b); };
      RZ.set = (on) => {
        if (RZ.on === on) return;
        RZ.on = on;
        ext.clipControlEXT(ext.LOWER_LEFT_EXT, on ? ext.ZERO_TO_ONE_EXT : ext.NEGATIVE_ONE_TO_ONE_EXT);
        apply();
      };
      // карта теней (ортокамера) — обычная глубина
      const sm = renderer.shadowMap, smr = sm.render.bind(sm);
      sm.render = function (a, b, c) { if (!a || !a.length || !sm.enabled) return smr(a, b, c); RZ.set(false); try { return smr(a, b, c); } finally { RZ.set(true); } };
      RZ.set(true);
      RZ.ok = true;
      return true;
    },
    /* расстояние вдоль взгляда по значению глубины d (для шейдеров постобработки): n, f — как в вершинном шейдере (float32) */
    nf(camera, out) {
      const pe = camera.projectionMatrix.elements, A = Math.fround(pe[10]), B = Math.fround(pe[14]);
      out.set(Math.fround(B / (A - 1)), Math.fround(B / (A + 1)));
      return out;
    },
  };

  /* ---------- конвейер ---------- */
  class Post {
    constructor(renderer, game) {
      this.r = renderer;
      this.game = game;
      this.orig = renderer.render.bind(renderer);
      this.busy = false;
      this.failed = false;
      const caps = renderer.capabilities;
      this.webgl2 = !!caps.isWebGL2;
      let hdr = false, f32 = false;
      try {
        f32 = this.webgl2 && renderer.extensions.has('EXT_color_buffer_float');
        hdr = f32 || (this.webgl2 && renderer.extensions.has('EXT_color_buffer_half_float'));
      } catch (e) { hdr = false; }
      this.hdr = hdr;
      // потолок MSAA; сколько выборок взять на деле — samplesFor() (по режиму, плотности пикселей и формату)
      this.samples = hdr ? Math.min(4, caps.maxSamples || 0) : 0;
      // кадр 32 бита на пиксель (R11F_G11F_B10F) вместо 64 (RGBA16F): рисовать в него можно только с EXT_color_buffer_float
      this.compact = f32;
      this.fmtSamples = {};
      this.supported = this.webgl2;
      this.size = { w: 0, h: 0, mode: '' };
      this.v2 = new THREE.Vector2();
      this.v3 = new THREE.Vector3();
      this.camDir = new THREE.Vector3();
      this.v3b = new THREE.Vector3();
      this.last = performance.now();
      this.expBase = null;
      this.first = true;
      this.checked = false;
      this.ping = 0;
      this.lastWorld = null;
      this.state = { mode: 'off', sunOn: 0, hdr, msaa: this.samples };
      this.envKey = '';
      this.envT = 0;
      this.envRT = null;
      this.envOwned = null;
      if (!this.supported) return;
      this.qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      this.qScene = new THREE.Scene();
      this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null);
      this.quad.frustumCulled = false;
      this.qScene.add(this.quad);
      const tex1 = (v) => { const t = new THREE.DataTexture(new Uint8Array(v), 1, 1); t.needsUpdate = true; return t; };
      this.white = tex1([255, 255, 255, 255]);
      this.black = tex1([0, 0, 0, 255]);
      this.mats = [];
      // масштаб отрисовки сцены (доля кадра, см. setScale) и n, f обратной глубины — общие для всех проходов
      this.scale = 1;
      this.ss = new THREE.Vector4(1, 1, 1, 1);
      this.rzNF = new THREE.Vector2(0, 0);
      const M = (fs, u) => { const m = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms: u, depthTest: false, depthWrite: false }); this.mats.push(m); return m; };
      const adaptU = () => ({ tAdapt: { value: this.white }, uExpBase: { value: 1 }, uLref: { value: 0.3 }, uAutoK: { value: 0 }, uSS: { value: this.ss } });
      const depthU = () => ({ tDepth: { value: this.white }, uLogFar: { value: 17 }, uFar: { value: 140000 }, uPinv: { value: new THREE.Vector2(1, 1) }, uRZ: { value: this.rzNF }, uSS: { value: this.ss } });
      this.mPre = M(PREFILTER_FS, Object.assign(adaptU(), { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThr: { value: 1 }, uKnee: { value: 0.5 }, uClampMax: { value: 8 } }));
      this.mDown = M(DOWN_FS, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
      this.mUp = M(UP_FS, { tLow: { value: null }, tCur: { value: null }, uTexel: { value: new THREE.Vector2() }, uScatter: { value: 1 } });
      this.mRays = M(RAYS_FS, { tSrc: { value: null }, uSun: { value: new THREE.Vector2() }, uAspect: { value: 1 }, uDensity: { value: 0.85 }, uDecay: { value: 0.965 } });
      this.mLum = M(LUM_FS, Object.assign(adaptU(), { tSrc: { value: null }, uCell: { value: new THREE.Vector2(1 / 32, 1 / 18) } }));
      this.mAdapt = M(ADAPT_FS, {
        uSS: { value: this.ss }, tLum: { value: null }, tPrev: { value: null }, tSrc: { value: null }, uRate: { value: 0.05 }, uSunRate: { value: 0.2 }, uFirst: { value: 1 },
        uSun: { value: new THREE.Vector2(-1, -1) }, uAspect: { value: 1 }, uSunRef: { value: 4 }, uSunR: { value: 0.012 },
      });
      this.mComp = M(COMPOSITE_FS, Object.assign(adaptU(), depthU(), {
        uDepthFx: { value: 0 }, tAO: { value: this.white }, uAORes: { value: new THREE.Vector2(1, 1) }, uAO: { value: 0 }, uShadowMul: { value: new THREE.Vector3(1, 1, 1) },
        uViewRot: { value: new THREE.Matrix3() }, uCamPos: { value: new THREE.Vector3() }, uSunW: { value: new THREE.Vector3(0, 1, 0) },
        uHazeB: { value: 0 }, uHazeH: { value: 650 }, uFogDens: { value: 0 }, uHazeCol: { value: new THREE.Color() }, uHazeSun: { value: new THREE.Color() },
        tSrc: { value: null }, tBloom: { value: this.black }, tRays: { value: this.black },
        uBloom: { value: 0 }, uRays: { value: 0 }, uCA: { value: 0 }, uGrain: { value: 0 }, uVig: { value: 0 }, uTime: { value: 0 },
        uWB: { value: new THREE.Vector3(1, 1, 1) }, uShadowTint: { value: new THREE.Vector3() }, uHighTint: { value: new THREE.Vector3() },
        uContrast: { value: 1 }, uSat: { value: 1 }, uLift: { value: 0 },
        uSun: { value: new THREE.Vector2() }, uAspect: { value: 1 }, uFlare: { value: 0 }, uSunCol: { value: new THREE.Color(1, 1, 1) }, uRes: { value: new THREE.Vector2(1, 1) },
        uSharp: { value: 0 }, uSrcTx: { value: new THREE.Vector2(1, 1) },
      }));
      this.mFxaa = M(FXAA_FS, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
      this.mCopy = M(COPY_FS, { tSrc: { value: null }, uSS: { value: this.ss } });
      this.mAO = M(SSAO_FS, Object.assign(depthU(), {
        uProj: { value: new THREE.Vector2(1, 1) }, uSrcTexel: { value: new THREE.Vector2() }, uAspect: { value: 1 },
        uSunV: { value: new THREE.Vector3(0, 1, 0) }, uShOn: { value: 0 }, uShLen: { value: 600 },
      }));
      this.mAOBlur = M(AOBLUR_FS, { tAO: { value: null }, uTexel: { value: new THREE.Vector2() } });
      // адаптация глаза: 32×18 и две цели 1×1 (по очереди) — от размера экрана не зависят
      if (this.hdr) {
        const small = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
        this.tLum = this.rt(32, 18, small);
        this.tAdapt = [this.rt(1, 1, small), this.rt(1, 1, small)];
      }
      // тень самолёта: «ловец тени» под ним (мир рисуется своими шейдерами и тени three.js не принимает)
      const sg = new THREE.PlaneGeometry(1, 1); sg.rotateX(-Math.PI / 2);
      // свой материал вместо ShadowMaterial: у того в r149 нет логарифмической глубины, и он прячется под землёй
      this.catcherMat = new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.lights, { uOpacity: { value: 0.5 } }]),
        vertexShader: CATCH_VS, fragmentShader: CATCH_FS, lights: true, transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
      });
      this.catcher = new THREE.Mesh(sg, this.catcherMat);
      this.catcher.receiveShadow = true;
      this.catcher.renderOrder = 3;
      this.catcher.frustumCulled = false;
      this.catcher.visible = false;
      // окружение для отражений
      this.envU = {
        uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uFog: { value: new THREE.Color() }, uGround: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() }, uNight: { value: 0 },
      };
      this.envScene = new THREE.Scene();
      this.envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({ vertexShader: ENV_VS, fragmentShader: ENV_FS, uniforms: this.envU, side: THREE.BackSide, depthWrite: false, depthTest: false })));
      try { this.pmrem = new THREE.PMREMGenerator(renderer); } catch (e) { this.pmrem = null; }
      renderer.render = (scene, camera) => this.render(scene, camera);
    }

    /* режим по настройкам: 'off' | 'medium' | 'high' */
    mode() {
      if (!this.supported || this.failed) return 'off';
      const S = this.game.settings || {};
      if (S.quality === 'low' || S.cinematic === false) return 'off';
      return S.quality === 'medium' ? 'medium' : 'high';
    }

    render(scene, camera) {
      const r = this.r, g = this.game;
      if (this.busy || r.getRenderTarget() !== null || scene !== g.scene || camera !== g.cam || !g.world || !g.world.U) return this.orig(scene, camera);
      const mode = this.mode();
      this.state.mode = mode;
      this.busy = true;
      try {
        this.look(scene, mode);
        if (mode === 'off') { if (RZ.ok && !this.plainFailed) this.plain(scene, camera); else this.orig(scene, camera); }
        else { this.pipeline(scene, camera, mode); if (!this.checked) this.check(); }
      } catch (e) {
        this.fail(scene, camera, e);
      } finally { this.busy = false; }
    }

    /* масштаб отрисовки сцены (0.5…1 от кадра): сцена рисуется в угол цели того же размера, проходы растягивают её на
       весь экран — без пересоздания целей и холста, менять можно хоть каждый кадр (game.js подбирает по времени кадра) */
    setScale(s) { this.scale = clamp(s || 1, 0.5, 1); }

    /* сцена в цель кадра с учётом масштаба; MSAA-цель «сводится» только в нарисованной части */
    drawScene(scene, camera, w, h) {
      const r = this.r, t = this.tScene, s = this.scale;
      const sw = Math.max(1, Math.round(w * s)), sh = Math.max(1, Math.round(h * s));
      this.sw = sw; this.sh = sh;
      this.ss.set(sw / w, sh / h, (sw - 0.5) / w, (sh - 0.5) / h);
      t.viewport.set(0, 0, sw, sh);
      r.setRenderTarget(t);
      if (!this.fbOk && !this.checkTarget()) { t.viewport.set(0, 0, w, h); r.setRenderTarget(null); this.orig(scene, camera); return false; }
      // ширина цели на время кадра = нарисованной части: three.js сводит MSAA (blitFramebuffer) по width × height цели
      t.width = sw; t.height = sh;
      try { this.orig(scene, camera); } finally { t.width = w; t.height = h; }
      if (RZ.ok) RZ.nf(camera, this.rzNF); else this.rzNF.set(0, 0);
      return true;
    }

    /* без «кино», но с обратной глубиной: кадр сцены (float-глубина) и простой перенос на экран */
    plain(scene, camera) {
      const r = this.r;
      try {
        r.getDrawingBufferSize(this.v2);
        const w = this.v2.x | 0, h = this.v2.y | 0;
        this.ensure(w, h, 'off');
        if (!this.drawScene(scene, camera, w, h)) return;
        const ac = r.autoClear; r.autoClear = false;
        try { this.mCopy.uniforms.tSrc.value = this.tScene.texture; this.pass(this.mCopy, null); }
        finally { r.autoClear = ac; r.setRenderTarget(null); }
      } catch (e) {
        this.plainFailed = true;
        try { r.setRenderTarget(null); this.orig(scene, camera); } catch (e2) { /* ничего */ }
        if (window.console) console.warn('Кадр без постобработки — напрямую:', e && e.message ? e.message : e);
      }
    }

    fail(scene, camera, e) {
      this.failed = true; // больше не пытаемся — рисуем как раньше
      try { this.look(scene, 'off'); this.r.setRenderTarget(null); this.orig(scene, camera); } catch (e2) { /* ничего */ }
      if (window.console) console.warn('Постобработка выключена:', e && e.message ? e.message : e);
    }

    /* после первого кадра: если какой-то наш шейдер не собрался — выключаемся, а не показываем чёрный экран */
    check() {
      this.checked = true;
      const P = this.r.properties;
      if (!P) return;
      for (const m of this.mats.concat([this.catcherMat])) {
        const p = P.get(m), prog = p && p.currentProgram;
        if (prog && prog.diagnostics && prog.diagnostics.runnable === false) { this.fail(this.game.scene, this.game.cam, 'шейдер не собрался'); return; }
      }
    }

    /* ---------- цели рендера ---------- */
    /* сколько выборок MSAA поддерживает видеокарта для формата (0 — не умеет) */
    maxSamplesOf(name) {
      if (this.fmtSamples[name] !== undefined) return this.fmtSamples[name];
      let n = 0;
      try {
        const gl = this.r.getContext(), a = gl.getInternalformatParameter(gl.RENDERBUFFER, gl[name], gl.SAMPLES);
        n = a && a.length ? Math.max.apply(null, Array.from(a)) : 0;
      } catch (e) { n = 0; }
      return (this.fmtSamples[name] = n);
    }

    /* MSAA по режиму: high — 4 выборки, а на плотном экране (пикселей вдвое больше, лесенки и так мелкие) — 2; medium — 2.
       Явная MSAA-цель дороже встроенного сглаживания холста (на Apple — заметно), поэтому лишних выборок не берём. */
    samplesFor(mode, dpr, px) {
      if (!this.hdr || this.samples < 2) return 0;
      // огромный холст при dpr 1 (внешний 4K/5K-монитор) — как плотный экран: пикселей и так много
      const want = mode !== 'medium' && dpr < 1.5 && !(px > 3.2e6) ? 4 : 2;
      const fmt = this.compact ? 'R11F_G11F_B10F' : 'RGBA16F';
      const n = Math.min(want, this.samples, this.maxSamplesOf(fmt));
      return n >= 2 ? n : 0;
    }

    rt(w, h, opts) {
      return new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), Object.assign({
        type: this.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType, format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, stencilBuffer: false, generateMipmaps: false,
      }, opts || {}));
    }

    ensure(w, h, mode) {
      const S = this.size, dpr = this.r.getPixelRatio();
      if (S.w === w && S.h === h && S.mode === mode && this.tScene) return;
      if (S.mode !== mode) this.first = true;
      for (const t of [this.tScene, this.tLdr, this.tRays, this.tAO, this.tAO2, ...(this.tDown || []), ...(this.tUp || [])]) if (t) t.dispose();
      S.w = w; S.h = h; S.mode = mode;
      this.fbOk = false;
      const samples = this.samplesFor(mode, dpr, w * h), msaa = samples > 1;
      this.state.msaa = samples; this.state.compact = !!(this.hdr && this.compact);
      // кадр сцены: та же гамма, что пишет мир (см. шапку); isXRRenderTarget — чтобы встроенные материалы кодировали sRGB
      this.tScene = this.rt(w, h, { depthBuffer: true, samples });
      if (this.hdr && this.compact) {
        // 32 бита на пиксель вместо 64 (R11G11B10F): та же скорость, что у обычного кадра, но ярче 1 хранится
        this.tScene.texture.format = 'RGB'; this.tScene.texture.internalFormat = 'R11F_G11F_B10F';
      }
      this.tScene.texture.encoding = THREE.sRGBEncoding;
      this.tScene.isXRRenderTarget = true;
      // глубина текстурой: 24 бита (без неё цель получает 16 — мало для логарифмической глубины на 140 км) и для теней/уголков/дымки
      // при обратной глубине — float32 (DEPTH_COMPONENT32F), иначе 24 бита
      this.tScene.depthTexture = new THREE.DepthTexture(w, h, RZ.ok ? THREE.FloatType : undefined);
      if (mode === 'off') { this.depthFx = false; this.state.depthFx = false; this.tLdr = null; this.tDown = []; this.tUp = []; this.tRays = null; this.tAO = null; this.tAO2 = null; return; }
      this.depthFx = mode === 'high' && this.hdr;
      this.state.depthFx = this.depthFx;
      this.tLdr = msaa ? null : this.rt(w, h, { type: THREE.UnsignedByteType });
      // свечение считается в долях экрана в «точках» CSS: на плотном экране начинаем с вдвое меньшего уровня — вид тот же, работы вчетверо меньше
      const dense = dpr >= 1.5 || w * h > 3.2e6 ? 2 : 1;
      const base = (mode === 'high' ? 2 : 4) * dense, levels = mode === 'high' ? 5 : 4;
      this.tDown = []; this.tUp = [];
      let bw = Math.max(2, Math.round(w / base)), bh = Math.max(2, Math.round(h / base));
      for (let i = 0; i < levels; i++) {
        this.tDown.push(this.rt(bw, bh));
        if (i < levels - 1) this.tUp.push(this.rt(bw, bh));
        bw = Math.max(2, Math.round(bw / 2)); bh = Math.max(2, Math.round(bh / 2));
      }
      this.tRays = mode === 'high' ? this.rt(Math.round(w / (4 * dense)), Math.round(h / (4 * dense))) : null;
      if (this.depthFx) {
        const aw = Math.max(2, Math.round(w / (2 * dense))), ah = Math.max(2, Math.round(h / (2 * dense)));
        const nearest = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
        this.tAO = this.rt(aw, ah, nearest); this.tAO2 = this.rt(aw, ah, nearest);
      } else { this.tAO = null; this.tAO2 = null; }
    }

    /* цель кадра собралась? (не всякая видеокарта рисует в R11F_G11F_B10F или в float с MSAA) — иначе на следующем кадре попроще */
    checkTarget() {
      const gl = this.r.getContext();
      let ok = true;
      try { ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; } catch (e) { ok = false; }
      if (ok) { this.fbOk = true; return true; }
      if (this.hdr && this.compact) this.compact = false;
      else if (this.samples > 0) this.samples = 0;
      else if (this.hdr) { this.hdr = false; this.tLum = null; this.tAdapt = null; }
      else throw new Error('цель кадра не собирается');
      this.size.w = 0;
      this.state.hdr = this.hdr;
      return false;
    }

    pass(mat, target) {
      this.quad.material = mat;
      this.r.setRenderTarget(target);
      this.orig(this.qScene, this.qCam);
    }

    /* ---------- свет, окружение, тень (до кадра) ---------- */
    look(scene, mode) {
      const g = this.game, on = mode !== 'off';
      // окружение для металла и стекла самолёта
      if (on && this.pmrem) {
        this.updateEnv();
        if (this.envRT && scene.environment !== this.envRT.texture) { scene.environment = this.envRT.texture; this.envOwned = scene; }
      } else if (scene.environment && this.envRT && scene.environment === this.envRT.texture) scene.environment = null;
      if (on && this.envRT && g.hemi) g.hemi.intensity = 0.62;
      // мягкая тень самолёта на землю
      this.shadows(scene, on);
    }

    updateEnv() {
      const W = this.game.world, U = W.U, sky = W.skyU || {};
      const zen = sky.uZenith ? sky.uZenith.value : U.uSkyCol.value, hor = sky.uHorizon ? sky.uHorizon.value : (W.horizon || U.uFogCol.value);
      const sd = U.uSunDir.value;
      const key = [zen.getHexString(), hor.getHexString(), U.uFogCol.value.getHexString(), U.uGroundCol.value.getHexString(), U.uSunCol.value.getHexString(),
        Math.round(sd.x * 50), Math.round(sd.y * 50), Math.round(sd.z * 50)].join('|');
      const now = performance.now();
      if (key === this.envKey || (this.envRT && now - this.envT < 400)) return;
      this.envKey = key; this.envT = now;
      const E = this.envU;
      E.uZen.value.copy(zen); E.uHor.value.copy(hor); E.uFog.value.copy(U.uFogCol.value); E.uGround.value.copy(U.uGroundCol.value);
      E.uSunDir.value.copy(sd); E.uSunCol.value.copy(U.uSunCol.value); E.uNight.value = U.uNight.value;
      const prevTarget = this.r.getRenderTarget();
      const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 100);
      this.r.setRenderTarget(prevTarget);
      const old = this.envRT;
      this.envRT = rt;
      if (old) {
        if (this.envOwned && this.envOwned.environment === old.texture) this.envOwned.environment = rt.texture;
        old.dispose();
      }
    }

    shadows(scene, on) {
      const g = this.game, r = this.r, sun = g.sun, ac = g.ac, model = g.model, W = g.world;
      if (!sun) return;
      if (!on) {
        if (r.shadowMap.enabled) { r.shadowMap.enabled = false; sun.castShadow = false; }
        this.catcher.visible = false;
        return;
      }
      const sd = W.U.uSunDir.value;
      const want = !!(ac && model && model.root && !model.crashed && sd.y > 0.04 && ac.p.y < 420);
      if (!r.shadowMap.enabled) { r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; }
      if (this.catcher.parent !== scene) scene.add(this.catcher);
      if (model && model.root && model.root.userData.postShadow !== true) {
        // прозрачные детали (диск винта, фонарь, пламя) тень не бросают
        model.root.traverse((o) => { if (o.isMesh) { const m = o.material, tr = m && !Array.isArray(m) && m.transparent && m.opacity < 0.7; o.castShadow = !tr; o.receiveShadow = !tr; } });
        model.root.userData.postShadow = true;
      }
      // castShadow не переключаем (только саму карту теней): смена числа «теневых» источников меняет ключ программы у ВСЕХ
      // материалов сцены, и three.js пересобирает их шейдеры посреди полёта — рывок на сотни миллисекунд (ниже 420 м, ночью)
      sun.castShadow = true;
      this.catcher.visible = want;
      if (!want) {
        // тени не нужно (высоко, ночь): карта теней один раз «смотрит» далеко под землю — самолёт вне её, значит освещён
        if (this.shadowLive !== false) {
          this.shadowLive = false;
          const x = ac ? ac.p.x : 0, z = ac ? ac.p.z : 0;
          sun.target.position.set(x, -1e5, z); sun.target.updateMatrixWorld();
          sun.position.set(x, -1e5 + 50, z);
          r.shadowMap.needsUpdate = true;
        }
        r.shadowMap.autoUpdate = false;
        return;
      }
      this.shadowLive = true;
      r.shadowMap.autoUpdate = true;
      const span = Math.max(8, (ac.def && ac.def.b) || 11);
      const R = span * 0.62 + 2;
      const mapSize = this.state.mode === 'high' ? 2048 : 1024;
      if (sun.shadow.mapSize.x !== mapSize) {
        sun.shadow.mapSize.set(mapSize, mapSize);
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      }
      const e = Math.max(sd.y, 0.06), h = Math.max(0, ac.p.y);
      const D = R * 2 + 10;
      sun.position.copy(ac.p).addScaledVector(sd, D);
      sun.target.position.copy(ac.p);
      sun.target.updateMatrixWorld();
      const c = sun.shadow.camera;
      const far = D + h / e + R * 2;
      if (c.left !== -R || Math.abs(c.far - far) > 0.5) {
        c.left = -R; c.right = R; c.top = R; c.bottom = -R; c.near = 0.5; c.far = far;
        c.updateProjectionMatrix();
      }
      sun.shadow.bias = -0.0004;
      sun.shadow.normalBias = 0.02 * span / 11;
      // ловец тени: там, куда падает тень на земле (y = 0)
      const cx = ac.p.x - sd.x / e * h, cz = ac.p.z - sd.z / e * h;
      const size = R * 2.6 / Math.max(e, 0.25);
      this.catcher.position.set(cx, 0.12, cz);
      this.catcher.scale.set(size, 1, size);
      const fade = clamp(1 - h / 420, 0, 1);
      this.catcherMat.uniforms.uOpacity.value = 0.52 * fade * clamp(sd.y * 5, 0, 1) * (1 - clamp(W.U.uNight.value, 0, 1));
      // старое круглое пятно — только как лёгкое затенение прямо под самолётом
      if (model.shadow && model.shadow.material) model.shadow.material.opacity = clamp(1 - h / 250, 0, 1) * 0.35;
    }

    /* ---------- параметры кадра по солнцу ---------- */
    grade(dt) {
      const W = this.game.world, U = W.U;
      const e = U.uSunDir.value.y, night = clamp(U.uNight.value, 0, 1);
      const hours = W.hours !== undefined ? W.hours : 12;
      const nightW = Math.max(night, smooth(0.0, -0.12, e));
      const goldenW = clamp(1 - Math.abs(e - 0.07) / 0.2, 0, 1) * (1 - nightW);
      const dayW = smooth(0.12, 0.4, e) * (1 - nightW);
      const am = hours < 12 ? 1 : 0;
      const P = mixPresets({ day: dayW, morning: goldenW * am, golden: goldenW * (1 - am), night: nightW });
      // экспозиция по времени суток — плавно (глаз привыкает)
      if (this.expBase === null || this.first) this.expBase = P.exp;
      else this.expBase = lerp(this.expBase, P.exp, 1 - Math.exp(-dt * 1.2));
      P.expNow = this.expBase;
      return P;
    }

    pipeline(scene, camera, mode) {
      const r = this.r, g = this.game, W = g.world, U = W.U;
      const now = performance.now();
      const dt = clamp((now - this.last) / 1000, 0, 0.1);
      this.last = now;
      if (this.lastWorld !== W) { this.lastWorld = W; this.first = true; }
      r.getDrawingBufferSize(this.v2);
      const w = this.v2.x | 0, h = this.v2.y | 0;
      this.ensure(w, h, mode);
      const high = mode === 'high';
      const P = this.grade(dt);
      const aspect = w / Math.max(1, h);

      // солнце на экране
      const sd = U.uSunDir.value;
      camera.getWorldDirection(this.camDir);
      const facing = this.camDir.dot(sd);
      this.v3.copy(sd).multiplyScalar(10000).add(camera.position).project(camera);
      const sx = this.v3.x * 0.5 + 0.5, sy = this.v3.y * 0.5 + 0.5;
      const edge = Math.min(sx, 1 - sx, sy, 1 - sy);
      const sunUp = clamp(sd.y * 6 + 0.35, 0, 1) * (1 - clamp(U.uNight.value, 0, 1));
      const sunOn = facing > 0.05 && this.v3.z < 1 ? smooth(-0.12, 0.04, edge) * sunUp * smooth(0.05, 0.35, facing) : 0;
      this.state.sunOn = sunOn;
      const sunCol = U.uSunCol.value;
      const sunPeak = Math.max(sunCol.r, sunCol.g, sunCol.b) * 18 * (1 - 0.85 * U.uNight.value);

      // 1. сцена в HDR-цель (с масштабом отрисовки)
      const autoClear = r.autoClear, autoReset = r.info.autoReset;
      if (!this.drawScene(scene, camera, w, h)) return;
      const sw = this.sw, sh = this.sh, s = this.scale;
      r.autoClear = false;
      r.info.autoReset = false; // в счётчиках кадра — сцена плюс проходы
      try {
        const src = this.tScene.texture;
        // 2. адаптация глаза и видимость солнца (на видеокарте, без чтения пикселей)
        let adaptTex = this.white, autoK = 0;
        if (this.hdr && this.tLum) {
          this.mLum.uniforms.tSrc.value = src;
          this.pass(this.mLum, this.tLum);
          const A = this.mAdapt.uniforms, prev = this.tAdapt[this.ping], next = this.tAdapt[1 - this.ping];
          A.tLum.value = this.tLum.texture; A.tPrev.value = prev.texture; A.tSrc.value = src;
          A.uRate.value = 1 - Math.exp(-dt * 1.1); A.uSunRate.value = 1 - Math.exp(-dt * 9);
          A.uFirst.value = this.first ? 1 : 0;
          A.uSun.value.set(sunOn > 0 ? sx : -1, sunOn > 0 ? sy : -1); A.uAspect.value = aspect;
          A.uSunRef.value = Math.max(1.4, sunPeak * 0.4);
          A.uSunR.value = 0.012;
          this.pass(this.mAdapt, next);
          this.ping = 1 - this.ping;
          adaptTex = next.texture; autoK = 0.3;
        }
        this.first = false;
        // 2б. тени домов от солнца и затенение в уголках (только «Высокое»)
        const pe = camera.projectionMatrix.elements, logFar = Math.log2(camera.far + 1);
        const setDepth = (u) => { u.tDepth.value = this.tScene.depthTexture; u.uLogFar.value = logFar; u.uFar.value = camera.far; u.uPinv.value.set(1 / pe[0], 1 / pe[5]); };
        const shOn = smooth(0.02, 0.10, sd.y) * (1 - clamp(U.uNight.value, 0, 1));
        if (this.depthFx) {
          const A = this.mAO.uniforms;
          setDepth(A);
          A.uProj.value.set(pe[0], pe[5]); A.uSrcTexel.value.set(1 / sw, 1 / sh); A.uAspect.value = aspect;
          A.uSunV.value.copy(sd).transformDirection(camera.matrixWorldInverse);
          A.uShOn.value = shOn;
          const tanE = Math.max(sd.y, 0.02) / Math.sqrt(Math.max(1e-4, 1 - sd.y * sd.y));
          A.uShLen.value = clamp(280 / tanE, 150, 1800);
          this.pass(this.mAO, this.tAO);
          const Bu = this.mAOBlur.uniforms;
          Bu.tAO.value = this.tAO.texture; Bu.uTexel.value.set(1 / this.tAO.width, 1 / this.tAO.height);
          this.pass(this.mAOBlur, this.tAO2);
        }
        const setAdapt = (m) => { const u = m.uniforms; u.tAdapt.value = adaptTex; u.uExpBase.value = P.expNow; u.uLref.value = P.lref; u.uAutoK.value = autoK; };

        // 3. bloom: яркие части, уменьшение, сложение уровней
        const D = this.tDown, Up = this.tUp;
        const pre = this.mPre.uniforms;
        setAdapt(this.mPre);
        pre.tSrc.value = src; pre.uTexel.value.set(1 / sw, 1 / sh);
        pre.uThr.value = P.thr; pre.uKnee.value = P.knee;
        this.pass(this.mPre, D[0]);
        const dn = this.mDown.uniforms;
        for (let i = 1; i < D.length; i++) {
          dn.tSrc.value = D[i - 1].texture; dn.uTexel.value.set(1 / D[i - 1].width, 1 / D[i - 1].height);
          this.pass(this.mDown, D[i]);
        }
        const up = this.mUp.uniforms;
        let low = D[D.length - 1];
        for (let i = D.length - 2; i >= 0; i--) {
          up.tLow.value = low.texture; up.tCur.value = D[i].texture; up.uTexel.value.set(1 / low.width, 1 / low.height); up.uScatter.value = 0.75;
          this.pass(this.mUp, Up[i]);
          low = Up[i];
        }
        const bloomTex = low.texture;

        // 4. лучи солнца
        let raysK = 0;
        if (high && this.tRays && sunOn > 0.01 && P.rays > 0.001) {
          const ru = this.mRays.uniforms;
          ru.tSrc.value = D[0].texture; ru.uSun.value.set(sx, sy); ru.uAspect.value = aspect;
          this.pass(this.mRays, this.tRays);
          raysK = P.rays * sunOn;
        }

        // 5. итог
        const C = this.mComp.uniforms;
        setAdapt(this.mComp);
        C.tSrc.value = src; C.tBloom.value = bloomTex; C.tRays.value = raysK > 0 ? this.tRays.texture : this.black;
        C.uBloom.value = P.bloom * 4 / D.length;
        C.uRays.value = raysK;
        C.uCA.value = high ? 0.006 : 0;
        C.uGrain.value = P.grain * (high ? 1 : 0.7);
        C.uVig.value = P.vig;
        C.uTime.value = (now / 1000) % 1000;
        C.uWB.value.set(P.wb[0], P.wb[1], P.wb[2]);
        C.uShadowTint.value.set(P.sh[0], P.sh[1], P.sh[2]);
        C.uHighTint.value.set(P.hi[0], P.hi[1], P.hi[2]);
        C.uContrast.value = P.contrast; C.uSat.value = P.sat; C.uLift.value = P.lift;
        C.uSun.value.set(sx, sy); C.uAspect.value = aspect;
        C.uFlare.value = high && this.hdr ? P.flare * sunOn : 0;
        C.uSunCol.value.copy(sunCol);
        C.uRes.value.set(w, h);
        C.uSharp.value = s < 0.97 ? Math.min(0.55, (1 - s) * 1.6) : 0;
        C.uSrcTx.value.set(1 / sw, 1 / sh);
        C.uDepthFx.value = this.depthFx ? 1 : 0;
        if (this.depthFx) {
          setDepth(C);
          C.tAO.value = this.tAO2.texture; C.uAORes.value.set(this.tAO2.width, this.tAO2.height);
          C.uAO.value = P.ao;
          C.uShadowMul.value.set(lerp(1, P.shMul[0], shOn), lerp(1, P.shMul[1], shOn), lerp(1, P.shMul[2], shOn));
          C.uViewRot.value.setFromMatrix4(camera.matrixWorld);
          C.uCamPos.value.setFromMatrixPosition(camera.matrixWorld);
          C.uSunW.value.copy(sd);
          C.uHazeB.value = P.hazeB; C.uFogDens.value = U.uFogDens.value;
          const fc = U.uFogCol.value;
          C.uHazeCol.value.setRGB(Math.pow(fc.r, 2.2), Math.pow(fc.g, 2.2), Math.pow(fc.b, 2.2));
          const k = P.hazeSun * sunUp;
          C.uHazeSun.value.setRGB(Math.pow(sunCol.r, 2.2) * k, Math.pow(sunCol.g, 2.2) * k, Math.pow(sunCol.b, 2.2) * k);
        }
        if (this.tLdr) {
          this.pass(this.mComp, this.tLdr);
          this.mFxaa.uniforms.tSrc.value = this.tLdr.texture; this.mFxaa.uniforms.uTexel.value.set(1 / w, 1 / h);
          this.pass(this.mFxaa, null);
        } else this.pass(this.mComp, null);
        this.state.exposure = P.expNow; this.state.bloom = C.uBloom.value;
      } finally {
        r.autoClear = autoClear;
        r.info.autoReset = autoReset;
        r.setRenderTarget(null);
      }
    }

    /* для проверки: прочитать адаптированную яркость (медленно, только в тестах) */
    debugAdapt() {
      if (!this.tAdapt) return null;
      const buf = new Uint16Array(4);
      try { this.r.readRenderTargetPixels(this.tAdapt[this.ping], 0, 0, 1, 1, buf); } catch (e) { return null; }
      const f = THREE.DataUtils && THREE.DataUtils.fromHalfFloat ? THREE.DataUtils.fromHalfFloat : (x) => x;
      return { La: f(buf[0]), sun: f(buf[1]), L: f(buf[2]) };
    }
  }

  window.Post = {
    create(renderer, game) { try { return new Post(renderer, game); } catch (e) { return null; } },
    presets: PRESETS,
    /* обратная глубина: rzSupported() — до создания рендерера (решает, нужно ли сглаживание холста), installRZ(renderer) — сразу после */
    rzSupported: () => RZ.probe(),
    installRZ: (renderer) => { try { return RZ.install(renderer); } catch (e) { console.warn('Обратная глубина не включилась', e); return false; } },
    rz: RZ,
  };
})();
