/* Над городом — знаковые сооружения: подробные модели из простых фигур Three.js.

   Как это устроено
   - Каждое сооружение — описание { id, lm | lat+lon, off, rot, clear, bridge, col, build(k, c) }.
     lm    — ключ из LANDMARKS[город] (js/config.js), либо свои lat/lon;
     off   — сдвиг в метрах [на восток, на юг] от этой точки (чтобы встать точно на пятно здания на карте);
     rot   — куда смотрит фасад, градусы по компасу. В build(): ось −Z — вперёд (к фасаду), +X — вправо, Y — вверх;
     clear — какие дома из OpenStreetMap убрать: радиус в метрах или список { x, z, r, minTop } (x на восток, z на юг);
     bridge — { half, cross }: убрать простые мосты OpenStreetMap в коридоре вдоль оси X модели;
     col   — препятствия для столкновений: { r, top, min, x, z } (цилиндр) или { w, d, top, min, x, z, rot } (коробка);
     build(k, c) — рисует модель набором k (см. класс Kit), c = { q: 0|1|2 качество, world, part(), light() }.
   - Новый город: Landmarks.register('cityId', описание или массив описаний). Можно вызывать из другого файла,
     подключённого после этого, — модели появятся при следующей загрузке города.
   - world.js вызывает Landmarks.prepare(world, cityId) до постройки кварталов и Landmarks.build(world, cityId) после. */
'use strict';

(function () {
  const D2R = Math.PI / 180;
  const REG = {};
  const RED = [1, 0.12, 0.08], WHITE = [1, 0.96, 0.88], WARM = [1, 0.8, 0.45];

  /* ---------- набор для сборки одной модели ---------- */
  class Kit {
    constructor(q, lights) {
      this.pos = []; this.nor = []; this.col = []; this.uvw = [];
      this.q = q; this.lights = lights;
      this.M = new THREE.Matrix4(); this.ox = 0; this.oz = 0;
      this._m = new THREE.Matrix4(); this._v = new THREE.Vector3();
    }
    /* число граней круглых деталей с учётом качества */
    seg(n) { return this.q === 0 ? Math.max(5, Math.round(n * 0.5)) : this.q === 1 ? Math.max(6, Math.round(n * 0.75)) : n; }
    place(x, z, rot) {
      this.ox = x; this.oz = z;
      this.M.makeRotationY(-(rot || 0) * D2R); this.M.setPosition(x, 0, z);
    }
    _push(x, y, z, nx, ny, nz, c, style) {
      this.pos.push(x, y, z); this.nor.push(nx, ny, nz); this.col.push(c[0], c[1], c[2]);
      const hl = Math.hypot(nx, nz);
      const rx = x - this.ox, rz = z - this.oz;
      this.uvw.push(hl > 0.35 ? (rx * nz - rz * nx) / hl : rx, y, style);
    }
    /* любая геометрия Three.js; m — местная матрица; col — цвет [r,g,b] или функция (x, y, z) → цвет */
    add(geo, col, style, m, flat) {
      const g = geo.index ? geo.toNonIndexed() : geo;
      this._m.copy(this.M); if (m) this._m.multiply(m);
      g.applyMatrix4(this._m);
      if (flat || !g.attributes.normal) g.computeVertexNormals();
      const p = g.attributes.position.array, n = g.attributes.normal.array;
      const fn = typeof col === 'function';
      for (let i = 0; i < p.length; i += 3) {
        let nx = n[i], ny = n[i + 1], nz = n[i + 2];
        const l = Math.hypot(nx, ny, nz); if (l > 1e-6) { nx /= l; ny /= l; nz /= l; } else { nx = 0; ny = 1; nz = 0; }
        this._push(p[i], p[i + 1], p[i + 2], nx, ny, nz, fn ? col(p[i], p[i + 1], p[i + 2]) : col, style);
      }
      if (g !== geo) g.dispose();
      geo.dispose();
    }
    _mat(x, y, z, ry, rx, rz) {
      const m = new THREE.Matrix4();
      if (ry || rx || rz) m.makeRotationFromEuler(new THREE.Euler(rx || 0, -(ry || 0) * D2R, rz || 0, 'YXZ'));
      m.setPosition(x, y, z);
      return m;
    }
    /* коробка: w по X, h по Y, d по Z; (x, y, z) — центр основания */
    box(w, h, d, x, y, z, col, style, ry) { this.add(new THREE.BoxGeometry(w, h, d), col, style, this._mat(x, y + h / 2, z, ry)); }
    /* цилиндр или усечённый конус: rb — радиус внизу, rt — вверху */
    cyl(rb, rt, h, x, y, z, col, style, seg, open) { this.add(new THREE.CylinderGeometry(rt, rb, h, this.seg(seg || 16), 1, !!open), col, style, this._mat(x, y + h / 2, z)); }
    /* гранёная призма или пирамида (n граней) */
    prism(n, rb, rt, h, x, y, z, col, style, ry) { this.add(new THREE.CylinderGeometry(rt, rb, h, n, 1, false), col, style, this._mat(x, y + h / 2, z, (ry || 0) + 180 / n), true); }
    sphere(r, x, y, z, col, style, sx, sy, sz, seg) {
      const m = this._mat(x, y, z); m.scale(new THREE.Vector3(sx || 1, sy || 1, sz || 1));
      this.add(new THREE.SphereGeometry(r, this.seg(seg || 14), this.seg(seg ? Math.round(seg * 0.7) : 10)), col, style, m);
    }
    /* полусфера-купол высотой h */
    dome(r, h, x, y, z, col, style, seg) {
      const m = this._mat(x, y, z); m.scale(new THREE.Vector3(1, h / r, 1));
      this.add(new THREE.SphereGeometry(r, this.seg(seg || 20), this.seg(8), 0, Math.PI * 2, 0, Math.PI / 2), col, style, m);
    }
    /* тело вращения: prof — [[радиус, высота], …] снизу вверх */
    lathe(prof, x, y, z, col, style, seg) {
      this.add(new THREE.LatheGeometry(prof.map((p) => new THREE.Vector2(Math.max(p[0], 0.001), p[1])), this.seg(seg || 20)), col, style, this._mat(x, y, z));
    }
    /* луковичная глава: r — наибольший радиус, h — высота вместе с остриём */
    onion(r, h, x, y, z, col, style, seg) {
      const P = [[0.52, 0], [0.80, 0.10], [0.98, 0.22], [1.0, 0.30], [0.93, 0.42], [0.74, 0.55], [0.48, 0.68], [0.24, 0.80], [0.08, 0.92], [0.0, 1.0]];
      this.lathe(P.map((p) => [p[0] * r, p[1] * h]), x, y, z, col, style, seg || 14);
    }
    /* полосатая луковичная глава (витая): два цвета, twist — закрутка в градусах */
    onionStriped(r, h, x, y, z, cA, cB, style, twist, stripes) {
      const P = [[0.52, 0], [0.80, 0.10], [0.98, 0.22], [1.0, 0.30], [0.93, 0.42], [0.74, 0.55], [0.48, 0.68], [0.24, 0.80], [0.08, 0.92], [0.01, 1.0]];
      const n = (stripes || 8) * 2, tw = (twist || 0) * D2R;
      const pt = (i, j) => { const a = j / n * Math.PI * 2 + tw * P[i][1]; return [x + Math.cos(a) * P[i][0] * r, y + P[i][1] * h, z + Math.sin(a) * P[i][0] * r]; };
      for (let i = 0; i < P.length - 1; i++) for (let j = 0; j < n; j++) this.quad(pt(i, j), pt(i, j + 1), pt(i + 1, j + 1), pt(i + 1, j), (j & 1) ? cA : cB, style, [x, y + h * 0.4, z]);
    }
    /* брус между двумя точками (решётки, тросы, шпили) */
    beam(a, b, w, col, style, d) {
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz);
      if (L < 1e-4) return;
      const m = new THREE.Matrix4();
      m.makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / L, dy / L, dz / L)));
      m.setPosition((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
      this.add(new THREE.BoxGeometry(w, L, d || w), col, style, m);
    }
    /* ломаная из брусьев */
    path(pts, w, col, style, d) { for (let i = 0; i < pts.length - 1; i++) this.beam(pts[i], pts[i + 1], w, col, style, d); }
    torus(R, tube, x, y, z, col, style, m, seg) {
      const mm = this._mat(x, y, z); if (m) mm.multiply(m);
      this.add(new THREE.TorusGeometry(R, tube, this.q ? 6 : 4, this.seg(seg || 48)), col, style, mm);
    }
    /* плоская фигура [[x, y], …] с отверстиями, выдавленная на depth вдоль Z (по центру) */
    extrude(outline, holes, depth, col, style, m) {
      const sh = new THREE.Shape(outline.map((p) => new THREE.Vector2(p[0], p[1])));
      for (const h of holes || []) sh.holes.push(new THREE.Path(h.map((p) => new THREE.Vector2(p[0], p[1]))));
      const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false, curveSegments: 6 });
      g.translate(0, 0, -depth / 2);
      this.add(g, col, style, m, true);
    }
    tri(a, b, c, col, style, away) {
      const M = this.M, v = this._v;
      const A = v.set(a[0], a[1], a[2]).applyMatrix4(M).toArray(), B = v.set(b[0], b[1], b[2]).applyMatrix4(M).toArray(), C = v.set(c[0], c[1], c[2]).applyMatrix4(M).toArray();
      let nx = (B[1] - A[1]) * (C[2] - A[2]) - (B[2] - A[2]) * (C[1] - A[1]);
      let ny = (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]);
      let nz = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
      const l = Math.hypot(nx, ny, nz); if (l < 1e-9) return;
      nx /= l; ny /= l; nz /= l;
      if (away) { // нормаль наружу — от точки away
        const W = v.set(away[0], away[1], away[2]).applyMatrix4(M);
        if (nx * ((A[0] + B[0] + C[0]) / 3 - W.x) + ny * ((A[1] + B[1] + C[1]) / 3 - W.y) + nz * ((A[2] + B[2] + C[2]) / 3 - W.z) < 0) { nx = -nx; ny = -ny; nz = -nz; }
      }
      for (const P of [A, B, C]) this._push(P[0], P[1], P[2], nx, ny, nz, col, style);
    }
    quad(a, b, c, d, col, style, away) { this.tri(a, b, c, col, style, away); this.tri(a, c, d, col, style, away); }
    /* оболочка по сечениям: secs — [{ y, pts: [[x, z], …] }] с одинаковым числом точек */
    loft(secs, col, style, cap) {
      for (let i = 0; i < secs.length - 1; i++) {
        const s0 = secs[i], s1 = secs[i + 1], n = s0.pts.length;
        let cx = 0, cz = 0; for (const p of s0.pts) { cx += p[0] / n; cz += p[1] / n; }
        const aw = [cx, (s0.y + s1.y) / 2, cz];
        const c = typeof col === 'function' ? col(i, secs.length - 1) : col;
        for (let j = 0; j < n; j++) {
          const j2 = (j + 1) % n;
          this.quad([s0.pts[j][0], s0.y, s0.pts[j][1]], [s0.pts[j2][0], s0.y, s0.pts[j2][1]], [s1.pts[j2][0], s1.y, s1.pts[j2][1]], [s1.pts[j][0], s1.y, s1.pts[j][1]], c, style, aw);
        }
      }
      if (cap !== false) {
        const s = secs[secs.length - 1], n = s.pts.length;
        let cx = 0, cz = 0; for (const p of s.pts) { cx += p[0] / n; cz += p[1] / n; }
        const c = typeof col === 'function' ? col(secs.length - 1, secs.length - 1) : col;
        for (let j = 0; j < n; j++) { const j2 = (j + 1) % n; this.tri([cx, s.y, cz], [s.pts[j][0], s.y, s.pts[j][1]], [s.pts[j2][0], s.y, s.pts[j2][1]], c, cap > 1 ? cap : 0.5, [cx, s.y - 10, cz]); }
      }
    }
    /* огонь: заградительный, подсветка и т. п. (dir ≥ 2 — проблесковый) */
    light(x, y, z, col, size, dir) {
      const v = this._v.set(x, y, z).applyMatrix4(this.M);
      const L = this.lights;
      L.pos.push(v.x, v.y, v.z); L.col.push(col[0], col[1], col[2]); L.size.push(size || 3); L.dir.push(dir || 0);
    }
    mesh(mat) {
      if (!this.pos.length) return null;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
      geo.setAttribute('aCol', new THREE.Float32BufferAttribute(this.col, 3));
      geo.setAttribute('aUV', new THREE.Float32BufferAttribute(this.uvw, 3));
      geo.computeBoundingSphere();
      this.pos = this.nor = this.col = this.uvw = null;
      return new THREE.Mesh(geo, mat);
    }
  }

  /* ---------- сечения для loft ---------- */
  const ngon = (n, r, rot, cx, cz, sx, sz) => { const a = []; for (let i = 0; i < n; i++) { const t = (i / n) * Math.PI * 2 + (rot || 0) * D2R; a.push([(cx || 0) + Math.cos(t) * r * (sx || 1), (cz || 0) + Math.sin(t) * r * (sz || 1)]); } return a; };
  const rect = (w, d, rot, cx, cz) => { const c = Math.cos((rot || 0) * D2R), s = Math.sin((rot || 0) * D2R); return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map((p) => [(cx || 0) + p[0] * c - p[1] * s, (cz || 0) + p[0] * s + p[1] * c]); };
  const shape = (n, fn, rot, cx, cz) => { const a = []; for (let i = 0; i < n; i++) { const t = (i / n) * Math.PI * 2; const r = fn(t); const tt = t + (rot || 0) * D2R; a.push([(cx || 0) + Math.cos(tt) * r, (cz || 0) + Math.sin(tt) * r]); } return a; };
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp01 = (t) => Math.max(0, Math.min(1, t));

  /* ---------- общие конструкторы ---------- */

  /* Висячий мост. Ось моста — вдоль X. P: span — пролёт между пилонами, side — боковые пролёты, approach — подходы,
     towerH, deckH, deckW, tower: 'gothic' | 'steel' | 'portal', cols: { tower, cable, deck } */
  function suspension(k, P) {
    const half = P.span / 2, end = half + P.side, total = end + (P.approach || 0);
    const W = P.deckW, cz = W / 2 + (P.cableOut || 0.5), q = k.q;
    const C = P.cols, st = P.tstyle || 5;
    const endH = P.endH === undefined ? 2 : P.endH;
    const hy = (x) => { const a = Math.abs(x); if (a <= (P.flat === undefined ? end : P.flat)) return P.deckH; const f = P.flat === undefined ? end : P.flat; const t = clamp01((a - f) / Math.max(1, total - f)); return lerp(P.deckH, endH, t * t * (3 - 2 * t)); };
    // полотно
    const stepD = total * 2 / (q ? 36 : 20), th = P.deckT || 3;
    for (let x = -total; x < total - 0.1; x += stepD) {
      const x2 = Math.min(total, x + stepD);
      k.beam([x, hy(x) - th / 2, 0], [x2, hy(x2) - th / 2, 0], th, C.deck, 0.5, W);
      k.beam([x, hy(x) + 0.05, 0], [x2, hy(x2) + 0.05, 0], 0.3, [0.2, 0.2, 0.21], 0.5, W - 2);
    }
    // опоры подходов
    for (let x = half + 60; x < total - 20; x += 70) for (const s of [-1, 1]) if (hy(s * x) > 8) k.box(3, hy(s * x) - th, W * 0.5, s * x, 0, 0, C.pier || [0.60, 0.60, 0.58], 0.5);
    // пилоны
    for (const s of [-1, 1]) {
      const x = s * half, H = P.towerH;
      if (P.tower === 'gothic') {
        const tw = W + 10, td = 13;
        k.box(td + 6, 6, tw + 8, x, 0, 0, C.tower, st);
        // два стрельчатых проёма над полотном
        const o = [[-tw / 2, 6], [tw / 2, 6], [tw / 2, H - 4], [tw / 2 + 1, H - 4], [tw / 2 + 1, H], [-tw / 2 - 1, H], [-tw / 2 - 1, H - 4], [-tw / 2, H - 4]];
        const aw = tw * 0.27, a0 = P.deckH + 1, a1 = P.deckH + 22, ap = P.deckH + 34;
        const holes = [-1, 1].map((sd) => { const c = sd * tw * 0.235; return [[c - aw / 2, a0], [c + aw / 2, a0], [c + aw / 2, a1], [c + aw * 0.3, a1 + (ap - a1) * 0.6], [c, ap], [c - aw * 0.3, a1 + (ap - a1) * 0.6], [c - aw / 2, a1]]; });
        k.extrude(o, holes, td, C.tower, st, k._mat(x, 0, 0, 90));
        for (const sd of [-1, 0, 1]) k.box(td + 3, H * 0.62, 3, x, 6, sd * tw * 0.47, C.tower, st);
      } else if (P.tower === 'steel') {
        const lw = 9, lz = W / 2 + 3;
        k.box(18, 5, W + 26, x, 0, 0, C.pier || [0.6, 0.6, 0.6], 0.5);
        for (const sd of [-1, 1]) for (const ex of [-1, 1]) for (const ez of [-1, 1]) k.beam([x + ex * lw / 2, 5, sd * lz + ez * lw / 2 * 1.1], [x + ex * lw / 2 * 0.8, H, sd * lz + ez * lw / 2 * 0.8], 1.6, C.tower, st);
        const np = q ? 9 : 5;
        for (let i = 0; i < np; i++) {
          const y0 = 5 + (H - 5) * i / np, y1 = 5 + (H - 5) * (i + 1) / np;
          for (const sd of [-1, 1]) for (const ex of [-1, 1]) { k.beam([x + ex * lw / 2, y0, sd * lz - lw / 2], [x + ex * lw / 2, y1, sd * lz + lw / 2], 0.7, C.tower, st); k.beam([x + ex * lw / 2, y0, sd * lz + lw / 2], [x + ex * lw / 2, y1, sd * lz - lw / 2], 0.7, C.tower, st); }
          for (const sd of [-1, 1]) for (const ez of [-1, 1]) { k.beam([x - lw / 2, y0, sd * lz + ez * lw / 2], [x + lw / 2, y1, sd * lz + ez * lw / 2], 0.7, C.tower, st); k.beam([x + lw / 2, y0, sd * lz + ez * lw / 2], [x - lw / 2, y1, sd * lz + ez * lw / 2], 0.7, C.tower, st); }
          for (const sd of [-1, 1]) k.box(lw, 0.8, lw, x, y1 - 0.4, sd * lz, C.tower, st);
          // связи между ногами (кроме проезда)
          if (y0 > P.deckH + 14 || y1 < P.deckH - 6) { k.beam([x, y0, -lz + lw / 2], [x, y1, lz - lw / 2], 1.0, C.tower, st); k.beam([x, y0, lz - lw / 2], [x, y1, -lz + lw / 2], 1.0, C.tower, st); }
        }
        k.box(lw, 6, lz * 2 + lw, x, H - 6, 0, C.tower, st);
        k.box(lw, 5, lz * 2, x, P.deckH + 12, 0, C.tower, st);
        k.box(lw, 4, lz * 2, x, P.deckH - 9, 0, C.tower, st);
      } else {
        const lz = W / 2 + 2.5, lw = P.legW || 6;
        k.box(lw * 2.2, 5, W + 20, x, 0, 0, C.pier || [0.62, 0.62, 0.62], 0.5);
        for (const sd of [-1, 1]) k.loft([{ y: 5, pts: rect(lw * 1.5, lw * 1.25, 0, x, sd * lz) }, { y: H, pts: rect(lw, lw * 0.85, 0, x, sd * (lz - 1)) }], C.tower, st);
        const bars = P.bars || [P.deckH - 7, P.deckH + (H - P.deckH) * 0.52, H - 5];
        for (const y of bars) k.box(lw * 0.8, 5, lz * 2, x, y, 0, C.tower, st);
      }
      for (const sd of [-1, 1]) k.light(x, H + 2, sd * cz, RED, 4);
    }
    // тросы
    const mid = P.deckH + (P.sagClear || 4), top = P.towerH - 1;
    const cy = (x) => { const a = Math.abs(x); if (a <= half) return mid + (top - mid) * Math.pow(a / half, 2); const t = (a - half) / P.side; return lerp(top, hy(x) + 1.5, t) - Math.sin(t * Math.PI) * P.side * 0.03; };
    const cw = P.cableW || 1.1, nC = q ? 28 : 14;
    for (const sd of [-1, 1]) {
      const pts = [];
      for (let i = 0; i <= nC; i++) { const x = -end + (2 * end) * i / nC; pts.push([x, cy(x), sd * cz]); }
      // точки ровно на пилонах, чтобы трос не срезал вершину
      for (const s of [-1, 1]) pts.push([s * half, top, sd * cz]);
      pts.sort((a, b) => a[0] - b[0]);
      k.path(pts, cw, C.cable, st);
      // подвески
      const ns = q === 2 ? 64 : q === 1 ? 40 : 22;
      for (let i = 1; i < ns; i++) { const x = -end + (2 * end) * i / ns; const yc = cy(x), yd = hy(x); if (yc - yd > 3 && Math.abs(Math.abs(x) - half) > 6) k.beam([x, yd, sd * cz], [x, yc, sd * cz], P.hangW || 0.3, C.cable, st); }
      // «ожерелье» огней
      const nl = Math.round(end * 2 / (P.lampStep || 45));
      for (let i = 0; i <= nl; i++) { const x = -end + (2 * end) * i / nl; k.light(x, cy(x) + 1, sd * cz, P.lamp || WHITE, 1.6); }
    }
  }

  /* Сталинская высотка. P: col, tiers [{ w, d, y0, y1 }], turrets { y0, y1, r, at: [[x, z]] }, spire { y0, y1, r },
     wings [{ a (угол от +X, градусы), len, w, h, tower }] */
  function stalin(k, P) {
    const c = P.col, trim = [c[0] * 1.08, c[1] * 1.08, c[2] * 1.08], gold = [0.93, 0.74, 0.28];
    for (const w of P.wings || []) {
      const a = w.a * D2R, cx = Math.cos(a), sz = Math.sin(a), r0 = w.from || 0;
      k.box(w.len, w.h, w.w, cx * (r0 + w.len / 2), 0, sz * (r0 + w.len / 2), c, 4.2, w.a);
      k.box(w.len + 1, 1.5, w.w + 1, cx * (r0 + w.len / 2), w.h, sz * (r0 + w.len / 2), trim, 5.1, w.a);
      if (w.tower) {
        const tx = cx * (r0 + w.len), tz = sz * (r0 + w.len), t = w.tower;
        k.box(t.w, t.h, t.w, tx, 0, tz, c, 4.6, w.a);
        k.box(t.w * 0.62, t.h * 0.16, t.w * 0.62, tx, t.h, tz, c, 4.3, w.a);
        k.prism(4, t.w * 0.3, 0.3, t.h * 0.2, tx, t.h * 1.16, tz, trim, 5.1, w.a);
      }
    }
    P.tiers.forEach((t, i) => {
      k.box(t.w, t.y1 - t.y0, t.d, 0, t.y0, 0, c, 4.1 + i * 0.2);
      k.box(t.w + 1.6, 1.6, t.d + 1.6, 0, t.y1 - 0.2, 0, trim, 5.1);
      // зубцы-парапет по углам яруса
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.prism(4, 1.6, 0.4, 5, sx * (t.w / 2 - 1), t.y1 + 1.2, sz * (t.d / 2 - 1), trim, 5.1);
    });
    if (P.turrets) for (const p of P.turrets.at) {
      const T = P.turrets;
      k.box(T.r * 2, T.y1 - T.y0, T.r * 2, p[0], T.y0, p[1], c, 4.5);
      k.box(T.r * 1.3, (T.y1 - T.y0) * 0.22, T.r * 1.3, p[0], T.y1, p[1], c, 4.3);
      k.prism(4, T.r * 0.75, 0.3, (T.y1 - T.y0) * 0.42, p[0], T.y1 + (T.y1 - T.y0) * 0.22, p[1], trim, 5.1);
    }
    const S = P.spire, top = P.tiers[P.tiers.length - 1];
    // восьмигранный фонарь и шпиль со звездой
    k.prism(8, S.r * 1.9, S.r * 1.5, (S.y1 - S.y0) * 0.24, 0, S.y0, 0, c, 4.4);
    k.prism(8, S.r * 1.25, S.r * 0.9, (S.y1 - S.y0) * 0.12, 0, S.y0 + (S.y1 - S.y0) * 0.24, 0, trim, 5.1);
    k.prism(8, S.r * 0.85, 0.35, (S.y1 - S.y0) * 0.58, 0, S.y0 + (S.y1 - S.y0) * 0.36, 0, gold, 7.2);
    k.sphere(S.r * 0.34, 0, S.y1 - (S.y1 - S.y0) * 0.05, 0, gold, 7.2);
    k.light(0, S.y1 + 1, 0, RED, 4.5);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.light(sx * top.w / 2, top.y1 + 2, sz * top.d / 2, RED, 2.5);
  }

  /* Решётчатая башня (Эйфелева, Токийская). P: H1 — где ноги сходятся, H2 — верх решётки, w(y) — расстояние от оси до ноги,
     e(y) — половина сечения ноги, hw(y) — полуширина ствола выше H1, col(y), n1, n2 — число панелей, t — толщина пояса */
  function lattice(k, P) {
    const st = P.style, col = P.col, q = k.q;
    const n1 = q ? P.n1 : Math.ceil(P.n1 / 2), n2 = q ? P.n2 : Math.ceil(P.n2 / 2);
    const tc = P.t, td = P.t * 0.42;
    const X = (a, b, y0, y1) => { const c = col((y0 + y1) / 2); k.beam(a(y0), b(y1), td, c, st); k.beam(b(y0), a(y1), td, c, st); };
    // ноги
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const ch = (ex, ez) => (y) => [sx * (P.w(y) + ex * P.e(y)), y, sz * (P.w(y) + ez * P.e(y))];
      const C = [ch(-1, -1), ch(1, -1), ch(1, 1), ch(-1, 1)];
      for (let i = 0; i < n1; i++) {
        const y0 = P.H1 * i / n1, y1 = P.H1 * (i + 1) / n1;
        for (let j = 0; j < 4; j++) { k.beam(C[j](y0), C[j](y1), tc, col((y0 + y1) / 2), st); X(C[j], C[(j + 1) % 4], y0, y1); k.beam(C[j](y1), C[(j + 1) % 4](y1), td, col(y1), st); }
      }
    }
    // ствол
    const T = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map((s) => (y) => [s[0] * P.hw(y), y, s[1] * P.hw(y)]);
    for (let i = 0; i < n2; i++) {
      const f0 = i / n2, f1 = (i + 1) / n2;
      const y0 = P.H1 + (P.H2 - P.H1) * (1 - Math.pow(1 - f0, 1.25)), y1 = P.H1 + (P.H2 - P.H1) * (1 - Math.pow(1 - f1, 1.25));
      for (let j = 0; j < 4; j++) { k.beam(T[j](y0), T[j](y1), tc * 0.85, col((y0 + y1) / 2), st); X(T[j], T[(j + 1) % 4], y0, y1); k.beam(T[j](y1), T[(j + 1) % 4](y1), td, col(y1), st); }
    }
  }

  /* Барабан с колоннадой и куполом (соборы). */
  function drumDome(k, x, y, z, P) {
    k.cyl(P.r, P.r, P.drumH, x, y, z, P.wall, P.wst || 5.2, 20);
    if (P.cols) for (let i = 0; i < P.cols; i++) { const a = i / P.cols * Math.PI * 2; k.cyl(P.colR || 0.8, P.colR || 0.8, P.drumH * 0.8, x + Math.cos(a) * (P.r + 1.6), y, z + Math.sin(a) * (P.r + 1.6), P.colCol || P.wall, P.wst || 5.2, 6); }
    if (P.cols) k.cyl(P.r + 2.6, P.r + 2.6, 1.4, x, y + P.drumH * 0.8, z, P.wall, P.wst || 5.2, 20);
    const dy = y + P.drumH;
    if (P.onion) k.onion(P.r * 1.12, P.domeH, x, dy, z, P.dome, P.dst || 7.2, 18);
    else k.dome(P.r * (P.domeK || 0.97), P.domeH, x, dy, z, P.dome, P.dst || 7.2, 22);
    let ty = dy + P.domeH * (P.onion ? 0.96 : 1);
    if (P.lantern) { k.cyl(P.lantern.r, P.lantern.r, P.lantern.h, x, ty - 0.5, z, P.lantern.col || P.wall, P.wst || 5.2, 10); ty += P.lantern.h - 0.5; k.dome(P.lantern.r * 1.05, P.lantern.r * 1.3, x, ty, z, P.dome, P.dst || 7.2, 10); ty += P.lantern.r * 1.3; }
    if (P.cross) { k.box(0.5, P.cross, 0.5, x, ty - 0.3, z, [0.95, 0.78, 0.3], 7.2); k.box(P.cross * 0.45, 0.45, 0.45, x, ty + P.cross * 0.62, z, [0.95, 0.78, 0.3], 7.2); }
    return ty + (P.cross || 0);
  }

  /* двускатная крыша: конёк вдоль Z; w — ширина, h — высота конька, len — длина */
  function gable(k, w, h, len, x, y, z, col, style, ry) {
    k.extrude([[-w / 2, 0], [w / 2, 0], [0, h]], null, len, col, style, k._mat(x, y, z, ry || 0));
  }

  const MODELS = { nyc: [], moscow: [], spb: [], paris: [], london: [], tokyo: [] };

  /* ====================== НЬЮ-ЙОРК ====================== */
  MODELS.nyc.push({
    id: 'liberty', lm: 'liberty', off: [-3, 0], rot: 146, clear: 45,
    col: [{ r: 44, top: 9 }, { r: 15, top: 47 }, { r: 6, top: 94 }],
    build(k) {
      const gr = [0.70, 0.66, 0.58], cu = [0.43, 0.70, 0.61];
      // форт-звезда (11 лучей) и постамент
      const star = (ro, ri) => { const a = []; for (let i = 0; i < 22; i++) { const t = i / 22 * Math.PI * 2, r = i % 2 ? ri : ro; a.push([Math.cos(t) * r, Math.sin(t) * r]); } return a; };
      k.loft([{ y: 0, pts: star(48, 35) }, { y: 8, pts: star(46.5, 34) }], gr, 5.1);
      k.box(46, 3, 46, 0, 7, 0, [0.62, 0.6, 0.55], 5.1);
      k.loft([{ y: 10, pts: rect(31, 31) }, { y: 18, pts: rect(27, 27) }], gr, 5.2);
      k.loft([{ y: 18, pts: rect(20, 20) }, { y: 41, pts: rect(16.5, 16.5) }], gr, 5.2);
      k.box(19.5, 1.6, 19.5, 0, 39.5, 0, gr, 5.2);
      k.box(15, 6, 15, 0, 41, 0, gr, 5.2);
      const b = 47;
      // фигура в мантии
      k.lathe([[5.3, 0], [4.7, 6], [4.0, 14], [3.4, 22], [3.7, 27], [4.0, 30], [2.7, 32.4], [1.3, 33.6]], 0, b, 0, cu, 5.4, 14);
      k.sphere(2.15, 0, b + 35.4, -0.2, cu, 5.4, 0.95, 1.12, 1);
      k.cyl(2.25, 2.25, 0.9, 0, b + 36.5, -0.2, cu, 5.4, 12);
      for (let i = -3; i <= 3; i++) { const a = i * 24 * D2R; k.beam([Math.sin(a) * 2.0, b + 37 + Math.cos(a) * 0.4, -0.4], [Math.sin(a) * 5.4, b + 37 + Math.cos(a) * 3.8, -0.9], 0.55, cu, 5.4); }
      // правая рука с факелом
      k.beam([2.7, b + 30.5, 0], [4.7, b + 41.5, -0.6], 1.7, cu, 5.4);
      k.cyl(0.55, 0.65, 2.6, 4.8, b + 41.2, -0.6, cu, 5.4, 8);
      k.cyl(0.6, 1.5, 1.1, 4.8, b + 43.7, -0.6, cu, 5.4, 10);
      k.sphere(1.05, 4.8, b + 45.6, -0.6, [1.0, 0.80, 0.25], 6.3, 1, 1.55, 1);
      k.light(4.8, b + 46.5, -0.6, WARM, 5);
      // левая рука со скрижалью
      k.beam([-2.7, b + 29.5, 0], [-3.5, b + 23.5, -2.2], 1.5, cu, 5.4);
      k.box(0.7, 4.4, 2.7, -4.0, b + 21, -2.5, cu, 5.4, 10);
    },
  });

  MODELS.nyc.push({
    id: 'esb', lm: 'esb', off: [-1, 2], rot: 29, clear: 55,
    col: [{ w: 130, d: 58, top: 25 }, { w: 80, d: 46, top: 112 }, { w: 61, d: 41, top: 320 }, { r: 9, top: 381 }, { r: 3, top: 443 }],
    build(k) {
      const lime = [0.74, 0.71, 0.65], met = [0.80, 0.82, 0.86];
      const T = [[129, 57, 0, 25], [102, 50, 25, 90], [78, 46, 90, 112], [61, 41, 112, 255], [53, 36, 255, 290], [43, 30, 290, 320]];
      T.forEach((t, i) => { k.box(t[0], t[3] - t[2], t[1], 0, t[2], 0, lime, 4.15 + i * 0.13); });
      // выступающие «плечи» ствола — характерный силуэт
      k.box(40, 200 - 112, 47, 0, 112, 0, lime, 4.5);
      k.box(67, 170 - 112, 30, 0, 112, 0, lime, 4.6);
      k.box(45, 3, 32, 0, 318, 0, [0.9, 0.9, 0.95], 6.1);
      // причальная мачта в стиле ар-деко
      k.cyl(8, 7, 40, 0, 320, 0, met, 6.1, 12);
      for (let i = 0; i < 4; i++) { const a = i * 90 * D2R; k.box(2.4, 34, 6.5, Math.sin(a) * 8.5, 320, Math.cos(a) * 8.5, met, 6.1, i * 90); }
      k.cyl(7, 5.2, 9, 0, 360, 0, met, 6.1, 12);
      k.dome(5.2, 12, 0, 369, 0, met, 6.1, 12);
      k.cyl(1.7, 0.5, 62, 0, 381, 0, [0.75, 0.75, 0.78], 5.1, 6);
      for (const y of [392, 404, 416]) k.cyl(2.6, 2.6, 0.8, 0, y, 0, [0.7, 0.7, 0.72], 5.1, 6);
      k.light(0, 444, 0, RED, 5); k.light(0, 412, 0, RED, 3.5); k.light(0, 444, 0, WHITE, 5, 2.3);
    },
  });

  MODELS.nyc.push({
    id: 'wtc', lm: 'wtc', off: [16, -29], rot: -18, clear: 45,
    col: [{ w: 62, d: 62, top: 57 }, { r: 37, top: 250 }, { r: 30, top: 421 }, { r: 4, top: 541 }],
    build(k) {
      const gl = [0.55, 0.68, 0.80], h = 30.5, y0 = 57, y1 = 406;
      k.box(61, y0, 61, 0, 0, 0, [0.62, 0.72, 0.80], 8.2);
      const A = [[-h, -h], [h, -h], [h, h], [-h, h]];
      const B = A.map((p, i) => { const n = A[(i + 1) % 4]; return [(p[0] + n[0]) / 2, (p[1] + n[1]) / 2]; });
      const aw = [0, (y0 + y1) / 2, 0];
      for (let i = 0; i < 4; i++) {
        const a = A[i], a2 = A[(i + 1) % 4], b = B[i], b2 = B[(i + 1) % 4];
        k.tri([a[0], y0, a[1]], [a2[0], y0, a2[1]], [b[0], y1, b[1]], gl, 3.3 + i * 0.1, aw);
        k.tri([a2[0], y0, a2[1]], [b2[0], y1, b2[1]], [b[0], y1, b[1]], gl, 3.5 + i * 0.1, aw);
      }
      k.loft([{ y: y1, pts: B }, { y: 417, pts: B }], [0.7, 0.78, 0.85], 8.3);
      k.cyl(13, 13, 4, 0, 417, 0, [0.6, 0.62, 0.65], 5.1, 16);
      k.cyl(3.4, 0.7, 120, 0, 421, 0, [0.82, 0.84, 0.88], 6.1, 8);
      for (const y of [440, 462, 484, 506]) k.cyl(4.4, 4.4, 0.9, 0, y, 0, [0.7, 0.72, 0.75], 5.1, 8);
      k.light(0, 542, 0, WHITE, 6, 2.6); k.light(0, 542, 0, RED, 5); k.light(0, 480, 0, RED, 3.5);
    },
  });

  MODELS.nyc.push({
    id: 'chrysler', lm: 'chrysler', off: [17, 2], rot: 29, clear: 38,
    col: [{ w: 60, d: 62, top: 60 }, { w: 34, d: 34, top: 250 }, { r: 7, top: 282 }, { r: 2, top: 319 }],
    build(k) {
      const br = [0.80, 0.79, 0.76], dk = [0.36, 0.37, 0.40], st = [0.80, 0.83, 0.86];
      [[60, 62, 0, 20], [54, 54, 20, 60], [40, 40, 60, 95], [32, 32, 95, 200], [27, 27, 200, 236]].forEach((t, i) => k.box(t[0], t[3] - t[2], t[1], 0, t[2], 0, br, 4.1 + i * 0.15));
      k.box(33, 3, 33, 0, 197, 0, dk, 5.1);
      // орлы-горгульи по углам
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.beam([sx * 12.5, 233, sz * 12.5], [sx * 19, 234, sz * 19], 1.6, st, 7.3);
      // корона: семь уступов-арок из нержавеющей стали
      const ys = [236, 246, 254, 261, 267, 272, 276.5, 280.5], ss = [27, 25, 22, 18.5, 14.8, 11, 7.4, 4.6];
      for (let i = 0; i < ys.length - 1; i++) {
        k.loft([{ y: ys[i], pts: rect(ss[i], ss[i]) }, { y: ys[i + 1], pts: rect(ss[i + 1], ss[i + 1]) }], st, 7.3);
        // треугольные окна «солнечные лучи»
        for (let f = 0; f < 4; f++) { const a = f * 90 * D2R, r = (ss[i] + ss[i + 1]) / 4 + 0.15; k.light(Math.sin(a) * r, (ys[i] + ys[i + 1]) / 2, Math.cos(a) * r, WARM, 2.2); }
      }
      k.loft([{ y: 280.5, pts: rect(4.6, 4.6) }, { y: 319, pts: rect(0.3, 0.3) }], st, 7.3);
      k.light(0, 320, 0, RED, 4.5);
    },
  });

  const NYC_STEEL = [0.62, 0.65, 0.68];
  MODELS.nyc.push({
    id: 'brooklyn', lm: 'brooklyn', off: [43, 46], rot: 46.6, clear: [{ x: -167, z: -177, r: 45 }, { x: 167, z: 177, r: 45 }], bridge: { half: 800, cross: 60 },
    col: [{ w: 16, d: 40, top: 84, x: -243 }, { w: 16, d: 40, top: 84, x: 243 }, { w: 1054, d: 28, top: 43, min: 34 }],
    build(k) { suspension(k, { span: 486, side: 284, approach: 230, towerH: 84, deckH: 40, deckW: 26, tower: 'gothic', cableW: 0.9, cols: { tower: [0.63, 0.55, 0.46], cable: [0.78, 0.76, 0.70], deck: [0.47, 0.44, 0.42] } }); },
  });
  MODELS.nyc.push({
    id: 'gwb', lm: 'gwb', off: [0, 5], rot: 14.5, bridge: { half: 960, cross: 110 },
    col: [{ w: 14, d: 50, top: 184, x: -533 }, { w: 14, d: 50, top: 184, x: 533 }, { w: 1447, d: 38, top: 68, min: 53 }],
    build(k) { suspension(k, { span: 1067, side: 190, approach: 70, towerH: 184, deckH: 65, deckW: 36, deckT: 9, tower: 'steel', cableW: 1.5, lampStep: 60, cols: { tower: NYC_STEEL, cable: NYC_STEEL, deck: [0.5, 0.52, 0.55] } }); },
  });
  MODELS.nyc.push({
    id: 'verrazzano', lm: 'verrazzano', off: [-62, 29], rot: -23, clear: [{ x: -597, z: 253, r: 40 }, { x: 597, z: -253, r: 40 }], bridge: { half: 1400, cross: 110 },
    col: [{ w: 14, d: 46, top: 211, x: -649 }, { w: 14, d: 46, top: 211, x: 649 }, { w: 2038, d: 34, top: 72, min: 58 }],
    build(k) { suspension(k, { span: 1298, side: 370, approach: 110, towerH: 211, deckH: 69, deckW: 32, deckT: 8, tower: 'portal', legW: 8, cableW: 1.5, lampStep: 70, cols: { tower: [0.58, 0.66, 0.72], cable: [0.58, 0.66, 0.72], deck: [0.5, 0.52, 0.55] } }); },
  });

  /* ====================== МОСКВА ====================== */
  const CREAM = [0.86, 0.80, 0.67], GOLD = [0.96, 0.76, 0.27], WHITEST = [0.93, 0.92, 0.88], BRICK = [0.66, 0.24, 0.17];

  function star5(k, x, y, z, R, ry, col) {
    const o = []; for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 + Math.PI / 2, r = i % 2 ? R * 0.42 : R; o.push([Math.cos(a) * r, Math.sin(a) * r]); }
    k.extrude(o, null, R * 0.4, col || [1, 0.10, 0.10], 6.2, k._mat(x, y, z, ry || 0));
  }

  MODELS.moscow.push({
    id: 'kremlin', lm: 'kremlin', rot: 0, clear: [{ x: 45, z: 142, r: 10 }],
    col: [{ r: 9, top: 81, x: 45, z: 142 }],
    build(k) {
      // рубиновые звёзды на башнях (сами башни и стены уже есть на карте)
      for (const s of [[242, 67, -57, 125], [17, 70, -276, 30], [-181, 80, -30, 100], [-244, 57.7, 433, 20]]) {
        k.cyl(0.35, 0.2, 3.2, s[0], s[1], s[2], GOLD, 7.2, 6);
        star5(k, s[0], s[1] + 4.6, s[2], 2.5, s[3]);
        k.light(s[0], s[1] + 4.6, s[2], RED, 3.5);
      }
      // колокольня Ивана Великого
      const x = 45, z = 142;
      k.prism(8, 9, 8.2, 36, x, 0, z, WHITEST, 5.2);
      k.prism(8, 9.4, 9.4, 1.2, x, 36, z, WHITEST, 5.2);
      k.prism(8, 7.2, 6.6, 19, x, 37, z, WHITEST, 5.3);
      k.prism(8, 7.6, 7.6, 1, x, 56, z, WHITEST, 5.3);
      k.prism(8, 5.6, 5.2, 9, x, 57, z, WHITEST, 5.4);
      k.cyl(4.3, 4.0, 6.5, x, 66, z, WHITEST, 5.4, 12);
      k.cyl(4.3, 4.3, 1.3, x, 70.5, z, GOLD, 7.2, 12);
      k.onion(4.9, 8.2, x, 71.5, z, GOLD, 7.2, 14);
      k.box(0.4, 3.4, 0.4, x, 79, z, GOLD, 7.2); k.box(1.6, 0.35, 0.35, x, 81, z, GOLD, 7.2);
      for (const d of [[0, 5.1], [5.1, 0], [0, -5.1], [-5.1, 0]]) k.box(d[0] ? 0.3 : 2.4, 5, d[0] ? 2.4 : 0.3, x + d[0] * 1.35, 44, z + d[1] * 1.35, [0.16, 0.16, 0.18], 0.5);
    },
  });

  MODELS.moscow.push({
    id: 'basil', lm: 'basil', off: [-2, 5], rot: 16, clear: 46,
    col: [{ r: 24, top: 30 }, { r: 8, top: 65 }],
    build(k) {
      const wh = [0.93, 0.90, 0.84], gr = [0.20, 0.52, 0.30];
      // подклет с галереей
      k.box(44, 7, 44, 0, 0, 0, BRICK, 5.1);
      k.box(46, 1.2, 46, 0, 7, 0, wh, 5.1);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { k.box(7, 4, 7, sx * 22, 0, sz * 22, BRICK, 5.2); k.prism(4, 5.4, 0.3, 7, sx * 22, 4, sz * 22, gr, 5.2); }
      // центральный шатровый столп
      k.prism(8, 7.4, 7.0, 24, 0, 8, 0, BRICK, 5.3);
      for (let i = 0; i < 8; i++) { const a = (i + 0.5) / 8 * Math.PI * 2; k.prism(3, 2.6, 0.2, 5, Math.cos(a) * 6.3, 31, Math.sin(a) * 6.3, wh, 5.3); }
      k.prism(8, 7.4, 7.4, 1.2, 0, 31.5, 0, wh, 5.3);
      k.prism(8, 6.6, 1.5, 22, 0, 32.5, 0, [0.62, 0.30, 0.20], 5.3);
      for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; k.beam([Math.cos(a) * 6.6, 32.7, Math.sin(a) * 6.6], [Math.cos(a) * 1.5, 54.5, Math.sin(a) * 1.5], 0.5, [0.25, 0.55, 0.35], 5.3); }
      k.cyl(1.5, 1.5, 2.6, 0, 54.5, 0, wh, 5.3, 8);
      k.onion(2.3, 5.2, 0, 57, 0, GOLD, 7.2, 12);
      k.box(0.3, 3, 0.3, 0, 61.6, 0, GOLD, 7.2); k.box(1.3, 0.3, 0.3, 0, 63.4, 0, GOLD, 7.2);
      // четыре больших придела по сторонам света: у каждого своя глава
      const big = [[0, -13, [0.20, 0.50, 0.75], [0.93, 0.92, 0.88], 40, 34], [13, 0, [0.82, 0.20, 0.16], [0.95, 0.93, 0.85], -40, 31], [0, 13, [0.22, 0.55, 0.30], [0.95, 0.80, 0.25], 40, 33], [-13, 0, [0.85, 0.45, 0.15], [0.20, 0.50, 0.30], -40, 31]];
      for (const b of big) {
        k.prism(8, 4.9, 4.5, b[5] - 8, b[0], 8, b[1], (b[0] + b[1]) > 0 ? BRICK : [0.72, 0.30, 0.20], 5.3);
        k.prism(8, 5.2, 5.2, 1, b[0], b[5] - 4, b[1], wh, 5.3);
        k.cyl(3.4, 3.4, 3, b[0], b[5], b[1], wh, 5.3, 10);
        k.onionStriped(5.0, 10.5, b[0], b[5] + 3, b[1], b[2], b[3], 5.5, b[4], 8);
        k.box(0.25, 2.4, 0.25, b[0], b[5] + 13.2, b[1], GOLD, 7.2);
      }
      // четыре малых придела по диагоналям
      const small = [[9.5, -9.5, [0.20, 0.55, 0.32], [0.90, 0.25, 0.18], 0], [9.5, 9.5, [0.25, 0.45, 0.80], [0.93, 0.92, 0.88], 30], [-9.5, 9.5, [0.90, 0.75, 0.20], [0.22, 0.50, 0.30], 0], [-9.5, -9.5, [0.80, 0.22, 0.18], [0.20, 0.50, 0.30], -30]];
      for (const s of small) {
        k.prism(8, 3.4, 3.1, 14, s[0], 8, s[1], wh, 5.4);
        k.cyl(2.3, 2.3, 2.4, s[0], 22, s[1], BRICK, 5.4, 8);
        k.onionStriped(3.5, 7.4, s[0], 24.2, s[1], s[2], s[3], 5.5, s[4], 6);
        k.box(0.22, 1.8, 0.22, s[0], 31.4, s[1], GOLD, 7.2);
      }
      // колокольня с шатром
      k.box(7.5, 22, 7.5, 21, 0, 16, BRICK, 5.2);
      k.prism(8, 4.6, 0.4, 17, 21, 22, 16, gr, 5.2);
      k.onion(1.2, 2.8, 21, 39, 16, GOLD, 7.2, 8);
    },
  });

  MODELS.moscow.push({
    id: 'savior', lm: 'savior', off: [-3, 1], rot: 34, clear: [{ x: 0, z: 0, r: 62, minTop: 20 }],
    col: [{ w: 74, d: 74, top: 45 }, { r: 17, top: 103 }],
    build(k) {
      const wh = [0.93, 0.92, 0.87], br = [0.60, 0.50, 0.34];
      k.box(58, 38, 58, 0, 0, 0, wh, 5.2);
      for (let i = 0; i < 4; i++) {
        // рукава креста с килевидными закомарами
        const a = i * 90;
        const m = k._mat(0, 0, 0, a);
        const P = (x, y, z) => { const v = new THREE.Vector3(x, y, z).applyMatrix4(m); return [v.x, v.y, v.z]; };
        const c = P(0, 0, -33);
        k.box(34, 38, 10, c[0], 0, c[2], wh, 5.3, a);
        for (const dx of [-11, 0, 11]) { const g = P(dx, 38, -33); k.extrude([[-5.4, 0], [5.4, 0], [5.4, 3], [2.6, 6.4], [0, 8.6], [-2.6, 6.4], [-5.4, 3]], null, 10, wh, 5.3, k._mat(g[0], 38, g[2], a)); }
        // бронзовые врата и окна
        for (const dx of [-11, 0, 11]) { const d = P(dx, 2, -38.1); k.box(4.4, dx ? 20 : 24, 0.4, d[0], 2, d[2], br, 5.1, a); }
      }
      // главный купол
      drumDome(k, 0, 38, 0, { r: 15, drumH: 28, wall: wh, cols: 20, colR: 0.9, dome: GOLD, onion: true, domeH: 31, cross: 8 });
      for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; k.box(1.6, 15, 0.5, Math.cos(a) * 15.1, 44, Math.sin(a) * 15.1, [0.20, 0.22, 0.26], 0.5, 90 + a / D2R); }
      // четыре звонницы
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const x = sx * 23, z = sz * 23;
        k.prism(8, 7.6, 7.2, 20, x, 38, z, wh, 5.4);
        for (let i = 0; i < 8; i++) { const a = (i + 0.5) / 8 * Math.PI * 2; k.box(2.6, 9, 0.5, x + Math.cos(a) * 6.9, 45, z + Math.sin(a) * 6.9, [0.18, 0.2, 0.24], 0.5, 90 + a / D2R); }
        k.onion(7.4, 15.5, x, 58, z, GOLD, 7.2, 14);
        k.box(0.4, 4.5, 0.4, x, 72.6, z, GOLD, 7.2); k.box(1.9, 0.4, 0.4, x, 75.4, z, GOLD, 7.2);
      }
    },
  });

  MODELS.moscow.push({
    id: 'ostankino', lm: 'ostankino', off: [-3, -3], rot: 0, clear: 40,
    col: [{ r: 30, top: 20 }, { r: 16, top: 63 }, { r: 11, top: 385 }, { r: 4, top: 540 }],
    build(k) {
      const con = [0.80, 0.80, 0.78], dk = [0.30, 0.32, 0.35], wh = [0.92, 0.92, 0.92], rd = [0.85, 0.16, 0.12];
      // конус на десяти опорах
      k.lathe([[30, 0], [26, 8], [19, 22], [13, 42], [9.6, 63], [8.6, 110], [7.4, 200], [6.2, 300], [5.8, 325]], 0, 0, 0, con, 5.2, 20);
      for (let i = 0; i < 10; i++) { const a = (i + 0.5) / 10 * Math.PI * 2; k.box(8, 15, 1, Math.cos(a) * 26.4, 0, Math.sin(a) * 26.4, [0.16, 0.17, 0.19], 0.5, 90 + a / D2R); }
      // пояса-балконы на стволе
      for (const y of [112, 147, 200, 243, 269, 296]) k.cyl(y < 220 ? 9.8 : 8.4, y < 220 ? 9.8 : 8.4, 2.2, 0, y, 0, con, 5.3, 16);
      // смотровая площадка и ресторан «Седьмое небо»
      k.lathe([[5.8, 0], [10.5, 4], [11.2, 6]], 0, 322, 0, con, 5.3, 20);
      k.cyl(11.2, 11.2, 12, 0, 328, 0, dk, 3.4, 20);
      k.cyl(11.8, 11.8, 1.2, 0, 340, 0, con, 5.3, 20);
      k.cyl(9.2, 9.2, 10, 0, 341, 0, dk, 3.6, 20);
      k.cyl(9.8, 8.0, 3, 0, 351, 0, con, 5.3, 20);
      k.cyl(6.4, 5.6, 31, 0, 354, 0, con, 5.3, 14);
      for (const y of [362, 372]) k.cyl(8.2, 8.2, 1.6, 0, y, 0, con, 5.3, 14);
      // стальная антенна в красно-белую полоску
      const A = [[385, 420, 3.6], [420, 454, 3.0], [454, 478, 2.3], [478, 503, 1.7], [503, 523, 1.1], [523, 540, 0.6]];
      A.forEach((s, i) => { k.cyl(s[2], s[2] * 0.92, s[1] - s[0], 0, s[0], 0, i % 2 ? wh : rd, 5.5, 8); k.cyl(s[2] + 1.3, s[2] + 1.3, 0.9, 0, s[0], 0, dk, 0.5, 8); });
      for (const y of [541, 503, 454, 385, 340, 243, 147]) for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2, r = y > 385 ? 2.5 : y > 320 ? 12 : 10; k.light(Math.cos(a) * r, y, Math.sin(a) * r, RED, y > 500 ? 5 : 3.2); }
      k.light(0, 542, 0, WHITE, 5, 2.4);
    },
  });

  MODELS.moscow.push({
    id: 'msu', lm: 'msu', off: [35, 41], rot: 45, clear: 100,
    col: [{ w: 190, d: 34, top: 72 }, { w: 78, d: 62, top: 112 }, { w: 50, d: 46, top: 140 }, { r: 15, top: 185 }, { r: 4, top: 240 }],
    build(k) {
      stalin(k, {
        col: CREAM,
        tiers: [{ w: 76, d: 60, y0: 0, y1: 110 }, { w: 50, d: 44, y0: 110, y1: 138 }, { w: 27, d: 27, y0: 138, y1: 166 }],
        turrets: { y0: 80, y1: 128, r: 8, at: [[-33, -25], [33, -25], [33, 25], [-33, 25]] },
        spire: { y0: 166, y1: 240, r: 6.2 },
        wings: [{ a: 0, from: 36, len: 52, w: 30, h: 72, tower: { w: 22, h: 90 } }, { a: 180, from: 36, len: 52, w: 30, h: 72, tower: { w: 22, h: 90 } }],
      });
      // звезда в венке колосьев, часы на боковых башнях
      star5(k, 0, 236.5, 0, 4.2, 0, GOLD);
      k.box(40, 12, 8, 0, 0, -32, CREAM, 5.2); k.box(44, 2, 10, 0, 12, -32, [0.9, 0.86, 0.75], 5.2);
      for (let i = -4; i <= 4; i++) k.cyl(1.1, 1.1, 12, i * 4.4, 0, -37.5, [0.92, 0.88, 0.78], 5.2, 6);
    },
  });

  MODELS.moscow.push({
    id: 'ukraine', lm: 'ukraine', off: [-34, 26], rot: 63, clear: 62,
    col: [{ w: 60, d: 42, top: 70 }, { w: 40, d: 36, top: 102 }, { r: 15, top: 135 }, { r: 3, top: 206 }],
    build(k) {
      stalin(k, {
        col: [0.84, 0.76, 0.62],
        tiers: [{ w: 58, d: 40, y0: 0, y1: 68 }, { w: 40, d: 34, y0: 68, y1: 100 }, { w: 27, d: 27, y0: 100, y1: 124 }, { w: 15, d: 15, y0: 124, y1: 134 }],
        turrets: { y0: 52, y1: 86, r: 5.5, at: [[-25, -16], [25, -16], [25, 16], [-25, 16]] },
        spire: { y0: 134, y1: 206, r: 4.2 },
        wings: [{ a: 0, from: 28, len: 26, w: 26, h: 38 }, { a: 180, from: 28, len: 26, w: 26, h: 38 }],
      });
      star5(k, 0, 203, 0, 3.2, 0, GOLD);
    },
  });

  MODELS.moscow.push({
    id: 'mid', lm: 'mid', off: [38, 2], rot: 90, clear: 58,
    col: [{ w: 110, d: 34, top: 60 }, { w: 52, d: 36, top: 100 }, { r: 16, top: 125 }, { r: 3, top: 172 }],
    build(k) {
      stalin(k, {
        col: [0.78, 0.72, 0.60],
        tiers: [{ w: 50, d: 34, y0: 0, y1: 97 }, { w: 34, d: 26, y0: 97, y1: 120 }, { w: 20, d: 18, y0: 120, y1: 130 }],
        turrets: { y0: 76, y1: 108, r: 5, at: [[-21, -13], [21, -13], [21, 13], [-21, 13]] },
        spire: { y0: 130, y1: 172, r: 3.6 },
        wings: [{ a: 0, from: 24, len: 30, w: 30, h: 58 }, { a: 180, from: 24, len: 30, w: 30, h: 58 }],
      });
    },
  });

  MODELS.moscow.push({
    id: 'kotel', lm: 'kotel', off: [-12, 12], rot: 0, clear: 52,
    col: [{ r: 20, top: 86 }, { r: 12, top: 128 }, { r: 3, top: 176 }, { r: 48, top: 60 }],
    build(k) {
      stalin(k, {
        col: [0.80, 0.74, 0.62],
        tiers: [{ w: 34, d: 30, y0: 0, y1: 84 }, { w: 24, d: 22, y0: 84, y1: 110 }, { w: 15, d: 14, y0: 110, y1: 126 }],
        turrets: { y0: 62, y1: 90, r: 4.2, at: [[-15, -13], [15, -13], [15, 13], [-15, 13]] },
        spire: { y0: 126, y1: 176, r: 3.4 },
        // три луча-крыла: на восток-юго-восток, запад-юго-запад и север (угол от востока к югу)
        wings: [{ a: 29, from: 12, len: 30, w: 24, h: 58, tower: { w: 18, h: 66 } }, { a: 153, from: 12, len: 30, w: 24, h: 58, tower: { w: 18, h: 66 } }, { a: -88, from: 12, len: 26, w: 24, h: 58, tower: { w: 16, h: 66 } }],
      });
      star5(k, 0, 173.5, 0, 2.8, 0, GOLD);
    },
  });

  /* Москва-Сити */
  function sailTower(k, R0, R1, H, rot, col, crown) {
    const secs = [], n = k.q ? 16 : 8, np = k.q ? 18 : 12;
    for (let i = 0; i <= n; i++) {
      const f = i / n, R = lerp(R0, R1, Math.pow(f, 1.6)) * (1 + 0.05 * Math.sin(f * Math.PI));
      secs.push({ y: H * f, pts: shape(np, (t) => R * (1 + 0.15 * Math.cos(3 * t)), rot) });
    }
    k.loft(secs, col, 8.3);
    if (crown) k.loft([{ y: H, pts: shape(np, (t) => R1 * 0.7 * (1 + 0.15 * Math.cos(3 * t)), rot) }, { y: H + crown, pts: shape(np, (t) => R1 * 0.55 * (1 + 0.15 * Math.cos(3 * t)), rot) }], [0.75, 0.80, 0.86], 8.4);
  }
  MODELS.moscow.push({
    id: 'city', lm: 'city', rot: 0,
    clear: [{ x: 2, z: -78, r: 38 }, { x: -48, z: -26, r: 34 }, { x: 109, z: -129, r: 24 }, { x: 252, z: 94, r: 34 }],
    col: [{ r: 33, top: 374, x: 2, z: -78 }, { r: 29, top: 243, x: -48, z: -26 }, { w: 42, d: 42, top: 338, x: 109, z: -129, rot: 58 }, { r: 30, top: 246, x: 252, z: 94 }],
    build(k) {
      // «Федерация»: башни «Восток» и «Запад» — два стеклянных паруса
      k.box(120, 22, 70, -22, 0, -52, [0.55, 0.62, 0.70], 8.1, 28);
      k.place(k.ox + 2, k.oz - 78, 0); sailTower(k, 33, 24, 360, 20, [0.42, 0.60, 0.80], 14);
      k.light(0, 376, 0, RED, 5); k.light(0, 376, 0, WHITE, 5, 2.2);
      k.place(k.ox - 50, k.oz + 52, 0); sailTower(k, 30, 23, 235, 200, [0.45, 0.63, 0.82], 8);
      k.light(0, 245, 0, RED, 4);
      // «Меркурий»: медно-золотое стекло, наклонные уступы
      k.place(k.ox + 157, k.oz - 103, 58);
      const cu = [0.86, 0.47, 0.20];
      k.loft([{ y: 0, pts: rect(40, 41) }, { y: 190, pts: rect(40, 41) }, { y: 226, pts: rect(40, 33, 0, 0, -4) }, { y: 226.1, pts: rect(40, 33, 0, 0, -4) }, { y: 268, pts: rect(38, 27, 0, 0, -7) }, { y: 304, pts: rect(34, 22, 0, 0, -9.5) }, { y: 338, pts: rect(28, 17, 0, 0, -12) }], cu, 8.5);
      for (const y of [190, 226, 268, 304]) k.box(41.5, 1.6, 42, 0, y, 0, [0.95, 0.60, 0.28], 6.4);
      k.light(0, 340, -12, RED, 4.5);
      // «Эволюция»: закрученная спираль
      k.place(k.ox + 143, k.oz + 223, 0);
      const secs = [], n = k.q ? 44 : 20;
      for (let i = 0; i <= n; i++) { const f = i / n; secs.push({ y: 20 + 216 * f, pts: rect(44, 44, 20 + f * 150) }); }
      k.box(70, 20, 70, 0, 0, 0, [0.82, 0.84, 0.86], 8.1, 20);
      k.loft(secs, [0.68, 0.80, 0.90], 8.6);
      // белые ленты по углам
      for (let c = 0; c < 4; c++) { const pts = secs.map((s) => [s.pts[c][0] * 1.012, s.y, s.pts[c][1] * 1.012]); k.path(pts, 2.2, [0.95, 0.95, 0.96], 6.1); }
      k.path([[-20, 236, 0], [-12, 244, 0], [0, 247, 0], [12, 244, 0], [20, 236, 0]], 2.4, [0.95, 0.95, 0.96], 6.1);
      k.path([[0, 236, -20], [0, 244, -12], [0, 247, 0], [0, 244, 12], [0, 236, 20]], 2.4, [0.95, 0.95, 0.96], 6.1);
      k.light(0, 249, 0, RED, 4);
    },
  });

  MODELS.moscow.push({
    id: 'luzhniki', lm: 'luzhniki', off: [0, 11], rot: 46, clear: 40,
    col: [{ r: 152, top: 34 }, { r: 120, top: 58 }],
    build(k) {
      const cr = [0.86, 0.80, 0.66], roof = [0.80, 0.83, 0.86];
      // овал: стадион чуть вытянут
      const m = new THREE.Matrix4().makeScale(1.0, 1, 1.08);
      k.M.multiply(m);
      k.cyl(150, 150, 27, 0, 0, 0, cr, 2.4, 56, true);
      for (let i = 0; i < 72; i++) { const a = i / 72 * Math.PI * 2; k.box(1.6, 26, 2.2, Math.cos(a) * 151, 0, Math.sin(a) * 151, [0.93, 0.89, 0.78], 5.1, 90 + a / D2R); }
      k.lathe([[151.5, 26], [153, 29], [150, 34], [112, 52], [84, 58], [80, 57], [80, 52]], 0, 0, 0, roof, 7.4, 56);
      // трибуны и поле
      k.lathe([[80, 30], [66, 16], [56, 4], [56, 1]], 0, 0, 0, [0.62, 0.16, 0.14], 0.5, 48);
      k.cyl(56, 56, 1.2, 0, 0, 0, [0.72, 0.35, 0.25], 0.5, 40);
      k.box(72, 0.3, 106, 0, 1.2, 0, [0.20, 0.55, 0.24], 0.5);
      for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2; k.light(Math.cos(a) * 81, 56, Math.sin(a) * 81, WHITE, 2.6); }
    },
  });

  /* ====================== САНКТ-ПЕТЕРБУРГ ====================== */
  MODELS.spb.push({
    id: 'lakhta', lm: 'lakhta', off: [28, 8], rot: 0, clear: [{ x: 0, z: 0, r: 40, minTop: 60 }],
    col: [{ r: 34, top: 120 }, { r: 26, top: 250 }, { r: 15, top: 380 }, { r: 5, top: 462 }],
    build(k) {
      // пятилучевая закрученная игла
      const secs = [], n = k.q ? 46 : 20, np = k.q ? 30 : 20, H = 462;
      for (let i = 0; i <= n; i++) {
        const f = i / n, R = 31 * (1 - Math.pow(f, 1.55)) * (1 + 0.10 * Math.sin(Math.min(1, f * 3.2) * Math.PI)) + 0.25;
        secs.push({ y: H * f, pts: shape(np, (t) => R * (1 + 0.20 * Math.cos(5 * t)), f * 90) });
      }
      k.loft(secs, [0.50, 0.70, 0.88], 8.4, false);
      // светлые рёбра
      for (let c = 0; c < 5; c++) { const j = Math.round(c * np / 5); k.path(secs.filter((s, i) => i % 2 === 0 || i === n).map((s) => [s.pts[j][0] * 1.01, s.y, s.pts[j][1] * 1.01]), 1.3, [0.90, 0.94, 0.98], 6.1); }
      for (const y of [463, 380, 300, 220, 140]) k.light(0, y, y > 400 ? 0 : 31 * (1 - Math.pow(y / H, 1.55)) + 2, RED, y > 400 ? 5 : 3);
      k.light(0, 464, 0, WHITE, 5, 2.5);
    },
  });

  MODELS.spb.push({
    id: 'isaac', lm: 'isaac', off: [2, 24], rot: 53, clear: 70,
    col: [{ w: 100, d: 100, top: 45 }, { r: 16, top: 102 }],
    build(k) {
      const st = [0.66, 0.64, 0.60], gr = [0.60, 0.36, 0.30], dk = [0.36, 0.38, 0.38];
      k.box(74, 40, 92, 0, 0, 0, st, 5.2); k.box(96, 40, 54, 0, 0, 0, st, 5.2);
      k.box(76, 3, 94, 0, 40, 0, dk, 0.5); k.box(98, 3, 56, 0, 40, 0, dk, 0.5);
      // четыре портика с гранитными колоннами и фронтонами
      for (let i = 0; i < 4; i++) {
        const a = i * 90, big = i % 2 === 0, w = big ? 48 : 34, dist = big ? 50 : 51.5, nc = big ? 8 : 6;
        const m = k._mat(0, 0, 0, a);
        const P = (x, z) => { const v = new THREE.Vector3(x, 0, z).applyMatrix4(m); return [v.x, v.z]; };
        for (let c = 0; c < nc; c++) { const p = P(-w / 2 + 2 + c * (w - 4) / (nc - 1), -dist - 3); k.cyl(1.2, 1.05, 17, p[0], 3, p[1], gr, 5.3, 8); }
        const b = P(0, -dist - 1); k.box(w, 3, 9, b[0], 0, b[1], st, 5.2, a); k.box(w, 2.6, 9, b[0], 20, b[1], st, 5.2, a);
        gable(k, w + 1, 7, 9, b[0], 22.6, b[1], st, 5.2, a);
      }
      // главный купол с колоннадой и четыре звонницы
      drumDome(k, 0, 43, 0, { r: 12.5, drumH: 26, wall: st, cols: 24, colR: 0.85, colCol: gr, dome: GOLD, domeH: 20, lantern: { r: 3.2, h: 9, col: st }, cross: 5 });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const x = sx * 29, z = sz * 31;
        k.box(11, 13, 11, x, 43, z, st, 5.4);
        for (const d of [[5.6, 0, 0], [-5.6, 0, 0], [0, 5.6, 90], [0, -5.6, 90]]) k.box(0.3, 8, 4.4, x + d[0], 46, z + d[1], [0.16, 0.17, 0.2], 0.5, d[2]);
        k.dome(5.6, 6.5, x, 56, z, GOLD, 7.2, 12); k.box(0.3, 3, 0.3, x, 62, z, GOLD, 7.2);
      }
    },
  });

  MODELS.spb.push({
    id: 'peterpaul', lm: 'peterpaul', rot: 245, clear: 26,
    col: [{ w: 30, d: 66, top: 28 }, { r: 9, top: 62, z: -24 }, { r: 3, top: 122, z: -24 }],
    build(k) {
      const ye = [0.90, 0.80, 0.52], wh = [0.94, 0.92, 0.86], roof = [0.42, 0.45, 0.44];
      // вытянутый храм, восточная главка, колокольня со шпилем (фасад — на запад)
      k.box(26, 16, 58, 0, 0, 6, ye, 5.2);
      gable(k, 27, 6, 59, 0, 16, 6, roof, 0.5);
      for (const sx of [-1, 1]) for (let i = 0; i < 6; i++) k.box(0.4, 9, 3, sx * 13.1, 4, -16 + i * 9, [0.2, 0.22, 0.25], 0.5);
      drumDome(k, 0, 20, 27, { r: 4.5, drumH: 9, wall: ye, dome: roof, dst: 0.5, domeH: 6, lantern: { r: 1.2, h: 3, col: ye }, cross: 2.5 });
      const z = -24;
      k.box(17, 30, 17, 0, 0, z, ye, 5.3); k.box(18.5, 1.4, 18.5, 0, 30, z, wh, 5.3);
      k.box(12, 17, 12, 0, 31, z, ye, 5.3); k.box(13.2, 1.2, 13.2, 0, 48, z, wh, 5.3);
      k.box(8.6, 11, 8.6, 0, 49, z, ye, 5.3);
      for (const d of [[4.4, 0, 0], [-4.4, 0, 0], [0, 4.4, 90], [0, -4.4, 90]]) k.box(0.3, 5, 3.4, d[0], 52, z + d[1], [0.95, 0.95, 0.9], 6.2, d[2]);
      k.dome(5.2, 4.5, 0, 60, z, GOLD, 7.2, 12);
      k.prism(8, 3.4, 3.0, 6, 0, 63.5, z, GOLD, 7.2);
      k.prism(8, 2.9, 0.22, 48, 0, 69.5, z, GOLD, 7.2);
      k.sphere(0.9, 0, 117.6, z, GOLD, 7.2); k.box(0.3, 4.5, 0.3, 0, 118, z, GOLD, 7.2); k.box(2.2, 0.3, 0.3, 0, 120.8, z, GOLD, 7.2);
      k.light(0, 123, z, RED, 4);
    },
  });

  MODELS.spb.push({
    id: 'blood', lm: 'blood', off: [4, 5], rot: 282, clear: 40,
    col: [{ w: 34, d: 56, top: 34 }, { r: 8, top: 81, z: 4 }],
    build(k) {
      const br = [0.60, 0.33, 0.24], wh = [0.93, 0.90, 0.84], tq = [0.22, 0.60, 0.62];
      k.box(32, 28, 44, 0, 0, 4, br, 5.2);
      k.box(33, 1.4, 45, 0, 28, 4, wh, 5.2);
      for (const sx of [-1, 1]) for (let i = 0; i < 5; i++) { k.box(0.5, 13, 3.4, sx * 16.1, 6, -12 + i * 8, wh, 5.2); k.prism(3, 3.4, 0.2, 4.5, sx * 15.4, 28.5, -12 + i * 8, tq, 5.2); }
      // три апсиды на востоке
      for (const dx of [-9, 0, 9]) { k.cyl(dx ? 4.4 : 6, dx ? 4.4 : 6, 22, dx, 0, 26.5, br, 5.2, 12); k.dome(dx ? 4.4 : 6, 4, dx, 22, 26.5, GOLD, 7.2, 12); }
      // центральный шатёр
      const cz = 4;
      k.prism(8, 7.4, 7.0, 22, 0, 28, cz, br, 5.3);
      for (let i = 0; i < 8; i++) { const a = (i + 0.5) / 8 * Math.PI * 2; k.prism(3, 2.6, 0.2, 4.6, Math.cos(a) * 6.3, 48.5, cz + Math.sin(a) * 6.3, wh, 5.3); }
      k.prism(8, 6.6, 1.4, 21, 0, 50, cz, [0.30, 0.55, 0.52], 5.3);
      for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; k.beam([Math.cos(a) * 6.6, 50.2, cz + Math.sin(a) * 6.6], [Math.cos(a) * 1.4, 71, cz + Math.sin(a) * 1.4], 0.45, wh, 5.3); }
      k.cyl(1.4, 1.4, 2.4, 0, 71, cz, wh, 5.3, 8);
      k.onion(2.2, 5, 0, 73.2, cz, GOLD, 7.2, 10); k.box(0.3, 3, 0.3, 0, 77.8, cz, GOLD, 7.2); k.box(1.2, 0.3, 0.3, 0, 79.6, cz, GOLD, 7.2);
      // четыре узорные главы вокруг шатра
      const H = [[8.5, -8.5, [0.20, 0.45, 0.80], [0.95, 0.93, 0.86], 50], [8.5, 8.5, [0.22, 0.58, 0.32], [0.95, 0.80, 0.25], -50], [-8.5, 8.5, [0.20, 0.45, 0.80], [0.22, 0.58, 0.32], 50], [-8.5, -8.5, [0.95, 0.80, 0.25], [0.90, 0.92, 0.95], -50]];
      for (const h of H) {
        k.prism(8, 3.6, 3.3, 18, h[0], 28, cz + h[1], br, 5.4); k.cyl(2.6, 2.6, 2.4, h[0], 46, cz + h[1], wh, 5.4, 8);
        k.onionStriped(4.0, 8.6, h[0], 48.2, cz + h[1], h[2], h[3], 5.5, h[4], 7);
        k.box(0.25, 2.2, 0.25, h[0], 56.6, cz + h[1], GOLD, 7.2);
      }
      // западная колокольня с большой золотой главой
      k.box(12, 40, 12, 0, 0, -22, br, 5.3); k.box(13, 1.2, 13, 0, 40, -22, wh, 5.3);
      k.prism(8, 5.6, 5.2, 8, 0, 41, -22, wh, 5.3);
      k.onion(6.4, 13.5, 0, 49, -22, GOLD, 7.2, 14); k.box(0.3, 3.2, 0.3, 0, 62, -22, GOLD, 7.2); k.box(1.4, 0.3, 0.3, 0, 64, -22, GOLD, 7.2);
    },
  });

  MODELS.spb.push({
    id: 'arena', lm: 'arena', off: [-4, 5], rot: 10, clear: 40,
    col: [{ r: 150, top: 40 }, { r: 110, top: 62 }],
    build(k) {
      const wh = [0.90, 0.92, 0.94], gl = [0.50, 0.66, 0.80];
      // «летающая тарелка» с раздвижной крышей и восемью наклонными мачтами
      k.lathe([[118, 0], [136, 8], [150, 20], [152, 27]], 0, 0, 0, wh, 7.4, 56);
      k.lathe([[152, 27], [151, 33], [146, 37]], 0, 0, 0, gl, 8.3, 56);
      k.lathe([[146, 37], [118, 50], [70, 58], [0, 61]], 0, 0, 0, wh, 7.5, 56);
      k.cyl(119, 119, 3, 0, 0, 0, [0.5, 0.52, 0.55], 0.5, 40);
      for (let i = 0; i < 8; i++) {
        const a = (i + 0.5) / 8 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        k.beam([c * 128, 6, s * 128], [c * 152, 79, s * 152], 4.2, wh, 5.2);
        k.beam([c * 152, 78, s * 152], [c * 78, 58, s * 78], 0.7, wh, 5.2);
        k.beam([c * 152, 78, s * 152], [c * 118, 50, s * 118], 0.7, wh, 5.2);
        k.light(c * 152, 80, s * 152, RED, 3.5);
      }
      for (let i = 0; i < 48; i++) { const a = i / 48 * Math.PI * 2; k.light(Math.cos(a) * 152, 30, Math.sin(a) * 152, [0.45, 0.75, 1.0], 2.2); }
    },
  });

  /* ====================== ПАРИЖ ====================== */
  MODELS.paris.push({
    id: 'eiffel', lm: 'eiffel', off: [0, 15], rot: 45, clear: 62,
    col: [{ r: 15, top: 58, x: -44, z: -44 }, { r: 15, top: 58, x: 44, z: -44 }, { r: 15, top: 58, x: 44, z: 44 }, { r: 15, top: 58, x: -44, z: 44 },
      { w: 70, d: 70, top: 64, min: 50 }, { r: 24, top: 122, min: 60 }, { r: 12, top: 282 }, { r: 3, top: 330 }],
    build(k) {
      const br = [0.52, 0.41, 0.29], dk = [0.42, 0.33, 0.24];
      const w = (y) => 14.5 + 35.5 * Math.pow(1 - y / 115, 1.75);
      const e = (y) => lerp(12.5, 6.2, y / 115);
      const hw = (y) => 4.6 + 16.2 * Math.pow(1 - clamp01((y - 115) / 161), 1.9);
      lattice(k, { H1: 115, H2: 276, w, e, hw, col: () => br, style: 6.2, n1: 8, n2: 14, t: 1.9 });
      // площадки трёх ярусов
      const p1 = w(57) + e(57) + 1.5;
      k.box(p1 * 2, 5, p1 * 2, 0, 55, 0, dk, 6.3); k.box(p1 * 2 + 3, 1.2, p1 * 2 + 3, 0, 59.5, 0, br, 6.3);
      const p2 = w(113) + e(113) + 1;
      k.box(p2 * 2, 5, p2 * 2, 0, 113, 0, dk, 6.3); k.box(p2 * 2 + 2.4, 1.2, p2 * 2 + 2.4, 0, 117.5, 0, br, 6.3);
      k.box(15, 7, 15, 0, 274, 0, dk, 6.3); k.box(17, 1.2, 17, 0, 280, 0, br, 6.3);
      k.cyl(3.2, 2.4, 9, 0, 281, 0, br, 6.3, 8); k.dome(2.6, 3, 0, 290, 0, br, 6.3, 8);
      k.cyl(0.8, 0.25, 37, 0, 293, 0, [0.7, 0.7, 0.72], 5.1, 6);
      // арки между опорами под первым ярусом
      const nA = k.q ? 14 : 8;
      for (let f = 0; f < 4; f++) {
        const m = k._mat(0, 0, 0, f * 90);
        const pts = [];
        for (let i = 0; i <= nA; i++) { const t = i / nA * Math.PI; const x = -Math.cos(t) * 38, y = 6 + Math.sin(t) * 42; const zz = -(w(Math.min(y, 55)) + e(Math.min(y, 55)) * 0.2); const v = new THREE.Vector3(x, y, zz).applyMatrix4(m); pts.push([v.x, v.y, v.z]); }
        k.path(pts, 1.5, br, 6.2);
        for (let i = 2; i < nA - 1; i++) { const p = pts[i]; k.beam(p, [p[0], 55, p[2]], 0.5, br, 6.2); }
      }
      // опоры-фундаменты
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(27, 2.5, 27, sx * 50, 0, sz * 50, [0.62, 0.6, 0.56], 0.5);
      // огни: маяк на вершине и искры по граням
      k.light(0, 331, 0, WHITE, 7, 2.2); k.light(0, 331, 0, RED, 4);
      for (let y = 20; y < 276; y += (k.q ? 16 : 32)) { const r = y < 115 ? w(y) + e(y) : hw(y); for (const s of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.light(s[0] * r, y, s[1] * r, WARM, 2.4); }
    },
  });

  MODELS.paris.push({
    id: 'arc', lm: 'arc', off: [3, 4], rot: 116, clear: 32,
    col: [{ w: 15.5, d: 22, top: 50, x: -14.8 }, { w: 15.5, d: 22, top: 50, x: 14.8 }, { w: 45, d: 22, top: 50, min: 29 }],
    build(k) {
      const st = [0.86, 0.80, 0.68], dk = [0.30, 0.27, 0.22];
      // фасад с большой аркой, выдавленный на глубину 22 м
      const arch = []; for (let i = 0; i <= 10; i++) { const t = Math.PI - i / 10 * Math.PI; arch.push([Math.cos(t) * 7.3, 21.9 + Math.sin(t) * 7.3]); }
      k.extrude([[-22.5, 0], [22.5, 0], [22.5, 38], [-22.5, 38]], [[[-7.3, 0], [7.3, 0]].concat(arch.slice().reverse())], 22, st, 5.2);
      k.box(47, 2.4, 24, 0, 38, 0, st, 5.3);
      k.box(44, 9.6, 21, 0, 40.4, 0, st, 5.3);
      k.box(45.5, 1.2, 22.5, 0, 48.8, 0, st, 5.3);
      // малые боковые арки и скульптурные группы
      for (const sx of [-1, 1]) {
        k.box(0.4, 18, 8.4, sx * 22.6, 0, 0, dk, 0.5);
        for (const sz of [-1, 1]) { k.box(8, 12, 1.6, sx * 15, 2, sz * 11.6, [0.80, 0.74, 0.62], 5.3); k.box(9.5, 2, 2.2, sx * 15, 0, sz * 11.6, st, 5.3); }
      }
    },
  });

  MODELS.paris.push({
    id: 'notredame', lm: 'notredame', off: [-1, -1], rot: 295, clear: 72,
    col: [{ w: 44, d: 128, top: 46 }, { w: 44, d: 14, top: 69, z: -57 }, { r: 3, top: 96, z: 4 }],
    build(k) {
      const st = [0.80, 0.76, 0.67], roof = [0.36, 0.40, 0.42], dk = [0.14, 0.14, 0.16];
      // боковые нефы, главный неф, трансепт
      k.box(42, 19, 96, 0, 0, 4, st, 5.2);
      k.box(15, 33, 104, 0, 0, 6, st, 5.2); gable(k, 16, 12, 104, 0, 33, 6, roof, 0.5);
      k.box(48, 33, 14, 0, 0, 4, st, 5.2); gable(k, 15, 12, 48, 0, 33, 4, roof, 0.5, 90);
      for (const sx of [-1, 1]) k.add(new THREE.CylinderGeometry(4.2, 4.2, 0.5, 16), dk, 0.5, k._mat(sx * 24.2, 23, 4, 0, 0, Math.PI / 2));
      // аркбутаны
      for (const sx of [-1, 1]) for (let i = 0; i < 11; i++) { const z = -34 + i * 8.6; if (Math.abs(z - 4) < 8) continue; k.box(1.2, 24, 2.2, sx * 22, 0, z, st, 5.2); k.beam([sx * 21.6, 22, z], [sx * 7.6, 30, z], 0.9, st, 5.2, 1.2); k.prism(4, 1.2, 0.1, 4, sx * 22, 24, z, st, 5.2); }
      // апсида
      k.cyl(21, 21, 19, 0, 0, 52, st, 5.2, 14); k.cyl(21.3, 7.6, 5, 0, 19, 52, roof, 0.5, 14);
      k.cyl(7.5, 7.5, 33, 0, 0, 58, st, 5.2, 12); k.cyl(7.9, 0.4, 12, 0, 33, 58, roof, 0.5, 12);
      // западный фасад: две башни, галерея, роза
      k.box(41, 44, 13, 0, 0, -57, st, 5.3);
      for (const sx of [-1, 1]) {
        k.box(13, 26, 13, sx * 14, 43, -57, st, 5.4);
        for (const d of [[0, -6.6, 0], [0, 6.6, 0], [6.6, 0, 90], [-6.6, 0, 90]]) for (const o of [-2.6, 2.6]) k.box(2.4, 16, 0.4, sx * 14 + d[0] + (d[2] ? 0 : o), 48, -57 + d[1] + (d[2] ? o : 0), dk, 0.5, d[2]);
        k.box(14, 1.4, 14, sx * 14, 68.2, -57, st, 5.4);
        for (const cx of [-1, 1]) for (const cz of [-1, 1]) k.prism(4, 1.3, 0.1, 4, sx * 14 + cx * 6, 69.4, -57 + cz * 6, st, 5.4);
      }
      k.add(new THREE.CylinderGeometry(4.8, 4.8, 0.5, 16), dk, 0.5, k._mat(0, 31, -63.6, 0, Math.PI / 2));
      for (const dx of [-13.5, 0, 13.5]) k.extrude([[-3.2, 0], [3.2, 0], [3.2, 7], [0, 11.5], [-3.2, 7]], null, 0.5, dk, 0.5, k._mat(dx, 0, -63.6));
      k.box(41.6, 1.4, 13.6, 0, 21, -57, [0.72, 0.68, 0.60], 5.3); k.box(41.6, 1.4, 13.6, 0, 43, -57, [0.72, 0.68, 0.60], 5.3);
      // шпиль над средокрестием
      k.prism(8, 2.6, 2.2, 8, 0, 44, 4, roof, 0.5);
      k.prism(8, 2.2, 0.15, 44, 0, 52, 4, roof, 0.5);
      k.light(0, 97, 4, RED, 3);
    },
  });

  MODELS.paris.push({
    id: 'sacre', lm: 'sacre', off: [-5, 3], rot: 175, clear: [{ x: 0, z: 0, r: 34 }, { x: -4, z: -54, r: 16 }, { x: -3, z: -27, r: 22 }],
    col: [{ w: 42, d: 62, top: 36, z: 10 }, { r: 12, top: 83 }, { r: 8, top: 84, z: 52 }],
    build(k) {
      const wh = [0.94, 0.93, 0.89], dk = [0.20, 0.20, 0.22];
      const ovoid = (r, h, x, y, z) => { k.lathe([[r, 0], [r * 1.02, h * 0.12], [r * 0.95, h * 0.32], [r * 0.78, h * 0.55], [r * 0.52, h * 0.76], [r * 0.24, h * 0.92], [r * 0.16, h]], x, y, z, wh, 5.4, 16); k.cyl(r * 0.2, r * 0.2, h * 0.12, x, y + h, z, wh, 5.4, 8); k.dome(r * 0.24, r * 0.4, x, y + h * 1.12, z, wh, 5.4, 8); };
      k.box(40, 30, 50, 0, 0, 12, wh, 5.2); k.box(30, 34, 60, 0, 0, 12, wh, 5.2);
      // портик с тремя арками
      k.extrude([[-13, 0], [13, 0], [13, 22], [-13, 22]], [-8, 0, 8].map((c) => [[c - 2.8, 0], [c + 2.8, 0], [c + 2.8, 9], [c + 1.6, 12], [c, 13], [c - 1.6, 12], [c - 2.8, 9]]), 9, wh, 5.3, k._mat(0, 0, -17));
      k.box(27, 1.2, 10, 0, 22, -17, wh, 5.3);
      // главный купол и четыре малых
      k.cyl(10, 10, 20, 0, 30, 0, wh, 5.3, 18);
      for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; k.box(2.2, 11, 0.4, Math.cos(a) * 10.1, 36, Math.sin(a) * 10.1, dk, 0.5, 90 + a / D2R); }
      ovoid(10, 26, 0, 50, 0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { k.cyl(4.6, 4.6, 9, sx * 13, 30, sz * 13, wh, 5.3, 12); ovoid(4.6, 12, sx * 13, 39, sz * 13); }
      // колокольня позади
      k.box(13, 62, 13, 0, 0, 52, wh, 5.3);
      for (const d of [[0, -6.6, 0], [0, 6.6, 0], [6.6, 0, 90], [-6.6, 0, 90]]) k.box(5, 14, 0.4, d[0], 44, 52 + d[1], dk, 0.5, d[2]);
      ovoid(6.4, 17, 0, 62, 52);
    },
  });

  MODELS.paris.push({
    id: 'montparnasse', lm: 'montparnasse', off: [5, -1], rot: 29, clear: [{ x: 0, z: 0, r: 40, minTop: 100 }],
    col: [{ w: 34, d: 52, top: 210 }],
    build(k) {
      // линзовидный план: выпуклые длинные стороны
      const pts = [[-9, -25], [9, -25], [14.5, -15], [16.5, 0], [14.5, 15], [9, 25], [-9, 25], [-14.5, 15], [-16.5, 0], [-14.5, -15]];
      k.loft([{ y: 0, pts }, { y: 202, pts }], [0.34, 0.30, 0.27], 3.4);
      k.loft([{ y: 202, pts: pts.map((p) => [p[0] * 0.96, p[1] * 0.98]) }, { y: 210, pts: pts.map((p) => [p[0] * 0.96, p[1] * 0.98]) }], [0.22, 0.2, 0.19], 5.1);
      for (const sz of [-1, 1]) k.box(19, 208, 1.2, 0, 0, sz * 25.2, [0.26, 0.23, 0.21], 5.1);
      k.cyl(0.5, 0.3, 14, 4, 210, 8, [0.6, 0.6, 0.6], 5.1, 5);
      for (const p of [[-16.5, 0], [16.5, 0], [0, -25], [0, 25]]) k.light(p[0], 211, p[1], RED, 4);
    },
  });

  MODELS.paris.push({
    id: 'invalides', lm: 'invalides', off: [2, -3], rot: 4, clear: [{ x: 0, z: 0, r: 26, minTop: 34 }],
    col: [{ r: 15, top: 107 }],
    build(k) {
      const st = [0.86, 0.82, 0.72];
      k.box(34, 12, 34, 0, 28, 0, st, 5.2);
      const top = drumDome(k, 0, 40, 0, { r: 13, drumH: 22, wall: st, cols: 20, colR: 0.8, dome: GOLD, domeH: 22, lantern: { r: 3, h: 10, col: GOLD }, cross: 0 });
      k.prism(8, 1.4, 0.1, 107 - top, 0, top - 0.5, 0, GOLD, 7.2);
      k.light(0, 108, 0, RED, 3);
    },
  });

  /* ====================== ЛОНДОН ====================== */
  MODELS.london.push({
    id: 'bigben', lm: 'bigben', off: [2, -0.5], rot: 6, clear: 11,
    col: [{ w: 15, d: 15, top: 70 }, { r: 5, top: 96 }],
    build(k) {
      const st = [0.86, 0.76, 0.54], sl = [0.26, 0.28, 0.31], gd = [0.92, 0.76, 0.32];
      k.box(12, 55, 12, 0, 0, 0, st, 5.2);
      // вертикальные тяги готического ствола
      for (const d of [[0, -6.1, 0], [0, 6.1, 0], [6.1, 0, 90], [-6.1, 0, 90]]) for (const o of [-4.4, -2.2, 0, 2.2, 4.4]) k.box(0.5, 53, 0.4, d[0] + (d[2] ? 0 : o), 1, d[1] + (d[2] ? o : 0), [0.66, 0.58, 0.40], 5.2, d[2]);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(1.8, 70, 1.8, sx * 6.2, 0, sz * 6.2, st, 5.3);
      // часовой ярус: четыре светящихся циферблата
      k.box(14.4, 14, 14.4, 0, 55, 0, st, 5.3);
      for (let i = 0; i < 4; i++) {
        const m = k._mat(0, 62, 0, i * 90);
        const f = new THREE.Matrix4().makeRotationX(Math.PI / 2); f.setPosition(0, 0, -7.3);
        k.add(new THREE.CylinderGeometry(4.4, 4.4, 0.4, 20), gd, 7.2, m.clone().multiply(f));
        const f2 = new THREE.Matrix4().makeRotationX(Math.PI / 2); f2.setPosition(0, 0, -7.5);
        k.add(new THREE.CylinderGeometry(3.7, 3.7, 0.4, 20), [1.0, 0.97, 0.86], 6.2, m.clone().multiply(f2));
        const h = (x, y, w, hh) => { const b = new THREE.Matrix4().makeTranslation(x, y, -7.75); k.add(new THREE.BoxGeometry(w, hh, 0.2), [0.08, 0.08, 0.1], 0.5, m.clone().multiply(b)); };
        h(0, 1.5, 0.45, 3.2); h(1.0, 0.25, 2.2, 0.45);
      }
      k.box(15.6, 1.4, 15.6, 0, 69, 0, st, 5.3);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.prism(4, 1.5, 0.1, 6, sx * 6.9, 70.4, sz * 6.9, gd, 7.2);
      // шатёр с фонарём и шпилем
      k.loft([{ y: 70.4, pts: rect(13.4, 13.4) }, { y: 78, pts: rect(8.6, 8.6) }], sl, 0.5);
      k.box(8.2, 5.5, 8.2, 0, 78, 0, gd, 7.3);
      for (const d of [[0, -4.2, 0], [0, 4.2, 0], [4.2, 0, 90], [-4.2, 0, 90]]) k.box(5.2, 3.6, 0.3, d[0], 79, d[1], [0.12, 0.12, 0.14], 0.5, d[2]);
      k.loft([{ y: 83.5, pts: rect(9, 9) }, { y: 93.5, pts: rect(0.5, 0.5) }], sl, 0.5);
      k.box(0.25, 3, 0.25, 0, 93, 0, gd, 7.2);
      k.light(0, 84.5, 0, WARM, 4.5);
    },
  });

  MODELS.london.push({
    id: 'eye', lm: 'eye', off: [-5, -5], rot: -87, clear: 72,
    col: [{ w: 124, d: 9, top: 136, min: 10 }, { w: 60, d: 26, top: 74, z: 10 }],
    build(k, c) {
      const wh = [0.92, 0.94, 0.97], R = 61.5, HY = 73.5;
      // опора-«А» с берега и растяжки
      for (const sx of [-1, 1]) { k.beam([sx * 26, 0, 20], [0, HY, 3.5], 2.8, wh, 5.2); k.box(6, 2, 6, sx * 26, 0, 20, [0.6, 0.6, 0.62], 0.5); }
      for (const sx of [-1, 1]) k.beam([sx * 9, 0, 34], [0, HY, 4.5], 0.5, wh, 5.2);
      k.add(new THREE.CylinderGeometry(2.4, 2.4, 11, 12), wh, 5.2, k._mat(0, HY, 0.5, 0, Math.PI / 2));
      k.box(34, 3, 12, 0, 0, -3, [0.55, 0.56, 0.58], 0.5);
      // вращающееся колесо: обод, спицы, 32 кабинки
      const w = c.part();
      const rim = [0.70, 0.78, 1.0];
      for (const z of [-1.6, 1.6]) w.add(new THREE.TorusGeometry(R, 0.75, 6, k.seg(64)), rim, 6.2, w._mat(0, 0, z));
      const n = 32;
      for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), a2 = (i + 0.5) / n * Math.PI * 2;
        w.beam([ca * R, sa * R, -1.6], [Math.cos(a2) * R, Math.sin(a2) * R, 1.6], 0.5, wh, 5.2);
        w.beam([ca * R, sa * R, 1.6], [Math.cos(a2) * R, Math.sin(a2) * R, -1.6], 0.5, wh, 5.2);
        if (k.q || i % 2 === 0) { w.beam([0, 0, -4], [ca * R, sa * R, -1.6], 0.28, wh, 5.2); w.beam([0, 0, 4], [ca * R, sa * R, 1.6], 0.28, wh, 5.2); }
        w.sphere(2.3, ca * (R + 3.6), sa * (R + 3.6), 0, [0.82, 0.90, 1.0], 6.3, 1.5, 1, 1, 8);
        w.beam([ca * R, sa * R, 0], [ca * (R + 2.2), sa * (R + 2.2), 0], 0.6, wh, 5.2);
      }
      w.sphere(3.2, 0, 0, 0, wh, 5.2, 1, 1, 1.6, 10);
      const mesh = w.mesh(c.material);
      const g = new THREE.Group();
      const hub = new THREE.Vector3(0, HY, 0).applyMatrix4(k.M);
      g.position.copy(hub); g.rotation.y = -(-87) * D2R;
      g.add(mesh); c.scene.add(g);
      k.light(0, HY + R + 4, 0, RED, 3.5);
      return { update(dt) { mesh.rotation.z += dt * 0.045; } };
    },
  });

  MODELS.london.push({
    id: 'towerbridge', lm: 'towerbridge', off: [2, -1.5], rot: -67,
    clear: [{ x: 0, z: 0, r: 64 }, { x: 54, z: -126.5, r: 16 }, { x: -52, z: 127.5, r: 16 }], bridge: { half: 175, cross: 40 },
    col: [{ w: 16, d: 22, top: 65, x: -41 }, { w: 16, d: 22, top: 65, x: 41 }, { w: 84, d: 14, top: 46, min: 40 }, { w: 250, d: 18, top: 11 }],
    build(k) {
      const st = [0.76, 0.72, 0.64], bl = [0.45, 0.70, 0.85], sl = [0.30, 0.32, 0.36], wh = [0.92, 0.94, 0.95];
      const tx = 41, ax = 124, dy = 9;
      // проезжая часть: разводной пролёт и боковые
      k.box(ax * 2 + 30, 2.4, 18, 0, dy - 2.4, 0, [0.42, 0.42, 0.44], 0.5);
      k.box(tx * 2 - 14, 2.8, 18.6, 0, dy - 2.9, 0, bl, 5.2);
      for (const sz of [-1, 1]) k.box(ax * 2 + 30, 1.3, 0.5, 0, dy, sz * 9, bl, 5.2);
      for (const s of [-1, 1]) {
        const x = s * tx;
        k.box(21, 7, 28, x, 0, 0, [0.62, 0.60, 0.56], 0.5);
        // башня с проездом-аркой
        k.extrude([[-9, 7], [9, 7], [9, 44], [-9, 44]], [[[-4.4, dy], [4.4, dy], [4.4, 15], [2.6, 17.6], [0, 18.6], [-2.6, 17.6], [-4.4, 15]]], 14, st, 5.2, k._mat(x, 0, 0, 90));
        for (const cx of [-1, 1]) for (const cz of [-1, 1]) { k.prism(8, 2.5, 2.3, 46, x + cx * 7, 6, cz * 9, st, 5.3); k.prism(8, 2.5, 0.2, 9, x + cx * 7, 52, cz * 9, sl, 0.5); }
        for (const d of [[0, -9.1, 0], [0, 9.1, 0], [7.1, 0, 90], [-7.1, 0, 90]]) for (const yy of [22, 32]) k.box(d[2] ? 6 : 4, 6, 0.4, x + d[0], yy, d[1], [0.16, 0.16, 0.18], 0.5, d[2]);
        k.box(15.4, 1.2, 19.4, x, 44, 0, st, 5.3);
        k.loft([{ y: 45.2, pts: rect(13.4, 17.4, 0, x, 0) }, { y: 58, pts: rect(3, 6, 0, x, 0) }], sl, 0.5);
        k.box(0.3, 7, 0.3, x, 58, 0, [0.9, 0.75, 0.3], 7.2);
        k.light(x, 66, 0, RED, 3);
        // береговые башенки
        k.box(9, 20, 19, s * ax, 0, 0, st, 5.2);
        k.loft([{ y: 20, pts: rect(9.6, 19.6, 0, s * ax, 0) }, { y: 27, pts: rect(2, 10, 0, s * ax, 0) }], sl, 0.5);
        // цепи боковых пролётов
        for (const sz of [-1, 1]) {
          const pts = []; const n = 10;
          for (let i = 0; i <= n; i++) { const t = i / n; pts.push([s * (tx + 7 + t * (ax - tx - 11)), lerp(41, 15, t) - Math.sin(t * Math.PI) * 9, sz * 8.6]); }
          k.path(pts, 1.1, bl, 5.2, 0.7);
          const pts2 = pts.map((p) => [p[0], p[1] - 2.2 * Math.sin(Math.PI * (p[1] - 15) / 26 * 0.6 + 0.3), p[2]]);
          k.path(pts2, 0.6, wh, 5.2);
          for (let i = 1; i < n; i++) k.beam(pts[i], [pts[i][0], dy, pts[i][2]], 0.35, bl, 5.2);
        }
      }
      // верхние пешеходные галереи
      for (const sz of [-1, 1]) {
        k.box(tx * 2 - 14, 3.6, 3.4, 0, 40.4, sz * 4.6, bl, 5.3);
        k.box(tx * 2 - 14, 0.6, 3.8, 0, 44, sz * 4.6, wh, 5.3);
        for (let i = 0; i < 9; i++) k.light(-tx + 9 + i * (tx * 2 - 18) / 8, 42, sz * 6.6, WARM, 1.8);
      }
    },
  });

  MODELS.london.push({
    id: 'shard', lm: 'shard', off: [4, 3], rot: 80, clear: 42,
    col: [{ w: 56, d: 48, top: 80 }, { r: 22, top: 180 }, { r: 11, top: 270 }, { r: 4, top: 310 }],
    build(k) {
      const gl = [0.62, 0.76, 0.88], base = [[-30, -18], [-8, -26], [24, -22], [31, 2], [14, 24], [-22, 22]];
      const ap = [1.5, 0], sc = (f) => base.map((p) => [lerp(p[0], ap[0], f), lerp(p[1], ap[1], f)]);
      k.loft([{ y: 0, pts: sc(0) }, { y: 244, pts: sc(0.80) }], gl, 8.4);
      // верхние «осколки» разной высоты — несомкнутые стеклянные грани
      const t0 = sc(0.80), hs = [306, 292, 310, 286, 300, 296];
      for (let i = 0; i < 6; i++) {
        const a = t0[i], b = t0[(i + 1) % 6], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const top = [lerp(m[0], ap[0], 0.72), hs[i], lerp(m[1], ap[1], 0.72)];
        k.quad([a[0], 244, a[1]], [b[0], 244, b[1]], [lerp(b[0], top[0], 0.8), hs[i] - 6, lerp(b[1], top[2], 0.8)], [lerp(a[0], top[0], 0.8), hs[i], lerp(a[1], top[2], 0.8)], gl, 8.2 + i * 0.1, [ap[0], 270, ap[1]]);
      }
      k.cyl(3.5, 2.5, 46, ap[0], 244, ap[1], [0.5, 0.55, 0.6], 5.1, 6);
      k.light(ap[0], 311, ap[1], RED, 4.5); k.light(ap[0], 300, ap[1], WHITE, 5.5);
    },
  });

  MODELS.london.push({
    id: 'stpauls', lm: 'stpauls', off: [6, 2], rot: 263, clear: [{ x: 0, z: 0, r: 46 }, { x: -71.5, z: -8.3, r: 15 }, { x: -67.4, z: 25.4, r: 15 }],
    col: [{ w: 38, d: 152, top: 34 }, { w: 78, d: 34, top: 34, z: 8 }, { r: 21, top: 90, z: 8 }, { r: 4, top: 111, z: 8 }, { w: 44, d: 14, top: 66, z: -70 }],
    build(k) {
      const st = [0.84, 0.82, 0.76], lead = [0.62, 0.66, 0.66], dk = [0.2, 0.2, 0.22];
      k.box(36, 31, 150, 0, 0, 0, st, 5.2); k.box(76, 31, 32, 0, 0, 8, st, 5.2);
      k.box(37.5, 1.6, 151.5, 0, 31, 0, st, 5.2); k.box(77.5, 1.6, 33.5, 0, 31, 8, st, 5.2);
      gable(k, 20, 5, 148, 0, 32.6, 0, lead, 0.5); gable(k, 18, 5, 74, 0, 32.6, 8, lead, 0.5, 90);
      for (const sx of [-1, 1]) for (let i = 0; i < 12; i++) { const z = -62 + i * 11.6; if (Math.abs(z - 8) < 18) continue; k.box(0.4, 9, 3.6, sx * 18.1, 17, z, dk, 0.5); k.box(0.4, 7, 3.6, sx * 18.1, 4, z, dk, 0.5); }
      k.cyl(13, 13, 31, 0, 0, 72, st, 5.2, 12); k.dome(13, 6, 0, 31, 72, lead, 0.5, 12);
      // купол с колоннадой
      const top = drumDome(k, 0, 32, 8, { r: 17, drumH: 22, wall: st, cols: 32, colR: 0.9, dome: lead, dst: 7.4, domeH: 30, domeK: 0.99, lantern: { r: 3.6, h: 16, col: st }, cross: 0 });
      k.sphere(1.6, 0, top + 1, 8, GOLD, 7.2); k.box(0.4, 5, 0.4, 0, top + 2, 8, GOLD, 7.2); k.box(2.4, 0.4, 0.4, 0, top + 5, 8, GOLD, 7.2);
      // западный фасад: двухъярусный портик и две башни
      for (const sx of [-1, 1]) {
        k.box(12, 46, 12, sx * 17, 0, -70, st, 5.3);
        k.cyl(4.6, 4.2, 12, sx * 17, 46, -70, st, 5.3, 10);
        for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; k.cyl(0.6, 0.6, 10, sx * 17 + Math.cos(a) * 5.4, 46, -70 + Math.sin(a) * 5.4, st, 5.3, 5); }
        k.cyl(6.2, 6.2, 1, sx * 17, 56, -70, st, 5.3, 10);
        k.lathe([[4.4, 0], [3.6, 3.5], [2.0, 6], [1.0, 7], [0.4, 9]], sx * 17, 57, -70, lead, 7.4, 10);
        k.sphere(0.9, sx * 17, 66.5, -70, GOLD, 7.2);
      }
      for (const yy of [1, 16]) { for (let i = 0; i < 6; i++) k.cyl(1.0, 1.0, 13, -9 + i * 3.6, yy, -77.5, st, 5.3, 6); k.box(22, 1.6, 5, 0, yy + 13, -76.5, st, 5.3); }
      gable(k, 23, 5.5, 5, 0, 30.6, -76.5, st, 5.3);
      k.light(0, 112, 8, RED, 3);
    },
  });

  MODELS.london.push({
    id: 'o2', lm: 'o2', off: [0, 4], rot: 0, clear: [{ x: 0, z: 0, r: 40 }, { x: 0, z: 0, r: 200, minTop: 90 }],
    col: [{ r: 178, top: 20 }, { r: 130, top: 40 }, { r: 70, top: 52 }],
    build(k) {
      const wh = [0.94, 0.94, 0.90], ye = [0.98, 0.80, 0.10];
      // шатёр-купол: сегмент сферы диаметром 365 м
      const prof = []; for (let i = 0; i <= 10; i++) { const r = 182 * (1 - i / 10); prof.push([r, 50 * (1 - Math.pow(r / 182, 2))]); }
      k.lathe(prof, 0, 0.5, 0, wh, 5.2, 48);
      k.cyl(183, 183, 1.2, 0, 0, 0, [0.7, 0.7, 0.68], 0.5, 48);
      // 12 жёлтых мачт и ванты
      for (let i = 0; i < 12; i++) {
        const a = (i + 0.5) / 12 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        const top = [c * 122, 100, s * 122];
        k.beam([c * 98, 30, s * 98], top, 2.6, ye, 5.3);
        for (const rr of [60, 130, 176]) for (const da of [-0.13, 0.13]) { const r2 = rr, y2 = 50 * (1 - Math.pow(r2 / 182, 2)) + 0.6; k.beam(top, [Math.cos(a + da) * r2, y2, Math.sin(a + da) * r2], 0.35, [0.85, 0.85, 0.82], 5.2); }
        k.light(top[0], 101, top[2], RED, 3.5);
      }
      for (let i = 0; i < 36; i++) { const a = i / 36 * Math.PI * 2; k.light(Math.cos(a) * 184, 3, Math.sin(a) * 184, [0.5, 0.7, 1.0], 2); }
    },
  });

  /* ====================== ТОКИО ====================== */
  MODELS.tokyo.push({
    id: 'tower', lm: 'tower', off: [2, 0], rot: 34, clear: 62,
    col: [{ w: 60, d: 50, top: 22 }, { r: 34, top: 60 }, { r: 20, top: 152 }, { r: 8, top: 255 }, { r: 3, top: 333 }],
    build(k) {
      const or = [0.95, 0.33, 0.10], wh = [0.96, 0.96, 0.94];
      const bands = [0, 28, 62, 100, 150, 186, 223, 250, 333];
      const col = (y) => { let i = 0; while (i < bands.length - 1 && y > bands[i + 1]) i++; return i % 2 ? wh : or; };
      const w = (y) => 9.5 + 30.5 * Math.pow(1 - y / 120, 1.65);
      const e = (y) => lerp(6.5, 4.5, y / 120);
      const hw = (y) => 3.2 + 10.8 * Math.pow(1 - clamp01((y - 120) / 130), 1.5);
      lattice(k, { H1: 120, H2: 250, w, e, hw, col, style: 6.2, n1: 8, n2: 12, t: 1.5 });
      // «Фут-таун» у подножия, главная и верхняя смотровые площадки
      k.box(56, 20, 46, 0, 0, 0, [0.78, 0.78, 0.76], 2.3);
      k.box(30, 12, 30, 0, 125, 0, wh, 3.4); k.box(32, 1.2, 32, 0, 137, 0, or, 6.2); k.box(32, 1.2, 32, 0, 124, 0, or, 6.2);
      k.prism(8, 8.5, 8.5, 9, 0, 223, 0, wh, 3.5); k.prism(8, 9.2, 9.2, 1, 0, 232, 0, or, 6.2);
      // антенна
      const A = [[250, 272, 2.6, or], [272, 292, 2.1, wh], [292, 312, 1.5, or], [312, 333, 0.9, wh]];
      for (const s of A) k.cyl(s[2], s[2] * 0.85, s[1] - s[0], 0, s[0], 0, s[3], 6.2, 6);
      for (const y of [334, 292, 250, 186, 125]) k.light(0, y, y > 240 ? 0 : hw(Math.max(y, 120)) + 1, RED, y > 300 ? 5 : 3.2);
      for (let y = 15; y < 250; y += (k.q ? 14 : 28)) { const r = y < 120 ? w(y) + e(y) : hw(y); for (const s of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.light(s[0] * r, y, s[1] * r, [1.0, 0.62, 0.25], 2.4); }
    },
  });

  MODELS.tokyo.push({
    id: 'skytree', lm: 'skytree', off: [1, 6], rot: 0, clear: 46,
    col: [{ r: 36, top: 120 }, { r: 22, top: 340 }, { r: 19, top: 362 }, { r: 14, top: 458 }, { r: 5, top: 634 }],
    build(k) {
      const wh = [0.90, 0.93, 0.97], gl = [0.50, 0.60, 0.72], np = k.q ? 24 : 12;
      // сечение плавно переходит из треугольника в круг
      const secs = [], n = k.q ? 20 : 10;
      for (let i = 0; i <= n; i++) {
        const f = i / n, y = 340 * f, R = lerp(37, 11.5, Math.pow(f, 0.8)), tri = Math.max(0, 1 - f * 1.6);
        secs.push({ y, pts: shape(np, (t) => R * (1 + tri * 0.26 * Math.cos(3 * t)), 30) });
      }
      k.loft(secs, wh, 5.2, false);
      // наружная диагональная решётка
      if (k.q) for (let c = 0; c < np; c += 2) for (const dir of [-1, 1]) {
        const pts = []; for (let i = 0; i <= n; i += 2) { const j = ((c + dir * i) % np + np) % np; pts.push([secs[i].pts[j][0] * 1.02, secs[i].y, secs[i].pts[j][1] * 1.02]); }
        k.path(pts, 0.8, [0.78, 0.84, 0.92], 5.3);
      }
      // две смотровые площадки
      k.lathe([[11.5, 0], [17, 6], [18.5, 9], [18.5, 16], [16, 19], [11, 20]], 0, 340, 0, gl, 8.3, 24);
      k.cyl(10, 9, 80, 0, 360, 0, wh, 5.3, 16);
      k.lathe([[9, 0], [12.5, 4], [13.5, 7], [13.5, 13], [10, 16], [7, 17]], 0, 440, 0, gl, 8.4, 24);
      k.cyl(6.5, 5, 38, 0, 457, 0, wh, 5.3, 12);
      // антенна
      k.cyl(3.6, 2.6, 60, 0, 495, 0, wh, 5.4, 8); k.cyl(2.4, 1.2, 79, 0, 555, 0, wh, 5.4, 8);
      for (const y of [497, 520, 545]) k.cyl(5, 5, 1, 0, y, 0, [0.7, 0.72, 0.75], 5.1, 8);
      for (const y of [635, 555, 495, 457, 360, 250, 125]) for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2, r = y > 500 ? 3 : y > 440 ? 7 : y > 330 ? 19 : lerp(37, 11.5, Math.pow(y / 340, 0.8)) + 1; k.light(Math.cos(a) * r, y, Math.sin(a) * r, RED, y > 600 ? 5 : 3); }
      k.light(0, 636, 0, WHITE, 6, 2.4);
      for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; k.light(Math.cos(a) * 19, 352, Math.sin(a) * 19, [0.55, 0.65, 1.0], 2.4); k.light(Math.cos(a) * 14, 448, Math.sin(a) * 14, [0.75, 0.55, 1.0], 2.2); }
    },
  });

  MODELS.tokyo.push({
    id: 'rainbow', lm: 'rainbow', off: [5, -8], rot: 21, clear: [{ x: -266, z: -103, r: 34 }, { x: 266, z: 103, r: 34 }], bridge: { half: 620, cross: 60 },
    col: [{ w: 12, d: 40, top: 126, x: -285 }, { w: 12, d: 40, top: 126, x: 285 }, { w: 798, d: 31, top: 55, min: 40 }],
    build(k) { suspension(k, { span: 570, side: 114, approach: 130, endH: 14, towerH: 126, deckH: 52, deckW: 29, deckT: 9, tower: 'portal', legW: 5.5, cableW: 1.0, lampStep: 28, lamp: [0.95, 0.98, 1.0], cols: { tower: [0.93, 0.94, 0.95], cable: [0.93, 0.94, 0.95], deck: [0.80, 0.82, 0.84] } }); },
  });

  /* ---------- сборка города ---------- */
  function anchor(world, cityId, d) {
    let lat = d.lat, lon = d.lon;
    if (d.lm && typeof LANDMARKS !== 'undefined' && LANDMARKS[cityId] && LANDMARKS[cityId][d.lm]) { lat = LANDMARKS[cityId][d.lm].lat; lon = LANDMARKS[cityId][d.lm].lon; }
    if (lat === undefined) return null;
    const p = world.project(lat, lon), o = d.off || [0, 0];
    return { x: p.x + o[0], z: p.z + o[1] };
  }
  const defsFor = (cityId) => (MODELS[cityId] || []).concat(REG[cityId] || []);

  const Landmarks = {
    /* Добавить сооружения городу: описание, массив описаний (см. комментарий в начале файла). */
    register(cityId, def) { (REG[cityId] = REG[cityId] || []).push(...(Array.isArray(def) ? def : [def])); },
    list(cityId) { return defsFor(cityId).map((d) => d.id); },
    kit: { ngon, rect, shape, suspension, stalin, lattice, drumDome, gable, star5 },

    /* До постройки кварталов: какие дома и мосты OpenStreetMap не строить. */
    prepare(world, cityId) {
      const circles = [], corridors = [];
      for (const d of defsFor(cityId)) {
        const a = anchor(world, cityId, d); if (!a) continue;
        const cl = typeof d.clear === 'number' ? [{ x: 0, z: 0, r: d.clear }] : (d.clear || []);
        for (const c of cl) circles.push({ x: a.x + (c.x || 0), z: a.z + (c.z || 0), r2: c.r * c.r, minTop: c.minTop || 0 });
        if (d.bridge) { const r = (d.rot || 0) * D2R; corridors.push({ x: a.x, z: a.z, cos: Math.cos(r), sin: Math.sin(r), half: d.bridge.half, cross: d.bridge.cross }); }
      }
      if (!circles.length && !corridors.length) return null;
      return {
        skipBuilding(x, z, top) {
          for (let i = 0; i < circles.length; i++) { const c = circles[i], dx = x - c.x, dz = z - c.z; if (dx * dx + dz * dz < c.r2 && top >= c.minTop) return true; }
          return false;
        },
        skipBridge(br) {
          for (const c of corridors) {
            let inside = 0;
            for (const p of br.p) { const dx = p[0] - c.x, dz = p[1] - c.z; if (Math.abs(dx * c.cos + dz * c.sin) < c.half && Math.abs(dz * c.cos - dx * c.sin) < c.cross) inside++; }
            if (inside >= br.p.length * 0.6) return true;
          }
          return false;
        },
      };
    },

    /* После постройки города: модели, огни, препятствия. */
    build(world, cityId) {
      const defs = defsFor(cityId);
      if (!defs.length) return null;
      const qs = world.settings && world.settings.quality;
      const q = qs === 'low' ? 0 : qs === 'medium' ? 1 : 2;
      const mat = world.bldMat.clone();
      mat.uniforms = world.U; mat.side = THREE.DoubleSide;
      const lights = { pos: [], col: [], size: [], dir: [] };
      const group = new THREE.Group(); group.name = 'landmarks';
      world.scene.add(group);
      const colliders = [], updaters = [], built = [];
      for (const d of defs) {
        const a = anchor(world, cityId, d); if (!a) continue;
        try {
          const k = new Kit(q, lights);
          k.place(a.x, a.z, d.rot || 0);
          const ctx = { q, world, scene: group, material: mat, part: () => { const p = new Kit(q, lights); return p; } };
          const r = d.build(k, ctx);
          const mesh = k.mesh(mat);
          if (mesh) { mesh.name = 'lm:' + d.id; group.add(mesh); }
          if (r && r.update) updaters.push(r);
          const rot = (d.rot || 0) * D2R, c0 = Math.cos(rot), s0 = Math.sin(rot);
          for (const c of d.col || []) {
            const lx = c.x || 0, lz = c.z || 0;
            const o = { x: a.x + lx * c0 - lz * s0, z: a.z + lx * s0 + lz * c0, top: c.top, min: c.min || 0 };
            if (c.r !== undefined) o.r = c.r;
            else { const rr = rot + (c.rot || 0) * D2R; o.hw = c.w / 2; o.hd = c.d / 2; o.cos = Math.cos(rr); o.sin = Math.sin(rr); }
            colliders.push(o);
          }
          built.push(d.id);
        } catch (e) { console.warn('Landmarks: не удалось построить ' + d.id, e); }
      }
      let pts = null;
      if (lights.pos.length && world.lightMat) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(lights.pos, 3));
        geo.setAttribute('aCol', new THREE.Float32BufferAttribute(lights.col, 3));
        geo.setAttribute('aSize', new THREE.Float32BufferAttribute(lights.size, 1));
        geo.setAttribute('aDir', new THREE.Float32BufferAttribute(lights.dir, 1));
        pts = new THREE.Points(geo, world.lightMat);
        pts.frustumCulled = false; pts.renderOrder = 5;
        group.add(pts);
      }
      return {
        group, colliders, built,
        update(dt, camera, w) { for (const u of updaters) u.update(dt, camera, w); },
        dispose() {
          group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
          mat.dispose();
          if (group.parent) group.parent.remove(group);
        },
      };
    },
  };

  window.Landmarks = Landmarks;
})();
