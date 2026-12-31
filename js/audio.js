/* Над городом — звук: синтез двигателя, ветра, сигнализация и голосовые оповещения. Без файлов. */
'use strict';

(function () {
  // AudioParam бросает ошибку на NaN/Infinity: все значения проходят через эти помощники
  const fin = (v, d) => (Number.isFinite(v) ? v : d);
  const tgt = (param, v, t, tau) => {
    if (!Number.isFinite(v) || !Number.isFinite(t)) return;
    param.setTargetAtTime(v < param.minValue ? param.minValue : v > param.maxValue ? param.maxValue : v, t, tau);
  };

  class Sound {
    constructor(settings) {
      this.settings = settings;
      this.ctx = null;
      this.last = {};
      this.calloutsDone = new Set();
    }
    init() {
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const c = (this.ctx = new AC());
      this.master = c.createGain(); this.master.gain.value = clamp(fin(this.settings.volume, 0.7), 0, 1); this.master.connect(c.destination);
      // шум
      const len = c.sampleRate * 2;
      const buf = c.createBuffer(1, len, c.sampleRate);
      const d = buf.getChannelData(0);
      let b = 0;
      for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = (b + 0.02 * w) / 1.02; d[i] = b * 3.5 * 0.6 + w * 0.4 * 0.25; }
      this.noiseBuf = buf;
      const noise = () => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };
      // двигатель (поршневой): пила + гармоника + шум
      this.eng = c.createGain(); this.eng.gain.value = 0; this.eng.connect(this.master);
      this.engLP = c.createBiquadFilter(); this.engLP.type = 'lowpass'; this.engLP.frequency.value = 900; this.engLP.connect(this.eng);
      this.o1 = c.createOscillator(); this.o1.type = 'sawtooth'; this.o1.connect(this.engLP); this.o1.start();
      this.o2 = c.createOscillator(); this.o2.type = 'square'; const g2 = c.createGain(); g2.gain.value = 0.35; this.o2.connect(g2); g2.connect(this.engLP); this.o2.start();
      const n1 = noise(); const nf = c.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 300; nf.Q.value = 0.7; const ng = c.createGain(); ng.gain.value = 0.5; n1.connect(nf); nf.connect(ng); ng.connect(this.engLP);
      this.engNoiseF = nf;
      // реактивный: гул + свист
      this.jet = c.createGain(); this.jet.gain.value = 0; this.jet.connect(this.master);
      const n2 = noise(); this.jetF = c.createBiquadFilter(); this.jetF.type = 'lowpass'; this.jetF.frequency.value = 600; n2.connect(this.jetF); this.jetF.connect(this.jet);
      this.whine = c.createOscillator(); this.whine.type = 'sine'; this.whineG = c.createGain(); this.whineG.gain.value = 0; this.whine.connect(this.whineG); this.whineG.connect(this.master); this.whine.start();
      // ветер
      const n3 = noise(); this.windF = c.createBiquadFilter(); this.windF.type = 'bandpass'; this.windF.frequency.value = 800; this.windF.Q.value = 0.4;
      this.wind = c.createGain(); this.wind.gain.value = 0; n3.connect(this.windF); this.windF.connect(this.wind); this.wind.connect(this.master);
      // качение по полосе
      const n4 = noise(); this.rollF = c.createBiquadFilter(); this.rollF.type = 'lowpass'; this.rollF.frequency.value = 160;
      this.roll = c.createGain(); this.roll.gain.value = 0; n4.connect(this.rollF); this.rollF.connect(this.roll); this.roll.connect(this.master);
      // сирена сваливания
      this.horn = c.createOscillator(); this.horn.type = 'square'; this.horn.frequency.value = 1750;
      this.hornG = c.createGain(); this.hornG.gain.value = 0; const hf = c.createBiquadFilter(); hf.type = 'bandpass'; hf.frequency.value = 1800; hf.Q.value = 3;
      this.horn.connect(hf); hf.connect(this.hornG); this.hornG.connect(this.master); this.horn.start();
    }
    setVolume(v) { if (this.master && Number.isFinite(v)) this.master.gain.value = clamp(v, 0, 1); }

    update(dt, ac, game) {
      const c = this.ctx;
      if (!c || !ac) return;
      const t = c.currentTime;
      const paused = game.paused || !game.flying;
      const k = (g, v) => tgt(g.gain, paused ? 0 : v, t, 0.08);
      const inside = game.camera.mode === 'cockpit';
      if (ac.def.kind === 'prop') {
        const e = ac.engines[0];
        const f = e.rpm / 60 * 2;
        tgt(this.o1.frequency, Math.max(20, f), t, 0.05);
        tgt(this.o2.frequency, Math.max(20, f * 0.5), t, 0.05);
        tgt(this.engLP.frequency, 400 + e.rpm * 0.5, t, 0.1);
        tgt(this.engNoiseF.frequency, 150 + e.rpm * 0.15, t, 0.1);
        k(this.eng, e.rpm > 50 ? (0.05 + 0.13 * (e.power || 0) / ac.def.engine.Pmax + 0.04 * e.rpm / 2700) * (inside ? 1.1 : 0.8) : 0);
        k(this.jet, 0); k(this.whineG, 0);
      } else {
        const en = ac.engines, n1 = en.reduce((x, e) => x + e.n1, 0) / en.length, n2 = en.reduce((x, e) => x + e.n2, 0) / en.length;
        tgt(this.jetF.frequency, 200 + n1 * 14, t, 0.2);
        k(this.jet, n1 > 1 ? (0.03 + Math.pow(n1 / 100, 2.2) * 0.35) * (inside ? 0.45 : 1) : 0);
        tgt(this.whine.frequency, 1500 + n2 * 38, t, 0.3);
        k(this.whineG, n2 > 5 ? 0.012 * n2 / 100 * (inside ? 0.4 : 1) : 0);
        k(this.eng, 0);
      }
      const v = fin(ac.tas, 0);
      tgt(this.windF.frequency, 400 + v * 12, t, 0.2);
      k(this.wind, clamp(v * v / 9000, 0, 0.32) * (inside ? 0.6 : 1));
      k(this.roll, ac.onGround ? clamp(fin(ac.gs, 0) / 30, 0, 1) * 0.25 : 0);
      // сирена сваливания (Cessna)
      const horn = ac.warn.stall && ac.def.kind === 'prop' && ac.powered();
      k(this.hornG, horn ? 0.12 : 0);
      // голос
      this.voice(ac, game);
    }

    beep(freq, dur, type = 'sine', vol = 0.15, when = 0) {
      const c = this.ctx; if (!c) return;
      if (!Number.isFinite(freq + dur + vol + when) || dur <= 0) return;
      const o = c.createOscillator(); o.type = type; o.frequency.value = freq;
      const g = c.createGain(); g.gain.value = 0;
      o.connect(g); g.connect(this.master);
      const t = c.currentTime + when;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.start(t); o.stop(t + dur + 0.05);
    }
    click() { this.beep(2200, 0.03, 'square', 0.04); }
    chime() { this.beep(1320, 0.5, 'sine', 0.14); }
    warnChime() { [0, 0.25, 0.5].forEach((w) => this.beep(950, 0.18, 'triangle', 0.15, w)); }
    apDisc() { [0, 0.12, 0.24, 0.36, 0.48].forEach((w, i) => this.beep(i % 2 ? 660 : 880, 0.11, 'square', 0.07, w)); }
    success() { [0, 0.12, 0.24].forEach((w, i) => this.beep([660, 880, 1320][i], 0.25, 'sine', 0.12, w)); }
    fail() { [0, 0.2].forEach((w, i) => this.beep([300, 200][i], 0.4, 'sawtooth', 0.08, w)); }
    thump(power) {
      const c = this.ctx; if (!c) return;
      power = fin(power, 0.3);
      const s = c.createBufferSource(); s.buffer = this.noiseBuf;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 220;
      const g = c.createGain(); const t = c.currentTime;
      g.gain.setValueAtTime(clamp(power, 0.05, 0.6), t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      s.connect(f); f.connect(g); g.connect(this.master); s.start(t); s.stop(t + 0.4);
    }

    /* русская речь помощника: перебивает предыдущую фразу, чтобы не копилась очередь */
    sayRu(text) {
      if (!window.speechSynthesis) return;
      try {
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text.replace(/[⬅️➡️⬆️⬇️✅⚠️🛬🛫🚀🅿️🔄🌊⚙️🪽👉✋👀⏳⏩🛑]/gu, ''));
        u.lang = 'ru-RU'; u.rate = 1.0; u.pitch = 1.05; u.volume = clamp(fin(this.settings.volume, 0.7) * 1.3, 0, 1);
        const vs = speechSynthesis.getVoices().filter((v) => v.lang && v.lang.toLowerCase().startsWith('ru'));
        if (vs.length) u.voice = vs.find((v) => /Milena|Милена|Google/i.test(v.name)) || vs[0];
        speechSynthesis.speak(u);
      } catch (e) { /* речь недоступна */ }
    }
    boom(big = 1) {
      const c = this.ctx; if (!c) return;
      big = clamp(fin(big, 1), 0.05, 2);
      const t = c.currentTime;
      const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(1800, t); f.frequency.exponentialRampToValueAtTime(90, t + 2.5);
      const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.9 * big, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
      s.connect(f); f.connect(g); g.connect(this.master); s.start(t); s.stop(t + 3.3);
      const o = c.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(28, t + 1.2);
      const og = c.createGain(); og.gain.setValueAtTime(0.7 * big, t); og.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
      o.connect(og); og.connect(this.master); o.start(t); o.stop(t + 1.5);
      // треск огня
      for (let i = 0; i < 18; i++) this.beep(200 + Math.random() * 500, 0.05, 'square', 0.03, 0.4 + Math.random() * 4);
    }
    say(text, lang = 'en-US', rate = 1.05, key) {
      if (!this.settings.voice || !window.speechSynthesis) return;
      const now = performance.now();
      if (key && this.last[key] && now - this.last[key] < 2500) return;
      if (key) this.last[key] = now;
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang; u.rate = rate; u.volume = clamp(fin(this.settings.volume, 0.7) * 1.2, 0, 1);
      const vs = speechSynthesis.getVoices().filter((v) => v.lang.startsWith(lang.slice(0, 2)));
      if (vs.length) u.voice = vs.find((v) => /male|Daniel|Alex|Fred/i.test(v.name)) || vs[0];
      speechSynthesis.speak(u);
    }

    voice(ac, game) {
      if (game.paused || !game.flying || ac.crashed) return;
      const w = ac.warn;
      if (w.pullUp) this.say('Pull up! Pull up!', 'en-US', 1.1, 'pullup');
      else if (w.sinkRate) this.say('Sink rate', 'en-US', 1.1, 'sink');
      if (w.bankAngle) this.say('Bank angle, bank angle', 'en-US', 1.1, 'bank');
      if (w.tooLowGear) this.say('Too low, gear', 'en-US', 1.1, 'gear');
      if (w.stall && ac.def.kind === 'jet') this.say('Stall, stall', 'en-US', 1.2, 'stall');
      if (w.overspeed) this.warnChimeT = this.warnChimeT || 0;
      // отсчёт радиовысоты A320 на снижении
      if (ac.def.kind === 'jet' && !ac.onGround && ac.vs < -1) {
        const ra = ac.agl * FT;
        const marks = [2500, 1000, 500, 400, 300, 200, 100, 50, 40, 30, 20, 10];
        const words = { 2500: 'twenty five hundred', 1000: 'one thousand', 500: 'five hundred', 400: 'four hundred', 300: 'three hundred', 200: 'two hundred', 100: 'one hundred', 50: 'fifty', 40: 'forty', 30: 'thirty', 20: 'twenty', 10: 'ten' };
        for (const m of marks) {
          if (ra < m && ra > m - (m > 100 ? 40 : 6) && !this.calloutsDone.has(m)) {
            this.calloutsDone.add(m);
            this.say(words[m], 'en-US', 1.3);
            if (m === 20 && ac.ctrl.throttle > 0.05 && !ac.ap.master) setTimeout(() => this.say('retard, retard', 'en-US', 1.3), 450);
            break;
          }
        }
      }
      if (ac.agl * FT > 2700 || ac.vs > 2) this.calloutsDone.clear();
    }
  }
  window.Sound = Sound;
})();
