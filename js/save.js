/* Над городом — профили пилотов и сохранения.
   Локально: localStorage (несколько пилотов на одном компьютере).
   На Яндекс Играх: автоматически подключается Yandex Games SDK (вход через аккаунт Яндекса и облачные сохранения). */
'use strict';

(function () {
  const KEY = 'nadgorodom.v1';
  const blank = (name) => ({
    id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: name || 'Пилот',
    created: Date.now(), updated: Date.now(),
    color: ['#ffb84d', '#5ec8ff', '#7ee08a', '#ff7aa8', '#c49bff'][Math.floor(Math.random() * 5)],
    tutorialDone: false,
    missions: {},          // id → { stars, best, done, attempts }
    log: { flights: 0, seconds: 0, landings: 0, crashes: 0, byAircraft: {} },
    settings: Object.assign({}, SETTINGS_DEFAULT),
    free: { city: 'moscow', aircraft: 'c172', start: 'runway', hours: 12, weather: 'clear' },
    coins: 0, owned: ['classic'], skins: { c172: 'classic', a320: 'classic', shmel: 'classic', strizh: 'classic', kometa: 'classic' }, planes: ['c172'],
    quiz: { solved: 0, wrong: 0, byKind: {} },
  });

  const Save = {
    store: { profiles: [], current: null },
    yandex: null, player: null, cloud: false,

    load() {
      try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && s.profiles) this.store = s; } catch (e) { /* хранилище недоступно */ }
      this.store.profiles.forEach((p) => {
        const b = blank();
        p.settings = Object.assign({}, SETTINGS_DEFAULT, p.settings); p.log = Object.assign(b.log, p.log); p.free = Object.assign(b.free, p.free);
        if (p.coins === undefined) p.coins = 0; if (!p.owned) p.owned = ['classic']; if (!p.skins) p.skins = {};
        for (const k of Object.keys(AIRCRAFT)) if (!p.skins[k]) p.skins[k] = 'classic';
        p.owned = p.owned.filter((id) => SKINS.some((k) => k.id === id)); if (!p.owned.includes('classic')) p.owned.unshift('classic');
        if (!p.planes) p.planes = ['c172'];
        if (!p.quiz) p.quiz = b.quiz;
        if (!p.migr2) { p.migr2 = true; if (p.settings.quizEvery === 7) p.settings.quizEvery = 4; p.settings.kidGuide = true; p.settings.voiceGuide = true; }
        if (p.free.city && !CITIES[p.free.city]) p.free.city = 'moscow';
      });
      return this.store;
    },
    persist() {
      const p = this.current();
      if (p) p.updated = Date.now();
      try { localStorage.setItem(KEY, JSON.stringify(this.store)); } catch (e) { /* приватный режим */ }
      if (this.cloud && this.player && p) {
        this.player.setData({ save: JSON.stringify(p) }, false).catch(() => {});
        const stars = Object.values(p.missions).reduce((a, m) => a + (m.stars || 0), 0);
        this.yandex.getLeaderboards && this.yandex.getLeaderboards().then((lb) => lb.setLeaderboardScore('stars', stars)).catch(() => {});
      }
    },
    profiles() { return this.store.profiles; },
    current() { return this.store.profiles.find((p) => p.id === this.store.current) || null; },
    create(name) { const p = blank(name.trim().slice(0, 24) || 'Пилот'); this.store.profiles.push(p); this.store.current = p.id; this.persist(); return p; },
    select(id) { this.store.current = id; this.persist(); return this.current(); },
    remove(id) { this.store.profiles = this.store.profiles.filter((p) => p.id !== id); if (this.store.current === id) this.store.current = null; this.persist(); },
    rename(id, name) { const p = this.store.profiles.find((x) => x.id === id); if (p) { p.name = name; this.persist(); } },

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
    hasPlane(id) {
      const p = this.current(); if (!p) return false;
      if (id === 'c172' || p.settings.unlockAll || p.planes.includes(id)) return true;
      if (id === 'a320') { const ex = p.missions.c4x; return !!(ex && ex.done); }
      return false;
    },
    buyPlane(id) {
      const p = this.current(), d = AIRCRAFT[id];
      if (!p || !d || this.hasPlane(id) || (p.coins || 0) < d.price) return false;
      p.coins -= d.price; p.planes.push(id); this.persist(); return true;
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
    totalStars() { const p = this.current(); return p ? Object.values(p.missions).reduce((a, m) => a + (m.stars || 0), 0) : 0; },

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
      if (data && data.save) { try { prof = JSON.parse(data.save); } catch (e) { prof = null; } }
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
