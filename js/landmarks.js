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
    /* призма по контуру pts [[x, z], …]: стены y0..y1 (стиль ws — с окнами, если 1–4), плоская крыша rc */
    polyPrism(pts, y0, y1, wc, ws, rc, rs) {
      const n = pts.length; let A = 0;
      for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; A += a[0] * b[1] - b[0] * a[1]; }
      for (let i = 0; i < n; i++) {
        let a = pts[i], b = pts[(i + 1) % n]; if (A > 0) { const t = a; a = b; b = t; }
        this.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], wc, ws);
      }
      if (rc) {
        const tri = THREE.ShapeUtils.triangulateShape(pts.map((p) => new THREE.Vector2(p[0], p[1])), []);
        for (const t of tri) this.tri([pts[t[0]][0], y1, pts[t[0]][1]], [pts[t[1]][0], y1, pts[t[1]][1]], [pts[t[2]][0], y1, pts[t[2]][1]], rc, rs || 0.5, [pts[t[0]][0], y1 - 10, pts[t[0]][1]]);
      }
    }
    /* полукупол (апсида, экседра): радиус r, высота h, открытая сторона смотрит по направлению ry (градусы, 0 — к −Z) */
    halfDome(r, h, x, y, z, col, style, ry, seg) {
      const m = this._mat(x, y, z, ry || 0); m.scale(new THREE.Vector3(1, h / r, 1));
      this.add(new THREE.SphereGeometry(r, this.seg(seg || 14), this.seg(7), 0, Math.PI, 0, Math.PI / 2), col, style, m);
    }
    /* полуцилиндр апсиды под полукуполом */
    halfCyl(r, h, x, y, z, col, style, ry, seg) {
      this.add(new THREE.CylinderGeometry(r, r, h, this.seg(seg || 14), 1, true, -Math.PI / 2, Math.PI), col, style, this._mat(x, y + h / 2, z, ry || 0));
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
     towerH, deckH, deckW, tower: 'gothic' | 'steel' | 'portal', cols: { tower, cable, deck }, incline — наклонные подвески зигзагом */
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
      for (let i = 1; i < ns; i++) { const x = -end + (2 * end) * i / ns; const xc = P.incline ? x + (i % 2 ? 0.5 : -0.5) * (2 * end / ns) : x; const yc = cy(xc), yd = hy(x); if (yc - yd > 3 && Math.abs(Math.abs(x) - half) > 6 && Math.abs(Math.abs(xc) - half) > 4) k.beam([x, yd, sd * cz], [xc, yc, sd * cz], P.hangW || 0.3, C.cable, st); }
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

  const MODELS = { nyc: [], moscow: [], spb: [], paris: [], london: [], tokyo: [], dubai: [], istanbul: [], rome: [], sydney: [] };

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
      // лоджии с колоннами на гранях постамента (Р. М. Хант)
      for (const f of [[0, -1, 0], [1, 0, 90], [0, 1, 180], [-1, 0, 270]]) {
        const m = k._mat(f[0] * 9.05, 0, f[1] * 9.05, f[2]);
        k.add(new THREE.BoxGeometry(7, 7.5, 0.4), [0.30, 0.29, 0.27], 0.5, m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 31.5, 0)));
        for (const u of [-2.6, -0.9, 0.9, 2.6]) k.add(new THREE.CylinderGeometry(0.42, 0.42, 7.5, 6), gr, 5.3, m.clone().multiply(new THREE.Matrix4().makeTranslation(u, 31.5, -0.5)));
        k.add(new THREE.BoxGeometry(8.4, 0.8, 1.6), gr, 5.3, m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 27.4, -0.4)));
        k.add(new THREE.BoxGeometry(8.4, 1.0, 1.4), gr, 5.3, m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 35.8, -0.3)));
        for (const u of [-6.2, 6.2]) k.add(new THREE.CylinderGeometry(0.9, 0.9, 0.3, 10), [0.56, 0.54, 0.50], 5.3, m.clone().multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(u, 37.6, -0.3)));
      }
      /* Статуя: 46 м от пяток до факела, голова 5,3 м, корона из 7 лучей, рука с факелом 12,8 м, скрижаль 7,2 × 4,1 м;
         медь с зелёной патиной, пламя факела позолочено. Источник: en.wikipedia.org/wiki/Statue_of_Liberty, nps.gov/stli. */
      const b = 47, cu2 = [0.38, 0.62, 0.54];
      const prof = [[5.6, 0], [5.4, 2], [5.0, 6], [4.5, 11], [4.1, 16], [3.8, 21], [3.7, 25], [3.9, 28.5], [3.8, 30.5], [3.0, 32.2], [1.6, 33.4], [1.1, 34]];
      k.add(new THREE.LatheGeometry(prof.map((q) => new THREE.Vector2(q[0], q[1])), k.seg(18)), cu, 5.4, k._mat(0, b, 0).scale(new THREE.Vector3(1, 1, 0.84)));
      // складки хитона и тоги
      const nf = k.q ? 14 : 8;
      for (let i = 0; i < nf; i++) { const a = i / nf * Math.PI * 2 + 0.2, r0 = 5.55, r1 = 4.0; k.path([[Math.cos(a) * r0, b + 0.3, Math.sin(a) * r0 * 0.84], [Math.cos(a + 0.05) * 4.6, b + 9, Math.sin(a + 0.05) * 4.6 * 0.84], [Math.cos(a + 0.12) * r1, b + 18 + (i % 3) * 2, Math.sin(a + 0.12) * r1 * 0.84]], 0.55, i % 2 ? cu : cu2, 5.4); }
      k.sphere(3.6, -1.3, b + 25.5, 0.5, cu2, 5.4, 1, 1.7, 0.75, 12);            // тога через левое плечо
      k.beam([-3.6, b + 31.5, 0.4], [2.8, b + 21, -2.6], 1.4, cu2, 5.4, 0.8);     // край тоги наискосок
      // голова, шея, корона
      k.cyl(1.15, 1.0, 1.8, 0, b + 33.4, -0.2, cu, 5.4, 10);
      k.sphere(2.0, 0, b + 36.1, -0.3, cu, 5.4, 0.92, 1.18, 1, 14);
      k.box(0.5, 1.0, 0.7, 0, b + 35.4, -2.2, cu, 5.4); k.sphere(1.2, 0, b + 36.4, 1.4, cu2, 5.4, 1, 0.8, 0.9, 8);
      k.cyl(2.3, 2.2, 1.1, 0, b + 37.0, -0.3, cu, 5.4, 14);
      for (let i = 0; i < 7; i++) { const ph = (-72 + i * 24) * D2R, dx = Math.sin(ph), dz = -Math.cos(ph); k.beam([dx * 2.1, b + 37.7, -0.3 + dz * 2.1], [dx * 5.2, b + 39.0, -0.3 + dz * 5.2], 0.6, cu, 5.4, 0.25); }
      // правая рука с факелом
      k.beam([2.6, b + 31.2, 0], [3.6, b + 36.4, -0.4], 1.9, cu2, 5.4);
      k.beam([3.6, b + 36.4, -0.4], [4.5, b + 41.6, -0.8], 1.5, cu, 5.4);
      k.cyl(0.55, 0.65, 2.6, 4.6, b + 41.2, -0.8, cu, 5.4, 8);
      k.cyl(0.6, 1.5, 1.1, 4.6, b + 43.7, -0.8, GOLD, 7.2, 10);
      k.cyl(1.55, 1.55, 0.35, 4.6, b + 44.8, -0.8, GOLD, 7.2, 12);
      k.sphere(1.05, 4.6, b + 46.0, -0.8, [1.0, 0.80, 0.25], 6.3, 1, 1.55, 1);
      k.light(4.6, b + 46.5, -0.8, WARM, 5);
      // левая рука со скрижалью (дата 4 июля 1776 г.)
      k.beam([-2.6, b + 30.6, 0], [-3.7, b + 25.6, -1.0], 1.6, cu2, 5.4);
      k.beam([-3.7, b + 25.6, -1.0], [-3.0, b + 23.2, -2.6], 1.3, cu, 5.4);
      k.add(new THREE.BoxGeometry(0.9, 7.2, 4.1), cu, 5.4, k._mat(-4.4, b + 22.6, -1.4, -18, 0, 0.32));
      for (let i = 0; i < 4; i++) k.light(Math.cos(i * 1.57) * 22, 12, Math.sin(i * 1.57) * 22, WARM, 4);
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
      // корона: семь ярусов арок-«солнечных лучей» из нержавеющей стали; каждый ярус — крестовый свод (две полуцилиндрические арки),
      // в арках — треугольные окна, ночью они светятся. Источник: en.wikipedia.org/wiki/Chrysler_Building (корона 7 ярусов, шпиль 38 м).
      const gls = [0.10, 0.11, 0.14], HW = [13.5, 12, 10.5, 9, 7.5, 6, 4.6], Y = HW.map((h, i) => 249.5 + i * 5.2 - h);
      const vault = (r, y) => { for (const ax of [0, 1]) { const m = new THREE.Matrix4().makeRotationZ(Math.PI / 2); if (ax) m.premultiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)); m.setPosition(0, y, 0); k.add(new THREE.CylinderGeometry(r, r, 2 * r, k.seg(18), 1, false, 0, Math.PI), st, 7.3, m); } };
      for (let i = 0; i < 7; i++) {
        const r = HW[i], y = Y[i];
        if (i) k.box(2 * r, y - Y[i - 1] + 0.2, 2 * r, 0, Y[i - 1], 0, st, 7.3);
        vault(r, y);
        const n2 = i < 4 ? 7 : 5, n1 = i < 4 ? 6 : 4;
        for (const f of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const P = (rr, a) => { const tx = -f[1], tz = f[0], d = r + 0.12; return [f[0] * d + tx * Math.cos(a) * rr, y + Math.sin(a) * rr, f[1] * d + tz * Math.cos(a) * rr]; };
          const ring = (n, r0, r1, off) => { for (let j = 0; j < n; j++) { const a = (j + 0.5 + off) / n * Math.PI, w = Math.PI / n * 0.36; k.tri(P(r0, a - w), P(r0, a + w), P(r1, a), gls, 0.5, [0, y, 0]); if (k.q === 2 || (k.q && j % 2 === 0) || (!k.q && j % 3 === 0)) k.light(...P(lerp(r0, r1, 0.4), a), WARM, 1.5); } };
          ring(n2, r * 0.62, r * 0.9, 0); ring(n1, r * 0.3, r * 0.56, 0);
        }
      }
      k.box(2 * HW[6], 3, 2 * HW[6], 0, Y[6] - 1, 0, st, 7.3);
      k.loft([{ y: Y[6] + 2, pts: rect(4.6, 4.6) }, { y: 319, pts: rect(0.3, 0.3) }], st, 7.3);
      // «пробки радиатора» на 31-м этаже
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.sphere(1.2, sx * 20, 96, sz * 20, st, 7.3, 1, 0.7, 1, 8);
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

  /* Авианосец «Интрепид» (CV-11, класс «Эссекс», музей у пирса 86): длина 266 м, ширина по ватерлинии 28 м, полётная палуба
     ~45 м с угловой палубой к левому борту, полётная палуба на ~17 м над водой, остров у правого борта, мачта до ~45 м.
     На корме — белый павильон с космическим челноком. Нос смотрит в Гудзон. Источник: en.wikipedia.org/wiki/USS_Intrepid_(CV-11). */
  MODELS.nyc.push({
    id: 'intrepid', lat: 40.7647, lon: -74.0011, rot: 299,
    // дома из OpenStreetMap на месте корабля и пирсов (сами пирсы на карте не нарисованы, и дома висят над водой)
    clear: [{ x: -11.1, z: -15.6, r: 3 }, { x: 23.7, z: 10.4, r: 3 }, { x: 19.7, z: 8.0, r: 3 }, { x: 6.2, z: 0.6, r: 3 }, { x: 38.4, z: 18.2, r: 3 }, { x: 34.7, z: 16.3, r: 3 }, { x: 36.9, z: 17.8, r: 3 }, { x: -49.0, z: -20.0, r: 3 }, { x: -61.8, z: -79.5, r: 3 }, { x: -61.3, z: -81.2, r: 3 }, { x: -60.0, z: -51.5, r: 3 }, { x: 7.9, z: -53.1, r: 3 }, { x: -38.6, z: 75.0, r: 3 }],
    col: [{ w: 34, d: 266, top: 18 }, { w: 9, d: 40, top: 46, x: 15, z: -5 }],
    build(k) {
      const hull = [0.47, 0.50, 0.53], hull2 = [0.38, 0.41, 0.44], deck = [0.24, 0.25, 0.27], wh = [0.93, 0.93, 0.90], yl = [0.92, 0.78, 0.22], dk = [0.12, 0.13, 0.15], red = [0.45, 0.16, 0.14];
      // корпус: горизонтальные сечения (нос на −Z, правый борт на +X)
      const plan = (b, bow, st) => [[0, -bow], [b * 0.55, -bow + 22], [b * 0.92, -bow + 62], [b, -60], [b, 70], [b * 0.92, st - 14], [b * 0.7, st], [-b * 0.7, st], [-b * 0.92, st - 14], [-b, 70], [-b, -60], [-b * 0.92, -bow + 62], [-b * 0.55, -bow + 22]];
      k.loft([{ y: -2, pts: plan(13, 126, 124) }, { y: 0.6, pts: plan(14, 129, 126) }], red, 5.2);
      k.loft([{ y: 0.6, pts: plan(14, 129, 126) }, { y: 9, pts: plan(15.5, 132, 128) }, { y: 16.2, pts: plan(16.5, 133, 129) }], hull, 5.2);
      // полётная палуба с угловой частью к левому борту
      const fd = [[-12, -133], [12, -133], [17.5, -112], [17.5, 129], [-15, 129], [-17.5, 62], [-30, 32], [-30, -4], [-17.5, -40], [-17.5, -112]];
      k.extrude(fd.map((p) => [p[0], -p[1]]), null, 0.8, deck, 5.2, k._mat(0, 16.6, 0, 0, -Math.PI / 2));
      k.extrude([[-17.5, 62], [-30, 32], [-30, -4], [-17.5, -40]].map((p) => [p[0], -p[1]]), null, 6, hull2, 5.2, k._mat(0, 13.6, 0, 0, -Math.PI / 2));   // спонсон
      // разметка: ось угловой посадочной полосы, осевая линия, номер 11 на носу
      const ang = -10.5;
      const ax = (t, o) => [-10 + Math.sin(ang * D2R) * t + o, 17.42, 40 - Math.cos(ang * D2R) * t];     // точка на оси угловой палубы
      for (let i = 0; i < 10; i++) { const q = ax(-30 + i * 11, 0); k.box(0.5, 0.06, 6, q[0], 17.4, q[2], wh, 0.5, ang); }
      for (const o of [-10, 10]) k.beam(ax(-34, o), ax(72, o * 0.6), 0.35, yl, 0.5);
      for (let i = 0; i < 10; i++) k.box(0.5, 0.06, 5, 4, 17.4, -125 + i * 9, wh, 0.5);
      const one = (x) => k.box(2.2, 0.06, 11, x, 17.4, -115, wh, 0.5);
      one(-2.5); one(2.5);
      // ангарные проёмы и иллюминаторы по бортам
      for (const sx of [-1, 1]) {
        for (let i = 0; i < 6; i++) k.box(0.3, 4, 9, sx * 15.6, 10, -80 + i * 32, dk, 0.5);
        if (k.q) for (let i = 0; i < 40; i++) k.box(0.2, 0.6, 0.6, sx * (i < 8 || i > 34 ? 13 : 15.1), 6, -110 + i * 5.8, dk, 0.5);
        k.box(0.2, 0.25, 250, sx * 16.4, 15.6, 0, wh, 0.5);
      }
      // остров у правого борта: надстройка, мостики, дымовая труба, мачта с радарами
      k.box(7, 9, 40, 15, 17.4, -5, hull, 5.3);
      k.box(6, 4, 26, 15, 26.4, -10, hull, 5.3);
      k.box(6.6, 1.6, 12, 15, 30.4, -16, hull2, 5.3);
      for (let i = 0; i < 8; i++) k.box(0.2, 1, 1.4, 11.7, 31.2, -21 + i * 1.6, dk, 0.5);
      k.loft([{ y: 30, pts: rect(5, 9, 0, 15.5, 4) }, { y: 38, pts: rect(4, 7, 0, 15.5, 6) }], hull, 5.3);
      k.box(4.2, 0.8, 7.2, 15.5, 38, 6, dk, 0.5);
      k.cyl(0.5, 0.35, 15, 15, 30.4, -8, hull2, 7.3, 6);
      k.beam([10.5, 39, -8], [19.5, 39, -8], 0.3, hull2, 7.3); k.beam([12, 42.5, -8], [18, 42.5, -8], 0.25, hull2, 7.3);
      k.box(3.4, 1.8, 0.4, 15, 43.5, -8, hull2, 7.3);
      k.sphere(1.2, 15, 33, -1, wh, 5.3, 1, 1, 1, 8);
      k.box(0.6, 0.06, 3.6, 13.2, 26.45, -18, wh, 0.5);                     // бортовой номер на острове
      // самолёты на палубе: простые реактивные силуэты
      const jet = (x, z, h, L, col) => {
        const m = k._mat(x, 17.4, z, h);
        k.add(new THREE.BoxGeometry(1.6, 1.7, L), col, 7.3, m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 1.4, 0)));
        k.add(new THREE.ConeGeometry(0.8, 2.6, 6).rotateX(-Math.PI / 2), col, 7.3, m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 1.4, -L / 2 - 1.3)));
        k.extrude([[0, -L * 0.05], [L * 0.38, L * 0.22], [L * 0.38, L * 0.3], [0, L * 0.25], [-L * 0.38, L * 0.3], [-L * 0.38, L * 0.22]], null, 0.25, col, 7.3, m.clone().multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition(0, 1.3, 0)));
        k.add(new THREE.BoxGeometry(0.25, 2.6, 2.6), col, 7.3, m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 3.2, L / 2 - 1.5)));
        k.add(new THREE.BoxGeometry(1.0, 0.7, 2.4), [0.20, 0.28, 0.34], 7.6, m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 2.4, -L * 0.25)));
      };
      const navy = [0.52, 0.56, 0.60], blue = [0.18, 0.24, 0.38], gry = [0.62, 0.64, 0.66];
      for (const j of [[-6, -95, 30, 16, navy], [4, -80, 30, 15, gry], [-8, -62, 30, 17, blue], [3, -44, 30, 14, navy], [-14, -18, 200, 18, gry], [-22, 8, 200, 15, navy], [-8, 30, 30, 16, blue], [5, 48, 30, 13, gry]]) if (k.q || j[1] < -50) jet(j[0], j[1], j[2], j[3], j[4]);
      // вертолёт
      k.box(2.2, 2.4, 9, 6, 17.4, 62, navy, 7.3); k.box(0.6, 0.6, 7, 6, 18.6, 69, navy, 7.3); k.box(14, 0.15, 0.6, 6, 20.1, 62, dk, 0.5, 30);
      // павильон космического челнока на корме: белая надувная оболочка
      const pv = new THREE.CylinderGeometry(13, 13, 46, k.seg(18), 1, true, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2);
      k.add(pv, [0.86, 0.88, 0.90], 5.6, k._mat(-1, 17.4, 102));
      for (const z of [79, 125]) k.add(new THREE.CircleGeometry(13, k.seg(18), 0, Math.PI), [0.80, 0.82, 0.84], 5.6, k._mat(-1, 17.4, z));
      // пирс 86 вдоль левого борта и сходни
      const conc = [0.62, 0.61, 0.58];
      k.box(30, 3.6, 360, -47, -0.6, 30, conc, 5.2);
      for (let i = 0; i < 12; i++) k.box(1.2, 0.8, 1.2, -32.8, 3, -140 + i * 26, [0.2, 0.2, 0.2], 0.5);
      for (const z of [-40, 40]) { k.beam([-32, 4.5, z], [-17, 12, z], 2.4, conc, 5.2); }
      // огни: топовый на мачте, палубные, носовой и кормовой
      k.light(15, 45.5, -8, RED, 3.5);
      for (let i = 0; i < 6; i++) k.light(-17, 18, -110 + i * 44, WARM, 2.5);
      k.light(0, 18.5, -132, WARM, 3); k.light(0, 18.5, 128, WARM, 3);
      for (let i = 0; i < 5; i++) k.light(-1 + (i - 2) * 5, 26, 79, [1, 1, 0.95], 3);
    },
  });

  /* ====================== МОСКВА ====================== */
  const CREAM = [0.86, 0.80, 0.67], GOLD = [0.96, 0.76, 0.27], WHITEST = [0.93, 0.92, 0.88], BRICK = [0.66, 0.24, 0.17];

  function star5(k, x, y, z, R, ry, col) {
    const o = []; for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 + Math.PI / 2, r = i % 2 ? R * 0.42 : R; o.push([Math.cos(a) * r, Math.sin(a) * r]); }
    k.extrude(o, null, R * 0.4, col || [1, 0.10, 0.10], 6.2, k._mat(x, y, z, ry || 0));
  }

  MODELS.moscow.push({
    id: 'kremlin', lm: 'kremlin', rot: 0,
    // Иван Великий и шесть длинных кусков стены из OpenStreetMap: стену с зубцами строим сами по центрам башен
    clear: [{ x: 45, z: 142, r: 10 }, { x: -251.4, z: 387.9, r: 4 }, { x: 340.3, z: 211.8, r: 4 }, { x: -270.9, z: 221.6, r: 4 }, { x: -136.2, z: -141.7, r: 4 }, { x: -303, z: 310.7, r: 4 }, { x: 314.1, z: 251.9, r: 4 }],
    col: [{ r: 9, top: 81, x: 45, z: 142 }],
    build(k) {
      // рубиновые звёзды на башнях (сами башни и стены уже есть на карте)
      for (const s of [[242, 67, -57, 125], [17, 70, -276, 30], [-181, 80, -30, 100], [-244, 57.7, 433, 20], [-312, 52, 344, 60]]) {
        k.cyl(0.35, 0.2, 3.2, s[0], s[1], s[2], GOLD, 7.2, 6);
        star5(k, s[0], s[1] + 4.6, s[2], 2.5, s[3]);
        k.light(s[0], s[1] + 4.6, s[2], RED, 3.5);
      }
      /* Стена Кремля: 2235 м, высота 5–19 м, толщина 3,5–6,5 м, 1045 зубцов «ласточкин хвост» высотой 2–2,5 м и шириной ~1,5 м.
         Линия стены — по центрам 19 башен из OpenStreetMap. Источник: ru.wikipedia.org/wiki/Московский_Кремль, kreml.ru. */
      const TW = [[-181, -30], [-244, 154], [-300, 289], [-312, 344], [-244, 433], [-145, 366], [22, 295], [90, 277], [177, 265], [282, 255], [357, 252], [303, 92], [272, 21], [254, -26], [242, -57], [129, -166], [17, -276], [-61, -347], [-120, -190]];
      const brick = [0.66, 0.24, 0.17], brick2 = [0.58, 0.20, 0.14];
      let cx = 0, cz = 0; for (const t of TW) { cx += t[0] / TW.length; cz += t[1] / TW.length; }
      const merlon = [[-0.75, 0], [0.75, 0], [0.75, 2.3], [0, 1.65], [-0.75, 2.3]];
      for (let i = 0; i < TW.length; i++) {
        const A = TW[i], B = TW[(i + 1) % TW.length], dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz);
        const ux = dx / L, uz = dz / L, ry = Math.atan2(dz, dx) / D2R, mx = (A[0] + B[0]) / 2, mz = (A[1] + B[1]) / 2;
        let nx = -uz, nz = ux; if (nx * (mx - cx) + nz * (mz - cz) < 0) { nx = -nx; nz = -nz; }      // наружу
        const H = 12;
        k.box(L, H, 4.6, mx, 0, mz, brick, 5.2, ry);
        k.box(L, 0.5, 5.0, mx, 0, mz, brick2, 5.2, ry);
        if (!k.q) continue;
        const n = Math.floor((L - 10) / 2.45);
        for (let j = 0; j <= n; j++) {
          const t = -n * 1.225 + j * 2.45, px = mx + ux * t + nx * 1.9, pz = mz + uz * t + nz * 1.9;
          if (k.q > 1) k.extrude(merlon, null, 0.8, brick, 5.2, k._mat(px, H, pz, ry));
          else k.box(1.5, 2.2, 0.8, px, H, pz, brick, 5.2, ry);
        }
        k.box(L - 8, 1.1, 0.5, mx - nx * 2.05, H, mz - nz * 2.05, brick, 5.2, ry);      // внутренний парапет
      }
      // куранты Спасской башни: четыре чёрных циферблата диаметром 6,12 м с золотыми цифрами и стрелками
      for (const b of [43, 133, 223, 313]) {
        const r = b * D2R, m = k._mat(241.7 + Math.sin(r) * 4.65, 31.6, -56.7 - Math.cos(r) * 4.65, b);
        const rx = new THREE.Matrix4().makeRotationX(Math.PI / 2);
        k.add(new THREE.CylinderGeometry(3.15, 3.15, 0.3, k.seg(24)), GOLD, 7.2, m.clone().multiply(rx.clone().setPosition(0, 0, 0)));
        k.add(new THREE.CylinderGeometry(2.85, 2.85, 0.3, k.seg(24)), [0.07, 0.08, 0.11], 0.5, m.clone().multiply(rx.clone().setPosition(0, 0, -0.12)));
        if (k.q) for (let h = 0; h < 12; h++) { const a = h / 12 * Math.PI * 2; k.add(new THREE.BoxGeometry(0.3, 0.6, 0.1), GOLD, 7.2, m.clone().multiply(new THREE.Matrix4().makeRotationZ(-a).setPosition(Math.sin(a) * 2.4, Math.cos(a) * 2.4, -0.3))); }
        k.add(new THREE.BoxGeometry(0.3, 2.3, 0.1), GOLD, 7.2, m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 1.0, -0.35)));
        k.add(new THREE.BoxGeometry(1.6, 0.3, 0.1), GOLD, 7.2, m.clone().multiply(new THREE.Matrix4().makeTranslation(-0.7, 0, -0.4)));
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

  /* Портик Большого театра с квадригой Аполлона (главный объём — из OpenStreetMap, 79 × 45 м, ~37 м; передний блок OSM
     36 × 33 м заменён своим). Портик: 8 ионических колонн высотой ~14 м на подиуме, над антаблементом фронтон, перед ним —
     бронзовая квадрига (~6 м). Фасад смотрит на Театральную площадь (север). Источник: ru.wikipedia.org/wiki/Большой_театр, bolshoi.ru. */
  MODELS.moscow.push({
    id: 'bolshoi', lat: 55.760765, lon: 37.618273, rot: 342, clear: [{ x: 1.7, z: 17.1, r: 3 }],
    col: [{ w: 36, d: 33, top: 26, z: 16.5 }],
    build(k) {
      const wh = [0.95, 0.93, 0.86], cr = [0.90, 0.84, 0.70], bz = [0.30, 0.26, 0.20], st = [0.62, 0.60, 0.56], rf = [0.42, 0.45, 0.42];
      k.box(36, 18.9, 21.5, 0, 0, 22.25, cr, 5.3);                                      // объём за портиком
      for (let i = 0; i < 3; i++) for (let j = 0; j < 5; j++) for (const sx of [-1, 1]) k.box(0.2, 3.2, 1.8, sx * 18.05, 3.5 + i * 5, 14 + j * 4, [0.30, 0.26, 0.22], 0.5);   // окна боковых стен
      k.box(34, 2, 12, 0, 0, 5.5, st, 5.2);
      for (let i = 0; i < 4; i++) k.box(18, 0.5, 1.2, 0, i * 0.5, -1.4 + i * 0.4, st, 5.2);   // ступени
      for (let i = 0; i < 8; i++) {
        const x = -13.65 + i * 3.9;
        k.box(1.9, 0.6, 1.9, x, 2, 2, wh, 5.3);
        k.cyl(0.78, 0.66, 12.6, x, 2.6, 2, wh, 5.3, k.seg(10));
        k.box(2.0, 0.7, 1.6, x, 15.2, 2, wh, 5.3);
        if (k.q) for (const sx of [-1, 1]) k.cyl(0.32, 0.32, 1.6, x + sx * 0.9, 15.55, 2, wh, 5.3, 6, true);   // волюты
      }
      for (let i = 0; i < 5; i++) k.box(2.4, 5, 0.3, -11.7 + i * 5.85, 2, 11.3, [0.32, 0.26, 0.20], 0.5);   // двери в глубине портика
      k.box(36, 2.4, 12, 0, 15.9, 5.5, cr, 5.3);                                        // антаблемент
      k.box(36.6, 0.6, 33.6, 0, 18.3, 16.5, wh, 5.3);
      gable(k, 34, 6.5, 27.4, 0, 18.9, 19.3, rf, 0.5);                                  // кровля с фронтоном за квадригой
      k.extrude([[-17, 0], [17, 0], [0, 6.5]], null, 0.6, cr, 5.3, k._mat(0, 18.9, 5.5));  // тимпан
      k.add(new THREE.CircleGeometry(1.6, 10), GOLD, 7.2, k._mat(0, 21.6, 5.15, 180));  // герб в тимпане
      // квадрига Аполлона перед фронтоном
      const qz = 2.0, qy = 18.9;
      for (let i = 0; i < 4; i++) {
        const x = -1.95 + i * 1.3, rear = i === 1 || i === 2 ? 0.5 : 0;
        for (const lz of [-0.9, 0.9]) k.beam([x, qy, qz + lz], [x, qy + 1.5, qz + lz * 0.8], 0.25, bz, 7.3);
        k.add(new THREE.BoxGeometry(0.75, 1.0, 2.4), bz, 7.3, k._mat(x, qy + 1.9, qz, 0, -0.12));
        k.beam([x, qy + 2.2, qz - 1.0], [x, qy + 3.4 + rear, qz - 1.7], 0.45, bz, 7.3);
        k.add(new THREE.BoxGeometry(0.45, 0.5, 1.0), bz, 7.3, k._mat(x, qy + 3.4 + rear, qz - 2.1, 0, 0.5));
      }
      k.box(3.6, 1.6, 1.6, 0, qy + 0.6, qz + 2.4, bz, 7.3);                              // колесница
      k.cyl(0.42, 0.34, 2.2, 0, qy + 2.2, qz + 2.4, bz, 7.3, 6); k.sphere(0.32, 0, qy + 4.7, qz + 2.4, bz, 7.3, 1, 1.1, 1, 6);
      k.beam([0.3, qy + 3.9, qz + 2.3], [1.1, qy + 5.3, qz + 2.0], 0.2, bz, 7.3); k.box(0.7, 0.9, 0.2, 1.2, qy + 5.2, qz + 2.0, bz, 7.3);   // лира
      for (let i = 0; i < 6; i++) k.light(-14 + i * 5.6, 1.5, -2.5, WARM, 3.5);
      k.light(0, 21, -1, WARM, 4);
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

  /* Ростральные колонны на Стрелке Васильевского острова (1810): высота 32 м, кирпичный ствол терракотового цвета
     с четырьмя ярусами бронзовых ростр (носов кораблей), у подножия — гранитный стилобат 22 × 18 м и сидящие фигуры,
     наверху — треножник с чашей, где по праздникам горит газовый факел. Положение — по OpenStreetMap.
     Источник: ru.wikipedia.org/wiki/Ростральные_колонны. */
  function rostral(k) {
    const gr = [0.55, 0.42, 0.38], gr2 = [0.62, 0.52, 0.47], red = [0.66, 0.27, 0.19], bz = [0.30, 0.30, 0.26], stn = [0.82, 0.80, 0.74];
    k.box(22, 1.5, 18, 0, 0, 0, gr, 5.2);
    k.box(11, 2.8, 11, 0, 1.5, 0, gr, 5.2);
    k.box(6.4, 1.8, 6.4, 0, 4.3, 0, gr2, 5.2);
    k.cyl(2.25, 2.25, 0.7, 0, 6.1, 0, gr2, 5.3, k.seg(16));
    k.cyl(2.05, 1.7, 19.6, 0, 6.8, 0, red, 5.3, k.seg(16));
    k.cyl(1.95, 2.3, 0.9, 0, 26.2, 0, gr2, 5.3, k.seg(16));
    k.box(4.8, 0.8, 4.8, 0, 27.1, 0, gr2, 5.3);
    // ростры: четыре яруса, по две на ярус, ярусы повёрнуты через один
    for (let i = 0; i < 4; i++) {
      const y = 9.6 + i * 4.3;
      for (const sgn of [-1, 1]) {
        const ax = i % 2 ? [sgn, 0] : [0, sgn];
        const a = [ax[0] * 1.5, y, ax[1] * 1.5], b = [ax[0] * 4.6, y + 0.6, ax[1] * 4.6];
        k.beam(a, b, 1.5, bz, 7.3, 1.3);
        k.beam([ax[0] * 4.4, y + 0.6, ax[1] * 4.4], [ax[0] * 5.4, y + 1.5, ax[1] * 5.4], 0.5, bz, 7.3);       // носовая фигура
        if (k.q) k.beam([ax[0] * 1.8, y - 0.9, ax[1] * 1.8], [ax[0] * 3.4, y - 1.6, ax[1] * 3.4], 0.25, bz, 7.3);   // якорь
      }
    }
    // треножник с чашей
    for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2; k.beam([Math.cos(a) * 1.6, 27.9, Math.sin(a) * 1.6], [Math.cos(a) * 0.9, 30.4, Math.sin(a) * 0.9], 0.35, bz, 7.3); }
    k.cyl(0.6, 1.7, 1.3, 0, 30.2, 0, bz, 7.3, k.seg(12));
    // сидящие аллегорические фигуры у подножия
    for (const sx of [-1, 1]) {
      k.box(3.2, 1.6, 2.4, sx * 6.9, 1.5, 0, gr2, 5.2);
      k.box(1.6, 2.4, 1.6, sx * 6.9, 3.1, 0, stn, 5.3); k.box(1.4, 0.8, 1.8, sx * 7.7, 3.1, 0, stn, 5.3);
      k.sphere(0.5, sx * 6.95, 6.0, 0, stn, 5.3, 1, 1.1, 1, 8);
    }
    k.light(0, 32.4, 0, [1.0, 0.55, 0.18], 5);
    for (const sx of [-1, 1]) k.light(sx * 9, 2, 0, WARM, 3.5);
  }
  MODELS.spb.push({ id: 'rostralN', lat: 59.944670, lon: 30.305031, rot: 59, clear: [{ x: 0, z: 0, r: 1.5 }], col: [{ r: 3, top: 32 }], build: rostral });
  MODELS.spb.push({ id: 'rostralS', lat: 59.943103, lon: 30.306898, rot: 59, clear: [{ x: 0, z: 0, r: 1.5 }], col: [{ r: 3, top: 32 }], build: rostral });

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

  /* Триумфальная арка. Высота 50 м, ширина 45 м, глубина 22 м; большая арка 29,19 × 14,62 м, малые поперечные арки 18,68 × 8,44 м;
     четыре скульптурные группы у подножия пилонов, барельефы над ними, фриз, аттик с 30 щитами.
     Источник: en.wikipedia.org/wiki/Arc_de_Triomphe. Ось — по проспекту Елисейские Поля (116°). */
  MODELS.paris.push({
    id: 'arc', lm: 'arc', off: [3, 4], rot: 116, clear: 32,
    col: [{ w: 15.5, d: 22, top: 50, x: -14.8 }, { w: 15.5, d: 22, top: 50, x: 14.8 }, { w: 45, d: 22, top: 50, min: 29 }],
    build(k) {
      const st = [0.91, 0.86, 0.75], st2 = [0.84, 0.78, 0.66], rl = [0.78, 0.72, 0.60], dk = [0.34, 0.31, 0.26];
      const nA = k.q ? 14 : 8;
      const arc = (cx, r, ys) => { const a = []; for (let i = 0; i <= nA; i++) { const t = Math.PI - i / nA * Math.PI; a.push([cx + Math.cos(t) * r, ys + Math.sin(t) * r]); } return a; };
      // пилоны с поперечными арками
      for (const sx of [-1, 1]) {
        k.extrude([[-11, 0], [11, 0], [11, 29.8], [-11, 29.8]], [[[-4.22, 0], [4.22, 0]].concat(arc(0, 4.22, 14.46).reverse())], 15.2, st, 5.2, k._mat(sx * 14.9, 0, 0, 90));
        for (const sz of [-1, 1]) {
          k.box(15.8, 1.8, 7.1, sx * 14.9, 0, sz * 7.85, st2, 5.3);                 // цоколь
          k.box(15.7, 0.8, 7.1, sx * 14.9, 14.0, sz * 7.85, st2, 5.3);              // пята поперечной арки
          // скульптурная группа на пьедестале
          const gz = sz * 12.2;
          k.box(9, 2.6, 2.6, sx * 14.9, 0, gz, st2, 5.3);
          k.box(3.0, 8.4, 1.8, sx * 14.9 - 2.2, 2.6, gz, rl, 5.2, sx * 8); k.sphere(1.1, sx * 14.9 - 2.2, 11.8, gz, rl, 5.2, 1, 1.1, 1, 8);
          k.box(3.4, 6.6, 1.6, sx * 14.9 + 1.4, 2.6, gz + sz * 0.2, rl, 5.2, -sx * 6); k.sphere(1.0, sx * 14.9 + 1.4, 9.9, gz, rl, 5.2, 1, 1.1, 1, 8);
          k.beam([sx * 14.9 - 1, 11, gz + sz * 0.6], [sx * 14.9 + 2.8, 14.5, gz + sz * 0.8], 1.6, rl, 5.2, 0.6);     // крылатая фигура над группой
          k.box(2.2, 4.2, 1.4, sx * 14.9 + 3.6, 2.6, gz, rl, 5.2);
          // барельеф над группой
          k.box(10.6, 5.4, 0.5, sx * 14.9, 23.2, sz * 11.2, rl, 5.2);
          k.box(11.4, 0.5, 0.8, sx * 14.9, 22.9, sz * 11.25, st2, 5.3); k.box(11.4, 0.5, 0.8, sx * 14.9, 28.6, sz * 11.25, st2, 5.3);
        }
        k.box(15.7, 1.0, 22.6, sx * 14.9, 21.4, 0, st2, 5.3);                      // пята большой арки
        k.box(0.5, 5.4, 15, sx * 22.75, 22.3, 0, rl, 5.2);                          // барельеф на торце
        k.add(new THREE.TorusGeometry(5.0, 0.45, 4, k.seg(14), Math.PI), st2, 5.3, k._mat(sx * 22.55, 14.46, 0, 90));
      }
      // свод над большой аркой
      k.extrude([[-7.5, 21.9]].concat(arc(0, 7.31, 21.9), [[7.5, 21.9], [7.5, 29.8], [-7.5, 29.8]]), null, 22, st, 5.2);
      for (const sz of [-1, 1]) {
        k.add(new THREE.TorusGeometry(7.75, 0.5, 4, k.seg(18), Math.PI), st2, 5.3, k._mat(0, 21.9, sz * 11.1));
        k.box(1.4, 3.6, 0.6, 0, 26.6, sz * 11.25, st2, 5.3);                       // замковый камень
        for (const sx of [-1, 1]) { k.tri([sx * 2.0, 29.4, sz * 11.08], [sx * 9.3, 29.4, sz * 11.08], [sx * 9.3, 24.6, sz * 11.08], rl, 5.2, [0, 27, 0]); }
      }
      // кессоны свода — тёмные ячейки
      if (k.q) for (let i = 1; i < nA; i += 2) { const t = Math.PI - i / nA * Math.PI; for (const z of [-6, 0, 6]) k.box(1.6, 0.2, 2.6, Math.cos(t) * 7.2, 21.9 + Math.sin(t) * 7.2, z, dk, 0.5, 0); }
      // антаблемент: фриз, карниз, аттик со щитами, верхний карниз
      k.box(45, 7.0, 22, 0, 29.8, 0, st, 5.3);
      k.box(45.6, 3.4, 22.6, 0, 32.4, 0, rl, 5.2);
      k.box(46.8, 0.7, 23.8, 0, 36.2, 0, st2, 5.3); k.box(47.4, 1.3, 24.4, 0, 36.9, 0, st, 5.3);
      k.box(44, 9.4, 21, 0, 38.2, 0, st, 5.3);
      k.box(44.6, 0.6, 21.6, 0, 41.5, 0, st2, 5.3);
      for (const sz of [-1, 1]) for (let i = 0; i < 9; i++) { const x = -19.2 + i * 4.8; k.add(new THREE.CylinderGeometry(1.05, 1.05, 0.4, k.seg(10)), st2, 5.4, k._mat(x, 39.8, sz * 10.6, 0, Math.PI / 2, 0)); }
      for (const sx of [-1, 1]) for (let i = 0; i < 4; i++) { const z = -7.5 + i * 5; k.add(new THREE.CylinderGeometry(1.05, 1.05, 0.4, k.seg(10)), st2, 5.4, k._mat(sx * 22.1, 39.8, z, 0, 0, Math.PI / 2)); }
      k.box(44.6, 0.8, 21.6, 0, 47.6, 0, st2, 5.3); k.box(45.6, 1.2, 22.6, 0, 48.6, 0, st, 5.3); k.box(44.2, 0.4, 21.2, 0, 49.8, 0, st2, 5.3);
      // могила Неизвестного солдата и вечный огонь
      k.box(2.2, 0.3, 3.2, 0, 0, 0, [0.42, 0.40, 0.38], 5.1);
      k.light(0, 0.8, -1.2, [1, 0.55, 0.2], 1.8);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { k.light(sx * 26, 2, sz * 14, WARM, 4); k.light(sx * 14.9, 31, sz * 12, WARM, 2.6); }
      k.light(0, 26, -12, WARM, 3); k.light(0, 26, 12, WARM, 3);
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
      const wh = [0.99, 0.98, 0.95], dk = [0.20, 0.20, 0.22];
      const ovoid = (r, h, x, y, z) => { k.lathe([[r, 0], [r * 1.02, h * 0.12], [r * 0.95, h * 0.32], [r * 0.78, h * 0.55], [r * 0.52, h * 0.76], [r * 0.24, h * 0.92], [r * 0.16, h]], x, y, z, wh, 5.4, 16); k.cyl(r * 0.2, r * 0.2, h * 0.12, x, y + h, z, wh, 5.4, 8); k.dome(r * 0.24, r * 0.4, x, y + h * 1.12, z, wh, 5.4, 8); };
      k.box(40, 30, 50, 0, 0, 12, wh, 5.2); k.box(30, 34, 60, 0, 0, 12, wh, 5.2);
      // портик с тремя арками
      k.extrude([[-13, 0], [13, 0], [13, 22], [-13, 22]], [-8, 0, 8].map((c) => [[c - 2.8, 0], [c + 2.8, 0], [c + 2.8, 9], [c + 1.6, 12], [c, 13], [c - 1.6, 12], [c - 2.8, 9]]), 9, wh, 5.3, k._mat(0, 0, -17));
      k.box(27, 1.2, 10, 0, 22, -17, wh, 5.3);
      // бронзовые конные статуи Жанны д'Арк и Людовика IX над портиком
      for (const sx of [-1, 1]) { const bz = [0.30, 0.34, 0.30]; k.box(3, 2.4, 3, sx * 10, 23.2, -19, wh, 5.3); k.box(1.2, 1.6, 3.2, sx * 10, 26.6, -19, bz, 7.3); for (const lz of [-1.1, 1.1]) k.box(0.3, 1.4, 0.3, sx * 10, 25.4, -19 + lz, bz, 7.3); k.beam([sx * 10, 27.6, -20.4], [sx * 10, 29.2, -21.2], 0.6, bz, 7.3); k.box(0.7, 1.8, 0.7, sx * 10, 28.2, -18.8, bz, 7.3); }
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

  /* блок по контуру OpenStreetMap с внутренними дворами: rings[0] — наружный контур, остальные — дворы; стены y0..y1, плоская крыша rc */
  function polyBlock(k, rings, y0, y1, wc, ws, rc, rs) {
    const inside = (x, z) => { let c = false; for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
    for (const r of rings) for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if (L < 0.01) continue;
      const nx = dz / L, nz = -dx / L, mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, sg = inside(mx + nx * 0.6, mz + nz * 0.6) ? -1 : 1;
      k.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], wc, ws, [mx - sg * nx * 2, (y0 + y1) / 2, mz - sg * nz * 2]);
    }
    if (rc) {
      const V = (r) => r.map((q) => new THREE.Vector2(q[0], q[1])), c = V(rings[0]), hs = rings.slice(1).map(V);
      const tri = THREE.ShapeUtils.triangulateShape(c, hs), all = c.concat(...hs);
      for (const t of tri) k.tri([all[t[0]].x, y1, all[t[0]].y], [all[t[1]].x, y1, all[t[1]].y], [all[t[2]].x, y1, all[t[2]].y], rc, rs || 0.5, [all[t[0]].x, y1 - 10, all[t[0]].y]);
    }
  }

  /* Дом инвалидов. Собор (Dôme des Invalides) — около 60 × 56 м, высота до креста 107 м; позолоченный купол Ж. Ардуэн-Мансара
     на барабане с 40 колоннами, фонарь и шпиль; главный фасад с двухъярусным портиком смотрит на юг, на площадь Вобан.
     К северу — корпуса Отеля инвалидов вокруг Почётного двора (102 × 64 м): светлый камень, шиферные мансарды.
     Источник: en.wikipedia.org/wiki/Les_Invalides, fr.wikipedia.org/wiki/Dôme_des_Invalides. Контуры корпусов — из OpenStreetMap
     (там у них были тёмно-синие крыши; корпуса перестроены здесь с серыми шиферными мансардами). */
  const INVAL_BLOCKS = [{"h":15.0,"r":[[[-44,-50],[-34,-49],[-39,17],[-137,10],[-136,-2],[-136,-2],[-132,-47],[-133,-47],[-132,-58],[-132,-58],[-128,-110],[-116,-114],[-90,-112],[-91,-103],[-117,-105],[-121,-55],[-92,-53],[-89,-103],[-78,-102],[-81,-52]],[[-82,-41],[-45,-38],[-48,5],[-85,2]],[[-121,-43],[-93,-41],[-96,2],[-125,-1]]]},{"h":15.0,"r":[[[58,-35],[57,-22],[88,-19],[90,-21],[91,-44],[59,-46],[60,-58],[89,-56],[92,-90],[93,-90],[101,-89],[99,-55],[109,-54],[110,-62],[121,-61],[121,-54],[133,-53],[135,-86],[110,-88],[110,-97],[145,-95],[135,30],[41,23],[46,-42],[59,-41]],[[57,-12],[87,-10],[89,-9],[86,17],[55,14]],[[99,-9],[98,-8],[96,18],[127,20],[129,-7]],[[101,-46],[132,-44],[131,-32],[128,-33],[128,-28],[131,-27],[130,-16],[100,-19],[99,-21]]]},{"h":30.0,"r":[[[10,-232],[9,-233],[7,-230],[5,-230],[3,-229],[-63,-234],[-63,-239],[-80,-240],[-82,-222],[-78,-222],[-81,-178],[-82,-178],[-82,-177],[-83,-164],[-82,-164],[-85,-120],[-89,-121],[-91,-103],[-74,-102],[-73,-106],[-35,-103],[-38,-65],[-42,-66],[-44,-50],[-26,-48],[-23,-95],[-12,-94],[-12,-102],[-6,-101],[-6,-100],[-5,-100],[-4,-101],[-2,-101],[-2,-106],[23,-105],[22,-99],[32,-98],[31,-91],[41,-90],[38,-43],[59,-41],[60,-58],[52,-59],[55,-97],[93,-94],[93,-90],[110,-88],[111,-106],[107,-106],[110,-150],[111,-150],[111,-151],[112,-164],[111,-164],[115,-207],[119,-207],[120,-225],[103,-226],[103,-222],[36,-227],[35,-227],[33,-228],[31,-231]],[[-69,-164],[-31,-161],[-34,-116],[-72,-119]],[[-65,-221],[-26,-219],[-30,-174],[-68,-177]],[[64,-212],[102,-209],[98,-164],[61,-167]],[[-14,-213],[-9,-212],[-8,-217],[10,-216],[12,-216],[11,-215],[26,-214],[26,-214],[27,-215],[46,-213],[46,-208],[51,-208],[48,-169],[47,-169],[45,-154],[47,-154],[44,-115],[39,-116],[38,-111],[19,-112],[19,-113],[3,-114],[3,-113],[-16,-115],[-16,-120],[-21,-120],[-18,-159],[-17,-159],[-16,-174],[-17,-174]],[[60,-154],[98,-151],[94,-107],[56,-110]]]}];
  const INVAL_OFF = [2, -3];
  MODELS.paris.push({
    id: 'invalides', lm: 'invalides', off: INVAL_OFF, rot: 0,
    clear: [{ x: 0, z: 0, r: 40 }].concat(INVAL_BLOCKS.map((b) => { const r = b.r[0]; let x = 0, z = 0; for (const q of r) { x += q[0] / r.length; z += q[1] / r.length; } return { x: x - INVAL_OFF[0], z: z - INVAL_OFF[1], r: 5 }; })),
    col: [{ w: 60, d: 58, top: 28, z: -4 }, { r: 16, top: 84 }, { r: 4, top: 107 }],
    build(k) {
      const st = [0.88, 0.84, 0.74], st2 = [0.80, 0.76, 0.66], sl = [0.50, 0.51, 0.52], dk = [0.20, 0.20, 0.23], gd = GOLD, ld = [0.34, 0.37, 0.42];
      // корпуса Отеля инвалидов и флигели
      for (const b of INVAL_BLOCKS) {
        const rings = b.r.map((r) => r.map((q) => [q[0] - INVAL_OFF[0], q[1] - INVAL_OFF[1]]));
        const yw = b.h - (b.h > 20 ? 9 : 5);
        polyBlock(k, rings, 0, yw, st, 4.3, null);
        polyBlock(k, rings, yw, yw + 0.9, st2, 5.2, null);
        polyBlock(k, rings, yw + 0.9, b.h - 1.2, sl, 0.5, [0.56, 0.56, 0.57], 0.5);
      }
      // собор: крестообразный объём, южный портик
      const cz = -4;
      k.box(58, 17, 56, 1, 0, cz, st, 5.2); k.box(59, 1.2, 57, 1, 17, cz, st2, 5.3);
      k.box(40, 9, 40, 1, 18.2, cz, st, 5.2); k.box(41, 1, 41, 1, 27.2, cz, st2, 5.3);
      for (const f of [0, 90, 180, 270]) { const m = k._mat(1, 0, cz, f); for (let i = 0; i < 5; i++) { const v = new THREE.Vector3(-18 + i * 9, 0, -28.2).applyMatrix4(m); k.add(new THREE.BoxGeometry(2.4, 5, 0.3), dk, 0.5, k._mat(v.x, 4.5 + 2.5, v.z, f)); if (f !== 180) k.add(new THREE.BoxGeometry(2, 3.4, 0.3), dk, 0.5, k._mat(v.x, 12 + 1.7, v.z, f)); } }
      // портик: внизу 12 дорических колонн, вверху 8 коринфских и фронтон
      const pz = cz + 28;
      k.box(30, 1.2, 6, 1, 0, pz + 2, st2, 5.3);
      for (let i = 0; i < 6; i++) { const x = 1 - 12.5 + i * 5; for (const dz of [1.5, 4]) k.cyl(0.75, 0.7, 10.5, x, 1.2, pz + dz, st, 5.4, 10); }
      k.box(30, 1.6, 6, 1, 11.7, pz + 2.5, st2, 5.3);
      for (let i = 0; i < 8; i++) { const x = 1 - 10.5 + i * 3; k.cyl(0.6, 0.55, 9, x, 13.3, pz + 3.5, st, 5.4, 10); }
      k.box(26, 1.6, 4, 1, 22.3, pz + 3, st2, 5.3);
      k.extrude([[-13, 0], [13, 0], [0, 5.5]], null, 4, st, 5.4, k._mat(1, 23.9, pz + 3));
      k.box(4, 7, 0.3, 1, 1.2, pz + 0.2, dk, 0.5);
      // барабан, аттик, купол с рёбрами, фонарь и шпиль
      k.cyl(16, 16, 4, 1, 28.2, cz, st2, 5.3, 28);
      k.cyl(14.4, 14.4, 19, 1, 32.2, cz, st, 5.3, 28);
      const nC = k.q ? 20 : 10;
      for (let i = 0; i < nC; i++) {
        const a = (i + 0.5) / nC * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
        for (const o of [-1.1, 1.1]) k.cyl(0.55, 0.5, 15.5, 1 + c * 15.6 - sn * o, 32.2, cz + sn * 15.6 + c * o, st, 5.4, 6);
        const b = i / nC * Math.PI * 2; k.box(2, 6.5, 0.4, 1 + Math.cos(b) * 14.5, 37, cz + Math.sin(b) * 14.5, dk, 0.5, 90 + b / D2R);
        if (k.q) k.box(1.4, 15.5, 2.4, 1 + Math.cos(b) * 15.2, 32.2, cz + Math.sin(b) * 15.2, st, 5.3, 90 + b / D2R);
      }
      k.cyl(17, 17, 1.8, 1, 47.7, cz, st2, 5.3, 28);
      k.cyl(14.2, 13.8, 5, 1, 49.5, cz, st, 5.3, 28);
      for (let i = 0; i < 16; i++) { const b = i / 16 * Math.PI * 2; k.box(1.6, 2.2, 0.4, 1 + Math.cos(b) * 14, 50.8, cz + Math.sin(b) * 14, dk, 0.5, 90 + b / D2R); }
      const prof = [[13.8, 0], [13.7, 3], [13.0, 8], [11.4, 13.5], [8.8, 18.4], [5.4, 22], [3.4, 23.2]];
      k.lathe(prof, 1, 54.5, cz, gd, 7.2, 28);
      const nR = k.q ? 12 : 8;
      for (let i = 0; i < nR; i++) {
        const a = i / nR * Math.PI * 2;
        k.path(prof.map((q) => [1 + Math.cos(a) * (q[0] + 0.25), 54.5 + q[1], cz + Math.sin(a) * (q[0] + 0.25)]), 0.7, [0.98, 0.84, 0.40], 7.2);
        const b = a + Math.PI / nR; k.path(prof.slice(0, 4).map((q) => [1 + Math.cos(b) * (q[0] + 0.12), 54.5 + q[1], cz + Math.sin(b) * (q[0] + 0.12)]), 1.6, ld, 7.3, 0.2);
        if (k.q) k.sphere(0.9, 1 + Math.cos(b) * 12.6, 54.5 + 10, cz + Math.sin(b) * 12.6, gd, 7.2, 1, 1.3, 1, 6);
      }
      k.cyl(3.6, 3.4, 8, 1, 77, cz, st, 5.4, 12);
      for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; k.cyl(0.3, 0.3, 7, 1 + Math.cos(a) * 3.9, 77.5, cz + Math.sin(a) * 3.9, gd, 7.2, 5); }
      k.dome(3.9, 3.4, 1, 85, cz, gd, 7.2, 12);
      k.prism(8, 1.5, 0.15, 17.5, 1, 88, cz, gd, 7.2);
      k.sphere(0.7, 1, 104.5, cz, gd, 7.2); k.box(0.25, 2.5, 0.25, 1, 105, cz, gd, 7.2); k.box(1.4, 0.25, 0.25, 1, 106.2, cz, gd, 7.2);
      for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; k.light(1 + Math.cos(a) * 17.5, 49, cz + Math.sin(a) * 17.5, WARM, 3); }
      for (let i = 0; i < 6; i++) k.light(1 - 12.5 + i * 5, 2, pz + 6, WARM, 3);
      k.light(1, 108, cz, RED, 3);
    },
  });

  /* Пирамида Лувра (И. М. Пей, 1989): квадрат 35,42 м, высота 21,64 м, 603 ромбических и 70 треугольных стёкол на стальной
     сетке; рядом три малые пирамиды высотой ~5 м. Положение и поворот — по контуру из OpenStreetMap (стороны 21° / 111°).
     Источник: en.wikipedia.org/wiki/Louvre_Pyramid. */
  MODELS.paris.push({
    id: 'louvrepyr', lat: 48.861012, lon: 2.335852, rot: 21,
    clear: [{ x: 0, z: 0, r: 6 }, { x: -15.6, z: 42.5, r: 3 }, { x: 43.1, z: 16.2, r: 3 }, { x: 16.6, z: -42.2, r: 3 }],
    col: [{ w: 30, d: 30, top: 12 }, { r: 6, top: 21 }],
    build(k) {
      const gl = [0.58, 0.66, 0.70], fr = [0.30, 0.31, 0.32], stone = [0.80, 0.76, 0.68];
      const pyr = (B, H, x, z, grid) => {
        k.box(B + 2, 0.4, B + 2, x, 0, z, stone, 5.2);
        k.loft([{ y: 0.4, pts: rect(B, B, 0, x, z) }, { y: 0.4 + H, pts: rect(0.05, 0.05, 0, x, z) }], gl, 7.6);
        const C = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map((c) => [x + c[0] * B / 2, 0.4, z + c[1] * B / 2]), T = [x, 0.4 + H, z];
        for (const c of C) k.beam(c, T, 0.35, fr, 7.3);                                 // рёбра
        if (!grid) return;
        // ромбическая сетка: на каждой грани два семейства линий, параллельных боковым рёбрам
        const n = k.q > 1 ? 12 : 6, lift = 0.06;
        for (let f = 0; f < 4; f++) {
          const A = C[f], Bq = C[(f + 1) % 4], nx = (A[0] + Bq[0]) / 2 - x, nz = (A[2] + Bq[2]) / 2 - z, nl = Math.hypot(nx, nz);
          const off = (p) => [p[0] + nx / nl * lift, p[1] + lift, p[2] + nz / nl * lift];
          const L = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
          for (let i = 1; i < n; i++) {
            const t = i / n;
            k.beam(off(L(A, Bq, t)), off(L(Bq, T, t)), 0.12, fr, 7.3);                 // параллельно ребру A–T
            k.beam(off(L(Bq, A, t)), off(L(A, T, t)), 0.12, fr, 7.3);                  // параллельно ребру B–T
          }
        }
      };
      pyr(35.42, 21.64, 0, 0, k.q > 0);
      for (const p of [[0, 45.3], [46, -0.3], [0.4, -45.3]]) pyr(7.6, 5, p[0], p[1], false);
      // треугольные бассейны с фонтанами вокруг
      const wat = [0.20, 0.36, 0.48];
      for (const t of [[[-24, -20], [-24, 20], [-40, 0]], [[24, -20], [24, 20], [40, 0]], [[-20, 24], [20, 24], [0, 40]], [[-20, -24], [20, -24], [0, -40]]]) {
        k.extrude(t, null, 0.5, stone, 5.2, k._mat(0, 0.25, 0, 0, -Math.PI / 2));
        k.extrude(t.map((p) => [p[0] * 0.92, p[1] * 0.92]), null, 0.12, wat, 7.6, k._mat(0, 0.5, 0, 0, -Math.PI / 2));
      }
      for (const c of [[-17.7, -17.7], [17.7, -17.7], [17.7, 17.7], [-17.7, 17.7]]) k.light(c[0], 1, c[1], WARM, 3);
      k.light(0, 8, 0, WARM, 6);
    },
  });

  /* ====================== ЛОНДОН ====================== */
  /* Биг-Бен (башня Елизаветы). Высота 96,3 м, ствол 12 × 12 м из песчаника в стиле неоготики, циферблаты диаметром 7 м
     на высоте ~55 м в позолоченных рамах, над ними звонница со стрельчатыми проёмами, крутой чугунный шатёр с фонарём Айртона и шпилем.
     Источник: en.wikipedia.org/wiki/Big_Ben, www.parliament.uk (Elizabeth Tower). */
  MODELS.london.push({
    id: 'bigben', lm: 'bigben', off: [2, -0.5], rot: 6, clear: 11,
    col: [{ w: 15, d: 15, top: 72 }, { r: 5, top: 96 }],
    build(k) {
      const st = [0.86, 0.76, 0.54], st2 = [0.76, 0.66, 0.46], sl = [0.24, 0.27, 0.30], gd = [0.92, 0.76, 0.32], dk = [0.10, 0.10, 0.12], dial = [1.0, 0.97, 0.86];
      const F = [[0, -1, 0], [1, 0, 90], [0, 1, 180], [-1, 0, 270]];      // грани: нормаль x, z и поворот
      const onFace = (f, u, y, d, w, h, col, style, dd) => { const m = k._mat(f[0] * d + (f[0] ? 0 : u), y, f[1] * d + (f[0] ? u : 0), f[2]); k.add(new THREE.BoxGeometry(w, h, dd || 0.3), col, style, m.multiply(new THREE.Matrix4().makeTranslation(0, h / 2, 0))); };
      k.box(14, 3, 14, 0, 0, 0, st2, 5.2);
      k.box(12, 48, 12, 0, 3, 0, st, 5.2);
      // угловые контрфорсы и вертикальные тяги, ряды стрельчатых окон
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { k.box(1.9, 49, 1.9, sx * 6.1, 2, sz * 6.1, st, 5.3); k.prism(4, 1.2, 0.1, 3.4, sx * 6.1, 51, sz * 6.1, gd, 7.2); }
      for (const f of F) {
        for (const u of [-3.6, -1.2, 1.2, 3.6]) onFace(f, u, 4, 6.05, 0.35, 46, st2, 5.2, 0.3);
        if (k.q) for (let y = 7; y < 46; y += 6.5) for (const u of [-2.4, 0, 2.4]) onFace(f, u, y, 6.1, 0.55, 4.2, [0.42, 0.36, 0.26], 0.5, 0.2);
      }
      k.box(13.4, 1.4, 13.4, 0, 51, 0, st2, 5.3);
      // часовой ярус: циферблаты 7 м в золочёных квадратных рамах
      k.box(13, 9, 13, 0, 52.4, 0, st, 5.3);
      for (const f of F) {
        const m = k._mat(f[0] * 6.55, 56.6, f[1] * 6.55, f[2]);
        k.add(new THREE.BoxGeometry(8.6, 8.6, 0.3), gd, 7.2, m.clone());
        const r = new THREE.Matrix4().makeRotationX(Math.PI / 2);
        k.add(new THREE.CylinderGeometry(3.9, 3.9, 0.3, k.seg(24)), [0.18, 0.18, 0.2], 0.5, m.clone().multiply(r.clone().setPosition(0, 0, -0.2)));
        k.add(new THREE.CylinderGeometry(3.5, 3.5, 0.3, k.seg(24)), dial, 6.2, m.clone().multiply(r.clone().setPosition(0, 0, -0.35)));
        for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; k.add(new THREE.BoxGeometry(0.22, 0.7, 0.1), dk, 0.5, m.clone().multiply(new THREE.Matrix4().makeRotationZ(-a).setPosition(Math.sin(a) * 3.0, Math.cos(a) * 3.0, -0.5))); }
        k.add(new THREE.BoxGeometry(0.35, 2.6, 0.1), dk, 0.5, m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 1.2, -0.55)));
        k.add(new THREE.BoxGeometry(1.8, 0.35, 0.1), dk, 0.5, m.clone().multiply(new THREE.Matrix4().makeTranslation(0.85, 0, -0.6)));
      }
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { k.box(1.6, 9, 1.6, sx * 6.6, 52.4, sz * 6.6, st, 5.3); k.prism(4, 1.0, 0.08, 3.6, sx * 6.6, 61.4, sz * 6.6, gd, 7.2); }
      k.box(14, 1.2, 14, 0, 61.4, 0, st2, 5.3);
      // звонница: по три стрельчатых проёма на грань
      k.box(11.4, 9, 11.4, 0, 62.6, 0, st, 5.3);
      for (const f of F) for (const u of [-3.4, 0, 3.4]) { onFace(f, u, 63.6, 5.75, 2.2, 5.6, dk, 0.5, 0.3); k.light(f[0] * 5.9 + (f[0] ? 0 : u), 66, f[1] * 5.9 + (f[0] ? u * f[0] : 0), WARM, 1.6); }
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.prism(4, 0.8, 0.06, 4.4, sx * 5.6, 71.6, sz * 5.6, gd, 7.2);
      k.box(12.4, 1.0, 12.4, 0, 71.6, 0, st2, 5.3);
      // шатёр с люкарнами, фонарь Айртона, шпиль
      k.loft([{ y: 72.6, pts: rect(11.6, 11.6) }, { y: 80, pts: rect(7.2, 7.2) }], sl, 7.4);
      for (const f of F) { const m = k._mat(f[0] * 4.6, 74.5, f[1] * 4.6, f[2]); k.add(new THREE.BoxGeometry(2.2, 2.4, 1.2), sl, 7.4, m.clone()); k.extrude([[-1.3, 0], [1.3, 0], [0, 2]], null, 1.4, gd, 7.2, m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 1.2, 0))); }
      k.box(7.4, 4.6, 7.4, 0, 80, 0, gd, 7.3);
      for (const f of F) onFace(f, 0, 80.6, 3.75, 4.6, 3.2, dk, 0.5, 0.2);
      k.loft([{ y: 84.6, pts: rect(7.8, 7.8) }, { y: 94.6, pts: rect(0.5, 0.5) }], sl, 7.4);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.beam([sx * 3.9, 84.6, sz * 3.9], [sx * 0.25, 94.6, sz * 0.25], 0.25, gd, 7.2);
      k.box(0.25, 2, 0.25, 0, 94.4, 0, gd, 7.2); k.sphere(0.35, 0, 96.2, 0, gd, 7.2);
      k.light(0, 82.4, 0, WARM, 4.5);
      for (const f of F) k.light(f[0] * 7.6, 56.6, f[1] * 7.6, [1, 0.95, 0.75], 4);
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

  /* ---------- общие детали для новых городов ---------- */

  /* Османский минарет-«карандаш»: многогранный ствол, балконы-шерефе на консолях, свинцовый конус и золотой полумесяц.
     H — высота до острия, r — радиус ствола, nb — число балконов, col — камень, cap — цвет конуса */
  function minaret(k, x, z, H, r, nb, col, cap) {
    const capH = H * 0.17, top = H - capH - 0.6, n = k.q ? 16 : 8;
    k.prism(n, r * 1.45, r * 1.45, H * 0.1, x, 0, z, col, 5.2);
    k.prism(n, r * 1.45, r * 1.05, 1.6, x, H * 0.1, z, col, 5.2);
    k.prism(n, r * 1.05, r * 0.92, top - H * 0.1 - 1.6, x, H * 0.1 + 1.6, z, col, 5.3);
    for (let i = 0; i < nb; i++) {
      const y = top - 3 - (nb - 1 - i) * H * 0.115;
      k.cyl(r * 0.95, r * 1.75, 1.6, x, y - 1.6, z, col, 5.3, n);           // консоль-сталактит
      k.cyl(r * 1.8, r * 1.8, 0.5, x, y, z, col, 5.3, n);                    // пол балкона
      k.cyl(r * 1.8, r * 1.8, 1.0, x, y + 0.5, z, [0.94, 0.93, 0.9], 5.3, n, true); // перила
      k.light(x + r * 1.8, y + 1.2, z, WARM, 1.5); k.light(x - r * 1.8, y + 1.2, z, WARM, 1.5);
    }
    k.prism(n, r * 1.0, r * 1.0, 0.8, x, top, z, col, 5.3);
    k.cyl(r * 1.0, 0.12, capH, x, top + 0.6, z, cap, 7.4, n);
    k.sphere(0.35, x, H + 0.3, z, GOLD, 7.2); k.box(0.15, 1.4, 0.15, x, H + 0.2, z, GOLD, 7.2);
    k.torus(0.5, 0.1, x, H + 1.5, z, GOLD, 7.2, new THREE.Matrix4().makeRotationY(Math.PI / 2), 10);
  }

  /* Колесо обозрения на опоре-«А». Ось колеса — местная Z. P: R — радиус, hy — высота оси, n — кабинки, leg — разнос ног,
     tilt — разнос ног поперёк, cab — цвет кабинок, rim, speed — рад/с, w — полуширина обода */
  function ferris(k, c, P) {
    const R = P.R, HY = P.hy, wh = P.col || [0.92, 0.93, 0.95], w = P.w || 3, z0 = P.axle || w * 3;
    for (const sz of [-1, 1]) for (const sx of [-1, 1]) k.beam([sx * P.leg, 0, sz * (P.tilt || z0 * 2)], [0, HY, sz * z0], P.legW || R * 0.04, wh, 5.2);
    for (const sz of [-1, 1]) k.beam([-P.leg * 0.55, HY * 0.42, sz * ((P.tilt || z0 * 2) * 0.6 + z0 * 0.4)], [P.leg * 0.55, HY * 0.42, sz * ((P.tilt || z0 * 2) * 0.6 + z0 * 0.4)], (P.legW || R * 0.04) * 0.6, wh, 5.2);
    k.add(new THREE.CylinderGeometry(R * 0.035 + 0.5, R * 0.035 + 0.5, z0 * 2.2, 12), wh, 5.2, k._mat(0, HY, 0, 0, Math.PI / 2));
    const p = c.part(), N = P.n, rim = P.rim || wh;
    for (const z of [-w, w]) p.add(new THREE.TorusGeometry(R, R * 0.006 + 0.25, 5, k.seg(64)), rim, 6.2, p._mat(0, 0, z));
    if (P.outer) p.add(new THREE.TorusGeometry(R + P.outer, R * 0.005 + 0.2, 5, k.seg(64)), rim, 6.2, p._mat(0, 0, 0));
    const ns = k.q === 2 ? N * 2 : N;
    for (let i = 0; i < ns; i++) {
      const a = i / ns * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      for (const sz of [-1, 1]) p.beam([ca * R * 0.035, sa * R * 0.035, sz * z0], [ca * R, sa * R, sz * w], R * 0.0025 + 0.12, wh, 5.2);
      const a2 = (i + 0.5) / ns * Math.PI * 2;
      p.beam([ca * R, sa * R, -w], [Math.cos(a2) * R, Math.sin(a2) * R, w], R * 0.003 + 0.15, wh, 5.2);
      if (P.outer) p.beam([ca * R, sa * R, 0], [ca * (R + P.outer), sa * (R + P.outer), 0], R * 0.003 + 0.15, wh, 5.2);
    }
    for (let i = 0; i < N; i++) {
      const a = i / N * Math.PI * 2, rr = R + (P.cabOff || R * 0.06);
      const cc = Array.isArray(P.cab[0]) ? P.cab[i % P.cab.length] : P.cab;
      p.sphere(P.cabR || R * 0.035, Math.cos(a) * rr, Math.sin(a) * rr, 0, cc, 6.3, 1.0, 0.75, 1.5, 8);
    }
    const mesh = p.mesh(c.material); if (!mesh) return null;
    const g = new THREE.Group();
    g.position.copy(new THREE.Vector3(0, HY, 0).applyMatrix4(k.M));
    g.quaternion.setFromRotationMatrix(new THREE.Matrix4().extractRotation(k.M));
    g.add(mesh); c.scene.add(g);
    for (let i = 0; i < (P.lights || 0); i++) { const a = i / P.lights * Math.PI * 2; k.light(Math.cos(a) * (R + 1), HY + Math.sin(a) * (R + 1), 0, P.lcol ? P.lcol[i % P.lcol.length] : WHITE, 1.8); }
    const sp = P.speed || 0.03;
    return { update(dt) { mesh.rotation.z += dt * sp; } };
  }

  /* Арочная ячейка: панель шириной w и высотой h с арочным проёмом ow × oh (полукруг сверху), толщина d.
     m — матрица (местная X — вдоль стены). */
  function archPanel(k, w, h, d, ow, oh, col, style, m) {
    const r = ow / 2, sp = oh - r, o = [[-w / 2, 0], [-r, 0], [-r, sp]];
    const na = k.q ? 6 : 3;
    for (let i = 1; i < na; i++) { const t = Math.PI - i / na * Math.PI; o.push([Math.cos(t) * r, sp + Math.sin(t) * r]); }
    o.push([r, sp], [r, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]);
    k.extrude(o, null, d, col, style, m);
  }

  /* точка на эллипсе и угол касательной (градусы для ry в Kit._mat) */
  const ellPt = (A, B, t) => [A * Math.cos(t), B * Math.sin(t), Math.atan2(B * Math.cos(t), -A * Math.sin(t)) / D2R];

  const MARBLE = [0.95, 0.94, 0.90], LEAD = [0.50, 0.54, 0.58], TRAV = [0.86, 0.79, 0.65];

  /* Японская кровля: широкий свес-плита и скат к узкому верху (вальма), по желанию — щипцовый верх (иримоя). */
  function jroof(k, x, z, y, W, D, w, d, h, col, ridge) {
    k.box(W, 0.45, D, x, y, z, col, 0.5);
    k.loft([{ y: y + 0.45, pts: rect(W, D, 0, x, z) }, { y: y + 0.45 + h * 0.35, pts: rect(W * 0.86 + w * 0.14, D * 0.86 + d * 0.14, 0, x, z) }, { y: y + 0.45 + h, pts: rect(w, d, 0, x, z) }], col, 7.4);
    if (ridge) { gable(k, d, ridge, w, x, y + 0.45 + h, z, col, 7.4, 90); k.box(w + 1, 0.9, 0.9, x, y + 0.45 + h + ridge - 0.3, z, [0.20, 0.21, 0.23], 7.4); }
  }
  const VERM = [0.80, 0.20, 0.12], JTILE = [0.30, 0.32, 0.35];

  /* Пятиярусная пагода Сэнсо-дзи: высота 53,32 м вместе со шпилем сорин (9 колец), основание ~19 × 18 м (по OpenStreetMap),
     ярусы киноварного цвета, кровли из тёмно-серой черепицы. Источник: senso-ji.jp, en.wikipedia.org/wiki/Sensō-ji. */
  MODELS.tokyo.push({
    id: 'pagoda', lm: 'asakusa', off: [-60.2, 77], rot: 5, clear: [{ x: 0, z: 0, r: 5 }],
    col: [{ w: 16, d: 16, top: 40 }, { r: 1.5, top: 53 }],
    build(k) {
      const st = [0.62, 0.60, 0.56], dk = [0.25, 0.10, 0.08], gd = [0.62, 0.50, 0.26];
      k.box(18.5, 1.5, 17.5, 0, 0, 0, st, 5.2);
      let y = 1.5;
      const W = [9.6, 8.8, 8.0, 7.2, 6.4], R = [17, 16, 15, 14, 13.4];
      for (let i = 0; i < 5; i++) {
        const h = i ? 4.2 : 5.6;
        k.box(W[i], h, W[i], 0, y, 0, VERM, 5.3);
        for (const f of [[0, -1, 0], [1, 0, 90], [0, 1, 180], [-1, 0, 270]]) {
          k.box(W[i] * 0.34, h * 0.62, 0.2, f[0] * (W[i] / 2 + 0.05), y + h * 0.18, f[1] * (W[i] / 2 + 0.05), [0.92, 0.88, 0.80], 5.3, f[2]);   // белые створки
          if (k.q) k.box(W[i] + 1.2, 0.35, 0.8, f[0] * (W[i] / 2 + 0.4), y + h - 0.6, f[1] * (W[i] / 2 + 0.4), VERM, 5.3, f[2]);              // перила балкона
        }
        k.box(W[i] + 2.4, 0.9, W[i] + 2.4, 0, y + h, 0, dk, 5.3);                       // кронштейны токё
        jroof(k, 0, 0, y + h + 0.9, R[i], R[i], W[i] * 0.75, W[i] * 0.75, i < 4 ? 2.2 : 3.4, JTILE);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.beam([sx * R[i] / 2, y + h + 1.3, sz * R[i] / 2], [sx * (R[i] / 2 + 0.8), y + h + 2.1, sz * (R[i] / 2 + 0.8)], 0.35, JTILE, 7.4);   // загнутые углы
        y += h + (i < 4 ? 3.2 : 4.4);
      }
      // шпиль сорин: основание, 9 колец, пламя суйэн и жемчужина
      k.box(2.4, 1.4, 2.4, 0, y - 0.5, 0, gd, 7.2);
      k.cyl(0.32, 0.25, 53.32 - y - 1, 0, y, 0, gd, 7.2, 6);
      for (let i = 0; i < 9; i++) k.cyl(1.25 - i * 0.05, 1.25 - i * 0.05, 0.35, 0, y + 2 + i * 0.95, 0, gd, 7.2, k.seg(12));
      k.sphere(0.9, 0, y + 12.2, 0, gd, 7.2, 1, 1.4, 1, 8);
      k.sphere(0.45, 0, 53.0, 0, gd, 7.2, 1, 1.3, 1, 8);
      for (let i = 0; i < 4; i++) k.light(Math.cos(i * 1.57) * 12, 2, Math.sin(i * 1.57) * 12, WARM, 4);
    },
  });

  /* Главный зал Хондо храма Сэнсо-дзи (восстановлен в 1958 г.): высота 29,4 м, контур по OpenStreetMap ~49 × 47 м с галереей,
     огромная кровля иримоя тёмной черепицей на киноварном срубе; фасад смотрит на юг, к воротам. Источник: senso-ji.jp. */
  MODELS.tokyo.push({
    id: 'hondo', lm: 'asakusa', off: [4.5, 7], rot: 6, clear: [{ x: 0, z: 0, r: 6 }],
    col: [{ w: 44, d: 42, top: 29 }],
    build(k) {
      const st = [0.62, 0.60, 0.56], dk = [0.25, 0.10, 0.08], wh = [0.92, 0.88, 0.80];
      k.box(46, 2.2, 44, 0, 0, 0, st, 5.2);
      for (let i = 0; i < 5; i++) k.box(14, 0.44, 2, 0, i * 0.44, 22 + 1 + i * 0.6, st, 5.2);   // лестница к фасаду (юг)
      k.box(34, 9, 30, 0, 2.2, -1, wh, 5.3);
      // колонны галереи по периметру
      for (let i = 0; i <= 10; i++) for (const s of [-1, 1]) { k.cyl(0.55, 0.55, 8.6, -19 + i * 3.8, 2.2, s * 17.5, VERM, 5.3, 6); }
      for (let i = 1; i < 9; i++) for (const s of [-1, 1]) k.cyl(0.55, 0.55, 8.6, s * 19, 2.2, -17.5 + i * 3.9, VERM, 5.3, 6);
      for (let i = 0; i < 8; i++) k.box(3.6, 6.5, 0.3, -14 + i * 4, 3.5, 13.9, [0.30, 0.08, 0.06], 0.5);     // тёмные проёмы фасада
      k.box(40, 1.2, 37, 0, 10.8, -0.5, dk, 5.3);
      jroof(k, 0, -0.5, 12, 50, 46, 30, 18, 8.6, JTILE, 8.4);
      // большой красный фонарь у входа
      k.cyl(1.7, 1.7, 3.6, 0, 3.4, 15.4, [0.82, 0.12, 0.10], 6.2, k.seg(14));
      for (const y of [3.2, 7.0]) k.cyl(1.75, 1.75, 0.3, 0, y, 15.4, [0.10, 0.08, 0.08], 0.5, k.seg(14));
      for (let i = 0; i < 6; i++) k.light(-15 + i * 6, 6, 16, WARM, 3.5);
    },
  });

  /* Ворота Каминаримон («Громовые ворота»): высота 11,7 м, ширина 11,4 м, в проходе висит красный фонарь высотой 3,9 м
     и диаметром 3,3 м с чёрными надписями; по бокам ниши с Фудзином и Райдзином. Контур по OpenStreetMap. Источник: senso-ji.jp. */
  MODELS.tokyo.push({
    id: 'kaminarimon', lat: 35.711028, lon: 139.796369, rot: 5, clear: [{ x: 0, z: 0, r: 5 }],
    col: [{ w: 14, d: 9, top: 12 }],
    build(k) {
      const st = [0.62, 0.60, 0.56];
      k.box(15, 0.5, 9, 0, 0, 0, st, 5.2);
      for (const sx of [-1, 1]) {
        k.box(3.8, 6.5, 6, sx * 5.4, 0.5, 0, VERM, 5.3);                                    // боковые ниши
        k.box(2.6, 4.6, 0.3, sx * 5.4, 1.2, -3.05, [0.25, 0.20, 0.30], 0.5); k.box(2.6, 4.6, 0.3, sx * 5.4, 1.2, 3.05, [0.25, 0.20, 0.30], 0.5);
        for (const sz of [-1, 1]) k.cyl(0.4, 0.4, 6.4, sx * 3.2, 0.5, sz * 2.4, VERM, 5.3, 6);
      }
      k.box(14.4, 1.2, 8, 0, 7, 0, VERM, 5.3);
      k.box(15.6, 0.8, 9.2, 0, 8.2, 0, [0.25, 0.10, 0.08], 5.3);
      jroof(k, 0, 0, 9, 17, 11, 10, 3.2, 1.6, JTILE, 1.4);
      // фонарь
      k.cyl(1.65, 1.65, 3.4, 0, 2.6, 0, [0.82, 0.12, 0.10], 6.2, k.seg(16));
      for (const y of [2.45, 5.95]) k.cyl(1.4, 1.4, 0.3, 0, y, 0, [0.12, 0.10, 0.10], 7.2, k.seg(16));
      for (const sz of [-1, 1]) k.box(1.2, 1.9, 0.12, 0, 3.4, sz * 1.62, [0.10, 0.08, 0.08], 0.5);
      k.light(0, 4.2, -2, WARM, 3); k.light(0, 4.2, 2, WARM, 3);
    },
  });

  /* ====================== ДУБАЙ ====================== */
  /* Бурдж-Халифа. 828 м до острия шпиля, верхний жилой этаж ~585 м, план — «Y» из трёх крыльев вокруг шестигранного ядра,
     27 уступов идут по спирали (по 9 на крыло). Источник: en.wikipedia.org/wiki/Burj_Khalifa, burjkhalifa.ae.
     Контур и направления крыльев (66°, 186°, 306°) — по частям здания OpenStreetMap; колонна OSM высотой 760 м убирается. */
  MODELS.dubai.push({
    id: 'khalifa', lm: 'khalifa', off: [-22.6, -2.1], rot: 0, clear: [{ x: 0, z: 0, r: 62, minTop: 60 }],
    col: [{ r: 50, top: 105 }, { r: 44, top: 200 }, { r: 36, top: 300 }, { r: 26, top: 420 }, { r: 17, top: 590 }, { r: 9, top: 700 }, { r: 3, top: 828 }],
    build(k) {
      const gl = [0.70, 0.77, 0.85], st = [0.82, 0.85, 0.88], Rc = 12.5, L0 = 53;
      const wings = [66, 186, 306];
      const ys = []; for (let j = 0; j < 27; j++) ys.push(105 + j * 18.5);
      for (let w = 0; w < 3; w++) {
        const b = wings[w] * D2R, dx = Math.sin(b), dz = -Math.cos(b);
        let y0 = 0;
        for (let t = 0; t < 9; t++) {
          const y1 = ys[t * 3 + w], L = Rc + (L0 - Rc) * Math.pow(1 - t / 9, 1.1), W = 24 - t * 0.9;
          const len = L - W / 2;
          k.box(W, y1 - y0, len, dx * len / 2, y0, dz * len / 2, gl, 8.1 + w * 0.2 + t * 0.01, wings[w]);
          k.cyl(W / 2, W / 2, y1 - y0, dx * len, y0, dz * len, gl, 8.2, 12);
          // ребро-«плавник» из нержавеющей стали по оси крыла
          k.box(1.2, y1 - y0, 1.2, dx * (L + 0.2), y0, dz * (L + 0.2), st, 7.3, wings[w]);
          // технические этажи — тёмные пояса с жалюзи (через каждые ~30 этажей)
          for (const yb of [118, 230, 345, 455, 540]) if (yb >= y0 && yb < y1 - 3) { k.box(W + 0.5, 3.4, len + 0.4, dx * len / 2, yb, dz * len / 2, [0.33, 0.37, 0.42], 7.3, wings[w]); k.cyl(W / 2 + 0.25, W / 2 + 0.25, 3.4, dx * len, yb, dz * len, [0.33, 0.37, 0.42], 7.3, 12); }
          if (t % 2 === 0) k.light(dx * L, y1 + 1, dz * L, RED, 3);
          y0 = y1;
        }
      }
      k.prism(6, Rc + 1, Rc, 612, 0, 0, 0, gl, 8.4, 30);
      // верхние цилиндры и шпиль
      const S = [[612, 630, 10.5], [630, 660, 8.2], [660, 700, 6.3], [700, 740, 4.6], [740, 780, 3.1], [780, 810, 1.8], [810, 828, 0.7]];
      S.forEach((s, i) => { k.cyl(s[2], s[2] * 0.93, s[1] - s[0], 0, s[0], 0, i < 2 ? gl : st, i < 2 ? 8.5 : 7.4, i < 3 ? 16 : 8); if (i < 6) k.cyl(s[2] + 0.6, s[2] + 0.6, 1.2, 0, s[1] - 0.6, 0, st, 7.4, i < 3 ? 16 : 8); });
      for (const y of [829, 780, 700, 612]) for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2, r = y > 800 ? 0.8 : y > 750 ? 3.4 : y > 650 ? 6.5 : 13; k.light(Math.cos(a) * r, y, Math.sin(a) * r, RED, y > 800 ? 6 : 3.5); }
      k.light(0, 830, 0, WHITE, 7, 2.3);
    },
  });

  /* Бурдж-эль-Араб. Высота 321 м, верхний этаж 197,5 м, вертолётная площадка на 210 м, ресторан «Аль Мунтаха» выступает
     на 27 м по обе стороны от мачты; два крыла сходятся буквой V к мачте, между ними — белый тканевый фасад-«парус»;
     остров в 280 м от берега. Источник: en.wikipedia.org/wiki/Burj_Al_Arab. План — по контуру OpenStreetMap:
     мачта на северо-западе (к морю), парус смотрит на юго-восток (к берегу). */
  MODELS.dubai.push({
    id: 'arab', lm: 'arab', off: [-11, -5], rot: 127.5, clear: 70,
    col: [{ r: 48, top: 120 }, { r: 30, top: 200, z: 20 }, { r: 5, top: 321, z: 46 }],
    build(k) {
      const fab = [0.97, 0.97, 0.96], gl = [0.56, 0.69, 0.80], wh = [0.95, 0.95, 0.96], H = 197, zm = 46, ha = 23 * D2R;
      // остров
      k.add(new THREE.CylinderGeometry(1, 1, 3, k.seg(28)), [0.86, 0.79, 0.63], 0.5, k._mat(0, 1.5, 8).scale(new THREE.Vector3(66, 1, 80)));
      const n = k.q ? 16 : 9, secs = [];
      const len = (s) => 104 * Math.sqrt(Math.max(0, 1 - Math.pow(s, 2.4))) + 6;
      for (let i = 0; i <= n; i++) {
        const s = i / n, y = s * H, L = len(s * 0.985);
        const tr = [Math.sin(ha) * L, zm - Math.cos(ha) * L], tl = [-tr[0], tr[1]];
        const pts = [[0, zm], tr];
        for (let j = 1; j < 6; j++) { const u = j / 6, x = lerp(tr[0], tl[0], u), bul = Math.sin(u * Math.PI) * L * 0.2; pts.push([x, tr[1] - bul]); }
        pts.push(tl);
        secs.push({ y, pts });
      }
      const typ = (j) => (j === 0 || j === 7 ? 1 : 0);   // 0 — парус, 1 — стеклянные бока крыльев
      for (let i = 0; i < n; i++) {
        const a = secs[i], b = secs[i + 1], aw = [0, (a.y + b.y) / 2, zm - len(i / n) * 0.5];
        for (let j = 0; j < 8; j++) {
          const j2 = (j + 1) % 8, t = typ(j);
          k.quad([a.pts[j][0], a.y, a.pts[j][1]], [a.pts[j2][0], a.y, a.pts[j2][1]], [b.pts[j2][0], b.y, b.pts[j2][1]], [b.pts[j][0], b.y, b.pts[j][1]], t ? gl : fab, t ? 8.2 + j * 0.05 : 5.6, aw);
        }
      }
      const top = secs[n];
      for (let j = 1; j < 7; j++) k.tri([0, H, zm], [top.pts[j][0], H, top.pts[j][1]], [top.pts[j + 1][0], H, top.pts[j + 1][1]], wh, 0.5, [0, H - 5, zm - 5]);
      // белый экзоскелет: рёбра по краям крыльев и большие «иксы» на боках
      for (const sd of [1, 7]) {
        const edge = secs.map((s) => [s.pts[sd][0] * 1.015, s.y, (s.pts[sd][1] - zm) * 1.015 + zm]);
        k.path(edge, 2.2, wh, 7.3);
        const mast = secs.map((s) => [0, s.y, zm]);
        const st = k.q ? 2 : 3;
        for (let i = 0; i + st <= n; i += st) {
          const p0 = edge[i], p1 = edge[i + st], m0 = [lerp(mast[i][0], p0[0], 0.12), mast[i][1], lerp(zm, p0[2], 0.12)], m1 = [lerp(0, p1[0], 0.12), mast[i + st][1], lerp(zm, p1[2], 0.12)];
          k.beam(p0, m1, 1.4, wh, 7.3); k.beam(m0, p1, 1.4, wh, 7.3);
        }
      }
      // мачта со шпилем
      k.cyl(4.5, 4, H + 4, 0, 0, zm + 1, wh, 7.3, 10);
      k.cyl(3.4, 0.5, 321 - H - 4, 0, H + 4, zm + 1, wh, 7.3, 8);
      for (const y of [230, 260, 290]) k.cyl(2.6 - (y - 230) / 40, 2.6 - (y - 230) / 40, 1, 0, y, zm + 1, wh, 7.3, 8);
      // ресторан «Аль Мунтаха» — капсула поперёк мачты
      k.sphere(1, 0, H + 1, zm + 3, wh, 7.3, 27, 4.2, 6.5, 14);
      k.box(50, 1.2, 9, 0, H - 2.8, zm + 3, gl, 8.6);
      // вертолётная площадка
      const hx = -24, hz = zm - 4;
      k.cyl(12, 12, 1.2, hx, 209, hz, [0.92, 0.94, 0.93], 5.1, 24);
      k.cyl(11, 11, 0.15, hx, 210.2, hz, [0.25, 0.62, 0.38], 0.5, 24);
      k.box(1.2, 0.2, 7, hx - 2.2, 210.3, hz, wh, 6.1); k.box(1.2, 0.2, 7, hx + 2.2, 210.3, hz, wh, 6.1); k.box(4.4, 0.2, 1.2, hx, 210.3, hz, wh, 6.1);
      k.beam([hx + 6, 209, hz], [-3, 196, zm], 1.4, wh, 7.3); k.beam([hx + 4, 209, hz + 6], [-2, 192, zm + 2], 1.2, wh, 7.3);
      for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; k.light(hx + Math.cos(a) * 12, 210.6, hz + Math.sin(a) * 12, [0.4, 1, 0.5], 1.6); }
      k.light(0, 322, zm + 1, RED, 5); k.light(0, 322, zm + 1, WHITE, 5, 2.5);
      for (let i = 0; i <= n; i += 2) { const s = secs[i]; k.light(s.pts[1][0], s.y, s.pts[1][1] - 1, [0.55, 0.65, 1.0], 2.2); k.light(s.pts[7][0], s.y, s.pts[7][1] - 1, [0.55, 0.65, 1.0], 2.2); }
    },
  });

  /* «Дубайская рамка». Высота 150,24 м, ширина 95,53 м; две башни соединены стеклянным мостом-смотровой площадкой;
     золотой фасад с узором. Одна сторона «рамки» смотрит на новый Дубай, другая — на старый (Дейра).
     Источник: en.wikipedia.org/wiki/Dubai_Frame. Положение и поворот — по контуру OpenStreetMap (ось 111,6°). */
  MODELS.dubai.push({
    id: 'frame', lm: 'frame', off: [2.4, 2.1], rot: 21.6, clear: 52,
    col: [{ w: 18, d: 15, top: 150, x: -38.5 }, { w: 18, d: 15, top: 150, x: 38.5 }, { w: 95, d: 15, top: 151, min: 137 }],
    build(k) {
      const gd = [0.95, 0.75, 0.30], dk = [0.52, 0.40, 0.18], gl = [0.52, 0.64, 0.74];
      k.box(104, 3, 26, 0, 0, 0, [0.80, 0.77, 0.70], 5.1);
      k.box(77, 5, 12, 0, 3, 0, gl, 8.1);
      for (const sx of [-1, 1]) {
        const x = sx * 38.5;
        k.box(18, 147, 14, x, 3, 0, gd, 7.2);
        k.box(0.5, 136, 8, x - sx * 9, 6, 0, gl, 8.2);        // внутренняя стеклянная грань с лифтом
        for (const sz of [-1, 1]) {
          k.box(3.2, 138, 0.4, x, 6, sz * 7.05, gl, 8.3);      // вертикальная стеклянная полоса
          for (let y = 14; y < 140; y += (k.q ? 8 : 16)) for (const ox of [-5.5, 5.5]) k.box(2.2, 2.2, 0.3, x + ox, y, sz * 7.1, dk, 7.2);
        }
      }
      // мост наверху: золотые пояса и стеклянная галерея
      k.box(95, 3, 14, 0, 137, 0, gd, 7.3); k.box(95, 2.5, 14, 0, 148, 0, gd, 7.3);
      k.box(59, 8, 13.6, 0, 140, 0, gl, 8.4);
      for (let i = 0; i < 12; i++) k.light(-27 + i * 54 / 11, 144, 7.2, WARM, 1.8);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.light(sx * 47, 151, sz * 7, RED, 3);
    },
  });

  /* Колесо «Айн Дубай» на острове Блюуотерс. Высота 250 м, 48 кабин, стальные опоры; колесо вращается.
     Источник: en.wikipedia.org/wiki/Ain_Dubai. Диаметр обода в модели ~210 м (ось на 128 м), плоскость колеса — по контуру OSM (168,5°). */
  MODELS.dubai.push({
    id: 'ain', lat: 25.080111, lon: 55.124056, off: [-26, 6], rot: 78.5, clear: 40,
    col: [{ w: 226, d: 14, top: 247, min: 16 }, { w: 120, d: 70, top: 16 }],
    build(k, c) {
      const wh = [0.93, 0.94, 0.96];
      k.box(70, 12, 26, 0, 0, 0, [0.86, 0.86, 0.88], 8.1);
      k.box(74, 1.2, 30, 0, 12, 0, wh, 5.1);
      return ferris(k, c, { R: 106, hy: 129, n: 48, leg: 78, tilt: 46, axle: 14, w: 4.5, outer: 4, legW: 4.6, cab: [0.85, 0.90, 0.96], cabR: 3.3, cabOff: 10, speed: 0.012, lights: 48, lcol: [[1, 0.3, 0.6], [0.3, 0.6, 1], [1, 0.85, 0.3], [0.4, 1, 0.6]] });
    },
  });

  /* Музей будущего. Высота 77 м, тор из 1024 панелей из нержавеющей стали с арабской каллиграфией-окнами, стоит на зелёном холме.
     Источник: en.wikipedia.org/wiki/Museum_of_the_Future. Длина ~124 м и направление оси (47°) — по контуру OpenStreetMap. */
  MODELS.dubai.push({
    id: 'future', lat: 25.21912, lon: 55.2821, off: [-30, 0], rot: -43, clear: 58,
    col: [{ w: 126, d: 36, top: 60, min: 8 }, { w: 60, d: 30, top: 77, min: 50 }, { w: 140, d: 60, top: 9 }],
    build(k) {
      const ag = [0.84, 0.86, 0.89], dk = [0.14, 0.16, 0.20];
      k.add(new THREE.SphereGeometry(1, k.seg(24), k.seg(8), 0, Math.PI * 2, 0, Math.PI / 2), [0.36, 0.56, 0.30], 0.5, k._mat(0, 0, 0).scale(new THREE.Vector3(74, 11, 32)));
      const A = 62, B = 34, yc = 43, trH = 14, trV = 9, ac = A - trH, bc = B - trV;
      const nT = k.q === 2 ? 76 : k.q ? 52 : 36, nP = k.q === 2 ? 14 : k.q ? 10 : 8;
      const P = (i, j) => {
        const t = i / nT * Math.PI * 2, f = j / nP * Math.PI * 2, s = Math.sin(t), cs = Math.cos(t);
        const tr = lerp(trH, trV, Math.abs(s)), dz = 15 + 5 * Math.max(0, -s);
        let nx = cs / ac, ny = s / bc; const l = Math.hypot(nx, ny); nx /= l; ny /= l;
        return [ac * cs + nx * tr * Math.cos(f), yc + bc * s + ny * tr * Math.cos(f), dz * Math.sin(f)];
      };
      const h = (a, b) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };
      for (let i = 0; i < nT; i++) for (let j = 0; j < nP; j++) {
        const t = i / nT * Math.PI * 2, f = (j + 0.5) / nP * Math.PI * 2;
        const cen = [ac * Math.cos(t), yc + bc * Math.sin(t), 0];
        const win = h(Math.floor(i / 2), j) > 0.55 && h(i, j * 3 + 1) > 0.25;
        k.quad(P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1), win ? dk : ag, win ? 8.6 : 7.3 + (j % 3) * 0.1, cen);
        if (win && k.q && (i + j) % 5 === 0) { const p = P(i + 0.5, j + 0.5); k.light(p[0], p[1], p[2], [0.95, 0.85, 0.6], 1.4); }
      }
      k.light(0, 78, 0, RED, 3);
    },
  });

  /* Башни Эмирейтс: офисная 354,6 м (56 этажей) и гостиничная ~309 м (54 этажа), треугольные в плане, верх срезан
     наклонной плоскостью и завершён шпилем; серебристый алюминий и стекло. Источник: en.wikipedia.org/wiki/Emirates_Towers.
     Треугольные контуры — из OpenStreetMap. */
  MODELS.dubai.push({
    id: 'emirates', lat: 25.2172, lon: 55.2830, rot: 0,
    clear: [{ x: 64, z: -46, r: 30, minTop: 60 }, { x: -63, z: -44, r: 32, minTop: 60 }],
    col: [{ r: 22, top: 300, x: 64, z: -46 }, { r: 3, top: 355, x: 64, z: -15 }, { r: 22, top: 262, x: -63, z: -42 }, { r: 3, top: 309, x: -37, z: -26 }],
    build(k) {
      const gl = [0.70, 0.71, 0.70], al = [0.86, 0.87, 0.88];
      const tower = (T, H1, Hap, tip) => {
        const cx = (T[0][0] + T[1][0] + T[2][0]) / 3, cz = (T[0][1] + T[1][1] + T[2][1]) / 3;
        const hh = [H1, H1, Hap];  // третья вершина — высокая
        for (let i = 0; i < 3; i++) {
          const a = T[i], b = T[(i + 1) % 3];
          k.quad([a[0], 0, a[1]], [b[0], 0, b[1]], [b[0], hh[(i + 1) % 3], b[1]], [a[0], hh[i], a[1]], gl, 8.2 + i * 0.1, [cx, H1 / 2, cz]);
          k.beam([a[0], 0, a[1]], [a[0], hh[i] + 1, a[1]], 2.2, al, 7.3);
        }
        k.tri([T[0][0], H1, T[0][1]], [T[1][0], H1, T[1][1]], [T[2][0], Hap, T[2][1]], al, 7.4, [cx, H1 - 20, cz]);
        for (let i = 0; i < 3; i++) { const a = T[i], b = T[(i + 1) % 3]; k.beam([a[0], hh[i], a[1]], [b[0], hh[(i + 1) % 3], b[1]], 1.6, al, 7.3); }
        const ax = lerp(T[2][0], cx, 0.12), az = lerp(T[2][1], cz, 0.12);
        k.cyl(1.6, 0.3, tip - Hap + 2, ax, Hap - 2, az, al, 7.3, 6);
        k.light(ax, tip + 1, az, RED, 4.5); k.light(ax, Hap, az, RED, 3);
      };
      tower([[37, -62], [91, -62], [64, -15]], 252, 300, 354.6);
      tower([[-62, -73], [-91, -28], [-37, -26]], 212, 262, 309);
    },
  });

  /* ====================== СТАМБУЛ ====================== */
  /* Айя-София. Главный купол ~31–33 м в поперечнике, вершина 55,6 м; полукупола на востоке и западе, контрфорсы на севере и юге,
     четыре минарета (два западных Синана ~60 м, белый северо-восточный и кирпичный юго-восточный); стены охристо-розовые,
     купола свинцовые. Источник: en.wikipedia.org/wiki/Hagia_Sophia. Ось 123° и места минаретов — по OpenStreetMap. */
  MODELS.istanbul.push({
    id: 'sophia', lm: 'sophia', off: [-13, 8], rot: 303,
    clear: [{ x: 0, z: 0, r: 46 }, { x: -22.9, z: -61.8, r: 6 }, { x: -62.4, z: -1.2, r: 6 }, { x: 66.2, z: -4.1, r: 6 }, { x: 18.6, z: 51.3, r: 6 }],
    col: [{ w: 72, d: 88, top: 26, z: -4 }, { r: 20, top: 56 }, { r: 3, top: 62, x: 39.4, z: -52.9 }, { r: 3, top: 62, x: -33, z: -53 }, { r: 3, top: 58, x: 39.5, z: 53.3 }, { r: 3.5, top: 55, x: -32.9, z: 43.5 }],
    build(k) {
      const wl = [0.86, 0.62, 0.50], wl2 = [0.80, 0.56, 0.44], ld = [0.56, 0.59, 0.63], dk = [0.16, 0.15, 0.16];
      k.box(70, 24, 63, 0, 0, 3.5, wl, 5.2);                     // галереи и боковые нефы
      k.box(71, 1.2, 64, 0, 24, 3.5, ld, 5.1);
      k.box(70, 15, 14, 0, 0, -35, wl2, 5.2); k.box(71, 1, 15, 0, 15, -35, ld, 5.1);   // нартекс
      k.box(66, 9, 5, 0, 0, -44, wl2, 5.2);                      // экзонартекс
      for (let i = 0; i < 9; i++) k.box(3, 6, 0.4, -28 + i * 7, 2, -46.6, dk, 0.5);
      // центральный квадрат под куполом: тимпаны с окнами на севере и юге
      k.box(32, 40, 32, 0, 0, 0, wl, 5.3);
      for (const sx of [-1, 1]) {
        for (let i = 0; i < 7; i++) k.box(0.4, 5, 2.4, sx * 16.1, 30, -10.5 + i * 3.5, dk, 0.5);
        for (let i = 0; i < 5; i++) k.box(0.4, 6, 3, sx * 16.1, 18, -10 + i * 5, dk, 0.5);
        for (let i = 0; i < 9; i++) k.box(0.4, 4, 2.2, sx * 35.1, 14, -24 + i * 6.5, dk, 0.5);
        // массивные контрфорсы
        for (const sz of [-1, 1]) { k.box(16, 33, 8, sx * 24, 0, sz * 19, wl2, 5.4); k.loft([{ y: 33, pts: rect(16, 8, 0, sx * 24, sz * 19) }, { y: 37, pts: rect(8, 6, 0, sx * 19, sz * 19) }], ld, 5.1); }
      }
      // полукупола востока и запада, малые экседры, апсида
      for (const sz of [-1, 1]) {
        k.box(32, 29, 16, 0, 0, sz * 24, wl, 5.3);
        k.halfDome(16, 12, 0, 29, sz * 16, ld, 5.1, sz > 0 ? 0 : 180, 18);
        for (const sx of [-1, 1]) { const ex = sx * 11, ez = sz * 27; k.halfCyl(7, 22, ex, 0, ez, wl, 5.3, Math.atan2(-ex, ez - sz * 16) / D2R); k.halfDome(7, 5, ex, 22, ez, ld, 5.1, Math.atan2(-ex, ez - sz * 16) / D2R, 12); }
      }
      k.halfCyl(8, 24, 0, 0, 34, wl, 5.3, 0); k.halfDome(8, 6, 0, 24, 34, ld, 5.1, 0, 12);
      // барабан с 40 окнами и пологий главный купол
      k.cyl(16.6, 16.6, 3.6, 0, 39.6, 0, wl, 5.4, 32);
      for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2; k.box(1.1, 3.6, 1.2, Math.cos(a) * 16.9, 39.6, Math.sin(a) * 16.9, wl2, 5.4, 90 + a / D2R); if (i % 2) k.box(1.3, 2, 0.3, Math.cos(a + 0.08) * 16.7, 40.2, Math.sin(a + 0.08) * 16.7, dk, 0.5, 90 + (a + 0.08) / D2R); }
      k.dome(16.4, 12.8, 0, 43.2, 0, ld, 5.1, 28);
      k.sphere(0.5, 0, 56.4, 0, GOLD, 7.2); k.box(0.2, 1.6, 0.2, 0, 56.4, 0, GOLD, 7.2);
      // минареты
      minaret(k, 39.4, -52.9, 62, 2.0, 2, [0.90, 0.88, 0.84], ld);
      minaret(k, -33, -53, 62, 2.0, 2, [0.90, 0.88, 0.84], ld);
      minaret(k, 39.5, 53.3, 58, 1.7, 1, [0.93, 0.92, 0.90], ld);
      minaret(k, -32.9, 43.5, 55, 2.4, 1, [0.70, 0.40, 0.31], ld);
      for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; k.light(Math.cos(a) * 17, 43, Math.sin(a) * 17, WARM, 2.2); }
    },
  });

  /* Голубая мечеть (мечеть Султанахмет). Главный купол 23,5 м в поперечнике, высота 43 м; четыре полукупола и экседры
     каскадом, шесть минаретов по 64 м (четыре по углам молельного зала с тремя балконами, два у двора — с двумя);
     двор с галереей из малых куполов и фонтаном. Источник: en.wikipedia.org/wiki/Sultan_Ahmed_Mosque.
     Положение зала и двора — по OpenStreetMap. */
  MODELS.istanbul.push({
    id: 'blue', lm: 'blue', off: [7, 17], rot: 316,
    clear: [{ x: 0, z: 0, r: 46 }, { x: -36, z: -37, r: 40 }],
    col: [{ w: 58, d: 58, top: 30 }, { r: 15, top: 43 }, { w: 58, d: 50, top: 10, z: -52 },
      { r: 3, top: 64, x: 29, z: 29 }, { r: 3, top: 64, x: -29, z: 29 }, { r: 3, top: 64, x: 29, z: -29 }, { r: 3, top: 64, x: -29, z: -29 }, { r: 3, top: 64, x: 29, z: -77 }, { r: 3, top: 64, x: -29, z: -77 }],
    build(k) {
      const st = [0.82, 0.80, 0.76], ld = [0.50, 0.55, 0.60], dk = [0.15, 0.15, 0.17], wn = [0.93, 0.92, 0.88];
      k.box(56, 23, 56, 0, 0, 0, st, 5.2);
      k.box(57.5, 1.4, 57.5, 0, 23, 0, st, 5.2);
      for (let f = 0; f < 4; f++) for (let i = 0; i < 7; i++) for (const y of [4, 12.5]) {
        const m = k._mat(0, 0, 0, f * 90), p = new THREE.Vector3(-21 + i * 7, 0, -28.15).applyMatrix4(m);
        k.add(new THREE.BoxGeometry(2.6, 5, 0.3), dk, 0.5, k._mat(p.x, y + 2.5, p.z, f * 90));
      }
      // каскад: угловые купола, экседры, полукупола, главный купол
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { k.cyl(6.4, 6.4, 3, sx * 20, 23, sz * 20, st, 5.3, 12); k.dome(6.3, 5, sx * 20, 26, sz * 20, ld, 5.1, 12); k.box(0.2, 1.4, 0.2, sx * 20, 31, sz * 20, GOLD, 7.2); }
      const SD = [[0, -12.5], [12.5, 0], [0, 12.5], [-12.5, 0]];
      for (const s of SD) {
        const ry = Math.atan2(-s[0], s[1]) / D2R;     // открытой стороной к центру
        k.halfDome(12.5, 8.5, s[0], 26, s[1], ld, 5.1, ry, 16);
        k.add(new THREE.BoxGeometry(25, 3, 1.4), st, 5.3, k._mat(s[0] * 1.98, 23, s[1] * 1.98, ry + 0));
        const px = -s[1] / 12.5, pz = s[0] / 12.5;   // поперёк
        for (const sd of [-1, 1]) {
          const ex = s[0] * 1.55 + px * sd * 9, ez = s[1] * 1.55 + pz * sd * 9;
          k.cyl(6.2, 6.2, 1.5, ex, 22, ez, st, 5.3, 10);
          k.halfDome(6, 4.5, ex, 23.5, ez, ld, 5.1, Math.atan2(s[0] - ex, -(s[1] - ez)) / D2R, 10);
        }
      }
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const x = sx * 13.8, z = sz * 13.8; k.prism(8, 2.9, 2.6, 15, x, 23, z, st, 5.4); k.dome(2.7, 3, x, 38, z, ld, 5.1, 8); k.box(0.2, 1.5, 0.2, x, 41, z, GOLD, 7.2); }
      k.cyl(12.9, 12.9, 4, 0, 30, 0, st, 5.4, 28);
      for (let i = 0; i < 28; i++) { const a = i / 28 * Math.PI * 2; k.box(1.2, 2.2, 0.3, Math.cos(a) * 12.95, 31, Math.sin(a) * 12.95, dk, 0.5, 90 + a / D2R); }
      k.dome(12.8, 9, 0, 34, 0, ld, 5.1, 26);
      k.sphere(0.5, 0, 43.4, 0, GOLD, 7.2); k.box(0.2, 1.8, 0.2, 0, 43.3, 0, GOLD, 7.2);
      // двор с галереей малых куполов и фонтаном-шадырваном
      const cz = -52, cw = 54, cd = 46;
      for (const e of [[0, cz - cd / 2 + 3, cw, 6, 0], [0, cz + cd / 2 - 3, cw, 6, 0], [-cw / 2 + 3, cz, 6, cd - 12, 0], [cw / 2 - 3, cz, 6, cd - 12, 0]]) {
        k.box(e[2], 8, e[3], e[0], 0, e[1], st, 5.2);
        const along = e[2] > e[3], nd = Math.round((along ? e[2] : e[3]) / 7.2);
        for (let i = 0; i < nd; i++) { const t = (i + 0.5) / nd - 0.5, x = along ? e[0] + t * e[2] : e[0], z = along ? e[1] : e[1] + t * e[3]; k.dome(2.7, 2.4, x, 8, z, ld, 5.1, 8); if (k.q) k.box(along ? 2.4 : 0.3, 4.5, along ? 0.3 : 2.4, x + (along ? 0 : -Math.sign(e[0]) * 3.1), 1, z + (along ? -Math.sign(e[1] - cz) * 3.1 : 0), dk, 0.5); }
      }
      k.box(14, 13, 8, 0, 0, cz - cd / 2 + 3, st, 5.3); k.dome(4, 3.5, 0, 13, cz - cd / 2 + 3, ld, 5.1, 10);
      k.prism(6, 3.2, 3.2, 3, 0, 0, cz, wn, 5.3); k.dome(3.6, 2.6, 0, 3.4, cz, ld, 5.1, 10);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) minaret(k, sx * 29, sz * 29, 64, 1.9, 3, wn, ld);
      for (const sx of [-1, 1]) minaret(k, sx * 29, cz - cd / 2 - 2, 62, 1.9, 2, wn, ld);
      for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; k.light(Math.cos(a) * 13.5, 34, Math.sin(a) * 13.5, WARM, 2.2); }
    },
  });

  /* Галатская башня. Высота 62,6 м (с конусом ~67 м), диаметр у основания 16,45 м, каменный цилиндр, смотровая галерея
     под конической свинцовой крышей. Источник: en.wikipedia.org/wiki/Galata_Tower. */
  MODELS.istanbul.push({
    id: 'galata', lm: 'galata', off: [10, -4], rot: 0, clear: 13,
    col: [{ r: 9, top: 53 }, { r: 6, top: 67 }],
    build(k) {
      const st = [0.74, 0.70, 0.62], st2 = [0.82, 0.79, 0.72], ld = [0.34, 0.38, 0.44], dk = [0.14, 0.14, 0.16];
      k.cyl(8.4, 7.9, 44, 0, 0, 0, st, 5.2, 24);
      for (let y = 8; y < 42; y += 9) for (let i = 0; i < 4; i++) { const a = (i + (y % 2) * 0.5) / 4 * Math.PI * 2; k.box(0.9, 2.4, 0.3, Math.cos(a) * 8.1, y, Math.sin(a) * 8.1, dk, 0.5, 90 + a / D2R); }
      k.cyl(8.6, 8.6, 1.2, 0, 44, 0, st2, 5.3, 24);
      k.cyl(8.1, 8.1, 8.5, 0, 45.2, 0, st2, 5.3, 24);
      for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; k.box(1.5, 4.4, 0.3, Math.cos(a) * 8.15, 47, Math.sin(a) * 8.15, dk, 0.5, 90 + a / D2R); }
      k.cyl(9.4, 9.4, 0.5, 0, 46.6, 0, st2, 5.3, 24); k.cyl(9.4, 9.4, 1.0, 0, 47.1, 0, [0.3, 0.3, 0.3], 0.5, 24, true);
      k.cyl(8.9, 8.9, 1.2, 0, 53.7, 0, st2, 5.3, 24);
      k.cyl(8.6, 0.25, 12.5, 0, 54.9, 0, ld, 7.4, 24);
      k.sphere(0.4, 0, 67.6, 0, GOLD, 7.2); k.box(0.12, 1.4, 0.12, 0, 67.4, 0, GOLD, 7.2);
      for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; k.light(Math.cos(a) * 8.3, 48.5, Math.sin(a) * 8.3, WARM, 2.2); }
      k.light(0, 68, 0, RED, 3);
    },
  });

  /* Девичья башня на островке у Ускюдара. Высота ~23 м, белый камень, свинцовый купол-фонарь со шпилем и флагом.
     Источник: en.wikipedia.org/wiki/Maiden%27s_Tower. */
  MODELS.istanbul.push({
    id: 'maiden', lm: 'maiden', off: [4, 6], rot: 170, clear: 22,
    col: [{ w: 40, d: 22, top: 9 }, { r: 5, top: 24 }],
    build(k) {
      const wh = [0.93, 0.91, 0.86], st = [0.62, 0.60, 0.56], ld = [0.45, 0.50, 0.55], rd = [0.80, 0.12, 0.12];
      k.loft([{ y: 0, pts: shape(16, (t) => 15 + 3 * Math.abs(Math.cos(t))) }, { y: 2.2, pts: shape(16, (t) => 14.2 + 3 * Math.abs(Math.cos(t))) }], st, 5.1);
      k.box(14, 7, 9, -5, 2.2, 0, wh, 4.3); gable(k, 9.4, 2.4, 14.4, -5, 9.2, 0, [0.62, 0.30, 0.22], 0.5, 90);
      k.box(8, 6, 7, 9, 2.2, 0, wh, 4.4); k.box(8.6, 0.6, 7.6, 9, 8.2, 0, ld, 0.5);
      k.box(8, 13, 8, 2, 2.2, 0, wh, 4.6);
      k.prism(8, 3.6, 3.4, 4.2, 2, 15.2, 0, wh, 5.3);
      for (let i = 0; i < 8; i++) { const a = (i + 0.5) / 8 * Math.PI * 2; k.box(1, 2.2, 0.2, 2 + Math.cos(a) * 3.45, 16, Math.sin(a) * 3.45, [0.15, 0.15, 0.18], 0.5, 90 + a / D2R); }
      k.lathe([[3.8, 0], [3.6, 1.2], [2.6, 2.6], [1.2, 3.6], [0.5, 4.2], [0.3, 4.6]], 2, 19.4, 0, ld, 7.4, 12);
      k.box(0.15, 3.2, 0.15, 2, 23.8, 0, [0.8, 0.8, 0.8], 5.1); k.box(1.6, 1.0, 0.1, 2.85, 25.8, 0, rd, 6.1);
      k.light(2, 17, 3.7, WARM, 3); k.light(2, 17, -3.7, WARM, 3); k.light(2, 27.2, 0, RED, 2.5);
    },
  });

  /* Телебашня Чамлыджа (2021). Высота 369 м вместе с антенной, бетонный ствол со стеклянным «бутоном тюльпана»
     со смотровыми площадками. Источник: en.wikipedia.org/wiki/Küçük_Çamlıca_TV_Radio_Tower.
     Заглушки из сборки данных (игла 221 м и цилиндр 60 м) убираются. */
  MODELS.istanbul.push({
    id: 'camlica', lm: 'camlica', rot: 0, clear: 24,
    col: [{ r: 30, top: 22 }, { r: 12, top: 150 }, { r: 17, top: 225 }, { r: 3, top: 369 }],
    build(k) {
      const wh = [0.93, 0.94, 0.95], gl = [0.50, 0.64, 0.78], st = [0.80, 0.82, 0.85];
      k.lathe([[34, 0], [33, 6], [24, 16], [14, 22], [12, 23]], 0, 0, 0, wh, 5.2, 28);
      k.lathe([[11.5, 0], [10.5, 40], [8.6, 100], [7.4, 140], [7.4, 148]], 0, 22, 0, wh, 5.3, 20);
      for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2; k.beam([Math.cos(a) * 12, 22, Math.sin(a) * 12], [Math.cos(a) * 7.6, 168, Math.sin(a) * 7.6], 1.6, gl, 8.2); }
      k.lathe([[7.4, 0], [12, 10], [16, 24], [17, 38], [15.5, 50], [11, 62], [7, 70], [5, 76]], 0, 150, 0, gl, 8.3, 24);
      for (const y of [174, 188, 202]) k.cyl(17.3, 17.3, 0.8, 0, y, 0, st, 7.3, 24);
      k.cyl(4.6, 3.4, 40, 0, 226, 0, st, 7.3, 12);
      k.cyl(3.0, 0.5, 103, 0, 266, 0, [0.88, 0.88, 0.88], 7.4, 8);
      for (const y of [266, 300, 335]) k.cyl(3.4 - (y - 266) / 40, 3.4 - (y - 266) / 40, 1.2, 0, y, 0, st, 7.3, 8);
      for (const y of [370, 335, 300, 266, 226]) for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2, r = y > 330 ? 1.2 : y > 260 ? 3 : 5; k.light(Math.cos(a) * r, y, Math.sin(a) * r, RED, y > 360 ? 5 : 3.2); }
      for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; k.light(Math.cos(a) * 17.5, 188, Math.sin(a) * 17.5, [0.6, 0.75, 1.0], 2.2); }
      k.light(0, 371, 0, WHITE, 5, 2.4);
    },
  });

  /* Мост 15 Июля (Босфорский): центральный пролёт 1074 м, длина 1560 м, пилоны 165 м, настил на 64 м над водой,
     наклонные подвески зигзагом. Источник: en.wikipedia.org/wiki/Bosphorus_Bridge. Ось (142°) — по мосту OpenStreetMap,
     пилоны стоят у самой воды (проверено по маске воды). Простой мост OSM в этом коридоре заменяется моделью. */
  MODELS.istanbul.push({
    id: 'bosphorus', lm: 'bosphorus', off: [15, -45], rot: 52, bridge: { half: 960, cross: 60 },
    col: [{ w: 12, d: 46, top: 165, x: -537 }, { w: 12, d: 46, top: 165, x: 537 }, { w: 1560, d: 34, top: 66, min: 58 }],
    build(k) { suspension(k, { span: 1074, side: 243, approach: 150, towerH: 165, deckH: 64, deckW: 33, deckT: 3.5, tower: 'portal', legW: 6.5, cableW: 1.4, incline: true, lampStep: 36, lamp: [0.6, 0.55, 1.0], cols: { tower: [0.88, 0.89, 0.90], cable: [0.86, 0.87, 0.88], deck: [0.60, 0.62, 0.64] } }); },
  });

  /* Мост Султана Мехмеда Фатиха: центральный пролёт 1090 м, длина 1510 м, настил ~64 м над водой, вертикальные подвески.
     Источник: en.wikipedia.org/wiki/Fatih_Sultan_Mehmet_Bridge. Пилоны настоящего моста стоят на холмах; в игре земля ровная,
     поэтому пилоны выше (150 м), чтобы провис троса был похож. Середина пролёта — по маске воды. */
  MODELS.istanbul.push({
    id: 'fsm', lm: 'fsm', off: [30, 6], rot: -3, bridge: { half: 950, cross: 60 },
    col: [{ w: 12, d: 50, top: 150, x: -545 }, { w: 12, d: 50, top: 150, x: 545 }, { w: 1510, d: 40, top: 66, min: 58 }],
    build(k) { suspension(k, { span: 1090, side: 210, approach: 150, towerH: 150, deckH: 64, deckW: 39, deckT: 3.5, tower: 'portal', legW: 7, bars: [57, 145], cableW: 1.4, lampStep: 40, cols: { tower: [0.84, 0.85, 0.86], cable: [0.80, 0.82, 0.84], deck: [0.58, 0.60, 0.62] } }); },
  });

  /* ====================== РИМ ====================== */
  /* Колизей. Эллипс 189 × 156 м, высота наружной стены 48 м; три яруса по 80 арок (тосканский, ионический, коринфский ордер)
     и аттик с окошками; наружное кольцо уцелело только на северной стороне, на южной видно второе кольцо и своды;
     арена 87 × 55 м с подземельями-гипогеем. Источник: en.wikipedia.org/wiki/Colosseum. Центр и ось (107°) — по OpenStreetMap. */
  MODELS.rome.push({
    id: 'colosseum', lm: 'colosseum', off: [10, -1], rot: 17, clear: 100,
    col: [{ r: 86, top: 34 }, { w: 186, d: 70, top: 48, z: -50 }],
    build(k) {
      const tr = [0.87, 0.80, 0.66], tr2 = [0.80, 0.72, 0.58], br = [0.66, 0.50, 0.40], dk = [0.30, 0.26, 0.22];
      const A = 94, B = 78, N = k.q ? 80 : 40, dt = Math.PI * 2 / N;
      const tiers = [[0, 10.5, 7.1], [10.5, 22.4, 6.4], [22.4, 34, 6.4]];
      const t0 = 192 * D2R, t1 = 348 * D2R;
      for (let i = 0; i < N; i++) {
        const t = (i + 0.5) * dt;
        if (t < t0 || t > t1) continue;
        const p = ellPt(A, B, t), sp = Math.hypot(A * Math.sin(t), B * Math.cos(t)) * dt;
        const edge = Math.min(t - t0, t1 - t) / dt;          // разрушенные края — ниже
        const nt = edge < 1 ? 2 : edge < 2 ? 3 : 4;
        for (let j = 0; j < Math.min(3, nt); j++) {
          const T = tiers[j];
          archPanel(k, sp + 0.04, T[1] - T[0], 2.6, sp * (k.q ? 0.6 : 0.68), T[2], tr, 5.2 + j * 0.1, k._mat(p[0], T[0], p[1], p[2]));
          k.add(new THREE.BoxGeometry(sp + 0.3, 0.9, 3.2), tr, 5.3, k._mat(p[0], T[1] - 0.45, p[1], p[2]));
          if (k.q) { const q = ellPt(A + 1.4, B + 1.4, t - dt / 2); k.add(new THREE.BoxGeometry(0.9, T[1] - T[0] - 1, 0.6), tr, 5.3, k._mat(q[0], T[0] + (T[1] - T[0] - 1) / 2, q[1], q[2])); }
        }
        if (nt > 3) {
          k.add(new THREE.BoxGeometry(sp + 0.04, 14.5, 2.6), tr, 5.4, k._mat(p[0], 34 + 7.25, p[1], p[2]));
          k.add(new THREE.BoxGeometry(sp + 0.3, 1.0, 3.4), tr, 5.4, k._mat(p[0], 48, p[1], p[2]));
          if (i % 2) { const q = ellPt(A + 1.35, B + 1.35, t); k.add(new THREE.BoxGeometry(1.6, 2.2, 0.2), dk, 0.5, k._mat(q[0], 39.5, q[1], q[2])); }
        }
      }
      // контрфорсы на краях уцелевшей стены: восточный кирпичный, западный травертиновый
      for (const e of [[t0, -1, tr], [t1, 1, br]]) {
        const p = ellPt(A, B, e[0]), a = p[2] * D2R, tx = Math.cos(a) * e[1], tz = Math.sin(a) * e[1];
        k.loft([{ y: 0, pts: [[p[0] - tx * 1, p[1] - tz * 1], [p[0] + tx * 14, p[1] + tz * 14], [p[0] + tx * 14 - tz * 3, p[1] + tz * 14 + tx * 3], [p[0] - tz * 3, p[1] + tx * 3]] },
          { y: 46, pts: [[p[0] - tx * 1, p[1] - tz * 1], [p[0] + tx * 1.5, p[1] + tz * 1.5], [p[0] + tx * 1.5 - tz * 3, p[1] + tz * 1.5 + tx * 3], [p[0] - tz * 3, p[1] + tx * 3]] }], e[2], 5.2);
      }
      // второе кольцо: две аркады вокруг всего амфитеатра, выше — стена, на юге обломанная
      const A2 = 81, B2 = 65;
      for (let i = 0; i < N; i++) {
        const t = (i + 0.5) * dt, p = ellPt(A2, B2, t), sp = Math.hypot(A2 * Math.sin(t), B2 * Math.cos(t)) * dt;
        for (let j = 0; j < 2; j++) archPanel(k, sp + 0.04, tiers[j][1] - tiers[j][0], 2.2, sp * 0.56, tiers[j][2] - 0.6, tr2, 5.2, k._mat(p[0], tiers[j][0], p[1], p[2]));
        const north = Math.sin(t) < 0, hh = north ? 11.6 : 3 + 6 * Math.abs(Math.sin(i * 1.7)) * (Math.sin(t) > 0.5 ? 0.6 : 1);
        k.add(new THREE.BoxGeometry(sp + 0.04, hh, 2.2), tr2, 5.3, k._mat(p[0], 22.4 + hh / 2, p[1], p[2]));
        // радиальные стены сводов между кольцами (на юге видны, на севере закрыты стеной)
        if (!north && i % 2 === 0) { const o = ellPt(A - 1.5, B - 1.5, t), m = [(o[0] + p[0]) / 2, (o[1] + p[1]) / 2]; const L = Math.hypot(o[0] - p[0], o[1] - p[1]); k.add(new THREE.BoxGeometry(1.4, 1, L), br, 5.2, k._mat(m[0], 0, m[1], p[2]).multiply(new THREE.Matrix4().makeScale(1, 8 + 6 * Math.abs(Math.sin(i * 2.3)), 1)).multiply(new THREE.Matrix4().makeTranslation(0, 0.5, 0))); }
      }
      // кольцо пола второго яруса на севере
      const ring = (a1, b1, a2, b2, y, f0, f1, col) => { const n = k.q ? 48 : 24; for (let i = 0; i < n; i++) { const u = f0 + (f1 - f0) * i / n, v = f0 + (f1 - f0) * (i + 1) / n; k.quad([a1 * Math.cos(u), y, b1 * Math.sin(u)], [a1 * Math.cos(v), y, b1 * Math.sin(v)], [a2 * Math.cos(v), y, b2 * Math.sin(v)], [a2 * Math.cos(u), y, b2 * Math.sin(u)], col, 0.5, [0, y - 5, 0]); } };
      ring(A - 1.3, B - 1.3, A2 + 1.1, B2 + 1.1, 33.6, t0, t1, br);
      // трибуны-кавея и стена арены
      const ell = (a, b, n) => { const r = []; for (let i = 0; i < n; i++) { const u = i / n * Math.PI * 2; r.push([a * Math.cos(u), b * Math.sin(u)]); } return r; };
      const nE = k.q ? 56 : 28;
      k.loft([{ y: 31, pts: ell(A2 - 1, B2 - 1, nE) }, { y: 22, pts: ell(68, 52, nE) }, { y: 13, pts: ell(57, 41, nE) }, { y: 5, pts: ell(47, 31, nE) }], (i) => (i % 2 ? br : [0.72, 0.58, 0.46]), 5.1, false);
      k.loft([{ y: 0, pts: ell(44, 28, nE) }, { y: 5, pts: ell(44, 28, nE) }], br, 5.1, false);
      for (let i = 0; i < (k.q ? 40 : 20); i++) { const u = i / (k.q ? 40 : 20) * Math.PI * 2; k.beam([47 * Math.cos(u), 5.2, 31 * Math.sin(u)], [(A2 - 1) * Math.cos(u), 31.2, (B2 - 1) * Math.sin(u)], 1.0, tr2, 5.2); }
      // арена: деревянный настил на востоке и стены гипогея
      const deck = []; for (let i = 0; i <= 12; i++) { const u = -Math.PI / 2 + i / 12 * Math.PI; deck.push([Math.max(14, 43 * Math.cos(u)), 27 * Math.sin(u)]); }
      k.polyPrism(deck, 0, 1.2, [0.56, 0.42, 0.30], 0.5, [0.62, 0.48, 0.34], 0.5);
      for (let z = -21; z <= 21; z += 3.5) { const xe = 43 * Math.sqrt(Math.max(0, 1 - (z / 27) * (z / 27))) - 1; if (xe > 6) k.box(xe + 13, 3, 0.8, (-xe + 14) / 2, 0, z, br, 5.1); }
      for (let i = 0; i < 32; i++) { const u = i / 32 * Math.PI * 2; const q = ellPt(A + 3, B + 3, u); if (u > t0 && u < t1) k.light(q[0], 6, q[1], WARM, 2.4); }
    },
  });

  /* Собор Святого Петра. Высота до креста 136,57 м, купол Микеланджело: барабан ~59 м в поперечнике с 16 парами колонн;
     фасад Мадерно 114,7 × 45,5 м с восемью колоннами и 13 статуями; базилика длиной ~220 м.
     Источник: en.wikipedia.org/wiki/St._Peter%27s_Basilica. Центр купола (вершина 134 м), неф и малые купола — по OpenStreetMap;
     колоннада Бернини и обелиск есть на карте. */
  MODELS.rome.push({
    id: 'stpeter', lm: 'stpeter', off: [-44, 5], rot: 90,
    clear: [{ x: 0, z: 0, r: 92 }, { x: 70, z: 0, r: 42 }, { x: 110, z: 0, r: 22 }],
    col: [{ w: 110, d: 110, top: 48 }, { w: 76, d: 72, top: 48, z: -82 }, { w: 116, d: 10, top: 51, z: -117 }, { r: 31, top: 86 }, { r: 22, top: 112 }, { r: 7, top: 135 }],
    build(k) {
      const tv = [0.90, 0.85, 0.74], tv2 = [0.82, 0.77, 0.66], ld = [0.55, 0.60, 0.66], rf = [0.52, 0.53, 0.55], dk = [0.18, 0.17, 0.17];
      // греческий крест Микеланджело с тремя апсидами
      k.box(104, 44, 104, 0, 0, 0, tv, 5.2); k.box(106, 4, 106, 0, 44, 0, tv2, 5.2);
      for (const a of [[52, 0, -90], [-52, 0, 90], [0, 52, 0]]) { k.halfCyl(26, 44, a[0], 0, a[1], tv, 5.2, a[2], 18); k.halfCyl(26.6, 4, a[0], 44, a[1], tv2, 5.2, a[2], 18); k.halfDome(26, 7, a[0], 48, a[1], rf, 0.5, a[2], 18); }
      for (const g of [[0, 48, 0, 104, 30, 9, 0], [0, 48, 0, 30, 104, 9, 90]]) gable(k, g[4] < 50 ? g[4] : 30, g[5], g[4] < 50 ? g[3] : 104, g[0], g[1], g[2], rf, 0.5, g[6]);
      // неф Мадерно и фасад
      k.box(75, 44, 62, 0, 0, -83, tv, 5.2); k.box(77, 4, 63, 0, 44, -83, tv2, 5.2);
      gable(k, 30, 9, 64, 0, 48, -83, rf, 0.5);
      k.box(115, 45.5, 8, 0, 0, -117, tv, 5.3);
      k.box(117, 1.6, 9, 0, 33, -117, tv2, 5.3); k.box(117, 1.6, 9, 0, 44.6, -117, tv2, 5.3);
      for (let i = 0; i < 8; i++) { const x = [-21, -15, -9, -3, 3, 9, 15, 21][i] * 1.25; k.cyl(1.45, 1.3, 27, x, 3, -121.6, tv, 5.4, 10); k.box(3.4, 3, 3.4, x, 0, -121.6, tv2, 5.3); }
      for (const x of [-48, -38, 38, 48]) k.box(3, 30, 1.2, x, 3, -121.5, tv, 5.4);
      gable(k, 36, 7.5, 6, 0, 34.6, -119, tv, 5.4, 90);
      for (let i = 0; i < 5; i++) { const x = -20 + i * 10; k.box(4.6, 9, 0.4, x, 0.5, -121.2, dk, 0.5); k.box(4, 6, 0.4, x, 17, -121.2, dk, 0.5); k.box(3, 4, 0.4, x, 37.5, -121.2, dk, 0.5); }
      for (let i = 0; i < 13; i++) { const x = -30 + i * 5; k.box(1.3, 5.2, 1.3, x, 46.2, -118, [0.94, 0.92, 0.86], 5.5); k.sphere(0.55, x, 52, -118, [0.94, 0.92, 0.86], 5.5); }
      for (const sx of [-1, 1]) { k.box(12, 6, 7, sx * 52, 45.5, -117, tv, 5.4); k.dome(4, 4.5, sx * 52, 51.5, -117, rf, 0.5, 10); k.cyl(2, 2, 0.3, sx * 52, 47.5, -121, [0.95, 0.95, 0.9], 6.1, 12); }
      // малые купола Виньолы
      for (const p of [[37, -37.6], [-37, -37.6], [37, 36.5], [-37, 36.5]]) drumDome(k, p[0], 48, p[1], { r: 5.6, drumH: 6, wall: tv, dome: ld, domeH: 6.5, lantern: { r: 1.3, h: 3, col: tv }, cross: 1.5 });
      // барабан с 16 парами колонн, аттик, ребристый купол, фонарь, крест
      k.cyl(31, 31, 10, 0, 48, 0, tv, 5.3, 32);
      k.cyl(29.5, 29.5, 21, 0, 58, 0, tv, 5.4, 32);
      for (let i = 0; i < 16; i++) {
        const a = (i + 0.5) / 16 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        k.box(5.6, 21, 3.2, c * 30.8, 58, s * 30.8, tv2, 5.4, 90 + a / D2R);
        for (const o of [-1.6, 1.6]) k.cyl(0.8, 0.8, 18, c * 32.5 - s * o, 59, s * 32.5 + c * o, tv, 5.4, 6);
        const b = i / 16 * Math.PI * 2; k.box(3.2, 7, 0.4, Math.cos(b) * 29.6, 64, Math.sin(b) * 29.6, dk, 0.5, 90 + b / D2R);
      }
      k.cyl(33.6, 33.6, 1.8, 0, 79, 0, tv2, 5.4, 32);
      k.cyl(29.6, 29.2, 6, 0, 80.8, 0, tv, 5.4, 32);
      const prof = [[29.2, 0], [29, 5], [28, 11], [25.8, 17], [22.4, 22.6], [17.6, 27.4], [11.6, 31], [7, 32.4]];
      k.lathe(prof, 0, 86.8, 0, ld, 7.4, 32);
      for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; k.path(prof.map((p) => [Math.cos(a) * (p[0] + 0.35), 86.8 + p[1] + 0.2, Math.sin(a) * (p[0] + 0.35)]), 1.2, [0.88, 0.84, 0.74], 5.4); }
      for (let i = 0; i < 16; i++) for (const r of [[27.6, 10.5], [22.6, 21.4], [15.4, 28.6]]) { const a = (i + 0.5) / 16 * Math.PI * 2; k.box(1.1, 1.4, 1.1, Math.cos(a) * r[0], 86.8 + r[1], Math.sin(a) * r[0], tv, 5.4, 90 + a / D2R); }
      k.cyl(6.4, 6.4, 12, 0, 119, 0, tv, 5.4, 16);
      for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; k.cyl(0.4, 0.4, 10, Math.cos(a) * 7, 119.5, Math.sin(a) * 7, tv, 5.4, 5); }
      k.cyl(7.6, 7.6, 1, 0, 130.4, 0, tv2, 5.4, 16);
      k.cyl(6, 1.2, 4, 0, 131.4, 0, ld, 7.4, 16);
      k.sphere(1.3, 0, 136.3, 0, GOLD, 7.2); k.box(0.3, 3.4, 0.3, 0, 137, 0, GOLD, 7.2); k.box(1.6, 0.3, 0.3, 0, 139, 0, GOLD, 7.2);
      for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; k.light(Math.cos(a) * 34, 81, Math.sin(a) * 34, WARM, 3); k.light(Math.cos(a) * 7.8, 125, Math.sin(a) * 7.8, WARM, 2); }
      for (let i = 0; i < 9; i++) k.light(-48 + i * 12, 4, -124, WARM, 3.2);
      k.light(0, 140, 0, RED, 3);
    },
  });

  /* Колоннада Бернини на площади Святого Петра: два полукружия по 4 ряда тосканских колонн (всего 284 колонны и 88 пилонов),
     глубина колоннады ~13 м, высота колонн ~13 м, над антаблементом балюстрада со 140 статуями святых высотой 3,1 м.
     Дуги и высоты взяты по частям здания из OpenStreetMap (центры дуг, радиусы 70–83 м, антаблемент 15–17 м, кровля до 21 м).
     Источник: en.wikipedia.org/wiki/St._Peter%27s_Square. */
  MODELS.rome.push({
    id: 'colonnade', lat: 41.902229, lon: 12.457362, rot: 0,
    clear: [{ x: -6.9, z: 96.4, r: 3 }, { x: -11.7, z: -96.2, r: 3 }, { x: 20.1, z: 102.2, r: 3 }, { x: -38.7, z: 99.8, r: 3 }, { x: 32.9, z: 96.0, r: 3 }, { x: -70.6, z: 71.5, r: 3 }, { x: -78.0, z: 57.3, r: 3 }, { x: -61.7, z: 82.9, r: 3 }, { x: 61.5, z: 64.6, r: 3 }, { x: 44.4, z: 87.2, r: 3 }, { x: 4.9, z: 106.1, r: 3 }, { x: -50.9, z: 92.5, r: 3 }, { x: -25.4, z: 104.7, r: 3 }, { x: -10.9, z: 106.9, r: 3 }, { x: 54.4, z: 76.0, r: 3 }, { x: 0.5, z: -107.3, r: 3 }, { x: 15.7, z: -104.0, r: 3 }, { x: 29.3, z: -97.8, r: 3 }, { x: 51.1, z: -78.3, r: 3 }, { x: -53.9, z: -92.8, r: 3 }, { x: -28.2, z: -105.5, r: 3 }, { x: 57.3, z: -69.7, r: 3 }, { x: -41.5, z: -100.5, r: 3 }, { x: 41.3, z: -89.0, r: 3 }, { x: -64.2, z: -83.3, r: 3 }, { x: -14.6, z: -107.7, r: 3 }, { x: 66.5, z: 53.5, r: 3 }, { x: 61.6, z: -61.3, r: 3 }, { x: -73.2, z: -70.4, r: 3 }, { x: -81.4, z: -55.3, r: 3 }],
    build(k) {
      const tv = TRAV, tv2 = [0.78, 0.72, 0.60], rf = [0.60, 0.59, 0.56], dk = [0.30, 0.27, 0.23];
      const arcs = [{ cx: -6.7, cz: 30.5, b0: 102, b1: 256, mid: 180 }, { cx: -9.0, cz: -31.4, b0: 281, b1: 432, mid: 360 }];
      const Ri = 70, Ro = 83.4, Rm = (Ri + Ro) / 2, rows = k.q > 1 ? [71, 74.1, 79.3, 82.4] : k.q ? [71, 82.4] : [];
      for (const A of arcs) {
        const P = (b, r) => [A.cx + Math.sin(b * D2R) * r, A.cz - Math.cos(b * D2R) * r];
        const n = Math.round((A.b1 - A.b0) * D2R * Rm / 4.4), db = (A.b1 - A.b0) / n;
        const st = k.q > 1 ? 1 : k.q ? 2 : 3, Lo = 2 * Ro * Math.sin(st * db * D2R / 2) + 0.12;    // на низком качестве — длиннее куски
        for (let j = 0; j < n; j += st) {
          const bm = A.b0 + (j + Math.min(st, n - j) / 2) * db, c = P(bm, Rm), ci = P(bm, Ri + 0.4), co = P(bm, Ro - 0.4);
          k.box(Lo, 1.0, Ro - Ri + 2, c[0], 0, c[1], tv2, 5.2, bm);                       // ступени и стилобат
          k.box(Lo, 2.0, Ro - Ri, c[0], 15, c[1], tv, 5.3, bm);                           // антаблемент
          if (k.q > 1) k.box(Lo, 0.5, Ro - Ri + 0.6, c[0], 16.6, c[1], tv2, 5.3, bm);      // карниз
          k.box(Lo, 1.8, Ro - Ri - 6, c[0], 17.1, c[1], rf, 0.5, bm);                     // низкая кровля за балюстрадой
          for (const e of [ci, co]) k.box(Lo, 1.7, 0.6, e[0], 17.1, e[1], tv, 5.3, bm);    // балюстрады
          if (!k.q) { k.box(Lo, 14, 1.2, c[0], 1, c[1], dk, 0.5, bm); continue; }
        }
        // статуи святых над внутренней балюстрадой
        if (k.q) for (let j = 0; j < n; j += k.q > 1 ? 1 : 2) {
          const bm = A.b0 + (j + 0.5) * db, cs = P(bm, Ri + 0.5), sc = [0.92, 0.88, 0.78];
          k.box(0.9, 0.7, 0.9, cs[0], 18.8, cs[1], tv, 5.3, bm);
          k.box(0.8, 2.1, 0.55, cs[0], 19.5, cs[1], sc, 5.4, bm + (j % 3 - 1) * 20);
          k.box(0.42, 0.5, 0.45, cs[0], 21.6, cs[1], sc, 5.4, bm);
        }
        // колонны: радиальные ряды, у концов дуги — прямоугольные пилоны
        if (k.q) for (let j = 0; j <= n; j++) {
          const b = A.b0 + j * db, pier = j === 0 || j === n || j === n >> 1;
          for (const r of rows) {
            const q = P(b, r);
            if (pier) { k.box(1.8, 14, 1.8, q[0], 1, q[1], tv, 5.3, b); continue; }
            k.cyl(0.78, 0.68, 13.3, q[0], 1, q[1], tv, 5.3, 6, true);
            if (k.q > 1) k.box(1.9, 0.7, 1.9, q[0], 14.3, q[1], tv2, 5.3, b);
          }
        }
        // фронтоны: в середине полукружия (к площади) и на восточном конце
        const pm = P(A.mid, Ri - 1.2), pe = P(A.b0 === 102 ? A.b0 : A.b1, Rm);
        k.box(14, 15, 2.6, pm[0], 1, pm[1], tv, 5.3, A.mid);
        k.extrude([[-7.6, 0], [7.6, 0], [0, 3.4]], null, 2.8, tv, 5.3, k._mat(pm[0], 17, pm[1], A.mid));
        k.extrude([[-7.4, 0], [7.4, 0], [0, 3.3]], null, 2.4, tv, 5.3, k._mat(pe[0], 17, pe[1], (A.b0 === 102 ? A.b0 : A.b1) + 90));
        for (let i = 0; i < 5; i++) { const q = P(A.b0 + (i + 0.5) / 5 * (A.b1 - A.b0), Ri - 3); k.light(q[0], 9, q[1], WARM, 3.5); }
      }
    },
  });

  /* Пантеон. Ротонда: внутренний диаметр и высота 43,3 м, окулус 9 м; портик 33 × 15,5 м с 16 гранитными колоннами
     высотой 11,8 м (8 в первом ряду), фасад смотрит на север. Источник: en.wikipedia.org/wiki/Pantheon,_Rome. */
  MODELS.rome.push({
    id: 'pantheon', lm: 'pantheon', off: [-5, 5], rot: 0, clear: [{ x: 0, z: 0, r: 30 }, { x: 0, z: -40, r: 12 }],
    col: [{ r: 29, top: 44 }, { w: 34, d: 24, top: 23, z: -42 }],
    build(k) {
      const br = [0.80, 0.62, 0.46], mb = [0.88, 0.85, 0.78], gr = [0.60, 0.60, 0.60], ld = [0.62, 0.64, 0.66], dk = [0.12, 0.11, 0.11];
      k.cyl(28.5, 28.5, 22, 0, 0, 0, br, 5.2, 36);
      for (const y of [8.5, 14.8, 21.2]) k.cyl(29, 29, 0.9, 0, y, 0, mb, 5.3, 36);
      for (let i = 0; i < 7; i++) k.cyl(28.4 - i * 0.9, 28.4 - i * 0.9, 1.15, 0, 22 + i * 1.15, 0, i % 2 ? ld : [0.78, 0.76, 0.72], 5.1, 36);
      k.lathe([[22, 0], [21, 3.5], [18.5, 7.5], [14.5, 10.8], [9.5, 13.2], [4.6, 14.4], [4.6, 14.6]], 0, 29.4, 0, ld, 7.4, 36);
      k.cyl(4.6, 4.6, 0.3, 0, 43.8, 0, dk, 0.5, 18);
      // промежуточный блок и портик
      k.box(34, 31, 9, 0, 0, -31, br, 5.2); gable(k, 34, 6.5, 9.4, 0, 31, -31, mb, 5.3, 90);
      k.box(34, 1.6, 16, 0, 0, -43, mb, 5.2);
      const xs = []; for (let i = 0; i < 8; i++) xs.push(-14.4 + i * 4.11);
      for (const x of xs) { k.cyl(0.78, 0.68, 11.8, x, 1.6, -49.6, gr, 5.4, 10); k.box(1.9, 1.3, 1.9, x, 13.4, -49.6, mb, 5.3); }
      for (const x of [xs[0], xs[2], xs[5], xs[7]]) for (const z of [-45.4, -41.2]) { k.cyl(0.78, 0.68, 11.8, x, 1.6, z, gr, 5.4, 10); k.box(1.9, 1.3, 1.9, x, 13.4, z, mb, 5.3); }
      k.box(34, 3.4, 16, 0, 14.7, -43, mb, 5.3);
      k.box(20, 1.2, 0.3, 0, 15.8, -51.2, [0.42, 0.36, 0.28], 0.5);
      gable(k, 34.6, 7, 16.4, 0, 18.1, -43, mb, 5.3, 90);
      k.box(5, 8, 0.4, 0, 1.6, -35.8, [0.38, 0.30, 0.18], 7.2);
      for (const x of xs) k.light(x, 3, -51.5, WARM, 2.4);
    },
  });

  /* Алтарь Отечества (Витториано). Ширина 135 м, высота 70 м (81 м с квадригами), белый мрамор ботичино;
     изогнутая колоннада из 16 колонн высотой 15 м, по краям пропилеи с бронзовыми квадригами, конная статуя Виктора Эммануила II,
     Алтарь Отечества с Могилой Неизвестного солдата и большая лестница к площади Венеции.
     Источник: en.wikipedia.org/wiki/Victor_Emmanuel_II_Monument. Колоннада и пропилеи — по OpenStreetMap (фасад на север). */
  MODELS.rome.push({
    id: 'vittoriano', lm: 'vittoriano', off: [-2.5, 26.4], rot: 346, clear: 86,
    col: [{ w: 130, d: 60, top: 52, z: 18 }, { w: 100, d: 20, top: 22, z: -24 }, { w: 80, d: 22, top: 12, z: -44 }, { r: 9, top: 66, x: -49, z: -3 }, { r: 9, top: 66, x: 49, z: -3 }],
    build(k) {
      const mb = MARBLE, mb2 = [0.88, 0.87, 0.83], bz = [0.66, 0.56, 0.32], bd = [0.30, 0.31, 0.25], dk = [0.20, 0.20, 0.22], gd = [0.88, 0.70, 0.30];
      k.box(132, 30, 26, 0, 0, -1, mb, 5.2); k.box(134, 30, 40, 0, 0, 30, mb2, 5.2);
      k.box(136, 1.5, 68, 0, 30, 15, mb2, 5.2);
      k.box(100, 22, 20, 0, 0, -24, mb, 5.2); k.box(80, 12, 22, 0, 0, -45, mb, 5.2);
      for (let i = 0; i < 6; i++) k.box(56 - i * 1.5, 2, 5, 0, 10 - i * 2, -58.5 - i * 5, mb, 5.1);
      for (const sx of [-1, 1]) for (let i = 0; i < 6; i++) k.box(10, 2, 4.5, sx * (45 + i * 0), 20 - i * 2, -36 - i * 4.5, mb, 5.1);
      // Алтарь Отечества
      k.box(32, 10, 2, 0, 12, -34.5, mb, 5.3);
      k.box(7, 7, 0.4, 0, 13, -35.6, gd, 7.2); k.box(1.6, 5, 1, 0, 13.2, -36, [0.97, 0.96, 0.92], 5.5);
      k.light(-3, 13, -36.5, [1, 0.6, 0.3], 2.2); k.light(3, 13, -36.5, [1, 0.6, 0.3], 2.2);
      // конная статуя
      k.box(8, 7, 13, 0, 22, -24, mb, 5.3);
      k.box(2.8, 3.4, 8, 0, 31, -24, bd, 7.3); for (const p of [[-0.9, -27], [0.9, -27], [-0.9, -21], [0.9, -21]]) k.box(0.7, 2.2, 0.7, p[0], 29, p[1], bd, 7.3);
      k.beam([0, 33.5, -27.5], [0, 37, -30], 1.4, bd, 7.3); k.box(1.6, 4, 1.4, 0, 34, -23.5, bd, 7.3); k.sphere(0.7, 0, 38.6, -23.5, bd, 7.3);
      // вогнутая колоннада
      const zc = (x) => -100 + Math.sqrt(100 * 100 - x * x);
      for (let i = 0; i < 16; i++) { const x = -40 + i * 80 / 15, z = zc(x) - 2; k.cyl(1.05, 0.95, 15, x, 31.5, z, mb, 5.4, 10); k.box(2.6, 1.2, 2.6, x, 46.5, z, mb2, 5.4); k.box(1.2, 3.4, 1.0, x, 53.6, z, [0.97, 0.96, 0.92], 5.5); }
      const nseg = 10;
      for (let i = 0; i < nseg; i++) {
        const xa = -42 + i * 84 / nseg, xb = xa + 84 / nseg, za = zc(xa), zb = zc(xb), xm = (xa + xb) / 2, zm = (za + zb) / 2, L = Math.hypot(xb - xa, zb - za), ry = Math.atan2(zb - za, xb - xa) / D2R;
        k.add(new THREE.BoxGeometry(L + 0.2, 15, 2), mb2, 4.4, k._mat(xm, 39, zm + 4, ry));
        k.add(new THREE.BoxGeometry(L + 0.3, 3.4, 9), mb, 5.4, k._mat(xm, 48.4, zm + 1, ry));
        k.add(new THREE.BoxGeometry(L + 0.3, 3.4, 7), mb, 5.4, k._mat(xm, 51.8, zm + 1.5, ry));
      }
      // пропилеи с квадригами и крылатыми Викториями
      for (const sx of [-1, 1]) {
        const x = sx * 49, z = -3;
        k.box(18, 23, 18, x, 31.5, z, mb, 5.4);
        for (let i = 0; i < 4; i++) k.cyl(1.0, 0.9, 15, x - 6 + i * 4, 31.5, z - 10, mb, 5.4, 10);
        k.box(19, 3.4, 20, x, 46.5, z - 1, mb, 5.4); gable(k, 19, 4, 4, x, 49.9, z - 9, mb, 5.4, 90);
        k.box(19, 3, 19, x, 54.5, z, mb2, 5.4);
        k.box(9, 2, 5, x, 57.5, z, mb, 5.4);
        k.box(2.6, 2.4, 2.4, x, 59.5, z + 0.8, bz, 7.2);
        for (let h = 0; h < 4; h++) { const hx = x - 2.7 + h * 1.8; k.box(0.8, 1.6, 3.2, hx, 61, z - 1.6, bz, 7.2); k.beam([hx, 62.3, z - 3], [hx, 64, z - 3.8], 0.6, bz, 7.2); for (const lz of [-0.4, -2.8]) k.box(0.3, 1.8, 0.3, hx, 59.4, z + lz, bz, 7.2); }
        k.box(0.9, 3.4, 0.9, x, 61.9, z + 1, bz, 7.2); k.beam([x - 2.6, 63, z + 1.4], [x - 0.3, 65, z + 1.2], 0.4, bz, 7.2); k.beam([x + 2.6, 63, z + 1.4], [x + 0.3, 65, z + 1.2], 0.4, bz, 7.2);
        k.light(x, 56, z - 10, WARM, 3);
      }
      // фонтаны «Адриатика» и «Тирренское море»
      for (const sx of [-1, 1]) { k.box(20, 1.4, 8, sx * 55, 0, -70, mb, 5.2); k.box(18, 0.2, 6.5, sx * 55, 1.3, -70, [0.30, 0.66, 0.74], 6.1); k.box(3, 5, 2.4, sx * 55, 1.4, -68.5, mb, 5.5); }
      for (let i = 0; i < 16; i++) { const x = -40 + i * 80 / 15; k.light(x, 33, zc(x) - 4, WARM, 2.6); }
      for (let i = 0; i < 9; i++) k.light(-48 + i * 12, 2, -62, WARM, 3);
    },
  });

  /* Замок Святого Ангела (мавзолей Адриана). Цилиндр диаметром 64 м на квадратной ограде с бастионами,
     папские покои наверху и бронзовая статуя архангела Михаила (1753) на вершине ~48 м.
     Источник: en.wikipedia.org/wiki/Castel_Sant%27Angelo. Размеры барабана и ограды — по OpenStreetMap. */
  MODELS.rome.push({
    id: 'angelo', lm: 'angelo', off: [5, 7], rot: -6, clear: 40,
    col: [{ r: 33, top: 31 }, { w: 30, d: 34, top: 42 }, { r: 3, top: 55 }],
    build(k) {
      const st = [0.80, 0.68, 0.52], st2 = [0.74, 0.62, 0.48], wl = [0.86, 0.74, 0.58], rf = [0.66, 0.36, 0.26], bz = [0.38, 0.50, 0.42];
      for (const e of [[0, -57, 118, 4], [0, 57, 118, 4], [-61, 0, 4, 110], [61, 0, 4, 110]]) { k.box(e[2], 15, e[3], e[0], 0, e[1], st2, 5.2); }
      k.cyl(32.5, 32, 31, 0, 0, 0, st, 5.2, 36);
      k.cyl(33.2, 33.2, 1.2, 0, 20, 0, st2, 5.3, 36);
      const nm = k.q ? 48 : 24; for (let i = 0; i < nm; i++) { const a = i / nm * Math.PI * 2; k.box(2.2, 1.6, 1.2, Math.cos(a) * 32.2, 31, Math.sin(a) * 32.2, st, 5.3, 90 + a / D2R); }
      k.box(28, 11, 30, 0, 31, 2, wl, 4.3); gable(k, 28.6, 4, 30.6, 0, 42, 2, rf, 0.5);
      k.box(14, 6, 12, 0, 31, -14, wl, 4.4);
      k.box(9, 6, 9, 0, 42, -6, wl, 4.5); k.box(10, 0.6, 10, 0, 48, -6, st2, 5.3);
      // архангел Михаил с мечом
      const ax = 0, az = -6, ay = 48.6;
      k.box(1.4, 3.6, 1.0, ax, ay + 0.4, az, bz, 7.3); k.cyl(0.9, 0.5, 1.4, ax, ay, az, bz, 7.3, 8); k.sphere(0.55, ax, ay + 4.5, az, bz, 7.3);
      for (const s of [-1, 1]) { k.beam([ax + s * 0.6, ay + 3.6, az + 0.5], [ax + s * 2.6, ay + 6.2, az + 1.4], 0.25, bz, 7.3, 1.6); k.beam([ax + s * 2.6, ay + 6.2, az + 1.4], [ax + s * 2.2, ay + 2.4, az + 1.6], 0.25, bz, 7.3, 1.4); }
      k.beam([ax + 0.7, ay + 3.2, az - 0.4], [ax + 2.2, ay + 4.8, az - 1.4], 0.16, bz, 7.3);
      for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; k.light(Math.cos(a) * 34, 3, Math.sin(a) * 34, WARM, 3); }
      k.light(ax, ay + 6, az, WARM, 3);
    },
  });

  /* Фонтан Треви. Высота 26,3 м, ширина 49,15 м, у стены палаццо Поли: центральная ниша с Океаном на колеснице-раковине,
     морские кони, скалы-«шольера», бассейн. Источник: en.wikipedia.org/wiki/Trevi_Fountain.
     Палаццо есть на карте; фасад фонтана — на его южной стене (ось палаццо 71° по OpenStreetMap). */
  MODELS.rome.push({
    id: 'trevi', lm: 'trevi', off: [-9, -17], rot: 161,
    col: [{ w: 50, d: 5, top: 30, z: 1.5 }],
    build(k) {
      const tv = [0.90, 0.86, 0.76], tv2 = [0.80, 0.76, 0.68], mb = [0.97, 0.96, 0.92], wt = [0.30, 0.74, 0.80], dk = [0.25, 0.22, 0.18];
      k.box(49, 26, 3, 0, 0, 1.5, tv, 5.2);
      for (const x of [-7, -3.4, 3.4, 7]) k.cyl(0.85, 0.8, 17, x, 3, -0.6, tv, 5.4, 10);
      for (const x of [-20, -13, 13, 20]) k.box(1.6, 17, 0.8, x, 3, -0.2, tv, 5.4);
      k.box(49.6, 2.4, 4, 0, 20, 1.2, tv2, 5.3); k.box(26, 5, 2, 0, 22.4, 0, tv, 5.3);
      k.box(18, 1.2, 0.3, 0, 23.6, -1.1, dk, 0.5);
      for (const x of [-9, -3, 3, 9]) k.box(1.2, 3.2, 1.2, x, 27.4, 0.5, mb, 5.5);
      k.box(5, 3, 1.4, 0, 27.4, 0.5, mb, 5.5);
      // центральная арка-ниша с Океаном и боковые ниши со статуями
      k.box(7, 16, 0.4, 0, 3, -0.3, [0.42, 0.40, 0.36], 0.5);
      k.box(1.8, 5, 1.4, 0, 5.4, -1.6, mb, 5.5); k.sphere(0.6, 0, 11, -1.6, mb, 5.5);
      for (const x of [-11, 11]) { k.box(3, 6, 0.4, x, 6, -0.2, [0.44, 0.42, 0.38], 0.5); k.box(1.2, 3.6, 1, x, 6.4, -0.9, mb, 5.5); }
      // скалы, колесница-раковина, морские кони, тритоны
      const rk = [[-18, 2.4, 5, 4], [-11, 3.2, 7, 6], [-4, 4, 5, 5], [4, 4, 5, 5], [11, 3.2, 7, 6], [18, 2.4, 5, 4], [0, 2, 16, 8]];
      rk.forEach((r, i) => k.add(new THREE.BoxGeometry(r[2], r[1], r[3]), tv2, 5.2, k._mat(r[0], r[1] / 2, -2.5 - (i === 6 ? 3 : 0), (i * 37) % 23 - 11)));
      k.sphere(1.6, 0, 3, -6.5, mb, 5.5, 1.4, 0.6, 1);
      for (const s of [-1, 1]) { k.box(1.2, 1.8, 3.4, s * 3.6, 2.4, -8, mb, 5.5); k.beam([s * 3.6, 3.6, -9.4], [s * 3.6, 5.2, -10.4], 0.8, mb, 5.5); k.box(0.9, 2.6, 0.9, s * 6.8, 3.4, -6, mb, 5.5); }
      // бассейн
      const pool = []; for (let i = 0; i <= 14; i++) { const u = i / 14 * Math.PI; pool.push([Math.cos(u) * 24, -2 - Math.sin(u) * 19]); }
      k.polyPrism(pool, 0, 0.5, tv2, 0.5, wt, 6.1);
      const rim = []; for (let i = 0; i <= 14; i++) { const u = i / 14 * Math.PI; rim.push([Math.cos(u) * 24.8, -2 - Math.sin(u) * 19.8]); }
      for (let i = 0; i < 14; i++) k.beam([rim[i][0], 0.5, rim[i][1]], [rim[i + 1][0], 0.5, rim[i + 1][1]], 1.0, tv, 5.2);
      for (let i = 0; i < 7; i++) k.light(-15 + i * 5, 0.8, -6 - Math.sin(i / 6 * Math.PI) * 6, [0.5, 0.9, 1.0], 2.2);
      for (const x of [-12, 0, 12]) k.light(x, 14, -3, WARM, 3);
    },
  });

  /* ====================== СИДНЕЙ ====================== */
  /* Оболочка-«парус» Оперного театра в осях зала: s — поперёк зала, t — вдоль (к северу), y — вверх.
     S: tb — задняя точка гребня, tm — линия «ног», tt — острие, w — полуширина у ног, H — высота острия, dir: +1 раскрыт к северу, −1 к югу.
     Половина паруса — веер «рёбер» от ноги к гребню (как у настоящих оболочек, вырезанных из одной сферы). */
  function operaShell(k, F, S, y0, cols, glass) {
    const nV = k.q === 2 ? 14 : k.q ? 10 : 7, nS = k.q ? 8 : 5;
    const crest = (v) => { const tt = lerp(S.tb, S.tt, v); return [0, y0 + (S.H - y0) * (1 - Math.pow(1 - v, 2.2)), tt]; };
    const rib = (sd, v, u) => {
      const C = crest(v), f = [sd * S.w, y0, S.tm];
      const L = Math.hypot(C[0] - f[0], C[1] - f[1], C[2] - f[2]), b = Math.sin(u * Math.PI) * L * 0.11;
      const ny = 0.9 * v, nl = Math.hypot(1, ny);
      return [lerp(f[0], C[0], u) + sd * b / nl, lerp(f[1], C[1], u) + ny * b / nl, lerp(f[2], C[2], u)];
    };
    const away = F(0, y0 - 8, (S.tb + S.tm) / 2);
    for (const sd of [-1, 1]) for (let i = 0; i < nV; i++) {
      const v0 = i / nV, v1 = (i + 1) / nV, c = cols[i % 2];
      for (let j = 0; j < nS; j++) {
        const u0 = j / nS, u1 = (j + 1) / nS;
        const a = F(...rib(sd, v0, u0)), b = F(...rib(sd, v1, u0)), cc = F(...rib(sd, v1, u1)), d = F(...rib(sd, v0, u1));
        if (j === 0) k.tri(a, cc, d, c, 5.6, away); else k.quad(a, b, cc, d, c, 5.6, away);
      }
    }
    // остеклённый «рот» паруса (бронзовое стекло, ночью светится)
    if (glass) {
      const m0 = F(0, y0, S.tm - S.dir * 2);
      for (const sd of [-1, 1]) for (let j = 0; j < nS; j++) k.tri(m0, F(...rib(sd, 1, j / nS)), F(...rib(sd, 1, (j + 1) / nS)), glass, 7.6, F(0, y0 + 10, S.tm - S.dir * 30));
    }
  }

  /* Оперный театр. Самая высокая оболочка — 67 м над водой, здание 183 × 120 м, оболочки — части сферы радиусом 75,2 м,
     покрыты 1 млн глянцевых белых и матовых кремовых плиток (шевронами). Источник: en.wikipedia.org/wiki/Sydney_Opera_House.
     Два зала (Концертный — западный, побольше; Оперный — восточный) расходятся к северу; высоты и места оболочек — по контурам
     OpenStreetMap и заглушкам сборки данных (они убираются). Ресторан «Беннелонг» — малые оболочки на юго-западе. */
  MODELS.sydney.push({
    id: 'opera', lm: 'opera', rot: 0, clear: [{ x: 0, z: 5, r: 105 }],
    col: [{ w: 134, d: 128, top: 11 }, { r: 24, top: 64, x: -38, z: -12 }, { r: 20, top: 50, x: -43, z: -40 }, { r: 18, top: 42, x: -31, z: 26 },
      { r: 22, top: 56, x: 37, z: -6 }, { r: 18, top: 44, x: 42, z: -33 }, { r: 16, top: 38, x: 31, z: 28 }, { r: 10, top: 24, x: -36, z: 83 }],
    build(k) {
      const pod = [0.74, 0.64, 0.57], pod2 = [0.66, 0.56, 0.50], wt = [0.97, 0.97, 0.95], cr = [0.90, 0.88, 0.81], gl = [0.26, 0.28, 0.30], y0 = 11;
      // подиум из «гранитных» плит и Монументальная лестница на юге
      k.polyPrism([[-64, 44], [-70, -18], [-60, -60], [-24, -74], [22, -72], [58, -58], [68, -16], [64, 44], [46, 62], [-26, 62], [-44, 52]], 0, y0, pod, 5.1, pod2, 0.5);
      for (let i = 0; i < 9; i++) k.box(70, y0 - i * 1.2, 3.6, 11, 0, 63.8 + i * 3.6, i % 2 ? pod : pod2, 5.1);
      k.box(30, 4, 26, -38, 0, 80, pod, 5.1);
      const hall = (cx, cz, b, sc, list) => {
        const s = Math.sin(b * D2R), c = Math.cos(b * D2R);
        const F = (x, y, t) => [cx + x * c + t * s, y, cz + x * s - t * c];
        k.add(new THREE.BoxGeometry(34 * sc, 8, 96 * sc), pod2, 4.2, k._mat(cx, y0 + 4, cz, b));
        for (const S of list) operaShell(k, F, { tb: S[0] * sc, tm: S[1] * sc, tt: S[2] * sc, w: S[3] * sc, H: S[4], dir: S[1] > S[0] ? 1 : -1 }, y0, [wt, cr], gl);
        for (const t of [-40, -10, 20, 45]) for (const sd of [-1, 1]) k.light(...F(sd * 28 * sc, 3, t * sc), WARM, 3.2);
      };
      // [задняя точка гребня, ноги, острие, полуширина, высота]
      hall(-36.9, -8.7, 350, 1.0, [[-8, -36, -40, 21, 44], [-22, 10, 15, 24, 67], [0, 30, 35, 22, 54], [20, 46, 50, 19, 41]]);
      hall(37.0, -3.2, 10, 0.9, [[-8, -36, -40, 20, 40], [-22, 10, 15, 23, 58], [0, 30, 35, 21, 48], [20, 46, 50, 18, 38]]);
      // ресторан «Беннелонг»
      const F2 = (x, y, t) => [-36 + x, y, 83 - t];
      operaShell(k, F2, { tb: 10, tm: -8, tt: -10, w: 10, H: 24, dir: -1 }, 4, [wt, cr], gl);
      operaShell(k, F2, { tb: -2, tm: 12, tt: 14, w: 8, H: 18, dir: 1 }, 4, [wt, cr], gl);
      k.light(-36, 26, 76, WHITE, 2.5);
    },
  });

  /* Мост Харбор-Бридж. Стальная арка пролётом 503 м, верх арки 134 м над водой, полотно шириной 49 м на высоте ~50 м,
     четыре гранитных пилона по 89 м, длина с подходами 1149 м. Источник: en.wikipedia.org/wiki/Sydney_Harbour_Bridge.
     Ось (27,7°) и места пилонов — по OpenStreetMap; мосты OSM в этом коридоре заменяются моделью. */
  MODELS.sydney.push({
    id: 'harbour', lm: 'bridge', off: [-11.6, -2], rot: -62.3, bridge: { half: 700, cross: 45 },
    clear: [{ x: -142.4 + 11.6, z: 247.5 + 2, r: 42 }, { x: 119.2 + 11.6, z: -251.4 + 2, r: 42 }],
    col: [{ w: 30, d: 90, top: 89, x: -281.5 }, { w: 30, d: 90, top: 89, x: 281.5 }, { w: 520, d: 34, top: 134, min: 112 }, { w: 1250, d: 50, top: 55, min: 46 },
      { w: 90, d: 34, top: 110, min: 50, x: -150 }, { w: 90, d: 34, top: 110, min: 50, x: 150 }],
    build(k) {
      const stl = [0.56, 0.59, 0.60], stl2 = [0.48, 0.51, 0.52], gr = [0.76, 0.73, 0.66], gr2 = [0.68, 0.65, 0.58], asp = [0.24, 0.24, 0.25];
      const S = 251.5, PX = 281.5, DY = 52, END = 650;
      const yT = (x) => 134 - 72 * (x / S) * (x / S), yB = (x) => 5 + 111 * (1 - (x / S) * (x / S));
      const hy = (x) => { const a = Math.abs(x); if (a <= PX + 20) return DY; const t = clamp01((a - PX - 20) / (END - PX - 20)); return lerp(DY, 1, t * t * (3 - 2 * t)); };
      // полотно: 8 полос и 2 пути + боковые балки
      const st = END * 2 / (k.q ? 40 : 24);
      for (let x = -END; x < END - 0.1; x += st) {
        const x2 = Math.min(END, x + st);
        k.beam([x, hy(x) - 2, 0], [x2, hy(x2) - 2, 0], 4, stl2, 5.2, 49);
        k.beam([x, hy(x) + 0.05, 0], [x2, hy(x2) + 0.05, 0], 0.3, asp, 0.5, 47);
        for (const sd of [-1, 1]) k.beam([x, hy(x) + 0.6, sd * 24.2], [x2, hy(x2) + 0.6, sd * 24.2], 1.2, stl, 5.2, 0.4);
      }
      for (let x = PX + 60; x < END - 30; x += 55) for (const s of [-1, 1]) { const h = hy(s * x) - 4; if (h > 3) k.box(9, h, 40, s * x, 0, 0, gr, 5.2); }
      // арка: две фермы на расстоянии 30 м
      const N = k.q === 2 ? 28 : k.q ? 20 : 14;
      for (const zs of [-15, 15]) {
        const T = [], B = [];
        for (let i = 0; i <= N; i++) { const x = -S + 2 * S * i / N; T.push([x, yT(x), zs]); B.push([x, yB(x), zs]); }
        k.path(T, 3.4, stl, 5.3); k.path(B, 4.4, stl, 5.3);
        for (let i = 0; i <= N; i++) {
          k.beam(T[i], B[i], 1.6, stl2, 5.2);
          if (i < N) k.beam(i < N / 2 ? B[i] : T[i], i < N / 2 ? T[i + 1] : B[i + 1], 1.4, stl2, 5.2);
          // подвески к полотну и стойки под ним
          const x = T[i][0], yb = yB(x);
          if (Math.abs(x) < S - 4) { if (yb > DY + 2) k.beam([x, DY, zs], [x, yb, zs], 0.9, stl2, 5.2); else if (yb < DY - 3) k.beam([x, yb, zs], [x, DY - 4, zs], 1.6, stl2, 5.2); }
          if (k.q && i % 2 === 0) k.light(x, yT(x) + 2.2, zs, WHITE, 1.6);
        }
      }
      // связи между фермами
      for (let i = 0; i < N; i++) {
        const x0 = -S + 2 * S * i / N, x1 = -S + 2 * S * (i + 1) / N;
        k.beam([x0, yT(x0), -15], [x1, yT(x1), 15], 0.9, stl2, 5.2); k.beam([x0, yT(x0), 15], [x1, yT(x1), -15], 0.9, stl2, 5.2);
        if (yB(x0) > DY + 8) k.beam([x0, yB(x0), -15], [x0, yB(x0), 15], 1.2, stl2, 5.2);
      }
      k.box(2, 0.6, 30, 0, 134, 0, stl, 5.3);
      for (const zf of [-6, 6]) { k.box(0.4, 9, 0.4, 0, 134.6, zf, [0.9, 0.9, 0.9], 5.1); k.box(0.1, 3, 5, 0, 140.5, zf + 2.5, zf < 0 ? [0.12, 0.22, 0.62] : [0.9, 0.75, 0.15], 6.1); }
      k.light(0, 144, -6, RED, 4); k.light(0, 144, 6, RED, 4);
      // пилоны: по два гранитных столба с уступчатым верхом, внизу — устои с арочным проездом
      for (const s of [-1, 1]) {
        const x = s * PX;
        archPanel(k, 46, 40, 26, 22, 26, gr2, 5.2, k._mat(x, 0, 0, 90));
        for (const sd of [-1, 1]) {
          const z = sd * 33;
          k.box(28, 74, 18, x, 0, z, gr, 5.3); k.box(29, 1.5, 19, x, 70, z, gr2, 5.3);
          k.box(24, 10, 15, x, 74, z, gr, 5.3); k.box(18, 5, 11, x, 84, z, gr, 5.3);
          for (let i = 0; i < 4; i++) k.box(0.4, 3.6, 2.2, x - 6 + i * 4, 77, z + sd * 7.6, [0.20, 0.20, 0.22], 0.5);
          k.light(x, 90, z, RED, 3.2);
          for (const ex of [-14, 14]) k.light(x + ex, 40, z + sd * 9.5, WARM, 2.6);
        }
      }
    },
  });

  /* Сиднейская телебашня (Сидней-Тауэр). Высота 309 м, золотистая «корзина»-турель на ~250–270 м со смотровой площадкой,
     ствол окружён 56 стальными тросами-гиперболоидом, башня стоит на торговом центре. Источник: en.wikipedia.org/wiki/Sydney_Tower. */
  MODELS.sydney.push({
    id: 'tower', lm: 'tower', off: [4.4, 5], rot: 0, clear: [{ x: 0, z: 0, r: 17, minTop: 120 }],
    col: [{ r: 5, top: 232 }, { r: 15, top: 272, min: 228 }, { r: 2, top: 309 }],
    build(k) {
      const cn = [0.82, 0.82, 0.80], gd = [0.92, 0.72, 0.32], gl = [0.22, 0.26, 0.30], wh = [0.92, 0.92, 0.92];
      k.cyl(3.4, 3.0, 232, 0, 0, 0, cn, 5.2, 12);
      const nc = k.q ? 28 : 14;
      for (let i = 0; i < nc; i++) { const a = i / nc * Math.PI * 2, b = a + Math.PI * 0.62; k.beam([Math.cos(a) * 11, 40, Math.sin(a) * 11], [Math.cos(b) * 7.5, 228, Math.sin(b) * 7.5], 0.35, wh, 7.3); }
      k.cyl(12, 12, 1.5, 0, 38.5, 0, cn, 5.2, 16);
      k.lathe([[3.4, 0], [9, 4], [13.5, 9], [14.6, 13]], 0, 228, 0, gd, 7.2, 24);
      k.cyl(14.6, 14.6, 5, 0, 241, 0, gl, 8.4, 24);
      k.cyl(14.8, 14.8, 1.2, 0, 246, 0, gd, 7.2, 24);
      k.cyl(14.6, 14.6, 7, 0, 247.2, 0, gl, 8.4, 24);
      k.lathe([[14.8, 0], [14.8, 6], [13, 10], [9, 13], [6, 14]], 0, 254.2, 0, gd, 7.2, 24);
      k.cyl(5.5, 5, 8, 0, 268, 0, gd, 7.2, 12);
      k.cyl(1.6, 0.4, 33, 0, 276, 0, wh, 7.4, 8);
      for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; k.light(Math.cos(a) * 15.2, 249, Math.sin(a) * 15.2, WARM, 2.4); }
      k.light(0, 310, 0, RED, 5); k.light(0, 276, 5.6, RED, 3); k.light(0, 276, -5.6, RED, 3);
    },
  });

  /* Луна-парк (1935): вход — огромное улыбающееся лицо шириной ~9–10 м между двумя башнями по 36 м (копии башен 1935 г.).
     Источник: Luna Park — Entrance Face and Towers, NSW State Heritage Inventory; en.wikipedia.org/wiki/Luna_Park_Sydney. Вход смотрит на юг, к гавани. */
  MODELS.sydney.push({
    id: 'luna', lm: 'luna', off: [28, 100], rot: 200, clear: [{ x: 0, z: 0, r: 14 }, { x: 11.7, z: 27.6, r: 5 }],
    col: [{ w: 34, d: 10, top: 36 }],
    build(k) {
      const sk = [0.99, 0.86, 0.66], rd = [0.86, 0.12, 0.12], yl = [0.98, 0.80, 0.22], bl = [0.20, 0.45, 0.85], wh = [0.97, 0.97, 0.95], dk = [0.08, 0.08, 0.10], cr = [0.96, 0.90, 0.76];
      // лицо: щёки, глаза, брови, нос, рот-вход с зубами, корона
      k.sphere(7, 0, 8, 0, sk, 5.5, 1, 1.15, 0.45, 18);
      for (const s of [-1, 1]) {
        k.sphere(1.9, s * 3.4, 8.3, -2.2, wh, 5.5, 1, 1.25, 0.35, 10);
        k.sphere(0.9, s * 3.3, 8.3, -2.8, bl, 5.5, 1, 1.1, 0.3, 8); k.sphere(0.45, s * 3.3, 8.3, -3.1, dk, 5.5, 1, 1, 0.3, 6);
        k.beam([s * 1.6, 11.5, -2.2], [s * 5, 11.2, -1.5], 0.6, [0.35, 0.18, 0.08], 5.5, 0.4);
        k.sphere(1.6, s * 4.6, 5.6, -2, [0.96, 0.52, 0.48], 5.5, 1, 0.8, 0.3, 8);
      }
      k.sphere(1.1, 0, 6.9, -3.1, sk, 5.5, 0.9, 1.3, 0.8, 8);
      k.sphere(4, 0, 3.4, -1.8, rd, 5.5, 1.2, 0.85, 0.45, 14);
      k.box(5.4, 3.2, 1.2, 0, 1.6, -3.1, dk, 0.5);
      for (let i = 0; i < 6; i++) k.box(0.8, 0.8, 0.3, -2.2 + i * 0.88, 4.3, -3.6, wh, 5.5);
      for (let i = 0; i < 9; i++) { const a = (i / 8 - 0.5) * 2.1; k.prism(4, 1.0, 0.1, 3.4, Math.sin(a) * 6.4, 14.2 + Math.cos(a) * 1.5, 0, i % 2 ? yl : rd, 5.5); }
      // две башни: уступы, полосы, ажурный верх со шпилем
      for (const s of [-1, 1]) {
        const x = s * 12.5;
        k.box(6, 22, 6, x, 0, 0, cr, 5.3);
        for (const y of [6, 12, 18]) k.box(6.4, 0.9, 6.4, x, y, 0, s > 0 ? rd : bl, 5.4);
        k.box(4.6, 6, 4.6, x, 22, 0, cr, 5.3); k.box(5, 0.8, 5, x, 28, 0, yl, 5.4);
        for (const ex of [-1, 1]) for (const ez of [-1, 1]) k.beam([x + ex * 2, 28.8, ez * 2], [x, 34, 0], 0.3, yl, 7.2);
        k.cyl(0.25, 0.05, 3, x, 33.5, 0, yl, 7.2, 6);
        for (let i = 0; i < 6; i++) k.light(x - 3.3 * (i % 2 ? 1 : -1), 4 + i * 4, -3.2, [1, 0.85, 0.4], 1.6);
        k.light(x, 36.6, 0, RED, 2.5);
      }
      k.box(31, 1.2, 4, 0, 18, 1.5, cr, 5.3);
      for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2; k.light(Math.cos(a) * 7.4, 8 + Math.sin(a) * 8.4, -1, i % 2 ? [1, 0.3, 0.4] : [1, 0.9, 0.4], 1.8); }
    },
  });
  /* колесо обозрения Луна-парка (~40 м) */
  MODELS.sydney.push({
    id: 'lunawheel', lm: 'luna', off: [-18, 52], rot: 170, clear: 22,
    col: [{ w: 44, d: 8, top: 41 }],
    build(k, c) {
      k.box(16, 2, 8, 0, 0, 0, [0.85, 0.85, 0.82], 5.1);
      return ferris(k, c, { R: 18, hy: 21.5, n: 16, leg: 10, tilt: 5, axle: 2.2, w: 0.9, legW: 0.9, cab: [[0.95, 0.25, 0.2], [0.98, 0.8, 0.2], [0.25, 0.5, 0.95], [0.3, 0.8, 0.4]], cabR: 1.1, cabOff: 1.6, speed: 0.08, lights: 24, lcol: [[1, 0.3, 0.5], [1, 0.9, 0.4], [0.4, 0.7, 1]] });
    },
  });

  /* ====================== ПАСХАЛКИ ======================
     Маленькие спрятанные сюрпризы: пролети рядом — и находка засчитается.
     Контракт для меню и дополнений: window.EasterEggs = [{ id, city, x, z, y, r, name, hint, night }]
     (x, z — метры мира, y — высота, r — радиус находки); при первом пролёте ближе r — событие window 'ng:egg'
     с detail { id, city, name }. Описание: { id, lm | lat+lon, off, rot, y, r, night, name, hint, build(k, c) → { update(dt, t, g) } }. */
  const EGGS = { nyc: [], moscow: [], spb: [], paris: [], london: [], tokyo: [], dubai: [], istanbul: [], rome: [], sydney: [] };
  const egg = (city, d) => EGGS[city].push(d);
  const BLK = [0.06, 0.06, 0.07], WHT = [0.97, 0.97, 0.96];
  /* глазки-бусинки: пара шариков с бликом */
  function eyes(k, x, y, z, dx, r) { for (const s of [-1, 1]) { k.sphere(r, x + s * dx, y, z, BLK, 0.5, 1, 1, 1, 6); k.sphere(r * 0.35, x + s * dx - r * 0.3, y + r * 0.4, z - r * 0.8, WHT, 6.1, 1, 1, 1, 4); } }

  /* Нью-Йорк: кит в Гудзоне — всплывает и пускает фонтан */
  egg('nyc', {
    id: 'nyc_whale', lat: 40.7745, lon: -74.0085, rot: 200, y: 0, r: 220, name: 'Кит в Гудзоне', hint: 'В широкой реке у Манхэттена кто-то пускает фонтан',
    build(k, c) {
      const bl = [0.22, 0.30, 0.40], bel = [0.80, 0.82, 0.84];
      k.sphere(5, 0, 0, 0, bl, 5.2, 1, 0.8, 3.2, 14); k.sphere(4, 0, -1.2, -2, bel, 5.2, 0.9, 0.5, 2.6, 10);
      for (const s of [-1, 1]) k.sphere(1.2, s * 4.6, -1, -6, bl, 5.2, 2.6, 0.3, 1, 6);
      k.beam([0, 0, 15], [0, 2.5, 19], 1.4, bl, 5.2, 1.6);
      for (const s of [-1, 1]) k.sphere(1.6, s * 2.8, 3, 20, bl, 5.2, 2.2, 0.35, 1, 8);
      eyes(k, 0, 1.2, -13.5, 3.2, 0.5);
      const sp = c.part();
      for (let i = 0; i < 6; i++) sp.sphere(1.2 + i * 0.35, Math.sin(i * 2.1) * 0.8, 4 + i * 1.6, -9 + Math.cos(i * 1.7) * 0.6, [0.92, 0.96, 1.0], 6.1, 1, 1, 1, 6);
      const spout = c.add(sp);
      return { update(dt, t, g) { const ph = (t % 14) / 14, up = ph < 0.55 ? Math.sin(ph / 0.55 * Math.PI) : 0; g.position.y = g.userData.y0 - 5 + up * 5.6; g.rotation.x = (ph < 0.55 ? -0.06 : 0.1); if (spout) { spout.visible = up > 0.75; spout.scale.y = 0.6 + up * 0.6; } } };
    },
  });
  /* Нью-Йорк: полосатый воздушный шар над Центральным парком */
  egg('nyc', {
    id: 'nyc_balloon', lat: 40.7812, lon: -73.9665, y: 260, r: 170, name: 'Воздушный шар над Центральным парком', hint: 'Над большим парком висит что-то круглое и полосатое',
    build(k) {
      const cs = [[0.95, 0.25, 0.25], [0.98, 0.85, 0.2], [0.25, 0.6, 0.95], [0.3, 0.8, 0.4]];
      const prof = [[0.5, 0], [3, 2], [7, 6], [9.5, 11], [10, 15], [9.2, 19], [6.8, 22.5], [3.4, 24.4], [0.3, 25]];
      const n = k.q ? 16 : 10;
      for (let i = 0; i < n; i++) {
        const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2;
        for (let j = 0; j < prof.length - 1; j++) { const p = prof[j], q = prof[j + 1]; k.quad([Math.cos(a0) * p[0], p[1], Math.sin(a0) * p[0]], [Math.cos(a1) * p[0], p[1], Math.sin(a1) * p[0]], [Math.cos(a1) * q[0], q[1], Math.sin(a1) * q[0]], [Math.cos(a0) * q[0], q[1], Math.sin(a0) * q[0]], cs[i % 4], 5.5, [0, 13, 0]); }
      }
      for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2 + 0.4; k.beam([Math.cos(a) * 1.2, -4, Math.sin(a) * 1.2], [Math.cos(a) * 2.4, 1, Math.sin(a) * 2.4], 0.1, [0.4, 0.3, 0.2], 0.5); }
      k.box(2.6, 1.8, 2.6, 0, -6, 0, [0.55, 0.38, 0.2], 5.2);
      return { update(dt, t, g) { g.position.x = g.userData.x0 + Math.sin(t * 0.05) * 120; g.position.z = g.userData.z0 + Math.cos(t * 0.04) * 90; g.position.y = g.userData.y0 + Math.sin(t * 0.3) * 6; g.rotation.y = t * 0.05; } };
    },
  });

  /* Москва: НЛО над Останкинской башней — только ночью */
  egg('moscow', {
    id: 'msk_ufo', lm: 'ostankino', off: [-3, -3], y: 600, r: 200, night: true, name: 'НЛО над Останкино', hint: 'Ночью над самой высокой башней Москвы что-то светится',
    build(k) {
      const mt = [0.70, 0.74, 0.80];
      k.sphere(14, 0, 0, 0, mt, 7.3, 1, 0.22, 1, 20); k.sphere(5.5, 0, 2.2, 0, [0.5, 0.9, 1.0], 6.2, 1, 0.7, 1, 12);
      const n = 12; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; k.sphere(0.9, Math.cos(a) * 12, 0, Math.sin(a) * 12, i % 2 ? [1, 0.9, 0.3] : [0.3, 1, 0.5], 6.3, 1, 1, 1, 6); }
      k.cyl(4, 16, 46, 0, -48, 0, [0.35, 0.75, 0.55], 6.1, 12, true);
      return { update(dt, t, g) { g.rotation.y = t * 0.8; g.position.y = g.userData.y0 + Math.sin(t * 0.7) * 8; g.position.x = g.userData.x0 + Math.sin(t * 0.13) * 40; } };
    },
  });
  /* Москва: медведь с балалайкой на Красной площади */
  egg('moscow', {
    id: 'msk_bear', lm: 'redsq', off: [-40, 30], rot: 60, y: 0, r: 120, name: 'Медведь с балалайкой', hint: 'На главной площади страны кто-то играет на балалайке',
    build(k) {
      const br = [0.42, 0.26, 0.14], lt = [0.70, 0.52, 0.34], wd = [0.85, 0.55, 0.22], rd = [0.80, 0.12, 0.10];
      k.sphere(1.8, 0, 3.4, 0, br, 5.2, 1, 1.3, 0.9, 12); k.sphere(1.1, 0, 3.0, -1.1, lt, 5.2, 1, 1.2, 0.5, 10);
      k.sphere(1.25, 0, 6.2, 0, br, 5.2, 1, 1, 1, 12); k.sphere(0.55, 0, 5.9, -1.1, lt, 5.2, 1, 0.8, 1, 8); k.sphere(0.2, 0, 6.0, -1.6, BLK, 0.5, 1, 1, 1, 5);
      for (const s of [-1, 1]) { k.sphere(0.42, s * 0.9, 7.2, 0, br, 5.2, 1, 1, 0.6, 6); k.sphere(0.6, s * 0.8, 0.6, -0.2, br, 5.2, 1, 1.2, 1.4, 8); }
      eyes(k, 0, 6.6, -1.05, 0.45, 0.14);
      k.box(1.6, 0.9, 1.6, 0, 7.2, 0, rd, 5.3);   // шапка
      k.beam([-1.6, 4.2, -0.8], [-0.4, 3.0, -1.6], 0.6, br, 5.2); k.beam([1.6, 4.4, -0.6], [1.9, 5.6, -1.4], 0.6, br, 5.2);
      k.add(new THREE.CylinderGeometry(0.01, 1.3, 1.6, 3), wd, 5.3, k._mat(0.2, 3.2, -1.9, 0, Math.PI / 2, 0.5));
      k.beam([0.6, 3.6, -1.9], [2.2, 5.6, -1.6], 0.22, wd, 5.3);
      return { update(dt, t, g) { const b = Math.abs(Math.sin(t * 3)); g.position.y = g.userData.y0 + b * 0.5; g.rotation.z = Math.sin(t * 3) * 0.08; g.rotation.y = g.userData.ry + Math.sin(t * 0.5) * 0.6; } };
    },
  });

  /* Петербург: Чижик-Пыжик над Фонтанкой (настоящий — 11 см, этот побольше) */
  egg('spb', {
    id: 'spb_chizhik', lat: 59.94178, lon: 30.33819, rot: 90, y: 0, r: 110, name: 'Чижик-Пыжик', hint: 'Чижик-пыжик, где ты был? Ищи над Фонтанкой у Михайловского замка',
    build(k) {
      const gd = [0.92, 0.74, 0.30], gr = [0.55, 0.52, 0.48];
      k.box(3, 1.6, 2, 0, 0, 0, gr, 5.2);
      k.sphere(1.2, 0, 2.8, 0, gd, 7.2, 0.9, 0.8, 1.3, 10); k.sphere(0.75, 0, 3.8, -1.1, gd, 7.2, 1, 1, 1, 8);
      k.add(new THREE.ConeGeometry(0.25, 0.8, 5), gd, 7.2, k._mat(0, 3.8, -2.1, 0, -Math.PI / 2, 0));
      k.beam([0, 2.6, 1.2], [0, 2.4, 2.6], 0.5, gd, 7.2, 0.15);
      for (const s of [-1, 1]) { k.beam([s * 0.3, 1.6, 0.1], [s * 0.3, 2.2, 0.1], 0.12, gd, 7.2); k.sphere(0.6, s * 0.9, 2.9, 0.2, gd, 7.2, 0.4, 0.6, 1.2, 6); }
      eyes(k, 0, 4.0, -1.5, 0.4, 0.12);
      return { update(dt, t, g) { g.rotation.y = g.userData.ry + Math.sin(t * 0.9) * 0.4; g.position.y = g.userData.y0 + Math.abs(Math.sin(t * 2.5)) * 0.15; } };
    },
  });
  /* Петербург: корабль с алыми парусами на Неве */
  egg('spb', {
    id: 'spb_sails', lat: 59.9452, lon: 30.3115, rot: 250, y: 0, r: 190, name: 'Алые паруса', hint: 'По Неве плывёт корабль с парусами необычного цвета',
    build(k) {
      const hl = [0.18, 0.14, 0.12], rd = [0.86, 0.10, 0.10], wd = [0.55, 0.38, 0.22];
      k.loft([{ y: -1, pts: [[-2.4, -16], [2.4, -16], [3.6, 0], [2.6, 14], [0, 20], [-2.6, 14], [-3.6, 0]] }, { y: 4, pts: [[-3.2, -17], [3.2, -17], [4.6, 0], [3.4, 15], [0, 22], [-3.4, 15], [-4.6, 0]] }], hl, 5.2);
      k.box(9, 0.3, 36, 0, 3.8, 0, wd, 5.2);
      k.box(7, 3, 6, 0, 4, -13, hl, 5.2);
      for (const m of [[-6, 34], [6, 30]]) {
        k.cyl(0.35, 0.2, m[1], 0, 4, m[0], wd, 5.2, 6);
        for (let i = 0; i < 3; i++) { const y0 = 8 + i * (m[1] - 8) / 3, h = (m[1] - 8) / 3 - 0.8, w = 15 - i * 3.5; k.quad([-w / 2, y0, m[0] - 0.3], [w / 2, y0, m[0] - 0.3], [w / 2 * 0.86, y0 + h, m[0] - 0.8], [-w / 2 * 0.86, y0 + h, m[0] - 0.8], rd, 6.1); k.beam([-w / 2, y0 + h, m[0]], [w / 2, y0 + h, m[0]], 0.25, wd, 5.2); }
      }
      k.tri([0, 6, 20], [0, 24, 6.5], [0, 6, 8], rd, 6.1);
      return { update(dt, t, g) { const s = Math.sin(t * 0.025); g.position.x = g.userData.x0 + s * 260 * g.userData.dx; g.position.z = g.userData.z0 + s * 260 * g.userData.dz; g.rotation.y = g.userData.ry + (Math.cos(t * 0.025) < 0 ? Math.PI : 0); g.rotation.z = Math.sin(t * 0.8) * 0.03; } };
    },
  });

  /* Париж: кот на самой верхушке Эйфелевой башни */
  egg('paris', {
    id: 'par_cat', lm: 'eiffel', off: [0, 15], rot: 45, y: 281.2, r: 60, name: 'Кот на Эйфелевой башне', hint: 'Кто-то любит смотреть на Париж с самого верха железной башни',
    build(k) {
      const or = [0.95, 0.55, 0.18], wh = [0.97, 0.94, 0.88];
      const x = 6, z = -6;
      k.sphere(0.9, x, 0.9, z, or, 5.3, 1, 1.1, 1.2, 10); k.sphere(0.7, x, 2.3, z - 0.5, or, 5.3, 1, 0.9, 0.9, 10); k.sphere(0.4, x, 2.1, z - 1.05, wh, 5.3, 1, 0.7, 0.6, 6);
      for (const s of [-1, 1]) k.add(new THREE.ConeGeometry(0.28, 0.6, 4), or, 5.3, k._mat(x + s * 0.38, 3.15, z - 0.4));
      eyes(k, x, 2.45, z - 1.1, 0.25, 0.1);
      k.path([[x, 0.4, z + 1.0], [x + 0.6, 0.3, z + 1.8], [x + 1.4, 0.8, z + 1.8], [x + 1.6, 1.6, z + 1.3]], 0.22, or, 5.3);
      return { update(dt, t, g) { g.rotation.y = g.userData.ry + Math.sin(t * 0.4) * 0.15; } };
    },
  });
  /* Париж: красный воздушный шарик над Монмартром */
  egg('paris', {
    id: 'par_balloon', lm: 'sacre', off: [10, -60], y: 140, r: 90, name: 'Красный шарик над Монмартром', hint: 'Над белой базиликой на холме улетает чей-то шарик',
    build(k) {
      k.sphere(3, 0, 0, 0, [0.9, 0.08, 0.08], 7.1, 1, 1.15, 1, 14); k.add(new THREE.ConeGeometry(0.4, 0.6, 6), [0.8, 0.06, 0.06], 7.1, k._mat(0, -3.6, 0, 0, Math.PI, 0));
      k.path([[0, -3.9, 0], [0.3, -6, 0.2], [-0.2, -8, 0], [0.2, -10, -0.2]], 0.06, [0.9, 0.9, 0.9], 0.5);
      return { update(dt, t, g) { g.position.y = g.userData.y0 + Math.sin(t * 0.5) * 10; g.position.x = g.userData.x0 + Math.sin(t * 0.11) * 50; g.rotation.z = Math.sin(t * 0.9) * 0.15; } };
    },
  });

  /* Лондон: огромная резиновая уточка в Темзе */
  egg('london', {
    id: 'lon_duck', lat: 51.5068, lon: -0.0810, rot: 160, y: 0, r: 170, name: 'Резиновая уточка в Темзе', hint: 'В реке у старой крепости плавает кто-то жёлтый и очень большой',
    build(k) {
      const yl = [0.99, 0.82, 0.10], or = [0.98, 0.45, 0.08];
      k.sphere(7, 0, 2.5, 1, yl, 5.5, 1, 0.75, 1.4, 16); k.sphere(4.6, 0, 10, -4, yl, 5.5, 1, 1, 1, 14);
      k.sphere(2.2, 0, 9.2, -8.4, or, 5.5, 1.2, 0.45, 1.1, 10);
      k.sphere(2.4, 0, 6.5, 9, yl, 5.5, 1, 1, 0.8, 8);
      for (const s of [-1, 1]) k.sphere(2.5, s * 5.6, 4, 1.5, yl, 5.5, 0.4, 0.8, 1.4, 8);
      eyes(k, 0, 11.6, -7.6, 1.8, 0.6);
      return { update(dt, t, g) { g.position.y = g.userData.y0 + Math.sin(t * 1.2) * 0.4; g.rotation.z = Math.sin(t * 0.9) * 0.05; g.rotation.x = Math.sin(t * 0.7) * 0.04; g.rotation.y = g.userData.ry + Math.sin(t * 0.1) * 0.5; } };
    },
  });
  /* Лондон: «чудище» с длинной шеей в Темзе у Гринвича */
  egg('london', {
    id: 'lon_nessie', lat: 51.4880, lon: -0.0040, rot: 100, y: 0, r: 190, name: 'Морской змей у Гринвича', hint: 'Говорят, у Гринвича в реке видели три горба и длинную шею',
    build(k) {
      const gn = [0.25, 0.50, 0.32], lt = [0.55, 0.75, 0.45];
      for (let i = 0; i < 3; i++) k.torus(3, 1.4, 0, 0, 8 + i * 9, gn, 5.2, new THREE.Matrix4().makeRotationY(Math.PI / 2), 14);
      k.path([[0, 0, -2], [0, 5, -4], [0, 9, -5], [0, 12, -7]], 1.8, gn, 5.2);
      k.sphere(1.8, 0, 12.6, -8.4, gn, 5.2, 1, 0.9, 1.4, 10); k.sphere(0.9, 0, 12, -10.4, lt, 5.2, 1, 0.6, 0.8, 6);
      eyes(k, 0, 13.4, -9.4, 0.9, 0.35);
      return { update(dt, t, g) { const ph = (t % 20) / 20, up = ph < 0.6 ? Math.sin(ph / 0.6 * Math.PI) : 0; g.position.y = g.userData.y0 - 9 + up * 9; } };
    },
  });

  /* Токио: тануки у храма Сэнсо-дзи */
  egg('tokyo', {
    id: 'tok_tanuki', lm: 'asakusa', off: [-38, 70], rot: 180, y: 0, r: 100, name: 'Тануки у Сэнсо-дзи', hint: 'У старого храма в Асакусе стоит весёлый пузатый зверёк в шляпе',
    build(k) {
      const br = [0.55, 0.40, 0.26], lt = [0.86, 0.76, 0.60], st = [0.80, 0.66, 0.36];
      k.sphere(1.7, 0, 2.2, 0, br, 5.2, 1, 1.15, 1, 12); k.sphere(1.3, 0, 2.0, -0.7, lt, 5.2, 1, 1, 0.8, 10);
      k.sphere(1.15, 0, 4.6, 0, br, 5.2, 1, 0.95, 1, 12); k.sphere(0.5, 0, 4.4, -1.05, lt, 5.2, 1, 0.8, 0.8, 8);
      for (const s of [-1, 1]) { k.sphere(0.5, s * 0.45, 4.75, -0.9, [0.2, 0.15, 0.1], 5.2, 1, 0.8, 0.5, 6); k.sphere(0.35, s * 0.75, 5.6, 0, br, 5.2, 1, 1, 0.6, 6); }
      eyes(k, 0, 4.8, -1.1, 0.45, 0.13);
      k.cyl(2.0, 1.8, 0.25, 0, 5.4, 0, st, 5.3, 14); k.cyl(0.9, 0.5, 0.9, 0, 5.6, 0, st, 5.3, 10);
      k.cyl(0.45, 0.4, 1.4, 1.6, 1.8, -0.6, [0.9, 0.86, 0.8], 5.3, 8);   // бутылочка
      k.beam([0, 0.6, 1.4], [0, 0.2, 2.4], 0.8, br, 5.2);
      return { update(dt, t, g) { g.rotation.y = g.userData.ry + Math.sin(t * 0.6) * 0.2; } };
    },
  });
  /* Токио: «рыбы» коинобори на шесте у Токийской башни */
  egg('tokyo', {
    id: 'tok_koi', lm: 'tower', off: [-180, 120], y: 0, r: 160, name: 'Карпы-коинобори', hint: 'Рядом с красно-белой башней в небе «плавают» рыбы',
    build(k, c) {
      k.cyl(0.6, 0.35, 70, 0, 0, 0, [0.85, 0.85, 0.85], 5.2, 8); k.sphere(1.2, 0, 70.5, 0, GOLD, 7.2, 1, 1, 1, 8);
      const cs = [[0.10, 0.10, 0.12], [0.90, 0.15, 0.12], [0.20, 0.40, 0.90]], fms = [];
      cs.forEach((col, i) => {
        const L = 18 - i * 3, R = 2.6 - i * 0.4, f = c.part();
        // рыба вдоль местной +X от шеста: голова у шеста, хвост по ветру
        f.add(new THREE.LatheGeometry([[0.4, 0], [R, L * 0.06], [R, L * 0.3], [R * 0.75, L * 0.75], [R * 0.95, L]].map((p) => new THREE.Vector2(p[0], p[1])), k.seg(10)), col, 6.2, f._mat(0, 0, 0, 0, 0, -Math.PI / 2));
        for (const s of [-1, 1]) f.sphere(R * 0.32, L * 0.08, R * 0.55, s * R * 0.75, WHT, 6.2, 1, 1, 1, 6);
        const m = c.add(f); if (m) { m.position.y = 64 - i * 11; fms.push(m); }
      });
      return { update(dt, t, g) { fms.forEach((m, i) => { m.rotation.y = Math.sin(t * 0.3) * 0.5 + 0.4; m.rotation.z = -0.15 + Math.sin(t * 2.3 + i) * 0.08; }); } };
    },
  });

  /* Дубай: верблюжий караван на краю пустыни */
  egg('dubai', {
    id: 'dxb_camels', lat: 25.075, lon: 55.355, rot: 60, y: 0, r: 220, name: 'Караван верблюдов', hint: 'Далеко в пустыне, на краю карты, шагает караван',
    build(k) {
      const cm = [0.78, 0.60, 0.38], dk = [0.55, 0.40, 0.25], rd = [0.80, 0.15, 0.15], bl = [0.20, 0.35, 0.80];
      for (let i = 0; i < 5; i++) {
        const z = i * 9, sc = i === 4 ? 0.7 : 1;
        for (const lx of [-0.5, 0.5]) for (const lz of [-1.4, 1.4]) k.beam([lx * sc, 0, z + lz * sc], [lx * sc, 2.6 * sc, z + lz * sc * 0.8], 0.35 * sc, cm, 5.2);
        k.sphere(1.6 * sc, 0, 3.2 * sc, z, cm, 5.2, 0.7, 0.6, 1.3, 10); k.sphere(0.9 * sc, 0, 4.2 * sc, z + 0.2, cm, 5.2, 0.8, 0.8, 1, 8);
        k.beam([0, 3.4 * sc, z - 1.8 * sc], [0, 5.2 * sc, z - 2.6 * sc], 0.5 * sc, cm, 5.2); k.sphere(0.5 * sc, 0, 5.3 * sc, z - 3.0 * sc, dk, 5.2, 0.8, 0.7, 1.4, 6);
        if (i < 4) k.box(1.6, 0.5, 1.6, 0, 4.4, z + 0.2, i % 2 ? rd : bl, 5.3);
      }
      return { update(dt, t, g) { const ph = (t * 1.2) % 240, s = Math.abs(ph - 120) - 60; g.rotation.y = g.userData.ry + (ph < 120 ? Math.PI : 0); g.position.x = g.userData.x0 + s * g.userData.dx; g.position.z = g.userData.z0 + s * g.userData.dz; g.position.y = g.userData.y0 + Math.abs(Math.sin(t * 2.2)) * 0.15; } };
    },
  });
  /* Дубай: сокол кружит у шпиля Бурдж-Халифы */
  egg('dubai', {
    id: 'dxb_falcon', lm: 'khalifa', off: [-22.6, -2.1], y: 700, r: 130, name: 'Сокол у Бурдж-Халифы', hint: 'Вокруг самой высокой башни мира кружит гордая птица',
    build(k) {
      const br = [0.45, 0.32, 0.20], lt = [0.85, 0.78, 0.66], yl = [0.95, 0.75, 0.2];
      k.sphere(0.9, 60, 0, 0, br, 5.2, 0.8, 0.7, 2.2, 8); k.sphere(0.65, 60, 0.3, -1.9, lt, 5.2, 1, 1, 1, 6); k.add(new THREE.ConeGeometry(0.2, 0.5, 4), yl, 5.3, k._mat(60, 0.2, -2.6, 0, -Math.PI / 2, 0));
      for (const s of [-1, 1]) k.quad([60, 0.2, -0.8], [60 + s * 4.5, 0.6, 0.2], [60 + s * 4, 0.5, 1.2], [60, 0.2, 0.9], br, 5.2);
      k.quad([59.6, 0, 1.6], [60.4, 0, 1.6], [61, 0, 3.4], [59, 0, 3.4], br, 5.2);
      eyes(k, 60, 0.55, -2.4, 0.3, 0.1);
      return { update(dt, t, g) { g.rotation.y = t * 0.35; g.position.y = g.userData.y0 + Math.sin(t * 0.4) * 20; } };
    },
    pos(t, g) { const a = g.rotation.y; return [g.position.x + Math.cos(a) * 60, g.position.y, g.position.z - Math.sin(a) * 60]; },
  });

  /* Стамбул: дельфины в Босфоре */
  egg('istanbul', {
    id: 'ist_dolphins', lat: 41.0380, lon: 29.0150, rot: 20, y: 0, r: 220, name: 'Дельфины в Босфоре', hint: 'В проливе между Европой и Азией кто-то весело прыгает из воды',
    build(k) {
      const gy = [0.42, 0.48, 0.56], bel = [0.85, 0.87, 0.9];
      for (const d of [[-4, 0], [3, 3], [9, -2]]) {
        const x = d[0], ph = d[1];
        k.sphere(0.9, x, 8 + ph * 0.1, 0, gy, 5.3, 1, 1, 3.2, 10); k.sphere(0.6, x, 7.6, 0.2, bel, 5.3, 1, 0.7, 2.6, 8);
        k.beam([x, 8, 2.9], [x, 8.2, 4.4], 0.3, gy, 5.3); k.box(2.2, 0.15, 0.7, x, 8.15, 4.5, gy, 5.3);
        k.beam([x, 8.8, -0.3], [x, 9.6, 0.6], 0.25, gy, 5.3, 0.9);
        k.beam([x, 8.0, -2.9], [x, 7.9, -3.6], 0.3, gy, 5.3);
      }
      return { update(dt, t, g) { g.rotation.x = -(t * 0.9) % (Math.PI * 2); g.position.y = g.userData.y0 - 7.2; } };
    },
  });
  /* Стамбул: ковёр-самолёт над Султанахметом */
  egg('istanbul', {
    id: 'ist_carpet', lm: 'sophia', off: [-150, 120], rot: 30, y: 110, r: 120, name: 'Ковёр-самолёт', hint: 'Над старыми мечетями летает узорчатый ковёр',
    build(k) {
      const rd = [0.72, 0.10, 0.12], gd = [0.92, 0.72, 0.28], bl = [0.12, 0.22, 0.55];
      const W = 5, L = 8, n = 8;
      for (let i = 0; i < n; i++) { const z0 = -L / 2 + i * L / n, z1 = z0 + L / n, y0 = Math.sin(i * 0.9) * 0.3, y1 = Math.sin((i + 1) * 0.9) * 0.3; k.quad([-W / 2, y0, z0], [W / 2, y0, z0], [W / 2, y1, z1], [-W / 2, y1, z1], i === 0 || i === n - 1 ? gd : (i % 2 ? rd : bl), 5.4); }
      k.box(2.2, 0.05, 3.6, 0, 0.32, 0, gd, 5.5); k.box(1.2, 0.06, 2.0, 0, 0.36, 0, bl, 5.5);
      for (const s of [-1, 1]) for (let i = 0; i < 5; i++) k.box(0.1, 0.05, 0.6, -2 + i, Math.sin((s > 0 ? n : 0) * 0.9) * 0.3, s * (L / 2 + 0.3), gd, 5.4);
      return { update(dt, t, g) { const a = t * 0.12; g.position.x = g.userData.x0 + Math.cos(a) * 140; g.position.z = g.userData.z0 + Math.sin(a) * 140; g.rotation.y = -a; g.rotation.z = Math.sin(t * 1.5) * 0.08; g.position.y = g.userData.y0 + Math.sin(t * 0.8) * 5; } };
    },
  });

  /* Рим: воздушный змей над Колизеем */
  egg('rome', {
    id: 'rom_kite', lm: 'colosseum', off: [10, -1], y: 150, r: 120, name: 'Воздушный змей над Колизеем', hint: 'Над древним амфитеатром кто-то запускает змея',
    build(k) {
      const cs = [[0.95, 0.2, 0.2], [0.98, 0.85, 0.2], [0.2, 0.55, 0.95], [0.3, 0.8, 0.35]];
      const P = [[0, 5, 0], [3.4, 0, 0], [0, -7, 0], [-3.4, 0, 0]], C = [0, 0, 0];
      for (let i = 0; i < 4; i++) k.tri(C, P[i], P[(i + 1) % 4], cs[i], 6.1);
      k.beam([0, 5, 0], [0, -7, 0], 0.12, [0.4, 0.3, 0.2], 0.5); k.beam([-3.4, 0, 0], [3.4, 0, 0], 0.12, [0.4, 0.3, 0.2], 0.5);
      const tail = []; for (let i = 0; i < 9; i++) tail.push([Math.sin(i * 0.9) * 1.2, -7 - i * 1.6, 0]);
      k.path(tail, 0.08, [0.9, 0.9, 0.9], 0.5); for (let i = 1; i < 9; i += 2) k.box(0.9, 0.3, 0.1, tail[i][0], tail[i][1], 0, cs[i % 4], 6.1);
      k.beam([0, -1, 0], [30, -150, 40], 0.06, [0.85, 0.85, 0.85], 0.5);
      return { update(dt, t, g) { g.rotation.z = Math.sin(t * 0.8) * 0.25; g.rotation.y = Math.sin(t * 0.3) * 0.3; g.position.y = g.userData.y0 + Math.sin(t * 0.5) * 6; } };
    },
  });
  /* Рим: золотая монетка вращается над фонтаном Треви */
  egg('rome', {
    id: 'rom_coin', lm: 'trevi', off: [-9, -17], y: 34, r: 80, name: 'Монетка над Треви', hint: 'Брось монетку в самый известный фонтан — и вернёшься в Рим',
    build(k) {
      k.add(new THREE.CylinderGeometry(3, 3, 0.4, k.seg(24)), GOLD, 7.2, k._mat(0, 0, 0, 0, Math.PI / 2, 0));
      k.add(new THREE.CylinderGeometry(2.2, 2.2, 0.5, k.seg(20)), [0.85, 0.62, 0.2], 7.2, k._mat(0, 0, 0, 0, Math.PI / 2, 0));
      return { update(dt, t, g) { g.rotation.y = t * 1.6; g.position.y = g.userData.y0 + Math.sin(t * 1.1) * 1.5; } };
    },
  });

  /* Сидней: кенгуру прыгают у аэропорта */
  egg('sydney', {
    id: 'syd_kangaroo', lat: -33.8678, lon: 151.2145, rot: 90, y: 0, r: 160, name: 'Кенгуру в парке Домейн', hint: 'На большой лужайке у центра города прыгают местные жители с сумкой на животе',
    build(k) {
      const br = [0.66, 0.42, 0.26], lt = [0.86, 0.72, 0.56];
      for (const d of [[0, 0, 1], [5, 3, 0.6]]) {
        const x = d[0], z = d[1], s = d[2];
        k.sphere(1.4 * s, x, 2.6 * s, z, br, 5.2, 0.8, 1.3, 1, 10); k.sphere(0.8 * s, x, 2.2 * s, z - 0.8 * s, lt, 5.2, 0.8, 1, 0.6, 8);
        k.sphere(0.6 * s, x, 4.5 * s, z - 0.6 * s, br, 5.2, 0.8, 0.8, 1.3, 8);
        for (const e of [-1, 1]) k.add(new THREE.ConeGeometry(0.2 * s, 0.8 * s, 4), br, 5.2, k._mat(x + e * 0.3 * s, 5.2 * s, z - 0.3 * s));
        for (const e of [-1, 1]) k.beam([x + e * 0.6 * s, 1.2 * s, z], [x + e * 0.6 * s, 0, z - 1.2 * s], 0.5 * s, br, 5.2, 1.4 * s);
        k.beam([x, 1.6 * s, z + 1], [x, 0.2, z + 3.4 * s], 0.5 * s, br, 5.2);
        eyes(k, x, 4.7 * s, z - 1.2 * s, 0.25 * s, 0.09 * s);
      }
      return { update(dt, t, g) { const h = Math.abs(Math.sin(t * 2.6)); g.position.y = g.userData.y0 + h * 2.2; const s = Math.sin(t * 0.04); g.position.x = g.userData.x0 + s * 120 * g.userData.dx; g.position.z = g.userData.z0 + s * 120 * g.userData.dz; g.rotation.y = g.userData.ry + (Math.cos(t * 0.04) < 0 ? Math.PI : 0); } };
    },
  });
  /* Сидней: коала на верхушке арки Харбор-Бридж */
  egg('sydney', {
    id: 'syd_koala', lm: 'bridge', off: [-11.6, -2], rot: -62.3, y: 134.6, r: 80, name: 'Коала на Харбор-Бридж', hint: 'На самой верхушке арки большого моста кто-то обнимает флагшток',
    build(k) {
      const gy = [0.58, 0.58, 0.60], lt = [0.85, 0.85, 0.85];
      const x = -0.8, z = -6;
      k.sphere(1.0, x, 1.1, z, gy, 5.2, 1, 1.2, 0.9, 10); k.sphere(0.85, x, 2.6, z, gy, 5.2, 1.1, 0.95, 0.9, 10);
      for (const s of [-1, 1]) { k.sphere(0.5, x, 3.1, z + s * 0.9, gy, 5.2, 0.5, 1, 1, 8); k.sphere(0.3, x - 0.1, 3.1, z + s * 0.9, lt, 5.2, 0.4, 0.8, 0.8, 6); }
      k.sphere(0.32, x - 0.8, 2.5, z, BLK, 0.5, 0.9, 1.2, 0.9, 6);
      for (const s of [-1, 1]) k.sphere(0.12, x - 0.72, 2.9, z + s * 0.35, BLK, 0.5, 1, 1, 1, 4);
      for (const s of [-1, 1]) k.beam([x - 0.2, 1.8, z + s * 0.6], [x + 0.75, 1.6, z + s * 0.2], 0.35, gy, 5.2);
      return { update(dt, t, g) { g.position.y = g.userData.y0 + Math.abs(Math.sin(t * 0.7)) * 0.1; } };
    },
  });

  /* глобальный список пасхалок: координаты считаются от начала координат карты города (как в world.project) */
  const ORIGIN = { nyc: [40.7484, -73.9857], moscow: [55.752, 37.6175], spb: [59.9391, 30.3155], paris: [48.8566, 2.3522], london: [51.5007, -0.1246], tokyo: [35.6812, 139.7671], dubai: [25.1972, 55.2744], istanbul: [41.0086, 28.9802], rome: [41.8902, 12.4922], sydney: [-33.8568, 151.2153] };
  function eggXZ(city, e, world) {
    let lat = e.lat, lon = e.lon;
    if (e.lm && typeof LANDMARKS !== 'undefined' && LANDMARKS[city] && LANDMARKS[city][e.lm]) { lat = LANDMARKS[city][e.lm].lat; lon = LANDMARKS[city][e.lm].lon; }
    if (lat === undefined) return null;
    let p;
    if (world && world.project) p = world.project(lat, lon);
    else { const o = (window.CITY_DATA && CITY_DATA[city] && CITY_DATA[city].origin) || ORIGIN[city]; if (!o) return null; p = { x: (lon - o[1]) * Math.cos(o[0] * D2R) * 111320, z: -(lat - o[0]) * 110574 }; }
    const off = e.off || [0, 0];
    return { x: Math.round(p.x + off[0]), z: Math.round(p.z + off[1]) };
  }
  window.EasterEggs = window.EasterEggs || [];
  for (const city of Object.keys(EGGS)) for (const e of EGGS[city]) {
    const p = eggXZ(city, e);
    window.EasterEggs.push({ id: e.id, city, x: p ? p.x : 0, z: p ? p.z : 0, y: e.y || 0, r: e.r || 120, name: e.name, hint: e.hint, night: !!e.night });
  }

  /* постройка пасхалок города: у каждой своя группа (её можно двигать); находка — по расстоянию до самолёта или камеры */
  function buildEggs(world, cityId, q, mat, group) {
    const list = [], dummy = { pos: [], col: [], size: [], dir: [] };
    for (const e of EGGS[cityId] || []) {
      try {
        const p = eggXZ(cityId, e, world); if (!p) continue;
        const g = new THREE.Group(); g.name = 'egg:' + e.id;
        const ry = -(e.rot || 0) * D2R;
        g.position.set(p.x, e.y || 0, p.z); g.rotation.y = ry;
        g.userData = { x0: p.x, y0: e.y || 0, z0: p.z, ry, dx: Math.sin((e.rot || 0) * D2R), dz: -Math.cos((e.rot || 0) * D2R) };
        const kit = () => { const kk = new Kit(q, dummy); kk.place(0, 0, 0); return kk; };
        const ctx = { q, world, part: kit, add: (kk) => { const m = kk.mesh(mat); if (m) g.add(m); return m; } };
        const k = kit();
        const r = e.build(k, ctx) || {};
        const m = k.mesh(mat); if (m) g.add(m);
        group.add(g);
        const rec = window.EasterEggs.find((x) => x.id === e.id);
        if (rec) { rec.x = p.x; rec.z = p.z; }
        list.push({ e, g, r, got: false });
      } catch (err) { console.warn('Пасхалка ' + e.id, err); }
    }
    let t = 0;
    const V = new THREE.Vector3();
    return {
      list,
      update(dt, camera, w) {
        t += dt;
        const night = !!(w && w.U && w.U.uNight && w.U.uNight.value > 0.5);
        const G = window.game, ac = G && G.ac && G.ac.p, live = !!(G && G.flying && !G.paused);
        for (const it of list) {
          it.g.visible = !it.e.night || night;
          if (it.r.update) it.r.update(dt, t, it.g);
          if (!it.g.visible || it.got || !live) continue;
          const P = it.e.pos ? it.e.pos(t, it.g) : [it.g.position.x, it.g.position.y, it.g.position.z];
          V.set(P[0], P[1], P[2]);
          const R = it.e.r || 120, d = Math.min(ac ? V.distanceTo(ac) : 1e9, camera ? V.distanceTo(camera.position) : 1e9);
          if (d > R) continue;
          it.got = true;
          let before = false;
          try { const pr = window.Save && Save.current(); before = !!(G.ui && G.ui.eggsFound && pr && G.ui.eggsFound(pr)[it.e.id]); } catch (err) { /* нет профиля */ }
          window.dispatchEvent(new CustomEvent('ng:egg', { detail: { id: it.e.id, city: cityId, name: it.e.name } }));
          // без модуля дополнений (js/extras.js) находку записываем прямо в профиль: p.eggs = { id: время }
          if (!window.Extras) { try { const pr = window.Save && Save.current(); if (pr) { pr.eggs = pr.eggs || {}; if (!pr.eggs[it.e.id]) { pr.eggs[it.e.id] = Date.now(); Save.persist(); } } } catch (err) { /* нет профиля */ } }
          if (!before && G.ui && G.ui.toast) G.ui.toast('🎉 Находка! ' + it.e.name, 'good');
        }
      },
    };
  }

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
    kit: { ngon, rect, shape, suspension, stalin, lattice, drumDome, gable, star5, minaret, ferris, archPanel, operaShell },
    eggs: EGGS,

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
      if (!defs.length && !(EGGS[cityId] || []).length) return null;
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
      let eggs = null;
      try { eggs = buildEggs(world, cityId, q, mat, group); } catch (e) { console.warn('Landmarks: пасхалки', e); }
      return {
        group, colliders, built, eggs,
        update(dt, camera, w) { for (const u of updaters) u.update(dt, camera, w); if (eggs) eggs.update(dt, camera, w); },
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
