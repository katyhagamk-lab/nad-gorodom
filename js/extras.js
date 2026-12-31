/* Над городом — дополнения, подсмотренные в больших авиасимуляторах:
   1) «Паспорт пилота» — штампы городов за посадки;
   2) «Оценка посадки» — карточка после каждого касания (вертикальная скорость, ось, зона приземления, перегрузка);
   3) «Фоторежим» — клавиша O: пауза, свободная камера, время суток, снимок в PNG;
   4) «Задание дня» и «Достижения».
   Всё хранится в профиле в поле extras (миграция — в js/save.js). Модуль сам подключается к игре:
   оборачивает UI.showHome / UI.debrief / Game.onMissionEnd и следит за полётом в своём requestAnimationFrame. */
'use strict';

(function () {
  if (typeof window === 'undefined' || typeof Save === 'undefined') return;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const num = (n) => Math.round(n).toLocaleString('ru-RU');
  const dec = (n, d = 1) => (+n).toFixed(d).replace('.', ',');
  const PLANE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z"/></svg>';
  const G = () => window.game || null;
  const cityOf = (id) => (typeof CITIES !== 'undefined' && CITIES[id]) || { name: id || '—', flag: '🏙', country: '' };
  const planeOf = (id) => (typeof AIRCRAFT !== 'undefined' && AIRCRAFT[id]) || { short: id || 'Самолёт', name: id || 'Самолёт' };
  const cities = () => (typeof CITY_ORDER !== 'undefined' ? CITY_ORDER.filter((c) => CITIES[c]) : []);
  const pad2 = (n) => String(n).padStart(2, '0');
  const dayKey = (d = new Date()) => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  const dayNo = (d = new Date()) => Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000);
  const fmtDate = (t) => { const d = new Date(t || Date.now()); return pad2(d.getDate()) + '.' + pad2(d.getMonth() + 1) + '.' + d.getFullYear(); };
  const plural = (n, a, b, c) => { const m = Math.abs(n) % 100, k = m % 10; return m > 10 && m < 20 ? c : k === 1 ? a : k >= 2 && k <= 4 ? b : c; };

  /* дополнения профиля; у только что созданного пилота поля ещё нет — создаём */
  function X(p) {
    p = p || Save.current(); if (!p) return null;
    const x = (p.extras && typeof p.extras === 'object') ? p.extras : (p.extras = {});
    for (const k of ['stamps', 'land', 'ach', 'cnt', 'lm', 'daily', 'eggs']) if (!x[k] || typeof x[k] !== 'object') x[k] = {};
    return x;
  }
  const cnt = (x, k) => +x.cnt[k] || 0;
  const add = (x, k, v = 1) => { x.cnt[k] = cnt(x, k) + v; };

  function distKm(a, b) {
    const A = cityOf(a), B = cityOf(b);
    if (window.Globe && Globe.distanceKm) { try { const d = Globe.distanceKm(a, b); if (d > 0) return d; } catch (e) { /* считаем сами */ } }
    if (typeof A.lat !== 'number' || typeof B.lat !== 'number') return 0;
    const R = Math.PI / 180, s1 = Math.sin((B.lat - A.lat) * R / 2), s2 = Math.sin((B.lon - A.lon) * R / 2);
    return 12742 * Math.asin(Math.sqrt(s1 * s1 + Math.cos(A.lat * R) * Math.cos(B.lat * R) * s2 * s2));
  }
  /* часть света: Америка, Австралия или Европа с Азией — между ними океан */
  const region = (c) => { const C = cityOf(c); return C.lon < -30 ? 'am' : (C.lat < -10 && C.lon > 100 ? 'au' : 'ea'); };

  /* сообщение: в полёте — в HUD, в меню — внизу экрана */
  function say(text) {
    const g = G(); if (!g || !g.ui) return;
    if (g.flying && !$('#hud').classList.contains('hidden')) g.message(text, 'info'); else g.ui.toastMenu(text);
  }

  /* =====================================================================
     ПАСПОРТ
     ===================================================================== */
  const INKS = ['red', 'blue', 'green', 'violet'];
  function stampHtml(cityId, st, i, opt = {}) {
    const c = cityOf(cityId);
    if (i < 0) i = 0;
    const shape = i % 2 ? 'rect' : 'round';
    const rot = [-7, 5, -3, 8, -9, 4, 6, -5, 3, -8][i % 10];
    if (!st) return `<div class="x-stamp empty ${shape}"><span class="x-st-flag">${esc(c.flag || '')}</span><b>${esc(c.name)}</b><span class="x-st-date">ещё не был</span></div>`;
    return `<div class="x-stamp ${shape} ink-${INKS[i % INKS.length]} ${opt.fresh ? 'fresh' : ''}" style="--rot:${rot}deg" title="${esc(c.name)}: посадок ${st.n || 1}">
      <span class="x-st-top">${esc((c.country || '').toUpperCase())}</span>
      <span class="x-st-flag">${esc(c.flag || '')}</span>
      <b>${esc(c.name.toUpperCase())}</b>
      <span class="x-st-date">${fmtDate(st.t)}</span>
      <span class="x-st-ac">${PLANE}${esc(planeOf(st.ac).short)}</span>
    </div>`;
  }

  function giveStamp(cityId, acId) {
    const x = X(); if (!x || !cityId) return false;
    const s = x.stamps[cityId];
    if (s) { s.n = (s.n || 1) + 1; return false; }
    x.stamps[cityId] = { t: Date.now(), ac: acId, n: 1, seen: false };
    return true;
  }

  function passportStats(p) {
    const x = X(p), list = cities();
    const got = list.filter((c) => x.stamps[c]);
    const all = new Set(list.map((c) => cityOf(c).country)), mine = new Set(got.map((c) => cityOf(c).country));
    return { list, got, countries: mine.size, countriesAll: all.size, km: cnt(x, 'km') };
  }

  function showPassport(ui) {
    ui = ui || (G() && G().ui); if (!ui) return;
    const p = Save.current(); if (!p) return;
    ui.showUI(true);
    const x = X(p), s = passportStats(p);
    const half = Math.ceil(s.list.length / 2);
    const page = (ids, from, n) => `<div class="x-pp-page"><div class="x-pp-head"><span>ВИЗЫ · VISAS</span><span>${n}</span></div><div class="x-pp-grid">${ids.map((c, i) => stampHtml(c, x.stamps[c], from + i, { fresh: x.stamps[c] && !x.stamps[c].seen })).join('')}</div></div>`;
    const fresh = s.got.filter((c) => !x.stamps[c].seen);
    pilotPage(ui, 'passport', {
      title: 'Паспорт пилота', cls: 'x-passport-screen', kicker: esc(p.name) + ' · № ' + esc(String(p.id).slice(-6).toUpperCase()),
      body: `
        <div class="stats x-stats4">
          <div class="stat"><b>${s.countries} из ${s.countriesAll}</b><span>стран посещено</span></div>
          <div class="stat"><b>${s.got.length} из ${s.list.length}</b><span>городов</span></div>
          <div class="stat"><b>${num(s.km)} км</b><span>перелётов между городами</span></div>
          <div class="stat"><b>${Math.max(cnt(x, 'landN'), (p.log && p.log.landings) || 0)}</b><span>посадок</span></div>
        </div>
        <div class="x-passport">${page(s.list.slice(0, half), 0, 1)}${page(s.list.slice(half), half, 2)}</div>
        <p class="hint x-pp-hint">${s.got.length ? 'Штамп ставят за посадку на полосу. Лети в новый город — в свободном полёте или в миссии-перелёте — и садись!' : 'Паспорт пока пустой. Посади самолёт на полосу в любом городе — и получишь первый штамп!'}</p>`,
    });
    if (fresh.length) { fresh.forEach((c) => { x.stamps[c].seen = true; }); Save.persist(); const g = G(); if (g && g.audio && g.audio.thump) { try { g.audio.thump(0.25); } catch (e) { /* звук выключен */ } } }
  }

  /* паспорт и достижения — вкладки кабинета пилота (ui.pilotPage); со старым ui.js — отдельные страницы */
  function pilotPage(ui, tab, o) {
    if (ui.pilotPage) return ui.pilotPage(tab, { body: o.body, cls: o.cls });
    return ui.page(o);
  }

  /* =====================================================================
     ОЦЕНКА ПОСАДКИ
     ===================================================================== */
  /* полоса, на которую пришлось касание (в свободном полёте её никто не назначал) */
  function runwayAt(world, td, hdg) {
    let best = null;
    for (const A of Object.values(world.airports || {})) for (const e of Object.values(A.ends || {})) {
      if (Math.abs(angDiff(e.hdg, hdg)) > 90) continue;
      const along = (td.x - e.x) * e.ux + (td.z - e.z) * e.uz, cross = (td.x - e.x) * (-e.uz) + (td.z - e.z) * e.ux;
      if (along < -30 || along > e.len || Math.abs(cross) > e.w / 2 + 2) continue;
      if (!best || Math.abs(cross) < Math.abs(best.cross)) best = { e, along, cross };
    }
    return best;
  }

  /* td — объект ac.lastTouchdown из flight.js (vs — вертикальная скорость касания, м/с; x, z — точка касания);
     считаем так же, как шаг миссии O.land в missions.js. gmax — наибольшая перегрузка сразу после касания. */
  function rateLanding(td, o) {
    const fpm = Math.max(0, td.vs * FPM);
    const r = { fpm: Math.round(fpm), g: Math.max(1, o.gmax || 1), onRunway: false, cross: null, along: null, rwy: '', bounced: !!o.bounced, ac: o.ac, city: o.city, night: !!o.night, t: Date.now() };
    const e = o.end;
    let hit = null;
    if (e) {
      const along = (td.x - e.x) * e.ux + (td.z - e.z) * e.uz, cross = (td.x - e.x) * (-e.uz) + (td.z - e.z) * e.ux;
      if (!(along < -30 || along > e.len || Math.abs(cross) > e.w / 2 + 2)) hit = { e, along, cross };
    }
    if (!hit && o.world) hit = runwayAt(o.world, td, o.hdg);
    if (hit) { r.onRunway = true; r.cross = Math.abs(hit.cross); r.along = hit.along; r.rwy = hit.e.ident || ''; r.icao = hit.e.icao || ''; }
    const tdzMax = r.tdzMax = o.tdzMax || 750;
    const pVs = clamp((fpm - 120) / 7, 0, 55);
    const pCross = r.onRunway ? clamp((r.cross - 2) * 3, 0, 20) : 20;
    const pZone = r.onRunway ? (r.along >= 100 && r.along <= tdzMax ? 0 : r.along > tdzMax * 1.6 ? 15 : 8) : 15;
    const pG = clamp((r.g - 1.4) * 22, 0, 15);
    const pB = r.bounced ? 8 : 0;
    r.score = Math.round(clamp(100 - pVs - pCross - pZone - pG - pB, 0, 100));
    r.stars = !r.onRunway ? 1 : r.score >= 90 ? 5 : r.score >= 75 ? 4 : r.score >= 58 ? 3 : r.score >= 40 ? 2 : 1;
    r.grade = fpm < 180 ? 4 : fpm < 300 ? 3 : fpm < 480 ? 2 : 1;
    r.word = ['', 'Грубо', 'Жестковато', 'Хорошо', 'Как по маслу'][r.grade];
    const worst = Math.max(pVs, pCross, pZone, pG, pB);
    if (!r.onRunway) r.tip = 'Самолёт сел не на полосу. Целься в начало полосы издалека.';
    else if (worst < 4) r.tip = 'Отличная работа, командир!';
    else if (worst === pVs) r.tip = 'Перед самой полосой плавно потяни на себя — касание будет мягче.';
    else if (worst === pCross) r.tip = 'Держись белой линии посередине полосы.';
    else if (worst === pZone) r.tip = r.along < 100 ? 'Касание слишком рано. Целься чуть дальше начала полосы.' : 'Касание далеко от начала полосы. Убирай газ раньше.';
    else if (worst === pB) r.tip = 'Самолёт подпрыгнул. После касания не тяни на себя.';
    else r.tip = 'Сильный толчок. Снижайся к полосе плавнее.';
    return r;
  }

  const planes = (n, max = 5) => `<span class="x-pl" aria-label="Оценка: ${n} из ${max}">${Array.from({ length: max }, (_, i) => `<i class="${i < n ? 'on' : ''}">${PLANE}</i>`).join('')}</span>`;
  function ratingHtml(r, o = {}) {
    const row = (k, v, cls) => `<div class="${cls || ''}"><dt>${k}</dt><dd>${v}</dd></div>`;
    const gv = r.fpm < 180 ? 'good' : r.fpm < 300 ? 'ok' : 'bad';
    return `<div class="x-land-k">ОЦЕНКА ПОСАДКИ${r.rwy ? ' · ПОЛОСА ' + esc(r.rwy) : ''}</div>
      <div class="x-land-top"><b class="x-word g${r.grade}">${r.word}</b>${planes(r.stars)}</div>
      <dl class="x-land-rows">
        ${row('Скорость касания', r.fpm + ' фут/мин', 'v-' + gv)}
        ${r.onRunway ? row('От середины полосы', dec(r.cross) + ' м', r.cross < 4 ? 'v-good' : r.cross < 9 ? 'v-ok' : 'v-bad') : row('Полоса', 'мимо', 'v-bad')}
        ${r.onRunway ? row('От начала полосы', Math.round(r.along) + ' м', r.along >= 100 && r.along <= (r.tdzMax || 750) ? 'v-good' : 'v-ok') : ''}
        ${row('Перегрузка', dec(r.g) + ' g', r.g < 1.4 ? 'v-good' : r.g < 1.8 ? 'v-ok' : 'v-bad')}
      </dl>
      ${o.tip === false ? '' : `<div class="x-land-tip">${esc(r.tip)}</div>`}
      ${r.best ? `<div class="x-land-best">🏆 Твоя лучшая посадка на ${esc(planeOf(r.ac).short)}!</div>` : ''}
      ${r.stamp ? `<div class="x-land-stamp"><span>🛂 Новый штамп в паспорте!</span>${stampHtml(r.city, { t: r.t, ac: r.ac, n: 1 }, cities().indexOf(r.city), { fresh: true })}</div>` : ''}`;
  }

  function showLandingCard(r) {
    const hud = $('#hud'); if (!hud) return;
    let c = $('#x-land');
    if (!c) { c = document.createElement('div'); c.id = 'x-land'; c.setAttribute('role', 'status'); hud.appendChild(c); }
    c.className = 'x-land';
    c.innerHTML = ratingHtml(r);
    void c.offsetWidth;
    c.classList.add('show');
    clearTimeout(showLandingCard.t);
    showLandingCard.t = setTimeout(() => c.classList.remove('show'), r.stamp ? 9000 : 7000);
  }

  /* посадка состоялась: счётчики, рекорд, штамп, задание дня, достижения, карточка */
  function onLanding(r) {
    const p = Save.current(), x = X(p); if (!x) return r;
    add(x, 'landN');
    if (r.onRunway) {
      if (r.fpm < 200) add(x, 'soft');
      if (r.stars >= 5) add(x, 'five');
      if (r.cross < 1) add(x, 'center');
      const b = x.land[r.ac];
      if (!b || r.score > (b.score || 0)) { r.best = !!b; x.land[r.ac] = { score: r.score, stars: r.stars, fpm: r.fpm, cross: Math.round(r.cross * 10) / 10, along: Math.round(r.along), g: Math.round(r.g * 100) / 100, t: r.t, city: r.city }; }
      r.stamp = giveStamp(r.city, r.ac);
      if (r.stamp) { const g = G(); if (g && g.audio && g.audio.thump) setTimeout(() => { try { g.audio.thump(0.3); } catch (e) { /* звук выключен */ } }, 500); }
    }
    Extras.last = r;
    Daily.event('land', r);
    Save.persist();
    showLandingCard(r);
    setTimeout(checkAchievements, 2500);
    try { window.dispatchEvent(new CustomEvent('ng:landing', { detail: r })); } catch (e) { /* старый браузер */ }
    return r;
  }

  /* =====================================================================
     ЗАДАНИЕ ДНЯ
     ===================================================================== */
  const flyableCities = () => cities().filter((c) => CITIES[c].files || (window.CITY_MAPS && CITY_MAPS[c]));
  const TASKS = [
    { id: 'soft', icon: '🪶', goal: 1, coins: 40, text: () => 'Сядь мягко: скорость касания меньше 200 фут/мин' },
    { id: 'land3', icon: '🛬', goal: 3, coins: 50, text: () => 'Посади самолёт на полосу 3 раза' },
    { id: 'lm3', icon: '🏛', goal: 3, coins: 40, text: () => 'Пролети рядом с тремя достопримечательностями' },
    { id: 'intl', icon: '🌍', goal: 1, coins: 60, text: () => 'Соверши перелёт из одной страны в другую' },
    { id: 'quiz5', icon: '🧩', goal: 5, coins: 30, text: () => 'Реши 5 задачек', init: (d, p) => { d.base = (p.quiz && p.quiz.solved) || 0; } },
    { id: 'flyac', icon: '⏱', goal: 600, coins: 50, unit: 'min', text: (d) => 'Полетай 10 минут на самолёте ' + planeOf(d.ac).short, init: (d) => { const pick = ['an2', 'shmel', 'strizh'].find((k) => AIRCRAFT[k] && Save.hasPlane(k)); d.ac = pick || 'c172'; } },
    { id: 'mission1', icon: '🚩', goal: 1, coins: 30, text: () => 'Выполни любую миссию' },
    { id: 'stars3', icon: '⭐', goal: 1, coins: 60, text: () => 'Получи три звезды за миссию' },
    { id: 'center', icon: '🎯', goal: 1, coins: 50, text: () => 'Сядь по центру полосы: не дальше 3 метров от середины' },
    { id: 'night', icon: '🌙', goal: 120, coins: 40, unit: 'min', text: () => 'Полетай 2 минуты ночью' },
    { id: 'city', icon: '🛂', goal: 1, coins: 50, text: (d) => 'Посади самолёт в городе ' + cityOf(d.city).name, init: (d, p, n) => { const l = flyableCities(); d.city = l.length ? l[n % l.length] : 'moscow'; } },
    { id: 'alt', icon: '🏔', goal: 1, coins: 30, text: () => 'Поднимись выше 5000 футов' },
    { id: 'photo', icon: '📷', goal: 1, coins: 30, text: () => 'Сделай снимок в фоторежиме (клавиша O в полёте)' },
    { id: 'rate4', icon: '🏅', goal: 1, coins: 50, text: () => 'Получи за посадку 4 самолётика или больше' },
    { id: 'air5', icon: '☁️', goal: 300, coins: 30, unit: 'min', text: () => 'Проведи в воздухе 5 минут' },
  ];
  const Daily = {
    /* задание на сегодня (создаётся при первом обращении за день) */
    get(p) {
      p = p || Save.current(); const x = X(p); if (!x) return null;
      const today = dayKey(), n = dayNo();
      let d = x.daily;
      if (d.day !== today || !TASKS.some((t) => t.id === d.id)) {
        const keep = d.lastNo && (n - d.lastNo) <= 1;      // серия живёт, если вчера или сегодня задание было выполнено
        const t = TASKS[((n * 7) % TASKS.length + TASKS.length) % TASKS.length];
        d = x.daily = { day: today, id: t.id, prog: 0, done: false, streak: keep ? (d.streak || 0) : 0, last: d.last || '', lastNo: d.lastNo || 0 };
        if (t.init) t.init(d, p, n);
      }
      return d;
    },
    task(d) { return TASKS.find((t) => t.id === d.id) || TASKS[0]; },
    bump(d, v, absolute) {
      if (!d || d.done) return;
      const t = this.task(d);
      d.prog = Math.min(t.goal, absolute ? Math.max(d.prog || 0, v) : (d.prog || 0) + v);
      if (d.prog >= t.goal) this.complete(d, t);
    },
    complete(d, t) {
      const p = Save.current(), x = X(p), n = dayNo();
      d.done = true;
      d.streak = (d.lastNo && n - d.lastNo === 1 ? (d.streak || 0) : 0) + 1;
      d.last = d.day; d.lastNo = n;
      d.bonus = Math.min(d.streak - 1, 5) * 5;
      p.coins = (p.coins || 0) + t.coins + d.bonus;
      add(x, 'dailyDone'); x.cnt.streakMax = Math.max(cnt(x, 'streakMax'), d.streak);
      Save.persist();
      say('☀️ Задание дня выполнено! +' + (t.coins + d.bonus) + ' 🪙' + (d.streak > 1 ? ' · ' + d.streak + ' ' + plural(d.streak, 'день', 'дня', 'дней') + ' подряд' : ''));
      setTimeout(checkAchievements, 3000);
    },
    /* события из игры */
    event(type, a) {
      const p = Save.current(); if (!p) return;
      const d = this.get(p); if (!d || d.done) return;
      const id = d.id;
      if (type === 'land' && a.onRunway) {
        if (id === 'soft' && a.fpm < 200) this.bump(d, 1);
        if (id === 'land3') this.bump(d, 1);
        if (id === 'center' && a.cross <= 3) this.bump(d, 1);
        if (id === 'city' && a.city === d.city) this.bump(d, 1);
        if (id === 'rate4' && a.stars >= 4) this.bump(d, 1);
      }
      if (type === 'lm' && id === 'lm3') { d.seen = d.seen || []; if (!d.seen.includes(a)) { d.seen.push(a); this.bump(d, d.seen.length, true); } }
      if (type === 'arrive' && id === 'intl' && a.intl) this.bump(d, 1);
      if (type === 'mission' && a.success) { if (id === 'mission1') this.bump(d, 1); if (id === 'stars3' && a.stars >= 3) this.bump(d, 1); }
      if (type === 'air') {                     // a: { dt, ac, night, altFt }
        if (id === 'flyac' && a.ac === d.ac) this.bump(d, a.dt);
        if (id === 'air5') this.bump(d, a.dt);
        if (id === 'night' && a.night) this.bump(d, a.dt);
        if (id === 'alt' && a.altFt >= 5000) this.bump(d, 1);
      }
      if (type === 'photo' && id === 'photo') this.bump(d, 1);
      if (type === 'quiz' && id === 'quiz5') this.bump(d, ((p.quiz && p.quiz.solved) || 0) - (d.base || 0), true);
    },
    progText(d) {
      const t = this.task(d);
      if (t.unit === 'min') return Math.floor((d.prog || 0) / 60) + ' из ' + Math.round(t.goal / 60) + ' мин';
      return Math.floor(d.prog || 0) + ' из ' + t.goal;
    },
    cardHtml(d) {
      const t = this.task(d), k = Math.round(clamp((d.prog || 0) / t.goal, 0, 1) * 100);
      const streak = d.streak > 0 && (d.done || dayNo() - (d.lastNo || 0) <= 1) ? `<span class="x-streak" title="Дней подряд">🔥 ${d.streak} ${plural(d.streak, 'день', 'дня', 'дней')} подряд</span>` : '';
      return `<button class="x-daily ${d.done ? 'done' : ''}" id="x-daily" title="Задание дня">
        <span class="x-d-ic" aria-hidden="true">${d.done ? '✅' : t.icon}</span>
        <span class="x-d-main"><small>ЗАДАНИЕ ДНЯ ${streak}</small><b>${esc(t.text(d))}</b>
          <span class="x-d-prog"><span class="pbar"><i style="width:${k}%"></i></span><em>${d.done ? 'Выполнено!' : this.progText(d)}</em></span></span>
        <span class="x-d-coin">${d.done ? '✔' : '+' + t.coins}<small>🪙</small></span>
      </button>`;
    },
    /* одна строка для главного экрана: значок, задание, прогресс, награда */
    lineHtml(d) {
      const t = this.task(d), k = Math.round(clamp((d.prog || 0) / t.goal, 0, 1) * 100);
      const streak = d.streak > 0 && (d.done || dayNo() - (d.lastNo || 0) <= 1) ? ' · 🔥 ' + d.streak : '';
      return `<button class="x-daily line ${d.done ? 'done' : ''}" id="x-daily" title="Задание дня: ${esc(t.text(d))}">
        <span class="x-d-ic" aria-hidden="true">${d.done ? '✅' : t.icon}</span>
        <span class="x-d-main"><small>ЗАДАНИЕ ДНЯ${streak}</small><b>${esc(t.text(d))}</b></span>
        <span class="x-d-side"><em>${d.done ? 'Готово!' : this.progText(d)}</em><span class="pbar"><i style="width:${k}%"></i></span></span>
        <span class="x-d-coin">${d.done ? '✔' : '+' + t.coins}<small>🪙</small></span>
      </button>`;
    },
    dialog(ui, d) {
      const t = this.task(d);
      const m = ui.modal(`<h2>☀️ Задание дня</h2>
        <p style="font-size:17px;font-weight:700">${t.icon} ${esc(t.text(d))}</p>
        <p>${d.done ? 'Сегодня задание уже выполнено. Завтра будет новое!' : 'Сейчас: ' + this.progText(d) + '. Награда: ' + t.coins + ' 🪙. Каждый день — новое задание.'}</p>
        <p class="hint">${d.streak > 0 ? '🔥 Заданий подряд: ' + d.streak + '. ' : ''}Выполняй задания каждый день — за серию дают больше монет (до +25 🪙).</p>
        <div class="dlg-actions"><button class="btn" data-x="ach">🏅 Все достижения</button><button class="btn primary" data-close>Понятно</button></div>`, 'small');
      const b = $('[data-x="ach"]', m.el); if (b) b.onclick = () => { m.close(); if (ui.showPilot) ui.showPilot('ach'); else showAchievements(ui); };
    },
  };

  /* =====================================================================
     ДОСТИЖЕНИЯ
     ===================================================================== */
  function facts(p) {
    const x = X(p), L = p.log || {}, s = passportStats(p);
    const done = (id) => !!(p.missions && p.missions[id] && p.missions[id].done);
    const all = typeof MISSIONS !== 'undefined' ? MISSIONS : [];
    const ch1 = all.filter((m) => m.chapter === 1);
    return {
      flights: L.flights || 0, seconds: L.seconds || 0, landings: Math.max(L.landings || 0, cnt(x, 'landN')),
      soft: cnt(x, 'soft'), five: cnt(x, 'five'), center: cnt(x, 'center'),
      cities: s.got.length, citiesAll: s.list.length || 10, countries: s.countries,
      intl: cnt(x, 'intl'), ocean: cnt(x, 'ocean'), km: cnt(x, 'km'), nightSec: cnt(x, 'nightSec'),
      quiz: (p.quiz && p.quiz.solved) || 0, stars: Save.starsOf(p),
      missions: all.filter((m) => done(m.id)).length, missionsAll: all.length || 1,
      ch1: ch1.filter((m) => done(m.id)).length, ch1All: ch1.length || 1,
      types: Object.keys(L.byAircraft || {}).filter((k) => L.byAircraft[k] > 0).length,
      photos: cnt(x, 'photos'), streak: cnt(x, 'streakMax'), lm: Object.keys(x.lm).length,
    };
  }
  /* [id, значок, название, описание, монеты, сколько сейчас(f), сколько нужно(f), единица] */
  const ACH = [
    ['first', '🛫', 'Первый полёт', 'Соверши первый полёт', 20, (f) => f.flights, () => 1],
    ['land1', '🛬', 'С прибытием!', 'Посади самолёт на полосу', 20, (f) => f.landings, () => 1],
    ['land10', '🛬', 'Десять посадок', 'Посади самолёт 10 раз', 50, (f) => f.landings, () => 10],
    ['land50', '👨‍✈️', 'Опытный пилот', 'Посади самолёт 50 раз', 150, (f) => f.landings, () => 50],
    ['soft1', '🪶', 'Как пёрышко', 'Сядь мягче 200 фут/мин', 30, (f) => f.soft, () => 1],
    ['soft10', '🧈', 'Как по маслу', 'Сделай 10 мягких посадок', 100, (f) => f.soft, () => 10],
    ['five', '🏆', 'Пять самолётиков', 'Получи за посадку высшую оценку', 60, (f) => f.five, () => 1],
    ['center', '🎯', 'Снайпер', 'Сядь ближе 1 метра от середины полосы', 50, (f) => f.center, () => 1],
    ['stamp1', '🛂', 'Первый штамп', 'Получи штамп в паспорт', 20, (f) => f.cities, () => 1],
    ['countries5', '🗺', 'Путешественник', 'Побывай в 5 странах', 80, (f) => f.countries, () => 5],
    ['cities', '🌐', 'Вокруг света', 'Собери штампы всех городов', 200, (f) => f.cities, (f) => f.citiesAll],
    ['intl', '✈️', 'За границу', 'Перелети из одной страны в другую', 40, (f) => f.intl, () => 1],
    ['ocean', '🌊', 'Через океан', 'Перелети через океан', 80, (f) => f.ocean, () => 1],
    ['km', '🧭', '10 000 километров', 'Пролети между городами 10 000 км', 100, (f) => f.km, () => 10000],
    ['night', '🌙', 'Ночной полёт', 'Полетай ночью 2 минуты', 40, (f) => f.nightSec, () => 120, 'min'],
    ['hour', '⏱', 'Час в небе', 'Проведи в полётах один час', 60, (f) => f.seconds, () => 3600, 'min'],
    ['quiz10', '🧩', 'Сообразительный', 'Реши 10 задачек', 30, (f) => f.quiz, () => 10],
    ['quiz100', '🧠', 'Сто задачек', 'Реши 100 задачек', 150, (f) => f.quiz, () => 100],
    ['ch1', '📘', 'Первая глава', 'Пройди все миссии первой главы', 50, (f) => f.ch1, (f) => f.ch1All],
    ['stars30', '⭐', 'Звёздный пилот', 'Собери 30 звёзд за миссии', 80, (f) => f.stars, () => 30],
    ['all', '👑', 'Все главы', 'Пройди все миссии игры', 300, (f) => f.missions, (f) => f.missionsAll],
    ['types5', '🛩', 'Лётчик-испытатель', 'Полетай на 5 разных самолётах', 60, (f) => f.types, () => 5],
    ['lm10', '🏛', 'Экскурсовод', 'Пролети рядом с 10 достопримечательностями', 60, (f) => f.lm, () => 10],
    ['photo', '📷', 'Фотограф', 'Сделай снимок в фоторежиме', 20, (f) => f.photos, () => 1],
    ['streak3', '🔥', 'Три дня подряд', 'Выполни задание дня 3 дня подряд', 60, (f) => f.streak, () => 3],
  ];

  /* проверяем условия по данным профиля; монеты за каждое достижение — один раз */
  function checkAchievements(quiet) {
    const p = Save.current(); if (!p) return [];
    const x = X(p), f = facts(p), got = [];
    for (const a of ACH) {
      if (x.ach[a[0]]) continue;
      if (a[5](f) >= a[6](f)) { x.ach[a[0]] = Date.now(); p.coins = (p.coins || 0) + a[4]; got.push(a); }
    }
    if (got.length) {
      Save.persist();
      Extras.fresh = (Extras.fresh || []).concat(got.map((a) => a[0]));
      if (quiet === true) Extras.unsaid = (Extras.unsaid || []).concat(got);
      else say(achText(got));
    }
    return got;
  }
  const achText = (got) => { const sum = got.reduce((s, a) => s + a[4], 0); return got.length === 1 ? '🏅 Достижение «' + got[0][2] + '»! +' + sum + ' 🪙' : '🏅 Новых достижений: ' + got.length + '! +' + sum + ' 🪙'; };
  /* рассказать в меню о достижениях, полученных «молча» (в конце миссии, при открытии главного экрана) */
  function announce(ui) {
    const got = Extras.unsaid || [];
    Extras.unsaid = [];
    if (got.length && ui) setTimeout(() => ui.toastMenu(achText(got)), 1200);
  }

  function showAchievements(ui) {
    ui = ui || (G() && G().ui); if (!ui) return;
    const p = Save.current(); if (!p) return;
    ui.showUI(true);
    checkAchievements(true);
    const x = X(p), f = facts(p), fresh = Extras.fresh || [];
    Extras.fresh = []; Extras.unsaid = [];
    const val = (v, unit) => (unit === 'min' ? Math.floor(v / 60) : num(v));
    const cards = ACH.map((a) => {
      const got = !!x.ach[a[0]], need = a[6](f), cur = Math.min(a[5](f), need);
      return `<div class="x-ach ${got ? 'got' : ''} ${fresh.includes(a[0]) ? 'fresh' : ''}">
        <div class="x-medal" aria-hidden="true"><span>${got ? a[1] : '🔒'}</span></div>
        <div class="x-ach-main"><b>${esc(a[2])}</b><small>${esc(a[3])}</small>
          ${got ? `<em>Получено ${fmtDate(x.ach[a[0]])}</em>` : `<span class="x-d-prog"><span class="pbar"><i style="width:${Math.round(cur / need * 100)}%"></i></span><em>${val(cur, a[7])} из ${val(need, a[7])}${a[7] === 'min' ? ' мин' : ''}</em></span>`}
        </div>
        <div class="x-ach-coin">${got ? '✔' : '+' + a[4]}<small>🪙</small></div>
      </div>`;
    }).join('');
    const n = ACH.filter((a) => x.ach[a[0]]).length;
    const best = (typeof AIRCRAFT_ORDER !== 'undefined' ? AIRCRAFT_ORDER : Object.keys(x.land)).filter((k) => x.land[k]);
    const d = Daily.get(p);
    pilotPage(ui, 'ach', {
      title: 'Достижения', cls: 'x-ach-screen', kicker: 'Получено ' + n + ' из ' + ACH.length,
      body: `
        <div class="x-ach-top">
          <div class="x-ach-meter"><span>Медалей <b>${n}</b> из ${ACH.length}</span><div class="pbar big"><i style="width:${Math.round(n / ACH.length * 100)}%"></i></div></div>
          ${d ? Daily.cardHtml(d) : ''}
        </div>
        <div class="x-ach-grid">${cards}</div>
        <section class="panel x-best"><h3>Лучшие посадки по самолётам</h3>
          ${best.length ? `<table class="log-table"><thead><tr><th>Самолёт</th><th>Оценка</th><th>Касание</th><th>От середины</th><th>Город</th></tr></thead><tbody>${best.map((k) => { const b = x.land[k]; return `<tr><td>${esc(planeOf(k).short)}</td><td>${planes(b.stars || 1)}</td><td class="mono">${b.fpm} фут/мин</td><td class="mono">${dec(b.cross || 0)} м</td><td>${esc(cityOf(b.city).flag || '')} ${esc(cityOf(b.city).name)}</td></tr>`; }).join('')}</tbody></table>` : '<p class="empty">Посади самолёт на полосу — и здесь появится твой рекорд.</p>'}
        </section>`,
    });
    const dc = $('#x-daily'); if (dc && d) dc.onclick = () => Daily.dialog(ui, d);
  }

  /* =====================================================================
     ФОТОРЕЖИМ
     ===================================================================== */
  const TIMES = [[0, 'Ночь'], [5.5, 'Рассвет'], [7.5, 'Утро'], [11, 'День'], [15.5, 'Вечер'], [17, 'Закат'], [18.5, 'Ночь']];   // в игре солнце встаёт в 6 и садится в 18
  const timeName = (h) => { let n = TIMES[0][1]; for (const [t, name] of TIMES) if (h >= t) n = name; return n; };
  const Photo = {
    on: false,
    can() { const g = G(); return !!(g && g.flying && g.ac && g.world && !g.transit && !g.picker && !(g.quiz && g.quiz.open) && !g.endPending); },
    enter(fromPause) {
      const g = G();
      if (this.on || !this.can()) return false;
      if (!fromPause && g.paused) return false;
      const cam = g.camera;
      this.st = { fromPause: !!fromPause, mode: cam.mode, yaw: cam.orbitYaw, pitch: cam.orbitPitch, zoom: cam.zoom, hours: g.world.hours, changed: false };
      this.on = true;
      g.paused = true;
      g.ui.showPause(false); g.ui.toggleHelp(false); g.ui.toggleMap(false);
      try { Save.gameplay(false); } catch (e) { /* нет SDK */ }
      if (cam.mode !== 'chase') { cam.mode = 'chase'; cam.smoothPos.set(0, 0, 0); g.onViewChange(); }
      document.body.classList.add('x-photo-mode');
      const bar = document.createElement('div');
      bar.id = 'x-photo';
      bar.innerHTML = `
        <div class="x-ph-top"><b>📷 Фоторежим</b><span>Тяни мышкой или пальцем — камера летает вокруг самолёта. Колёсико — ближе и дальше.</span></div>
        <div class="x-ph-bar">
          <button class="btn small" data-p="out" aria-label="Дальше" title="Дальше">−</button>
          <button class="btn small" data-p="in" aria-label="Ближе" title="Ближе">+</button>
          <label class="x-ph-time"><span>☀️ Время: <b id="x-ph-tl"></b></span><input type="range" id="x-ph-t" min="0" max="23.75" step="0.25" aria-label="Время суток"></label>
          <button class="btn primary" data-p="shot">📷 Сохранить снимок</button>
          <button class="btn" data-p="exit">Назад <kbd>Esc</kbd></button>
        </div>`;
      document.body.appendChild(bar);
      const sl = $('#x-ph-t', bar), lab = $('#x-ph-tl', bar);
      const setLab = (h) => { lab.textContent = timeName(h) + ' · ' + pad2(Math.floor(h)) + ':' + pad2(Math.round((h % 1) * 60)); };
      sl.value = String(Math.round(this.st.hours * 4) / 4); setLab(+sl.value);
      sl.addEventListener('input', () => { const h = +sl.value; try { g.world.setTime(h); this.st.changed = true; } catch (e) { /* мир не готов */ } setLab(h); });
      bar.addEventListener('click', (e) => {
        const b = e.target.closest('[data-p]'); if (!b) return;
        const a = b.dataset.p;
        if (a === 'in') cam.zoom = clamp(cam.zoom * 0.8, 0.35, 4);
        if (a === 'out') cam.zoom = clamp(cam.zoom * 1.25, 0.35, 4);
        if (a === 'shot') this.save();
        if (a === 'exit') this.exit();
      });
      this.bar = bar;
      return true;
    },
    exit() {
      const g = G();
      if (!this.on) return;
      this.on = false;
      const s = this.st, cam = g.camera;
      if (this.bar) this.bar.remove();
      this.bar = null;
      document.body.classList.remove('x-photo-mode');
      if (g.world && s.changed) { try { g.world.setTime(s.hours); } catch (e) { /* мир сменился */ } }
      cam.orbitYaw = s.yaw; cam.orbitPitch = s.pitch; cam.zoom = s.zoom;
      if (cam.mode !== s.mode) { cam.mode = s.mode; g.onViewChange(); }
      if (!g.flying) { g.paused = false; return; }
      if (s.fromPause) { g.ui.showPause(true); return; }      // вошли из паузы — в паузу и возвращаемся
      g.paused = false; g.last = performance.now();
      try { Save.gameplay(true); } catch (e) { /* нет SDK */ }
    },
    /* Снимок: рисуем кадр и сразу, в том же такте, копируем его на обычный холст (буфер WebGL между кадрами не хранится). */
    capture() {
      const g = G();
      if (!g || !g.world || !g.ac) return Promise.resolve(null);
      const R = g.renderer, src = R.domElement;
      /* на слабых компьютерах игра уменьшает разрешение — для снимка на один кадр возвращаем полное */
      const pr = R.getPixelRatio(), want = clamp(window.devicePixelRatio || 1, 1, 2);
      const c = document.createElement('canvas');
      const x = c.getContext('2d');
      try {
        if (want > pr + 0.01) { R.setPixelRatio(want); R.setSize(window.innerWidth, window.innerHeight, false); }
        R.render(g.scene, g.cam);
        c.width = src.width; c.height = src.height;
        x.drawImage(src, 0, 0);
      } finally {
        if (R.getPixelRatio() !== pr) { R.setPixelRatio(pr); R.setSize(window.innerWidth, window.innerHeight, false); R.render(g.scene, g.cam); }
      }
      const W = c.width, H = c.height, u = Math.max(12, Math.round(H / 36));
      const text = 'Над городом · ' + cityOf(g.world.cityId).name + ' · ' + (planeOf(g.ac.def.id).name || planeOf(g.ac.def.id).short);
      const grad = x.createLinearGradient(0, H - u * 3.4, 0, H);
      grad.addColorStop(0, 'rgba(7,16,34,0)'); grad.addColorStop(1, 'rgba(7,16,34,0.72)');
      x.fillStyle = grad; x.fillRect(0, H - u * 3.4, W, u * 3.4);
      x.font = '700 ' + u + 'px ui-rounded, "Segoe UI", system-ui, Arial, sans-serif';
      x.textBaseline = 'alphabetic'; x.textAlign = 'left';
      x.fillStyle = '#ffb23e'; x.fillText('✈', u, H - u * 0.9);
      x.fillStyle = '#fff'; x.fillText(text, u * 2.5, H - u * 0.9);
      this.lastCanvas = c;
      return new Promise((res) => { try { c.toBlob((b) => res(b), 'image/png'); } catch (e) { res(null); } });
    },
    async save() {
      const g = G();
      const blob = await this.capture();
      if (!blob || !blob.size) { g.ui.toastMenu('Не получилось сохранить снимок'); return null; }
      const d = new Date();
      const name = 'nad-gorodom-' + g.world.cityId + '-' + dayKey(d) + '-' + pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds()) + '.png';
      try {
        const url = URL.createObjectURL(blob), a = document.createElement('a');
        a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      } catch (e) { /* браузер не дал скачать */ }
      const fl = document.createElement('div'); fl.className = 'x-ph-flash'; document.body.appendChild(fl); setTimeout(() => fl.remove(), 450);
      const x = X(); if (x) { add(x, 'photos'); Daily.event('photo'); Save.persist(); }
      g.ui.toastMenu('📷 Снимок сохранён в папку «Загрузки»');
      setTimeout(checkAchievements, 3000);
      return blob;
    },
  };

  /* клавиши: O — фоторежим; в самом фоторежиме игра других клавиш не видит */
  window.addEventListener('keydown', (e) => {
    const tag = e.target && e.target.tagName;
    if (Photo.on) {
      if (e.code === 'Escape' || e.code === 'KeyO' || e.code === 'KeyP') { if (!e.repeat) Photo.exit(); e.preventDefault(); }
      else if (tag === 'INPUT' || tag === 'BUTTON') { /* ползунок времени и кнопки работают как обычно */ }
      else if (e.code === 'Enter' || e.code === 'Space') { if (!e.repeat) Photo.save(); e.preventDefault(); }
      e.stopImmediatePropagation();
      return;
    }
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.code !== 'KeyO' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const g = G();
    if (!g || !g.flying || g.paused) return;
    if (!$('#help').classList.contains('hidden') || !$('#map').classList.contains('hidden')) return;
    if (Photo.can()) Photo.enter(false);
  }, true);

  /* =====================================================================
     СЛЕЖЕНИЕ ЗА ПОЛЁТОМ
     ===================================================================== */
  const T = { ac: null, td: null, pending: false, gmax: 1, bounced: false, acc: 0, air: 0, night: 0, save: 0, world: null, lm: [] };
  let lastT = 0;
  function tick(t) {
    requestAnimationFrame(tick);
    let dt = (t - lastT) / 1000; lastT = t;
    if (!(dt > 0) || dt > 0.1) dt = 0.1;
    const g = G();
    if (!g || !g.flying || g.paused || !g.ac || !g.world || g.transit) return;
    const ac = g.ac;
    if (T.ac !== ac) { T.ac = ac; T.td = ac.lastTouchdown; T.pending = false; T.bounced = false; }
    if (T.world !== g.world) {
      T.world = g.world; T.lm = [];
      const L = (typeof LANDMARKS !== 'undefined' && LANDMARKS[g.world.cityId]) || {};
      for (const [k, l] of Object.entries(L)) { try { const q = g.world.project(l.lat, l.lon); T.lm.push({ k: g.world.cityId + ':' + k, name: l.name, x: q.x, z: q.z }); } catch (e) { /* точка вне карты */ } }
    }
    /* --- касание --- */
    const td = ac.lastTouchdown;
    if (td !== T.td) {
      T.td = td;
      T.pending = false;
      if (td && !ac.crashed && ac.stats && ac.stats.airTime > 5) { T.pending = true; T.gmax = ac.gload || 1; }
    }
    if (T.pending) {
      if (ac.time - T.td.t < 1.2) T.gmax = Math.max(T.gmax, ac.gload || 1);
      if (ac.crashed || ac.ditched) { T.pending = false; T.bounced = false; }
      else if (!ac.onGround && ac.agl > 2) { T.pending = false; T.bounced = true; }           // «козёл»: ждём следующего касания
      else if (ac.onGround && ac.time - T.td.t >= 1.2) {
        T.pending = false;
        const st = g.mission && g.mission.cur && g.mission.cur.kind === 'land' ? g.mission.cur : null;
        const r = rateLanding(T.td, { gmax: T.gmax, bounced: T.bounced, end: st && st._e, tdzMax: st && st.tdzMax, world: g.world, hdg: ac.headingTrue, ac: ac.def.id, city: g.world.cityId, night: (g.world.night || 0) > 0.5 });
        T.bounced = false;
        r.cfg = g.cfg && (g.cfg._origin || g.cfg);
        onLanding(r);
      }
    }
    /* --- время в воздухе, ночь, высота, достопримечательности: раз в секунду --- */
    if (!ac.onGround && !ac.crashed) { T.air += dt; if ((g.world.night || 0) > 0.5) T.night += dt; }
    T.acc += dt;
    if (T.acc < 1) return;
    T.acc = 0;
    const p = Save.current(), x = X(p); if (!x) return;
    if (T.air > 0) {
      const night = T.night >= T.air * 0.5;
      if (night) add(x, 'nightSec', T.air);
      Daily.event('air', { dt: T.air, ac: ac.def.id, night, altFt: ac.altFt });
      T.air = 0; T.night = 0;
      for (const l of T.lm) {
        if (Math.hypot(l.x - ac.p.x, l.z - ac.p.z) > 700) continue;
        if (!x.lm[l.k]) { x.lm[l.k] = 1; g.flash('📍 Рядом: ' + l.name); }
        Daily.event('lm', l.k);
      }
    }
    Daily.event('quiz');
    T.save += 1;
    if (T.save >= 20) { T.save = 0; Save.persist(); checkAchievements(); }
  }
  requestAnimationFrame(tick);

  /* перелёт между городами: километры, страны, океан */
  window.addEventListener('ng:arrive', (e) => {
    const d = e.detail || {}, x = X(); if (!x || !d.from || !d.to) return;
    const km = distKm(d.from, d.to);
    const intl = !!cityOf(d.from).country && cityOf(d.from).country !== cityOf(d.to).country;
    add(x, 'km', Math.round(km)); add(x, 'routes');
    if (intl) add(x, 'intl');
    if (region(d.from) !== region(d.to)) add(x, 'ocean');
    Daily.event('arrive', { intl, km });
    Save.persist();
    setTimeout(checkAchievements, 5000);
  });

  /* найденная пасхалка: detail — { id } или строка id; список всех — window.EasterEggs */
  window.addEventListener('ng:egg', (e) => {
    const d = e.detail, id = d && typeof d === 'object' ? d.id : d;
    const x = X(); if (!x || !id) return;
    if (!x.eggs[id]) { x.eggs[id] = Date.now(); add(x, 'eggs'); Save.persist(); }
  });

  /* =====================================================================
     ПОДКЛЮЧЕНИЕ К ИГРЕ
     ===================================================================== */
  if (window.Game && Game.prototype.onMissionEnd) {
    const orig = Game.prototype.onMissionEnd;
    Game.prototype.onMissionEnd = function (res) {
      const first = !this.endPending;
      const r = orig.apply(this, arguments);
      if (first) { try { Daily.event('mission', res || {}); Save.persist(); checkAchievements(true); } catch (e) { console.warn('extras: конец миссии', e); } }
      return r;
    };
  }
  if (window.UI) {

    const home = UI.prototype.showHome;
    UI.prototype.showHome = function () {
      const p = Save.current();
      if (p) { try { Daily.event('quiz'); checkAchievements(true); } catch (e) { console.warn('extras: достижения', e); } }
      const r = home.apply(this, arguments);
      try {
        const box = $('#screens #home-notes') || $('#screens .home-next'), d = p && Daily.get(p);
        if (box && d) {
          box.insertAdjacentHTML('afterbegin', box.id === 'home-notes' ? Daily.lineHtml(d) : Daily.cardHtml(d));
          $('#x-daily', box).onclick = () => Daily.dialog(this, d);
        }
        announce(this);
      } catch (e) { console.warn('extras: задание дня', e); }
      return r;
    };

    /* разбор полёта: добавляем оценку последней посадки (если она была в этом полёте) */
    const debrief = UI.prototype.debrief;
    UI.prototype.debrief = function (m, res) {
      const r = debrief.apply(this, arguments);
      try {
        const c = $('#x-land'); if (c) c.classList.remove('show');
        const L = Extras.last, cfg = this.g.cfg && (this.g.cfg._origin || this.g.cfg);
        const card = $('#screens .db-card');
        if (card && L && L.cfg === cfg && res && res.success && Date.now() - L.t < 120000) {
          const el = document.createElement('div');
          el.className = 'x-land inline show';
          el.innerHTML = ratingHtml(L, { tip: false });
          const old = $('.db-landing', card); if (old) old.remove();
          const before = $('.final-text', card) || $('.db-rewards', card);
          if (before) card.insertBefore(el, before); else card.appendChild(el);
        }
        announce(this);
      } catch (e) { console.warn('extras: разбор', e); }
      return r;
    };
  }

  /* кнопки фоторежима: в верхней строке полёта и в меню паузы */
  window.addEventListener('DOMContentLoaded', () => {
    const tb = $('#topbar');
    if (tb) {
      const b = document.createElement('button');
      b.className = 'tb'; b.title = 'Фоторежим (O)'; b.innerHTML = '📷 <span>Фото</span> <kbd>O</kbd>';
      b.addEventListener('click', (e) => { e.stopPropagation(); b.blur(); Photo.enter(false); });
      tb.insertBefore(b, tb.querySelector('.pause-btn'));
    }
    const pm = $('#pause .modal');
    if (pm && !pm.querySelector('[data-act="photo"]')) {
      const b = document.createElement('button');
      b.className = 'btn'; b.textContent = '📷 Фоторежим';
      b.addEventListener('click', (e) => { e.stopPropagation(); if (!Photo.enter(true)) { const g = G(); if (g) g.ui.toastMenu('Сейчас фоторежим недоступен'); } });
      pm.insertBefore(b, pm.querySelector('[data-act="restart"]'));
    }
  });

  const Extras = {
    last: null, fresh: [], unsaid: [],
    showPassport, showAchievements, checkAchievements, rateLanding, onLanding, giveStamp, stampHtml, ratingHtml,
    daily: Daily, photo: Photo, tasks: TASKS, achievements: ACH, data: X,
  };
  window.Extras = Extras;
})();
