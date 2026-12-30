/* Над городом — дополнительные главы карьеры: «Особые задания», «История авиации»,
   «Международные линии», «Гиганты». Всё добавляется к существующим CHAPTERS и MISSIONS.

   Движок миссий (missions.js) здесь не меняется. Новые механики сделаны через события миссии:
   одно служебное событие «tick» вызывает у шагов onEnter / live / onDone, проверяет «ворота»
   (точку засчитываем только на нужной высоте и скорости) и правила миссии (таймер, плавность). */
'use strict';

(function () {
  const KIT = window.MissionKit;
  if (!KIT || !window.MISSIONS || !window.CHAPTERS) return;
  const { O, LM, RW, K } = KIT;
  const MISSIONS = window.MISSIONS, CHAPTERS = window.CHAPTERS;

  /* Перелёт между городами делает другой модуль. Если его ещё нет — безопасная заглушка:
     шаг превращается в обычный набор высоты, игра не падает. */
  if (!O.cruise) {
    O.cruise = (to, o = {}) => O.climb(o.text || 'Набирай высоту', o.minAlt || 5000, {});
    O.cruise._stub = true;
  }

  /* ---------- самолёты: берём первый существующий ---------- */
  const pick = (...ids) => ids.find((id) => AIRCRAFT[id]) || 'c172';
  function spec(id) {
    const d = AIRCRAFT[id] || AIRCRAFT.c172, v = d.v || {}, jet = d.kind === 'jet';
    const vr = Math.round(v.r || (jet ? 140 : 55));
    const app = Math.round(v.app || vr + 5);
    const vy = Math.round(v.y || vr * 1.3);
    const v2 = Math.round(v.v2 || vr + 6);
    const maxFlap = d.flaps && d.flaps.deg ? d.flaps.deg.length - 1 : 3;
    return {
      jet, vr, app, maxFlap, gearFixed: !!d.gearFixed,
      climb: jet ? [v2 - 8, 255] : [vy - 10, vy + 28],
      cruise: jet ? 215 : Math.round((v.cruise || 110) * 0.9),
      name: d.short || d.name || id,
    };
  }

  /* ---------- точки на карте: только от ориентиров и полос ---------- */
  const off = (city, lm, north, east) => { const l = LANDMARKS[city][lm]; return { lat: l.lat + north / 110574, lon: l.lon + east / (111320 * Math.cos(l.lat * DEG)) }; };
  const air = (city, lm, north, east, alt, hdg, speed, extra) => Object.assign({ type: 'air', alt, hdg, speed }, off(city, lm, north, east), extra || {});
  const glideAlt = (city, nm) => Math.round((CITIES[city].elev * FT + nm * 318) / 50) * 50;
  /* старт на посадочной прямой: самолёт уже настроен (лёгкий вариант) */
  function fin(ac, city, icao, rwy, nm, o) {
    const s = spec(ac);
    const base = s.jet ? { speed: s.app + 12, flaps: Math.max(1, s.maxFlap - 1), gear: true, throttle: 0.5 } : { speed: s.app + 8, flaps: Math.min(2, s.maxFlap) };
    return Object.assign({ type: 'final', icao, rwy, dist: nm, alt: glideAlt(city, nm) }, base, o || {});
  }
  /* то же, но шасси и закрылки пилот выпускает сам */
  const finClean = (ac, city, icao, rwy, nm, o) => { const s = spec(ac); return fin(ac, city, icao, rwy, nm, Object.assign(s.jet ? { speed: Math.min(s.app + 40, 180), flaps: 1, gear: false } : {}, o || {})); };

  const mmss = (t) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
  const fair = (wind, more) => Object.assign({ vis: 30000, cover: 0.25, base: 3200, wind: wind || [0, 0] }, more || {});

  /* ---------- погода и время посреди полёта ---------- */
  function applyWx(c, wx, hours) {
    const g = c.game;
    if (!g.world) return;
    if (hours !== undefined) g.world.setTime(hours);
    if (!wx) return;
    const full = Object.assign({}, g.weather, wx);
    if (typeof g.applyWeather === 'function') { g.applyWeather(full); return; }
    g.world.setWeather(wx);
    g.weather = full;
    if (wx.wind && g.windBase) {
      const [wd, ws] = wx.wind;
      g.windBase.set(-Math.sin(wd * DEG), 0, Math.cos(wd * DEG)).multiplyScalar(ws / KT);
      g.windInfo = { dir: wd, kt: ws };
    }
  }

  /* ---------- предметы в мире: дым, корабль, ведущий ---------- */
  function makeSmoke() {
    const g = new THREE.Group(), puffs = [];
    const geo = new THREE.SphereGeometry(1, 10, 8);
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x3b3b40, transparent: true, opacity: 0.6, depthWrite: false }));
      g.add(m); puffs.push({ m, ph: i / 16, k: i * 1.7 });
    }
    const fire = new THREE.Mesh(new THREE.ConeGeometry(20, 44, 8), new THREE.MeshBasicMaterial({ color: 0xff6a1a }));
    fire.position.y = 22; g.add(fire);
    const anim = (dt) => {
      for (const p of puffs) {
        p.ph = (p.ph + dt * 0.035) % 1;
        const h = p.ph;
        p.m.position.set(Math.sin(h * 9 + p.k) * 18 * h + h * h * 170, 24 + h * 640, Math.cos(h * 7 + p.k) * 14 * h);
        const s = 22 + h * 90; p.m.scale.set(s, s, s);
        p.m.material.opacity = 0.62 * (1 - h * 0.75);
      }
      fire.scale.y = 1 + Math.sin(performance.now() / 90) * 0.15;
    };
    anim(0);
    return { obj: g, anim };
  }
  function makeShip() {
    const g = new THREE.Group();
    const box = (w, h, d, col, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: col })); m.position.set(x, y, z); g.add(m); return m; };
    box(14, 6, 64, 0xd9480f, 0, 3, 0);
    const bow = new THREE.Mesh(new THREE.ConeGeometry(7, 14, 4), new THREE.MeshBasicMaterial({ color: 0xd9480f }));
    bow.rotation.x = -Math.PI / 2; bow.rotation.z = Math.PI / 4; bow.position.set(0, 3, -39); g.add(bow);
    box(12, 1, 60, 0xf1f3f5, 0, 6.5, 0);
    box(10, 7, 16, 0xffffff, 0, 10.5, 14);
    box(4, 6, 4, 0x1c3f8f, 0, 17, 16);
    box(0.8, 12, 0.8, 0x333333, 0, 13, -14);
    g.scale.setScalar(1.7);
    return { obj: g };
  }
  function makeLeader(acId) {
    let root = null;
    try { if (typeof window.buildPlane === 'function') { const b = window.buildPlane(acId, 'sunset'); root = b && b.root; } } catch (e) { root = null; }
    if (!root) {
      root = new THREE.Group();
      const box = (w, h, d, col, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: col })); m.position.set(x, y, z); root.add(m); };
      box(1.3, 1.3, 7.5, 0xe8452c, 0, 0, 0);
      box(11, 0.25, 1.6, 0xffd23f, 0, 0.7, -0.6);
      box(3.6, 0.2, 1.0, 0xffd23f, 0, 0.2, 3.3);
      box(0.2, 1.6, 1.1, 0xe8452c, 0, 0.9, 3.3);
    }
    const g = new THREE.Group(); g.add(root); g.scale.setScalar(2.4);
    return { obj: g };
  }
  const PROP = { smoke: makeSmoke, ship: makeShip };
  function addProp(c, p) {
    const x = c.vars._x; if (!x || !c.game.scene) return p;
    c.game.scene.add(p.obj); x.props.push(p);
    return p;
  }
  function removeProp(c, p) {
    const x = c.vars._x; if (!p) return;
    if (p.obj.parent) p.obj.parent.remove(p.obj);
    if (x) x.props = x.props.filter((q) => q !== p);
  }
  /* предметы живут, пока идёт эта миссия; сторож убирает их при выходе, рестарте и конце */
  function watchdog(c) {
    const loop = () => {
      const g = c.game, x = c.vars._x;
      if (!x) return;
      if (g.mission !== c || !g.flying) { x.props.slice().forEach((p) => removeProp(c, p)); return; }
      requestAnimationFrame(loop);
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(loop);
  }

  /* ---------- служебное событие: хуки шагов, ворота, правила ---------- */
  function initRun(c) {
    for (const s of c.def.steps) {
      if (s._r0 !== undefined) s.r = s._r0;
      if (s._text0 !== undefined) s.text = s._text0;
      if ('_hint0' in s) s.hint = s._hint0;
      if ('_key0' in s) s.keyHint = s._key0;
    }
    c.finish = function (ok, reason) {
      if (!this.done && ok) { try { (this.def.finishers || []).forEach((f) => f(this)); } catch (e) { /* итог миссии важнее */ } }
      return window.MissionRun.prototype.finish.call(this, ok, reason);
    };
    (c.def.props || []).forEach((p) => { const q = PROP[p.kind](); const at = c.resolve(p.at); q.obj.position.set(at.x, 0, at.z); if (p.rot !== undefined) q.obj.rotation.y = p.rot; addProp(c, q); });
    watchdog(c);
  }
  function runGate(c, s) {
    const ac = c.ac, p = s._p; if (!p) return;
    const d = Math.hypot(ac.p.x - p.x, ac.p.z - p.z);
    const why = s.gate.why(c);
    s.r = why ? 0 : s._r0;
    const v = c.vars;
    if (why && d < s._r0 * 3.5) c.game.warnText = why.toUpperCase();
    if (why && d < s._r0 && !v.gateMiss) { v.gateMiss = true; c.game.message((s.gate.miss || 'Не получилось.') + ' ' + why + '. Развернись и зайди ещё раз.', 'warn'); c.penal(3, 'Повторный заход на точку'); }
    if (d > s._r0 * 2.5) v.gateMiss = false;
  }
  const tick = {
    when: () => true,
    do(c) {
      const g = c.game;
      if (!g || !c.ac || !g.world) return;
      const v = c.vars;
      if (!v._x) { v._x = { t: c.t, step: -1, props: [] }; initRun(c); }
      const x = v._x;
      const dt = clamp(c.t - x.t, 0, 0.1); x.t = c.t;
      if (x.step !== c.step) {
        const prev = c.def.steps[x.step];
        if (prev && prev.onDone) prev.onDone(c, prev);
        x.step = c.step;
        const s0 = c.cur;
        if (s0 && s0.onEnter) s0.onEnter(c, s0);
      }
      const s = c.cur; if (!s) return;
      if (s.gate) runGate(c, s);
      if (s.live) s.live(c, dt, s);
      const rules = c.def.rules;
      if (rules) for (let i = 0; i < rules.length; i++) rules[i](c, dt);
      for (const p of x.props) if (p.anim) p.anim(dt, c);
    },
  };

  /* ---------- помощники для шагов ---------- */
  const hook = (step, name, fn) => { const prev = step[name]; step[name] = prev ? (c, a, b) => { prev(c, a, b); fn(c, a, b); } : fn; return step; };
  const atc = (step, text) => hook(step, 'onEnter', (c) => c.game.atc(text));
  const say = (step, text, kind) => hook(step, 'onEnter', (c) => c.game.message(text, kind || 'info'));
  const done = (step, text) => hook(step, 'onDone', (c) => c.game.message(text, 'info'));

  /* условия для «ворот»: пустая строка, если всё хорошо, иначе — что не так */
  const need = (o) => (c) => {
    const ac = c.ac, a = ac.altFt, v = ac.ias * KT;
    if (o.alt && a < o.alt[0]) return 'Слишком низко';
    if (o.alt && a > o.alt[1]) return 'Слишком высоко';
    if (o.spd && v > o.spd[1]) return 'Слишком быстро';
    if (o.spd && v < o.spd[0]) return 'Слишком медленно';
    if (o.roll && Math.abs(ac.roll / DEG) > o.roll) return 'Крылья не ровно';
    return '';
  };
  /* точка, которая засчитывается только при выполнении условий */
  function gated(step, cond, o = {}) {
    step._r0 = step.r; step.gate = { why: need(cond), miss: o.miss };
    if (!step.alt && cond.alt) step.alt = cond.alt;
    if (o.done) hook(step, 'onDone', (c) => c.game.flash(o.done));
    return step;
  }
  /* разбег: замеряем длину и показываем в итогах */
  function rollMetric(step) {
    hook(step, 'live', (c) => { const ac = c.ac, v = c.vars; if (ac.onGround && ac.gs > 2) { if (!v.roll0) v.roll0 = { x: ac.p.x, z: ac.p.z }; v.rollD = Math.hypot(ac.p.x - v.roll0.x, ac.p.z - v.roll0.z); } });
    hook(step, 'onDone', (c) => { if (c.vars.rollD) c.metric('Длина разбега', Math.round(c.vars.rollD / 10) * 10 + ' м', 'info'); });
    return step;
  }
  /* покачать крыльями: влево, вправо, влево, вправо */
  const wag = (text) => O.action(text, (c) => { const r = c.ac.roll / DEG, v = c.vars; v.wag = v.wag || 0; if (v.wag % 2 === 0 ? r < -15 : r > 15) v.wag++; return v.wag >= 4; }, { short: 'Покачать крыльями', keyHint: 'A, D' });

  /* полёт за ведущим: ведущий летит по кругу через точки и ждёт отставшего */
  function follow(pts, o) {
    const st = O.action(o.text, (c) => (c.vars.tog || 0) >= o.need, { short: 'Полёт за ведущим', keyHint: '' });
    st._text0 = st.text; st._hint0 = undefined; st._key0 = '';
    st.onEnter = (c) => {
      const P = pts.map((t) => c.resolve(t)), seg = [];
      let L = 0;
      for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], len = Math.hypot(b.x - a.x, b.z - a.z); seg.push({ a, b, len, s0: L }); L += len; }
      c.vars.fl = { seg, L, s: 0, y: o.altFt / FT - c.ac.elev, prop: addProp(c, makeLeader(c.ac.def.id)), sayT: 0 };
      c.vars.tog = 0;
    };
    st.live = (c, dt, s) => {
      const f = c.vars.fl; if (!f) return;
      const ac = c.ac, q = f.s % f.L;
      let sg = f.seg[0];
      for (const e of f.seg) if (q >= e.s0) sg = e;
      const k = (q - sg.s0) / (sg.len || 1);
      const x = sg.a.x + (sg.b.x - sg.a.x) * k, z = sg.a.z + (sg.b.z - sg.a.z) * k;
      const hd = Math.atan2(sg.b.x - sg.a.x, -(sg.b.z - sg.a.z));
      const dx = x - ac.p.x, dz = z - ac.p.z, d = Math.hypot(dx, dz), dy = (f.y - ac.p.y) * FT;
      f.s += (o.kt / KT) * (d > o.near * 2 ? 0.55 : d > o.near ? 0.8 : 1) * dt;
      f.prop.obj.position.set(x, f.y, z); f.prop.obj.rotation.y = -hd;
      c.game.setTarget({ x, z, y: f.y, label: 'Ведущий', ring: true, r: o.near });
      const rel = angDiff(wrap360(Math.atan2(dx, -dz) / DEG), ac.headingTrue);
      if (d < o.near && Math.abs(dy) < 500) c.vars.tog += dt;
      if (d < 45 && Math.abs(dy) < 60) { c.penal(dt * 4, 'Опасное сближение с ведущим'); c.game.warnText = 'СЛИШКОМ БЛИЗКО!'; }
      f.sayT -= dt;
      if (f.sayT <= 0) {
        f.sayT = 2;
        let t, key = '';
        if (dy > 350) { t = 'Ведущий выше — поднимись к нему.'; key = 'S, R'; }
        else if (dy < -350) { t = 'Ведущий ниже — спустись к нему.'; key = 'W, F'; }
        else if (d > o.near && Math.abs(rel) > 20) { t = rel > 0 ? 'Ведущий справа — поверни направо.' : 'Ведущий слева — поверни налево.'; key = rel > 0 ? 'D' : 'A'; }
        else if (d > o.near) { t = 'Ведущий впереди — добавь газ и догоняй.'; key = 'R'; }
        else if (d < 110) { t = 'Очень близко! Убавь газ и чуть отстань.'; key = 'F'; }
        else t = 'Отлично! Держись за ведущим.';
        s.text = t; s.keyHint = key;
      }
      s.hint = 'Вместе с ведущим: ' + Math.floor(c.vars.tog) + ' из ' + o.need + ' с';
    };
    st.onDone = (c) => { const f = c.vars.fl; if (f) removeProp(c, f.prop); c.vars.fl = null; };
    return st;
  }

  /* поиск корабля: место каждый раз новое, подсказка «теплее — холоднее», потом луч */
  function search(cands, o) {
    const st = O.action(o.text, (c) => { const sh = c.vars.ship; if (!sh) return false; return Math.hypot(sh.x - c.ac.p.x, sh.z - c.ac.p.z) < 650 && c.ac.altFt < o.maxAlt; }, { short: 'Поиск корабля' });
    st._text0 = st.text; st._hint0 = undefined;
    st.onEnter = (c) => {
      let P = cands.map((t) => c.resolve(t));
      const wet = P.filter((p) => c.world.isWater && c.world.isWater(p.x, p.z));
      if (wet.length) P = wet;
      const p = P[Math.floor(Math.random() * P.length)];
      const prop = addProp(c, makeShip());
      prop.obj.position.set(p.x, 0, p.z); prop.obj.rotation.y = Math.random() * 6.28;
      c.vars.ship = { x: p.x, z: p.z, last: null, tm: 0, sayT: 3, beam: false };
      const nx = c.def.steps[c.step + 1];
      if (nx && nx.kind === 'orbit' && c.world.unproject) { const ll = c.world.unproject(p.x, p.z); nx.target = { lat: ll.lat, lon: ll.lon }; }
    };
    st.live = (c, dt, s) => {
      const sh = c.vars.ship; if (!sh) return;
      const ac = c.ac, d = Math.hypot(sh.x - ac.p.x, sh.z - ac.p.z);
      sh.tm += dt; sh.sayT -= dt;
      const bars = d < 1200 ? 5 : d < 2200 ? 4 : d < 3500 ? 3 : d < 5000 ? 2 : 1;
      s.hint = 'Сигнал: ' + '▮'.repeat(bars) + '▯'.repeat(5 - bars) + (ac.altFt > o.maxAlt ? ' · спустись ниже ' + o.maxAlt + ' футов' : '');
      if (sh.tm > o.beamAfter && !sh.beam) {
        sh.beam = true;
        c.game.setTarget({ x: sh.x, z: sh.z, y: 150, label: 'Корабль', ring: false, r: 600 });
        c.game.atc('Береговая охрана: мы поймали сигнал! Лети на розовый луч.');
        s.text = 'Лети на розовый луч — там корабль.';
      }
      if (!sh.beam && sh.sayT <= 0) {
        sh.sayT = 4;
        if (sh.last !== null) { if (d < sh.last - 40) s.text = 'Теплее! Сигнал сильнее — корабль ближе.'; else if (d > sh.last + 40) s.text = 'Холоднее! Сигнал слабее — поворачивай.'; }
        sh.last = d;
      }
      if (d < 1500 && ac.altFt > o.maxAlt) s.text = 'Корабль где-то рядом! Спустись ниже, чтобы его увидеть.';
    };
    return st;
  }

  /* ---------- правила миссии ---------- */
  function showTimer(c, left) {
    const s = c.cur; if (!s) return;
    if (!('_hint0' in s)) s._hint0 = s.hint;
    s.hint = '⏱ Осталось ' + mmss(Math.max(0, left)) + (s._hint0 ? ' · ' + s._hint0 : '');
  }
  /* время на всю миссию; отсчёт начинается, когда самолёт тронулся */
  function timer(secs, failMsg, label) {
    const f = (c, dt) => {
      const v = c.vars, ac = c.ac;
      if (v.tm === undefined) { if (ac.onGround && ac.gs < 3) { showTimer(c, secs); return; } v.tm = 0; }
      v.tm += dt;
      const left = secs - v.tm;
      showTimer(c, left);
      if (left < 60 && !v.tm60) { v.tm60 = true; c.game.message('Осталась одна минута!', 'warn'); }
      if (left <= 0) c.finish(false, failMsg);
    };
    f.fin = (c) => { if (c.vars.tm !== undefined) c.metric(label || 'Время в пути', mmss(c.vars.tm) + ' из ' + mmss(secs), c.vars.tm < secs * 0.8 ? 'good' : 'ok'); };
    return f;
  }
  /* плавность: без крутых наклонов и рывков */
  function comfort(bank, gMax, msg) {
    const f = (c, dt) => {
      const ac = c.ac, v = c.vars;
      if (ac.onGround) return;
      const bad = Math.abs(ac.roll / DEG) > bank || ac.gload > gMax || ac.gload < 2 - gMax;
      if (bad) { v.cfT = (v.cfT || 0) + dt; if (v.cfT > 1.2) { v.cfBad = (v.cfBad || 0) + dt; c.penal(dt * 2, msg); c.game.warnText = 'ПЛАВНЕЕ!'; } } else v.cfT = 0;
    };
    f.fin = (c) => { const bad = c.vars.cfBad || 0; c.metric('Плавность полёта', bad < 2 ? 'отлично' : bad < 8 ? 'нормально' : 'трясло', bad < 2 ? 'good' : bad < 8 ? 'ok' : 'bad'); };
    return f;
  }
  /* не разгоняться быстрее заданной скорости */
  const maxSpeed = (kt) => (c, dt) => { if (!c.ac.onGround && c.ac.ias * KT > kt + 5) { c.penal(dt * 0.8, 'Скорость больше ' + kt + ' узлов'); c.game.warnText = 'НЕ БЫСТРЕЕ ' + kt + ' УЗЛОВ'; } };
  /* отказ двигателя после взлёта */
  const engineFail = (which, aglFt, text) => ({
    once: true,
    when: (c) => !c.ac.onGround && c.ac.agl * FT > aglFt && c.step > 0,
    do: (c) => {
      /* В физике у реактивных всегда два двигателя. Если у настоящего самолёта их три или четыре (real.engines),
         отказ одного — это потеря трети или четверти тяги, а не половины: уменьшаем тягу только у этого экземпляра самолёта. */
      const E = c.ac.engines, real = (c.ac.def.real && c.ac.def.real.engines) || E.length;
      const weaken = (e, k) => { let t = 0; Object.defineProperty(e, 'thrust', { get: () => t, set: (v) => { t = v * k; }, configurable: true, enumerable: true }); };
      if (E.length === 2 && real >= 3) {
        if (which === 'mid' && real === 3) { weaken(E[0], 2 / 3); weaken(E[1], 2 / 3); } // средний двигатель: тяги меньше, в сторону не тянет
        else weaken(E[1], (real - 2) / real);                                             // крайний: тяги меньше и тянет вправо
        c.vars.failedEng = 1; c.vars.engLost = 1 / real;
      } else {
        const i = which === 'last' ? E.length - 1 : 0;
        E[i].failed = true; c.vars.failedEng = i; c.vars.engLost = 1 / E.length;
      }
      c.game.message(text, 'warn'); c.audio.warnChime();
    },
  });

  /* подсказки на посадочной прямой: расстояние в километрах, высота в метрах */
  function callouts(step, who, marksKm, extra) {
    return hook(step, 'live', (c) => {
      const v = c.vars, ac = c.ac, e = step._e;
      if (!e || ac.onGround || v.along === undefined || v.along >= 0) return;
      v.co = v.co || {};
      for (const km of marksKm) {
        if (-v.along > km * 1000 || v.co[km]) continue;
        v.co[km] = true;
        if (-v.along < km * 1000 - 700) continue;
        const h = ac.p.y, err = h - (-v.along) * Math.tan(3 * DEG), cr = v.cross || 0;
        let t = who + ': до полосы ' + km + ' км, высота ' + Math.round(h / 10) * 10 + ' м. ';
        t += err > 40 ? 'Идём высоко — снижайся чуть быстрее.' : err < -30 ? 'Идём низко — добавь газ!' : 'Идём точно!';
        if (Math.abs(cr) > 120) t += cr > 0 ? ' Полоса левее.' : ' Полоса правее.';
        if (extra && extra[km]) t += ' ' + extra[km];
        c.game.atc(t);
        break;
      }
    });
  }

  /* ---------- регистрация ---------- */
  function shortOf(st) {
    if (st.short) return;
    if (st.kind === 'reach') st.short = st.label;
    else if (st.kind === 'orbit') st.short = 'Круг: ' + st.label;
    else if (st.kind === 'land') st.short = 'Посадка: полоса ' + st.rwy;
    else if (st.kind === 'takeoff') st.short = 'Взлёт';
    else if (st.kind === 'climb') st.short = (st.down ? 'Снижение до ' : 'Набор ') + st.alt + ' фт';
    else { const t = String(st.text || '').split(/[.!:]/)[0]; st.short = t.length > 48 ? t.slice(0, 46) + '…' : t; }
  }
  const mine = [];
  function add(m) {
    if (MISSIONS.some((x) => x.id === m.id)) return;
    if (!AIRCRAFT[m.aircraft]) m.aircraft = 'c172';
    m.events = [tick].concat(m.events || []);
    m.finishers = (m.rules || []).filter((r) => r.fin).map((r) => r.fin);
    m.steps.forEach(shortOf);
    MISSIONS.push(m); mine.push(m);
  }

  /* шаг перелёта: пока это «черновик», настоящий шаг подставляется в finalize() */
  const cruise = (to, o) => ({ kind: 'climb', text: o.text, alt: o.minAlt, spd: o.spd, short: 'Перелёт: ' + CITIES[to].name, _cruise: { to, o } });
  let finalized = false;
  function finalize() {
    if (finalized) return; finalized = true;
    const real = typeof O.cruise === 'function' && !O.cruise._stub;
    for (const m of mine) {
      const i = m.steps.findIndex((s) => s._cruise);
      if (i < 0) continue;
      const cr = m.steps[i]._cruise;
      if (real) {
        let st = null;
        try {
          const opt = { arrive: cr.o.arrive, text: cr.o.text, minAlt: cr.o.minAlt };
          if (cr.o.hours !== undefined) opt.hours = cr.o.hours;
          if (cr.o.weather) opt.weather = cr.o.weather;
          st = O.cruise(cr.to, opt);
        } catch (e) { st = null; }
        if (st) { if (!st.short) st.short = 'Перелёт: ' + CITIES[cr.to].name; m.steps[i] = st; continue; }
      }
      /* перелёта нет: миссия заканчивается набором высоты, чтобы не требовать полосу другого города */
      m.steps.length = i + 1; m.stubbed = true;
      m.final = 'Высота набрана, курс взят. Перелёт в город ' + CITIES[cr.to].name + ' скоро появится в игре.';
    }
  }

  /* ---------- главы ---------- */
  const base = CHAPTERS.length;
  const CH = { sp: base, hi: base + 1, intl: base + 2, gi: base + 3 };
  const AN2 = pick('an2', 'shmel', 'c172'), YAK40 = pick('yak40', 'a320'), TU134 = pick('tu134', 'a320'), TU154 = pick('tu154', 'a320');
  const SSJ = pick('ssj100', 'a320'), B737 = pick('b737', 'a320'), A330 = pick('a330', 'b747', 'a320'), TU204 = pick('tu204', 'a330', 'a320');
  const B747 = pick('b747', 'a380', 'a330', 'a320'), A380 = pick('a380', 'b747', 'a330', 'a320');
  CHAPTERS.push(
    { id: CH.sp, title: 'Особые задания', sub: 'Почта, спасатели, съёмка, полёт строем', aircraft: 'c172', rank: 'Пилот особых поручений', requires: 2 },
    { id: CH.hi, title: 'История авиации', sub: 'Ан-2, Як-40, Ту-134, Ту-154', aircraft: AN2, rank: 'Знаток авиации', requires: 5 },
    { id: CH.intl, title: 'Международные линии', sub: 'Рейсы из страны в страну', aircraft: 'a320', rank: 'Пилот международных линий', requires: 5 },
    { id: CH.gi, title: 'Гиганты', sub: 'Boeing 747 и Airbus A380', aircraft: B747, rank: 'Капитан большого лайнера', requires: CH.intl },
  );

  const C = spec('c172');
  const kProp = [K.thr, K.pitch, K.roll, K.flaps, K.brake];
  const kJet = [K.park, K.thr, K.pitch, K.gear, K.flaps, K.brake];
  /* «144 узла», «около 141 узла» — чтобы числа читались по-русски */
  const knots = (n) => n + ' ' + (n % 10 === 1 && n % 100 !== 11 ? 'узел' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'узла' : 'узлов');
  const knotsGen = (n) => n + ' ' + (n % 10 === 1 && n % 100 !== 11 ? 'узла' : 'узлов');
  const takeoffText = (s) => `Сними тормоз (B) и дай полный газ (R). На скорости ${knots(s.vr)} плавно потяни на себя (S).`;
  const landText = (s, rwy) => `Снижайся к полосе ${rwy}. Скорость около ${knotsGen(s.app)}. Над полосой — газ на минимум (F) и плавно на себя.`;
  const gearUp = () => O.action('Мы в воздухе! Убери шасси — клавиша G.', (c) => !c.ac.ctrl.gearDown, { keyHint: 'G', short: 'Убрать шасси' });
  const config = (s, text) => O.action(text, (c) => (s.gearFixed || c.ac.ctrl.gearDown) && c.ac.ctrl.flapsLever >= s.maxFlap - 1, { keyHint: s.gearFixed ? 'X' : 'G, X', short: s.gearFixed ? 'Закрылки' : 'Шасси и закрылки' });

  /* =====================================================================
     ОСОБЫЕ ЗАДАНИЯ
     ===================================================================== */
  const mailAlt = [1500, 2100];
  const mail = (label, lm, text) => gated(O.reach(label, LM(lm), { r: 400, text }), { alt: mailAlt, spd: [0, 110] }, { done: '📦 Мешок с почтой сброшен точно!', miss: 'Мешок улетел мимо!' });
  add({
    id: 'sp1', chapter: CH.sp, title: 'Воздушная почта', city: 'moscow', aircraft: 'c172', hours: 9.5, weather: fair([250, 5]),
    start: air('moscow', 'msu', 0, -2500, 1900, 70, 95),
    brief: 'Сегодня ты почтальон! В самолёте четыре мешка с письмами и посылками. Их ждут в Лужниках, в Парке Горького, в Зарядье и на ВДНХ. Мешок сбрасывают на парашюте, поэтому над точкой нужно лететь невысоко и не слишком быстро. На всё — 9 минут.',
    goals: ['Лужники: первый мешок', 'Парк Горького: второй мешок', 'Зарядье: третий мешок', 'ВДНХ: последний мешок', 'Над точкой: высота 1500–2100 футов, скорость до 110 узлов', 'Успеть за 9 минут'],
    keys: [K.roll, K.pitch, K.thr, K.map],
    tip: 'Перед точкой чуть убавь газ (F). Рядом с ВДНХ стоит Останкинская башня — она очень высокая, держись от неё подальше.',
    atc: 'Почта-Центр: борт 172, четыре мешка на борту. Первая точка — стадион «Лужники». Удачи!',
    steps: [
      mail('Лужники', 'luzhniki', 'Лети к стадиону «Лужники» и сбрось первый мешок. Высота 1500–2100 футов.'),
      mail('Парк Горького', 'gorky', 'Теперь вдоль реки — к Парку Горького.'),
      mail('Зарядье', 'zaryadye', 'Третий мешок ждут в парке «Зарядье», рядом с Кремлём.'),
      say(mail('ВДНХ', 'vdnh', 'Последний мешок — на ВДНХ. Лети на север. Останкинская башня останется слева.'), 'Почта-Центр: три мешка доставлены! Остался один — на ВДНХ.'),
    ],
    rules: [timer(540, 'Время вышло: почта опоздала')],
    final: 'Все четыре мешка доставлены вовремя. Настоящие почтовые лётчики летали так сто лет назад — и письма приходили быстрее, чем поездом.',
  });

  add({
    id: 'sp2', chapter: CH.sp, title: 'Экскурсия над Парижем', city: 'paris', aircraft: 'c172', hours: 16.5, weather: fair([270, 4]),
    start: air('paris', 'montparnasse', -2500, 800, 2200, 320, 95),
    brief: 'На борту пассажиры: бабушка Мари и двое внуков. Они первый раз летят на маленьком самолёте и немного волнуются. Покажи им Париж, но лети плавно: без крутых наклонов и резких движений. Тогда им будет не страшно, а интересно.',
    goals: ['Дом инвалидов', 'Круг вокруг Эйфелевой башни', 'Триумфальная арка', 'Базилика Сакре-Кёр', 'Лувр', 'Собор Парижской Богоматери', 'Наклон не больше 30°, без рывков'],
    keys: [K.roll, K.pitch, K.thr, K.view],
    tip: 'Наклоняй самолёт понемногу и заранее. Крутой поворот пассажиры чувствуют как сильные качели.',
    atc: 'Париж-Информация: борт 172, экскурсионный полёт разрешаю. Высота не ниже 1500 футов. Приятной прогулки!',
    steps: [
      say(O.reach('Дом инвалидов', LM('invalides'), { r: 550, alt: [1800, 2800], text: 'Лети к золотому куполу — это Дом инвалидов.' }), 'Бабушка Мари: «Только, пожалуйста, не очень быстро!»'),
      say(O.orbit('Эйфелева башня', LM('eiffel'), { rMin: 350, rMax: 1100, alt: [1800, 2600], deg: 330, text: 'Облети Эйфелеву башню по кругу. Наклон держи небольшой и ровный.' }), 'Внуки: «Смотрите, башня! Она выше всех домов!»'),
      O.reach('Триумфальная арка', LM('arc'), { r: 550, alt: [1800, 2800], text: 'От арки лучами расходятся двенадцать улиц. Лети к ней.' }),
      say(O.reach('Сакре-Кёр', LM('sacre'), { r: 550, alt: [1800, 2800], text: 'Белая базилика на холме Монмартр — следующая остановка.' }), 'Бабушка Мари: «А на том холме я гуляла, когда была маленькая».'),
      O.reach('Лувр', LM('louvre'), { r: 550, alt: [1800, 2800], text: 'Лувр — один из самых больших музеев мира. Там живёт «Мона Лиза».' }),
      O.reach('Нотр-Дам', LM('notredame'), { r: 550, alt: [1800, 2800], text: 'И последнее — собор на острове посреди Сены.' }),
    ],
    limits: [{ type: 'minAlt', ft: 1500, grace: 6, fail: 40, msg: 'Ниже 1500 футов над Парижем летать нельзя' }],
    rules: [comfort(30, 1.6, 'Резкие манёвры — пассажирам страшно')],
    final: 'Пассажиры хлопают в ладоши! Бабушка Мари говорит, что это был самый спокойный полёт в её жизни.',
  });

  const photoCond = { alt: [1700, 2300], spd: [70, 110], roll: 12 };
  const photo = (label, lm, text) => gated(O.reach(label, LM(lm), { r: 330, text }), photoCond, { done: '📸 Щёлк! Снимок получился.', miss: 'Снимок смазан!' });
  add({
    id: 'sp3', chapter: CH.sp, title: 'Аэрофотосъёмка', city: 'spb', aircraft: 'c172', hours: 13, weather: fair([260, 5], { cover: 0.12 }),
    start: air('spb', 'smolny', 300, 3000, 2000, 262, 90),
    brief: 'Художники рисуют новую карту Петербурга, и им нужны фотографии сверху. Под самолётом висит фотоаппарат. Он снимает сам, когда самолёт точно над зданием. Чтобы снимок не смазался, лети ровно: крылья без наклона, высота 1700–2300 футов, скорость 70–110 узлов.',
    goals: ['Смольный собор', 'Спас на Крови', 'Дворцовая площадь', 'Исаакиевский собор', 'Петропавловская крепость', 'Крейсер «Аврора»', 'Над каждой точкой — крылья ровно'],
    keys: [K.roll, K.pitch, K.thr, K.trim],
    tip: 'Первые четыре здания стоят почти на одной линии. Выйди на неё заранее и лети прямо, как по линейке.',
    atc: 'Пулково-Информация: борт 172, съёмочный полёт над центром разрешаю, высота 2000 футов.',
    steps: [
      photo('Смольный собор', 'smolny', 'Лети прямо на бело-голубой Смольный собор. Над ним — крылья ровно!'),
      photo('Спас на Крови', 'blood', 'Дальше по прямой — разноцветные купола Спаса на Крови.'),
      photo('Дворцовая площадь', 'palace', 'Впереди Дворцовая площадь с колонной посередине.'),
      photo('Исаакиевский собор', 'isaac', 'И сразу за ней — золотой купол Исаакиевского собора.'),
      say(photo('Петропавловская крепость', 'peterpaul', 'Развернись направо, через Неву. Сними Петропавловскую крепость с золотым шпилем.'), 'Четыре снимка готовы! Теперь разворот — и ещё два на другом берегу Невы.'),
      photo('Крейсер «Аврора»', 'aurora', 'Последний кадр — крейсер «Аврора» у набережной.'),
    ],
    limits: [{ type: 'minAlt', ft: 1200, grace: 6, fail: 40, msg: 'Слишком низко над городом' }],
    final: 'Шесть чётких снимков! По ним нарисуют карту, на которой будет виден каждый мост и каждый купол.',
  });

  const SMOKE1 = RW('UUWW', '24', 5000, 3500);
  add({
    id: 'sp4', chapter: CH.sp, title: 'Пожарный дозор', city: 'moscow', aircraft: 'c172', hours: 15, weather: fair([240, 6], { vis: 22000 }),
    start: { type: 'runway', icao: 'UUWW', rwy: '24' },
    props: [{ kind: 'smoke', at: SMOKE1 }],
    brief: 'Лето, жара. За аэродромом Внуково заметили дым: на поле загорелась сухая трава. Пожарные машины уже едут, но им нужно знать, где именно огонь и куда его несёт ветер. Взлети, найди дым, облети пожар по кругу и возвращайся.',
    goals: ['Взлёт с полосы 24', 'Найти столб дыма', 'Круг вокруг пожара на высоте 1800–2600 футов', 'Вернуться и сесть на полосу 24'],
    keys: kProp,
    tip: 'В дым залетать нельзя: в нём ничего не видно и мотору нечем дышать. Облетай его сбоку и не ниже 1800 футов.',
    atc: 'Внуково-Вышка: борт 172, пожарный дозор, полоса 24, взлёт разрешаю. Дым справа от полосы, пять километров.',
    steps: [
      O.takeoff({ agl: 150, vr: C.vr, text: takeoffText(C) }),
      O.reach('Столб дыма', SMOKE1, { r: 1400, alt: [1800, 2600], text: 'Набери 2000 футов и лети к столбу дыма. Он справа от полосы.' }),
      atc(O.orbit('Пожар', SMOKE1, { rMin: 350, rMax: 1200, alt: [1800, 2600], deg: 330, text: 'Облети пожар по кругу. Пожарным важно видеть его со всех сторон.' }), 'Пожарные: видим тебя! Облети огонь по кругу и скажи, куда идёт дым.'),
      atc(O.reach('Посадочная прямая', RW('UUWW', '24', -3500, 0), { r: 650, alt: [1200, 2400], text: 'Задание выполнено. Возвращайся: лети к началу посадочной прямой полосы 24.' }), 'Пожарные: спасибо, дозор! Огонь окружили, скоро потушим.'),
      O.land('UUWW', '24', { glide: true, text: 'Садись на полосу 24. Закрылки — клавиша X, скорость около 65 узлов.' }),
    ],
    limits: [{ type: 'minAltAfter', ft: 1500, after: 2, until: 3, msg: 'Слишком низко над пожаром — там дым' }],
    final: 'Пожар потушили за час: пожарные точно знали, куда ехать. Лётчики-наблюдатели каждое лето так берегут леса и поля.',
  });

  add({
    id: 'sp5', chapter: CH.sp, title: 'Санитарный рейс', city: 'nyc', aircraft: 'c172', hours: 6.6, weather: fair([200, 6]),
    start: { type: 'runway', icao: 'KLGA', rwy: '13' },
    brief: 'Раннее утро. В больнице у аэропорта Кеннеди ждут врача и коробку с лекарством. На машине через весь город ехать больше часа, а на самолёте — несколько минут. Лети быстро, но аккуратно: лекарство в стеклянных пузырьках. На всё — 10 минут.',
    goals: ['Взлёт с полосы 13 в Ла-Гуардии', 'Долететь до аэропорта Кеннеди', 'Мягкая посадка на полосу 22R', 'Без резких манёвров', 'Успеть за 10 минут'],
    keys: kProp,
    tip: 'Быстро — не значит резко. После взлёта не набирай много высоты: 1500 футов хватит, и снижаться будет быстрее.',
    atc: 'Ла-Гуардия-Вышка: санитарный борт 172, вам зелёная улица! Полоса 13, взлёт разрешаю без задержки.',
    steps: [
      O.takeoff({ agl: 150, vr: C.vr, text: takeoffText(C) }),
      O.reach('Поворот на Кеннеди', RW('KJFK', '22R', -4500, 0), { r: 900, alt: [1200, 2600], text: 'Лети на юго-восток к аэропорту Кеннеди. Высота около 1500 футов, газ полный.' }),
      atc(O.land('KJFK', '22R', { glide: true, text: 'Садись на полосу 22R. Касание должно быть мягким — в коробке стекло.' }), 'Кеннеди-Вышка: санитарный борт, все ждут вас. Полоса 22 правая свободна, посадку разрешаю. Машина скорой помощи у полосы.'),
    ],
    rules: [timer(600, 'Время вышло: врач опоздал'), comfort(35, 1.8, 'Резкие манёвры — лекарство может разбиться')],
    final: 'Врач и лекарство на месте. Санитарная авиация работает во всём мире: самолёт успевает туда, куда машине долго ехать.',
  });

  add({
    id: 'sp6', chapter: CH.sp, title: 'Корабль в заливе', city: 'nyc', aircraft: 'c172', hours: 11, weather: fair([180, 7], { vis: 16000, cover: 0.4 }),
    start: air('nyc', 'battery', 300, 0, 1300, 200, 95),
    brief: 'В Нью-Йоркском заливе у рыбацкого корабля сломался мотор. Корабль оранжевый, но залив большой, и где он — никто не знает. У корабля работает радио: чем ближе самолёт, тем сильнее сигнал. Найди корабль, облети его и покачай крыльями — так лётчики говорят «я вас вижу».',
    goals: ['Найти корабль по радиосигналу', 'Спуститься ниже 1500 футов', 'Облететь корабль по кругу', 'Покачать крыльями'],
    keys: [K.roll, K.pitch, K.thr, K.map],
    tip: 'Играем в «теплее — холоднее». Полосок сигнала стало больше — летишь правильно. Стало меньше — разворачивайся.',
    atc: 'Береговая охрана: борт 172, корабль где-то между островом Говернорс и мостом Верразано. Ищите оранжевый корпус.',
    steps: [
      search([off('nyc', 'governors', -2500, -1200), off('nyc', 'verrazzano', 4200, 0), off('nyc', 'verrazzano', 2300, -500)], { text: 'Лети над заливом на юг и следи за сигналом. Полосок больше — корабль ближе.', maxAlt: 1500, beamAfter: 110 }),
      say(O.orbit('Корабль', LM('governors'), { rMin: 200, rMax: 900, alt: [500, 1300], deg: 300, text: 'Корабль найден! Облети его по кругу, чтобы моряки тебя увидели.' }), 'Вот он — оранжевый корабль! Моряки машут руками.'),
      wag('Покачай крыльями: наклони самолёт влево, вправо и ещё раз. Это значит «я вас вижу, помощь идёт».'),
    ],
    limits: [{ type: 'maxAlt', ft: 2500, grace: 10, fail: 60, msg: 'Слишком высоко — корабль отсюда не разглядеть' }],
    final: 'Береговая охрана уже идёт к кораблю по твоим координатам. Покачать крыльями — старый лётный знак: «вижу вас, всё будет хорошо».',
  });

  add({
    id: 'sp7', chapter: CH.sp, title: 'Парад над Темзой', city: 'london', aircraft: 'c172', hours: 12, weather: fair([270, 5]),
    start: air('london', 'buckingham', 100, -1500, 2000, 95, 90),
    brief: 'В Лондоне праздник, и над рекой Темзой пролетит воздушный парад. Ты летишь вторым, за ведущим — красно-жёлтым самолётом. Куда он, туда и ты. Держись позади него, но не слишком близко: в строю главное — не потерять ведущего и не столкнуться.',
    goals: ['Догнать ведущего', 'Пролететь вместе с ним 2 минуты', 'Не подходить ближе 50 метров', 'После парада — к Гринвичу'],
    keys: [K.roll, K.pitch, K.thr],
    tip: 'Ведущий в жёлтом кольце. Если отстал — он полетит медленнее и подождёт. Догоняй газом (R).',
    atc: 'Парад-Ведущий: я над Букингемским дворцом, высота 2000 футов. Пристраивайся сзади и держись за мной!',
    steps: [
      follow([LM('buckingham'), LM('eye'), LM('towerbridge'), LM('canary'), LM('o2'), LM('greenwich')], { text: 'Догони ведущего: он впереди, в жёлтом кольце.', altFt: 2000, kt: 85, near: 420, need: 120 }),
      atc(O.reach('Гринвич', LM('greenwich'), { r: 700, alt: [1300, 2900], text: 'Парад окончен! Лети к Гринвичу — через него проходит нулевой меридиан, от него считают время на всей Земле.' }), 'Парад-Ведущий: отличный строй! Расходимся. До встречи на земле.'),
    ],
    limits: [{ type: 'minAlt', ft: 1300, grace: 6, fail: 40, msg: 'Ниже 1300 футов над Лондоном опасно — небоскрёбы' }],
    final: 'Зрители на набережной видели два самолёта как один. Летать строем — особое умение: его показывают пилотажные группы на праздниках.',
  });

  add({
    id: 'sp8', chapter: CH.sp, title: 'Сквозь грозу', city: 'tokyo', aircraft: 'c172', hours: 17.2, weather: { vis: 14000, cover: 0.6, base: 2800, wind: [200, 10] },
    start: air('tokyo', 'ginza', 0, -1500, 2500, 140, 100),
    brief: 'Ты везёшь из Токио в аэропорт Ханэда доктора-ветеринара: в зоопарке другого города заболел слонёнок, и доктор должен успеть на вечерний самолёт. Но с залива идёт гроза. Скоро потемнеет, польёт дождь и начнёт трясти. Главное — не бояться, держать крылья ровно и лететь по подсказкам.',
    goals: ['Долететь до острова Одайба', 'В грозу выйти на посадочную прямую', 'Посадка на полосу 22 в Ханэде'],
    keys: kProp,
    tip: 'В болтанку не борись с каждым толчком. Держи крылья примерно ровно — самолёт сам вернётся на место.',
    atc: 'Токио-Информация: борт 172, с залива подходит гроза. Советую поторопиться в Ханэду, полоса 22.',
    steps: [
      O.reach('Одайба', LM('odaiba'), { r: 700, alt: [1800, 2900], text: 'Лети к острову Одайба — он в заливе, за Радужным мостом.' }),
      hook(O.reach('Посадочная прямая', RW('RJTT', '22', -5000, 0), { r: 850, alt: [900, 1800], text: 'Гроза! Спустись под тучи и лети к началу посадочной прямой. Крылья держи ровно.' }), 'onEnter', (c) => {
        applyWx(c, { vis: 3200, cover: 0.97, base: 1900, turb: 0.7, gust: 9 }, 18.7);
        c.game.message('Гроза накрыла залив! Темнеет, начинается болтанка.', 'warn'); c.audio.thump(0.5);
      }),
      atc(O.land('RJTT', '22', { glide: true, text: 'Полоса впереди, её огни видно сквозь дождь. Закрылки (X), скорость около 65 узлов.' }), 'Ханэда-Вышка: борт 172, вижу вас. Полоса 22, ветер встречный, посадку разрешаю.'),
    ],
    final: 'Сели в грозу! Доктор успел на самолёт, а слонёнок через неделю выздоровел. Пилоты не любят грозу и обычно облетают её стороной — но садиться в плохую погоду должен уметь каждый.',
  });

  add({
    id: 'sp9', chapter: CH.sp, title: 'Ночная почта', city: 'paris', aircraft: 'c172', hours: 22.3, weather: { vis: 30000, cover: 0.1, base: 4000, wind: [200, 5] },
    start: { type: 'runway', icao: 'LFPB', rwy: '21' },
    brief: 'Сто лет назад письма по ночам возили лётчики. Одним из них был француз Антуан де Сент-Экзюпери — тот самый, что потом написал «Маленького принца». Сегодня ты летишь, как он: ночью из аэропорта Ле-Бурже через весь Париж в аэропорт Орли. Мешки с письмами должны успеть к утреннему рейсу. На всё — 13 минут.',
    goals: ['Ночной взлёт из Ле-Бурже', 'Базилика Сакре-Кёр', 'Собор Парижской Богоматери', 'Найти огни Орли', 'Ночная посадка на полосу 20', 'Успеть за 13 минут'],
    keys: [...kProp, K.light],
    tip: 'Ночью землю видно плохо, зато огни полосы видно издалека. Включи фару (L) и чаще смотри на высоту.',
    atc: 'Ле-Бурже-Вышка: почтовый борт 172, полоса 21, взлёт разрешаю. Ночь ясная, Париж весь в огнях.',
    steps: [
      O.takeoff({ agl: 150, vr: C.vr, text: takeoffText(C) }),
      O.reach('Сакре-Кёр', LM('sacre'), { r: 650, alt: [1800, 3000], text: 'Набери 2200 футов и лети на юг — к белой базилике на холме.' }),
      O.reach('Нотр-Дам', LM('notredame'), { r: 650, alt: [1800, 3000], text: 'Дальше над ночным городом — к собору на острове.' }),
      O.reach('Огни Орли', RW('LFPO', '20', -4500, 0), { r: 850, alt: [1300, 2600], text: 'Впереди на юге светятся огни аэропорта Орли. Лети к началу посадочной прямой.' }),
      atc(O.land('LFPO', '20', { glide: true, text: 'Садись по огням полосы 20. Два белых и два красных огня слева — значит, высота правильная.' }), 'Орли-Вышка: почтовый борт, полоса 20, посадку разрешаю. Вас ждёт почтовая машина.'),
    ],
    rules: [timer(780, 'Время вышло: почта опоздала к утреннему рейсу')],
    final: 'Письма успели! Сент-Экзюпери написал про такие полёты книгу «Ночной полёт». А ты теперь знаешь, как это — лететь над спящим городом.',
  });

  const BOAT = off('nyc', 'liberty', -1800, 900);
  add({
    id: 'spx', chapter: CH.sp, title: 'Экзамен: день спасателя', city: 'nyc', aircraft: 'c172', hours: 14, weather: fair([280, 8], { vis: 20000, cover: 0.35 }), exam: true,
    start: air('nyc', 'brooklyn', 1500, 1000, 1200, 215, 95),
    props: [{ kind: 'smoke', at: LM('governors') }, { kind: 'ship', at: BOAT, rot: 0.6 }],
    brief: 'Экзамен службы спасения — три задания подряд. На острове Говернорс горит старый склад: нужно облететь пожар. В заливе ждёт помощи лодка: ей надо сбросить спасательный плот, пролетев низко и медленно. А потом — отвезти донесение в аэропорт Ньюарк. На всё — 12 минут.',
    goals: ['Найти дым над островом Говернорс', 'Круг вокруг пожара: 900–1500 футов', 'Сбросить плот лодке: 300–800 футов, не быстрее 95 узлов', 'Посадка в Ньюарке на полосу 29', 'Успеть за 12 минут'],
    keys: kProp,
    tip: 'К лодке снижайся заранее и убавь газ. После сброса сразу добавь газ и набирай высоту — впереди берег.',
    atc: 'Спасатель-Центр: борт 172, экзамен начат. Дым над островом Говернорс — прямо по курсу.',
    steps: [
      O.reach('Дым над островом', LM('governors'), { r: 1200, alt: [900, 1600], text: 'Лети к столбу дыма над островом Говернорс.' }),
      O.orbit('Пожар', LM('governors'), { rMin: 300, rMax: 1100, alt: [900, 1500], deg: 330, text: 'Облети пожар по кругу. В дым не залетай.' }),
      atc(gated(O.reach('Лодка', BOAT, { r: 350, text: 'Лодка в заливе за Статуей Свободы. Спустись до 300–800 футов, убавь газ и пролети прямо над ней.' }), { alt: [300, 800], spd: [0, 95] }, { done: '🛟 Плот сброшен точно к лодке!', miss: 'Плот упал далеко от лодки!' }), 'Спасатель-Центр: пожар принят. Теперь лодка — она за Статуей Свободы, оранжевая.'),
      atc(O.reach('Прямая на Ньюарк', RW('KEWR', '29', -4500, 0), { r: 850, alt: [900, 2000], text: 'Добавь газ и набери 1500 футов. Лети на запад, к началу посадочной прямой Ньюарка.' }), 'Спасатель-Центр: рыбаки на плоту, катер уже идёт. Последнее задание — донесение в Ньюарк.'),
      O.land('KEWR', '29', { glide: true, text: 'Садись на полосу 29 в Ньюарке.' }),
    ],
    limits: [{ type: 'minAltAfter', ft: 800, after: 1, until: 2, msg: 'Слишком низко над пожаром — там дым' }],
    rules: [timer(720, 'Время экзамена вышло')],
    final: 'Экзамен сдан! Пожар, лодка, донесение — всё за один вылет. Теперь ты «Пилот особых поручений».',
  });

  /* =====================================================================
     ИСТОРИЯ АВИАЦИИ
     ===================================================================== */
  const A2 = spec(AN2);
  add({
    id: 'hi1', chapter: CH.hi, title: 'Ан-2: взлёт с пятачка', city: 'moscow', aircraft: AN2, hours: 9, weather: fair([240, 5]),
    start: { type: 'runway', icao: 'UUWW', rwy: '24' },
    brief: 'Знакомься: Ан-2. Его придумал конструктор Олег Антонов, и первый раз он взлетел в 1947 году. У него два крыла, одно над другим, — такой самолёт называют бипланом. В народе его зовут «кукурузник» и «Аннушка». Ан-2 возит двенадцать пассажиров и умеет взлетать с короткой поляны: огромной полосы ему не нужно. Проверим!',
    goals: ['Взлететь как можно раньше', 'Круг над аэродромом на высоте 1200–2000 футов', 'Посадка на полосу 24', 'В итогах посмотреть длину разбега'],
    keys: kProp,
    tip: 'Ан-2 отрывается от земли на маленькой скорости. Не жди: как только подсказка скажет «на себя» — плавно тяни.',
    atc: 'Внуково-Вышка: Ан-2, полоса 24 длиной три с половиной километра — вам хватит и десятой части. Взлёт разрешаю!',
    steps: [
      rollMetric(O.takeoff({ agl: 100, vr: A2.vr, text: takeoffText(A2) })),
      O.reach('1-й разворот', RW('UUWW', '24', 3800, 0), { r: 650, alt: [1200, 2000], text: 'Набирай высоту и лети прямо до первого разворота.' }),
      O.reach('2-й разворот', RW('UUWW', '24', 3800, -1900), { r: 650, alt: [1200, 2000], text: 'Поверни налево — ко второй точке.' }),
      O.reach('Вдоль полосы', RW('UUWW', '24', 0, -1900), { r: 650, alt: [1200, 2000], text: 'Лети назад вдоль полосы — она слева внизу.' }),
      O.reach('4-й разворот', RW('UUWW', '24', -2600, -1500), { r: 650, alt: [900, 1800], text: 'Убавь газ, начинай снижаться и поворачивай к полосе.' }),
      O.reach('Посадочная прямая', RW('UUWW', '24', -2200, 0), { r: 480, alt: [800, 1600], text: 'Выходи на посадочную прямую. Закрылки — клавиша X.' }),
      O.land('UUWW', '24', { glide: true, text: landText(A2, '24') }),
    ],
    final: 'Посмотри в итогах на длину разбега. Большому лайнеру нужно два километра полосы, а настоящему Ан-2 хватает ста пятидесяти метров. Поэтому он летал туда, где аэродромов нет совсем: в тайгу, в тундру, в горы.',
  });

  const fieldCond = { alt: [800, 1150], spd: [0, 110] };
  const strip = (label, n, e, text) => gated(O.reach(label, off('moscow', 'vko', n, e), { r: 320, text }), fieldCond, { miss: 'Над полем нужно лететь низко!' });
  add({
    id: 'hi2', chapter: CH.hi, title: 'Ан-2: работа в поле', city: 'moscow', aircraft: AN2, hours: 7.5, weather: fair([90, 4], { cover: 0.15 }),
    start: air('moscow', 'vko', 4500, -5500, 1100, 90, Math.min(A2.cruise, 90)),
    brief: 'Почему Ан-2 зовут «кукурузником»? Потому что он много лет работал над полями: поливал и подкармливал кукурузу, пшеницу, сады. Для этого лётчик ведёт самолёт совсем низко и очень ровно, полоса за полосой, как трактор по грядкам. Сегодня это твоя работа: три полосы над полем у Внуково.',
    goals: ['Первая полоса: с запада на восток', 'Разворот и вторая полоса', 'Разворот и третья полоса', 'Над полем: высота 800–1150 футов, не быстрее 110 узлов', 'Вернуться и сесть на полосу 24'],
    keys: kProp,
    tip: 'В конце полосы сначала чуть набери высоту, потом разворачивайся. Низко у земли крутые развороты опасны.',
    atc: 'Поле-1: Ан-2, поле перед вами. Ветер слабый, работать можно. Начинайте с ближней полосы.',
    steps: [
      strip('Полоса 1: начало', 4500, -3500, 'Снижайся до 800–1150 футов и выходи на начало первой полосы.'),
      strip('Полоса 1: конец', 4500, -1500, 'Лети ровно и низко до конца полосы. Не выше 1150 футов!'),
      strip('Полоса 2: начало', 5500, -1500, 'Разворот налево на обратный курс — вторая полоса чуть севернее.'),
      strip('Полоса 2: конец', 5500, -3500, 'Вторая полоса. Держи высоту.'),
      strip('Полоса 3: начало', 6500, -3500, 'Разворот направо — и третья полоса, последняя.'),
      done(strip('Полоса 3: конец', 6500, -1500, 'Третья полоса. Ещё немного!'), 'Поле-1: всё поле обработано. Спасибо, возвращайтесь!'),
      O.reach('Посадочная прямая', RW('UUWW', '24', -3500, 0), { r: 650, alt: [1200, 2400], text: 'Набери 1500 футов и лети к началу посадочной прямой полосы 24.' }),
      O.land('UUWW', '24', { glide: true, text: landText(A2, '24') }),
    ],
    final: 'Поле обработано ровно, как под линейку. Ан-2 строили больше сорока лет и сделали больше восемнадцати тысяч штук — редкий самолёт может таким похвастаться.',
  });

  const Y40 = spec(YAK40);
  add({
    id: 'hi3', chapter: CH.hi, title: 'Як-40: гость в Ле-Бурже', city: 'paris', aircraft: YAK40, hours: 14, weather: fair([210, 7]),
    start: finClean(YAK40, 'paris', 'LFPB', '21', 6),
    brief: 'Як-40 впервые взлетел в 1966 году. Это был первый в мире маленький реактивный самолёт для коротких рейсов: до него на таких линиях летали только винтовые. У него три двигателя в хвосте, а пассажиры заходят по лесенке прямо под хвостом. Ты привёл Як-40 в Ле-Бурже, где раз в два года проходит большая выставка самолётов. Сначала покажи его зрителям — пролети низко над полосой.',
    goals: ['Показательный пролёт над полосой на высоте 200–750 футов', 'Набор высоты и круг над аэродромом', 'Шасси и закрылки', 'Посадка на полосу 21'],
    keys: kJet,
    tip: 'На пролёте не садись: пройди над полосой и снова добавь газ. Шасси выпускай уже на втором заходе.',
    atc: 'Ле-Бурже-Вышка: Як-40, зрители ждут! Проход над полосой 21 разрешаю, затем левый круг и посадка.',
    steps: [
      gated(O.reach('Пролёт над полосой', RW('LFPB', '21', 1000, 0), { r: 300, text: 'Снижайся и пролети над полосой на высоте 200–750 футов. Садиться пока не надо!' }), { alt: [200, 750] }, { done: 'Зрители аплодируют!', miss: 'Зрители почти ничего не увидели!' }),
      O.reach('Разворот', RW('LFPB', '21', 4000, -4000), { r: 1400, alt: [1500, 2800], text: 'Полный газ (R) и набор высоты. Поворачивай налево — к точке разворота.' }),
      O.reach('Обратный курс', RW('LFPB', '21', -7500, -4000), { r: 1600, alt: [1500, 2800], text: 'Лети назад вдоль полосы. Убавь газ, скорость около 180 узлов.' }),
      O.reach('Посадочная прямая', RW('LFPB', '21', -7000, 0), { r: 1000, alt: [1200, 2600], text: 'Поворачивай налево — на посадочную прямую полосы 21.' }),
      config(Y40, 'Теперь по-настоящему: выпусти шасси (G) и закрылки (X).'),
      O.land('LFPB', '21', { glide: true, text: landText(Y40, '21') }),
    ],
    final: 'Як-40 покупали даже в Италии и Германии: он умел садиться на маленькие аэродромы, куда большие реактивные самолёты не помещались. А в Ле-Бурже в 1927 году приземлился Чарльз Линдберг — первый, кто в одиночку перелетел Атлантический океан.',
  });

  /* ---------- рейс из города в город ---------- */
  /* Дальний рейс — много топлива, самолёт тяжёлый и разбегается дольше. Заливаем столько, чтобы разбег
     занял не больше примерно двух третей полосы (длина разбега растёт как квадрат массы). */
  function loadFuel(c, icao, rwy) {
    const d = c.ac.def; if (!d.fuelMax) return;
    const e = c.world.findRunway(icao, rwy), L = e && e.len ? e.len : 3000;
    const ratio = Math.sqrt(Math.max(1, L / 2440));
    c.ac.fuel = Math.max(d.fuelStart || 0, Math.min(d.fuelMax, d.mass * ratio - d.mass + (d.fuelStart || 0)));
  }

  function flight(o) {
    const s = spec(o.ac), [fc, fi, fr] = o.from, [tc, ti, tr] = o.to;
    const alt = o.alt || 5000, toName = CITIES[tc].name;
    const arrive = finClean(o.ac, tc, ti, tr, 8);
    const t0 = rollMetric(O.takeoff({ agl: 200, vr: s.vr, text: takeoffText(s) }));
    if (o.heavy) hook(t0, 'onEnter', (c) => loadFuel(c, fi, fr));
    const steps = [t0];
    if (!s.gearFixed) steps.push(gearUp());
    (o.pre || []).forEach((x) => steps.push(x));
    steps.push(cruise(tc, { arrive, minAlt: alt, spd: s.climb, hours: o.arr ? o.arr.hours : undefined, weather: o.arr ? o.arr.weather : undefined, text: `Набирай ${alt} футов: нос чуть выше горизонта, газ полный. Наверху включится маршрут до города ${toName}.` }));
    const down = config(s, `Впереди ${toName}! Выпусти шасси (G) и закрылки (X).`);
    hook(down, 'live', (c) => {
      if (c.vars.arrDone || !c.world || c.world.cityId !== tc) return;
      c.vars.arrDone = true;
      if (o.arr) applyWx(c, o.arr.weather, o.arr.hours);
      if (o.arr && o.arr.atc) c.game.atc(o.arr.atc);
      const e = c.world.findRunway(ti, tr);
      if (e && c.game.tuneTo) c.game.tuneTo(e);
    });
    steps.push(down);
    const land = O.land(ti, tr, { glide: true, ilsScore: !!o.exam, text: o.landText || landText(s, tr) });
    if (o.landHook) o.landHook(land);
    steps.push(land);
    return {
      id: o.id, chapter: o.chapter, title: o.title, city: fc, to: tc, aircraft: o.ac, hours: o.hours, weather: o.weather, exam: !!o.exam,
      start: { type: 'runway', icao: fi, rwy: fr, flaps: s.jet ? 1 : 0 },
      brief: o.brief,
      goals: [`Взлёт с полосы ${fr}`, ...(s.gearFixed ? [] : ['Убрать шасси']), ...(o.goalsPre || []), `Набрать ${alt} футов`, `Перелёт: ${CITIES[fc].name} → ${toName}`, 'Выпустить шасси и закрылки', `Посадка на полосу ${tr}`, ...(o.goalsMore || [])],
      keys: s.jet ? kJet : kProp, tip: o.tip, atc: o.atc, steps, rules: o.rules, events: o.events, limits: o.limits, final: o.final,
    };
  }

  add(flight({
    id: 'hi4', chapter: CH.hi, title: 'Ту-134: Москва — Ленинград', ac: TU134, from: ['moscow', 'UUWW', '24'], to: ['spb', 'ULLI', '28L'], hours: 10, weather: fair([250, 6]),
    arr: { hours: 11.4, weather: fair([270, 8], { cover: 0.5, base: 2400 }), atc: 'Пулково-Подход: Ту-134, добро пожаловать в Ленинград! Полоса 28 левая, посадку разрешаю.' },
    brief: 'Ту-134 впервые взлетел в 1963 году. Два двигателя у него стоят сзади, у хвоста, поэтому в салоне было тихо. Он возил около восьмидесяти пассажиров, и на нём летала почти вся страна. Самый знаменитый его маршрут — из Москвы в Ленинград, так тогда назывался Санкт-Петербург. Между городами 650 километров: поезд шёл всю ночь, а Ту-134 долетал за час с небольшим.',
    tip: 'Реактивный самолёт разгоняется дольше, чем Cessna. Не тяни на себя раньше времени — жди нужную скорость.',
    atc: 'Внуково-Вышка: Ту-134, рейс на Ленинград, полоса 24, взлёт разрешаю. Счастливого пути!',
    final: 'Ленинград! Пассажиры выходят по трапу. На Ту-134 возили пассажиров больше пятидесяти лет — так долго служат только очень удачные самолёты.',
  }));

  const T134 = spec(TU134);
  add({
    id: 'hi5', chapter: CH.hi, title: 'Ту-134: штурман в стеклянном носу', city: 'spb', aircraft: TU134, hours: 7.6, weather: { vis: 2600, cover: 0.97, base: 550, wind: [120, 8] },
    start: finClean(TU134, 'spb', 'ULLI', '10R', 9),
    brief: 'У многих Ту-134 нос был стеклянный. Там, впереди пилотов, сидел штурман — человек, который следит за дорогой в небе. В тумане, когда лётчики не видят землю, штурман по приборам подсказывает: сколько осталось до полосы и на какой высоте лететь. В те годы у нас высоту считали в метрах, а расстояние — в километрах. Сегодня над Пулково густой туман. Слушай штурмана!',
    goals: ['Выпустить шасси и закрылки', 'Снижаться по подсказкам штурмана', 'Увидеть огни полосы у самой земли', 'Посадка на полосу 10R'],
    keys: kJet,
    tip: 'Штурман говорит «высоко» — чуть убавь газ. Говорит «низко» — добавь. Не делай резких движений: в тумане спешить некуда.',
    atc: 'Пулково-Подход: Ту-134, туман, полосу видно с 500 метров. Заход по приборам на полосу 10 правую разрешаю.',
    steps: [
      config(T134, 'Выпусти шасси (G) и закрылки (X). До полосы ещё далеко — успеешь спокойно.'),
      callouts(O.land('ULLI', '10R', { glide: true, text: 'Снижайся и слушай штурмана. Полоса появится из тумана в самом конце.' }), 'Штурман', [15, 12, 9, 6, 4, 2, 1], { 2: 'Смотри вперёд — сейчас появятся огни!', 1: 'Полоса перед нами!' }),
    ],
    final: 'Сели в тумане! Сегодня работу штурмана делают компьютеры, и стеклянный нос самолётам больше не нужен. Но лётчики до сих пор учатся заходить на посадку по приборам, как ты сейчас.',
  });

  add(flight({
    id: 'hi6', chapter: CH.hi, title: 'Ту-154: Ленинград — Москва', ac: TU154, from: ['spb', 'ULLI', '28L'], to: ['moscow', 'UUWW', '19'], hours: 17, weather: fair([280, 7], { cover: 0.4 }), alt: 6000,
    arr: { hours: 18.4, weather: fair([200, 8], { cover: 0.35 }), atc: 'Внуково-Подход: Ту-154, Москва приветствует! Полоса 19, ветер встречный, посадку разрешаю.' },
    brief: 'Ту-154 — самый известный наш реактивный лайнер. Он впервые взлетел в 1968 году, и за всё время их построили больше тысячи. У него три двигателя в хвосте, он брал на борт до ста восьмидесяти пассажиров и летал со скоростью около 900 километров в час. Сегодня вечерний рейс из Ленинграда в Москву. В салоне полно народу: кто-то летит домой, кто-то — в гости к бабушке.',
    tip: 'Ту-154 тяжелее, чем Ту-134, и разбегается дольше. Набирать будем 6000 футов.',
    atc: 'Пулково-Вышка: Ту-154, рейс на Москву, полоса 28 левая, взлёт разрешаю.',
    final: 'Москва, Внуково. На Ту-154 в нашей стране летал почти каждый, кто хоть раз садился в самолёт. Спроси у бабушки с дедушкой — они наверняка его помнят.',
  }));

  const T154 = spec(TU154);
  add({
    id: 'hi7', chapter: CH.hi, title: 'Ту-154: на двух из трёх', city: 'moscow', aircraft: TU154, hours: 12, weather: fair([240, 6]),
    start: { type: 'runway', icao: 'UUWW', rwy: '24', flaps: 1 },
    brief: 'Зачем самолёту три двигателя? Для надёжности. Если один сломается, два других спокойно довезут пассажиров до аэродрома. Сегодня после взлёта у Ту-154 остановится один двигатель. Не пугайся: самолёт летит дальше, только высоту набирает медленнее. Сделай круг направо и вернись на полосу.',
    goals: ['Взлёт с полосы 24', 'Отказ двигателя: продолжать набор высоты', 'Правый круг на высоте 2000–3500 футов', 'Шасси и закрылки', 'Посадка на полосу 24'],
    keys: kJet,
    tip: 'С одним выключенным двигателем не задирай нос. Скорость важнее высоты: держи не меньше 160 узлов.',
    atc: 'Внуково-Вышка: Ту-154, учебный полёт, полоса 24, взлёт разрешаю.',
    events: [engineFail('mid', 600, 'Отказ двигателя! Летим на оставшихся — не задирай нос.')],
    steps: [
      O.takeoff({ agl: 200, vr: T154.vr, text: takeoffText(T154) }),
      gearUp(),
      atc(O.reach('Разворот направо', RW('UUWW', '24', 2000, 5000), { r: 1600, alt: [2000, 3500], text: 'Набери 2500 футов и разворачивайся направо, на обратный курс.' }), 'Внуково-Вышка: Ту-154, вижу отказ двигателя. Правый круг и посадка на 24, полоса ваша.'),
      O.reach('Обратный курс', RW('UUWW', '24', -9000, 5000), { r: 1800, alt: [2000, 3500], text: 'Лети вдоль полосы в обратную сторону. Полоса справа.' }),
      O.reach('Посадочная прямая', RW('UUWW', '24', -9000, 0), { r: 1500, alt: [1800, 3500], text: 'Поворачивай направо — на посадочную прямую полосы 24.' }),
      config(T154, 'Выпусти шасси (G) и закрылки (X).'),
      O.land('UUWW', '24', { glide: true, text: landText(T154, '24') }),
    ],
    final: 'Пассажиры даже не заметили, что один двигатель молчал. Вот для чего их три: два работают — и самолёт летит.',
  });

  add({
    id: 'hix', chapter: CH.hi, title: 'Экзамен: командир Ту-154', city: 'moscow', aircraft: TU154, hours: 19.4, weather: { vis: 18000, cover: 0.5, base: 2600, wind: [220, 12], gust: 5 }, exam: true,
    start: { type: 'runway', icao: 'UUWW', rwy: '24', flaps: 1 },
    brief: 'Экзамен на командира. В салоне сто пятьдесят пассажиров, за окном вечер и ветер с порывами. Нужно взлететь, сделать большой круг направо и сесть обратно. Экзаменатор смотрит на три вещи: скорость не больше 250 узлов, развороты плавные, а на посадке самолёт идёт точно к полосе.',
    goals: ['Взлёт с полосы 24', 'Правый круг на высоте 2500–3600 футов', 'Скорость не больше 250 узлов', 'Наклон не больше 30°', 'Точный заход и мягкая посадка'],
    keys: kJet,
    tip: 'Ветер дует чуть сбоку и порывами. На посадке держи скорость на 5–10 узлов больше обычной.',
    atc: 'Внуково-Вышка: Ту-154, экзаменационный полёт. Полоса 24, ветер 220 градусов 12 узлов, порывы. Взлёт разрешаю.',
    steps: [
      O.takeoff({ agl: 200, vr: T154.vr, text: takeoffText(T154) }),
      gearUp(),
      O.reach('Разворот направо', RW('UUWW', '24', 3000, 6000), { r: 1600, alt: [2500, 3600], text: 'Набери 3000 футов и разворачивайся направо, на обратный курс.' }),
      O.reach('Обратный курс', RW('UUWW', '24', -10000, 6000), { r: 1800, alt: [2500, 3600], text: 'Лети вдоль полосы в обратную сторону. Высота 3000 футов, скорость до 250 узлов.' }),
      O.reach('Посадочная прямая', RW('UUWW', '24', -10000, 0), { r: 1400, alt: [2200, 3600], text: 'Поворачивай направо — на посадочную прямую. Убавь газ.' }),
      config(T154, 'Выпусти шасси (G) и закрылки (X).'),
      O.land('UUWW', '24', { glide: true, ilsScore: true, text: landText(T154, '24') }),
    ],
    limits: [{ type: 'minAltAfter', ft: 2000, after: 3, until: 5, msg: 'Слишком низко на круге' }],
    rules: [comfort(30, 1.7, 'Резкие манёвры — пассажирам неуютно'), maxSpeed(250)],
    final: 'Экзамен сдан! Ты прошёл путь от «кукурузника» до большого лайнера. Звание — «Знаток авиации».',
  });

  /* =====================================================================
     МЕЖДУНАРОДНЫЕ ЛИНИИ
     ===================================================================== */
  add(flight({
    id: 'in1', chapter: CH.intl, title: 'Первый рейс: Петербург — Москва', ac: SSJ, from: ['spb', 'ULLI', '10R'], to: ['moscow', 'UUWW', '19'], hours: 8, weather: fair([110, 6]),
    arr: { hours: 9.4, weather: fair([200, 7]), atc: 'Внуково-Подход: доброе утро! Полоса 19, посадку разрешаю.' },
    brief: 'Твой первый рейс по расписанию. Утром из Петербурга в Москву летят сто пассажиров: кто на работу, кто в гости, кто в отпуск. Между городами 650 километров. Скорый поезд идёт четыре часа, а самолёт долетает за час двадцать. Порядок у пилотов всегда один: взлёт, шасси убрать, набор высоты, полёт по маршруту, шасси выпустить, посадка.',
    tip: 'На высоте 5000 футов самолёт сам полетит по маршруту, а ты окажешься уже рядом с Москвой. Дальше — обычная посадка.',
    atc: 'Пулково-Вышка: рейс на Москву, полоса 10 правая, взлёт разрешаю. Хорошего полёта!',
    final: 'Первый рейс выполнен точно по расписанию. Пассажиры говорят «спасибо» и спешат по делам. А тебя ждут рейсы в другие страны!',
  }));

  add(flight({
    id: 'in2', chapter: CH.intl, title: 'Москва — Париж', ac: 'a320', from: ['moscow', 'UUWW', '24'], to: ['paris', 'LFPO', '24'], hours: 9.5, weather: fair([250, 7], { cover: 0.55, base: 2600 }),
    arr: { hours: 11.5, weather: fair([240, 6], { cover: 0.3 }), atc: 'Орли-Подход: бонжур! Добро пожаловать во Францию. Полоса 24, посадку разрешаю.' },
    brief: 'Первый рейс за границу — во Францию! От Москвы до Парижа 2500 километров, настоящий самолёт летит около четырёх часов. По дороге под крылом будут Белоруссия, Польша и Германия. В Париже пассажиров ждут Эйфелева башня, музей Лувр и хрустящие булочки круассаны. Французы здороваются словом «бонжур».',
    tip: 'В Париже время на два часа меньше, чем в Москве. Вылетели в половине десятого, летели четыре часа — а парижские часы покажут только половину двенадцатого.',
    atc: 'Внуково-Вышка: рейс на Париж, полоса 24, взлёт разрешаю. Бон вояж — счастливого пути!',
    final: 'Франция! Флаг у неё из трёх полос: синей, белой и красной. Пассажиры идут смотреть Эйфелеву башню, а экипаж готовит самолёт к следующему рейсу.',
  }));

  add(flight({
    id: 'in3', chapter: CH.intl, title: 'Париж — Лондон', ac: B737, from: ['paris', 'LFPO', '24'], to: ['london', 'EGLL', '27R'], hours: 13, weather: fair([250, 8]),
    arr: { hours: 13.3, weather: { vis: 9000, cover: 0.85, base: 1700, wind: [260, 10] }, atc: 'Хитроу-Подход: добрый день! В Лондоне пасмурно, как часто бывает. Полоса 27 правая, посадку разрешаю.' },
    brief: 'Совсем короткий рейс: от Парижа до Лондона всего 340 километров, чуть больше часа в воздухе. Между Францией и Англией море — пролив Ла-Манш. Под ним прорыт тоннель длиной 50 километров, и по нему ходят поезда. А мы перелетим пролив сверху. В Лондоне машины ездят по левой стороне дороги, а по улицам ходят красные двухэтажные автобусы.',
    tip: 'В Лондоне часто пасмурно. Не страшно: облака высоко, полосу будет видно заранее.',
    atc: 'Орли-Вышка: рейс на Лондон, полоса 24, взлёт разрешаю. О ревуар — до свидания!',
    final: 'Англия! Аэропорт Хитроу — один из самых больших в Европе: каждую минуту здесь кто-то взлетает или садится.',
  }));

  add(flight({
    id: 'in4', chapter: CH.intl, title: 'Через океан: Лондон — Нью-Йорк', ac: A330, from: ['london', 'EGLL', '27R'], to: ['nyc', 'KJFK', '31L'], hours: 17, weather: { vis: 15000, cover: 0.6, base: 2200, wind: [260, 9] }, alt: 6000,
    arr: { hours: 20, weather: fair([300, 8], { cover: 0.15 }), atc: 'Кеннеди-Подход: добрый вечер! Добро пожаловать в Америку. Полоса 31 левая, посадку разрешаю.' },
    brief: 'Сегодня летим через Атлантический океан. От Лондона до Нью-Йорка 5500 километров, и почти всё это — вода. Настоящий рейс длится восемь часов. Обратно самолёты долетают на час быстрее: высоко в небе дует сильный попутный ветер. В Нью-Йорке время на пять часов меньше, чем в Лондоне. Вылетаем в пять вечера, летим восемь часов — а прилетим в восемь вечера того же дня!',
    tip: 'Для такого дальнего рейса берут много топлива, и самолёт тяжёлый. Разбег будет длиннее обычного.',
    atc: 'Хитроу-Вышка: рейс на Нью-Йорк, полоса 27 правая, взлёт разрешаю. Увидимся по ту сторону океана!',
    heavy: true,
    final: 'Америка! Океан позади. За окном светится Нью-Йорк — город небоскрёбов. Статую Свободы, которая встречает гостей у входа в гавань, подарила Америке Франция.',
  }));

  add(flight({
    id: 'in5', chapter: CH.intl, title: 'Нью-Йорк — Токио', ac: A330, from: ['nyc', 'KJFK', '31L'], to: ['tokyo', 'RJTT', '34L'], hours: 12, weather: fair([300, 8]), alt: 6000,
    arr: { hours: 16, weather: fair([340, 7], { cover: 0.35 }), atc: 'Ханэда-Подход: конничива! Добро пожаловать в Японию. Полоса 34 левая, посадку разрешаю.' },
    brief: 'Один из самых длинных рейсов на Земле: от Нью-Йорка до Токио почти 11 тысяч километров, четырнадцать часов в воздухе. Пассажиры успеют пообедать, поужинать, посмотреть три фильма и выспаться. Над Тихим океаном самолёт пересечёт линию перемены дат: там сегодня превращается в завтра. Вылетаем в полдень, а прилетим днём, но уже на следующий день!',
    tip: 'Япония — страна островов. Аэропорт Ханэда стоит прямо на берегу залива: заходить на посадку будем над водой.',
    atc: 'Кеннеди-Вышка: рейс на Токио, полоса 31 левая, взлёт разрешаю. Долгого и спокойного полёта!',
    heavy: true,
    final: 'Япония! Её называют Страной восходящего солнца, а на флаге — красный круг на белом поле. «Конничива» по-японски значит «здравствуйте».',
  }));

  add(flight({
    id: 'in6', chapter: CH.intl, title: 'Токио — Москва', ac: TU204, from: ['tokyo', 'RJTT', '34R'], to: ['moscow', 'UUWW', '24'], hours: 11, weather: fair([340, 8]), alt: 6000,
    arr: { hours: 15, weather: { vis: 6000, cover: 0.9, base: 1500, wind: [230, 10], gust: 4 }, atc: 'Внуково-Подход: с возвращением! В Москве пасмурно и ветер. Полоса 24, посадку разрешаю.' },
    brief: 'Домой! От Токио до Москвы 7500 километров, десять часов полёта. Почти весь путь идёт над Россией: сначала Дальний Восток, потом бескрайняя сибирская тайга, Уральские горы — и вот уже Москва. Наша страна такая большая, что, пока на Дальнем Востоке ужинают, в Москве ещё только обедают. В Москве сегодня пасмурно и ветрено — садиться будем под низкими облаками.',
    tip: 'В пасмурную погоду полосу видно не сразу. Доверяй подсказкам помощника и огням: два белых и два красных — значит, высота правильная.',
    atc: 'Ханэда-Вышка: рейс на Москву, полоса 34 правая, взлёт разрешаю. Саёнара — до свидания!',
    heavy: true,
    final: 'Москва! Пассажиры прилипли к окнам: дома, улицы, родной город. Самая длинная дорога — всегда дорога домой.',
  }));

  add(flight({
    id: 'in7', chapter: CH.intl, title: 'Москва — Лондон в обход грозы', ac: B737, from: ['moscow', 'UUWW', '24'], to: ['london', 'EGLL', '9L'], hours: 15.5, weather: { vis: 12000, cover: 0.75, base: 2400, wind: [230, 10], gust: 5, turb: 0.3 },
    arr: { hours: 16.5, weather: fair([90, 6], { cover: 0.4 }), atc: 'Хитроу-Подход: добрый день! Полоса 09 левая, посадку разрешаю.' },
    brief: 'Рейс в Лондон, но прямо на пути стоит грозовая туча. В грозу самолёты не летают: там молнии, град и сильная болтанка. Диспетчер подскажет обход: после взлёта повернёшь направо и обойдёшь тучу стороной. Это дольше на несколько минут, зато безопасно. До Лондона 2500 километров, четыре часа в пути.',
    goalsPre: ['Обойти грозу: поворот направо'],
    tip: 'Грозовую тучу видно издалека: она тёмная и высокая, как гора. Пилоты обходят её за много километров.',
    atc: 'Внуково-Вышка: рейс на Лондон, впереди гроза. После взлёта поверните направо, к точке обхода. Взлёт разрешаю.',
    pre: [atc(O.reach('Обход грозы', RW('UUWW', '24', 7000, 6000), { r: 1800, alt: [2000, 5500], text: 'Гроза прямо по курсу! Поверни направо и лети к точке обхода.' }), 'Внуково-Круг: гроза слева от вас. Поворот направо, обходите с севера.')],
    final: 'Гроза осталась далеко позади, а в Лондоне тихо и ясно. Обойти опасность стороной — не трусость, а правило хорошего пилота.',
  }));

  add(flight({
    id: 'in8', chapter: CH.intl, title: 'Лондон — Париж в тумане', ac: SSJ, from: ['london', 'EGLL', '9R'], to: ['paris', 'LFPO', '6'], hours: 7, weather: fair([90, 5], { cover: 0.3 }),
    arr: { hours: 9.2, weather: { vis: 2400, cover: 0.97, base: 500, wind: [70, 5] }, atc: 'Орли-Подход: бонжур! У нас густой туман, полосу видно с 500 метров. Заход по приборам на полосу 06 разрешаю.' },
    brief: 'Утренний рейс из Лондона в Париж. В Лондоне ясно, а в Париже сюрприз: над аэропортом Орли лежит густой туман. В тумане полосу не видно почти до самой земли. Пилотов ведёт радиолуч: приборы показывают, где полоса, даже когда за окном всё белое. Лети по подсказкам — и полоса появится прямо перед тобой.',
    tip: 'В тумане не ищи землю глазами. Смотри на подсказки помощника: «чуть левее», «чуть правее», «высоковато».',
    atc: 'Хитроу-Вышка: рейс на Париж, полоса 09 правая, взлёт разрешаю.',
    landHook: (land) => callouts(land, 'Второй пилот', [9, 6, 4, 2, 1], { 1: 'Вижу огни полосы!' }),
    landText: 'Туман! Снижайся по подсказкам. Полоса появится в самом конце.',
    final: 'Сели в тумане! Пассажиры ничего не заметили — только удивились, что за окном всё белое. А ты теперь умеешь садиться, когда не видно земли.',
  }));

  add(flight({
    id: 'in9', chapter: CH.intl, title: 'Париж — Нью-Йорк', ac: A330, from: ['paris', 'LFPO', '24'], to: ['nyc', 'KJFK', '22R'], hours: 10.5, weather: fair([240, 6]), alt: 6000,
    arr: { hours: 13, weather: { vis: 20000, cover: 0.4, base: 2800, wind: [260, 15], gust: 7, turb: 0.3 }, atc: 'Кеннеди-Подход: добрый день! Ветер сильный и дует сбоку: 260 градусов, 15 узлов, порывы. Полоса 22 правая, посадку разрешаю.' },
    brief: 'В 1927 году лётчик Чарльз Линдберг первым в одиночку перелетел Атлантический океан — из Нью-Йорка в Париж. Он летел тридцать три с половиной часа и боялся только одного: уснуть. Сегодня мы летим его дорогой в обратную сторону, и займёт это восемь с половиной часов. Но в Нью-Йорке нас ждёт сильный боковой ветер.',
    tip: 'Боковой ветер сносит самолёт в сторону. Держи нос чуть навстречу ветру, а у самой земли выровняй его вдоль полосы педалями (Q и E).',
    atc: 'Орли-Вышка: рейс на Нью-Йорк, полоса 24, взлёт разрешаю. Бон вояж!',
    heavy: true,
    final: 'Нью-Йорк! Линдберга в Париже встречала огромная толпа. Нас встречает только автобус для пассажиров — зато мы долетели в четыре раза быстрее.',
  }));

  add(flight({
    id: 'inx', chapter: CH.intl, title: 'Экзамен: домой через океан', ac: A330, from: ['nyc', 'KJFK', '31L'], to: ['moscow', 'UUWW', '19'], hours: 19.5, weather: fair([300, 9], { cover: 0.3 }), alt: 6000, exam: true,
    arr: { hours: 13, weather: { vis: 9000, cover: 0.7, base: 1600, wind: [250, 12], gust: 5 }, atc: 'Внуково-Подход: добрый день и с возвращением! Ветер 250 градусов 12 узлов, порывы. Полоса 19, посадку разрешаю.' },
    brief: 'Экзамен на пилота международных линий — самый длинный рейс домой. Из Нью-Йорка в Москву 7500 километров, девять с половиной часов. Вылетаем вечером и летим всю ночь над океаном и Европой. В Москве время на восемь часов больше, поэтому, когда мы сядем, там будет уже середина дня. Нас встретят облака и ветер сбоку. Экзаменатор оценит всё: взлёт тяжёлого самолёта, плавность и точную посадку.',
    goalsMore: ['Наклон не больше 30°, без рывков', 'Точный заход при боковом ветре'],
    tip: 'Ты всё это уже умеешь. Не спеши, делай по порядку: взлёт, шасси, набор, а после перелёта — шасси, закрылки, посадка.',
    atc: 'Кеннеди-Вышка: рейс на Москву, экзаменационный. Полоса 31 левая, взлёт разрешаю. Удачи, капитан!',
    heavy: true,
    rules: [comfort(30, 1.7, 'Резкие манёвры — пассажирам неуютно')],
    final: 'Экзамен сдан! Ты облетел весь земной шар: Москва, Париж, Лондон, Нью-Йорк, Токио — и снова дома. Звание — «Пилот международных линий».',
  }));

  /* =====================================================================
     ГИГАНТЫ
     ===================================================================== */
  const J47 = spec(B747), J38 = spec(A380);
  add({
    id: 'gi1', chapter: CH.gi, title: 'Boeing 747: королева неба', city: 'nyc', aircraft: B747, hours: 10, weather: fair([300, 7]),
    start: { type: 'runway', icao: 'KJFK', rwy: '31L', flaps: 1 },
    brief: 'Boeing 747 впервые взлетел в 1969 году и сразу стал знаменитым. У него четыре двигателя и горб на спине — там второй этаж. Он берёт на борт больше четырёхсот пассажиров, а с полными баками весит около четырёхсот тонн. За размер его прозвали «Джамбо», как знаменитого циркового слона, а за красоту — «королевой неба». Сегодня баки полные. Попробуй поднять такую махину в воздух!',
    goals: ['Взлёт с полными баками', 'Убрать шасси', 'Набрать 3000 футов', 'Убрать закрылки', 'Ровный полёт около 3000 футов — 15 секунд'],
    keys: kJet,
    tip: 'Тяжёлый самолёт разгоняется долго — это нормально. Не тяни на себя, пока не будет нужной скорости. Полоса здесь длиной больше четырёх километров.',
    atc: 'Кеннеди-Вышка: Boeing 747, тяжёлый, полоса 31 левая, взлёт разрешаю.',
    steps: [
      hook(rollMetric(O.takeoff({ agl: 200, vr: J47.vr, text: takeoffText(J47) })), 'onEnter', (c) => loadFuel(c, 'KJFK', '31L')),
      gearUp(),
      O.climb('Набирай 3000 футов. Нос чуть выше горизонта, газ полный.', 3000, { spd: J47.climb }),
      O.action('Высота есть! Убери закрылки — клавиша Z.', (c) => c.ac.ctrl.flapsLever === 0, { keyHint: 'Z', short: 'Убрать закрылки' }),
      O.hold('Выровняй самолёт: высота около 3000 футов. Чуть убавь газ.', { alt: 3200, altTol: 400, secs: 15 }),
    ],
    final: 'Четыреста тонн в воздухе! Посмотри в итогах на длину разбега: тяжёлому лайнеру нужно в несколько раз больше полосы, чем маленькому самолёту. Boeing 747 строили больше пятидесяти лет.',
  });

  add({
    id: 'gi2', chapter: CH.gi, title: 'Boeing 747: длинный заход', city: 'london', aircraft: B747, hours: 16, weather: fair([270, 8], { cover: 0.45, base: 3500 }),
    start: finClean(B747, 'london', 'EGLL', '27R', 12, { alt: 3000, speed: 210, flaps: 0 }),
    brief: 'Большой самолёт нельзя посадить в спешке. Он тяжёлый, тормозит долго, и готовить его к посадке начинают издалека — за двадцать километров. Сегодня заход в лондонский Хитроу: самолёты идут к нему прямо над центром города, над Биг-Беном и Темзой. У пилотов есть правило: к высоте 1000 футов (это 300 метров) всё должно быть готово — шасси выпущено, закрылки выпущены, скорость правильная.',
    goals: ['Убавить скорость ниже 200 узлов', 'Закрылки и шасси — по подсказкам второго пилота', 'К высоте 1000 футов самолёт полностью готов', 'Мягкая посадка на полосу 27R'],
    keys: kJet,
    tip: 'Делай всё заранее и по одному: сначала скорость, потом закрылки, потом шасси. Второй пилот подскажет, когда что пора.',
    atc: 'Хитроу-Подход: Boeing 747, тяжёлый, вы первый на посадку. Полоса 27 правая, заход разрешаю.',
    events: [{
      once: true,
      when: (c) => !!c.cur && c.cur.kind === 'land' && !c.ac.onGround && c.ac.agl * FT < 1000,
      do: (c) => {
        const ac = c.ac, ok = ac.ctrl.gearDown && ac.ctrl.flapsLever >= J47.maxFlap - 1 && ac.ias * KT < J47.app + 25;
        c.metric('Готовность на 1000 футов', ok ? 'всё готово' : 'не успели', ok ? 'good' : 'bad');
        if (ok) c.game.message('Второй пилот: тысяча футов — к посадке готовы!', 'info');
        else { c.penal(15, 'К высоте 1000 футов самолёт не готов к посадке'); c.game.message('Второй пилот: тысяча футов, а мы не готовы! Шасси, закрылки, скорость!', 'warn'); }
      },
    }],
    steps: [
      O.action('Убавь газ (F): скорость должна стать меньше 200 узлов.', (c) => c.ac.ias * KT < 200, { keyHint: 'F', short: 'Скорость ниже 200' }),
      callouts(O.land('EGLL', '27R', { glide: true, ilsScore: true, text: landText(J47, '27R') }), 'Второй пилот', [18, 14, 10, 6, 3], { 18: 'Пора выпускать закрылки (X).', 14: 'Выпускай шасси (G).', 10: 'Закрылки полностью (X).', 6: 'Проверь: шасси выпущено, закрылки выпущены.' }),
    ],
    rules: [comfort(30, 1.7, 'Резкие манёвры — пассажирам неуютно')],
    final: 'Четыреста тонн коснулись полосы мягко, как пёрышко. Заход, когда всё готово заранее, пилоты называют стабилизированным — это главное правило безопасной посадки.',
  });

  add(flight({
    id: 'gi3', chapter: CH.gi, title: 'Airbus A380: два этажа пассажиров', ac: A380, from: ['london', 'EGLL', '27R'], to: ['nyc', 'KJFK', '31L'], hours: 11, weather: fair([260, 8]), alt: 6000,
    arr: { hours: 14, weather: fair([300, 9], { cover: 0.3 }), atc: 'Кеннеди-Подход: Airbus A380, супертяжёлый, добро пожаловать! Полоса 31 левая — самая длинная, посадку разрешаю.' },
    brief: 'Airbus A380 — самый большой пассажирский самолёт в мире. Он впервые взлетел в 2005 году. У него два полных этажа от носа до хвоста, и на борт помещается больше пятисот человек — целая школа! Размах крыльев почти 80 метров: на крыле можно поставить в ряд шесть автобусов. С полными баками он весит как сто слонов. Сегодня ведём этого великана через океан — из Лондона в Нью-Йорк.',
    tip: 'A380 слушается плавно и неторопливо, как большой корабль. Начинай каждое движение заранее.',
    atc: 'Хитроу-Вышка: Airbus A380, супертяжёлый, полоса 27 правая, взлёт разрешаю.',
    heavy: true,
    final: 'Пятьсот пассажиров с двух этажей выходят сразу по нескольким трапам. Для A380 аэропортам пришлось расширять дорожки и строить новые выходы — такой он огромный.',
  }));

  add(flight({
    id: 'gi4', chapter: CH.gi, title: 'Грузовой 747: картины из Лувра', ac: B747, from: ['paris', 'LFPO', '24'], to: ['moscow', 'UUWW', '24'], hours: 21.5, weather: { vis: 28000, cover: 0.15, base: 4000, wind: [240, 5] }, alt: 6000,
    arr: { hours: 3.5, weather: { vis: 22000, cover: 0.3, base: 3000, wind: [250, 7] }, atc: 'Внуково-Подход: грузовой 747, доброй ночи! Полоса 24, посадку разрешаю. Музейные машины уже ждут.' },
    brief: 'У грузового Boeing 747 нос поднимается вверх, как забрало у рыцаря, и груз завозят прямо спереди. Сегодня ночью груз особенный: старинные картины из музея Лувр летят на выставку в Москву. Каждая — в отдельном ящике с мягкой подкладкой. Картинам сотни лет, они не любят тряски. Лети так плавно, как только можешь, и посади самолёт мягко.',
    goalsMore: ['Наклон не больше 20°, никаких рывков', 'Очень мягкая посадка'],
    tip: 'Поворачивай с маленьким наклоном — не больше 20°. Так дольше, зато груз не сдвинется ни на сантиметр.',
    atc: 'Орли-Вышка: грузовой 747, полоса 24, взлёт разрешаю. Берегите картины!',
    heavy: true,
    rules: [comfort(20, 1.5, 'Резкие манёвры — картинам вредна тряска')],
    final: 'Все ящики целы! Так по-настоящему и возят картины между музеями мира — на самолётах и очень бережно.',
  }));

  add({
    id: 'gi5', chapter: CH.gi, title: 'A380: три двигателя из четырёх', city: 'nyc', aircraft: A380, hours: 15, weather: fair([120, 7]),
    start: { type: 'runway', icao: 'KJFK', rwy: '13R', flaps: 1 },
    brief: 'У A380 четыре двигателя, и каждый размером с небольшой автобус. Если один остановится, три других спокойно удержат самолёт в воздухе — так он и задуман. Но крайний двигатель стоит далеко от середины самолёта, и без него самолёт тянет в сторону. Сегодня после взлёта остановится один двигатель. Удержи самолёт, сделай круг направо над заливом и вернись на полосу.',
    goals: ['Взлёт с полосы 13R', 'Отказ двигателя: удержать самолёт ровно', 'Правый круг над заливом на высоте 1500–3000 футов', 'Шасси и закрылки', 'Посадка на полосу 13R'],
    keys: [...kJet, K.yaw],
    tip: 'Без одного двигателя самолёт набирает высоту медленнее. Нос высоко не задирай и не давай самолёту наклоняться. Если потянет в сторону — помоги педалью (Q или E).',
    atc: 'Кеннеди-Вышка: Airbus A380, супертяжёлый, полоса 13 правая, взлёт разрешаю.',
    events: [engineFail('last', 800, 'Отказ двигателя! Держи самолёт ровно.')],
    steps: [
      O.takeoff({ agl: 200, vr: J38.vr, text: takeoffText(J38) }),
      gearUp(),
      atc(O.reach('Разворот направо', RW('KJFK', '13R', 3000, 6000), { r: 1700, alt: [1500, 3000], text: 'Набери 2000 футов и разворачивайся направо, над заливом, на обратный курс.' }), 'Кеннеди-Вышка: A380, вижу отказ двигателя. Правый круг, полоса 13 правая свободна для вас.'),
      O.reach('Обратный курс', RW('KJFK', '13R', -9000, 6000), { r: 1900, alt: [1500, 3000], text: 'Лети вдоль полосы в обратную сторону. Аэропорт справа.' }),
      O.reach('Посадочная прямая', RW('KJFK', '13R', -9000, 0), { r: 1500, alt: [1300, 3000], text: 'Поворачивай направо — на посадочную прямую полосы 13R.' }),
      config(J38, 'Выпусти шасси (G) и закрылки (X).'),
      O.land('KJFK', '13R', { glide: true, text: landText(J38, '13R') }),
    ],
    final: 'Самый большой самолёт мира сел без одного двигателя — и ни один пассажир не испугался. У больших лайнеров всё важное сделано с запасом.',
  });

  add(flight({
    id: 'gix', chapter: CH.gi, title: 'Экзамен: капитан гиганта', ac: A380, from: ['nyc', 'KJFK', '31L'], to: ['london', 'EGLL', '27L'], hours: 20.5, weather: fair([300, 9], { cover: 0.2 }), alt: 6000, exam: true,
    arr: { hours: 8.5, weather: { vis: 10000, cover: 0.75, base: 1500, wind: [240, 14], gust: 6, turb: 0.25 }, atc: 'Хитроу-Подход: A380, доброе утро! Ветер 240 градусов 14 узлов, порывы. Полоса 27 левая, посадку разрешаю.' },
    brief: 'Последний экзамен. Самый большой самолёт мира, пятьсот пассажиров и ночной рейс через океан: из Нью-Йорка в Лондон. На восток самолёты летят быстрее — помогает попутный ветер, поэтому в пути всего семь часов. В Лондоне утро, низкие облака и ветер с порывами. Экзаменатор смотрит на плавность и на то, как точно ты приведёшь великана к полосе.',
    goalsMore: ['Наклон не больше 30°, без рывков', 'Точный заход при ветре с порывами'],
    tip: 'Большому самолёту нужно больше места и времени на всё. Начинай каждое действие заранее.',
    atc: 'Кеннеди-Вышка: A380, экзаменационный рейс на Лондон. Полоса 31 левая, взлёт разрешаю. Удачи, капитан!',
    heavy: true,
    rules: [comfort(30, 1.7, 'Резкие манёвры — пассажирам неуютно')],
    final: 'Экзамен сдан! Ты управляешь самым большим пассажирским самолётом на Земле. Звание — «Капитан большого лайнера».',
  }));

  /* настоящий шаг перелёта подставляем, когда все скрипты загружены */
  if (typeof document !== 'undefined' && document.readyState === 'loading') document.addEventListener('DOMContentLoaded', finalize);
  else finalize();
  window.MissionsExtra = { chapters: CH, ids: mine.map((m) => m.id), finalize };
})();
