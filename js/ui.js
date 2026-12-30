/* Над городом — меню, брифинги, итоги, HUD. */
'use strict';

(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const stars = (n, max = 3) => Array.from({ length: max }, (_, i) => `<span class="${i < n ? '' : 'off'}">★</span>`).join('');
  const CITY_NAME = { nyc: 'Нью-Йорк', moscow: 'Москва' };
  const TIPS = [
    'Узел — морская миля в час: 1 узел ≈ 1,85 км/ч. Фут ≈ 30 см. Так считают скорость и высоту пилоты всего мира.',
    'Газ задаёт, набирает самолёт высоту или снижается, а штурвал — скорость. Запомните это, и пилотировать станет проще.',
    'На посадке смотрите на огни PAPI слева от полосы: два белых и два красных — вы точно на глиссаде.',
    'Здания и карты — настоящие, из открытых данных OpenStreetMap. Высоты небоскрёбов совпадают с реальными.',
    'Наведите мышь на любой прибор в кабине — появится подсказка, что он показывает.',
    'Над Гудзоном лёгкие самолёты летают только ниже 1300 футов — это реальное правило Нью-Йорка.',
    'A320 не даст свалиться: компьютеры ограничивают угол атаки и крен. Cessna — даст, будьте внимательны.',
  ];

  class UI {
    constructor(game) {
      this.g = game;
      game.ui = this;
      this.screens = $('#screens');
      this.hudT = 0;
      $('#topbar').addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) this.act(b.dataset.act); });
      $('#pause').addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) this.act(b.dataset.act); });
      $('#help').addEventListener('click', (e) => { if (e.target.id === 'help' || e.target.closest('[data-close]')) this.toggleHelp(false); });
      $('#map').addEventListener('click', () => this.toggleMap(false));
      $('#map').addEventListener('wheel', (e) => { this.mapZoom = clamp((this.mapZoom || 1) * (e.deltaY > 0 ? 0.85 : 1.18), 1, 8); this.drawBigMap(); }, { passive: true });
      window.addEventListener('keydown', (e) => {
        if (e.code === 'Escape' && !$('#help').classList.contains('hidden')) { this.toggleHelp(false); e.stopImmediatePropagation(); }
        if (e.code === 'Escape' && !$('#map').classList.contains('hidden')) { this.toggleMap(false); e.stopImmediatePropagation(); }
      }, true);
    }

    act(a) {
      const g = this.g;
      if (a === 'view') g.camera.toggle();
      if (a === 'map') this.toggleMap();
      if (a === 'help') this.toggleHelp(true);
      if (a === 'pause') g.togglePause(true);
      if (a === 'resume') g.togglePause(false);
      if (a === 'restart') { g.togglePause(false); g.exitFlight(); g.startFlight(g.cfg); }
      if (a === 'settings') { this.settingsFromPause = true; $('#pause').classList.add('hidden'); this.showUI(true); this.showSettings(); }
      if (a === 'quit') { g.exitFlight(); this.showUI(true); this.showMenu(); }
    }

    show(html, cls = '') { this.screens.innerHTML = `<div class="screen ${cls}">${html}</div>`; this.screens.scrollTop = 0; return this.screens.firstChild; }
    showUI(on) { $('#ui').classList.toggle('hidden', !on); }

    /* ---------- вход ---------- */
    showLogin() {
      this.showUI(true);
      const profs = Save.profiles();
      const yandex = Save.isYandex();
      const el = this.show(`
        <div class="login">
          <div class="hero">
            <div class="logo">НАД <em>ГОРОДОМ</em></div>
            <div class="tagline">Авиасимулятор · Москва и Нью-Йорк</div>
            <p style="margin-top:28px">Настоящие карты городов, честная физика полёта и полная кабина, где работает каждая кнопка. Пройдите путь от курсанта на Cessna 172 до капитана Airbus A320.</p>
            <p class="muted" style="font-size:13px">Карты: © участники OpenStreetMap (ODbL). Города, высоты зданий, аэропорты и полосы — реальные.</p>
          </div>
          <div class="card">
            <h2>${profs.length ? 'Кто летит?' : 'Создайте пилота'}</h2>
            <div class="profiles">${profs.map((p) => `
              <div class="profile" data-id="${p.id}">
                <div class="avatar" style="background:${p.color}">${esc(p.name[0] || 'П').toUpperCase()}</div>
                <div><div class="nm">${esc(p.name)}</div><div class="sub">${this.rankOf(p)} · ★ ${Object.values(p.missions).reduce((a, m) => a + (m.stars || 0), 0)} · ${this.hours(p.log.seconds)}</div></div>
                <div class="del" data-del="${p.id}" title="Удалить пилота">✕</div>
              </div>`).join('')}</div>
            <div style="margin-top:18px">
              <h3>${profs.length ? 'Новый пилот' : 'Ваше имя или позывной'}</h3>
              <div class="row"><input type="text" id="newname" maxlength="24" placeholder="Например, Катя" style="flex:1"><button class="btn primary" id="create">Создать</button></div>
              <p class="muted" style="font-size:13px;margin-bottom:0">Прогресс сохраняется на этом компьютере отдельно для каждого пилота.${yandex ? '' : ' На Яндекс Играх вход будет через аккаунт Яндекса, а сохранения — в облаке.'}</p>
              ${yandex && !Save.yandexAuthorized() ? '<button class="btn" id="yalogin" style="margin-top:10px;width:100%">Войти через Яндекс — сохранения в облаке</button>' : ''}
            </div>
          </div>
        </div>`);
      el.querySelectorAll('.profile').forEach((p) => p.addEventListener('click', (e) => {
        if (e.target.dataset.del) { if (confirm('Удалить пилота и весь его прогресс?')) { Save.remove(e.target.dataset.del); this.showLogin(); } return; }
        Save.select(p.dataset.id); this.afterLogin();
      }));
      const create = () => { const n = $('#newname').value.trim(); if (!n) { $('#newname').focus(); return; } Save.create(n); this.afterLogin(true); };
      $('#create').onclick = create;
      $('#newname').addEventListener('keydown', (e) => { if (e.key === 'Enter') create(); });
      if ($('#yalogin')) $('#yalogin').onclick = async () => { if (await Save.yandexLogin()) this.afterLogin(); };
      setTimeout(() => $('#newname') && !profs.length && $('#newname').focus(), 50);
    }

    afterLogin(isNew) {
      this.g.resize();
      const p = Save.current();
      if (isNew || !p.tutorialDone) this.showWelcome(); else this.showMenu();
    }

    showWelcome() {
      const p = Save.current();
      const el = this.show(`
        <div class="card next-card" style="max-width:760px;margin:10vh auto 0">
          <div class="kicker">Добро пожаловать, ${esc(p.name)}</div>
          <h2>Пять минут — и вы управляете самолётом</h2>
          <p class="muted" style="font-size:16px">Короткий интерактивный инструктаж покажет всё главное: как поднимать и опускать нос, поворачивать, работать газом и смотреть из кабины. Подсказки появляются по одной — вы просто делаете то, что написано. Разбиться в инструктаже нельзя.</p>
          <div class="row" style="margin-top:20px">
            <button class="btn primary" id="go">Начать инструктаж ✈</button>
            <button class="btn ghost" id="skip">Пропустить — я уже умею</button>
          </div>
        </div>`);
      $('#go').onclick = () => this.showBrief(MISSIONS[0]);
      $('#skip').onclick = () => { p.tutorialDone = true; Save.persist(); this.showMenu(); };
    }

    rankOf(p) {
      let r = 'Курсант';
      for (const ch of CHAPTERS) { if (!ch.rank) continue; const ex = MISSIONS.find((m) => m.chapter === ch.id && m.exam); if (ex && p.missions[ex.id] && p.missions[ex.id].done) r = ch.rank; }
      return r;
    }
    hours(sec) { const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60); return h ? `${h} ч ${m} мин` : `${m} мин`; }

    unlocked(m) {
      const p = Save.current();
      if (!p) return false;
      if (p.settings.unlockAll) return true;
      if (m.chapter === 0) return true;
      const list = MISSIONS.filter((x) => x.chapter === m.chapter);
      const i = list.indexOf(m);
      const req = CHAPTERS[m.chapter].requires;
      if (req !== null && req !== undefined) {
        const prevExam = MISSIONS.find((x) => x.chapter === req && x.exam);
        if (prevExam && !(p.missions[prevExam.id] && p.missions[prevExam.id].done)) return false;
      }
      if (i === 0) return true;
      const prev = list[i - 1];
      return !!(p.missions[prev.id] && p.missions[prev.id].done);
    }
    nextMission() {
      const p = Save.current();
      return MISSIONS.find((m) => this.unlocked(m) && !(p.missions[m.id] && p.missions[m.id].done)) || null;
    }

    /* ---------- главный экран: карта уровней ---------- */
    cityStats(city) {
      const p = Save.current();
      const list = MISSIONS.filter((m) => m.city === city);
      return { total: list.length, done: list.filter((m) => p.missions[m.id] && p.missions[m.id].done).length, stars: list.reduce((a, m) => a + ((p.missions[m.id] || {}).stars || 0), 0) };
    }
    missionPoint(m) {
      const map = window.CITY_MAPS && CITY_MAPS[m.city];
      if (!map) return null;
      const o = map.origin, kx = Math.cos(o[0] * DEG) * 111320, kz = 110574;
      const proj = (lat, lon) => ({ x: (lon - o[1]) * kx, z: -(lat - o[0]) * kz });
      const st = m.start;
      if (st.type === 'air') return proj(st.lat, st.lon);
      const mv = CITIES[m.city].magVar;
      for (const ap of map.airports) {
        if (ap.icao !== st.icao) continue;
        for (const r of ap.runways) {
          const dx = r.x2 - r.x1, dz = r.z2 - r.z1, h12 = wrap360(Math.atan2(dx, -dz) / DEG);
          let [a, b] = (r.ref || '').split('/').map((t) => t.trim().replace(/^0+(?=\d)/, ''));
          if (!isNaN(parseInt(a, 10)) && Math.abs(angDiff(h12 - mv, parseInt(a, 10) * 10)) > 60) [a, b] = [b, a];
          if (a === st.rwy) return st.type === 'final' ? { x: r.x1 - dx / Math.hypot(dx, dz) * 2500, z: r.z1 - dz / Math.hypot(dx, dz) * 2500 } : { x: r.x1, z: r.z1 };
          if (b === st.rwy) return st.type === 'final' ? { x: r.x2 + dx / Math.hypot(dx, dz) * 2500, z: r.z2 + dz / Math.hypot(dx, dz) * 2500 } : { x: r.x2, z: r.z2 };
        }
        const r = ap.runways[0]; return { x: r.x1, z: r.z1 };
      }
      return { x: 0, z: 0 };
    }

    showMenu() { this.showMap(); }

    showMap(city) {
      this.showUI(true);
      const p = Save.current();
      if (!p) return this.showLogin();
      const next = this.nextMission();
      city = city || this.mapCity || (next ? next.city : 'moscow');
      if (!(window.CITY_MAPS && CITY_MAPS[city])) city = 'moscow';
      this.mapCity = city;
      const total = MISSIONS.length, done = MISSIONS.filter((m) => p.missions[m.id] && p.missions[m.id].done).length;
      const cities = CITY_ORDER.filter((c) => window.CITY_MAPS && CITY_MAPS[c]);
      const el = this.show(`
        <div class="mapscreen">
          <div class="map-top">
            <div class="logo small">НАД <em>ГОРОДОМ</em></div>
            <div class="pilot-mini"><div class="avatar" style="background:${p.color}">${esc(p.name[0] || 'П').toUpperCase()}</div><div><b>${esc(p.name)}</b><span class="rank">${esc(this.rankOf(p))}</span></div></div>
            <div class="wallet"><span title="Монеты — тратьте в магазине">🪙 <b>${p.coins || 0}</b></span><span title="Звёзды за миссии">★ <b>${Save.totalStars()}</b></span><span title="Пройдено уровней">✈ <b>${done}/${total}</b></span></div>
            <div class="spacer"></div>
            <div class="top-actions">
              <button class="btn small" data-go="shop">🛍 Магазин</button>
              <button class="btn small" data-go="quiz">🧩 Задачки</button>
              <button class="btn small" data-go="free">◎ Свободный полёт</button>
              <button class="btn small" data-go="tut">✦ Инструктаж</button>
              <button class="btn small" data-go="log">▤ Книжка</button>
              <button class="btn small" data-go="settings">⚙</button>
              <button class="btn small" data-go="help">⌨</button>
              <button class="btn small ghost" data-go="logout" title="Сменить пилота">⇄</button>
            </div>
          </div>
          <div class="city-tabs">${cities.map((c) => { const st = this.cityStats(c); return `<button class="city-tab ${c === city ? 'on' : ''}" data-city="${c}"><b>${esc(CITIES[c].name)}</b><span>${st.done}/${st.total} · ★${st.stars}</span></button>`; }).join('')}</div>
          <div class="map-wrap">
            <canvas id="lvlmap"></canvas>
            <div id="pins"></div>
            <div class="map-legend"><span><i class="lg done"></i>пройден</span><span><i class="lg open"></i>доступен</span><span><i class="lg lock"></i>закрыт</span><span class="muted">Колёсико — масштаб · тянуть — двигать карту</span></div>
            <div id="lvlcard" class="card"></div>
          </div>
        </div>`, 'wide');
      el.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => {
        const go = b.dataset.go;
        if (go === 'shop') this.showShop();
        if (go === 'quiz') this.g.quiz.show(true);
        if (go === 'free') this.showFree();
        if (go === 'tut') this.showBrief(MISSIONS[0]);
        if (go === 'log') this.showLog();
        if (go === 'settings') this.showSettings();
        if (go === 'help') this.toggleHelp(true);
        if (go === 'logout') this.showLogin();
      }));
      el.querySelectorAll('.city-tab').forEach((b) => b.addEventListener('click', () => { this.mapView = null; this.selLevel = null; this.showMap(b.dataset.city); }));
      this.buildLevelMap(city);
    }

    buildLevelMap(city) {
      const map = CITY_MAPS[city];
      const p = Save.current();
      const wrap = $('.map-wrap'), cv = $('#lvlmap'), pins = $('#pins');
      const img = new Image();
      img.src = map.img;
      const list = MISSIONS.filter((m) => m.city === city);
      const rect = map.rect;
      // точки уровней; одинаковые места раздвигаем по кругу
      const pts = list.map((m) => ({ m, w: this.missionPoint(m) }));
      const groups = {};
      pts.forEach((q) => { const k = Math.round(q.w.x / 600) + ':' + Math.round(q.w.z / 600); (groups[k] = groups[k] || []).push(q); });
      Object.values(groups).forEach((g) => { if (g.length > 1) g.forEach((q, i) => { q.spread = { a: (i / g.length) * Math.PI * 2 - Math.PI / 2, n: g.length }; }); });
      // область просмотра: все уровни города
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
      pts.forEach((q) => { x0 = Math.min(x0, q.w.x); x1 = Math.max(x1, q.w.x); z0 = Math.min(z0, q.w.z); z1 = Math.max(z1, q.w.z); });
      if (!pts.length) { x0 = rect[0]; x1 = rect[2]; z0 = rect[1]; z1 = rect[3]; }
      const pad = Math.max(3500, (x1 - x0) * 0.25, (z1 - z0) * 0.25);
      const fit = { cx: (x0 + x1) / 2 + pad * 0.35, cz: (z0 + z1) / 2, span: Math.max(x1 - x0, z1 - z0) + pad * 2 };
      if (!this.mapView || this.mapView.city !== city) this.mapView = { city, cx: fit.cx, cz: fit.cz, span: fit.span };
      const V = this.mapView;
      const draw = () => {
        const W = wrap.clientWidth, H = wrap.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
        if (W < 10 || H < 10) return;
        cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px';
        const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
        const sc = Math.min(W, H) / V.span;
        const tp = (x, z) => [W / 2 + (x - V.cx) * sc, H / 2 + (z - V.cz) * sc];
        g.fillStyle = '#0b1220'; g.fillRect(0, 0, W, H);
        const [ix, iy] = tp(rect[0], rect[1]);
        if (img.complete) { g.globalAlpha = 0.92; g.drawImage(img, ix, iy, (rect[2] - rect[0]) * sc, (rect[3] - rect[1]) * sc); g.globalAlpha = 1; }
        // лёгкая виньетка
        const vg = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
        vg.addColorStop(0, 'rgba(5,8,14,0)'); vg.addColorStop(1, 'rgba(5,8,14,0.55)'); g.fillStyle = vg; g.fillRect(0, 0, W, H);
        // ориентиры
        g.font = '600 12px Inter, Arial';
        for (const l of Object.values(LANDMARKS[city] || {})) {
          const o = map.origin, kx = Math.cos(o[0] * DEG) * 111320;
          const [lx, ly] = tp((l.lon - o[1]) * kx, -(l.lat - o[0]) * 110574);
          g.fillStyle = 'rgba(255,211,138,0.95)'; g.beginPath(); g.arc(lx, ly, 2.5, 0, 7); g.fill();
          g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillText(l.name, lx + 6, ly + 5); g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillText(l.name, lx + 5, ly + 4);
        }
        // путь между уровнями
        const scr = pts.map((q) => { let [x, y] = tp(q.w.x, q.w.z); if (q.spread) { const r = Math.max(34, q.spread.n * 52 / (2 * Math.PI)); x += Math.cos(q.spread.a) * r; y += Math.sin(q.spread.a) * r; } return [x, y]; });
        g.strokeStyle = 'rgba(255,200,90,0.85)'; g.lineWidth = 3; g.setLineDash([8, 7]);
        g.beginPath(); scr.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); g.setLineDash([]);
        // метки
        pins.innerHTML = '';
        pts.forEach((q, i) => {
          const m = q.m, r = p.missions[m.id] || {};
          const ok = this.unlocked(m), isDone = !!r.done;
          const isNext = this.nextMission() === m;
          const b = document.createElement('button');
          b.className = 'pin ' + (isDone ? 'done' : ok ? 'open' : 'lock') + (isNext ? ' next' : '') + (m.exam ? ' exam' : '') + (this.selLevel === m.id ? ' sel' : '');
          b.style.left = scr[i][0] + 'px'; b.style.top = scr[i][1] + 'px';
          const chList = MISSIONS.filter((x) => x.chapter === m.chapter);
          const num = m.chapter === 0 ? 'И' : m.chapter + '.' + (chList.indexOf(m) + 1);
          b.title = m.title + (ok ? '' : ' (закрыт)');
          b.innerHTML = `<span class="pn">${num}${ok ? '' : '<i class="lk">🔒</i>'}</span>${isDone ? `<span class="ps">${'★'.repeat(r.stars || 0)}</span>` : ''}<span class="pt">${esc(m.title)}</span>`;
          b.onclick = (e) => { e.stopPropagation(); this.selLevel = m.id; this.levelCard(m); draw(); };
          pins.appendChild(b);
        });
      };
      img.onload = draw;
      draw();
      // перетаскивание и масштаб
      let drag = null;
      cv.onpointerdown = (e) => { drag = { x: e.clientX, y: e.clientY, cx: V.cx, cz: V.cz }; cv.setPointerCapture(e.pointerId); };
      cv.onpointermove = (e) => { if (!drag) return; const sc = Math.min(wrap.clientWidth, wrap.clientHeight) / V.span; V.cx = drag.cx - (e.clientX - drag.x) / sc; V.cz = drag.cz - (e.clientY - drag.y) / sc; draw(); };
      cv.onpointerup = () => { drag = null; };
      wrap.onwheel = (e) => { e.preventDefault(); V.span = clamp(V.span * (e.deltaY > 0 ? 1.15 : 0.87), 3000, 80000); draw(); };
      if (this.mapRO) this.mapRO.disconnect();
      this.mapRO = new ResizeObserver(() => { if ($('#lvlmap')) draw(); });
      this.mapRO.observe(wrap);
      const sel = list.find((m) => m.id === this.selLevel) || (this.nextMission() && this.nextMission().city === city ? this.nextMission() : list.find((m) => this.unlocked(m) && !(p.missions[m.id] || {}).done) || list[0]);
      if (sel) { this.selLevel = sel.id; this.levelCard(sel); draw(); }
      else $('#lvlcard').innerHTML = '<p class="muted">В этом городе пока нет уровней.</p>';
    }

    levelCard(m) {
      const p = Save.current(), r = p.missions[m.id] || {};
      const ch = CHAPTERS[m.chapter];
      const ok = this.unlocked(m);
      let lockText = '';
      if (!ok) {
        const req = ch.requires !== null && ch.requires !== undefined ? MISSIONS.find((x) => x.chapter === ch.requires && x.exam) : null;
        const prevList = MISSIONS.filter((x) => x.chapter === m.chapter); const prev = prevList[prevList.indexOf(m) - 1];
        if (req && !(p.missions[req.id] && p.missions[req.id].done)) lockText = `Откроется после экзамена «${req.title}» (глава ${req.chapter}).`;
        else if (prev) lockText = `Сначала пройдите уровень «${prev.title}».`;
      }
      const coins = r.done ? '10+ за улучшение' : missionCoins(m, 3) + ' за три звезды';
      const c = $('#lvlcard');
      c.innerHTML = `
        <div class="kicker">Глава ${m.chapter} · ${esc(ch.title)}${m.exam ? ' · ЭКЗАМЕН' : ''}</div>
        <h2>${esc(m.title)}</h2>
        <div class="meta"><span>✈ ${AIRCRAFT[m.aircraft].short}</span><span>📍 ${esc(CITIES[m.city].name)}</span><span>🪙 ${coins}</span></div>
        <div class="stars-line">${stars(r.stars || 0)}</div>
        <p class="muted" style="font-size:14px;margin:8px 0">${esc(m.brief)}</p>
        <h3>Задачи уровня (${m.steps.length})</h3>
        <ol class="tasks">${m.steps.map((st) => `<li>${esc(st.short)}</li>`).join('')}</ol>
        ${ok ? `<button class="btn primary" id="lvlgo" style="width:100%;margin-top:12px">${r.done ? 'Пройти снова' : 'Лететь ✈'}</button>` : `<div class="tip">🔒 ${esc(lockText)}</div>`}`;
      if (ok) $('#lvlgo').onclick = () => this.showBrief(m);
    }

    /* ---------- магазин: самолёты и раскраски ---------- */
    showShop() {
      const p = Save.current();
      let ac = this.shopAc || 'c172';
      const el = this.show(`
        <div class="back" id="back">← К карте</div>
        <div class="row"><h1 style="margin:0">Магазин</h1><div class="spacer"></div><div class="wallet big">🪙 <b>${p.coins || 0}</b></div></div>
        <p class="muted">Монеты дают за уровни (больше звёзд — больше монет), за экзамены и за каждую решённую задачку.</p>
        <h3 style="margin-top:18px">Самолёты</h3>
        <div class="planes">${AIRCRAFT_ORDER.map((k) => {
          const d = AIRCRAFT[k], own = Save.hasPlane(k);
          const how = k === 'a320' && !own ? `или экзамен главы 4` : '';
          return `<div class="plane-card ${k === ac ? 'cur' : ''} ${d.space ? 'space' : ''}" data-pick="${k}">
            <canvas data-plane="${k}" width="360" height="130"></canvas>
            <div class="row" style="gap:8px"><b>${esc(d.short)}</b><span class="muted" style="font-size:12px">${esc(d.role)}</span><div class="spacer"></div>${own ? '<span class="g-good" style="font-size:13px">✓ есть</span>' : `<span>🪙 ${d.price}</span>`}</div>
            <div class="muted" style="font-size:13px;line-height:1.4">${esc(d.blurb)}</div>
            ${own ? '' : `<button class="btn small primary" data-buyplane="${k}" ${p.coins >= d.price ? '' : 'disabled'}>Купить</button> <span class="muted" style="font-size:12px">${how}</span>`}
          </div>`; }).join('')}</div>
        <h3 style="margin-top:22px">Раскраски для «${esc(AIRCRAFT[ac].short)}» <span class="muted" style="font-size:12px;text-transform:none;letter-spacing:0">— нажмите на самолёт выше, чтобы выбрать другой</span></h3>
        <div class="skins">${SKINS.map((k) => {
          const own = p.owned.includes(k.id), cur = p.skins[ac] === k.id;
          return `<div class="skin ${cur ? 'cur' : ''}"><canvas data-skin="${k.id}" width="360" height="130"></canvas>
            <div class="row" style="gap:8px"><b>${esc(k.name)}</b>${k.glow ? '<span class="tag-glow">светится ночью</span>' : ''}<div class="spacer"></div>${own ? '' : `<span>🪙 ${k.price}</span>`}</div>
            ${cur ? '<button class="btn small" disabled>Выбрана</button>' : own ? `<button class="btn small" data-use="${k.id}">Выбрать</button>` : `<button class="btn small primary" data-buy="${k.id}" ${p.coins >= k.price ? '' : 'disabled'}>Купить</button>`}
          </div>`; }).join('')}</div>`);
      el.querySelectorAll('canvas[data-plane]').forEach((c) => this.drawSkin(c, c.dataset.plane, SKINS.find((k) => k.id === p.skins[c.dataset.plane]) || SKINS[0]));
      el.querySelectorAll('canvas[data-skin]').forEach((c) => this.drawSkin(c, ac, SKINS.find((k) => k.id === c.dataset.skin)));
      el.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', (e) => { if (e.target.closest('button')) return; this.shopAc = b.dataset.pick; this.showShop(); }));
      el.querySelectorAll('[data-buyplane]').forEach((b) => b.addEventListener('click', () => { if (Save.buyPlane(b.dataset.buyplane)) { this.g.audio.success(); this.shopAc = b.dataset.buyplane; this.toastMenu('Новый самолёт! Летайте на нём в «Свободном полёте».'); } this.showShop(); }));
      el.querySelectorAll('[data-use]').forEach((b) => b.addEventListener('click', () => { p.skins[ac] = b.dataset.use; Save.persist(); this.showShop(); }));
      el.querySelectorAll('[data-buy]').forEach((b) => b.addEventListener('click', () => { if (Save.buySkin(b.dataset.buy)) { p.skins[ac] = b.dataset.buy; Save.persist(); this.g.audio.success(); } this.showShop(); }));
      $('#back').onclick = () => this.showMap();
    }

    /* превью: настоящая текстура раскраски на силуэте самолёта (вид сбоку, нос вправо) */
    drawSkin(c, ac, k) {
      const g = c.getContext('2d');
      const W = c.width, H = c.height;
      const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, k.glow || AIRCRAFT[ac].space ? '#0b0f2a' : '#1a2a40'); bg.addColorStop(1, '#0b111b');
      g.fillStyle = bg; g.fillRect(0, 0, W, H);
      if (k.glow || AIRCRAFT[ac].space) { g.fillStyle = '#fff'; for (let i = 0; i < 40; i++) g.fillRect((i * 97) % W, (i * 53) % H, 1.5, 1.5); }
      const liv = window.liveryPreview(ac === 'a320' ? 'a320' : ac === 'c172' || ac === 'shmel' ? 'c172' : 'jet', k.id);
      const col = (x) => (x === 'rainbow' ? '#7b4dff' : x);
      const shape = { c172: [W * 0.08, W * 0.9, 17], shmel: [W * 0.12, W * 0.84, 16], strizh: [W * 0.06, W * 0.94, 13], a320: [W * 0.04, W * 0.96, 17], kometa: [W * 0.03, W * 0.97, 12] }[ac];
      const [x0, x1, rr] = shape, cy = H * 0.56;
      // хвост и крылья (сзади фюзеляжа)
      g.fillStyle = col(k.tail);
      if (ac === 'kometa') { g.beginPath(); g.moveTo(x0 + 30, cy - 4); g.lineTo(x0 + 6, cy - 46); g.lineTo(x0 + 34, cy - 46); g.lineTo(x0 + 70, cy - 4); g.fill(); }
      else { g.beginPath(); g.moveTo(x0 + 18, cy - 4); g.lineTo(x0 + 2, cy - (ac === 'a320' ? 52 : 40)); g.lineTo(x0 + 22, cy - (ac === 'a320' ? 52 : 40)); g.lineTo(x0 + 58, cy - 4); g.fill(); }
      // фюзеляж с текстурой
      g.save(); g.beginPath();
      if (ac === 'kometa' || ac === 'strizh') { g.moveTo(x0, cy - rr * 0.6); g.lineTo(x1 - 60, cy - rr); g.quadraticCurveTo(x1, cy - rr * 0.2, x1, cy); g.quadraticCurveTo(x1 - 20, cy + rr * 0.9, x1 - 60, cy + rr); g.lineTo(x0, cy + rr * 0.6); g.closePath(); }
      else g.ellipse((x0 + x1) / 2, cy, (x1 - x0) / 2, rr, 0, 0, Math.PI * 2);
      g.clip();
      g.drawImage(liv, 0, 0, liv.width, liv.height / 2, x0, cy - rr, x1 - x0, rr * 2);
      const sh = g.createLinearGradient(0, cy - rr, 0, cy + rr); sh.addColorStop(0, 'rgba(255,255,255,0.25)'); sh.addColorStop(0.5, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.3)'); g.fillStyle = sh; g.fillRect(x0, cy - rr, x1 - x0, rr * 2);
      g.restore();
      // кабина / окна
      g.fillStyle = 'rgba(20,40,60,0.9)';
      if (ac === 'strizh' || ac === 'kometa') { g.beginPath(); g.ellipse(x1 - (ac === 'kometa' ? 80 : 70), cy - rr * 0.85, 30, 9, 0, Math.PI, 0); g.fill(); }
      else if (ac === 'c172') g.fillRect(x1 - 120, cy - rr + 3, 46, 11);
      else if (ac === 'a320') { g.beginPath(); g.moveTo(x1 - 26, cy - 8); g.lineTo(x1 - 14, cy - 8); g.lineTo(x1 - 8, cy - 3); g.lineTo(x1 - 26, cy - 3); g.fill(); }
      // крыло
      const wc = col(k.wing || k.body);
      g.fillStyle = wc; g.strokeStyle = 'rgba(0,0,0,0.35)';
      if (ac === 'shmel') { g.fillRect(x0 + 90, cy - 40, 120, 8); g.fillRect(x0 + 100, cy + 14, 110, 7); g.fillStyle = '#5a3b22'; g.fillRect(x0 + 120, cy - 32, 3, 46); g.fillRect(x0 + 190, cy - 32, 3, 46); }
      else if (ac === 'c172') { g.fillRect(x0 + 100, cy - rr - 7, 130, 7); }
      else if (ac === 'kometa') { g.beginPath(); g.moveTo(x0 + 70, cy + 6); g.lineTo(x1 - 120, cy + 4); g.lineTo(x0 + 40, cy + 22); g.closePath(); g.fill(); }
      else { g.beginPath(); g.moveTo(x0 + 110, cy + 4); g.lineTo(x0 + 190, cy + 4); g.lineTo(x0 + 140, cy + 20); g.lineTo(x0 + 100, cy + 20); g.fill(); }
      // винт / пламя
      if (ac === 'c172' || ac === 'shmel') { g.fillStyle = '#ccc'; g.fillRect(x1 + 2, cy - 26, 4, 52); }
      if (ac === 'kometa' || ac === 'strizh') { const fg = g.createRadialGradient(x0 - 4, cy, 0, x0 - 4, cy, 26); fg.addColorStop(0, '#fff'); fg.addColorStop(0.4, ac === 'kometa' ? '#55ccff' : '#ff9a2a'); fg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = fg; g.fillRect(x0 - 30, cy - 26, 52, 52); }
    }

    /* ---------- старое меню (оставлено как список) ---------- */
    showMenuOld() {
      this.showUI(true);
      const p = Save.current();
      if (!p) return this.showLogin();
      const total = MISSIONS.length, done = MISSIONS.filter((m) => p.missions[m.id] && p.missions[m.id].done).length;
      const st = Save.totalStars();
      const next = this.nextMission();
      const nextCh = next ? CHAPTERS[next.chapter] : null;
      const path = CHAPTERS.filter((c) => c.rank).map((c) => {
        const ex = MISSIONS.find((m) => m.chapter === c.id && m.exam);
        const isDone = ex && p.missions[ex.id] && p.missions[ex.id].done;
        const cur = next && next.chapter === c.id;
        return `<div class="step ${isDone ? 'done' : cur ? 'cur' : ''}"><b>${isDone ? '✓ ' : ''}${esc(c.rank)}</b>${esc(c.title)}</div>`;
      }).join('');
      const el = this.show(`
        <div class="menu">
          <div>
            <div class="logo small" style="margin-bottom:26px">НАД <em>ГОРОДОМ</em></div>
            <div class="pilot">
              <div class="avatar" style="background:${p.color}">${esc(p.name[0] || 'П').toUpperCase()}</div>
              <div><div class="nm">${esc(p.name)}</div><span class="rank">${esc(this.rankOf(p))}</span></div>
            </div>
            <div class="stats">
              <div class="stat"><b>${st}</b><span>звёзд из ${total * 3}</span></div>
              <div class="stat"><b>${done}/${total}</b><span>миссий</span></div>
              <div class="stat"><b>${Math.round(p.log.seconds / 360) / 10}</b><span>часов налёта</span></div>
            </div>
            <div class="menu-actions" style="margin-top:18px">
              <button class="btn primary" data-go="career"><span class="ic">✈</span> Карьера <small>${done ? 'продолжить' : 'начать'}</small></button>
              <button class="btn" data-go="free"><span class="ic">◎</span> Свободный полёт <small>любой город</small></button>
              <button class="btn" data-go="tut"><span class="ic">✦</span> Инструктаж <small>5 минут</small></button>
              <button class="btn" data-go="log"><span class="ic">▤</span> Лётная книжка</button>
              <button class="btn" data-go="settings"><span class="ic">⚙</span> Настройки</button>
              <button class="btn" data-go="help"><span class="ic">⌨</span> Управление</button>
              <button class="btn ghost" data-go="logout"><span class="ic">⇄</span> Сменить пилота</button>
            </div>
          </div>
          <div class="card next-card">
            <div class="kicker">Цель игры</div>
            <h2>От курсанта до капитана</h2>
            <p class="muted">Шесть глав и экзамен в конце каждой. Сдали экзамен — получили новое звание и открыли следующую главу. Финал — легендарная посадка лайнера на Гудзон.</p>
            <div class="progress-line"><i style="width:${Math.round(done / total * 100)}%"></i></div>
            <div class="muted" style="font-size:13px">Пройдено ${Math.round(done / total * 100)}% карьеры</div>
            <div class="goal-path">${path}</div>
            ${next ? `
              <div style="margin-top:24px;padding-top:20px;border-top:1px solid var(--line)">
                <div class="kicker">Следующая миссия · глава ${next.chapter} · ${esc(nextCh.title)}</div>
                <h2 style="font-size:24px">${esc(next.title)}</h2>
                <div class="meta"><span>${CITY_NAME[next.city]}</span><span>${AIRCRAFT[next.aircraft].short}</span>${next.exam ? '<span>Экзамен</span>' : ''}</div>
                <p class="muted">${esc(next.brief)}</p>
                <button class="btn primary" id="playnext">Лететь →</button>
              </div>` : `<div style="margin-top:24px"><h2>Карьера пройдена! Вы — Капитан.</h2><p class="muted">Свободный полёт открыт со всеми самолётами. Попробуйте собрать все звёзды.</p></div>`}
          </div>
        </div>`);
      el.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => {
        const go = b.dataset.go;
        if (go === 'career') this.showCareer();
        if (go === 'free') this.showFree();
        if (go === 'tut') this.showBrief(MISSIONS[0]);
        if (go === 'log') this.showLog();
        if (go === 'settings') this.showSettings();
        if (go === 'help') this.toggleHelp(true);
        if (go === 'logout') this.showLogin();
      }));
      if ($('#playnext')) $('#playnext').onclick = () => this.showBrief(next);
    }

    /* ---------- карьера ---------- */
    showCareer() {
      const p = Save.current();
      const html = CHAPTERS.map((c) => {
        const list = MISSIONS.filter((m) => m.chapter === c.id);
        const chLocked = !list.some((m) => this.unlocked(m));
        const st = list.reduce((a, m) => a + ((p.missions[m.id] || {}).stars || 0), 0);
        return `<div class="card chapter ${chLocked ? 'locked' : ''}">
          <div class="chapter-head"><span class="num">ГЛАВА ${c.id}</span><span class="t">${esc(c.title)}</span><span class="s">${esc(c.sub)}</span>
            <span class="rk">${c.rank ? 'Звание: ' + esc(c.rank) + ' · ' : ''}★ ${st}/${list.length * 3}</span></div>
          <div class="missions">${list.map((m, i) => {
            const r = p.missions[m.id] || {};
            const ok = this.unlocked(m);
            return `<div class="mission ${ok ? '' : 'locked'} ${m.exam ? 'exam' : ''}" data-id="${m.id}">
              ${m.exam ? '<span class="tag">ЭКЗАМЕН</span>' : ''}
              <div class="mn">${c.id}.${i + 1} · <span class="city">${CITY_NAME[m.city]} · ${AIRCRAFT[m.aircraft].short}</span></div>
              <div class="mt">${ok ? '' : '🔒 '}${esc(m.title)}</div>
              <div class="stars">${stars(r.stars || 0)}</div>
            </div>`;
          }).join('')}</div></div>`;
      }).join('');
      const el = this.show(`<div class="back" id="back">← К карте</div><h1>Карьера</h1><p class="muted">Миссии открываются по порядку. Экзамен в конце главы открывает следующую. За каждую миссию — до трёх звёзд.</p><div class="chapters">${html}</div>`);
      $('#back').onclick = () => this.showMenu();
      el.querySelectorAll('.mission').forEach((m) => m.addEventListener('click', () => {
        const def = MISSIONS.find((x) => x.id === m.dataset.id);
        if (!this.unlocked(def)) { this.toastMenu('Сначала пройдите предыдущую миссию'); return; }
        this.showBrief(def);
      }));
    }

    toastMenu(t) { const d = document.createElement('div'); d.textContent = t; Object.assign(d.style, { position: 'fixed', bottom: '30px', left: '50%', transform: 'translateX(-50%)', background: '#1a2230', padding: '12px 18px', borderRadius: '10px', zIndex: 99, border: '1px solid rgba(255,255,255,.15)' }); document.body.appendChild(d); setTimeout(() => d.remove(), 2200); }

    /* ---------- брифинг ---------- */
    showBrief(m) {
      const ch = CHAPTERS[m.chapter];
      const w = m.weather || {};
      const timeStr = String(Math.floor(m.hours)).padStart(2, '0') + ':' + String(Math.round((m.hours % 1) * 60)).padStart(2, '0');
      const wind = w.wind && w.wind[1] ? `Ветер ${String(w.wind[0]).padStart(3, '0')}° / ${w.wind[1]} уз${w.gust ? ', порывы' : ''}` : 'Штиль';
      const vis = (w.vis || 30000) < 8000 ? 'Видимость ' + (w.vis / 1000).toFixed(0) + ' км' : 'Хорошая видимость';
      const cloud = (w.cover || 0) > 0.6 ? 'Облачность ' + Math.round((w.base || 1000) * FT / 100) * 100 + ' фт' : (w.cover || 0) > 0.3 ? 'Переменная облачность' : 'Ясно';
      const el = this.show(`
        <div class="back" id="back">← Назад</div>
        <div class="kicker" style="color:var(--amber2);font-size:12px;letter-spacing:.14em;font-weight:700">ГЛАВА ${m.chapter} · ${esc(ch.title).toUpperCase()}${m.exam ? ' · ЭКЗАМЕН' : ''}</div>
        <h1>${esc(m.title)}</h1>
        <div class="meta"><span>📍 ${CITY_NAME[m.city]}</span><span>✈ ${AIRCRAFT[m.aircraft].name}</span><span>🕒 ${timeStr}</span><span>${wind}</span><span>${cloud}</span><span>${vis}</span></div>
        <div class="brief">
          <div class="card">
            <p class="story" style="margin-top:0">${esc(m.brief)}</p>
            <h3 style="margin-top:18px">Что нужно сделать</h3>
            <ul class="goals">${m.goals.map((g) => `<li>${esc(g)}</li>`).join('')}</ul>
          </div>
          <div class="card">
            <h3>Управление в этой миссии</h3>
            <div class="keys">${m.keys.map(([k, d]) => `<div class="key"><kbd>${esc(k)}</kbd><span>${esc(d)}</span></div>`).join('')}</div>
            <div class="key" style="margin-top:8px"><kbd>Esc</kbd><span>пауза · <kbd>F1</kbd> все клавиши</span></div>
            <div class="tip">💡 ${esc(m.tip)}</div>
            <div class="row" style="margin-top:20px"><button class="btn" id="readaloud">🔊 Прочитать вслух</button><button class="btn primary" id="fly" style="flex:1">Начать полёт ✈</button></div>
            <div class="muted" style="font-size:12px;margin-top:10px;text-align:center">Подсказки по шагам появятся в левом верхнем углу экрана</div>
          </div>
        </div>`);
      $('#back').onclick = () => (m.id === 'tut' && !Save.current().tutorialDone ? this.showWelcome() : this.showMap(m.city));
      $('#fly').onclick = () => { if (window.speechSynthesis) speechSynthesis.cancel(); this.launchMission(m); };
      $('#readaloud').onclick = () => { this.g.audio.init(); this.g.audio.sayRu(m.title + '. ' + m.brief + ' Что нужно сделать: ' + m.goals.join('. ') + '. Совет: ' + m.tip); };
    }

    launchMission(m) {
      this.showUI(false);
      this.g.startFlight({ mission: m, city: m.city, aircraft: m.aircraft, start: m.start, hours: m.hours, weather: m.weather, view: m.start.cold ? 'chase' : 'chase' });
    }

    /* ---------- итоги ---------- */
    debrief(m, res) {
      this.showUI(true);
      const p = Save.current();
      const idx = MISSIONS.indexOf(m);
      const next = MISSIONS.slice(idx + 1).find((x) => this.unlocked(x));
      const rows = res.metrics.map((x) => `<tr><td>${esc(x.name)}</td><td class="g-${x.grade}">${esc(x.value)}</td></tr>`).join('')
        + res.penalties.slice(0, 5).map((x) => `<tr><td class="muted">${esc(x.reason)}</td><td class="g-bad">−${Math.round(x.points)}</td></tr>`).join('');
      const ch = CHAPTERS[m.chapter];
      const rankUp = res.success && m.exam && ch.rank;
      const advice = res.success ? '' : this.adviceFor(res.reason, m);
      const el = this.show(`
        <div class="debrief">
          <div class="result-title ${res.success ? 'ok' : 'fail'}">${res.success ? (m.finale ? 'Чудо на Гудзоне' : 'Миссия выполнена') : 'Миссия не выполнена'}</div>
          <div class="muted">${esc(m.title)}</div>
          ${res.success ? `<div class="big-stars">${[0, 1, 2].map(() => '<span>★</span>').join('')}</div><div class="score">Оценка: ${res.score} / 100</div>` : `<p style="font-size:18px;margin:18px 0 6px">${esc(res.reason || '')}</p>`}
          ${res.success ? `<p class="final-text">${esc(m.final)}</p>` : `<div class="tip" style="text-align:left;max-width:620px;margin:12px auto">💡 ${esc(advice)}</div>`}
          ${res.coins ? `<div class="coins-won">+${res.coins} 🪙 <span class="muted">всего ${p.coins}</span></div>` : ''}
          ${rankUp ? `<div class="rank-up">Новое звание<br><b>${esc(ch.rank)}</b></div>` : ''}
          ${rows ? `<table>${rows}</table>` : ''}
          <div class="row" style="justify-content:center;margin-top:18px">
            ${res.success && next ? '<button class="btn primary" id="next">Следующая миссия →</button>' : ''}
            <button class="btn ${res.success ? '' : 'primary'}" id="retry">${res.success ? 'Улучшить результат' : 'Попробовать снова'}</button>
            <button class="btn ghost" id="menu">К карте</button>
          </div>
        </div>`);
      if (res.success) el.querySelectorAll('.big-stars span').forEach((s, i) => setTimeout(() => { if (i < res.stars) { s.classList.add('on'); this.g.audio.beep(880 + i * 220, 0.18, 'sine', 0.1); } }, 350 + i * 320));
      if ($('#next')) $('#next').onclick = () => this.showBrief(next);
      $('#retry').onclick = () => this.launchMission(m);
      $('#menu').onclick = () => this.showMap(m.city);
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

    /* ---------- свободный полёт ---------- */
    showFree() {
      const p = Save.current();
      const f = p.free;
      if (!Save.hasPlane(f.aircraft)) f.aircraft = 'c172';
      const starts = {
        nyc: [['KLGA:22', 'Ла-Гуардия, полоса 22'], ['KLGA:13', 'Ла-Гуардия, полоса 13'], ['KJFK:4R', 'Кеннеди, полоса 4R'], ['KJFK:31L', 'Кеннеди, полоса 31L'], ['KEWR:4L', 'Ньюарк, полоса 4L'], ['air:hudson', 'В воздухе над Гудзоном'], ['air:liberty', 'В воздухе у Статуи Свободы'], ['final:KLGA:22', 'На посадочной прямой LGA 22']],
        moscow: [['UUWW:24', 'Внуково, полоса 24'], ['UUWW:6', 'Внуково, полоса 06'], ['UUWW:19', 'Внуково, полоса 19'], ['air:kremlin', 'В воздухе над Кремлём'], ['air:city', 'В воздухе у Москва-Сити'], ['final:UUWW:24', 'На посадочной прямой ВПП 24']],
        spb: [['ULLI:28R', 'Пулково, полоса 28R'], ['ULLI:10L', 'Пулково, полоса 10L'], ['air:neva', 'В воздухе над Невой'], ['air:lakhta', 'В воздухе у Лахта-центра'], ['final:ULLI:28R', 'На посадочной прямой 28R']],
        paris: [['LFPO:24', 'Орли, полоса 24'], ['LFPB:7', 'Ле Бурже, полоса 07'], ['air:eiffel', 'В воздухе у Эйфелевой башни'], ['air:seine', 'В воздухе над Сеной'], ['final:LFPO:24', 'На посадочной прямой Орли 24']],
        london: [['EGLC:27', 'Лондон-Сити, полоса 27'], ['EGLL:27R', 'Хитроу, полоса 27R'], ['air:thames', 'В воздухе над Темзой'], ['air:canary', 'В воздухе у Канэри-Уорф'], ['final:EGLL:27R', 'На посадочной прямой Хитроу 27R']],
        tokyo: [['RJTT:34R', 'Ханэда, полоса 34R'], ['air:tower', 'В воздухе у Токийской телебашни'], ['air:skytree', 'В воздухе у Скайтри'], ['air:bay', 'В воздухе над заливом']],
      };
      if (!CITY_MAPS[f.city]) f.city = 'moscow';
      // убираем старты на аэродромы, которых нет в данных
      const aps = (CITY_MAPS[f.city].airports || []).map((a) => a.icao);
      starts[f.city] = starts[f.city].filter(([v]) => v.startsWith('air') || aps.includes(v.split(':')[v.startsWith('final') ? 1 : 0]));
      if (!starts[f.city].some((s) => s[0] === f.start)) f.start = starts[f.city][0][0];
      const times = [[7, 'Рассвет'], [12, 'День'], [18.6, 'Закат'], [22, 'Ночь']];
      const wx = [['clear', 'Ясно'], ['clouds', 'Облачно'], ['wind', 'Ветрено'], ['fog', 'Туман']];
      const opt = (key, val, label, sub, locked) => `<div class="opt ${f[key] === val ? 'on' : ''} ${locked ? 'locked' : ''}" data-k="${key}" data-v="${val}">${esc(label)}${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
      const el = this.show(`
        <div class="back" id="back">← К карте</div>
        <h1>Свободный полёт</h1><p class="muted">Без заданий: летайте где хотите, тренируйте посадки, смотрите на город.</p>
        <div class="free">
          <div class="card"><h3>Город</h3><div class="opts">${CITY_ORDER.filter((c) => CITY_MAPS[c]).map((c) => opt('city', c, CITIES[c].name, CITIES[c].sub)).join('')}</div>
            <h3 style="margin-top:18px">Самолёт</h3><div class="opts">${AIRCRAFT_ORDER.map((k) => opt('aircraft', k, AIRCRAFT[k].short, Save.hasPlane(k) ? AIRCRAFT[k].role : '🔒 в магазине', !Save.hasPlane(k))).join('')}</div>
            <h3 style="margin-top:18px">Старт</h3><div class="opts">${starts[f.city].map(([v, l]) => opt('start', v, l)).join('')}</div></div>
          <div class="card"><h3>Время суток</h3><div class="opts">${times.map(([v, l]) => opt('hours', v, l)).join('')}</div>
            <h3 style="margin-top:18px">Погода</h3><div class="opts">${wx.map(([v, l]) => opt('weather', v, l)).join('')}</div>
            <p class="muted" style="font-size:14px;margin-top:18px">${esc(CITIES[f.city].blurb)}</p>
            <button class="btn primary" id="fly" style="width:100%;margin-top:8px">Взлетать ✈</button></div>
        </div>`);
      $('#back').onclick = () => this.showMenu();
      el.querySelectorAll('.opt').forEach((o) => o.addEventListener('click', () => {
        if (o.classList.contains('locked')) { this.toastMenu('Этот самолёт можно купить в магазине за монеты'); return; }
        const k = o.dataset.k; let v = o.dataset.v;
        if (k === 'hours') v = parseFloat(v);
        f[k] = v; Save.persist(); this.showFree();
      }));
      $('#fly').onclick = () => this.launchFree();
    }

    launchFree() {
      const f = Save.current().free;
      const ac = AIRCRAFT[f.aircraft];
      let start;
      const parts = f.start.split(':');
      if (parts[0] === 'air') {
        const pts = { hudson: [40.80, -73.975, 205], liberty: [40.70, -74.03, 200], kremlin: [55.745, 37.58, 70], city: [55.735, 37.505, 60],
          neva: [59.935, 30.25, 70], lakhta: [59.975, 30.12, 80], eiffel: [48.85, 2.27, 60], seine: [48.845, 2.255, 60], thames: [51.49, -0.17, 60], canary: [51.50, -0.06, 90],
          tower: [35.645, 139.73, 30], skytree: [35.69, 139.77, 40], bay: [35.60, 139.80, 340] };
        const [lat, lon, hdg] = pts[parts[1]];
        start = { type: 'air', lat, lon, alt: ac.kind === 'jet' ? 4000 : 1500, hdg, speed: ac.kind === 'jet' ? 230 : 100, throttle: ac.kind === 'jet' ? 0.6 : 0.65 };
      } else if (parts[0] === 'final') start = { type: 'final', icao: parts[1], rwy: parts[2], dist: ac.kind === 'jet' ? 8 : 4, alt: ac.kind === 'jet' ? 2500 : 1500, speed: ac.v.app + (ac.kind === 'jet' ? 15 : 5), flaps: ac.kind === 'jet' ? 3 : 2, gear: true };
      else start = { type: 'runway', icao: parts[0], rwy: parts[1], flaps: ac.kind === 'jet' ? 1 : 0 };
      const W = { clear: { vis: 35000, cover: 0.15, base: 1800, wind: [0, 0] }, clouds: { vis: 18000, cover: 0.7, base: 1100, wind: [240, 8] }, wind: { vis: 25000, cover: 0.4, base: 1600, wind: [280, 16], gust: 8, turb: 0.5 }, fog: { vis: 2500, cover: 0.9, base: 300, wind: [180, 4] } }[f.weather];
      this.showUI(false);
      this.g.startFlight({ city: f.city, aircraft: f.aircraft, start, hours: f.hours, weather: W });
    }

    /* ---------- лётная книжка ---------- */
    showLog() {
      const p = Save.current(), L = p.log;
      const rows = MISSIONS.filter((m) => p.missions[m.id]).map((m) => { const r = p.missions[m.id]; return `<tr><td>${m.chapter}. ${esc(m.title)}</td><td>${stars(r.stars)}</td><td>${r.best || '—'}</td><td>${r.attempts}</td></tr>`; }).join('');
      const el = this.show(`
        <div class="back" id="back">← К карте</div><h1>Лётная книжка</h1>
        <div class="stats" style="max-width:760px;grid-template-columns:repeat(4,1fr)">
          <div class="stat"><b>${this.hours(L.seconds)}</b><span>общий налёт</span></div>
          <div class="stat"><b>${L.flights}</b><span>полётов</span></div>
          <div class="stat"><b>${L.landings}</b><span>посадок</span></div>
          <div class="stat"><b>${L.crashes}</b><span>аварий</span></div>
        </div>
        <div class="stats" style="max-width:760px;grid-template-columns:repeat(2,1fr)">
          ${Object.keys(AIRCRAFT).map((k) => `<div class="stat"><b>${this.hours(L.byAircraft[k] || 0)}</b><span>${AIRCRAFT[k].name}</span></div>`).join('')}
        </div>
        <div class="card" style="max-width:760px;margin-top:16px"><h3>Миссии</h3>${rows ? `<table style="width:100%;border-collapse:collapse;font-size:14px">${rows}</table>` : '<p class="muted">Пока пусто — начните карьеру.</p>'}</div>`);
      el.querySelectorAll('td').forEach((td) => { td.style.padding = '8px'; td.style.borderBottom = '1px solid var(--line)'; });
      $('#back').onclick = () => this.showMenu();
    }

    /* ---------- настройки ---------- */
    showSettings() {
      const p = Save.current(), S = p.settings;
      const tg = (k, title, sub) => `<div class="set"><div class="lbl"><b>${title}</b><span>${sub}</span></div><div class="toggle ${S[k] ? 'on' : ''}" data-t="${k}"></div></div>`;
      const seg = (k, title, sub, opts) => `<div class="set"><div class="lbl"><b>${title}</b><span>${sub}</span></div><div class="seg">${opts.map(([v, l]) => `<button class="${S[k] === v ? 'on' : ''}" data-s="${k}" data-v="${v}">${l}</button>`).join('')}</div></div>`;
      const el = this.show(`
        <div class="back" id="back">← ${this.settingsFromPause ? 'Вернуться в полёт' : 'К карте'}</div><h1>Настройки</h1>
        <div class="settings">
          <h3 style="margin-top:8px">Помощники пилота</h3>
          ${tg('kidGuide', 'Помощник-навигатор', 'Большая подсказка внизу экрана: что нажать прямо сейчас (стрелка и клавиша). Удобно детям.')}
          ${tg('voiceGuide', 'Помощник говорит вслух', 'Подсказки и задания читаются голосом по-русски.')}
          ${tg('autoTrim', 'Автотриммер', 'Cessna сама держит траекторию, когда вы отпускаете клавиши. Выключите для полного реализма.')}
          ${tg('autoRudder', 'Автокоординация', 'Педали работают сами в воздухе: развороты без скольжения.')}
          ${tg('hints', 'Подсказки инструктора', 'Советы по ситуации в нижней части экрана.')}
          ${tg('invertPitch', 'Инверсия тангажа', 'W — нос вверх, S — нос вниз (по умолчанию — как штурвал: W от себя).')}
          <h3 style="margin-top:14px">Графика и звук</h3>
          ${seg('quality', 'Качество графики', 'Если игра тормозит — выберите «Низкое».', [['low', 'Низкое'], ['medium', 'Среднее'], ['high', 'Высокое']])}
          ${seg('drawDistance', 'Дальность прорисовки', 'Сколько кварталов видно до горизонта.', [[12000, '12 км'], [22000, '22 км'], [40000, '40 км']])}
          <div class="set"><div class="lbl"><b>Громкость</b><span>Двигатель, ветер, сигнализация.</span></div><input type="range" min="0" max="1" step="0.05" value="${S.volume}" id="vol"></div>
          ${tg('voice', 'Голосовые оповещения', '«Bank angle», «Pull up», отсчёт высоты на посадке — как в настоящем самолёте.')}
          <h3 style="margin-top:14px">Задачки во время полёта</h3>
          ${seg('quizEvery', 'Как часто', 'Через сколько минут полёта появляется задачка.', [[0, 'Выкл'], [2, '2 мин'], [3, '3 мин'], [4, '4 мин'], [5, '5 мин'], [7, '7 мин']])}
          <div class="set"><div class="lbl"><b>Какие задачки</b><span>Шахматы — мат в один ход; математика, русский и окружающий мир — 2 класс.</span></div>
            <div class="seg">${[['chess', '♞ Шахматы'], ['math', '➕ Математика'], ['spell', 'Аа Русский'], ['world', '🌍 Мир']].map(([k, l]) => `<button class="${(S.quizKinds || []).includes(k) ? 'on' : ''}" data-qk="${k}">${l}</button>`).join('')}</div></div>
          ${tg('autoPause', 'Пауза при переключении окна', 'Игра сама встаёт на паузу, если вы ушли в другое окно.')}
          <h3 style="margin-top:14px">Для проверки</h3>
          ${tg('unlockAll', 'Открыть все миссии и самолёты', 'Удобно, чтобы посмотреть всё сразу. Прогресс карьеры при этом не теряется.')}
        </div>`);
      el.querySelectorAll('[data-t]').forEach((t) => t.addEventListener('click', () => { S[t.dataset.t] = !S[t.dataset.t]; Save.persist(); this.g.resize(); this.showSettings(); }));
      el.querySelectorAll('[data-s]').forEach((b) => b.addEventListener('click', () => { const v = b.dataset.v; S[b.dataset.s] = isNaN(+v) ? v : +v; Save.persist(); this.g.resize(); if (this.g.world) this.g.world.settings = S; this.showSettings(); }));
      el.querySelectorAll('[data-qk]').forEach((b) => b.addEventListener('click', () => { const k = b.dataset.qk; let a = S.quizKinds || []; a = a.includes(k) ? a.filter((x) => x !== k) : a.concat([k]); if (!a.length) a = [k]; S.quizKinds = a; Save.persist(); this.showSettings(); }));
      $('#vol').oninput = (e) => { S.volume = +e.target.value; this.g.audio.setVolume(S.volume); Save.persist(); };
      $('#back').onclick = () => {
        if (this.settingsFromPause) { this.settingsFromPause = false; this.showUI(false); $('#pause').classList.remove('hidden'); }
        else this.showMenu();
      };
    }

    /* ---------- справка ---------- */
    toggleHelp(on) {
      const h = $('#help');
      const show = on === undefined ? h.classList.contains('hidden') : on;
      if (!show) { h.classList.add('hidden'); return; }
      const sec = (t, rows) => `<div><h3>${t}</h3><div class="keys">${rows.map(([k, d]) => `<div class="key"><kbd>${k}</kbd><span>${d}</span></div>`).join('')}</div></div>`;
      h.innerHTML = `<div class="help"><div class="row"><h2 style="margin:0">Управление</h2><div class="spacer"></div><button class="btn small" data-close>Закрыть · Esc</button></div>
        <p class="muted">Клавиши работают на любой раскладке. Поддерживается геймпад: левый стик — штурвал, курки — газ, бамперы — педали.</p>
        <div class="help-grid">
          ${sec('Штурвал', [['W / ↑', 'нос вниз (от себя)'], ['S / ↓', 'нос вверх (на себя)'], ['A / ←', 'крен влево'], ['D / →', 'крен вправо'], ['Q / E', 'педали: рыскание и руление'], ['[ / ]', 'триммер']])}
          ${sec('Двигатель и механизация', [['R / +', 'газ больше'], ['F / −', 'газ меньше (A320 на земле — реверс)'], ['Z', 'закрылки убрать на ступень'], ['X', 'закрылки выпустить на ступень'], ['G', 'шасси (A320)'], ['/', 'интерцепторы ARM (A320)'], ['.', 'воздушный тормоз (A320)']])}
          ${sec('Тормоза и системы', [['Пробел', 'тормоза (держать)'], ['B', 'стояночный тормоз'], ['I', 'автозапуск двигателя'], ['L', 'посадочные фары'], ['K', 'автопилот'], ['N', 'выбрать ILS следующей полосы']])}
          ${sec('Обзор', [['C / V', 'вид: сзади ↔ из кабины'], ['Мышь (тянуть)', 'осмотреться'], ['Колёсико', 'приблизить камеру'], ['Двойной клик', 'сбросить обзор'], ['H', 'скрыть панель в кабине'], ['M', 'карта города']])}
          ${sec('Игра', [['Esc / P', 'пауза и меню'], ['F1', 'эта справка']])}
          ${sec('Кабина', [['Клик', 'нажать кнопку, тумблер'], ['Колёсико', 'крутить ручки и рычаги'], ['Тянуть', 'рычаги газа и закрылков'], ['Shift + колёсико', 'крупный шаг'], ['Наведение', 'подсказка о приборе']])}
        </div>
        <div class="tip">Скорость — в узлах (1 узел ≈ 1,85 км/ч), высота — в футах (1 фут ≈ 0,3 м), вертикальная скорость — в футах в минуту. Так принято в авиации во всём мире.</div></div>`;
      h.classList.remove('hidden');
    }

    /* ---------- карта ---------- */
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
      g.fillStyle = '#05080c'; g.fillRect(0, 0, innerWidth, innerHeight);
      const r = W.data.wide, img = W.wideImg;
      const z = this.mapZoom || 1;
      const scale = Math.min(innerWidth / (r[2] - r[0]), innerHeight / (r[3] - r[1])) * z;
      const cx = z > 1 && ac ? ac.p.x : (r[0] + r[2]) / 2, cz = z > 1 && ac ? ac.p.z : (r[1] + r[3]) / 2;
      const tp = (x, zz) => [innerWidth / 2 + (x - cx) * scale, innerHeight / 2 + (zz - cz) * scale];
      const [x0, y0] = tp(r[0], r[1]);
      g.drawImage(img, x0, y0, (r[2] - r[0]) * scale, (r[3] - r[1]) * scale);
      // ориентиры
      g.font = '600 12px Inter, Arial'; g.textAlign = 'left';
      for (const l of Object.values(LANDMARKS[W.cityId])) { const p = W.project(l.lat, l.lon); const [x, y] = tp(p.x, p.z); g.fillStyle = '#ffd38a'; g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); g.fillStyle = 'rgba(0,0,0,.6)'; g.fillText(l.name, x + 7, y + 5); g.fillStyle = '#fff'; g.fillText(l.name, x + 6, y + 4); }
      for (const A of Object.values(W.airports)) for (const e of Object.values(A.ends)) { const [x, y] = tp(e.x, e.z); g.fillStyle = '#9fe0ff'; g.fillText(e.ident, x - 8, y - 6); }
      const t = this.g.navTarget;
      if (t) { const [x, y] = tp(t.x, t.z); g.strokeStyle = '#ff5fd8'; g.lineWidth = 3; g.beginPath(); g.arc(x, y, 12, 0, 7); g.stroke(); g.fillStyle = '#ff5fd8'; g.font = '800 14px Inter, Arial'; g.fillText(t.label || 'Цель', x + 16, y + 5); if (ac) { const [ax, ay] = tp(ac.p.x, ac.p.z); g.setLineDash([8, 6]); g.beginPath(); g.moveTo(ax, ay); g.lineTo(x, y); g.stroke(); g.setLineDash([]); } }
      if (ac) { const [x, y] = tp(ac.p.x, ac.p.z); g.save(); g.translate(x, y); g.rotate(ac.headingTrue * DEG); g.fillStyle = '#ffb84d'; g.strokeStyle = '#000'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -14); g.lineTo(10, 10); g.lineTo(0, 5); g.lineTo(-10, 10); g.closePath(); g.fill(); g.stroke(); g.restore(); }
      g.fillStyle = 'rgba(255,255,255,.5)'; g.font = '500 11px Inter, Arial'; g.textAlign = 'right'; g.fillText('© участники OpenStreetMap', innerWidth - 12, innerHeight - 12);
    }

    /* ---------- загрузка ---------- */
    showLoading(on) {
      $('#loading').classList.toggle('hidden', !on);
      if (on) { this.loading(0, 'Готовим полёт…'); $('#ld-tip').textContent = TIPS[Math.floor(Math.random() * TIPS.length)]; }
    }
    loading(f, msg) { $('#ld-fill').style.width = Math.round(f * 100) + '%'; if (msg) $('#ld-msg').textContent = msg; }
    error(msg) { this.showUI(true); this.show(`<div class="card" style="max-width:640px;margin:15vh auto"><h2>Ошибка</h2><p>${esc(msg)}</p><button class="btn" id="b">В меню</button></div>`); $('#b').onclick = () => this.showMenu(); }

    /* ---------- HUD ---------- */
    showHUD(on) { $('#hud').classList.toggle('hidden', !on); if (!on) { $('#panel').style.display = 'none'; document.body.classList.remove('in-cockpit'); $('#crash').classList.add('hidden'); } if (on) document.body.classList.add('world-ready'); }
    resetFlightUI() { this.listKey = null; this.guideSig = null; $('#guide').className = 'hidden'; $('#atc').classList.add('hidden'); clearTimeout(this.atcT); $('#toast').innerHTML = ''; $('#crash').classList.add('hidden'); $('#warn').innerHTML = ''; $('#coach').textContent = ''; }
    showPause(on) { $('#pause').classList.toggle('hidden', !on); }
    flash(t) { const f = $('#flash'); f.textContent = t; f.classList.add('on'); clearTimeout(this.flashT); this.flashT = setTimeout(() => f.classList.remove('on'), 1400); }
    toast(t, kind = 'info') { const d = document.createElement('div'); d.className = 't ' + kind; d.textContent = t; $('#toast').appendChild(d); setTimeout(() => d.remove(), 4500); }
    atc(t) { const a = $('#atc'); a.querySelector('span').textContent = t; a.classList.remove('hidden'); clearTimeout(this.atcT); this.atcT = setTimeout(() => a.classList.add('hidden'), 9000); }
    crashFlash() { document.body.animate([{ filter: 'brightness(2)' }, { filter: 'none' }], { duration: 500 }); }
    freeCrash(reason) {
      const c = $('#crash');
      c.innerHTML = `<div class="box"><h2>Авария</h2><p>${esc(reason)}</p><div class="row" style="justify-content:center"><button class="btn primary" id="cr-again">Ещё раз</button><button class="btn ghost" id="cr-menu">В меню</button></div></div>`;
      c.classList.remove('hidden');
      $('#cr-again').onclick = () => { c.classList.add('hidden'); this.g.exitFlight(); this.g.startFlight(this.g.cfg); };
      $('#cr-menu').onclick = () => { c.classList.add('hidden'); this.g.exitFlight(); this.showUI(true); this.showMenu(); };
    }

    updateHUD(dt) {
      const g = this.g, ac = g.ac;
      if (!ac) return;
      this.hudT += dt;
      // объект на экране — каждый кадр
      this.updateTargetLabel();
      if (this.hudT < 0.066) return;
      this.hudT = 0;
      const metric = g.settings.units === 'metric';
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
      // авиагоризонт-мини
      const hz = $('#att-horizon');
      hz.style.transform = `rotate(${-ac.roll / DEG}deg) translateY(${clamp(ac.pitch / DEG * 2.2, -55, 55)}px)`;
      const ip = $('#att-input i');
      ip.style.left = (50 + ac.ctrl.roll * 38) + '%'; ip.style.top = (50 - ac.ctrl.pitch * 38) + '%';
      // цель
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
        }
      } else {
        $('#obj-list').innerHTML = '';
        $('#obj-title').textContent = 'Свободный полёт';
        $('#obj-step').textContent = CITY_NAME[g.cfg.city];
        $('#obj-text').textContent = ac.onGround && ac.gs < 2 ? 'Снимите стояночный тормоз (B), полный газ (R) — и в небо. Esc — меню.' : 'Летайте где хотите. Карта — M, вид из кабины — C, все клавиши — F1.';
        $('#obj-extra').textContent = '';
        $('#obj-key').textContent = '';
      }
      // предупреждения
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
      $('#warn').innerHTML = list.map(([t, c]) => `<div class="w ${c}">${esc(t)}</div>`).join('');
      const gd = g.guideNow;
      const gEl = $('#guide');
      if (gd) {
        const RU = { A: 'Ф', D: 'В', S: 'Ы', W: 'Ц', R: 'К', F: 'А', Q: 'Й', E: 'У', X: 'Ч', Z: 'Я', G: 'П', B: 'И', C: 'С', L: 'Д', K: 'Л', I: 'Ш', M: 'Ь' };
        const html = gd.keys.map((k) => `<span class="cap ${k.length > 2 ? 'wide' : ''}"><b>${esc(k)}</b>${RU[k] ? `<i>${RU[k]}</i>` : ''}</span>`).join('<em>+</em>');
        const sig = gd.icon + gd.text + gd.extra + html + gd.tone;
        if (this.guideSig !== sig) {
          this.guideSig = sig;
          gEl.className = 'tone-' + gd.tone;
          gEl.querySelector('.g-icon').textContent = gd.icon;
          gEl.querySelector('.g-text').textContent = gd.text;
          gEl.querySelector('.g-extra').textContent = gd.extra || '';
          gEl.querySelector('.g-keys').innerHTML = html;
          gEl.animate([{ transform: 'translateX(-50%) scale(1.04)' }, { transform: 'translateX(-50%) scale(1)' }], { duration: 220 });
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
      if (c.width < 10) { c.width = c.clientWidth * 2; c.height = c.clientHeight * 2; }
      const x = c.getContext('2d');
      const w = c.width, h = c.height;
      const range = ac.def.kind === 'jet' ? 30000 : 12000;
      const img = W.wideImg, r = W.data.wide;
      const sx = img.width / (r[2] - r[0]), sz = img.height / (r[3] - r[1]);
      x.save();
      x.fillStyle = '#0b1018'; x.fillRect(0, 0, w, h);
      x.translate(w / 2, h / 2);
      x.rotate(-ac.headingTrue * DEG);
      const k = w / range;
      x.drawImage(img, (ac.p.x - range * 0.75 - r[0]) * sx, (ac.p.z - range * 0.75 - r[1]) * sz, range * 1.5 * sx, range * 1.5 * sz, -range * 0.75 * k, -range * 0.75 * k, range * 1.5 * k, range * 1.5 * k);
      x.strokeStyle = '#fff'; x.lineWidth = 4;
      for (const rw of W.runways) { x.beginPath(); x.moveTo((rw.x1 - ac.p.x) * k, (rw.z1 - ac.p.z) * k); x.lineTo((rw.x2 - ac.p.x) * k, (rw.z2 - ac.p.z) * k); x.stroke(); }
      const t = g.navTarget;
      if (t) {
        const tx = (t.x - ac.p.x) * k, tz = (t.z - ac.p.z) * k;
        x.strokeStyle = '#ff5fd8'; x.lineWidth = 3; x.setLineDash([10, 8]); x.beginPath(); x.moveTo(0, 0); x.lineTo(tx, tz); x.stroke(); x.setLineDash([]);
        x.fillStyle = '#ff5fd8'; x.beginPath(); x.arc(tx, tz, 9, 0, 7); x.fill();
      }
      x.restore();
      x.fillStyle = '#ffb84d'; x.beginPath(); x.moveTo(w / 2, h / 2 - 16); x.lineTo(w / 2 + 11, h / 2 + 12); x.lineTo(w / 2, h / 2 + 6); x.lineTo(w / 2 - 11, h / 2 + 12); x.closePath(); x.fill();
      x.fillStyle = 'rgba(255,255,255,.8)'; x.font = '700 22px Inter, Arial'; x.textAlign = 'center';
      x.fillText('N', w / 2 + Math.sin(-ac.headingTrue * DEG) * (w / 2 - 18), h / 2 - Math.cos(-ac.headingTrue * DEG) * (h / 2 - 18) + 8);
    }
  }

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
    if (Save.current()) ui.showMenu(); else ui.showLogin();
    window.addEventListener('pointerdown', () => game.audio.init(), { once: true });
    window.game = game;
  });
})();
