/* Над городом — игровой цикл, ввод, камеры, HUD, связка всех систем. */
'use strict';

(function () {
  const $ = (s) => document.querySelector(s);

  /* ---------- камера ---------- */
  class CameraRig {
    constructor(cam, game) {
      this.cam = cam; this.game = game;
      this.mode = 'chase';
      this.orbitYaw = 0; this.orbitPitch = 0.12; this.zoom = 1;
      this.lookYaw = 0; this.lookPitch = 0;
      this.dragging = false;
      this.smoothPos = new THREE.Vector3();
      this.smoothYaw = 0;
      this.shake = 0;
      const el = game.renderer.domElement;
      el.addEventListener('pointerdown', (e) => this.startLook(e));
      window.addEventListener('pointerup', (e) => this.endLook(e));
      window.addEventListener('pointermove', (e) => {
        if (!this.dragging) return;
        const dx = e.clientX - this.lx, dy = e.clientY - this.ly;
        this.lx = e.clientX; this.ly = e.clientY;
        if (this.mode === 'chase') { this.orbitYaw -= dx * 0.006; this.orbitPitch = clamp(this.orbitPitch + dy * 0.004, -0.3, 1.3); }
        else { this.lookYaw = clamp(this.lookYaw - dx * 0.004, -2.6, 2.6); this.lookPitch = clamp(this.lookPitch - dy * 0.004, -1.0, 1.0); }
      });
      el.addEventListener('wheel', (e) => { if (this.mode === 'chase') this.zoom = clamp(this.zoom * (e.deltaY > 0 ? 1.1 : 0.9), 0.35, 4); }, { passive: true });
      el.addEventListener('dblclick', () => this.resetLook());
    }
    startLook(e) { this.dragging = true; this.lx = e.clientX; this.ly = e.clientY; }
    endLook() { this.dragging = false; }
    resetLook() { this.orbitYaw = 0; this.orbitPitch = 0.12; this.lookYaw = 0; this.lookPitch = 0; this.zoom = 1; }
    toggle() { this.mode = this.mode === 'chase' ? 'cockpit' : 'chase'; this.lookYaw = 0; this.lookPitch = 0; this.game.onViewChange(); }

    update(dt, ac) {
      const cam = this.cam;
      if (this.mode === 'cockpit') {
        const e = ac.def.eyePos;
        const pos = new THREE.Vector3(e[0], e[1], e[2]).applyQuaternion(ac.q).add(ac.p);
        cam.position.copy(pos);
        const look = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.lookPitch - 2 * DEG, this.lookYaw, 0, 'YXZ'));
        cam.quaternion.copy(ac.q).multiply(look);
        cam.near = 0.2;
        // смещаем центр перспективы в середину окна над приборной панелью
        const H = window.innerHeight, W = window.innerWidth;
        const panel = this.game.panel;
        const top = panel && panel.visible ? panel.panelTop : H;
        const c = top * 0.5;
        const d = Math.max(0, H / 2 - c);
        cam.setViewOffset(W, H + 2 * d, 0, 2 * d, W, H);
        cam.fov = 62 * (H + 2 * d) / H * 0.82;
      } else {
        const ch = ac.def.chase;
        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(ac.q);
        const yaw = Math.atan2(-fwd.x, -fwd.z);
        let dy = wrapPi(yaw - this.smoothYaw);
        this.smoothYaw = wrapPi(this.smoothYaw + dy * (1 - Math.exp(-3.5 * dt)));
        const a = this.smoothYaw + this.orbitYaw;
        const dist = ch.dist * this.zoom;
        const off = new THREE.Vector3(Math.sin(a) * Math.cos(this.orbitPitch) * dist, Math.sin(this.orbitPitch) * dist + ch.height * this.zoom * 0.4, Math.cos(a) * Math.cos(this.orbitPitch) * dist);
        const target = ac.p.clone().add(new THREE.Vector3(0, ch.height * 0.25, 0));
        const want = target.clone().add(off);
        if (want.y < 1.5) want.y = 1.5;
        if (this.smoothPos.lengthSq() === 0 || this.smoothPos.distanceTo(want) > dist * 4) this.smoothPos.copy(want);
        this.smoothPos.lerp(want, 1 - Math.exp(-12 * dt));
        cam.position.copy(this.smoothPos);
        cam.up.set(0, 1, 0);
        cam.lookAt(target);
        cam.near = 1.0;
        if (cam.view && cam.view.enabled) cam.clearViewOffset();
        cam.fov = 62;
      }
      if (this.shake > 0) { cam.rotation.x += (Math.random() - 0.5) * this.shake * 0.02; cam.rotation.y += (Math.random() - 0.5) * this.shake * 0.02; this.shake = Math.max(0, this.shake - dt * 2); }
      // тряска при сваливании и на пробеге
      const buffet = (ac.stallAmt || 0) * 0.6 + (ac.onGround ? clamp(ac.gs / 60, 0, 0.12) : 0);
      if (buffet > 0.01) { cam.rotateX((Math.random() - 0.5) * buffet * 0.01); cam.rotateY((Math.random() - 0.5) * buffet * 0.01); }
      cam.updateProjectionMatrix();
    }
  }

  /* ---------- ввод ---------- */
  class Input {
    constructor(game) {
      this.game = game;
      this.keys = new Set();
      this.axes = { pitch: 0, roll: 0, yaw: 0 };
      window.addEventListener('keydown', (e) => this.down(e));
      window.addEventListener('keyup', (e) => { this.keys.delete(e.code); });
      window.addEventListener('blur', () => this.keys.clear());
    }
    down(e) {
      const g = this.game;
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      if (e.code === 'F1') { e.preventDefault(); g.ui.toggleHelp(); return; }
      if (!g.flying) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Slash', 'Tab'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
      g.audio.init();
      if (e.repeat) return;
      const ac = g.ac;
      if (e.code === 'Escape' || e.code === 'KeyP') { g.togglePause(); return; }
      if (g.paused) return;
      const c = ac.ctrl;
      const maxF = ac.def.flaps.deg.length - 1;
      switch (e.code) {
        case 'KeyC': case 'KeyV': g.camera.toggle(); break;
        case 'KeyZ': c.flapsLever = Math.max(0, c.flapsLever - 1); g.flash('Закрылки: ' + ac.def.flaps.label[c.flapsLever]); break;
        case 'KeyX': c.flapsLever = Math.min(maxF, c.flapsLever + 1); g.flash('Закрылки: ' + ac.def.flaps.label[c.flapsLever]); break;
        case 'KeyG': if (!ac.def.gearFixed) { c.gearDown = !c.gearDown; g.flash(c.gearDown ? 'Шасси: выпуск' : 'Шасси: уборка'); } else g.flash('У Cessna 172 шасси не убирается'); break;
        case 'KeyB': c.parking = !c.parking; g.flash(c.parking ? 'Стояночный тормоз: ВКЛ' : 'Стояночный тормоз: ВЫКЛ'); break;
        case 'KeyL': ac.sys.landing = !ac.sys.landing; g.flash('Посадочные фары: ' + (ac.sys.landing ? 'ВКЛ' : 'ВЫКЛ')); break;
        case 'KeyK': g.toggleAP(); break;
        case 'KeyI': g.autoStart(); break;
        case 'KeyH': if (g.panel) { g.panel.visible = !g.panel.visible; g.flash(g.panel.visible ? 'Панель показана' : 'Панель скрыта (H)'); } break;
        case 'KeyM': g.ui.toggleMap(); break;
        case 'KeyN': g.tuneNext(); break;
        case 'KeyJ': g.requestCruise(); break;
        case 'Slash': if (ac.def.spoilers) { c.spoilerArm = !c.spoilerArm; c.spoilers = 0; g.flash('Интерцепторы: ' + (c.spoilerArm ? 'ARM' : 'убраны')); } break;
        case 'Period': if (ac.def.spoilers) { c.spoilers = c.spoilers > 0 ? 0 : 0.5; g.flash('Воздушный тормоз: ' + (c.spoilers ? 'выпущен' : 'убран')); } break;
        default: break;
      }
    }
    has(...codes) { return codes.some((c) => this.keys.has(c)); }

    apply(dt, ac, settings) {
      const k = this;
      const inv = settings.invertPitch ? -1 : 1;
      let tp = 0, tr = 0, ty = 0;
      if (k.has('KeyS', 'ArrowDown')) tp += 1 * inv;
      if (k.has('KeyW', 'ArrowUp')) tp -= 1 * inv;
      if (k.has('KeyA', 'ArrowLeft')) tr -= 1;
      if (k.has('KeyD', 'ArrowRight')) tr += 1;
      if (k.has('KeyQ')) ty -= 1;
      if (k.has('KeyE')) ty += 1;
      // геймпад
      const gp = navigator.getGamepads ? [...navigator.getGamepads()].find((p) => p) : null;
      let gpThr = null;
      if (gp) {
        const dz = (v) => (Math.abs(v) < 0.08 ? 0 : v);
        if (Math.abs(dz(gp.axes[1])) > 0) tp = dz(gp.axes[1]) * inv;
        if (Math.abs(dz(gp.axes[0])) > 0) tr = dz(gp.axes[0]);
        if (gp.axes.length > 2 && Math.abs(dz(gp.axes[2])) > 0) ty = dz(gp.axes[2]);
        if (gp.buttons[4] && gp.buttons[4].pressed) ty = -1;
        if (gp.buttons[5] && gp.buttons[5].pressed) ty = 1;
        const up = gp.buttons[7] ? gp.buttons[7].value : 0, dn = gp.buttons[6] ? gp.buttons[6].value : 0;
        if (up > 0.05 || dn > 0.05) gpThr = (up - dn);
        if (gp.buttons[0] && gp.buttons[0].pressed) ac.ctrl.brakes = 1;
      }
      const ramp = (cur, tgt, up, back) => { const r = tgt === 0 ? back : (Math.sign(tgt) !== Math.sign(cur) && cur !== 0 ? back : up); return cur + clamp(tgt - cur, -r * dt, r * dt); };
      this.axes.pitch = usingPadAxis(gp, 1) ? tp : ramp(this.axes.pitch, tp, ac.def.fbw ? 2.2 : 1.4, 4);
      this.axes.roll = usingPadAxis(gp, 0) ? tr : ramp(this.axes.roll, tr, 2.5, 5);
      this.axes.yaw = ramp(this.axes.yaw, ty, 2.5, 4);
      // с клавиатуры отклик одинаковый на любой скорости: полный ход клавиши ≈ +1g и ~18°/с крена
      let pScale = 1, rScale = 1;
      const usingPadP = gp && Math.abs(gp.axes[1]) > 0.08, usingPadR = gp && Math.abs(gp.axes[0]) > 0.08;
      if (!ac.def.fbw && !ac.onGround && ac.tas > 15) {
        const d = ac.def;
        const qS = 0.5 * (ac.rho || 1.2) * ac.tas * ac.tas * d.S;
        const eFor1g = Math.abs(d.Cma) / d.CmDe * (ac.mass * G0) / (qS * d.CLa);
        if (!usingPadP) pScale = clamp(eFor1g / 0.85, 0.1, 1);
        const pPerUnit = d.ClDa / Math.abs(d.Clp) * 2 * ac.tas / d.b;
        if (!usingPadR) rScale = clamp((18 * DEG) / pPerUnit, 0.2, 1);
      }
      const pitchMax = ac.def.fbw ? 1 : 0.85;
      ac.ctrl.pitch = this.axes.pitch * pitchMax * pScale;
      ac.ctrl.roll = this.axes.roll * rScale;
      ac.ctrl.yaw = this.axes.yaw;
      // газ
      const c = ac.ctrl;
      if (k.has('KeyR', 'Equal', 'NumpadAdd', 'PageUp')) { c.throttle = clamp(c.throttle + dt * 0.45, 0, 1); if (c.reverse) c.reverse = false; this.revT = 0; }
      if (k.has('KeyF', 'Minus', 'NumpadSubtract', 'PageDown')) {
        c.throttle = clamp(c.throttle - dt * 0.45, 0, 1);
        if (c.throttle === 0 && ac.def.kind === 'jet' && ac.onGround) { this.revT = (this.revT || 0) + dt; if (this.revT > 0.5 && !c.reverse) { c.reverse = true; this.game.flash('Реверс тяги'); } }
      } else this.revT = 0;
      if (gpThr !== null) c.throttle = clamp(c.throttle + gpThr * dt * 0.6, 0, 1);
      // тормоза
      if (!gp || !(gp.buttons[0] && gp.buttons[0].pressed)) c.brakes = k.has('Space') ? 1 : 0;
      // триммер
      if (k.has('BracketLeft')) c.trim = clamp(c.trim - dt * 0.25, -1, 1);
      if (k.has('BracketRight')) c.trim = clamp(c.trim + dt * 0.25, -1, 1);
    }
  }

  function usingPadAxis(gp, i) { return !!(gp && gp.axes && Math.abs(gp.axes[i]) > 0.08); }

  /* Время видеокарты на кадр (EXT_disjoint_timer_query_webgl2): по нему подбирается масштаб отрисовки.
     Результат приходит через 1–3 кадра; нет расширения — null (тогда масштаб подбирается по времени между кадрами). */
  function gpuTimer(renderer) {
    let gl = null, ext = null;
    try { gl = renderer.getContext(); ext = renderer.capabilities.isWebGL2 ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null; } catch (e) { ext = null; }
    if (!ext) return null;
    const free = [], pend = [];
    return {
      ms: 0, n: 0, hist: new Float32Array(64), active: null, log: null,
      last: 0, // время последнего замера: если замеры застряли, подбор масштаба на них не опирается
      poll() {
        // забираем готовые результаты каждый кадр (и когда новый замер не начат — иначе очередь застревает навсегда)
        while (pend.length && gl.getQueryParameter(pend[0][0], gl.QUERY_RESULT_AVAILABLE)) {
          const [q, t] = pend.shift();
          if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) {
            const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
            this.ms = ms; this.hist[this.n++ & 63] = ms; this.last = performance.now();
            if (this.log) this.log.push([t, ms]);
          }
          free.push(q);
        }
        if (pend.length > 12) { for (const [q] of pend) gl.deleteQuery(q); pend.length = 0; } // потерянные замеры (сброс контекста и т.п.)
      },
      fresh() { return this.n > 8 && performance.now() - this.last < 1500; },
      begin() { this.poll(); if (this.active || pend.length > 6) return; const q = free.pop() || gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); this.active = q; this.t = performance.now(); },
      end() {
        if (!this.active) return;
        gl.endQuery(ext.TIME_ELAPSED_EXT); pend.push([this.active, this.t]); this.active = null;
        this.poll();
      },
      /* p-й процентиль последних k замеров */
      pct(k, p) { k = Math.min(k, this.n, 64); if (!k) return 0; const a = []; for (let i = 1; i <= k; i++) a.push(this.hist[(this.n - i) & 63]); a.sort((x, y) => x - y); return a[Math.min(k - 1, Math.floor(k * p))]; },
    };
  }

  /* ---------- игра ---------- */
  class Game {
    constructor() {
      const canvas = $('#scene');
      // обратная глубина float32 (post.js, RZ) вместо логарифмической: та же точность до 140 км, но видеокарта снова отбрасывает
      // закрытые пиксели до их расчёта — кадр города в разы дешевле. С ней сцена всегда рисуется в свою цель со своим MSAA,
      // поэтому сглаживание холста не нужно (экономит ~190 МБ видеопамяти на Retina). logarithmicDepthBuffer оставлен:
      // по нему шейдеры игры получают кусок, который пересчитывает глубину (у ангара и глобуса его нет).
      const rz = !!(window.Post && Post.rzSupported && Post.rzSupported());
      const renderer = new THREE.WebGLRenderer({ canvas, antialias: !rz, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
      renderer.outputEncoding = THREE.sRGBEncoding;
      this.renderer = renderer;
      this.rz = rz && Post.installRZ(renderer);
      this.gpuT = gpuTimer(renderer);
      // кинематографичная постобработка (js/post.js): перехватывает renderer.render для сцены мира; на low — выключена
      this.post = window.Post ? Post.create(renderer, this) : null;
      this.scene = new THREE.Scene();
      this.cam = new THREE.PerspectiveCamera(62, 1, 1, 140000);
      this.camera = new CameraRig(this.cam, this);
      this.input = new Input(this);
      this.flying = false; this.paused = false;
      this.world = null;
      this.flightTime = 0;
      this.baro = 29.92;
      this.hemi = new THREE.HemisphereLight(0xbfd8ff, 0x55504a, 0.8);
      this.sun = new THREE.DirectionalLight(0xffffff, 1.0);
      this.resize();
      window.addEventListener('resize', () => this.resize());
      const autoPause = () => { if (this.flying && !this.paused && this.settings.autoPause !== false && !(this.quiz && this.quiz.open)) this.togglePause(true); };
      window.addEventListener('blur', autoPause);
      document.addEventListener('visibilitychange', () => { if (document.hidden) autoPause(); });
      this.last = performance.now();
      this.hintCooldown = 0;
      requestAnimationFrame((t) => this.frame(t));
    }

    get settings() { const p = Save.current(); return p ? p.settings : SETTINGS_DEFAULT; }

    resize() {
      const W = window.innerWidth, H = window.innerHeight;
      const q = this.settings.quality;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q === 'high' ? 2 : q === 'medium' ? 1.25 : 0.85));
      this.renderer.setSize(W, H, false);
      this.cam.aspect = W / H; this.cam.updateProjectionMatrix();
      if (this.panel) this.panel.layout();
      const mm = $('#minimap');
      if (mm) { mm.width = mm.clientWidth * 2; mm.height = mm.clientHeight * 2; }
    }

    /* ---------- запуск полёта ---------- */
    async startFlight(cfg) {
      // cfg: { mission?, city, aircraft, start, hours, weather, to?, arrive? }
      //   to — город прилёта для свободного перелёта (клавиша J после набора высоты), arrive — заход в городе прилёта (как start)
      if (cfg._origin) cfg = cfg._origin; // «Начать заново» после перелёта возвращает в город вылета
      this.cancelTransit();
      this.ui.showLoading(true);
      this.flying = false; this.paused = false;
      const city = cfg.city;
      try {
        await this.loadWorld(city, (f, msg) => this.ui.loading(f, msg));
      } catch (e) {
        this.ui.showLoading(false);
        this.ui.error('Не удалось загрузить карту: ' + e.message);
        return;
      }
      // самолёт
      if (this.model) this.model.dispose(this.scene);
      const def = AIRCRAFT[cfg.aircraft];
      this.ac = new Aircraft(def, this.settings);
      const st = this.resolveStart(cfg.start, def);
      this.ac.reset(Object.assign(st, { magVar: CITIES[city].magVar, elev: CITIES[city].elev }));
      this.applyStartExtras(cfg.start, st);
      const prof = Save.current();
      this.model = new PlaneModel(this.scene, this.ac, prof && prof.skins ? prof.skins[def.id] : 'classic');
      // панель
      const pc = $('#panel');
      this.panel = def.kind === 'jet' ? new A320Panel(pc, this) : new C172Panel(pc, this);
      this.panel.layout();
      // мир
      this.world.setTime(cfg.hours ?? 12);
      this.applyWeather(cfg.weather || { vis: 30000, cover: 0.2, base: 1500, wind: [0, 0] });
      this.setupCityRadio();
      // миссия
      this.mission = cfg.mission ? new MissionRun(cfg.mission, this) : null;
      this.cfg = cfg;
      this.navTarget = null; this.setTarget(null);
      this.flightTime = 0;
      this.camera.mode = cfg.view || 'chase';
      this.camera.resetLook();
      this.camera.smoothPos.set(0, 0, 0);
      this.camera.smoothYaw = Math.atan2(Math.sin(-this.ac.headingTrue * DEG), Math.cos(-this.ac.headingTrue * DEG));
      this.onViewChange();
      this.hintText = ''; this.warnText = '';
      this.ui.resetFlightUI();
      this.spokenStep = null; this.lastGuideText = null; this.guideNow = null;
      // город вокруг точки старта — до показа: деревья, вывески, все шейдеры, загрузка в видеокарту (иначе рывки в первые секунды)
      await this.prewarm();
      this.ui.showLoading(false);
      this.ui.showHUD(true);
      this.flying = true;
      this.endPending = false;
      if (this.mission) this.mission.begin();
      if (cfg.mission && cfg.mission.atc) this.atc(cfg.mission.atc);
      // автонастройка ILS для посадки
      const landStep = cfg.mission && cfg.mission.steps.find((s) => s.kind === 'land');
      const manualTune = cfg.mission && cfg.mission.steps.some((s) => s.highlight && s.highlight.includes('navtune'));
      if (landStep && !manualTune) this.tuneTo(this.world.findRunway(landStep.icao, landStep.rwy));
      if (!cfg.mission && st.onGround) { const e = this.world.nearestRunwayEnd(this.ac.p.x, this.ac.p.z, this.ac.headingTrue); if (e) this.tuneTo(e); }
      Save.gameplay(true);
      this.audio.init();
      this.last = performance.now();
    }

    /* подготовка города к первому кадру за экраном загрузки (world.prewarm) */
    async prewarm() {
      try {
        const ac = this.ac, w = this.world;
        if (this.ui && this.ui.loading) this.ui.loading(1, 'Готовим первый кадр…');
        this.camera.update(0.016, ac);
        this.model.update(0, this.camera.mode === 'cockpit');
        await w.prewarm(this.cam, ac, () => { if (this.world !== w) return; this.renderer.setClearColor(w.horizon || 0x88aacc); this.renderer.render(this.scene, this.cam); });
      } catch (e) { console.warn('Подготовка города', e); }
      this.dropOldMats();
    }

    dropOldMats() {
      const a = this.oldMats; this.oldMats = null;
      if (a) for (const m of a) { try { m.dispose(); } catch (e) { /* уже */ } }
    }

    /* Загрузить город (если он ещё не загружен): новая сцена, свет, маркер цели. Бросает ошибку, если карта не загрузилась. */
    async loadWorld(city, progress) {
      if (!this.world || this.world.cityId !== city) {
        // материалы старого города освобождаем только после подготовки нового: одинаковые шейдеры не собираются заново
        if (this.world) { const keep = []; this.world.dispose(keep); this.world = null; this.oldMats = (this.oldMats || []).concat(keep); }
        this.scene = new THREE.Scene();
        this.scene.add(this.hemi); this.scene.add(this.sun); this.scene.add(this.sun.target);
        const w = new World(this.renderer, this.scene, city, this.settings);
        // во время перелёта по глобусу строим мелкими порциями — глобус не дёргается; за экраном загрузки — крупнее (быстрее)
        w.sliceMs = this.transit ? 10 : 40;
        await w.load(progress || (() => {}));
        this.world = w;
        this.buildTargetVisuals();
      }
      this.world.settings = this.settings;
    }

    /* особенности старта: холодная кабина, автопилот, автомат тяги */
    applyStartExtras(s, st) {
      const ac = this.ac;
      if (st.flapsSet !== undefined) { ac.flaps = st.flapsSet; }
      if (s.cold) this.coldAndDark();
      if (s.ap) { Object.assign(ac.ap, { master: true, athr: true, lat: 'HDG', vert: 'ALT', hdg: Math.round(ac.headingMag), alt: Math.round(ac.altFt / 100) * 100, spd: Math.round(ac.ias * KT) }); ac.ctrl.throttle = 0.89; }
      if (s.athr) { ac.ap.athr = true; ac.ap.spd = Math.round(ac.ias * KT); }
      if (ac.def.spoilers && st.onGround) ac.ctrl.spoilerArm = true;
    }

    applyWeather(wx) {
      this.world.setWeather(wx);
      this.weather = wx;
      this.gustState = new THREE.Vector3();
      const [wd, ws] = wx.wind || [0, 0];
      this.windBase = new THREE.Vector3(-Math.sin(wd * DEG), 0, Math.cos(wd * DEG)).multiplyScalar(ws / KT);
      this.windInfo = { dir: wd, kt: ws };
    }

    /* радио и список ILS города, в котором сейчас самолёт */
    setupCityRadio() {
      this.comFreq = this.world.cityId === 'nyc' ? '118.700' : '120.700';
      this.ilsList = [];
      for (const A of Object.values(this.world.airports)) for (const e of Object.values(A.ends)) if (e.ils.freq) this.ilsList.push(e);
      this.navEnd = null; this.navFreq = 0; this.navLabel = '—';
    }

    /* ---------- перелёт между городами ---------- */

    /* высота (футы над землёй), с которой можно начинать перелёт */
    cruiseMinAlt(step) { return (step && step.minAlt) || (this.ac.def.kind === 'jet' ? 8000 : 3000); }

    /* заход по умолчанию в загруженном городе: самая длинная полоса, причём с той стороны, где посадочная прямая лежит внутри карты */
    defaultArrive(def) {
      const jet = def.kind === 'jet', maxF = def.flaps.deg.length - 1;
      const dist = jet ? 8 : 4, d = dist * 1852;
      const r = this.world.data.wide;
      let best = null, bs = -1e9;
      for (const A of Object.values(this.world.airports)) for (const e of Object.values(A.ends)) {
        if (!e.ident) continue;
        const x = e.x - e.ux * d, z = e.z - e.uz * d;
        const inside = x > r[0] + 500 && x < r[2] - 500 && z > r[1] + 500 && z < r[3] - 500;
        const score = e.len + (inside ? 1e5 : 0) - Math.hypot(x, z) * 0.02; // при прочих равных — заход со стороны города
        if (score > bs) { bs = score; best = e; }
      }
      const elevFt = CITIES[this.world.cityId].elev * FT;
      return {
        type: 'final', icao: best ? best.icao : '', rwy: best ? best.ident : '', dist,
        alt: Math.round((elevFt + (jet ? 2300 : 1200)) / 100) * 100, speed: def.v.app + (jet ? 15 : 5), flaps: jet ? Math.max(0, maxF - 1) : Math.min(2, maxF), gear: true,
      };
    }

    /* местное время в городе прилёта: время вылета + время в пути + разница часовых поясов */
    arrivalHours(from, to) {
      const G = window.Globe;
      const dep = (this.world ? this.world.hours : 12) + this.flightTime / 3600;
      const fly = G && G.flightHours ? G.flightHours(from, to, this.ac.def) : 2;
      const dz = (CITIES[to].tz || 0) - (CITIES[from].tz || 0);
      return (((dep + fly + dz) % 24) + 24) % 24;
    }

    /* Перенести ТОТ ЖЕ самолёт в другой город: топливо, системы и отказы сохраняются, двигатели работают.
       start — как start миссии, обычно { type: 'final', icao, rwy, dist, alt, speed, flaps, gear }; без него — заход на самую длинную полосу.
       opts: { hours — местное время в новом городе, weather, progress(f, msg), quiet — не показывать экран загрузки }.
       Возвращает Promise<boolean>. Миссию не трогает (шаг миссии двигает перелёт, см. beginCruise). */
    async switchCity(cityId, start, opts = {}) {
      if (!CITIES[cityId] || !this.ac) return false;
      const wasFlying = this.flying;
      const from = this.world ? this.world.cityId : null;
      const hours = opts.hours ?? (from && from !== cityId ? this.arrivalHours(from, cityId) : (this.world ? this.world.hours : 12));
      this.flying = false;
      if (!opts.quiet) this.ui.showLoading(true);
      const oldScene = this.scene;
      try {
        await this.loadWorld(cityId, opts.progress || ((f, msg) => this.ui.loading(f, msg)));
      } catch (e) {
        if (!opts.quiet) this.ui.showLoading(false);
        this.loadError = e;
        return false;
      }
      const ac = this.ac, def = ac.def;
      // самолёт: новое место, прежнее состояние
      const keep = { fuel: ac.fuel, sys: Object.assign({}, ac.sys), eng: ac.engines.map((e) => ({ failed: e.failed, fire: e.fire })), stats: ac.stats };
      const s = Object.assign({ type: 'final' }, start || this.defaultArrive(def));
      const st = this.resolveStart(s, def);
      ac.reset(Object.assign(st, { magVar: CITIES[cityId].magVar, elev: CITIES[cityId].elev, engineOn: true }));
      ac.prevV = null; // иначе скачок скорости при переносе посчитается как огромная перегрузка
      ac.fuel = keep.fuel;
      Object.assign(ac.sys, keep.sys, { battery: true, alternator: true, avionics: true, magnetos: def.kind === 'prop' ? 3 : ac.sys.magnetos });
      ac.stats = keep.stats;
      ac.engines.forEach((e, i) => { const k = keep.eng[i]; if (k && k.failed) { e.failed = true; e.fire = k.fire; e.running = false; } });
      ac.events.length = 0;
      this.applyStartExtras(Object.assign({}, s, { cold: false }), st);
      // модель самолёта живёт в сцене — сцена новая, значит и модель новая
      if (this.model) { try { this.model.dispose(oldScene); } catch (e) { /* старая сцена уже разобрана */ } }
      const prof = Save.current();
      this.model = new PlaneModel(this.scene, ac, prof && prof.skins ? prof.skins[def.id] : 'classic');
      // мир
      this.world.setTime(hours);
      this.applyWeather(opts.weather || this.weather || { vis: 30000, cover: 0.2, base: 1500, wind: [0, 0] });
      this.setupCityRadio();
      const rw = s.type !== 'air' ? this.world.findRunway(s.icao, s.rwy) : null;
      if (rw) this.tuneTo(rw);
      this.navTarget = null; this.setTarget(null);
      this.camera.resetLook();
      this.camera.smoothPos.set(0, 0, 0);
      this.camera.smoothYaw = Math.atan2(Math.sin(-ac.headingTrue * DEG), Math.cos(-ac.headingTrue * DEG));
      this.hintText = ''; this.warnText = '';
      this.lastGuideText = null; this.guideNow = null;
      // настройки полёта теперь про новый город; исходные храним для «Начать заново»
      const origin = this.cfg._origin || this.cfg;
      this.cfg = Object.assign({}, origin, { city: cityId, start: s, hours, to: null, arrive: null, _origin: origin, _from: from });
      this.arrivedAt = { city: cityId, from, end: rw, start: s };
      // первые кадры нового города (деревья вокруг, шейдеры, загрузка в видеокарту) готовим заранее, пока экран ещё закрыт
      await this.prewarm();
      if (!opts.quiet) this.ui.showLoading(false);
      this.last = performance.now();
      this.flying = wasFlying;
      return true;
    }

    transitOverlay() {
      let ov = $('#transit');
      if (!ov) {
        ov = document.createElement('div');
        ov.id = 'transit';
        ov.style.cssText = 'position:fixed;inset:0;z-index:58;background:#03070f;opacity:0;transition:opacity .7s ease;display:none;color:#fff';
        document.body.appendChild(ov);
      }
      return ov;
    }

    /* отменить перелёт на полпути (рестарт, выход в меню) */
    cancelTransit() {
      const tr = this.transit;
      this.transit = null;
      if (tr && tr.handle) { try { tr.handle.dispose(); } catch (e) { /* уже закрыт */ } }
      const ov = $('#transit');
      if (ov) { ov.innerHTML = ''; ov.style.opacity = '0'; ov.style.display = 'none'; }
      this.closeRoutePicker();
      this.showCruisePrompt(null);
    }

    /* Начать перелёт в город to. o: { arrive, hours, weather } (шаг O.cruise или настройки свободного полёта). done() — когда самолёт уже в новом городе.
       Возвращает false, если лететь нельзя. */
    beginCruise(to, o = {}, done) {
      if (this.transit || !this.flying || !this.world || !this.ac) return false;
      if (!CITIES[to] || to === this.world.cityId) return false;
      const tr = { from: this.world.cityId, to, handle: null };
      this.transit = tr;
      this.showCruisePrompt(null);
      const ov = this.transitOverlay();
      ov.innerHTML = '';
      ov.style.display = 'block';
      void ov.offsetWidth;
      ov.style.opacity = '1';
      this.flash('Высота набрана — летим в город ' + CITIES[to].name);
      setTimeout(() => this.runTransit(tr, o, done), 800);
      return true;
    }

    async runTransit(tr, o, done) {
      if (this.transit !== tr) return;
      const ov = this.transitOverlay();
      const ac = this.ac;
      if (!this.flying || ac.crashed || ac.ditched || (this.mission && this.mission.done)) { this.cancelTransit(); if (this.mission) this.mission.vars.cruising = false; return; } // авария за секунду затемнения
      this.flying = false; this.paused = false;
      this.ui.showPause(false);
      const from = CITIES[tr.from], to = CITIES[tr.to];
      // 1) экран перелёта на глобусе (если модуля Globe нет — простая надпись)
      let setStatus = () => {};
      const cruiseDone = new Promise((res) => {
        const G = window.Globe;
        if (G && G.cruise) {
          try { tr.handle = G.cruise(ov, { from: tr.from, to: tr.to, aircraft: ac.def, hold: true, onDone: res }); setStatus = (t) => tr.handle.setStatus(t); } catch (e) { tr.handle = null; }
        }
        if (!tr.handle) {
          ov.innerHTML = '<div style="position:absolute;inset:0;display:grid;place-items:center;text-align:center;font:700 26px system-ui,sans-serif"><div>✈<br>' + from.name + ' → ' + to.name + '<div id="transit-st" style="font-size:15px;font-weight:600;opacity:.75;margin-top:14px"></div></div></div>';
          setStatus = (t) => { const e = $('#transit-st'); if (e) e.textContent = t; };
          setTimeout(res, 2500);
        }
      });
      // 2) пока самолётик летит по глобусу — загружаем город прилёта
      const hours = o.hours ?? this.arrivalHours(tr.from, tr.to);
      const ok = await this.switchCity(tr.to, o.arrive, { hours, weather: o.weather, quiet: true, progress: (f) => { if (this.transit === tr) setStatus('Готовим город ' + to.name + '… ' + Math.round(f * 100) + '%'); } });
      if (this.transit !== tr) return;
      if (!ok) {
        this.cancelTransit();
        this.ui.showHUD(false);
        this.ui.error('Не удалось загрузить карту города ' + to.name + (this.loadError ? ': ' + this.loadError.message : ''));
        return;
      }
      setStatus('Город ' + to.name + ' готов');
      await cruiseDone;
      if (this.transit !== tr) return;
      // 3) прилетели: показываем новый город
      if (tr.handle) { try { tr.handle.dispose(); } catch (e) { /* уже закрыт */ } }
      ov.innerHTML = '';
      this.transit = null;
      this.flying = true;
      this.last = performance.now();
      Save.gameplay(true);
      ov.style.opacity = '0';
      setTimeout(() => { if (!this.transit) ov.style.display = 'none'; }, 750);
      const a = this.arrivedAt || {};
      this.message('Добро пожаловать в город ' + to.name + '! ' + (to.flag || ''), 'info');
      if (a.end) this.atc('Город ' + to.name + (to.country ? ', ' + to.country : '') + '. Добро пожаловать! Заход на полосу ' + a.end.ident + ' разрешён.');
      try { window.dispatchEvent(new CustomEvent('ng:arrive', { detail: { from: tr.from, to: tr.to, aircraft: ac.def.id, mission: this.mission ? this.mission.def.id : null } })); } catch (e) { /* старый браузер */ }
      if (done) done();
      // ILS — на полосу, куда миссия просит садиться
      const cur = this.mission && this.mission.cur;
      if (cur && cur.kind === 'land') { const e = this.world.findRunway(cur.icao, cur.rwy); if (e) this.tuneTo(e); }
    }

    /* клавиша J и кнопка на экране: свободный перелёт */
    requestCruise() {
      const ac = this.ac;
      if (!this.flying || this.paused || this.transit || !ac || ac.crashed || ac.ditched) return;
      if (this.mission) {
        const s = this.mission.cur;
        this.flash(s && s.kind === 'cruise' ? 'Перелёт начнётся сам, когда наберёте высоту' : 'Перелёт в другой город — в свободном полёте');
        return;
      }
      const need = this.cruiseMinAlt();
      if (ac.onGround || ac.agl * FT < need) { this.flash('Для перелёта наберите высоту ' + need + ' футов над землёй'); return; }
      if (this.cfg.to && CITIES[this.cfg.to] && this.cfg.to !== this.world.cityId) this.beginCruise(this.cfg.to, { arrive: this.cfg.arrive });
      else this.openRoutePicker();
    }

    showCruisePrompt(text) {
      let b = $('#cruise-go');
      if (!text) { if (b) b.style.display = 'none'; this.cruisePromptText = ''; return; }
      if (!b) {
        b = document.createElement('button');
        b.id = 'cruise-go';
        b.style.cssText = 'position:absolute;top:64px;left:50%;transform:translateX(-50%);pointer-events:auto;cursor:pointer;padding:11px 20px;border-radius:14px;border:1px solid rgba(255,210,74,.8);background:rgba(20,30,48,.9);color:#ffe9a8;font:700 16px system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.4)';
        b.addEventListener('click', () => this.requestCruise());
        $('#hud').appendChild(b);
      }
      if (this.cruisePromptText !== text) { b.textContent = text; this.cruisePromptText = text; }
      b.style.display = '';
    }

    updateCruisePrompt() {
      const ac = this.ac;
      if (this.mission || this.transit || this.picker || !ac || ac.crashed || ac.ditched || ac.onGround || ac.agl * FT < this.cruiseMinAlt() || CITY_ORDER.length < 2) { if (this.cruisePromptText) this.showCruisePrompt(null); return; }
      const to = this.cfg.to && CITIES[this.cfg.to] && this.cfg.to !== this.world.cityId ? this.cfg.to : null;
      this.showCruisePrompt(to ? '🌍 Нажмите J — перелёт в город ' + CITIES[to].name : '🌍 Нажмите J — лететь в другой город');
    }

    /* выбор города прилёта на глобусе (свободный полёт без заданного «to») */
    openRoutePicker() {
      if (this.picker) return;
      const cur = this.world.cityId;
      const list = CITY_ORDER.filter((c) => CITIES[c] && CITIES[c].files);
      const ov = document.createElement('div');
      ov.id = 'route-picker';
      ov.style.cssText = 'position:fixed;inset:0;z-index:45;background:#03070f;color:#fff;font-family:system-ui,sans-serif';
      ov.innerHTML = '<div class="rp-globe" style="position:absolute;inset:0"></div>'
        + '<div style="position:absolute;top:18px;left:50%;transform:translateX(-50%);width:min(680px,calc(100% - 28px));box-sizing:border-box;padding:14px 18px;border-radius:18px;background:rgba(6,14,28,.95);border:1px solid rgba(255,255,255,.18);text-align:center">'
        + '<div style="font-size:24px;font-weight:800">Куда летим?</div><div class="rp-info" style="margin-top:6px;font-size:15px;color:#cfe0f5">Выберите город на глобусе. Глобус можно крутить.</div>'
        + '<div class="rp-list" style="display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin-top:10px"></div></div>'
        + '<div style="position:absolute;left:50%;bottom:26px;transform:translateX(-50%);display:flex;gap:12px">'
        + '<button class="rp-go" style="display:none;padding:13px 26px;border-radius:14px;border:0;background:#ffd24a;color:#1a1300;font:800 17px system-ui,sans-serif;cursor:pointer"></button>'
        + '<button class="rp-back" style="padding:13px 22px;border-radius:14px;border:1px solid rgba(255,255,255,.3);background:rgba(10,24,46,.85);color:#fff;font:700 16px system-ui,sans-serif;cursor:pointer">Вернуться к полёту</button></div>';
      document.body.appendChild(ov);
      const P = { el: ov, globe: null, to: null };
      this.picker = P;
      this.paused = true;
      const G = window.Globe;
      const info = ov.querySelector('.rp-info'), go = ov.querySelector('.rp-go');
      const choose = (id) => {
        if (id === cur || !CITIES[id] || !list.includes(id)) return;
        P.to = id;
        const c = CITIES[id];
        const km = G && G.distanceKm ? G.distanceKm(cur, id) : 0;
        info.textContent = CITIES[cur].name + ' → ' + c.name + (km ? ' · ' + G.formatKm(km) + ' · в пути ' + G.formatHours(G.flightHours(cur, id, this.ac.def)) : '');
        go.textContent = 'Лететь в город ' + c.name + ' ✈';
        go.style.display = '';
        if (P.globe) { P.globe.focus(id); P.globe.setRoutes([{ from: cur, to: id }]); }
        ov.querySelectorAll('.rp-list button').forEach((b) => { b.style.background = b.dataset.c === id ? '#ffd24a' : 'rgba(255,255,255,.1)'; b.style.color = b.dataset.c === id ? '#1a1300' : '#fff'; });
      };
      const box = ov.querySelector('.rp-list');
      for (const id of list) {
        if (id === cur) continue;
        const b = document.createElement('button');
        b.dataset.c = id;
        b.textContent = (CITIES[id].flag ? CITIES[id].flag + ' ' : '') + CITIES[id].name;
        b.style.cssText = 'padding:7px 13px;border-radius:999px;border:1px solid rgba(255,255,255,.25);background:rgba(255,255,255,.1);color:#fff;font:700 14px system-ui,sans-serif;cursor:pointer';
        b.addEventListener('click', () => choose(id));
        box.appendChild(b);
      }
      if (G && G.mount) {
        try { P.globe = G.mount(ov.querySelector('.rp-globe'), { cities: list, current: cur, routes: [], onPick: choose }); } catch (e) { P.globe = null; }
      }
      ov.querySelector('.rp-back').addEventListener('click', () => this.closeRoutePicker());
      go.addEventListener('click', () => { const to = P.to; this.closeRoutePicker(); if (to) this.beginCruise(to, {}); });
    }

    closeRoutePicker() {
      const P = this.picker;
      if (!P) return;
      this.picker = null;
      if (P.globe) { try { P.globe.dispose(); } catch (e) { /* уже закрыт */ } }
      P.el.remove();
      this.paused = false;
      this.last = performance.now();
    }

    resolveStart(s, def) {
      const W = this.world;
      if (s.type === 'runway' || s.type === 'final') {
        const e = W.findRunway(s.icao, s.rwy) || Object.values(Object.values(W.airports)[0].ends)[0];
        if (s.type === 'runway') {
          return { x: e.x + e.ux * 40, z: e.z + e.uz * 40, heading: e.hdg, onGround: true, engineOn: !s.cold, flaps: s.flaps || 0, parking: true };
        }
        const d = (s.dist || 3) * 1852;
        const off = s.offset || 0;
        const x = e.x - e.ux * d + (-e.uz) * off, z = e.z - e.uz * d + e.ux * off;
        const y = (s.alt || 1500) / FT - CITIES[W.cityId].elev;
        const hdg = off ? wrap360(e.hdg + clamp(-off / 200, -25, 25)) : e.hdg;
        return { x, z, y, heading: hdg, speed: (s.speed || def.v.app) / KT, onGround: false, flaps: s.flaps || 0, flapsSet: s.flaps || 0, gearDown: s.gear !== undefined ? s.gear : true, throttle: s.throttle ?? (def.kind === 'jet' ? 0.5 : 0.45), pitch: def.kind === 'jet' ? 2 : 0 };
      }
      const p = W.project(s.lat, s.lon);
      return { x: p.x, z: p.z, y: s.alt / FT - CITIES[W.cityId].elev, heading: s.hdg, speed: s.speed / KT, onGround: false, flaps: s.flaps || 0, flapsSet: s.flaps || 0, gearDown: !s.gearUp && def.kind !== 'jet' ? true : !s.gearUp && !!s.gear, throttle: s.throttle ?? (def.kind === 'jet' ? 0.6 : 0.65) };
    }

    coldAndDark() {
      const ac = this.ac;
      Object.assign(ac.sys, { battery: false, alternator: false, avionics: false, beacon: false, landing: false, taxi: false, nav: false, strobe: false, magnetos: 0, engMode: 1 });
      ac.engines.forEach((e) => { e.running = false; e.master = false; e.rpm = 0; e.n1 = 0; e.n2 = 0; e.egt = 15; e.oilP = 0; });
      ac.ctrl.throttle = 0; ac.ctrl.parking = true;
      ac.ctrl.mixture = 0.6;
    }

    respawnSafe() {
      const st = this.resolveStart(this.cfg.start, this.ac.def);
      this.ac.reset(Object.assign(st, { magVar: this.ac.magVar, elev: this.ac.elev }));
      this.ac.prevV = null;
      if (this.model && this.model.crashed) { this.model.dispose(this.scene); const prof = Save.current(); this.model = new PlaneModel(this.scene, this.ac, prof && prof.skins ? prof.skins[this.ac.def.id] : 'classic'); }
      this.message('Ничего страшного — в инструктаже можно ошибаться. Продолжаем!', 'info');
      this.camera.smoothPos.set(0, 0, 0);
      if (this.mission) this.mission.enterStep();
    }

    autoStart() {
      const ac = this.ac;
      if (ac.engines.every((e) => e.running)) { this.flash('Двигатели уже работают'); return; }
      ac.autoStart();
      ac.sys.engMode = 1; ac.sys.strobe = true;
      this.flash('Автозапуск выполнен');
    }

    toggleAP() {
      const ap = this.ac.ap;
      if (!this.ac.powered() || (!this.ac.def.fbw && !this.ac.sys.avionics)) { this.flash('Автопилот без питания — включите авионику'); return; }
      if (this.ac.onGround) { this.flash('Автопилот включают в воздухе'); return; }
      ap.master = !ap.master;
      if (ap.master) {
        if (ap.lat === 'ROL') { ap.lat = 'HDG'; ap.hdg = Math.round(this.ac.headingMag); }
        if (ap.vert === 'PIT' || !ap.vert) { ap.vert = 'ALT'; ap.alt = Math.round(this.ac.altFt / 100) * 100; }
        if (ap.vert === 'ALT' && Math.abs(ap.alt - this.ac.altFt) > 300) ap.alt = Math.round(this.ac.altFt / 100) * 100;
        this.ac.fbw.gammaHold = this.ac.gamma;
        this.flash('Автопилот ВКЛ');
      } else { this.flash('Автопилот ВЫКЛ'); this.audio.apDisc(); }
    }

    tuneTo(e) {
      if (!e) return;
      this.navEnd = e;
      this.navFreq = e.ils.freq || 110.1;
      this.navLabel = e.icao + ' ILS ' + e.ident;
    }
    tuneNext() {
      if (!this.ilsList.length) return;
      const i = this.navEnd ? this.ilsList.indexOf(this.navEnd) : -1;
      this.tuneTo(this.ilsList[(i + 1) % this.ilsList.length]);
      this.flash('NAV1: ' + this.navLabel + ' · ' + this.navFreq.toFixed(2));
    }
    silence() { this.masterSilenced = performance.now(); }
    highlight(ids) { if (this.panel) this.panel.highlight = ids; this.highlightIds = ids; }
    onCockpitAction() {}
    onViewChange() {
      const cockpit = this.camera.mode === 'cockpit';
      $('#panel').style.display = cockpit ? 'block' : 'none';
      if (this.panel) { this.panel.visible = true; this.panel.layout(); }
      document.body.classList.toggle('in-cockpit', cockpit);
    }

    /* ---------- цели на карте ---------- */
    buildTargetVisuals() {
      const g = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 10, 48), new THREE.MeshBasicMaterial({ color: 0xffc84a, transparent: true, opacity: 0.9, depthWrite: false }));
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0xff4fd8, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
      const circle = new THREE.Mesh(new THREE.TorusGeometry(1, 0.004, 6, 96), new THREE.MeshBasicMaterial({ color: 0xff4fd8, transparent: true, opacity: 0.7, depthWrite: false }));
      circle.rotation.x = Math.PI / 2;
      g.add(ring, beam, circle);
      g.visible = false;
      this.scene.add(g);
      this.tv = { g, ring, beam, circle };
    }
    setTarget(t) {
      this.navTarget = t;
      if (!this.tv) return;
      const v = this.tv;
      if (!t || t.runway) { v.g.visible = false; return; }
      v.g.visible = true;
      v.ring.visible = !!t.ring;
      const rr = t.ring ? Math.max(30, Math.min(80, t.r * 0.3)) : 0;
      v.ring.scale.set(rr, rr, rr);
      v.ring.position.set(t.x, t.y, t.z);
      v.beam.visible = !t.ring;
      v.beam.scale.set(10, 2400, 10); v.beam.position.set(t.x, 1200, t.z);
      v.circle.visible = !!t.orbit;
      if (t.orbit) { v.circle.scale.set(t.orbit * 0.75, t.orbit * 0.75, t.orbit * 0.75 * 30); v.circle.position.set(t.x, t.y, t.z); }
    }

    /* ---------- сообщения ---------- */
    flash(text) { this.ui.flash(text); }
    message(text, kind) { this.ui.toast(text, kind); }
    atc(text) { this.ui.atc(text); }

    togglePause(force) {
      if (this.picker) { this.closeRoutePicker(); return; }
      if (!this.flying) return;
      this.paused = force !== undefined ? force : !this.paused;
      this.ui.showPause(this.paused);
      Save.gameplay(!this.paused);
    }

    /* ---------- конец миссии ---------- */
    onMissionEnd(res) {
      if (this.endPending) return;
      this.endPending = true;
      const m = this.mission.def;
      res.coins = Save.missionResult(m.id, res);
      Save.logFlight(this.ac.def.id, this.flightTime, !!this.ac.lastTouchdown && !this.ac.crashed, !!this.ac.crashed);
      if (res.success) this.audio.success(); else this.audio.fail();
      if (res.success && m.id === 'tut') { const p = Save.current(); if (p) { p.tutorialDone = true; Save.persist(); } }
      setTimeout(() => {
        this.flying = false;
        Save.gameplay(false);
        this.ui.showHUD(false);
        this.ui.debrief(m, res);
      }, res.success ? 1800 : (this.ac.crashed ? 4500 : 2600));
    }

    exitFlight() {
      this.cancelTransit();
      if (!this.flying && !this.paused) { this.ui.showHUD(false); return; }
      if (this.ac && !this.mission) Save.logFlight(this.ac.def.id, this.flightTime, false, false);
      this.flying = false; this.paused = false;
      Save.gameplay(false);
      this.ui.showPause(false);
      this.ui.showHUD(false);
    }

    /* ---------- кадр ---------- */
    frame(t) {
      requestAnimationFrame((tt) => this.frame(tt));
      // экран 90–144 Гц (ProMotion): рисуем через такт — ровные 60–72 кадра вместо неровных 70–100 (рывки заметнее, чем частота)
      const raw = t - (this.rawLast || t); this.rawLast = t;
      if (raw > 3 && raw < 40 && (!this.vsyncMs || raw < this.vsyncMs * 1.5)) this.vsyncMs = this.vsyncMs ? this.vsyncMs + (raw - this.vsyncMs) * 0.05 : raw;
      const vs = this.vsyncMs || 16.7, k = Math.max(1, Math.round(16.7 / vs));
      if (k > 1 && this.world && this.ac && t - this.last < k * vs - vs * 0.5) return;
      this.pace = k * vs;
      let dt = (t - this.last) / 1000;
      this.last = t;
      // метка кадра бывает раньше this.last = performance.now() после загрузки: dt ≤ 0 — этот кадр пропускаем
      // (иначе управление и физика шагают назад во времени: рули «в упор», самолёт кувыркается, состояние в NaN)
      if (!(dt > 0)) return;
      if (dt > 0.1) dt = 0.1;
      if (!this.world || !this.ac) return;
      const ac = this.ac;
      if (this.transit && !this.flying) { this.audio.update(dt, ac, this); return; }
      // в меню с собственной 3D-сценой (глобус, ангар) мир не рисуем: экономим видеокарту
      if (!this.flying && !this.paused && (this.idleT = (this.idleT || 0) + dt) > 0.5 && document.querySelector('#screens canvas')) { this.audio.update(dt, ac, this); return; }
      if (this.flying) this.idleT = 0; // идёт перелёт: мир не рисуем, звук приглушён
      if (this.flying && !this.paused) {
        this.input.apply(dt, ac, this.settings);
        this.updateWind(dt);
        const W = this.world;
        const env = {
          groundH: 0,
          water: ac.p.y < 40 ? W.isWater(ac.p.x, ac.p.z) : false,
          buildingHit: ac.p.y < 700 ? (a) => W.buildingHit(a) : null,
          ilsUpdate: (a) => W.ilsFor(a, this.navEnd),
        };
        ac.step(dt, env);
        this.flightTime += dt;
        this.handleEvents();
        if (this.mission) this.mission.update(dt);
        this.coach(dt);
        this.updateCruisePrompt();
        if (this.quiz) this.quiz.tick(dt);
        this.guideT = (this.guideT || 0) + dt;
        if (this.guideT > 0.25) {
          this.guideT = 0;
          this.guideNow = this.settings.kidGuide !== false ? this.guide() : null;
          this.speakGuide();
        }
      }
      this.adaptQuality(dt);
      if (this.gpuT) this.gpuT.begin();
      this.camera.update(dt, ac);
      this.world.update(dt, this.cam, ac);
      this.model.update(dt, this.camera.mode === 'cockpit');
      if (this.tv && this.tv.g.visible) this.tv.ring.lookAt(this.cam.position);
      // свет для моделей
      const U = this.world.U;
      this.sun.position.copy(U.uSunDir.value).multiplyScalar(1000).add(ac.p);
      this.sun.target.position.copy(ac.p);
      this.sun.color.copy(U.uSunCol.value);
      this.sun.intensity = 1.6;
      this.hemi.color.copy(U.uSkyCol.value).multiplyScalar(1.6);
      this.hemi.groundColor.copy(U.uGroundCol.value);
      this.hemi.intensity = 1.0;
      this.renderer.setClearColor(this.world.horizon || 0x88aacc);
      this.renderer.render(this.scene, this.cam);
      if (this.gpuT) this.gpuT.end();
      if (this.panel && this.camera.mode === 'cockpit') {
        this.panelAcc = (this.panelAcc || 0) + dt;
        if (this.panelAcc >= 1 / 32) { this.panel.dtLast = this.panelAcc; this.panel.draw(this.panelAcc); this.panelAcc = 0; }
      }
      if (this.flying) this.ui.updateHUD(dt);
      this.audio.update(dt, ac, this);
    }

    /* голос помощника: новое задание — сразу, смена подсказки — не чаще раза в 5 с */
    speakGuide() {
      if (this.settings.voiceGuide === false || !this.audio) return;
      const m = this.mission;
      const now = performance.now();
      if (m && m.cur) {
        const key = m.def.id + ':' + m.step;
        if (this.spokenStep !== key) {
          this.spokenStep = key;
          this.lastSpeak = now;
          this.audio.sayRu('Задача ' + (m.step + 1) + '. ' + (m.cur.text.length <= 140 ? m.cur.text : m.cur.text.split(/(?<=\.)\s/)[0]));
          this.lastGuideText = this.guideNow && this.guideNow.text;
          return;
        }
      }
      const gd = this.guideNow;
      if (!gd || gd.text === this.lastGuideText) return;
      const wait = gd.tone === 'warn' ? 2500 : 5500;
      if (now - (this.lastSpeak || 0) < wait) return;
      this.lastGuideText = gd.text;
      this.lastSpeak = now;
      this.audio.sayRu(gd.text);
    }

    /* Плавность важнее разрешения. Масштаб отрисовки сцены (post.setScale: 0.55…1 от кадра, холст и интерфейс — в полном
       разрешении) подбирается по времени видеокарты на кадр: держим ~12 мс (60 кадров с запасом на всплески).
       Решение — раз в полсекунды по 90-му процентилю, а не по среднему: редкие тяжёлые кадры тоже учитываются.
       Нет таймера видеокарты — смотрим, сколько кадров опоздало к своему такту экрана.
       Без постобработки и без обратной глубины (старые видеокарты) — как раньше, плотностью пикселей холста. */
    adaptQuality(dt) {
      if (!this.flying || this.paused) return;
      const P = this.post, gt = this.gpuT, pace = this.pace || 16.7;
      const A = this.aq || (this.aq = { t: 0, n: 0, late: 0, good: 0, cool: 0, s: 0 });
      A.t += dt; A.n++;
      if (dt * 1000 > pace * 1.35) A.late++;
      if (A.t < 0.5) return;
      const late = A.late / A.n, fps = A.n / A.t;
      A.t = 0; A.n = 0; A.late = 0;
      this.fps = fps;
      A.cool = Math.max(0, A.cool - 0.5);
      const q = this.settings.quality;
      const usePost = !!(P && P.setScale && (P.state.mode !== 'off' || (this.rz && !P.plainFailed)) && !P.failed);
      if (usePost) {
        const dpr = this.renderer.getPixelRatio();
        const sMin = dpr >= 1.5 ? 0.55 : 0.7;
        if (!A.s) A.s = q === 'high' && dpr >= 1.5 ? 0.85 : 1;
        let s = A.s;
        if (gt && gt.fresh()) {
          // запас по видеокарте: 90-й процентиль ~13 мс из 16,7 (процессор и видеокарта работают внахлёст)
          // 75-й процентиль — вниз (одиночные всплески не в счёт), медиана — вверх
          const budget = Math.min(13.5, pace * 0.8), g = gt.pct(30, 0.75), m = gt.pct(30, 0.5);
          if (g > budget * 1.06) { s *= Math.max(0.85, Math.min(0.97, Math.sqrt(budget / g))); A.good = 0; }
          else if (m < budget * 0.72 && g < budget * 0.95 && late < 0.05) { if (++A.good >= 3) { s *= 1.05; A.good = 1; } }
          else A.good = 0;
        } else {
          // без таймера: ровные 30 — это ограничение системы (батарея), а не тормоза игры
          if (late > 0.2 && !(Math.abs(fps - 30) < 2)) { s *= 0.92; A.good = 0; A.cool = 6; }
          else if (late === 0 && A.cool === 0) { if (++A.good >= 6) { s *= 1.04; A.good = 0; } }
          else A.good = 0;
        }
        s = Math.max(sMin, Math.min(1, Math.round(s * 40) / 40));
        A.s = s;
        P.setScale(s);
        return;
      }
      const capped = Math.abs(fps - 30) < 2 && late < 0.05;
      if (capped && fps < 45) return;
      const maxPR = Math.min(window.devicePixelRatio || 1, q === 'high' ? 2 : q === 'medium' ? 1.25 : 0.85);
      let pr = this.renderer.getPixelRatio();
      if (fps < 45 && pr > 0.6) pr = Math.max(0.6, pr * 0.82);
      else if (fps > 57 && pr < maxPR) pr = Math.min(maxPR, pr * 1.1);
      else return;
      this.renderer.setPixelRatio(pr);
      this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    }

    updateWind(dt) {
      const ac = this.ac, w = this.weather || {};
      const gust = (w.gust || 0) / KT, turb = w.turb || 0;
      const gs = this.gustState;
      const k = 1 - Math.exp(-dt * 0.8);
      gs.x += ((Math.random() - 0.5) * 2 * gust - gs.x) * k;
      gs.z += ((Math.random() - 0.5) * 2 * gust - gs.z) * k;
      gs.y += ((Math.random() - 0.5) * 2 * turb * 2.5 - gs.y) * (1 - Math.exp(-dt * 2.5));
      const agl = Math.max(0, ac.p.y);
      const shear = clamp(0.55 + agl / 400, 0.55, 1);
      ac.wind.copy(this.windBase).multiplyScalar(shear);
      ac.gust.set(gs.x * shear, agl > 20 ? gs.y : 0, gs.z * shear);
      if (this.world.inCloud && turb < 0.2) ac.gust.y += (Math.random() - 0.5) * 0.6;
    }

    handleEvents() {
      const ac = this.ac;
      while (ac.events.length) {
        const e = ac.events.shift();
        if (e.type === 'touchdown') { this.audio.thump(clamp(e.data.vs / 4, 0.1, 0.6)); this.camera.shake = clamp(e.data.vs / 3, 0.1, 1); if (e.hard) this.message('Жёсткая посадка: ' + Math.round(e.data.vs * FPM) + ' фут/мин', 'warn'); }
        if (e.type === 'crash') {
          this.camera.shake = 2.5; this.audio.boom(ac.def.kind === 'jet' ? 1.2 : 0.9); this.ui.crashFlash();
          this.model.explode(false);
          if (this.camera.mode === 'cockpit') this.camera.toggle();
          this.camera.zoom = ac.def.kind === 'jet' ? 2.2 : 2.6; this.camera.orbitPitch = 0.35;
          if (!this.mission || this.mission.def.safe) { if (!this.mission) setTimeout(() => this.ui.freeCrash(e.reason), 3800); }
        }
        if (e.type === 'engineStart') { this.flash(e.auto ? 'Двигатели запущены' : 'Двигатель запущен'); }
        if (e.type === 'engineOut' && !this.mission) this.message(e.msg, 'warn');
        if (e.type === 'apDisc') { this.audio.apDisc(); this.flash('Автопилот отключён штурвалом'); }
        if (e.type === 'ap') this.flash(e.msg);
        if (e.type === 'tailStrike') { this.message('Удар хвостом о полосу! Поднимайте нос плавнее.', 'warn'); this.audio.thump(0.4); }
        if (e.type === 'ditch') {
          this.camera.shake = 1.5; this.audio.thump(0.7);
          const fatal = !e.data.ok || !this.mission || (this.mission.cur && this.mission.cur.kind !== 'ditch');
          if (fatal) { this.model.explode(true); if (this.camera.mode === 'cockpit') this.camera.toggle(); }
          if (!this.mission) { this.ui.crashFlash(); setTimeout(() => this.ui.freeCrash(e.data.ok ? 'Приводнение. Самолёт на воде.' : 'Самолёт разрушился при ударе о воду'), 3000); }
        }
      }
      // главная сигнализация
      const w = ac.warn;
      this.masterWarn = (w.stall || w.overspeed || w.pullUp || ac.engines.some((e) => e.failed)) && !(this.masterSilenced && performance.now() - this.masterSilenced < 8000);
      this.masterCaut = w.lowFuel || w.parkBrake || w.flapOverspeed;
    }

    /* ---------- помощник-навигатор: одно понятное действие на сейчас ---------- */
    guide() {
      const ac = this.ac, m = this.mission, set = this.settings;
      if (!ac || ac.crashed || ac.ditched) return null;
      const UP = set.invertPitch ? 'W' : 'S', DN = set.invertPitch ? 'S' : 'W';
      const roll = ac.roll / DEG, ias = ac.ias * KT, aglFt = ac.agl * FT, alt = ac.altFt;
      const G = (icon, text, keys = [], tone = 'info', extra = '') => ({ icon, text, keys, tone, extra });
      // безопасность — в первую очередь
      if (!ac.onGround && ac.warn.stall) return G('⚠️', 'Скорость слишком мала! Опусти нос и дай газ', [DN, 'R'], 'warn');
      if (ac.warn.pullUp) return G('⚠️', 'Земля близко! Тяни на себя и дай газ', [UP, 'R'], 'warn');
      if (!ac.onGround && Math.abs(roll) > 50) return G(roll > 0 ? '↺' : '↻', 'Слишком сильный наклон! Выровняй крылья', [roll > 0 ? 'A' : 'D'], 'warn');
      if (ac.onGround && ac.ctrl.parking && ac.ctrl.throttle > 0.3 && ac.engines.some((e) => e.running)) return G('🅿️', 'Самолёт стоит на тормозе — сними стояночный тормоз', ['B'], 'warn');
      if (!ac.onGround && ac.def.kind === 'prop' && ias < ac.def.v.s1 * 1.12 && aglFt > 80 && !(m && m.cur && m.cur.kind === 'stall')) return G('⚠️', 'Мало скорости — опусти нос чуть-чуть и добавь газ', [DN, 'R'], 'warn');
      if (!m) {
        if (ac.onGround && ac.ctrl.parking) return G('🅿️', 'Чтобы поехать — сними стояночный тормоз', ['B']);
        if (ac.onGround && ac.gs < 2 && ac.ctrl.throttle < 0.5) return G('🛫', 'Чтобы взлететь: держи R — полный газ', ['R']);
        const to = this.cfg.to && CITIES[this.cfg.to] && this.cfg.to !== this.world.cityId ? this.cfg.to : null;
        if (to && !ac.onGround) {
          const need = this.cruiseMinAlt();
          if (aglFt < need) return G('🌍', 'Набери высоту ' + need + ' футов — и полетим в город ' + CITIES[to].name, [UP, 'R'], 'info', 'сейчас ' + Math.round(aglFt / 10) * 10 + ' фт над землёй');
          return G('🌍', 'Высота есть! Нажми J — летим в город ' + CITIES[to].name, ['J'], 'ok');
        }
        return null;
      }
      const st = m.cur;
      if (!st) return null;
      const turnTo = (rel) => {
        if (Math.abs(rel) <= 10) {
          if (Math.abs(roll) > 8) return G(roll > 0 ? '↺' : '↻', 'Выровняй крылья', [roll > 0 ? 'A' : 'D']);
          return G('⬆️', 'Отлично! Лети прямо', []);
        }
        const right = rel > 0, word = right ? 'направо' : 'налево', arrow = right ? '➡️' : '⬅️', key = right ? 'D' : 'A';
        const banked = right ? roll > 14 : roll < -14;
        if (banked && Math.abs(roll) > 38) return G(arrow, 'Хватит наклонять — отпусти клавишу', []);
        if (banked) return G(arrow, Math.abs(rel) < 25 ? 'Почти повернули — скоро выравнивай' : 'Поворачиваем ' + word + '… держим наклон', []);
        return G(arrow, 'Поверни ' + word + ': наклони самолёт', [key]);
      };
      const altFix = (a0, a1) => {
        if (alt < a0 - 60) return G('⬆️', 'Поднимись выше', [UP, 'R'], 'info', `нужно ${a0}–${a1} фт, сейчас ${Math.round(alt / 10) * 10}`);
        if (alt > a1 + 60) return G('⬇️', 'Спустись ниже', [DN, 'F'], 'info', `нужно ${a0}–${a1} фт, сейчас ${Math.round(alt / 10) * 10}`);
        return null;
      };
      const bearing = (x, z) => wrap360(Math.atan2(x - ac.p.x, -(z - ac.p.z)) / DEG);
      const firstSentence = (t) => (t.length <= 120 ? t : t.split(/(?<=\.)\s/)[0]);
      switch (st.kind) {
        case 'action': {
          const keys = st.keyHint ? st.keyHint.split(/[ ,]+/).filter((k) => k && k !== 'или').map((k) => k.replace(/[()]/g, '')) : [];
          const keyOnly = keys.length && !/кабин/i.test(st.text);
          if (st.highlight && !keyOnly && this.camera.mode !== 'cockpit') return G('👀', 'Нажми C — откроется кабина с кнопками', ['C']);
          return G(st.highlight && !keyOnly ? '👉' : '✋', firstSentence(st.text) + (st.highlight && !keyOnly ? ' Нажми мышкой на мигающую жёлтую кнопку.' : ''), keys);
        }
        case 'wait': return G('⏳', 'Отпусти все клавиши и подожди', []);
        case 'reach': {
          const p = st._p; if (!p) return null;
          const d = Math.hypot(p.x - ac.p.x, p.z - ac.p.z);
          const rel = angDiff(bearing(p.x, p.z), ac.headingTrue);
          const af = st.alt ? altFix(st.alt[0], st.alt[1]) : null;
          const dist = d > 1852 ? (d / 1852).toFixed(1) + ' миль' : Math.round(d) + ' м';
          let r;
          if (af && (Math.abs(rel) < 25 || Math.abs(alt - (st.alt[0] + st.alt[1]) / 2) > 400)) r = af; else r = turnTo(rel);
          r.extra = r.extra || ('до цели «' + st.label + '» ' + dist);
          if (r.text.startsWith('Отлично')) r.text = 'Отлично! Лети прямо к цели';
          return r;
        }
        case 'orbit': {
          const p = st._p; if (!p) return null;
          const d = Math.hypot(p.x - ac.p.x, p.z - ac.p.z);
          const af = st.alt ? altFix(st.alt[0], st.alt[1]) : null;
          if (af) return af;
          if (d > st.rMax) { const r = turnTo(angDiff(bearing(p.x, p.z), ac.headingTrue)); r.extra = 'подлетай ближе к «' + st.label + '»'; return r; }
          if (d < st.rMin) { const r = turnTo(angDiff(bearing(p.x, p.z) + 180, ac.headingTrue)); r.extra = 'слишком близко — отлетай подальше'; return r; }
          if (Math.abs(roll) < 12) return G('🔄', 'Наклони самолёт и кружи вокруг цели', ['A'], 'info', Math.round(m.vars.orbitDeg || 0) + '° из ' + st.deg + '°');
          if (Math.abs(roll) > 35) return G('🔄', 'Наклон слишком большой — чуть выровняй', [roll > 0 ? 'A' : 'D']);
          return G('🔄', 'Хорошо! Держи наклон — летим по кругу', [], 'ok', Math.round(m.vars.orbitDeg || 0) + '° из ' + st.deg + '°');
        }
        case 'hold': {
          if (st.alt !== undefined) { const af = altFix(st.alt - st.altTol, st.alt + st.altTol); if (af) return af; }
          const tgt = st.hdgMag !== undefined ? st.hdgMag : st.hdg;
          if (tgt !== undefined) { const r = turnTo(angDiff(tgt, ac.headingMag)); r.extra = 'нужный курс ' + tgt + '°, сейчас ' + Math.round(ac.headingMag) + '°'; return r; }
          if (st.minSpd && ias < st.minSpd) return G('⬇️', 'Опусти нос — набери скорость', [DN, 'R']);
          if (Math.abs(ac.vs * FPM) > 300) return ac.vs > 0 ? G('⬇️', 'Нос чуть ниже', [DN]) : G('⬆️', 'Нос чуть выше', [UP]);
          return G('✅', 'Отлично! Держи так', [], 'ok', m.vars.holdLeft !== undefined ? 'ещё ' + Math.ceil(m.vars.holdLeft) + ' с' : '');
        }
        case 'takeoff': {
          if (ac.onGround) {
            if (ac.ctrl.parking) return G('🅿️', 'Сними стояночный тормоз', ['B']);
            if (ac.ctrl.throttle < 0.95) return G('🚀', 'Дай полный газ — держи R', ['R']);
            const e = m.vars.rwEnd;
            if (e) { const cross = (ac.p.x - e.x) * (-e.uz) + (ac.p.z - e.z) * e.ux; if (Math.abs(cross) > 3) return G(cross > 0 ? '⬅️' : '➡️', 'Держись середины полосы', [cross > 0 ? 'Q' : 'E']); }
            if (ias >= (st.vr || 55) - 4) return G('⬆️', 'Скорость есть! Плавно потяни на себя', [UP]);
            return G('⏩', 'Разгоняемся… ждём ' + (st.vr || 55) + ' узлов', [], 'info', 'сейчас ' + Math.round(ias) + ' уз');
          }
          if (ac.pitch / DEG > 14) return G('⬇️', 'Нос слишком высоко — чуть опусти', [DN]);
          return G('🛫', 'Взлетели! Набираем высоту', [], 'ok');
        }
        case 'climb': {
          const sp = st.spd;
          if (!st.down) {
            if (ac.ctrl.throttle < 0.85) return G('🚀', 'Дай полный газ', ['R']);
            if (sp && ias < sp[0]) return G('⬇️', 'Мало скорости — чуть опусти нос', [DN]);
            if (sp && ias > sp[1]) return G('⬆️', 'Подними нос — набираем высоту', [UP]);
            return G('🛫', 'Хорошо! Набираем высоту до ' + st.alt + ' фт', [], 'ok', 'сейчас ' + Math.round(alt / 10) * 10 + ' фт');
          }
          if (ac.ctrl.throttle > 0.45) return G('⬇️', 'Убавь газ для снижения', ['F']);
          if (ac.vs * FPM > -200) return G('⬇️', 'Опусти нос — снижаемся', [DN]);
          return G('🛬', 'Хорошо! Снижаемся до ' + st.alt + ' фт', [], 'ok', 'сейчас ' + Math.round(alt / 10) * 10 + ' фт');
        }
        case 'stall': {
          if (!m.vars.stalled) return ac.ctrl.throttle > 0.2 ? G('⬇️', 'Убери газ до конца', ['F']) : G('⬆️', 'Тяни на себя и держи — ждём сирену', [UP]);
          if (ac.warn.stalled) return G('⚠️', 'Срыв! Нос вниз и полный газ!', [DN, 'R'], 'warn');
          return G('⬆️', 'Скорость растёт — плавно выводи в горизонт', [UP]);
        }
        case 'land': {
          const e = st._e; if (!e) return null;
          const along = m.vars.along ?? -9999, cross = m.vars.cross ?? 0;
          if (ac.onGround) return ac.gs * KT > 3 ? G('🛑', 'Сели! Газ на минимум и тормози', ['F', 'Пробел'], 'ok') : G('✅', 'Стоим. Отлично!', [], 'ok');
          if (along > -60) return G('🛬', 'Над полосой! Газ на минимум и плавно на себя', ['F', UP], 'warn');
          const hdgOk = Math.abs(angDiff(ac.headingTrue, e.hdg)) < 30;
          const aligned = Math.abs(cross) < 300 + (-along) * 0.05 && hdgOk && along < -300;
          if (!aligned) {
            const back = clamp(-along + 1200, 2500, 9000);
            const px = e.x - e.ux * back, pz = e.z - e.uz * back;
            const r = turnTo(angDiff(bearing(px, pz), ac.headingTrue));
            if (r.text.startsWith('Отлично')) r.text = 'Летим к началу посадочной прямой';
            r.extra = 'выходи на линию полосы ' + st.rwy;
            return r;
          }
          if (ac.def.kind === 'jet' && !ac.ctrl.gearDown && -along < 9000) return G('⚙️', 'Выпусти шасси', ['G']);
          const fullFlaps = ac.def.flaps.deg.length - 1;
          if (ac.ctrl.flapsLever < fullFlaps && -along < 5000) return G('🪽', 'Выпусти закрылки', ['X']);
          if (aglFt < 45) return G('🛬', 'Сейчас касание: газ на минимум, плавно на себя', ['F', UP], 'warn');
          const rel = angDiff(bearing(e.x, e.z), ac.headingTrue);
          if (Math.abs(rel) > 5) return G(rel > 0 ? '➡️' : '⬅️', rel > 0 ? 'Чуть правее — на середину полосы' : 'Чуть левее — на середину полосы', [rel > 0 ? 'D' : 'A']);
          const ge = m.vars.gsErr ?? 0;
          if (ge > 35) return G('⬇️', 'Высоковато — убавь газ и опусти нос', ['F', DN], 'info', 'огни PAPI: много белых');
          if (ge < -25) return G('⬆️', 'Низковато — добавь газ', ['R'], 'info', 'огни PAPI: много красных');
          return G('✅', 'Отлично! Так держать — летим к полосе', [], 'ok', 'огни PAPI: 2 белых и 2 красных');
        }
        case 'cruise': {
          const need = this.cruiseMinAlt(st), name = CITIES[st.to] ? CITIES[st.to].name : '';
          if (ac.onGround) {
            if (ac.ctrl.parking) return G('🅿️', 'Сними стояночный тормоз', ['B']);
            if (ac.ctrl.throttle < 0.95) return G('🚀', 'Дай полный газ — держи R', ['R']);
            return G('⏩', 'Разгоняйся и взлетай — плавно на себя', [UP]);
          }
          if (ac.ctrl.throttle < 0.85) return G('🚀', 'Дай полный газ — набираем высоту', ['R']);
          if (ac.vs * FPM < 300) return G('⬆️', 'Подними нос — набираем высоту', [UP], 'info', 'нужно ' + need + ' фт над землёй, сейчас ' + Math.round(aglFt / 10) * 10);
          return G('🌍', 'Хорошо! Набираем высоту — скоро полетим в город ' + name, [], 'ok', Math.round(aglFt / 10) * 10 + ' из ' + need + ' фт');
        }
        case 'ditch': {
          if (aglFt > 150) return G('🌊', 'Планируй к реке: крылья ровно, скорость держи', Math.abs(roll) > 10 ? [roll > 0 ? 'A' : 'D'] : []);
          return G('🌊', 'Перед водой: крылья ровно, нос чуть вверх', [UP], 'warn');
        }
      }
      return null;
    }

    /* ---------- инструктор: подсказки по ситуации ---------- */
    coach(dt) {
      const ac = this.ac, d = ac.def;
      this.hintCooldown -= dt;
      let h = '';
      const ias = ac.ias * KT;
      const aglFt = ac.agl * FT;
      if (ac.crashed || ac.ditched) { this.coachText = ''; this.hintText = ''; return; }
      if (!this.settings.hints) { this.coachText = this.hintText || ''; this.hintText = ''; return; }
      if (ac.ctrl.parking && ac.ctrl.throttle > 0.5 && ac.onGround) h = 'Самолёт не едет? Снимите стояночный тормоз — клавиша B';
      else if (ac.onGround && ac.engines.every((e) => !e.running) && ac.ctrl.throttle > 0.3 && !ac.crashed) h = 'Двигатель не запущен. Клавиша I — автозапуск';
      else if (!ac.onGround && ac.warn.stall) h = 'СВАЛИВАНИЕ! Опустите нос (W) и добавьте газ (R)';
      else if (!ac.onGround && ias < d.v.s1 * 1.1 && aglFt > 50 && ac.flaps < 1) h = 'Скорость мала — опустите нос или прибавьте газ';
      else if (ac.warn.pullUp) h = 'ЗЕМЛЯ! Тяните на себя (S) и полный газ (R)';
      else if (ac.warn.bankAngle) h = 'Слишком большой крен — выровняйте крылья';
      else if (ac.warn.overspeed) h = 'Превышение скорости — уберите газ и поднимите нос';
      else if (ac.warn.flapOverspeed) h = 'Слишком быстро для закрылков — уберите их (Z) или сбавьте скорость';
      else if (ac.warn.tooLowGear) h = 'Выпустите шасси — клавиша G!';
      else if (!ac.onGround && d.kind === 'jet' && !ac.ctrl.gearDown && aglFt < 1500 && ac.vs < -3 && ias < 200) h = 'Заход на посадку: пора выпускать шасси (G)';
      else if (ac.onGround && ias > 20 && Math.abs(ac.ctrl.yaw) < 0.01 && Math.abs(ac.turnRate || 0) > 4 * DEG) h = 'Самолёт уводит — держите направление клавишами Q / E';
      else if (!ac.onGround && aglFt < 400 && this.mission && this.mission.cur && this.mission.cur.kind === 'land' && this.mission.vars.gsErr !== undefined) {
        const e = this.mission.vars.gsErr;
        if (e > 25) h = 'Выше глиссады — уменьшите газ, снижайтесь быстрее';
        else if (e < -18) h = 'Ниже глиссады — добавьте газ!';
      }
      if (this.hintText) h = this.hintText;
      this.hintText = '';
      this.coachText = h;
    }
  }

  window.Game = Game;
})();
