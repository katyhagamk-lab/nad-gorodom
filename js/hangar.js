/* Над городом — 3D-ангар: просмотр модели самолёта в магазине.
   Hangar.mount(containerEl, { aircraft, skin, controls }) → { set(aircraft, skin), dispose(), look(yaw, pitch, zoom, focus), mech({ gear, flaps, lights }), resize(), canvas }
   focus — показать деталь крупно: 'nose' (кабина), 'gear' (шасси), 'engine' (двигатель), 'tail' (хвост) или null (весь самолёт).
   Кнопки поверх просмотра (можно выключить: controls: false): шасси, закрылки, огни и «крупно».
   Свой маленький WebGL-рендерер в своём canvas: студийный свет, подиум с тенью и отражением.
   Мышь или палец — вращение, колёсико или щипок — масштаб, двойной щелчок — вид по умолчанию.
   Пока пользователь не трогает модель, она медленно вращается сама. */
'use strict';

(function () {
  const DEG2 = Math.PI / 180;
  const cl = (v, a, b) => (v < a ? a : v > b ? b : v);

  function gradientTexture(stops, w, h, radial) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d');
    const gr = radial ? g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2) : g.createLinearGradient(0, 0, 0, h);
    for (const [p, col] of stops) gr.addColorStop(p, col);
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding;
    return t;
  }

  /* освобождаем всё, что создано для модели (общие кэшируемые ресурсы помечены userData.shared) */
  function disposeTree(root) {
    const seen = new Set();
    const tex = (t) => { if (t && t.isTexture && !seen.has(t) && !(t.userData && t.userData.shared)) { seen.add(t); t.dispose(); } };
    root.traverse((o) => {
      if (o.geometry && !seen.has(o.geometry) && !(o.geometry.userData && o.geometry.userData.shared)) { seen.add(o.geometry); o.geometry.dispose(); }
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) {
        if (seen.has(m)) continue; seen.add(m);
        for (const k of ['map', 'emissiveMap', 'alphaMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'envMap']) tex(m[k]);
        if (!(m.userData && m.userData.shared)) m.dispose();
      }
    });
  }

  /* мягкое окружение для бликов на металле: небо-градиент и несколько светлых «софтбоксов» */
  function makeEnvironment(renderer) {
    const sc = new THREE.Scene();
    const sky = new THREE.Mesh(new THREE.SphereGeometry(50, 24, 12), new THREE.MeshBasicMaterial({ map: gradientTexture([[0, '#8f9db3'], [0.45, '#5d6f8c'], [0.55, '#1f2a3d'], [1, '#0a0e16']], 8, 128), side: THREE.BackSide }));
    sc.add(sky);
    const box = (x, y, z, w, h, col) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); sc.add(m); };
    box(-22, 26, 18, 22, 12, 0xffffff); box(26, 18, -14, 14, 9, 0xc8d8f0); box(0, 34, -24, 24, 6, 0xf0e2c8);
    const pm = new THREE.PMREMGenerator(renderer);
    const rt = pm.fromScene(sc, 0.03);
    pm.dispose();
    sc.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
    return rt;
  }

  function mount(container, opts = {}) {
    if (!container || typeof THREE === 'undefined') return { set() {}, dispose() {}, look() {}, resize() {}, canvas: null };
    const canvas = document.createElement('canvas');
    canvas.className = 'hangar-canvas';
    canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;cursor:grab;outline:none;border-radius:inherit';
    canvas.setAttribute('aria-label', 'Трёхмерная модель самолёта: вращайте мышью или пальцем');
    container.appendChild(canvas);

    let renderer;
    try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: !!opts.transparent, powerPreference: 'high-performance' }); }
    catch (e) {
      canvas.remove();
      const note = document.createElement('div');
      note.style.cssText = 'display:flex;align-items:center;justify-content:center;width:100%;height:100%;color:#9fb0c8;font-size:14px;text-align:center;padding:12px;box-sizing:border-box';
      note.textContent = 'Трёхмерный просмотр недоступен на этом устройстве';
      container.appendChild(note);
      return { set() {}, dispose() { note.remove(); }, look() {}, resize() {}, canvas: null };
    }
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();
    let bgTex = null;
    if (!opts.transparent) { bgTex = gradientTexture([[0, '#0d1626'], [0.42, '#1d3557'], [0.6, '#31517c'], [0.63, '#22395a'], [1, '#0b1321']], 4, 256); scene.background = bgTex; }
    const envRT = makeEnvironment(renderer);
    scene.environment = envRT.texture;

    const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 2000);
    const hemi = new THREE.HemisphereLight(0xdfeaff, 0x26303f, 0.38);
    const key = new THREE.DirectionalLight(0xffffff, 0.85);
    const fill = new THREE.DirectionalLight(0xa9c8ff, 0.2);
    const rim = new THREE.DirectionalLight(0xffe4c0, 0.3);
    key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004;
    scene.add(hemi, key, key.target, fill, rim);

    // подиум: круглый пол с плавным краем, светящееся кольцо
    const floorAlpha = gradientTexture([[0, '#ffffff'], [0.55, '#ffffff'], [0.85, '#3a3a3a'], [1, '#000000']], 256, 256, true);
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x1b2c47, roughness: 0.5, metalness: 0.1, transparent: true, opacity: 0.8, alphaMap: floorAlpha, envMapIntensity: 0.35 });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(1, 72), floorMat);
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; floor.renderOrder = 2;
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x58b4ff, transparent: true, opacity: 0.55 });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 96), ringMat);
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.01; ring.renderOrder = 3;
    scene.add(floor, ring);

    const turn = new THREE.Group();       // поворотный круг
    const refl = new THREE.Group();       // зеркальное отражение под полом
    refl.scale.y = -1;
    scene.add(turn, refl);

    const S = {
      id: null, skin: null, model: null, clone: null, radius: 10, height: 4, glb: null, pairs: [],
      focus: null, fk: 0, fpts: {}, fpt: new THREE.Vector3(), fr: 3, propAng: 0,
      mech: { g: 1, f: 0 }, mt: { g: 1, f: 0 }, lights: false, mechDirty: true,
      yaw: opts.yaw !== undefined ? opts.yaw : -0.65, pitch: opts.pitch !== undefined ? opts.pitch : 0.24, zoom: 1,
      vyaw: 0, idle: 99, auto: opts.autoRotate !== false, disposed: false, raf: 0, last: 0, gone: 0, w: 0, h: 0, t: 0,
    };

    function clearModel() {
      clearRefl();
      if (S.glb) { turn.remove(S.glb.root); disposeTree(S.glb.root); S.glb = null; }
      if (S.model) { turn.remove(S.model.root); disposeTree(S.model.root); S.model = null; }
    }
    // отражение: копия разделяет геометрию и материалы с оригиналом; пары узлов нужны, чтобы двигать в отражении шасси и закрылки
    function clearRefl() { while (refl.children.length) refl.remove(refl.children[0]); S.clone = null; S.pairs = []; }
    function buildRefl() {
      clearRefl();
      for (const src of [S.model && S.model.root, S.glb && S.glb.root]) {
        if (!src) continue;
        const cl2 = src.clone(true), a = [], b = [];
        src.traverse((o) => a.push(o)); cl2.traverse((o) => b.push(o));
        for (let i = 0; i < a.length && i < b.length; i++) {
          if (b[i].isSprite) { b[i].visible = false; continue; }
          if (b[i].isMesh) { b[i].castShadow = false; b[i].receiveShadow = false; }
          S.pairs.push(a[i], b[i]);
        }
        refl.add(cl2); if (!S.clone) S.clone = cl2;
      }
    }
    function syncRefl() {
      const p = S.pairs;
      for (let i = 0; i < p.length; i += 2) { const o = p[i], c = p[i + 1]; c.position.copy(o.position); c.quaternion.copy(o.quaternion); c.scale.copy(o.scale); c.visible = o.visible; }
    }
    // подвижные части: шасси, закрылки, предкрылки — тем же кодом, что и в полёте (ModelKit.animParts)
    const fakeAc = { surf: { a: 0, e: 0, r: 0 }, def: { gearFixed: true, flaps: { deg: [0, 10] }, kind: 'jet' }, gearPos: 1, spoilerPos: 0, engines: [], onGround: true, gs: 0, flaps: 0 };
    function applyMech(dt) {
      const M = S.model, K = window.ModelKit;
      if (!M || !K || !K.animParts) return;
      const d = (typeof AIRCRAFT !== 'undefined' && AIRCRAFT[S.id]) || null;
      fakeAc.def = d || fakeAc.def;
      fakeAc.gearPos = S.mech.g;
      const deg = fakeAc.def.flaps && fakeAc.def.flaps.deg || [0, 10], n = deg.length - 1;
      const prop = fakeAc.def.kind === 'prop';
      const c = { fl: S.mech.f, fd: prop ? S.mech.f * n * (deg[1] || 10) * DEG2 : S.mech.f * 0.7, ang: S.propAng, rpm: 0 };
      K.animParts(M.parts, fakeAc, c, dt);
      if (S.glb) K.animParts(S.glb.parts, fakeAc, c, dt);
    }

    function set(aircraft, skin) {
      if (S.disposed) return;
      const id = aircraft || S.id || 'c172', sk = skin || 'classic';
      if (S.model && id === S.id && sk === S.skin) return;
      clearModel();
      S.id = id; S.skin = sk;
      let b;
      try { b = window.buildPlane(id, sk); } catch (e) { console.error('Hangar: не удалось построить модель', id, e); return; }
      const P = b.parts || {};
      b.root.updateMatrixWorld(true);
      // габариты по сеткам (без огней-спрайтов)
      const box = new THREE.Box3(), tmp = new THREE.Box3();
      b.root.traverse((o) => {
        if (!o.isMesh || !o.geometry) return;
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        tmp.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld); box.union(tmp);
        o.castShadow = true; o.receiveShadow = !(o.material && o.material.transparent);
        o.frustumCulled = false;
      });
      for (const dsc of P.discs || (P.disc ? [P.disc] : [])) { dsc.visible = false; dsc.castShadow = false; }
      if (P.blade) P.blade.visible = true;
      if (P.flames) P.flames.forEach((f) => { f.visible = false; });
      for (const k of ['strobeL', 'strobeR', 'strobeT', 'land', 'land2']) if (P[k]) P[k].visible = false;
      for (const k of ['gearL', 'gearR', 'gearN']) if (P[k]) { P[k].visible = true; P[k].rotation.set(0, 0, 0); }
      const size = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3());
      // самолёт стоит на своих колёсах; у самолёта с хвостовым колесом (Ан-2) земля наклонена относительно фюзеляжа
      const def = typeof AIRCRAFT !== 'undefined' ? AIRCRAFT[id] : null;
      let tilt = 0;
      if (def && def.tailwheel && def.gear) { const n = def.gear[0].pos, m = def.gear[1].pos; tilt = Math.atan2(m[1] - n[1], m[2] - n[2]); }
      b.root.rotation.x = tilt;
      b.root.position.set(-ctr.x, 0, -ctr.z);
      b.root.updateMatrixWorld(true);
      const box2 = new THREE.Box3();
      b.root.traverse((o) => { if (o.isMesh && o.geometry && o.visible) { tmp.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld); box2.union(tmp); } });
      b.root.position.y = -box2.min.y;
      S.height = box2.max.y - box2.min.y;
      S.radius = Math.max(3, 0.5 * Math.hypot(size.x, size.z) * 0.92);
      b.root.updateMatrixWorld(true);
      focusPoints(b, box2, def);
      turn.add(b.root);
      S.model = b;
      S.mech.g = S.mt.g = 1; S.mech.f = S.mt.f = 0; S.mechDirty = true;
      S.focus = null; S.fk = 0;
      applyMech(0);
      buildRefl();
      // настоящая 3D-модель из открытых источников (Ан-2, Ан-28): грузится в фоне и заменяет процедурную
      const K = window.ModelKit;
      if (K && K.assets && K.assets.has(id, sk)) {
        K.assets.instance(id).then((g) => {
          if (S.disposed || S.model !== b) { disposeTree(g.root); return; }
          g.root.position.copy(b.root.position); g.root.rotation.copy(b.root.rotation);
          g.root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = !(o.material && o.material.transparent); o.frustumCulled = false; } });
          for (const dsc of g.parts.discs || (g.parts.disc ? [g.parts.disc] : [])) { dsc.visible = false; dsc.castShadow = false; }
          b.root.traverse((o) => { if (o.isMesh) o.visible = false; });
          turn.add(g.root); S.glb = g;
          S.mechDirty = true; applyMech(0); buildRefl(); draw();
        }).catch(() => { /* остаётся процедурная */ });
      }
      updateBar();
      // подиум и свет под размер самолёта
      const R = S.radius;
      floor.scale.setScalar(R * 2.4); ring.scale.setScalar(R * 1.22);
      key.position.set(-R * 1.3, R * 2.6, R * 1.6); key.target.position.set(0, 0, 0);
      fill.position.set(R * 2, R * 0.9, R * 0.6); rim.position.set(R * 0.4, R * 1.4, -R * 2.2);
      const sc = key.shadow.camera;
      sc.left = -R * 1.25; sc.right = R * 1.25; sc.top = R * 1.25; sc.bottom = -R * 1.25; sc.near = R * 0.5; sc.far = R * 6; sc.updateProjectionMatrix();
      key.shadow.normalBias = R * 0.004; key.shadow.radius = 4;
      S.zoom = 1;
      draw();
    }

    function resize() {
      if (S.disposed) return;
      const w = Math.max(1, container.clientWidth | 0), h = Math.max(1, container.clientHeight | 0);
      if (w === S.w && h === S.h) return;
      S.w = w; S.h = h;
      renderer.setSize(w, h, false);
      camera.aspect = w / h; camera.updateProjectionMatrix();
      draw();
    }

    /* точки для показа деталей крупно (в осях поворотного круга, до поворота): [точка, радиус кадра], по одной на каждый борт */
    function focusPoints(b, box, def) {
      const P = b.parts || {}, V = (x, y, z) => new THREE.Vector3(x, y, z), wp = (o) => o.getWorldPosition(new THREE.Vector3());
      const len = box.max.z - box.min.z, fp = {};
      const fb = new THREE.Box3(), tb = new THREE.Box3();
      for (const m of P.eyeHide || []) if (m && m.isMesh) { m.geometry.computeBoundingBox(); tb.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld); fb.union(tb); }
      if (fb.isEmpty()) fb.copy(box);
      const fh = fb.max.y - fb.min.y;
      fp.nose = [[V(0, fb.min.y + fh * 0.6, fb.min.z + Math.min(len * 0.07, fh * 1.4)), Math.max(1.2, fh * 0.9)]];
      fp.tail = [[V(0, box.min.y + (box.max.y - box.min.y) * 0.72, box.max.z - len * 0.1), Math.max(1.5, (box.max.y - box.min.y) * 0.42)]];
      const gr = Math.min(9, Math.max(1.3, S.radius * 0.15));
      const gears = [P.gearL, P.gearR].filter(Boolean).map(wp);
      if (!gears.length && def && def.gear) for (const g of def.gear.slice(1, 3)) gears.push(V(g.pos[0], 0, g.pos[2]).add(b.root.position));
      fp.gear = gears.map((v) => [V(v.x, Math.max(0.5, (v.y + box.min.y) * 0.5 + gr * 0.15), v.z), gr]);
      const er = Math.min(7, Math.max(1.2, S.radius * 0.14));
      const engs = (P.focusEngine || (P.fans && P.fans.length ? P.fans : P.props && P.props.length ? P.props : P.prop ? [P.prop] : [])).map(wp);
      fp.engine = engs.map((v) => [v, er]);
      if (!fp.engine.length) fp.engine = fp.nose;
      if (!fp.gear.length) fp.gear = fp.nose;
      S.fpts = fp;
    }
    // из точек детали берём ту, что ближе к камере при текущем повороте
    function pickFocus() {
      const L = S.focus && S.fpts[S.focus];
      if (!L || !L.length) { S.focus = null; return; }
      let best = null, bz = -1e9;
      for (const [v, r] of L) { const z = -v.x * Math.sin(S.yaw) + v.z * Math.cos(S.yaw); if (z > bz) { bz = z; best = [v, r]; } }
      S.fpt.copy(best[0]); S.fr = best[1];
    }
    const camT = new THREE.Vector3(), camF = new THREE.Vector3();
    function place() {
      const R = S.radius, vf = camera.fov * DEG2 / 2, hf = Math.atan(Math.tan(vf) * camera.aspect);
      // самолёт широкий и плоский: вписываем по ширине кадра и проверяем высоту
      let d = Math.max(R / Math.tan(hf) * 1.12, (R * (0.25 + 0.75 * Math.abs(Math.sin(S.pitch))) + S.height * 0.55) / Math.tan(vf) * 1.08) * (S.focus ? 1 : S.zoom);
      camT.set(0, S.height * 0.42, 0);
      if (S.fk > 0.001) {
        // деталь крупно: плавный переход к её точке и расстоянию
        camF.copy(S.fpt).applyAxisAngle(new THREE.Vector3(0, 1, 0), S.yaw);
        const df = S.fr / Math.tan(Math.min(vf, hf)) * 1.25 * S.zoom, k = S.fk * S.fk * (3 - 2 * S.fk);
        camT.lerp(camF, k); d += (df - d) * k;
      }
      camera.position.set(camT.x, camT.y + Math.sin(S.pitch) * d, camT.z + Math.cos(S.pitch) * d);
      camera.near = Math.max(0.05, Math.min(d * 0.25, d - R * 2.5)); camera.far = d + R * 8; camera.updateProjectionMatrix();
      camera.lookAt(camT);
      turn.rotation.y = S.yaw; refl.rotation.y = S.yaw;
    }
    function draw() { if (S.disposed || !S.w) return; place(); renderer.render(scene, camera); }

    function frame(now) {
      if (S.disposed) return;
      S.raf = requestAnimationFrame(frame);
      if (!canvas.isConnected) { if (++S.gone > 90) dispose(); return; }   // контейнер убрали со страницы — освобождаем всё сами
      S.gone = 0;
      const dt = Math.min(0.05, (now - (S.last || now)) / 1000); S.last = now;
      if (document.hidden) return;
      resize();
      S.t += dt; S.idle += dt;
      if (!drag.on) {
        S.yaw += S.vyaw * dt; S.vyaw *= Math.exp(-3.5 * dt);
        if (S.auto && S.idle > 2.2) S.yaw += 0.22 * cl((S.idle - 2.2) / 1.5, 0, 1) * dt;
      }
      // переход к детали и обратно
      const ft = S.focus ? 1 : 0;
      if (S.fk !== ft) S.fk = ft > S.fk ? Math.min(1, S.fk + dt * 1.6) : Math.max(0, S.fk - dt * 1.6);
      const M = S.model;
      if (M) {
        const P = M.parts;
        if (P.fans) P.fans.forEach((f, i) => { if (f) f.rotation.z += (i % 2 ? -1 : 1) * 2.4 * dt; });
        S.propAng += 3.2 * dt;
        // шасси и закрылки едут к заданному положению
        const mv = (a, b, sp) => (a < b ? Math.min(b, a + sp * dt) : Math.max(b, a - sp * dt));
        if (S.mech.g !== S.mt.g || S.mech.f !== S.mt.f) { S.mech.g = mv(S.mech.g, S.mt.g, 0.3); S.mech.f = mv(S.mech.f, S.mt.f, 0.4); S.mechDirty = true; }
        if (S.mechDirty || P.props || P.prop || (S.glb && (S.glb.parts.prop || S.glb.parts.props))) applyMech(dt);
        // огни: навигационные и маяк всегда; кнопка «Огни» добавляет фары, рулёжную и стробы
        const blink = (S.t % 1.2) < 0.06 || ((S.t % 1.2) > 0.15 && (S.t % 1.2) < 0.2), bcn = (S.t % 1.4) < 0.16, L = S.lights;
        const vis = (k, v) => { if (P[k]) P[k].visible = !!v; };
        vis('beacon', bcn); vis('beacon2', bcn);
        vis('strobeL', L && blink); vis('strobeR', L && blink); vis('strobeT', L && blink);
        vis('land', L); vis('land2', L); vis('taxi', L && S.mech.g > 0.9);
        if (S.mechDirty) { syncRefl(); S.mechDirty = false; }
      }
      draw();
    }

    // ---- управление: мышь, палец, щипок, колёсико
    const drag = { on: false, pts: new Map(), pinch: 0 };
    const touch = () => { S.idle = 0; };
    const onDown = (e) => {
      drag.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* старые браузеры */ }
      drag.on = true; S.vyaw = 0; canvas.style.cursor = 'grabbing'; touch();
      if (drag.pts.size === 2) { const [a, b] = [...drag.pts.values()]; drag.pinch = Math.hypot(a.x - b.x, a.y - b.y) || 1; }
      e.preventDefault();
    };
    const onMove = (e) => {
      const p = drag.pts.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
      touch();
      if (drag.pts.size >= 2) {
        const [a, b] = [...drag.pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        S.zoom = cl(S.zoom * drag.pinch / d, zMin(), 1.9); drag.pinch = d;
      } else {
        const k = 3.2 / Math.max(240, S.w);
        S.yaw += dx * k * 2; S.vyaw = dx * k * 2 * 60 * 0.6;
        S.pitch = cl(S.pitch + dy * k * 1.4, -0.05, 1.3);
      }
    };
    const onUp = (e) => {
      drag.pts.delete(e.pointerId);
      if (drag.pts.size < 2) drag.pinch = 0;
      if (drag.pts.size === 0) { drag.on = false; canvas.style.cursor = 'grab'; }
      touch();
    };
    const zMin = () => (S.focus ? 0.3 : 0.45);
    const onWheel = (e) => { e.preventDefault(); S.zoom = cl(S.zoom * (e.deltaY > 0 ? 1.1 : 0.9), zMin(), 1.9); touch(); };
    const onDbl = () => { S.pitch = 0.24; S.zoom = 1; S.focus = null; updateBar(); touch(); };
    const onLost = (e) => { e.preventDefault(); };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('dblclick', onDbl);
    canvas.addEventListener('webglcontextlost', onLost);
    let ro = null;
    if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(() => resize()); ro.observe(container); }
    window.addEventListener('resize', resize);

    // ---- кнопки поверх просмотра: шасси, закрылки, огни и показ деталей крупно
    let bar = null;
    const FOCUS = { nose: [2.55, 0.1], gear: [2.1, 0.02], engine: [2.45, 0.08], tail: [-0.75, 0.22] };
    function look(yaw, pitch, zoom, focus) {
      if (focus !== undefined) { S.focus = focus && S.fpts[focus] ? focus : null; }
      if (yaw !== undefined && yaw !== null) S.yaw = yaw;
      if (pitch !== undefined && pitch !== null) S.pitch = cl(pitch, -0.05, 1.3);
      if (zoom !== undefined && zoom !== null) S.zoom = cl(zoom, zMin(), 1.9);
      if (S.focus) pickFocus();
      S.idle = 0; S.vyaw = 0; updateBar(); draw();
    }
    function mech(o = {}) {
      if (o.gear !== undefined) S.mt.g = o.gear ? 1 : 0;
      if (o.flaps !== undefined) S.mt.f = cl(+o.flaps || 0, 0, 1);
      if (o.lights !== undefined) S.lights = !!o.lights;
      if (o.instant) { S.mech.g = S.mt.g; S.mech.f = S.mt.f; S.fk = S.focus ? 1 : 0; }
      S.mechDirty = true; S.idle = 0; updateBar();
    }
    function updateBar() {
      if (!bar) return;
      const d = typeof AIRCRAFT !== 'undefined' ? AIRCRAFT[S.id] : null, fixed = !d || d.gearFixed;
      for (const btn of bar.querySelectorAll('button')) {
        const k = btn.dataset.hgm;
        let on = false;
        if (k === 'gear') { on = S.mt.g > 0.5; btn.disabled = fixed; btn.title = fixed ? 'У этого самолёта шасси не убирается' : (on ? 'Убрать шасси' : 'Выпустить шасси'); }
        else if (k === 'flaps') { on = S.mt.f > 0.5; btn.title = on ? 'Убрать закрылки' : 'Выпустить закрылки'; }
        else if (k === 'lights') { on = S.lights; btn.title = on ? 'Выключить фары и стробы' : 'Включить фары и стробы'; }
        else if (k.startsWith('f-')) on = (S.focus || 'all') === k.slice(2);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        btn.style.background = on ? 'rgba(88,180,255,0.88)' : 'rgba(10,20,36,0.72)';
        btn.style.color = on ? '#06121f' : '#dfe9f7';
        btn.style.opacity = btn.disabled ? '0.45' : '1';
        btn.style.cursor = btn.disabled ? 'default' : 'pointer';
      }
    }
    if (opts.controls !== false) {
      if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
      bar = document.createElement('div');
      bar.className = 'hg-mech';
      bar.style.cssText = 'position:absolute;right:10px;top:10px;display:flex;flex-direction:column;gap:6px;align-items:flex-end;z-index:2;pointer-events:none;max-width:calc(100% - 20px)';
      const bs = 'pointer-events:auto;font:600 12px/1.1 system-ui,-apple-system,sans-serif;padding:7px 10px;border-radius:8px;border:1px solid rgba(160,190,230,0.35);background:rgba(10,20,36,0.72);color:#dfe9f7;cursor:pointer;white-space:nowrap';
      const row = (label, items) => `<div role="group" aria-label="${label}" style="display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end">` +
        items.map(([k, t]) => `<button type="button" data-hgm="${k}" style="${bs}">${t}</button>`).join('') + '</div>';
      bar.innerHTML = row('Механизация и огни', [['gear', 'Шасси'], ['flaps', 'Закрылки'], ['lights', 'Огни']]) +
        row('Показать крупно', [['f-all', 'Весь'], ['f-nose', 'Кабина'], ['f-gear', 'Стойки'], ['f-engine', 'Двигатель'], ['f-tail', 'Хвост']]);
      bar.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-hgm]'); if (!btn || btn.disabled) return;
        const k = btn.dataset.hgm;
        if (k === 'gear') mech({ gear: S.mt.g < 0.5 });
        else if (k === 'flaps') mech({ flaps: S.mt.f < 0.5 ? 1 : 0 });
        else if (k === 'lights') mech({ lights: !S.lights });
        else if (k === 'f-all') look(undefined, 0.24, 1, null);
        else { const f = k.slice(2), v = FOCUS[f]; look(v[0], v[1], 1, f); }
      });
      container.appendChild(bar);
      updateBar();
    }

    function dispose() {
      if (S.disposed) return;
      cancelAnimationFrame(S.raf);
      if (bar && bar.parentNode) bar.parentNode.removeChild(bar);
      clearModel();
      S.disposed = true;
      canvas.removeEventListener('pointerdown', onDown); canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp); canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('wheel', onWheel); canvas.removeEventListener('dblclick', onDbl);
      canvas.removeEventListener('webglcontextlost', onLost);
      window.removeEventListener('resize', resize);
      if (ro) ro.disconnect();
      floor.geometry.dispose(); floorMat.dispose(); floorAlpha.dispose(); ring.geometry.dispose(); ringMat.dispose();
      if (bgTex) bgTex.dispose();
      if (key.shadow.map) key.shadow.map.dispose();
      envRT.dispose();
      renderer.renderLists.dispose();
      renderer.dispose();
      try { renderer.forceContextLoss(); } catch (e) { /* контекст уже потерян */ }
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    }

    resize();
    set(opts.aircraft, opts.skin);
    S.raf = requestAnimationFrame(frame);

    return {
      canvas,
      set,
      dispose,
      resize,
      /* задать вид вручную: поворот круга и наклон камеры в радианах, масштаб (1 — весь самолёт или вся деталь в кадре),
         focus — деталь крупно ('nose' | 'gear' | 'engine' | 'tail') или null — весь самолёт */
      look,
      /* шасси (true — выпущено), закрылки 0…1, огни (фары и стробы); instant — сразу, без анимации */
      mech,
      autoRotate(on) { S.auto = !!on; },
      get info() { return { aircraft: S.id, skin: S.skin, radius: S.radius, height: S.height, memory: Object.assign({}, renderer.info.memory) }; },
    };
  }

  window.Hangar = { mount };
})();
