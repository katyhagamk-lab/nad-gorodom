/* Над городом — жизнь в городе: машины, люди, катера и корабли, самолёты на перронах.

   Контракт: Life.build(world, cityId) → { update(dt, camera, world, ac), dispose(), stats() }.
   world.js вызывает build после постройки города, update — каждый кадр, dispose — при смене города.

   Данные: CITY_EXTRA[cityId] (data/<город>_extra.js): roads (c — класс, o — одностороннее, l — полосы, b — мост),
   water (линии рек и паромов), woods (парки), pois (ТЦ, рынки, вокзалы). Если файла нет — машины ездят только
   по мостам из data/<город>.js, катера ищут воду сами по маске воды (world.isWater), люди гуляют у достопримечательностей.

   Всё рисуется InstancedMesh (одна отрисовка на тип), объекты живут только рядом с камерой и переставляются вперёд,
   когда камера улетает. Качество (settings.quality): low — немного машин на магистралях, без людей и катеров;
   medium — всего меньше; high — всё. */
'use strict';

(function () {
  const TAU = Math.PI * 2;
  const LHT = { london: 1, tokyo: 1, sydney: 1 };            // левостороннее движение
  const LW = 3.3;                                              // ширина полосы, м

  /* ---------- настройки по качеству ---------- */
  const Q = {
    low: { cars: 70, carR: 1500, carCls: [1, 0.35, 0, 0], people: 0, boats: 0, planes: 0 },
    medium: { cars: 280, carR: 1900, carCls: [1, 0.8, 0.45, 0.15], people: 120, boats: 12, planes: 12 },
    high: { cars: 520, carR: 2300, carCls: [1, 0.85, 0.6, 0.28], people: 300, boats: 24, planes: 24 },
  };
  const V0 = [26, 14, 11, 7.5];                                // скорость по классу дороги, м/с
  const STOP = 3.5;                                            // стоп-линия до узла, м

  /* ---------- цвета и машины города ---------- */
  const CAR_COLS = [[0.9, 0.9, 0.9, 25], [0.05, 0.05, 0.06, 19], [0.42, 0.43, 0.45, 15], [0.7, 0.71, 0.73, 13], [0.12, 0.2, 0.42, 8],
    [0.58, 0.07, 0.06, 7], [0.18, 0.28, 0.2, 3], [0.42, 0.3, 0.2, 3], [0.82, 0.66, 0.18, 2], [0.22, 0.42, 0.66, 4], [0.6, 0.6, 0.52, 3]];
  const STYLE = {
    nyc: { taxi: [[0.98, 0.74, 0.04]], taxiShare: 0.2, bus: [0.92, 0.92, 0.92], bus2: [0.13, 0.33, 0.68] },
    london: { taxi: [[0.04, 0.04, 0.05]], taxiShare: 0.12, cab: true, bus: [0.82, 0.06, 0.05], bus2: [0.82, 0.06, 0.05], deck: true },
    moscow: { taxi: [[0.98, 0.8, 0.08]], taxiShare: 0.1, bus: [0.92, 0.92, 0.9], bus2: [0.1, 0.5, 0.3] },
    spb: { taxi: [[0.98, 0.8, 0.08], [0.92, 0.92, 0.9]], taxiShare: 0.08, bus: [0.92, 0.92, 0.9], bus2: [0.14, 0.42, 0.7] },
    paris: { taxi: [[0.07, 0.07, 0.08], [0.88, 0.88, 0.88]], taxiShare: 0.08, bus: [0.92, 0.92, 0.9], bus2: [0.15, 0.55, 0.45] },
    tokyo: { taxi: [[0.1, 0.13, 0.28], [0.95, 0.72, 0.1], [0.12, 0.38, 0.22]], taxiShare: 0.16, bus: [0.92, 0.92, 0.88], bus2: [0.1, 0.45, 0.3] },
    dubai: { taxi: [[0.88, 0.84, 0.72]], taxiShare: 0.14, bus: [0.92, 0.92, 0.9], bus2: [0.85, 0.2, 0.15] },
    istanbul: { taxi: [[0.98, 0.76, 0.04]], taxiShare: 0.16, bus: [0.92, 0.92, 0.9], bus2: [0.2, 0.42, 0.72] },
    rome: { taxi: [[0.94, 0.94, 0.94]], taxiShare: 0.08, bus: [0.85, 0.85, 0.83], bus2: [0.72, 0.12, 0.1] },
    sydney: { taxi: [[0.94, 0.94, 0.94], [0.98, 0.76, 0.06]], taxiShare: 0.1, bus: [0.92, 0.92, 0.9], bus2: [0.1, 0.3, 0.6] },
  };
  /* катера: [вид, вес, цвет корпуса, цвет надстройки/трубы] */
  const W_ = [0.95, 0.95, 0.94];
  const BOATS = {
    moscow: [['tram', 5, W_, [0.15, 0.3, 0.6]], ['tram', 2, [0.2, 0.25, 0.35], W_], ['speed', 1, W_, W_]],
    spb: [['tram', 4, W_, [0.12, 0.3, 0.6]], ['tram', 2, [0.5, 0.12, 0.1], W_], ['speed', 2, W_, W_]],
    paris: [['mouche', 5, W_, [0.15, 0.2, 0.35]], ['barge', 2, [0.08, 0.08, 0.09], [0.55, 0.12, 0.1]], ['speed', 1, W_, W_]],
    london: [['cat', 4, [0.1, 0.15, 0.3], [0.85, 0.85, 0.85]], ['tram', 3, W_, [0.6, 0.1, 0.1]], ['barge', 1, [0.08, 0.08, 0.09], [0.2, 0.3, 0.2]], ['speed', 1, W_, W_]],
    nyc: [['ferry', 2, [1.0, 0.45, 0.1], [1.0, 0.5, 0.15]], ['ferry', 2, W_, [0.12, 0.32, 0.62]], ['taxi', 3, [0.98, 0.78, 0.06], [0.1, 0.1, 0.1]], ['yacht', 2, W_, W_], ['speed', 1, W_, W_]],
    istanbul: [['ferry', 6, W_, [0.95, 0.72, 0.08]], ['tanker', 1, [0.45, 0.1, 0.08], W_], ['yacht', 1, W_, W_], ['speed', 2, W_, W_]],
    sydney: [['ferry', 4, [0.12, 0.38, 0.22], [0.95, 0.88, 0.62]], ['yacht', 4, W_, W_], ['cat', 1, [0.95, 0.95, 0.94], [0.9, 0.75, 0.1]], ['speed', 2, W_, W_]],
    dubai: [['yacht', 5, W_, W_], ['abra', 4, [0.45, 0.28, 0.15], [0.85, 0.8, 0.7]], ['speed', 2, W_, W_]],
    tokyo: [['yacht', 2, [0.75, 0.78, 0.8], [0.2, 0.3, 0.4]], ['tram', 3, W_, [0.7, 0.12, 0.1]], ['cat', 2, W_, [0.2, 0.4, 0.7]], ['speed', 1, W_, W_]],
    rome: [['tram', 2, W_, [0.3, 0.4, 0.3]], ['speed', 1, W_, W_]],
  };
  const BOAT_DIM = { // длина, ширина, скорость м/с, запас воды по бокам, м
    tram: [28, 6, 5, 14], mouche: [42, 8, 4.5, 16], cat: [34, 9, 10, 18], barge: [38, 5.2, 3.5, 12], ferry: [58, 13, 7, 30],
    taxi: [13, 4, 9, 10], yacht: [26, 6.5, 6, 14], speed: [7.5, 2.6, 13, 8], abra: [9, 2.8, 3, 6], tanker: [150, 24, 6, 90],
  };
  /* авиакомпании по городам: [цвет хвоста, цвет фюзеляжа] */
  const LIVERY = {
    moscow: [[[0.12, 0.26, 0.6], W_], [[0.36, 0.18, 0.56], W_], [[0.05, 0.36, 0.67], W_]],
    spb: [[[0.75, 0.1, 0.1], W_], [[0.45, 0.62, 0.12], [0.72, 0.82, 0.25]], [[0.12, 0.26, 0.6], W_]],
    nyc: [[[0.05, 0.12, 0.3], W_], [[0.0, 0.14, 0.32], W_], [[0.7, 0.1, 0.12], [0.78, 0.8, 0.83]], [[0.0, 0.22, 0.48], W_]],
    london: [[[0.05, 0.22, 0.55], W_], [[0.85, 0.05, 0.05], W_], [[0.92, 0.42, 0.05], W_]],
    paris: [[[0.0, 0.13, 0.36], W_], [[0.1, 0.75, 0.4], W_], [[0.9, 0.75, 0.1], W_]],
    tokyo: [[[0.9, 0.0, 0.07], W_], [[0.07, 0.27, 0.56], W_]],
    dubai: [[[0.84, 0.1, 0.12], W_], [[0.12, 0.24, 0.47], W_]],
    istanbul: [[[0.78, 0.06, 0.18], W_], [[0.98, 0.72, 0.1], W_], [[0.08, 0.12, 0.25], W_]],
    rome: [[[0.03, 0.2, 0.56], W_], [[0.78, 0.0, 0.5], W_], [[0.1, 0.35, 0.65], W_]],
    sydney: [[[0.88, 0.0, 0.1], W_], [[1.0, 0.37, 0.0], W_], [[0.6, 0.0, 0.2], W_]],
  };

  /* ---------- случайные числа ---------- */
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const R = Math.random;
  const pickW = (arr, wi, r) => { let s = 0; for (const a of arr) s += a[wi]; let x = (r || R)() * s; for (const a of arr) { x -= a[wi]; if (x <= 0) return a; } return arr[arr.length - 1]; };
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  /* ---------- сборка низкополигональных моделей ---------- */
  class Geo {
    constructor() { this.p = []; this.n = []; this.c = []; this.k = []; this.e = []; this.x = []; }
    /* k — чем красить: 0 свой цвет, 1 цвет экземпляра, 2 второй цвет экземпляра, 3 кожа (люди);
       e — свечение: 0 нет, 1 фара, 2 стоп-сигнал, 3 тёплые окна, 4 оранжевый маячок; x — часть тела у людей */
    tri(a, b, c, col, k, e, x, ctr) {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      if (ctr) { const mx = (a[0] + b[0] + c[0]) / 3 - ctr[0], my = (a[1] + b[1] + c[1]) / 3 - ctr[1], mz = (a[2] + b[2] + c[2]) / 3 - ctr[2]; if (mx * nx + my * ny + mz * nz < 0) { const t = b; b = c; c = t; nx = -nx; ny = -ny; nz = -nz; } }
      for (const v of [a, b, c]) { this.p.push(v[0], v[1], v[2]); this.n.push(nx, ny, nz); this.c.push(col[0], col[1], col[2]); this.k.push(k || 0); this.e.push(e || 0); this.x.push(x || 0); }
    }
    quad(a, b, c, d, col, k, e, x, ctr) { this.tri(a, b, c, col, k, e, x, ctr); this.tri(a, c, d, col, k, e, x, ctr); }
    /* шестигранник: 4 точки низа и 4 точки верха по кругу */
    hexa(v, col, k, e, x) {
      const ctr = [0, 0, 0]; for (const q of v) { ctr[0] += q[0] / 8; ctr[1] += q[1] / 8; ctr[2] += q[2] / 8; }
      const f = [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
      for (const q of f) this.quad(v[q[0]], v[q[1]], v[q[2]], v[q[3]], col, k, e, x, ctr);
    }
    /* коробка: центр основания (x, y, z), размеры w (X) h (Y) d (Z); ti — сужение верха по X, tz — по Z */
    box(x, y, z, w, h, d, col, k, e, ti, tz, part) {
      const a = w / 2, b = d / 2, at = a * (1 - (ti || 0)), bt = b * (1 - (tz || 0));
      this.hexa([[x - a, y, z - b], [x + a, y, z - b], [x + a, y, z + b], [x - a, y, z + b], [x - at, y + h, z - bt], [x + at, y + h, z - bt], [x + at, y + h, z + bt], [x - at, y + h, z + bt]], col, k, e, part);
    }
    /* кабина: верх сдвинут по Z (лобовое и заднее стекло наклонены) */
    cabin(x, y, z, w, h, d, dF, dB, ti, col, k) {
      const a = w / 2, at = a * (1 - ti), z0 = z - d / 2, z1 = z + d / 2;
      this.hexa([[x - a, y, z0], [x + a, y, z0], [x + a, y, z1], [x - a, y, z1], [x - at, y + h, z0 + dB], [x + at, y + h, z0 + dB], [x + at, y + h, z1 - dF], [x - at, y + h, z1 - dF]], col, k);
    }
    /* цилиндр вдоль оси Z: от z0 до z1, радиусы r0 → r1, центр (cx, cy); гладкие нормали */
    tubeZ(cx, cy, z0, z1, r0, r1, n, col, k, e, caps, sy) {
      sy = sy || 1;
      for (let i = 0; i < n; i++) {
        const a0 = i / n * TAU, a1 = (i + 1) / n * TAU;
        const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
        const P = (c, s, r, z) => [cx + c * r, cy + s * r * sy, z];
        const v = [P(c0, s0, r0, z0), P(c1, s1, r0, z0), P(c1, s1, r1, z1), P(c0, s0, r1, z1)];
        const nn = [[c0, s0], [c1, s1], [c1, s1], [c0, s0]];
        // порядок вершин — наружу
        const idx = [0, 2, 1, 0, 3, 2];
        for (const j of idx) { this.p.push(v[j][0], v[j][1], v[j][2]); this.n.push(nn[j][0], nn[j][1], 0); this.c.push(col[0], col[1], col[2]); this.k.push(k || 0); this.e.push(e || 0); this.x.push(0); }
        if (caps) {
          if (r0 > 0.01) this.tri([cx, cy, z0], P(c1, s1, r0, z0), P(c0, s0, r0, z0), caps === true ? col : caps, caps === true ? k : 0, e, 0, [cx, cy, z0 + 1]);
          if (r1 > 0.01) this.tri([cx, cy, z1], P(c0, s0, r1, z1), P(c1, s1, r1, z1), col, k, e, 0, [cx, cy, z1 - 1]);
        }
      }
    }
    /* корпус судна: палуба на высоте yt, днище yb, нос (+Z) заострён на длине bow, корма — транец; борта сходятся к днищу;
       dc — цвет палубы (иначе как борта), ox — сдвиг по X (поплавки катамарана). Днище не рисуем: оно под водой */
    hull(w, L, yb, yt, bow, col, k, dc, ox) {
      ox = ox || 0;
      const a = w / 2, c = a * 0.7, z0 = -L / 2, z1 = L / 2, zs = z1 - bow;
      const T = [[ox - a, yt, z0], [ox + a, yt, z0], [ox + a, yt, zs], [ox, yt, z1], [ox - a, yt, zs]];
      const B = [[ox - c, yb, z0 + 0.4], [ox + c, yb, z0 + 0.4], [ox + c, yb, zs - bow * 0.1], [ox, yb, z1 - bow * 0.5], [ox - c, yb, zs - bow * 0.1]];
      const ctr = [ox, (yb + yt) / 2, (z0 + zs) / 2], D = dc || col, kd = dc ? 0 : k;
      this.tri(T[0], T[1], T[2], D, kd, 0, 0, ctr); this.tri(T[0], T[2], T[4], D, kd, 0, 0, ctr); this.tri(T[4], T[2], T[3], D, kd, 0, 0, ctr);
      for (let i = 0; i < 5; i++) { const j = (i + 1) % 5; this.quad(T[i], T[j], B[j], B[i], col, k, 0, 0, ctr); }
    }
    /* вертикальный цилиндр (трубы) */
    tubeY(cx, cz, y0, y1, r0, r1, n, col, k, e) {
      for (let i = 0; i < n; i++) {
        const a0 = i / n * TAU, a1 = (i + 1) / n * TAU;
        const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
        const v = [[cx + c0 * r0, y0, cz + s0 * r0], [cx + c1 * r0, y0, cz + s1 * r0], [cx + c1 * r1, y1, cz + s1 * r1], [cx + c0 * r1, y1, cz + s0 * r1]];
        this.quad(v[0], v[1], v[2], v[3], col, k, e, 0, [cx, (y0 + y1) / 2, cz]);
        this.tri([cx, y1, cz], v[3], v[2], col, k, e, 0, [cx, y0, cz]);
      }
    }
    build() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
      g.setAttribute('aCol', new THREE.Float32BufferAttribute(this.c, 3));
      g.setAttribute('aPaint', new THREE.Float32BufferAttribute(this.k, 1));
      g.setAttribute('aEmis', new THREE.Float32BufferAttribute(this.e, 1));
      g.setAttribute('aPart', new THREE.Float32BufferAttribute(this.x, 1));
      g.computeBoundingSphere();
      return g;
    }
  }

  const GLASS = [0.1, 0.13, 0.17], TYRE = [0.06, 0.06, 0.06], LAMP = [0.95, 0.93, 0.85], TAIL = [0.55, 0.05, 0.04], GREY = [0.5, 0.5, 0.52], DARK = [0.16, 0.16, 0.17];
  const WHITE1 = [1, 1, 1];

  function wheels(g, w, zF, zB, r, wd) {
    for (const zz of [zF, zB]) for (const sx of [-1, 1]) g.box(sx * (w / 2 - wd / 2 + 0.02), 0, zz, wd, r * 2, r * 2, TYRE, 0);
  }
  function lamps(g, w, h, zF, zB, y) {
    for (const sx of [-1, 1]) {
      g.box(sx * (w / 2 - 0.3), y, zF - 0.02, 0.36, h, 0.06, LAMP, 0, 1);
      g.box(sx * (w / 2 - 0.25), y, zB + 0.02, 0.3, h, 0.06, TAIL, 0, 2);
    }
  }
  /* машины: ось +Z — вперёд, начало координат — на земле под серединой */
  const CAR_GEO = {
    sedan() { const g = new Geo(); g.box(0, 0.28, 0, 1.78, 0.62, 4.5, WHITE1, 1, 0, 0.03, 0.02); g.cabin(0, 0.9, -0.2, 1.62, 0.52, 2.5, 0.6, 0.45, 0.12, GLASS, 0); g.box(0, 1.41, -0.25, 1.36, 0.03, 1.35, WHITE1, 1); wheels(g, 1.78, 1.45, -1.4, 0.32, 0.24); lamps(g, 1.78, 0.16, 2.25, -2.25, 0.68); return g; },
    hatch() { const g = new Geo(); g.box(0, 0.28, 0, 1.72, 0.64, 3.9, WHITE1, 1, 0, 0.03, 0.02); g.cabin(0, 0.92, -0.25, 1.58, 0.58, 2.5, 0.65, 0.15, 0.12, GLASS, 0); g.box(0, 1.49, -0.3, 1.32, 0.03, 1.6, WHITE1, 1); wheels(g, 1.72, 1.25, -1.25, 0.3, 0.22); lamps(g, 1.72, 0.18, 1.95, -1.95, 0.7); return g; },
    suv() { const g = new Geo(); g.box(0, 0.36, 0, 1.92, 0.8, 4.75, WHITE1, 1, 0, 0.02, 0.02); g.cabin(0, 1.16, -0.25, 1.78, 0.66, 3.1, 0.55, 0.15, 0.08, GLASS, 0); g.box(0, 1.81, -0.3, 1.6, 0.04, 2.3, WHITE1, 1); wheels(g, 1.92, 1.5, -1.5, 0.38, 0.26); lamps(g, 1.92, 0.18, 2.38, -2.38, 0.92); return g; },
    van() { const g = new Geo(); g.box(0, 0.32, -0.3, 1.95, 1.9, 4.6, WHITE1, 1, 0, 0.04, 0.0); g.cabin(0, 0.32, 2.3, 1.9, 1.6, 0.6, 0.35, 0, 0.04, WHITE1, 1); g.box(0, 1.2, 2.25, 1.8, 0.65, 0.5, GLASS, 0); wheels(g, 1.95, 1.75, -1.7, 0.34, 0.26); lamps(g, 1.95, 0.2, 2.6, -2.6, 0.75); return g; },
    taxi() { const g = CAR_GEO.sedan(); g.box(0, 1.44, -0.2, 0.8, 0.2, 0.3, [1, 0.95, 0.75], 0, 3); return g; },
    cab() { // лондонское чёрное такси: высокая крыша, почти вертикальные стёкла
      const g = new Geo(); g.box(0, 0.3, 0.1, 1.76, 0.7, 4.55, WHITE1, 1, 0, 0.03, 0.03); g.cabin(0, 1.0, -0.35, 1.68, 0.72, 2.9, 0.4, 0.12, 0.06, GLASS, 0);
      g.box(0, 1.72, -0.4, 1.5, 0.05, 2.2, WHITE1, 1); g.box(0, 1.77, 0.45, 0.62, 0.18, 0.26, [1, 0.72, 0.2], 0, 3); wheels(g, 1.76, 1.5, -1.35, 0.32, 0.24); lamps(g, 1.76, 0.2, 2.37, -2.17, 0.75); return g;
    },
    bus() {
      const g = new Geo(); g.box(0, 0.35, 0, 2.5, 2.75, 12, WHITE1, 1);
      for (const sx of [-1, 1]) g.box(sx * 1.255, 1.35, -0.3, 0.02, 1.25, 10.4, GLASS, 0, 3);
      g.box(0, 1.1, 6.0, 2.3, 1.75, 0.04, GLASS, 0, 3); g.box(0, 0.6, -0.3, 2.52, 0.5, 11.2, WHITE1, 2);
      g.box(0, 3.1, -1.5, 1.6, 0.25, 3.2, GREY, 0); wheels(g, 2.5, 3.9, -2.6, 0.5, 0.32); lamps(g, 2.5, 0.25, 6.0, -6.0, 0.7); return g;
    },
    deck() { // двухэтажный автобус
      const g = new Geo(); g.box(0, 0.35, 0, 2.52, 4.05, 11.2, WHITE1, 1);
      for (const sx of [-1, 1]) { g.box(sx * 1.265, 1.4, 0, 0.02, 1.05, 10, GLASS, 0, 3); g.box(sx * 1.265, 3.0, 0, 0.02, 0.95, 10.4, GLASS, 0, 3); }
      g.box(0, 1.2, 5.6, 2.3, 1.2, 0.04, GLASS, 0, 3); g.box(0, 2.95, 5.6, 2.3, 1.0, 0.04, GLASS, 0, 3); g.box(0, 2.6, 5.62, 1.6, 0.25, 0.04, [1, 0.8, 0.3], 0, 3);
      wheels(g, 2.52, 3.6, -2.6, 0.5, 0.32); lamps(g, 2.52, 0.25, 5.6, -5.6, 0.7); return g;
    },
    truck() {
      const g = new Geo(); g.box(0, 0.45, 3.4, 2.4, 2.4, 2.2, WHITE1, 1, 0, 0.03, 0.04); g.box(0, 1.65, 4.45, 2.2, 0.9, 0.06, GLASS, 0);
      g.box(0, 0.75, -1.2, 2.5, 3.0, 6.8, WHITE1, 2); g.box(0, 0.45, -1.2, 1.4, 0.3, 6.8, DARK, 0);
      wheels(g, 2.4, 3.4, -3.2, 0.5, 0.34); g.box(1.2 - 0.17, 0, -1.9, 0.34, 1, 1, TYRE, 0); g.box(-1.2 + 0.17, 0, -1.9, 0.34, 1, 1, TYRE, 0);
      lamps(g, 2.4, 0.22, 4.52, -4.62, 0.8); return g;
    },
  };
  const CAR_LEN = { sedan: 4.5, hatch: 3.9, suv: 4.75, van: 5.2, taxi: 4.5, cab: 4.6, bus: 12, deck: 11.2, truck: 9.2 };

  /* аэродромная техника */
  const GSE_GEO = {
    tug() { const g = new Geo(); g.box(0, 0.3, 0, 1.6, 0.9, 2.8, WHITE1, 1); g.box(0, 1.2, -0.6, 1.4, 0.9, 1.0, GLASS, 0); g.box(0, 2.1, -0.6, 0.3, 0.12, 0.3, [1, 0.6, 0.1], 0, 4); wheels(g, 1.6, 0.9, -0.9, 0.35, 0.3); return g; },
    cart() { const g = new Geo(); for (let i = 0; i < 3; i++) { g.box(0, 0.4, -i * 3.2, 1.5, 0.15, 2.6, DARK, 0); g.box(0, 0.55, -i * 3.2, 1.45, 1.3, 2.5, WHITE1, 1); g.box(0, 0, -i * 3.2, 1.2, 0.45, 2.2, TYRE, 0); } return g; },
    fuel() { const g = new Geo(); g.box(0, 0.45, 3.3, 2.4, 2.2, 2.0, WHITE1, 1); g.box(0, 1.5, 4.32, 2.2, 0.8, 0.06, GLASS, 0); g.tubeZ(0, 1.9, -4, 2.2, 1.2, 1.2, 10, WHITE1, 2, 0, true, 0.95); wheels(g, 2.4, 3.2, -2.8, 0.5, 0.32); g.box(0, 2.85, 3.3, 0.3, 0.12, 0.3, [1, 0.6, 0.1], 0, 4); return g; },
    gbus() { const g = new Geo(); g.box(0, 0.35, 0, 3.0, 2.6, 13.5, WHITE1, 1); for (const sx of [-1, 1]) g.box(sx * 1.505, 1.2, 0, 0.02, 1.4, 12.5, GLASS, 0, 3); g.box(0, 1.0, 6.75, 2.8, 1.6, 0.04, GLASS, 0, 3); wheels(g, 3.0, 4.5, -4.5, 0.45, 0.3); return g; },
    stairs() { const g = new Geo(); g.box(0, 0.3, 0, 2.2, 1.2, 5, WHITE1, 1); g.hexa([[-0.6, 1.5, -2], [0.6, 1.5, -2], [0.6, 4.6, 2.6], [-0.6, 4.6, 2.6], [-0.6, 1.9, -2], [0.6, 1.9, -2], [0.6, 5.0, 2.6], [-0.6, 5.0, 2.6]], GREY, 0); wheels(g, 2.2, 1.6, -1.6, 0.35, 0.28); return g; },
    follow() { const g = CAR_GEO.hatch(); g.box(0, 1.52, -0.3, 1.1, 0.16, 0.28, [1, 0.65, 0.1], 0, 4); return g; },
  };
  const GSE_COL = { tug: [0.95, 0.75, 0.1], cart: [0.85, 0.86, 0.88], fuel: [0.92, 0.92, 0.9], gbus: [0.15, 0.35, 0.65], stairs: [0.92, 0.92, 0.9], follow: [0.98, 0.78, 0.05] };

  /* реактивный лайнер (A320): нос +Z; шасси на земле. Ширококорпусные — тот же, но с масштабом */
  function jetGeo() {
    const g = new Geo(), F = WHITE1, WING = [0.8, 0.81, 0.83], ENG = [0.86, 0.87, 0.88];
    const cy = 3.1, r = 1.98;
    g.tubeZ(0, cy, -14.5, 12.5, r, r, 14, F, 2);
    g.tubeZ(0, cy, 12.5, 16.6, r, 1.2, 14, F, 2); g.tubeZ(0, cy - 0.15, 16.6, 18.6, 1.2, 0.15, 14, F, 2);
    g.tubeZ(0, cy + 0.6, -19.4, -14.5, 0.45, r, 14, F, 2);
    g.box(0, cy + 0.55, 16.1, 1.9, 0.5, 1.2, GLASS, 0, 0, 0.25, 0.3);
    for (const sx of [-1, 1]) g.box(sx * 1.92, cy + 0.35, -1, 0.14, 0.28, 24, GLASS, 0, 3);
    g.box(0, cy - 1.0, 2.5, 3.5, 0.15, 4, F, 2);
    for (const sx of [-1, 1]) {
      const W = [[sx * 1.6, 2.2, 3.4], [sx * 1.6, 2.2, -3.6], [sx * 17.0, 3.3, -8.6], [sx * 17.0, 3.3, -6.8]];
      g.hexa(W.concat(W.map((q) => [q[0], q[1] + 0.38, q[2]])), WING, 0);
      g.box(sx * 17.0, 3.3, -7.7, 0.2, 1.6, 1.6, F, 1, 0, 0, 0.3);
      g.tubeZ(sx * 5.8, 1.5, -1.6, 2.9, 0.95, 1.0, 12, ENG, 0, 0, DARK);
      g.box(sx * 5.8, 2.2, 0.0, 0.3, 0.6, 3.2, WING, 0);
      const T = [[sx * 0.6, cy + 1.0, -14.8], [sx * 0.6, cy + 1.0, -18.2], [sx * 6.4, cy + 1.3, -19.6], [sx * 6.4, cy + 1.3, -18.4]];
      g.hexa(T.concat(T.map((q) => [q[0], q[1] + 0.2, q[2]])), F, 2);
      g.box(sx * 2.6, 0, -1.0, 0.7, 1.4, 1.2, TYRE, 0); g.box(sx * 2.6, 0.5, -1.0, 0.25, 1.4, 0.25, GREY, 0);
    }
    g.hexa([[-0.18, cy + 1.6, -13.0], [0.18, cy + 1.6, -13.0], [0.18, cy + 1.6, -19.0], [-0.18, cy + 1.6, -19.0], [-0.1, 11.8, -17.0], [0.1, 11.8, -17.0], [0.1, 11.8, -19.8], [-0.1, 11.8, -19.8]], WHITE1, 1);
    g.box(0, 0, 12.5, 0.4, 1.2, 0.8, TYRE, 0); g.box(0, 0.5, 12.5, 0.2, 1.4, 0.2, GREY, 0);
    return g;
  }
  /* лёгкий самолёт с высоким крылом (для аэродрома Урбе и малых полей) */
  function gaGeo() {
    const g = new Geo(), F = WHITE1;
    g.box(0, 0.7, 0.6, 1.1, 1.2, 3.4, F, 2, 0, 0.1, 0.05); g.box(0, 1.9, 0.9, 0.95, 0.5, 1.4, GLASS, 0, 0, 0.1);
    g.box(0, 0.95, -2.8, 0.6, 0.8, 3.6, F, 2, 0, 0.3, 0.2); g.box(0, 2.38, 0.6, 11, 0.12, 1.5, F, 1);
    g.box(0, 1.1, -4.3, 3.4, 0.08, 0.9, F, 2); g.hexa([[-0.05, 1.3, -3.6], [0.05, 1.3, -3.6], [0.05, 1.3, -4.8], [-0.05, 1.3, -4.8], [-0.05, 2.6, -4.4], [0.05, 2.6, -4.4], [0.05, 2.6, -5.0], [-0.05, 2.6, -5.0]], F, 1);
    g.box(0, 0.6, 2.4, 0.4, 0.5, 0.25, DARK, 0); g.box(0, 0.05, 1.6, 0.15, 0.5, 0.4, TYRE, 0); for (const sx of [-1, 1]) g.box(sx * 1.2, 0.05, 0.1, 0.15, 0.5, 0.45, TYRE, 0);
    return g;
  }

  /* катера и корабли: нос +Z, ватерлиния y=0 */
  const BOAT_GEO = {
    tram() { const g = new Geo(); g.hull(6, 28, -0.7, 1.0, 5, WHITE1, 1, [0.42, 0.43, 0.45]); g.box(0, 1.0, -2, 5.2, 1.5, 19, GLASS, 0, 3); for (const sx of [-1, 1]) for (let i = 0; i < 9; i++) g.box(sx * 2.62, 1.0, -11.3 + i * 2.32, 0.05, 1.5, 0.2, WHITE1, 1); g.box(0, 2.5, -2, 5.5, 0.2, 20, WHITE1, 2); g.box(0, 2.7, 5, 2.4, 1.0, 2.4, GLASS, 0, 3); g.box(0, 3.7, 5, 2.6, 0.12, 2.6, WHITE1, 2); return g; },
    mouche() { const g = new Geo(); g.hull(8, 42, -0.7, 0.9, 8, WHITE1, 1, [0.45, 0.45, 0.47]); g.box(0, 0.9, -3, 7.2, 1.8, 28, GLASS, 0, 3); for (const sx of [-1, 1]) for (let i = 0; i < 12; i++) g.box(sx * 3.62, 0.9, -16.6 + i * 2.5, 0.06, 1.8, 0.22, WHITE1, 1); g.box(0, 2.7, -3, 7.4, 0.15, 29, WHITE1, 2); for (let i = 0; i < 8; i++) g.box(0, 2.85, -15.5 + i * 2.6, 6.2, 0.45, 0.7, [0.5, 0.14, 0.12], 0); g.box(0, 2.85, 8.3, 2.8, 1.2, 2.2, GLASS, 0, 3); g.box(0, 4.05, 8.3, 3.0, 0.1, 2.4, WHITE1, 2); return g; },
    cat() { const g = new Geo(); for (const sx of [-1, 1]) g.hull(2.2, 34, -0.8, 1.0, 6, WHITE1, 1, null, sx * 3.3); g.box(0, 0.9, -2, 9, 0.4, 26, WHITE1, 1); g.box(0, 1.3, -2.5, 8.4, 2.2, 21, GLASS, 0, 3, 0.05, 0.05); g.box(0, 3.5, -2.5, 8.2, 0.25, 20, WHITE1, 2); g.box(0, 3.75, 5, 3, 1.2, 3, GLASS, 0, 3); return g; },
    barge() { const g = new Geo(); g.hull(5.2, 38, -0.8, 0.9, 3, WHITE1, 1, [0.3, 0.32, 0.3]); g.box(0, 0.9, 1.5, 4.4, 0.45, 25, [0.36, 0.3, 0.24], 0); g.box(0, 0.9, -15, 4.2, 2.2, 6, WHITE1, 2); g.box(0, 2.1, -15, 4.24, 0.8, 5.4, GLASS, 0, 3); for (let i = 0; i < 5; i++) g.box(1.5 - i * 0.8, 1.35, 10, 0.5, 0.4, 0.5, [0.2, 0.55, 0.25], 0); return g; },
    ferry() { const g = new Geo(); g.hull(13, 58, -1.4, 2.0, 12, WHITE1, 1, [0.42, 0.42, 0.44]); g.box(0, 2.0, -3, 12, 2.6, 38, WHITE1, 1, 0, 0.02, 0.03); for (const sx of [-1, 1]) g.box(sx * 6.0, 2.8, -3, 0.06, 1.2, 34, GLASS, 0, 3); g.box(0, 4.6, -3, 10, 2.4, 28, W_, 0, 0, 0.04); for (const sx of [-1, 1]) g.box(sx * 4.97, 5.3, -3, 0.06, 1.0, 25, GLASS, 0, 3); g.box(0, 7.0, 7.5, 8, 1.8, 4, W_, 0); g.box(0, 7.6, 9.55, 7.6, 0.9, 0.06, GLASS, 0, 3); g.tubeY(0, -9, 7.0, 11.0, 1.3, 1.1, 10, WHITE1, 2); g.box(0, 10.3, -9, 2.3, 0.6, 2.3, DARK, 0); return g; },
    taxi() { const g = new Geo(); g.hull(4, 13, -0.6, 0.9, 3, WHITE1, 1, [0.3, 0.3, 0.32]); g.box(0, 0.9, -1.4, 3.4, 1.6, 6.2, GLASS, 0, 3, 0.08, 0.06); g.box(0, 2.5, -1.4, 3.5, 0.15, 6.5, WHITE1, 2); return g; },
    yacht() { const g = new Geo(); g.hull(6.5, 26, -0.8, 1.2, 9, WHITE1, 1, [0.6, 0.47, 0.33]); for (const sx of [-1, 1]) g.box(sx * 3.27, 0.3, -2.5, 0.06, 0.45, 14, GLASS, 0, 3); g.box(0, 1.2, -3, 5.2, 1.7, 14, WHITE1, 2, 0, 0.06, 0.08); g.box(0, 1.9, -3, 5.3, 0.6, 13, GLASS, 0, 3); g.box(0, 2.9, -4.5, 4.2, 1.3, 8, WHITE1, 2, 0, 0.1, 0.1); g.box(0, 3.4, -4.5, 4.25, 0.5, 7, GLASS, 0, 3); return g; },
    speed() { const g = new Geo(); g.hull(2.6, 7.5, -0.4, 0.7, 2.6, WHITE1, 1, [0.55, 0.42, 0.3]); g.box(0, 0.7, 0.4, 2.0, 0.55, 0.15, GLASS, 0, 0, 0.15); g.box(0, 0.7, -1.4, 2.0, 0.35, 2.4, [0.85, 0.85, 0.82], 0); g.box(0, 0.4, -3.9, 0.6, 0.9, 0.6, DARK, 0); return g; },
    abra() { const g = new Geo(); g.hull(2.8, 9, -0.5, 0.7, 2.2, WHITE1, 1, [0.55, 0.38, 0.22]); g.box(0, 0.7, -0.6, 2.0, 0.35, 5.6, [0.62, 0.45, 0.28], 0); for (const sx of [-1, 1]) for (const sz of [-3, -0.6, 1.8]) g.box(sx * 0.95, 0.7, sz, 0.08, 1.6, 0.08, [0.4, 0.28, 0.18], 0); g.box(0, 2.3, -0.6, 2.4, 0.12, 6.4, WHITE1, 2); return g; },
    tanker() { const g = new Geo(); g.hull(24, 150, -6, 3.0, 24, WHITE1, 1, [0.35, 0.36, 0.33]); for (let i = 0; i < 8; i++) g.tubeZ(0, 3.6, -45 + i * 12, -38 + i * 12, 0.6, 0.6, 6, [0.75, 0.42, 0.2], 0); g.box(0, 3.0, 8, 1.6, 0.6, 96, [0.75, 0.42, 0.2], 0); g.box(0, 3, -64, 20, 14, 14, WHITE1, 2); g.box(0, 15, -60, 22, 2, 5, WHITE1, 2); for (const sx of [-1, 1]) for (let f = 0; f < 4; f++) g.box(sx * 10.03, 5 + f * 2.6, -64, 0.06, 1, 12, GLASS, 0, 3); g.tubeY(0, -68, 17, 24, 2.2, 2.0, 10, [0.15, 0.15, 0.16], 0); return g; },
  };


  /* человек высотой ~1,75 м; части: 1,2 — ноги, 3,4 — руки */
  function personGeo() {
    const g = new Geo();
    for (const sx of [-1, 1]) {
      const leg = sx < 0 ? 1 : 2, arm = sx < 0 ? 3 : 4;
      g.box(sx * 0.11, 0.08, 0, 0.15, 0.84, 0.18, WHITE1, 2, 0, 0, 0.05, leg);
      g.box(sx * 0.11, 0, 0.03, 0.13, 0.09, 0.26, [0.12, 0.1, 0.1], 0, 0, 0, 0, leg);
      g.box(sx * 0.27, 0.78, 0, 0.1, 0.64, 0.12, WHITE1, 1, 0, 0, 0, arm);
      g.box(sx * 0.27, 0.68, 0, 0.09, 0.12, 0.1, WHITE1, 3, 0, 0, 0, arm);
    }
    g.box(0, 0.88, 0, 0.44, 0.58, 0.24, WHITE1, 1, 0, 0.08, 0.05);
    g.box(0, 1.44, 0, 0.12, 0.08, 0.12, WHITE1, 3);
    g.box(0, 1.5, 0, 0.21, 0.24, 0.23, WHITE1, 3, 0, 0.1, 0.1);
    g.box(0, 1.66, -0.01, 0.23, 0.1, 0.25, [0.12, 0.08, 0.05], 0, 0, 0.15, 0.15);
    return g;
  }

  /* ---------- шейдеры (свет и туман как у зданий в world.js) ---------- */
  const LOGV = `#include <common>\n#include <logdepthbuf_pars_vertex>\n`;
  const LOGF = `#include <logdepthbuf_pars_fragment>\n`;
  const LIT_FS = LOGF + `
    uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uSkyCol; uniform vec3 uGroundCol;
    uniform vec3 uFogCol; uniform float uFogDens; uniform float uNight; uniform vec3 uCamPos;
    varying vec3 vW; varying vec3 vN; varying vec3 vCol; varying float vEmis;
    void main(){
      #include <logdepthbuf_fragment>
      vec3 n = normalize(vN);
      vec3 base = pow(vCol, vec3(2.2));
      float sun = max(dot(n, uSunDir), 0.);
      float sky = 0.55 + 0.45 * n.y;
      vec3 col = base * (uSkyCol * sky * 0.8 + uSunCol * sun * 0.95 + uGroundCol * 0.15);
      vec3 V = normalize(uCamPos - vW);
      vec3 R = reflect(-V, n);
      col += uSunCol * pow(max(dot(R, uSunDir), 0.), 40.) * 0.35 * (1. - uNight);
      if (vEmis > 0.5) {
        vec3 e = vEmis < 1.5 ? vec3(1.0, 0.92, 0.75) * 2.2 : vEmis < 2.5 ? vec3(1.0, 0.08, 0.04) * 1.4 : vEmis < 3.5 ? vec3(1.0, 0.78, 0.45) * 0.55 : vec3(1.0, 0.6, 0.1) * 1.2;
        col += e * uNight;
      }
      col = pow(col, vec3(1. / 2.2));
      float d = length(vW - uCamPos); float f = 1.0 - exp(-pow(d * uFogDens, 1.35));
      gl_FragColor = vec4(mix(col, uFogCol, clamp(f, 0., 1.)), 1.);
    }`;
  const OBJ_VS = LOGV + `
    attribute vec3 aCol; attribute float aPaint; attribute float aEmis; attribute vec3 iCol2;
    varying vec3 vW; varying vec3 vN; varying vec3 vCol; varying float vEmis;
    void main(){
      vec3 c = aCol;
      #ifdef USE_INSTANCING_COLOR
        if (aPaint > 0.5 && aPaint < 1.5) c = aCol * instanceColor;
      #endif
      if (aPaint > 1.5 && aPaint < 2.5) c = aCol * iCol2;
      vCol = c; vEmis = aEmis;
      mat4 m = modelMatrix * instanceMatrix;
      vec4 w = m * vec4(position, 1.);
      vW = w.xyz; vN = normalize(mat3(m) * normal);
      gl_Position = projectionMatrix * viewMatrix * w;
      #include <logdepthbuf_vertex>
    }`;
  const PEOPLE_VS = LOGV + `
    attribute vec3 aCol; attribute float aPaint; attribute float aPart; attribute vec3 iCol2; attribute vec3 iAnim;
    varying vec3 vW; varying vec3 vN; varying vec3 vCol; varying float vEmis;
    void main(){
      vec3 c = aCol;
      #ifdef USE_INSTANCING_COLOR
        if (aPaint > 0.5 && aPaint < 1.5) c = instanceColor;
      #endif
      if (aPaint > 1.5 && aPaint < 2.5) c = iCol2;
      if (aPaint > 2.5) c = mix(vec3(0.96, 0.8, 0.68), vec3(0.42, 0.28, 0.19), iAnim.z);
      vCol = c; vEmis = 0.;
      vec3 p = position; vec3 nn = normal;
      float sw = sin(iAnim.x) * iAnim.y;
      if (aPart > 0.5) {
        float piv = aPart < 2.5 ? 0.92 : 1.42;
        float a = aPart < 1.5 ? sw * 0.5 : aPart < 2.5 ? -sw * 0.5 : aPart < 3.5 ? -sw * 0.45 : sw * 0.45;
        float ca = cos(a), sa = sin(a);
        float y = p.y - piv, z = p.z;
        p.y = piv + y * ca - z * sa; p.z = y * sa + z * ca;
        nn = vec3(nn.x, nn.y * ca - nn.z * sa, nn.y * sa + nn.z * ca);
      }
      p.y += abs(sw) * 0.03;
      mat4 m = modelMatrix * instanceMatrix;
      vec4 w = m * vec4(p, 1.);
      vW = w.xyz; vN = normalize(mat3(m) * nn);
      gl_Position = projectionMatrix * viewMatrix * w;
      #include <logdepthbuf_vertex>
    }`;
  /* кильватерный след: плоскость за кормой, рисунок «галочкой» */
  const WAKE_VS = LOGV + `varying vec2 vUv; varying vec3 vW;
    void main(){ vUv = uv; vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.); vW = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
      #include <logdepthbuf_vertex>
    }`;
  const WAKE_FS = LOGF + `uniform float uTime; uniform vec3 uSunCol; uniform vec3 uSkyCol; uniform vec3 uFogCol; uniform float uFogDens; uniform vec3 uCamPos;
    varying vec2 vUv; varying vec3 vW;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
    void main(){
      #include <logdepthbuf_fragment>
      float u = vUv.x * 2. - 1.; float v = vUv.y;           // v = 0 у кормы, 1 — конец следа
      float spread = 0.12 + v * 0.88;
      float arm = 1. - smoothstep(0.0, 0.1 + v * 0.1, abs(abs(u) - spread));
      float core = 1. - smoothstep(0.0, 0.16 + v * 0.25, abs(u));
      float nz = vn(vW.xz * 0.35 + vec2(0., uTime * 0.6)) * 0.6 + vn(vW.xz * 1.3 - uTime) * 0.4;
      float a = (arm * 0.55 + core * (1.0 - v) * 0.9) * (1. - v) * (0.55 + 0.6 * nz);
      if (a < 0.02) discard;
      vec3 c = vec3(0.92, 0.95, 0.97) * (uSkyCol * 0.7 + uSunCol * 0.5);
      c = pow(c, vec3(1. / 2.2));
      float d = length(vW - uCamPos); float f = 1.0 - exp(-pow(d * uFogDens, 1.35));
      gl_FragColor = vec4(mix(c, uFogCol, clamp(f, 0., 1.)), clamp(a, 0., 0.85) * (1. - f));
    }`;
  /* свет фар на дороге ночью: светлое пятно-конус перед машиной (складывается с картинкой) */
  const BEAM_FS = LOGF + `uniform float uNight; uniform float uFogDens; uniform vec3 uCamPos;
    varying vec2 vUv; varying vec3 vW;
    void main(){
      #include <logdepthbuf_fragment>
      float u = vUv.x * 2. - 1., v = vUv.y;               // v = 0 у бампера, 1 — дальний край
      float w = 0.3 + 0.7 * v;
      float a = smoothstep(1., 0.45, abs(u) / w) * pow(1. - v, 1.4) * smoothstep(0., 0.06, v) * uNight * 0.5;
      float d = length(vW - uCamPos); a *= exp(-pow(d * uFogDens, 1.35));
      if (a < 0.01) discard;
      gl_FragColor = vec4(1.0, 0.9, 0.72, a);
    }`;
  /* огни: фары, стоп-сигналы, ходовые огни; отрицательный размер — мигающий маячок */
  const PT_VS = LOGV + `attribute vec3 aCol; attribute float aSize; uniform float uNight; uniform float uTime;
    varying vec3 vCol; varying float vA;
    void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.); float d = -mv.z; vCol = aCol;
      float blink = aSize < 0. ? step(0.82, fract(uTime * 1.1 + position.x * 0.01)) : 1.;
      vA = max(uNight, aSize < 0. ? 0.6 : 0.) * blink;
      gl_PointSize = clamp(abs(aSize) * 900. / max(d, 1.), 2.0, 13.);
      gl_Position = projectionMatrix * mv;
      #include <logdepthbuf_vertex>
    }`;
  const PT_FS = LOGF + `varying vec3 vCol; varying float vA;
    void main(){
      #include <logdepthbuf_fragment>
      vec2 c = gl_PointCoord - 0.5; float r = length(c);
      float a = pow(smoothstep(0.5, 0.0, r), 1.5) * vA; if (a < 0.02) discard;
      gl_FragColor = vec4(vCol * (1.0 + 1.5 * smoothstep(0.22, 0.0, r)), a);
    }`;

  /* ---------- вспомогательное ---------- */
  function pip(x, z, p) { // точка в многоугольнике (плоский массив x,z,…)
    let ins = false; const n = p.length >> 1;
    for (let i = 0, j = n - 1; i < n; j = i++) { const xi = p[i * 2], zi = p[i * 2 + 1], xj = p[j * 2], zj = p[j * 2 + 1]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi + 1e-9) + xi) ins = !ins; }
    return ins;
  }
  function segDist(px, pz, ax, az, bx, bz) { const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1; const t = clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1); return Math.hypot(px - ax - dx * t, pz - az - dz * t); }
  /* матрица экземпляра: f — «вперёд» (+Z модели, может быть с наклоном), s — масштаб */
  function writeM(a, i, x, y, z, fx, fy, fz, sx, sy, sz) {
    const fl = Math.hypot(fx, fy, fz) || 1; fx /= fl; fy /= fl; fz /= fl;
    const rl = Math.hypot(fx, fz) || 1, rx = fz / rl, rz = -fx / rl;
    const ux = fy * rz, uy = fz * rx - fx * rz, uz = -fy * rx;
    const o = i * 16;
    a[o] = rx * sx; a[o + 1] = 0; a[o + 2] = rz * sx; a[o + 3] = 0;
    a[o + 4] = ux * sy; a[o + 5] = uy * sy; a[o + 6] = uz * sy; a[o + 7] = 0;
    a[o + 8] = fx * sz; a[o + 9] = fy * sz; a[o + 10] = fz * sz; a[o + 11] = 0;
    a[o + 12] = x; a[o + 13] = y; a[o + 14] = z; a[o + 15] = 1;
  }

  /* =====================================================================================
     Граф дорог: узлы на перекрёстках (общие точки линий), рёбра — куски дорог между узлами.
     ===================================================================================== */
  /* числовой словарь на типизированных массивах (ключи ≥ 0): большая Map при росте перестраивается рывком 3–8 мс,
     а этот размечен сразу на нужный объём */
  function NumMap(cap) {
    let n = 1024; while (n < cap * 2) n *= 2;
    const KK = new Float64Array(n), V = new Int32Array(n), mask = n - 1;   // в KK — ключ + 1 (0 — пусто: без заливки массива)
    const h = (k) => { const x = (k % 2147483647) | 0; return (Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) >>> 0) & mask; };
    const slot = (k1) => { let i = h(k1); for (;;) { const q = KK[i]; if (q === k1 || q === 0) return i; i = (i + 1) & mask; } };
    return {
      get(k) { const i = slot(k + 1); return KK[i] === k + 1 ? V[i] : undefined; },
      set(k, v) { const i = slot(k + 1); KK[i] = k + 1; V[i] = v; },
      add(k, v) { const i = slot(k + 1); if (KK[i] !== k + 1) { KK[i] = k + 1; V[i] = 0; } V[i] += v; },
    };
  }
  /* граф дорог строится по кусочкам (генератор): Life.build раздаёт его очереди построек мира по ~2,5 мс за кадр */
  function* buildGraph(roads, world) {
    const K = (x, z) => (Math.round(x) + 131072) * 262144 + (Math.round(z) + 131072);
    let Y = 0, nPts = 0;
    for (const r of roads) if (r.p) nPts += r.p.length >> 1;
    const cnt = NumMap(nPts + 16);
    yield;
    for (const r of roads) {
      if ((++Y & 127) === 0) yield;
      const p = r.p; if (!p || p.length < 4) continue;
      const n = p.length >> 1;
      for (let i = 0; i < n; i++) cnt.add(K(p[i * 2], p[i * 2 + 1]), i === 0 || i === n - 1 ? 2 : 1);
    }
    // мосты из data/<город>.js: высота настила считается так же, как в world.js (buildBridges)
    const bS = [], bGrid = new Map(), BG = 16;
    const plan = world.lmPlan;
    const bList = ((world.data && world.data.bridges) || []).slice();
    // короткие мосты над водой из CITY_EXTRA.roads (b:1), которых нет в data/<город>.js — world.js рисует их так же (small)
    if (roads.some((r) => r.b) && !roads.every((r) => r.b)) {
      const have = new Set();
      const mark = (x, z) => have.add(Math.floor(x / 30) * 100003 + Math.floor(z / 30));
      for (const br of bList) {
        if ((++Y & 31) === 0) yield;
        for (let i = 1; i < br.p.length; i++) {
          const a = br.p[i - 1], b = br.p[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
          for (let s = 0; s <= L; s += 15) { const t = L ? s / L : 0; mark(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t); }
        }
      }
      yield;
      for (const rd of roads) {
        if ((++Y & 1023) === 0) yield;
        const p = rd.p; if (!rd.b || !p || p.length < 4) continue;
        const pp = []; let L = 0;
        for (let i = 0; i < p.length; i += 2) { pp.push([p[i], p[i + 1]]); if (i) L += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); }
        if (L < 12 || L > 400) continue;
        let wet = 0;
        for (let k = 1; k < 6; k++) { const t = k / 6, i = Math.min(pp.length - 2, Math.floor(t * (pp.length - 1))), f = t * (pp.length - 1) - i; if (world.isWater(pp[i][0] + (pp[i + 1][0] - pp[i][0]) * f, pp[i][1] + (pp[i + 1][1] - pp[i][1]) * f)) wet++; }
        if (!wet) continue;
        const mid = pp[Math.floor(pp.length / 2)];
        if (have.has(Math.floor(mid[0] / 30) * 100003 + Math.floor(mid[1] / 30))) continue;
        bList.push({ p: pp, l: 1, rail: 0, small: 1 });
      }
    }
    for (const br of bList) {
      if ((++Y & 7) === 0) yield;
      const p = br.p; if (!p || p.length < 2 || br.rail) continue;
      let skip = false; try { skip = !!(plan && plan.skipBridge && plan.skipBridge(br)); } catch (e) { skip = false; }
      let L = 0; const acc = [0];
      for (let i = 1; i < p.length; i++) { L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); acc.push(L); }
      let wet = 0; for (let i = 0; i < p.length; i++) if (world.isWater(p[i][0], p[i][1])) wet++;
      const H = br.small ? clamp(2.5 + L * 0.03, 3, 8) : wet > 0 ? clamp(L * 0.035, 10, 42) : 6 + 1.5 * ((br.l || 1) - 1);
      const ramp = Math.min(L / 3, wet > 0 ? 260 : 60);
      const hy = (s) => { const t = clamp(Math.min(s, L - s) / ramp, 0, 1); return 0.3 + (H - 0.3) * (t * t * (3 - 2 * t)); };
      for (let i = 0; i < p.length - 1; i++) {
        const l = acc[i + 1] - acc[i]; const n = Math.max(1, Math.ceil(l / 8));
        for (let j = 0; j <= n; j++) {
          const t = j / n, x = p[i][0] + (p[i + 1][0] - p[i][0]) * t, z = p[i][1] + (p[i + 1][1] - p[i][1]) * t;
          const id = bS.length; bS.push([x, z, skip ? -1 : hy(acc[i] + l * t)]);
          const k = Math.floor(x / BG) * 100003 + Math.floor(z / BG); let a = bGrid.get(k); if (!a) bGrid.set(k, (a = [])); a.push(id);
        }
      }
    }
    const bridgeY = (x, z) => {
      let best = 12 * 12, y = null;
      const gx = Math.floor(x / BG), gz = Math.floor(z / BG);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const a = bGrid.get((gx + i) * 100003 + gz + j); if (!a) continue;
        for (const id of a) { const s = bS[id], d = (s[0] - x) ** 2 + (s[1] - z) ** 2; if (d < best) { best = d; y = s[2]; } }
      }
      return y; // null — моста в данных нет (короткий, нарисован на земле); −1 — мост заменён моделью знакового сооружения
    };

    const nodeId = NumMap(nPts + 16); const NX = [], NZ = [];
    const node = (x, z) => { const k = K(x, z); let id = nodeId.get(k); if (id === undefined) { id = NX.length; nodeId.set(k, id); NX.push(x); NZ.push(z); } return id; };
    const P = [], S = [], H = [];
    const eA = [], eB = [], eOff = [], eN = [], eLen = [], eCls = [], eOne = [], eLan = [], eH = [], eBlk = [];
    for (const r of roads) {
      if ((++Y & 7) === 0) yield;
      const p = r.p; if (!p || p.length < 4) continue;
      const n = p.length >> 1;
      let start = 0;
      for (let i = 1; i < n; i++) {
        const isNode = i === n - 1 || cnt.get(K(p[i * 2], p[i * 2 + 1])) >= 2;
        if (!isNode) continue;
        let pts = [];
        for (let j = start; j <= i; j++) pts.push(p[j * 2], p[j * 2 + 1]);
        let hs = null, blocked = 0;
        if (r.b) { // мост: дробим на куски ≤ 15 м и берём высоту настила
          const q = [pts[0], pts[1]];
          for (let j = 2; j < pts.length; j += 2) {
            const x0 = pts[j - 2], z0 = pts[j - 1], x1 = pts[j], z1 = pts[j + 1], l = Math.hypot(x1 - x0, z1 - z0), m = Math.max(1, Math.ceil(l / 15));
            for (let t = 1; t <= m; t++) q.push(x0 + (x1 - x0) * t / m, z0 + (z1 - z0) * t / m);
          }
          pts = q; hs = [];
          let any = false;
          for (let j = 0; j < pts.length; j += 2) { const y = bridgeY(pts[j], pts[j + 1]); if (y === -1) blocked = 1; if (y !== null && y >= 0) any = true; hs.push(y !== null && y >= 0 ? y : 0); }
          if (!any) hs = null;
        }
        const a = node(p[start * 2], p[start * 2 + 1]), b = node(p[i * 2], p[i * 2 + 1]);
        start = i;
        let L = 0; const off = P.length >> 1;
        for (let j = 0; j < pts.length; j += 2) { if (j) L += Math.hypot(pts[j] - pts[j - 2], pts[j + 1] - pts[j - 1]); P.push(pts[j], pts[j + 1]); S.push(L); }
        if (L < 0.5 || a === b && L < 30) { P.length = off * 2; S.length = off; continue; }
        eA.push(a); eB.push(b); eOff.push(off); eN.push(pts.length >> 1); eLen.push(L); eCls.push(clamp(r.c | 0, 0, 3)); eOne.push(r.o ? 1 : 0);
        eLan.push(r.l ? clamp(r.l | 0, 1, 8) : 0);
        if (hs) { eH.push(H.length); for (const y of hs) H.push(y); } else eH.push(-1);
        eBlk.push(blocked);
      }
    }
    const nE = eA.length, nN = NX.length;
    yield;
    function* typed(T, a) { const o = new T(a.length || 1); for (let i = 0; i < a.length; i++) { if ((i & 65535) === 65535) yield; o[i] = a[i]; } return o; }
    const G = {
      nE, nN, P: yield* typed(Float32Array, P), S: yield* typed(Float32Array, S), H: yield* typed(Float32Array, H),
      eA: yield* typed(Int32Array, eA), eB: yield* typed(Int32Array, eB), eOff: yield* typed(Int32Array, eOff), eN: yield* typed(Int32Array, eN), eLen: yield* typed(Float32Array, eLen),
      eCls: yield* typed(Int8Array, eCls), eOne: yield* typed(Int8Array, eOne), eLan: yield* typed(Int8Array, eLan), eH: yield* typed(Int32Array, eH),
      eState: new Int8Array(nE), NX: yield* typed(Float32Array, NX), NZ: yield* typed(Float32Array, NZ),
    };
    for (let e = 0; e < nE; e++) if (eBlk[e]) G.eState[e] = 2;
    yield;
    // выходы из узлов (CSR): код = ребро*2 + (1, если против направления линии)
    const deg = new Int32Array(nN + 1), ends = new Int32Array(nN), minC = new Int8Array(nN).fill(9), c0n = new Int8Array(nN);
    for (let e = 0; e < nE; e++) {
      if ((e & 4095) === 4095) yield;
      deg[G.eA[e]]++; if (!G.eOne[e]) deg[G.eB[e]]++;
      for (const v of [G.eA[e], G.eB[e]]) { ends[v]++; if (G.eCls[e] < minC[v]) minC[v] = G.eCls[e]; if (G.eCls[e] === 0) c0n[v] = 1; }
    }
    yield;
    const outS = new Int32Array(nN + 1); for (let i = 0; i < nN; i++) outS[i + 1] = outS[i] + deg[i];
    yield;
    const fill = outS.slice(0, nN), outL = new Int32Array(outS[nN]);
    for (let e = 0; e < nE; e++) { if ((e & 16383) === 16383) yield; outL[fill[G.eA[e]]++] = e * 2; if (!G.eOne[e]) outL[fill[G.eB[e]]++] = e * 2 + 1; }
    yield;
    G.outS = outS; G.outL = outL; G.ends = ends;
    // светофоры: перекрёстки городских улиц (≥ 3 дорог, без магистралей); фазы общие для соседних узлов одного перекрёстка,
    // группа направлений — по главной дороге узла (её угол, приведённый к 0…180°)
    G.sig = new Int8Array(nN); G.sigOff = new Float32Array(nN); G.refX = new Float32Array(nN); G.refZ = new Float32Array(nN);
    const tmpBest = new Float32Array(nN).fill(1e9);
    yield;
    for (let e = 0; e < nE; e++) {
      if ((e & 1023) === 1023) yield;
      const o = G.eOff[e], n = G.eN[e];
      for (const [v, i0, i1] of [[G.eA[e], o, o + 1], [G.eB[e], o + n - 1, o + n - 2]]) {
        if (G.eCls[e] !== minC[v]) continue;
        const dx = G.P[i1 * 2] - G.P[i0 * 2], dz = G.P[i1 * 2 + 1] - G.P[i0 * 2 + 1];
        let ang = Math.atan2(dz, dx); if (ang < 0) ang += Math.PI; if (ang >= Math.PI) ang -= Math.PI;
        if (ang < tmpBest[v]) { tmpBest[v] = ang; G.refX[v] = Math.cos(ang); G.refZ[v] = Math.sin(ang); }
      }
    }
    for (let v = 0; v < nN; v++) {
      if ((v & 8191) === 8191) yield;
      if (ends[v] >= 3 && !c0n[v] && minC[v] <= 2) {
        G.sig[v] = 1;
        const h = Math.sin(Math.floor(G.NX[v] / 90) * 12.9898 + Math.floor(G.NZ[v] / 90) * 78.233) * 43758.5453;
        G.sigOff[v] = (h - Math.floor(h)) * 30;
      }
    }
    // сетка рёбер для поиска рядом с камерой
    const CELL = 200, grid = new Map();
    const gk = (x, z) => Math.floor(x / CELL) * 100003 + Math.floor(z / CELL);
    yield;
    for (let e = 0; e < nE; e++) {
      if ((e & 255) === 255) yield;
      const o = G.eOff[e], n = G.eN[e]; let last = NaN;
      for (let j = 0; j < n; j++) {
        const x0 = G.P[(o + j) * 2], z0 = G.P[(o + j) * 2 + 1];
        const steps = j < n - 1 ? Math.max(1, Math.ceil((G.S[o + j + 1] - G.S[o + j]) / 100)) : 1;
        for (let t = 0; t < steps; t++) {
          let x = x0, z = z0;
          if (j < n - 1) { x += (G.P[(o + j + 1) * 2] - x0) * t / steps; z += (G.P[(o + j + 1) * 2 + 1] - z0) * t / steps; }
          const k = gk(x, z); if (k === last) continue; last = k;
          let a = grid.get(k); if (!a) grid.set(k, (a = [])); if (a[a.length - 1] !== e) a.push(e);
        }
      }
    }
    G.grid = grid; G.gk = gk; G.CELL = CELL;
    return G;
  }

  /* =====================================================================================
     Life.build
     ===================================================================================== */
  function build(world, cityId) {
    const scene = world.scene;
    const extra = (window.CITY_EXTRA && window.CITY_EXTRA[cityId]) || {};
    const style = STYLE[cityId] || STYLE.moscow;
    const SIDE = LHT[cityId] ? -1 : 1;
    const objs = [], mats = [];
    const t0 = performance.now();
    let clock = 0;
    const U = world.U;
    const litU = () => ({ uSunDir: U.uSunDir, uSunCol: U.uSunCol, uSkyCol: U.uSkyCol, uGroundCol: U.uGroundCol, uFogCol: U.uFogCol, uFogDens: U.uFogDens, uNight: U.uNight, uCamPos: U.uCamPos, uTime: U.uTime });
    const objMat = new THREE.ShaderMaterial({ uniforms: litU(), vertexShader: OBJ_VS, fragmentShader: LIT_FS });
    const pplMat = new THREE.ShaderMaterial({ uniforms: litU(), vertexShader: PEOPLE_VS, fragmentShader: LIT_FS });
    const wakeMat = new THREE.ShaderMaterial({ uniforms: litU(), vertexShader: WAKE_VS, fragmentShader: WAKE_FS, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const ptMat = new THREE.ShaderMaterial({ uniforms: { uNight: U.uNight, uTime: U.uTime }, vertexShader: PT_VS, fragmentShader: PT_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const beamMat = new THREE.ShaderMaterial({ uniforms: { uNight: U.uNight, uFogDens: U.uFogDens, uCamPos: U.uCamPos }, vertexShader: WAKE_VS, fragmentShader: BEAM_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    mats.push(objMat, pplMat, wakeMat, ptMat, beamMat);

    /* набор экземпляров одного вида */
    function makeInst(geo, cap, mat, extraAttr) {
      const g = geo.build ? geo.build() : geo;
      g.setAttribute('iCol2', new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage));
      if (extraAttr) for (const k in extraAttr) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(cap * extraAttr[k]), extraAttr[k]).setUsage(THREE.DynamicDrawUsage));
      const m = new THREE.InstancedMesh(g, mat || objMat, cap);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false; m.count = 0; m.matrixAutoUpdate = false;
      scene.add(m); objs.push(m);
      return { m, g, cap, n: 0, M: m.instanceMatrix.array, C: m.instanceColor.array, C2: g.attributes.iCol2.array };
    }
    function put(I, x, y, z, fx, fy, fz, sx, sy, sz, c1, c2) {
      if (I.n >= I.cap) return -1;
      const i = I.n++;
      writeM(I.M, i, x, y, z, fx, fy, fz, sx, sy, sz);
      if (c1) { I.C[i * 3] = c1[0]; I.C[i * 3 + 1] = c1[1]; I.C[i * 3 + 2] = c1[2]; }
      if (c2) { I.C2[i * 3] = c2[0]; I.C2[i * 3 + 1] = c2[1]; I.C2[i * 3 + 2] = c2[2]; }
      return i;
    }
    function commit(I) {
      I.m.count = I.n;
      if (!I.n) return;
      I.m.instanceMatrix.needsUpdate = true; I.m.instanceColor.needsUpdate = true; I.g.attributes.iCol2.needsUpdate = true;
      if (I.g.attributes.iAnim) I.g.attributes.iAnim.needsUpdate = true;
    }

    /* огни (одни точки на всё) */
    const PT_CAP = 3200;
    const ptPos = new Float32Array(PT_CAP * 3), ptCol = new Float32Array(PT_CAP * 3), ptSize = new Float32Array(PT_CAP);
    const ptGeo = new THREE.BufferGeometry();
    ptGeo.setAttribute('position', new THREE.BufferAttribute(ptPos, 3).setUsage(THREE.DynamicDrawUsage));
    ptGeo.setAttribute('aCol', new THREE.BufferAttribute(ptCol, 3).setUsage(THREE.DynamicDrawUsage));
    ptGeo.setAttribute('aSize', new THREE.BufferAttribute(ptSize, 1).setUsage(THREE.DynamicDrawUsage));
    const pts = new THREE.Points(ptGeo, ptMat); pts.frustumCulled = false; pts.renderOrder = 6; pts.matrixAutoUpdate = false;
    scene.add(pts); objs.push(pts);
    let ptN = 0;
    const addPt = (x, y, z, r, g, b, s) => { if (ptN >= PT_CAP) return; const i = ptN++; ptPos[i * 3] = x; ptPos[i * 3 + 1] = y; ptPos[i * 3 + 2] = z; ptCol[i * 3] = r; ptCol[i * 3 + 1] = g; ptCol[i * 3 + 2] = b; ptSize[i] = s; };

    const qual = () => Q[(world.settings && world.settings.quality) || 'high'] || Q.high;
    const isW = (x, z) => { try { return world.isWater(x, z); } catch (e) { return false; } };
    const blocked = (x, z) => { try { return world.obstacleAt(x, z) > 0; } catch (e) { return false; } };

    /* ================= ДОРОГИ И МАШИНЫ ================= */
    let roads = Array.isArray(extra.roads) && extra.roads.length ? extra.roads : null;
    let fallbackRoads = false;
    if (!roads) { // запасной вариант: только мосты из data/<город>.js
      fallbackRoads = true;
      roads = [];
      for (const br of (world.data && world.data.bridges) || []) {
        if (br.rail || !br.p || br.p.length < 2) continue;
        const p = []; for (const q of br.p) p.push(Math.round(q[0]), Math.round(q[1]));
        roads.push({ p, c: br.w >= 16 ? 1 : 2, b: 1 });
      }
    }
    /* Тяжёлые части (граф дорог, аэропорты, опоры мостов) — генераторы; их шаги идут через очередь построек мира
       (world.buildQueue: общий бюджет ~3 мс на кадр; при загрузке города она выполняется до показа) кусками ≤ 2,5 мс.
       Пока часть не готова, её жители просто не появляются. Без очереди — всё сразу, как раньше. */
    const stat = {};
    const BQ = world.buildQueue && world.buildQueue.push ? world.buildQueue : null;
    const jobs = [], stepMax = {}; let dead = false, jobMax = 0, jobN = 0, jobMs = 0;
    let runGen = function (gen, prio, done, x, z) {
      const step = () => {
        if (dead) return;
        const t = performance.now(); let r;
        let d1 = 0;   // следующий шаг не начинаем, если с ним выйдем за 2,5 мс
        try { do { const t1 = performance.now(); r = gen.next(); d1 = performance.now() - t1; if (d1 > (stepMax[prio] || 0)) stepMax[prio] = +d1.toFixed(2); } while (!r.done && performance.now() - t + d1 < 2.5); } catch (e) { console.warn('Life: постройка', e); r = { done: true, value: null }; }
        const d = performance.now() - t; jobN++; jobMs += d; if (d > jobMax) jobMax = d;
        if (r.done) { try { done(r.value); } catch (e) { console.warn('Life: постройка', e); } } else jobs.push(BQ.push(step, prio, x, z));
      };
      jobs.push(BQ.push(step, prio, x, z));
    };
    if (!BQ) runGen = (gen, prio, done) => { let r; try { do { r = gen.next(); } while (!r.done); } catch (e) { console.warn('Life: постройка', e); r = { value: null }; } done(r.value); };
    let G = null, tGraph = 0;

    const lanesDir = (e) => { const l = G.eLan[e], c = G.eCls[e]; if (G.eOne[e]) return clamp(l || (c === 0 ? 3 : c === 1 ? 2 : 1), 1, 4); return clamp(l ? Math.round(l / 2) : (c <= 1 ? 2 : 1), 1, 4); };
    const median = (e) => (G.eCls[e] <= 1 ? 0.6 : 0.15);
    const halfW = (e) => G.eOne[e] ? lanesDir(e) * LW / 2 : lanesDir(e) * LW + median(e);
    // смещение полосы от оси (+ вправо по ходу): двустороннее — на своей стороне, одностороннее — по всей ширине
    const laneOff = (e, lane) => G.eOne[e] ? (lane - (lanesDir(e) - 1) / 2) * LW : (median(e) + (lane + 0.5) * LW) * SIDE;
    function edgeOK(e) {
      const st = G.eState[e];
      if (st) return st === 1;
      // дорога по воде (тоннель в данных или неточная маска) — не ездим
      let ok = true;
      if (G.eH[e] < 0) {
        const o = G.eOff[e], n = G.eN[e], L = G.eLen[e];
        const m = Math.min(40, Math.max(2, Math.ceil(L / 25)));
        let wet = 0, run = 0, maxRun = 0, k = 0;
        for (let i = 0; i <= m; i++) {
          const s = L * i / m; while (k < n - 2 && G.S[o + k + 1] < s) k++;
          const sl = G.S[o + k + 1] - G.S[o + k] || 1, t = (s - G.S[o + k]) / sl;
          const x = G.P[(o + k) * 2] + (G.P[(o + k + 1) * 2] - G.P[(o + k) * 2]) * t, z = G.P[(o + k) * 2 + 1] + (G.P[(o + k + 1) * 2 + 1] - G.P[(o + k) * 2 + 1]) * t;
          if (isW(x, z)) { wet++; run++; maxRun = Math.max(maxRun, run); } else run = 0;
        }
        if (maxRun >= 2 && wet / (m + 1) > 0.25) ok = false;
      }
      G.eState[e] = ok ? 1 : 2;
      return ok;
    }

    /* точка на ребре: u — расстояние от начала линии, d — направление движения */
    const EP = { x: 0, z: 0, y: 0, dx: 0, dz: 1, k: 0 };
    function edgeAt(e, u, d, kHint) {
      const o = G.eOff[e], n = G.eN[e], S = G.S, P = G.P;
      let k = kHint >= 0 && kHint < n - 1 ? kHint : 0;
      while (k < n - 2 && S[o + k + 1] < u) k++;
      while (k > 0 && S[o + k] > u) k--;
      const sl = S[o + k + 1] - S[o + k] || 1e-3, t = clamp((u - S[o + k]) / sl, 0, 1);
      const i = (o + k) * 2, x1 = P[i], z1 = P[i + 1], x2 = P[i + 2], z2 = P[i + 3];
      EP.x = x1 + (x2 - x1) * t; EP.z = z1 + (z2 - z1) * t;
      let dx = (x2 - x1) / sl, dz = (z2 - z1) / sl; if (d < 0) { dx = -dx; dz = -dz; }
      EP.dx = dx; EP.dz = dz; EP.k = k;
      const h = G.eH[e];
      EP.y = h >= 0 ? G.H[h + k] + (G.H[h + k + 1] - G.H[h + k]) * t : 0;
      return EP;
    }
    /* направление движения в начале и в конце ребра */
    const D2 = [0, 0];
    function dirAtStart(e, d) { const o = G.eOff[e], n = G.eN[e], P = G.P; let i0, i1; if (d > 0) { i0 = o; i1 = o + 1; } else { i0 = o + n - 1; i1 = o + n - 2; } const dx = P[i1 * 2] - P[i0 * 2], dz = P[i1 * 2 + 1] - P[i0 * 2 + 1], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; }
    function dirAtEnd(e, d) { const o = G.eOff[e], n = G.eN[e], P = G.P; let i0, i1; if (d > 0) { i0 = o + n - 2; i1 = o + n - 1; } else { i0 = o + 1; i1 = o; } const dx = P[i1 * 2] - P[i0 * 2], dz = P[i1 * 2 + 1] - P[i0 * 2 + 1], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; }
    const endNode = (e, d) => (d > 0 ? G.eB[e] : G.eA[e]);

    /* выбрать следующее ребро на узле; filt(e2) — можно ли туда; чаще прямо и по дороге того же класса */
    function pickNext(e, d, filt, preferCls) {
      const v = endNode(e, d), a = G.outS[v], b = G.outS[v + 1];
      const [ix, iz] = dirAtEnd(e, d);
      let tot = 0; const cand = [];
      for (let j = a; j < b; j++) {
        const code = G.outL[j], e2 = code >> 1, d2 = code & 1 ? -1 : 1;
        if (e2 === e) continue;
        if (!filt(e2)) continue;
        // тупики на двусторонних: короткие обрубки пропускаем, длинные — редко (иначе там толкучка разворачивающихся)
        let wDead = 1;
        if (!G.eOne[e2] && G.ends[d2 > 0 ? G.eB[e2] : G.eA[e2]] <= 1) { if (G.eLen[e2] < 80) continue; wDead = 0.1; }
        const [ox, oz] = dirAtStart(e2, d2), cs = ix * ox + iz * oz;
        let w = (cs > 0.7 ? 3 : cs > -0.3 ? 1.2 : 0.25) * wDead;
        if (preferCls !== undefined) { const c2 = G.eCls[e2]; w *= c2 <= preferCls ? 1.5 : c2 === preferCls + 1 ? 0.7 : 0.25; }
        cand.push(code, w, cs); tot += w;
      }
      if (!cand.length) return null;
      let x = R() * tot;
      for (let i = 0; i < cand.length; i += 3) { x -= cand[i + 1]; if (x <= 0) return [cand[i], cand[i + 2]]; }
      return [cand[cand.length - 3], cand[cand.length - 1]];
    }

    /* --- машины --- */
    const carTypes = ['sedan', 'hatch', 'suv', 'van', 'taxi', 'bus', 'truck'];
    if (style.cab) carTypes.push('cab');
    if (style.deck) carTypes.push('deck');
    const CAR_I = {};
    if (roads.length) for (const t of carTypes) CAR_I[t] = makeInst(CAR_GEO[t](), t === 'bus' || t === 'deck' || t === 'truck' ? 120 : Q.high.cars, objMat);
    const beamGeo = new THREE.PlaneGeometry(1, 1); beamGeo.rotateX(-Math.PI / 2); beamGeo.translate(0, 0, 0.5);
    { const uv = beamGeo.attributes.uv, pos = beamGeo.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) + 0.5, pos.getZ(i)); }
    const BEAM = roads.length ? makeInst(beamGeo, Q.high.cars, beamMat) : null;
    if (BEAM) BEAM.m.renderOrder = 5;
    const cars = [];
    const laneLists = new Map();
    const laneKey = (e, d, lane) => (e * 2 + (d < 0 ? 1 : 0)) * 8 + lane;
    // массивы по узлам — когда граф готов (он строится заданиями очереди)
    let nodeAppr = null, nodeUntil = null, nodeSince = null, nodeWait = null;
    if (roads.length) {
      const tg = performance.now();
      runGen(buildGraph(roads, world), 1, (g) => {
        const nN = g ? g.nN : 1;
        nodeAppr = new Int32Array(nN).fill(-1); nodeUntil = new Float32Array(nN); nodeSince = new Float32Array(nN); nodeWait = new Float32Array(nN).fill(-99);
        G = g; tGraph = performance.now() - tg; stat.graphMs = Math.round(tGraph); stat.edges = G ? G.nE : 0; stat.nodes = G ? G.nN : 0;
      });
    }
    function listAdd(c) { let l = laneLists.get(c.key); if (!l) laneLists.set(c.key, (l = [])); l.push(c); }
    function listDel(c) { const l = laneLists.get(c.key); if (!l) return; const i = l.indexOf(c); if (i >= 0) l.splice(i, 1); if (!l.length) laneLists.delete(c.key); }
    function carType(c) {
      const r = R();
      const tx = style.taxiShare;
      if (c <= 2 && r < 0.035) return style.deck && R() < 0.75 ? 'deck' : 'bus';
      if (c <= 1 && r < 0.075) return 'truck';
      if (r < 0.075 + tx) return style.cab && R() < 0.8 ? 'cab' : 'taxi';
      const q = R();
      return q < 0.45 ? 'sedan' : q < 0.68 ? 'hatch' : q < 0.92 ? 'suv' : 'van';
    }
    function carColor(t) {
      if (t === 'taxi' || t === 'cab') { const tc = style.taxi[(R() * style.taxi.length) | 0]; return [tc, tc]; }
      if (t === 'bus' || t === 'deck') return [style.bus, style.bus2];
      if (t === 'truck') { const c = pickW(CAR_COLS, 3); const box = R() < 0.6 ? [0.92, 0.92, 0.9] : [0.75, 0.72, 0.65]; return [c, box]; }
      const c = pickW(CAR_COLS, 3); return [c, c];
    }
    function spawnCar(cx, cz, rad, cam, fwd, initial) {
      const qq = qual();
      for (let tries = 0; tries < 10; tries++) {
        // половина машин — поближе к камере (их и видно), остальные равномерно по кругу
        const a = R() * TAU, r = rad * (R() < 0.45 ? 0.3 * R() : Math.sqrt(R()));
        const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
        const list = G.grid.get(G.gk(x, z)); if (!list) continue;
        // из двух случайных дорог клетки берём более крупную: на магистралях и проспектах машин больше, чем во дворах
        let e = list[(R() * list.length) | 0]; const e2 = list[(R() * list.length) | 0]; if (G.eCls[e2] < G.eCls[e]) e = e2;
        const c = G.eCls[e];
        if (R() > qq.carCls[c]) continue;
        const Le = G.eLen[e];
        if (Le < 40 && R() * 40 > Le) continue;                                                  // короткие куски — реже, по длине
        if (!G.eOne[e] && Le < 80 && (G.ends[G.eA[e]] <= 1 || G.ends[G.eB[e]] <= 1)) continue;  // обрубки-тупики
        if (!edgeOK(e)) continue;
        const d = G.eOne[e] ? 1 : (R() < 0.5 ? 1 : -1);
        const nl = lanesDir(e), lane = (R() * nl) | 0;
        const L = G.eLen[e];
        let s = R() * L;
        let p = edgeAt(e, d > 0 ? s : L - s, d, -1);
        if (!initial) { // перед глазами машина не возникает из воздуха — только выезжает с перекрёстка
          const vx = p.x - cam.x, vz = p.z - cam.z, dd = Math.hypot(vx, vz, cam.y);
          if (dd < 450 && (vx * fwd.x + vz * fwd.z) / (Math.hypot(vx, vz) || 1) > 0.35) {
            const n0 = d > 0 ? G.eA[e] : G.eB[e];
            if (G.ends[n0] < 3 || R() < 0.5) continue;
            s = 0.5; p = edgeAt(e, d > 0 ? s : L - s, d, -1);
          }
        }
        const key = laneKey(e, d, lane);
        const l = laneLists.get(key);
        const t = carType(c), len = CAR_LEN[t];
        let ok = true;
        if (l) for (const o of l) if (Math.abs(o.s - s) < (o.len + len) / 2 + 6) { ok = false; break; }
        if (!ok) continue;
        const [c1, c2] = carColor(t);
        const heavy = t === 'bus' || t === 'deck' || t === 'truck';
        const v0 = V0[c] * (0.85 + R() * 0.25) * (heavy ? 0.85 : 1);
        const car = { t, e, d, lane, s, key, len, v: v0 * 0.7, v0, acc: heavy ? 1.1 : 1.8 + R() * 0.8, c1, c2, k: -1, li: 0,
          next: -1, nextLane: 0, turnCos: 1, held: -1, bx: 0, bz: 0, ox: 0, oz: 0, rx: 0, ry: 0, rz: 0, hx: 0, hz: 1, stuck: 0, dead: false };
        const o = laneOff(e, lane); car.ox = -p.dz * o; car.oz = p.dx * o;
        car.rx = p.x + car.ox; car.rz = p.z + car.oz; car.ry = p.y; car.hx = p.dx; car.hz = p.dz; car.k = p.k;
        chooseNext(car);
        cars.push(car); listAdd(car);
        return true;
      }
      return false;
    }
    function chooseNext(car) {
      const low = qual().carCls[3] === 0, ce = G.eCls[car.e];
      const r = pickNext(car.e, car.d, (e2) => edgeOK(e2) && (!low || G.eCls[e2] <= 1 || ce > 1), ce);
      if (!r) { car.next = -1; car.turnCos = -1; return; }
      car.next = r[0]; car.turnCos = r[1];
      car.nextLane = Math.min(car.lane, lanesDir(r[0] >> 1) - 1);
    }
    function killCar(i) { const c = cars[i]; listDel(c); cars[i] = cars[cars.length - 1]; cars.pop(); }
    /* машина въехала на новую полосу: если впереди вплотную уже кто-то есть (короткие куски дорог, слияние, разворот),
       ставим её сзади — она подождёт у начала куска, а не проедет сквозь */
    function settle(car) {
      const l = laneLists.get(car.key); if (!l || l.length < 2) return;
      let ld = null;
      for (const o of l) if (o !== car && o.s >= car.s - 0.01 && (!ld || o.s < ld.s)) ld = o;
      if (!ld) return;
      const lim = ld.s - (ld.len + car.len) / 2 - 0.3;
      if (car.s > lim) { car.s = Math.max(lim, -car.len); car.v = Math.min(car.v, ld.v); }
    }
    /* разворот в тупике (на односторонней — машина исчезает и появится в другом месте) */
    function turnAround(car) {
      if (G.eOne[car.e]) { car.dead = true; return; }
      const L = G.eLen[car.e], oldOff = laneOff(car.e, car.lane);
      const p = edgeAt(car.e, car.d > 0 ? car.s : L - car.s, car.d, car.k);
      listDel(car);
      car.d = -car.d; car.s = L - car.s; car.lane = Math.min(car.lane, lanesDir(car.e) - 1);
      car.key = laneKey(car.e, car.d, car.lane); listAdd(car); settle(car);
      const newOff = laneOff(car.e, car.lane);
      // направление сменилось на обратное: смещение было (-dz, dx)·oldOff, станет (dz, −dx)·newOff
      car.bx += -p.dz * oldOff - p.dz * newOff; car.bz += p.dx * oldOff + p.dx * newOff;
      car.ox = p.dz * newOff; car.oz = -p.dx * newOff; car.v = 0;
      chooseNext(car);
    }
    /* можно ли въехать на узел (светофор или очередь на перекрёстке без светофора) */
    function mayEnter(car, v, toEnd) {
      if (G.ends[v] <= 2) return true;
      const appr = car.e * 2 + (car.d < 0 ? 1 : 0);
      if (G.sig[v]) {
        const [ix, iz] = dirAtEnd(car.e, car.d);
        const grp = Math.abs(ix * G.refX[v] + iz * G.refZ[v]) >= 0.7071 ? 0 : 1;
        const t = (clock + G.sigOff[v]) % 30;
        const green = grp === 0 ? t < 13 : t >= 15 && t < 28;
        const amber = grp === 0 ? t >= 11 && t < 13 : t >= 26 && t < 28;
        if (!green) return false;
        if (amber && toEnd > car.v * car.v / 8 + 2) return false;
        return true;
      }
      // кто первым подъехал, тот и едет; поток с одной стороны не держит перекрёсток дольше ~7 с, если ждут другие
      if (nodeUntil[v] < clock || nodeAppr[v] === appr) {
        if (nodeAppr[v] === appr && nodeUntil[v] >= clock && clock - nodeWait[v] < 0.5 && clock - nodeSince[v] > 7) return false;
        return true;
      }
      nodeWait[v] = clock;
      return false;
    }
    function reserve(car, v) {
      if (G.ends[v] <= 2 || G.sig[v]) { car.held = v; return; }
      const appr = car.e * 2 + (car.d < 0 ? 1 : 0);
      if (nodeAppr[v] !== appr || nodeUntil[v] < clock) nodeSince[v] = clock;
      nodeAppr[v] = appr; nodeUntil[v] = clock + 1.6; car.held = v;
    }
    function updateCars(dt, cam) {
      const N = cars.length;
      for (const l of laneLists.values()) { if (l.length > 1) l.sort((a, b) => a.s - b.s); for (let i = 0; i < l.length; i++) l[i].li = i; }
      for (let i = 0; i < N; i++) {
        const car = cars[i];
        const e = car.e, L = G.eLen[e];
        let gap = 1e9, vl = 0;
        const l = laneLists.get(car.key);
        if (l && car.li < l.length - 1 && l[car.li] === car) { const ld = l[car.li + 1]; gap = ld.s - car.s - (ld.len + car.len) / 2; vl = ld.v; }
        else if (car.next >= 0) {
          const l2 = laneLists.get(laneKey(car.next >> 1, car.next & 1 ? -1 : 1, car.nextLane));
          if (l2 && l2.length) { const ld = l2[0]; gap = L - car.s + ld.s - (ld.len + car.len) / 2; vl = ld.v; }
        }
        const toEnd = L - car.s;
        const v = endNode(e, car.d);
        // тупик на двусторонней — подъехать и развернуться; на односторонней (обычно въезд в тоннель, его нет в данных) — ехать дальше и исчезнуть в конце
        const deadEnd = car.next < 0 && !G.eOne[e];
        if (deadEnd && toEnd < car.len / 2 + 2) { turnAround(car); continue; }
        if (deadEnd && toEnd < 40) {
          const g2 = toEnd - car.len / 2; if (g2 < gap) { gap = Math.max(2.5, g2); vl = 0; }
        } else if (toEnd < 70 && car.held !== v) {
          if (!mayEnter(car, v, toEnd)) { const g2 = toEnd - STOP - car.len / 2; if (g2 < gap && g2 > -car.len / 2) { gap = Math.max(0, g2); vl = 0; } }
          else if (toEnd < STOP + car.len / 2 + 2 + car.v * 0.6) reserve(car, v);
        }
        let v0 = car.v0;
        if (car.turnCos < 0.8 && toEnd < 45) v0 = Math.min(v0, 4.5 + toEnd * 0.3 + Math.max(0, car.turnCos) * 6);
        const A = car.acc, B = 3.5;
        const ss = 2.2 + Math.max(0, car.v * 1.15 + car.v * (car.v - vl) / (2 * Math.sqrt(A * B)));
        let acc = A * (1 - Math.pow(car.v / Math.max(v0, 0.1), 4) - (gap < 1e8 ? (ss / Math.max(gap, 0.05)) ** 2 : 0));
        if (acc < -9) acc = -9;
        car.v = Math.max(0, car.v + acc * dt);
        let ds = car.v * dt;
        if (gap < 1e8) { const lim = Math.max(0, gap - 0.3 + vl * dt); if (ds > lim) { ds = lim; car.v = Math.min(car.v, vl + 0.5); } }
        car.s += ds;
        car.stuck = car.v < 0.2 ? car.stuck + dt : 0;
        // занятый перекрёсток держим, пока машина не отъедет от него на 8 м
        if (car.held >= 0) {
          const inNext = car.held !== v;
          if (inNext && car.s > 8) car.held = -1;
          else if (!G.sig[car.held] && G.ends[car.held] > 2) nodeUntil[car.held] = Math.max(nodeUntil[car.held], clock + 0.5);
        }
        // переход на следующее ребро
        let guard = 0;
        while (car.s >= G.eLen[car.e] && guard++ < 4) {
          const oldOff = laneOff(car.e, car.lane), od = dirAtEnd(car.e, car.d), ox0 = od[0], oz0 = od[1];
          car.s -= G.eLen[car.e];
          listDel(car);
          if (car.next < 0) {
            if (G.eOne[car.e]) { car.dead = true; break; }
            car.d = -car.d; car.s = Math.min(car.s, G.eLen[car.e] - 0.1); car.lane = Math.min(car.lane, lanesDir(car.e) - 1);
          } else {
            car.e = car.next >> 1; car.d = car.next & 1 ? -1 : 1; car.lane = car.nextLane;
          }
          car.key = laneKey(car.e, car.d, car.lane); listAdd(car); settle(car); car.k = -1;
          const nd = dirAtStart(car.e, car.d), newOff = laneOff(car.e, car.lane);
          car.bx += (-oz0 * oldOff) - (-nd[1] * newOff); car.bz += (ox0 * oldOff) - (nd[0] * newOff);
          const pv = edgeAt(car.e, car.d > 0 ? car.s : G.eLen[car.e] - car.s, car.d, -1); car.ox = -pv.dz * newOff; car.oz = pv.dx * newOff; car.k = pv.k;
          chooseNext(car);
        }
      }
      // положение и отрисовка (плавно: скачки на изломах и перекрёстках гасятся на ~5 м пути)
      for (const t in CAR_I) CAR_I[t].n = 0;
      const lights = (world.night || 0) > 0.05;
      BEAM.n = 0;
      const beams = lights && cam.y < 1500;
      for (let i = cars.length - 1; i >= 0; i--) {
        const car = cars[i];
        if (car.dead) { killCar(i); continue; }
        const L = G.eLen[car.e];
        const p = edgeAt(car.e, car.d > 0 ? car.s : L - car.s, car.d, car.k);
        const off = laneOff(car.e, car.lane);
        const ox = -p.dz * off, oz = p.dx * off;
        if (p.k !== car.k && car.k >= 0) { car.bx += car.ox - ox; car.bz += car.oz - oz; }
        car.k = p.k; car.ox = ox; car.oz = oz;
        const f = Math.exp(-car.v * dt / 4.5);
        car.bx *= f; car.bz *= f;
        const nx = p.x + ox + car.bx, nz = p.z + oz + car.bz;
        const mx = nx - car.rx, mz = nz - car.rz, ml = Math.hypot(mx, mz);
        if (ml > 0.005 && ml < 20) { const k = Math.min(1, ml / 1.0); car.hx += (mx / ml - car.hx) * k; car.hz += (mz / ml - car.hz) * k; const hl = Math.hypot(car.hx, car.hz) || 1; car.hx /= hl; car.hz /= hl; }
        const slope = ml > 0.05 && ml < 20 ? clamp((p.y - car.ry) / ml, -0.3, 0.3) : 0;
        car.rx = nx; car.rz = nz; car.ry = p.y;
        put(CAR_I[car.t], nx, p.y, nz, car.hx, slope, car.hz, 1, 1, 1, car.c1, car.c2);
        if (lights) {
          const hl = car.len / 2, hw = (car.len > 8 ? 2.5 : 1.8) / 2 - 0.3, sx = -car.hz * hw, sz = car.hx * hw;
          const fx = nx + car.hx * hl, fz = nz + car.hz * hl, bx = nx - car.hx * hl, bz = nz - car.hz * hl;
          addPt(fx + sx, p.y + 0.7, fz + sz, 1, 0.95, 0.85, 1.3); addPt(fx - sx, p.y + 0.7, fz - sz, 1, 0.95, 0.85, 1.3);
          addPt(bx + sx, p.y + 0.8, bz + sz, 1, 0.1, 0.05, 0.85); addPt(bx - sx, p.y + 0.8, bz - sz, 1, 0.1, 0.05, 0.85);
          if (beams) put(BEAM, fx, p.y + 0.14, fz, car.hx, slope, car.hz, car.len > 8 ? 5.5 : 4.6, 1, car.len > 8 ? 20 : 17);
        }
        // застрявшие (вдали — быстрее) убираем: появятся в другом месте
        if (car.stuck > 45 || (car.stuck > 15 && Math.hypot(nx - cam.x, nz - cam.z) > 500)) killCar(i);
      }
      for (const t in CAR_I) commit(CAR_I[t]);
      commit(BEAM);
    }

    /* ================= ЛЮДИ ================= */
    const PPL = makeInst(personGeo(), Q.high.people, pplMat, { iAnim: 3 });
    const people = [];
    const LM = [];
    const LMS = (window.LANDMARKS && window.LANDMARKS[cityId]) || {};
    for (const k in LMS) {
      const l = LMS[k]; if (!l || !isFinite(l.lat) || /аэропорт|аэродром/i.test(l.name || '')) continue;
      const p = world.project(l.lat, l.lon); LM.push({ x: p.x, z: p.z, r: l.h > 150 ? 110 : 80 });
    }
    const POI = [];
    for (const p of extra.pois || []) if (p && /mall|market|attraction|stadium|museum|station|theatre/.test(p.k || '')) POI.push({ x: p.x, z: p.z, r: p.k === 'mall' ? 70 : p.k === 'stadium' ? 120 : 55 });
    const PARKS = [];
    for (const w of extra.woods || []) {
      if (!w || !w.p || w.p.length < 6 || !/park|garden|beach/.test(w.k || '')) continue;
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
      for (let i = 0; i < w.p.length; i += 2) { x0 = Math.min(x0, w.p[i]); x1 = Math.max(x1, w.p[i]); z0 = Math.min(z0, w.p[i + 1]); z1 = Math.max(z1, w.p[i + 1]); }
      if ((x1 - x0) * (z1 - z0) < 1500) continue;
      PARKS.push({ p: w.p, x0, z0, x1, z1 });
    }
    const SHIRT = [[0.85, 0.15, 0.12], [0.1, 0.25, 0.6], [0.95, 0.95, 0.92], [0.1, 0.1, 0.12], [0.2, 0.5, 0.3], [0.95, 0.75, 0.15], [0.55, 0.55, 0.58], [0.85, 0.45, 0.6], [0.35, 0.6, 0.85], [0.5, 0.3, 0.2], [0.95, 0.5, 0.15]];
    const PANTS = [[0.12, 0.15, 0.3], [0.08, 0.08, 0.09], [0.35, 0.33, 0.3], [0.55, 0.5, 0.4], [0.2, 0.25, 0.45], [0.75, 0.72, 0.65]];
    function inPark(pk) { for (let i = 0; i < 12; i++) { const x = pk.x0 + R() * (pk.x1 - pk.x0), z = pk.z0 + R() * (pk.z1 - pk.z0); if (pip(x, z, pk.p) && !blocked(x, z) && !isW(x, z)) return [x, z]; } return null; }
    function nearSpot(sp) { for (let i = 0; i < 8; i++) { const a = R() * TAU, r = sp.r * (0.3 + R() * 0.7); const x = sp.x + Math.cos(a) * r, z = sp.z + Math.sin(a) * r; if (!blocked(x, z) && !isW(x, z)) return [x, z]; } return null; }
    function spawnPerson(cx, cz, rad, cam, fwd, initial) {
      const r = R();
      const base = { x: 0, z: 0, y: 0, hx: 1, hz: 0, v: 1.1 + R() * 0.5, ph: R() * TAU, amp: 0, shirt: SHIRT[(R() * SHIRT.length) | 0], pants: PANTS[(R() * PANTS.length) | 0], skin: R() < 0.7 ? R() * 0.35 : 0.35 + R() * 0.65, wait: 0, sc: 1 + (R() - 0.5) * 0.12 };   // sc — рост; s у пешехода на улице — путь вдоль ребра
      let pp = null;
      if (r < 0.28) { // у достопримечательностей и торговых центров
        const sp = []; for (const s of LM) if (Math.hypot(s.x - cx, s.z - cz) < rad + s.r) sp.push(s, s, s); for (const s of POI) if (Math.hypot(s.x - cx, s.z - cz) < rad + s.r) sp.push(s);
        if (sp.length) { const s = sp[(R() * sp.length) | 0]; const q = nearSpot(s); if (q) pp = Object.assign(base, { kind: 'spot', sp: s, x: q[0], z: q[1] }); }
      } else if (r < 0.5 && PARKS.length) {
        const pk = []; for (const p of PARKS) if (p.x1 > cx - rad && p.x0 < cx + rad && p.z1 > cz - rad && p.z0 < cz + rad) pk.push(p);
        if (pk.length) { const k = pk[(R() * pk.length) | 0]; const q = inPark(k); if (q) pp = Object.assign(base, { kind: 'park', pk: k, x: q[0], z: q[1] }); }
      }
      if (!pp && G) { // тротуар вдоль улицы
        for (let tries = 0; tries < 6 && !pp; tries++) {
          const a = R() * TAU, rr = rad * Math.sqrt(R());
          const list = G.grid.get(G.gk(cx + Math.cos(a) * rr, cz + Math.sin(a) * rr)); if (!list) continue;
          const e = list[(R() * list.length) | 0];
          if (G.eCls[e] === 0 || !edgeOK(e)) continue;
          const d = R() < 0.5 ? 1 : -1, side = R() < 0.5 ? 1 : -1, L = G.eLen[e], s = R() * L;
          const off = (halfW(e) + 1.6 + R() * 1.4) * side;
          const p = edgeAt(e, d > 0 ? s : L - s, d, -1);
          const x = p.x - p.dz * off, z = p.z + p.dx * off;
          if (blocked(x, z) || isW(x, z)) continue;
          pp = Object.assign(base, { kind: 'walk', e, d, s, off, k: p.k, x, z, y: p.y, hx: p.dx, hz: p.dz, bx: 0, bz: 0, ox: -p.dz * off, oz: p.dx * off });
        }
      }
      if (!pp) return false;
      if (!initial) { const vx = pp.x - cam.x, vz = pp.z - cam.z; if (Math.hypot(vx, vz) < 120 && (vx * fwd.x + vz * fwd.z) > 0) return false; }
      if (pp.kind !== 'walk') { pp.tx = pp.x; pp.tz = pp.z; pp.wait = R() * 4; }
      people.push(pp);
      return true;
    }
    function updatePeople(dt, cx, cz, rad) {
      PPL.n = 0;
      const A = PPL.g.attributes.iAnim.array;
      for (let i = people.length - 1; i >= 0; i--) {
        const p = people[i];
        let moving = false;
        if (p.kind === 'walk') {
          p.s += p.v * dt; moving = true;
          let L = G.eLen[p.e];
          if (p.s >= L) {
            const od = dirAtEnd(p.e, p.d), oldOff = p.off;
            const r = pickNext(p.e, p.d, (e2) => G.eCls[e2] > 0 && edgeOK(e2));
            p.s -= L;
            if (r) { p.e = r[0] >> 1; p.d = r[0] & 1 ? -1 : 1; p.off = Math.sign(oldOff) * Math.max(Math.abs(oldOff), halfW(p.e) + 1.6); }
            else { p.d = -p.d; p.off = -oldOff; }
            L = G.eLen[p.e]; p.s = Math.min(p.s, L);
            const nd = dirAtStart(p.e, p.d);
            p.bx += -od[1] * oldOff - (-nd[1] * p.off); p.bz += od[0] * oldOff - nd[0] * p.off; p.k = -1;
          }
          const q = edgeAt(p.e, p.d > 0 ? p.s : L - p.s, p.d, p.k);
          const ox = -q.dz * p.off, oz = q.dx * p.off;
          if (q.k !== p.k && p.k >= 0) { p.bx += p.ox - ox; p.bz += p.oz - oz; }
          p.k = q.k; p.ox = ox; p.oz = oz;
          const f = Math.exp(-p.v * dt / 2.5); p.bx *= f; p.bz *= f;
          p.x = q.x + ox + p.bx; p.z = q.z + oz + p.bz; p.y = q.y;
          p.hx += (q.dx - p.hx) * Math.min(1, dt * 4); p.hz += (q.dz - p.hz) * Math.min(1, dt * 4);
        } else {
          if (p.wait > 0) p.wait -= dt;
          else {
            const dx = p.tx - p.x, dz = p.tz - p.z, d = Math.hypot(dx, dz);
            if (d < 0.6) {
              p.wait = p.kind === 'spot' ? 2 + R() * 10 : R() * 5;
              const q = p.kind === 'park' ? inPark(p.pk) : nearSpot(p.sp);
              if (q && Math.hypot(q[0] - p.x, q[1] - p.z) < 160) { p.tx = q[0]; p.tz = q[1]; }
            } else {
              const st = Math.min(d, p.v * dt); const nx = p.x + dx / d * st, nz = p.z + dz / d * st;
              if (blocked(nx, nz)) { p.tx = p.x; p.tz = p.z; } else { p.x = nx; p.z = nz; moving = true; }
              p.hx += (dx / d - p.hx) * Math.min(1, dt * 5); p.hz += (dz / d - p.hz) * Math.min(1, dt * 5);
            }
          }
        }
        if (moving) p.ph += dt * p.v * 5.2;
        p.amp += ((moving ? 1 : 0) - p.amp) * Math.min(1, dt * 6);
        if (Math.hypot(p.x - cx, p.z - cz) > rad * 1.25) { people[i] = people[people.length - 1]; people.pop(); continue; }
        const j = put(PPL, p.x, p.y, p.z, p.hx, 0, p.hz, p.sc, p.sc, p.sc, p.shirt, p.pants);
        if (j >= 0) { A[j * 3] = p.ph; A[j * 3 + 1] = p.amp; A[j * 3 + 2] = p.skin; }
      }
      commit(PPL);
    }

    /* ================= КАТЕРА И КОРАБЛИ ================= */
    const boatKinds = BOATS[cityId] || BOATS.moscow;
    const BOAT_I = {};
    for (const b of boatKinds) if (!BOAT_I[b[0]]) BOAT_I[b[0]] = makeInst(BOAT_GEO[b[0]](), b[0] === 'tanker' ? 4 : 24, objMat);
    const wakeGeo = new THREE.PlaneGeometry(1, 1); wakeGeo.rotateX(-Math.PI / 2); wakeGeo.translate(0, 0, -0.5);
    { const uv = wakeGeo.attributes.uv, pos = wakeGeo.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) + 0.5, -pos.getZ(i)); }
    const WAKE = makeInst(wakeGeo, 48, wakeMat);
    const boats = [];

    /* Водные линии (реки, паромы, каналы) склеены в сеть по общим концам. Катер на линии идёт по ней, как вагон по рельсам:
       нос и корма — точки линии, смещённые к правому (по ходу) берегу, поэтому корпус всегда развёрнут вдоль реки, плавно
       проходит изгибы и не утыкается в берег. Ширину воды слева и справа от линии меряем по маске воды один раз на кусок,
       когда он впервые понадобился. Где вода кончается (конец линии, причал, суша на карте) — катер тормозит, стоит
       и разворачивается на месте. В открытой воде (гавань, пролив) остаются «свободные» катера с обходом берега лучами. */
    /* Опоры мостов. world.js рисует опоры и устои от y = −1 (под водой) вверх; нижние рёбра их граней — контуры опор.
       Берём их из геометрии мостов сразу (пока массивы вершин не ушли в видеокарту), а над водой раскладываем
       по клеткам 1 м отдельным заданием очереди. Маршрут катера у моста сдвигается в середину свободного пролёта. */
    // клетки 1 м в плитках 50×50 м (байт на клетку): без огромного Set, который при росте перестраивается рывком
    const PIERC = new Map(), PCC = 50;
    const pK = (i, j) => (i + 70000) * 140000 + (j + 70000);
    const pierNear = (x, z) => PIERC.has(pK(Math.floor(x / PCC), Math.floor(z / PCC)));
    const pierAt = (x, z) => {
      const ti = Math.floor(x / PCC), tj = Math.floor(z / PCC), t = PIERC.get(pK(ti, tj)); if (!t) return false;
      return t[Math.floor(z - tj * PCC) * PCC + Math.floor(x - ti * PCC)] === 1;
    };
    const pierPut = (x, z) => {
      const ti = Math.floor(x / PCC), tj = Math.floor(z / PCC), k = pK(ti, tj);
      let t = PIERC.get(k); if (!t) PIERC.set(k, (t = new Uint8Array(PCC * PCC)));
      t[Math.min(PCC - 1, Math.floor(z - tj * PCC)) * PCC + Math.min(PCC - 1, Math.floor(x - ti * PCC))] = 1;
    };
    let pierCells = 0;
    let pierReady = false;
    const pierEdges = [], pierSrc = [];
    try {
      for (const o of scene.children) {
        if (!o.isMesh || !o.geometry || o.geometry.index || !o.material || o.material.side !== THREE.DoubleSide) continue;
        const ga = o.geometry.attributes;
        if (!ga.aUV || !ga.aCol || !ga.position || !ga.position.array || !ga.normal || !ga.normal.array) continue;
        if (o.position.lengthSq() > 0 || o.rotation.y || o.scale.x !== 1) continue;
        pierSrc.push(ga.position.array, ga.normal.array);   // сами массивы: после загрузки в видеокарту мир обнуляет ссылки на них
      }
    } catch (e) { console.warn('Life: опоры мостов', e); }
    function* buildPiers() {
      const tp = performance.now(); let Y = 0;
      for (let m = 0; m < pierSrc.length; m += 2) {
        const P = pierSrc[m], N = pierSrc[m + 1];
        for (let t3 = 0; t3 + 8 < P.length; t3 += 9) {
          if ((++Y & 8191) === 0) yield;
          const b0 = Math.abs(P[t3 + 1] + 1) < 1e-3, b1 = Math.abs(P[t3 + 4] + 1) < 1e-3, b2 = Math.abs(P[t3 + 7] + 1) < 1e-3;
          if (b0 + b1 + b2 !== 2) continue;
          const ia = b0 ? t3 : t3 + 3, ib = b2 ? t3 + 6 : t3 + 3;
          pierEdges.push(P[ia], P[ia + 2], P[ib], P[ib + 2], N[ia], N[ia + 2]);
        }
      }
      pierSrc.length = 0;
      for (let e = 0; e < pierEdges.length; e += 6) {
        if ((++Y & 3) === 0) yield;
        const xa = pierEdges[e], za = pierEdges[e + 1], xb = pierEdges[e + 2], zb = pierEdges[e + 3], nl = Math.hypot(pierEdges[e + 4], pierEdges[e + 5]) || 1;
        const ix = -pierEdges[e + 4] / nl, iz = -pierEdges[e + 5] / nl;   // внутрь опоры
        const L = Math.hypot(xb - xa, zb - za), n = Math.max(1, Math.ceil(L / 0.5));
        for (let k = 0; k <= n; k++) {
          if ((k & 127) === 127) yield;
          const x = xa + (xb - xa) * k / n, z = za + (zb - za) * k / n;
          if (!isW(x, z) && !isW(x + ix * 2, z + iz * 2)) continue;
          for (let d = 0; d <= 2.5; d += 0.7) {
            pierPut(x + ix * d, z + iz * d); pierCells++;
          }
        }
      }
      stat.pierMs = Math.round(performance.now() - tp);
    }
    const WS = [], WNODE = new Map(), WSTEP = 15;
    const REACH = [3, 6, 9, 12, 16, 20, 25, 30, 36, 42, 50, 60, 70, 80, 95, 110, 130, 150];
    {
      const seen = new Set();
      const nodeAt = (x, z) => {
        const gx = Math.round(x / 8), gz = Math.round(z / 8);
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const l = WNODE.get((gx + i) * 65536 + gz + j); if (l) for (const n of l) if (Math.abs(n.x - x) < 6 && Math.abs(n.z - z) < 6) return n; }
        const n = { x, z, s: [] }, key = gx * 65536 + gz, l = WNODE.get(key); if (l) l.push(n); else WNODE.set(key, [n]);
        return n;
      };
      for (const w of extra.water || []) {
        if (!w || !w.p || w.p.length < 4) continue;
        const p = w.p, m = p.length;
        const k1 = p[0] + ',' + p[1] + ',' + p[m - 2] + ',' + p[m - 1] + ',' + m, k2 = p[m - 2] + ',' + p[m - 1] + ',' + p[0] + ',' + p[1] + ',' + m;
        if (seen.has(k1) || seen.has(k2)) continue; // паромные линии в данных повторяются
        seen.add(k1);
        let L = 0, x0 = p[0], z0 = p[1], x1 = p[0], z1 = p[1];
        for (let i = 2; i < m; i += 2) { L += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]); }
        if (L < 4) continue;
        const sg = { p, k: w.k, L, bb: [x0, z0, x1, z1], A: nodeAt(p[0], p[1]), B: nodeAt(p[m - 2], p[m - 1]), r: null };
        sg.A.s.push(sg); sg.B.s.push(sg); WS.push(sg);
      }
    }
    // сначала опоры мостов, затем профили всех линий воды — по заданию на линию, ближние к камере раньше
    let profN = 0;
    function startProfiles() {
      for (const sg of WS) {
        if (sg.r) continue;
        runGen(wprofGen(sg), 2, () => { profN++; }, (sg.bb[0] + sg.bb[2]) / 2, (sg.bb[1] + sg.bb[3]) / 2);
      }
    }
    if (pierSrc.length) runGen(buildPiers(), 3, () => { pierReady = true; stat.piers = pierCells; stat.pierTiles = PIERC.size; pierEdges.length = 0; startProfiles(); });
    else { pierReady = true; startProfiles(); }
    // открытая вода (море, широкий пролив): шесть проб вместо восемнадцати — профиль длинной паромной линии не даёт рывка кадра
    const REACH_FAST = [6, 16, 36, 75, 110, 150];
    function reach(x, z, nx, nz) {
      let open = true; for (const st of REACH_FAST) if (!isW(x + nx * st, z + nz * st)) { open = false; break; }
      if (open) return 150;
      let d = 0; for (const st of REACH) { if (!isW(x + nx * st, z + nz * st)) return d; d = st; } return d;
    }
    /* разрез куска через ~15 м: точки, касательные, вода слева/справа (−1 — точка на суше) */
    function wprof(sg) {   // сразу целиком (запасной путь); обычно профили считают задания очереди — ближние к камере раньше
      if (sg.r) return sg.r;
      const g = wprofGen(sg); let r; do { r = g.next(); } while (!r.done);
      return sg.r;
    }
    function* wprofGen(sg) {
      if (sg.r) return sg.r;
      const p = sg.p, m = p.length, n = Math.max(2, Math.ceil(sg.L / WSTEP) + 1), ds = sg.L / (n - 1);
      const X = new Float32Array(n), Z = new Float32Array(n), TX = new Float32Array(n), TZ = new Float32Array(n), CL = new Float32Array(n), CR = new Float32Array(n);
      let k = 0, acc = 0, sl = Math.hypot(p[2] - p[0], p[3] - p[1]);
      for (let i = 0; i < n; i++) {
        const s = i * ds;
        while (k < m - 4 && acc + sl < s) { acc += sl; k += 2; sl = Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]); }
        const t = clamp((s - acc) / (sl || 1e-3), 0, 1);
        X[i] = p[k] + (p[k + 2] - p[k]) * t; Z[i] = p[k + 1] + (p[k + 3] - p[k + 1]) * t;
      }
      for (let i = 0; i < n; i++) {
        if ((i & 31) === 31) yield;
        const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
        let tx = X[b] - X[a], tz = Z[b] - Z[a]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
        TX[i] = tx; TZ[i] = tz;
        if (!isW(X[i], Z[i])) { CL[i] = CR[i] = -1; continue; }
        CR[i] = reach(X[i], Z[i], -tz, tx); CL[i] = reach(X[i], Z[i], tz, -tx);   // право по ходу = (−tz, tx)
      }
      const NB = new Int8Array(n);   // 1 — пролёт моста: проходят по одному, запас по бортам меньше
      if (PIERC.size) yield* pierFix(n, X, Z, TX, TZ, CL, CR, NB);
      return (sg.r = { n, ds, X, Z, TX, TZ, CL, CR, NB });
    }
    /* Мост поперёк линии. Точки линии, у которых в полосе ±9 м вдоль хода есть опоры, собираем в группы (одна группа —
       один мост). Для группы — одна общая поперечная разметка (по средней точке, клетки 1 м, линии через 3 м вдоль хода
       на всю длину группы): свободные пролёты между опорами и берегами. Берём ближайший к оси пролёт шириной от 30 м
       (или самый широкий, если таких нет) и ставим точки группы и по 2 соседние с каждой стороны на прямую через его
       середину; дальше 90 м — плавный спад сдвига. Ширина воды у точек группы — половины пролёта. */
    const PLINE = [-9, -6, -3, 0, 3, 6, 9];
    const PASS = [];   // выбранные пролёты (точки в мире): у кусков линии, сходящихся у моста, — один и тот же пролёт
    function* pierFix(n, X, Z, TX, TZ, CL, CR, NB) {
      const hitA = new Int8Array(n);
      let any = false;
      for (let i = 0; i < n; i++) {
        if ((i & 15) === 15) yield;
        if (CL[i] < 0) continue;
        const nx = -TZ[i], nz = TX[i];
        let near = false;
        for (let u = -CL[i] - 12; u <= CR[i] + 12 && !near; u += 20) for (let a = -12; a <= 12; a += 12) if (pierNear(X[i] + nx * u + TX[i] * a, Z[i] + nz * u + TZ[i] * a)) { near = true; break; }
        if (!near) continue;
        let hit = false;
        for (let u = Math.floor(-CL[i]); u <= CR[i] && !hit; u++) for (const a of PLINE) if (pierAt(X[i] + nx * u + TX[i] * a, Z[i] + nz * u + TZ[i] * a)) { hit = true; break; }
        if (hit) { hitA[i] = 1; any = true; }
      }
      if (!any) return;
      yield;
      const OX = Float32Array.from(X), OZ = Float32Array.from(Z), grp = new Int8Array(n), moved = new Int8Array(n), PL = 1, RAMP = 5;
      const GL = new Float32Array(n), GR = new Float32Array(n);
      // группы: точки с опорами подряд (допускается одна точка без опор внутри) — один мост
      const groups = [];
      for (let i0 = 0; i0 < n; i0++) {
        if (!hitA[i0]) continue;
        let i1 = i0; while (i1 + 1 < n && (hitA[i1 + 1] || (i1 + 2 < n && hitA[i1 + 2]))) i1 += hitA[i1 + 1] ? 1 : 2;
        groups.push({ i0, i1, jA: Math.max(0, i0 - PL), jB: Math.min(n - 1, i1 + PL), c: 0, ok: false }); i0 = i1;
      }
      const rampOf = (c) => Math.abs(c) < 3 ? 2 : Math.max(RAMP, Math.min(24, Math.ceil(Math.abs(c) / 10)));
      // точка плато группы g со сдвигом c: прямая через середину пролёта вдоль хода в средней точке группы
      const lineAt = (g, c, j) => [g.cx + g.tx * (j - g.m) * WSTEP + g.nx * c, g.cz + g.tz * (j - g.m) * WSTEP + g.nz * c];
      // сдвиг (вектор) на краю плато группы: e — индекс края
      const dispAt = (g, c, e) => { const q = lineAt(g, c, e); return [q[0] - OX[e], q[1] - OZ[e]]; };
      // переход между краем плато e0 (сдвиг d0) и e1 (сдвиг d1) — косинусная кривая; проверка/запись
      const blend = (e0, d0, e1, d1, write) => {
        const K = e1 - e0;
        if (K > 1 && Math.hypot(d1[0] - d0[0], d1[1] - d0[1]) / (K * WSTEP) > 0.5) return false;   // круче ~27° — нельзя
        for (let j = e0 + 1; j < e1; j++) {
          const w = 0.5 * (1 - Math.cos(Math.PI * (j - e0) / K)), ddx = d0[0] + (d1[0] - d0[0]) * w, ddz = d0[1] + (d1[1] - d0[1]) * w;
          if (j <= 0 || j >= n - 1) { if (Math.hypot(ddx, ddz) > 3) return false; continue; }   // концы куска — на месте
          const x = OX[j] + ddx, z = OZ[j] + ddz;
          if (!write) { if (!isW(x, z)) return false; continue; }
          if (grp[j]) continue;
          X[j] = x; Z[j] = z; moved[j] = 1;
        }
        return true;
      };
      let prev = null;
      for (let gi = 0; gi < groups.length; gi++) {
        const g = groups[gi], i0 = g.i0, i1 = g.i1;
        const m = (i0 + i1) >> 1, cx = OX[m], cz = OZ[m], tx = TX[m], tz = TZ[m], nx = -tz, nz = tx;
        Object.assign(g, { m, cx, cz, tx, tz, nx, nz });
        let cl = 0, cr = 0; for (let j = i0; j <= i1; j++) { cl = Math.max(cl, CL[j]); cr = Math.max(cr, CR[j]); }
        const a0 = (i0 - m) * WSTEP - 12, a1 = (i1 - m) * WSTEP + 12, gaps = [];
        let ra = null;
        for (let u = Math.floor(-cl); u <= Math.ceil(cr) + 1; u++) {
          let free = u <= cr && isW(cx + nx * u, cz + nz * u);
          if (free) for (let a = a0; a <= a1; a += 3) if (pierAt(cx + nx * u + tx * a, cz + nz * u + tz * a)) { free = false; break; }
          if (free) { if (ra === null) ra = u; } else if (ra !== null) { gaps.push([ra, u - 1]); ra = null; }
        }
        yield;
        // пролёт: сначала широкие (от 14 до 30 м), потом любые от 10 м; среди них — ближе к оси
        let widest = 0;
        for (const q of gaps) widest = Math.max(widest, q[1] - q[0]);
        const need = Math.max(14, Math.min(30, widest));
        const cand = gaps.filter((q) => q[1] - q[0] >= 6).sort((q, h) => ((h[1] - h[0] >= need) - (q[1] - q[0] >= need)) || Math.abs(q[0] + q[1]) - Math.abs(h[0] + h[1]));
        for (const q of PASS) {   // этот мост уже проходит другой кусок линии — тот же пролёт
          const dx = q[0] - cx, dz = q[1] - cz, a = dx * tx + dz * tz, u = dx * nx + dz * nz;
          if (a < a0 - 30 || a > a1 + 30) continue;
          const k = cand.findIndex((h) => u >= h[0] && u <= h[1]);
          if (k > 0) cand.unshift(cand.splice(k, 1)[0]);
          if (k >= 0) break;
        }
        // проверка: плато по воде; концы куска (узлы, общие с соседними кусками) не сдвигаются больше 3 м;
        // переход от предыдущего моста (если он близко) или спад к оси — не круче ~27° и по воде
        const check = (c) => {
          for (let j = g.jA; j <= g.jB; j++) {
            const q = lineAt(g, c, j);
            if (!isW(q[0], q[1])) return false;
            if ((j === 0 || j === n - 1) && Math.abs(c) > 3) return false;
          }
          const r = rampOf(c), dA = dispAt(g, c, g.jA), dB = dispAt(g, c, g.jB);
          if (prev && g.jA - prev.jB <= rampOf(prev.c) + r) { if (!blend(prev.jB, dispAt(prev, prev.c, prev.jB), g.jA, dA, false)) return false; }
          else if (g.jA > 0 && !blend(Math.max(-1, g.jA - r - 1), [0, 0], g.jA, dA, false)) return false;
          if (g.jB < n - 1 && !blend(g.jB, dB, Math.min(n, g.jB + r + 1), [0, 0], false)) return false;
          return true;
        };
        let best = null;
        for (const q of cand) if (check((q[0] + q[1]) / 2)) { best = q; break; }
        if (!best) {   // прохода нет — катера разворачиваются перед мостом
          stat.brBlock = (stat.brBlock || 0) + 1;
          for (let j = i0; j <= i1; j++) { CL[j] = CR[j] = -1; grp[j] = 1; }
          continue;
        }
        stat.brPass = (stat.brPass || 0) + 1;
        g.c = (best[0] + best[1]) / 2; g.ok = true; g.gl = g.c - best[0]; g.gr = best[1] - g.c;
        PASS.push([cx + nx * g.c, cz + nz * g.c]);
        prev = g;
      }
      yield;
      // запись: плато, переходы между близкими мостами, спады к оси
      const okG = groups.filter((g) => g.ok);
      for (const g of okG) for (let j = g.jA; j <= g.jB; j++) {
        const q = lineAt(g, g.c, j); X[j] = q[0]; Z[j] = q[1]; grp[j] = 1; moved[j] = 1;
        if (j >= g.i0 && j <= g.i1) { GL[j] = g.gl; GR[j] = g.gr; NB[j] = 1; } else GL[j] = GR[j] = 0;
      }
      for (let k = 0; k < okG.length; k++) {
        const g = okG[k], r = rampOf(g.c), pg = okG[k - 1], ng = okG[k + 1];
        if (pg && g.jA - pg.jB <= rampOf(pg.c) + r) blend(pg.jB, dispAt(pg, pg.c, pg.jB), g.jA, dispAt(g, g.c, g.jA), true);
        else if (g.jA > 0) blend(Math.max(-1, g.jA - r - 1), [0, 0], g.jA, dispAt(g, g.c, g.jA), true);
        if (!(ng && ng.jA - g.jB <= rampOf(ng.c) + r) && g.jB < n - 1) blend(g.jB, dispAt(g, g.c, g.jB), Math.min(n, g.jB + r + 1), [0, 0], true);
      }
      yield;
      for (let i = 0; i < n; i++) {
        const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
        let tx = X[b] - X[a], tz = Z[b] - Z[a]; const l = Math.hypot(tx, tz) || 1; TX[i] = tx / l; TZ[i] = tz / l;
      }
      for (let j = 0; j < n; j++) {
        if ((j & 31) === 31) yield;
        if (grp[j] && (GL[j] || GR[j] || CL[j] === -1)) { if (GL[j] || GR[j]) { CL[j] = GL[j]; CR[j] = GR[j]; } continue; }
        if (!moved[j]) continue;
        if (!isW(X[j], Z[j])) { CL[j] = CR[j] = -1; continue; }
        CR[j] = reach(X[j], Z[j], -TZ[j], TX[j]); CL[j] = reach(X[j], Z[j], TZ[j], -TX[j]);
      }
      // страховка: у каждой точки рядом с опорами ширина воды слева/справа — до ближайшей опоры (полоса ±7,5 м вдоль хода);
      // опора на самой линии делает место непроходимым — катер развернётся перед ним
      for (let j = 0; j < n; j++) {
        if ((j & 7) === 7) yield;
        if (CL[j] < 0) continue;
        const x = X[j], z = Z[j], tx = TX[j], tz = TZ[j], nx = -tz, nz = tx;
        let near = false;
        for (let u = -Math.min(CL[j], 60); u <= Math.min(CR[j], 60) && !near; u += 20) if (pierNear(x + nx * u, z + nz * u) || pierNear(x + nx * u + tx * 7.5, z + nz * u + tz * 7.5) || pierNear(x + nx * u - tx * 7.5, z + nz * u - tz * 7.5)) near = true;
        if (!near) continue;
        for (const sd of [1, -1]) {
          const lim = Math.min(sd > 0 ? CR[j] : CL[j], 60);
          let c = lim;
          for (let u = 0; u <= lim && c === lim; u++) for (let a = -7.5; a <= 7.5; a += 2.5) if (pierAt(x + nx * u * sd + tx * a, z + nz * u * sd + tz * a)) { c = Math.max(0, u - 1); break; }
          if (c < lim) { if (sd > 0) CR[j] = c; else CL[j] = c; }
        }
      }
    }
    /* маршрут катера: куски подряд в направлении хода */
    const rNew = () => ({ X: [], Z: [], TX: [], TZ: [], CL: [], CR: [], NB: [], S: [], E: [], node: null, end: false, stop: Infinity, chk: 0 });
    function rAppend(rt, sg, d) {
      const r = wprof(sg), n = r.n, first = !rt.S.length, S0 = first ? 0 : rt.S[rt.S.length - 1];
      for (let j = first ? 0 : 1; j < n; j++) {
        const i = d > 0 ? j : n - 1 - j;
        rt.X.push(r.X[i]); rt.Z.push(r.Z[i]); rt.TX.push(r.TX[i] * d); rt.TZ.push(r.TZ[i] * d);
        rt.CL.push(d > 0 ? r.CL[i] : r.CR[i]); rt.CR.push(d > 0 ? r.CR[i] : r.CL[i]); rt.NB.push(r.NB[i]); rt.S.push(S0 + j * r.ds);
      }
      rt.E.push({ sg, d });
      rt.node = d > 0 ? sg.B : sg.A;
    }
    // в пролёте моста (nb) катер идёт по середине и по одному — хватает 1,5 м по бортам
    const passable = (cl, cr, wid, nb) => cl >= 0 && cl + cr >= wid + (nb ? 3 : 8);
    /* продлить маршрут: в узле — кусок, идущий дальше прямее всех (тот же вид линии лучше), с водой в начале */
    function rExtend(rt, wid) {
      if (rt.end || rt.stop < Infinity) return false;
      const last = rt.E[rt.E.length - 1].sg, v = rt.node, n = rt.X.length, ix = rt.TX[n - 1], iz = rt.TZ[n - 1];
      let best = null, bw = -1e9, wait = false;
      for (const sg of v.s) {
        if (sg === last || sg.A === sg.B) continue;
        if (sg.k === 'canal' && wid > 4.1) continue;
        if (!sg.r) { wait = true; continue; }   // профиль ещё не готов — продлим позже
        const d = sg.A === v ? 1 : -1, r = sg.r;
        const i1 = d > 0 ? Math.min(1, r.n - 1) : Math.max(0, r.n - 2);
        const dot = ix * r.TX[i1] * d + iz * r.TZ[i1] * d;
        if (dot < -0.3) continue;
        let ok = true;
        for (let j = 1; j <= Math.min(3, r.n - 1) && ok; j++) { const i = d > 0 ? j : r.n - 1 - j; if (!passable(r.CL[i], r.CR[i], wid, r.NB[i])) ok = false; }
        if (!ok) continue;
        const sc = dot * 2 + (sg.k === last.k ? 1 : 0) + R() * 0.8;
        if (sc > bw) { bw = sc; best = [sg, d]; }
      }
      if (wait) return false;
      if (!best) { rt.end = true; return false; }
      rAppend(rt, best[0], best[1]);
      return true;
    }
    /* развернуть маршрут: обратно по тем же кускам */
    function rReverse(rt) {
      const n = rt.S.length, T = rt.S[n - 1], o = rNew();
      for (let j = n - 1; j >= 0; j--) { o.X.push(rt.X[j]); o.Z.push(rt.Z[j]); o.TX.push(-rt.TX[j]); o.TZ.push(-rt.TZ[j]); o.CL.push(rt.CR[j]); o.CR.push(rt.CL[j]); o.NB.push(rt.NB[j]); o.S.push(T - rt.S[j]); }
      for (let j = rt.E.length - 1; j >= 0; j--) o.E.push({ sg: rt.E[j].sg, d: -rt.E[j].d });
      const e0 = rt.E[0]; o.node = e0.d > 0 ? e0.sg.A : e0.sg.B;
      return o;
    }
    /* точка маршрута на дуге s */
    const RP = { x: 0, z: 0, tx: 0, tz: 1, cl: 0, cr: 0, i: 0 };
    function rAt(rt, s, hint) {
      const S = rt.S, n = S.length;
      let i = clamp(hint | 0, 0, n - 2);
      while (i < n - 2 && S[i + 1] < s) i++;
      while (i > 0 && S[i] > s) i--;
      const t = clamp((s - S[i]) / (S[i + 1] - S[i] || 1), 0, 1);
      RP.x = rt.X[i] + (rt.X[i + 1] - rt.X[i]) * t; RP.z = rt.Z[i] + (rt.Z[i + 1] - rt.Z[i]) * t;
      let tx = rt.TX[i] + (rt.TX[i + 1] - rt.TX[i]) * t, tz = rt.TZ[i] + (rt.TZ[i + 1] - rt.TZ[i]) * t; const l = Math.hypot(tx, tz) || 1;
      RP.tx = tx / l; RP.tz = tz / l;
      RP.cl = Math.min(rt.CL[i], rt.CL[i + 1]); RP.cr = Math.min(rt.CR[i], rt.CR[i + 1]); RP.i = i;
      return RP;
    }
    /* смещение от линии: правая половина воды, с запасом до берега */
    function boatOff(b, cl, cr) {
      const need = b.wid / 2 + 4;
      if (cl < 0 || cl + cr < 2 * need) return cl < 0 ? b.off : (cr - cl) / 2;
      const mid = clamp((cr - cl) / 2, -40, 40), half = Math.min((cl + cr) / 2, 60);
      return clamp(mid + half * b.lf * (b.give ? 1.5 : 1), -cl + need, cr - need);
    }
    /* коридор для смещения: под корпусом (жёстко) и на 150 м вперёд (цель) */
    function boatWin(b) {
      const rt = b.rt, S = rt.S, n = S.length, hw = b.wid / 2 + 1.5;
      let lo = -1e9, hi = 1e9, flo = -1e9, fhi = 1e9, cl = 1e9, cr = 1e9;
      let i = clamp(b.ri, 0, n - 1); while (i > 0 && S[i] > b.s - b.len / 2) i--;
      for (; i < n && S[i] < b.s + b.len / 2 + 150; i++) {
        const l = rt.CL[i], r = rt.CR[i]; if (l < 0) continue;
        if (S[i] <= b.s + b.len / 2 + 15) { lo = Math.max(lo, -l + hw); hi = Math.min(hi, r - hw); }
        flo = Math.max(flo, -l + hw + 2.5); fhi = Math.min(fhi, r - hw - 2.5); cl = Math.min(cl, l); cr = Math.min(cr, r);
      }
      if (lo > hi) { const m = (lo + hi) / 2; lo = hi = m; }
      b.lo = lo; b.hi = hi;
      let t = boatOff(b, cl > 1e8 ? 0 : cl, cr > 1e8 ? 0 : cr);
      if (flo <= fhi) t = clamp(t, flo, fhi);
      b.offW = clamp(t, lo, hi);
    }
    function clearAround(x, z, r) { if (!isW(x, z)) return false; for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; if (!isW(x + Math.cos(a) * r, z + Math.sin(a) * r)) return false; } return true; }
    function rayFree(x, z, hx, hz, L, step) {
      let d; for (d = step; d <= L; d += step) {
        const px = x + hx * d, pz = z + hz * d;
        if (!isW(px, pz)) return d - step;
        if (PIERC.size && pierNear(px, pz)) for (let e = d - step + 1; e <= d; e++) if (pierAt(x + hx * e, z + hz * e)) return Math.max(0, e - 3);
      }
      return L;
    }
    const wetB = (x, z) => isW(x, z) && !(PIERC.size && pierNear(x, z) && pierAt(x, z));
    // корпус (борта и оконечности) не задевает опор моста; проверка только рядом с опорами
    function hullClear(x, z, hx, hz, len, wid) {
      if (!PIERC.size) return true;
      const h = len / 2;
      if (!pierNear(x, z) && !pierNear(x + hx * h, z + hz * h) && !pierNear(x - hx * h, z - hz * h)) return true;
      const px = -hz, pz = hx;
      const st = len / Math.max(4, Math.ceil(len / 1.5)), e = wid / 2 + 0.6;
      for (let u = -h - 0.6; u <= h + 0.61; u += st) for (const w of [-e, 0, e]) if (pierAt(x + hx * u + px * w, z + hz * u + pz * w)) return false;
      return true;
    }
    let boatSeq = 0;
    function spawnBoat(cx, cz, rad, cam, fwd, initial) {
      const kind = pickW(boatKinds, 1);
      const dim = BOAT_DIM[kind[0]], len = dim[0], wid = dim[1];
      const vmax = dim[2] * (0.8 + R() * 0.3);
      const bt = { id: ++boatSeq, kind: kind[0], c1: kind[2], c2: kind[3], len, wid, v: vmax * 0.7, vmax, x: 0, z: 0, hx: 0, hz: 1, rt: null, s: 0, ri: 0, off: 0, offT: 0, offW: 0, lo: -1e9, hi: 1e9, u: 0, lf: 0.35 + R() * 0.35, give: 0, lim: vmax, mode: 0, t: 0, think: R() * 0.3, turn: 0, stuck: 0, slow: false, ph: R() * 10 };
      for (let tries = 0; tries < 10; tries++) {
        if (WS.length && kind[0] !== 'tanker' && R() < 0.85) { // на линии реки, парома или канала
          const sg = WS[(R() * WS.length) | 0], bb = sg.bb;
          if (bb[2] < cx - rad || bb[0] > cx + rad || bb[3] < cz - rad || bb[1] > cz + rad) continue;
          if (sg.k === 'canal' && wid > 4.1) continue;
          if (!sg.r) continue;   // профиль ещё считается заданием очереди
          const r = sg.r, i = (R() * r.n) | 0;
          if (!passable(r.CL[i], r.CR[i], wid * 2 + 6)) continue;      // место для двух встречных
          if (Math.hypot(r.X[i] - cx, r.Z[i] - cz) > rad) continue;
          const d = R() < 0.5 ? 1 : -1, rt = rNew(); rAppend(rt, sg, d);
          const s = d > 0 ? i * r.ds : (r.n - 1 - i) * r.ds;
          if (s < len / 2 + 2) continue;
          while (rt.S[rt.S.length - 1] - s < len + 120 && rExtend(rt, wid)) { /* продлеваем */ }
          let ok = rt.S[rt.S.length - 1] - s >= len / 2 + 60;
          for (let j = 0; j < rt.S.length && ok; j++) if (rt.S[j] > s - len / 2 && rt.S[j] < s + len + 60 && !passable(rt.CL[j], rt.CR[j], wid, rt.NB[j])) ok = false;
          if (!ok) continue;
          bt.rt = rt; bt.s = s; bt.ri = 0;
          bt.ri = 0; boatWin(bt); bt.off = bt.offT = bt.offW; const P = rAt(rt, s, 0);
          bt.x = P.x - P.tz * bt.off; bt.z = P.z + P.tx * bt.off; bt.hx = P.tx; bt.hz = P.tz;
        } else { // открытая вода: гавань, пролив, залив
          const a = R() * TAU, r = rad * Math.sqrt(R()), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
          if (!clearAround(x, z, Math.max(150, len * 1.5))) continue;
          // катера держатся не дальше 600 м от берега (в открытом море их всё равно не видно)
          let shore = false; for (let k = 0; k < 8 && !shore; k++) { const q = k / 8 * TAU; if (!isW(x + Math.cos(q) * 600, z + Math.sin(q) * 600)) shore = true; }
          if (!shore) continue;
          const b2 = R() * TAU; bt.x = x; bt.z = z; bt.hx = Math.cos(b2); bt.hz = Math.sin(b2); bt.rt = null;
        }
        if (!initial) { const vx = bt.x - cam.x, vz = bt.z - cam.z; if (Math.hypot(vx, vz, cam.y) < 700 && (vx * fwd.x + vz * fwd.z) > 0) continue; }
        if (!hullClear(bt.x, bt.z, bt.hx, bt.hz, len, wid)) continue;   // не у опоры моста
        let ok = true; for (const o of boats) if (Math.hypot(o.x - bt.x, o.z - bt.z) < (o.len + len) * 0.8 + 20) { ok = false; break; }
        if (!ok) continue;
        boats.push(bt);
        return true;
      }
      return false;
    }
    /* катер на линии */
    function stepLine(b, dt) {
      let rt = b.rt;
      if (b.think <= 0) {
        b.think = 0.25;
        if (rt.S[rt.S.length - 1] - b.s < 600) rExtend(rt, b.wid);
        // суша или узость впереди — там конец пути
        if (rt.stop === Infinity) {
          const n = rt.S.length; let j = Math.max(rt.chk, b.ri);
          while (j < n && rt.S[j] < b.s + b.len / 2) j++;
          for (; j < n; j++) if (!passable(rt.CL[j], rt.CR[j], b.wid, rt.NB[j])) { rt.stop = rt.S[j]; break; }
          rt.chk = j;
        }
        // узость впереди (пролёт моста), где двоим не разойтись
        let nS = Infinity;
        { const n = rt.S.length; let j = b.ri; while (j < n && rt.S[j] < b.s - b.len / 2) j++; for (; j < n && rt.S[j] < b.s + 260; j++) if (rt.CL[j] >= 0 && rt.CL[j] + rt.CR[j] < b.wid * 2 + 12) { nS = rt.S[j]; break; } }
        // кто впереди: попутный — держим дистанцию, встречный — прижимаемся к своему берегу; у узости ждёт тот, кто от неё дальше
        b.lim = b.vmax; b.give = 0;
        for (const o of boats) if (o !== b) {
          const dx = o.x - b.x, dz = o.z - b.z, ahead = dx * b.hx + dz * b.hz;
          if (ahead <= 0 || ahead > (nS < Infinity ? 320 : 170) + b.len) continue;
          const lat = dx * -b.hz + dz * b.hx;
          const same = o.hx * b.hx + o.hz * b.hz, gap = ahead - (b.len + o.len) / 2;
          if (nS < Infinity && same < -0.3 && Math.abs(lat) < 90) {
            const myD = nS - b.s, oD = ahead - myD;
            if (myD > b.len / 2 && (myD > oD || (Math.abs(myD - oD) < 1 && b.id > o.id))) { const room = myD - b.len / 2 - 30; b.lim = Math.min(b.lim, room <= 0 ? 0 : room * 0.08); }
          }
          if (Math.abs(lat) > (b.wid + o.wid) / 2 + 8 || ahead > 170 + b.len) continue;
          if (same > 0.3) b.lim = Math.min(b.lim, gap < 12 ? 0 : gap < 60 ? o.v * 0.8 : Math.max(o.v, b.vmax * 0.6));
          else { b.give = 1; if (gap < 25) b.lim = Math.min(b.lim, 0.8); }
        }
        boatWin(b);
      }
      if (b.mode === 1) { b.v = 0; b.t -= dt; if (b.t <= 0) { b.mode = 2; b.t = 0; b.a0 = Math.atan2(b.hx, b.hz); b.sd = R() < 0.5 ? 1 : -1; } return; }
      if (b.mode === 2) { // разворот на месте
        b.t += dt; const T = 12 + b.len * 0.2, k = Math.min(1, b.t / T), a = b.a0 + b.sd * Math.PI * k * k * (3 - 2 * k);
        b.hx = Math.sin(a); b.hz = Math.cos(a);
        if (k >= 1) { const T2 = rt.S[rt.S.length - 1]; b.rt = rt = rReverse(rt); b.s = T2 - b.s; b.ri = 0; b.off = -b.off; b.offT = -b.offT; b.u = 0; b.mode = 0; b.v = 0; boatWin(b); }
        return;
      }
      const final = rt.end || rt.stop < Infinity;
      // конец известного пути — тоже стоп, пока путь не продлён; перед узостью (мостом) — с запасом на разворот
      const endS = Math.min(rt.stop - (rt.stop < Infinity ? 22 : 0), rt.S[rt.S.length - 1]) - b.len / 2 - 8;
      const rem = endS - b.s;
      let vt = b.lim;
      if (rem < 90) vt = Math.min(vt, Math.max(0, rem) * 0.06 + 0.15);
      b.v += clamp(vt - b.v, -1.0 * dt, 0.5 * dt);
      if (rem <= 0.5 && b.v < 0.6) { b.v = 0; if (final) { b.mode = 1; b.t = (b.kind === 'ferry' ? 15 : 6) + R() * 15; } return; }
      b.s += b.v * dt;
      // боковое смещение: цель — по воде чуть впереди
      // цель сглажена, боковая скорость плавно набирается и не больше 0,16 от хода: катер не «крабит» и не виляет;
      // в коридор (по ширине воды на всём корпусе и на 150 м вперёд) смещение зажато жёстко — корпус не вылезает на берег
      b.offT += (b.offW - b.offT) * Math.min(1, dt * 0.6);
      const uMax = Math.max(0.2, b.v * 0.16), uT = clamp((b.offT - b.off) * 0.15, -uMax, uMax);
      b.u += (uT - b.u) * Math.min(1, dt * 0.8);
      b.off = clamp(b.off + b.u * dt, b.lo, b.hi);
      const yaw = clamp(b.u / Math.max(b.v, 0.6), -0.16, 0.16) * b.len / 2;
      const half = b.len / 2;
      const B1 = rAt(rt, b.s + half, b.ri), bx = B1.x - B1.tz * (b.off + yaw), bz = B1.z + B1.tx * (b.off + yaw);
      const S1 = rAt(rt, Math.max(0, b.s - half), b.ri); b.ri = S1.i;
      const sx = S1.x - S1.tz * (b.off - yaw), sz = S1.z + S1.tx * (b.off - yaw);
      let hx = bx - sx, hz = bz - sz; const hl = Math.hypot(hx, hz);
      if (hl > 0.5) { hx /= hl; hz /= hl; b.hx = hx; b.hz = hz; }
      b.x = (bx + sx) / 2; b.z = (bz + sz) / 2;
    }
    /* свободный катер в открытой воде: лучи веером, обход берега и других судов */
    function stepFree(b, dt) {
      const blocked = !wetB(b.x + b.hx * b.len / 2, b.z + b.hz * b.len / 2) || !wetB(b.x + b.hx * (b.len / 2 + 3), b.z + b.hz * (b.len / 2 + 3));
      if (b.think <= 0) {
        b.think = 0.25;
        const look = 40 + b.v * 10 + b.len;
        let want = 0;
        const angs = [0, -0.35, 0.35, -0.8, 0.8, -1.3, 1.3, -2.0, 2.0];
        const free = angs.map((a) => { const c = Math.cos(a), s = Math.sin(a); return rayFree(b.x, b.z, b.hx * c - b.hz * s, b.hz * c + b.hx * s, look, 12); });
        if (free[0] >= look * 0.95 && !blocked) { // открыто: держаться середины, иногда менять курс
          const l = rayFree(b.x, b.z, b.hz, -b.hx, 240, 20), r = rayFree(b.x, b.z, -b.hz, b.hx, 240, 20);
          want = clamp((r - l) / 480, -0.3, 0.3);
          if (R() < 0.02) want += (R() - 0.5) * 0.8;
          b.slow = false;
        } else {
          let bi = 0, bv = -1e9;
          for (let k = 0; k < angs.length; k++) { const sc = free[k] - Math.abs(angs[k]) * 12; if (sc > bv) { bv = sc; bi = k; } }
          want = angs[bi] === 0 ? 0 : clamp(angs[bi] * 1.2, -1, 1);
          if (blocked || free[bi] < b.len * 0.6) want = Math.sign(angs[bi] || want || 1);   // упёрлись — разворот на месте
          b.slow = free[0] < look * 0.5 || blocked;
        }
        if (!blocked) for (const o of boats) if (o !== b) { const dx = o.x - b.x, dz = o.z - b.z, d = Math.hypot(dx, dz); if (d < (b.len + o.len) * 0.9 + 30 && dx * b.hx + dz * b.hz > 0) { const side = dx * (-b.hz) + dz * b.hx; want += side > 0 ? -0.4 : 0.4; b.slow = true; } }
        b.turn = clamp(want, -1, 1);
      }
      // поворот: angle > 0 — вправо (по часовой, если смотреть сверху)
      const rate = (b.len > 50 ? 0.12 : b.len > 20 ? 0.22 : 0.45) * b.turn;
      const c = Math.cos(rate * dt), s = Math.sin(rate * dt);
      const hx = b.hx * c - b.hz * s, hz = b.hz * c + b.hx * s;
      if (rate === 0 || hullClear(b.x, b.z, hx, hz, b.len, b.wid) || !hullClear(b.x, b.z, b.hx, b.hz, b.len, b.wid)) { b.hx = hx; b.hz = hz; }
      const vt = blocked ? 0 : b.slow ? b.vmax * 0.45 : b.vmax;
      b.v += clamp(vt - b.v, -1.5 * dt, 0.6 * dt);
      const nx = b.x + b.hx * b.v * dt, nz = b.z + b.hz * b.v * dt;
      if (!blocked && wetB(nx + b.hx * b.len / 2, nz + b.hz * b.len / 2) && hullClear(nx, nz, b.hx, b.hz, b.len, b.wid)) { b.x = nx; b.z = nz; b.stuck = Math.max(0, b.stuck - dt); } else { b.v = 0; b.stuck += dt; }
    }
    function updateBoats(dt, cx, cz, rad) {
      for (const t in BOAT_I) BOAT_I[t].n = 0;
      WAKE.n = 0;
      const lights = (world.night || 0) > 0.05;
      for (let i = boats.length - 1; i >= 0; i--) {
        const b = boats[i];
        b.think -= dt;
        if (b.rt) stepLine(b, dt); else stepFree(b, dt);
        if (b.stuck > 12 || (b.rt && b.rt.S.length > 4000) || Math.hypot(b.x - cx, b.z - cz) > rad * 1.25) { boats[i] = boats[boats.length - 1]; boats.pop(); continue; }
        const rock = Math.sin(clock * 0.9 + b.ph) * 0.012;
        put(BOAT_I[b.kind], b.x, 0, b.z, b.hx, rock, b.hz, 1, 1, 1, b.c1, b.c2);
        if (b.v > 1) put(WAKE, b.x - b.hx * b.len * 0.45, 0.25, b.z - b.hz * b.len * 0.45, b.hx, 0, b.hz, b.wid * 2.2 + b.v * 1.5, 1, b.len * 2.5 + b.v * 14);
        if (lights) {
          const hl = b.len / 2, px = -b.hz, pz = b.hx, w = b.wid / 2, y = b.len > 50 ? 4 : 1.6;
          addPt(b.x + b.hx * hl * 0.5 - px * w, y, b.z + b.hz * hl * 0.5 - pz * w, 1, 0.1, 0.08, 1.2);
          addPt(b.x + b.hx * hl * 0.5 + px * w, y, b.z + b.hz * hl * 0.5 + pz * w, 0.1, 1, 0.3, 1.2);
          addPt(b.x, Math.min(b.len * 0.2, 14) + 3, b.z, 1, 0.95, 0.85, 1.4);
        }
      }
      for (const t in BOAT_I) commit(BOAT_I[t]);
      commit(WAKE);
    }

    /* ================= АЭРОПОРТЫ ================= */
    const JET = makeInst(jetGeo(), 64, objMat);
    const GA = makeInst(gaGeo(), 24, objMat);
    const GSE_I = {}; for (const k in GSE_GEO) GSE_I[k] = makeInst(GSE_GEO[k](), 80, objMat);
    const stands = [], gseStatic = [], gseMove = [], taxis = [];
    const maskAt = (x, z) => {
      try {
        for (const pm of world.patchMasks || []) { const s = world.sampleMask(pm, x, z); if (s) return s; }
        return world.sampleMask(world.coreMask, x, z) || world.sampleMask(world.wideMask, x, z);
      } catch (e) { return null; }
    };
    /* Стоянки ищем по маске земли: перроны в ней светлее рулёжек (канал G ≈ 120…220), здания терминалов — по сетке
       столкновений world.obstacleAt. От всех полос держимся дальше 110 м — полоса игрока остаётся свободной. */
    function* buildAirports() {
      const rnd = rng(1234567);
      let Y = 0;
      const allRw = world.runways || [];
      const rwDist = (x, z) => { let m = 1e9; for (const r of allRw) { const d = segDist(x, z, r.x1, r.z1, r.x2, r.z2) - r.w / 2; if (d < m) m = d; } return m; };
      const apron = (x, z) => { const s = maskAt(x, z); return s && s[0] < 110 && s[2] < 110 && s[1] >= 112 && s[1] <= 225; };
      const paved = (x, z) => { const s = maskAt(x, z); return s && s[0] < 110 && s[2] < 120 && s[1] >= 35; };
      /* Городские дороги у аэропортов: в маске они такие же светлые, как перрон, и самолёты вставали на шоссе
         (Стамбул, Сидней). Отрезки дорог в рамках аэропортов раскладываем по клеткам 100 м; полуширина — по классу. */
      const RC = 100, rGrid = new Map(), rSeg = [], rcK = (i, j) => (i + 32768) * 65536 + (j + 32768);
      const boxes = [];
      for (const icao in world.airports || {}) { const ap = ((world.data && world.data.airports) || []).find((a) => a.icao === icao); if (ap && ap.bbox) boxes.push(ap.bbox); }
      if (boxes.length && roads) for (const r of roads) {
        if ((++Y & 1023) === 0) yield;
        const p = r.p; if (!p || p.length < 4) continue;
        const hw = [16, 11, 8, 6][clamp(r.c | 0, 0, 3)];
        for (let i = 2; i < p.length; i += 2) {
          const x1 = p[i - 2], z1 = p[i - 1], x2 = p[i], z2 = p[i + 1];
          let inBox = false;
          for (const bb of boxes) if (Math.max(x1, x2) > bb[0] - 60 && Math.min(x1, x2) < bb[2] + 60 && Math.max(z1, z2) > bb[1] - 60 && Math.min(z1, z2) < bb[3] + 60) { inBox = true; break; }
          if (!inBox) continue;
          const id = rSeg.length; rSeg.push([x1, z1, x2, z2, hw]);
          for (let ci = Math.floor((Math.min(x1, x2) - hw) / RC); ci <= Math.floor((Math.max(x1, x2) + hw) / RC); ci++)
            for (let cj = Math.floor((Math.min(z1, z2) - hw) / RC); cj <= Math.floor((Math.max(z1, z2) + hw) / RC); cj++) {
              const k = rcK(ci, cj); let l = rGrid.get(k); if (!l) rGrid.set(k, (l = [])); l.push(id);
            }
        }
      }
      const onRoad = (x, z) => {
        const l = rGrid.get(rcK(Math.floor(x / RC), Math.floor(z / RC))); if (!l) return false;
        for (const id of l) { const q = rSeg[id]; if (segDist(x, z, q[0], q[1], q[2], q[3]) < q[4]) return true; }
        return false;
      };
      for (const icao in world.airports || {}) {
        const A = world.airports[icao];
        const ap = ((world.data && world.data.airports) || []).find((a) => a.icao === icao);
        if (!ap || !ap.bbox || !A.runways.length) continue;
        const [bx0, bz0, bx1, bz1] = ap.bbox;
        if ((bx1 - bx0) * (bz1 - bz0) > 9e7) continue;
        const maxLen = Math.max(...A.runways.map((r) => r.len));
        const small = maxLen < 1300, big = maxLen > 2900;
        const livs = LIVERY[cityId] || LIVERY.moscow;
        // 1) клетки перрона
        const STEP = 14, cells = [];
        for (let x = bx0; x < bx1; x += STEP) for (let z = bz0; z < bz1; z += STEP) {
          if ((++Y & 31) === 0) yield;
          if (!apron(x, z) || blocked(x, z) || onRoad(x, z) || rwDist(x, z) < 110) continue;
          cells.push([x, z]);
        }
        if (!cells.length) continue;
        // 2) места у терминалов: ближайшее здание в одном из 12 направлений
        const cand = [];
        for (const [x, z] of cells) {
          if ((++Y & 7) === 0) yield;
          if (rnd() > 0.5) continue;
          let best = 1e9, ba = 0;
          for (let k = 0; k < 12; k++) { const a = k / 12 * TAU, hx = Math.cos(a), hz = Math.sin(a); for (let d = 6; d <= 54; d += 6) if (blocked(x + hx * d, z + hz * d)) { if (d < best) { best = d; ba = a; } break; } }
          if (best > 54) continue;
          cand.push([x, z, ba, best]);
        }
        for (let i = cand.length - 1; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; const t = cand[i]; cand[i] = cand[j]; cand[j] = t; }
        const mine = [];
        const limit = small ? 8 : big ? 40 : 26;
        for (const [x, z, a, d] of cand) {
          if ((++Y & 3) === 0) yield;
          if (mine.length >= limit) break;
          const ga = small && icao === 'LIRU';
          const wide = !small && big && rnd() < 0.28;
          const sc = ga ? 1 : small ? 0.72 : wide ? 1.6 : 1;
          const len = ga ? 8 : 38 * sc, span = ga ? 11 : 34 * (wide ? 1.75 : sc);
          const hx = Math.cos(a), hz = Math.sin(a);
          const px = x + hx * (d - 7 - len / 2), pz = z + hz * (d - 7 - len / 2); // нос в 7 м от здания
          let ok = true;
          for (const s of stands.concat(mine)) if (Math.hypot(s.x - px, s.z - pz) < (s.span + span) / 2 + 10) { ok = false; break; }
          if (!ok) continue;
          const rx = -hz, rz = hx;
          for (const [u, w] of [[0, 0], [len / 2, 0], [-len / 2, 0], [-len * 0.1, span / 2], [-len * 0.1, -span / 2], [-len / 2, span * 0.18], [-len / 2, -span * 0.18]]) {
            const qx = px + hx * u + rx * w, qz = pz + hz * u + rz * w;
            if (blocked(qx, qz) || !paved(qx, qz) || onRoad(qx, qz) || rwDist(qx, qz) < 90) { ok = false; break; }
          }
          if (!ok) continue;
          const lv = livs[(rnd() * livs.length) | 0];
          mine.push({ x: px, z: pz, hx, hz, sc, wide, ga, len, span, c1: lv[0], c2: ga ? WHITE1 : lv[1], icao });
        }
        for (const s of mine) stands.push(s);
        // 3) техника у самолётов
        for (const s of mine) {
          if (s.ga) continue;
          const rx = -s.hz, rz = s.hx, L = s.len;
          const add = (k, u, w, ang) => { const c = Math.cos(ang || 0), sn = Math.sin(ang || 0); const fx = s.hx * c - s.hz * sn, fz = s.hz * c + s.hx * sn; const x = s.x + s.hx * u + rx * w, z = s.z + s.hz * u + rz * w; if (!blocked(x, z)) gseStatic.push({ k, x, z, hx: fx, hz: fz, st: s }); };
          if (rnd() < 0.8) { add('tug', -L * 0.32, s.span * 0.16 + 5, Math.PI / 2); add('cart', -L * 0.32, s.span * 0.16 + 9, Math.PI / 2); }
          if (rnd() < 0.45) add('fuel', -L * 0.02, s.span * 0.3, 0);
          if (rnd() < 0.35) add('stairs', L * 0.33, -4.5 * s.sc, Math.PI);
          if (rnd() < 0.25) add('gbus', L * 0.15, -s.span * 0.35, 0);
        }
        // 4) проезд для техники вдоль ряда стоянок (позади хвостов)
        const big3 = mine.filter((s) => !s.ga);
        if (big3.length >= 3) {
          const pts = big3.map((s) => [s.x - s.hx * (s.len / 2 + 16), s.z - s.hz * (s.len / 2 + 16)]);
          let mx = 0, mz = 0; for (const p of pts) { mx += p[0]; mz += p[1]; } mx /= pts.length; mz /= pts.length;
          let sxx = 0, sxz = 0, szz = 0; for (const p of pts) { const dx = p[0] - mx, dz = p[1] - mz; sxx += dx * dx; sxz += dx * dz; szz += dz * dz; }
          const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz), ax = Math.cos(ang), az = Math.sin(ang);
          pts.sort((a, b) => (a[0] - mx) * ax + (a[1] - mz) * az - ((b[0] - mx) * ax + (b[1] - mz) * az));
          const path = pts.filter((p) => paved(p[0], p[1]) && !blocked(p[0], p[1]) && rwDist(p[0], p[1]) > 80);
          // не ездить сквозь здания между точками
          for (let i = path.length - 2; i >= 0; i--) { const a = path[i], b = path[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); let bad = L > 400; for (let s = 10; s < L && !bad; s += 10) { const x = a[0] + (b[0] - a[0]) * s / L, z = a[1] + (b[1] - a[1]) * s / L; if (blocked(x, z) || rwDist(x, z) < 80) bad = true; } if (bad) path.splice(i + 1); }
          if (path.length >= 2) {
            const kinds = ['tug', 'follow', 'fuel', 'gbus', 'tug'];
            for (let i = 0; i < Math.min(5, path.length); i++) gseMove.push({ k: kinds[i % kinds.length], path, seg: (rnd() * (path.length - 1)) | 0, t: rnd(), dir: rnd() < 0.5 ? 1 : -1, v: 5 + rnd() * 3, x: path[0][0], z: path[0][1], hx: 1, hz: 0, wait: 0 });
          }
        }
        // 5) рулящий самолёт: параллельная рулёжка вдоль самой длинной полосы (другие полосы не пересекает)
        if (!small) {
          const rw = A.runways.reduce((a, b) => (b.len > a.len ? b : a));
          const nx = -rw.uz, nz = rw.ux;
          let best = null;
          for (const sd of [-1, 1]) for (let off = rw.w / 2 + 120; off <= 420; off += 15) {
            yield;
            const N = Math.floor(rw.len / 25); let run = 0, bestRun = 0, runEnd = 0;
            for (let i = 0; i <= N; i++) {
              const s = i * 25, x = rw.x1 + rw.ux * s + nx * off * sd, z = rw.z1 + rw.uz * s + nz * off * sd;
              const m = maskAt(x, z); let ok = m && m[0] < 110 && m[2] < 110 && m[1] >= 35 && m[1] <= 110 && !blocked(x, z);
              if (ok) for (const r of allRw) if (segDist(x, z, r.x1, r.z1, r.x2, r.z2) < r.w / 2 + 100) { ok = false; break; }
              if (ok) { run++; if (run > bestRun) { bestRun = run; runEnd = i; } } else run = 0;
            }
            if (bestRun * 25 > 500 && (!best || bestRun > best.run)) best = { off: off * sd, run: bestRun, end: runEnd };
          }
          if (best) {
            const s1 = best.end * 25, s0 = (best.end - best.run + 1) * 25;
            const p0 = [rw.x1 + rw.ux * s0 + nx * best.off, rw.z1 + rw.uz * s0 + nz * best.off], p1 = [rw.x1 + rw.ux * s1 + nx * best.off, rw.z1 + rw.uz * s1 + nz * best.off];
            const lv = livs[(rnd() * livs.length) | 0];
            taxis.push({ p0, p1, t: rnd(), dir: 1, v: 0, x: p0[0], z: p0[1], hx: rw.ux, hz: rw.uz, wait: 0, turn: 0, c1: lv[0], c2: lv[1], sc: big && rnd() < 0.4 ? 1.5 : 1, icao });
          }
        }
      }
    }
    let tAir = 0, airReady = false;
    { const ta = performance.now(); runGen(buildAirports(), 0, () => { airReady = true; tAir = performance.now() - ta; stat.airMs = Math.round(tAir); stat.stands = stands.length; stat.taxis = taxis.length; stat.gse = gseStatic.length + gseMove.length; }); }

    function updateAirports(dt, cam, ac) {
      JET.n = 0; GA.n = 0; for (const k in GSE_I) GSE_I[k].n = 0;
      const qq = qual();
      if (!qq.planes) { commit(JET); commit(GA); for (const k in GSE_I) commit(GSE_I[k]); return; }
      const far2 = 9000 * 9000;
      const acx = ac && ac.p ? ac.p.x : 1e9, acz = ac && ac.p ? ac.p.z : 1e9;
      const lights = (world.night || 0) > 0.05;
      let n = 0;
      for (const s of stands) {
        if (n >= qq.planes * 2) break;
        s.hide = Math.hypot(s.x - acx, s.z - acz) < s.span / 2 + 30;   // на этом месте стоит самолёт игрока
        if (s.hide || (s.x - cam.x) ** 2 + (s.z - cam.z) ** 2 > far2) continue;
        n++;
        if (s.ga) put(GA, s.x, 0, s.z, s.hx, 0, s.hz, 1, 1, 1, s.c1, s.c2);
        else put(JET, s.x, 0, s.z, s.hx, 0, s.hz, s.wide ? 1.75 : s.sc, s.wide ? 1.45 : s.sc, s.wide ? 1.65 : s.sc, s.c1, s.c2);
      }
      for (const g of gseStatic) {
        if (g.st.hide || (g.x - cam.x) ** 2 + (g.z - cam.z) ** 2 > 16e6 || Math.hypot(g.x - acx, g.z - acz) < 40) continue;
        put(GSE_I[g.k], g.x, 0, g.z, g.hx, 0, g.hz, 1, 1, 1, GSE_COL[g.k], [0.85, 0.15, 0.1]);
      }
      for (const g of gseMove) {
        const P = g.path;
        if (g.wait > 0) g.wait -= dt;
        else if (Math.hypot(g.x - acx, g.z - acz) > 60) {
          const a = P[g.seg], b = P[g.seg + 1]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          g.t += g.dir * g.v * dt / L;
          if (g.t > 1 || g.t < 0) {
            g.seg += g.dir; g.t = g.dir > 0 ? 0 : 1;
            if (g.seg < 0 || g.seg >= P.length - 1) { g.dir = -g.dir; g.seg = clamp(g.seg, 0, P.length - 2); g.t = g.dir > 0 ? 0 : 1; g.wait = 3 + R() * 8; }
          }
        }
        const a = P[g.seg], b = P[g.seg + 1];
        const x = a[0] + (b[0] - a[0]) * g.t, z = a[1] + (b[1] - a[1]) * g.t;
        let fx = (b[0] - a[0]) * g.dir, fz = (b[1] - a[1]) * g.dir; const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
        g.hx += (fx - g.hx) * Math.min(1, dt * 2); g.hz += (fz - g.hz) * Math.min(1, dt * 2);
        g.x = x; g.z = z;
        if ((x - cam.x) ** 2 + (z - cam.z) ** 2 > 16e6) continue;
        put(GSE_I[g.k], x, 0, z, g.hx, 0, g.hz, 1, 1, 1, GSE_COL[g.k], [0.85, 0.15, 0.1]);
        if (lights) addPt(x, 2.3, z, 1, 0.6, 0.1, -1.2);
      }
      for (const t of taxis) {
        const dx = t.p1[0] - t.p0[0], dz = t.p1[1] - t.p0[1], L = Math.hypot(dx, dz) || 1;
        // игрок рядом на земле — стоим и ждём
        const near = Math.hypot(acx - t.x, acz - t.z) < 250 && (!ac || !ac.p || ac.p.y < 40);
        if (t.wait > 0) t.wait -= dt;
        else if (t.turn > 0) t.turn -= dt;
        else {
          t.v += clamp((near ? 0 : 8) - t.v, -2 * dt, 0.8 * dt);
          t.t += t.dir * t.v * dt / L;
          if (t.t > 1 || t.t < 0) { t.t = clamp(t.t, 0, 1); t.dir = -t.dir; t.wait = 12; t.turn = 10; t.v = 0; }
        }
        let fx = dx / L * t.dir, fz = dz / L * t.dir;
        if (t.turn > 0) { const a = (1 - t.turn / 10) * Math.PI; const c = Math.cos(a), s = Math.sin(a); const bx = -fx, bz = -fz; fx = bx * c - bz * s; fz = bz * c + bx * s; }
        t.hx = fx; t.hz = fz;
        t.x = t.p0[0] + dx * t.t; t.z = t.p0[1] + dz * t.t;
        if ((t.x - cam.x) ** 2 + (t.z - cam.z) ** 2 > far2) continue;
        put(JET, t.x, 0, t.z, t.hx, 0, t.hz, t.sc, t.sc, t.sc, t.c1, t.c2);
        addPt(t.x, 5.6 * t.sc, t.z, 1, 0.1, 0.05, -1.6);
        if (lights) { const rx = t.hz, rz = -t.hx; addPt(t.x + rx * 17 * t.sc, 3.6, t.z + rz * 17 * t.sc, 1, 0.1, 0.08, 1.2); addPt(t.x - rx * 17 * t.sc, 3.6, t.z - rz * 17 * t.sc, 0.1, 1, 0.3, 1.2); addPt(t.x + t.hx * 18 * t.sc, 2.0, t.z + t.hz * 18 * t.sc, 1, 1, 0.9, 2.5); }
      }
      commit(JET); commit(GA); for (const k in GSE_I) commit(GSE_I[k]);
    }

    /* ================= КАДР ================= */
    const fwdV = new THREE.Vector3();
    const camP = { x: 0, y: 0, z: 0 }, fwd = { x: 0, z: 1 };
    let firstCars = true, firstPeople = true, firstBoats = true, fillN = 0, fillP = 0, fillB = 0;
    let lastQ = null;
    const carList = Object.values(CAR_I).concat(BEAM ? [BEAM] : []), boatList = Object.values(BOAT_I).concat([WAKE]), airList = [JET, GA].concat(Object.values(GSE_I));
    const zero = (list) => { for (const I of list) { I.n = 0; I.m.count = 0; } };
    Object.assign(stat, { cars: 0, people: 0, boats: 0, planes: 0, ms: 0, msMax: 0, graphMs: Math.round(tGraph), airMs: Math.round(tAir), edges: G ? G.nE : 0, nodes: G ? G.nN : 0, fallbackRoads, stands: stands.length, taxis: taxis.length, gse: gseStatic.length + gseMove.length, parks: PARKS.length, waterLines: WS.length, buildMs: 0, jobMax: 0, jobN: 0, jobMs: 0, firstMs: 0 }, { piers: stat.piers || 0, pierMs: stat.pierMs || 0 });

    function update(dt, camera, w, ac) {
      if (!camera) return;
      const tu = performance.now();
      dt = clamp(dt || 0, 0, 0.1);
      clock += dt;
      const qq = qual();
      const qn = (world.settings && world.settings.quality) || 'high';
      if (qn !== lastQ) { lastQ = qn; firstCars = firstPeople = firstBoats = true; }
      camP.x = camera.position.x; camP.y = camera.position.y; camP.z = camera.position.z;
      camera.getWorldDirection(fwdV);
      const fl = Math.hypot(fwdV.x, fwdV.z);
      if (fl > 0.05) { fwd.x = fwdV.x / fl; fwd.z = fwdV.z / fl; }
      ptN = 0;
      const alt = camP.y;
      const hours = world.hours !== undefined ? world.hours : 12;
      const dayF = hours < 5 || hours >= 23 ? 0.35 : hours < 7 ? 0.55 : hours < 10 ? 1 : hours < 17 ? 0.85 : hours < 20 ? 1 : 0.6;

      // машины
      if (G && alt < 2600) {
        const rad = clamp(700 + alt * 3.5, 1000, qq.carR), cx = camP.x + fwd.x * rad * 0.35, cz = camP.z + fwd.z * rad * 0.35;
        const target = Math.round(qq.cars * dayF * (fallbackRoads ? 0.25 : 1));
        const lowQ = qq.carCls[3] === 0;
        for (let i = cars.length - 1; i >= 0; i--) { const c = cars[i]; if ((c.rx - cx) ** 2 + (c.rz - cz) ** 2 > (rad * 1.2) ** 2 || (lowQ && G.eCls[c.e] > 1)) killCar(i); }
        while (cars.length > target) killCar((R() * cars.length) | 0);
        // первое заполнение — порциями не дольше ~3 мс за кадр (раньше все 400+ машин за один кадр)
        let budget = firstCars ? target : 25, fails = 0;
        while (cars.length < target && budget > 0 && fails < (firstCars ? 500 : 40) && performance.now() - tu < 2) { if (spawnCar(cx, cz, rad, camP, fwd, firstCars)) budget--; else fails++; }
        if (!firstCars || cars.length >= target || fails >= 500 || ++fillN > 40) { firstCars = false; fillN = 0; }
        updateCars(dt, camP);
      } else zero(carList);

      // люди: только низко и близко
      if (qq.people > 0 && alt < 150) {
        const rad = 450, cx = camP.x + fwd.x * 160, cz = camP.z + fwd.z * 160;
        const target = Math.round(qq.people * (hours < 6 || hours >= 23 ? 0.3 : hours >= 20 ? 0.6 : 1));
        while (people.length > target) people.pop();
        let budget = firstPeople ? target : 12, fails = 0;
        while (people.length < target && budget > 0 && fails < (firstPeople ? 400 : 30) && performance.now() - tu < 3) { if (spawnPerson(cx, cz, rad, camP, fwd, firstPeople)) budget--; else fails++; }
        if (!firstPeople || people.length >= target || fails >= 400 || ++fillP > 40) { firstPeople = false; fillP = 0; }
        updatePeople(dt, cx, cz, rad);
      } else { people.length = 0; zero([PPL]); firstPeople = true; }

      // катера
      if (qq.boats > 0 && alt < 3500 && pierReady) {
        const rad = 2600, cx = camP.x + fwd.x * 900, cz = camP.z + fwd.z * 900;
        while (boats.length > qq.boats) boats.pop();
        let budget = firstBoats ? qq.boats : 2, fails = 0;
        while (boats.length < qq.boats && budget > 0 && fails < (firstBoats ? 160 : 6) && performance.now() - tu < 4) { if (spawnBoat(cx, cz, rad, camP, fwd, firstBoats)) budget--; else fails++; }
        if (!firstBoats || boats.length >= qq.boats || fails >= 160 || ++fillB > 40) { firstBoats = false; fillB = 0; }
        updateBoats(dt, cx, cz, rad);
      } else { boats.length = 0; zero(boatList); firstBoats = true; }

      // аэропорты
      if (alt < 6000 && airReady) updateAirports(dt, camP, ac); else zero(airList);

      pts.visible = ptN > 0;
      ptGeo.setDrawRange(0, ptN);
      if (ptN) { ptGeo.attributes.position.needsUpdate = true; ptGeo.attributes.aCol.needsUpdate = true; ptGeo.attributes.aSize.needsUpdate = true; }
      stat.cars = cars.length; stat.people = people.length; stat.boats = boats.length; stat.planes = JET.n + GA.n;
      const ms = performance.now() - tu; stat.ms = stat.ms * 0.95 + ms * 0.05; stat.msMax = Math.max(stat.msMax * 0.995, ms);
      if (ms > stat.firstMs) stat.firstMs = +ms.toFixed(2);   // самый долгий кадр жизни (с первым заполнением)
      stat.jobMax = +jobMax.toFixed(2); stat.jobN = jobN; stat.jobMs = Math.round(jobMs); stat.stepMax = stepMax; stat.profN = profN;
    }

    function dispose() {
      dead = true; for (const j of jobs) if (j && j.cancel) j.cancel(); jobs.length = 0;
      for (const o of objs) { scene.remove(o); if (o.geometry) o.geometry.dispose(); if (o.isInstancedMesh && o.dispose) { try { o.dispose(); } catch (e) { /* нет в этой версии */ } } }
      wakeGeo.dispose(); beamGeo.dispose();
      for (const m of mats) m.dispose();
      objs.length = 0; cars.length = 0; people.length = 0; boats.length = 0; laneLists.clear();
      G = null;
    }

    stat.buildMs = +(performance.now() - t0).toFixed(1);
    return { update, dispose, stats: () => Object.assign({}, stat), _dbg: { get G() { return G; }, cars, people, boats, stands, taxis, gseMove, objs, pierAt, get pierReady() { return pierReady; } } };
  }

  window.Life = {
    build(world, cityId) {
      try { return build(world, cityId); } catch (e) { console.warn('Life.build', e); return { update() {}, dispose() {}, stats: () => ({}) }; }
    },
  };
})();
