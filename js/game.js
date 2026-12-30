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

  /* ---------- игра ---------- */
  class Game {
    constructor() {
      const canvas = $('#scene');
      const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
      renderer.outputEncoding = THREE.sRGBEncoding;
      this.renderer = renderer;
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
      // cfg: { mission?, city, aircraft, start, hours, weather }
      this.ui.showLoading(true);
      this.flying = false; this.paused = false;
      const city = cfg.city;
      if (!this.world || this.world.cityId !== city) {
        if (this.world) { this.world.dispose(); this.world = null; }
        this.scene = new THREE.Scene();
        this.scene.add(this.hemi); this.scene.add(this.sun); this.scene.add(this.sun.target);
        const w = new World(this.renderer, this.scene, city, this.settings);
        try {
          await w.load((f, msg) => this.ui.loading(f, msg));
        } catch (e) {
          this.ui.showLoading(false);
          this.ui.error('Не удалось загрузить карту: ' + e.message);
          return;
        }
        this.world = w;
        this.buildTargetVisuals();
      }
      this.world.settings = this.settings;
      // самолёт
      if (this.model) this.model.dispose(this.scene);
      const def = AIRCRAFT[cfg.aircraft];
      this.ac = new Aircraft(def, this.settings);
      const st = this.resolveStart(cfg.start, def);
      this.ac.reset(Object.assign(st, { magVar: CITIES[city].magVar, elev: CITIES[city].elev }));
      if (st.flapsSet !== undefined) { this.ac.flaps = st.flapsSet; }
      if (cfg.start.cold) this.coldAndDark();
      if (cfg.start.ap) { Object.assign(this.ac.ap, { master: true, athr: true, lat: 'HDG', vert: 'ALT', hdg: Math.round(this.ac.headingMag), alt: Math.round(this.ac.altFt / 100) * 100, spd: Math.round(this.ac.ias * KT) }); this.ac.ctrl.throttle = 0.89; }
      if (cfg.start.athr) { this.ac.ap.athr = true; this.ac.ap.spd = Math.round(this.ac.ias * KT); }
      if (def.spoilers && st.onGround) this.ac.ctrl.spoilerArm = true;
      const prof = Save.current();
      this.model = new PlaneModel(this.scene, this.ac, prof && prof.skins ? prof.skins[def.id] : 'classic');
      // панель
      const pc = $('#panel');
      this.panel = def.kind === 'jet' ? new A320Panel(pc, this) : new C172Panel(pc, this);
      this.panel.layout();
      // мир
      this.world.setTime(cfg.hours ?? 12);
      const wx = cfg.weather || { vis: 30000, cover: 0.2, base: 1500, wind: [0, 0] };
      this.world.setWeather(wx);
      this.weather = wx;
      this.gustState = new THREE.Vector3();
      const [wd, ws] = wx.wind || [0, 0];
      this.windBase = new THREE.Vector3(-Math.sin(wd * DEG), 0, Math.cos(wd * DEG)).multiplyScalar(ws / KT);
      this.windInfo = { dir: wd, kt: ws };
      this.comFreq = city === 'nyc' ? '118.700' : '120.700';
      // ILS
      this.ilsList = [];
      for (const A of Object.values(this.world.airports)) for (const e of Object.values(A.ends)) if (e.ils.freq) this.ilsList.push(e);
      this.navEnd = null; this.navFreq = 0; this.navLabel = '—';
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
      let dt = (t - this.last) / 1000;
      this.last = t;
      if (dt > 0.1) dt = 0.1;
      if (!this.world || !this.ac) return;
      const ac = this.ac;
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
        if (this.quiz) this.quiz.tick(dt);
        this.guideT = (this.guideT || 0) + dt;
        if (this.guideT > 0.25) {
          this.guideT = 0;
          this.guideNow = this.settings.kidGuide !== false ? this.guide() : null;
          this.speakGuide();
        }
      }
      this.adaptQuality(dt);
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

    /* если кадров мало — плавно уменьшаем разрешение, если много — возвращаем */
    adaptQuality(dt) {
      if (!this.flying || this.paused) return;
      this.fpsAcc = (this.fpsAcc || 0) + dt; this.fpsN = (this.fpsN || 0) + 1;
      this.fpsSq = (this.fpsSq || 0) + dt * dt;
      if (this.fpsAcc < 1.5) return;
      const fps = this.fpsN / this.fpsAcc;
      const mean = this.fpsAcc / this.fpsN, sd = Math.sqrt(Math.max(0, this.fpsSq / this.fpsN - mean * mean));
      this.fpsAcc = 0; this.fpsN = 0; this.fpsSq = 0;
      this.fps = fps;
      // ровные 30 кадров — это ограничение системы (батарея, энергосбережение), а не тормоза игры
      const capped = Math.abs(fps - 30) < 2 && sd < 0.004;
      if (capped && fps < 45) return;
      const q = this.settings.quality;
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
