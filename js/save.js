/* Над городом — профили пилотов и сохранения.
   Локально: localStorage (несколько пилотов на одном устройстве).
   Перенос между устройствами: «код пилота» — профиль в виде строки (без сервера).
   На Яндекс Играх: автоматически подключается Yandex Games SDK (вход через аккаунт Яндекса и облачные сохранения). */
'use strict';

(function () {
  const KEY = 'nadgorodom.v1';
  const CODE_VERSION = 1;          // версия формата кода пилота
  const COLORS = ['#ffb23e', '#58b4ff', '#45d98a', '#ff7aa8', '#c49bff', '#ff8552', '#3fd6c9', '#f4d35e'];
  const AVATARS = ['', '✈️', '🚀', '🦅', '🐯', '🦊', '🐼', '🦄', '⭐', '⚡', '🌍', '🎧'];

  const blank = (name) => ({
    id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: name || 'Пилот',
    created: Date.now(), updated: Date.now(),
    color: COLORS[Math.floor(Math.random() * 5)],
    avatar: '',            // значок вместо первой буквы имени ('' — буква)
    tutorialDone: false,
    missions: {},          // id → { stars, best, done, attempts }
    log: { flights: 0, seconds: 0, landings: 0, crashes: 0, byAircraft: {} },
    settings: Object.assign({}, SETTINGS_DEFAULT),
    free: { mode: 'city', city: 'moscow', to: '', aircraft: 'c172', start: 'runway', hours: 12, weather: 'clear' },
    coins: 0, owned: ['classic'], skins: { c172: 'classic', a320: 'classic', shmel: 'classic', strizh: 'classic', kometa: 'classic' }, planes: ['c172'],
    quiz: { solved: 0, wrong: 0, byKind: {} },
    backup: { at: 0, done: 0, snooze: 0 },   // когда и на каком прогрессе последний раз сохраняли код пилота
  });

  /* приводим профиль (старый, импортированный, облачный) к текущему виду; ничего не теряем */
  function migrate(p) {
    const b = blank();
    if (!p.id) p.id = b.id;
    if (typeof p.name !== 'string' || !p.name) p.name = 'Пилот';
    if (!p.created) p.created = Date.now();
    if (!p.updated) p.updated = p.created;
    if (!p.color) p.color = b.color;
    if (typeof p.avatar !== 'string') p.avatar = '';
    if (!p.missions || typeof p.missions !== 'object') p.missions = {};
    p.settings = Object.assign({}, SETTINGS_DEFAULT, p.settings);
    p.log = Object.assign(b.log, p.log); if (!p.log.byAircraft) p.log.byAircraft = {};
    p.free = Object.assign(b.free, p.free);
    if (p.coins === undefined || isNaN(p.coins)) p.coins = 0;
    if (!Array.isArray(p.owned)) p.owned = ['classic'];
    if (!p.skins) p.skins = {};
    for (const k of Object.keys(AIRCRAFT)) if (!p.skins[k]) p.skins[k] = 'classic';
    p.owned = p.owned.filter((id) => SKINS.some((k) => k.id === id)); if (!p.owned.includes('classic')) p.owned.unshift('classic');
    for (const k of Object.keys(p.skins)) if (!p.owned.includes(p.skins[k])) p.skins[k] = 'classic';
    if (!Array.isArray(p.planes)) p.planes = ['c172'];
    if (!p.planes.includes('c172')) p.planes.unshift('c172');
    if (!p.quiz) p.quiz = b.quiz;
    if (!p.migr2) { p.migr2 = true; if (p.settings.quizEvery === 7) p.settings.quizEvery = 4; p.settings.kidGuide = true; p.settings.voiceGuide = true; }
    if (!p.backup) p.backup = { at: 0, done: 0, snooze: 0 };
    if (p.free.city && !CITIES[p.free.city]) p.free.city = 'moscow';
    if (p.free.to && !CITIES[p.free.to]) p.free.to = '';
    if (!AIRCRAFT[p.free.aircraft]) p.free.aircraft = 'c172';
    p.extras = normExtras(p.extras);
    return p;
  }

  /* дополнения (js/extras.js): паспорт со штампами, оценки посадок, задание дня, достижения */
  function normExtras(x) {
    const o = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
    x = o(x);
    x.stamps = o(x.stamps);      // город → { t — когда первый раз, ac — самолёт, n — сколько посадок, seen }
    x.land = o(x.land);          // самолёт → лучшая посадка { score, stars, fpm, cross, t, city }
    x.ach = o(x.ach);            // достижение → когда получено
    x.cnt = o(x.cnt);            // счётчики: km, intl, ocean, landN, soft, five, center, nightSec, photos, dailyDone
    x.lm = o(x.lm);              // «город:достопримечательность» → 1 (пролетел рядом)
    x.daily = o(x.daily);        // { day, id, prog, done, streak, last, ... }
    return x;
  }
  function mergeExtras(a, b, newer) {
    a = normExtras(a); b = normExtras(b);
    const x = normExtras(JSON.parse(JSON.stringify(newer === 'b' ? b : a)));
    for (const k of new Set(Object.keys(a.stamps).concat(Object.keys(b.stamps)))) {
      const s = a.stamps[k], t = b.stamps[k];
      if (s && t) { const first = (s.t || 0) <= (t.t || 0) ? s : t; x.stamps[k] = Object.assign({}, first, { n: Math.max(s.n || 0, t.n || 0), seen: !!(s.seen || t.seen) }); }
      else x.stamps[k] = Object.assign({}, s || t);
    }
    for (const k of new Set(Object.keys(a.land).concat(Object.keys(b.land)))) { const s = a.land[k], t = b.land[k]; x.land[k] = Object.assign({}, !t || (s && (s.score || 0) >= (t.score || 0)) ? s : t); }
    for (const k of new Set(Object.keys(a.ach).concat(Object.keys(b.ach)))) x.ach[k] = Math.min(a.ach[k] || Infinity, b.ach[k] || Infinity);
    for (const k of new Set(Object.keys(a.cnt).concat(Object.keys(b.cnt)))) x.cnt[k] = Math.max(+a.cnt[k] || 0, +b.cnt[k] || 0);
    x.lm = Object.assign({}, a.lm, b.lm);
    return x;
  }

  /* ---------- код пилота: JSON → deflate-raw → base64url, с версией и контрольной суммой ---------- */
  const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(bytes) { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = CRC_T[(c ^ bytes[i]) & 0xff] ^ (c >>> 8); return ((c ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0'); }
  function b64uEncode(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function b64uDecode(str) { const s = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4)); const out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; }
  async function pipe(bytes, stream) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer()); }

  function pack(p) {
    const m = {};
    for (const [id, r] of Object.entries(p.missions || {})) m[id] = [r.stars || 0, r.best || 0, r.attempts || 0, r.done ? 1 : 0];
    const skins = {};
    for (const [k, v] of Object.entries(p.skins || {})) if (v && v !== 'classic') skins[k] = v;
    return { id: p.id, name: p.name, color: p.color, avatar: p.avatar || '', created: p.created, updated: p.updated, tutorialDone: !!p.tutorialDone, migr2: !!p.migr2,
      m, log: p.log, settings: p.settings, free: p.free, coins: p.coins || 0, owned: p.owned, skins, planes: p.planes, quiz: p.quiz, x: p.extras };
  }
  function unpack(d) {
    if (!d || typeof d !== 'object' || !d.id || typeof d.name !== 'string') throw new Error('В коде нет данных пилота. Скопируйте код ещё раз целиком.');
    const p = { id: String(d.id), name: d.name.slice(0, 24), color: d.color, avatar: d.avatar, created: d.created, updated: d.updated, tutorialDone: !!d.tutorialDone, migr2: !!d.migr2,
      missions: {}, log: d.log, settings: d.settings, free: d.free, coins: +d.coins || 0, owned: d.owned, skins: d.skins || {}, planes: d.planes, quiz: d.quiz, extras: d.x };
    for (const [id, a] of Object.entries(d.m || {})) if (Array.isArray(a)) p.missions[id] = { stars: clamp(+a[0] || 0, 0, 3), best: +a[1] || 0, attempts: +a[2] || 0, done: !!a[3] };
    return migrate(p);
  }

  const doneCount = (p) => Object.values(p.missions || {}).filter((m) => m && m.done).length;
  const starCount = (p) => Object.values(p.missions || {}).reduce((a, m) => a + ((m && m.stars) || 0), 0);

  const Save = {
    store: { profiles: [], current: null },
    yandex: null, player: null, cloud: false,
    COLORS, AVATARS, CODE_VERSION,

    load() {
      try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && Array.isArray(s.profiles)) this.store = s; } catch (e) { /* хранилище недоступно */ }
      this.store.profiles = this.store.profiles.filter((p) => p && typeof p === 'object');
      this.store.profiles.forEach(migrate);
      if (this.store.current && !this.store.profiles.some((p) => p.id === this.store.current)) this.store.current = null;
      return this.store;
    },
    persist() {
      const p = this.current();
      if (p) p.updated = Date.now();
      try { localStorage.setItem(KEY, JSON.stringify(this.store)); } catch (e) { /* приватный режим */ }
      if (this.cloud && this.player && p) {
        this.player.setData({ save: JSON.stringify(p) }, false).catch(() => {});
        const stars = starCount(p);
        this.yandex.getLeaderboards && this.yandex.getLeaderboards().then((lb) => lb.setLeaderboardScore('stars', stars)).catch(() => {});
      }
    },
    profiles() { return this.store.profiles; },
    current() { return this.store.profiles.find((p) => p.id === this.store.current) || null; },
    byId(id) { return this.store.profiles.find((p) => p.id === id) || null; },
    create(name) { const p = blank(String(name || '').trim().slice(0, 24) || 'Пилот'); this.store.profiles.push(p); this.store.current = p.id; this.persist(); return p; },
    select(id) { this.store.current = id; this.persist(); return this.current(); },
    remove(id) { this.store.profiles = this.store.profiles.filter((p) => p.id !== id); if (this.store.current === id) this.store.current = null; this.persist(); },
    rename(id, name) { const p = this.byId(id); name = String(name || '').trim().slice(0, 24); if (p && name) { p.name = name; this.persist(); } },
    setLook(id, color, avatar) { const p = this.byId(id); if (!p) return; if (color) p.color = color; if (avatar !== undefined) p.avatar = avatar; this.persist(); },

    doneCount(p) { p = p || this.current(); return p ? doneCount(p) : 0; },
    starsOf(p) { return p ? starCount(p) : 0; },
    totalStars() { return this.starsOf(this.current()); },

    missionResult(id, res) {
      const p = this.current(); if (!p) return 0;
      const m = p.missions[id] || { stars: 0, best: 0, done: false, attempts: 0 };
      const def = MISSIONS.find((x) => x.id === id);
      m.attempts++;
      let coins = 0;
      if (res.success) {
        if (!m.done) coins = missionCoins(def, res.stars);
        else coins = 10 + Math.max(0, res.stars - m.stars) * 20;
        m.done = true; m.stars = Math.max(m.stars, res.stars); m.best = Math.max(m.best, res.score);
      }
      p.coins = (p.coins || 0) + coins;
      p.missions[id] = m;
      this.persist();
      return coins;
    },
    /* свой ли это самолёт (для магазина и свободного полёта). В карьере миссия выдаёт самолёт сама — там это не проверяется. */
    hasPlane(id) {
      const p = this.current(); if (!p) return false;
      const d = AIRCRAFT[id]; if (!d) return false;
      if (id === 'c172' || p.settings.unlockAll || p.planes.includes(id) || !d.price) return true;
      if (id === 'a320') { const ex = p.missions.c4x; return !!(ex && ex.done); }
      return false;
    },
    buyPlane(id) {
      const p = this.current(), d = AIRCRAFT[id];
      if (!p || !d || this.hasPlane(id) || (p.coins || 0) < d.price) return false;
      p.coins -= d.price; p.planes.push(id); if (!p.skins[id]) p.skins[id] = 'classic'; this.persist(); return true;
    },
    buySkin(id) {
      const p = this.current(), sk = SKINS.find((k) => k.id === id);
      if (!p || !sk || p.owned.includes(id) || (p.coins || 0) < sk.price) return false;
      p.coins -= sk.price; p.owned.push(id); this.persist(); return true;
    },
    logFlight(acId, seconds, landed, crashed) {
      const p = this.current(); if (!p) return;
      const L = p.log;
      L.flights++; L.seconds += seconds; if (landed) L.landings++; if (crashed) L.crashes++;
      L.byAircraft[acId] = (L.byAircraft[acId] || 0) + seconds;
      this.persist();
    },

    /* ---------- код пилота ---------- */
    /* Формат: NG<версия>.<d|j>.<crc32 hex>.<base64url>; d — сжато deflate-raw, j — просто JSON. */
    async exportCode(id) {
      const p = id ? this.byId(id) : this.current();
      if (!p) throw new Error('Пилот не найден.');
      const raw = new TextEncoder().encode(JSON.stringify({ v: CODE_VERSION, t: Date.now(), p: pack(p) }));
      let flag = 'j', bytes = raw;
      if (typeof CompressionStream === 'function') { try { bytes = await pipe(raw, new CompressionStream('deflate-raw')); flag = 'd'; } catch (e) { bytes = raw; flag = 'j'; } }
      return 'NG' + CODE_VERSION + '.' + flag + '.' + crc32(bytes) + '.' + b64uEncode(bytes);
    },
    /* разбирает код; возвращает { profile, existing, savedAt } или бросает Error с понятным текстом */
    async parseCode(text) {
      const src = String(text || '').replace(/\s+/g, '');
      if (!src) throw new Error('Вставьте код пилота или выберите файл с кодом.');
      const m = src.match(/NG(\d+)\.([dj])\.([0-9a-f]{8})\.([A-Za-z0-9_-]+)/);
      if (!m) throw new Error('Это не похоже на код пилота. Код начинается с букв NG — скопируйте его целиком.');
      if (+m[1] > CODE_VERSION) throw new Error('Этот код создан в более новой версии игры. Обновите игру на этом устройстве.');
      let bytes;
      try { bytes = b64uDecode(m[4]); } catch (e) { throw new Error('Код повреждён: в нём есть лишние или потерянные символы. Скопируйте его ещё раз.'); }
      if (crc32(bytes) !== m[3]) throw new Error('Код скопирован не полностью или с ошибкой (не сошлась контрольная сумма). Скопируйте его ещё раз или откройте файл.');
      if (m[2] === 'd') {
        if (typeof DecompressionStream !== 'function') throw new Error('Этот браузер не умеет читать сжатый код. Откройте игру в свежем Chrome, Safari или Яндекс Браузере.');
        try { bytes = await pipe(bytes, new DecompressionStream('deflate-raw')); } catch (e) { throw new Error('Не получилось распаковать код. Сохраните код заново на старом устройстве.'); }
      }
      let data;
      try { data = JSON.parse(new TextDecoder().decode(bytes)); } catch (e) { throw new Error('Код повреждён. Сохраните код заново на старом устройстве.'); }
      const profile = unpack(data && data.p);
      return { profile, existing: this.byId(profile.id), savedAt: (data && data.t) || 0 };
    },
    /* mode: 'replace' — заменить пилота с тем же id; 'merge' — объединить; если такого пилота нет — просто добавить */
    importProfile(profile, mode) {
      const old = this.byId(profile.id);
      let p = profile;
      if (old && mode === 'merge') p = this.merge(old, profile);
      if (old) this.store.profiles[this.store.profiles.indexOf(old)] = p; else this.store.profiles.push(p);
      p.backup = { at: Date.now(), done: doneCount(p), snooze: 0 };
      this.store.current = p.id;
      this.persist();
      return p;
    },
    /* объединение: по каждой миссии лучшее, монеты — максимум, купленное — вместе, журнал — максимум */
    merge(a, b) {
      const newer = (b.updated || 0) >= (a.updated || 0) ? b : a;
      const p = migrate(JSON.parse(JSON.stringify(newer)));
      p.id = a.id; p.created = Math.min(a.created || Date.now(), b.created || Date.now());
      p.missions = {};
      for (const id of new Set(Object.keys(a.missions).concat(Object.keys(b.missions)))) {
        const x = a.missions[id] || {}, y = b.missions[id] || {};
        p.missions[id] = { stars: Math.max(x.stars || 0, y.stars || 0), best: Math.max(x.best || 0, y.best || 0), attempts: Math.max(x.attempts || 0, y.attempts || 0), done: !!(x.done || y.done) };
      }
      p.coins = Math.max(a.coins || 0, b.coins || 0);
      p.owned = Array.from(new Set(a.owned.concat(b.owned)));
      p.planes = Array.from(new Set(a.planes.concat(b.planes)));
      p.tutorialDone = !!(a.tutorialDone || b.tutorialDone);
      const mx = (k) => Math.max(a.log[k] || 0, b.log[k] || 0);
      p.log = { flights: mx('flights'), seconds: mx('seconds'), landings: mx('landings'), crashes: mx('crashes'), byAircraft: {} };
      for (const k of new Set(Object.keys(a.log.byAircraft).concat(Object.keys(b.log.byAircraft)))) p.log.byAircraft[k] = Math.max(a.log.byAircraft[k] || 0, b.log.byAircraft[k] || 0);
      const qa = a.quiz || {}, qb = b.quiz || {};
      p.quiz = { solved: Math.max(qa.solved || 0, qb.solved || 0), wrong: Math.max(qa.wrong || 0, qb.wrong || 0), byKind: {} };
      for (const k of new Set(Object.keys(qa.byKind || {}).concat(Object.keys(qb.byKind || {})))) {
        const x = (qa.byKind || {})[k], y = (qb.byKind || {})[k];
        p.quiz.byKind[k] = typeof x === 'number' || typeof y === 'number' ? Math.max(x || 0, y || 0) : (y || x);
      }
      p.extras = mergeExtras(a.extras, b.extras, newer === b ? 'b' : 'a');
      if (a.yandexId) p.yandexId = a.yandexId;
      return p;
    },
    markExported(id) { const p = id ? this.byId(id) : this.current(); if (!p) return; p.backup = { at: Date.now(), done: doneCount(p), snooze: 0 }; this.persist(); },
    /* пора ли напомнить про код пилота: 3+ новых миссий с последнего сохранения кода */
    needsBackup() {
      const p = this.current(); if (!p || this.cloud) return false;
      const b = p.backup || {};
      return doneCount(p) - Math.max(b.done || 0, b.snooze || 0) >= 3;
    },
    snoozeBackup() { const p = this.current(); if (!p) return; p.backup.snooze = doneCount(p); this.persist(); },

    /* ---------- Яндекс Игры ---------- */
    async initYandex() {
      if (!window.YaGames) return false;
      try {
        this.yandex = await window.YaGames.init();
        this.player = await this.yandex.getPlayer({ scopes: false });
        if (this.player.getMode && this.player.getMode() !== 'lite') await this.pullCloud();
        return true;
      } catch (e) { return false; }
    },
    isYandex() { return !!this.yandex; },
    yandexAuthorized() { return this.player && this.player.getMode && this.player.getMode() !== 'lite'; },
    async yandexLogin() {
      if (!this.yandex) return false;
      try { await this.yandex.auth.openAuthDialog(); this.player = await this.yandex.getPlayer({ scopes: true }); await this.pullCloud(); return true; } catch (e) { return false; }
    },
    async pullCloud() {
      const data = await this.player.getData(['save']);
      this.cloud = true;
      const name = this.player.getName() || 'Пилот';
      let prof = null;
      if (data && data.save) { try { prof = migrate(JSON.parse(data.save)); } catch (e) { prof = null; } }
      const local = this.store.profiles.find((p) => p.yandexId === this.player.getUniqueID());
      if (prof && (!local || prof.updated > local.updated)) {
        prof.yandexId = this.player.getUniqueID();
        this.store.profiles = this.store.profiles.filter((p) => p.yandexId !== prof.yandexId);
        this.store.profiles.push(prof); this.store.current = prof.id;
      } else if (!local) {
        const p = blank(name); p.yandexId = this.player.getUniqueID(); this.store.profiles.push(p); this.store.current = p.id;
      } else this.store.current = local.id;
      this.persist();
    },
    gameReady() { try { this.yandex && this.yandex.features && this.yandex.features.LoadingAPI && this.yandex.features.LoadingAPI.ready(); } catch (e) { /* нет SDK */ } },
    gameplay(on) { try { const g = this.yandex && this.yandex.features && this.yandex.features.GameplayAPI; if (g) on ? g.start() : g.stop(); } catch (e) { /* нет SDK */ } },
  };
  window.Save = Save;
})();
