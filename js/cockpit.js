/* Над городом — приборные панели (2D, кликабельные). Cessna 172 (аналоговая) и Airbus A320 (стеклянная). */
'use strict';

(function () {
  const TAU = Math.PI * 2;
  const FONT = (s, w = 600) => `${w} ${s}px "Inter", "Segoe UI", Arial, sans-serif`;
  const MONO = (s, w = 600) => `${w} ${s}px "JetBrains Mono", "Consolas", "Menlo", monospace`;

  function txt(g, s, x, y, size, color = '#eee', align = 'center', font = FONT, base = 'middle') {
    g.font = font(size); g.fillStyle = color; g.textAlign = align; g.textBaseline = base; g.fillText(s, x, y);
  }
  function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); }
  function bezel(g, x, y, r) {
    const gr = g.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.2, x, y, r * 1.15);
    gr.addColorStop(0, '#5a5e64'); gr.addColorStop(1, '#16181b');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r * 1.12, 0, TAU); g.fill();
    g.fillStyle = '#0b0c0e'; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  }
  function ticks(g, x, y, r, a0, a1, n, len, w = 2, color = '#e8e8e8') {
    g.strokeStyle = color; g.lineWidth = w;
    for (let i = 0; i <= n; i++) {
      const a = a0 + (a1 - a0) * i / n - Math.PI / 2;
      g.beginPath(); g.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r); g.lineTo(x + Math.cos(a) * (r - len), y + Math.sin(a) * (r - len)); g.stroke();
    }
  }
  function arcBand(g, x, y, r, a0, a1, w, color) {
    g.strokeStyle = color; g.lineWidth = w; g.beginPath(); g.arc(x, y, r, a0 - Math.PI / 2, a1 - Math.PI / 2); g.stroke();
  }
  function needle(g, x, y, ang, len, w, color = '#f2f2f2', tail = 0.18) {
    g.save(); g.translate(x, y); g.rotate(ang);
    g.fillStyle = color; g.beginPath();
    g.moveTo(-w / 2, len * tail); g.lineTo(-w * 0.35, -len * 0.82); g.lineTo(0, -len); g.lineTo(w * 0.35, -len * 0.82); g.lineTo(w / 2, len * tail); g.closePath(); g.fill();
    g.restore();
    g.fillStyle = '#333'; g.beginPath(); g.arc(x, y, w * 0.9, 0, TAU); g.fill();
  }
  function glass(g, x, y, r) {
    const gr = g.createLinearGradient(x - r, y - r, x + r, y + r);
    gr.addColorStop(0, 'rgba(255,255,255,0.10)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.02)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  }

  class Panel {
    constructor(canvas, game) {
      this.c = canvas;
      this.g = canvas.getContext('2d');
      this.game = game;
      this.widgets = [];
      this.hover = null;
      this.highlight = null;
      this.t = 0;
      this.visible = true;
      this.drag = null;
      this.bind();
    }
    get ac() { return this.game.ac; }

    layout() {
      const W = window.innerWidth, H = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.c.width = W * dpr; this.c.height = H * dpr;
      this.c.style.width = W + 'px'; this.c.style.height = H + 'px';
      this.dpr = dpr;
      const ph = Math.min(H * this.maxFrac, W * this.VH / this.VW);
      this.s = ph / this.VH;
      this.ox = (W - this.VW * this.s) / 2;
      this.oy = H - ph;
      this.panelTop = this.oy;
    }

    toV(e) { return { x: (e.clientX - this.ox) / this.s, y: (e.clientY - this.oy) / this.s }; }
    hit(p) {
      for (let i = this.widgets.length - 1; i >= 0; i--) {
        const w = this.widgets[i];
        if (w.r ? Math.hypot(p.x - w.x, p.y - w.y) <= w.r : (p.x >= w.x && p.x <= w.x + w.w && p.y >= w.y && p.y <= w.y + w.h)) return w;
      }
      return null;
    }
    bind() {
      this.c.addEventListener('pointermove', (e) => {
        if (!this.visible) return;
        const p = this.toV(e);
        if (this.drag) {
          const w = this.drag.w;
          const dy = (p.y - this.drag.y0);
          if (w.onDrag) w.onDrag(this.drag.v0, dy, p);
          return;
        }
        this.hover = this.hit(p);
        this.mouse = { x: e.clientX, y: e.clientY };
        this.c.style.cursor = this.hover ? 'pointer' : (e.clientY < this.panelTop ? 'grab' : 'default');
      });
      this.c.addEventListener('pointerdown', (e) => {
        if (!this.visible) return;
        const p = this.toV(e);
        const w = this.hit(p);
        if (w) {
          e.preventDefault(); e.stopPropagation();
          this.c.setPointerCapture(e.pointerId);
          if (w.onDrag) this.drag = { w, y0: p.y, v0: w.get ? w.get() : 0 };
          // защита от двойного клика: тумблер не переключается дважды подряд
          const now = performance.now();
          if (w.toggle && this.lastTap && this.lastTap.id === w.id && now - this.lastTap.t < 380) return;
          this.lastTap = { id: w.id, t: now };
          if (w.onClick) w.onClick(p, e);
          if (w.toggle && w.get) this.game.flash((w.label || w.id) + ': ' + (w.get() ? 'ВКЛ' : 'ВЫКЛ'));
          this.game.onCockpitAction && this.game.onCockpitAction(w.id);
          this.game.audio && this.game.audio.click();
        } else if (e.clientY < this.panelTop) {
          this.game.camera.startLook(e);
        }
      });
      const up = (e) => { if (this.drag) { const w = this.drag.w; if (w.onRelease) w.onRelease(); this.drag = null; } this.game.camera.endLook(e); };
      this.c.addEventListener('pointerup', up);
      this.c.addEventListener('pointercancel', up);
      this.c.addEventListener('wheel', (e) => {
        if (!this.visible) return;
        const w = this.hit(this.toV(e));
        if (w && w.onWheel) { e.preventDefault(); w.onWheel(e.deltaY < 0 ? 1 : -1, e); this.game.onCockpitAction && this.game.onCockpitAction(w.id); }
      }, { passive: false });
      this.c.addEventListener('dblclick', (e) => { if (e.clientY < this.panelTop) this.game.camera.resetLook(); });
    }

    /* ---------- общие виджеты ---------- */
    sw(id, x, y, label, get, set, tip, opts = {}) {
      this.widgets.push({ id, x, y, w: opts.w || 46, h: (opts.h || 64) + 18, hDraw: opts.h || 64, toggle: true, tip, label, get, onClick: () => set(!get()), draw: (g, w) => this.drawRocker(g, w, opts) });
    }
    btn(id, x, y, w, h, label, onClick, tip, light, opts = {}) {
      this.widgets.push({ id, x, y, w, h, tip, label: String(label).replace('\n', ' '), onClick, light, toggle: !!light && !opts.noToggle, draw: (g, wd) => this.drawButton(g, wd, Object.assign({ rawLabel: label }, opts)) });
    }
    knob(id, x, y, r, label, step, tip, opts = {}) {
      this.widgets.push({ id, x, y, r, tip, label, onWheel: (d, e) => step(d * (e && e.shiftKey ? 10 : 1)), onClick: (p, e) => step((p.x < x ? -1 : 1) * (e.shiftKey ? 10 : 1)), draw: (g, w) => this.drawKnob(g, w, opts) });
    }
    drawRocker(g, wd, opts) {
      const w = Object.assign({}, wd, { h: wd.hDraw || wd.h });
      const on = w.get();
      rr(g, w.x, w.y, w.w, w.h, 6); g.fillStyle = '#121315'; g.fill();
      const col = opts.red ? '#b32020' : '#e9e9e9';
      const gr = g.createLinearGradient(0, w.y, 0, w.y + w.h);
      if (on) { gr.addColorStop(0, col); gr.addColorStop(0.5, opts.red ? '#7a1010' : '#a9a9a9'); gr.addColorStop(1, '#202020'); }
      else { gr.addColorStop(0, '#202020'); gr.addColorStop(0.5, opts.red ? '#7a1010' : '#a9a9a9'); gr.addColorStop(1, col); }
      rr(g, w.x + 6, w.y + 6, w.w - 12, w.h - 12, 4); g.fillStyle = gr; g.fill();
      txt(g, on ? 'ВКЛ' : 'ВЫКЛ', w.x + w.w / 2, w.y + (on ? 16 : w.h - 16), 10, '#111', 'center', FONT);
      txt(g, w.label, w.x + w.w / 2, w.y + w.h + 12, 11, '#d8d8d8');
    }
    drawButton(g, w, opts) {
      const lit = w.light ? w.light() : false;
      rr(g, w.x, w.y, w.w, w.h, 5);
      g.fillStyle = opts.bg || '#26292d'; g.fill();
      g.strokeStyle = '#4a4e54'; g.lineWidth = 1.5; g.stroke();
      if (lit) { g.fillStyle = typeof lit === 'string' ? lit : (opts.litColor || '#3fe07a'); g.fillRect(w.x + w.w * 0.22, w.y + 5, w.w * 0.56, 4); }
      const ls = String(opts.rawLabel !== undefined ? opts.rawLabel : w.label).split('\n');
      ls.forEach((l, i) => txt(g, l, w.x + w.w / 2, w.y + w.h / 2 + (lit ? 3 : 1) + (i - (ls.length - 1) / 2) * ((opts.size || 13) + 1), opts.size || 13, opts.color || '#e6e6e6'));
    }
    drawKnob(g, w, opts) {
      const gr = g.createRadialGradient(w.x - w.r * 0.3, w.y - w.r * 0.3, 2, w.x, w.y, w.r);
      gr.addColorStop(0, '#6a6e74'); gr.addColorStop(1, '#1a1c1f');
      g.fillStyle = gr; g.beginPath(); g.arc(w.x, w.y, w.r, 0, TAU); g.fill();
      g.strokeStyle = '#0a0a0a'; g.lineWidth = 2; g.stroke();
      for (let i = 0; i < 16; i++) { const a = i / 16 * TAU; g.strokeStyle = 'rgba(0,0,0,0.5)'; g.beginPath(); g.moveTo(w.x + Math.cos(a) * w.r * 0.78, w.y + Math.sin(a) * w.r * 0.78); g.lineTo(w.x + Math.cos(a) * w.r, w.y + Math.sin(a) * w.r); g.stroke(); }
      txt(g, '−', w.x - w.r * 0.45, w.y, w.r * 0.7, '#ddd'); txt(g, '+', w.x + w.r * 0.45, w.y, w.r * 0.7, '#ddd');
      if (w.label) txt(g, w.label, w.x, w.y + w.r + 12, 11, '#d8d8d8');
    }
    /* вертикальный рычаг с упорами; get/set в [0..1] */
    lever(id, x, y, w, h, label, get, set, tip, opts = {}) {
      const wd = { id, x, y, w, h, tip, label, get };
      wd.onDrag = (v0, dy) => { let v = clamp(v0 - dy / h, opts.min ?? 0, 1); if (opts.detents) { const d = opts.detents.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a)); if (opts.snap || Math.abs(d - v) < 0.04) v = d; } set(v); };
      wd.onWheel = (d) => { let v = get(); if (opts.detents && opts.snap) { const ds = opts.detents; let i = ds.indexOf(ds.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a))); i = clamp(i + d, 0, ds.length - 1); set(ds[i]); } else set(clamp(v + d * 0.04, opts.min ?? 0, 1)); };
      wd.draw = (g) => {
        rr(g, x + w / 2 - 7, y, 14, h, 7); g.fillStyle = '#08090a'; g.fill();
        if (opts.marks) opts.marks.forEach(([v, s]) => { const yy = y + h - (v - (opts.min ?? 0)) / (1 - (opts.min ?? 0)) * h; g.fillStyle = '#9aa'; g.fillRect(x + w / 2 + 10, yy - 1, 10, 2); txt(g, s, x + w / 2 + 24, yy, 11, '#cfd6d6', 'left'); });
        const v = get();
        const yy = y + h - (v - (opts.min ?? 0)) / (1 - (opts.min ?? 0)) * h;
        const kc = opts.color || '#1a1a1a';
        g.fillStyle = '#777'; g.fillRect(x + w / 2 - 3, yy, 6, y + h - yy + 4);
        const gr = g.createRadialGradient(x + w / 2 - 6, yy - 6, 2, x + w / 2, yy, opts.kr || 18);
        gr.addColorStop(0, opts.hi || '#666'); gr.addColorStop(1, kc);
        g.fillStyle = gr;
        if (opts.shape === 'flap') { rr(g, x + w / 2 - 22, yy - 9, 44, 18, 4); g.fill(); }
        else if (opts.shape === 'thrust') { rr(g, x + w / 2 - 26, yy - 12, 52, 24, 6); g.fill(); g.fillStyle = '#ddd'; g.fillRect(x + w / 2 - 20, yy - 2, 40, 4); }
        else { g.beginPath(); g.arc(x + w / 2, yy, opts.kr || 18, 0, TAU); g.fill(); }
        txt(g, label, x + w / 2, y + h + 16, 11, '#d8d8d8');
      };
      this.widgets.push(wd);
    }

    drawFrame(g, W, H) {}

    draw(dt) {
      this.t += dt;
      const g = this.g;
      const d = this.dpr;
      g.setTransform(d, 0, 0, d, 0, 0);
      g.clearRect(0, 0, this.c.width / d, this.c.height / d);
      if (!this.visible) return;
      const W = window.innerWidth, H = window.innerHeight;
      this.drawFrame(g, W, H);
      g.save();
      g.translate(this.ox, this.oy); g.scale(this.s, this.s);
      this.drawPanel(g);
      for (const w of this.widgets) w.draw && w.draw(g, w);
      // подсветка для инструктажа
      const hl = this.highlight;
      if (hl) for (const w of this.widgets) if (hl.includes(w.id)) {
        const a = 0.55 + 0.45 * Math.sin(this.t * 6);
        g.strokeStyle = `rgba(255,200,40,${a})`; g.lineWidth = 4;
        if (w.r) { g.beginPath(); g.arc(w.x, w.y, w.r + 8, 0, TAU); g.stroke(); } else { rr(g, w.x - 6, w.y - 6, w.w + 12, (w.hDraw || w.h) + 12, 8); g.stroke(); }
      }
      g.restore();
      // подсказка
      if (this.hover && this.hover.tip && this.mouse) {
        const tip = this.hover.tip;
        g.font = FONT(13, 500);
        const lines = tip.split('\n');
        const tw = Math.max(...lines.map((l) => g.measureText(l).width)) + 20;
        const th = lines.length * 18 + 12;
        let x = this.mouse.x + 16, y = this.mouse.y - th - 10;
        if (x + tw > W) x = W - tw - 6; if (y < 6) y = this.mouse.y + 20;
        rr(g, x, y, tw, th, 8); g.fillStyle = 'rgba(12,16,22,0.94)'; g.fill(); g.strokeStyle = 'rgba(255,200,60,0.5)'; g.stroke();
        lines.forEach((l, i) => txt(g, l, x + 10, y + 15 + i * 18, 13, i === 0 ? '#ffd166' : '#e8eef4', 'left', (s) => FONT(s, i === 0 ? 700 : 500)));
      }
    }
  }

  /* =================== CESSNA 172 =================== */
  class C172Panel extends Panel {
    constructor(canvas, game) {
      super(canvas, game);
      this.VW = 1600; this.VH = 560; this.maxFrac = 0.46;
      this.build();
      this.layout();
    }
    build() {
      const A = () => this.ac;
      const sys = () => this.ac.sys;
      // тумблеры
      const swY = 440;
      const swd = [
        ['bat', 'АКБ', () => sys().battery, (v) => (sys().battery = v), 'Аккумулятор (MASTER BAT)\nПодаёт питание на всё электрооборудование.\nВключите первым при запуске.'],
        ['alt', 'ГЕН', () => sys().alternator, (v) => (sys().alternator = v), 'Генератор (MASTER ALT)\nЗаряжает аккумулятор от двигателя.'],
        ['avio', 'АВИОНИКА', () => sys().avionics, (v) => (sys().avionics = v), 'Авионика\nРадио, навигация, GPS и автопилот.\nВключайте после запуска двигателя.'],
        ['pump', 'НАСОС', () => sys().fuelPump, (v) => (sys().fuelPump = v), 'Топливный насос\nНа взлёте и посадке — включён.'],
        ['beacon', 'МАЯК', () => sys().beacon, (v) => (sys().beacon = v), 'Проблесковый маяк (красный)\nВключают перед запуском двигателя.'],
        ['land', 'ФАРА', () => sys().landing, (v) => (sys().landing = v), 'Посадочная фара\nВключают на взлёте и посадке.\nНочью освещает полосу.'],
        ['taxi', 'РУЛЁЖ', () => sys().taxi, (v) => (sys().taxi = v), 'Рулёжная фара'],
        ['nav', 'АНО', () => sys().nav, (v) => (sys().nav = v), 'Аэронавигационные огни\nКрасный слева, зелёный справа, белый на хвосте.'],
        ['strobe', 'СТРОБ', () => sys().strobe, (v) => (sys().strobe = v), 'Стробоскопы — яркие вспышки.\nВключают при выходе на полосу.'],
        ['pitot', 'ПВД', () => sys().pitotHeat, (v) => (sys().pitotHeat = v), 'Обогрев приёмника воздушного давления.\nНужен в облаках и при обледенении.'],
      ];
      swd.forEach(([id, l, get, set, tip], i) => this.sw(id, 150 + i * 56, swY, l, get, set, tip, { red: i < 2 }));
      // ключ магнето
      const mag = { id: 'mag', x: 70, y: 470, r: 34, tip: 'Ключ зажигания (магнето)\nВЫКЛ → П → Л → ОБА → СТАРТ.\nДля запуска: держите в СТАРТ, пока мотор не заведётся.\nКолёсико мыши или клик.', label: 'МАГНЕТО' };
      mag.onClick = (p) => { const s = sys(); if (p.x > mag.x) s.magnetos = Math.min(4, s.magnetos + 1); else s.magnetos = Math.max(0, s.magnetos - 1); };
      mag.onWheel = (d) => { const s = sys(); s.magnetos = clamp(s.magnetos + d, 0, 4); };
      mag.onRelease = () => {};
      mag.draw = (g) => {
        const s = sys();
        g.fillStyle = '#0e0f11'; g.beginPath(); g.arc(mag.x, mag.y, mag.r + 4, 0, TAU); g.fill();
        const labs = ['ВЫКЛ', 'П', 'Л', 'ОБА', 'СТАРТ'];
        labs.forEach((l, i) => { const a = (-110 + i * 50) * DEG - Math.PI / 2; txt(g, l, mag.x + Math.cos(a) * (mag.r + 18), mag.y + Math.sin(a) * (mag.r + 18), 10, i === s.magnetos ? '#ffd166' : '#bbb'); });
        g.save(); g.translate(mag.x, mag.y); g.rotate((-110 + s.magnetos * 50) * DEG);
        g.fillStyle = '#c9c9c9'; rr(g, -8, -mag.r + 4, 16, mag.r * 2 - 8, 6); g.fill(); g.restore();
        g.fillStyle = '#333'; g.beginPath(); g.arc(mag.x, mag.y, 9, 0, TAU); g.fill();
        txt(g, 'МАГНЕТО', mag.x, mag.y + mag.r + 34, 11, '#d8d8d8');
      };
      this.widgets.push(mag);
      // стартер пружинит обратно в ОБА
      this.magSpring = 0;
      // рычаги
      this.lever('throttle', 690, 425, 50, 100, 'ГАЗ', () => A().ctrl.throttle, (v) => (A().ctrl.throttle = v), 'Сектор газа\nВверх — больше мощности.\nКлавиши R / F, колёсико мыши.', { color: '#111', hi: '#555' });
      this.lever('mixture', 770, 425, 50, 100, 'СМЕСЬ', () => A().ctrl.mixture, (v) => (A().ctrl.mixture = v), 'Качество смеси (красная ручка)\nПолностью вверх — «богатая», для взлёта.\nВниз до упора — двигатель глохнет.', { color: '#8a1010', hi: '#e04040' });
      const fd = [0, 1 / 3, 2 / 3, 1];
      this.lever('flaps', 860, 425, 70, 100, 'ЗАКРЫЛКИ', () => 1 - A().ctrl.flapsLever / 3, (v) => (A().ctrl.flapsLever = Math.round((1 - v) * 3)), 'Закрылки: 0° / 10° / 20° / 30°\nУвеличивают подъёмную силу на малой скорости.\nВзлёт — 0–10°, посадка — 30°.\nКлавиши Z (убрать) и X (выпустить).', { detents: fd, snap: true, marks: [[1, '0°'], [2 / 3, '10°'], [1 / 3, '20°'], [0, '30°']], shape: 'flap', color: '#ddd', hi: '#fff' });
      // триммер
      const trim = { id: 'trim', x: 985, y: 420, w: 40, h: 100, tip: 'Руль высоты: триммер\nСнимает усилие со штурвала.\nКолёсико мыши или клавиши [ и ].\nПри включённом «Автотриммере» крутится сам.', label: 'ТРИММЕР' };
      trim.get = () => (A().ctrl.trim + 1) / 2;
      trim.onDrag = (v0, dy) => { A().ctrl.trim = clamp((v0 - dy / 100) * 2 - 1, -1, 1); };
      trim.onWheel = (d) => { A().ctrl.trim = clamp(A().ctrl.trim + d * 0.04, -1, 1); };
      trim.draw = (g) => {
        rr(g, trim.x, trim.y, 26, trim.h, 6); g.fillStyle = '#111'; g.fill();
        const off = (A().ctrl.trim * 60) % 12;
        g.strokeStyle = '#555'; g.lineWidth = 3;
        for (let yy = -12; yy < trim.h + 12; yy += 12) { const y2 = trim.y + yy + off; if (y2 > trim.y && y2 < trim.y + trim.h) { g.beginPath(); g.moveTo(trim.x + 3, y2); g.lineTo(trim.x + 23, y2); g.stroke(); } }
        g.fillStyle = '#333'; g.fillRect(trim.x + 30, trim.y, 8, trim.h);
        const ty = trim.y + trim.h / 2 - A().ctrl.trim * trim.h / 2;
        g.fillStyle = '#ffd166'; g.beginPath(); g.moveTo(trim.x + 28, ty); g.lineTo(trim.x + 40, ty - 6); g.lineTo(trim.x + 40, ty + 6); g.fill();
        txt(g, 'НОС ВНИЗ', trim.x + 18, trim.y - 8, 9, '#aaa'); txt(g, 'НОС ВВЕРХ', trim.x + 18, trim.y + trim.h + 8, 9, '#aaa');
        txt(g, 'ТРИММЕР', trim.x + 18, trim.y + trim.h + 24, 11, '#d8d8d8');
      };
      this.widgets.push(trim);
      // стояночный тормоз
      this.btn('park', 1070, 470, 100, 44, 'СТОЯНКА', () => (A().ctrl.parking = !A().ctrl.parking), 'Стояночный тормоз\nВключён — самолёт стоит на месте.\nПеред рулением выключите! Клавиша B.', () => (A().ctrl.parking ? '#ff5050' : false), { size: 12 });
      this.btn('autostart', 1070, 416, 100, 40, 'АВТОЗАПУСК', () => this.game.autoStart(), 'Автозапуск (клавиша I)\nСам выполнит процедуру запуска:\nАКБ → маяк → смесь → магнето СТАРТ.', null, { size: 11, bg: '#22303a' });
      // радио: NAV1
      this.btn('navtune', 1290, 66, 70, 30, 'NAV1 ⟳', () => this.game.tuneNext(), 'Настройка NAV1 на курсо-глиссадную систему (ILS).\nКаждый клик — следующая полоса.\nНужна для захода по приборам.', null, { size: 12 });
      // автопилот KAP 140
      const ap = () => A().ap;
      const apY = 352;
      this.btn('ap', 1070, apY, 54, 34, 'AP', () => this.game.toggleAP(), 'Автопилот: вкл/выкл (клавиша K).\nПри включении держит крен и вертикальную скорость.', () => ap().master);
      this.btn('aphdg', 1130, apY, 54, 34, 'HDG', () => { ap().lat = ap().lat === 'HDG' ? 'ROL' : 'HDG'; }, 'Режим курса: самолёт летит по оранжевой метке\nна указателе курса. Метку крутит ручка HDG.', () => ap().master && ap().lat === 'HDG');
      this.btn('apnav', 1190, apY, 54, 34, 'NAV', () => { ap().locArm = !ap().locArm; }, 'Захват курсового маяка (LOC) полосы,\nна которую настроен NAV1.', () => ap().locArm || ap().lat === 'LOC');
      this.btn('apapr', 1250, apY, 54, 34, 'APR', () => { ap().locArm = true; ap().gsArm = true; }, 'Заход по ILS: захват курса и глиссады.\nСамолёт сам снизится к полосе.', () => ap().gsArm || ap().vert === 'GS');
      this.btn('apalt', 1310, apY, 54, 34, 'ALT', () => { ap().vert = 'ALT'; ap().alt = Math.round(A().altFt / 10) * 10; }, 'Удерживать текущую высоту.', () => ap().master && ap().vert === 'ALT');
      this.btn('apup', 1370, apY, 48, 34, 'UP', () => { if (ap().vert === 'VS') ap().vs += 100; else ap().alt += 20; }, 'Вертикальная скорость +100 фут/мин');
      this.btn('apdn', 1424, apY, 48, 34, 'DN', () => { if (ap().vert === 'VS') ap().vs -= 100; else ap().alt -= 20; }, 'Вертикальная скорость −100 фут/мин');
      this.knob('apaltk', 1530, 334, 22, 'ВЫС', (d) => { ap().alt = clamp(ap().alt + d * 100, 0, 15000); }, 'Предварительный выбор высоты\nдля автопилота (шаг 100 футов, Shift — 1000).');
      this.knob('hdgbug', 414, 404, 16, 'HDG', (d) => { ap().hdg = wrap360(ap().hdg + d); }, 'Метка курса (оранжевая) на указателе курса.\nShift — шаг 10°.');
      this.knob('baro', 724, 214, 14, '', (d) => { this.game.baro = Math.round(((this.game.baro || 29.92) + d * 0.01) * 100) / 100; }, 'Давление на высотомере (дюймы рт. ст.)');
    }

    drawFrame(g, W, H) {
      // стойки фонаря и козырёк
      const top = this.panelTop;
      g.fillStyle = '#1c1e21';
      g.beginPath(); g.moveTo(0, 0); g.lineTo(W * 0.035, 0); g.lineTo(W * 0.11, top); g.lineTo(0, top); g.fill();
      g.beginPath(); g.moveTo(W, 0); g.lineTo(W * 0.965, 0); g.lineTo(W * 0.89, top); g.lineTo(W, top); g.fill();
      g.fillRect(0, 0, W, H * 0.035);
      g.fillStyle = '#2a2c30'; g.fillRect(W * 0.497, 0, W * 0.006, top * 0.92);
      // козырёк
      g.fillStyle = '#141517';
      g.beginPath(); g.moveTo(0, top + 6); g.quadraticCurveTo(W / 2, top - H * 0.05, W, top + 6); g.lineTo(W, H); g.lineTo(0, H); g.fill();
    }

    drawPanel(g) {
      const ac = this.ac;
      const W = this.VW, H = this.VH;
      const gr = g.createLinearGradient(0, 0, 0, H);
      gr.addColorStop(0, '#3a3d42'); gr.addColorStop(1, '#2a2c30');
      rr(g, 0, 10, W, H - 10, 18); g.fillStyle = gr; g.fill();
      // подсветка панели ночью
      const powered = ac.sys.battery;
      // шесть основных приборов
      const R = 78;
      this.asi(g, 330, 140, R); this.ai(g, 510, 140, R); this.alt(g, 690, 140, R);
      this.tc(g, 330, 320, R); this.hi(g, 510, 320, R); this.vsi(g, 690, 320, R);
      this.tach(g, 150, 170, 70);
      this.engineCluster(g, 60, 262);
      this.cdi(g, 880, 140, 70);
      this.annun(g, 820, 250);
      this.radios(g, 1060, 30);
      this.gps(g, 1060, 132, 300, 150);
      this.kap140(g, 1070, 306);
      txt(g, this.ac.def.name.toUpperCase(), 1380, 470, 13, '#8c9096', 'center', FONT);
      // часы
      const tsec = this.game.flightTime || 0;
      txt(g, `ПОЛЁТ ${String(Math.floor(tsec / 60)).padStart(2, '0')}:${String(Math.floor(tsec % 60)).padStart(2, '0')}`, 1380, 494, 12, '#b0b4b8', 'center', MONO);
      if (!powered) { g.fillStyle = 'rgba(0,0,0,0.0)'; }
    }

    asi(g, x, y, r) {
      const v = this.ac.ias * KT;
      bezel(g, x, y, r);
      const A = (s) => (s < 40 ? s / 40 * 15 : 15 + (s - 40) / 140 * 320) * DEG;
      arcBand(g, x, y, r - 6, A(33), A(85), 6, '#f2f2f2');
      arcBand(g, x, y, r - 12, A(48), A(129), 6, '#1fbf3a');
      arcBand(g, x, y, r - 12, A(129), A(163), 6, '#f0c020');
      g.strokeStyle = '#e02020'; g.lineWidth = 4; const a = A(163) - Math.PI / 2; g.beginPath(); g.moveTo(x + Math.cos(a) * (r - 2), y + Math.sin(a) * (r - 2)); g.lineTo(x + Math.cos(a) * (r - 18), y + Math.sin(a) * (r - 18)); g.stroke();
      for (let s = 40; s <= 180; s += 10) { const an = A(s) - Math.PI / 2; const big = s % 20 === 0; g.strokeStyle = '#eee'; g.lineWidth = 2; g.beginPath(); g.moveTo(x + Math.cos(an) * (r - 4), y + Math.sin(an) * (r - 4)); g.lineTo(x + Math.cos(an) * (r - (big ? 16 : 10)), y + Math.sin(an) * (r - (big ? 16 : 10))); g.stroke(); if (big) txt(g, s, x + Math.cos(an) * (r - 30), y + Math.sin(an) * (r - 30), 13, '#eee'); }
      txt(g, 'СКОРОСТЬ', x, y - 24, 10, '#aaa'); txt(g, 'УЗЛЫ', x, y + 26, 10, '#aaa');
      needle(g, x, y, A(clamp(v, 0, 190)), r * 0.82, 7);
      glass(g, x, y, r);
    }

    ai(g, x, y, r) {
      const ac = this.ac;
      bezel(g, x, y, r);
      g.save(); g.beginPath(); g.arc(x, y, r - 2, 0, TAU); g.clip();
      g.translate(x, y); g.rotate(-ac.roll);
      const ppd = 2.6;
      const off = ac.pitch / DEG * ppd;
      g.fillStyle = '#2f7fd0'; g.fillRect(-r * 2, -r * 2 + off, r * 4, r * 2);
      g.fillStyle = '#7a4e26'; g.fillRect(-r * 2, off, r * 4, r * 2);
      g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(-r * 2, off); g.lineTo(r * 2, off); g.stroke();
      for (let p = -30; p <= 30; p += 5) { if (!p) continue; const yy = off - p * ppd; const w = p % 10 === 0 ? 26 : 12; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-w, yy); g.lineTo(w, yy); g.stroke(); if (p % 10 === 0) { txt(g, Math.abs(p), -w - 10, yy, 10, '#fff'); txt(g, Math.abs(p), w + 10, yy, 10, '#fff'); } }
      g.restore();
      // шкала крена
      g.save(); g.translate(x, y);
      for (const b of [-60, -45, -30, -20, -10, 10, 20, 30, 45, 60]) { const a = b * DEG - Math.PI / 2; g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(Math.cos(a) * (r - 3), Math.sin(a) * (r - 3)); g.lineTo(Math.cos(a) * (r - (Math.abs(b) % 30 ? 10 : 16)), Math.sin(a) * (r - (Math.abs(b) % 30 ? 10 : 16))); g.stroke(); }
      g.rotate(-ac.roll); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -r + 4); g.lineTo(-6, -r + 15); g.lineTo(6, -r + 15); g.fill();
      g.restore();
      g.fillStyle = '#ffb000'; g.beginPath(); g.moveTo(x, y - r + 2); g.lineTo(x - 7, y - r - 8); g.lineTo(x + 7, y - r - 8); g.fill();
      // силуэт самолёта
      g.strokeStyle = '#ffb000'; g.lineWidth = 4; g.beginPath(); g.moveTo(x - 42, y); g.lineTo(x - 14, y); g.lineTo(x, y + 8); g.lineTo(x + 14, y); g.lineTo(x + 42, y); g.stroke();
      g.fillStyle = '#ffb000'; g.beginPath(); g.arc(x, y, 3, 0, TAU); g.fill();
      txt(g, 'АВИАГОРИЗОНТ', x, y + r - 12, 9, 'rgba(255,255,255,0.7)');
      glass(g, x, y, r);
    }

    alt(g, x, y, r) {
      const ft = this.ac.altFt + ((this.game.baro || 29.92) - 29.92) * 1000;
      bezel(g, x, y, r);
      for (let i = 0; i < 50; i++) { const a = i / 50 * TAU - Math.PI / 2; const big = i % 5 === 0; g.strokeStyle = '#eee'; g.lineWidth = big ? 2.5 : 1.2; g.beginPath(); g.moveTo(x + Math.cos(a) * (r - 4), y + Math.sin(a) * (r - 4)); g.lineTo(x + Math.cos(a) * (r - (big ? 16 : 9)), y + Math.sin(a) * (r - (big ? 16 : 9))); g.stroke(); if (big) txt(g, i / 5, x + Math.cos(a) * (r - 28), y + Math.sin(a) * (r - 28), 15, '#eee'); }
      rr(g, x + 18, y - 9, 40, 18, 3); g.fillStyle = '#000'; g.fill();
      txt(g, (this.game.baro || 29.92).toFixed(2), x + 38, y, 11, '#fff', 'center', MONO);
      txt(g, 'ВЫСОТА', x, y - 24, 10, '#aaa'); txt(g, 'ФУТЫ', x, y + 26, 10, '#aaa');
      needle(g, x, y, (ft / 10000) * TAU, r * 0.55, 3, '#ddd');
      needle(g, x, y, (ft / 10000) * TAU * 10, r * 0.5, 8, '#f2f2f2', 0.1);
      needle(g, x, y, (ft / 1000) * TAU, r * 0.85, 5, '#f2f2f2');
      glass(g, x, y, r);
    }

    tc(g, x, y, r) {
      const ac = this.ac;
      bezel(g, x, y, r);
      txt(g, 'L', x - r + 18, y + 20, 13, '#eee'); txt(g, 'R', x + r - 18, y + 20, 13, '#eee');
      for (const s of [-1, 1]) { const a = (90 + s * 20) * DEG; g.strokeStyle = '#eee'; g.lineWidth = 3; g.beginPath(); g.moveTo(x + Math.cos(a) * (r - 6) * s * -1 * -1 * 0 + s * Math.sin(20 * DEG) * (r - 6) + 0, y + Math.cos(20 * DEG) * (r - 6) * 0.0 + 12 * 0); }
      // отметки стандартного разворота
      for (const s of [-1, 0, 1]) { const a = s * 20 * DEG; g.save(); g.translate(x, y); g.rotate(a); g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.moveTo(r - 4, 0); g.lineTo(r - 18, 0); g.moveTo(-r + 4, 0); g.lineTo(-r + 18, 0); g.stroke(); g.restore(); }
      const rate = (ac.turnRate || 0) / DEG; // град/с
      const tilt = clamp(rate / 3 * 20, -35, 35) * DEG;
      g.save(); g.translate(x, y); g.rotate(tilt);
      g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = 5;
      g.beginPath(); g.moveTo(-r + 20, 0); g.lineTo(r - 20, 0); g.stroke();
      g.beginPath(); g.arc(0, 0, 9, 0, TAU); g.fill();
      g.lineWidth = 3; g.beginPath(); g.moveTo(0, -9); g.lineTo(0, -20); g.moveTo(-12, -16); g.lineTo(12, -16); g.stroke();
      g.restore();
      // шарик
      rr(g, x - 44, y + 32, 88, 18, 9); g.fillStyle = '#d8d6c8'; g.fill();
      g.strokeStyle = '#111'; g.lineWidth = 2; g.beginPath(); g.moveTo(x - 11, y + 32); g.lineTo(x - 11, y + 50); g.moveTo(x + 11, y + 32); g.lineTo(x + 11, y + 50); g.stroke();
      const ball = clamp(-(ac.slip || 0) * 160, -34, 34);
      g.fillStyle = '#111'; g.beginPath(); g.arc(x + ball, y + 41, 8, 0, TAU); g.fill();
      txt(g, 'УКАЗАТЕЛЬ ПОВОРОТА', x, y - 30, 9, '#aaa');
      txt(g, '2 МИН', x, y + 62, 9, '#aaa');
      glass(g, x, y, r);
    }

    hi(g, x, y, r) {
      const ac = this.ac;
      bezel(g, x, y, r);
      g.save(); g.translate(x, y); g.rotate(-ac.headingMag * DEG);
      for (let i = 0; i < 72; i++) { const a = i * 5 * DEG; const big = i % 2 === 0; g.save(); g.rotate(a); g.strokeStyle = '#eee'; g.lineWidth = big ? 2 : 1; g.beginPath(); g.moveTo(0, -r + 4); g.lineTo(0, -r + (big ? 14 : 9)); g.stroke(); if (i % 6 === 0) { const lab = { 0: 'N', 18: 'E', 36: 'S', 54: 'W' }[i] || String(i / 2); txt(g, lab, 0, -r + 26, lab.length === 1 && 'NESW'.includes(lab) ? 16 : 13, 'NESW'.includes(lab) ? '#ffd166' : '#eee'); } g.restore(); }
      // метка курса
      g.save(); g.rotate(this.ac.ap.hdg * DEG); g.fillStyle = '#ff8a1a'; g.fillRect(-7, -r + 1, 4, 10); g.fillRect(3, -r + 1, 4, 10); g.restore();
      g.restore();
      g.strokeStyle = '#ffb000'; g.lineWidth = 3; g.beginPath();
      g.moveTo(x, y - 30); g.lineTo(x, y + 26); g.moveTo(x - 26, y - 4); g.lineTo(x + 26, y - 4); g.moveTo(x - 10, y + 20); g.lineTo(x + 10, y + 20); g.stroke();
      g.fillStyle = '#ffb000'; g.beginPath(); g.moveTo(x, y - r + 2); g.lineTo(x - 7, y - r - 8); g.lineTo(x + 7, y - r - 8); g.fill();
      txt(g, String(Math.round(ac.headingMag) % 360).padStart(3, '0') + '°', x, y + 46, 13, '#fff', 'center', MONO);
      glass(g, x, y, r);
    }

    vsi(g, x, y, r) {
      const vs = this.ac.vs * FPM;
      bezel(g, x, y, r);
      const A = (v) => (-90 + clamp(v, -2000, 2000) / 2000 * 170) * DEG;
      for (let v = -2000; v <= 2000; v += 500) { const a = A(v) - Math.PI / 2; g.strokeStyle = '#eee'; g.lineWidth = 2; g.beginPath(); g.moveTo(x + Math.cos(a) * (r - 4), y + Math.sin(a) * (r - 4)); g.lineTo(x + Math.cos(a) * (r - 16), y + Math.sin(a) * (r - 16)); g.stroke(); if (v % 1000 === 0) txt(g, Math.abs(v / 100), x + Math.cos(a) * (r - 30), y + Math.sin(a) * (r - 30), 14, '#eee'); }
      for (let v = -2000; v <= 2000; v += 100) { const a = A(v) - Math.PI / 2; g.lineWidth = 1; g.beginPath(); g.moveTo(x + Math.cos(a) * (r - 4), y + Math.sin(a) * (r - 4)); g.lineTo(x + Math.cos(a) * (r - 9), y + Math.sin(a) * (r - 9)); g.stroke(); }
      txt(g, 'ВЕРТ. СКОР.', x + 8, y - 24, 9, '#aaa'); txt(g, '×100 ФТ/МИН', x + 8, y + 26, 9, '#aaa');
      txt(g, 'ВВЕРХ', x - 34, y - 34, 8, '#9a9'); txt(g, 'ВНИЗ', x - 34, y + 36, 8, '#a99');
      needle(g, x, y, A(vs), r * 0.82, 7);
      glass(g, x, y, r);
    }

    tach(g, x, y, r) {
      const rpm = this.ac.engines[0].rpm;
      bezel(g, x, y, r);
      const A = (v) => (-130 + clamp(v, 0, 3500) / 3500 * 260) * DEG;
      arcBand(g, x, y, r - 10, A(2100), A(2700), 7, '#1fbf3a');
      for (let v = 0; v <= 3500; v += 100) { const a = A(v) - Math.PI / 2; const big = v % 500 === 0; g.strokeStyle = '#eee'; g.lineWidth = big ? 2 : 1; g.beginPath(); g.moveTo(x + Math.cos(a) * (r - 4), y + Math.sin(a) * (r - 4)); g.lineTo(x + Math.cos(a) * (r - (big ? 15 : 9)), y + Math.sin(a) * (r - (big ? 15 : 9))); g.stroke(); if (big) txt(g, v / 100, x + Math.cos(a) * (r - 27), y + Math.sin(a) * (r - 27), 12, '#eee'); }
      g.strokeStyle = '#e02020'; g.lineWidth = 4; const a = A(2700) - Math.PI / 2; g.beginPath(); g.moveTo(x + Math.cos(a) * (r - 2), y + Math.sin(a) * (r - 2)); g.lineTo(x + Math.cos(a) * (r - 18), y + Math.sin(a) * (r - 18)); g.stroke();
      txt(g, 'ОБ/МИН', x, y + 22, 10, '#aaa'); txt(g, '×100', x, y + 36, 9, '#aaa');
      txt(g, String(Math.round(rpm / 10) * 10), x, y + 52, 11, '#fff', 'center', MONO);
      needle(g, x, y, A(rpm), r * 0.82, 7);
      glass(g, x, y, r);
    }

    engineCluster(g, x, y) {
      const ac = this.ac, e = ac.engines[0];
      rr(g, x, y, 190, 150, 10); g.fillStyle = '#0d0e10'; g.fill();
      const bars = [
        ['ТОПЛ Л', ac.fuel / 2 / 0.72 / 3.785, 0, 26.5, [3, 26.5], 'gal'],
        ['ТОПЛ П', ac.fuel / 2 / 0.72 / 3.785, 0, 26.5, [3, 26.5], 'gal'],
        ['T МАСЛА', e.oilT, 40, 120, [60, 118], '°C'],
        ['P МАСЛА', e.oilP, 0, 115, [50, 90], 'psi'],
        ['EGT', e.egt, 0, 1650, [0, 1650], '°F'],
      ];
      bars.forEach(([l, v, a, b, gr], i) => {
        const yy = y + 14 + i * 27;
        txt(g, l, x + 8, yy, 10, '#bbb', 'left');
        g.fillStyle = '#222'; g.fillRect(x + 70, yy - 5, 100, 10);
        g.fillStyle = '#1a5f2a'; g.fillRect(x + 70 + (gr[0] - a) / (b - a) * 100, yy - 5, (gr[1] - gr[0]) / (b - a) * 100, 10);
        const px = x + 70 + clamp((v - a) / (b - a), 0, 1) * 100;
        g.fillStyle = '#fff'; g.beginPath(); g.moveTo(px, yy - 7); g.lineTo(px - 5, yy - 13); g.lineTo(px + 5, yy - 13); g.fill();
      });
    }

    cdi(g, x, y, r) {
      const ac = this.ac, nav = ac.nav;
      bezel(g, x, y, r);
      const on = ac.sys.avionics && ac.powered();
      for (let i = -5; i <= 5; i++) { if (!i) continue; g.fillStyle = '#ddd'; g.beginPath(); g.arc(x + i * 11, y, 2.5, 0, TAU); g.fill(); g.beginPath(); g.arc(x, y + i * 11, 2.5, 0, TAU); g.fill(); }
      g.strokeStyle = '#ddd'; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, 7, 0, TAU); g.stroke();
      if (on && nav.locValid) {
        const lx = clamp(-nav.locDev, -2.5, 2.5) * 22;
        g.strokeStyle = '#fff'; g.lineWidth = 4; g.beginPath(); g.moveTo(x + lx, y - r * 0.7); g.lineTo(x + lx, y + r * 0.7); g.stroke();
      } else { rr(g, x - r * 0.62, y - 26, 34, 16, 2); g.fillStyle = '#d02020'; g.fill(); txt(g, 'NAV', x - r * 0.62 + 17, y - 18, 10, '#fff'); }
      if (on && nav.gsValid) {
        const gy = clamp(nav.gsDev, -2.5, 2.5) * 22;
        g.strokeStyle = '#fff'; g.lineWidth = 4; g.beginPath(); g.moveTo(x - r * 0.7, y + gy); g.lineTo(x + r * 0.7, y + gy); g.stroke();
      } else { rr(g, x + r * 0.62 - 30, y + 14, 30, 16, 2); g.fillStyle = '#d02020'; g.fill(); txt(g, 'GS', x + r * 0.62 - 15, y + 22, 10, '#fff'); }
      txt(g, 'NAV 1 · ILS', x, y - r + 16, 10, '#aaa');
      const lbl = this.game.navLabel || '—';
      txt(g, lbl, x, y + r + 18, 11, '#9fe0ff', 'center', MONO);
      glass(g, x, y, r);
    }

    annun(g, x, y) {
      const ac = this.ac, e = ac.engines[0];
      const pw = ac.powered();
      const items = [
        ['МАЛО ТОПЛ', ac.warn.lowFuel, '#f0b020'],
        ['P МАСЛА', pw && e.oilP < 20, '#f03030'],
        ['ГЕНЕРАТОР', pw && (!ac.sys.alternator || !e.running), '#f0b020'],
        ['СВАЛИВАНИЕ', ac.warn.stall, '#f03030'],
      ];
      items.forEach(([l, on, c], i) => {
        const xx = x + (i % 2) * 120, yy = y + Math.floor(i / 2) * 30;
        rr(g, xx, yy, 112, 24, 4); g.fillStyle = on ? c : '#1b1c1e'; g.fill();
        txt(g, l, xx + 56, yy + 12, 11, on ? '#111' : '#555');
      });
    }

    radios(g, x, y) {
      const ac = this.ac;
      const on = ac.sys.avionics && ac.powered();
      rr(g, x, y, 520, 96, 8); g.fillStyle = '#121315'; g.fill();
      txt(g, 'COM1', x + 16, y + 20, 11, '#aaa', 'left');
      txt(g, 'NAV1', x + 16, y + 52, 11, '#aaa', 'left');
      g.fillStyle = '#05080a'; g.fillRect(x + 60, y + 8, 160, 26); g.fillRect(x + 60, y + 40, 160, 26);
      if (on) {
        txt(g, this.game.comFreq || '118.700', x + 140, y + 21, 16, '#36f07a', 'center', MONO);
        const nf = this.game.navFreq ? this.game.navFreq.toFixed(2) : '---.--';
        txt(g, nf, x + 140, y + 53, 16, '#36f07a', 'center', MONO);
      }
      txt(g, 'ТРАНСПОНДЕР', x + 442, y + 76, 10, '#888', 'center');
      g.fillStyle = '#05080a'; g.fillRect(x + 380, y + 30, 124, 30);
      if (on) txt(g, (this.game.squawk || '1200') + ' ALT', x + 442, y + 45, 15, '#f0b020', 'center', MONO);
      txt(g, 'NAV1 ⟳ — выбрать полосу', x + 140, y + 82, 10, '#888');
    }

    gps(g, x, y, w, h) {
      const ac = this.ac;
      rr(g, x - 6, y - 6, w + 12, h + 12, 8); g.fillStyle = '#121315'; g.fill();
      g.save(); rr(g, x, y, w, h, 4); g.clip();
      g.fillStyle = '#0a0d10'; g.fillRect(x, y, w, h);
      const on = ac.sys.avionics && ac.powered();
      if (on && this.game.world) {
        const W = this.game.world;
        const img = W.wideImg, rect = W.data.wide;
        const range = 9000;
        const sx = img.width / (rect[2] - rect[0]), sz = img.height / (rect[3] - rect[1]);
        const cx = (ac.p.x - rect[0]) * sx, cz = (ac.p.z - rect[1]) * sz;
        const sw = range * sx, sh = range * h / w * sz;
        g.globalAlpha = 0.85;
        g.drawImage(img, cx - sw / 2, cz - sh / 2, sw, sh, x, y, w, h);
        g.globalAlpha = 1;
        const k = w / range;
        const tp = (px, pz) => [x + w / 2 + (px - ac.p.x) * k, y + h / 2 + (pz - ac.p.z) * k];
        // полосы
        g.strokeStyle = '#fff'; g.lineWidth = 3;
        for (const rw of W.runways) { const a = tp(rw.x1, rw.z1), b = tp(rw.x2, rw.z2); g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); }
        // цель миссии
        const tgt = this.game.navTarget;
        if (tgt) { const [tx, ty] = tp(tgt.x, tgt.z); g.strokeStyle = '#ff3df2'; g.lineWidth = 2; g.beginPath(); g.moveTo(x + w / 2, y + h / 2); g.lineTo(tx, ty); g.stroke(); g.fillStyle = '#ff3df2'; g.beginPath(); g.arc(tx, ty, 5, 0, TAU); g.fill(); }
        // самолёт
        g.save(); g.translate(x + w / 2, y + h / 2); g.rotate(ac.headingTrue * DEG);
        g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(0, 3); g.lineTo(-6, 7); g.fill(); g.restore();
        txt(g, 'GS ' + Math.round(ac.gs * KT) + ' уз', x + 6, y + 12, 11, '#9fe0ff', 'left', MONO);
        txt(g, 'TRK ' + String(Math.round(ac.trackMag)).padStart(3, '0') + '°', x + w - 6, y + 12, 11, '#9fe0ff', 'right', MONO);
        if (tgt) txt(g, (tgt.label || 'ЦЕЛЬ') + ' ' + (Math.hypot(tgt.x - ac.p.x, tgt.z - ac.p.z) / 1852).toFixed(1) + ' NM', x + 6, y + h - 10, 11, '#ff9df8', 'left', MONO);
        txt(g, '5 NM', x + w - 6, y + h - 10, 10, '#aaa', 'right', MONO);
      } else txt(g, on ? '' : 'GPS ВЫКЛ', x + w / 2, y + h / 2, 14, '#333');
      g.restore();
    }

    kap140(g, x, y) {
      const ac = this.ac, ap = ac.ap;
      const on = ac.sys.avionics && ac.powered();
      rr(g, x - 10, y - 6, 520, 98, 8); g.fillStyle = '#121315'; g.fill();
      g.fillStyle = '#05080a'; g.fillRect(x, y, 400, 40);
      if (on) {
        const lat = ap.master ? ap.lat : '';
        const vert = ap.master ? (ap.vert === 'VS' ? 'VS ' + ap.vs : ap.vert) : '';
        txt(g, ap.master ? 'AP' : '', x + 12, y + 14, 13, '#36f07a', 'left', MONO);
        txt(g, lat, x + 60, y + 14, 13, '#36f07a', 'left', MONO);
        txt(g, ap.locArm ? 'ARM NAV' : '', x + 60, y + 34, 11, '#f0f0f0', 'left', MONO);
        txt(g, vert, x + 170, y + 14, 13, '#36f07a', 'left', MONO);
        txt(g, ap.gsArm ? 'ARM GS' : '', x + 170, y + 34, 11, '#f0f0f0', 'left', MONO);
        txt(g, 'ALT ' + ap.alt, x + 392, y + 20, 13, '#f0b020', 'right', MONO);
      }
      txt(g, 'АВТОПИЛОТ KAP 140', x + 470, y + 82, 9, '#888');
    }
  }

  /* =================== AIRBUS A320 =================== */
  class A320Panel extends Panel {
    constructor(canvas, game) {
      super(canvas, game);
      this.VW = 1600; this.VH = 620; this.maxFrac = 0.52;
      this.build();
      this.layout();
    }

    build() {
      const A = () => this.ac, ap = () => this.ac.ap, sys = () => this.ac.sys;
      // ---------- FCU
      const fy = 26;
      this.knob('spd', 330, fy + 54, 15, '', (d) => { ap().spd = clamp(ap().spd + d, 100, 350); }, 'Заданная скорость (узлы) для автомата тяги.\nКолёсико или клик: −/+, Shift — шаг 10.');
      this.knob('hdg', 520, fy + 54, 15, '', (d) => { ap().hdg = wrap360(ap().hdg + d); }, 'Заданный курс. Кнопка «ТЯНУТЬ» под ручкой\nвключает режим HDG — самолёт повернёт на этот курс.');
      this.knob('alt', 880, fy + 54, 15, '', (d) => { ap().alt = clamp(ap().alt + d * 100, 0, 39000); }, 'Заданная высота (футы, шаг 100, Shift — 1000).\n«ТЯНУТЬ» — начать набор или снижение.');
      this.knob('vs', 1060, fy + 54, 15, '', (d) => { ap().vs = clamp(ap().vs + d * 100, -6000, 6000); }, 'Вертикальная скорость (фут/мин).\n«ТЯНУТЬ» — режим V/S.');
      this.btn('hdgpull', 542, fy + 45, 56, 20, 'ТЯНУТЬ', () => { ap().lat = 'HDG'; ap().locArm = false; }, 'Включить режим курса HDG', null, { size: 9 });
      this.btn('altpull', 902, fy + 45, 56, 20, 'ТЯНУТЬ', () => { ap().vert = ap().alt > A().altFt ? 'CLB' : 'DES'; }, 'Набор/снижение до заданной высоты', null, { size: 9 });
      this.btn('vspull', 1082, fy + 45, 56, 20, 'ТЯНУТЬ', () => { ap().vert = 'VS'; if (!ap().vs) ap().vs = Math.round(A().vs * FPM / 100) * 100; }, 'Режим вертикальной скорости V/S', null, { size: 9 });
      this.btn('ap1', 640, fy + 12, 70, 30, 'AP1', () => this.game.toggleAP(), 'Автопилот 1 (клавиша K)', () => ap().master);
      this.btn('athr', 640, fy + 48, 70, 30, 'A/THR', () => { ap().athr = !ap().athr; }, 'Автомат тяги: держит скорость SPD,\nкогда РУДы стоят в упоре CL.', () => ap().athr);
      this.btn('loc', 730, fy + 12, 70, 30, 'LOC', () => { ap().locArm = !ap().locArm; }, 'Захват курсового маяка ILS', () => ap().locArm || ap().lat === 'LOC');
      this.btn('appr', 730, fy + 48, 70, 30, 'APPR', () => { ap().locArm = true; ap().gsArm = true; }, 'Заход по ILS: захват курса и глиссады', () => ap().gsArm || ap().vert === 'GS');
      this.btn('fd', 196, fy + 12, 46, 30, 'FD', () => { ap().fd = !ap().fd; }, 'Директорные стрелки на PFD', () => ap().fd);
      // ---------- тревога
      this.btn('mwarn', 36, fy + 6, 72, 40, 'MASTER\nWARN', () => { this.game.silence('warn'); }, 'Главная красная сигнализация.\nНажмите, чтобы погасить звук.', () => (this.game.masterWarn && (this.t % 0.6 < 0.3) ? '#ff2020' : false), { size: 10, color: '#ff8080' });
      this.btn('mcaut', 114, fy + 6, 72, 40, 'MASTER\nCAUT', () => { this.game.silence('caut'); }, 'Главная жёлтая сигнализация.', () => (this.game.masterCaut ? '#ffb000' : false), { size: 10, color: '#ffcf70' });
      // ---------- свет (верхняя панель)
      const L = [
        ['bat', 'BAT', () => sys().battery, (v) => (sys().battery = v), 'Аккумуляторы. Включают первыми.'],
        ['beacon', 'BEACON', () => sys().beacon, (v) => (sys().beacon = v), 'Красный проблесковый маяк —\nвключают перед запуском двигателей.'],
        ['nav', 'NAV', () => sys().nav, (v) => (sys().nav = v), 'Навигационные огни'],
        ['strobe', 'STROBE', () => sys().strobe, (v) => (sys().strobe = v), 'Стробоскопы — при выходе на полосу'],
        ['land', 'LAND', () => sys().landing, (v) => (sys().landing = v), 'Посадочные фары (клавиша L)'],
        ['taxi', 'TAXI', () => sys().taxi, (v) => (sys().taxi = v), 'Рулёжная фара'],
        ['belt', 'SEAT BELT', () => sys().seatbelt, (v) => (sys().seatbelt = v), 'Табло «Пристегнуть ремни»'],
      ];
      L.forEach(([id, l, get, set, tip], i) => this.sw(id, 1180 + i * 58, fy - 2, l, get, set, tip, { w: 44, h: 52 }));
      // ---------- шасси и автоторможение
      const gear = { id: 'gear', x: 1150, y: 170, w: 70, h: 190, tip: 'Рычаг шасси (клавиша G).\nВверх — убрать после взлёта, вниз — выпустить до посадки.\nТри зелёных огня — шасси выпущено.' };
      gear.onClick = () => { A().ctrl.gearDown = !A().ctrl.gearDown; };
      gear.draw = (g) => {
        rr(g, gear.x, gear.y, gear.w, gear.h, 8); g.fillStyle = '#16181b'; g.fill();
        const down = A().ctrl.gearDown;
        const ky = down ? gear.y + gear.h - 40 : gear.y + 20;
        g.fillStyle = '#888'; g.fillRect(gear.x + gear.w / 2 - 4, Math.min(ky, gear.y + gear.h / 2), 8, Math.abs(ky - (gear.y + gear.h / 2)));
        g.fillStyle = '#e9e9e9'; g.beginPath(); g.arc(gear.x + gear.w / 2, ky + 10, 20, 0, TAU); g.fill();
        g.fillStyle = '#333'; g.beginPath(); g.arc(gear.x + gear.w / 2, ky + 10, 9, 0, TAU); g.fill();
        txt(g, 'UP', gear.x + gear.w / 2, gear.y + 10, 11, '#bbb'); txt(g, 'DOWN', gear.x + gear.w / 2, gear.y + gear.h - 8, 11, '#bbb');
        // огни шасси
        const gp = A().gearPos;
        for (let i = 0; i < 3; i++) {
          const lx = gear.x + 90 + (i === 1 ? 0 : (i - 1) * 26), ly = gear.y + 30 + (i === 1 ? 0 : 26);
          rr(g, lx - 12, ly - 10, 24, 20, 3);
          g.fillStyle = gp > 0.99 ? '#1fd24a' : gp > 0.01 ? '#e03020' : '#222'; g.fill();
          txt(g, gp > 0.99 ? '▼' : gp > 0.01 ? 'UNLK' : '', lx, ly, gp > 0.99 ? 12 : 8, '#111');
        }
        txt(g, 'ШАССИ', gear.x + gear.w / 2, gear.y + gear.h + 14, 11, '#d8d8d8');
      };
      this.widgets.push(gear);
      ['LO', 'MED', 'MAX'].forEach((l, i) => this.btn('ab' + l, 1240, 230 + i * 44, 64, 36, l, () => { sys().autobrake = sys().autobrake === i + 1 ? 0 : i + 1; }, 'Автоторможение ' + l + '.\nТормозит само после касания (с интерцепторами).\nОбычно — LO или MED.', () => sys().autobrake === i + 1));
      this.btn('park', 1150, 400, 70, 46, 'PARK\nBRK', () => { A().ctrl.parking = !A().ctrl.parking; }, 'Стояночный тормоз (клавиша B)', () => (A().ctrl.parking ? '#ff5050' : false), { size: 11 });
      this.btn('autostart', 1240, 400, 120, 46, 'АВТОЗАПУСК', () => this.game.autoStart(), 'Автоматически запустить оба двигателя\n(клавиша I)', null, { size: 12, bg: '#22303a' });
      // ---------- пьедестал
      const py = 470;
      const TD = [0, 0.89, 0.95, 1];
      const VIS = (v) => (v <= 0.89 ? v / 0.89 * 0.55 : v <= 0.95 ? 0.55 + (v - 0.89) / 0.06 * 0.22 : 0.77 + (v - 0.95) / 0.05 * 0.23);
      const UNVIS = (u) => (u <= 0.55 ? u / 0.55 * 0.89 : u <= 0.77 ? 0.89 + (u - 0.55) / 0.22 * 0.06 : 0.95 + (u - 0.77) / 0.23 * 0.05);
      const thr = { id: 'thr', x: 450, y: py, w: 150, h: 130, tip: 'Рычаги управления двигателями (РУД).\nУпоры: IDLE — малый газ, CL — набор (автомат тяги),\nFLX/MCT, TOGA — взлётный режим.\nКлавиши R / F. Реверс: F на малом газе после посадки.' };
      thr.get = () => VIS(A().ctrl.throttle);
      thr.onDrag = (u0, dy) => { const u = clamp(u0 - dy / 100, -0.2, 1); let v = u < 0 ? u : UNVIS(u); if (v < -0.08 && A().onGround) { A().ctrl.reverse = true; v = 0; } else { if (v >= 0) A().ctrl.reverse = false; v = Math.max(0, v); const d = TD.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a)); if (Math.abs(d - v) < 0.035) v = d; } A().ctrl.throttle = v; };
      thr.onWheel = (d) => { A().ctrl.throttle = clamp(A().ctrl.throttle + d * 0.03, 0, 1); };
      thr.draw = (g) => {
        rr(g, thr.x, thr.y, thr.w, thr.h, 8); g.fillStyle = '#16181b'; g.fill();
        const labs = [[1, 'TOGA'], [0.95, 'FLX/MCT'], [0.89, 'CL'], [0, 'IDLE']];
        labs.forEach(([v, s]) => { const yy = thr.y + 10 + (1 - VIS(v)) * 100; g.fillStyle = '#556'; g.fillRect(thr.x + 8, yy, 30, 2); txt(g, s, thr.x + 42, yy, 10, '#9aa', 'left'); });
        txt(g, 'REV', thr.x + 42, thr.y + 122, 10, A().ctrl.reverse ? '#3fe07a' : '#9aa', 'left');
        const v = A().ctrl.throttle;
        const yy = thr.y + 10 + (1 - VIS(v)) * 100 + (A().ctrl.reverse ? 14 : 0);
        for (const ox of [-14, 14]) { rr(g, thr.x + 100 + ox - 10, yy - 9, 20, 18, 4); g.fillStyle = '#3a3c40'; g.fill(); g.fillStyle = '#ddd'; g.fillRect(thr.x + 100 + ox - 8, yy - 1, 16, 2); }
        txt(g, 'РУД', thr.x + thr.w / 2, thr.y + thr.h + 12, 11, '#d8d8d8');
      };
      this.widgets.push(thr);
      const FD = [1, 0.75, 0.5, 0.25, 0];
      this.lever('flaps', 640, py, 70, 110, 'ЗАКРЫЛКИ', () => 1 - A().ctrl.flapsLever / 4, (v) => (A().ctrl.flapsLever = Math.round((1 - v) * 4)), 'Рычаг закрылков: 0 / 1 / 2 / 3 / FULL.\nВзлёт — 1 или 2, посадка — 3 или FULL.\nКлавиши Z (убрать) и X (выпустить).', { detents: FD, snap: true, marks: [[1, '0'], [0.75, '1'], [0.5, '2'], [0.25, '3'], [0, 'FULL']], shape: 'flap', color: '#ddd', hi: '#fff' });
      const SD = [1, 0.8, 0.4, 0];
      this.lever('spoil', 360, py, 60, 110, 'ИНТЕРЦЕПТ.', () => (A().ctrl.spoilerArm && A().ctrl.spoilers === 0 ? 0.8 : A().ctrl.spoilers === 0 ? 1 : A().ctrl.spoilers >= 0.99 ? 0 : 0.4), (v) => { const c = A().ctrl; if (v > 0.9) { c.spoilers = 0; c.spoilerArm = false; } else if (v > 0.6) { c.spoilers = 0; c.spoilerArm = true; } else if (v > 0.2) c.spoilers = 0.5; else c.spoilers = 1; }, 'Интерцепторы (воздушный тормоз).\nARM — сами выпустятся при касании полосы.\nКлавиша / — взвести.', { detents: SD, snap: true, marks: [[1, 'RET'], [0.8, 'ARM'], [0.4, '1/2'], [0, 'FULL']], color: '#bbb', hi: '#eee', kr: 13 });
      // двигатели
      this.ac.engines.forEach((_, i) => this.sw('eng' + (i + 1), 800 + i * 60, py + 10, 'MASTER ' + (i + 1), () => A().engines[i].master, (v) => { A().engines[i].master = v; }, 'Главный выключатель двигателя ' + (i + 1) + '.\nДля запуска: сначала ENG MODE в IGN/START,\nзатем MASTER ВКЛ. Ждите ~15 с.', { w: 50, h: 66 }));
      const mode = { id: 'engmode', x: 975, y: py + 70, r: 26, tip: 'Переключатель ENG MODE: CRANK / NORM / IGN START.\nДля запуска двигателей — IGN START.' };
      mode.onClick = (p) => { sys().engMode = clamp(sys().engMode + (p.x > mode.x ? 1 : -1), 0, 2); };
      mode.onWheel = (d) => { sys().engMode = clamp(sys().engMode + d, 0, 2); };
      mode.draw = (g) => {
        g.fillStyle = '#16181b'; g.beginPath(); g.arc(mode.x, mode.y, mode.r + 6, 0, TAU); g.fill();
        ['CRANK', 'NORM', 'IGN\nSTART'].forEach((l, i) => { const a = (-60 + i * 60) * DEG - Math.PI / 2; txt(g, l.split('\n')[0], mode.x + Math.cos(a) * (mode.r + 22), mode.y + Math.sin(a) * (mode.r + 22) - 4, 10, i === sys().engMode ? '#ffd166' : '#aaa'); });
        g.save(); g.translate(mode.x, mode.y); g.rotate((-60 + sys().engMode * 60) * DEG);
        g.fillStyle = '#ccc'; rr(g, -7, -mode.r + 2, 14, mode.r * 2 - 4, 5); g.fill(); g.restore();
        txt(g, 'ENG MODE', mode.x, mode.y + mode.r + 18, 11, '#d8d8d8');
      };
      this.widgets.push(mode);
      this.btn('navtune', 1060, 470, 120, 34, 'ILS ⟳', () => this.game.tuneNext(), 'Выбрать полосу для захода по ILS.\nКаждый клик — следующая.', null, { size: 12 });
    }

    drawFrame(g, W, H) {
      const top = this.panelTop;
      g.fillStyle = '#26292e';
      g.beginPath(); g.moveTo(0, 0); g.lineTo(W * 0.07, 0); g.lineTo(W * 0.16, top); g.lineTo(0, top); g.fill();
      g.beginPath(); g.moveTo(W, 0); g.lineTo(W * 0.93, 0); g.lineTo(W * 0.84, top); g.lineTo(W, top); g.fill();
      g.fillRect(0, 0, W, H * 0.05);
      g.fillStyle = '#30343a'; g.fillRect(W * 0.494, 0, W * 0.012, top * 0.95);
      g.fillStyle = '#1b1d20';
      g.beginPath(); g.moveTo(0, top + 4); g.lineTo(W, top + 4); g.lineTo(W, H); g.lineTo(0, H); g.fill();
    }

    drawPanel(g) {
      const W = this.VW, H = this.VH;
      const gr = g.createLinearGradient(0, 0, 0, H);
      gr.addColorStop(0, '#4b5058'); gr.addColorStop(1, '#353940');
      rr(g, 0, 0, W, H, 16); g.fillStyle = gr; g.fill();
      // козырёк FCU
      rr(g, 20, 6, 1560, 100, 10); g.fillStyle = '#2b2e33'; g.fill();
      this.fcuDisplays(g, 26);
      this.pfd(g, 30, 118, 340, 340);
      this.nd(g, 390, 118, 340, 340);
      this.ewd(g, 760, 118, 360, 340);
      // пьедестал
      rr(g, 340, 462, 760, 158, 10); g.fillStyle = '#2b2e33'; g.fill();
      txt(g, this.ac.def.name.toUpperCase(), 160, 600, 12, '#8c9096');
    }

    fcuDisplays(g, fy) {
      const ac = this.ac, ap = ac.ap;
      const box = (x, w, lines) => { g.fillStyle = '#0a0b0c'; g.fillRect(x, fy + 2, w, 28); lines.forEach(([s, xx, c, sz]) => txt(g, s, x + xx, fy + 16, sz || 17, c || '#f0a030', 'center', MONO)); };
      const on = ac.powered();
      if (!on) return;
      box(280, 100, [[ap.athr ? String(ap.spd) : String(ap.spd), 50]]);
      box(470, 100, [[String(Math.round(ap.hdg)).padStart(3, '0'), 50]]);
      box(820, 120, [[String(ap.alt).padStart(5, '0'), 60]]);
      box(1000, 120, [[ap.vert === 'VS' ? (ap.vs >= 0 ? '+' : '−') + String(Math.abs(ap.vs)).padStart(4, '0') : '-----', 60]]);
      txt(g, 'SPD', 330, fy - 9, 10, '#ccc'); txt(g, 'HDG', 520, fy - 9, 10, '#ccc'); txt(g, 'ALT', 880, fy - 9, 10, '#ccc'); txt(g, 'V/S', 1060, fy - 9, 10, '#ccc');
    }

    /* ----- PFD ----- */
    pfd(g, x, y, w, h) {
      const ac = this.ac, ap = ac.ap, d = ac.def;
      rr(g, x - 6, y - 6, w + 12, h + 12, 8); g.fillStyle = '#111'; g.fill();
      g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
      g.fillStyle = '#000'; g.fillRect(x, y, w, h);
      if (!ac.powered()) { g.restore(); return; }
      const cx = x + w * 0.47, cy = y + h * 0.48;
      const ppd = 4.2;
      // авиагоризонт
      g.save(); g.beginPath(); g.rect(x + 62, y + 38, w - 140, h - 92); g.clip();
      g.translate(cx, cy); g.rotate(-ac.roll);
      const off = ac.pitch / DEG * ppd;
      g.fillStyle = '#1e8fe0'; g.fillRect(-400, -800 + off, 800, 800);
      g.fillStyle = '#8a5a2b'; g.fillRect(-400, off, 800, 800);
      g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(-400, off); g.lineTo(400, off); g.stroke();
      for (let p = -30; p <= 30; p += 2.5) { if (!p) continue; const yy = off - p * ppd; const big = p % 10 === 0, mid = p % 5 === 0; const ww = big ? 34 : mid ? 20 : 8; g.lineWidth = 1.6; g.beginPath(); g.moveTo(-ww, yy); g.lineTo(ww, yy); g.stroke(); if (big) { txt(g, Math.abs(p), -ww - 12, yy, 11, '#fff', 'center', MONO); txt(g, Math.abs(p), ww + 12, yy, 11, '#fff', 'center', MONO); } }
      g.restore();
      // шкала крена
      g.save(); g.translate(cx, cy);
      const br = 108;
      for (const b of [-45, -30, -20, -10, 0, 10, 20, 30, 45]) { const a = b * DEG - Math.PI / 2; g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(Math.cos(a) * br, Math.sin(a) * br); g.lineTo(Math.cos(a) * (br + (b % 30 === 0 ? 12 : 7)), Math.sin(a) * (br + (b % 30 === 0 ? 12 : 7))); g.stroke(); }
      g.fillStyle = '#ffd400'; g.beginPath(); g.moveTo(0, -br + 1); g.lineTo(-7, -br - 10); g.lineTo(7, -br - 10); g.fill();
      g.rotate(-ac.roll); g.strokeStyle = '#ffd400'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -br + 2); g.lineTo(-8, -br + 14); g.lineTo(8, -br + 14); g.closePath(); g.stroke();
      // скольжение
      const sl = clamp((ac.slip || 0) * 120, -20, 20); g.fillRect(-9 + sl, -br + 16, 18, 4);
      g.restore();
      // силуэт
      g.fillStyle = '#000'; g.strokeStyle = '#ffd400'; g.lineWidth = 3;
      g.fillRect(cx - 70, cy - 3, 42, 7); g.strokeRect(cx - 70, cy - 3, 42, 7); g.fillRect(cx + 28, cy - 3, 42, 7); g.strokeRect(cx + 28, cy - 3, 42, 7); g.fillRect(cx - 4, cy - 4, 8, 8); g.strokeRect(cx - 4, cy - 4, 8, 8);
      // директорные стрелки
      if (ap.fd && ap.master) {
        const tgt = this.game.fdTarget || { pitch: ac.pitch, roll: ac.roll };
        const fx = clamp((tgt.roll - ac.roll) / DEG * 3, -60, 60), fyy = clamp(-(tgt.pitch - ac.pitch) / DEG * ppd, -60, 60);
        g.strokeStyle = '#23e05a'; g.lineWidth = 3; g.beginPath(); g.moveTo(cx + fx, cy - 60); g.lineTo(cx + fx, cy + 60); g.moveTo(cx - 60, cy + fyy); g.lineTo(cx + 60, cy + fyy); g.stroke();
      }
      // ILS
      if (ac.nav.locValid) {
        const ly = y + h - 64;
        for (let i = -2; i <= 2; i++) { if (!i) continue; g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); g.arc(cx + i * 22, ly, 3.5, 0, TAU); g.stroke(); }
        const lx = clamp(-ac.nav.locDev, -2.4, 2.4) * 22;
        g.fillStyle = '#ff3df2'; g.beginPath(); g.moveTo(cx + lx - 9, ly); g.lineTo(cx + lx, ly - 6); g.lineTo(cx + lx + 9, ly); g.lineTo(cx + lx, ly + 6); g.fill();
      }
      if (ac.nav.gsValid) {
        const gx = x + w - 92;
        for (let i = -2; i <= 2; i++) { if (!i) continue; g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); g.arc(gx, cy + i * 22, 3.5, 0, TAU); g.stroke(); }
        const gy = clamp(ac.nav.gsDev, -2.4, 2.4) * 22;
        g.fillStyle = '#ff3df2'; g.beginPath(); g.moveTo(gx, cy + gy - 9); g.lineTo(gx + 6, cy + gy); g.lineTo(gx, cy + gy + 9); g.lineTo(gx - 6, cy + gy); g.fill();
      }
      // лента скорости
      const sx = x + 4, sw = 54, kt = ac.ias * KT;
      g.fillStyle = '#3a3e45'; g.fillRect(sx, y + 38, sw, h - 92);
      g.save(); g.beginPath(); g.rect(sx, y + 38, sw, h - 92); g.clip();
      const pk = 3.2;
      for (let s = Math.floor((kt - 45) / 10) * 10; s < kt + 45; s += 10) { if (s < 30) continue; const yy = cy - (s - kt) * pk; g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(sx + sw - 10, yy); g.lineTo(sx + sw, yy); g.stroke(); if (s % 20 === 0) txt(g, s, sx + sw - 14, yy, 13, '#fff', 'right', MONO); }
      // VMAX красно-чёрная
      const fl = Math.round(ac.flaps);
      const vmax = fl > 0 ? d.flaps.vfe[fl] : d.v.mo;
      const ymax = cy - (vmax - kt) * pk;
      for (let yy = ymax; yy > y; yy -= 12) { g.fillStyle = '#e02020'; g.fillRect(sx + sw - 8, yy - 6, 8, 6); }
      // VLS (оранжевая) и альфа-защита
      const vls = (d.v.s0 + 8) * (fl > 2 ? 1.0 : fl > 0 ? 1.12 : 1.28);
      const yls = cy - (vls - kt) * pk;
      g.fillStyle = '#ffb000'; g.fillRect(sx + sw - 4, yls, 4, y + h - yls);
      // тренд скорости
      const trend = (this.prevKt !== undefined ? (kt - this.prevKt) / Math.max(this.dtLast || 0.016, 0.001) : 0) * 10;
      this.prevKt = kt;
      if (Math.abs(trend) > 2) { g.strokeStyle = '#ffd400'; g.lineWidth = 2; g.beginPath(); g.moveTo(sx + sw - 2, cy); g.lineTo(sx + sw - 2, cy - trend * pk); g.stroke(); }
      // заданная
      const ys = cy - (ap.spd - kt) * pk;
      g.fillStyle = ap.athr ? '#ff3df2' : '#36d7ff'; g.beginPath(); g.moveTo(sx + sw, ys); g.lineTo(sx + sw + 9, ys - 7); g.lineTo(sx + sw + 9, ys + 7); g.fill();
      g.restore();
      g.fillStyle = '#ffd400'; g.fillRect(sx + sw - 4, cy - 2, 18, 4);
      txt(g, Math.round(kt), sx + 26, y + 26, 13, '#36d7ff', 'center', MONO);
      // лента высоты
      const axx = x + w - 74, aw = 56, ft = ac.altFt;
      g.fillStyle = '#3a3e45'; g.fillRect(axx, y + 38, aw, h - 92);
      g.save(); g.beginPath(); g.rect(axx, y + 38, aw, h - 92); g.clip();
      const pf = 0.12;
      for (let a = Math.floor((ft - 900) / 100) * 100; a < ft + 900; a += 100) { const yy = cy - (a - ft) * pf; g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(axx, yy); g.lineTo(axx + 9, yy); g.stroke(); if (a % 500 === 0) txt(g, String(a / 100).padStart(3, '0'), axx + 13, yy, 12, '#fff', 'left', MONO); }
      const ya = cy - (ap.alt - ft) * pf;
      g.strokeStyle = '#36d7ff'; g.lineWidth = 3; g.beginPath(); g.moveTo(axx, ya - 8); g.lineTo(axx + 12, ya); g.lineTo(axx, ya + 8); g.stroke();
      // земля
      const yg = cy - (ac.elev * FT - ft) * pf;
      g.fillStyle = '#a0522d'; g.fillRect(axx, yg, aw, 400);
      g.restore();
      rr(g, axx - 4, cy - 14, aw + 8, 28, 3); g.fillStyle = '#000'; g.fill(); g.strokeStyle = '#ffd400'; g.lineWidth = 2; g.stroke();
      txt(g, String(Math.round(ft)), axx + aw / 2, cy, 15, '#23e05a', 'center', MONO);
      txt(g, String(ap.alt), axx + aw / 2, y + 26, 13, '#36d7ff', 'center', MONO);
      // вариометр
      const vx = x + w - 14, vs = ac.vs * FPM;
      g.fillStyle = '#2a2d33'; g.fillRect(vx - 8, cy - 90, 20, 180);
      const vy = cy - clamp(vs / 6000, -1, 1) * 85;
      g.strokeStyle = Math.abs(vs) > 6000 ? '#ffb000' : '#23e05a'; g.lineWidth = 3; g.beginPath(); g.moveTo(vx + 12, cy); g.lineTo(vx - 6, vy); g.stroke();
      if (Math.abs(vs) > 200) txt(g, String(Math.round(Math.abs(vs) / 100)), vx, vy + (vs > 0 ? -10 : 10), 11, '#23e05a', 'center', MONO);
      // радиовысотомер
      const ra = ac.agl * FT;
      if (ra < 2500) txt(g, String(Math.round(ra / (ra > 50 ? 10 : 1)) * (ra > 50 ? 10 : 1)), cx, y + h - 82, 16, ra < 400 ? '#ffb000' : '#23e05a', 'center', MONO);
      // лента курса
      const hy = y + h - 34, hd = ac.headingMag;
      g.fillStyle = '#3a3e45'; g.fillRect(x + 62, hy, w - 140, 30);
      g.save(); g.beginPath(); g.rect(x + 62, hy, w - 140, 30); g.clip();
      for (let a = Math.floor(hd / 5) * 5 - 30; a <= hd + 30; a += 5) { const xx = cx + (a - hd) * 4.2; g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(xx, hy); g.lineTo(xx, hy + (a % 10 === 0 ? 10 : 5)); g.stroke(); if (a % 10 === 0) txt(g, String(wrap360(a) / 10), xx, hy + 20, 12, '#fff', 'center', MONO); }
      const hb = cx + angDiff(ap.hdg, hd) * 4.2; g.fillStyle = '#36d7ff'; g.beginPath(); g.moveTo(hb, hy); g.lineTo(hb - 6, hy + 8); g.lineTo(hb + 6, hy + 8); g.fill();
      g.restore();
      g.fillStyle = '#ffd400'; g.fillRect(cx - 1, hy - 4, 2, 14);
      // FMA
      g.fillStyle = '#000'; g.fillRect(x, y, w, 34);
      g.strokeStyle = '#555'; g.lineWidth = 1; for (let i = 1; i < 5; i++) { g.beginPath(); g.moveTo(x + i * w / 5, y + 2); g.lineTo(x + i * w / 5, y + 32); g.stroke(); }
      const f = this.fma();
      f.forEach((s, i) => { if (s) txt(g, s[0], x + (i + 0.5) * w / 5, y + 11, 11, s[1] || '#23e05a', 'center', MONO); if (s && s[2]) txt(g, s[2], x + (i + 0.5) * w / 5, y + 25, 10, '#36d7ff', 'center', MONO); });
      g.restore();
    }

    fma() {
      const ac = this.ac, ap = ac.ap;
      const thr = ac.athrActive ? ['SPEED'] : (ac.ctrl.throttle > 0.97 ? ['TOGA', '#fff'] : ac.ctrl.throttle > 0.93 ? ['MCT', '#fff'] : ap.athr ? ['A/THR', '#fff'] : null);
      const vm = { ALT: 'ALT', VS: 'V/S', GS: 'G/S', CLB: 'OP CLB', DES: 'OP DES', PIT: '' };
      const vert = ap.master ? [vm[ap.vert] || ap.vert, '#23e05a', ap.gsArm ? 'G/S' : (ap.vert !== 'ALT' ? 'ALT' : '')] : null;
      const lat = ap.master ? [ap.lat === 'ROL' ? 'HDG' : ap.lat, '#23e05a', ap.locArm ? 'LOC' : ''] : null;
      const cat = ac.nav.locValid ? ['CAT 3', '#fff', 'SINGLE'] : null;
      const st = [(ap.master ? 'AP1 ' : '') + (ap.fd ? '1FD2' : ''), '#fff', ap.athr ? 'A/THR' : ''];
      return [thr, vert, lat, cat, st];
    }

    /* ----- ND ----- */
    nd(g, x, y, w, h) {
      const ac = this.ac, W = this.game.world;
      rr(g, x - 6, y - 6, w + 12, h + 12, 8); g.fillStyle = '#111'; g.fill();
      g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
      g.fillStyle = '#000'; g.fillRect(x, y, w, h);
      if (!ac.powered()) { g.restore(); return; }
      const cx = x + w / 2, cy = y + h * 0.8, R = h * 0.68;
      const range = this.game.ndRange || 10; // NM
      const k = R / (range * 1852);
      const hd = ac.headingTrue;
      const tp = (px, pz) => {
        const dx = px - ac.p.x, dz = pz - ac.p.z;
        const a = -hd * DEG;
        const rx = dx * Math.cos(a) - (-dz) * Math.sin(a), ry = dx * Math.sin(a) + (-dz) * Math.cos(a);
        return [cx + rx * k, cy - ry * k];
      };
      // дуга курса
      g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, R, -Math.PI / 2 - 0.85, -Math.PI / 2 + 0.85); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.35)'; g.setLineDash([4, 6]); g.beginPath(); g.arc(cx, cy, R / 2, -Math.PI / 2 - 0.85, -Math.PI / 2 + 0.85); g.stroke(); g.setLineDash([]);
      const hm = ac.headingMag;
      for (let a = Math.floor((hm - 50) / 5) * 5; a <= hm + 50; a += 5) {
        const ang = (a - hm) * DEG - Math.PI / 2;
        if (Math.abs(a - hm) > 48) continue;
        const big = a % 10 === 0;
        g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx + Math.cos(ang) * R, cy + Math.sin(ang) * R); g.lineTo(cx + Math.cos(ang) * (R + (big ? 10 : 6)), cy + Math.sin(ang) * (R + (big ? 10 : 6))); g.stroke();
        if (a % 30 === 0) txt(g, String(wrap360(a) / 10), cx + Math.cos(ang) * (R + 20), cy + Math.sin(ang) * (R + 20), 13, '#fff', 'center', MONO);
      }
      // метка заданного курса
      const ha = angDiff(ac.ap.hdg, hm) * DEG - Math.PI / 2;
      g.fillStyle = '#36d7ff'; g.save(); g.translate(cx + Math.cos(ha) * R, cy + Math.sin(ha) * R); g.rotate(ha + Math.PI / 2); g.beginPath(); g.moveTo(0, 0); g.lineTo(-6, -10); g.lineTo(6, -10); g.fill(); g.restore();
      // полосы и ILS
      if (W) {
        for (const rw of W.runways) { const a = tp(rw.x1, rw.z1), b = tp(rw.x2, rw.z2); g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); }
        const end = ac.nav.end;
        if (end && ac.nav.locValid !== undefined) {
          const a = tp(end.x, end.z), b = tp(end.x - end.ux * 25000, end.z - end.uz * 25000);
          g.strokeStyle = '#ff3df2'; g.setLineDash([10, 8]); g.lineWidth = 2; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); g.setLineDash([]);
        }
      }
      const tgt = this.game.navTarget;
      if (tgt) { const [tx, ty] = tp(tgt.x, tgt.z); g.strokeStyle = '#23e05a'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx, cy); g.lineTo(tx, ty); g.stroke(); g.fillStyle = '#ff3df2'; g.beginPath(); g.arc(tx, ty, 5, 0, TAU); g.fill(); txt(g, tgt.label || 'WPT', tx + 8, ty - 8, 11, '#ff3df2', 'left', MONO); }
      // самолёт
      g.strokeStyle = '#ffd400'; g.lineWidth = 3; g.beginPath(); g.moveTo(cx, cy - 14); g.lineTo(cx, cy + 16); g.moveTo(cx - 14, cy - 2); g.lineTo(cx + 14, cy - 2); g.moveTo(cx - 6, cy + 12); g.lineTo(cx + 6, cy + 12); g.stroke();
      // линия пути
      const tr = angDiff(ac.trackMag, hm) * DEG;
      g.strokeStyle = '#23e05a'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.sin(tr) * R, cy - Math.cos(tr) * R); g.stroke();
      // данные
      txt(g, 'GS ' + Math.round(ac.gs * KT) + '  TAS ' + Math.round(ac.tas * KT), x + 8, y + 14, 12, '#fff', 'left', MONO);
      const wind = this.game.windInfo;
      if (wind) txt(g, String(Math.round(wind.dir)).padStart(3, '0') + '/' + Math.round(wind.kt), x + 8, y + 32, 12, '#fff', 'left', MONO);
      txt(g, range + ' NM', x + w - 8, y + 14, 12, '#36d7ff', 'right', MONO);
      if (ac.nav.ils && ac.nav.locValid) txt(g, (this.game.navLabel || 'ILS') + '  ' + ac.nav.dme.toFixed(1) + ' NM', x + w - 8, y + 32, 12, '#ff3df2', 'right', MONO);
      g.restore();
      // переключатель масштаба
    }

    /* ----- E/WD ----- */
    ewd(g, x, y, w, h) {
      const ac = this.ac, d = ac.def;
      rr(g, x - 6, y - 6, w + 12, h + 12, 8); g.fillStyle = '#111'; g.fill();
      g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
      g.fillStyle = '#000'; g.fillRect(x, y, w, h);
      if (!ac.powered()) { g.restore(); return; }
      ac.engines.forEach((e, i) => {
        const cx = x + 90 + i * 170, cy = y + 70, r = 52;
        const A = (v) => (-210 + clamp(v, 0, 110) / 110 * 240) * DEG;
        g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, r, A(0), A(100)); g.stroke();
        g.strokeStyle = '#e02020'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, r, A(100), A(110)); g.stroke();
        for (let v = 0; v <= 100; v += 10) { const a = A(v); g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); g.lineTo(cx + Math.cos(a) * (r - 7), cy + Math.sin(a) * (r - 7)); g.stroke(); if (v % 50 === 0 && v) txt(g, v / 10, cx + Math.cos(a) * (r - 17), cy + Math.sin(a) * (r - 17), 11, '#fff', 'center', MONO); }
        // заданная тяга (синяя дуга)
        const tc = ac.def.engine.idleN1 + (ac.def.engine.togaN1 - ac.def.engine.idleN1) * (ac.thrCmd || 0);
        g.fillStyle = '#36d7ff'; const ta = A(tc); g.beginPath(); g.arc(cx + Math.cos(ta) * (r + 6), cy + Math.sin(ta) * (r + 6), 4, 0, TAU); g.fill();
        const a = A(e.n1);
        g.strokeStyle = e.running ? '#23e05a' : '#ffb000'; g.lineWidth = 4; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * (r - 2), cy + Math.sin(a) * (r - 2)); g.stroke();
        rr(g, cx - 4, cy + 10, 62, 26, 3); g.fillStyle = '#000'; g.fill(); g.strokeStyle = '#888'; g.lineWidth = 1; g.stroke();
        txt(g, e.n1.toFixed(1), cx + 27, cy + 23, 16, e.running ? '#23e05a' : '#ffb000', 'center', MONO);
        txt(g, 'EGT ' + Math.round(e.egt), cx, cy + 56, 12, '#23e05a', 'center', MONO);
        txt(g, 'N2 ' + e.n2.toFixed(1), cx, cy + 74, 12, '#23e05a', 'center', MONO);
        txt(g, 'FF ' + Math.round(e.ff * 3600), cx, cy + 92, 12, '#23e05a', 'center', MONO);
        if (!e.running && e.starting) txt(g, 'ЗАПУСК…', cx, cy - 66, 11, '#ffb000', 'center', MONO);
        if (e.failed) txt(g, 'ENG ' + (i + 1) + ' FAIL', cx, cy - 66, 12, '#ff3030', 'center', MONO);
      });
      txt(g, 'N1 %', x + w / 2, y + 66, 11, '#36d7ff', 'center', MONO);
      if (ac.ctrl.reverse) txt(g, 'REV', x + w / 2, y + 90, 13, '#23e05a', 'center', MONO);
      // топливо
      txt(g, 'FOB: ' + Math.round(ac.fuel) + ' KG', x + 12, y + 192, 13, '#23e05a', 'left', MONO);
      // закрылки
      const fl = ac.flaps, lab = d.flaps.label[Math.round(fl)];
      txt(g, 'S', x + 222, y + 192, 12, '#fff', 'center', MONO); txt(g, 'F', x + 330, y + 192, 12, '#fff', 'center', MONO);
      g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(x + 250, y + 186); g.lineTo(x + 300, y + 186); g.stroke();
      g.strokeStyle = '#23e05a'; g.lineWidth = 4; g.beginPath(); g.moveTo(x + 250, y + 186); g.lineTo(x + 250 - fl * 8, y + 192 + fl * 3); g.moveTo(x + 300, y + 186); g.lineTo(x + 300 + fl * 9, y + 192 + fl * 4); g.stroke();
      txt(g, Math.abs(fl - Math.round(fl)) > 0.05 ? lab : lab, x + 275, y + 212, 15, Math.abs(fl - ac.ctrl.flapsLever) > 0.05 ? '#36d7ff' : '#23e05a', 'center', MONO);
      g.strokeStyle = '#555'; g.beginPath(); g.moveTo(x + 6, y + 228); g.lineTo(x + w - 6, y + 228); g.stroke();
      // сообщения
      const memo = this.memo();
      memo.slice(0, 6).forEach((m, i) => txt(g, m[0], x + 12, y + 246 + i * 17, 12, m[1], 'left', MONO));
      g.restore();
    }

    memo() {
      const ac = this.ac, w = ac.warn, c = ac.ctrl, s = ac.sys;
      const out = [];
      if (ac.crashed) out.push(['CRASH', '#ff3030']);
      if (w.stall) out.push(['STALL', '#ff3030']);
      ac.engines.forEach((e, i) => { if (e.failed) out.push(['ENG ' + (i + 1) + ' FAIL', '#ff3030']); });
      if (w.overspeed) out.push(['OVERSPEED', '#ff3030']);
      if (w.alphaFloor) out.push(['A. FLOOR', '#ffb000']);
      if (w.tooLowGear) out.push(['TOO LOW GEAR', '#ff3030']);
      if (w.flapOverspeed) out.push(['FLAPS OVERSPEED', '#ff3030']);
      if (c.parking) out.push(['PARK BRK', '#23e05a']);
      if (c.spoilerArm) out.push(['GND SPLRS ARMED', '#23e05a']);
      if (c.spoilers > 0) out.push(['SPEED BRK', ac.engines.some((e) => e.n1 > 50) ? '#ffb000' : '#23e05a']);
      if (s.autobrake) out.push(['AUTO BRK ' + ['', 'LO', 'MED', 'MAX'][s.autobrake], '#23e05a']);
      if (s.seatbelt) out.push(['SEAT BELTS', '#23e05a']);
      if (s.landing && ac.onGround) out.push(['LDG LT', '#23e05a']);
      if (s.engMode === 2) out.push(['IGNITION', '#23e05a']);
      return out;
    }
  }

  window.C172Panel = C172Panel;
  window.A320Panel = A320Panel;
})();
