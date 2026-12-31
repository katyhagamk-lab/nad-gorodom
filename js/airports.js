/* Над городом — аэропорты вблизи: бетон и асфальт полос с полной разметкой ICAO (шейдер, без больших картинок),
   рулёжки и перроны по OpenStreetMap (data/<город>_aero.js, собирает tools/build_aero.py), жёлтая разметка,
   места ожидания у полос, огни рулёжек, знаки, стоянки у самолётов, диспетчерская вышка, ветроуказатели, ограда.
   Подключается из js/world.js: World.buildAirports() вызывает Airports.build(world), World.update() — sys.update().
   Всё дешёвое: полосы одного города — один вызов отрисовки, рулёжки и перроны — по одному вызову на аэропорт,
   знаки и коробки — копиями (instancing). Детали строятся по кусочкам между кадрами и прячутся вдали. */
'use strict';

(function () {
  const DEG = Math.PI / 180;
  const loadScript = (src) => new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error('Нет ' + src));
    document.head.appendChild(s);
  });
  const hyp = Math.hypot;

  /* ---------- общие куски шейдеров ---------- */
  const BOXC = `
    float boxc(float x, float a, float b, float fw){ return clamp((x - a) / fw + 0.5, 0., 1.) - clamp((x - b) / fw + 0.5, 0., 1.); }
    float trainI(float x, float P, float Wd){ return floor(x / P) * Wd + min(mod(x, P), Wd); }
    float train(float x, float P, float Wd, float fw){ return (trainI(x + fw * 0.5, P, Wd) - trainI(x - fw * 0.5, P, Wd)) / fw; }
  `;

  /* ---------- полоса ----------
     aR: x — метры вдоль полосы от торца 1 (меньше 0 и больше L — концевые полосы безопасности), y — метры поперёк
     (+ влево для пилота, садящегося на торец 1), z — длина L, w — ширина. aE: x, y — номера торцов (десятки·100 + единицы·10 + буква:
     1 L, 2 C, 3 R), z — флаги (1 бетон), w — случайное число полосы. */
  const RW_VS = (SH) => SH.LOGV + `
    attribute vec4 aR; attribute vec4 aE;
    varying vec3 vW; varying vec4 vR; varying vec4 vE;
    void main(){ vR = aR; vE = aE; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
      #include <logdepthbuf_vertex>
    }`;
  const RW_FS = (SH) => SH.LOGF + SH.COMMON + BOXC + `
    uniform sampler2D tGlyph; uniform sampler2D tNoise;
    varying vec3 vW; varying vec4 vR; varying vec4 vE;
    float glyph(float g, vec2 q, vec2 gx, vec2 gy){
      if (q.x < 0. || q.x > 1. || q.y < 0. || q.y > 1.) return 0.;
      vec2 k = vec2(1. / 16., 1.);
      return texture2DGradEXT(tGlyph, vec2((g + q.x) / 16., q.y), gx * k, gy * k).r;
    }
    void main(){
      #include <logdepthbuf_fragment>
      float s = vR.x, t = vR.y, L = vR.z, w = vR.w;
      vec2 fw = max(fwidth(vR.xy), vec2(0.002));
      // поперёк полосы фильтр уже, чем fwidth: при взгляде вдоль полосы с малой высоты сходящиеся линии иначе
      // размываются в серое (осевая, кромки и «зебра» вдали пропадают); вдоль полосы фильтр полный
      vec2 dtt = vec2(dFdx(vR.y), dFdy(vR.y));
      fw.y = max(min(fw.y, max(abs(dtt.x), abs(dtt.y)) * 0.55 + min(abs(dtt.x), abs(dtt.y)) * 0.5), 0.002);
      float hw = w * 0.5, at = abs(t);
      bool e2 = s > L * 0.5;
      float sg = e2 ? -1. : 1.;
      float sl = e2 ? L - s : s, tl = t * sg;
      float code = e2 ? vE.y : vE.x;
      float lt = floor(mod(code + 0.5, 10.));
      float white = 0., yellow = 0.;
      float dist = length(uCamPos - vW);
      bool runway = at < hw && s > 0. && s < L;
      if (runway) {
        // боковые линии
        if (w >= 29.) white += boxc(at, hw - 0.9, hw + 0.05, fw.y);
        else white += boxc(at, hw - 0.45, hw + 0.05, fw.y);
        // порог: «зебра» из N полос
        float N = w < 20. ? 4. : w < 26. ? 6. : w < 35. ? 8. : w < 50. ? 12. : 16.;
        float A = min(hw - 3., 27.), sw = A / N;
        white += boxc(sl, 6., 36., fw.x) * train(at - sw, 2. * sw, sw, fw.y) * boxc(at, sw, A, fw.y);
        // номер полосы: буква ближе к порогу, цифры за ней
        float gh = w >= 25. ? 9. : 6., gw = w >= 40. ? 4.4 : w >= 25. ? 3.8 : 2.8;
        float numS = 48. + (lt > 0.5 ? gh + 3. : 0.);
        if (sl > 47. && sl < numS + gh + 1.) {
          vec2 dsx = dFdx(vR.xy), dsy = dFdy(vR.xy);
          float r = -tl;                                         // вправо для пилота
          vec2 gx = vec2(-sg * dsx.y, sg * dsx.x), gy = vec2(-sg * dsy.y, sg * dsy.x);
          if (sl < numS) {
            if (lt > 0.5) white += glyph(9. + lt, vec2(r / gw + 0.5, (sl - 48.) / gh), gx / vec2(gw, gh), gy / vec2(gw, gh));
          } else {
            float d1 = floor((code + 0.5) / 100.), d2 = floor(mod(code + 0.5, 100.) / 10.);
            float c = gw * 0.5 + 0.55;
            if (r < 0.) white += glyph(d1, vec2((r + c) / gw + 0.5, (sl - numS) / gh), gx / vec2(gw, gh), gy / vec2(gw, gh));
            else white += glyph(d2, vec2((r - c) / gw + 0.5, (sl - numS) / gh), gx / vec2(gw, gh), gy / vec2(gw, gh));
          }
        }
        // осевая: 30 м линия, 20 м разрыв
        float l1 = floor(mod(vE.x + 0.5, 10.)), l2 = floor(mod(vE.y + 0.5, 10.));
        float c1 = 48. + gh + 12. + (l1 > 0.5 ? gh + 3. : 0.), c2 = 48. + gh + 12. + (l2 > 0.5 ? gh + 3. : 0.);
        float cw = w >= 40. ? 0.9 : 0.45;
        white += boxc(t, -cw * 0.5, cw * 0.5, fw.y) * train(s - c1, 50., 30., fw.x) * boxc(s, c1, L - c2, fw.x);
        // знак точки прицеливания и зона приземления
        float apS = L >= 2400. ? 400. : L >= 1200. ? 300. : L >= 800. ? 250. : 150.;
        float apL = L >= 2400. ? 60. : L >= 1200. ? 45. : 30.;
        float apW = L >= 2400. ? 10. : L >= 1200. ? 6. : 4.;
        float apI = min(L >= 1200. ? 9. : 3., hw * 0.4);
        white += boxc(sl, apS, apS + apL, fw.x) * boxc(at, apI, apI + apW, fw.y);
        float nP = L >= 2400. ? 6. : L >= 1500. ? 4. : L >= 1200. ? 3. : L >= 900. ? 2. : 1.;
        float k = floor(sl / 150.), o = sl - k * 150.;
        if (k >= 1. && k <= nP && abs(k * 150. - apS) > 50.) {
          float cnt = k < 2.5 ? 3. : k < 4.5 ? 2. : 1.;
          white += boxc(o, 0., 22.5, fw.x) * train(at - apI, 3.3, 1.8, fw.y) * boxc(at, apI, apI + cnt * 3.3 - 1.5, fw.y);
        }
      } else if (at < hw && (s <= 0. || s >= L)) {
        // концевая полоса безопасности: жёлтые «галочки» остриём к полосе
        float bl = s <= 0. ? -s : s - L;
        yellow = train(bl - at - 2., 30., 1.3, fw.x + fw.y) * step(1.5, bl);
      }
      // ---- покрытие ----
      vec2 p = vW.xz;
      float pix = max(fw.x, fw.y);
      float kd = clamp(1.6 - pix * 2.2, 0., 1.);          // мелкое зерно гаснет, когда пиксель больше ~0.7 м
      bool conc = vE.z > 0.5;
      float seed = vE.w;
      vec3 c;
      float m1 = vnoise(p / 85. + seed * 7.);
      if (conc) {
        c = vec3(0.6, 0.595, 0.565);
        vec2 sid = floor(vec2(s / 7.5, t / 7.5));
        float sh = hash12(sid + seed * 17.);
        c *= mix(1., 0.965 + 0.06 * sh, clamp(1.5 - pix, 0., 1.));
        float jn = max(train(s - 0.04, 7.5, 0.08, fw.x), train(t - 0.04, 7.5, 0.08, fw.y));
        c *= 1. - 0.22 * jn;
      } else {
        c = vec3(0.3, 0.302, 0.305);
        // полосы укладки асфальта (по 5 м поперёк) и заплатки
        float lane = hash12(vec2(floor(t / 5. + 0.5), seed * 31.));
        c *= mix(1., 0.95 + 0.08 * lane, clamp(2.5 - fw.y, 0., 1.));
        vec2 pc = vec2(s / 26., t / 7. + 0.5); vec2 pid = floor(pc), pf = fract(pc);
        float ph = hash12(pid + seed * 3.);
        if (ph > 0.84 && at < hw) {
          vec2 a0 = vec2(0.1 + 0.3 * fract(ph * 7.1), 0.15), a1 = vec2(0.55 + 0.4 * fract(ph * 13.7), 0.85);
          float in1 = boxc(pf.x * 26., a0.x * 26., a1.x * 26., fw.x) * boxc(pf.y * 7., a0.y * 7., a1.y * 7., fw.y);
          c *= 1. + in1 * (fract(ph * 31.) > 0.5 ? 0.12 : -0.1) * kd;
        }
      }
      #ifdef HQ
      if (kd > 0.) {
        float g = texture2D(tNoise, p / 2.7).r * 0.55 + texture2D(tNoise, p / 0.83 + 0.3).r * 0.45;
        c *= mix(1., 0.86 + 0.28 * g, kd * (conc ? 0.6 : 1.));
        // заливка трещин битумом («змейки»)
        if (!conc) { float cr = abs(vnoise(p * 0.21 + seed * 9.) - 0.5); c *= 1. - 0.2 * kd * (1. - smoothstep(0.002, 0.006 + pix * 0.01, cr)) * smoothstep(0.62, 0.72, vnoise(p * 0.03)); }
      }
      #endif
      c *= 0.94 + 0.1 * m1;
      // следы резины в зонах приземления: две колеи основных стоек и след носовой
      float tz = smoothstep(140., 330., sl) * (1. - smoothstep(650., 1150., sl)) * step(900., L);
      float streak = mix(0.5, vnoise(vec2(t * 1.6, s * 0.011 + seed * 5.)), clamp(1.2 - fw.y * 1.5, 0., 1.));
      float track = smoothstep(1.2, 3.2, at) * (1. - smoothstep(7.5, 11., at));
      float rub = tz * (track * (0.45 + 0.55 * streak) + 0.3 * (1. - smoothstep(0., 1.6, at)) + 0.12);
      rub += 0.07 * (1. - smoothstep(0., hw * 0.7, at)) * step(0., s) * step(s, L);
      c *= 1. - clamp(rub * (conc ? 0.62 : 0.45), 0., 0.7);
      // плечи — светлее и без разметки
      if (at > hw) c = mix(c, vec3(0.31, 0.31, 0.3) * (0.9 + 0.2 * m1), conc ? 0.4 : 0.7);
      // краска: потёртая, под резиной темнее
      float paint = clamp(white, 0., 1.) * (0.86 + 0.14 * streak);
      c = mix(c, vec3(0.86, 0.86, 0.83) * (1. - clamp(rub, 0., 1.) * 0.6), paint);
      c = mix(c, vec3(0.86, 0.66, 0.15), clamp(yellow, 0., 1.) * 0.9);
      vec3 alb = pow(c, vec3(2.2));
      vec3 n = vec3(0., 1., 0.);
      vec3 lit = alb * (uSkyCol * 0.55 + uSunCol * max(uSunDir.y, 0.) * 0.95) + landingLight(vW, n) * alb * (2.2 + paint * 3.5);
      gl_FragColor = vec4(applyFog(pow(lit, vec3(1. / 2.2)), vW), 1.);
    }`;

  /* ---------- покрытие рулёжек и перронов: aP.x — 0 перрон (бетон плитами), 1 рулёжка асфальт, 2 рулёжка бетон; aP.y — угол плит ---------- */
  const PV_VS = (SH) => SH.LOGV + `
    attribute vec2 aP; varying vec3 vW; varying vec2 vP;
    void main(){ vP = aP; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
      #include <logdepthbuf_vertex>
    }`;
  const PV_FS = (SH) => SH.LOGF + SH.COMMON + BOXC + `
    uniform sampler2D tNoise;
    varying vec3 vW; varying vec2 vP;
    void main(){
      #include <logdepthbuf_fragment>
      vec2 p = vW.xz;
      float ca = cos(vP.y), sa = sin(vP.y);
      vec2 q = vec2(p.x * ca + p.y * sa, -p.x * sa + p.y * ca);
      vec2 fw = max(fwidth(q), vec2(0.002));
      float pix = max(fw.x, fw.y), kd = clamp(1.6 - pix * 2.2, 0., 1.);
      float m1 = vnoise(p / 70.);
      vec3 c;
      if (vP.x < 0.5 || vP.x > 1.5) {
        // бетонные плиты 5×5 м (у рулёжек 7.5 м), швы, плиты чуть разного тона, масляные пятна
        float S = vP.x < 0.5 ? 5. : 7.5;
        vec2 sid = floor(q / S);
        c = vec3(0.6, 0.595, 0.57) * mix(1., 0.94 + 0.1 * hash12(sid), clamp(1.5 - pix, 0., 1.));
        c *= 1. - 0.2 * max(train(q.x, S, 0.08, fw.x), train(q.y, S, 0.08, fw.y));
        if (vP.x < 0.5) { float oil = smoothstep(0.7, 0.85, vnoise(p / 3.2)) * smoothstep(0.55, 0.7, vnoise(p / 31. + 3.)); c *= 1. - 0.14 * oil * clamp(1.5 - pix, 0., 1.); }
      } else {
        c = vec3(0.27, 0.272, 0.275);
      }
      #ifdef HQ
      if (kd > 0.) { float g = texture2D(tNoise, p / 2.7).r * 0.55 + texture2D(tNoise, p / 0.83 + 0.3).r * 0.45; c *= mix(1., 0.86 + 0.28 * g, kd * 0.8); }
      #endif
      c *= 0.93 + 0.12 * m1;
      vec3 alb = pow(c, vec3(2.2));
      vec3 n = vec3(0., 1., 0.);
      vec3 lit = alb * (uSkyCol * 0.55 + uSunCol * max(uSunDir.y, 0.) * 0.95) + landingLight(vW, n) * alb * 2.2;
      // ночью перрон освещён мачтами: тёплые пятна
      if (vP.x < 0.5 && uNight > 0.01) lit += alb * vec3(1.0, 0.8, 0.55) * uNight * 1.6 * (0.35 + 0.65 * smoothstep(0.25, 0.75, vnoise(p / 55.))) * mix(1., uHdr, 0.5);
      gl_FragColor = vec4(applyFog(pow(lit, vec3(1. / 2.2)), vW), 1.);
    }`;

  /* ---------- разметка рулёжек и перронов: aM.x — метры вдоль, y — метры поперёк, z — тип, w — полуширина линии ----------
     типы: 0 жёлтая сплошная (ось), 1 двойная жёлтая у края (y от края внутрь), 2 место ожидания у полосы (2 сплошные + 2 прерывистые),
     3 белая, 4 красная, 5 белая прерывистая, 6 жёлтая прерывистая (усиленная ось перед местом ожидания) */
  const MK_VS = (SH) => SH.LOGV + `
    attribute vec4 aM; varying vec3 vW; varying vec4 vM;
    void main(){ vM = aM; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
      #include <logdepthbuf_vertex>
    }`;
  const MK_FS = (SH) => SH.LOGF + SH.COMMON + BOXC + `
    varying vec3 vW; varying vec4 vM;
    void main(){
      #include <logdepthbuf_fragment>
      float u = vM.x, v = vM.y, ty = floor(vM.z + 0.5), h = vM.w;
      vec2 fw = max(fwidth(vM.xy), vec2(0.002));
      float a; vec3 c = vec3(0.88, 0.68, 0.14);
      if (ty < 0.5) a = boxc(v, -h, h, fw.y);
      else if (ty < 1.5) a = boxc(v, 0.12, 0.3, fw.y) + boxc(v, 0.45, 0.63, fw.y);
      else if (ty < 2.5) a = boxc(v, 0., 0.3, fw.y) + boxc(v, 0.6, 0.9, fw.y) + (boxc(v, 1.2, 1.5, fw.y) + boxc(v, 1.8, 2.1, fw.y)) * train(u, 2., 1., fw.x);
      else if (ty < 3.5) { a = boxc(v, -h, h, fw.y); c = vec3(0.88, 0.88, 0.85); }
      else if (ty < 4.5) { a = boxc(v, -h, h, fw.y); c = vec3(0.72, 0.12, 0.1); }
      else if (ty < 5.5) { a = boxc(v, -h, h, fw.y) * train(u, 6., 3., fw.x); c = vec3(0.88, 0.88, 0.85); }
      else a = (boxc(v, -h, -h + 0.15, fw.y) + boxc(v, h - 0.15, h, fw.y)) * train(u, 3., 1.5, fw.x);
      a *= 0.85 + 0.15 * vnoise(vW.xz * 0.7);
      if (a < 0.01) discard;
      vec3 alb = pow(c, vec3(2.2));
      vec3 lit = alb * (uSkyCol * 0.55 + uSunCol * max(uSunDir.y, 0.) * 0.95) + landingLight(vW, vec3(0., 1., 0.)) * alb * 5.;
      gl_FragColor = vec4(applyFog(pow(lit, vec3(1. / 2.2)), vW), clamp(a, 0., 1.));
    }`;

  /* ---------- огни рулёжек: синие по краям, зелёные по оси, красные стоп-линии, мигающие жёлтые у мест ожидания ---------- */
  const TL_VS = (SH) => SH.LOGV + `
    attribute vec3 aCol; attribute vec2 aS;
    uniform float uNight; uniform float uScale; uniform float uTime;
    varying vec3 vCol; varying float vA;
    void main(){
      vec4 mv = viewMatrix * modelMatrix * vec4(position, 1.);
      float d = -mv.z;
      vCol = aCol;
      float fl = aS.y > 0.5 ? step(0.5, fract(uTime * 0.85 + aS.y * 0.5)) : 1.;   // aS.y: 1 и 2 — пара мигающих по очереди
      vA = mix(0.1, 1.0, uNight) * fl * smoothstep(9000., 4000., d);
      gl_PointSize = clamp(aS.x * uScale * (0.4 + uNight) * 900.0 / max(d, 1.0), 1.0, 18.0);
      gl_Position = projectionMatrix * mv;
      #include <logdepthbuf_vertex>
    }`;
  const TL_FS = (SH) => SH.LOGF + `
    varying vec3 vCol; varying float vA;
    void main(){
      #include <logdepthbuf_fragment>
      vec2 c = gl_PointCoord - 0.5; float r = length(c);
      float a = pow(smoothstep(0.5, 0.0, r), 1.6) * vA;
      if (a < 0.01) discard;
      gl_FragColor = vec4(vCol * (1.0 + 2.0 * smoothstep(0.25, 0.0, r)), a);
    }`;

  /* ---------- предметы: вышка, ветроуказатели, коробки знаков и огней. aC — цвет, aG: x — стекло (1), огонь (2), полоса конуса (3); y — высота над точкой крепления ---------- */
  const OB_VS = (SH) => SH.LOGV + `
    attribute vec3 aC; attribute vec4 aG;
    uniform vec2 uWind; uniform float uTime;
    varying vec3 vW; varying vec3 vN; varying vec3 vC; varying float vG;
    void main(){
      vec3 p = position; vec3 nn = normal;
      if (aG.x > 2.5) {
        // конус ветроуказателя: поворот вокруг шеста по ветру и провисание при слабом ветре
        vec3 piv = vec3(aG.y, aG.z, aG.w);
        vec3 r = p - piv;                         // в покое конус смотрит вдоль +x
        float sag = (1. - uWind.y) * 1.25;
        float fl = sin(uTime * 7. + r.x * 1.3 + piv.x) * 0.06 * uWind.y * r.x;
        float ca = cos(uWind.x), sa = sin(uWind.x);
        float cs = cos(sag), ss = sin(sag);
        vec3 q = vec3(r.x * cs + r.y * ss, -r.x * ss + r.y * cs, r.z + fl);
        p = piv + vec3(q.x * ca - q.z * sa, q.y, q.x * sa + q.z * ca);
        nn = vec3(nn.x * ca - nn.z * sa, nn.y, nn.x * sa + nn.z * ca);
      }
      vC = aC; vG = aG.x; vN = nn;
      vec4 w = modelMatrix * vec4(p, 1.); vW = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
      #include <logdepthbuf_vertex>
    }`;
  const OB_FS = (SH) => SH.LOGF + SH.COMMON + `
    varying vec3 vW; varying vec3 vN; varying vec3 vC; varying float vG;
    void main(){
      #include <logdepthbuf_fragment>
      vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
      vec3 base = pow(vC, vec3(2.2));
      vec3 col = base * (uSkyCol * (0.55 + 0.45 * n.y) * 0.75 + uSunCol * max(dot(n, uSunDir), 0.) * 0.95 + uGroundCol * 0.15);
      if (vG > 0.5 && vG < 1.5) {
        // стекло вышки: отражение неба и блик, ночью — тусклый зелёный свет пультов
        vec3 V = normalize(uCamPos - vW); vec3 R = reflect(-V, n);
        float fr = 0.1 + 0.9 * pow(1. - max(dot(V, n), 0.), 4.);
        vec3 env = mix(uGroundCol * 0.5 + uFogCol * 0.3, uSkyCol * 1.2, clamp(R.y * 2. + 0.5, 0., 1.));
        col = mix(base * uSkyCol * 0.3, env, fr) + uSunCol * pow(max(dot(R, uSunDir), 0.), 200.) * 5. * (1. - uNight);
        col += vec3(0.35, 0.6, 0.45) * uNight * 0.35 * uHdr;
      } else if (vG > 1.5 && vG < 2.5) col = mix(col, base * 2.5 * uHdr, uNight);     // заградительный огонь
      else if (vG > 3.5 && vG < 4.5) {
        // стекло огня полосы днём: светлое, с бликом; ночью светится (вспышки дают точки огней в world.js)
        vec3 V = normalize(uCamPos - vW);
        col = base * (0.55 + 0.6 * uSkyCol) + uSunCol * pow(max(dot(reflect(-V, n), uSunDir), 0.), 30.) * 1.5 * (1. - uNight);
        col = mix(col, base * 3. * uHdr, uNight);
      }
      col += landingLight(vW, n) * base * 1.5;
      gl_FragColor = vec4(applyFog(pow(col, vec3(1. / 2.2)), vW), 1.);
    }`;

  /* ---------- знаки у рулёжек: коробка, на лицевой и задней стороне — надпись из атласа; ночью светятся ---------- */
  const SG_VS = (SH) => SH.LOGV + `
    attribute vec4 iP; attribute vec3 iS; attribute vec4 iU;
    varying vec3 vW; varying vec3 vN; varying vec2 vUv; varying float vFace; varying vec2 vL;
    void main(){
      float c = cos(iP.w), s = sin(iP.w);
      vL = vec2(position.x * iS.x, position.y * iS.y);
      vec3 p = position * vec3(iS.x, iS.y, iS.z);
      vec3 w = vec3(iP.x + p.x * c - p.z * s, iP.y + p.y, iP.z + p.x * s + p.z * c);
      vN = vec3(normal.x * c - normal.z * s, normal.y, normal.x * s + normal.z * c);
      vFace = abs(normal.z) > 0.5 ? 1. : 0.;
      vec2 o = normal.z > 0. ? iU.xy : iU.zw;
      float ux = normal.z > 0. ? uv.x : 1. - uv.x;
      vUv = o + vec2(ux * 0.125, clamp((position.y * iS.y - 0.35) / (iS.y - 0.35), 0., 1.) * 0.0625);
      vW = w;
      gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
      #include <logdepthbuf_vertex>
    }`;
  const SG_FS = (SH) => SH.LOGF + SH.COMMON + `
    uniform sampler2D tSign;
    varying vec3 vW; varying vec3 vN; varying vec2 vUv; varying float vFace; varying vec2 vL;
    void main(){
      #include <logdepthbuf_fragment>
      vec3 n = normalize(vN);
      float face = vFace;
      if (vL.y < 0.35) { if (abs(abs(vL.x) - 0.3) > 0.05) discard; face = 0.; }   // две ножки под щитом
      vec3 base = face > 0.5 ? pow(texture2D(tSign, vUv).rgb, vec3(2.2)) : vec3(0.05);
      vec3 col = base * (uSkyCol * 0.7 + uSunCol * max(dot(n, uSunDir), 0.) * 0.9 + 0.02);
      col += base * face * uNight * 0.9 * uHdr;
      gl_FragColor = vec4(applyFog(pow(col, vec3(1. / 2.2)), vW), 1.);
    }`;

  /* ---------- ограда аэродрома: столбы через 3 м, сетка-рабица вблизи, колючая проволока сверху ---------- */
  const FN_VS = (SH) => SH.LOGV + `
    attribute vec2 aE; varying vec3 vW; varying vec2 vE; varying vec3 vN;
    void main(){ vE = aE; vN = normal; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
      #include <logdepthbuf_vertex>
    }`;
  const FN_FS = (SH) => SH.LOGF + SH.COMMON + BOXC + `
    varying vec3 vW; varying vec2 vE; varying vec3 vN;
    void main(){
      #include <logdepthbuf_fragment>
      float u = vE.x, y = vE.y;
      vec2 fw = max(fwidth(vE), vec2(0.001));
      float post = train(u, 3., 0.09, fw.x);
      float wire = boxc(y, 2.42, 2.47, fw.y) + boxc(y, 2.62, 2.66, fw.y) + boxc(y, 0.0, 0.05, fw.y) + boxc(y, 2.0, 2.05, fw.y);
      // ромбы рабицы: вблизи — проволока, дальше — полупрозрачная сетка (решето пикселей)
      float m1 = train(u + y, 0.12, 0.012, fw.x + fw.y), m2 = train(u - y, 0.12, 0.012, fw.x + fw.y);
      float mesh = step(y, 2.05) * clamp(m1 + m2, 0., 1.);
      float a = max(max(post, wire), mesh);
      float bayer = fract(dot(floor(gl_FragCoord.xy), vec2(0.5, 0.25)) + fract(gl_FragCoord.y * 0.5) * 0.5);
      if (a < bayer * 0.98 + 0.01) discard;
      vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
      vec3 c = pow(post > 0.5 ? vec3(0.42, 0.43, 0.44) : vec3(0.55, 0.56, 0.57), vec3(2.2));
      vec3 col = c * (uSkyCol * 0.7 + uSunCol * max(abs(dot(n, uSunDir)), 0.2) * 0.9 + uGroundCol * 0.15) + landingLight(vW, n) * c;
      gl_FragColor = vec4(applyFog(pow(col, vec3(1. / 2.2)), vW), 1.);
    }`;

  /* ---------- вспомогательное ---------- */
  function pip(x, z, r) {
    let ins = false;
    const n = r.length / 2;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = r[i * 2], zi = r[i * 2 + 1], xj = r[j * 2], zj = r[j * 2 + 1];
      if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi + 1e-12) + xi) ins = !ins;
    }
    return ins;
  }
  function segD(px, pz, ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
    let t = L2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / L2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return hyp(px - ax - dx * t, pz - az - dz * t);
  }
  /* сетка многоугольников (перроны): есть ли точка внутри */
  class PolyGrid {
    constructor(polys, C) {
      this.C = C; this.m = new Map(); this.p = polys;
      polys.forEach((rings, i) => {
        const o = rings[0]; let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
        for (let k = 0; k < o.length; k += 2) { x0 = Math.min(x0, o[k]); x1 = Math.max(x1, o[k]); z0 = Math.min(z0, o[k + 1]); z1 = Math.max(z1, o[k + 1]); }
        rings.bb = [x0, z0, x1, z1];
        for (let gx = Math.floor(x0 / C); gx <= Math.floor(x1 / C); gx++) for (let gz = Math.floor(z0 / C); gz <= Math.floor(z1 / C); gz++) {
          const k = gx * 73856093 ^ gz * 19349663; let l = this.m.get(k); if (!l) this.m.set(k, (l = [])); l.push(i);
        }
      });
    }
    inside(x, z) {
      const l = this.m.get(Math.floor(x / this.C) * 73856093 ^ Math.floor(z / this.C) * 19349663);
      if (!l) return false;
      for (const i of l) {
        const rings = this.p[i], b = rings.bb;
        if (x < b[0] || x > b[2] || z < b[1] || z > b[3] || !pip(x, z, rings[0])) continue;
        let hole = false;
        for (let h = 1; h < rings.length; h++) if (pip(x, z, rings[h])) { hole = true; break; }
        if (!hole) return true;
      }
      return false;
    }
  }
  /* сетка отрезков осей рулёжек: насколько точка внутри покрытия какой-нибудь рулёжки */
  class SegGrid {
    constructor(C) { this.C = C; this.m = new Map(); this.s = []; }
    add(ax, az, bx, bz, hw, id, cum) {
      const i = this.s.length; this.s.push([ax, az, bx, bz, hw, id, cum]);
      const C = this.C, m = hw + 2;
      for (let gx = Math.floor((Math.min(ax, bx) - m) / C); gx <= Math.floor((Math.max(ax, bx) + m) / C); gx++)
        for (let gz = Math.floor((Math.min(az, bz) - m) / C); gz <= Math.floor((Math.max(az, bz) + m) / C); gz++) {
          const k = gx * 73856093 ^ gz * 19349663; let l = this.m.get(k); if (!l) this.m.set(k, (l = [])); l.push(i);
        }
    }
    /* наименьшее (расстояние до оси − полуширина); self — номер своей рулёжки и метры вдоль неё, чтобы не считать соседние куски себя */
    clear(x, z, selfId, selfCum, selfR) {
      const l = this.m.get(Math.floor(x / this.C) * 73856093 ^ Math.floor(z / this.C) * 19349663);
      let best = 1e9;
      if (!l) return best;
      for (const i of l) {
        const q = this.s[i];
        if (q[5] === selfId && Math.abs(q[6] - selfCum) < selfR) continue;
        const d = segD(x, z, q[0], q[1], q[2], q[3]) - q[4];
        if (d < best) best = d;
      }
      return best;
    }
  }
  const rgb = (c) => [c[0], c[1], c[2]];

  /* накопитель вершин с произвольными атрибутами */
  class Buf {
    constructor(spec) { this.spec = spec; this.a = {}; for (const k in spec) this.a[k] = []; this.idx = []; this.n = 0; }
    v(attrs) { for (const k in this.spec) { const v = attrs[k]; const A = this.a[k]; for (let i = 0; i < this.spec[k]; i++) A.push(v[i]); } return this.n++; }
    quad(a, b, c, d) { this.idx.push(a, b, c, a, c, d); }
    geo() {
      if (!this.n) return null;
      const g = new THREE.BufferGeometry();
      for (const k in this.spec) g.setAttribute(k, new THREE.Float32BufferAttribute(this.a[k], this.spec[k]));
      g.setIndex(this.n < 65536 ? new THREE.Uint16BufferAttribute(this.idx, 1) : new THREE.Uint32BufferAttribute(this.idx, 1));
      g.computeBoundingSphere();
      this.a = null; this.idx = null;
      return g;
    }
  }

  /* атлас цифр и букв номеров полос: 16 клеток 64×128, белым по чёрному */
  function glyphTexture(renderer) {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 128);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const chars = '0123456789LCR';
    for (let i = 0; i < chars.length; i++) {
      g.save();
      g.font = 'bold 128px "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
      const m = g.measureText(chars[i]);
      const sx = Math.min(1, 50 / Math.max(m.width, 1));
      g.translate(i * 64 + 32, 66); g.scale(sx * 1.0, 1.02);
      g.fillText(chars[i], 0, 0);
      g.restore();
    }
    const t = new THREE.CanvasTexture(c);
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    t.minFilter = THREE.LinearMipmapLinearFilter;
    return t;
  }
  /* плиточный шум 128×128 для зерна покрытия */
  function noiseTexture(renderer) {
    const N = 128, d = new Uint8Array(N * N * 4);
    const h = (x, y, f) => { const v = Math.sin(((x % f + f) % f) * 127.1 + ((y % f + f) % f) * 311.7 + f * 17.3) * 43758.5453; return v - Math.floor(v); };
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let v = 0;
      for (const [f, a] of [[16, 0.35], [32, 0.3], [64, 0.2], [128, 0.15]]) {
        const fx = x / N * f, fy = y / N * f, ix = Math.floor(fx), iy = Math.floor(fy); let tx = fx - ix, ty = fy - iy;
        tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
        const a0 = h(ix, iy, f), a1 = h(ix + 1, iy, f), b0 = h(ix, iy + 1, f), b1 = h(ix + 1, iy + 1, f);
        v += a * (a0 + (a1 - a0) * tx + (b0 - a0 + (a0 - a1 - b0 + b1) * tx) * ty);
      }
      const c = Math.max(0, Math.min(255, Math.round((v - 0.5) * 2.2 * 255 + 128)));
      const i = (y * N + x) * 4; d[i] = d[i + 1] = d[i + 2] = c; d[i + 3] = 255;
    }
    const t = new THREE.DataTexture(d, N, N);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); t.needsUpdate = true;
    return t;
  }

  /* атлас знаков: 128 мест 256×64 (8 в ряд, 16 рядов) */
  class SignAtlas {
    constructor() {
      this.c = document.createElement('canvas'); this.c.width = 2048; this.c.height = 1024;
      this.g = this.c.getContext('2d'); this.map = new Map(); this.n = 0;
      this.g.fillStyle = '#111'; this.g.fillRect(0, 0, 2048, 1024);
    }
    /* kind: 'loc' — чёрный с жёлтой буквой, 'dir' — жёлтый с чёрным, 'hold' — красный с белым */
    slot(kind, text) {
      const key = kind + ':' + text;
      if (this.map.has(key)) return this.map.get(key);
      if (this.n >= 128) return null;
      const i = this.n++, x = (i % 8) * 256, y = Math.floor(i / 8) * 64, g = this.g;
      const bg = kind === 'loc' ? '#151515' : kind === 'dir' ? '#f2c21a' : '#c4141a', fg = kind === 'loc' ? '#f2c21a' : kind === 'dir' ? '#111' : '#fff';
      // ширина знака в метрах (высота 1 м); в атласе место всегда 256×64 — рисуем растянутым по ширине знака
      const wS = Math.max(1.2, Math.min(4.6, 0.55 + text.length * 0.62)), W = 64 * wS;
      g.save(); g.translate(x, y); g.scale(256 / W, 1);
      g.fillStyle = bg; g.fillRect(1, 1, W - 2, 62);
      if (kind === 'loc') { g.strokeStyle = fg; g.lineWidth = 3; g.strokeRect(6, 6, W - 12, 52); }
      if (kind === 'hold') { g.strokeStyle = '#111'; g.lineWidth = 3; g.strokeRect(3, 3, W - 6, 58); }
      g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = 'bold 44px "Arial Narrow", Arial, sans-serif';
      const m = g.measureText(text), sx = Math.min(1, (W - 16) / Math.max(1, m.width));
      g.translate(W / 2, 34); g.scale(sx, 1); g.fillText(text, 0, 0);
      g.restore();
      const r = { u: (i % 8) * 0.125, v: 1 - (Math.floor(i / 8) + 1) / 16, w: wS };
      this.map.set(key, r);
      return r;
    }
  }

  /* единичная коробка с uv: x, z от -0.5 до 0.5, y от 0 до 1 */
  function boxGeo() {
    const P = [], N = [], U = [], I = [];
    const f = (pts, n) => { const b = P.length / 3; for (const q of pts) { P.push(q[0], q[1], q[2]); N.push(n[0], n[1], n[2]); U.push(q[3], q[4]); } I.push(b, b + 1, b + 2, b, b + 2, b + 3); };
    f([[-0.5, 0, 0.5, 0, 0], [0.5, 0, 0.5, 1, 0], [0.5, 1, 0.5, 1, 1], [-0.5, 1, 0.5, 0, 1]], [0, 0, 1]);
    f([[0.5, 0, -0.5, 0, 0], [-0.5, 0, -0.5, 1, 0], [-0.5, 1, -0.5, 1, 1], [0.5, 1, -0.5, 0, 1]], [0, 0, -1]);
    f([[0.5, 0, 0.5, 0, 0], [0.5, 0, -0.5, 0, 0], [0.5, 1, -0.5, 0, 0], [0.5, 1, 0.5, 0, 0]], [1, 0, 0]);
    f([[-0.5, 0, -0.5, 0, 0], [-0.5, 0, 0.5, 0, 0], [-0.5, 1, 0.5, 0, 0], [-0.5, 1, -0.5, 0, 0]], [-1, 0, 0]);
    f([[-0.5, 1, 0.5, 0, 0], [0.5, 1, 0.5, 0, 0], [0.5, 1, -0.5, 0, 0], [-0.5, 1, -0.5, 0, 0]], [0, 1, 0]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    g.setIndex(I);
    return g;
  }

  /* ---------- система аэропортов города ---------- */
  class AirportSys {
    constructor(W) {
      this.W = W;
      this.SH = World.SH;
      this.Q = W.qLevel;
      this.on = true;
      this.group = new THREE.Group(); this.group.name = 'airports';
      W.scene.add(this.group);
      this.aps = [];             // по аэропорту: { icao, cx, cz, R, parts: {pave, mark, light, sign, obj, fence} }
      this.jobs = [];
      this.noise = noiseTexture(W.renderer);
      this.U = W.U;
      this.defs = this.Q >= 1 ? { HQ: 1 } : {};
      this.windU = { value: new THREE.Vector2(0, 0.3) };
      this.buildRunways();
      this.makeMats();
      this.loadDetail();
    }

    /* все материалы сразу и по невидимой сетке на каждый: world.prewarm (renderer.compile) соберёт их шейдеры
       за экраном загрузки, а не рывком посреди полёта, когда рулёжки или знаки впервые попадут в кадр */
    makeMats() {
      const SH = this.SH, U = this.U;
      const D = { extensions: { derivatives: true }, side: THREE.DoubleSide };
      this.pvMat = new THREE.ShaderMaterial(Object.assign({ uniforms: Object.assign({ tNoise: { value: this.noise } }, U), vertexShader: PV_VS(SH), fragmentShader: PV_FS(SH), defines: this.defs }, D));
      this.mkMat = new THREE.ShaderMaterial(Object.assign({ uniforms: U, vertexShader: MK_VS(SH), fragmentShader: MK_FS(SH), transparent: true, depthWrite: false }, D));
      this.tlMat = new THREE.ShaderMaterial({ uniforms: { uNight: U.uNight, uTime: U.uTime, uScale: { value: 1 } }, vertexShader: TL_VS(SH), fragmentShader: TL_FS(SH), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      if (this.Q >= 1) this.sgMat = new THREE.ShaderMaterial({ uniforms: Object.assign({ tSign: { value: null } }, U), vertexShader: SG_VS(SH), fragmentShader: SG_FS(SH) });
      this.obMat = new THREE.ShaderMaterial({ uniforms: Object.assign({ uWind: this.windU }, U), vertexShader: OB_VS(SH), fragmentShader: OB_FS(SH), side: THREE.DoubleSide });
      if (this.Q >= 2) this.fnMat = new THREE.ShaderMaterial(Object.assign({ uniforms: U, vertexShader: FN_VS(SH), fragmentShader: FN_FS(SH) }, D));
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1e4, 0, 1, -1e4, 0, 0, -1e4, 1], 3));
      this.warm = new THREE.Group(); this.warm.name = 'airport shaders';
      for (const m of [this.pvMat, this.mkMat, this.sgMat, this.obMat, this.fnMat]) if (m) { const o = new THREE.Mesh(g, m); o.visible = false; this.warm.add(o); }
      const pt = new THREE.Points(g, this.tlMat); pt.visible = false; this.warm.add(pt);
      this.group.add(this.warm);
    }

    /* все полосы города — одна сетка с процедурной разметкой */
    buildRunways() {
      const W = this.W, B = new Buf({ position: 3, aR: 4, aE: 4 });
      const code = (id) => {
        const m = /^(\d{1,2})([LCR]?)$/.exec(id || '');
        if (!m) return 0;
        const n = parseInt(m[1], 10);
        return Math.floor(n / 10) * 100 + (n % 10) * 10 + ({ L: 1, C: 2, R: 3 }[m[2]] || 0);
      };
      this.rwList = [];
      let ri = 0;
      for (const icao in W.airports) {
        const A = W.airports[icao];
        const aero = this.aero && this.aero[icao];
        let rk = 0;
        for (const rw of A.runways.slice().sort((p, q) => q.len - p.len)) {
          let e1 = null, e2 = null;
          for (const id in A.ends) { const e = A.ends[id]; if (e.rw === rw) { if (Math.abs(e.x - rw.x1) < 0.5 && Math.abs(e.z - rw.z1) < 0.5) e1 = e; else e2 = e; } }
          if (!e1 || !e2) continue;
          const L = rw.len, w = rw.w, ux = rw.ux, uz = rw.uz, lx = uz, lz = -ux;   // l — влево для пилота на торце 1
          const pad = L >= 2400 ? 60 : L >= 1200 ? 30 : 0;
          const padOk = (e, sgn) => { if (!pad) return 0; for (const d of [15, pad - 5]) for (const k of [-0.45, 0, 0.45]) { const x = e.x - e.ux * d + lx * k * w, z = e.z - e.uz * d + lz * k * w; if (W.isWater(x, z)) return 0; } return pad; };
          const p1 = padOk(e1), p2 = padOk(e2);
          const sh = w >= 44 ? 7.5 : Math.max(2.5, w * 0.1 + 0.5);
          const surf = (this.surf && this.surf[icao] && this.surf[icao][rw.ref]) || '';
          const conc = /concrete|beton|бетон/i.test(surf) || (W.cityId === 'moscow' && !surf) ? 1 : 0;
          const seed = ((ri++ * 0.618034) % 1);
          const s0 = -p1, s1 = L + p2, nSeg = Math.max(1, Math.ceil((s1 - s0) / 150));
          const E = [code(e1.ident), code(e2.ident), conc, seed];
          // полоса — выше плеч и рулёжек; у пересекающихся полос сверху более длинная
          const H = w / 2 + sh, y = 0.06 + 0.006 * Math.max(0, 6 - rk++);
          let prev = null;
          for (let i = 0; i <= nSeg; i++) {
            const s = s0 + (s1 - s0) * i / nSeg;
            const x = rw.x1 + ux * s, z = rw.z1 + uz * s;
            const a = B.v({ position: [x + lx * w / 2, y, z + lz * w / 2], aR: [s, w / 2, L, w], aE: E });
            const b = B.v({ position: [x - lx * w / 2, y, z - lz * w / 2], aR: [s, -w / 2, L, w], aE: E });
            if (prev) B.quad(prev[0], prev[1], b, a);
            prev = [a, b];
          }
          // плечи: одна широкая лента ниже рулёжек (0.033 м), под полосой не видна
          prev = null;
          for (let i = 0; i <= nSeg; i++) {
            const s = Math.max(0, Math.min(L, s0 + (s1 - s0) * i / nSeg));
            const x = rw.x1 + ux * s, z = rw.z1 + uz * s;
            const a = B.v({ position: [x + lx * H, 0.033, z + lz * H], aR: [s, H, L, w], aE: E });
            const b = B.v({ position: [x - lx * H, 0.033, z - lz * H], aR: [s, -H, L, w], aE: E });
            if (prev) B.quad(prev[0], prev[1], b, a);
            prev = [a, b];
          }
          this.rwList.push({ rw, e1, e2, icao, conc, L, w, pad1: p1, pad2: p2 });
        }
      }
      const geo = B.geo();
      if (!geo) return;
      this.glyph = glyphTexture(W.renderer);
      const SH = this.SH;
      this.rwMat = new THREE.ShaderMaterial({
        uniforms: Object.assign({ tGlyph: { value: this.glyph }, tNoise: { value: this.noise } }, this.U),
        vertexShader: RW_VS(SH), fragmentShader: RW_FS(SH), defines: this.defs,
        extensions: { derivatives: true, shaderTextureLOD: true },
      });
      this.rwMat.side = THREE.DoubleSide;
      const m = new THREE.Mesh(geo, this.rwMat);
      m.renderOrder = 1; m.frustumCulled = true; m.name = 'runways';
      this.group.add(m);
      this.rwMesh = m;
    }

    /* рулёжки и перроны: данные data/<город>_aero.js (если их нет — только полосы) */
    loadDetail() {
      const W = this.W, id = W.cityId;
      const go = () => {
        if (this.dead) return;
        const D = window.CITY_AERO && window.CITY_AERO[id];
        this.data = D ? D.airports : {};
        this.surf = {}; for (const k in this.data) this.surf[k] = this.data[k].surf || {};
        // покрытие полос стало известно: обновим флаг бетона
        if (this.rwMesh && D) this.refreshSurface();
        for (const icao in W.airports) this.planAirport(icao);
        this.pump();
      };
      if (window.CITY_AERO && window.CITY_AERO[id]) { setTimeout(go, 0); return; }
      loadScript('data/' + id + '_aero.js').then(go, () => { console.warn('Нет данных о рулёжках', id); go(); });
    }

    refreshSurface() {
      const a = this.rwMesh.geometry.attributes.aE, W = this.W;
      let v = 0;
      for (const r of this.rwList) {
        const surf = (this.surf[r.icao] && this.surf[r.icao][r.rw.ref]) || '';
        const conc = /concrete|beton|бетон/i.test(surf) || (W.cityId === 'moscow' && !surf) ? 1 : 0;
        r.conc = conc;
        const nSeg = Math.max(1, Math.ceil((r.L + r.pad1 + r.pad2) / 150));
        for (let i = 0; i < (nSeg + 1) * 4; i++) a.setZ(v + i, conc);
        v += (nSeg + 1) * 4;
      }
      a.needsUpdate = true;
    }

    /* очередь работ: по кусочку между кадрами (если в мире есть общая очередь — через неё) */
    tick() { return performance.now() > this.dl; }
    /* шаг постройки — генератор: работает до 2.5 мс и уступает кадр (yield); true — шаг закончен */
    runJob(j) {
      const t = performance.now();
      this.dl = t + 2.5;
      let done = true;
      try {
        if (!j.it) { const r = j.fn(); j.it = r && typeof r.next === 'function' ? r : null; }
        if (j.it) done = !!j.it.next().done;
      } catch (e) { console.warn('Аэропорт: деталь не построена', j.name, e); done = true; }
      const d = performance.now() - t, st = this.jobStat || (this.jobStat = { n: 0, ms: 0, max: 0, worst: '' });
      st.n++; st.ms += d; if (d > st.max) { st.max = +d.toFixed(2); st.worst = j.name; }
      if (d > 4) (st.slow || (st.slow = [])).push(j.name + ' ' + d.toFixed(1));
      return done;
    }
    pump() {
      if (this.pumping || this.dead) return;
      this.pumping = true;
      const bq = this.W.buildQueue;
      if (bq && bq.push) {
        // общая очередь мира: по заданию на аэропорт, оно выполняет следующий шаг и встаёт в очередь снова (порядок шагов важен)
        const per = new Map();
        for (const j of this.jobs) { if (!per.has(j.ap)) per.set(j.ap, []); per.get(j.ap).push(j); }
        this.jobs.length = 0;
        let left = per.size;
        if (!left) { this.pumping = false; return; }
        for (const [ap, list] of per) {
          const next = () => {
            if (this.dead) return;
            if (list.length && this.runJob(list[0])) list.shift();
            if (list.length) bq.push(next, -1, ap.cx, ap.cz); else if (--left === 0) this.pumping = false;
          };
          bq.push(next, -1, ap.cx, ap.cz);
        }
        return;
      }
      const step = () => {
        if (this.dead) return;
        const t0 = performance.now();
        while (this.jobs.length && performance.now() - t0 < 6) if (this.runJob(this.jobs[0])) this.jobs.shift();
        if (this.jobs.length) setTimeout(step, 0); else this.pumping = false;
      };
      setTimeout(step, 0);
    }

    planAirport(icao) {
      const W = this.W, A = W.airports[icao];
      const src = (W.data.airports || []).find((a) => a.icao === icao);
      const D = (this.data && this.data[icao]) || { taxi: [], apron: [], fence: [] };
      const rws = this.rwList.filter((r) => r.icao === icao);
      if (!rws.length) return;
      const maxL = Math.max(...rws.map((r) => r.L));
      const bb = src && src.bbox ? src.bbox : null;
      let cx = 0, cz = 0; for (const r of rws) { cx += (r.rw.x1 + r.rw.x2) / 2; cz += (r.rw.z1 + r.rw.z2) / 2; } cx /= rws.length; cz /= rws.length;
      const R = bb ? Math.max(hyp(bb[2] - bb[0], bb[3] - bb[1]) / 2, maxL / 2) : maxL / 2 + 1500;
      const ap = {
        icao, A, D, rws, maxL, cx: bb ? (bb[0] + bb[2]) / 2 : cx, cz: bb ? (bb[1] + bb[3]) / 2 : cz, R,
        big: maxL >= 2500, parts: {},
        ang: Math.atan2(rws[0].rw.uz, rws[0].rw.ux),
      };
      this.aps.push(ap);
      const J = (name, fn) => this.jobs.push({ ap, name: icao + ' ' + name, fn });
      J('taxi', () => this.prepTaxi(ap));
      J('pave', () => this.buildPave(ap));
      J('marks', () => this.buildMarks(ap));
      J('holds', () => this.buildHolds(ap));
      J('lights', () => this.buildLights(ap));
      if (this.Q >= 1) J('signs', () => this.buildSigns(ap));
      J('objects', () => this.buildObjects(ap));
      if (this.Q >= 2) J('fence', () => this.buildFence(ap));
    }

    /* ---- подготовка: рулёжки, разрезанные по перронам и полосам ---- */
    *prepTaxi(ap) {
      const D = ap.D;
      ap.aprons = (D.apron || []).filter((rings) => rings[0].length >= 6);
      ap.pg = new PolyGrid(ap.aprons, 120);
      ap.sg = new SegGrid(40);
      const defW = ap.big ? 23 : ap.maxL >= 1500 ? 18 : 12;
      ap.taxi = [];
      const TX = D.taxi || [];
      for (let id = 0; id < TX.length; id++) { if (this.tick()) yield;
        if ((id & 31) === 31 && this.tick()) yield;
        const t = TX[id], p = t[2]; if (p.length < 4) continue;
        const w = t[1] > 6 ? Math.min(t[1], 38) : defW;
        let cum = 0;
        const cumA = [0];
        for (let i = 2; i < p.length; i += 2) { const d = hyp(p[i] - p[i - 2], p[i + 1] - p[i - 1]); cum += d; cumA.push(cum); ap.sg.add(p[i - 2], p[i - 1], p[i], p[i + 1], w / 2, id, cum - d / 2); }
        ap.taxi.push({ id, ref: t[0], hw: w / 2, p, cum: cumA, len: cum });
      }
      // на полосе ли точка (с плечами)
      ap.onRw = (x, z, m) => {
        for (const r of ap.rws) {
          const dx = x - r.rw.x1, dz = z - r.rw.z1, s = dx * r.rw.ux + dz * r.rw.uz, t = dx * r.rw.uz - dz * r.rw.ux;
          if (s > -r.pad1 - 2 && s < r.L + r.pad2 + 2 && Math.abs(t) < r.w / 2 + m) return true;
        }
        return false;
      };
      // куски рулёжек: k — 0 вне перрона и полосы, 1 на перроне, 2 на полосе
      for (const tx of ap.taxi) { if (this.tick()) yield;
        const p = tx.p, pcs = [];
        for (let i = 0; i + 3 < p.length; i += 2) {
          const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3], L = hyp(bx - ax, bz - az);
          const n = Math.max(1, Math.ceil(L / 6));
          let prevK = -1, t0 = 0;
          for (let k = 0; k <= n; k++) {
            const t = k / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
            const kk = ap.onRw(x, z, 0.5) ? 2 : ap.pg.inside(x, z) ? 1 : 0;
            if (prevK === -1) { prevK = kk; continue; }
            if (kk !== prevK || k === n) {
              const t1 = kk !== prevK ? (k - 0.5) / n : 1;
              pcs.push({ i: i / 2, t0, t1, k: prevK, ax, az, bx, bz, c0: tx.cum[i / 2] + L * t0, c1: tx.cum[i / 2] + L * t1 });
              t0 = t1; prevK = kk;
              if (k === n && t1 < 1) pcs.push({ i: i / 2, t0, t1: 1, k: kk, ax, az, bx, bz, c0: tx.cum[i / 2] + L * t0, c1: tx.cum[i / 2] + L });
            }
          }
        }
        tx.pcs = pcs;
      }
    }

    /* ---- покрытие: перроны (бетон) и рулёжки ---- */
    *buildPave(ap) {
      const B = new Buf({ position: 3, aP: 2 });
      const conc = ap.rws.some((r) => r.conc);
      const tk = conc ? 2 : 1, ang = ap.ang;
      // перроны
      for (const rings of ap.aprons) { if (this.tick()) yield;
        const toV = (r) => { const a = []; for (let k = 0; k < r.length; k += 2) a.push(new THREE.Vector2(r[k], r[k + 1])); if (a.length > 2 && a[0].equals(a[a.length - 1])) a.pop(); return a; };
        const outer = toV(rings[0]), holes = rings.slice(1).map(toV);
        let faces; try { faces = THREE.ShapeUtils.triangulateShape(outer, holes); } catch (e) { continue; }
        const all = outer.concat(...holes), base = B.n;
        for (const q of all) B.v({ position: [q.x, 0.03, q.y], aP: [0, ang] });
        for (const f of faces) B.idx.push(base + f[0], base + f[2], base + f[1]);
      }
      // рулёжки: полосы по осям вне перронов, круглые стыки на изломах и концах
      const disc = (x, z, r) => {
        const c = B.v({ position: [x, 0.036, z], aP: [tk, ang] }), n = 10, f = [];
        for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2; f.push(B.v({ position: [x + Math.cos(a) * r, 0.036, z + Math.sin(a) * r], aP: [tk, ang] })); }
        for (let k = 0; k < n; k++) B.idx.push(c, f[(k + 1) % n], f[k]);
      };
      for (const tx of ap.taxi) { if (this.tick()) yield;
        const hw = tx.hw;
        let lastEnd = null;
        for (const pc of tx.pcs) {
          if (pc.k === 1) { lastEnd = null; continue; }
          // на перроне не кладём; на полосе кладём (спрячется под полосой)
          const t0 = Math.max(0, pc.t0 - 0.02), t1 = Math.min(1, pc.t1 + 0.02);
          const ax = pc.ax + (pc.bx - pc.ax) * t0, az = pc.az + (pc.bz - pc.az) * t0, bx = pc.ax + (pc.bx - pc.ax) * t1, bz = pc.az + (pc.bz - pc.az) * t1;
          const L = hyp(bx - ax, bz - az); if (L < 0.2) continue;
          const nx = -(bz - az) / L * hw, nz = (bx - ax) / L * hw;
          const a = B.v({ position: [ax + nx, 0.036, az + nz], aP: [tk, ang] }), b = B.v({ position: [ax - nx, 0.036, az - nz], aP: [tk, ang] });
          const c = B.v({ position: [bx - nx, 0.036, bz - nz], aP: [tk, ang] }), d = B.v({ position: [bx + nx, 0.036, bz + nz], aP: [tk, ang] });
          B.idx.push(a, d, b, b, d, c);
          if (!lastEnd || hyp(lastEnd[0] - ax, lastEnd[1] - az) > 0.5 || lastEnd[2] !== pc.i) disc(ax, az, hw);
          if (pc.t1 >= 0.999) disc(bx, bz, hw);
          lastEnd = [bx, bz, pc.i + (pc.t1 >= 0.999 ? 1 : 0)];
        }
      }
      const g = B.geo(); if (!g) return;
      if (!this.pvMat) this.pvMat = new THREE.ShaderMaterial({ uniforms: Object.assign({ tNoise: { value: this.noise } }, this.U), vertexShader: PV_VS(this.SH), fragmentShader: PV_FS(this.SH), defines: this.defs, extensions: { derivatives: true }, side: THREE.DoubleSide });
      const m = new THREE.Mesh(g, this.pvMat); m.renderOrder = 0; m.name = 'pave ' + ap.icao;
      this.group.add(m); ap.parts.pave = m;
    }

    /* ---- разметка: оси (жёлтые), двойные края, стоянки ---- */
    *buildMarks(ap) {
      const B = ap.mkBuf = new Buf({ position: 3, aM: 4 });
      const line = (ax, az, bx, bz, h, ty, u0, y) => {
        const L = hyp(bx - ax, bz - az); if (L < 0.05) return;
        const ex = h + 0.12, nx = -(bz - az) / L, nz = (bx - ax) / L;
        const yy = y || 0.048;
        const a = B.v({ position: [ax + nx * ex, yy, az + nz * ex], aM: [u0, ex, ty, h] }), b = B.v({ position: [ax - nx * ex, yy, az - nz * ex], aM: [u0, -ex, ty, h] });
        const c = B.v({ position: [bx - nx * ex, yy, bz - nz * ex], aM: [u0 + L, -ex, ty, h] }), d = B.v({ position: [bx + nx * ex, yy, bz + nz * ex], aM: [u0 + L, ex, ty, h] });
        B.idx.push(a, d, b, b, d, c);
      };
      ap.line = line;
      ap.edges = [];
      for (const tx of ap.taxi) { if (this.tick()) yield;
        for (const pc of tx.pcs) {
          if (pc.k === 2) continue;
          const ax = pc.ax + (pc.bx - pc.ax) * pc.t0, az = pc.az + (pc.bz - pc.az) * pc.t0, bx = pc.ax + (pc.bx - pc.ax) * pc.t1, bz = pc.az + (pc.bz - pc.az) * pc.t1;
          line(ax, az, bx, bz, 0.16, 0, pc.c0);
          if (pc.k !== 0) continue;
          // двойная жёлтая линия по краю — только там, где рядом нет другого покрытия
          const L = hyp(bx - ax, bz - az); if (L < 1) continue;
          const ux = (bx - ax) / L, uz = (bz - az) / L, nx = -uz, nz = ux, hw = tx.hw;
          for (const sd of [1, -1]) {
            const n = Math.max(1, Math.ceil(L / 5));
            let run = null;
            for (let k = 0; k <= n; k++) {
              const t = k / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
              const ox = x + nx * sd * (hw + 2.5), oz = z + nz * sd * (hw + 2.5);
              const ok = ap.sg.clear(ox, oz, tx.id, pc.c0 + L * t, hw * 3 + 6) > 0.5 && !ap.pg.inside(ox, oz) && !ap.onRw(ox, oz, 9);
              if (ok && !run) run = t;
              if ((!ok || k === n) && run !== null) {
                const te = ok ? t : (k - 0.5) / n;
                if ((te - run) * L > 2) {
                  // от края внутрь: y = 0 на краю
                  const e0x = ax + (bx - ax) * run + nx * sd * hw, e0z = az + (bz - az) * run + nz * sd * hw;
                  const e1x = ax + (bx - ax) * te + nx * sd * hw, e1z = az + (bz - az) * te + nz * sd * hw;
                  const ix = -nx * sd * 0.8, iz = -nz * sd * 0.8;
                  const a = B.v({ position: [e0x, 0.047, e0z], aM: [0, 0, 1, 0] }), b = B.v({ position: [e0x + ix, 0.047, e0z + iz], aM: [0, 0.8, 1, 0] });
                  const c = B.v({ position: [e1x + ix, 0.047, e1z + iz], aM: [0, 0.8, 1, 0] }), d = B.v({ position: [e1x, 0.047, e1z], aM: [0, 0, 1, 0] });
                  B.idx.push(a, b, c, a, c, d);
                  ap.edges.push([e0x, e0z, e1x, e1z, nx * sd, nz * sd]);
                }
                run = null;
              }
            }
          }
        }
      }
    }

    /* ---- места ожидания у полос: разметка, стоп-огни, мигающие огни, знаки ---- */
    *buildHolds(ap) {
      const B = ap.mkBuf;
      ap.holds = [];
      for (const r of ap.rws) { if (this.tick()) yield;
        const rw = r.rw, D = Math.max(r.w / 2 + 30, r.L >= 1800 && r.w >= 40 ? 90 : r.L >= 1200 ? 75 : 45);
        for (const tx of ap.taxi) { if (this.tick()) yield;
          const p = tx.p;
          for (let i = 0; i + 3 < p.length; i += 2) {
            const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
            const ta = (ax - rw.x1) * rw.uz - (az - rw.z1) * rw.ux, tb = (bx - rw.x1) * rw.uz - (bz - rw.z1) * rw.ux;
            for (const sd of [1, -1]) {
              const fa = ta * sd - D, fb = tb * sd - D;
              if ((fa > 0) === (fb > 0)) continue;
              const k = fa / (fa - fb), x = ax + (bx - ax) * k, z = az + (bz - az) * k;
              const s = (x - rw.x1) * rw.ux + (z - rw.z1) * rw.uz;
              if (s < -40 || s > r.L + 40) continue;
              const L = hyp(bx - ax, bz - az); if (L < 1) continue;
              let dx = (bx - ax) / L, dz = (bz - az) / L;
              if (Math.abs(dx * rw.ux + dz * rw.uz) > 0.9) continue;
              if (fa < 0) { dx = -dx; dz = -dz; }           // направление к полосе
              if (ap.pg.inside(x, z)) continue;
              if (ap.holds.some((h) => hyp(h.x - x, h.z - z) < tx.hw * 1.5)) continue;
              const hw = tx.hw, lx = dz, lz = -dx;               // влево для пилота, смотрящего на полосу
              // разметка поперёк рулёжки: от стороны рулёжки к полосе
              const a0x = x + lx * hw, a0z = z + lz * hw, a1x = x - lx * hw, a1z = z - lz * hw;
              const a = B.v({ position: [a0x, 0.049, a0z], aM: [0, 0, 2, 0] }), b = B.v({ position: [a1x, 0.049, a1z], aM: [hw * 2, 0, 2, 0] });
              const c = B.v({ position: [a1x + dx * 2.2, 0.049, a1z + dz * 2.2], aM: [hw * 2, 2.2, 2, 0] }), d = B.v({ position: [a0x + dx * 2.2, 0.049, a0z + dz * 2.2], aM: [0, 2.2, 2, 0] });
              B.idx.push(a, b, c, a, c, d);
              // усиленная ось перед местом ожидания: прерывистые линии по бокам оси на 45 м
              ap.line(x - dx * 46, z - dz * 46, x - dx * 1, z - dz * 1, 0.55, 6, 0, 0.0485);
              const e1Left = ((r.e1.x - x) * lx + (r.e1.z - z) * lz) > 0;
              ap.holds.push({ x, z, dx, dz, lx, lz, hw, text: e1Left ? r.e1.ident + '-' + r.e2.ident : r.e2.ident + '-' + r.e1.ident, ref: tx.ref });
            }
          }
        }
      }
      const g = B.geo(); ap.mkBuf = null;
      if (!g) return;
      if (!this.mkMat) this.mkMat = new THREE.ShaderMaterial({ uniforms: this.U, vertexShader: MK_VS(this.SH), fragmentShader: MK_FS(this.SH), transparent: true, depthWrite: false, extensions: { derivatives: true }, side: THREE.DoubleSide });
      const m = new THREE.Mesh(g, this.mkMat); m.renderOrder = 2; m.name = 'marks ' + ap.icao;
      this.group.add(m); ap.parts.mark = m;
    }

    /* ---- огни рулёжек и зоны приземления ---- */
    *buildLights(ap) {
      const P = [], C = [], S = [];
      const add = (x, y, z, c, s, f) => { P.push(x, y, z); C.push(c[0], c[1], c[2]); S.push(s, f || 0); };
      const GRN = [0.25, 1, 0.4], BLU = [0.25, 0.4, 1], RED = [1, 0.12, 0.08], YEL = [1, 0.75, 0.2], WH = [1, 0.95, 0.85];
      for (const tx of ap.taxi) { if (this.tick()) yield;
        let acc = 15;
        for (const pc of tx.pcs) {
          const L = pc.c1 - pc.c0;
          if (pc.k !== 0) { acc = 15; continue; }
          for (let u = acc; u < L; u += 30) { const t = pc.t0 + (pc.t1 - pc.t0) * u / L; add(pc.ax + (pc.bx - pc.ax) * t, 0.12, pc.az + (pc.bz - pc.az) * t, GRN, 0.45); }
          acc = 30 - ((L - acc) % 30);
        }
      }
      for (const e of ap.edges) { if (this.tick()) yield;
        const L = hyp(e[2] - e[0], e[3] - e[1]);
        for (let u = 4; u < L; u += 45) { const t = u / L; add(e[0] + (e[2] - e[0]) * t + e[4] * 1.2, 0.35, e[1] + (e[3] - e[1]) * t + e[5] * 1.2, BLU, 0.55); }
      }
      for (const h of ap.holds) { if (this.tick()) yield;
        for (let k = -h.hw + 1.5; k <= h.hw - 1.5; k += 3) add(h.x + h.lx * k - h.dx * 0.6, 0.12, h.z + h.lz * k - h.dz * 0.6, RED, 0.5);
        for (const sd of [1, -1]) for (const q of [-0.35, 0.35]) add(h.x + h.lx * sd * (h.hw + 3 + q), 0.75, h.z + h.lz * sd * (h.hw + 3 + q), YEL, 0.7, q < 0 ? 1 : 2);
      }
      // огни зоны приземления: белые линейки по обе стороны от оси до 900 м
      for (const r of ap.rws) { if (this.tick()) yield;
        if (r.L < 1800 || r.w < 30) continue;
        for (const e of [r.e1, r.e2]) {
          const lx = e.uz, lz = -e.ux;
          for (let s = 60; s <= 900; s += 30) for (const sd of [1, -1]) for (let q = 0; q < 3; q++) {
            const o = sd * (9.5 + q * 1.5);
            add(e.x + e.ux * s + lx * o, 0.12, e.z + e.uz * s + lz * o, WH, 0.45);
          }
        }
      }
      if (!P.length) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('aCol', new THREE.Float32BufferAttribute(C, 3));
      g.setAttribute('aS', new THREE.Float32BufferAttribute(S, 2));
      g.computeBoundingSphere();
      if (!this.tlMat) this.tlMat = new THREE.ShaderMaterial({ uniforms: { uNight: this.U.uNight, uTime: this.U.uTime, uScale: { value: 1 } }, vertexShader: TL_VS(this.SH), fragmentShader: TL_FS(this.SH), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      const pts = new THREE.Points(g, this.tlMat); pts.renderOrder = 5; pts.name = 'taxi lights ' + ap.icao;
      this.group.add(pts); ap.parts.light = pts;
    }

    /* ---- знаки: у мест ожидания (красный номер полосы + чёрный указатель рулёжки), указатели рулёжек ---- */
    *buildSigns(ap) {
      const atlas = this.atlas || (this.atlas = new SignAtlas());
      const I = [];
      const put = (x, z, ang, sF, sB) => {
        if (!sF) return;
        const b = sB || sF;
        I.push(x, 0, z, ang, sF.w, 1.35, 0.3, sF.u, sF.v, b.u, b.v);
      };
      for (const h of ap.holds) { if (this.tick()) yield;
        const ang = Math.atan2(h.dx, -h.dz);   // лицом к рулящему самолёту (нормаль −dir)
        const hold = atlas.slot('hold', h.text), loc = h.ref ? atlas.slot('loc', h.ref) : null;
        const bx = h.x - h.dx * 2 + h.lx * (h.hw + 7), bz = h.z - h.dz * 2 + h.lz * (h.hw + 7);
        if (hold) put(bx, bz, ang, hold, hold);
        if (loc && hold) { const o = hold.w / 2 + loc.w / 2 + 0.05; put(bx + h.lx * o, bz + h.lz * o, ang, loc, hold); }
      }
      // указатели рулёжек: в начале длинных кусков вне перрона
      let n = 0;
      for (const tx of ap.taxi) { if (this.tick()) yield;
        if (!tx.ref || tx.len < 150 || n > 80) continue;
        const pc = tx.pcs.find((q) => q.k === 0 && q.c1 - q.c0 > 60);
        if (!pc) continue;
        const L = hyp(pc.bx - pc.ax, pc.bz - pc.az), dx = (pc.bx - pc.ax) / L, dz = (pc.bz - pc.az) / L, lx = dz, lz = -dx;
        const t = pc.t0 + 20 / L, x = pc.ax + (pc.bx - pc.ax) * t + lx * (tx.hw + 8), z = pc.az + (pc.bz - pc.az) * t + lz * (tx.hw + 8);
        if (ap.sg.clear(x, z, -1, 0, 0) < 4 || ap.pg.inside(x, z) || ap.onRw(x, z, 30)) continue;
        const loc = atlas.slot('loc', tx.ref);
        const dir = atlas.slot('dir', '↑ ' + tx.ref);
        if (!loc) continue;
        put(x, z, Math.atan2(dx, -dz), loc, dir || loc);
        n++;
      }
      if (!I.length) return;
      if (!this.signTex) { this.signTex = new THREE.CanvasTexture(atlas.c); this.signTex.anisotropy = 4; } else this.signTex.needsUpdate = true;
      const ib = new THREE.InstancedInterleavedBuffer(new Float32Array(I), 11, 1);
      const g = new THREE.InstancedBufferGeometry(), b = this.box || (this.box = boxGeo());
      g.index = b.index; g.setAttribute('position', b.attributes.position); g.setAttribute('normal', b.attributes.normal); g.setAttribute('uv', b.attributes.uv);
      g.setAttribute('iP', new THREE.InterleavedBufferAttribute(ib, 4, 0));
      g.setAttribute('iS', new THREE.InterleavedBufferAttribute(ib, 3, 4));
      g.setAttribute('iU', new THREE.InterleavedBufferAttribute(ib, 4, 7));
      g.instanceCount = I.length / 11;
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(ap.cx, 0, ap.cz), ap.R + 500);
      if (!this.sgMat) this.sgMat = new THREE.ShaderMaterial({ uniforms: Object.assign({ tSign: { value: this.signTex } }, this.U), vertexShader: SG_VS(this.SH), fragmentShader: SG_FS(this.SH) });
      this.sgMat.uniforms.tSign.value = this.signTex;
      const m = new THREE.Mesh(g, this.sgMat); m.name = 'signs ' + ap.icao;
      this.group.add(m); ap.parts.sign = m;
    }

    /* ---- вышка, ветроуказатели, опоры огней приближения, коробки PAPI ---- */
    *buildObjects(ap) {
      const W = this.W, B = new Buf({ position: 3, normal: 3, aC: 3, aG: 4 });
      const G0 = [0, 0, 0, 0];
      const quad = (p0, p1, p2, p3, n, c, g) => { const a = B.v({ position: p0, normal: n, aC: c, aG: g || G0 }), b = B.v({ position: p1, normal: n, aC: c, aG: g || G0 }), cc = B.v({ position: p2, normal: n, aC: c, aG: g || G0 }), d = B.v({ position: p3, normal: n, aC: c, aG: g || G0 }); B.idx.push(a, b, cc, a, cc, d); };
      const box = (cx, cz, y0, y1, hw, hd, ang, c, g) => {
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const P = (a, b, y) => [cx + a * ca - b * sa, y, cz + a * sa + b * ca];
        const cs = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
        for (let k = 0; k < 4; k++) {
          const a = cs[k], b = cs[(k + 1) % 4], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, l = hyp(mx, mz) || 1;
          quad(P(a[0], a[1], y0), P(a[0], a[1], y1), P(b[0], b[1], y1), P(b[0], b[1], y0), [(mx * ca - mz * sa) / l, 0, (mx * sa + mz * ca) / l], c, g);
        }
        quad(P(cs[0][0], cs[0][1], y1), P(cs[3][0], cs[3][1], y1), P(cs[2][0], cs[2][1], y1), P(cs[1][0], cs[1][1], y1), [0, 1, 0], c, g);
      };
      const prism = (cx, cz, y0, y1, r0, r1, n, c, g, cap) => {
        for (let k = 0; k < n; k++) {
          const a0 = (k + 0.5) / n * Math.PI * 2, a1 = (k + 1.5) / n * Math.PI * 2, am = (a0 + a1) / 2;
          const sl = (r0 - r1) / Math.max(0.01, y1 - y0), nl = hyp(1, sl);
          quad([cx + Math.cos(a0) * r0, y0, cz + Math.sin(a0) * r0], [cx + Math.cos(a0) * r1, y1, cz + Math.sin(a0) * r1], [cx + Math.cos(a1) * r1, y1, cz + Math.sin(a1) * r1], [cx + Math.cos(a1) * r0, y0, cz + Math.sin(a1) * r0], [Math.cos(am) / nl, sl / nl, Math.sin(am) / nl], c, g);
          if (cap) { const a = B.v({ position: [cx, y1, cz], normal: [0, 1, 0], aC: c, aG: g || G0 }), b = B.v({ position: [cx + Math.cos(a1) * r1, y1, cz + Math.sin(a1) * r1], normal: [0, 1, 0], aC: c, aG: g || G0 }), d = B.v({ position: [cx + Math.cos(a0) * r1, y1, cz + Math.sin(a0) * r1], normal: [0, 1, 0], aC: c, aG: g || G0 }); B.idx.push(a, b, d); }
        }
      };
      const freeSpot = (x, z, need) => !W.isWater(x, z) && !ap.pg.inside(x, z) && ap.sg.clear(x, z, -1, 0, 0) > need && !ap.onRw(x, z, need + 20) && !W.buildingNear(x, z, need);
      // диспетчерская вышка: у края самого большого перрона, подальше от полос
      let best = null;
      const big = ap.aprons.map((r) => { let A = 0; const o = r[0]; for (let k = 0; k < o.length; k += 2) { const k2 = (k + 2) % o.length; A += o[k] * o[k2 + 1] - o[k2] * o[k + 1]; } return [Math.abs(A) / 2, r]; }).sort((a, b) => b[0] - a[0]);
      if (big.length) {
        const o = big[0][1][0]; let mx = 0, mz = 0; for (let k = 0; k < o.length; k += 2) { mx += o[k]; mz += o[k + 1]; } mx /= o.length / 2; mz /= o.length / 2;
        for (let k = 0; k < o.length && !best; k += 2) { if (this.tick()) yield;
          const dx = o[k] - mx, dz = o[k + 1] - mz, d = hyp(dx, dz) || 1;
          for (const off of [45, 80, 120]) {
            const x = o[k] + dx / d * off, z = o[k + 1] + dz / d * off;
            let rd = 1e9; for (const r of ap.rws) rd = Math.min(rd, segDist2(x, z, r.rw));
            if (rd > 250 && freeSpot(x, z, 22)) { best = [x, z]; break; }
          }
        }
      }
      // своя вышка не нужна, если в данных уже есть высокая узкая башня на аэродроме
      if (best && W.grid && W.blds) {
        const R = Math.min(ap.R, 3500);
        for (let gx = Math.floor((ap.cx - R) / 100); gx <= Math.floor((ap.cx + R) / 100) && best; gx++) { if (this.tick()) yield; for (let gz = Math.floor((ap.cz - R) / 100); gz <= Math.floor((ap.cz + R) / 100); gz++) {
          const l = W.grid.get(gx * 100003 + gz); if (!l) continue;
          if (l.some((id) => { const b = W.blds[id]; return b && (b.kind === 16 || (b.top > 28 && b.area < 900 && b.top > 1.4 * Math.sqrt(b.area))); })) { best = null; break; }
        } }
      }
      if (best) {
        const [x, z] = best, H = ap.maxL >= 3000 ? 62 : ap.maxL >= 2000 ? 46 : 26;
        const conc = [0.78, 0.78, 0.76], dark = [0.22, 0.24, 0.26], white = [0.9, 0.9, 0.88];
        box(x, z, 0, 9, 14, 11, ap.ang, [0.7, 0.7, 0.68]);
        prism(x, z, 0, H - 9, 4.2, 3.6, 8, conc, null, false);
        prism(x, z, H - 9, H - 7, 3.6, 7.2, 8, white, null, false);
        prism(x, z, H - 7, H - 1.2, 7.2, 8.0, 8, [0.2, 0.3, 0.32], [1, 0, 0, 0], false);
        prism(x, z, H - 1.2, H, 8.4, 7.4, 8, white, null, true);
        prism(x, z, H, H + 1.8, 2.2, 2.0, 6, dark, null, true);
        prism(x, z, H + 1.8, H + 12, 0.25, 0.1, 4, [0.85, 0.2, 0.15], null, false);
        prism(x, z, H + 12, H + 12.6, 0.35, 0.35, 4, [1, 0.15, 0.1], [2, 0, 0, 0], true);
        ap.tower = { x, z, H };
      }
      // огни полосы как светильники: кромочные (белые, на последних 600 м — жёлтые) через 60 м, входные (зелёные) и
      // ограничительные (красные) поперёк торцов; стойка и стекло — видны днём
      const fix = (x, z, lc) => {
        prism(x, z, 0, 0.22, 0.07, 0.06, 6, [0.85, 0.7, 0.15], null, false);
        prism(x, z, 0.22, 0.36, 0.1, 0.07, 6, lc, [4, 0, 0, 0], true);
      };
      for (const r of ap.rws) {
        const rw = r.rw, ux = rw.ux, uz = rw.uz, lx = -uz, lz = ux, off = r.w / 2 + 0.8;
        for (let sp = 0; sp <= r.L + 0.1; sp += 60) for (const sd of [1, -1]) {
          const x = rw.x1 + ux * sp + lx * off * sd, z = rw.z1 + uz * sp + lz * off * sd;
          if (W.isWater(x, z)) continue;
          fix(x, z, sp > r.L - 600 || sp < 600 ? [1, 0.92, 0.6] : [0.95, 0.95, 0.92]);
        }
        // входные огни у обоих торцов (зелёные к заходящему, красные к полосе — в одном светильнике, днём видно зелёное стекло)
        for (const s0 of [-0.8, r.L + 0.8]) for (let tt = -r.w / 2 - 3; tt <= r.w / 2 + 3; tt += 3) {
          const x = rw.x1 + ux * s0 + lx * tt, z = rw.z1 + uz * s0 + lz * tt;
          if (!W.isWater(x, z)) fix(x, z, [0.45, 1, 0.55]);
        }
        if (this.tick()) yield;
      }
      // ветроуказатели: у каждого торца, слева от полосы
      for (const r of ap.rws) { if (this.tick()) yield;
        if (r.L < 900) continue;
        for (const e of [r.e1, r.e2]) {
          const lx = e.uz, lz = -e.ux;
          let spot = null;
          for (const off of [r.w / 2 + 70, r.w / 2 + 95, r.w / 2 + 120]) for (const s of [260, 200, 330]) {
            if (spot) break;
            const x = e.x + e.ux * s + lx * off, z = e.z + e.uz * s + lz * off;
            if (!W.isWater(x, z) && !ap.pg.inside(x, z) && ap.sg.clear(x, z, -1, 0, 0) > 12 && !W.buildingNear(x, z, 8)) spot = [x, z];
          }
          if (!spot) continue;
          const [x, z] = spot, hP = 6.5;
          box(x, z, 0, 0.25, 1.2, 1.2, 0, [0.85, 0.85, 0.83]);
          box(x, z, 0, hP, 0.07, 0.07, 0, [0.85, 0.85, 0.83]);
          // конус: 5 полос (оранжевые и белые), в покое вдоль +x от шеста
          const piv = [x, hP - 0.2, z], n = 8;
          for (let k = 0; k < 5; k++) {
            const u0 = 0.1 + k * 0.72, u1 = u0 + 0.72, r0 = 0.42 - k * 0.05, r1 = r0 - 0.05;
            const c = k % 2 ? [0.92, 0.92, 0.9] : [0.95, 0.38, 0.1];
            for (let q = 0; q < n; q++) {
              const a0 = q / n * Math.PI * 2, a1 = (q + 1) / n * Math.PI * 2, am = (a0 + a1) / 2;
              const P = (u, rr, a) => [piv[0] + u, piv[1] + Math.cos(a) * rr, piv[2] + Math.sin(a) * rr];
              const g = [3, piv[0], piv[1], piv[2]];
              quad(P(u0, r0, a0), P(u1, r1, a0), P(u1, r1, a1), P(u0, r0, a1), [0.05, Math.cos(am), Math.sin(am)], c, g);
            }
          }
        }
      }
      // опоры огней приближения и коробки PAPI
      for (const r of ap.rws) for (const e of [r.e1, r.e2]) { if (this.tick()) yield;
        const lx = e.uz, lz = -e.ux, ang = Math.atan2(lz, lx);
        for (let s = 30; s <= 900; s += 30) {
          const x = e.x - e.ux * s, z = e.z - e.uz * s;
          if (s > 60 && W.isWater(x, z)) { box(x, z, 0, 0.55, 0.5, 0.5, ang, [0.45, 0.44, 0.42]); }
          box(x, z, 0, 0.7, 0.06, 0.06, 0, [0.85, 0.42, 0.12]);
          box(x, z, 0.62, 0.72, 3.1, 0.06, ang, [0.3, 0.3, 0.3]);
          if (s === 300) box(x, z, 0.62, 0.72, 18.5, 0.06, ang, [0.3, 0.3, 0.3]);
        }
        for (let k = 0; k < 4; k++) {
          const o = r.w / 2 + 15 + k * 9, x = e.x + e.ux * 300 - lx * o, z = e.z + e.uz * 300 - lz * o;
          box(x, z, 0, 0.9, 0.6, 0.45, Math.atan2(e.uz, e.ux), [0.88, 0.88, 0.86]);
        }
      }
      const g = B.geo(); if (!g) return;
      if (!this.obMat) this.obMat = new THREE.ShaderMaterial({ uniforms: Object.assign({ uWind: this.windU }, this.U), vertexShader: OB_VS(this.SH), fragmentShader: OB_FS(this.SH), side: THREE.DoubleSide });
      const m = new THREE.Mesh(g, this.obMat); m.name = 'objects ' + ap.icao;
      this.group.add(m); ap.parts.obj = m;
    }

    /* ---- ограда по границе аэродрома ---- */
    *buildFence(ap) {
      const W = this.W, B = new Buf({ position: 3, normal: 3, aE: 2 });
      for (const ring of ap.D.fence || []) { if (this.tick()) yield;
        let u = 0;
        for (let k = 0; k + 3 < ring.length; k += 2) {
          const ax = ring[k], az = ring[k + 1], bx = ring[k + 2], bz = ring[k + 3], L = hyp(bx - ax, bz - az);
          if (L < 0.5) continue;
          const n = Math.max(1, Math.ceil(L / 25));
          const nx = -(bz - az) / L, nz = (bx - ax) / L;
          for (let i = 0; i < n; i++) {
            const t0 = i / n, t1 = (i + 1) / n;
            const x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1;
            const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
            if (W.isWater(mx, mz) || ap.onRw(mx, mz, 40) || W.buildingNear(mx, mz, 2) && W.buildingNear(mx, mz, 2).area > 0 && W.obstacleAt && W.obstacleAt(mx, mz, 1)) { u += L / n; continue; }
            const u0 = u, u1 = u + L / n;
            const a = B.v({ position: [x0, 0, z0], normal: [nx, 0, nz], aE: [u0, 0] }), b = B.v({ position: [x1, 0, z1], normal: [nx, 0, nz], aE: [u1, 0] });
            const c = B.v({ position: [x1, 2.7, z1], normal: [nx, 0, nz], aE: [u1, 2.7] }), d = B.v({ position: [x0, 2.7, z0], normal: [nx, 0, nz], aE: [u0, 2.7] });
            B.idx.push(a, b, c, a, c, d);
            u = u1;
          }
        }
      }
      const g = B.geo(); if (!g) return;
      if (!this.fnMat) this.fnMat = new THREE.ShaderMaterial({ uniforms: this.U, vertexShader: FN_VS(this.SH), fragmentShader: FN_FS(this.SH), side: THREE.DoubleSide, extensions: { derivatives: true } });
      const m = new THREE.Mesh(g, this.fnMat); m.name = 'fence ' + ap.icao;
      this.group.add(m); ap.parts.fence = m;
    }

    /* ---- разметка стоянок под самолётами из js/life.js: ось заруливания, стоп-линия, красная граница места ---- */
    buildStands() {
      const L = this.W.life, st = L && L._dbg && L._dbg.stands;
      if (!st || !st.length) return false;
      const B = new Buf({ position: 3, aM: 4 });
      const line = (ax, az, bx, bz, h, ty) => {
        const Ln = hyp(bx - ax, bz - az); if (Ln < 0.05) return;
        const ex = h + 0.12, nx = -(bz - az) / Ln, nz = (bx - ax) / Ln;
        const a = B.v({ position: [ax + nx * ex, 0.05, az + nz * ex], aM: [0, ex, ty, h] }), b = B.v({ position: [ax - nx * ex, 0.05, az - nz * ex], aM: [0, -ex, ty, h] });
        const c = B.v({ position: [bx - nx * ex, 0.05, bz - nz * ex], aM: [Ln, -ex, ty, h] }), d = B.v({ position: [bx + nx * ex, 0.05, bz + nz * ex], aM: [Ln, ex, ty, h] });
        B.idx.push(a, d, b, b, d, c);
      };
      for (const s of st) {
        if (s.ga) continue;
        const hx = s.hx, hz = s.hz, rx = -hz, rz = hx;
        const nxp = s.x + hx * s.len / 2, nzp = s.z + hz * s.len / 2;          // нос
        line(nxp - hx * (s.len + 55), nzp - hz * (s.len + 55), nxp + hx * 1.5, nzp + hz * 1.5, 0.16, 0);
        line(nxp + hx * 1.0 - rx * 2, nzp + hz * 1.0 - rz * 2, nxp + hx * 1.0 + rx * 2, nzp + hz * 1.0 + rz * 2, 0.25, 0);
        const bw = s.span / 2 + 4, b0 = -s.len / 2 - 6, b1 = s.len / 2 + 4;
        const P = (u, w) => [s.x + hx * u + rx * w, s.z + hz * u + rz * w];
        const q = [P(b0, -bw), P(b1, -bw), P(b1, bw), P(b0, bw)];
        for (let k = 0; k < 3; k++) line(q[k][0], q[k][1], q[k + 1][0], q[k + 1][1], 0.1, 4);
        // белая линия служебного проезда у терминала
        line(...P(b1 + 4, -bw - 10), ...P(b1 + 4, bw + 10), 0.08, 5);
      }
      const g = B.geo(); if (!g) return true;
      if (!this.mkMat) this.mkMat = new THREE.ShaderMaterial({ uniforms: this.U, vertexShader: MK_VS(this.SH), fragmentShader: MK_FS(this.SH), transparent: true, depthWrite: false, extensions: { derivatives: true }, side: THREE.DoubleSide });
      const m = new THREE.Mesh(g, this.mkMat); m.renderOrder = 2; m.name = 'stands';
      this.group.add(m); this.stands = m;
      return true;
    }

    /* видимость по расстоянию и высоте, ветер для ветроуказателей */
    update(dt, cam) {
      if (!this.on) return;
      const W = this.W, cx = cam.position.x, cz = cam.position.z, cy = cam.position.y;
      const w = W.weather && W.weather.wind;
      if (w) { this.windU.value.set((w[0] + 180) * DEG - Math.PI / 2, Math.min(1, (w[1] || 0) / 15) * 0.85 + 0.1); }
      for (const ap of this.aps) {
        const d = Math.max(0, hyp(ap.cx - cx, ap.cz - cz) - ap.R);
        const P = ap.parts;
        if (P.pave) P.pave.visible = d < 14000;
        if (P.mark) P.mark.visible = d < 4500 && cy < 2500;
        if (P.light) P.light.visible = d < 12000;
        if (P.sign) P.sign.visible = d < 2500 && cy < 900;
        if (P.obj) P.obj.visible = d < 9000;
        if (P.fence) P.fence.visible = d < 1500 && cy < 400;
      }
      if (this.stands) this.stands.visible = cy < 2500;
      // разметку стоянок строим, когда появятся самолёты на перронах (js/life.js)
      if (!this.stands && !this.standsDone && W.life) { this.standT = (this.standT || 0) + dt; if (this.standT > 0.5) { this.standT = 0; try { if (this.buildStands() !== false) this.standsDone = true; } catch (e) { this.standsDone = true; console.warn('Стоянки', e); } } }
    }

    /* включить или выключить все детали (для сравнения скорости) */
    set(v) {
      this.on = v;
      this.group.visible = v;
      if (this.W._rwOld) for (const m of this.W._rwOld) m.visible = !v;
    }

    dispose() {
      this.dead = true;
      this.jobs.length = 0;
      this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
      for (const m of [this.rwMat, this.pvMat, this.mkMat, this.tlMat, this.sgMat, this.obMat, this.fnMat]) if (m) m.dispose();
      for (const t of [this.glyph, this.noise, this.signTex]) if (t) t.dispose();
      if (this.group.parent) this.group.parent.remove(this.group);
    }
  }
  function segDist2(x, z, rw) { return segD(x, z, rw.x1, rw.z1, rw.x2, rw.z2); }

  window.Airports = {
    build(W) {
      if (!window.World || !World.SH) throw new Error('нет общих шейдеров World.SH');
      const s = new AirportSys(W);
      // для сравнения скорости: VIS4.set(false) выключает детали аэропортов и материалы стен
      const V = window.VIS4 = window.VIS4 || {};
      V.ap = s;
      // v: true/false — всё сразу; или { ap, fac, leaf } — по частям (для замеров)
      V.set = (v) => {
        const o = typeof v === 'object' && v ? v : { ap: v, fac: v, leaf: v };
        const w = s.W; s.set(!!o.ap);
        if (w.trees && w.trees.leafMat) w.trees.leafMat.visible = !!o.leaf;   // карточки листвы
        const m = w.bldMat; if (!m) return;
        if (!V.defs) V.defs = Object.assign({}, m.defines);
        const d = Object.assign({}, V.defs);
        if (!o.fac) { delete d.FACADE; delete d.FACADE_D; delete d.CITY; }
        if (JSON.stringify(d) !== JSON.stringify(m.defines)) { m.defines = d; m.needsUpdate = true; }
      };
      return s;
    },
  };
})();
