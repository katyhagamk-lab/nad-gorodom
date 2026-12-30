/* Над городом — 3D-ангар: просмотр модели самолёта в магазине.
   Hangar.mount(containerEl, { aircraft, skin }) → { set(aircraft, skin), dispose(), look(yaw, pitch, zoom), resize(), canvas }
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
      id: null, skin: null, model: null, clone: null, radius: 10, height: 4,
      yaw: opts.yaw !== undefined ? opts.yaw : -0.65, pitch: opts.pitch !== undefined ? opts.pitch : 0.24, zoom: 1,
      vyaw: 0, idle: 99, auto: opts.autoRotate !== false, disposed: false, raf: 0, last: 0, gone: 0, w: 0, h: 0, t: 0,
    };

    function clearModel() {
      if (S.clone) { refl.remove(S.clone); S.clone = null; }
      if (S.model) { turn.remove(S.model.root); disposeTree(S.model.root); S.model = null; }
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
      if (P.disc) { P.disc.visible = false; P.disc.castShadow = false; }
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
      turn.add(b.root);
      S.model = b;
      // отражение: копия разделяет геометрию и материалы с оригиналом
      const cl2 = b.root.clone(true);
      const drop = [];
      cl2.traverse((o) => { if (o.isSprite) drop.push(o); else if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
      drop.forEach((o) => o.parent && o.parent.remove(o));
      refl.add(cl2); S.clone = cl2;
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

    function place() {
      const R = S.radius, vf = camera.fov * DEG2 / 2, hf = Math.atan(Math.tan(vf) * camera.aspect);
      // самолёт широкий и плоский: вписываем по ширине кадра и проверяем высоту
      const d = Math.max(R / Math.tan(hf) * 1.12, (R * (0.25 + 0.75 * Math.abs(Math.sin(S.pitch))) + S.height * 0.55) / Math.tan(vf) * 1.08) * S.zoom;
      const ty = S.height * 0.42;
      camera.position.set(0, ty + Math.sin(S.pitch) * d, Math.cos(S.pitch) * d);
      camera.near = Math.max(0.2, d - R * 2.5); camera.far = d + R * 8; camera.updateProjectionMatrix();
      camera.lookAt(0, ty, 0);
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
      const M = S.model;
      if (M) {
        const P = M.parts;
        if (P.fans) P.fans.forEach((f, i) => { if (f) f.rotation.z += (i % 2 ? -1 : 1) * 2.4 * dt; });
        if (P.prop) P.prop.rotation.z += 3.2 * dt;
        if (P.beacon) { const on = (S.t % 1.4) < 0.16; P.beacon.visible = on; if (P.beacon2) P.beacon2.visible = on; }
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
        S.zoom = cl(S.zoom * drag.pinch / d, 0.45, 1.9); drag.pinch = d;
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
    const onWheel = (e) => { e.preventDefault(); S.zoom = cl(S.zoom * (e.deltaY > 0 ? 1.1 : 0.9), 0.45, 1.9); touch(); };
    const onDbl = () => { S.pitch = 0.24; S.zoom = 1; touch(); };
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

    function dispose() {
      if (S.disposed) return;
      cancelAnimationFrame(S.raf);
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
      /* задать вид вручную: поворот круга и наклон камеры в радианах, масштаб (1 — весь самолёт в кадре) */
      look(yaw, pitch, zoom) { if (yaw !== undefined) S.yaw = yaw; if (pitch !== undefined) S.pitch = cl(pitch, -0.05, 1.3); if (zoom !== undefined) S.zoom = cl(zoom, 0.45, 1.9); S.idle = 0; S.vyaw = 0; draw(); },
      autoRotate(on) { S.auto = !!on; },
      get info() { return { aircraft: S.id, skin: S.skin, radius: S.radius, height: S.height, memory: Object.assign({}, renderer.info.memory) }; },
    };
  }

  window.Hangar = { mount };
})();
