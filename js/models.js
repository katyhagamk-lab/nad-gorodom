/* Над городом — 3D-модели самолётов (процедурные, без внешних файлов). Нос смотрит в −Z. */
'use strict';

(function () {
  const M = (opts) => new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.45, metalness: 0.1 }, opts));
  const WHITE = () => M({ color: 0xf2f3f5, roughness: 0.35 });
  const GLASS = () => M({ color: 0x0d1418, roughness: 0.08, metalness: 0.6 });
  const DARK = () => M({ color: 0x222428, roughness: 0.7 });
  const GREY = () => M({ color: 0x9aa0a6, roughness: 0.4, metalness: 0.6 });
  const RUBBER = () => M({ color: 0x151515, roughness: 0.9 });

  function lathe(profile, seg, mat) {
    const pts = profile.map(([r, y]) => new THREE.Vector2(r, y));
    const g = new THREE.LatheGeometry(pts, seg);
    g.rotateX(-Math.PI / 2);
    return new THREE.Mesh(g, mat);
  }

  /* Крыло/оперение: трапеция с толщиной. Правая сторона (x>0). */
  function wingGeo(root, tip, span, sweep, dihedral, tRoot, tTip, opts = {}) {
    const vertical = opts.vertical;
    const pos = [];
    const sw = Math.tan(sweep * DEG) * span;
    const dh = Math.tan(dihedral * DEG) * span;
    // сечение: 6 точек по хорде (вверх/вниз)
    const sect = (chord, th, x, z0, y0) => {
      const P = [];
      const prof = [[0, 0], [0.08, 0.6], [0.3, 1], [0.6, 0.75], [1, 0]];
      const top = prof.map(([c, t]) => [z0 + c * chord, y0 + t * th * 0.6]);
      const bot = prof.map(([c, t]) => [z0 + c * chord, y0 - t * th * 0.4]);
      return { top, bot, x };
    };
    const r = sect(root, tRoot, 0, 0, 0);
    const t = sect(tip, tTip, span, sw, dh);
    const v = (x, y, z) => (vertical ? [y, x, z] : [x, y, z]);
    const quad = (a, b, c, d) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let i = 0; i < 4; i++) {
      // верх
      quad(v(r.x, r.top[i][1], r.top[i][0]), v(r.x, r.top[i + 1][1], r.top[i + 1][0]), v(t.x, t.top[i + 1][1], t.top[i + 1][0]), v(t.x, t.top[i][1], t.top[i][0]));
      // низ
      quad(v(r.x, r.bot[i][1], r.bot[i][0]), v(t.x, t.bot[i][1], t.bot[i][0]), v(t.x, t.bot[i + 1][1], t.bot[i + 1][0]), v(r.x, r.bot[i + 1][1], r.bot[i + 1][0]));
    }
    // законцовка
    for (let i = 0; i < 4; i++) quad(v(t.x, t.top[i][1], t.top[i][0]), v(t.x, t.top[i + 1][1], t.top[i + 1][0]), v(t.x, t.bot[i + 1][1], t.bot[i + 1][0]), v(t.x, t.bot[i][1], t.bot[i][0]));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    // UV: вдоль размаха и по хорде
    const uv = [];
    const zMin = Math.min(0, sw), zMax = Math.max(root, sw + tip);
    for (let i = 0; i < pos.length; i += 3) {
      const a = vertical ? pos[i + 1] : pos[i], z = pos[i + 2];
      uv.push(clamp(Math.abs(a) / span, 0, 1), (z - zMin) / (zMax - zMin));
    }
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    return g;
  }

  function mirror(mesh) {
    const m = mesh.clone();
    m.scale.x *= -1;
    m.position.x *= -1;
    return m;
  }

  function lightSprite(color, size) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.2, 'rgba(255,255,255,0.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    s.scale.set(size, size, size);
    return s;
  }

  function wheel(r, w) {
    const g = new THREE.CylinderGeometry(r, r, w, 18);
    g.rotateZ(Math.PI / 2);
    return new THREE.Mesh(g, RUBBER());
  }

  /* ---------- качество модели: low | medium | high (из настроек игрока, если не задано явно) ---------- */
  function quality(opts) {
    if (opts && opts.q) return opts.q;
    try { const p = window.Save && Save.current && Save.current(); if (p && p.settings && p.settings.quality) return p.settings.quality; } catch (e) { /* профиля ещё нет */ }
    return 'high';
  }

  /* ---------- объединение геометрии: сотня мелких деталей → по одной сетке на материал ---------- */
  function flipWinding(g) {
    const ix = g.index.array;
    for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
  }
  function prepGeo(g) {
    if (!g.index) { const n = g.attributes.position.count, a = new (n > 65535 ? Uint32Array : Uint16Array)(n); for (let i = 0; i < n; i++) a[i] = i; g.setIndex(new THREE.BufferAttribute(a, 1)); }
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    return g;
  }
  function mergeGeos(list, groups) {
    let nv = 0, ni = 0;
    for (const g of list) { prepGeo(g); nv += g.attributes.position.count; ni += g.index.count; }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = new (nv > 65535 ? Uint32Array : Uint16Array)(ni);
    const out = new THREE.BufferGeometry();
    let ov = 0, oi = 0;
    list.forEach((g, gi) => {
      const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv, ix = g.index.array, c = p.count;
      for (let i = 0; i < c; i++) {
        pos[(ov + i) * 3] = p.getX(i); pos[(ov + i) * 3 + 1] = p.getY(i); pos[(ov + i) * 3 + 2] = p.getZ(i);
        nor[(ov + i) * 3] = n.getX(i); nor[(ov + i) * 3 + 1] = n.getY(i); nor[(ov + i) * 3 + 2] = n.getZ(i);
        uv[(ov + i) * 2] = u.getX(i); uv[(ov + i) * 2 + 1] = u.getY(i);
      }
      for (let i = 0; i < ix.length; i++) idx[oi + i] = ix[i] + ov;
      if (groups) out.addGroup(oi, ix.length, gi);
      ov += c; oi += ix.length;
    });
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    out.setIndex(new THREE.BufferAttribute(idx, 1));
    return out;
  }
  /* копилка деталей: add(сетка или группа в осях самолёта) … build() → одна сетка (несколько материалов — группами) */
  class Bin {
    constructor() { this.map = new Map(); this.n = 0; }
    add(obj, parentM) {
      if (!obj || obj.isSprite) return this;
      obj.updateMatrix();
      const m = parentM ? new THREE.Matrix4().multiplyMatrices(parentM, obj.matrix) : obj.matrix.clone();
      if (obj.isMesh) this.addGeo(obj.geometry, obj.material, m);
      for (const c of obj.children) this.add(c, m);
      return this;
    }
    addGeo(g, mat, m) {
      let list = this.map.get(mat); if (!list) this.map.set(mat, list = []);
      const c = prepGeo(g.clone());
      if (m) { c.applyMatrix4(m); if (m.determinant() < 0) flipWinding(c); }
      list.push(c); this.n++;
      return this;
    }
    build(name) {
      const mats = [], geos = [];
      for (const [mat, list] of this.map) { mats.push(mat); geos.push(list.length === 1 ? list[0] : mergeGeos(list)); }
      this.map.clear();
      if (!geos.length) return null;
      const mesh = geos.length === 1 ? new THREE.Mesh(geos[0], mats[0]) : new THREE.Mesh(mergeGeos(geos, true), mats);
      mesh.name = name || 'merged';
      return mesh;
    }
  }

  /* ---------- отражения неба на металле в полёте (в ангаре своё окружение) ---------- */
  let SKY_ENV = null;
  function skyEnv() {
    if (SKY_ENV) return SKY_ENV;
    const c = document.createElement('canvas'); c.width = 128; c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 64);
    gr.addColorStop(0, '#5f86c4'); gr.addColorStop(0.42, '#b9d0ea'); gr.addColorStop(0.5, '#e6eef6'); gr.addColorStop(0.53, '#8a8678'); gr.addColorStop(1, '#3d3a34');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 64);
    SKY_ENV = new THREE.CanvasTexture(c);
    SKY_ENV.mapping = THREE.EquirectangularReflectionMapping; SKY_ENV.encoding = THREE.sRGBEncoding;
    SKY_ENV.userData = { shared: true };
    return SKY_ENV;
  }
  function applyEnv(root, list) {
    const env = skyEnv();
    root.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!m || !m.isMeshStandardMaterial || m.envMap || m.userData.envBase !== undefined) continue;
        m.userData.envBase = m.envMapIntensity === 1 ? 0.85 : m.envMapIntensity;
        if (list) list.push(m); else { m.envMap = env; m.needsUpdate = true; }
      }
    });
  }

  /* ---------- освобождение памяти видеокарты (общие ресурсы помечены userData.shared) ---------- */
  function disposeTree(root) {
    const seen = new Set();
    const tex = (t) => { if (t && t.isTexture && !seen.has(t) && !(t.userData && t.userData.shared)) { seen.add(t); t.dispose(); } };
    root.traverse((o) => {
      if (o.geometry && !seen.has(o.geometry) && !(o.geometry.userData && o.geometry.userData.shared)) { seen.add(o.geometry); o.geometry.dispose(); }
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) {
        if (seen.has(m)) continue; seen.add(m);
        for (const k of ['map', 'emissiveMap', 'alphaMap', 'normalMap', 'roughnessMap', 'metalnessMap']) tex(m[k]);
        if (!(m.userData && m.userData.shared)) m.dispose();
      }
    });
  }

  /* ---------- настоящие 3D-модели из открытых источников (glTF/GLB, см. assets/models/README.md) ----------
     Пока модель грузится, видна процедурная; если загрузка не удалась — процедурная остаётся навсегда.
     По http модель читается из .glb, а при запуске из файла (file://) — из .glb.js (тот же GLB в base64). */
  const ASSETS = {};
  function registerAsset(id, def) { ASSETS[id] = Object.assign({ id, skins: ['classic'] }, def); }
  function hasAsset(id, skin) { const a = ASSETS[id]; return !!a && !a.failed && (!a.skins || a.skins.includes(skin || 'classic')); }
  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src; s.async = true;
      s.onload = () => res(); s.onerror = () => { s.remove(); rej(new Error('нет файла ' + src)); };
      document.head.appendChild(s);
    });
  }
  let loaderP = null;
  function gltfLoader() {
    if (THREE.GLTFLoader) return Promise.resolve();
    if (!loaderP) loaderP = loadScript('js/vendor/GLTFLoader.js').then(() => { if (!THREE.GLTFLoader) throw new Error('загрузчик glTF не подключился'); });
    return loaderP;
  }
  function b64ToBuffer(b64) { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; }
  function assetBuffer(a) {
    const viaScript = () => loadScript(a.file + '.glb.js').then(() => {
      const s = window.NG_MODELS && window.NG_MODELS[a.id];
      if (!s) throw new Error('пустой файл ' + a.file + '.glb.js');
      delete window.NG_MODELS[a.id];
      return b64ToBuffer(s);
    });
    if (/^https?:$/.test(location.protocol) && typeof fetch === 'function') {
      return fetch(a.file + '.glb').then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); }).catch(viaScript);
    }
    return viaScript();
  }
  function loadTemplate(id) {
    const a = ASSETS[id];
    if (!a) return Promise.reject(new Error('нет модели ' + id));
    if (!a.p) {
      a.p = gltfLoader().then(() => assetBuffer(a)).then((buf) => new Promise((res, rej) => new THREE.GLTFLoader().parse(buf, '', res, rej))).then((gl) => {
        const t = gl.scene;
        t.traverse((o) => {
          if (o.geometry) o.geometry.userData.shared = true;
          for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) {
            m.userData.shared = true;
            for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap']) if (m[k]) { m[k].userData.shared = true; m[k].anisotropy = 4; }
          }
        });
        return t;
      });
      a.p.catch((e) => { a.failed = true; console.warn('3D-модель «' + id + '» не загрузилась, остаётся процедурная:', e && e.message ? e.message : e); });
    }
    return a.p;
  }
  /* своя копия модели (геометрия и текстуры общие) с частями для анимации под теми же именами, что у процедурной */
  function assetInstance(id) {
    return loadTemplate(id).then((t) => {
      const a = ASSETS[id], root = new THREE.Group(), inst = t.clone(true);
      root.name = 'asset-' + id; root.add(inst);
      const parts = {};
      inst.traverse((o) => {
        const k = a.parts && a.parts[o.name];
        if (!k) return;
        if (k.endsWith('[]')) { const kk = k.slice(0, -2); (parts[kk] = parts[kk] || []).push(o); } else parts[k] = o;
      });
      if (a.setup) a.setup(root, parts);
      return { root, parts, kind: id, asset: a };
    });
  }

  function bandFill(g, color, x, y, w, h) {
    if (color === 'rainbow') {
      const cols = ['#e53935', '#fb8c00', '#fdd835', '#43a047', '#1e88e5', '#5e35b1'];
      const step = h / cols.length;
      cols.forEach((c, i) => { g.fillStyle = c; g.fillRect(x, y + i * step, w, step + 0.5); });
    } else { g.fillStyle = color; g.fillRect(x, y, w, h); }
  }
  /* ---------- раскраски с узорами ----------
     текстура фюзеляжа: X — вдоль (0 хвост → 1 нос), Y — по кругу (0 верх, 0.25 правый борт, 0.5 низ, 0.75 левый) */
  function rngFrom(seed) { let a = seed >>> 0; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; }
  function paintPattern(g, W, H, skin, sides, opts = {}) {
    const R = rngFrom((skin.id || 'x').split('').reduce((a, c) => a * 31 + c.charCodeAt(0), 7));
    const P = skin.pattern || 'stripe';
    const sideBand = (u0, u1, color) => { for (const s of sides) { const k = s < 0.5 ? 1 : -1; bandFill(g, color, 0, (s + k * u0) * H, W, (u1 - u0) * H * k); } };
    if (P === 'stripe') { for (const s of sides) { const k = s < 0.5 ? 1 : -1; bandFill(g, skin.main, 0, (s + k * 0.0) * H - 0.03 * H, W, 0.06 * H); g.fillStyle = skin.accent; g.fillRect(0, (s + k * 0.045) * H - 3, W, 6); g.fillRect(0, (s - k * 0.045) * H - 3, W, 6); } }
    if (P === 'split') { bandFill(g, skin.main, 0, 0.3 * H, W, 0.4 * H); g.fillStyle = skin.accent; g.fillRect(0, 0.3 * H - 5, W, 10); g.fillRect(0, 0.7 * H - 5, W, 10); }
    if (P === 'sweep' || P === 'lightning' || P === 'flames' || P === 'shark' || P === 'rocket') {
      for (const s of sides) {
        const yc = s * H, dir = s < 0.5 ? 1 : -1;
        if (P === 'sweep') {
          g.fillStyle = typeof skin.main === 'string' && skin.main !== 'rainbow' ? skin.main : '#5e35b1';
          g.beginPath(); g.moveTo(W, yc + dir * 0.1 * H); g.bezierCurveTo(W * 0.6, yc + dir * 0.12 * H, W * 0.35, yc - dir * 0.02 * H, 0, yc - dir * 0.12 * H); g.lineTo(0, yc - dir * 0.04 * H); g.bezierCurveTo(W * 0.35, yc + dir * 0.06 * H, W * 0.6, yc + dir * 0.18 * H, W, yc + dir * 0.2 * H); g.fill();
          g.strokeStyle = skin.accent; g.lineWidth = 6; g.beginPath(); g.moveTo(W, yc + dir * 0.08 * H); g.bezierCurveTo(W * 0.6, yc + dir * 0.1 * H, W * 0.35, yc - dir * 0.04 * H, 0, yc - dir * 0.14 * H); g.stroke();
        }
        if (P === 'lightning') {
          g.fillStyle = skin.main; g.strokeStyle = skin.accent; g.lineWidth = 5;
          const pts = []; for (let i = 0; i <= 9; i++) pts.push([W * (1 - i / 9), yc + dir * ((i % 2 ? 0.07 : -0.03) * H)]);
          g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); for (let i = pts.length - 1; i >= 0; i--) g.lineTo(pts[i][0], pts[i][1] + dir * 0.05 * H); g.closePath(); g.fill(); g.stroke();
        }
        if (P === 'flames') {
          for (let f = 0; f < 9; f++) {
            const len = W * (0.25 + R() * 0.35), y0 = yc + dir * (R() - 0.5) * 0.16 * H, th = 0.05 * H * (0.6 + R());
            const gr = g.createLinearGradient(W, 0, W - len, 0); gr.addColorStop(0, skin.accent); gr.addColorStop(0.5, skin.main); gr.addColorStop(1, 'rgba(0,0,0,0)');
            g.fillStyle = gr; g.beginPath(); g.moveTo(W, y0 - th); g.quadraticCurveTo(W - len * 0.5, y0 - th * 1.4, W - len, y0); g.quadraticCurveTo(W - len * 0.5, y0 + th * 1.2, W, y0 + th); g.fill();
          }
        }
        if (P === 'shark') {
          bandFill(g, '#f2f4f6', 0, (s + dir * 0.06) * H, W, dir * 0.2 * H);
          // пасть
          const mx = W * 0.9, my = yc + dir * 0.08 * H;
          g.fillStyle = '#c1121f'; g.beginPath(); g.moveTo(W * 0.995, my - dir * 10); g.quadraticCurveTo(W * 0.88, my + dir * 0.09 * H, W * 0.8, my + dir * 0.01 * H); g.quadraticCurveTo(W * 0.88, my + dir * 0.03 * H, W * 0.995, my - dir * 10); g.fill();
          g.fillStyle = '#fff'; for (let t = 0; t < 9; t++) { const tx = W * (0.81 + t * 0.02); g.beginPath(); g.moveTo(tx, my + dir * 0.01 * H); g.lineTo(tx + 8, my + dir * 0.045 * H); g.lineTo(tx + 16, my + dir * 0.015 * H); g.fill(); }
          // глаз
          g.fillStyle = '#fff'; g.beginPath(); g.arc(mx, yc - dir * 0.04 * H, 13, 0, 7); g.fill(); g.fillStyle = '#111'; g.beginPath(); g.arc(mx + 3, yc - dir * 0.04 * H, 7, 0, 7); g.fill();
        }
        if (P === 'rocket') {
          g.fillStyle = skin.main; g.fillRect(W * 0.08, yc - 0.12 * H, W * 0.07, 0.24 * H); g.fillRect(W * 0.2, yc - 0.12 * H, W * 0.03, 0.24 * H);
          g.fillStyle = skin.accent; g.fillRect(W * 0.6, yc - 0.035 * H, W * 0.38, 0.07 * H);
          g.fillStyle = '#111'; g.font = 'bold 44px Arial'; g.save(); g.translate(W * 0.42, yc + 15); if (dir < 0) g.scale(1, -1); g.fillText('КОСМОС', 0, dir < 0 ? 30 : 0); g.restore();
        }
      }
    }
    if (P === 'tiger') { g.fillStyle = skin.main; for (let i = 0; i < 26; i++) { const x = R() * W, y = R() * H, w = 18 + R() * 30; g.beginPath(); g.moveTo(x, y - 60); g.quadraticCurveTo(x + w, y, x, y + 70); g.quadraticCurveTo(x + w * 0.4, y, x, y - 60); g.fill(); } }
    if (P === 'camo') { const cols = [skin.main, skin.accent, skin.tail]; for (let i = 0; i < 70; i++) { g.fillStyle = cols[i % 3]; g.beginPath(); const x = R() * W, y = R() * H, r = 18 + R() * 40; for (let k = 0; k < 7; k++) { const a = k / 7 * Math.PI * 2, rr = r * (0.6 + R() * 0.6); k ? g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : g.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.fill(); } }
    if (P === 'checker') { const q = 32; for (let x = 0; x < W * 0.14; x += q) for (let y = 0; y < H; y += q) if (((x + y) / q) % 2 === 0) { g.fillStyle = skin.main; g.fillRect(x, y, q, q); g.fillRect(W - q - x, y, q, q); } sideBand(-0.02, 0.02, skin.accent); }
    if (P === 'galaxy' || P === 'neon' || P === 'mars') {
      if (P !== 'neon') for (let i = 0; i < 9; i++) { const x = R() * W, y = R() * H, r = 60 + R() * 140; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, i % 2 ? skin.main : skin.accent); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.globalAlpha = P === 'mars' ? 0.35 : 0.5; g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
      g.globalAlpha = 1;
      if (P === 'galaxy') for (let i = 0; i < 420; i++) { g.fillStyle = R() < 0.15 ? '#ffe9a8' : '#ffffff'; const r = R() < 0.06 ? 2.2 : 1; g.fillRect(R() * W, R() * H, r, r); }
      if (P === 'neon') { for (const s of sides) { g.strokeStyle = skin.main; g.lineWidth = 6; g.beginPath(); g.moveTo(0, s * H); g.lineTo(W, s * H); g.stroke(); g.strokeStyle = skin.accent; g.lineWidth = 3; g.beginPath(); g.moveTo(0, s * H + 18); for (let x = 0; x <= W; x += 64) g.lineTo(x, s * H + 18 + ((x / 64) % 2 ? 10 : 0)); g.stroke(); } }
    }
    if (skin.main === 'rainbow' && P === 'stripe') { /* уже раскрашено bandFill */ }
  }
  function glowMap(skin, W, H, sides) {
    if (!skin.glow) return null;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    const R = rngFrom(99);
    if (skin.pattern === 'neon') for (const s of sides) { g.strokeStyle = skin.main; g.lineWidth = 6; g.beginPath(); g.moveTo(0, s * H); g.lineTo(W, s * H); g.stroke(); g.strokeStyle = skin.accent; g.lineWidth = 3; g.beginPath(); g.moveTo(0, s * H + 18); for (let x = 0; x <= W; x += 64) g.lineTo(x, s * H + 18 + ((x / 64) % 2 ? 10 : 0)); g.stroke(); }
    if (skin.pattern === 'galaxy') for (let i = 0; i < 260; i++) { g.fillStyle = '#ffffff'; g.fillRect(R() * W, R() * H, 1.5, 1.5); }
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  }
  /* свои текстуры фюзеляжа для новых самолётов: LIVERIES[id] = (skin) => THREE.CanvasTexture */
  const LIVERIES = {};
  function liveryTexture(kind, skin) {
    if (LIVERIES[kind]) return LIVERIES[kind](skin);
    const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
    const g = c.getContext('2d');
    const H = 512, W = 1024;
    bandFill(g, skin.body, 0, 0, W, H);
    const sides = [0.25, 0.75];
    paintPattern(g, W, H, skin, sides);
    if (kind === 'a320') {
      for (const side of sides) {
        const k = side < 0.5 ? 1 : -1;
        g.fillStyle = '#121a22';
        for (let i = 0; i < 34; i++) { const v = 0.29 + i * 0.0165; g.fillRect(v * W, (side - k * 0.02) * H - 5, 8, 10); }
        g.fillRect(0.86 * W, (side - k * 0.03) * H - 9, 12, 18); g.fillRect(0.24 * W, (side - k * 0.03) * H - 9, 12, 18);
      }
      g.fillStyle = '#121a22'; g.fillRect(0.955 * W, 0.12 * H, 18, 0.12 * H); g.fillRect(0.955 * W, 0.76 * H, 18, 0.12 * H);
    }
    const tx = new THREE.CanvasTexture(c);
    tx.encoding = THREE.sRGBEncoding;
    tx.userData = { glow: glowMap(skin, W, H, sides) };
    return tx;
  }
  /* текстура крыльев: узор крупнее, без надписей */
  function wingTexture(skin) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 256;
    const g = c.getContext('2d');
    bandFill(g, skin.wing || skin.body, 0, 0, 512, 256);
    const P = skin.pattern;
    if (['galaxy', 'neon', 'mars', 'camo', 'tiger', 'checker'].includes(P)) paintPattern(g, 512, 256, skin, [0.5]);
    // законцовки другим цветом
    bandFill(g, skin.tail, 470, 0, 42, 256);
    g.fillStyle = skin.accent === 'rainbow' ? '#fff' : skin.accent; g.fillRect(462, 0, 6, 256);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding;
    t.userData = { glow: skin.glow ? glowMap(Object.assign({}, skin), 512, 256, [0.5]) : null };
    return t;
  }
  function liveryMat(kind, skin, extra = {}) {
    const tx = liveryTexture(kind, skin);
    const mat = M(Object.assign({ color: 0xffffff, map: tx, roughness: skin.metal ? 0.25 : 0.35, metalness: skin.metal ? 0.75 : 0.12 }, extra));
    if (tx.userData.glow) { mat.emissiveMap = tx.userData.glow; mat.emissive = new THREE.Color(1, 1, 1); mat.emissiveIntensity = 1.2; }
    return mat;
  }
  function wingMat(skin) {
    const tx = wingTexture(skin);
    const mat = M({ color: 0xffffff, map: tx, roughness: skin.metal ? 0.25 : 0.38, metalness: skin.metal ? 0.75 : 0.15 });
    if (tx.userData.glow) { mat.emissiveMap = tx.userData.glow; mat.emissive = new THREE.Color(1, 1, 1); mat.emissiveIntensity = 1; }
    return mat;
  }
  function skinOf(id) { return SKINS.find((k) => k.id === id) || SKINS[0]; }
  function solid(color) { return M({ color: color === 'rainbow' ? '#5e35b1' : color, roughness: 0.35 }); }

  /* фюзеляж из двух половин: при аварии он разламывается */
  function splitLathe(profile, splitY, seg, mat, modify) {
    const y0 = profile[0][1], y1 = profile[profile.length - 1][1];
    const lerpAt = () => { for (let i = 1; i < profile.length; i++) { const [ra, ya] = profile[i - 1], [rb, yb] = profile[i]; if (ya <= splitY && yb >= splitY) { const t = (splitY - ya) / (yb - ya); return [ra + (rb - ra) * t, splitY]; } } return profile[0]; };
    const cut = lerpAt();
    const back = profile.filter((p) => p[1] < splitY).concat([cut]);
    const front = [cut].concat(profile.filter((p) => p[1] > splitY));
    return [back, front].map((pr) => {
      const mesh = lathe(pr, seg, mat);
      const pa = mesh.geometry.attributes.position, uv = mesh.geometry.attributes.uv;
      for (let i = 0; i < pa.count; i++) {
        const z = pa.getZ(i);
        uv.setY(i, uv.getX(i)); // по кругу
        uv.setX(i, (-z - y0) / (y1 - y0)); // вдоль корпуса — по настоящей длине
      }
      if (modify) modify(pa);
      mesh.geometry.computeVertexNormals();
      return mesh;
    });
  }

  /* ---------------- Cessna 172 ---------------- */
  function buildC172(opts = {}) {
    const root = new THREE.Group();
    const parts = {};
    const skin = skinOf(opts.skin);
    const body = liveryMat('c172', skin);
    const [fusB, fus] = splitLathe([[0.02, -5.95], [0.16, -5.7], [0.3, -4.6], [0.46, -3.0], [0.58, -1.6], [0.62, -0.6], [0.62, 0.6], [0.58, 1.3], [0.5, 1.9], [0.38, 2.3], [0.2, 2.45]], -1.2, 20, body);
    for (const f of [fus, fusB]) { f.scale.set(0.88, 1.08, 1); f.position.y = -0.05; root.add(f); }
    // кабина: остекление
    const ws = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.62, 0.9), GLASS());
    ws.position.set(0, 0.48, -0.95); ws.rotation.x = -0.55; root.add(ws);
    for (const s of [-1, 1]) {
      const sw = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.5, 1.5), GLASS());
      sw.position.set(s * 0.545, 0.42, 0.05); root.add(sw);
    }
    const rear = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.4, 0.9), GLASS());
    rear.position.set(0, 0.48, 1.2); rear.rotation.x = 0.5; root.add(rear);
    // крыло
    const wmat = wingMat(skin);
    const wg = wingGeo(1.62, 1.12, 5.2, 0, 1.7, 0.22, 0.14);
    const wR = new THREE.Mesh(wg, wmat); wR.position.set(0.3, 0.78, -0.9); root.add(wR);
    const wL = mirror(wR); root.add(wL);
    parts.wings = [wR, wL];
    // элероны и закрылки
    const ail = new THREE.BoxGeometry(1.7, 0.06, 0.32); ail.translate(0, 0, 0.16);
    const aR = new THREE.Mesh(ail, wmat); aR.position.set(4.0, 0.84, 0.5); root.add(aR);
    const aL = new THREE.Mesh(ail, wmat); aL.position.set(-4.0, 0.84, 0.5); root.add(aL);
    const fl = new THREE.BoxGeometry(2.2, 0.06, 0.4); fl.translate(0, 0, 0.2);
    const fR = new THREE.Mesh(fl, wmat); fR.position.set(1.7, 0.79, 0.62); root.add(fR);
    const fL = new THREE.Mesh(fl, wmat); fL.position.set(-1.7, 0.79, 0.62); root.add(fL);
    Object.assign(parts, { aR, aL, fR, fL });
    // подкосы
    for (const s of [-1, 1]) {
      const st = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 3.0, 6), GREY());
      st.position.set(s * 1.55, 0.05, -0.55); st.rotation.z = s * 1.12; root.add(st);
    }
    // оперение
    const hs = new THREE.Mesh(wingGeo(1.0, 0.7, 1.7, 8, 0, 0.12, 0.08), wmat); hs.position.set(0.12, 0.05, 4.7); root.add(hs); root.add(mirror(hs));
    const el = new THREE.BoxGeometry(3.4, 0.05, 0.38); el.translate(0, 0, 0.19);
    const elev = new THREE.Mesh(el, wmat); elev.position.set(0, 0.06, 5.45); root.add(elev);
    const vs = new THREE.Mesh(wingGeo(1.5, 0.75, 1.55, 38, 0, 0.12, 0.08, { vertical: true }), M({ color: skin.body, roughness: 0.35 }));
    vs.position.set(0, 0.2, 4.4); root.add(vs);
    const rd = new THREE.BoxGeometry(0.06, 1.3, 0.45); rd.translate(0, 0.65, 0.22);
    const rud = new THREE.Mesh(rd, solid(skin.tail)); rud.position.set(0, 0.35, 5.6); root.add(rud);
    Object.assign(parts, { elev, rud });
    // шасси
    const gm = WHITE();
    for (const s of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.95, 0.12), GREY());
      leg.position.set(s * 0.9, -0.82, 0.55); leg.rotation.z = s * 0.55; root.add(leg);
      const wh = wheel(0.25, 0.16); wh.position.set(s * 1.25, -0.95, 0.55); root.add(wh);
      const fair = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 8), gm); fair.scale.set(0.45, 0.7, 1.4); fair.position.set(s * 1.25, -0.92, 0.55); root.add(fair);
    }
    const nleg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.7, 6), GREY()); nleg.position.set(0, -0.8, -1.35); root.add(nleg);
    const nw = wheel(0.2, 0.12); nw.position.set(0, -1.0, -1.35); root.add(nw);
    // винт
    const prop = new THREE.Group(); prop.position.set(0, -0.02, -2.5);
    const spin = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.42, 14), M({ color: 0xe8e8e8, metalness: 0.5 })); spin.rotation.x = -Math.PI / 2; prop.add(spin);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.88, 0.03), DARK()); prop.add(blade);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.96, 32), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }));
    prop.add(disc);
    root.add(prop);
    Object.assign(parts, { prop, blade, disc });
    // огни
    const L = (c, x, y, z, s = 0.6) => { const sp = lightSprite(c, s); sp.position.set(x, y, z); root.add(sp); return sp; };
    parts.navL = L(0xff2a1a, -5.55, 0.95, -0.4); parts.navR = L(0x22ff55, 5.55, 0.95, -0.4); parts.navT = L(0xffffff, 0, 1.6, 5.85, 0.4);
    parts.beacon = L(0xff2020, 0, 1.9, 5.1, 0.7); parts.strobeL = L(0xffffff, -5.6, 0.95, -0.2, 1.6); parts.strobeR = L(0xffffff, 5.6, 0.95, -0.2, 1.6);
    parts.land = L(0xfff3d0, -2.2, 0.72, -1.7, 1.4);
    parts.eyeHide = [fus, fusB, ws, rear, prop];
    root.traverse((o) => { if (o.isMesh) o.castShadow = false; });
    return { root, parts, kind: 'c172' };
  }

  /* ---------------- Airbus A320 ---------------- */
  function buildA320(opts = {}) {
    const root = new THREE.Group();
    const parts = {};
    const skin = skinOf(opts.skin);
    const body = liveryMat('a320', skin, { roughness: 0.3, metalness: skin.metal ? 0.75 : 0.15 });
    const prof = [[0.05, -20.2], [0.6, -19.6], [1.15, -17.5], [1.6, -14], [1.98, -10], [1.98, 10], [1.92, 12.2], [1.7, 13.8], [1.28, 15.4], [0.62, 16.8], [0.15, 17.6], [0.02, 17.8]];
    // хвостовой конус поднимаем, нос опускаем
    const bend = (pa) => { for (let i = 0; i < pa.count; i++) { const z = pa.getZ(i), y = pa.getY(i); if (z > 8) { const t = (z - 8) / 12; pa.setY(i, y * (1 - 0.25 * t) + t * t * 1.25); } if (z < -13) { const t = (-13 - z) / 4.8; pa.setY(i, y - t * 0.35); } } };
    const [fusB, fus] = splitLathe(prof, 1.5, 28, body, bend);
    for (const f of [fus, fusB]) { f.scale.set(1, 1.05, 1); f.position.z = 1.2; root.add(f); }
    // окна кабины
    const cw = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.45, 1.2), GLASS());
    cw.position.set(0, 0.85, -16.6); cw.rotation.x = -0.45; root.add(cw);
    // крыло
    const wmat = skin.id === 'classic' ? M({ color: 0xd9dde2, roughness: 0.35, metalness: 0.3 }) : wingMat(skin);
    const wg = wingGeo(6.2, 1.6, 15.9, 27, 5.5, 0.9, 0.22);
    const tailCol = skin.tail === 'rainbow' ? '#5e35b1' : skin.tail;
    const wR = new THREE.Mesh(wg, wmat); wR.position.set(1.9, -1.3, -3.4); root.add(wR);
    const wL = mirror(wR); root.add(wL);
    // шарклеты
    const sk = new THREE.Mesh(wingGeo(1.5, 0.5, 2.4, 40, 0, 0.12, 0.06, { vertical: true }), M({ color: tailCol }));
    sk.position.set(17.8, 0.2, 5.7); root.add(sk); root.add(mirror(sk));
    // механизация
    const flg = new THREE.BoxGeometry(5.5, 0.12, 1.3); flg.translate(0, 0, 0.65);
    const fR = new THREE.Mesh(flg, wmat); fR.position.set(6.0, -0.95, 1.5); fR.rotation.y = -0.2; root.add(fR);
    const fL = new THREE.Mesh(flg, wmat); fL.position.set(-6.0, -0.95, 1.5); fL.rotation.y = 0.2; root.add(fL);
    const fR2 = new THREE.Mesh(new THREE.BoxGeometry(5, 0.1, 1.0).translate(0, 0, 0.5), wmat); fR2.position.set(11.2, -0.55, 3.6); fR2.rotation.y = -0.38; root.add(fR2);
    const fL2 = new THREE.Mesh(new THREE.BoxGeometry(5, 0.1, 1.0).translate(0, 0, 0.5), wmat); fL2.position.set(-11.2, -0.55, 3.6); fL2.rotation.y = 0.38; root.add(fL2);
    const ag = new THREE.BoxGeometry(3.2, 0.08, 0.75); ag.translate(0, 0, 0.37);
    const aR = new THREE.Mesh(ag, wmat); aR.position.set(15.0, -0.12, 5.2); aR.rotation.y = -0.42; root.add(aR);
    const aL = new THREE.Mesh(ag, wmat); aL.position.set(-15.0, -0.12, 5.2); aL.rotation.y = 0.42; root.add(aL);
    const spg = new THREE.BoxGeometry(6.5, 0.06, 0.9); spg.translate(0, 0, 0.45);
    const spR = new THREE.Mesh(spg, wmat); spR.position.set(8.5, -0.55, 1.6); spR.rotation.y = -0.3; root.add(spR);
    const spL = new THREE.Mesh(spg, wmat); spL.position.set(-8.5, -0.55, 1.6); spL.rotation.y = 0.3; root.add(spL);
    Object.assign(parts, { fR, fL, fR2, fL2, aR, aL, spR, spL });
    // двигатели
    const nac = M({ color: 0xe9ebee, roughness: 0.3, metalness: 0.35 });
    parts.fans = [];
    for (const s of [-1, 1]) {
      const g = new THREE.Group(); g.position.set(s * 5.75, -2.05, -5.2);
      const n = lathe([[1.0, -2.4], [1.12, -1.8], [1.14, 0.2], [1.06, 1.4], [0.95, 1.8]], 24, nac); g.add(n);
      const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.98, 0.98, 0.3, 24, 1, true), DARK()); inner.rotation.x = Math.PI / 2; inner.position.z = -1.55; g.add(inner);
      const fan = new THREE.Group(); fan.position.z = -1.5;
      const hub = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.6, 16), M({ color: 0x333333, metalness: 0.7 })); hub.rotation.x = -Math.PI / 2; hub.position.z = -0.2; fan.add(hub);
      for (let i = 0; i < 18; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.9, 0.04), M({ color: 0x55595e, metalness: 0.8 })); b.position.y = 0.48; const p = new THREE.Group(); p.rotation.z = i / 18 * Math.PI * 2; b.rotation.y = 0.5; p.add(b); fan.add(p); }
      g.add(fan); parts.fans.push(fan);
      const ex = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.2, 16), DARK()); ex.rotation.x = Math.PI / 2; ex.position.z = 2.3; g.add(ex);
      const py = new THREE.Mesh(new THREE.BoxGeometry(0.35, 1.0, 3.6), nac); py.position.set(0, 0.95, 0.4); g.add(py);
      root.add(g);
    }
    // оперение
    const tail = M({ color: tailCol, roughness: 0.35 });
    const hs = new THREE.Mesh(wingGeo(3.6, 1.4, 5.9, 32, 6, 0.4, 0.15), wmat); hs.position.set(0.4, 0.45, 13.0); root.add(hs); root.add(mirror(hs));
    const elg = new THREE.BoxGeometry(5.5, 0.08, 0.9); elg.translate(0, 0, 0.45);
    const elR = new THREE.Mesh(elg, wmat); elR.position.set(3.3, 0.72, 16.1); elR.rotation.y = -0.45; root.add(elR);
    const elL = new THREE.Mesh(elg, wmat); elL.position.set(-3.3, 0.72, 16.1); elL.rotation.y = 0.45; root.add(elL);
    const vs = new THREE.Mesh(wingGeo(5.6, 2.0, 6.2, 36, 0, 0.5, 0.2, { vertical: true }), tail); vs.position.set(0, 1.4, 11.5); root.add(vs);
    const rg = new THREE.BoxGeometry(0.14, 5.4, 1.1); rg.translate(0, 2.7, 0.55);
    const rud = new THREE.Mesh(rg, tail); rud.position.set(0, 1.6, 17.0); rud.rotation.x = -0.6; root.add(rud);
    Object.assign(parts, { elR, elL, rud });
    // шасси
    const gear = new THREE.Group();
    const gmat = GREY();
    for (const s of [-1, 1]) {
      const g = new THREE.Group(); g.position.set(s * 3.8, -1.6, 1.25);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 1.6, 8), gmat); leg.position.y = -0.8; g.add(leg);
      for (const w of [-0.35, 0.35]) { const wh = wheel(0.57, 0.38); wh.position.set(w, -1.4, 0); g.add(wh); }
      gear.add(g);
      parts['gear' + (s < 0 ? 'L' : 'R')] = g;
    }
    const ng = new THREE.Group(); ng.position.set(0, -1.7, -11.3);
    const nleg = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.4, 8), gmat); nleg.position.y = -0.7; ng.add(nleg);
    for (const w of [-0.22, 0.22]) { const wh = wheel(0.38, 0.25); wh.position.set(w, -1.47, 0); ng.add(wh); }
    gear.add(ng); parts.gearN = ng;
    root.add(gear);
    // огни
    const L = (c, x, y, z, s = 1.0) => { const sp = lightSprite(c, s); sp.position.set(x, y, z); root.add(sp); return sp; };
    parts.navL = L(0xff2a1a, -17.9, 0.2, 4.2, 1.2); parts.navR = L(0x22ff55, 17.9, 0.2, 4.2, 1.2); parts.navT = L(0xffffff, 0, 2.3, 19.0, 0.8);
    parts.beacon = L(0xff2020, 0, 2.15, 0, 1.4); parts.beacon2 = L(0xff2020, 0, -2.2, 2, 1.4);
    parts.strobeL = L(0xffffff, -18.0, 0.2, 4.5, 3); parts.strobeR = L(0xffffff, 18.0, 0.2, 4.5, 3); parts.strobeT = L(0xffffff, 0, 2.3, 19.2, 2);
    parts.land = L(0xfff3d0, -3.0, -1.7, -6.5, 2.4); parts.land2 = L(0xfff3d0, 3.0, -1.7, -6.5, 2.4);
    parts.eyeHide = [fus, fusB, cw];
    return { root, parts, kind: 'a320' };
  }


  /* общие детали новых моделей */
  function navLights(root, parts, lx, ly, lz, scale = 1) {
    const L = (c, x, y, z, s = 0.6) => { const sp = lightSprite(c, s * scale); sp.position.set(x, y, z); root.add(sp); return sp; };
    parts.navL = L(0xff2a1a, -lx, ly, lz); parts.navR = L(0x22ff55, lx, ly, lz);
    parts.strobeL = L(0xffffff, -lx - 0.05, ly, lz + 0.2, 1.6); parts.strobeR = L(0xffffff, lx + 0.05, ly, lz + 0.2, 1.6);
    return L;
  }
  function flame(color, size) {
    const sp = lightSprite(color, size);
    sp.material.opacity = 0.9;
    return sp;
  }
  function gearSet(root, parts, defGear, wheelR) {
    const gm = GREY();
    const mk = (g, key) => {
      const grp = new THREE.Group();
      const [x, y, z] = g.pos;
      grp.position.set(x, -0.2, z);
      const len = Math.abs(y) - 0.2 - wheelR;
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, len, 6), gm); leg.position.y = -len / 2; grp.add(leg);
      const wh = wheel(wheelR, wheelR * 0.7); wh.position.y = -len; grp.add(wh);
      root.add(grp); parts[key] = grp;
    };
    mk(defGear[0], 'gearN'); mk(defGear[1], 'gearL'); mk(defGear[2], 'gearR');
  }

  /* ---------------- Биплан «Шмель» ---------------- */
  function buildShmel(opts = {}) {
    const root = new THREE.Group(), parts = {};
    const skin = skinOf(opts.skin);
    const body = liveryMat('c172', skin);
    const [fusB, fus] = splitLathe([[0.08, -4.9], [0.22, -4.5], [0.42, -2.6], [0.58, -0.6], [0.64, 0.8], [0.62, 1.5], [0.6, 1.95]], -1.0, 18, body);
    root.add(fus, fusB);
    const cowl = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.62, 0.55, 20), M({ color: skin.tail === 'rainbow' ? '#5e35b1' : skin.tail, metalness: 0.5, roughness: 0.3 }));
    cowl.rotation.x = Math.PI / 2; cowl.position.z = -2.15; root.add(cowl);
    const wmat = wingMat(skin);
    const up = new THREE.Mesh(wingGeo(1.5, 1.35, 4.6, 0, 1.2, 0.17, 0.14), wmat); up.position.set(0, 1.25, -1.3); root.add(up, mirror(up));
    const lo = new THREE.Mesh(wingGeo(1.4, 1.25, 4.2, 0, 2.5, 0.16, 0.13), wmat); lo.position.set(0.45, -0.45, -0.95); root.add(lo, mirror(lo));
    const strutM = M({ color: 0x5a3b22, roughness: 0.6 });
    for (const sx of [-1, 1]) for (const dz of [-0.95, 0.15]) { const st = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.7, 6), strutM); st.position.set(sx * 2.9, 0.42, dz); root.add(st); }
    for (const sx of [-1, 1]) { const st = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.75, 6), strutM); st.position.set(sx * 0.35, 0.92, -0.9); root.add(st); }
    const ag = new THREE.BoxGeometry(1.5, 0.05, 0.3); ag.translate(0, 0, 0.15);
    const aR = new THREE.Mesh(ag, wmat); aR.position.set(3.7, 1.32, 0.05); const aL = new THREE.Mesh(ag, wmat); aL.position.set(-3.7, 1.32, 0.05); root.add(aR, aL);
    const fg = new THREE.BoxGeometry(1.6, 0.05, 0.3); fg.translate(0, 0, 0.15);
    const fR = new THREE.Mesh(fg, wmat); fR.position.set(2.0, -0.38, 0.3); const fL = new THREE.Mesh(fg, wmat); fL.position.set(-2.0, -0.38, 0.3); root.add(fR, fL);
    // кабина
    const pit = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.12, 0.9), DARK()); pit.position.set(0, 0.62, 0.35); root.add(pit);
    const scr = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.3, 0.04), GLASS()); scr.position.set(0, 0.78, -0.2); scr.rotation.x = -0.4; root.add(scr);
    // оперение
    const tm = solid(skin.tail);
    const hs = new THREE.Mesh(wingGeo(0.9, 0.6, 1.5, 10, 0, 0.1, 0.07), wmat); hs.position.set(0.1, 0.12, 3.7); root.add(hs, mirror(hs));
    const el = new THREE.BoxGeometry(3.0, 0.05, 0.35); el.translate(0, 0, 0.17); const elev = new THREE.Mesh(el, tm); elev.position.set(0, 0.13, 4.5); root.add(elev);
    const vs = new THREE.Mesh(wingGeo(1.1, 0.55, 1.15, 30, 0, 0.1, 0.07, { vertical: true }), tm); vs.position.set(0, 0.3, 3.6); root.add(vs);
    const rd = new THREE.BoxGeometry(0.05, 1.0, 0.4); rd.translate(0, 0.5, 0.2); const rud = new THREE.Mesh(rd, tm); rud.position.set(0, 0.32, 4.6); root.add(rud);
    // шасси с обтекателями
    for (const sx of [-1, 1]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.8, 0.1), GREY()); leg.position.set(sx * 0.65, -0.78, 0.25); leg.rotation.z = sx * 0.4; root.add(leg); const wh = wheel(0.26, 0.15); wh.position.set(sx * 0.95, -0.89, 0.25); root.add(wh); }
    const nl = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.55, 6), GREY()); nl.position.set(0, -0.82, -1.75); root.add(nl);
    const nw = wheel(0.2, 0.12); nw.position.set(0, -0.95, -1.75); root.add(nw);
    // винт
    const prop = new THREE.Group(); prop.position.set(0, 0, -2.5);
    const spin = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.42, 14), M({ color: skin.accent === 'rainbow' ? '#fff' : skin.accent, metalness: 0.4 })); spin.rotation.x = -Math.PI / 2; prop.add(spin);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.1, 0.035), M({ color: 0x5a3b22, roughness: 0.5 })); prop.add(blade);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.05, 32), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide })); prop.add(disc);
    root.add(prop);
    Object.assign(parts, { aR, aL, fR, fL, elev, rud, prop, blade, disc });
    const L = navLights(root, parts, 4.65, 1.28, -0.6);
    parts.navT = L(0xffffff, 0, 1.35, 4.9, 0.4); parts.beacon = L(0xff2020, 0, 1.5, 4.2, 0.6); parts.land = L(0xfff3d0, -2.0, -0.38, -1.0, 1.2);
    parts.eyeHide = [fus, fusB, cowl, prop, pit, scr];
    return { root, parts, kind: 'shmel' };
  }

  /* ---------------- Реактивный «Стриж» ---------------- */
  function buildStrizh(opts = {}) {
    const root = new THREE.Group(), parts = {};
    const skin = skinOf(opts.skin);
    const body = liveryMat('jet', skin, { roughness: 0.3 });
    const [fusB, fus] = splitLathe([[0.32, -6.4], [0.55, -6.0], [0.78, -4.0], [0.82, -1.5], [0.8, 1.0], [0.66, 3.0], [0.42, 4.4], [0.16, 5.3], [0.02, 5.65]], 0, 22, body);
    root.add(fus, fusB);
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), M({ color: 0x223844, roughness: 0.05, metalness: 0.7, transparent: true, opacity: 0.85 }));
    canopy.scale.set(0.5, 0.48, 1.7); canopy.position.set(0, 0.5, -2.2); root.add(canopy);
    const intakeM = M({ color: skin.wing || skin.body, roughness: 0.35 });
    for (const sx of [-1, 1]) {
      const it = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.62, 2.6), intakeM); it.position.set(sx * 0.82, 0.0, -0.75); root.add(it);
      const hole = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.52), DARK()); hole.position.set(sx * 0.82, 0.0, -2.06); hole.rotation.y = Math.PI; root.add(hole);
    }
    const wmat = wingMat(skin);
    const w = new THREE.Mesh(wingGeo(3.0, 1.2, 4.3, 22, -2, 0.26, 0.1), wmat); w.position.set(0.7, -0.15, -0.8); root.add(w, mirror(w));
    const ag = new THREE.BoxGeometry(1.4, 0.06, 0.4); ag.translate(0, 0, 0.2);
    const aR = new THREE.Mesh(ag, wmat); aR.position.set(3.7, -0.25, 1.15); aR.rotation.y = -0.2; const aL = new THREE.Mesh(ag, wmat); aL.position.set(-3.7, -0.25, 1.15); aL.rotation.y = 0.2; root.add(aR, aL);
    const fg = new THREE.BoxGeometry(1.6, 0.06, 0.45); fg.translate(0, 0, 0.22);
    const fR = new THREE.Mesh(fg, wmat); fR.position.set(1.8, -0.22, 1.55); const fL = new THREE.Mesh(fg, wmat); fL.position.set(-1.8, -0.22, 1.55); root.add(fR, fL);
    // законцовки — баки
    for (const sx of [-1, 1]) { const tk = new THREE.Mesh(new THREE.CapsuleGeometry ? new THREE.CapsuleGeometry(0.16, 1.4, 4, 10) : new THREE.CylinderGeometry(0.16, 0.16, 1.6, 10), solid(skin.tail)); tk.rotation.x = Math.PI / 2; tk.position.set(sx * 5.0, -0.3, 1.0); root.add(tk); }
    const tm = solid(skin.tail);
    const hs = new THREE.Mesh(wingGeo(1.4, 0.7, 2.0, 35, -4, 0.12, 0.06), wmat); hs.position.set(0.25, 0.25, 4.3); root.add(hs, mirror(hs));
    const elg = new THREE.BoxGeometry(1.7, 0.05, 0.4); elg.translate(0, 0, 0.2);
    const elR = new THREE.Mesh(elg, tm); elR.position.set(1.2, 0.2, 5.55); const elL = new THREE.Mesh(elg, tm); elL.position.set(-1.2, 0.2, 5.55); root.add(elR, elL);
    const vs = new THREE.Mesh(wingGeo(2.2, 0.9, 2.0, 40, 0, 0.16, 0.07, { vertical: true }), tm); vs.position.set(0, 0.7, 3.4); root.add(vs);
    const rd = new THREE.BoxGeometry(0.07, 1.3, 0.45); rd.translate(0, 0.65, 0.22); const rud = new THREE.Mesh(rd, tm); rud.position.set(0, 1.0, 5.5); rud.rotation.x = -0.55; root.add(rud);
    const noz = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.3, 0.6, 16, 1, true), M({ color: 0x3a3a3a, metalness: 0.8, roughness: 0.3, side: THREE.DoubleSide })); noz.rotation.x = Math.PI / 2; noz.position.z = 6.55; root.add(noz);
    const fl1 = flame(0xff8a2a, 1.6); fl1.position.set(0, 0, 7.1); root.add(fl1);
    parts.flames = [fl1]; parts.flameBase = [1.6];
    gearSet(root, parts, AIRCRAFT.strizh.gear, 0.32);
    Object.assign(parts, { aR, aL, fR, fL, elR, elL, rud });
    const L = navLights(root, parts, 5.0, -0.3, 1.6);
    parts.navT = L(0xffffff, 0, 2.3, 5.6, 0.4); parts.beacon = L(0xff2020, 0, 0.9, 0.8, 0.6); parts.land = L(0xfff3d0, 0, -0.9, -3.0, 1.4);
    parts.eyeHide = [fus, fusB, canopy];
    return { root, parts, kind: 'strizh' };
  }

  /* ---------------- Космоплан «Комета» ---------------- */
  function buildKometa(opts = {}) {
    const root = new THREE.Group(), parts = {};
    const skin = skinOf(opts.skin);
    const body = liveryMat('jet', skin, { roughness: 0.25, metalness: 0.35 });
    const [fusB, fus] = splitLathe([[0.6, -10.5], [1.1, -10.0], [1.4, -7.0], [1.5, -2.0], [1.45, 3.0], [1.2, 6.0], [0.8, 8.0], [0.35, 9.3], [0.05, 9.95]], 0, 26, body);
    for (const f of [fus, fusB]) { f.scale.set(1.15, 0.85, 1); root.add(f); }
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(1, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2), M({ color: 0x1b3d66, roughness: 0.05, metalness: 0.85, emissive: 0x0a2a55, emissiveIntensity: 0.4 }));
    canopy.scale.set(0.8, 0.6, 2.4); canopy.position.set(0, 0.9, -6.3); root.add(canopy);
    const wmat = wingMat(skin);
    const w = new THREE.Mesh(wingGeo(11, 1.3, 6.6, 56, -1, 0.65, 0.12), wmat); w.position.set(1.3, -0.5, -4.2); root.add(w, mirror(w));
    const eg = new THREE.BoxGeometry(3.6, 0.1, 0.9); eg.translate(0, 0, 0.45);
    const aR = new THREE.Mesh(eg, wmat); aR.position.set(4.6, -0.55, 6.55); const aL = new THREE.Mesh(eg, wmat); aL.position.set(-4.6, -0.55, 6.55); root.add(aR, aL);
    const fR = new THREE.Mesh(eg, wmat); fR.position.set(2.2, -0.55, 6.6); fR.scale.x = 0.5; const fL = new THREE.Mesh(eg, wmat); fL.position.set(-2.2, -0.55, 6.6); fL.scale.x = 0.5; root.add(fR, fL);
    const tm = solid(skin.tail);
    const vt = new THREE.Mesh(wingGeo(3.4, 1.0, 2.8, 52, 0, 0.3, 0.1, { vertical: true }), tm); vt.position.set(1.15, 0.7, 4.6); vt.rotation.z = -0.38; root.add(vt);
    const vt2 = vt.clone(); vt2.position.x = -1.15; vt2.rotation.z = 0.38; root.add(vt2);
    const can = new THREE.Mesh(wingGeo(1.3, 0.45, 1.6, 40, 4, 0.12, 0.06), wmat); can.position.set(1.2, 0.0, -6.4); root.add(can, mirror(can));
    const rd = new THREE.BoxGeometry(0.07, 1.6, 0.5); rd.translate(0, 0.8, 0.25);
    const rud = new THREE.Mesh(rd, tm); rud.position.set(1.85, 1.1, 7.6); rud.rotation.z = -0.38; root.add(rud);
    const rud2 = new THREE.Mesh(rd, tm); rud2.position.set(-1.85, 1.1, 7.6); rud2.rotation.z = 0.38; root.add(rud2);
    // светящиеся полосы
    const glowCol = skin.glow ? skin.main : (skin.accent === 'rainbow' ? '#7df9ff' : '#7df9ff');
    const led = new THREE.MeshBasicMaterial({ color: glowCol });
    for (const sx of [-1, 1]) { const strip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 12), led); strip.position.set(sx * 1.62, 0.1, -1); root.add(strip); }
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 1), led);
    // сопла
    parts.flames = []; parts.flameBase = [];
    for (const sx of [-1, 1]) {
      const noz = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.5, 1.0, 20, 1, true), M({ color: 0x2c2c33, metalness: 0.9, roughness: 0.25, side: THREE.DoubleSide })); noz.rotation.x = Math.PI / 2; noz.position.set(sx * 0.8, -0.1, 10.6); root.add(noz);
      const ring = new THREE.Mesh(new THREE.CircleGeometry(0.5, 20), new THREE.MeshBasicMaterial({ color: 0x66d9ff })); ring.position.set(sx * 0.8, -0.1, 10.55); root.add(ring);
      const f1 = flame(0x55ccff, 3.2); f1.position.set(sx * 0.8, -0.1, 11.6); root.add(f1);
      const f2 = flame(0xffffff, 1.6); f2.position.set(sx * 0.8, -0.1, 11.1); root.add(f2);
      parts.flames.push(f1, f2); parts.flameBase.push(3.2, 1.6);
    }
    gearSet(root, parts, AIRCRAFT.kometa.gear, 0.45);
    Object.assign(parts, { aR, aL, fR, fL, rud, rud2 });
    const L = navLights(root, parts, 7.95, -0.6, 6.0, 1.3);
    parts.navT = L(0xffffff, 0, 1.0, 10.8, 0.5); parts.beacon = L(0xff2020, 0, 1.25, 1.0, 0.8); parts.land = L(0xfff3d0, 0, -1.6, -6.2, 2);
    parts.eyeHide = [fus, fusB, canopy];
    return { root, parts, kind: 'kometa' };
  }

  function shadowBlob() {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.3)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    const geo = new THREE.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
    m.renderOrder = 2;
    return m;
  }

  /* ---------- крушение: взрыв, огонь, дым, обломки ---------- */
  let FIRE_TEX = null, SMOKE_TEX = null;
  function puffTex(inner, outer) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    gr.addColorStop(0, inner); gr.addColorStop(0.45, outer); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }
  class CrashFX {
    constructor(scene) { this.scene = scene; this.parts = []; this.debris = []; this.emitters = []; this.t = 0; this.active = false; }
    explode(model, ac, water) {
      if (this.active) return;
      this.active = true;
      if (!FIRE_TEX) { FIRE_TEX = puffTex('rgba(255,250,210,1)', 'rgba(255,120,20,0.85)'); SMOKE_TEX = puffTex('rgba(70,66,62,0.9)', 'rgba(40,38,36,0.5)'); }
      const big = ac.def.kind === 'jet' ? 2.4 : 1;
      this.big = big;
      const v = ac.v.clone();
      // обломки: каждая часть самолёта летит сама (огни гаснут)
      model.root.traverse((o) => { if (o.isSprite) o.visible = false; });
      const holder = model.activeBody ? model.activeBody() : model.root;
      const kids = holder.children.slice();
      for (const k of kids) {
        if (k.isSprite) { k.visible = false; continue; }
        k.visible = true;
        this.scene.attach(k);
        const dir = new THREE.Vector3(Math.random() - 0.5, 0.3 + Math.random() * 0.7, Math.random() - 0.5).normalize();
        const sp = (water ? 3 : 6 + Math.random() * 10) * Math.sqrt(big);
        this.debris.push({ o: k, v: v.clone().multiplyScalar(water ? 0.2 : 0.35).add(dir.multiplyScalar(sp)), w: new THREE.Vector3((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6), rest: false });
      }
      model.root.visible = false;
      model.crashed = true;
      const p = ac.p.clone(); p.y = Math.max(1, p.y);
      if (water) {
        for (let i = 0; i < 60; i++) this.spawn('splash', p, new THREE.Vector3((Math.random() - 0.5) * 16, 6 + Math.random() * 18, (Math.random() - 0.5) * 16).multiplyScalar(Math.sqrt(big)), 2.5, 3 * big, 10 * big);
        return;
      }
      // огненный шар
      for (let i = 0; i < 46; i++) this.spawn('fire', p, new THREE.Vector3((Math.random() - 0.5) * 24, Math.random() * 16, (Math.random() - 0.5) * 24).multiplyScalar(big * 0.7), 1.2 + Math.random() * 1.2, 4 * big, (16 + Math.random() * 12) * big);
      for (let i = 0; i < 24; i++) this.spawn('smoke', p, new THREE.Vector3((Math.random() - 0.5) * 8, 4 + Math.random() * 6, (Math.random() - 0.5) * 8), 5 + Math.random() * 3, 8 * big, 34 * big);
      // ударная вспышка
      this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: FIRE_TEX, color: 0xfff2c0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      this.flash.position.copy(p); this.flash.scale.setScalar(10); this.scene.add(this.flash);
      this.flashT = 0;
      // горящие обломки
      this.debris.forEach((d, i) => { if (i % 2 === 0) this.emitters.push({ d, t: 0, life: 14 + Math.random() * 8 }); });
      this.emitters.push({ pos: p.clone(), t: 0, life: 25 });
    }
    spawn(type, pos, vel, life, s0, s1) {
      const mat = new THREE.SpriteMaterial({ map: type === 'smoke' ? SMOKE_TEX : FIRE_TEX, color: type === 'splash' ? 0xdfefff : 0xffffff, transparent: true, depthWrite: false, blending: type === 'smoke' || type === 'splash' ? THREE.NormalBlending : THREE.AdditiveBlending });
      const sp = new THREE.Sprite(mat);
      sp.position.copy(pos);
      sp.scale.setScalar(s0);
      sp.renderOrder = type === 'smoke' ? 9 : 10;
      this.scene.add(sp);
      this.parts.push({ sp, type, v: vel, age: 0, life, s0, s1 });
    }
    update(dt) {
      if (!this.active) return;
      this.t += dt;
      if (this.flash) { this.flashT += dt; this.flash.scale.setScalar(10 + this.flashT * 260 * this.big); this.flash.material.opacity = Math.max(0, 1 - this.flashT * 3); if (this.flashT > 0.4) { this.scene.remove(this.flash); this.flash = null; } }
      for (const d of this.debris) {
        if (d.rest) continue;
        d.v.y -= 9.8 * dt;
        d.o.position.addScaledVector(d.v, dt);
        d.o.rotateX(d.w.x * dt); d.o.rotateY(d.w.y * dt); d.o.rotateZ(d.w.z * dt);
        if (d.o.position.y < 0.4) {
          d.o.position.y = 0.4; d.v.y *= -0.25; d.v.x *= 0.55; d.v.z *= 0.55; d.w.multiplyScalar(0.5);
          if (d.v.lengthSq() < 0.5) d.rest = true;
        }
      }
      for (const e of this.emitters) {
        e.t += dt;
        if (e.t > e.life) continue;
        const pos = e.d ? e.d.o.position : e.pos;
        const k = 1 - e.t / e.life;
        if (Math.random() < dt * 14 * k) this.spawn('fire', pos, new THREE.Vector3((Math.random() - 0.5) * 2, 2 + Math.random() * 4, (Math.random() - 0.5) * 2), 0.6 + Math.random() * 0.6, 1.5 * this.big, (4 + Math.random() * 3) * this.big);
        if (Math.random() < dt * 5) this.spawn('smoke', pos, new THREE.Vector3((Math.random() - 0.5) * 1.5, 3 + Math.random() * 3, (Math.random() - 0.5) * 1.5), 6 + Math.random() * 4, 3 * this.big, 22 * this.big);
      }
      for (let i = this.parts.length - 1; i >= 0; i--) {
        const p = this.parts[i];
        p.age += dt;
        const f = p.age / p.life;
        if (f >= 1) { this.scene.remove(p.sp); p.sp.material.dispose(); this.parts.splice(i, 1); continue; }
        if (p.type === 'splash') p.v.y -= 9.8 * dt;
        else p.v.multiplyScalar(1 - dt * (p.type === 'fire' ? 1.5 : 0.4));
        if (p.type === 'smoke') p.v.y += dt * 1.2;
        p.sp.position.addScaledVector(p.v, dt);
        p.sp.scale.setScalar(p.s0 + (p.s1 - p.s0) * Math.sqrt(f));
        p.sp.material.opacity = p.type === 'fire' ? (1 - f) * (0.8 + Math.random() * 0.2) : (p.type === 'smoke' ? 0.55 * (1 - f) : 0.9 * (1 - f));
        if (p.type === 'fire') p.sp.material.color.setRGB(1, 0.75 - f * 0.45, 0.4 - f * 0.4);
      }
    }
    dispose() {
      for (const p of this.parts) { this.scene.remove(p.sp); p.sp.material.dispose(); }
      for (const d of this.debris) this.scene.remove(d.o);
      if (this.flash) this.scene.remove(this.flash);
      this.parts = []; this.debris = []; this.emitters = []; this.active = false;
    }
  }

  const LIGHT_KEYS = ['navL', 'navR', 'navT', 'beacon', 'beacon2', 'strobeL', 'strobeR', 'strobeT', 'land', 'land2'];
  /* огни переносим на общий корень: их позиции заданы в осях самолёта и нужны любой модели (процедурной и загруженной) */
  function liftLights(parts, from, to) {
    for (const k of LIGHT_KEYS) { const s = parts[k]; if (s && s.parent === from) { from.remove(s); to.add(s); } }
  }
  /* анимация подвижных частей одной модели. c: { fl — закрылки 0…1, fd — угол закрылков, ang — угол винта, rpm } */
  function animParts(P, ac, c, dt) {
    const s = ac.surf;
    const R = (o, ax, v) => { if (o) o.rotation[ax] = v; };
    R(P.aR, 'x', s.a * 0.35); R(P.aL, 'x', -s.a * 0.35);
    R(P.elev, 'x', -s.e * 0.4); R(P.elR, 'x', -s.e * 0.35); R(P.elL, 'x', -s.e * 0.35);
    R(P.rud, 'y', -s.r * 0.4); R(P.rud2, 'y', -s.r * 0.4);
    R(P.fR, 'x', c.fd); R(P.fL, 'x', c.fd); R(P.fR2, 'x', c.fd); R(P.fL2, 'x', c.fd);
    R(P.spR, 'x', -ac.spoilerPos * 0.8); R(P.spL, 'x', -ac.spoilerPos * 0.8);
    /* движители: выдвижение закрылков и предкрылков, створки, «усы» Ту-144 */
    if (P.movers) for (const m of P.movers) {
      let k = m.by === 'gear' ? (ac.def.gearFixed ? 1 : ac.gearPos) : m.by === 'spoiler' ? ac.spoilerPos : m.by === 'flapsAny' ? Math.min(1, c.fl * 4) : c.fl;
      if (m.k0 !== undefined) k = clamp((k - m.k0) / (m.k1 - m.k0), 0, 1);   // своя часть хода (створки — в начале уборки)
      if (m.d) m.o.position.copy(m.base).addScaledVector(m.d, k);
      if (m.rx !== undefined) m.o.rotation.x = m.rx * k;
      if (m.rx1 !== undefined) m.o.rotation.x = m.rx0 + (m.rx1 - m.rx0) * k;
      if (m.ry1 !== undefined) m.o.rotation.y = m.ry0 + (m.ry1 - m.ry0) * k;
      if (m.rz1 !== undefined) m.o.rotation.z = m.rz0 + (m.rz1 - m.rz0) * k;
      if (m.hide) m.o.visible = k > 0.03;
    }
    const props = P.props || (P.prop ? [P.prop] : null);
    if (props) {
      for (const p of props) p.rotation.z = c.ang;
      for (const b of P.blades || (P.blade ? [P.blade] : [])) b.visible = c.rpm < 900;
      for (const d of P.discs || (P.disc ? [P.disc] : [])) d.material.opacity = c.rpm > 400 ? clamp(c.rpm / 2600, 0.06, 0.16) : 0;
    }
    /* вентиляторов на модели может быть больше, чем двигателей в физике (3, 4 и 6 моторов): крутим все */
    if (P.fans) { const ne = ac.engines.length; P.fans.forEach((f, i) => { const e = ac.engines[i % ne]; if (f && e) f.rotation.z += e.n1 / 100 * 60 * dt; }); }
    if (P.gearL && P.gearR && P.gearN && !ac.def.gearFixed) {
      const g = ac.gearPos;
      // основные стойки убираются внутрь к фюзеляжу, носовая — вперёд
      P.gearL.rotation.z = (1 - g) * 1.5; P.gearR.rotation.z = (1 - g) * -1.5; P.gearN.rotation.x = (1 - g) * 1.6;
      P.gearL.visible = P.gearR.visible = P.gearN.visible = g > 0.03;
      if (P.gearX) for (const o of P.gearX) o.visible = g > 0.03;
    }
    /* то, что стоит только на стоянке (хвостовая опора Ил-62) */
    if (P.parkOnly) { const on = ac.onGround && (ac.gs || 0) < 0.5; for (const o of P.parkOnly) o.visible = on; }
  }

  class PlaneModel {
    constructor(scene, ac, skin) {
      this.ac = ac;
      this.scene = scene;
      this.fx = new CrashFX(scene);
      this.skin = skin || 'classic';
      const b = window.buildPlane(ac.def.id, this.skin);
      this.root = new THREE.Group(); this.root.name = 'plane-' + ac.def.id;
      this.body = b.root; this.root.add(this.body);
      this.parts = b.parts; this.kind = b.kind;
      liftLights(this.parts, this.body, this.root);
      this.glb = null;
      this.envMats = [];
      applyEnv(this.root, this.envMats);
      scene.add(this.root);
      this.shadow = shadowBlob();
      scene.add(this.shadow);
      this.propAng = 0;
      this.t = 0;
      // настоящая модель из открытых источников, если есть для этого самолёта и раскраски
      if (hasAsset(ac.def.id, this.skin)) {
        assetInstance(ac.def.id).then((g) => {
          if (this.disposed || this.crashed) return;
          this.glb = g; applyEnv(g.root, this.envMats); this.root.add(g.root);
          if (this.root.userData.postShadow) g.root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        }).catch(() => { /* остаётся процедурная */ });
      }
    }

    /* часть, которая сейчас на экране: загруженная модель или процедурная */
    activeBody() { return this.glb && this.glb.root.visible ? this.glb.root : this.body; }

    update(dt, cockpitView) {
      const ac = this.ac, P = this.parts;
      this.t += dt;
      this.fx.update(dt);
      if (this.crashed) { this.shadow.visible = false; return; }
      this.root.position.copy(ac.p);
      this.root.quaternion.copy(ac.q);
      const fl = ac.flaps / (ac.def.flaps.deg.length - 1);
      const prop = ac.def.kind === 'prop';
      const rpm = ac.engines[0] ? ac.engines[0].rpm || 0 : 0;
      if (prop) this.propAng += rpm / 60 * Math.PI * 2 * dt;
      const c = { fl, fd: prop ? ac.flaps * (ac.def.flaps.deg[1] || 10) * DEG : fl * 0.7, ang: this.propAng, rpm };
      animParts(P, ac, c, dt);
      if (this.glb) animParts(this.glb.parts, ac, c, dt);
      if (P.tick) P.tick(ac, dt, this);
      if (P.flames) {
        P.flames.forEach((f, i) => {
          const e = ac.engines[Math.min(ac.engines.length - 1, Math.floor(i / (P.flames.length / ac.engines.length)))];
          const k = e && e.running ? clamp((e.n1 - 18) / 80, 0, 1) : 0;
          f.visible = k > 0.03;
          const fl2 = 0.85 + Math.random() * 0.3;
          const sz = P.flameBase[i] * (0.35 + k * 1.25) * fl2;
          f.scale.set(sz, sz, sz);
          f.material.opacity = 0.35 + k * 0.6;
        });
      }
      // огни
      const sys = ac.sys, pw = ac.powered();
      const strobe = (this.t % 1.2) < 0.06 || ((this.t % 1.2) > 0.15 && (this.t % 1.2) < 0.2);
      const beacon = (this.t % 1.0) < 0.12;
      const vis = (o, v) => { if (o) o.visible = !!v; };
      const navOn = sys.nav && pw, bcnOn = sys.beacon && pw && beacon, strOn = sys.strobe && pw && strobe, landOn = sys.landing && pw;
      vis(P.navL, navOn); vis(P.navR, navOn); vis(P.navT, navOn);
      vis(P.beacon, bcnOn); vis(P.beacon2, bcnOn);
      vis(P.strobeL, strOn); vis(P.strobeR, strOn); vis(P.strobeT, strOn);
      vis(P.land, landOn); vis(P.land2, landOn);
      vis(P.taxi, sys.taxi && pw && ac.gearPos > 0.9);
      // отражения неба: если у сцены есть своё окружение (js/post.js) — берём его, иначе своё простое небо,
      // и оно тускнеет вместе с солнцем (ночью металл не блестит)
      const own = !this.scene.environment;
      if (own !== this.envOwn) {
        this.envOwn = own;
        for (const m of this.envMats) { m.envMap = own ? skyEnv() : null; m.needsUpdate = true; }
        this.envK = -1;
      }
      if (!this.sun) this.sun = this.scene.getObjectByProperty('isDirectionalLight', true) || false;
      if (own && this.sun) {
        const k = clamp(this.sun.intensity, 0.12, 1);
        if (Math.abs(k - this.envK) > 0.03) { this.envK = k; for (const m of this.envMats) m.envMapIntensity = m.userData.envBase * k; }
      } else if (!own && this.envK !== 1) { this.envK = 1; for (const m of this.envMats) m.envMapIntensity = 1; }
      // вид из кабины: прячем фюзеляж; у больших самолётов (размах больше 20 м) — всю модель.
      // Загруженная модель — цельная, поэтому из кабины всегда видна процедурная
      const span = ac.def.b || 11;
      const useGlb = !!this.glb && !cockpitView;
      this.body.visible = !useGlb;
      if (this.glb) this.glb.root.visible = useGlb;
      if (P.eyeHide) for (const m of P.eyeHide) m.visible = !cockpitView;
      this.root.visible = !(cockpitView && span > 20);
      // тень — по размаху крыла
      const h = Math.max(0, ac.p.y);
      const sz = span * 1.08 * (1 + h / 60);
      this.shadow.visible = h < 250;
      this.shadow.position.set(ac.p.x + 0, 0.08, ac.p.z);
      this.shadow.scale.set(sz, 1, sz);
      this.shadow.material.opacity = clamp(1 - h / 250, 0, 1);
    }

    explode(water) { this.fx.explode(this, this.ac, water); }
    dispose(scene) {
      this.disposed = true;
      const debris = this.fx.debris.map((d) => d.o);
      this.fx.dispose(); scene.remove(this.root); scene.remove(this.shadow);
      // текстуры раскраски большие (до 4096×1024): отдаём память видеокарты сразу
      try { disposeTree(this.root); for (const o of debris) disposeTree(o); this.shadow.geometry.dispose(); this.shadow.material.map.dispose(); this.shadow.material.dispose(); } catch (e) { /* уже освобождено */ }
    }
  }

  /* реестр конструкторов моделей: id самолёта → функция({ skin, q }) → { root, parts, kind }.
     Новые самолёты и детальные модели добавляет js/fleet.js. */
  const PLANE_BUILDERS = { c172: buildC172, a320: buildA320, shmel: buildShmel, strizh: buildStrizh, kometa: buildKometa };
  window.PLANE_BUILDERS = PLANE_BUILDERS;
  /* opts.q — качество (low | medium | high); по умолчанию из настроек игрока */
  window.buildPlane = (id, skinId, opts) => {
    const def = typeof AIRCRAFT !== 'undefined' ? AIRCRAFT[id] : null;
    const B = PLANE_BUILDERS[id] || (def && def.kind === 'jet' ? buildA320 : buildC172);
    const o = Object.assign({}, opts || {}, { skin: skinId });
    o.q = quality(o);
    let b;
    try { b = B(o); } catch (e) {
      // детальная модель не построилась — показываем простую, игра не должна падать
      console.error('Модель самолёта ' + id + ' не построилась, показываю простую', e);
      b = (def && def.kind === 'jet' ? buildA320 : buildC172)({ skin: skinId });
    }
    if (!b.parts) b.parts = {};
    return b;
  };
  window.ModelKit = {
    M, WHITE, GLASS, DARK, GREY, RUBBER, lathe, wingGeo, mirror, lightSprite, wheel, bandFill, rngFrom, paintPattern, glowMap,
    liveryTexture, wingTexture, liveryMat, wingMat, skinOf, solid, splitLathe, navLights, flame, gearSet, shadowBlob, LIVERIES,
    quality, Bin, mergeGeos, skyEnv, applyEnv, disposeTree, liftLights, animParts, LIGHT_KEYS,
    assets: { register: registerAsset, has: hasAsset, instance: assetInstance, list: ASSETS },
  };
  window.PlaneModel = PlaneModel;
  /* kind: 'c172' | 'a320' | 'jet' или id самолёта из js/fleet.js (у него своя текстура с окнами) */
  window.liveryPreview = (kind, id) => liveryTexture(kind, skinOf(id)).image;
})();
