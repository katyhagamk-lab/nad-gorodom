/* Над городом — физическая модель полёта (6 степеней свободы).
   Мир: X — восток, Y — вверх, Z — юг (север = −Z).
   Самолёт: X — правое крыло, Y — вверх, Z — хвост (нос = −Z).
   Угловая скорость w в осях самолёта: w.x — тангаж (нос вверх +), w.y — рыскание (влево +), w.z — крен (влево +). */
'use strict';

(function () {
  const V3 = THREE.Vector3;
  const _a = new V3(), _b = new V3(), _c = new V3(), _d = new V3(), _e = new V3();
  const _qi = new THREE.Quaternion();
  const _eul = new THREE.Euler();
  const UP = new V3(0, 1, 0);

  function liftCurve(a, CL0, CLa, aS, CLpost) {
    const aN = -aS * 0.85;
    const CLmax = CL0 + CLa * aS;
    const CLmin = CL0 + CLa * aN;
    if (a >= aN && a <= aS) return CL0 + CLa * a;
    const plate = 1.15 * Math.sin(2 * a) * CLpost;
    if (a > aS) {
      const t = clamp((a - aS) / (5 * DEG), 0, 1);
      const pre = CLmax * (1 - 0.32 * t);
      const u = clamp((a - aS - 5 * DEG) / (18 * DEG), 0, 1);
      return lerp(pre, plate, u);
    }
    const t = clamp((aN - a) / (5 * DEG), 0, 1);
    const pre = CLmin * (1 - 0.3 * t);
    const u = clamp((aN - a - 5 * DEG) / (18 * DEG), 0, 1);
    return lerp(pre, plate, u);
  }

  class PID {
    constructor(kp, ki, kd, lim, ilim) { this.kp = kp; this.ki = ki; this.kd = kd; this.lim = lim; this.ilim = ilim ?? lim; this.i = 0; this.prev = null; }
    reset(i = 0) { this.i = i; this.prev = null; }
    step(err, dt, dTerm) {
      this.i = clamp(this.i + err * this.ki * dt, -this.ilim, this.ilim);
      let d = 0;
      if (dTerm !== undefined) d = dTerm;
      else if (this.prev !== null) d = (err - this.prev) / dt;
      this.prev = err;
      return clamp(this.kp * err + this.i + this.kd * d, -this.lim, this.lim);
    }
  }

  class Aircraft {
    constructor(def, settings) {
      this.def = def;
      this.settings = settings || SETTINGS_DEFAULT;
      this.p = new V3();
      this.v = new V3();
      this.q = new THREE.Quaternion();
      this.w = new V3();
      this.time = 0;
      this.wind = new V3();
      this.gust = new V3();
      this.events = [];
      this.reset({});
    }

    /* opts: {x, z, y, heading(°, истинный), speed(м/с, истинная), onGround, engineOn, flaps, gearDown, pitch(°), gamma(°)}
       В воздухе самолёт ставится сбалансированным: траектория горизонтальна (или gamma), угол атаки и триммер — для этой
       скорости, двигатели уже на заданном газе. pitch в воздухе используется, только если балансировка невозможна (скорость ~0). */
    reset(o) {
      const d = this.def;
      this.magVar = o.magVar || 0;
      this.elev = o.elev || 0;
      this.p.set(o.x || 0, 0, o.z || 0);
      const hdg = (o.heading || 0) * DEG;
      const pitch = (o.pitch ?? (o.onGround ? this.groundPitch() : 1)) * DEG;
      this.q.setFromEuler(new THREE.Euler(pitch, -hdg, 0, 'YXZ'));
      this.w.set(0, 0, 0);
      const fwd = new V3(0, 0, -1).applyQuaternion(this.q);
      this.v.copy(fwd).multiplyScalar(o.speed || 0);
      if (o.onGround) {
        this.p.y = this.restHeight();
        this.v.set(0, 0, 0);
      } else {
        this.p.y = o.y || 500;
      }
      this.crashed = null;
      this.ditched = null;
      this.tailStruck = false;
      this.onGround = !!o.onGround;
      this.wasOnGround = this.onGround;
      this.gearContact = [false, false, false];
      this.touchdown = null;
      this.lastTouchdown = null;
      this.maxG = 1; this.minG = 1;
      this.gload = 1;
      this.alpha = 0; this.beta = 0;
      this.surf = { e: 0, a: 0, r: 0 };
      this.fuel = d.fuelStart;
      this.stallT = 0;
      this.dropNoise = 0;
      const on = o.engineOn !== false && !o.coldAndDark;
      this.ctrl = {
        pitch: 0, roll: 0, yaw: 0, tiller: 0,
        throttle: on ? (o.onGround ? 0 : (o.throttle ?? 0.65)) : 0,
        throttle2: null,
        mixture: 1, brakes: 0, parking: !!o.onGround && !on ? true : !!o.parking,
        flapsLever: o.flaps || 0, gearDown: o.gearDown !== false, trim: o.trim ?? (o.onGround ? 0 : 0.0),
        spoilers: 0, spoilerArm: false, reverse: false,
      };
      this.flaps = this.ctrl.flapsLever;
      if (!o.onGround && o.trim === undefined) this.ctrl.trim = this.trimFor(o.speed || d.v.cruise / KT, this.p.y);
      this.gearPos = this.ctrl.gearDown ? 1 : 0;
      this.spoilerPos = 0;
      const n = d.engine.count;
      this.engines = [];
      for (let i = 0; i < n; i++) {
        this.engines.push({
          running: on, failed: false, fire: false, starting: 0, master: on,
          rpm: on ? (d.kind === 'prop' ? d.engine.idleRpm : 0) : 0,
          n1: on ? (d.engine.idleN1 || 0) : 0, n2: on ? (d.engine.n2Idle || 0) : 0,
          thrust: 0, ff: 0, egt: on ? 420 : 15, oilP: on ? 60 : 0, oilT: on ? 75 : 15,
        });
      }
      this.sys = {
        battery: on, alternator: on, avionics: on, fuelPump: false,
        beacon: on, landing: !!o.onGround && on, taxi: !!o.onGround && on, nav: on, strobe: on && !o.onGround ? true : false,
        magnetos: on ? 3 : 0, pitotHeat: false, panelLights: false, seatbelt: true,
        engMode: 0, autobrake: 0, apu: false, cabin: true,
      };
      if (d.kind === 'jet') this.sys.engMode = 1; // NORM
      this.ap = {
        master: false, fd: true, athr: false,
        lat: 'ROL', vert: 'PIT', locArm: false, gsArm: false,
        spd: Math.round((o.speed || 0) * KT) || (d.v.cruise), hdg: Math.round(wrap360((o.heading || 0) - (o.magVar || 0))),
        alt: Math.max(1000, Math.round(((o.y || 0) * FT) / 100) * 100 || 3000), vs: 0,
        vsSel: false, spdManaged: false,
      };
      this.fbw = { gammaHold: 0, phiHold: 0, pitchPID: new PID(3.2, 2.4, 0, 1, 0.9), rollPID: new PID(2.8, 1.2, 0, 1, 0.5), law: 'NORMAL', flare: 0, wasStick: false };
      this.assist = { gammaHold: 0, trimRate: 0, wasStick: true };
      this.apPID = { pitch: new PID(2.4, 0.6, 0, 1, 0.5), roll: new PID(2.2, 0.25, 0, 1, 0.3), athr: new PID(0.08, 0.025, 0, 1, 0.6) };
      this.nav = { freq: 0, ils: null, locDev: 0, gsDev: 0, locValid: false, gsValid: false, dme: 0, course: 0 };
      this.warn = {};
      this.stats = { maxBank: 0, maxAlpha: 0, overspeedT: 0, airTime: 0 };
      this.prevV = null;      // перегрузка считается от скорости прошлого шага: после переноса — заново
      this.sinceReset = 0;    // первые кадры после старта идут мелкими шагами (см. step)
      this.nanRecoveries = 0;
      this.rho = isaDensity(this.p.y + this.elev);
      if (!o.onGround && (o.speed || 0) > 10) {
        const gamma = (o.gamma || 0) * DEG;
        if (on) this.spoolEngines();
        this.trimAirborne(o.speed, gamma, hdg, o.trim === undefined);
        this.fbw.gammaHold = gamma; this.assist.gammaHold = gamma;
        this.ap.spd = Math.round(this.ias * KT) || d.v.cruise;
      }
      this.tasNow = undefined;
      this.updateDerived(0);
      this.saveGood();
    }

    /* двигатели в воздухе сразу на заданном газе (иначе первые секунды — малый газ и провал скорости) */
    spoolEngines() {
      const sigma = isaDensity(this.p.y + this.elev) / 1.225;
      const nEv = this.events.length;
      this.tas = this.v.length();
      for (let i = 0; i < this.engines.length; i++) {
        const e = this.engines[i];
        if (!e.running) continue;
        // большой шаг: все сглаживания (обороты, температура, давление масла) сразу приходят к установившимся значениям
        if (this.def.kind === 'prop') this.pistonEngine(e, this.ctrl.throttle, 30, sigma);
        else this.jetEngine(e, this.ctrl.throttle, 30, sigma, i);
      }
      this.events.length = nEv;
    }

    /* Балансировка в воздухе: угол атаки, при котором подъёмная сила (с тягой) держит траекторию, и триммер,
       при котором момент тангажа равен нулю при нейтральном руле. Считается той же моделью сил, что и полёт. */
    trimAirborne(V, gamma, hdg, setTrim) {
      const d = this.def, m = this.mass;
      const F = _a, T = _b;
      const keepNoise = this.dropNoise;
      const sh = Math.sin(hdg), ch = Math.cos(hdg), sg = Math.sin(gamma), cg = Math.cos(gamma);
      const nx = -sg * sh, ny = cg, nz = sg * ch; // перпендикуляр к траектории, вверх
      this.w.set(0, 0, 0);
      this.surf.e = 0; this.surf.a = 0; this.surf.r = 0;
      this.v.set(sh * cg, sg, -ch * cg).multiplyScalar(V);
      const at = (alpha) => {
        this.q.setFromEuler(_eul.set(gamma + alpha, -hdg, 0, 'YXZ'));
        F.set(0, -m * G0, 0); T.set(0, 0, 0);
        this.thrust(F, T);
        this.aero(F, T, null);
        return F.x * nx + F.y * ny + F.z * nz;
      };
      const aS = (d.alphaStall + this.flapState().dAlpha) * DEG;
      let lo = -6 * DEG, hi = aS - 1.5 * DEG, alpha;
      if (at(hi) <= 0) alpha = hi;          // слишком медленно для горизонтального полёта: максимум подъёмной силы без сваливания
      else if (at(lo) >= 0) alpha = lo;
      else {
        for (let i = 0; i < 40; i++) { const mid = 0.5 * (lo + hi); if (at(mid) > 0) hi = mid; else lo = mid; }
        alpha = 0.5 * (lo + hi);
      }
      if (setTrim) {
        const tr0 = this.ctrl.trim;
        this.ctrl.trim = 0;
        at(alpha);
        const qd = 0.5 * (this.rho || 1.225) * V * V;
        const dM = qd * d.S * d.c * d.CmTrim;
        this.ctrl.trim = dM > 1e-6 ? clamp(-T.x / dM, -1, 1) : tr0;
      }
      at(alpha);
      this.dropNoise = keepNoise;
      this.v.set(sh * cg, sg, -ch * cg).multiplyScalar(V);
      this.w.set(0, 0, 0);
      this.tas = V;
      this.ias = V * Math.sqrt((this.rho || 1.225) / 1.225);
    }

    /* ---------- защита от «взрыва» состояния ---------- */
    stateOk() {
      const p = this.p, v = this.v, q = this.q, w = this.w;
      const ok = Number.isFinite(p.x + p.y + p.z + v.x + v.y + v.z + q.x + q.y + q.z + q.w + w.x + w.y + w.z + this.gload + this.surf.e + this.surf.a + this.surf.r + this.ctrl.trim);
      // угловая скорость больше 20 рад/с (~1100°/с) и скорость больше 2000 м/с — это уже не полёт, а сбой расчёта
      return ok && w.x * w.x + w.y * w.y + w.z * w.z < 400 && v.x * v.x + v.y * v.y + v.z * v.z < 4e6;
    }
    saveGood() {
      const g = this._good || (this._good = { p: new V3(), v: new V3(), q: new THREE.Quaternion(), w: new V3(), trim: 0, gload: 1 });
      g.p.copy(this.p); g.v.copy(this.v); g.q.copy(this.q); g.w.copy(this.w); g.trim = this.ctrl.trim; g.gload = this.gload;
    }
    /* вернуть последнее исправное состояние: без вращения, рули нейтрально, регуляторы с нуля */
    recover(nEvents, wasCrashed, wasDitched) {
      const g = this._good;
      if (g) { this.p.copy(g.p); this.v.copy(g.v); this.q.copy(g.q); this.ctrl.trim = Number.isFinite(g.trim) ? g.trim : 0; }
      if (!Number.isFinite(this.p.x + this.p.y + this.p.z)) this.p.set(0, 500, 0);
      if (!Number.isFinite(this.v.x + this.v.y + this.v.z) || this.v.lengthSq() > 4e6) this.v.set(0, 0, -60);
      if (!Number.isFinite(this.q.x + this.q.y + this.q.z + this.q.w)) this.q.set(0, 0, 0, 1);
      this.q.normalize();
      this.w.set(0, 0, 0);
      this.surf.e = 0; this.surf.a = 0; this.surf.r = 0;
      this.fbw.pitchPID.reset(); this.fbw.rollPID.reset();
      this.apPID.pitch.reset(); this.apPID.roll.reset(); this.apPID.athr.reset();
      this.gload = 1; this.slip = 0; this.turnRate = 0; this.prevV = null;
      this.tasNow = undefined; this.dropNoise = 0;
      // события и авария, появившиеся из-за сбоя, не считаются
      this.events.length = Math.min(this.events.length, nEvents);
      if (!wasCrashed) this.crashed = null;
      if (!wasDitched) this.ditched = null;
      this.touchdown = null; this.touchdownHandled = false;
      this.nanRecoveries++;
      this.updateDerived(0);
      if (!this.recoverWarned) { this.recoverWarned = true; console.warn('Физика: сбой расчёта, восстановлено прошлое состояние'); }
    }

    /* входы управления: только конечные числа в допустимых пределах */
    sanitizeControls() {
      const c = this.ctrl;
      const f = (v, lo, hi, def) => (Number.isFinite(v) ? (v < lo ? lo : v > hi ? hi : v) : def);
      c.pitch = f(c.pitch, -1, 1, 0); c.roll = f(c.roll, -1, 1, 0); c.yaw = f(c.yaw, -1, 1, 0); c.tiller = f(c.tiller || 0, -1, 1, 0);
      c.throttle = f(c.throttle, 0, 1, 0); if (c.throttle2 !== null) c.throttle2 = f(c.throttle2, 0, 1, c.throttle);
      c.trim = f(c.trim, -1, 1, this._good && Number.isFinite(this._good.trim) ? this._good.trim : 0); c.brakes = f(c.brakes, 0, 1, 0); c.mixture = f(c.mixture, 0, 1, 1); c.spoilers = f(c.spoilers, 0, 1, 0);
    }

    groundPitch() {
      const g = this.def.gear;
      const nose = g[0].pos, main = g[1].pos;
      const ncomp = 9.81 * this.def.mass * 0.08 / g[0].k; // нос несёт ~8%
      const mcomp = 9.81 * this.def.mass * 0.46 / g[1].k;
      return Math.atan2((mcomp - ncomp) - (nose[1] - main[1]), main[2] - nose[2]) / DEG;
    }
    restHeight() {
      const g = this.def.gear[1];
      const comp = 9.81 * this.def.mass * 0.46 / g.k;
      return -g.pos[1] - comp + 0.02;
    }

    /* триммер для горизонтального полёта на скорости V (м/с) */
    trimFor(V, h) {
      const d = this.def;
      const rho = isaDensity((h || 0) + (this.elev || 0));
      const fl = this.flapState();
      const CLreq = this.mass * G0 / (0.5 * rho * V * V * d.S);
      const a = (CLreq - d.CL0 - fl.dCL) / d.CLa;
      return clamp(-(d.Cm0 + d.Cma * a + fl.dCm) / d.CmTrim, -1, 1);
    }

    get mass() { return this.def.mass + this.fuel - this.def.fuelStart; }

    /* ---------- главный шаг ---------- */
    step(dt, env) {
      if (this.crashed || this.ditched) return;
      // шаг времени: отрицательный, нулевой или NaN (метка кадра раньше конца загрузки) — пропуск;
      // в первую секунду после старта не больше 1/30 с, потом не больше 0,1 с (длинный кадр после загрузки не «пинает» самолёт)
      if (!(dt > 0)) return;
      dt = Math.min(dt, this.sinceReset < 1 ? 1 / 30 : 0.1);
      this.sinceReset += dt;
      if (env) this.groundH = env.groundH || 0;
      this.sanitizeControls();
      if (this.stateOk()) this.saveGood();
      const nEv = this.events.length;
      // длинный кадр (рывок, 30 кадров/с) делится на куски не длиннее ~1/45 с: автоматика (FBW, автопилот) работает
      // почти с той же частотой, что и при 60 кадрах, и не раскачивает самолёт. При 45–60 кадрах/с — один кусок, как раньше.
      const nCtl = Math.max(1, Math.ceil(dt / 0.0225));
      const hc = dt / nCtl;
      const sub = Math.max(1, Math.ceil(hc / (1 / 240)));
      const h = hc / sub;
      for (let k = 0; k < nCtl; k++) {
        if (k > 0) this.updateDerived(hc);
        this.controlLaws(hc, env);
        this.systems(hc, env);
        for (let i = 0; i < sub; i++) {
          this.integrate(h, env);
          if (this.crashed || this.ditched) break;
        }
        if (this.crashed || this.ditched || !this.stateOk()) break;
      }
      if (!this.stateOk()) { this.recover(nEv, false, false); return; }
      // здания — один раз за кадр
      if (!this.crashed && !this.ditched && env && env.buildingHit) {
        const hit = env.buildingHit(this);
        if (hit) this.crash('Столкновение со зданием' + (hit.name ? ': ' + hit.name : ''));
      }
      this.updateDerived(hc);
      if (!this.stateOk()) { this.recover(nEv, false, false); return; }
      this.checkLimits(dt, env);
      this.time += dt;
    }

    integrate(h, env) {
      const d = this.def;
      const m = this.mass;
      const F = _a.set(0, 0, -m * G0 * 0).set(0, -m * G0, 0);
      const T = _b.set(0, 0, 0);
      this.aero(F, T, env);
      this.thrust(F, T);
      this.ground(F, T, h, env);
      if (this.crashed || this.ditched) return;
      // поступательное движение
      this.v.addScaledVector(F, h / m);
      this.p.addScaledVector(this.v, h);
      // вращение: dw = I^-1 (T - w × Iw)
      const I = d.I;
      const wx = this.w.x, wy = this.w.y, wz = this.w.z;
      const Lx = I[0] * wx, Ly = I[1] * wy, Lz = I[2] * wz;
      const gx = wy * Lz - wz * Ly, gy = wz * Lx - wx * Lz, gz = wx * Ly - wy * Lx;
      this.w.x += ((T.x - gx) / I[0]) * h;
      this.w.y += ((T.y - gy) / I[1]) * h;
      this.w.z += ((T.z - gz) / I[2]) * h;
      // кватернион
      const q = this.q;
      const ox = this.w.x * h * 0.5, oy = this.w.y * h * 0.5, oz = this.w.z * h * 0.5;
      const qx = q.x, qy = q.y, qz = q.z, qw = q.w;
      q.x += qw * ox + qy * oz - qz * oy;
      q.y += qw * oy + qz * ox - qx * oz;
      q.z += qw * oz + qx * oy - qy * ox;
      q.w += -qx * ox - qy * oy - qz * oz;
      q.normalize();
    }

    aero(F, T, env) {
      const d = this.def;
      _qi.copy(this.q).invert();
      const wind = _c.copy(this.wind).add(this.gust);
      const vb = _d.copy(this.v).sub(wind).applyQuaternion(_qi);
      const V = vb.length();
      this.tasNow = V;
      const alt = this.p.y + this.elev;
      const rho = isaDensity(alt);
      this.rho = rho;
      if (V < 0.3) { this.alpha = 0; this.beta = 0; return; }
      const alpha = Math.atan2(-vb.y, -vb.z);
      const beta = Math.asin(clamp(vb.x / V, -1, 1));
      this.alpha = alpha; this.beta = beta;
      const qd = 0.5 * rho * V * V;
      const fl = this.flapState();
      const aS = (d.alphaStall + fl.dAlpha) * DEG;
      let CL = liftCurve(alpha, d.CL0 + fl.dCL, d.CLa, aS, d.CLpost);
      // земной эффект
      const agl = Math.max(0.1, this.p.y - (env ? env.groundH : 0) - 1);
      const hb = 16 * agl / d.b;
      const phi = (hb * hb) / (1 + hb * hb);
      CL *= 1 + 0.12 * (1 - phi);
      // интерцепторы
      let dCD = 0;
      if (d.spoilers && this.spoilerPos > 0) {
        const grd = this.onGround ? 1 : 0;
        CL += this.spoilerPos * (grd ? d.spoilers.groundDCL : d.spoilers.groundDCL * 0.25);
        dCD += this.spoilerPos * (grd ? d.spoilers.groundDCD : d.spoilers.dCD);
      }
      const CLlin = Math.min(Math.abs(CL), 2.4);
      const sa = Math.sin(alpha);
      const stall = clamp((Math.abs(alpha) - aS) / (4 * DEG), 0, 1);
      this.stallAmt = stall;
      let CD = d.CD0 + fl.dCD + (d.gearFixed ? 0 : d.gearDrag * this.gearPos) + dCD + d.k * phi * CLlin * CLlin + 0.5 * beta * beta;
      if (Math.abs(alpha) > aS) CD += 1.25 * sa * sa;
      const mach = V / 340;
      if (mach > 0.76) CD += 18 * Math.pow(mach - 0.76, 2);
      const CY = d.CYb * beta + d.CYdr * this.surf.r;
      // направления в осях самолёта
      const dir = vb.multiplyScalar(1 / V); // направление движения относительно воздуха
      const liftDir = _e.set(0, -dir.z, dir.y).normalize();
      const S = d.S;
      const fb = _c.set(0, 0, 0);
      fb.addScaledVector(dir, -qd * S * CD);
      fb.addScaledVector(liftDir, qd * S * CL);
      fb.x += qd * S * CY;
      fb.applyQuaternion(this.q);
      F.add(fb);
      // моменты (аэродинамические оси: p крен вправо, q тангаж вверх, r рыскание вправо)
      const Vd = Math.max(V, 8);
      const p = -this.w.z, qr = this.w.x, r = -this.w.y;
      const pH = p * d.b / (2 * Vd), qH = qr * d.c / (2 * Vd), rH = r * d.b / (2 * Vd);
      const thr = this.totalThrust || 0;
      const qdT = qd + (d.propwash ? d.propwash * thr / S : 0);
      // сваливание: сброс на крыло
      this.dropNoise = smooth(this.dropNoise, (Math.random() - 0.5) * 2, 1.5, 1 / 240);
      const Cl = d.Clb * beta + d.Clp * pH * (1 - 0.75 * stall) + d.Clr * rH + d.ClDa * this.surf.a * (1 - 0.5 * stall) + d.ClDr * this.surf.r + stall * 0.035 * this.dropNoise;
      let Cm = d.Cm0 + d.Cma * clamp(alpha, -0.6, 0.6) + d.Cmq * qH + fl.dCm + d.CmTrim * this.ctrl.trim;
      if (Math.abs(alpha) > 0.6) Cm += -0.4 * Math.sign(alpha) * (Math.abs(alpha) - 0.6);
      const Cn = d.Cnb * beta + d.Cnr * rH + d.Cnp * pH + d.CnDa * this.surf.a;
      const L = qd * S * d.b * Cl;
      const M = qd * S * d.c * Cm + qdT * S * d.c * d.CmDe * this.surf.e;
      let N = qd * S * d.b * Cn + qdT * S * d.b * d.CnDr * this.surf.r;
      if (d.pFactor) N += -d.pFactor * thr * d.b / (1 + V / 25);
      T.x += M; T.y += -N; T.z += -L;
      // демпфирование на малой скорости
      if (V < 15) {
        const k = (15 - V) / 15;
        T.x -= this.w.x * d.I[0] * 1.5 * k;
        T.z -= this.w.z * d.I[2] * 1.5 * k;
      }
    }

    flapState() {
      const f = this.def.flaps;
      const x = clamp(this.flaps, 0, f.deg.length - 1);
      const i = Math.floor(x), j = Math.min(i + 1, f.deg.length - 1), t = x - i;
      return { dCL: lerp(f.dCL[i], f.dCL[j], t), dCD: lerp(f.dCD[i], f.dCD[j], t), dAlpha: lerp(f.dAlpha[i], f.dAlpha[j], t), dCm: lerp(f.dCm[i], f.dCm[j], t) };
    }

    thrust(F, T) {
      const d = this.def;
      let total = 0;
      const fwd = _c.set(0, 0, -1).applyQuaternion(this.q);
      for (let i = 0; i < this.engines.length; i++) {
        const e = this.engines[i];
        total += e.thrust;
        F.addScaledVector(fwd, e.thrust);
        if (d.kind === 'jet') {
          const x = this.engines.length === 1 ? 0 : (i === 0 ? -5.75 : 5.75); // один двигатель — на оси, без разворачивающего момента
          // момент от тяги смещённого двигателя: r × F, F = (0,0,-t)
          T.y += x * e.thrust;        // r × F: при отказе одного двигателя нос уводит в его сторону
          T.x += 0.6 * e.thrust;      // двигатели под крылом немного поднимают нос
        }
      }
      this.totalThrust = total;
    }

    ground(F, T, h, env) {
      const d = this.def;
      const gH = env ? env.groundH : 0;
      const water = env && env.water;
      let any = false;
      const fwdB = _c.set(0, 0, -1).applyQuaternion(this.q);
      fwdB.y = 0;
      if (fwdB.lengthSq() < 1e-6) fwdB.set(0, 0, -1);
      fwdB.normalize();
      const wW = _e.copy(this.w).applyQuaternion(this.q);
      const brakeIn = Math.max(this.ctrl.brakes, this.ctrl.parking ? 1 : 0, this.autoBrakeCmd || 0);
      for (let i = 0; i < d.gear.length; i++) {
        const g = d.gear[i];
        if (!d.gearFixed && this.gearPos < 0.98) { this.gearContact[i] = false; continue; }
        const r = _d.set(g.pos[0], g.pos[1], g.pos[2]).applyQuaternion(this.q);
        const py = this.p.y + r.y;
        const pen = gH - py;
        if (pen <= 0) { this.gearContact[i] = false; continue; }
        if (water) { this.splash(); return; }
        if (!this.gearContact[i] && i > 0 && !this.wasOnGround) {
          const vsTd = -(this.v.y + (wW.z * r.x - wW.x * r.z));
          if (!this.touchdown) this.touchdown = { vs: -this.v.y, t: this.time, x: this.p.x, z: this.p.z, ias: this.ias, pitch: this.pitch, roll: this.roll, beta: this.beta, vsWheel: vsTd };
        }
        this.gearContact[i] = true;
        any = true;
        // скорость точки контакта
        const vp = _a2.copy(wW).cross(r).add(this.v);
        let Fn = g.k * pen - g.c * vp.y;
        if (Fn < 0) Fn = 0;
        if (Fn > d.mass * G0 * 6) Fn = d.mass * G0 * 6;
        // направление колеса
        let fx = fwdB.x, fz = fwdB.z;
        if (g.steer) {
          const st = this.steerAngle || 0;
          const cs = Math.cos(st), sn = Math.sin(st);
          const nx = fx * cs - fz * sn, nz = fx * sn + fz * cs;
          fx = nx; fz = nz;
        }
        const rx = -fz, rz = fx;
        const vl = vp.x * fx + vp.z * fz;
        const vs = vp.x * rx + vp.z * rz;
        const mu = 0.018 + (g.brake ? brakeIn * d.brakeMu : 0);
        const Fl = -clamp(vl / 0.25, -1, 1) * mu * Fn;
        const Fs = -clamp(vs / 0.12, -1, 1) * 0.8 * Fn;
        const fxW = fx * Fl + rx * Fs, fzW = fz * Fl + rz * Fs;
        F.x += fxW; F.y += Fn; F.z += fzW;
        // момент r × F (мировой) → оси самолёта
        const tx = r.y * fzW - r.z * Fn, ty = r.z * fxW - r.x * fzW, tz = r.x * Fn - r.y * fxW;
        _b2.set(tx, ty, tz).applyQuaternion(_qi.copy(this.q).invert());
        T.add(_b2);
      }
      // жёсткие точки: крыло, хвост, винт, фюзеляж
      for (const hp of d.hard) {
        const r = _d.set(hp.pos[0], hp.pos[1], hp.pos[2]).applyQuaternion(this.q);
        const py = this.p.y + r.y;
        if (py < gH) {
          if (water) { this.splash(); return; }
          if (hp.soft) {
            // удар хвостом: не катастрофа, но повреждение — пружина и трение
            const pen = gH - py;
            const vp = _a2.copy(wW).cross(r).add(this.v);
            const k = d.gear[1].k, cc = d.gear[1].c;
            const Fn = Math.max(0, k * pen - cc * vp.y);
            const fx = -clamp(vp.x / 0.3, -1, 1) * 0.5 * Fn, fz = -clamp(vp.z / 0.3, -1, 1) * 0.5 * Fn;
            F.x += fx; F.y += Fn; F.z += fz;
            const tx = r.y * fz - r.z * Fn, ty = r.z * fx - r.x * fz, tz = r.x * Fn - r.y * fx;
            _b2.set(tx, ty, tz).applyQuaternion(_qi.copy(this.q).invert());
            T.add(_b2);
            if (!this.tailStruck) { this.tailStruck = true; this.events.push({ type: 'tailStrike' }); }
            continue;
          }
          const gearUp = !d.gearFixed && this.gearPos < 0.5;
          if (hp.name === 'фюзеляж' && gearUp) this.crash('Посадка на фюзеляж: шасси не выпущено');
          else this.crash('Удар о землю: ' + hp.name);
          return;
        }
      }
      this.onGround = any;
    }

    splash() {
      const vs = -this.v.y;
      const spd = this.v.length();
      this.ditched = { vs, speed: spd, pitch: this.pitch / DEG, roll: this.roll / DEG, ok: vs < 3.2 && Math.abs(this.roll / DEG) < 10 && this.pitch / DEG > 2 && this.pitch / DEG < 16 && spd * KT < 160 };
      this.events.push({ type: 'ditch', data: this.ditched });
    }

    crash(reason) {
      if (this.crashed) return;
      this.crashed = { reason, ias: this.ias * KT, vs: this.v.y * FPM, t: this.time };
      this.events.push({ type: 'crash', reason });
    }

    /* ---------- управление: прямое, помощники, FBW, автопилот ---------- */
    controlLaws(dt, env) {
      const d = this.def;
      const c = this.ctrl;
      let ce = c.pitch, ca = c.roll, cr = c.yaw;
      const stickActive = Math.abs(c.pitch) > 0.06 || Math.abs(c.roll) > 0.06;
      // отключение автопилота штурвалом
      if (this.ap.master && (Math.abs(c.pitch) > 0.55 || Math.abs(c.roll) > 0.55)) {
        this.ap.master = false;
        this.events.push({ type: 'apDisc' });
      }
      const airborne = !this.onGround && this.agl > 3;
      let apTargets = null;
      if (this.ap.master && airborne && this.powered()) apTargets = this.autopilot(dt);

      if (d.fbw && airborne) {
        const out = this.fbwLaw(dt, ce, ca, apTargets);
        ce = out.e; ca = out.a;
        const turnW = G0 * Math.tan(clamp(this.roll, -1.2, 1.2)) / Math.max(this.tas, 40);
        cr = clamp(cr + this.beta * 6.5 + (this.w.y + turnW * Math.cos(this.roll)) * 1.5, -1, 1);
      } else if (apTargets && !d.fbw) {
        // KAP 140: управляет рулями через ПИД по углам
        const gam = this.gamma;
        ce = this.apPID.pitch.step((apTargets.gamma - gam) * 4 - this.w.x * 1.2, dt);
        ca = this.apPID.roll.step((apTargets.phi - this.roll) * 2.2 - (-this.w.z) * 0.9, dt);
        // плавно переносим усилие в триммер
        c.trim = clamp(c.trim + ce * 0.25 * dt, -1, 1);
      } else if (d.fbw && !airborne) {
        ce *= 0.8;
        // на земле — прямой закон
        this.fbw.pitchPID.reset(); this.fbw.rollPID.reset();
        this.fbw.gammaHold = 0; this.fbw.phiHold = 0;
      } else if (airborne && this.settings.autoTrim) {
        // автотриммер Cessna: держит траекторию, когда штурвал отпущен
        const asst = this.assist;
        if (Math.abs(c.pitch) > 0.05) { asst.gammaHold = this.gamma; asst.wasStick = true; }
        else {
          if (asst.wasStick) { asst.gammaHold = this.gamma; asst.wasStick = false; }
          // отпущенный штурвал плавно выводит в горизонтальный полёт
          asst.gammaHold *= Math.exp(-dt / 5);
          const turnQ = G0 * Math.tan(this.roll) * Math.sin(this.roll) / Math.max(this.tas, 20);
          const err = (asst.gammaHold - this.gamma) * 1.2 - (this.w.x - turnQ) * 2.0;
          c.trim = clamp(c.trim + err * 0.9 * dt, -1, 1);
        }
      }
      if (!d.fbw && airborne && this.settings.autoRudder) {
        // компенсация скольжения и разворачивающего момента винта (в долях хода педалей)
        const qd = 0.5 * (this.rho || 1.2) * this.tas * this.tas;
        const qdT = qd + d.propwash * (this.totalThrust || 0) / d.S;
        const rudPerUnit = Math.max(50, qdT * d.S * d.b * d.CnDr);
        const pfN = d.pFactor * (this.totalThrust || 0) * d.b / (1 + this.tas / 25);
        cr = clamp(cr + this.beta * 4 + pfN / rudPerUnit, -1, 1);
      }
      // скорость перекладки рулей
      this.surf.e = smooth(this.surf.e, clamp(ce, -1, 1), 14, dt);
      this.surf.a = smooth(this.surf.a, clamp(ca, -1, 1), 14, dt);
      this.surf.r = smooth(this.surf.r, clamp(cr, -1, 1), 10, dt);
      // руление: педали + румпель
      const gs = this.gs || 0;
      const steerIn = clamp(c.yaw + (c.tiller || 0), -1, 1);
      const steerMax = d.kind === 'jet' ? lerp(d.maxSteer, 6 * DEG, clamp(gs / 30, 0, 1)) : lerp(d.maxSteer, 8 * DEG, clamp(gs / 25, 0, 1));
      this.steerAngle = steerIn * steerMax;
    }

    fbwLaw(dt, stickP, stickR, ap) {
      const d = this.def, f = this.fbw;
      const V = Math.max(this.tas, 40);
      const phi = this.roll, theta = this.pitch, gamma = this.gamma;
      const pitchStick = Math.abs(stickP) > 0.04;
      const rollStick = Math.abs(stickR) > 0.04;
      // ----- тангаж: закон C* (перегрузка), нейтраль — держать траекторию
      const turnQ = G0 * Math.tan(clamp(phi, -1.2, 1.2)) * Math.sin(phi) / V;
      let qCmd;
      if (ap) {
        f.gammaHold = smooth(f.gammaHold, ap.gamma, 1.2, dt);
        qCmd = clamp((f.gammaHold - gamma) * 1.4, -3 * DEG, 3 * DEG) + turnQ;
      } else if (pitchStick) {
        const gUp = (d.fbwG || 2.5) - 1;
        const dn = stickP > 0 ? stickP * gUp : stickP * Math.min(gUp, 2);
        qCmd = dn * G0 / V + turnQ;
        f.gammaHold = gamma;
      } else {
        qCmd = clamp((f.gammaHold - gamma) * 1.2, -2 * DEG, 2 * DEG) + turnQ;
      }
      // посадочный режим: ниже 50 футов нос слегка опускается — нужно выравнивание
      if (this.agl * FT < 50 && this.gearPos > 0.9 && !ap) {
        f.flare = Math.min(1, f.flare + dt / 6);
        qCmd -= f.flare * 1.2 * DEG;
      } else f.flare = 0;
      // защиты
      const aS = (d.alphaStall + this.flapState().dAlpha) * DEG;
      const aProt = aS - 3.5 * DEG, aMax = aS - 1.2 * DEG;
      if (this.alpha > aProt) {
        const lim = stickP > 0 ? lerp(aProt, aMax, stickP) : aProt;
        qCmd = Math.min(qCmd, (lim - this.alpha) * 2.5);
        if (this.alpha > aProt + 0.5 * DEG) this.warn.alphaProt = true;
      }
      const [pLimUp, pLimDn] = d.fbwPitch || [30, -15];
      if (theta > pLimUp * DEG) qCmd = Math.min(qCmd, (pLimUp * DEG - theta) * 2);
      if (theta < pLimDn * DEG) qCmd = Math.max(qCmd, (pLimDn * DEG - theta) * 2);
      if (this.ias * KT > d.v.mo + 6) qCmd = Math.max(qCmd, (this.ias * KT - d.v.mo - 6) * 0.004);
      const qErr = qCmd - this.w.x;
      const e = f.pitchPID.step(qErr * 6, dt);
      // перенос в стабилизатор (автотриммер)
      const c = this.ctrl;
      if (Math.abs(phi) < 33 * DEG) c.trim = clamp(c.trim + f.pitchPID.i * 0.25 * dt, -1, 1), f.pitchPID.i *= (1 - 0.25 * dt);
      // ----- крен: ручка задаёт угловую скорость, нейтраль — держать крен
      let pCmd;
      const p = -this.w.z;
      if (ap) {
        f.phiHold = ap.phi;
        pCmd = clamp((f.phiHold - phi) * 1.0, -5 * DEG, 5 * DEG);
      } else if (rollStick) {
        pCmd = stickR * (d.fbwRoll || 15) * DEG;
        f.phiHold = phi;
        if (d.fbwBank !== false && Math.abs(phi) > 33 * DEG && Math.sign(stickR) === Math.sign(phi)) pCmd *= clamp((67 * DEG - Math.abs(phi)) / (34 * DEG), 0, 1);
      } else {
        if (d.fbwBank !== false && Math.abs(f.phiHold) > 33 * DEG) f.phiHold = Math.sign(f.phiHold) * 33 * DEG;
        if (d.fbwBank === false && Math.abs(f.phiHold) > 80 * DEG) f.phiHold = phi;
        pCmd = clamp((f.phiHold - phi) * 1.2, -5 * DEG, 5 * DEG);
      }
      const a = f.rollPID.step((pCmd - p) * 5, dt);
      return { e, a };
    }

    autopilot(dt) {
      const ap = this.ap, d = this.def;
      const V = Math.max(this.tas, 30);
      const hdgMag = this.headingMag;
      // ---- боковой канал
      let phiT = this.roll;
      const maxBank = (d.fbw ? 25 : 20) * DEG;
      if (ap.lat === 'HDG' || ap.lat === 'ROL') {
        if (ap.lat === 'ROL') ap.hdg = Math.round(hdgMag);
        const err = angDiff(ap.hdg, hdgMag);
        phiT = clamp(err * 1.6 * DEG, -maxBank, maxBank);
      }
      if (ap.locArm && this.nav.locValid && Math.abs(this.nav.locDev) < 1.6) { ap.lat = 'LOC'; ap.locArm = false; this.events.push({ type: 'ap', msg: 'LOC захвачен' }); }
      if (ap.lat === 'LOC' && this.nav.ils) {
        const ils = this.nav.ils;
        // боковое отклонение в метрах → поправка курса
        const cross = this.nav.crossM;
        this.locI = clamp((this.locI || 0) + cross * dt * 0.0006, -6, 6);
        const corr = clamp(-cross * 0.03 - this.locI, -30, 30);
        const trackT = ils.courseMag + corr;
        const err = angDiff(trackT, this.trackMag);
        phiT = clamp(err * 1.8 * DEG, -maxBank, maxBank);
      }
      // ---- вертикальный канал
      const altFt = this.altFt;
      let vsT = 0;
      if (ap.gsArm && this.nav.gsValid && Math.abs(this.nav.gsDev) < 0.6 && ap.lat === 'LOC') { ap.vert = 'GS'; ap.gsArm = false; this.events.push({ type: 'ap', msg: 'Глиссада захвачена' }); }
      if (ap.vert === 'PIT') { vsT = this.vs; ap.vert = 'VS'; ap.vs = Math.round(this.vs * FPM / 100) * 100; }
      if (ap.vert === 'ALT') {
        vsT = clamp((ap.alt - altFt) / FT * 0.12, -8, 8);
      } else if (ap.vert === 'VS') {
        vsT = ap.vs / FPM;
        // захват заданной высоты
        const toGo = ap.alt - altFt;
        if (Math.abs(toGo) < Math.max(150, Math.abs(ap.vs) * 0.12) && Math.sign(toGo) === Math.sign(ap.vs || toGo)) { ap.vert = 'ALT'; this.events.push({ type: 'ap', msg: 'Высота захвачена' }); }
      } else if (ap.vert === 'GS' && this.nav.ils) {
        const gsVs = -this.gs * Math.tan(3 * DEG);
        vsT = gsVs + clamp(-this.nav.gsErrM * 0.15, -3, 3);
        // автоматическое выравнивание (FLARE) у земли
        const aglM = this.agl;
        if (aglM < 15) { vsT = Math.max(vsT, -(0.55 + aglM * 0.13)); if (!this.flareSaid) { this.flareSaid = true; this.events.push({ type: 'ap', msg: 'FLARE — выравнивание' }); } }
        else this.flareSaid = false;
        if (aglM < 7 && this.ap.athr) this.ctrl.throttle = 0;
      } else if (ap.vert === 'CLB' || ap.vert === 'DES') {
        const toGo = ap.alt - altFt;
        vsT = clamp(toGo / FT * 0.05, -9, 9);
        vsT = ap.vert === 'CLB' ? clamp(vsT, 2, (d.climbRate / FPM)) : clamp(vsT, -(1800 / FPM), -2);
        if (Math.abs(toGo) < 200) { ap.vert = 'ALT'; this.events.push({ type: 'ap', msg: 'Высота захвачена' }); }
      }
      const gammaT = Math.asin(clamp(vsT / V, -0.25, 0.25));
      return { phi: phiT, gamma: gammaT };
    }

    powered() { return this.sys.battery || this.engines.some((e) => e.running); }

    /* ---------- двигатели, топливо, механизация ---------- */
    systems(dt, env) {
      const d = this.def, c = this.ctrl, s = this.sys;
      const sigma = (this.rho || 1.225) / 1.225;
      // закрылки и шасси
      const fTarget = c.flapsLever;
      const powerOk = this.powered();
      if (powerOk) this.flaps = this.flaps + clamp(fTarget - this.flaps, -d.flaps.rate * dt * 2, d.flaps.rate * dt * 2);
      if (!d.gearFixed) {
        const gt = c.gearDown ? 1 : 0;
        if (this.onGround && gt === 0) c.gearDown = true; // защита: на земле шасси не убирается
        this.gearPos = this.gearPos + clamp((c.gearDown ? 1 : 0) - this.gearPos, -dt / d.gearTime, dt / d.gearTime);
      }
      // интерцепторы: ручка + автоматический выпуск при касании (если взведены)
      if (d.spoilers) {
        let sp = c.spoilers;
        if (c.spoilerArm && this.onGround && this.gearContact[1] && this.gearContact[2] && this.engines.every((e) => e.n1 < 50 || !e.running)) sp = 1;
        if (c.spoilerArm && this.onGround && c.reverse) sp = 1;
        this.spoilerPos = smooth(this.spoilerPos, sp, 4, dt);
      }
      // автоторможение
      this.autoBrakeCmd = 0;
      if (s.autobrake && this.onGround && this.spoilerPos > 0.5 && this.gs > 5) this.autoBrakeCmd = [0, 0.35, 0.6, 1][s.autobrake];
      // автомат тяги A320
      let thrCmd = c.throttle;
      this.athrActive = false;
      if (d.kind === 'jet' && this.ap.athr && !this.onGround && c.throttle > 0.05 && c.throttle <= 0.9) {
        const tgt = this.ap.spd / KT;
        const out = this.apPID.athr.step((tgt - this.ias), dt);
        thrCmd = clamp(0.45 + out, 0, c.throttle);
        this.athrActive = true;
      }
      // защита по углу атаки A320 (alpha floor)
      if (d.fbw && !this.onGround && this.alpha > (d.alphaStall + this.flapState().dAlpha - 1.5) * DEG && this.agl * FT > 100) {
        thrCmd = 1; this.warn.alphaFloor = true;
      }
      this.thrCmd = thrCmd;
      let fuelUse = 0;
      this.engines.forEach((e, i) => {
        const tc = i === 1 && c.throttle2 !== null ? c.throttle2 : thrCmd;
        if (d.kind === 'prop') this.pistonEngine(e, tc, dt, sigma);
        else this.jetEngine(e, tc, dt, sigma, i);
        fuelUse += e.ff * dt;
      });
      this.fuel = Math.max(0, this.fuel - fuelUse);
      if (this.fuel <= 0) this.engines.forEach((e) => { if (e.running) { e.running = false; this.events.push({ type: 'engineOut', msg: 'Кончилось топливо' }); } });
      // ILS
      if (env && env.ilsUpdate) env.ilsUpdate(this);
    }

    pistonEngine(e, thr, dt, sigma) {
      const d = this.def.engine, c = this.ctrl, s = this.sys;
      const fuelOk = this.fuel > 0 && c.mixture > 0.08;
      if (s.magnetos === 4) {
        // стартер
        if (s.battery && !e.running) {
          e.starting += dt;
          e.rpm = smooth(e.rpm, 280, 3, dt);
          if (e.starting > 1.2 && fuelOk && thr < 0.5) { e.running = true; e.starting = 0; s.magnetos = 3; this.events.push({ type: 'engineStart' }); }
        }
      } else e.starting = 0;
      if (e.running && s.magnetos === 4) s.magnetos = 3; // ключ на пружине возвращается в «ОБА»
      if (e.running && (s.magnetos === 0 || !fuelOk || e.failed)) { e.running = false; this.events.push({ type: 'engineOut', msg: e.failed ? 'Отказ двигателя' : (s.magnetos === 0 ? 'Магнето выключено' : 'Двигатель заглох') }); }
      const V = this.tas || 0;
      let P = 0;
      if (e.running) {
        const mixEff = 1 - Math.pow((c.mixture - 0.85 * (0.5 + 0.5 * sigma)) * 1.6, 2) * 0.5;
        const magEff = s.magnetos === 3 ? 1 : (s.magnetos === 1 || s.magnetos === 2 ? 0.96 : 0);
        P = d.Pmax * clamp(0.08 + 0.92 * thr, 0, 1) * clamp((sigma - 0.12) / 0.88, 0, 1) * clamp(mixEff, 0, 1) * magEff;
        // фиксированный шаг винта: обороты растут со скоростью
        const rpmT = d.idleRpm + (d.maxRpm - 150 - d.idleRpm) * Math.sqrt(P / d.Pmax) + V * 3.2;
        e.rpm = smooth(e.rpm, rpmT, 2.5, dt);
        e.ff = d.fuelFlowMax * (0.15 + 0.85 * P / d.Pmax) * c.mixture;
        e.egt = smooth(e.egt, 700 + 800 * (P / d.Pmax) * (1.1 - Math.abs(c.mixture - 0.8)), 0.3, dt);
        e.oilP = smooth(e.oilP, 25 + 55 * e.rpm / d.maxRpm, 1, dt);
        e.oilT = smooth(e.oilT, 80 + 110 * P / d.Pmax, 0.02, dt);
      } else {
        e.rpm = s.magnetos === 4 && s.battery ? e.rpm : smooth(e.rpm, V > 25 ? V * 9 : 0, 1.5, dt);
        e.ff = 0; e.egt = smooth(e.egt, 15, 0.05, dt); e.oilP = smooth(e.oilP, 0, 1, dt);
      }
      // тяга винта
      const eta = 0.8 * clamp(V / 12, 0.55, 1);
      let T = P > 0 ? Math.min(d.Tstatic * (P / d.Pmax), P * eta / Math.max(V, 5)) : 0;
      if (!e.running && V > 10) T = -0.02 * this.rho * V * V; // сопротивление неработающего винта
      e.thrust = T;
      e.power = P;
    }

    jetEngine(e, thr, dt, sigma, idx) {
      const d = this.def.engine, s = this.sys, c = this.ctrl;
      // запуск: ENG MODE IGN/START + MASTER
      if (!e.running && e.master && s.engMode === 2 && !e.failed && this.fuel > 0) {
        e.starting += dt;
        e.n2 = Math.min(d.n2Idle, e.n2 + dt * 4.5);
        e.n1 = Math.min(d.idleN1, e.n1 + dt * 1.6);
        e.egt = smooth(e.egt, e.starting > 4 ? 600 : 200, 0.6, dt);
        if (e.n2 >= d.n2Idle - 0.5) { e.running = true; e.starting = 0; this.events.push({ type: 'engineStart', idx }); }
      }
      if (e.running && (!e.master || e.failed || this.fuel <= 0)) { e.running = false; this.events.push({ type: 'engineOut', idx, msg: e.failed ? 'Отказ двигателя ' + (idx + 1) : 'Двигатель ' + (idx + 1) + ' выключен' }); }
      if (e.running) {
        const n1T = d.idleN1 + (d.togaN1 - d.idleN1) * clamp(thr, 0, 1);
        const tau = e.n1 < 50 ? 4.5 : 2.2;
        e.n1 = smooth(e.n1, n1T, 1 / tau, dt);
        e.n2 = smooth(e.n2, d.n2Idle + (100 - d.n2Idle) * (e.n1 - d.idleN1) / (d.togaN1 - d.idleN1) * 0.95, 1 / tau, dt);
        const f = clamp((e.n1 - 18) / (d.togaN1 - 18), 0, 1.05);
        const mach = (this.tas || 0) / 340;
        let T = d.Tmax * Math.pow(f, 1.75) * Math.pow(sigma, 0.75) * (1 - 0.5 * mach);
        if (c.reverse && this.onGround) T = -T * d.reverse * 2.2;
        e.thrust = T;
        e.ff = d.fuelFlowIdle + (d.fuelFlowMax - d.fuelFlowIdle) * Math.pow(f, 1.4) * Math.pow(sigma, 0.8);
        e.egt = smooth(e.egt, 420 + 500 * f, 0.5, dt);
        e.oilP = smooth(e.oilP, 40 + 50 * f, 1, dt);
      } else {
        const V = this.tas || 0;
        if (!e.starting) {
          e.n1 = smooth(e.n1, V > 60 ? 8 + V * 0.05 : 0, 0.15, dt);
          e.n2 = smooth(e.n2, V > 60 ? 12 + V * 0.06 : 0, 0.12, dt);
          e.egt = smooth(e.egt, 15, 0.05, dt);
        }
        e.thrust = 0; e.ff = 0; e.oilP = smooth(e.oilP, 0, 0.5, dt);
      }
    }

    /* ---------- производные величины для приборов ---------- */
    updateDerived(dt) {
      const q = this.q;
      const f = _a.set(0, 0, -1).applyQuaternion(q);
      const u = _b.set(0, 1, 0).applyQuaternion(q);
      const r = _c.set(1, 0, 0).applyQuaternion(q);
      this.pitch = Math.asin(clamp(f.y, -1, 1));
      this.headingTrue = wrap360(Math.atan2(f.x, -f.z) / DEG);
      this.roll = Math.atan2(-r.y, u.y);
      this.headingMag = wrap360(this.headingTrue - this.magVar);
      const gsV = Math.hypot(this.v.x, this.v.z);
      this.gs = gsV;
      this.trackTrue = gsV > 1 ? wrap360(Math.atan2(this.v.x, -this.v.z) / DEG) : this.headingTrue;
      this.trackMag = wrap360(this.trackTrue - this.magVar);
      this.vs = this.v.y;
      const rho = this.rho || isaDensity(this.p.y + this.elev);
      const tas = this.tasNow ?? this.v.length();
      this.tas = tas;
      this.ias = tas * Math.sqrt(rho / 1.225);
      this.mach = tas / 340;
      this.altFt = (this.p.y + this.elev) * FT;
      this.agl = this.p.y - (this.groundH || 0) - this.restHeight() + 0.02;
      this.gamma = tas > 5 ? Math.asin(clamp(this.v.y / Math.max(tas, 1), -1, 1)) : 0;
      // перегрузка (по ускорению в осях самолёта)
      if (dt > 0) {
        if (!this.prevV) this.prevV = this.v.clone();
        const acc = _d.copy(this.v).sub(this.prevV).multiplyScalar(1 / dt);
        acc.y += G0;
        const nz = acc.dot(u) / G0;
        const ny = acc.dot(r) / G0;
        this.gload = smooth(this.gload, nz, 8, dt);
        this.slip = smooth(this.slip || 0, ny, 5, dt);
        this.prevV.copy(this.v);
        if (!this.onGround) { this.maxG = Math.max(this.maxG, this.gload); this.minG = Math.min(this.minG, this.gload); }
        this.turnRate = smooth(this.turnRate || 0, -(_e.copy(this.w).applyQuaternion(q).y), 4, dt);
      }
    }

    checkLimits(dt, env) {
      const d = this.def;
      const w = this.warn;
      const iasKt = this.ias * KT;
      const aS = (d.alphaStall + this.flapState().dAlpha) * DEG;
      w.stall = !this.onGround && this.tas > 10 && this.alpha > aS - (d.fbw ? 0.5 : 2.5) * DEG && !(d.fbw && this.fbw.law === 'NORMAL');
      w.stalled = !this.onGround && this.alpha > aS;
      if (w.stalled) this.stallT += dt; else this.stallT = 0;
      w.overspeed = iasKt > (d.v.ne || d.v.mo) + (d.fbw ? 4 : 0);
      const fl = Math.round(this.flaps);
      w.flapOverspeed = this.flaps > 0.3 && iasKt > d.flaps.vfe[Math.max(1, fl)] + 5;
      w.bankAngle = !this.onGround && Math.abs(this.roll) > 35 * DEG && this.agl * FT > 30;
      const aglFt = this.agl * FT;
      const vsFpm = this.vs * FPM;
      w.sinkRate = !this.onGround && aglFt < 2500 && aglFt > 30 && vsFpm < -Math.max(1500, aglFt * 1.1 + 600);
      w.pullUp = !this.onGround && aglFt < 2000 && aglFt > 30 && vsFpm < -Math.max(2200, aglFt * 1.6 + 900);
      w.tooLowGear = !d.gearFixed && !this.onGround && aglFt < 500 && this.gearPos < 0.5 && iasKt < 190 && vsFpm < 0;
      w.alphaProt = false; w.alphaFloor = w.alphaFloor && this.alpha > aS - 3 * DEG;
      w.lowFuel = this.fuel < d.fuelMax * 0.08;
      w.parkBrake = this.ctrl.parking && this.engines.some((e) => e.running) && this.thrCmd > 0.5;
      w.engineFail = this.engines.some((e) => e.failed || (!e.running && !this.onGround));
      w.master = w.stall || w.overspeed || w.pullUp || w.engineFail;
      // перегрузка
      const [gp, gn] = d.gLimit;
      if (this.gload > gp * 1.5 || this.gload < gn * 1.5) this.crash('Разрушение конструкции: перегрузка ' + this.gload.toFixed(1) + 'g');
      if (iasKt > (d.v.ne || d.v.mo) * 1.25) this.crash('Разрушение конструкции: превышена максимальная скорость');
      // касание
      if (this.touchdown && !this.touchdownHandled) {
        this.touchdownHandled = true;
        const td = this.touchdown;
        const vs = td.vs;
        if (vs > d.crashVs) this.crash('Слишком жёсткая посадка: ' + Math.round(vs * FPM) + ' фут/мин');
        else this.events.push({ type: 'touchdown', data: td, hard: vs > d.hardVs });
        this.lastTouchdown = td;
      }
      if (!this.onGround && this.agl > 2) { this.touchdown = null; this.touchdownHandled = false; }
      if (!this.onGround) this.stats.airTime += dt;
      this.stats.maxBank = Math.max(this.stats.maxBank, Math.abs(this.roll));
      this.stats.maxAlpha = Math.max(this.stats.maxAlpha, this.alpha);
      if (w.overspeed) this.stats.overspeedT += dt;
      this.wasOnGround = this.onGround;
    }

    /* ---------- удобные действия для кабины и клавиш ---------- */
    autoStart() {
      const s = this.sys;
      s.battery = true; s.alternator = true; s.avionics = true; s.beacon = true; s.nav = true;
      this.ctrl.mixture = 1;
      this.engines.forEach((e) => { e.running = true; e.master = true; e.n1 = this.def.engine.idleN1 || 0; e.n2 = this.def.engine.n2Idle || 0; e.rpm = this.def.engine.idleRpm || 0; e.egt = 450; e.oilP = 60; });
      s.magnetos = 3;
      this.events.push({ type: 'engineStart', auto: true });
    }
  }

  const _a2 = new V3(), _b2 = new V3();
  window.Aircraft = Aircraft;
  window.liftCurve = liftCurve;
})();
