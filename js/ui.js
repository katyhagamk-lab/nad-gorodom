/* Над городом — интерфейс: вход, главный экран с глобусом, карта миссий, брифинг, разбор полёта,
   ангар, свободный полёт и перелёты, журнал, профиль и код пилота, настройки, HUD.
   Стиль «Ночной перрон»: тёмно-синее небо, тёплые огни полосы, бумажные посадочные талоны и табло вылетов. */
'use strict';

(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const stars = (n, max = 3) => Array.from({ length: max }, (_, i) => `<span class="${i < n ? '' : 'off'}">★</span>`).join('');
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const num = (n) => Math.round(n).toLocaleString('ru-RU');
  const reduced = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const PLANE = '<svg class="ic-plane" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z"/></svg>';
  const LOGO = `<span class="logo-mark">${PLANE}</span><span>НАД <em>ГОРОДОМ</em></span>`;
  const CITY_CODE = { moscow: 'MOW', nyc: 'NYC', spb: 'LED', paris: 'PAR', london: 'LON', tokyo: 'TYO' };
  const cityOf = (id) => CITIES[id] || { id, name: id || '—', flag: '🏙', country: '', sub: '', blurb: '' };
  const cityCode = (id) => (CITIES[id] && CITIES[id].code) || CITY_CODE[id] || String(id || '').slice(0, 3).toUpperCase();
  const planeOf = (id) => AIRCRAFT[id] || AIRCRAFT.c172;
  const chapterOf = (m) => CHAPTERS.find((c) => c.id === m.chapter) || { id: m.chapter, title: 'Глава ' + m.chapter, sub: '', rank: null };
  const flyable = (c) => !!(CITIES[c] && (CITIES[c].files || (window.CITY_MAPS && CITY_MAPS[c])));
  const cityList = () => CITY_ORDER.filter((c) => CITIES[c]);
  const distKm = (a, b) => {
    const A = CITIES[a], B = CITIES[b]; if (!A || !B || A.lat === undefined || B.lat === undefined) return 0;
    const dl = (B.lat - A.lat) * DEG, dn = (B.lon - A.lon) * DEG;
    const h = Math.sin(dl / 2) ** 2 + Math.cos(A.lat * DEG) * Math.cos(B.lat * DEG) * Math.sin(dn / 2) ** 2;
    return 6371 * 2 * Math.asin(Math.sqrt(h));
  };
  const cruiseKmh = (d) => (d.real && d.real.cruiseKmh) || Math.round(((d.v && d.v.cruise) || 110) * 1.852);
  const durText = (hours) => { const h = Math.floor(hours), m = Math.round((hours - h) * 60); return h ? `${h} ч ${m} мин` : `${m} мин`; };
  const avatar = (p, cls = '') => `<span class="avatar ${cls}" style="background:${esc(p.color)}">${p.avatar ? esc(p.avatar) : esc((p.name[0] || 'П').toUpperCase())}</span>`;

  /* реальные данные для двух старых самолётов, если модуль флота их не добавил */
  const REAL_BUILTIN = {
    c172: { maker: 'Cessna', country: 'США', year: 1955, seats: 4, rangeKm: 1185, cruiseKmh: 226, lengthM: 8.3, spanM: 11, fact: 'Самый массовый самолёт в истории: построено больше 44 тысяч штук. На нём учится летать почти каждый пилот.' },
    a320: { maker: 'Airbus', country: 'Европа (Франция)', year: 2014, seats: 180, rangeKm: 6300, cruiseKmh: 833, lengthM: 37.6, spanM: 35.8, fact: 'Первый пассажирский лайнер, которым управляют не штурвалом, а боковой ручкой, похожей на джойстик.' },
  };
  const realOf = (d) => d.real || REAL_BUILTIN[d.id] || null;
  const GROUPS = [['train', 'Учебные и лёгкие', '🎓'], ['soviet', 'Советские и российские', '⭐'], ['liner', 'Зарубежные лайнеры', '🌍'], ['fantasy', 'Фантастические', '🚀']];
  const groupOf = (d) => {
    if (d.group && GROUPS.some((g) => g[0] === d.group)) return d.group;
    const r = realOf(d);
    if (!r || d.space) return 'fantasy';
    if (/ссср|росси|совет/i.test(r.country || '')) return 'soviet';
    if ((r.seats || 0) <= 12) return 'train';
    return 'liner';
  };

  const TIPS = [
    'Узел — это морская миля в час. 1 узел — примерно 1,85 км/ч. А фут — около 30 сантиметров. Так считают пилоты всего мира.',
    'Газ решает, летит самолёт вверх или вниз. Штурвал решает, быстро или медленно. Запомни — и летать станет проще.',
    'Садишься — смотри на огни слева от полосы. Два белых и два красных значит: ты снижаешься правильно.',
    'Дома и улицы в игре настоящие. Высоты небоскрёбов такие же, как в жизни.',
    'В кабине наведи мышку на любой прибор — он расскажет, что показывает.',
    'Над рекой Гудзон маленькие самолёты летают ниже 1300 футов. Это настоящее правило Нью-Йорка.',
    'Большой лайнер не даст себя уронить: компьютеры помогают пилоту. Маленькая Cessna такого не умеет — будь внимателен.',
    'Код пилота переносит весь прогресс на другой компьютер или планшет. Он в кабинете пилота: нажми на своё имя на главном экране.',
  ];
  const WEATHER = { clear: { vis: 35000, cover: 0.15, base: 1800, wind: [0, 0] }, clouds: { vis: 18000, cover: 0.7, base: 1100, wind: [240, 8] }, wind: { vis: 25000, cover: 0.4, base: 1600, wind: [280, 16], gust: 8, turb: 0.5 }, fog: { vis: 2500, cover: 0.9, base: 300, wind: [180, 4] } };
  const TIMES = [[7, 'Рассвет', '🌅'], [12, 'День', '☀️'], [18.6, 'Закат', '🌇'], [22, 'Ночь', '🌙']];
  const WX = [['clear', 'Ясно', '☀️'], ['clouds', 'Облачно', '☁️'], ['wind', 'Ветрено', '💨'], ['fog', 'Туман', '🌫']];
  const STARTS = {
    nyc: [['KLGA:22', 'Ла-Гуардия, полоса 22'], ['KLGA:13', 'Ла-Гуардия, полоса 13'], ['KJFK:4R', 'Кеннеди, полоса 4R'], ['KJFK:31L', 'Кеннеди, полоса 31L'], ['KEWR:4L', 'Ньюарк, полоса 4L'], ['air:hudson', 'В воздухе над Гудзоном'], ['air:liberty', 'В воздухе у Статуи Свободы'], ['final:KLGA:22', 'На посадочной прямой Ла-Гуардии']],
    moscow: [['UUWW:24', 'Внуково, полоса 24'], ['UUWW:6', 'Внуково, полоса 06'], ['UUWW:19', 'Внуково, полоса 19'], ['air:kremlin', 'В воздухе над Кремлём'], ['air:city', 'В воздухе у Москва-Сити'], ['final:UUWW:24', 'На посадочной прямой полосы 24']],
    spb: [['ULLI:28R', 'Пулково, полоса 28R'], ['ULLI:10L', 'Пулково, полоса 10L'], ['air:neva', 'В воздухе над Невой'], ['air:lakhta', 'В воздухе у Лахта-центра'], ['final:ULLI:28R', 'На посадочной прямой 28R']],
    paris: [['LFPO:24', 'Орли, полоса 24'], ['LFPB:7', 'Ле Бурже, полоса 07'], ['air:eiffel', 'В воздухе у Эйфелевой башни'], ['air:seine', 'В воздухе над Сеной'], ['final:LFPO:24', 'На посадочной прямой Орли']],
    london: [['EGLC:27', 'Лондон-Сити, полоса 27'], ['EGLL:27R', 'Хитроу, полоса 27R'], ['air:thames', 'В воздухе над Темзой'], ['air:canary', 'В воздухе у Канэри-Уорф'], ['final:EGLL:27R', 'На посадочной прямой Хитроу']],
    tokyo: [['RJTT:34R', 'Ханэда, полоса 34R'], ['air:tower', 'В воздухе у Токийской телебашни'], ['air:skytree', 'В воздухе у Скайтри'], ['air:bay', 'В воздухе над заливом']],
  };
  const AIR_PTS = { hudson: [40.80, -73.975, 205], liberty: [40.70, -74.03, 200], kremlin: [55.745, 37.58, 70], city: [55.735, 37.505, 60],
    neva: [59.935, 30.25, 70], lakhta: [59.975, 30.12, 80], eiffel: [48.85, 2.27, 60], seine: [48.845, 2.255, 60], thames: [51.49, -0.17, 60], canary: [51.50, -0.06, 90],
    tower: [35.645, 139.73, 30], skytree: [35.69, 139.77, 40], bay: [35.60, 139.80, 340] };
  /* варианты старта для города: готовый список или собранный из данных аэропортов */
  const startsFor = (c) => {
    const map = window.CITY_MAPS && CITY_MAPS[c];
    const aps = map ? (map.airports || []) : [];
    let list = STARTS[c] ? STARTS[c].slice() : [];
    if (map && STARTS[c]) list = list.filter(([v]) => v.startsWith('air') || aps.some((a) => a.icao === v.split(':')[v.startsWith('final') ? 1 : 0]));
    if (!STARTS[c]) {
      aps.slice(0, 3).forEach((a) => (a.runways || []).slice(0, 2).forEach((r) => {
        const end = String(r.ref || '').split('/')[0].trim().replace(/^0+(?=\d)/, '');
        if (end) list.push([a.icao + ':' + end, `${a.name || a.icao}, полоса ${end}`]);
      }));
      if (!list.length) list.push([':', 'Главный аэропорт, с полосы']);
      list.push(['air:center', 'В воздухе над центром города']);
    }
    return list;
  };

  class UI {
    constructor(game) {
      this.g = game;
      game.ui = this;
      this.screens = $('#screens');
      this.hudT = 0;
      this.cleanups = [];
      this.kbd = false;          // последний ввод был с клавиатуры — тогда при смене экрана переносим фокус
      this.buildPause();
      $('#topbar').addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) this.act(b.dataset.act); });
      $('#pause').addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) this.act(b.dataset.act); });
      $('#help').addEventListener('click', (e) => { if (e.target.id === 'help' || e.target.closest('[data-close]')) this.toggleHelp(false); });
      $('#map').addEventListener('click', () => this.toggleMap(false));
      $('#map').addEventListener('wheel', (e) => { this.mapZoom = clamp((this.mapZoom || 1) * (e.deltaY > 0 ? 0.85 : 1.18), 1, 8); this.drawBigMap(); }, { passive: true });
      window.addEventListener('pointerdown', () => { this.kbd = false; }, true);
      /* Esc в меню — «Назад»: закрыть окно, карточку города или вернуться на экран выше. В полёте Esc — пауза (js/game.js). */
      window.addEventListener('keydown', (e) => {
        if (['Tab', 'Enter', 'Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.code)) this.kbd = true;
        if (e.code !== 'Escape') return;
        if (!$('#help').classList.contains('hidden')) { this.toggleHelp(false); e.stopImmediatePropagation(); return; }
        if (!$('#map').classList.contains('hidden')) { this.toggleMap(false); e.stopImmediatePropagation(); return; }
        if (this.g.quiz && this.g.quiz.open) return;
        if ($('#ui').classList.contains('hidden')) return;
        const dlg = $('#ui .ng-modal:last-of-type');
        if (dlg) { if (dlg._close) dlg._close(); e.stopImmediatePropagation(); return; }
        if ($('#home-side.city-open')) { this.homeCities(null); e.stopImmediatePropagation(); return; }
        const back = $('#screens [data-back]');
        if (back) { back.click(); e.stopImmediatePropagation(); }
      }, true);
      const logo = $('#loading .logo'); if (logo) logo.innerHTML = LOGO;
    }

    act(a) {
      const g = this.g;
      if (a === 'view') g.camera.toggle();
      if (a === 'map') this.toggleMap();
      if (a === 'help') this.toggleHelp(true);
      if (a === 'pause') g.togglePause(true);
      if (a === 'resume') g.togglePause(false);
      if (a === 'restart') { g.togglePause(false); g.exitFlight(); g.startFlight(g.cfg); }
      if (a === 'photo') { const P = window.Extras && Extras.photo; if (!P || !P.enter(true)) this.toastMenu('Сейчас фоторежим недоступен'); }
      if (a === 'settings') { this.settingsFromPause = true; $('#pause').classList.add('hidden'); this.showUI(true); this.showSettings(); }
      if (a === 'quit') { g.exitFlight(); this.showUI(true); this.showMenu(); }
    }

    /* меню паузы: главное действие крупно, остальные сеткой, выход отдельно */
    buildPause() {
      const m = $('#pause .modal'); if (!m) return;
      m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-label', 'Пауза');
      m.innerHTML = `
        <h2>⏸ Пауза</h2>
        <p class="muted pause-note">Игра остановлена. Esc — продолжить.</p>
        <button class="btn primary big" data-act="resume">▶ Продолжить полёт</button>
        <div class="pause-grid">
          <button class="btn" data-act="restart"><span aria-hidden="true">↻</span> Начать заново</button>
          ${window.Extras || document.querySelector('script[src*="extras.js"]') ? '<button class="btn" data-act="photo"><span aria-hidden="true">📷</span> Фоторежим</button>' : ''}
          <button class="btn" data-act="help"><span aria-hidden="true">⌨️</span> Клавиши</button>
          <button class="btn" data-act="settings"><span aria-hidden="true">⚙️</span> Настройки</button>
        </div>
        <button class="btn ghost" data-act="quit">Выйти на главный экран</button>`;
    }

    /* ---------- каркас экранов ---------- */
    cleanup() { this.cleanups.splice(0).forEach((f) => { try { f(); } catch (e) { /* модуль уже убран */ } }); }
    show(html, cls = '') {
      this.cleanup();
      this.pageKey = null;
      $$('#ui .ng-modal').forEach((m) => m.remove());
      this.screens.innerHTML = `<div class="screen ${cls}">${html}</div>`;
      this.screens.scrollTop = 0;
      return this.screens.firstChild;
    }
    showUI(on) { $('#ui').classList.toggle('hidden', !on); if (!on) this.cleanup(); }
    wallet() {
      const p = Save.current(); if (!p) return '';
      return `<div class="wallet"><span class="w-coin" title="Монеты — трать в ангаре">🪙 <b>${num(p.coins || 0)}</b></span><span class="w-star" title="Звёзды за миссии">★ <b>${Save.totalStars()}</b></span></div>`;
    }
    /* Обычная страница — одинаковая везде: шапка («Назад» слева, заголовок, справа — кошелёк или своё),
       под шапкой необязательная полоса вкладок, прокручиваемое тело, необязательный низ с кнопками.
       tabs: { items: [[id, значок, подпись, метка?]], on: id, go(id) } */
    page({ title, kicker, back, backLabel, right, body, foot, cls, tabs }) {
      /* фокус с клавиатуры: на новом экране — «Назад» или выбранная вкладка; при перерисовке того же экрана — та же кнопка */
      const key = (cls || '') + '|' + title, same = this.pageKey === key;
      const act = document.activeElement, inTabs = !!(act && act.closest && act.closest('.subnav'));
      const sig = this.kbd && same && !inTabs ? this.focusSig(act) : null;
      const el = this.show(`
        <header class="apron">
          <button class="btn back" data-back><span aria-hidden="true">←</span> ${esc(backLabel || 'Назад')}</button>
          <div class="apron-title">${kicker ? `<small>${kicker}</small>` : ''}<h1>${title}</h1></div>
          <div class="spacer"></div>${right === undefined ? this.wallet() : right}
        </header>
        ${tabs ? this.tabBar(tabs) : ''}
        <main class="scr-body" ${tabs ? 'role="tabpanel"' : ''}>${body}</main>
        ${foot ? `<footer class="scr-foot">${foot}</footer>` : ''}`, 'page ' + (cls || ''));
      $('[data-back]', el).onclick = back || (() => this.showMenu());
      if (tabs) this.wireTabs(el, tabs);
      this.pageKey = key;
      if (this.kbd) {
        let f = null;
        if (sig) { try { f = $(sig, el); } catch (e) { f = null; } }
        if (!f && (inTabs || !same)) f = $('.subnav [aria-selected="true"]', el) || $('[data-back]', el);
        if (f) setTimeout(() => f.isConnected && f.focus({ preventScroll: true }), 20);
      }
      return el;
    }
    focusSig(a) {
      if (!a || !this.screens.contains(a) || a === document.body) return null;
      if (a.id) return '#' + CSS.escape(a.id);
      const d = Array.from(a.attributes).filter((x) => x.name.startsWith('data-'));
      return d.length ? a.tagName.toLowerCase() + d.map((x) => `[${x.name}="${CSS.escape(x.value)}"]`).join('') : null;
    }
    tabBar(t) {
      return `<nav class="subnav" role="tablist" aria-label="Вкладки">${t.items.map(([id, ic, label, badge]) => `
        <button role="tab" class="tab ${id === t.on ? 'on' : ''}" data-tab="${esc(id)}" aria-selected="${id === t.on}" tabindex="${id === t.on ? 0 : -1}">
          <span class="tab-ic" aria-hidden="true">${ic}</span><span>${esc(label)}</span>${badge ? `<span class="badge" aria-label="${esc(badge)}" title="${esc(badge)}">!</span>` : ''}</button>`).join('')}</nav>`;
    }
    /* вкладки: щелчок, стрелки ← → и Home/End, как в обычных программах */
    wireTabs(el, t) {
      const bar = $('.subnav', el); if (!bar) return;
      const list = $$('[data-tab]', bar);
      bar.addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b && b.dataset.tab !== t.on) t.go(b.dataset.tab); });
      bar.addEventListener('keydown', (e) => {
        const i = list.indexOf(document.activeElement); if (i < 0) return;
        let j = -1;
        if (e.code === 'ArrowRight') j = (i + 1) % list.length;
        if (e.code === 'ArrowLeft') j = (i - 1 + list.length) % list.length;
        if (e.code === 'Home') j = 0;
        if (e.code === 'End') j = list.length - 1;
        if (j < 0) return;
        e.preventDefault(); e.stopPropagation();
        this.kbd = true; t.go(list[j].dataset.tab);
      });
      const on = $('.tab.on', bar);
      if (on && bar.scrollWidth > bar.clientWidth) bar.scrollLeft = Math.max(0, on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2);
    }
    /* окно поверх экрана; закрывается по Esc, по фону и по [data-close] */
    modal(html, cls = '') {
      const o = document.createElement('div');
      o.className = 'overlay ng-modal';
      o.innerHTML = `<div class="dialog ${cls}" role="dialog" aria-modal="true">${html}</div>`;
      const close = () => o.remove();
      o._close = close;
      o.addEventListener('click', (e) => { if (e.target === o || e.target.closest('[data-close]')) close(); });
      $('#ui').appendChild(o);
      const f = $('input, textarea, button', o); if (f) setTimeout(() => f.focus(), 30);
      return { el: o, close };
    }
    ask(title, text, buttons) {
      return new Promise((res) => {
        const m = this.modal(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="dlg-actions">${buttons.map(([k, l, c]) => `<button class="btn ${c || ''}" data-k="${k}">${esc(l)}</button>`).join('')}</div>`, 'small');
        m.el._close = () => { m.close(); res(null); };
        $$('[data-k]', m.el).forEach((b) => (b.onclick = () => { m.close(); res(b.dataset.k); }));
      });
    }
    toastMenu(t) {
      $$('.menu-toast').forEach((x) => x.remove());
      const d = document.createElement('div'); d.className = 'menu-toast'; d.setAttribute('role', 'status'); d.textContent = t;
      if ($('#screens .home') && !$('#ui').classList.contains('hidden')) d.classList.add('top');   // на главном внизу док — сообщение показываем сверху
      document.body.appendChild(d); setTimeout(() => d.remove(), 2800);
    }

    /* ---------- прогресс ---------- */
    rankOf(p) {
      let r = 'Курсант';
      for (const ch of CHAPTERS) { if (!ch.rank) continue; const ex = MISSIONS.find((m) => m.chapter === ch.id && m.exam); if (ex && p.missions[ex.id] && p.missions[ex.id].done) r = ch.rank; }
      return r;
    }
    hours(sec) { const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60); return h ? `${h} ч ${m} мин` : `${m} мин`; }

    /* Открыта ли миссия. От купленных самолётов это не зависит: миссия выдаёт свой самолёт на время полёта. */
    unlocked(m) {
      const p = Save.current();
      if (!p) return false;
      if (p.settings.unlockAll) return true;
      if (m.chapter === 0) return true;
      const list = MISSIONS.filter((x) => x.chapter === m.chapter);
      const i = list.indexOf(m);
      const req = chapterOf(m).requires;
      if (req !== null && req !== undefined) {
        const prevExam = MISSIONS.find((x) => x.chapter === req && x.exam);
        if (prevExam && !(p.missions[prevExam.id] && p.missions[prevExam.id].done)) return false;
      }
      if (i === 0) return true;
      const prev = list[i - 1];
      return !!(p.missions[prev.id] && p.missions[prev.id].done);
    }
    lockReason(m) {
      const p = Save.current(), ch = chapterOf(m);
      const req = ch.requires !== null && ch.requires !== undefined ? MISSIONS.find((x) => x.chapter === ch.requires && x.exam) : null;
      if (req && !(p.missions[req.id] && p.missions[req.id].done)) return `Откроется после экзамена «${req.title}» (глава ${req.chapter}).`;
      const list = MISSIONS.filter((x) => x.chapter === m.chapter), prev = list[list.indexOf(m) - 1];
      return prev ? `Сначала пройди миссию «${prev.title}».` : 'Пока закрыто.';
    }
    nextMission() {
      const p = Save.current();
      return MISSIONS.find((m) => this.unlocked(m) && !(p.missions[m.id] && p.missions[m.id].done)) || null;
    }
    missionNo(m) { if (m.chapter === 0) return 'И'; return m.chapter + '.' + (MISSIONS.filter((x) => x.chapter === m.chapter).indexOf(m) + 1); }
    /* сводка по всем миссиям: состояние каждой, итоги по главам и городам */
    progress() {
      const p = Save.current();
      const st = {}, city = {}, chap = {};
      let done = 0, starSum = 0;
      const next = this.nextMission();
      MISSIONS.forEach((m) => {
        const r = p.missions[m.id] || {};
        const s = { done: !!r.done, stars: r.stars || 0, open: this.unlocked(m), next: m === next };
        st[m.id] = s;
        if (s.done) done++; starSum += s.stars;
        for (const [bag, k] of [[city, m.city], [chap, m.chapter]]) {
          const b = bag[k] || (bag[k] = { total: 0, done: 0, stars: 0 });
          b.total++; if (s.done) b.done++; b.stars += s.stars;
        }
      });
      return { st, city, chap, done, total: MISSIONS.length, stars: starSum, next };
    }
    cityStats(c) { return this.progress().city[c] || { total: 0, done: 0, stars: 0 }; }
    routes(pr) {
      return MISSIONS.filter((m) => m.to && CITIES[m.to] && CITIES[m.city]).map((m) => ({ from: m.city, to: m.to, done: pr.st[m.id].done, locked: !pr.st[m.id].open, mission: m.id }));
    }

    /* ---------- вход ---------- */
    showLogin() {
      this.showUI(true);
      const profs = Save.profiles().slice().sort((a, b) => (b.updated || 0) - (a.updated || 0));
      const yandex = Save.isYandex();
      const total = MISSIONS.length;
      const canBack = !!(Save.current() && profs.length);   // пришли из кабинета «Сменить пилота» — можно вернуться
      const el = this.show(`
        ${canBack ? '<header class="apron login-top"><button class="btn back" data-back><span aria-hidden="true">←</span> Назад</button><div class="apron-title"><small>Выбери пилота или добавь нового</small><h1>Сменить пилота</h1></div></header>' : ''}
        <div class="login">
          <section class="login-hero">
            <div class="logo">${LOGO}</div>
            <div class="tagline">Авиасимулятор · настоящие города · настоящие самолёты</div>
            <p class="lead">Взлетай над Москвой, Нью-Йорком, Парижем и Токио. Учись как настоящий пилот: от первого полёта на маленькой Cessna до капитана большого лайнера.</p>
            <ul class="hero-points"><li>🌍 Города по настоящим картам</li><li>🎓 Миссии, экзамены и звания</li><li>🛩 Ангар с настоящими самолётами</li></ul>
            <p class="credit">Карты: © участники OpenStreetMap (ODbL).</p>
          </section>
          <section class="login-card">
            <div class="fids-head"><span>${profs.length ? 'КТО ЛЕТИТ СЕГОДНЯ?' : 'НОВЫЙ ПИЛОТ'}</span><span class="fids-lamp"></span></div>
            ${profs.length ? `<div class="profiles">${profs.map((p) => `
              <div class="profile">
                <button class="profile-main" data-id="${esc(p.id)}">
                  ${avatar(p)}
                  <span class="profile-txt"><b>${esc(p.name)}</b><small>${esc(this.rankOf(p))}</small></span>
                  <span class="profile-prog"><span>✈ ${Save.doneCount(p)}/${total}</span><span>★ ${Save.starsOf(p)}</span></span>
                </button>
                <button class="ibtn del" data-del="${esc(p.id)}" aria-label="Удалить пилота ${esc(p.name)}" title="Удалить пилота">✕</button>
              </div>`).join('')}</div>` : ''}
            <label class="field"><span>${profs.length ? 'Добавить пилота' : 'Как тебя зовут?'}</span>
              <span class="field-row"><input type="text" id="newname" maxlength="24" placeholder="Например, Катя" autocomplete="off"><button class="btn primary" id="create">Создать</button></span></label>
            <button class="btn wide" id="havecode">🔑 У меня есть код пилота</button>
            <p class="hint">Прогресс хранится на этом устройстве. Код пилота переносит его на другой компьютер, планшет или телефон.</p>
            ${yandex && !Save.yandexAuthorized() ? '<button class="btn wide" id="yalogin">Войти через Яндекс — сохранения в облаке</button>' : ''}
          </section>
        </div>`, 'login-screen');
      $$('.profile-main', el).forEach((b) => (b.onclick = () => { Save.select(b.dataset.id); this.afterLogin(); }));
      $$('[data-del]', el).forEach((b) => (b.onclick = async () => {
        const p = Save.byId(b.dataset.del);
        if (await this.ask('Удалить пилота?', `Пилот «${p.name}» и весь его прогресс исчезнут с этого устройства. Вернуть можно будет только по коду пилота.`, [['no', 'Оставить', 'primary'], ['yes', 'Удалить', 'danger']]) === 'yes') { Save.remove(p.id); this.showLogin(); }
      }));
      const create = () => { const n = $('#newname').value.trim(); if (!n) { $('#newname').focus(); this.toastMenu('Сначала напиши имя'); return; } Save.create(n); this.afterLogin(true); };
      $('#create').onclick = create;
      $('#newname').addEventListener('keydown', (e) => { if (e.key === 'Enter') create(); });
      $('#havecode').onclick = () => this.importDialog();
      if ($('#yalogin')) $('#yalogin').onclick = async () => { if (await Save.yandexLogin()) this.afterLogin(); };
      if (!profs.length) setTimeout(() => $('#newname') && $('#newname').focus(), 50);
      if (canBack) {
        $('[data-back]', el).onclick = () => this.showPilot();
        if (this.kbd) setTimeout(() => { const b = $('[data-back]', el); if (b && b.isConnected) b.focus({ preventScroll: true }); }, 20);
      }
    }

    afterLogin(isNew) {
      this.g.resize();
      const p = Save.current();
      if (isNew || !p.tutorialDone) this.showWelcome(); else this.showMenu();
    }

    showWelcome() {
      const p = Save.current();
      const el = this.show(`
        <div class="welcome">
          <div class="ticket-wrap"><div class="ticket welcome-ticket">
            <div class="tk-main">
              <div class="tk-kicker">ПРИГЛАШЕНИЕ В ЛЁТНУЮ ШКОЛУ</div>
              <h1>Привет, ${esc(p.name)}!</h1>
              <p>Через пять минут ты будешь управлять самолётом. Короткий инструктаж покажет главное: как поднять и опустить нос, как поворачивать и как добавить газ.</p>
              <p>Подсказки появляются по одной. Делай то, что написано. Разбиться в инструктаже нельзя.</p>
            </div>
            <div class="tk-stub">
              <div class="tk-big">5<small>минут</small></div>
              <button class="btn primary" id="go">Начать ✈</button>
              <button class="btn ghost-ink" id="skip">Я уже умею</button>
            </div>
          </div></div>
        </div>`, 'center-screen');
      $('#go', el).onclick = () => this.showBrief(MISSIONS[0]);
      $('#skip', el).onclick = () => { p.tutorialDone = true; Save.persist(); this.showMenu(); };
    }

    /* ---------- главный экран: глобус ---------- */
    showMenu() { this.showHome(); }
    showMap(city) { this.showMissions({ city: city || 'all' }); }   // прежнее имя экрана

    showHome() {
      this.showUI(true);
      const p = Save.current();
      if (!p) return this.showLogin();
      const pr = this.progress(), next = pr.next;
      const hasGlobe = !!(window.Globe && Globe.mount && window.THREE);
      /* Четыре раздела в доке. Пятый — «Пилот» — открывается плашкой пилота слева вверху (один вход, без дублей). */
      const planes = AIRCRAFT_ORDER.filter((k) => AIRCRAFT[k]), own = planes.filter((k) => Save.hasPlane(k)).length;
      const nFly = cityList().filter(flyable).length;
      const meta = (text, k) => `<span class="dock-meta">${k === undefined ? '<span class="pbar" style="visibility:hidden"></span>' : `<span class="pbar"><i style="width:${k}%"></i></span>`}<small>${text}</small></span>`;
      const acts = [['missions', '🗺', 'Миссии', meta(`${pr.done} из ${pr.total}`, pct(pr.done, pr.total)), 'Карта миссий: главы, экзамены и твой прогресс'],
        ['fly', '🛫', 'Полёт', meta(`${nFly} ${nFly % 10 === 1 && nFly % 100 !== 11 ? 'город' : nFly % 10 >= 2 && nFly % 10 <= 4 && (nFly % 100 < 10 || nFly % 100 >= 20) ? 'города' : 'городов'}`), 'Свободный полёт над городом и перелёты между странами'],
        ['shop', '🛩', 'Ангар', meta(`${own} из ${planes.length}`, pct(own, planes.length)), 'Самолёты, их настоящие 3D-модели и раскраски'],
        ['quiz', '🧩', 'Задачки', meta('+10 🪙 за ответ'), 'Задачки за монеты: шахматы, математика, русский, окружающий мир']]
        .concat((UI.homeActions || []).map((a) => ['x:' + a.id, a.icon, a.label, meta(a.meta || '&nbsp;'), a.title || a.label]));
      const alert = this.pilotAlert(p);
      const el = this.show(`
        <div class="home ${hasGlobe ? 'has-globe' : 'no-globe'}">
          <div class="home-globe" id="home-globe"></div>
          <header class="apron home-top">
            <button class="pilot-chip" data-go="pilot" title="Кабинет пилота: удостоверение, паспорт, достижения, журнал и код пилота" aria-label="Кабинет пилота ${esc(p.name)}${alert ? '. ' + esc(alert) : ''}">
              ${avatar(p)}<span class="pc-txt"><b>${esc(p.name)}</b><small>${esc(this.rankOf(p))}</small></span><span class="pc-go" aria-hidden="true">›</span>${alert ? `<span class="badge" title="${esc(alert)}">!</span>` : ''}</button>
            <div class="wallet"><span class="w-coin" title="Монеты: получай за миссии и задачки, трать в ангаре">🪙 <b>${num(p.coins || 0)}</b></span><span class="w-star" title="Звёзды за миссии">★ <b>${pr.stars}</b><small>/${pr.total * 3}</small></span></div>
            <div class="spacer"></div>
            <button class="btn small top-btn" data-go="settings" title="Настройки: графика, звук, помощники, клавиши"><span aria-hidden="true">⚙️</span><span class="tb-l">Настройки</span></button>
          </header>
          <section class="home-next">
            <div class="home-notes" id="home-notes"></div>
            <div class="ticket-wrap"><div class="ticket next-ticket">
              ${next ? `
              <div class="tk-main">
                <div class="tk-kicker">${next.exam ? 'ЭКЗАМЕН' : 'СЛЕДУЮЩАЯ МИССИЯ'} · ${next.chapter === 0 ? 'ИНСТРУКТАЖ' : 'ГЛАВА ' + next.chapter}</div>
                <h2>${esc(next.title)}</h2>
                <div class="tk-route"><b>${esc(cityCode(next.city))}</b><span class="tk-line">${PLANE}</span><b>${next.to ? esc(cityCode(next.to)) : '⟲'}</b></div>
                <div class="tk-meta">${esc(cityOf(next.city).flag || '')} ${esc(cityOf(next.city).name)}${next.to ? ' → ' + esc(cityOf(next.to).name) : ''} · ${esc(planeOf(next.aircraft).short)}</div>
              </div>
              <div class="tk-stub"><button class="btn primary big" id="continue">${pr.done ? 'Продолжить' : 'Начать'} ✈</button></div>` : `
              <div class="tk-main"><div class="tk-kicker">КАРЬЕРА ПРОЙДЕНА</div><h2>Все миссии выполнены!</h2><div class="tk-meta">Собери все звёзды или лети куда хочешь.</div></div>
              <div class="tk-stub"><button class="btn primary big" data-go="free">Лететь ✈</button></div>`}
            </div></div>
          </section>
          <aside class="home-side" id="home-side"></aside>
          <nav class="dock" aria-label="Разделы игры">${acts.map(([k, ic, l, meta, tip]) => `<button class="dock-btn" data-go="${esc(k)}" title="${esc(tip)}"><span class="dock-ic" aria-hidden="true">${ic}</span><span class="dock-l">${esc(l)}</span>${meta}</button>`).join('')}</nav>
        </div>`, 'home-screen');
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-go]'); if (!b) return;
        const go = b.dataset.go;
        if (go === 'missions') this.showMissions();
        if (go === 'shop') this.showShop();
        if (go === 'quiz') this.openQuiz();
        if (go === 'fly' || go === 'free') this.showFree();
        if (go === 'pilot') this.showPilot();
        if (go === 'settings') this.showSettings();
        if (go.startsWith('x:')) { const a = (UI.homeActions || []).find((x) => 'x:' + x.id === go); if (a) a.run(this); }
      });
      if ($('#continue')) $('#continue').onclick = () => this.showBrief(next);
      this.homePr = pr;
      this.homeCities(null);
      if (hasGlobe) {
        try {
          const gl = Globe.mount($('#home-globe'), {
            cities: cityList(), current: (next && next.city) || p.free.city, routes: this.routes(pr),
            onPick: (c) => { if (CITIES[c]) this.homeCities(c); },
            onRoute: (r) => { const m = r && MISSIONS.find((x) => (r.mission ? x.id === r.mission : x.city === r.from && x.to === r.to)); if (m) (pr.st[m.id].open ? this.showBrief(m) : this.toastMenu('🔒 ' + this.lockReason(m))); },
          });
          this.homeGlobe = gl;
          this.cleanups.push(() => { this.homeGlobe = null; gl && gl.dispose && gl.dispose(); });
        } catch (e) { console.warn('Глобус не запустился', e); el.firstElementChild.className = 'home no-globe'; }
      }
    }

    /* правая панель главного экрана: табло городов или карточка выбранного города */
    homeCities(sel) {
      const side = $('#home-side'); if (!side) return;
      const pr = this.homePr, p = Save.current();
      if (!sel) {
        side.className = 'home-side';
        side.innerHTML = `<div class="fids-head"><span>ГОРОДА</span><span class="fids-lamp"></span></div>
          <div class="fids">${cityList().map((c) => { const s = pr.city[c] || { total: 0, done: 0, stars: 0 }, C = cityOf(c); return `
            <button class="fids-row" data-city="${esc(c)}"><span class="fl">${esc(C.flag || '')}</span><span class="fn"><b>${esc(C.name)}</b><small>${esc(C.country || '')}</small></span><span class="fp">${s.total ? `${s.done}/${s.total}` : '—'}</span><span class="fbar"><i style="width:${pct(s.done, s.total)}%"></i></span></button>`; }).join('')}</div>`;
        $$('[data-city]', side).forEach((b) => (b.onclick = () => { this.homeCities(b.dataset.city); if (this.homeGlobe && this.homeGlobe.focus) this.homeGlobe.focus(b.dataset.city); }));
        return;
      }
      const C = cityOf(sel), s = pr.city[sel] || { total: 0, done: 0, stars: 0 };
      const cityNext = MISSIONS.find((m) => m.city === sel && pr.st[m.id].open && !pr.st[m.id].done);
      const rts = MISSIONS.filter((m) => m.to && (m.city === sel || m.to === sel));
      side.className = 'home-side city-open';
      side.innerHTML = `
        <button class="btn small back" id="city-back"><span aria-hidden="true">←</span> Все города</button>
        <div class="city-head"><span class="city-flag">${esc(C.flag || '🏙')}</span><div><h2>${esc(C.name)}</h2><small>${esc(C.country || '')}</small></div></div>
        <p class="city-sub">${esc(C.sub || '')}</p>
        ${s.total ? `<div class="city-prog"><div class="row-between"><span>Пройдено <b>${s.done}</b> из ${s.total}</span><span class="st">★ ${s.stars}<small>/${s.total * 3}</small></span></div><div class="pbar"><i style="width:${pct(s.done, s.total)}%"></i></div></div>` : '<p class="hint">Миссий в этом городе пока нет — зато можно полетать свободно.</p>'}
        ${cityNext ? `<button class="btn primary wide" id="city-fly" title="Следующая миссия в этом городе">✈ ${esc(cityNext.title)}</button>` : ''}
        ${s.total ? '<button class="btn wide" id="city-missions">🗺 Миссии города</button>' : ''}
        ${flyable(sel) ? '<button class="btn wide" id="city-free" title="Свободный полёт или перелёт — город уже выбран">🛫 Полететь отсюда</button>' : ''}
        ${rts.length ? `<div class="city-routes"><h3>Перелёты-миссии</h3>${rts.map((m) => `<button class="route-row ${pr.st[m.id].done ? 'done' : pr.st[m.id].open ? 'open' : 'lock'}" data-m="${esc(m.id)}"><span>${esc(cityOf(m.city).name)} → ${esc(cityOf(m.to).name)}</span><span>${pr.st[m.id].done ? '✓' : pr.st[m.id].open ? '✈' : '🔒'}</span></button>`).join('')}</div>` : ''}`;
      $('#city-back').onclick = () => this.homeCities(null);
      if ($('#city-fly')) $('#city-fly').onclick = () => this.showBrief(cityNext);
      if ($('#city-missions')) $('#city-missions').onclick = () => this.showMissions({ city: sel });
      if ($('#city-free')) $('#city-free').onclick = () => { p.free.city = sel; if (p.free.to === sel) p.free.to = ''; Save.persist(); this.showFree(); };
      $$('[data-m]', side).forEach((b) => (b.onclick = () => { const m = MISSIONS.find((x) => x.id === b.dataset.m); if (pr.st[m.id].open) this.showBrief(m); else this.toastMenu('🔒 ' + this.lockReason(m)); }));
      if (this.kbd) setTimeout(() => { const b = $('#city-back'); if (b) b.focus({ preventScroll: true }); }, 20);
    }

    /* что ждёт пилота в кабинете: напоминание о коде, новые штампы — показываем значком «!» на плашке */
    pilotAlert(p) {
      p = p || Save.current(); if (!p) return '';
      const out = [];
      if (Save.needsBackup()) out.push('Сохрани код пилота, чтобы прогресс не потерялся');
      try {
        const x = window.Extras && Extras.data && Extras.data(p);
        if (x && Object.values(x.stamps || {}).some((s) => s && s.seen === false)) out.push('Новый штамп в паспорте');
      } catch (e) { /* модуль дополнений не загружен */ }
      return out.join('. ');
    }

    /* задачки с главного экрана; когда окно закроется — обновить монеты в шапке */
    openQuiz() {
      const q = this.g.quiz; if (!q) return;
      q.show(true);
      const box = document.getElementById('quiz'); if (!box || !window.MutationObserver) return;
      const mo = new MutationObserver(() => {
        if (!box.classList.contains('hidden')) return;
        mo.disconnect();
        const w = $('.home-top .wallet'), p = Save.current();
        if (w && p) { const c = $('.w-coin b', w); if (c) c.textContent = num(p.coins || 0); }
        if (this.kbd) { const b = $('.dock-btn[data-go="quiz"]'); if (b) b.focus({ preventScroll: true }); }
      });
      mo.observe(box, { attributes: true, attributeFilter: ['class'] });
      this.cleanups.push(() => mo.disconnect());
    }

    /* ---------- карта миссий ---------- */
    showMissions(opt) {
      this.showUI(true);
      const p = Save.current();
      if (!p) return this.showLogin();
      const F = this.mapFilter = Object.assign({ city: 'all', type: 'all' }, this.mapFilter, opt);
      if (F.city !== 'all' && !MISSIONS.some((m) => m.city === F.city)) F.city = 'all';
      const pr = this.progress();
      const cities = cityList().filter((c) => pr.city[c]);
      const types = [['all', 'Все'], ['todo', 'Не пройдены'], ['exam', 'Экзамены']].concat(MISSIONS.some((m) => m.to) ? [['route', 'Перелёты']] : []);
      const pass = (m) => (F.city === 'all' || m.city === F.city || m.to === F.city)
        && (F.type === 'all' || (F.type === 'todo' && !pr.st[m.id].done) || (F.type === 'exam' && m.exam) || (F.type === 'route' && m.to));
      let shown = 0;
      const chapters = CHAPTERS.map((c) => {
        const all = MISSIONS.filter((m) => m.chapter === c.id);
        const list = all.filter(pass);
        if (!list.length) return '';
        shown += list.length;
        const s = pr.chap[c.id] || { total: 0, done: 0, stars: 0 };
        const locked = !all.some((m) => pr.st[m.id].open);
        return `<section class="chapter ${locked ? 'locked' : ''} ${s.done === s.total ? 'complete' : ''}">
          <header class="ch-head">
            <span class="ch-num">${c.id === 0 ? 'СТАРТ' : 'ГЛАВА ' + c.id}</span>
            <div class="ch-title"><h2>${esc(c.title)}</h2><small>${esc(c.sub || '')}</small></div>
            ${c.rank ? `<span class="ch-rank" title="Звание за экзамен главы">🎖 ${esc(c.rank)}</span>` : ''}
            <div class="ch-prog"><span><b>${s.done}</b>/${s.total} · ★ ${s.stars}<small>/${s.total * 3}</small></span><div class="pbar"><i style="width:${pct(s.done, s.total)}%"></i></div></div>
          </header>
          <div class="ch-path"><svg class="ch-svg" aria-hidden="true"></svg>${list.map((m) => {
            const x = pr.st[m.id], state = x.done ? 'done' : x.open ? 'open' : 'lock';
            const label = `${this.missionNo(m)}. ${m.title}. ${x.done ? 'Пройдена, звёзд: ' + x.stars : x.open ? 'Доступна' : 'Закрыта. ' + this.lockReason(m)}`;
            return `<button class="node ${state} ${m.exam ? 'exam' : ''} ${m.to ? 'flight' : ''} ${x.next ? 'next' : ''}" data-id="${esc(m.id)}" aria-label="${esc(label)}" title="${esc(m.title)}">
              ${x.next ? `<span class="you">${PLANE}</span>` : ''}
              <span class="nd">${x.open ? (m.exam ? '🎓' : m.to ? '🌐' : esc(this.missionNo(m))) : '🔒'}</span>
              <span class="ns">${x.done ? stars(x.stars) : x.next ? '<i>ты здесь</i>' : ''}</span>
              <span class="nt">${esc(m.title)}</span>
              <span class="nc">${esc(cityCode(m.city))}${m.to ? '→' + esc(cityCode(m.to)) : ''}</span>
            </button>`; }).join('')}</div>
        </section>`;
      }).join('');
      const el = this.page({
        title: 'Карта миссий', cls: 'missions-screen',
        right: `<div class="total-prog"><div class="row-between"><span>Пройдено <b>${pr.done}</b> из ${pr.total} миссий</span><span class="st">★ ${pr.stars} из ${pr.total * 3}</span></div><div class="pbar big"><i style="width:${pct(pr.done, pr.total)}%"></i></div></div>`,
        body: `
          <div class="filters">
            <div class="chips" role="group" aria-label="Город">
              <button class="chip-btn ${F.city === 'all' ? 'on' : ''}" data-fcity="all"><b>🌍 Все города</b><small>${pr.done}/${pr.total}</small><span class="pbar"><i style="width:${pct(pr.done, pr.total)}%"></i></span></button>
              ${cities.map((c) => { const s = pr.city[c]; return `<button class="chip-btn ${F.city === c ? 'on' : ''}" data-fcity="${esc(c)}"><b>${esc(cityOf(c).flag || '')} ${esc(cityOf(c).name)}</b><small>${s.done}/${s.total} · ★${s.stars}</small><span class="pbar"><i style="width:${pct(s.done, s.total)}%"></i></span></button>`; }).join('')}
            </div>
            <div class="seg" role="group" aria-label="Тип миссий">${types.map(([k, l]) => `<button class="${F.type === k ? 'on' : ''}" data-ftype="${k}">${l}</button>`).join('')}</div>
            <div class="legend"><span><i class="lg done"></i>пройдена</span><span><i class="lg open"></i>доступна</span><span><i class="lg lock"></i>закрыта</span></div>
          </div>
          <div class="chapters">${chapters || '<p class="empty">Таких миссий нет. Выбери другой город или тип.</p>'}</div>`,
      });
      el.addEventListener('click', (e) => {
        const c = e.target.closest('[data-fcity]'); if (c) return this.showMissions({ city: c.dataset.fcity });
        const t = e.target.closest('[data-ftype]'); if (t) return this.showMissions({ type: t.dataset.ftype });
        const n = e.target.closest('.node'); if (!n) return;
        const m = MISSIONS.find((x) => x.id === n.dataset.id);
        if (pr.st[m.id].open) { this.briefBack = () => this.showMissions(); this.showBrief(m); }
        else { this.toastMenu('🔒 ' + this.lockReason(m)); if (!reduced()) n.animate([{ transform: 'translateX(-50%)' }, { transform: 'translateX(calc(-50% - 6px))' }, { transform: 'translateX(calc(-50% + 6px))' }, { transform: 'translateX(-50%)' }], { duration: 260 }); }
      });
      const body = $('.scr-body', el);
      const layout = () => $$('.ch-path', el).forEach((sec) => this.layoutPath(sec, pr));
      layout();
      const ro = new ResizeObserver(layout); ro.observe(body);
      this.cleanups.push(() => ro.disconnect());
      const focus = $(`.node[data-id="${this.mapFocus || ''}"]`, el) || $('.node.next', el);
      this.mapFocus = null;
      if (focus) { const r = focus.getBoundingClientRect(), b = body.getBoundingClientRect(); body.scrollTop = Math.max(0, r.top - b.top - b.height * 0.4); }
    }

    /* раскладывает узлы главы «змейкой» и рисует линию пути */
    layoutPath(sec, pr) {
      const nodes = $$('.node', sec); if (!nodes.length) return;
      const W = sec.clientWidth; if (W < 50 || sec._w === W) return;
      sec._w = W;
      const small = innerHeight < 520 || innerWidth < 900;
      const cw = small ? 108 : 132, rh = small ? 112 : 134, r = small ? 24 : 30;
      const cols = Math.max(2, Math.floor(W / cw)), gap = W / cols;
      const pts = nodes.map((n, i) => {
        const row = Math.floor(i / cols); let col = i % cols; if (row % 2) col = cols - 1 - col;
        const x = gap * (col + 0.5), y = row * rh + 14;
        n.style.left = x + 'px'; n.style.top = y + 'px'; n.style.width = Math.min(gap - 6, 150) + 'px';
        return [x, y + r];
      });
      sec.style.height = Math.ceil(nodes.length / cols) * rh + 'px';
      let d = '';
      for (let i = 1; i < pts.length; i++) {
        const a = pr.st[nodes[i - 1].dataset.id], b = pr.st[nodes[i].dataset.id];
        d += `<line class="${a.done && b.done ? 'done' : a.done && b.open ? 'open' : ''}" x1="${pts[i - 1][0]}" y1="${pts[i - 1][1]}" x2="${pts[i][0]}" y2="${pts[i][1]}"/>`;
      }
      $('.ch-svg', sec).innerHTML = d;
    }

    /* ---------- брифинг: лётное задание в виде посадочного талона ---------- */
    showBrief(m) {
      this.showUI(true);
      const p = Save.current();
      const ch = chapterOf(m), w = m.weather || {}, ac = planeOf(m.aircraft), r = p.missions[m.id] || {};
      const hrs = m.hours === undefined ? 12 : m.hours;
      const timeStr = String(Math.floor(hrs)).padStart(2, '0') + ':' + String(Math.round((hrs % 1) * 60)).padStart(2, '0');
      const wind = w.wind && w.wind[1] ? `${String(w.wind[0]).padStart(3, '0')}° / ${w.wind[1]} уз${w.gust ? ', порывы' : ''}` : 'Штиль';
      const vis = (w.vis || 30000) < 8000 ? (w.vis / 1000).toFixed(0) + ' км' : 'Хорошая';
      const cloud = (w.cover || 0) > 0.6 ? 'Облака на ' + Math.round((w.base || 1000) * FT / 100) * 100 + ' фт' : (w.cover || 0) > 0.3 ? 'Переменная облачность' : 'Ясно';
      const from = cityOf(m.city), to = m.to ? cityOf(m.to) : null;
      const km = m.to ? distKm(m.city, m.to) : 0;
      const coins = r.done ? '10+ за улучшение' : missionCoins(m, 3) + ' за три звезды';
      const back = this.briefBack || (() => this.showMenu());
      this.briefBack = null;
      const el = this.page({
        title: 'Лётное задание', cls: 'brief-screen', backLabel: 'Назад',
        back: () => (m.id === 'tut' && !p.tutorialDone ? this.showWelcome() : back()),
        body: `
          <div class="ticket-wrap"><div class="ticket pass">
            <div class="tk-main">
              <div class="tk-kicker">${ch.id === 0 ? 'ИНСТРУКТАЖ' : 'ГЛАВА ' + ch.id + ' · ' + esc(ch.title).toUpperCase()}${m.exam ? ' <span class="tk-exam">ЭКЗАМЕН</span>' : ''}</div>
              <h1>${esc(m.title)}</h1>
              <div class="tk-route big">
                <div><b>${esc(cityCode(m.city))}</b><small>${esc(from.flag || '')} ${esc(from.name)}</small></div>
                <span class="tk-line">${PLANE}</span>
                <div class="r"><b>${to ? esc(cityCode(m.to)) : '⟲'}</b><small>${to ? esc(to.flag || '') + ' ' + esc(to.name) : 'полёт над городом'}</small></div>
              </div>
              <dl class="tk-fields">
                <div><dt>Самолёт</dt><dd>${esc(ac.short)}</dd></div>
                <div><dt>Время</dt><dd>${timeStr}</dd></div>
                <div><dt>Небо</dt><dd>${esc(cloud)}</dd></div>
                <div><dt>Ветер</dt><dd>${esc(wind)}</dd></div>
                <div><dt>Видимость</dt><dd>${esc(vis)}</dd></div>
                ${km ? `<div><dt>Расстояние</dt><dd>${num(km)} км</dd></div>` : ''}
              </dl>
            </div>
            <div class="tk-stub">
              <div class="tk-no"><small>РЕЙС</small><b>НГ ${esc(this.missionNo(m))}</b></div>
              <div class="tk-stars">${stars(r.stars || 0)}</div>
              <div class="tk-coins">🪙 ${esc(coins)}</div>
              <div class="tk-barcode" aria-hidden="true"></div>
            </div>
          </div></div>
          <div class="brief-cols">
            <section class="panel">
              <p class="story">${esc(m.brief || '')}</p>
              <h3>Что нужно сделать</h3>
              <ol class="goals">${(m.goals || []).map((g) => `<li>${esc(g)}</li>`).join('')}</ol>
            </section>
            <section class="panel">
              <h3>Клавиши в этой миссии</h3>
              <div class="keys">${(m.keys || []).map(([k, d]) => `<div class="key"><kbd>${esc(k)}</kbd><span>${esc(d)}</span></div>`).join('')}
                <div class="key"><kbd>Esc</kbd><span>пауза</span></div><div class="key"><kbd>F1</kbd><span>все клавиши</span></div></div>
              ${m.tip ? `<div class="tip">💡 ${esc(m.tip)}</div>` : ''}
              ${AIRCRAFT[m.aircraft] && !Save.hasPlane(m.aircraft) ? `<div class="tip lend">🛩 Самолёт «${esc(ac.short)}» на эту миссию выдаёт лётная школа — покупать его не нужно.</div>` : ''}
            </section>
          </div>`,
        foot: `<button class="btn" id="readaloud">🔊 Прочитать вслух</button><span class="foot-note">Подсказки по шагам появятся в левом верхнем углу</span><button class="btn primary big" id="fly">Начать полёт ✈</button>`,
      });
      $('#fly', el).onclick = () => { if (window.speechSynthesis) speechSynthesis.cancel(); this.launchMission(m); };
      $('#readaloud', el).onclick = () => { this.g.audio.init(); this.g.audio.sayRu(m.title + '. ' + (m.brief || '') + ' Что нужно сделать: ' + (m.goals || []).join('. ') + '. ' + (m.tip ? 'Совет: ' + m.tip : '')); };
    }

    /* Миссия всегда летит на своём самолёте, даже если он не куплен. */
    launchMission(m) {
      const ac = AIRCRAFT[m.aircraft] ? m.aircraft : (AIRCRAFT[chapterOf(m).aircraft] ? chapterOf(m).aircraft : 'c172');
      this.showUI(false);
      const cfg = { mission: m, city: m.city, aircraft: ac, start: m.start, hours: m.hours, weather: m.weather, view: 'chase' };
      if (m.to) cfg.to = m.to;
      this.g.startFlight(cfg);
    }

    /* ---------- разбор полёта ---------- */
    debrief(m, res) {
      this.showUI(true);
      const p = Save.current();
      const next = res.success ? (this.nextMission() || MISSIONS.slice(MISSIONS.indexOf(m) + 1).find((x) => this.unlocked(x))) : null;
      const ch = chapterOf(m);
      const rankUp = res.success && m.exam && ch.rank;
      const advice = res.success ? '' : this.adviceFor(res.reason, m);
      const metrics = res.metrics || [], pens = (res.penalties || []).slice(0, 5);
      const landing = metrics.find((x) => /посадк|касани/i.test(x.name));
      const gradeWord = { good: 'Отлично', ok: 'Хорошо', bad: 'Надо потренироваться', warn: 'Надо потренироваться', info: '' };
      const el = this.show(`
        <div class="debrief ${res.success ? 'ok' : 'fail'}">
          <div class="db-card">
            <div class="db-stamp" aria-hidden="true">${res.success ? 'ВЫПОЛНЕНО' : 'НЕ ЗАЧТЕНО'}</div>
            <div class="db-kicker">РАЗБОР ПОЛЁТА · РЕЙС НГ ${esc(this.missionNo(m))}</div>
            <h1>${res.success ? (m.finale ? 'Чудо на Гудзоне!' : 'Миссия выполнена!') : 'Миссия не выполнена'}</h1>
            <div class="db-title">${esc(m.title)}</div>
            ${res.success ? `<div class="big-stars" aria-label="Звёзд: ${res.stars} из 3">${[0, 1, 2].map(() => '<span>★</span>').join('')}</div>
              <div class="db-score"><span>Оценка</span><b>${res.score}</b><span>из 100</span></div>` : `<p class="db-reason">${esc(res.reason || '')}</p>`}
            ${landing && res.success ? `<div class="db-landing g-${landing.grade}"><span>🛬 ${esc(landing.name)}</span><b>${esc(landing.value)}</b>${gradeWord[landing.grade] ? `<i>${gradeWord[landing.grade]}</i>` : ''}</div>` : ''}
            ${res.success ? `<p class="final-text">${esc(m.final || '')}</p>` : `<div class="tip">💡 ${esc(advice)}</div>`}
            <div class="db-rewards">
              ${res.coins ? `<div class="coins-won"><span class="coin-pop">🪙</span> +<b id="coin-n">0</b> <small>всего ${num(p.coins)}</small></div>` : ''}
              ${rankUp ? `<div class="rank-up">🎖 Новое звание<b>${esc(ch.rank)}</b></div>` : ''}
            </div>
            ${metrics.length || pens.length ? `<table class="db-table">${metrics.map((x) => `<tr><td>${esc(x.name)}</td><td class="g-${x.grade}">${esc(x.value)}</td></tr>`).join('')}${pens.map((x) => `<tr><td class="muted">${esc(x.reason)}</td><td class="g-bad">−${Math.round(x.points)}</td></tr>`).join('')}</table>` : ''}
            <div class="db-actions">
              ${res.success && next ? '<button class="btn primary big" id="next">Следующая миссия ✈</button>' : ''}
              <button class="btn ${res.success && next ? '' : 'primary big'}" id="retry">${res.success ? 'Улучшить результат' : 'Попробовать снова'}</button>
              <button class="btn" id="tomap">🗺 Карта миссий</button>
              <button class="btn ghost" id="menu">На главный экран</button>
            </div>
          </div>
        </div>`, 'center-screen');
      if (res.success) $$('.big-stars span', el).forEach((s, i) => setTimeout(() => { if (i < res.stars && s.isConnected) { s.classList.add('on'); this.g.audio.beep(880 + i * 220, 0.18, 'sine', 0.1); } }, reduced() ? 0 : 450 + i * 340));
      const cn = $('#coin-n', el);
      if (cn) {
        if (reduced()) cn.textContent = res.coins;
        else { const t0 = performance.now() + 900, dur = 900; const tick = (t) => { if (!cn.isConnected) return; const k = clamp((t - t0) / dur, 0, 1); cn.textContent = Math.round(res.coins * (1 - (1 - k) ** 3)); if (k < 1) requestAnimationFrame(tick); }; requestAnimationFrame(tick); }
      }
      if ($('#next', el)) $('#next', el).onclick = () => this.showBrief(next);
      $('#retry', el).onclick = () => this.launchMission(m);
      $('#tomap', el).onclick = () => { this.mapFocus = m.id; this.showMissions({ city: 'all', type: 'all' }); };
      $('#menu', el).onclick = () => this.showMenu();
      if (m.finale && res.success) setTimeout(() => this.toastMenu('Карьера пройдена! Свободный полёт открыт полностью.'), 2500);
    }

    adviceFor(reason, m) {
      const r = reason || '';
      if (/жёсткая посадка|Жёсткое/i.test(r)) return 'Перед касанием (метров 5 над полосой) плавно потяните штурвал на себя и уберите газ. Вертикальная скорость при касании — меньше 400 футов в минуту.';
      if (/мимо полосы|Выкатывание|выкатился/i.test(r)) return 'Выходите на посадочную прямую заранее, за 3–5 км до полосы. На земле держите направление клавишами Q и E, тормоз — Пробел.';
      if (/здани/i.test(r)) return 'В городе держите высоту больше 1500 футов — самые высокие здания достигают 1800 футов. Карта (M) показывает, куда вы летите.';
      if (/Удар о землю|землю/i.test(r)) return 'Следите за высотомером и вертикальной скоростью. Если земля приближается — полный газ (R) и плавно на себя (S).';
      if (/перегрузк|конструкц/i.test(r)) return 'Не дёргайте штурвал резко на большой скорости. Управляйте короткими плавными нажатиями.';
      if (/1300|коридор/i.test(r)) return 'Над реками Нью-Йорка держите высоту между 500 и 1300 футами — следите за высотомером слева внизу.';
      if (/2000/i.test(r)) return 'Над Мидтауном держитесь выше 2000 футов: там стоят здания выше 1400 футов.';
      if (/сваливан/i.test(r)) return 'Чтобы вывести из сваливания: штурвал от себя (W), полный газ (R), крылья ровно. Как только скорость выросла — плавно выводите в горизонт.';
      if (/воду|приводн/i.test(r)) return 'Приводняйтесь с минимальной вертикальной скоростью: нос чуть выше горизонта (5–10°), крылья строго ровно.';
      return 'Попробуйте ещё раз: читайте подсказки в левом верхнем углу и не торопитесь. Пауза — Esc.';
    }

    /* ---------- ангар: самолёты в 3D, реальные данные, раскраски ---------- */
    showShop(acId) {
      this.showUI(true);
      const p = Save.current();
      if (acId && AIRCRAFT[acId]) this.shopAc = acId;
      if (!AIRCRAFT[this.shopAc]) this.shopAc = AIRCRAFT[p.free.aircraft] ? p.free.aircraft : 'c172';
      this.shopSkin = p.skins[this.shopAc] || 'classic';
      const has3d = !!(window.Hangar && Hangar.mount && window.THREE);
      const el = this.page({
        title: 'Ангар', cls: 'hangar-screen',
        body: `
          <div class="hangar">
            <nav class="hg-list" id="hg-list" aria-label="Самолёты"></nav>
            <section class="hg-stage">
              <div class="hg-view" id="hg-view">${has3d ? '' : '<canvas id="hg-canvas" width="720" height="260"></canvas>'}</div>
              <div class="hg-plate" id="hg-plate"></div>
              ${has3d ? '<div class="hg-hint">Крути самолёт мышкой или пальцем · колёсико — ближе и дальше</div>' : ''}
              <div class="hg-skins" id="hg-skins" role="group" aria-label="Раскраска"></div>
            </section>
            <aside class="hg-card" id="hg-card"></aside>
          </div>`,
      });
      if (has3d) {
        try {
          this.viewer = Hangar.mount($('#hg-view'), { aircraft: this.shopAc, skin: this.shopSkin });
          this.cleanups.push(() => { const v = this.viewer; this.viewer = null; v && v.dispose && v.dispose(); });
        } catch (e) { console.warn('3D-просмотр не запустился', e); this.viewer = null; $('#hg-view').innerHTML = '<canvas id="hg-canvas" width="720" height="260"></canvas>'; }
      } else this.viewer = null;
      el.addEventListener('click', (e) => {
        const pick = e.target.closest('[data-pick]');
        if (pick) { this.shopAc = pick.dataset.pick; this.shopSkin = p.skins[this.shopAc] || 'classic'; return this.shopRefresh(); }
        const sk = e.target.closest('[data-skin]');
        if (sk) { this.shopSkin = sk.dataset.skin; if (p.owned.includes(this.shopSkin)) { p.skins[this.shopAc] = this.shopSkin; Save.persist(); } return this.shopRefresh(); }
        const b = e.target.closest('[data-do]'); if (!b) return;
        const ac = this.shopAc, d = AIRCRAFT[ac];
        if (b.dataset.do === 'buy') {
          if (Save.buyPlane(ac)) { this.g.audio.success(); this.toastMenu(`«${d.short}» теперь твой! Лети на нём в свободном полёте.`); }
          else this.toastMenu('Не хватает монет. Проходи миссии и решай задачки.');
        }
        if (b.dataset.do === 'buyskin') {
          if (Save.buySkin(this.shopSkin)) { p.skins[ac] = this.shopSkin; Save.persist(); this.g.audio.success(); }
          else this.toastMenu('Не хватает монет на эту раскраску.');
        }
        if (b.dataset.do === 'use') { p.free.aircraft = ac; Save.persist(); this.toastMenu(`«${d.short}» выбран для свободного полёта.`); }
        if (b.dataset.do === 'trial') return this.trialFlight(ac);
        this.shopRefresh(true);
      });
      this.shopRefresh();
    }

    shopRefresh(walletToo) {
      const p = Save.current(), ac = this.shopAc, d = AIRCRAFT[ac], real = realOf(d);
      const own = Save.hasPlane(ac), skin = SKINS.find((k) => k.id === this.shopSkin) || SKINS[0];
      const skinOwn = p.owned.includes(skin.id);
      if (walletToo) { const w = $('.apron .wallet'); if (w) w.outerHTML = this.wallet(); }
      $('#hg-list').innerHTML = GROUPS.map(([g, title, ic]) => {
        const list = AIRCRAFT_ORDER.filter((k) => AIRCRAFT[k] && groupOf(AIRCRAFT[k]) === g);
        if (!list.length) return '';
        return `<h3>${ic} ${title}</h3>` + list.map((k) => { const x = AIRCRAFT[k], o = Save.hasPlane(k); return `
          <button class="hg-item ${k === ac ? 'on' : ''} ${o ? 'own' : ''}" data-pick="${esc(k)}" ${k === ac ? 'aria-current="true"' : ''}>
            <span class="hi-name"><b>${esc(x.short)}</b><small>${esc(x.role || '')}</small></span>
            <span class="hi-tag">${o ? '✓' : '🪙 ' + num(x.price || 0)}</span></button>`; }).join('');
      }).join('');
      $('#hg-plate').innerHTML = `<h2>${esc(d.name)}</h2><span>${esc(d.role || '')}${real ? ' · ' + esc(real.maker) + ', ' + esc(real.year) : ''}</span>`;
      $('#hg-skins').innerHTML = SKINS.map((k) => { const o = p.owned.includes(k.id); return `
        <button class="swatch ${k.id === skin.id ? 'on' : ''} ${o ? 'own' : ''}" data-skin="${esc(k.id)}" title="${esc(k.name)}${o ? '' : ' — ' + k.price + ' монет'}" aria-pressed="${k.id === skin.id}">
          <i style="background:${k.main === 'rainbow' ? 'conic-gradient(#f44,#fc3,#4d6,#39f,#a5f,#f44)' : `linear-gradient(135deg, ${k.body} 0 45%, ${k.main} 45% 80%, ${k.accent} 80%)`}"></i>
          <span>${esc(k.name)}</span><small>${o ? (p.skins[ac] === k.id ? 'надета' : 'есть') : '🪙 ' + k.price}</small></button>`; }).join('');
      const on = $('#hg-skins .swatch.on'); if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const row = (l, v) => (v !== undefined && v !== null && v !== '' ? `<div><dt>${l}</dt><dd>${v}</dd></div>` : '');
      const len = real && real.lengthM, bus = 12;
      const scale = len ? Math.max(len, bus) : 1;
      const how = ac === 'a320' && !own ? '<p class="hint">Его можно получить и без монет: сдай экзамен главы 4.</p>' : '';
      $('#hg-card').innerHTML = `
        ${real ? `<div class="hg-badge">НАСТОЯЩИЙ САМОЛЁТ</div>
          <dl class="specs">
            ${row('Кто построил', esc(real.maker))}${row('Страна', esc(real.country))}${row('Первый полёт', real.year ? esc(real.year) + ' год' : '')}
            ${row('Мест', real.seats ? num(real.seats) : '')}${row('Дальность', real.rangeKm ? num(real.rangeKm) + ' км' : '')}${row('Скорость', real.cruiseKmh ? num(real.cruiseKmh) + ' км/ч' : '')}
            ${row('Длина', real.lengthM ? String(real.lengthM).replace('.', ',') + ' м' : '')}${row('Размах крыльев', real.spanM ? String(real.spanM).replace('.', ',') + ' м' : '')}
          </dl>
          ${len ? `<div class="size-cmp" aria-label="Сравнение размеров"><div><span>Этот самолёт</span><i style="width:${Math.max(6, len / scale * 100)}%"></i><b>${String(len).replace('.', ',')} м</b></div><div><span>Автобус</span><i class="bus" style="width:${Math.max(6, bus / scale * 100)}%"></i><b>12 м</b></div></div>` : ''}
          ${real.fact ? `<div class="tip fact">💡 ${esc(real.fact)}</div>` : ''}` : `<div class="hg-badge fantasy">ВЫДУМАННЫЙ САМОЛЁТ</div>`}
        <p class="hg-blurb">${esc(d.blurb || '')}</p>
        <div class="hg-buy">
          ${own ? `<div class="hg-status ok">✓ Самолёт у тебя в ангаре</div>
            <button class="btn primary wide" data-do="use" ${p.free.aircraft === ac ? 'disabled' : ''}>${p.free.aircraft === ac ? 'Выбран для полётов' : 'Выбрать для полётов'}</button>`
    : `<div class="hg-status"><span>Цена</span><b>🪙 ${num(d.price || 0)}</b></div>${how}
            <button class="btn primary wide" data-do="buy" ${(p.coins || 0) >= (d.price || 0) ? '' : 'disabled'}>${(p.coins || 0) >= (d.price || 0) ? 'Купить' : 'Не хватает ' + num((d.price || 0) - (p.coins || 0)) + ' монет'}</button>`}
          ${skinOwn ? '' : `<button class="btn wide" data-do="buyskin" ${(p.coins || 0) >= skin.price ? '' : 'disabled'}>Раскраска «${esc(skin.name)}» — 🪙 ${skin.price}</button>`}
          ${flyable(p.free.city) ? '<button class="btn wide" data-do="trial">☁️ Пробный полёт</button>' : ''}
        </div>`;
      if (this.viewer && this.viewer.set) { try { this.viewer.set(ac, skin.id); } catch (e) { console.warn('3D-просмотр: не удалось показать самолёт', e); } }
      const cv = $('#hg-canvas'); if (cv) this.drawSkin(cv, ac, skin);
    }

    trialFlight(ac) {
      const p = Save.current(), c = flyable(p.free.city) ? p.free.city : 'moscow';
      const list = startsFor(c), code = (list.find(([v]) => !v.startsWith('air') && !v.startsWith('final')) || list[0])[0];
      this.showUI(false);
      this.g.startFlight({ city: c, aircraft: ac, start: this.buildStart(code, AIRCRAFT[ac], c), hours: 12, weather: WEATHER.clear, trial: true });
    }

    /* запасная 2D-картинка: настоящая текстура раскраски на силуэте самолёта (вид сбоку, нос вправо) */
    drawSkin(c, acId, k) {
      const g = c.getContext('2d');
      const W = c.width, H = c.height, s = W / 360;
      const def = AIRCRAFT[acId] || AIRCRAFT.c172;
      const ac = ['c172', 'shmel', 'strizh', 'a320', 'kometa'].includes(acId) ? acId : def.space ? 'kometa' : def.kind === 'jet' ? 'a320' : 'c172';
      g.clearRect(0, 0, W, H);
      if (k.glow || def.space) { g.fillStyle = 'rgba(255,255,255,.8)'; for (let i = 0; i < 40; i++) g.fillRect((i * 97 * s) % W, (i * 53 * s) % H, 1.5 * s, 1.5 * s); }
      let liv = null;
      try { liv = window.liveryPreview ? window.liveryPreview(ac === 'a320' ? 'a320' : ac === 'c172' || ac === 'shmel' ? 'c172' : 'jet', k.id) : null; } catch (e) { liv = null; }
      const col = (x) => (x === 'rainbow' ? '#7b4dff' : x);
      g.save(); g.scale(s, s);
      const w = 360, h = H / s;
      const shape = { c172: [w * 0.08, w * 0.9, 17], shmel: [w * 0.12, w * 0.84, 16], strizh: [w * 0.06, w * 0.94, 13], a320: [w * 0.04, w * 0.96, 17], kometa: [w * 0.03, w * 0.97, 12] }[ac];
      const [x0, x1, rr] = shape, cy = h * 0.56;
      g.fillStyle = col(k.tail);
      if (ac === 'kometa') { g.beginPath(); g.moveTo(x0 + 30, cy - 4); g.lineTo(x0 + 6, cy - 46); g.lineTo(x0 + 34, cy - 46); g.lineTo(x0 + 70, cy - 4); g.fill(); }
      else { g.beginPath(); g.moveTo(x0 + 18, cy - 4); g.lineTo(x0 + 2, cy - (ac === 'a320' ? 52 : 40)); g.lineTo(x0 + 22, cy - (ac === 'a320' ? 52 : 40)); g.lineTo(x0 + 58, cy - 4); g.fill(); }
      g.save(); g.beginPath();
      if (ac === 'kometa' || ac === 'strizh') { g.moveTo(x0, cy - rr * 0.6); g.lineTo(x1 - 60, cy - rr); g.quadraticCurveTo(x1, cy - rr * 0.2, x1, cy); g.quadraticCurveTo(x1 - 20, cy + rr * 0.9, x1 - 60, cy + rr); g.lineTo(x0, cy + rr * 0.6); g.closePath(); }
      else g.ellipse((x0 + x1) / 2, cy, (x1 - x0) / 2, rr, 0, 0, Math.PI * 2);
      g.clip();
      if (liv) g.drawImage(liv, 0, 0, liv.width, liv.height / 2, x0, cy - rr, x1 - x0, rr * 2); else { g.fillStyle = col(k.body); g.fillRect(x0, cy - rr, x1 - x0, rr * 2); g.fillStyle = col(k.main); g.fillRect(x0, cy - 3, x1 - x0, 6); }
      const sh = g.createLinearGradient(0, cy - rr, 0, cy + rr); sh.addColorStop(0, 'rgba(255,255,255,0.25)'); sh.addColorStop(0.5, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.3)'); g.fillStyle = sh; g.fillRect(x0, cy - rr, x1 - x0, rr * 2);
      g.restore();
      g.fillStyle = 'rgba(20,40,60,0.9)';
      if (ac === 'strizh' || ac === 'kometa') { g.beginPath(); g.ellipse(x1 - (ac === 'kometa' ? 80 : 70), cy - rr * 0.85, 30, 9, 0, Math.PI, 0); g.fill(); }
      else if (ac === 'c172') g.fillRect(x1 - 120, cy - rr + 3, 46, 11);
      else if (ac === 'a320') { g.beginPath(); g.moveTo(x1 - 26, cy - 8); g.lineTo(x1 - 14, cy - 8); g.lineTo(x1 - 8, cy - 3); g.lineTo(x1 - 26, cy - 3); g.fill(); }
      g.fillStyle = col(k.wing || k.body); g.strokeStyle = 'rgba(0,0,0,0.35)';
      if (ac === 'shmel') { g.fillRect(x0 + 90, cy - 40, 120, 8); g.fillRect(x0 + 100, cy + 14, 110, 7); g.fillStyle = '#5a3b22'; g.fillRect(x0 + 120, cy - 32, 3, 46); g.fillRect(x0 + 190, cy - 32, 3, 46); }
      else if (ac === 'c172') { g.fillRect(x0 + 100, cy - rr - 7, 130, 7); }
      else if (ac === 'kometa') { g.beginPath(); g.moveTo(x0 + 70, cy + 6); g.lineTo(x1 - 120, cy + 4); g.lineTo(x0 + 40, cy + 22); g.closePath(); g.fill(); }
      else { g.beginPath(); g.moveTo(x0 + 110, cy + 4); g.lineTo(x0 + 190, cy + 4); g.lineTo(x0 + 140, cy + 20); g.lineTo(x0 + 100, cy + 20); g.fill(); g.stroke(); }
      if (ac === 'c172' || ac === 'shmel') { g.fillStyle = '#ccc'; g.fillRect(x1 + 2, cy - 26, 4, 52); }
      if (ac === 'kometa' || ac === 'strizh') { const fg = g.createRadialGradient(x0 - 4, cy, 0, x0 - 4, cy, 26); fg.addColorStop(0, '#fff'); fg.addColorStop(0.4, ac === 'kometa' ? '#55ccff' : '#ff9a2a'); fg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = fg; g.fillRect(x0 - 30, cy - 26, 52, 52); }
      g.restore();
    }

    /* ---------- свободный полёт и перелёт между городами ---------- */
    showFree() {
      this.showUI(true);
      const p = Save.current(), f = p.free;
      if (!Save.hasPlane(f.aircraft)) f.aircraft = 'c172';
      const cities = cityList().filter(flyable);
      if (!cities.includes(f.city)) f.city = cities[0] || 'moscow';
      const canRoute = cities.length > 1;
      if (f.mode !== 'route' || !canRoute) f.mode = 'city';
      const route = f.mode === 'route';
      if (route && (!cities.includes(f.to) || f.to === f.city)) f.to = cities.find((c) => c !== f.city);
      const starts = startsFor(f.city);
      if (!starts.some((s) => s[0] === f.start)) f.start = starts[0][0];
      const d = AIRCRAFT[f.aircraft];
      const opt = (key, val, label, sub, locked) => `<button class="opt ${String(f[key]) === String(val) ? 'on' : ''} ${locked ? 'locked' : ''}" data-k="${key}" data-v="${esc(val)}" aria-pressed="${String(f[key]) === String(val)}"><b>${label}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</button>`;
      const cityOpt = (key, c) => opt(key, c, `${esc(cityOf(c).flag || '')} ${esc(cityOf(c).name)}`, cityOf(c).country);
      const km = route ? distKm(f.city, f.to) : 0, kmh = cruiseKmh(d);
      const range = (realOf(d) || {}).rangeKm || 0;
      const stops = range && km > range ? Math.ceil(km / range) - 1 : 0;
      const hasGlobe = route && !!(window.Globe && Globe.mount && window.THREE);
      const planes = AIRCRAFT_ORDER.filter((k) => AIRCRAFT[k]);
      const el = this.page({
        title: 'Полёт', cls: 'free-screen',
        kicker: route ? 'Взлетай в одном городе и лети в другой' : 'Без заданий: летай где хочешь',
        tabs: canRoute ? { items: [['city', '☁️', 'Над городом'], ['route', '🌐', 'Перелёт между городами']], on: route ? 'route' : 'city', go: (id) => { f.mode = id; Save.persist(); this.showFree(); } } : null,
        body: `
          <div class="free ${route ? 'is-route' : ''}">
            <section class="panel">
              <h3>${route ? 'Откуда' : 'Город'}</h3><div class="opts">${cities.map((c) => cityOpt('city', c)).join('')}</div>
              ${route ? `<h3>Куда</h3><div class="opts">${cities.filter((c) => c !== f.city).map((c) => cityOpt('to', c)).join('')}</div>` : `<h3>Откуда стартуем</h3><div class="opts wide">${starts.map(([v, l]) => opt('start', v, esc(l))).join('')}</div>`}
              <h3>Самолёт</h3><div class="opts">${planes.map((k) => opt('aircraft', k, esc(AIRCRAFT[k].short), Save.hasPlane(k) ? AIRCRAFT[k].role : '🔒 купи в ангаре', !Save.hasPlane(k))).join('')}</div>
            </section>
            <section class="panel">
              ${route ? `<div class="route-card">
                  ${hasGlobe ? '<div class="route-globe" id="route-globe"></div>' : ''}
                  <div class="tk-route big"><div><b>${esc(cityCode(f.city))}</b><small>${esc(cityOf(f.city).flag || '')} ${esc(cityOf(f.city).name)}</small></div><span class="tk-line">${PLANE}</span><div class="r"><b>${esc(cityCode(f.to))}</b><small>${esc(cityOf(f.to).flag || '')} ${esc(cityOf(f.to).name)}</small></div></div>
                  <dl class="specs"><div><dt>Расстояние</dt><dd>${km ? num(km) + ' км' : '—'}</dd></div><div><dt>Настоящий ${esc(d.short)} летит</dt><dd>${km ? durText(km / kmh) : '—'}</dd></div><div><dt>Скорость</dt><dd>${num(kmh)} км/ч</dd></div></dl>
                  ${stops ? `<p class="route-note">⛽ Настоящему ${esc(d.short)} не хватит топлива: без посадки он пролетает ${num(range)} км. В жизни пришлось бы сесть на дозаправку ${stops} ${stops === 1 ? 'раз' : stops < 5 ? 'раза' : 'раз'}. В игре долетишь без посадок.</p>` : ''}
                </div>` : `<p class="city-blurb">${esc(cityOf(f.city).blurb || '')}</p>`}
              <h3>Время суток</h3><div class="opts four">${TIMES.map(([v, l, ic]) => opt('hours', v, ic + ' ' + l)).join('')}</div>
              <h3>Погода</h3><div class="opts four">${WX.map(([v, l, ic]) => opt('weather', v, ic + ' ' + l)).join('')}</div>
            </section>
          </div>`,
        foot: `<span class="foot-note">${route ? `${esc(cityOf(f.city).name)} → ${esc(cityOf(f.to).name)} · ${esc(d.short)}` : `${esc(cityOf(f.city).name)} · ${esc(d.short)}`}</span><button class="btn primary big" id="fly">${route ? 'В путь ✈' : 'Взлетать ✈'}</button>`,
      });
      el.addEventListener('click', (e) => {
        const o = e.target.closest('.opt'); if (!o) return;
        if (o.classList.contains('locked')) { this.toastMenu('Этот самолёт можно купить в ангаре за монеты'); return; }
        const k = o.dataset.k; let v = o.dataset.v;
        if (k === 'hours') v = parseFloat(v);
        f[k] = v; Save.persist();
        const y = $('.scr-body', el).scrollTop; this.showFree(); $('#screens .scr-body').scrollTop = y;
      });
      $('#fly', el).onclick = () => this.launchFree();
      if (hasGlobe) {
        try {
          const gl = Globe.mount($('#route-globe'), { cities, current: f.city, routes: [{ from: f.city, to: f.to, done: false, locked: false }],
            onPick: (c) => { if (!cities.includes(c) || c === f.city) return; f.to = c; Save.persist(); this.showFree(); }, onRoute: () => {} });
          this.cleanups.push(() => gl && gl.dispose && gl.dispose());
          if (gl && gl.focus) gl.focus(f.to);
        } catch (e) { console.warn('Глобус не запустился', e); $('#route-globe').remove(); }
      }
    }

    buildStart(code, ac, cityId) {
      const parts = String(code || '').split(':');
      const jet = ac.kind === 'jet';
      if (parts[0] === 'air') {
        const C = CITIES[cityId] || {};
        const [lat, lon, hdg] = AIR_PTS[parts[1]] || [C.lat, C.lon, 90];
        return { type: 'air', lat, lon, alt: jet ? 4000 : 1500, hdg, speed: jet ? 230 : 100, throttle: jet ? 0.6 : 0.65 };
      }
      if (parts[0] === 'final') return { type: 'final', icao: parts[1], rwy: parts[2], dist: jet ? 8 : 4, alt: jet ? 2500 : 1500, speed: ac.v.app + (jet ? 15 : 5), flaps: jet ? 3 : 2, gear: true };
      return { type: 'runway', icao: parts[0], rwy: parts[1], flaps: jet ? 1 : 0 };
    }

    launchFree() {
      const f = Save.current().free, ac = AIRCRAFT[f.aircraft] || AIRCRAFT.c172;
      const route = f.mode === 'route' && f.to && f.to !== f.city;
      let code = f.start;
      if (route) { const list = startsFor(f.city); code = (list.find(([v]) => !v.startsWith('air') && !v.startsWith('final')) || list[0])[0]; }
      const cfg = { city: f.city, aircraft: ac.id, start: this.buildStart(code, ac, f.city), hours: f.hours, weather: WEATHER[f.weather] || WEATHER.clear };
      if (route) cfg.to = f.to;
      this.showUI(false);
      this.g.startFlight(cfg);
    }

    /* ---------- кабинет пилота: всё о пилоте на одном экране, вкладками ----------
       Удостоверение · Паспорт · Достижения · Журнал · Находки (если в игре есть пасхалки) · Код пилота.
       Вход один — плашка пилота на главном экране. */
    eggList() { return Array.isArray(window.EasterEggs) ? window.EasterEggs.filter((e) => e && e.id) : []; }
    eggsFound(p) {
      p = p || Save.current(); const out = {};
      try { const x = window.Extras && Extras.data && Extras.data(p); if (x && x.eggs) Object.assign(out, x.eggs); } catch (e) { /* модуль дополнений не загружен */ }
      if (p && p.eggs && typeof p.eggs === 'object') Object.assign(out, p.eggs);
      return out;
    }
    pilotTabs(on) {
      const X = window.Extras, p = Save.current();
      let freshStamp = false;
      try { const x = X && X.data && X.data(p); freshStamp = !!(x && Object.values(x.stamps || {}).some((s) => s && s.seen === false)); } catch (e) { freshStamp = false; }
      const items = [['licence', '🪪', 'Удостоверение']];
      if (X && X.showPassport) items.push(['passport', '🛂', 'Паспорт', freshStamp ? 'Новый штамп' : '']);
      if (X && X.showAchievements) items.push(['ach', '🏅', 'Достижения']);
      items.push(['log', '📒', 'Журнал']);
      if (this.eggList().length) items.push(['eggs', '🔎', 'Находки']);
      items.push(['code', '🔑', 'Код пилота', Save.needsBackup() ? 'Код ещё не сохранён' : '']);
      return { items, on, go: (id) => this.showPilot(id) };
    }
    /* страница кабинета: общая шапка и вкладки; этим пользуются и паспорт с достижениями из js/extras.js */
    pilotPage(tab, { body, cls }) {
      const p = Save.current();
      this.pilotTab = tab;
      const el = this.page({
        title: 'Пилот', kicker: esc(p.name) + ' · ' + esc(this.rankOf(p)), cls: 'pilot-screen ' + (cls || ''),
        right: '<button class="btn small" data-switch title="Выбрать другого пилота или добавить нового"><span aria-hidden="true">⇄</span> Сменить пилота</button>',
        tabs: this.pilotTabs(tab), body,
      });
      $('[data-switch]', el).onclick = () => this.showLogin();
      return el;
    }
    showPilot(tab) {
      this.showUI(true);
      const p = Save.current(); if (!p) return this.showLogin();
      const ok = this.pilotTabs().items.map((i) => i[0]);
      tab = tab || this.pilotTab || 'licence';
      if (!ok.includes(tab)) tab = 'licence';
      if (tab === 'passport') return Extras.showPassport(this);
      if (tab === 'ach') return Extras.showAchievements(this);
      if (tab === 'log') return this.showLog();
      if (tab === 'eggs') return this.showEggs();
      if (tab === 'code') return this.showCode();
      return this.showProfile();
    }

    /* вкладка «Журнал»: налёт, записи о миссиях, звания */
    showLog() {
      this.showUI(true);
      const p = Save.current(); if (!p) return this.showLogin();
      const L = p.log, pr = this.progress();
      const flown = AIRCRAFT_ORDER.filter((k) => AIRCRAFT[k] && (L.byAircraft[k] || 0) > 0);
      const rows = MISSIONS.filter((m) => p.missions[m.id]).map((m) => { const r = p.missions[m.id]; return `<tr><td class="mono">${esc(this.missionNo(m))}</td><td>${esc(m.title)}<small>${esc(cityOf(m.city).name)} · ${esc(planeOf(m.aircraft).short)}</small></td><td class="stars-line">${stars(r.stars || 0)}</td><td class="mono">${r.best || '—'}</td><td class="mono">${r.attempts || 0}</td></tr>`; }).join('');
      const ranks = CHAPTERS.filter((c) => c.rank).map((c) => { const ex = MISSIONS.find((m) => m.chapter === c.id && m.exam); const ok = ex && pr.st[ex.id].done; return `<li class="${ok ? 'done' : ''}"><span>${ok ? '🎖' : '○'}</span><b>${esc(c.rank)}</b><small>глава ${c.id} · ${esc(c.title)}</small></li>`; }).join('');
      this.pilotPage('log', {
        cls: 'log-screen',
        body: `
          <div class="stats">
            <div class="stat"><b>${this.hours(L.seconds)}</b><span>в небе</span></div>
            <div class="stat"><b>${L.flights}</b><span>полётов</span></div>
            <div class="stat"><b>${L.landings}</b><span>посадок</span></div>
            <div class="stat"><b>${L.crashes}</b><span>аварий</span></div>
            <div class="stat"><b>${pr.done}/${pr.total}</b><span>миссий</span></div>
            <div class="stat"><b>${(p.quiz && p.quiz.solved) || 0}</b><span>задачек решено</span></div>
          </div>
          <div class="log-cols">
            <section class="panel"><h3>Записи о миссиях</h3>${rows ? `<table class="log-table"><thead><tr><th>Рейс</th><th>Миссия</th><th>Звёзды</th><th>Оценка</th><th>Попыток</th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="empty">Здесь появятся твои полёты. Начни с первой миссии!</p>'}</section>
            <div>
              <section class="panel"><h3>Звания</h3><ol class="ranks">${ranks}</ol></section>
              <section class="panel"><h3>Налёт по самолётам</h3>${flown.length ? `<ul class="flown">${flown.map((k) => `<li><span>${esc(AIRCRAFT[k].short)}</span><b>${this.hours(L.byAircraft[k])}</b></li>`).join('')}</ul>` : '<p class="empty">Пока пусто.</p>'}</section>
            </div>
          </div>`,
      });
    }

    /* вкладка «Удостоверение»: имя, звание, итоги, цвет и значок */
    showProfile() {
      this.showUI(true);
      const p = Save.current();
      if (!p) return this.showLogin();
      const pr = this.progress(), L = p.log;
      const nextRank = CHAPTERS.find((c) => { if (!c.rank) return false; const ex = MISSIONS.find((m) => m.chapter === c.id && m.exam); return ex && !pr.st[ex.id].done; });
      let medals = '', stampsRow = '';
      try {
        const X = window.Extras, x = X && X.data && X.data(p);
        if (x && X.achievements) medals = `<div><dt>Медали</dt><dd>🏅 ${X.achievements.filter((a) => x.ach[a[0]]).length} из ${X.achievements.length}</dd></div>`;
        if (x) stampsRow = `<div><dt>Штампы</dt><dd>🛂 ${cityList().filter((c) => x.stamps[c]).length} из ${cityList().length}</dd></div>`;
      } catch (e) { /* модуль дополнений не загружен */ }
      const el = this.pilotPage('licence', {
        cls: 'profile-screen',
        body: `
          <div class="profile-cols">
            <section class="licence">
              <div class="lic-head"><span>УДОСТОВЕРЕНИЕ ПИЛОТА</span><span>${LOGO}</span></div>
              <div class="lic-body">
                ${avatar(p, 'xl')}
                <div class="lic-info">
                  <label class="field"><span>Имя пилота</span><span class="field-row"><input type="text" id="pname" maxlength="24" value="${esc(p.name)}" autocomplete="off"><button class="btn small" id="psave">Сохранить</button></span></label>
                  <div class="lic-rank">🎖 ${esc(this.rankOf(p))}</div>
                  ${nextRank ? `<div class="lic-next">Следующее звание — «${esc(nextRank.rank)}»: сдай экзамен главы ${nextRank.id}.</div>` : ''}
                  <dl class="specs">
                    <div><dt>Миссии</dt><dd>${pr.done} из ${pr.total}</dd></div><div><dt>Звёзды</dt><dd>★ ${pr.stars} из ${pr.total * 3}</dd></div>
                    <div><dt>Монеты</dt><dd>🪙 ${num(p.coins || 0)}</dd></div><div><dt>В небе</dt><dd>${this.hours(L.seconds)}</dd></div>
                    <div><dt>Посадок</dt><dd>${L.landings}</dd></div><div><dt>Самолётов</dt><dd>${AIRCRAFT_ORDER.filter((k) => Save.hasPlane(k)).length} из ${AIRCRAFT_ORDER.length}</dd></div>
                    ${medals}${stampsRow}
                  </dl>
                </div>
              </div>
              <div class="pbar big"><i style="width:${pct(pr.done, pr.total)}%"></i></div>
            </section>
            <div class="profile-side">
              <section class="panel">
                <h3>Цвет</h3>
                <div class="pick-row" role="group" aria-label="Цвет">${Save.COLORS.map((c, i) => `<button class="color-dot ${p.color === c ? 'on' : ''}" data-color="${c}" style="background:${c}" aria-label="Цвет ${i + 1}" aria-pressed="${p.color === c}"></button>`).join('')}</div>
                <h3>Значок</h3>
                <div class="pick-row" role="group" aria-label="Значок">${Save.AVATARS.map((a) => `<button class="icon-dot ${(p.avatar || '') === a ? 'on' : ''}" data-avatar="${a}" aria-label="${a ? 'Значок ' + a : 'Первая буква имени'}" aria-pressed="${(p.avatar || '') === a}">${a || esc((p.name[0] || 'П').toUpperCase())}</button>`).join('')}</div>
              </section>
              ${Save.needsBackup() ? `<button class="notice warn" data-tab-go="code"><span aria-hidden="true">🔑</span><span><b>Сохрани код пилота</b><small>Тогда прогресс не потеряется и откроется на другом устройстве.</small></span><span aria-hidden="true">›</span></button>` : ''}
            </div>
          </div>`,
      });
      const saveName = () => { const n = $('#pname').value.trim(); if (!n) { this.toastMenu('Имя не может быть пустым'); return; } Save.rename(p.id, n); this.toastMenu('Имя сохранено'); this.showProfile(); };
      $('#psave', el).onclick = saveName;
      $('#pname', el).addEventListener('keydown', (e) => { if (e.key === 'Enter') saveName(); });
      $$('[data-color]', el).forEach((b) => (b.onclick = () => { Save.setLook(p.id, b.dataset.color); this.showProfile(); }));
      $$('[data-avatar]', el).forEach((b) => (b.onclick = () => { Save.setLook(p.id, null, b.dataset.avatar); this.showProfile(); }));
      const ng = $('[data-tab-go]', el); if (ng) ng.onclick = () => this.showPilot(ng.dataset.tabGo);
    }

    /* вкладка «Код пилота»: перенос на другое устройство, вход по коду, удаление пилота */
    showCode() {
      this.showUI(true);
      const p = Save.current(); if (!p) return this.showLogin();
      const pr = this.progress(), needs = Save.needsBackup();
      const since = pr.done - ((p.backup && p.backup.done) || 0);
      const when = p.backup && p.backup.at ? new Date(p.backup.at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }) : '';
      const el = this.pilotPage('code', {
        cls: 'code-screen',
        body: `
          <div class="code-cols">
            <section class="panel transfer">
              ${needs ? '<div class="notice warn static"><span aria-hidden="true">🔑</span><span><b>Код ещё не сохранён</b><small>Сохрани его — тогда прогресс не потеряется, даже если браузер очистится.</small></span></div>' : ''}
              <h3>🔑 Код пилота</h3>
              <p>Код пилота — это весь твой прогресс в одной строчке. Сохрани его и введи на другом устройстве: все миссии, звёзды, монеты и самолёты появятся там.</p>
              <p class="hint">${when ? `Код сохраняли ${when}.${since > 0 ? ` С тех пор пройдено новых миссий: ${since}.` : ' Он свежий.'}` : 'Код ещё ни разу не сохраняли.'}</p>
              <div class="dlg-actions"><button class="btn primary" id="pexport">Сохранить код и перенести</button><button class="btn" id="pimport">У меня есть код</button>${needs ? '<button class="btn ghost" id="psnooze">Напомнить позже</button>' : ''}</div>
            </section>
            <section class="panel">
              <h3>Пилоты на этом устройстве</h3>
              <p>Играете вдвоём или втроём? У каждого свой пилот и свой прогресс. Выбрать другого пилота или добавить нового — кнопка «Сменить пилота» вверху справа.</p>
              <p class="hint">Удалить можно только этого пилота. Перед удалением сохрани код — по нему пилота можно вернуть.</p>
              <div class="dlg-actions"><button class="btn danger" id="pdel">Удалить пилота «${esc(p.name)}»</button></div>
            </section>
          </div>`,
      });
      $('#pexport', el).onclick = () => this.exportDialog(() => this.showCode());
      $('#pimport', el).onclick = () => this.importDialog();
      if ($('#psnooze', el)) $('#psnooze', el).onclick = () => { Save.snoozeBackup(); this.toastMenu('Хорошо, напомню, когда пройдёшь новые миссии'); this.showCode(); };
      $('#pdel', el).onclick = async () => {
        if (await this.ask('Удалить пилота?', `Пилот «${p.name}» и весь его прогресс исчезнут с этого устройства. Если хочешь вернуть его потом — сначала сохрани код пилота.`, [['no', 'Оставить', 'primary'], ['yes', 'Удалить навсегда', 'danger']]) === 'yes') { Save.remove(p.id); this.showLogin(); }
      };
    }

    /* вкладка «Находки»: пасхалки городов (список задаёт js/landmarks.js в window.EasterEggs) */
    showEggs() {
      this.showUI(true);
      const p = Save.current(); if (!p) return this.showLogin();
      const all = this.eggList(), got = this.eggsFound(p);
      const n = all.filter((e) => got[e.id]).length;
      const byCity = {};
      all.forEach((e) => { (byCity[e.city] = byCity[e.city] || []).push(e); });
      const order = cityList().filter((c) => byCity[c]).concat(Object.keys(byCity).filter((c) => !CITIES[c]));
      const when = (v) => (typeof v === 'number' && v > 1e12 ? new Date(v).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }) : '');
      this.pilotPage('eggs', {
        cls: 'eggs-screen',
        body: `
          <div class="x-ach-top"><div class="x-ach-meter"><span>Найдено <b>${n}</b> из ${all.length}</span><div class="pbar big"><i style="width:${pct(n, all.length)}%"></i></div></div>
            <p class="hint">Пасхалки — секреты, спрятанные в городах. Пролети рядом — и находка запишется сюда. Подсказки помогут искать.</p></div>
          ${order.map((c) => `<section class="panel eggs-city"><h3>${esc(cityOf(c).flag || '')} ${esc(cityOf(c).name)} · ${byCity[c].filter((e) => got[e.id]).length} из ${byCity[c].length}</h3>
            <div class="eggs-grid">${byCity[c].map((e) => { const ok = !!got[e.id]; return `<div class="egg ${ok ? 'got' : ''}"><span class="egg-ic" aria-hidden="true">${ok ? '🎉' : '❔'}</span><span class="egg-main"><b>${ok ? esc(e.name || 'Находка') : 'Ещё не найдено'}</b><small>${ok ? (when(got[e.id]) ? 'Найдено ' + when(got[e.id]) : 'Найдено') : 'Подсказка: ' + esc(e.hint || 'ищи над городом')}</small></span></div>`; }).join('')}</div></section>`).join('')}`,
      });
    }

    /* окно «код пилота»: показать, скопировать, сохранить файлом */
    async exportDialog(onClose) {
      const p = Save.current(); if (!p) return;
      let code;
      try { code = await Save.exportCode(p.id); } catch (e) { this.toastMenu('Не получилось создать код: ' + e.message); return; }
      const m = this.modal(`
        <h2>🔑 Код пилота «${esc(p.name)}»</h2>
        <ol class="steps"><li>Скопируй код или сохрани его файлом.</li><li>На другом устройстве открой игру и нажми «У меня есть код пилота».</li><li>Вставь код или выбери файл — прогресс появится там.</li></ol>
        <textarea id="code-out" class="code-box" readonly rows="5" spellcheck="false" aria-label="Код пилота">${esc(code)}</textarea>
        <p class="hint" id="code-msg">В коде ${num(code.length)} символов. Это не пароль от чего-то ещё — только прогресс в игре.</p>
        <div class="dlg-actions"><button class="btn primary" id="code-copy">Скопировать</button><button class="btn" id="code-file">Сохранить файлом</button><button class="btn ghost" data-close>Готово</button></div>`);
      const done = (t) => { Save.markExported(p.id); $('#code-msg', m.el).textContent = t; $('#code-msg', m.el).classList.add('ok'); };
      const close0 = m.el._close; m.el._close = () => { close0(); if (onClose) onClose(); };
      m.el.addEventListener('click', (e) => { if ((e.target === m.el || e.target.closest('[data-close]')) && onClose) onClose(); });
      const ta = $('#code-out', m.el);
      ta.onfocus = () => ta.select();
      $('#code-copy', m.el).onclick = async () => {
        let ok = false;
        try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(code); ok = true; } } catch (e) { ok = false; }
        if (!ok) { ta.focus(); ta.select(); try { ok = document.execCommand('copy'); } catch (e) { ok = false; } }
        if (ok) done('✓ Код скопирован. Вставь его в игру на другом устройстве.'); else $('#code-msg', m.el).textContent = 'Не получилось скопировать само. Выдели код и нажми Ctrl+C (на Mac — Cmd+C).';
      };
      $('#code-file', m.el).onclick = () => {
        const text = `Над городом — код пилота «${p.name}»\r\nСохранён: ${new Date().toLocaleString('ru-RU')}\r\nОткрой игру, нажми «У меня есть код пилота» и выбери этот файл.\r\n\r\n${code}\r\n`;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
        a.download = 'Код пилота ' + p.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() + '.txt';
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        done('✓ Файл сохранён в папку загрузок. Перенеси его на другое устройство.');
      };
    }

    /* окно «у меня есть код пилота»: вставить код или выбрать файл */
    importDialog() {
      const m = this.modal(`
        <h2>🔑 У меня есть код пилота</h2>
        <p>Вставь код, который сохранил на другом устройстве, или выбери файл с кодом.</p>
        <textarea id="code-in" class="code-box" rows="5" spellcheck="false" placeholder="NG1.d.…" aria-label="Код пилота"></textarea>
        <div class="dlg-actions left"><label class="btn file-btn">📄 Выбрать файл<input type="file" id="code-pick" accept=".txt,text/plain"></label><span class="hint" id="file-name"></span></div>
        <p class="msg" id="code-err" role="alert"></p>
        <div id="code-choice"></div>
        <div class="dlg-actions" id="code-main"><button class="btn primary" id="code-go">Войти по коду</button><button class="btn ghost" data-close>Отмена</button></div>`);
      const err = (t) => { $('#code-err', m.el).textContent = t || ''; };
      const finish = (prof, mode) => { const p = Save.importProfile(prof, mode); m.close(); this.toastMenu(`С возвращением, ${p.name}! Прогресс на месте.`); this.afterLogin(); };
      $('#code-pick', m.el).onchange = (e) => {
        const f = e.target.files && e.target.files[0]; if (!f) return;
        if (f.size > 2e6) { err('Этот файл слишком большой — это не файл с кодом пилота.'); return; }
        const rd = new FileReader();
        rd.onload = () => { $('#code-in', m.el).value = String(rd.result || ''); $('#file-name', m.el).textContent = f.name; err(''); };
        rd.onerror = () => err('Не получилось прочитать файл. Попробуй вставить код вручную.');
        rd.readAsText(f);
      };
      $('#code-go', m.el).onclick = async () => {
        err(''); $('#code-choice', m.el).innerHTML = '';
        let res;
        try { res = await Save.parseCode($('#code-in', m.el).value); } catch (e) { err(e.message); return; }
        const a = res.existing, b = res.profile;
        if (!a) return finish(b);
        const line = (t, x) => `<div class="cmp"><small>${t}</small><b>${esc(x.name)}</b><span>✈ ${Save.doneCount(x)} миссий · ★ ${Save.starsOf(x)} · 🪙 ${num(x.coins || 0)}</span></div>`;
        $('#code-choice', m.el).innerHTML = `<div class="choice"><p><b>Такой пилот уже есть на этом устройстве.</b> Что сделать?</p><div class="cmp-row">${line('На этом устройстве', a)}${line('В коде', b)}</div>
          <div class="dlg-actions"><button class="btn primary" id="c-merge">Объединить (лучшее из двух)</button><button class="btn" id="c-replace">Заменить тем, что в коде</button><button class="btn ghost" data-close>Отмена</button></div></div>`;
        $('#code-main', m.el).classList.add('hidden');
        $('#c-merge', m.el).onclick = () => finish(b, 'merge');
        $('#c-replace', m.el).onclick = () => finish(b, 'replace');
      };
    }

    /* ---------- настройки ---------- */
    showSettings() {
      const p = Save.current(), S = p.settings;
      const tg = (k, title, sub) => `<div class="set"><div class="lbl"><b>${title}</b><span>${sub}</span></div><button class="toggle ${S[k] ? 'on' : ''}" data-t="${k}" role="switch" aria-checked="${!!S[k]}" aria-label="${title}"></button></div>`;
      const seg = (k, title, sub, opts) => `<div class="set"><div class="lbl"><b>${title}</b><span>${sub}</span></div><div class="seg">${opts.map(([v, l]) => `<button class="${S[k] === v ? 'on' : ''}" data-s="${k}" data-v="${v}">${l}</button>`).join('')}</div></div>`;
      const y0 = $('#screens .settings') ? $('#screens .scr-body').scrollTop : 0;
      const el = this.page({
        title: 'Настройки', cls: 'settings-screen', backLabel: this.settingsFromPause ? 'Вернуться в полёт' : 'Назад',
        right: '<button class="btn small" id="set-keys" title="Все клавиши управления самолётом (F1)"><span aria-hidden="true">⌨️</span> Клавиши управления</button>',
        back: () => {
          if (this.settingsFromPause) { this.settingsFromPause = false; this.showUI(false); $('#pause').classList.remove('hidden'); }
          else this.showMenu();
        },
        body: `<div class="settings">
          <h3>Помощники пилота</h3>
          ${tg('kidGuide', 'Помощник-навигатор', 'Большая подсказка внизу экрана: что нажать прямо сейчас (стрелка и клавиша). Удобно детям.')}
          ${tg('voiceGuide', 'Помощник говорит вслух', 'Подсказки и задания читаются голосом по-русски.')}
          ${tg('autoTrim', 'Автотриммер', 'Cessna сама держит траекторию, когда вы отпускаете клавиши. Выключите для полного реализма.')}
          ${tg('autoRudder', 'Автокоординация', 'Педали работают сами в воздухе: развороты без скольжения.')}
          ${tg('hints', 'Подсказки инструктора', 'Советы по ситуации в нижней части экрана.')}
          ${tg('invertPitch', 'Инверсия тангажа', 'W — нос вверх, S — нос вниз (по умолчанию — как штурвал: W от себя).')}
          <h3>Графика и звук</h3>
          ${seg('quality', 'Качество графики', 'Если игра тормозит — выберите «Низкое».', [['low', 'Низкое'], ['medium', 'Среднее'], ['high', 'Высокое']])}
          ${seg('drawDistance', 'Дальность прорисовки', 'Сколько кварталов видно до горизонта.', [[12000, '12 км'], [22000, '22 км'], [40000, '40 км']])}
          ${window.Post ? `<div class="set"><div class="lbl"><b>Кинокартинка</b><span>Свечение солнца и огней, живые цвета неба${S.quality === 'low' ? '. Работает при среднем и высоком качестве графики.' : '. Если игра тормозит — выключите.'}</span></div><button class="toggle ${S.cinematic !== false ? 'on' : ''}" data-cine role="switch" aria-checked="${S.cinematic !== false}" aria-label="Кинокартинка"></button></div>` : ''}
          <div class="set"><div class="lbl"><b>Громкость</b><span>Двигатель, ветер, сигнализация.</span></div><input type="range" min="0" max="1" step="0.05" value="${S.volume}" id="vol" aria-label="Громкость"></div>
          ${tg('voice', 'Голосовые оповещения', '«Bank angle», «Pull up», отсчёт высоты на посадке — как в настоящем самолёте.')}
          <h3>Задачки во время полёта</h3>
          ${seg('quizEvery', 'Как часто', 'Через сколько минут полёта появляется задачка.', [[0, 'Выкл'], [2, '2 мин'], [3, '3 мин'], [4, '4 мин'], [5, '5 мин'], [7, '7 мин']])}
          <div class="set"><div class="lbl"><b>Какие задачки</b><span>Шахматы — мат в один ход; математика, русский и окружающий мир — 2 класс.</span></div>
            <div class="seg">${[['chess', '♞ Шахматы'], ['math', '➕ Математика'], ['spell', 'Аа Русский'], ['world', '🌍 Мир']].map(([k, l]) => `<button class="${(S.quizKinds || []).includes(k) ? 'on' : ''}" data-qk="${k}" aria-pressed="${(S.quizKinds || []).includes(k)}">${l}</button>`).join('')}</div></div>
          ${tg('autoPause', 'Пауза при переключении окна', 'Игра сама встаёт на паузу, если вы ушли в другое окно.')}
          <h3>Для проверки</h3>
          ${tg('unlockAll', 'Открыть все миссии и самолёты', 'Удобно, чтобы посмотреть всё сразу. Прогресс карьеры при этом не теряется.')}
        </div>`,
      });
      $('.scr-body', el).scrollTop = y0;
      $('#set-keys', el).onclick = () => this.toggleHelp(true);
      const cine = $('[data-cine]', el); if (cine) cine.onclick = () => { S.cinematic = S.cinematic === false; Save.persist(); this.showSettings(); };   // по умолчанию включена (js/post.js)
      $$('[data-t]', el).forEach((t) => t.addEventListener('click', () => { S[t.dataset.t] = !S[t.dataset.t]; Save.persist(); this.g.resize(); this.showSettings(); }));
      $$('[data-s]', el).forEach((b) => b.addEventListener('click', () => { const v = b.dataset.v; S[b.dataset.s] = isNaN(+v) ? v : +v; Save.persist(); this.g.resize(); if (this.g.world) this.g.world.settings = S; this.showSettings(); }));
      $$('[data-qk]', el).forEach((b) => b.addEventListener('click', () => { const k = b.dataset.qk; let a = S.quizKinds || []; a = a.includes(k) ? a.filter((x) => x !== k) : a.concat([k]); if (!a.length) a = [k]; S.quizKinds = a; Save.persist(); this.showSettings(); }));
      $('#vol', el).oninput = (e) => { S.volume = +e.target.value; this.g.audio.setVolume(S.volume); Save.persist(); };
    }

    /* ---------- справка ---------- */
    toggleHelp(on) {
      const h = $('#help');
      const show = on === undefined ? h.classList.contains('hidden') : on;
      if (!show) { h.classList.add('hidden'); return; }
      const sec = (t, rows) => `<div><h3>${t}</h3><div class="keys">${rows.map(([k, d]) => `<div class="key"><kbd>${k}</kbd><span>${d}</span></div>`).join('')}</div></div>`;
      h.innerHTML = `<div class="help" role="dialog" aria-modal="true" aria-label="Клавиши управления"><div class="help-top"><h2>⌨️ Клавиши управления</h2><button class="btn small" data-close>Закрыть <kbd>Esc</kbd></button></div>
        <p class="muted">Клавиши работают на любой раскладке. Поддерживается геймпад: левый стик — штурвал, курки — газ, бамперы — педали.</p>
        <div class="help-grid">
          ${sec('Штурвал', [['W / ↑', 'нос вниз (от себя)'], ['S / ↓', 'нос вверх (на себя)'], ['A / ←', 'крен влево'], ['D / →', 'крен вправо'], ['Q / E', 'педали: рыскание и руление'], ['[ / ]', 'триммер']])}
          ${sec('Двигатель и механизация', [['R / +', 'газ больше'], ['F / −', 'газ меньше (A320 на земле — реверс)'], ['Z', 'закрылки убрать на ступень'], ['X', 'закрылки выпустить на ступень'], ['G', 'шасси (A320)'], ['/', 'интерцепторы ARM (A320)'], ['.', 'воздушный тормоз (A320)']])}
          ${sec('Тормоза и системы', [['Пробел', 'тормоза (держать)'], ['B', 'стояночный тормоз'], ['I', 'автозапуск двигателя'], ['L', 'посадочные фары'], ['K', 'автопилот'], ['N', 'выбрать ILS следующей полосы']])}
          ${sec('Обзор', [['C / V', 'вид: сзади ↔ из кабины'], ['Мышь (тянуть)', 'осмотреться'], ['Колёсико', 'приблизить камеру'], ['Двойной клик', 'сбросить обзор'], ['H', 'скрыть панель в кабине'], ['M', 'карта города'], ['O', 'фоторежим: пауза, камера вокруг самолёта, снимок']])}
          ${sec('Игра', [['Esc / P', 'пауза и меню'], ['J', 'перелёт в другой город (в свободном полёте, после набора высоты)'], ['F1', 'эта справка']])}
          ${sec('Кабина', [['Клик', 'нажать кнопку, тумблер'], ['Колёсико', 'крутить ручки и рычаги'], ['Тянуть', 'рычаги газа и закрылков'], ['Shift + колёсико', 'крупный шаг'], ['Наведение', 'подсказка о приборе']])}
        </div>
        <div class="tip">Скорость — в узлах (1 узел ≈ 1,85 км/ч), высота — в футах (1 фут ≈ 0,3 м), вертикальная скорость — в футах в минуту. Так принято в авиации во всём мире.</div></div>`;
      h.classList.remove('hidden');
      if (this.kbd) setTimeout(() => { const c = $('#help [data-close]'); if (c) c.focus({ preventScroll: true }); }, 30);
    }

    /* ---------- карта в полёте ---------- */
    toggleMap(on) {
      const m = $('#map');
      const show = on === undefined ? m.classList.contains('hidden') : on;
      m.classList.toggle('hidden', !show);
      if (show) { this.mapZoom = this.mapZoom || 1; this.drawBigMap(); }
    }
    drawBigMap() {
      const W = this.g.world, ac = this.g.ac;
      if (!W) return;
      const c = $('#bigmap');
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      c.width = innerWidth * dpr; c.height = innerHeight * dpr;
      const g = c.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = '#081226'; g.fillRect(0, 0, innerWidth, innerHeight);
      const r = W.data.wide, img = W.wideImg;
      const z = this.mapZoom || 1;
      const scale = Math.min(innerWidth / (r[2] - r[0]), innerHeight / (r[3] - r[1])) * z;
      const cx = z > 1 && ac ? ac.p.x : (r[0] + r[2]) / 2, cz = z > 1 && ac ? ac.p.z : (r[1] + r[3]) / 2;
      const tp = (x, zz) => [innerWidth / 2 + (x - cx) * scale, innerHeight / 2 + (zz - cz) * scale];
      const [x0, y0] = tp(r[0], r[1]);
      if (img) g.drawImage(img, x0, y0, (r[2] - r[0]) * scale, (r[3] - r[1]) * scale);
      g.font = '600 12px system-ui, Arial'; g.textAlign = 'left';
      for (const l of Object.values(LANDMARKS[W.cityId] || {})) { const p = W.project(l.lat, l.lon); const [x, y] = tp(p.x, p.z); g.fillStyle = '#ffd38a'; g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); g.fillStyle = 'rgba(0,0,0,.6)'; g.fillText(l.name, x + 7, y + 5); g.fillStyle = '#fff'; g.fillText(l.name, x + 6, y + 4); }
      for (const A of Object.values(W.airports)) for (const e of Object.values(A.ends)) { const [x, y] = tp(e.x, e.z); g.fillStyle = '#9fe0ff'; g.fillText(e.ident, x - 8, y - 6); }
      const t = this.g.navTarget;
      if (t) { const [x, y] = tp(t.x, t.z); g.strokeStyle = '#ff5fd8'; g.lineWidth = 3; g.beginPath(); g.arc(x, y, 12, 0, 7); g.stroke(); g.fillStyle = '#ff5fd8'; g.font = '800 14px system-ui, Arial'; g.fillText(t.label || 'Цель', x + 16, y + 5); if (ac) { const [ax, ay] = tp(ac.p.x, ac.p.z); g.setLineDash([8, 6]); g.beginPath(); g.moveTo(ax, ay); g.lineTo(x, y); g.stroke(); g.setLineDash([]); } }
      if (ac) { const [x, y] = tp(ac.p.x, ac.p.z); g.save(); g.translate(x, y); g.rotate(ac.headingTrue * DEG); g.fillStyle = '#ffb23e'; g.strokeStyle = '#000'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -14); g.lineTo(10, 10); g.lineTo(0, 5); g.lineTo(-10, 10); g.closePath(); g.fill(); g.stroke(); g.restore(); }
      g.fillStyle = 'rgba(255,255,255,.5)'; g.font = '500 11px system-ui, Arial'; g.textAlign = 'right'; g.fillText('© участники OpenStreetMap', innerWidth - 12, innerHeight - 12);
    }

    /* ---------- загрузка ---------- */
    showLoading(on) {
      $('#loading').classList.toggle('hidden', !on);
      if (on) { this.loading(0, 'Готовим полёт…'); $('#ld-tip').textContent = TIPS[Math.floor(Math.random() * TIPS.length)]; }
    }
    loading(f, msg) { $('#ld-fill').style.width = Math.round(f * 100) + '%'; if (msg) $('#ld-msg').textContent = msg; }
    error(msg) {
      this.showUI(true);
      const el = this.show(`<div class="db-card err"><h2>Что-то пошло не так</h2><p>${esc(msg)}</p><div class="db-actions"><button class="btn primary" id="b">На главный экран</button></div></div>`, 'center-screen');
      $('#b', el).onclick = () => this.showMenu();
    }

    /* ---------- HUD ---------- */
    showHUD(on) { $('#hud').classList.toggle('hidden', !on); if (!on) { $('#panel').style.display = 'none'; document.body.classList.remove('in-cockpit'); $('#crash').classList.add('hidden'); } if (on) document.body.classList.add('world-ready'); }
    resetFlightUI() { this.listKey = null; this.guideSig = null; $('#guide').className = 'hidden'; $('#atc').classList.add('hidden'); clearTimeout(this.atcT); $('#toast').innerHTML = ''; $('#crash').classList.add('hidden'); $('#warn').innerHTML = ''; $('#coach').textContent = ''; }
    showPause(on) { $('#pause').classList.toggle('hidden', !on); if (on) { const b = $('#pause [data-act="resume"]'); if (b) setTimeout(() => b.focus(), 30); } }
    flash(t) { const f = $('#flash'); f.textContent = t; f.classList.add('on'); clearTimeout(this.flashT); this.flashT = setTimeout(() => f.classList.remove('on'), 1400); }
    toast(t, kind = 'info') { const d = document.createElement('div'); d.className = 't ' + kind; d.textContent = t; $('#toast').appendChild(d); setTimeout(() => d.remove(), 4500); }
    atc(t) { const a = $('#atc'); a.querySelector('span').textContent = t; a.classList.remove('hidden'); clearTimeout(this.atcT); this.atcT = setTimeout(() => a.classList.add('hidden'), 9000); }
    crashFlash() { if (!reduced()) document.body.animate([{ filter: 'brightness(2)' }, { filter: 'none' }], { duration: 500 }); }
    freeCrash(reason) {
      const c = $('#crash');
      c.innerHTML = `<div class="box"><h2>Авария</h2><p>${esc(reason)}</p><div class="dlg-actions"><button class="btn primary" id="cr-again">Ещё раз</button><button class="btn ghost" id="cr-menu">На главный экран</button></div></div>`;
      c.classList.remove('hidden');
      $('#cr-again').onclick = () => { c.classList.add('hidden'); this.g.exitFlight(); this.g.startFlight(this.g.cfg); };
      $('#cr-menu').onclick = () => { c.classList.add('hidden'); this.g.exitFlight(); this.showUI(true); this.showMenu(); };
    }

    updateHUD(dt) {
      const g = this.g, ac = g.ac;
      if (!ac) return;
      this.hudT += dt;
      this.updateTargetLabel();   // метка цели — каждый кадр
      if (this.hudT < 0.066) return;
      this.hudT = 0;
      const kt = ac.ias * KT, ft = ac.altFt;
      $('#hd-spd').textContent = Math.round(kt);
      $('#hd-spd2').textContent = Math.round(ac.ias * 3.6) + ' км/ч';
      $('#hd-alt').textContent = Math.round(ft / 10) * 10;
      $('#hd-alt2').textContent = Math.round(ac.p.y + ac.elev) + ' м';
      const vs = ac.vs * FPM;
      $('#hd-vs').textContent = (vs > 0 ? '+' : '') + Math.round(vs / 10) * 10;
      $('#hd-hdg').textContent = String(Math.round(ac.headingMag) % 360).padStart(3, '0');
      $('#hd-thr').style.width = Math.round(ac.ctrl.throttle * 100) + '%';
      $('#hd-thr2').textContent = ac.ctrl.reverse ? 'REV' : Math.round(ac.ctrl.throttle * 100) + '%';
      const fl = $('#hd-flaps'); fl.textContent = 'ЗАКР ' + ac.def.flaps.label[Math.round(ac.flaps)]; fl.className = 'chip' + (ac.flaps > 0.1 ? ' amb' : '');
      const gr = $('#hd-gear');
      if (ac.def.gearFixed) { gr.textContent = 'ШАССИ ✓'; gr.className = 'chip on'; }
      else { gr.textContent = ac.gearPos > 0.99 ? 'ШАССИ ▼▼▼' : ac.gearPos < 0.01 ? 'ШАССИ УБР' : 'ШАССИ …'; gr.className = 'chip' + (ac.gearPos > 0.99 ? ' on' : ac.gearPos > 0.01 ? ' amb' : ''); }
      const br = $('#hd-brk'); br.textContent = ac.ctrl.parking ? 'СТОЯНКА' : 'ТОРМОЗ'; br.className = 'chip' + (ac.ctrl.parking ? ' warn' : ac.ctrl.brakes > 0 ? ' amb' : '');
      const apc = $('#hd-ap'); apc.textContent = ac.ap.master ? 'AP ' + (ac.ap.lat === 'ROL' ? '' : ac.ap.lat) + ' ' + ac.ap.vert : 'AP'; apc.className = 'chip' + (ac.ap.master ? ' on' : '');
      const hz = $('#att-horizon');
      hz.style.transform = `rotate(${-ac.roll / DEG}deg) translateY(${clamp(ac.pitch / DEG * 2.2, -55, 55)}px)`;
      const ip = $('#att-input i');
      ip.style.left = (50 + ac.ctrl.roll * 38) + '%'; ip.style.top = (50 - ac.ctrl.pitch * 38) + '%';
      if (g.mission) {
        const o = g.mission.objectiveText();
        $('#obj-title').textContent = o.title;
        $('#obj-step').textContent = o.n ? `задача ${o.n} из ${o.total}` : '';
        $('#obj-text').textContent = o.text;
        $('#obj-extra').textContent = o.extra || '';
        $('#obj-key').textContent = o.hint || '';
        const key = g.mission.def.id + ':' + g.mission.step;
        if (this.listKey !== key) {
          this.listKey = key;
          $('#obj-list').innerHTML = g.mission.def.steps.map((st, i) => `<li class="${i < g.mission.step ? 'ok' : i === g.mission.step ? 'cur' : ''}">${i < g.mission.step ? '✓' : i === g.mission.step ? '▶' : '○'} ${esc(st.short)}</li>`).join('');
          const cur = $('#obj-list li.cur'); if (cur) $('#obj-list').scrollTop = Math.max(0, cur.offsetTop - $('#obj-list').offsetTop - 24);
        }
      } else {
        const to = g.cfg.to && CITIES[g.cfg.to];
        if (this.listKey !== 'free') { this.listKey = 'free'; $('#obj-list').innerHTML = ''; }
        $('#obj-title').textContent = to ? 'Перелёт' : g.cfg.trial ? 'Пробный полёт' : 'Свободный полёт';
        $('#obj-step').textContent = cityOf(g.cfg.city).name + (to ? ' → ' + to.name : '');
        $('#obj-text').textContent = ac.onGround && ac.gs < 2 ? 'Сними стояночный тормоз (B), полный газ (R) — и в небо. Esc — меню.' : to ? `Держи курс на ${to.name}. Карта — M, вид из кабины — C.` : 'Летай где хочешь. Карта — M, вид из кабины — C, все клавиши — F1.';
        $('#obj-extra').textContent = '';
        $('#obj-key').textContent = '';
      }
      const w = ac.crashed ? {} : ac.warn, list = [];
      if (ac.crashed) list.push(['АВАРИЯ', 'red']);
      if (w.pullUp) list.push(['PULL UP', 'red']); else if (w.sinkRate) list.push(['SINK RATE', 'amber']);
      if (w.stall) list.push(['СВАЛИВАНИЕ', 'red']);
      if (w.overspeed) list.push(['ПРЕВЫШЕНИЕ СКОРОСТИ', 'red']);
      if (w.bankAngle) list.push(['КРЕН', 'amber']);
      if (w.tooLowGear) list.push(['ШАССИ!', 'red']);
      if (w.flapOverspeed) list.push(['ЗАКРЫЛКИ', 'amber']);
      if (ac.engines.some((e) => e.failed)) list.push(['ОТКАЗ ДВИГАТЕЛЯ', 'red']);
      if (g.warnText) { list.push([g.warnText, 'amber']); g.warnText = ''; }
      const wsig = list.map((x) => x.join('|')).join(';');
      if (this.warnSig !== wsig) { this.warnSig = wsig; $('#warn').innerHTML = list.map(([t, c]) => `<div class="w ${c}">${esc(t)}</div>`).join(''); }
      const gd = g.guideNow;
      const gEl = $('#guide');
      if (gd) {
        const RU = { A: 'Ф', D: 'В', S: 'Ы', W: 'Ц', R: 'К', F: 'А', Q: 'Й', E: 'У', X: 'Ч', Z: 'Я', G: 'П', B: 'И', C: 'С', L: 'Д', K: 'Л', I: 'Ш', M: 'Ь', J: 'О' };
        const html = gd.keys.map((k) => `<span class="cap ${k.length > 2 ? 'wide' : ''}"><b>${esc(k)}</b>${RU[k] ? `<i>${RU[k]}</i>` : ''}</span>`).join('<em>+</em>');
        const sig = gd.icon + gd.text + gd.extra + html + gd.tone;
        if (this.guideSig !== sig) {
          this.guideSig = sig;
          gEl.className = 'tone-' + gd.tone;
          gEl.querySelector('.g-icon').textContent = gd.icon;
          gEl.querySelector('.g-text').textContent = gd.text;
          gEl.querySelector('.g-extra').textContent = gd.extra || '';
          gEl.querySelector('.g-keys').innerHTML = html;
          if (!reduced()) gEl.animate([{ transform: 'translateX(-50%) scale(1.04)' }, { transform: 'translateX(-50%) scale(1)' }], { duration: 220 });
        }
      } else if (!gEl.classList.contains('hidden')) { gEl.className = 'hidden'; this.guideSig = null; }
      $('#coach').textContent = gd ? '' : (g.coachText || '');
      const qn = g.quiz ? g.quiz.untilNext() : 0;
      $('#quiz-timer').textContent = qn ? '🧩 ' + Math.floor(qn / 60) + ':' + String(Math.floor(qn % 60)).padStart(2, '0') : '';
      this.drawMinimap();
    }

    updateTargetLabel() {
      const g = this.g, t = g.navTarget, el = $('#tgt');
      if (!t || !g.flying) { el.style.display = 'none'; return; }
      el.style.display = 'block';
      const v = new THREE.Vector3(t.x, (t.y || 0) + (t.runway ? 5 : 0), t.z);
      const d = Math.hypot(t.x - g.ac.p.x, t.z - g.ac.p.z);
      v.project(g.cam);
      const behind = v.z > 1;
      let x = (v.x * 0.5 + 0.5) * innerWidth, y = (-v.y * 0.5 + 0.5) * innerHeight;
      if (behind) { x = innerWidth - x; y = innerHeight - y; }
      const m = 60;
      const bottom = g.camera.mode === 'cockpit' && g.panel ? g.panel.panelTop - 20 : innerHeight - m;
      const edge = behind || x < m || x > innerWidth - m || y < m || y > bottom;
      el.classList.toggle('edge', edge);
      if (edge) {
        const cx = innerWidth / 2, cy = bottom / 2;
        let dx = x - cx, dy = y - cy;
        if (behind && Math.abs(dx) < 1 && Math.abs(dy) < 1) dy = 1;
        const s = Math.min((innerWidth / 2 - m) / Math.abs(dx || 1e-6), (bottom / 2 - m) / Math.abs(dy || 1e-6));
        x = cx + dx * s; y = cy + dy * s;
        el.querySelector('.tgt-arrow').style.transform = `rotate(${Math.atan2(dx, -dy)}rad)`;
      }
      el.style.left = x + 'px'; el.style.top = y + 'px';
      el.querySelector('.tgt-label').textContent = (t.label || 'Цель') + ' · ' + (d > 1852 ? (d / 1852).toFixed(1) + ' NM' : Math.round(d) + ' м');
    }

    drawMinimap() {
      const g = this.g, W = g.world, ac = g.ac;
      const c = $('#minimap');
      if (!W || !ac || g.camera.mode === 'cockpit') return;
      if (c.width < 10 || Math.abs(c.width - c.clientWidth * 2) > 2) { c.width = c.clientWidth * 2; c.height = c.clientHeight * 2; }
      const x = c.getContext('2d');
      const w = c.width, h = c.height;
      if (w < 10) return;
      const range = ac.def.kind === 'jet' ? 30000 : 12000;
      const img = W.wideImg, r = W.data.wide;
      x.save();
      x.fillStyle = '#0b1830'; x.fillRect(0, 0, w, h);
      x.translate(w / 2, h / 2);
      x.rotate(-ac.headingTrue * DEG);
      const k = w / range;
      if (img && r) {
        const sx = img.width / (r[2] - r[0]), sz = img.height / (r[3] - r[1]);
        x.drawImage(img, (ac.p.x - range * 0.75 - r[0]) * sx, (ac.p.z - range * 0.75 - r[1]) * sz, range * 1.5 * sx, range * 1.5 * sz, -range * 0.75 * k, -range * 0.75 * k, range * 1.5 * k, range * 1.5 * k);
      }
      x.strokeStyle = '#fff'; x.lineWidth = 4;
      for (const rw of W.runways) { x.beginPath(); x.moveTo((rw.x1 - ac.p.x) * k, (rw.z1 - ac.p.z) * k); x.lineTo((rw.x2 - ac.p.x) * k, (rw.z2 - ac.p.z) * k); x.stroke(); }
      const t = g.navTarget;
      if (t) {
        const tx = (t.x - ac.p.x) * k, tz = (t.z - ac.p.z) * k;
        x.strokeStyle = '#ff5fd8'; x.lineWidth = 3; x.setLineDash([10, 8]); x.beginPath(); x.moveTo(0, 0); x.lineTo(tx, tz); x.stroke(); x.setLineDash([]);
        x.fillStyle = '#ff5fd8'; x.beginPath(); x.arc(tx, tz, 9, 0, 7); x.fill();
      }
      x.restore();
      x.fillStyle = '#ffb23e'; x.beginPath(); x.moveTo(w / 2, h / 2 - 16); x.lineTo(w / 2 + 11, h / 2 + 12); x.lineTo(w / 2, h / 2 + 6); x.lineTo(w / 2 - 11, h / 2 + 12); x.closePath(); x.fill();
      x.fillStyle = 'rgba(255,255,255,.85)'; x.font = '700 22px system-ui, Arial'; x.textAlign = 'center';
      x.fillText('N', w / 2 + Math.sin(-ac.headingTrue * DEG) * (w / 2 - 18), h / 2 - Math.cos(-ac.headingTrue * DEG) * (h / 2 - 18) + 8);
    }
  }

  /* Другие модули могут добавить кнопку на главный экран: UI.homeActions.push({ id, icon, label, run(ui) }) */
  UI.homeActions = [];
  window.UI = UI;

  /* ---------- старт ---------- */
  window.addEventListener('DOMContentLoaded', async () => {
    Save.load();
    const game = new Game();
    game.audio = new Sound(SETTINGS_DEFAULT);
    const ui = new UI(game);
    game.quiz = new Quiz(game);
    Object.defineProperty(game.audio, 'settings', { get: () => game.settings });
    // На Яндекс Играх подключаем их SDK (локально его нет — работаем с сохранениями в браузере)
    if (/yandex|playhop|ya\.ru|yandex\.net/.test(location.hostname)) {
      await new Promise((res) => { const sc = document.createElement('script'); sc.src = '/sdk.js'; sc.onload = res; sc.onerror = res; document.head.appendChild(sc); });
    }
    await Save.initYandex();
    Save.gameReady();
    window.game = game;
    if (Save.current()) ui.showMenu(); else ui.showLogin();   // игра сама входит в последнего пилота
    window.addEventListener('pointerdown', () => game.audio.init(), { once: true });
  });
})();
