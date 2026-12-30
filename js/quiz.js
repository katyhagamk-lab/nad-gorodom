/* Над городом — всплывающие задачки: шахматы, арифметика, орфография, окружающий мир. */
'use strict';

(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* ---------- арифметика 2 класса ---------- */
  // имя, родительный падеж, род
  const NAMES = [['Маша', 'Маши', 'f'], ['Петя', 'Пети', 'm'], ['Аня', 'Ани', 'f'], ['Ваня', 'Вани', 'm'], ['Катя', 'Кати', 'f'], ['Миша', 'Миши', 'm'], ['Соня', 'Сони', 'f'], ['Дима', 'Димы', 'm'], ['Лиза', 'Лизы', 'f'], ['Саша', 'Саши', 'm']];
  // формы: [1 (им.), 2–4, 5+] и винительный [1, 2–4, 5+]
  const THINGS = [
    { n: ['яблоко', 'яблока', 'яблок'], a: ['яблоко', 'яблока', 'яблок'] },
    { n: ['конфета', 'конфеты', 'конфет'], a: ['конфету', 'конфеты', 'конфет'] },
    { n: ['марка', 'марки', 'марок'], a: ['марку', 'марки', 'марок'] },
    { n: ['наклейка', 'наклейки', 'наклеек'], a: ['наклейку', 'наклейки', 'наклеек'] },
    { n: ['орех', 'ореха', 'орехов'], a: ['орех', 'ореха', 'орехов'] },
  ];
  const plural = (n, f) => { const a = n % 10, b = n % 100; if (a === 1 && b !== 11) return f[0]; if (a >= 2 && a <= 4 && (b < 10 || b >= 20)) return f[1]; return f[2]; };
  function mathTask() {
    const t = pick(['add', 'add', 'sub', 'sub', 'mul', 'div', 'miss', 'units', 'word', 'word', 'brackets', 'perim', 'compare']);
    let q, a, opts = null;
    switch (t) {
      case 'add': { const x = rnd(11, 69), y = rnd(5, 99 - x); q = `${x} + ${y} = ?`; a = x + y; break; }
      case 'sub': { const x = rnd(30, 100), y = rnd(6, x - 5); q = `${x} − ${y} = ?`; a = x - y; break; }
      case 'mul': { const x = rnd(2, 5), y = rnd(2, 9); q = `${x} × ${y} = ?`; a = x * y; break; }
      case 'div': { const x = rnd(2, 5), y = rnd(2, 9); q = `${x * y} : ${x} = ?`; a = y; break; }
      case 'miss': { const x = rnd(12, 60), y = rnd(8, 99 - x); if (Math.random() < 0.5) { q = `? + ${y} = ${x + y}`; a = x; } else { q = `${x + y} − ? = ${x}`; a = y; } break; }
      case 'units': {
        const u = pick([['1 дм = ? см', 10], ['1 м = ? см', 100], ['1 м = ? дм', 10], ['1 ч = ? мин', 60], ['1 мин = ? с', 60], ['1 сутки = ? ч', 24], ['1 неделя = ? дней', 7]]);
        const k = Math.random() < 0.4 ? rnd(2, 5) : 1;
        if (k > 1 && u[1] <= 60) { q = u[0].replace('1 ', k + ' '); a = u[1] * k; } else { q = u[0]; a = u[1]; }
        break;
      }
      case 'word': {
        const [nm, gen, sex] = pick(NAMES), th = pick(THINGS);
        const kind = rnd(0, 3);
        if (kind === 0) { let x = rnd(20, 60); if (x % 10 === 1) x++; const y = rnd(5, x - 3); q = `У ${gen} было ${x} ${plural(x, th.n)}. ${nm} подарил${sex === 'f' ? 'а' : ''} другу ${y} ${plural(y, th.a)}. Сколько ${th.n[2]} осталось у ${gen}?`; a = x - y; }
        else if (kind === 1) { const x = rnd(15, 45), y = rnd(10, 40); q = `В одном классе ${x} учеников, а в другом ${y}. Сколько учеников в двух классах?`; a = x + y; }
        else if (kind === 2) { const x = rnd(2, 5), y = rnd(3, 9); q = `В ${x} коробках по ${y} карандашей. Сколько всего карандашей?`; a = x * y; }
        else { const x = rnd(25, 60), y = rnd(5, 20); q = `Самолёт пролетел ${x} км, а вертолёт — на ${y} км меньше. Сколько километров пролетел вертолёт?`; a = x - y; }
        break;
      }
      case 'brackets': { const x = rnd(20, 60), y = rnd(5, 30), z = rnd(3, 20); if (Math.random() < 0.5) { q = `(${x} + ${y}) − ${z} = ?`; a = x + y - z; } else { const w = rnd(z + 1, x); q = `${x} − (${w} − ${z}) = ?`; a = x - (w - z); } break; }
      case 'perim': { if (Math.random() < 0.5) { const x = rnd(2, 9), y = rnd(2, 9); q = `Стороны прямоугольника ${x} см и ${y} см. Найди периметр (в см).`; a = 2 * (x + y); } else { const x = rnd(2, 9); q = `Сторона квадрата ${x} см. Найди периметр (в см).`; a = 4 * x; } break; }
      case 'compare': { let x = rnd(12, 98), y; do { y = rnd(12, 98); } while (y === x); q = `Какое число больше: ${x} или ${y}?`; a = Math.max(x, y); opts = shuffle([String(x), String(y)]); break; }
    }
    return { kind: 'math', subject: 'Математика', prompt: q, answer: String(a), opts, hint: 'Посчитай в уме или на листочке' };
  }

  function spellingTask() {
    const [w, a, opts, full, rule] = pick(window.SPELLING);
    return { kind: 'spell', subject: 'Русский язык', prompt: 'Вставь пропущенную букву:', word: w, answer: a, opts: shuffle(opts), full, rule };
  }
  function worldTask() {
    const [q, a, ...wrong] = pick(window.WORLD);
    return { kind: 'world', subject: 'Окружающий мир', prompt: q, answer: a, opts: shuffle([a, ...wrong]) };
  }
  function chessTask() {
    const [fen, uci] = pick(window.CHESS_PUZZLES);
    const side = fen.split(' ')[1];
    return { kind: 'chess', subject: 'Шахматы', prompt: (side === 'w' ? 'Белые' : 'Чёрные') + ' начинают и ставят мат в 1 ход', fen, answer: uci, side };
  }
  const MAKERS = { chess: chessTask, math: mathTask, spell: spellingTask, world: worldTask };

  /* ---------- шахматная доска ---------- */
  const GLYPH = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙', k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
  function parseFen(fen) {
    const rows = fen.split(' ')[0].split('/');
    const b = {};
    rows.forEach((row, ri) => { let f = 0; for (const ch of row) { if (/\d/.test(ch)) f += +ch; else { b['abcdefgh'[f] + (8 - ri)] = ch; f++; } } });
    return b;
  }
  function moveName(board, uci) {
    const p = board[uci.slice(0, 2)];
    const names = { K: 'Король', Q: 'Ферзь', R: 'Ладья', B: 'Слон', N: 'Конь', P: 'Пешка' };
    return (names[(p || 'P').toUpperCase()] || '') + ' ' + uci.slice(0, 2) + ' → ' + uci.slice(2, 4);
  }

  class Quiz {
    constructor(game) {
      this.game = game;
      this.el = document.createElement('div');
      this.el.id = 'quiz';
      this.el.className = 'overlay hidden';
      document.body.appendChild(this.el);
      this.timer = 0;
      this.open = false;
      this.lastKind = null;
      window.addEventListener('keydown', (e) => {
        if (!this.open) return;
        e.stopImmediatePropagation();
        if (this.task && this.task.kind === 'math' && !this.task.opts) {
          if (/^\d$/.test(e.key)) this.typeDigit(e.key);
          if (e.key === 'Backspace') this.typeDigit('⌫');
          if (e.key === 'Enter') this.submit(this.input);
        }
        if (e.code === 'Escape' && this.practice) this.close();
      }, true);
    }

    get settings() { return this.game.settings; }
    interval() { const m = this.settings.quizEvery ?? 7; return m > 0 ? m * 60 : 0; }

    /* вызывается из игрового цикла */
    tick(dt) {
      const iv = this.interval();
      if (!iv || this.open || !this.game.flying || this.game.paused) return;
      const ac = this.game.ac;
      this.timer += dt;
      // не мешаем на взлёте и посадке
      const busy = (ac.onGround && ac.gs > 3) || (!ac.onGround && ac.agl * FT < 500) || ac.crashed;
      if (this.timer >= iv && !busy) { this.timer = 0; this.show(false); }
    }
    untilNext() { const iv = this.interval(); return iv ? Math.max(0, iv - this.timer) : 0; }

    show(practice) {
      this.practice = practice;
      this.open = true;
      this.solvedHere = 0;
      if (!practice) { this.wasPaused = this.game.paused; this.game.paused = true; Save.gameplay(false); }
      this.next();
      this.el.classList.remove('hidden');
    }
    close() {
      this.open = false;
      this.el.classList.add('hidden');
      if (!this.practice && this.game.flying) { this.game.paused = !!this.wasPaused; Save.gameplay(!this.game.paused); this.game.last = performance.now(); }
    }

    next() {
      const prof = Save.current();
      const kinds = (prof && prof.settings.quizKinds) || ['chess', 'math', 'spell', 'world'];
      let k = pick(kinds);
      if (kinds.length > 1) while (k === this.lastKind) k = pick(kinds);
      this.lastKind = k;
      this.task = MAKERS[k]();
      this.input = '';
      this.sel = null;
      this.render();
    }

    render(feedback) {
      const t = this.task;
      const p = Save.current();
      const solved = p ? (p.quiz || {}).solved || 0 : 0;
      let body = '';
      if (t.kind === 'chess') body = this.boardHTML();
      else if (t.kind === 'spell') body = `<div class="q-word">${esc(t.word).replace('_', '<span class="gap">?</span>')}</div>`;
      if (t.opts) body += `<div class="q-opts">${t.opts.map((o) => `<button class="q-opt" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
      else if (t.kind === 'math') body += `<div class="q-input">${esc(this.input || ' ')}</div><div class="q-pad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK'].map((d) => `<button data-d="${d}" class="${d === 'OK' ? 'ok' : ''}">${d}</button>`).join('')}</div>`;
      this.el.innerHTML = `
        <div class="quiz-card ${feedback ? 'fb-' + feedback.kind : ''}">
          <div class="q-head"><span class="q-sub">${esc(t.subject)}</span><span class="q-title">${this.practice ? 'Задачки' : '✈ Пауза на задачку'}</span><span class="q-coins">🪙 ${p ? p.coins || 0 : 0}</span></div>
          <div class="q-prompt">${esc(t.prompt)}</div>
          ${body}
          <div class="q-foot">${feedback ? `<div class="q-fb">${feedback.html}</div>` : `<span class="muted">${this.practice ? 'Решено всего: ' + solved : 'Реши задачку — и полёт продолжится. Ошибёшься — будет другая.'}</span>`}
            ${this.practice ? '<button class="btn small ghost" data-close>Закрыть</button>' : ''}</div>
        </div>`;
      this.el.querySelectorAll('.q-opt').forEach((b) => b.addEventListener('click', () => this.submit(b.dataset.v)));
      this.el.querySelectorAll('.q-pad button').forEach((b) => b.addEventListener('click', () => (b.dataset.d === 'OK' ? this.submit(this.input) : this.typeDigit(b.dataset.d))));
      this.el.querySelectorAll('.sq').forEach((s) => s.addEventListener('click', () => this.clickSquare(s.dataset.sq)));
      const c = this.el.querySelector('[data-close]'); if (c) c.onclick = () => this.close();
      this.busy = !!feedback;
    }

    boardHTML() {
      const t = this.task, b = parseFen(t.fen);
      const flip = t.side === 'b';
      let h = '<div class="board">';
      for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
        const file = flip ? 7 - f : f, rank = flip ? r + 1 : 8 - r;
        const sq = 'abcdefgh'[file] + rank;
        const p = b[sq];
        const dark = (file + rank) % 2 === 0;
        const sel = this.sel === sq;
        h += `<div class="sq ${dark ? 'd' : 'l'} ${sel ? 'sel' : ''}" data-sq="${sq}">${p ? `<span class="pc ${p === p.toUpperCase() ? 'w' : 'b'}">${GLYPH[p]}</span>` : ''}${f === 0 ? `<i class="rk">${rank}</i>` : ''}${r === 7 ? `<i class="fl">${'abcdefgh'[file]}</i>` : ''}</div>`;
      }
      return h + '</div>';
    }

    clickSquare(sq) {
      if (this.busy) return;
      const t = this.task, b = parseFen(t.fen);
      const p = b[sq];
      const mine = p && ((t.side === 'w') === (p === p.toUpperCase()));
      if (mine) { this.sel = sq; this.render(); return; }
      if (!this.sel) return;
      this.submit(this.sel + sq);
    }

    typeDigit(d) {
      if (this.busy) return;
      if (d === '⌫') this.input = this.input.slice(0, -1); else if (this.input.length < 4) this.input += d;
      const box = this.el.querySelector('.q-input'); if (box) box.textContent = this.input || ' ';
    }

    submit(v) {
      if (this.busy || v === undefined || v === '') return;
      const t = this.task;
      const ok = String(v).trim().toLowerCase() === String(t.answer).toLowerCase();
      const p = Save.current();
      const audio = this.game.audio;
      if (p) { p.quiz = p.quiz || { solved: 0, wrong: 0, byKind: {} }; }
      if (ok) {
        if (p) { p.quiz.solved++; p.quiz.byKind[t.kind] = (p.quiz.byKind[t.kind] || 0) + 1; p.coins = (p.coins || 0) + 10; Save.persist(); }
        audio && audio.success();
        let extra = '';
        if (t.kind === 'spell') extra = ` <b>${esc(t.full)}</b> — ${esc(t.rule)}.`;
        this.render({ kind: 'ok', html: `✓ Верно!${extra} <span class="plus">+10 🪙</span>` });
        setTimeout(() => { if (this.practice) this.next(); else this.close(); }, t.kind === 'spell' ? 1900 : 1300);
      } else {
        if (p) { p.quiz.wrong++; Save.persist(); }
        audio && audio.fail();
        let right = esc(t.answer);
        if (t.kind === 'chess') right = esc(moveName(parseFen(t.fen), t.answer));
        if (t.kind === 'spell') right = `<b>${esc(t.full)}</b> — ${esc(t.rule)}`;
        this.render({ kind: 'bad', html: `✗ Неверно. Правильно: ${right}. Вот другая задачка…` });
        setTimeout(() => this.next(), t.kind === 'spell' || t.kind === 'chess' ? 2600 : 2000);
      }
    }
  }

  window.Quiz = Quiz;
})();
