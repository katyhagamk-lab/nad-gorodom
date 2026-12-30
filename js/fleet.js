/* Над городом — парк настоящих самолётов.
   1) «Паспорта» (SPECS): размеры и данные настоящих машин.
   2) Из паспорта выводятся лётные параметры в формате config.js (AIRCRAFT[id]) — масштабированием от A320 / Cessna.
   3) Из того же паспорта строится 3D-модель: параметрический конструктор лайнера (фюзеляж, крыло, двигатели, оперение, шасси).
   Оси модели: нос −Z, правое крыло +X, вверх +Y; начало координат — центр тяжести.

   Важно для физики (js/flight.js): у реактивных в engine.count всегда 2 — расчёт тяги там рассчитан на пару двигателей.
   Настоящее число двигателей лежит в real.engines, на модели нарисованы все. */
'use strict';

(function () {
  const A = AIRCRAFT.a320, C = AIRCRAFT.c172;
  const tan = (d) => Math.tan(d * DEG);
  const r2 = (x) => Math.round(x * 100) / 100;

  /* ======================= 1. Паспорта ======================= */
  const SOVIET = { style: 'soviet', main: '#1b4fa0', accent: '#c8202a', belly: '#bfc6cf' };
  const SPECS = {
    yak40: {
      name: 'Як-40', short: 'Як-40', role: 'Маленький реактивный', price: 700,
      blurb: 'Небольшой реактивный самолёт на 32 пассажира с тремя двигателями в хвосте и прямым крылом. Взлетает с коротких полос и летает спокойно, почти как учебный.',
      real: { maker: 'ОКБ Яковлева', country: 'СССР', year: 1966, seats: 32, rangeKm: 1800, cruiseKmh: 550, lengthM: 20.4, spanM: 25.0, engines: 3, fact: 'Первый в мире реактивный самолёт для коротких местных рейсов. У него свой трап в хвосте: лестница опускается прямо из-под киля.' },
      mass: 13500, fuelMax: 3900, S: 70, b: 25.0, thrust: 44100, app: 105, cruiseKt: 240, vmo: 300, climb: 1800,
      aero: { CLa: 5.8, aS: 14.5, CD0: 0.026 },
      L: 20.36, R: 1.2, wingPos: 0.5,
      nose: { len: 3.0, pow: 0.62, droop: 0.3 }, tail: { len: 7.0, pow: 0.95, up: 0.75, end: 0.24 },
      wing: { cr: 3.9, ct: 1.6, sweep: 5, dih: 5.5, tr: 0.15, y: -0.6 },
      eng: { n: 3, pos: 'tail', r: 0.43, len: 2.6, type: 'lb', center: true },
      fin: { cr: 4.4, ct: 2.7, h: 3.5, sweep: 50, back: 0.3 }, ttail: true,
      hstab: { half: 3.75, cr: 2.1, ct: 1.0, sweep: 14, dih: 0 },
      gear: { base: 7.47, track: 4.52, h: 2.2, wheelR: 0.5, bogie: 1, noseR: 0.32, noseN: 1 },
      win: { rows: [{ h: 0.3, from: 4.0, to: 12.6 }], pitch: 0.95, w: 0.34, hgt: 0.4, doors: [3.1] },
      cock: { z: 1.25, s: 0.62 }, eye: [0.42, 1.9],
      livery: SOVIET,
    },
    tu134: {
      name: 'Ту-134А', short: 'Ту-134', role: 'Лайнер-«Свисток»', price: 1000,
      blurb: 'Советский лайнер на 76 пассажиров: стреловидное крыло, два двигателя в хвосте, Т-образное оперение и стеклянный нос, где сидел штурман. Садится быстрее других — заходи на посадку заранее.',
      real: { maker: 'ОКБ Туполева', country: 'СССР', year: 1963, seats: 76, rangeKm: 2800, cruiseKmh: 850, lengthM: 37.1, spanM: 29.0, engines: 2, fact: 'За тонкий свист двигателей его прозвали «Свисток». В стеклянном носу у него настоящая кабина штурмана.' },
      mass: 40000, fuelMax: 13200, S: 127.3, b: 29.0, thrust: 133400, app: 138, cruiseKt: 290, vmo: 340, climb: 2000,
      aero: { CLa: 5.1, aS: 14, CD0: 0.024 },
      L: 37.1, R: 1.45, wingPos: 0.54,
      nose: { len: 5.0, pow: 0.7, droop: 0.2 }, tail: { len: 9.5, pow: 0.95, up: 0.8, end: 0.05 },
      wing: { cr: 7.6, ct: 1.75, kink: [0.33, 4.9], sweep: 37, dih: -1.5, tr: 0.12, y: -0.55 },
      eng: { n: 2, pos: 'tail', r: 0.62, len: 5.2, type: 'lb' },
      fin: { cr: 5.8, ct: 3.4, h: 4.7, sweep: 42, back: 1.2 }, ttail: true,
      hstab: { half: 4.6, cr: 3.1, ct: 1.3, sweep: 40, dih: 0 },
      gear: { base: 16.0, track: 9.45, h: 2.75, wheelR: 0.46, bogie: 4, noseR: 0.33, pods: true },
      win: { rows: [{ h: 0.28, from: 6.3, to: 25.5 }], pitch: 0.78, w: 0.3, hgt: 0.36, doors: [5.2] },
      cock: { z: 2.9, s: 0.72 }, eye: [0.5, 3.4], glassNose: true,
      livery: SOVIET,
    },
    yak42: {
      name: 'Як-42', short: 'Як-42', role: 'Лайнер на 120 мест', price: 1300,
      blurb: 'Трёхдвигательный лайнер на 120 пассажиров. Все двигатели стоят в хвосте, поэтому крыло чистое, а в салоне тихо. Послушный и неторопливый.',
      real: { maker: 'ОКБ Яковлева', country: 'СССР', year: 1975, seats: 120, rangeKm: 2900, cruiseKmh: 740, lengthM: 36.4, spanM: 34.9, engines: 3, fact: 'Як-42 установил несколько мировых рекордов и однажды пролетел без посадки от Москвы до Хабаровска — через всю страну.' },
      mass: 48000, fuelMax: 18500, S: 150, b: 34.88, thrust: 191000, app: 125, cruiseKt: 280, vmo: 330, climb: 2100,
      aero: { CLa: 5.5, aS: 13.5, CD0: 0.023 },
      L: 36.38, R: 1.9, wingPos: 0.5,
      nose: { len: 4.8, pow: 0.62, droop: 0.3 }, tail: { len: 10.5, pow: 0.9, up: 0.8, end: 0.2 },
      wing: { cr: 6.6, ct: 2.0, sweep: 25, dih: 0, tr: 0.12, y: -0.55 },
      eng: { n: 3, pos: 'tail', r: 0.82, len: 3.9, type: 'hb', center: true },
      fin: { cr: 6.2, ct: 3.7, h: 4.9, sweep: 45, back: 0.4 }, ttail: true,
      hstab: { half: 5.4, cr: 3.3, ct: 1.4, sweep: 30, dih: 0 },
      gear: { base: 14.78, track: 5.63, h: 2.95, wheelR: 0.47, bogie: 4, noseR: 0.36 },
      win: { rows: [{ h: 0.22, from: 5.6, to: 24.5 }], pitch: 0.62, w: 0.27, hgt: 0.36, doors: [4.4, 16.0] },
      cock: { z: 2.2, s: 0.9 }, eye: [0.45, 2.8],
      livery: SOVIET,
    },
    ssj100: {
      name: 'Sukhoi Superjet 100', short: 'Суперджет 100', role: 'Современный ближний лайнер', price: 1500,
      blurb: 'Российский лайнер на 98 пассажиров. Управляется боковой ручкой, как Airbus: компьютеры помогают держать крен и не дают свалиться.',
      real: { maker: 'Гражданские самолёты Сухого', country: 'Россия', year: 2008, seats: 98, rangeKm: 3050, cruiseKmh: 830, lengthM: 29.9, spanM: 27.8, engines: 2, fact: 'Первый пассажирский самолёт, созданный в России уже после СССР. Пилоты управляют им боковой ручкой, похожей на джойстик.' },
      mass: 39000, fuelMax: 12700, S: 84, b: 27.8, thrust: 154000, app: 130, cruiseKt: 290, vmo: 340, climb: 2300,
      aero: {},
      L: 29.94, R: 1.62, wingPos: 0.46,
      nose: { len: 4.3, pow: 0.6, droop: 0.38 }, tail: { len: 8.5, pow: 0.9, up: 0.85, end: 0.05 },
      wing: { cr: 5.6, ct: 1.15, kink: [0.36, 3.4], sweep: 28, dih: 5, tr: 0.12, y: -0.55 },
      eng: { n: 2, pos: 'wing', eta: [0.34], r: 0.74, len: 3.2, type: 'hb' },
      fin: { cr: 4.7, ct: 1.7, h: 5.2, sweep: 40, back: 1.6 },
      hstab: { half: 5.0, cr: 3.0, ct: 1.1, sweep: 33, dih: 5, back: 0.9 },
      gear: { base: 11.25, track: 5.74, h: 2.95, wheelR: 0.5, bogie: 2, noseR: 0.34 },
      win: { rows: [{ h: 0.22, from: 5.0, to: 23.0 }], pitch: 0.6, w: 0.26, hgt: 0.36, doors: [3.9, 24.2] },
      cock: { z: 1.9, s: 0.85 }, eye: [0.45, 2.5],
      livery: { style: 'modern', main: '#c8202a', accent: '#1b4fa0' },
    },
    tu154: {
      name: 'Ту-154М', short: 'Ту-154', role: 'Трёхмоторный лайнер', price: 1800,
      blurb: 'Самый известный советский лайнер: три двигателя в хвосте, сильно стреловидное крыло с опущенными концами и Т-образный хвост. Быстрый и мощный, но тяжёлый — тормози заранее.',
      real: { maker: 'ОКБ Туполева', country: 'СССР', year: 1968, seats: 180, rangeKm: 3900, cruiseKmh: 900, lengthM: 47.9, spanM: 37.6, engines: 3, fact: 'Самый массовый советский реактивный лайнер: построили больше тысячи. Много лет на нём летал каждый второй пассажир страны.' },
      mass: 80000, fuelMax: 39750, S: 201.5, b: 37.55, thrust: 309000, app: 140, cruiseKt: 300, vmo: 350, climb: 2400,
      aero: { CLa: 5.1, aS: 14, CD0: 0.0235 },
      L: 47.9, R: 1.9, wingPos: 0.545,
      nose: { len: 6.0, pow: 0.66, droop: 0.3 }, tail: { len: 11.5, pow: 0.9, up: 0.8, end: 0.26 },
      wing: { cr: 9.3, ct: 2.1, kink: [0.3, 6.0], sweep: 37, dih: -1.2, tr: 0.11, y: -0.55 },
      eng: { n: 3, pos: 'tail', r: 0.76, len: 5.6, type: 'lb', center: true },
      fin: { cr: 7.4, ct: 4.1, h: 5.6, sweep: 45, back: 0.5 }, ttail: true,
      hstab: { half: 6.7, cr: 4.2, ct: 1.6, sweep: 42, dih: 0 },
      gear: { base: 18.92, track: 11.5, h: 3.1, wheelR: 0.46, bogie: 6, noseR: 0.4, pods: true },
      win: { rows: [{ h: 0.22, from: 6.8, to: 33.0 }], pitch: 0.62, w: 0.27, hgt: 0.36, doors: [5.3, 17.5] },
      cock: { z: 2.6, s: 0.9 }, eye: [0.45, 3.2],
      livery: SOVIET,
    },
    b737: {
      name: 'Boeing 737-800', short: 'Boeing 737', role: 'Самый массовый лайнер', price: 2000,
      blurb: 'Американский лайнер на 189 пассажиров. Узнать легко: острый нос, низкая посадка, приплюснутые снизу двигатели и высокие загнутые законцовки крыла.',
      real: { maker: 'Boeing', country: 'США', year: 1997, seats: 189, rangeKm: 5400, cruiseKmh: 840, lengthM: 39.5, spanM: 35.8, engines: 2, fact: 'Самолётов семейства 737 построено больше 11 тысяч — это один из самых массовых пассажирских лайнеров в мире.' },
      mass: 66000, fuelMax: 20900, S: 124.6, b: 35.8, thrust: 242000, app: 140, cruiseKt: 290, vmo: 340, climb: 2200,
      aero: {},
      L: 39.5, R: 1.88, wingPos: 0.455,
      nose: { len: 5.4, pow: 0.78, droop: 0.42 }, tail: { len: 10.5, pow: 0.9, up: 0.85, end: 0.05 },
      wing: { cr: 7.3, ct: 1.3, kink: [0.3, 4.3], sweep: 27.5, dih: 6, tr: 0.12, y: -0.55, half: 17.2, winglet: 'blended', wl: 2.5 },
      eng: { n: 2, pos: 'wing', eta: [0.29], r: 0.88, len: 3.7, type: 'hb', drop: 0.02, fwd: 0.95, flat: 0.86 },
      fin: { cr: 6.2, ct: 1.8, h: 6.8, sweep: 38, back: 1.9, dorsal: true },
      hstab: { half: 7.15, cr: 3.9, ct: 1.3, sweep: 33, dih: 7, back: 0.9 },
      gear: { base: 15.6, track: 5.72, h: 3.2, wheelR: 0.56, bogie: 2, noseR: 0.35 },
      win: { rows: [{ h: 0.2, from: 6.0, to: 31.5 }], pitch: 0.58, w: 0.26, hgt: 0.36, doors: [4.6, 33.0] },
      cock: { z: 2.5, s: 0.95 }, eye: [0.45, 3.0],
      livery: { style: 'modern', main: '#12327a', accent: '#e0b000' },
    },
    tu204: {
      name: 'Ту-204', short: 'Ту-204', role: 'Среднемагистральный лайнер', price: 2300,
      blurb: 'Российский лайнер на 210 пассажиров с двумя большими двигателями под крылом и высокими законцовками. В кабине вместо стрелочных приборов — экраны.',
      real: { maker: 'ОКБ Туполева', country: 'СССР / Россия', year: 1989, seats: 210, rangeKm: 4300, cruiseKmh: 830, lengthM: 46.1, spanM: 41.8, engines: 2, fact: 'Первый отечественный лайнер с экранами в кабине и управлением «по проводам». Двигатели у него такие же, как у огромного Ил-96.' },
      mass: 86000, fuelMax: 32700, S: 184.2, b: 41.8, thrust: 316000, app: 135, cruiseKt: 290, vmo: 340, climb: 2300,
      aero: {},
      L: 46.14, R: 1.95, wingPos: 0.45,
      nose: { len: 5.6, pow: 0.62, droop: 0.38 }, tail: { len: 12, pow: 0.9, up: 0.85, end: 0.05 },
      wing: { cr: 8.2, ct: 1.6, kink: [0.32, 5.2], sweep: 30, dih: 4, tr: 0.12, y: -0.55, half: 20.2, winglet: 'blended', wl: 3.0 },
      eng: { n: 2, pos: 'wing', eta: [0.31], r: 1.08, len: 4.9, type: 'hb' },
      fin: { cr: 6.8, ct: 2.5, h: 7.4, sweep: 40, back: 2.0 },
      hstab: { half: 7.5, cr: 4.4, ct: 1.6, sweep: 35, dih: 6, back: 1.0 },
      gear: { base: 17.0, track: 7.82, h: 3.8, wheelR: 0.54, bogie: 4, noseR: 0.4 },
      win: { rows: [{ h: 0.2, from: 6.5, to: 37.5 }], pitch: 0.6, w: 0.26, hgt: 0.36, doors: [5.0, 15.0, 39.0] },
      cock: { z: 2.5, s: 0.95 }, eye: [0.45, 3.0],
      livery: { style: 'modern', main: '#1b4fa0', accent: '#c8202a' },
    },
    il76: {
      name: 'Ил-76', short: 'Ил-76', role: 'Грузовой великан', price: 2800,
      blurb: 'Тяжёлый грузовой самолёт: крыло сверху, четыре двигателя, Т-образный хвост и стеклянный нос. Сзади у него рампа, по которой внутрь заезжают машины.',
      real: { maker: 'ОКБ Ильюшина', country: 'СССР', year: 1971, seats: 140, rangeKm: 4200, cruiseKmh: 780, lengthM: 46.6, spanM: 50.5, engines: 4, fact: 'Поднимает 48 тонн груза — это как восемь слонов. А ещё умеет тушить лесные пожары: сбрасывает сразу 42 тонны воды.' },
      mass: 150000, fuelMax: 84800, S: 300, b: 50.5, thrust: 472000, app: 128, cruiseKt: 280, vmo: 330, climb: 2000,
      aero: { CLa: 5.5, aS: 14, CD0: 0.026 },
      L: 46.6, R: 2.4, wingPos: 0.43,
      nose: { len: 5.6, pow: 0.6, droop: 0.25 }, tail: { len: 15, pow: 0.95, up: 0.97, end: 0.06 },
      wing: { cr: 8.6, ct: 3.1, sweep: 27, dih: -3, tr: 0.13, y: 0.86 },
      eng: { n: 4, pos: 'wing', eta: [0.25, 0.43], r: 0.78, len: 5.4, type: 'lb', drop: 0.75, fwd: 1.0 },
      fin: { cr: 8.6, ct: 5.6, h: 7.2, sweep: 39, back: 0.6 }, ttail: true,
      hstab: { half: 8.65, cr: 5.0, ct: 2.2, sweep: 32, dih: 0 },
      gear: { base: 14.17, track: 6.6, h: 3.5, wheelR: 0.62, bogie: 4, noseR: 0.5, fuselage: true },
      win: { rows: [{ h: 0.25, from: 7.0, to: 9.0 }], pitch: 1.0, w: 0.4, hgt: 0.4, doors: [5.6] },
      cock: { z: 3.3, s: 1.1 }, eye: [0.55, 4.0], glassNose: true,
      livery: { style: 'soviet', main: '#1b4fa0', accent: '#c8202a', belly: '#aeb5bd' },
    },
    a330: {
      name: 'Airbus A330-300', short: 'Airbus A330', role: 'Дальний широкий лайнер', price: 3200,
      blurb: 'Широкофюзеляжный лайнер на 295 пассажиров: в салоне два прохода. Всего два двигателя, но каждый размером с автобус. Летает через океаны.',
      real: { maker: 'Airbus', country: 'Европа', year: 1992, seats: 295, rangeKm: 11750, cruiseKmh: 870, lengthM: 63.7, spanM: 60.3, engines: 2, fact: 'Может пролететь без посадки больше 11 тысяч километров. Из такого самолёта сделали пузатого грузовика «Белуга XL», похожего на кита.' },
      mass: 195000, fuelMax: 97500, S: 361.6, b: 60.3, thrust: 632000, app: 140, cruiseKt: 300, vmo: 340, climb: 2200,
      aero: {},
      L: 63.67, R: 2.82, wingPos: 0.44,
      nose: { len: 7.2, pow: 0.6, droop: 0.4 }, tail: { len: 16, pow: 0.9, up: 0.88, end: 0.04 },
      wing: { cr: 11.6, ct: 2.3, kink: [0.31, 7.3], sweep: 32, dih: 5.5, tr: 0.12, y: -0.55, half: 29.3, winglet: 'canted', wl: 2.4 },
      eng: { n: 2, pos: 'wing', eta: [0.31], r: 1.48, len: 5.8, type: 'hb' },
      fin: { cr: 9.2, ct: 3.3, h: 9.4, sweep: 45, back: 2.4 },
      hstab: { half: 9.7, cr: 6.0, ct: 2.0, sweep: 35, dih: 6, back: 1.2 },
      gear: { base: 25.4, track: 10.7, h: 5.0, wheelR: 0.7, bogie: 4, noseR: 0.52 },
      win: { rows: [{ h: 0.18, from: 8.5, to: 53.0 }], pitch: 0.6, w: 0.26, hgt: 0.36, doors: [6.4, 18.5, 38.0, 55.0] },
      cock: { z: 3.0, s: 1.15 }, eye: [0.42, 3.6],
      livery: { style: 'modern', main: '#0f4c81', accent: '#f2a900' },
    },
    il96: {
      name: 'Ил-96-300', short: 'Ил-96', role: 'Четырёхмоторный дальний', price: 3600,
      blurb: 'Широкофюзеляжный лайнер на 300 пассажиров с четырьмя двигателями и огромными законцовками крыла. Очень надёжный: спокойно летит, даже если один двигатель отключён.',
      real: { maker: 'ОКБ Ильюшина', country: 'СССР / Россия', year: 1988, seats: 300, rangeKm: 11000, cruiseKmh: 870, lengthM: 55.3, spanM: 60.1, engines: 4, fact: 'Первый отечественный широкофюзеляжный лайнер для дальних рейсов. На специальном Ил-96 летает президент России.' },
      mass: 200000, fuelMax: 114900, S: 350, b: 60.1, thrust: 628000, app: 140, cruiseKt: 300, vmo: 340, climb: 2100,
      aero: {},
      L: 55.35, R: 3.04, wingPos: 0.45,
      nose: { len: 7.4, pow: 0.6, droop: 0.38 }, tail: { len: 15, pow: 0.9, up: 0.88, end: 0.04 },
      wing: { cr: 11.8, ct: 2.6, kink: [0.33, 7.6], sweep: 32, dih: 5, tr: 0.12, y: -0.55, half: 28.8, winglet: 'blended', wl: 3.4 },
      eng: { n: 4, pos: 'wing', eta: [0.3, 0.6], r: 1.08, len: 5.0, type: 'hb' },
      fin: { cr: 9.8, ct: 3.6, h: 9.8, sweep: 45, back: 2.2 },
      hstab: { half: 10.2, cr: 6.3, ct: 2.1, sweep: 37, dih: 6, back: 1.2 },
      gear: { base: 20.07, track: 10.4, h: 5.1, wheelR: 0.65, bogie: 4, noseR: 0.5, body: 'center' },
      win: { rows: [{ h: 0.16, from: 8.5, to: 45.0 }], pitch: 0.6, w: 0.26, hgt: 0.36, doors: [6.4, 20.0, 46.5] },
      cock: { z: 3.1, s: 1.2 }, eye: [0.42, 3.7],
      livery: { style: 'modern', main: '#1b4fa0', accent: '#c8202a' },
    },
    b747: {
      name: 'Boeing 747-400', short: 'Boeing 747', role: '«Королева неба»', price: 4500,
      blurb: 'Знаменитый «Джамбо» на 416 пассажиров: четыре двигателя и горб на спине — там второй этаж и кабина пилотов. Огромный и тяжёлый: всё делай плавно и заранее.',
      real: { maker: 'Boeing', country: 'США', year: 1988, seats: 416, rangeKm: 13450, cruiseKmh: 910, lengthM: 70.7, spanM: 64.4, engines: 4, fact: 'Его зовут «Королева неба». Такой самолёт возил на своей спине космический корабль «Шаттл».' },
      mass: 290000, fuelMax: 173000, S: 541, b: 64.4, thrust: 1104000, app: 148, cruiseKt: 310, vmo: 350, climb: 2200,
      aero: { CLa: 5.3, aS: 13.5 },
      L: 70.66, R: 3.25, wingPos: 0.44,
      nose: { len: 8.5, pow: 0.56, droop: 0.34 }, tail: { len: 19, pow: 0.9, up: 0.86, end: 0.04 },
      hump: { to: 26, fade: 9, h: 0.47, narrow: 0.3 },
      wing: { cr: 15.5, ct: 3.9, kink: [0.38, 8.6], sweep: 41, dih: 7, tr: 0.115, y: -0.55, half: 31.0, winglet: 'canted', wl: 3.2 },
      eng: { n: 4, pos: 'wing', eta: [0.38, 0.68], r: 1.32, len: 5.4, type: 'hb' },
      fin: { cr: 12.0, ct: 3.8, h: 10.2, sweep: 50, back: 2.6 },
      hstab: { half: 11.1, cr: 7.6, ct: 2.2, sweep: 40, dih: 7, back: 1.4 },
      gear: { base: 25.6, track: 11.0, h: 5.35, wheelR: 0.62, bogie: 4, noseR: 0.58, body: 'pair' },
      win: { rows: [{ h: 0.12, from: 6.5, to: 58.0 }, { v: 0.105, from: 7.4, to: 24.0 }], pitch: 0.6, w: 0.26, hgt: 0.36, doors: [9.5, 22.0, 34.0, 47.0, 59.5] },
      cock: { z: 4.6, s: 1.0 }, eye: [1.2, 5.4],
      livery: { style: 'retro', main: '#0b2a6f', accent: '#c8202a', belly: '#cfd4da' },
    },
    concorde: {
      name: 'Concorde', short: 'Конкорд', role: 'Сверхзвуковой лайнер', price: 5500, custom: 'concorde',
      blurb: 'Сверхзвуковой пассажирский самолёт: треугольное крыло, тонкий как игла фюзеляж и опущенный нос. Летает вдвое быстрее звука, а садится очень быстро и с высоко задранным носом.',
      real: { maker: 'Aérospatiale и British Aircraft Corporation', country: 'Франция и Великобритания', year: 1969, seats: 100, rangeKm: 7200, cruiseKmh: 2150, lengthM: 61.7, spanM: 25.6, engines: 4, fact: 'Летал вдвое быстрее звука: из Лондона в Нью-Йорк всего за три с половиной часа. От нагрева в полёте он становился длиннее сантиметров на двадцать.' },
      mass: 120000, fuelMax: 95700, S: 358, b: 25.6, c: 22, thrust: 600000, app: 160, cruiseKt: 400, vmo: 530, climb: 4500,
      aero: { CL0: 0.0, CLa: 3.3, aS: 24, CD0: 0.013, k: 0.2 }, flapK: 0.2, v: { app: 160, r: 180, v1: 172, v2: 195, gd: 250 }, tailAngle: 15, dAlpha0: true,
      L: 61.66, R: 1.44, wingPos: 0.548,
      nose: { len: 13, pow: 1.12, droop: 0.55 }, tail: { len: 14, pow: 1.05, up: 0.75, end: 0.03 },
      delta: [[0, 0, 36], [1.7, 9.8, 26.2], [4.6, 19.6, 16.4], [9.0, 27.8, 8.2], [12.8, 33.4, 2.6]], wing: { tr: 0.035, y: -0.45, dih: -0.6 },
      eng: { n: 4, pos: 'box', r: 0.62, len: 11 },
      fin: { cr: 11.0, ct: 2.2, h: 5.6, sweep: 58, back: 5.5 },
      gear: { base: 18.2, track: 7.72, h: 4.5, wheelR: 0.58, bogie: 4, noseR: 0.4 },
      win: { rows: [{ h: 0.25, from: 9.5, to: 43.0 }], pitch: 0.5, w: 0.16, hgt: 0.22, doors: [8.3, 24.5] },
      cock: { z: 5.7, s: 0.7 }, eye: [0.5, 6.2],
      livery: { style: 'plain', main: '#12327a', accent: '#c8202a' },
    },
    a380: {
      name: 'Airbus A380', short: 'Airbus A380', role: 'Самый большой лайнер', price: 6000,
      blurb: 'Самый большой пассажирский самолёт в мире: два этажа по всей длине, четыре двигателя и огромное крыло. Разгоняется и тормозит долго — думай на два шага вперёд.',
      real: { maker: 'Airbus', country: 'Европа', year: 2005, seats: 525, rangeKm: 14800, cruiseKmh: 900, lengthM: 72.7, spanM: 79.8, engines: 4, fact: 'Два этажа и до 853 пассажиров на борту. На одном его крыле поместилось бы 70 легковых машин.' },
      mass: 410000, fuelMax: 254000, S: 845, b: 79.75, thrust: 1244000, app: 140, cruiseKt: 310, vmo: 340, climb: 2000,
      aero: {},
      L: 72.72, R: 3.57, hs: 1.18, egg: 0.14, wingPos: 0.44,
      nose: { len: 9.5, pow: 0.56, droop: 0.5 }, tail: { len: 19, pow: 0.9, up: 0.86, end: 0.04 },
      wing: { cr: 17.7, ct: 4.0, kink: [0.37, 12.0], sweep: 36, dih: 5.6, tr: 0.125, y: -0.62, winglet: 'fence', wl: 2.3 },
      eng: { n: 4, pos: 'wing', eta: [0.33, 0.63], r: 1.62, len: 5.8, type: 'hb' },
      fin: { cr: 13.5, ct: 5.0, h: 13.0, sweep: 45, back: 3.0 },
      hstab: { half: 15.2, cr: 9.5, ct: 3.5, sweep: 38, dih: 6, back: 1.6 },
      gear: { base: 29.0, track: 12.46, h: 6.3, wheelR: 0.7, bogie: 4, noseR: 0.62, body: 'pair6' },
      win: { rows: [{ h: -0.22, from: 8.5, to: 61.0 }, { h: 0.52, from: 9.5, to: 58.0 }], pitch: 0.6, w: 0.26, hgt: 0.36, doors: [7.0, 20.0, 33.0, 46.0, 62.0] },
      cock: { z: 4.2, s: 1.15, v0: 0.035 }, eye: [0.2, 4.8],
      livery: { style: 'modern', main: '#0e7c86', accent: '#f2a900' },
    },
  };
  for (const id of Object.keys(SPECS)) SPECS[id].id = id;

  /* ======================= 2. Геометрия (чистая математика, нужна и физике, и модели) ======================= */
  function fusShape(s) {
    const zN = -s.wingPos * s.L, zT = zN + s.L, R = s.R, hs = s.hs || 1;
    const nl = s.nose.len, tl = s.tail.len, e = s.tail.end || 0.03;
    const rAt = (z) => {
      if (z < zN + nl) return R * Math.pow(Math.sin(clamp((z - zN) / nl, 0, 1) * Math.PI / 2), s.nose.pow);
      if (z > zT - tl) return R * (e + (1 - e) * Math.pow(Math.sin(clamp((zT - z) / tl, 0, 1) * Math.PI / 2), s.tail.pow || 0.9));
      return R;
    };
    const yC = (z) => {
      const r = rAt(z);
      if (z < zN + nl) return -(R - r) * hs * s.nose.droop;
      if (z > zT - tl) return (R - r) * hs * s.tail.up;
      return 0;
    };
    const smooth01 = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
    const hump = (z) => {
      if (!s.hump) return 0;
      const d = z - zN;
      return smooth01(d / 3.0) * (1 - smooth01((d - (s.hump.to - s.hump.fade)) / s.hump.fade));
    };
    const yTop = (z) => yC(z) + rAt(z) * hs * (1 + (s.hump ? s.hump.h * hump(z) : 0));
    const yBot = (z) => yC(z) - rAt(z) * hs;
    // образующая: от хвоста к носу
    const zs = [];
    const NT = 12, NN = 14;
    for (let i = 0; i <= NT; i++) zs.push(zT - tl * Math.pow(i / NT, 1.4));
    const mid0 = zT - tl, mid1 = zN + nl, nMid = s.hump ? 14 : 4;
    for (let i = 1; i < nMid; i++) zs.push(mid0 + (mid1 - mid0) * i / nMid);
    for (let i = NN; i >= 0; i--) zs.push(zN + nl * (i / NN) * (i / NN));
    const profile = zs.map((z) => [Math.max(0.012, rAt(z)), -z]);
    const modify = (pa) => {
      for (let i = 0; i < pa.count; i++) {
        const z = pa.getZ(i); let x = pa.getX(i), y = pa.getY(i);
        if (y > 0) {
          const hp = s.hump ? hump(z) : 0;
          if (s.egg) x *= 1 - s.egg * (y / R) * (y / R);
          if (hp > 0) { x *= 1 - s.hump.narrow * hp * (y / R) * (y / R); y *= 1 + s.hump.h * hp; }
        }
        pa.setX(i, x); pa.setY(i, y * hs + yC(z));
      }
    };
    return { zN, zT, R, hs, rAt, yC, yTop, yBot, profile, modify, hump };
  }

  function wingShape(s) {
    const w = s.wing, half = w.half || s.b / 2;
    let secs;
    if (s.delta) secs = s.delta.map(([x, le, ch]) => ({ x, le, ch }));
    else {
      secs = [{ x: 0, le: 0, ch: w.cr }];
      if (w.kink) secs.push({ x: w.kink[0] * half, le: tan(w.sweep) * w.kink[0] * half, ch: w.kink[1] });
      secs.push({ x: half, le: tan(w.sweep) * half, ch: w.ct });
    }
    for (const q of secs) { q.y = tan(w.dih || 0) * q.x; q.t = w.tr * q.ch; }
    let area = 0, zq = 0;
    for (let i = 1; i < secs.length; i++) {
      const a = secs[i - 1], b = secs[i], ar = (a.ch + b.ch) / 2 * (b.x - a.x);
      area += ar; zq += ar * ((a.le + 0.25 * a.ch) + (b.le + 0.25 * b.ch)) / 2;
    }
    const cMean = s.c || 1.2 * s.S / s.b;
    const z0 = -(zq / area) - (s.delta ? 0.02 : 0.05) * cMean;
    const y0 = w.y * s.R * (s.hs || 1);
    const at = (x) => {
      x = clamp(Math.abs(x), 0, half);
      let i = 1; while (i < secs.length - 1 && secs[i].x < x) i++;
      const a = secs[i - 1], b = secs[i], t = (x - a.x) / (b.x - a.x || 1);
      return { le: z0 + lerp(a.le, b.le, t), ch: lerp(a.ch, b.ch, t), y: y0 + lerp(a.y, b.y, t), t: lerp(a.t, b.t, t) };
    };
    return { secs, half, z0, y0, at, area: area * 2 };
  }

  function layout(s) {
    const c = s.c || 1.2 * s.S / s.b;
    const g = s.gear, yG = -g.h;
    let zMain = 1.25 * ((s.S * c) / (A.S * A.c)) / (s.mass / A.mass) * 0.9;
    zMain = clamp(zMain, 0.05 * g.base, 0.115 * g.base);
    return { c, yG, zMain: r2(zMain), zNose: r2(zMain - g.base) };
  }

  /* двигатели (правая сторона): [{x, y, z, r, len, type}] — центр гондолы */
  function enginePods(s) {
    const e = s.eng, out = [];
    const F = fusShape(s), W = wingShape(s), G = layout(s);
    if (e.pos === 'wing') {
      for (const eta of e.eta) {
        const x = eta * W.half, q = W.at(x);
        const below = q.y - q.t * 0.4;
        let y = below - (e.drop === undefined ? 0.25 : e.drop) * e.r - e.r;
        if (y - e.r < G.yG + 0.5) y = G.yG + 0.5 + e.r;
        const z = q.le - (e.fwd === undefined ? 0.8 : e.fwd) * e.len + e.len / 2;
        out.push({ x, y, z, r: e.r, len: e.len, type: e.type, wingY: below, le: q.le, ch: q.ch });
      }
    } else if (e.pos === 'tail') {
      const z = F.zT - s.tail.len * 0.98 + e.len * 0.1;
      const x = F.rAt(z) * 0.92 + e.r * 1.22 + 0.12;
      out.push({ x, y: F.yC(z) + 0.28 * s.R * F.hs, z, r: e.r, len: e.len, type: e.type, pod: true });
    }
    return out;
  }

  /* ======================= 3. Лётные параметры ======================= */
  function jetDef(s) {
    const a = s.aero || {}, G = layout(s), F = fusShape(s), W = wingShape(s);
    const S = s.S, b = s.b, c = r2(G.c), m = s.mass, mr = m / A.mass;
    const AR = b * b / S;
    const CL0 = a.CL0 === undefined ? A.CL0 : a.CL0, CLa = a.CLa || A.CLa, aS = a.aS || A.alphaStall;
    const kInd = a.k || Math.round(1 / (Math.PI * AR * 0.75) * 1000) / 1000;
    const CLclean = CL0 + CLa * aS * DEG;
    const vs0T = s.app / 1.24 / KT;
    const flapK = s.flapK || clamp((2 * m * G0 / (1.225 * S * vs0T * vs0T) - CLclean) / A.flaps.dCL[4], 0.25, 1.4);
    const dCL = A.flaps.dCL.map((x) => r2(x * flapK));
    const dAlpha = s.dAlpha0 ? [0, 0, 0, 0, 0] : A.flaps.dAlpha.slice();
    const vs = (cl) => Math.sqrt(2 * m * G0 / (1.225 * S * cl)) * KT;
    const s0 = vs(CLclean + dCL[4]), s1 = vs(CLclean), sF1 = vs(CL0 + CLa * (aS + dAlpha[1]) * DEG + dCL[1]);
    const r = Math.round(sF1 * 1.13);
    const v = Object.assign({ s0: Math.round(s0), s1: Math.round(s1), r, v1: r - 4, v2: r + 6, app: Math.round(s0 * 1.24), cruise: s.cruiseKt || 290, gd: Math.round(s1 * 1.45), fe: 177, mo: s.vmo || 350, ne: s.vmo || 350, lo: 250 }, s.v || {});
    const kIp = (S * c) / (A.S * A.c) * (s.L / 37.6), kIb = (S * b) / (A.S * A.b) * (b / A.b);
    const hs = s.hs || 1;
    // точки касания
    const tip = W.at(W.half);
    const hard = [
      { name: 'левая консоль крыла', pos: [-r2(b / 2), r2(tip.y), r2(tip.le + tip.ch * 0.5)] },
      { name: 'правая консоль крыла', pos: [r2(b / 2), r2(tip.y), r2(tip.le + tip.ch * 0.5)] },
    ];
    for (const p of enginePods(s)) {
      if (p.pod) continue;
      hard.push({ name: 'левый двигатель', pos: [-r2(p.x), r2(p.y - p.r + 0.08), r2(p.z)] });
      hard.push({ name: 'правый двигатель', pos: [r2(p.x), r2(p.y - p.r + 0.08), r2(p.z)] });
    }
    const zt = F.zT - 0.45 * s.tail.len, dz = zt - G.zMain;
    const ta = s.tailAngle || 12;
    const yt = clamp(F.yBot(zt) - 0.05, G.yG + tan(ta - 0.5) * dz, G.yG + tan(ta + 2) * dz);
    hard.push({ name: 'хвост', pos: [0, r2(yt), r2(zt)], soft: true });
    hard.push({ name: 'фюзеляж', pos: [0, r2(-s.R * hs - 0.12), -2] });
    const size = Math.max(s.L, b) / 37.6;
    const E = A.engine, tr = (s.thrust / 2) / E.Tmax;
    const dk = Math.max(0.7, Math.min(flapK, 1.15));
    return {
      id: s.id, name: s.name, short: s.short, role: s.role, blurb: s.blurb, kind: 'jet', price: s.price, real: s.real,
      mass: m, fuelMax: s.fuelMax, fuelStart: Math.round(s.fuelMax * 0.35 / 100) * 100,
      S, b, c,
      CL0, CLa, alphaStall: aS, CLpost: 1.0,
      CD0: a.CD0 || A.CD0, k: kInd,
      flaps: { deg: [0, 1, 2, 3, 4], label: ['0', '1', '2', '3', 'FULL'], dCL, dCD: A.flaps.dCD.map((x) => Math.round(x * dk * 1000) / 1000), dAlpha, dCm: A.flaps.dCm.slice(), vfe: [999, 230, 200, 185, 177], rate: 0.12 },
      gearFixed: false, gearDrag: 0.018, gearTime: 10,
      spoilers: { dCD: 0.045, groundDCL: -r2(0.75 * Math.min(1, flapK + 0.3)), groundDCD: 0.09 },
      Cm0: 0.0, Cma: A.Cma, Cmq: A.Cmq, CmDe: A.CmDe, CmTrim: A.CmTrim,
      Clb: A.Clb, Clp: A.Clp, Clr: A.Clr, ClDa: A.ClDa, ClDr: A.ClDr,
      Cnb: A.Cnb, Cnr: A.Cnr, Cnp: A.Cnp, CnDr: A.CnDr, CnDa: A.CnDa,
      CYb: A.CYb, CYdr: A.CYdr,
      I: [Math.round(A.I[0] * kIp), Math.round(A.I[1] * kIb), Math.round(A.I[2] * kIb)],
      propwash: 0, pFactor: 0,
      engine: { count: 2, Tmax: s.thrust / 2, idleN1: E.idleN1, togaN1: E.togaN1, n2Idle: E.n2Idle, fuelFlowMax: r2(E.fuelFlowMax * tr), fuelFlowIdle: Math.max(0.01, r2(E.fuelFlowIdle * tr)), reverse: E.reverse },
      gear: [
        { name: 'nose', pos: [0, G.yG, G.zNose], k: Math.round(1.6e6 * mr), c: Math.round(2.4e5 * mr), steer: 1 },
        { name: 'left', pos: [-s.gear.track / 2, G.yG, G.zMain], k: Math.round(3.4e6 * mr), c: Math.round(5.0e5 * mr), brake: 1 },
        { name: 'right', pos: [s.gear.track / 2, G.yG, G.zMain], k: Math.round(3.4e6 * mr), c: Math.round(5.0e5 * mr), brake: 1 },
      ],
      hard,
      eyePos: [-r2(Math.min(0.62, 0.3 * s.R)), r2(s.eye[0] * s.R * hs), r2(F.zN + s.eye[1])],
      chase: { dist: Math.round(62 * Math.pow(size, 0.9)), height: Math.round(13 * Math.pow(size, 0.9)) },
      v,
      gLimit: [2.5, -1.0], hardVs: 3.0, crashVs: 4.8,
      maxSteer: 70 * DEG, brakeMu: 0.5, ap: 'fcu', fbw: true,
      climbRate: s.climb || 2200,
    };
  }

  /* ----- Ан-2: биплан с хвостовым колесом -----
     Физика знает только схему «носовая стойка + две основные». Чтобы биплан стоял, как настоящий (нос задран на 9°),
     «носовая» точка стоит на оси видимых основных колёс, а две «основные» — невидимые опоры под фюзеляжем позади центра тяжести.
     Все видимые колёса лежат в той же плоскости земли. */
  const AN2_TILT = 9;
  const AN2_WHEEL = { z: -1.3, y: -1.95, x: 1.68, tailZ: 7.3 };
  const an2Ground = (z) => AN2_WHEEL.y + (z - AN2_WHEEL.z) * tan(AN2_TILT);
  function an2Def() {
    const m = 4800, kr = m / C.mass * 2.5, cr = m / C.mass * 1.6;   // стойки жёстче: меньше «приседание» при старте
    return {
      id: 'an2', name: 'Ан-2 «Кукурузник»', short: 'Ан-2', role: 'Биплан-трудяга', price: 400,
      blurb: 'Большой биплан с одним мотором в тысячу лошадиных сил. Летает медленно и низко, взлетает с любого поля и почти не умеет сваливаться. На земле стоит с задранным носом — у него колесо в хвосте.',
      real: { maker: 'ОКБ Антонова', country: 'СССР', year: 1947, seats: 12, rangeKm: 845, cruiseKmh: 190, lengthM: 12.4, spanM: 18.2, engines: 1, fact: 'Его строили больше 45 лет подряд. Ан-2 летает так медленно, что при сильном встречном ветре может висеть на месте, как воздушный змей.' },
      kind: 'prop', tailwheel: true,
      mass: m, fuelMax: 900, fuelStart: 500,
      S: 71.5, b: 18.2, c: 2.2,
      CL0: 0.36, CLa: 4.2, alphaStall: 17.5, CLpost: 0.95,
      CD0: 0.055, k: 0.07,
      flaps: { deg: [0, 15, 30, 40], label: ['0°', '15°', '30°', '40°'], dCL: [0, 0.3, 0.5, 0.62], dCD: [0, 0.015, 0.04, 0.07], dAlpha: [0, -0.5, -1.0, -1.5], dCm: [0, 0.02, 0.03, 0.035], vfe: [999, 90, 80, 80], rate: 0.3 },
      gearFixed: true, gearDrag: 0,
      Cm0: 0.045, Cma: -1.2, Cmq: -16, CmDe: 0.33, CmTrim: 0.11,   // руль высоты мягче: полный штурвал на себя не сваливает
      Clb: -0.1, Clp: -0.47, Clr: 0.096, ClDa: 0.045, ClDr: 0.004,
      Cnb: 0.07, Cnr: -0.11, Cnp: -0.03, CnDr: 0.026, CnDa: -0.005,
      CYb: -0.35, CYdr: 0.05,
      I: [16200, 32000, 15500],
      propwash: 0.5, pFactor: 0.0035,
      engine: { count: 1, Pmax: 746000, Tstatic: 17000, idleRpm: 550, maxRpm: 2200, fuelFlowMax: 0.055 },
      gear: [
        { name: 'nose', pos: [0, r2(an2Ground(AN2_WHEEL.z)), AN2_WHEEL.z], k: Math.round(52000 * kr), c: Math.round(5200 * cr), steer: 1 },
        { name: 'left', pos: [-AN2_WHEEL.x, r2(an2Ground(0.5)), 0.5], k: Math.round(52000 * kr), c: Math.round(5200 * cr), brake: 1 },
        { name: 'right', pos: [AN2_WHEEL.x, r2(an2Ground(0.5)), 0.5], k: Math.round(52000 * kr), c: Math.round(5200 * cr), brake: 1 },
      ],
      hard: [
        { name: 'левое крыло', pos: [-7.1, -0.4, 0.4] }, { name: 'правое крыло', pos: [7.1, -0.4, 0.4] },
        { name: 'левое верхнее крыло', pos: [-9.05, 1.75, 0.1] }, { name: 'правое верхнее крыло', pos: [9.05, 1.75, 0.1] },
        { name: 'хвост', pos: [0, 0.05, 7.4], soft: true },
        { name: 'винт', pos: [0, -1.45, -3.75] },
        { name: 'фюзеляж', pos: [0, -1.3, -0.4] },
      ],
      eyePos: [-0.42, 1.0, -2.05],
      chase: { dist: 26, height: 6.5 },
      v: { s0: 43, s1: 50, r: 50, x: 55, y: 65, app: 60, cruise: 100, fe: 80, no: 120, ne: 150 },
      gLimit: [3.8, -1.5], hardVs: 2.8, crashVs: 4.8,
      maxSteer: 30 * DEG, brakeMu: 0.5, ap: 'kap140', climbRate: 600,
    };
  }

  /* ----- записываем в общий список ----- */
  Object.assign(AIRCRAFT.c172, { real: { maker: 'Cessna', country: 'США', year: 1955, seats: 4, rangeKm: 1185, cruiseKmh: 226, lengthM: 8.3, spanM: 11.0, engines: 1, fact: 'Самый массовый самолёт в истории: построено больше 44 тысяч. На нём учились летать пилоты почти во всех странах мира.' } });
  Object.assign(AIRCRAFT.a320, { real: { maker: 'Airbus', country: 'Европа', year: 1987, seats: 180, rangeKm: 6300, cruiseKmh: 830, lengthM: 37.6, spanM: 35.8, engines: 2, fact: 'Первый пассажирский лайнер, которым управляют боковой ручкой, как джойстиком: команды пилота идут к рулям по проводам через компьютеры.' } });
  AIRCRAFT.an2 = an2Def();
  for (const id of Object.keys(SPECS)) AIRCRAFT[id] = jetDef(SPECS[id]);
  const ORDER = ['c172', 'shmel', 'an2', 'strizh', 'yak40', 'tu134', 'a320', 'yak42', 'ssj100', 'kometa', 'tu154', 'b737', 'tu204', 'il76', 'a330', 'il96', 'b747', 'concorde', 'a380'];
  for (const id of AIRCRAFT_ORDER) if (!ORDER.includes(id)) ORDER.push(id);
  AIRCRAFT_ORDER.length = 0;
  for (const id of ORDER) if (AIRCRAFT[id]) AIRCRAFT_ORDER.push(id);

  /* Самолёт с хвостовым колесом (Ан-2): его «носовая» точка стоит на оси основных колёс, поэтому её первое касание
     земли — это настоящая посадка на основные колёса. Физика засчитывает касание только по основным точкам,
     поэтому для таких самолётов дописываем его здесь (сам flight.js не меняется). */
  if (window.Aircraft && !window.Aircraft.prototype.fleetGround) {
    const P = window.Aircraft.prototype, ground = P.ground;
    P.fleetGround = true;
    P.ground = function (F, T, h, env) {
      const tw = this.def.tailwheel, was = tw && this.gearContact[0];
      ground.call(this, F, T, h, env);
      if (tw && !was && this.gearContact[0] && !this.wasOnGround && !this.touchdown && !this.crashed && !this.ditched) {
        this.touchdown = { vs: -this.v.y, t: this.time, x: this.p.x, z: this.p.z, ias: this.ias, pitch: this.pitch, roll: this.roll, beta: this.beta, vsWheel: -this.v.y };
      }
    };
  }

  window.Fleet = { SPECS, NEW: ['an2'].concat(Object.keys(SPECS)), fusShape, wingShape, layout, enginePods };

  /* ======================= 4. 3D-модели ======================= */
  if (typeof THREE === 'undefined' || !window.ModelKit || typeof document === 'undefined') return;
  const K = window.ModelKit, M = K.M;
  const colOf = (x, alt) => (x === 'rainbow' ? (alt || '#5e35b1') : x);

  /* крыло/оперение по сечениям: [{x, le, ch, y, t}], правая сторона. Гладкая оболочка + законцовка. */
  function loft(secs, o = {}) {
    const prof = [[0, 0], [0.025, 0.42], [0.09, 0.76], [0.28, 1], [0.55, 0.8], [0.8, 0.42], [1, 0.06]];
    const kt = o.sym ? 0.5 : 0.6, kb = o.sym ? 0.5 : 0.4;
    const n = prof.length, m = 2 * n - 2;
    const ring = [];
    for (let i = 0; i < n; i++) ring.push([prof[i][0], prof[i][1] * kt]);
    for (let i = n - 2; i >= 1; i--) ring.push([prof[i][0], -prof[i][1] * kb]);
    const pos = [], uv = [], idx = [];
    const xMax = secs[secs.length - 1].x || 1;
    let zMin = Infinity, zMax = -Infinity;
    for (const q of secs) { zMin = Math.min(zMin, q.le); zMax = Math.max(zMax, q.le + q.ch); }
    const put = (q, j) => { const [c, t] = ring[j]; const z = q.le + c * q.ch; pos.push(q.x, (q.y || 0) + t * q.t, z); uv.push(clamp(q.x / xMax, 0, 1), (z - zMin) / (zMax - zMin || 1)); };
    secs.forEach((q) => { for (let j = 0; j < m; j++) put(q, j); });
    for (let s = 0; s < secs.length - 1; s++) for (let j = 0; j < m; j++) {
      const a = s * m + j, b = s * m + (j + 1) % m, c = (s + 1) * m + (j + 1) % m, d = (s + 1) * m + j;
      idx.push(a, b, c, a, c, d);
    }
    // законцовка (свои вершины — плоская грань)
    const last = secs[secs.length - 1], base = pos.length / 3;
    for (let j = 0; j < m; j++) put(last, j);
    pos.push(last.x, last.y || 0, last.le + last.ch * 0.5); uv.push(1, 0.5);
    const ctr = base + m;
    for (let j = 0; j < m; j++) idx.push(ctr, base + j, base + (j + 1) % m);
    if (o.rootCap) {
      const first = secs[0], b0 = pos.length / 3;
      for (let j = 0; j < m; j++) put(first, j);
      pos.push(first.x, first.y || 0, first.le + first.ch * 0.5); uv.push(0, 0.5);
      for (let j = 0; j < m; j++) idx.push(b0 + m, b0 + (j + 1) % m, b0 + j);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
  const mirrorX = (mesh) => { const m = mesh.clone(); m.scale.x *= -1; m.position.x *= -1; m.rotation.y *= -1; m.rotation.z *= -1; return m; };

  /* шов оболочки вращения: усредняем нормали первого и последнего меридиана */
  function fixSeam(mesh, seg) {
    const na = mesh.geometry.attributes.normal, n = na.count / (seg + 1);
    for (let j = 0; j < n; j++) {
      const a = j, b = seg * n + j;
      const x = na.getX(a) + na.getX(b), y = na.getY(a) + na.getY(b), z = na.getZ(a) + na.getZ(b), l = Math.hypot(x, y, z) || 1;
      na.setXYZ(a, x / l, y / l, z / l); na.setXYZ(b, x / l, y / l, z / l);
    }
    na.needsUpdate = true;
  }
  /* тело вращения вдоль оси Z: pts = [[z, r], ...] */
  function spin(pts, seg, mat) {
    const arr = pts.slice().sort((a, b) => b[0] - a[0]).map(([z, r]) => new THREE.Vector2(Math.max(r, 0.001), -z));
    const g = new THREE.LatheGeometry(arr, seg);
    g.rotateX(-Math.PI / 2);
    return new THREE.Mesh(g, mat);
  }

  /* общая (кэшируемая) текстура вентилятора двигателя */
  let FAN_TEX = null;
  function fanTexture() {
    if (FAN_TEX) return FAN_TEX;
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#0c0e11'; g.fillRect(0, 0, 256, 256);
    g.translate(128, 128);
    for (let i = 0; i < 22; i++) {
      g.rotate(Math.PI * 2 / 22);
      const gr = g.createLinearGradient(-8, 0, 12, 0); gr.addColorStop(0, '#2b3036'); gr.addColorStop(0.5, '#8d949c'); gr.addColorStop(1, '#30353b');
      g.fillStyle = gr; g.beginPath(); g.moveTo(-3, -28); g.quadraticCurveTo(16, -80, 6, -126); g.lineTo(-10, -126); g.quadraticCurveTo(2, -80, -9, -28); g.closePath(); g.fill();
    }
    g.fillStyle = '#d7dbe0'; g.beginPath(); g.arc(0, 0, 34, 0, 7); g.fill();
    g.strokeStyle = '#30353b'; g.lineWidth = 5; g.beginPath(); g.arc(0, 0, 20, 0.4, 3.4); g.stroke();
    FAN_TEX = new THREE.CanvasTexture(c); FAN_TEX.encoding = THREE.sRGBEncoding; FAN_TEX.userData = { shared: true };
    return FAN_TEX;
  }

  /* гондола двигателя; центр в начале координат, вход спереди (−Z). Возвращает { g, fan } */
  function nacelle(r, len, type, mats, flat) {
    const g = new THREE.Group();
    const L = len, f = -L / 2;
    const shell = type === 'hb'
      ? [[f, 0.86 * r], [f + 0.04 * L, 0.97 * r], [f + 0.2 * L, r], [f + 0.5 * L, r], [f + 0.72 * L, 0.9 * r], [f + 0.82 * L, 0.78 * r]]
      : [[f, 0.84 * r], [f + 0.03 * L, 0.96 * r], [f + 0.14 * L, r], [f + 0.74 * L, r], [f + 0.92 * L, 0.84 * r], [f + L, 0.72 * r]];
    const sh = spin(shell, 26, mats.nac); g.add(sh);
    if (flat) { const pa = sh.geometry.attributes.position; for (let i = 0; i < pa.count; i++) if (pa.getY(i) < 0) pa.setY(i, pa.getY(i) * flat); sh.geometry.computeVertexNormals(); }
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.9 * r, 0.075 * r, 8, 26), mats.metal); lip.position.z = f + 0.012 * L; if (flat) lip.scale.y = (1 + flat) / 2; g.add(lip);
    const fan = new THREE.Mesh(new THREE.CircleGeometry(0.87 * r, 26), mats.fan); fan.position.z = f + (type === 'hb' ? 0.1 : 0.07) * L; g.add(fan);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.24 * r, 0.42 * r, 14), mats.metal); cone.rotation.x = -Math.PI / 2; cone.position.z = fan.position.z - 0.2 * r; g.add(cone);
    if (type === 'hb') {
      const core = spin([[f + 0.72 * L, 0.6 * r], [f + 0.98 * L, 0.42 * r]], 18, mats.metal); g.add(core);
      const plug = new THREE.Mesh(new THREE.ConeGeometry(0.3 * r, 0.22 * L, 14), mats.dark); plug.rotation.x = Math.PI / 2; plug.position.z = f + 1.04 * L; g.add(plug);
      const back = new THREE.Mesh(new THREE.RingGeometry(0.55 * r, 0.8 * r, 22), mats.dark); back.position.z = f + 0.815 * L; g.add(back);
    } else {
      const noz = new THREE.Mesh(new THREE.CircleGeometry(0.7 * r, 20), mats.dark); noz.position.z = f + L - 0.02; g.add(noz);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.71 * r, 0.04 * r, 6, 20), mats.metal); rim.position.z = f + L; g.add(rim);
    }
    return { g, fan };
  }

  /* стойка шасси: начало — точка крепления, колёса внизу на глубине len (центр колёс) */
  function gearLeg(len, wr, bogie, mats) {
    const g = new THREE.Group();
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(wr * 0.2, wr * 0.24, len, 8), mats.grey); leg.position.y = -len / 2; g.add(leg);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(wr * 0.3, wr * 0.3, len * 0.35, 8), mats.grey); top.position.y = -len * 0.175; g.add(top);
    const ww = wr * 0.58, rows = bogie >= 6 ? [-2.25 * wr, 0, 2.25 * wr] : bogie >= 4 ? [-1.12 * wr, 1.12 * wr] : [0];
    if (rows.length > 1) { const beam = new THREE.Mesh(new THREE.BoxGeometry(wr * 0.3, wr * 0.3, (rows[rows.length - 1] - rows[0]) + wr * 0.4), mats.grey); beam.position.y = -len; g.add(beam); }
    const xs = bogie === 1 ? [0] : [-ww * 0.72, ww * 0.72];
    if (bogie !== 1) { const ax = new THREE.Mesh(new THREE.CylinderGeometry(wr * 0.14, wr * 0.14, ww * 1.5, 6), mats.grey); ax.rotation.z = Math.PI / 2; ax.position.y = -len; g.add(ax); }
    for (const z of rows) for (const x of xs) {
      const wh = new THREE.Mesh(mats.wheelGeo(wr, ww), mats.rubber); wh.position.set(x, -len, z); g.add(wh);
      const hub = new THREE.Mesh(mats.hubGeo(wr * 0.45, ww * 1.04), mats.grey); hub.position.copy(wh.position); g.add(hub);
    }
    return g;
  }
  function gearMats() {
    const cache = {};
    const cyl = (r, w, seg) => { const k = r.toFixed(3) + '_' + w.toFixed(3) + '_' + seg; if (!cache[k]) { cache[k] = new THREE.CylinderGeometry(r, r, w, seg); cache[k].rotateZ(Math.PI / 2); } return cache[k]; };
    return { grey: M({ color: 0x9aa0a6, roughness: 0.4, metalness: 0.6 }), rubber: M({ color: 0x151515, roughness: 0.9 }), wheelGeo: (r, w) => cyl(r, w, 20), hubGeo: (r, w) => cyl(r, w, 12) };
  }

  /* поверхность на задней кромке (закрылок, элерон, руль высоты): ось вращения — передняя кромка бруска */
  function teBox(at, xa, xb, cf, o, mat, side) {
    const A0 = at(xa), B0 = at(xb), xm = (xa + xb) / 2, Q = at(xm);
    const teA = A0.le + A0.ch, teB = B0.le + B0.ch, dx = xb - xa;
    const fc = cf * Q.ch, len = Math.hypot(dx, teB - teA);
    const geo = new THREE.BoxGeometry(len, o.th || Math.max(0.05, Q.t * 0.22), fc); geo.translate(0, 0, fc / 2);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(side * xm, Q.y + (o.up || 0) * Q.t, (teA + teB) / 2 - fc * (o.back === undefined ? 0.78 : o.back));
    mesh.rotation.y = -side * Math.atan2(teB - teA, dx);
    mesh.rotation.z = side * Math.atan2(B0.y - A0.y, dx);
    return mesh;
  }

  /* ---------- текстура фюзеляжа: раскраска, иллюминаторы, двери, кабина ---------- */
  function fleetLivery(s, skin) {
    const W = s.L > 44 ? 2048 : 1024, H = 512;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    const lv = s.livery || {}, classic = skin.id === 'classic';
    const Rh = s.R * (s.hs || 1), circ = 2 * Math.PI * Rh;
    const vOf = (h) => Math.acos(clamp(h / Rh, -1, 1)) / (2 * Math.PI);
    const X = (d) => W * (1 - d / s.L);          // d — метры от носа
    const pxM = W / s.L;
    const rows = s.win.rows.map((r) => Object.assign({ vv: r.v !== undefined ? r.v : vOf(r.h * s.R) }, r));
    const both = (fn) => { fn((v) => v * H); fn((v) => (1 - v) * H); };
    const band = (Y, v0, v1) => { const y0 = Y(v0), y1 = Y(v1); g.fillRect(0, Math.min(y0, y1), W, Math.abs(y1 - y0)); };
    if (classic && lv.style) {
      g.fillStyle = '#f4f5f7'; g.fillRect(0, 0, W, H);
      const vr = rows[0].vv;
      if (lv.style === 'soviet' || lv.style === 'retro') {
        const dv = 0.46 / circ;
        g.fillStyle = lv.belly || '#c9ced6'; g.fillRect(0, (vr + dv) * H, W, (1 - 2 * (vr + dv)) * H);
        both((Y) => { g.fillStyle = lv.main; band(Y, vr - dv, vr + dv); g.fillStyle = lv.accent; band(Y, vr + dv + 0.1 / circ, vr + dv + 0.22 / circ); });
      } else if (lv.style === 'modern') {
        g.fillStyle = '#e3e7ec'; g.fillRect(0, 0.37 * H, W, 0.26 * H);
        const xt = 0.2 * W, xb = 0.035 * W, dxa = 0.9 * pxM;
        g.fillStyle = lv.main; g.beginPath(); g.moveTo(0, 0); g.lineTo(xt, 0); g.quadraticCurveTo(xt * 0.75, H * 0.3, xb, H / 2); g.quadraticCurveTo(xt * 0.75, H * 0.7, xt, H); g.lineTo(0, H); g.closePath(); g.fill();
        g.strokeStyle = lv.accent; g.lineWidth = Math.max(8, 0.5 * pxM); g.beginPath(); g.moveTo(xt + dxa, 0); g.quadraticCurveTo(xt * 0.75 + dxa, H * 0.3, xb + dxa, H / 2); g.quadraticCurveTo(xt * 0.75 + dxa, H * 0.7, xt + dxa, H); g.stroke();
      } else if (lv.style === 'plain') {
        both((Y) => { g.fillStyle = lv.main; band(Y, vr + 0.3 / circ, vr + 0.42 / circ); });
      }
    } else {
      const p = document.createElement('canvas'); p.width = 1024; p.height = 512;
      const pg = p.getContext('2d');
      K.bandFill(pg, skin.body, 0, 0, 1024, 512);
      K.paintPattern(pg, 1024, 512, skin, [0.25, 0.75]);
      g.drawImage(p, 0, 0, W, H);
    }
    // иллюминаторы
    const rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); g.fill(); };
    const ww = Math.max(3, s.win.w * pxM), wh = Math.max(4, s.win.hgt / circ * H);
    const doors = s.win.doors || [];
    for (const r of rows) both((Y) => {
      for (let d = r.from; d <= r.to; d += s.win.pitch) {
        if (doors.some((q) => Math.abs(q - d) < 0.75)) continue;
        const x = X(d), y = Y(r.vv);
        g.fillStyle = 'rgba(225,232,240,0.9)'; rr(x - ww / 2 - 1.2, y - wh / 2 - 1.2, ww + 2.4, wh + 2.4, ww * 0.42);
        g.fillStyle = '#131c26'; rr(x - ww / 2, y - wh / 2, ww, wh, ww * 0.4);
      }
    });
    // двери
    g.strokeStyle = 'rgba(70,80,92,0.85)'; g.lineWidth = 2;
    const hr = rows[0].h !== undefined ? rows[0].h * s.R : 0;
    for (const d of doors) both((Y) => {
      const y0 = Y(vOf(Math.min(Rh * 0.93, hr + 0.75))), y1 = Y(vOf(hr - 1.05));
      g.strokeRect(X(d) - 0.42 * pxM, Math.min(y0, y1), 0.84 * pxM, Math.abs(y1 - y0));
      g.fillStyle = '#131c26'; rr(X(d) - ww * 0.4, Y(rows[0].vv) - wh * 0.35, ww * 0.8, wh * 0.7, ww * 0.3);
    });
    // остекление кабины: по три стекла на борт
    const ck = s.cock, k = ck.s, v0 = ck.v0 || 0;
    const panes = [
      [[0, 0.006], [0.82, 0.006], [1.0, 0.074], [0.14, 0.074]],
      [[0.22, 0.084], [1.08, 0.084], [1.24, 0.15], [0.46, 0.15]],
      [[0.56, 0.16], [1.32, 0.16], [1.4, 0.214], [0.86, 0.214]],
    ];
    const poly = (Y, pts) => { g.beginPath(); pts.forEach(([dz, v], i) => { const x = X(ck.z + dz * k), y = Y(v0 + v); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); g.fill(); };
    both((Y) => {
      g.fillStyle = '#0d151d';
      for (const p of panes) poly(Y, p);
      g.fillStyle = 'rgba(150,190,230,0.16)';
      for (const p of panes) poly(Y, [p[0], p[1], [p[1][0], (p[1][1] + p[2][1]) / 2], [p[0][0], (p[0][1] + p[3][1]) / 2]]);
    });
    // стеклянный нос штурмана
    if (s.glassNose) {
      both((Y) => {
        g.fillStyle = '#0d151d';
        const x0 = X(0.12), x1 = X(1.85), y0 = Y(0.19), y1 = Y(0.5);
        g.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
        g.strokeStyle = '#c9d2dc'; g.lineWidth = 2.5;
        for (const v of [0.27, 0.35, 0.43]) { g.beginPath(); g.moveTo(x0, Y(v)); g.lineTo(x1, Y(v)); g.stroke(); }
        for (const d of [0.7, 1.3]) { g.beginPath(); g.moveTo(X(d), y0); g.lineTo(X(d), y1); g.stroke(); }
      });
    }
    const tx = new THREE.CanvasTexture(c);
    tx.encoding = THREE.sRGBEncoding; tx.anisotropy = 4;
    tx.userData = { glow: K.glowMap(skin, 1024, 512, [0.25, 0.75]) };
    return tx;
  }

  /* цвета деталей для выбранной раскраски */
  function palette(s, skin) {
    const lv = s.livery || {}, classic = skin.id === 'classic' && !!lv.style;
    const metal = !!skin.metal;
    const P = {};
    P.classic = classic;
    P.wing = classic ? M({ color: 0xd6dade, roughness: 0.38, metalness: 0.3 }) : K.wingMat(skin);
    const tailCol = classic ? (lv.style === 'soviet' || lv.style === 'plain' ? '#f4f5f7' : lv.main) : colOf(skin.tail);
    P.tail = M({ color: tailCol, roughness: metal ? 0.25 : 0.35, metalness: metal ? 0.75 : 0.12 });
    P.accentCol = classic ? lv.accent : colOf(skin.accent, '#ffffff');
    P.mainCol = classic ? lv.main : colOf(skin.main);
    P.bodyCol = classic ? '#f4f5f7' : colOf(skin.body);
    const nacCol = classic ? (lv.style === 'modern' ? lv.main : lv.style === 'soviet' ? '#c2c7ce' : '#eceef1') : colOf(skin.wing || skin.body);
    P.nac = M({ color: nacCol, roughness: 0.3, metalness: metal ? 0.75 : (classic && lv.style === 'soviet' ? 0.5 : 0.25), side: THREE.DoubleSide });
    P.belly = M({ color: classic ? (lv.belly || '#e3e7ec') : colOf(skin.body), roughness: 0.4, metalness: metal ? 0.7 : 0.15 });
    P.tip = M({ color: classic ? lv.main : colOf(skin.tail), roughness: 0.35 });
    P.metal = M({ color: 0xc9ced4, roughness: 0.25, metalness: 0.85 });
    P.dark = M({ color: 0x15171a, roughness: 0.6, metalness: 0.3, side: THREE.DoubleSide });
    P.fan = new THREE.MeshStandardMaterial({ map: fanTexture(), roughness: 0.5, metalness: 0.4, side: THREE.DoubleSide });
    return P;
  }

  function addLights(root, parts, o) {
    const L = (c, x, y, z, sz) => { const sp = K.lightSprite(c, sz); sp.position.set(x, y, z); root.add(sp); return sp; };
    const k = o.k;
    parts.navL = L(0xff2a1a, -o.tip[0], o.tip[1], o.tip[2], 1.2 * k); parts.navR = L(0x22ff55, o.tip[0], o.tip[1], o.tip[2], 1.2 * k);
    parts.navT = L(0xffffff, 0, o.tail[1], o.tail[2], 0.8 * k);
    parts.beacon = L(0xff2020, 0, o.top[1], o.top[2], 1.4 * k); parts.beacon2 = L(0xff2020, 0, o.bot[1], o.bot[2], 1.4 * k);
    parts.strobeL = L(0xffffff, -o.tip[0], o.tip[1], o.tip[2] + 0.3, 3 * k); parts.strobeR = L(0xffffff, o.tip[0], o.tip[1], o.tip[2] + 0.3, 3 * k);
    parts.strobeT = L(0xffffff, 0, o.tail[1], o.tail[2] + 0.2, 2 * k);
    parts.land = L(0xfff3d0, -o.land[0], o.land[1], o.land[2], 2.4 * k); parts.land2 = L(0xfff3d0, o.land[0], o.land[1], o.land[2], 2.4 * k);
  }

  /* ---------- параметрический лайнер ---------- */
  function buildAirliner(s, opts = {}) {
    const root = new THREE.Group(), parts = {};
    const skin = K.skinOf(opts.skin);
    const F = fusShape(s), W = wingShape(s), G = layout(s), P = palette(s, skin), GM = gearMats();
    const R = s.R, hs = F.hs, lv = s.livery || {};
    const sizeK = Math.max(s.L, s.b) / 37.6;
    // фюзеляж из двух половин (при аварии разламывается)
    const body = K.liveryMat(s.id, skin, { roughness: 0.3, metalness: skin.metal ? 0.75 : 0.15 });
    const SEG = 36;
    const [fusB, fus] = K.splitLathe(F.profile, -(W.z0 + W.secs[0].ch * 0.5), SEG, body, F.modify);
    for (const f of [fus, fusB]) { fixSeam(f, SEG); root.add(f); }
    parts.eyeHide = [fus, fusB];

    // крыло
    const wR = new THREE.Mesh(loft(W.secs), P.wing); wR.position.set(0, W.y0, W.z0); root.add(wR);
    const wL = mirrorX(wR); root.add(wL);
    parts.wings = [wR, wL];
    const tip = W.at(W.half);
    // законцовки
    const wl = s.wing.winglet;
    if (wl) {
      const h = s.wing.wl || 2, ct = tip.ch;
      const mk = (hh, cant, down) => {
        const geo = loft([{ x: 0, le: 0, ch: ct, y: 0, t: ct * 0.1 }, { x: hh * 0.35, le: hh * 0.3, ch: ct * 0.78, y: 0, t: ct * 0.08 }, { x: hh, le: hh * 0.95, ch: ct * 0.34, y: 0, t: ct * 0.05 }], { sym: true, rootCap: true });
        const m = new THREE.Mesh(geo, P.tip); m.rotation.z = (down ? -1 : 1) * cant; m.position.set(W.half - 0.04, tip.y, tip.le); return m;
      };
      const list = wl === 'fence' ? [mk(h * 0.62, 1.35), mk(h * 0.5, 1.35, true)] : wl === 'canted' ? [mk(h, 1.05)] : [mk(h, 1.38)];
      for (const m of list) { root.add(m); root.add(mirrorX(m)); }
    }
    // обтекатель стыка крыла с фюзеляжем
    if (s.wing.y < 0) {
      const fair = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), P.belly);
      fair.scale.set(R * 1.04, R * hs * 0.42, W.secs[0].ch * 0.82); fair.position.set(0, -R * hs * 0.7, W.z0 + W.secs[0].ch * 0.52); root.add(fair);
    } else {
      const fair = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), M({ color: P.bodyCol, roughness: 0.35 }));
      fair.scale.set(R * 0.85, R * hs * 0.36, W.secs[0].ch * 0.78); fair.position.set(0, R * hs * 0.86, W.z0 + W.secs[0].ch * 0.5); root.add(fair);
    }
    // механизация крыла
    const xk = s.wing.kink ? s.wing.kink[0] * W.half : W.half * 0.36, x0 = R * 1.02 + 0.15, xe = W.half;
    for (const side of [1, -1]) {
      const sfx = side > 0 ? 'R' : 'L';
      parts['f' + sfx] = teBox(W.at, x0, xk - 0.15, 0.2, { back: 0.72 }, P.wing, side);
      parts['f' + sfx + '2'] = teBox(W.at, xk + 0.15, xe * 0.72, 0.24, { back: 0.74 }, P.wing, side);
      parts['a' + sfx] = teBox(W.at, xe * 0.75, xe * 0.95, 0.26, { back: 0.78 }, P.wing, side);
      parts['sp' + sfx] = teBox(W.at, xk + 0.3, xe * 0.68, 0.13, { back: 2.9, up: 0.5, th: 0.05 }, P.wing, side);
      root.add(parts['f' + sfx], parts['f' + sfx + '2'], parts['a' + sfx], parts['sp' + sfx]);
    }
    // гондолы шасси на крыле (Ту-134, Ту-154)
    const yG = G.yG, track = s.gear.track;
    if (s.gear.pods) {
      const q = W.at(track / 2), len = q.ch * 0.95, pr = s.gear.wheelR * (s.gear.bogie >= 6 ? 1.55 : 1.4);
      for (const sd of [1, -1]) {
        const pod = spin([[-0.5 * len, 0.02], [-0.42 * len, 0.55 * pr], [-0.2 * len, pr], [0.1 * len, pr], [0.38 * len, 0.6 * pr], [0.5 * len, 0.03]], 16, P.wing);
        pod.position.set(sd * track / 2, q.y - q.t * 0.15, q.le + q.ch * 0.82); root.add(pod);
      }
    }
    if (s.gear.fuselage) {
      for (const sd of [1, -1]) {
        const bl = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), P.belly);
        bl.scale.set(R * 0.42, R * 0.5, s.gear.wheelR * 9); bl.position.set(sd * (track / 2 - 0.15), -R * 0.62, G.zMain); root.add(bl);
      }
    }

    // двигатели
    parts.fans = [];
    for (const p of enginePods(s)) for (const sd of [-1, 1]) {
      const n = nacelle(p.r, p.len, p.type, P, s.eng.flat);
      n.g.position.set(sd * p.x, p.y, p.z); root.add(n.g); parts.fans.push(n.fan);
      if (p.pod) {
        const xin = F.rAt(p.z) * 0.8, wdt = p.x - xin - p.r * 0.7;
        const st = new THREE.Mesh(new THREE.BoxGeometry(wdt, p.r * 0.34, p.len * 0.5), P.nac); st.position.set(sd * (xin + wdt / 2), p.y, p.z + p.len * 0.03); root.add(st);
      } else {
        // пилон: от гондолы к нижней поверхности крыла
        const zA = p.z - p.len * 0.15, zB = p.le + p.ch * 0.3, yLo = p.y + p.r * 0.5, hgt = Math.max(0.2, p.wingY + 0.05 - yLo);
        const py = new THREE.Mesh(new THREE.BoxGeometry(p.r * 0.3, hgt, zB - zA), P.nac);
        py.position.set(sd * p.x, yLo + hgt / 2, (zA + zB) / 2); root.add(py);
      }
    }

    // киль
    const fn = s.fin;
    const zFinRootTE = F.zT - fn.back, zFin = zFinRootTE - fn.cr;
    const yFin = Math.min(F.yTop(zFin + fn.cr * 0.35), F.yTop(zFinRootTE)) - 0.35;
    const fg = loft([{ x: 0, le: 0, ch: fn.cr, y: 0, t: fn.cr * 0.1 }, { x: fn.h, le: tan(fn.sweep) * fn.h, ch: fn.ct, y: 0, t: fn.ct * 0.1 }], { sym: true }); fg.rotateZ(Math.PI / 2);
    const fin = new THREE.Mesh(fg, P.tail); fin.position.set(0, yFin, zFin); root.add(fin);
    if (fn.dorsal) {
      const dg = loft([{ x: 0, le: 0, ch: fn.cr, y: 0, t: 0.3 }, { x: fn.h * 0.28, le: fn.cr * 0.95, ch: 0.3, y: 0, t: 0.1 }], { sym: true }); dg.rotateZ(Math.PI / 2);
      const dm = new THREE.Mesh(dg, P.tail); dm.position.set(0, yFin + 0.1, zFin - fn.cr * 0.72); root.add(dm);
    }
    const tipLE = zFin + tan(fn.sweep) * fn.h, dTE = (tipLE + fn.ct) - (zFin + fn.cr);
    const tau = Math.atan2(dTE, fn.h);
    const cm = (fn.cr + fn.ct) / 2, rc = cm * 0.3, rh = fn.h * (s.ttail ? 0.8 : 0.86), ry0 = fn.h * 0.07;
    const rgeo = new THREE.BoxGeometry(Math.max(0.1, cm * 0.035), rh, rc); rgeo.translate(0, rh / 2, rc / 2);
    const rud = new THREE.Mesh(rgeo, P.tail);
    rud.position.set(0, yFin + ry0, zFin + fn.cr + dTE * (ry0 / fn.h) - rc * 0.8); rud.rotation.x = tau; root.add(rud);
    parts.rud = rud;
    if (P.classic && lv.style === 'soviet') {
      // флажок и полоса на киле
      const chAt = (f) => fn.cr + (fn.ct - fn.cr) * f, leAt = (f) => zFin + tan(fn.sweep) * fn.h * f;
      const fw = fn.ct * 0.42, fh = fw * 0.55;
      const flag = new THREE.Mesh(new THREE.BoxGeometry(chAt(0.62) * 0.105 + 0.02, fh, fw), M({ color: lv.accent, roughness: 0.5 })); flag.position.set(0, yFin + fn.h * 0.62, leAt(0.62) + chAt(0.62) * 0.3 + fw / 2); root.add(flag);
      const band = new THREE.Mesh(new THREE.BoxGeometry(chAt(0.2) * 0.105 + 0.02, fn.h * 0.045, chAt(0.2) * 0.42), M({ color: lv.main, roughness: 0.5 })); band.position.set(0, yFin + fn.h * 0.2, leAt(0.2) + chAt(0.2) * 0.33); root.add(band);
    }
    // средний двигатель в основании киля (Ту-154, Як-42, Як-40)
    if (s.eng.center) {
      const r = s.eng.r * 1.05, len = r * 5.2;
      const zc = zFin + fn.cr * 0.12, yc = F.yTop(zc) + r * 0.72;
      const duct = spin([[-len * 0.5, 0.84 * r], [-len * 0.46, 0.97 * r], [-len * 0.3, r], [0, r], [len * 0.3, 0.8 * r], [len * 0.5, 0.35 * r]], 22, P.nac);
      duct.position.set(0, yc, zc); root.add(duct);
      const fan = new THREE.Mesh(new THREE.CircleGeometry(0.86 * r, 22), P.fan); fan.position.set(0, yc, zc - len * 0.44); root.add(fan); parts.fans.push(fan);
      const lip = new THREE.Mesh(new THREE.TorusGeometry(0.9 * r, 0.07 * r, 8, 22), P.metal); lip.position.set(0, yc, zc - len * 0.49); root.add(lip);
      const ze = F.zT, re = R * (s.tail.end || 0.2) * 1.02;
      const noz = new THREE.Mesh(new THREE.CylinderGeometry(re, re * 1.04, 0.5, 20, 1, true), M({ color: 0xc9ced4, roughness: 0.25, metalness: 0.85, side: THREE.DoubleSide })); noz.rotation.x = Math.PI / 2; noz.position.set(0, F.yC(ze), ze + 0.1); root.add(noz);
      const hole = new THREE.Mesh(new THREE.CircleGeometry(re * 0.96, 20), P.dark); hole.position.set(0, F.yC(ze), ze + 0.3); root.add(hole);
    }
    // стабилизатор и рули высоты
    const h = s.hstab;
    let hy, hz;
    if (s.ttail) { hy = yFin + fn.h - 0.12; hz = tipLE - h.cr * 0.12; }
    else { hz = F.zT - (h.back || 1.2) - h.cr; hy = F.yC(hz + h.cr * 0.5) + 0.25 * F.rAt(hz + h.cr * 0.5) * hs; }
    const hsecs = [{ x: 0, le: 0, ch: h.cr, y: 0, t: h.cr * 0.1 }, { x: h.half, le: tan(h.sweep) * h.half, ch: h.ct, y: tan(h.dih || 0) * h.half, t: h.ct * 0.09 }];
    const hm = new THREE.Mesh(loft(hsecs, { sym: true }), P.wing); hm.position.set(0, hy, hz); root.add(hm); root.add(mirrorX(hm));
    const hat = (x) => { const t = clamp(x / h.half, 0, 1); return { le: hz + tan(h.sweep) * h.half * t, ch: lerp(h.cr, h.ct, t), y: hy + tan(h.dih || 0) * h.half * t, t: lerp(h.cr, h.ct, t) * 0.1 }; };
    const xi = s.ttail ? 0.25 : F.rAt(hz + h.cr) * 0.9 + 0.2;
    parts.elR = teBox(hat, xi, h.half * 0.96, 0.3, { back: 0.8 }, P.wing, 1); parts.elL = teBox(hat, xi, h.half * 0.96, 0.3, { back: 0.8 }, P.wing, -1);
    root.add(parts.elR, parts.elL);
    if (s.ttail) {
      const bl = spin([[-h.cr * 0.42, 0.02], [-h.cr * 0.25, h.cr * 0.085], [h.cr * 0.3, h.cr * 0.1], [h.cr * 0.95, h.cr * 0.05], [h.cr * 1.15, 0.02]], 12, P.tail);
      bl.position.set(0, hy, hz + h.cr * 0.1); root.add(bl);
    }

    // шасси
    const gear = s.gear, wr = gear.wheelR;
    for (const sd of [-1, 1]) {
      const g = new THREE.Group();
      const q = W.at(track / 2);
      const yA = gear.fuselage ? -R * hs * 0.55 : q.y - q.t * 0.3;
      g.position.set(sd * track / 2, yA, G.zMain);
      g.add(gearLeg(yA - (yG + wr), wr, gear.bogie, GM));
      if (gear.body && !(gear.body === 'center' && sd > 0)) {
        // дополнительные стойки под фюзеляжем (747, A380, Ил-96)
        const yB = -R * hs * 0.82, bx = gear.body === 'center' ? 0 : 1.95, bz = gear.body === 'center' ? 0.2 : wr * 4.6;
        const leg = gearLeg(yB - (yG + wr), wr, gear.body === 'pair6' ? 6 : 4, GM);
        leg.position.set(sd * bx - sd * track / 2, yB - yA, bz); g.add(leg);
      }
      root.add(g); parts['gear' + (sd < 0 ? 'L' : 'R')] = g;
    }
    const ng = new THREE.Group();
    const yN = F.yBot(G.zNose) + 0.25;
    ng.position.set(0, yN, G.zNose);
    ng.add(gearLeg(yN - (yG + gear.noseR), gear.noseR, gear.noseN === 1 ? 1 : 2, GM));
    root.add(ng); parts.gearN = ng;

    // обтекатель радара под стеклянным носом
    if (s.glassNose) {
      const rd = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), M({ color: 0x8e959d, roughness: 0.5 }));
      const zr = F.zN + s.nose.len * 0.62; rd.scale.set(R * 0.42, R * 0.3, R * 0.95); rd.position.set(0, F.yBot(zr) + R * 0.1, zr); root.add(rd);
    }

    addLights(root, parts, {
      k: Math.max(0.7, sizeK), tip: [s.b / 2, tip.y + 0.1, tip.le + tip.ch * 0.4], tail: [0, F.yC(F.zT) + 0.2, F.zT + 0.4],
      top: [0, F.yTop(0) + 0.25, 0], bot: [0, F.yBot(2) - 0.2, 2], land: [R * 1.15, W.y0, W.z0 + 0.3],
    });
    return { root, parts, kind: s.id };
  }

  /* ---------- Конкорд ---------- */
  function buildConcorde(s, opts = {}) {
    const root = new THREE.Group(), parts = {};
    const skin = K.skinOf(opts.skin);
    const F = fusShape(s), W = wingShape(s), G = layout(s), P = palette(s, skin), GM = gearMats();
    const yG = G.yG;
    const body = K.liveryMat(s.id, skin, { roughness: 0.28, metalness: skin.metal ? 0.75 : 0.15 });
    const SEG = 28;
    const [fusB, fus] = K.splitLathe(F.profile, -(W.z0 + 18), SEG, body, F.modify);
    for (const f of [fus, fusB]) { fixSeam(f, SEG); root.add(f); }
    parts.eyeHide = [fus, fusB];
    // треугольное крыло
    const wR = new THREE.Mesh(loft(W.secs), P.wing); wR.position.set(0, W.y0, W.z0); root.add(wR); root.add(mirrorX(wR));
    // элевоны: внутренние работают как закрылки, средние — руль высоты, внешние — элероны
    for (const side of [1, -1]) {
      const sfx = side > 0 ? 'R' : 'L';
      parts['f' + sfx] = teBox(W.at, 1.9, 5.6, 0.085, { back: 0.8, th: 0.12 }, P.wing, side);
      parts['el' + sfx] = teBox(W.at, 5.8, 8.8, 0.16, { back: 0.82, th: 0.1 }, P.wing, side);
      parts['a' + sfx] = teBox(W.at, 9.0, 12.4, 0.3, { back: 0.82, th: 0.1 }, P.wing, side);
      root.add(parts['f' + sfx], parts['a' + sfx], parts['el' + sfx]);
    }
    // двигатели: две сдвоенные коробки под крылом
    parts.fans = []; parts.flames = []; parts.flameBase = [];
    const te = W.z0 + 36, bw = 2.9, bh = 1.45, bl = s.eng.len;
    for (const sd of [-1, 1]) {
      const q = W.at(4.9), by = q.y - q.t * 0.3 - bh / 2;
      const box = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bl), P.nac); box.position.set(sd * 4.9, by, te - bl / 2 + 0.9); root.add(box);
      const inl = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.92, bh * 0.82, 0.1), P.dark); inl.position.set(sd * 4.9, by, te - bl + 0.88); root.add(inl);
      const div = new THREE.Mesh(new THREE.BoxGeometry(0.12, bh, 2.2), P.nac); div.position.set(sd * 4.9, by, te - bl + 0.4); root.add(div);
      for (const dx of [-0.72, 0.72]) {
        const noz = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.66, 1.3, 18, 1, true), M({ color: 0xb9bec5, roughness: 0.3, metalness: 0.85, side: THREE.DoubleSide })); noz.rotation.x = Math.PI / 2; noz.position.set(sd * 4.9 + dx, by, te + 1.5); root.add(noz);
        const hole = new THREE.Mesh(new THREE.CircleGeometry(0.58, 18), P.dark); hole.position.set(sd * 4.9 + dx, by, te + 1.9); root.add(hole);
        const fl = K.flame(0xffa040, 2.6); fl.position.set(sd * 4.9 + dx, by, te + 2.9); fl.visible = false; root.add(fl);
        parts.flames.push(fl); parts.flameBase.push(2.6);
      }
    }
    // киль
    const fn = s.fin, zFin = F.zT - fn.back - fn.cr, yFin = F.yTop(zFin + fn.cr * 0.5) - 0.3;
    const fg = loft([{ x: 0, le: 0, ch: fn.cr, y: 0, t: fn.cr * 0.035 }, { x: fn.h, le: tan(fn.sweep) * fn.h, ch: fn.ct, y: 0, t: fn.ct * 0.05 }], { sym: true }); fg.rotateZ(Math.PI / 2);
    const fin = new THREE.Mesh(fg, P.tail); fin.position.set(0, yFin, zFin); root.add(fin);
    const tipLE = zFin + tan(fn.sweep) * fn.h, dTE = (tipLE + fn.ct) - (zFin + fn.cr), tau = Math.atan2(dTE, fn.h);
    const rc = 1.9, rh = fn.h * 0.8;
    const rgeo = new THREE.BoxGeometry(0.16, rh, rc); rgeo.translate(0, rh / 2, rc / 2);
    const rud = new THREE.Mesh(rgeo, P.classic ? M({ color: s.livery.main, roughness: 0.4 }) : P.tail); rud.position.set(0, yFin + fn.h * 0.08, zFin + fn.cr - rc * 0.8); rud.rotation.x = tau; root.add(rud);
    parts.rud = rud;
    if (P.classic) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.42, fn.h * 0.1, fn.cr * 0.5), M({ color: s.livery.accent, roughness: 0.5 })); st.position.set(0, yFin + fn.h * 0.45, zFin + tan(fn.sweep) * fn.h * 0.45 + fn.cr * 0.33); root.add(st); }
    // шасси
    for (const sd of [-1, 1]) {
      const g = new THREE.Group(); const q = W.at(s.gear.track / 2), yA = q.y - q.t * 0.3;
      g.position.set(sd * s.gear.track / 2, yA, G.zMain); g.add(gearLeg(yA - (yG + s.gear.wheelR), s.gear.wheelR, 4, GM));
      root.add(g); parts['gear' + (sd < 0 ? 'L' : 'R')] = g;
    }
    const ng = new THREE.Group(), yN = F.yBot(G.zNose) + 0.2;
    ng.position.set(0, yN, G.zNose); ng.add(gearLeg(yN - (yG + s.gear.noseR), s.gear.noseR, 2, GM)); root.add(ng); parts.gearN = ng;
    const tip = W.at(W.half);
    addLights(root, parts, { k: 1.2, tip: [W.half, tip.y + 0.05, tip.le + 1], tail: [0, F.yC(F.zT) + 0.1, F.zT + 0.3], top: [0, F.yTop(0) + 0.2, 0], bot: [0, F.yBot(2) - 0.2, 2], land: [1.6, W.y0 - 0.2, G.zNose + 2] });
    return { root, parts, kind: s.id };
  }

  /* ---------- Ан-2 ---------- */
  function buildAn2(opts = {}) {
    const root = new THREE.Group(), parts = {};
    const skin = K.skinOf(opts.skin), classic = skin.id === 'classic';
    const mainCol = classic ? '#1b4fa0' : colOf(skin.main), tailCol = classic ? '#f4f5f7' : colOf(skin.tail);
    const body = K.liveryMat('an2', skin, { roughness: 0.4 });
    const R = 0.95, SX = 0.95, SY = 1.16;
    const PR = [[-2.95, 0.74], [-2.3, 0.9], [-1.2, 0.95], [1.6, 0.95], [4.0, 0.72], [6.4, 0.42], [8.2, 0.17], [8.5, 0.03]];
    const rAt = (z) => { for (let i = 1; i < PR.length; i++) if (z <= PR[i][0]) return lerp(PR[i - 1][1], PR[i][1], clamp((z - PR[i - 1][0]) / (PR[i][0] - PR[i - 1][0]), 0, 1)); return 0.03; };
    const yC = (z) => (z > 1.6 ? (R - rAt(z)) * SY * 0.62 : 0);
    const zs = [8.5, 8.2, 7.3, 6.4, 5.2, 4.0, 2.8, 1.6, 0.2, -1.2, -2.3, -2.95];
    const SEG = 26;
    const [fusB, fus] = K.splitLathe(zs.map((z) => [rAt(z), -z]), -1.0, SEG, body, (pa) => { for (let i = 0; i < pa.count; i++) { const z = pa.getZ(i); pa.setX(i, pa.getX(i) * SX); pa.setY(i, pa.getY(i) * SY + yC(z)); } });
    for (const f of [fus, fusB]) { fixSeam(f, SEG); root.add(f); }
    // капот звездообразного мотора
    const cowlM = M({ color: mainCol, roughness: 0.35, metalness: 0.3, side: THREE.DoubleSide });
    const dark = M({ color: 0x17191c, roughness: 0.7, side: THREE.DoubleSide }), grey = M({ color: 0x9aa0a6, roughness: 0.4, metalness: 0.6 });
    const cowl = spin([[-3.85, 0.56], [-3.74, 0.68], [-3.5, 0.74], [-2.9, 0.76]], 24, cowlM); cowl.scale.set(SX * 1.04, SY, 1); root.add(cowl);
    const eng = new THREE.Mesh(new THREE.CircleGeometry(0.6, 22), dark); eng.position.z = -3.7; eng.scale.set(SX, SY, 1); root.add(eng);
    // кабина — «фонарь» с выпуклыми боковыми стёклами
    const glass = M({ color: 0x101a22, roughness: 0.08, metalness: 0.6 });
    const cab = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), glass); cab.scale.set(0.98, 0.62, 1.05); cab.position.set(0, 0.72, -2.0); root.add(cab);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.1, 1.5), M({ color: classic ? '#f4f5f7' : colOf(skin.body), roughness: 0.4 })); roof.position.set(0, 1.26, -1.75); root.add(roof);
    // крылья
    const wmat = classic ? M({ color: 0xd6dade, roughness: 0.42, metalness: 0.25 }) : K.wingMat(skin);
    const wsec = (half, ch, dih, tr) => [{ x: 0, le: 0, ch, y: 0, t: ch * tr }, { x: half - 0.55, le: 0, ch, y: tan(dih) * (half - 0.55), t: ch * tr }, { x: half - 0.15, le: 0.18, ch: ch * 0.8, y: tan(dih) * (half - 0.15), t: ch * tr * 0.7 }, { x: half, le: 0.5, ch: ch * 0.48, y: tan(dih) * half, t: ch * tr * 0.4 }];
    const UP = { half: 9.09, ch: 2.4, dih: 2.8, y: 1.3, z: -1.05 }, LO = { half: 7.12, ch: 2.0, dih: 4.2, y: -0.82, z: -0.5 };
    const up = new THREE.Mesh(loft(wsec(UP.half, UP.ch, UP.dih, 0.14)), wmat); up.position.set(0, UP.y, UP.z); root.add(up, mirrorX(up));
    const lo = new THREE.Mesh(loft(wsec(LO.half, LO.ch, LO.dih, 0.14)), wmat); lo.position.set(0, LO.y, LO.z); root.add(lo, mirrorX(lo));
    const upAt = (x) => ({ le: UP.z, ch: UP.ch, y: UP.y + tan(UP.dih) * x, t: UP.ch * 0.14 }), loAt = (x) => ({ le: LO.z, ch: LO.ch, y: LO.y + tan(LO.dih) * x, t: LO.ch * 0.14 });
    for (const side of [1, -1]) {
      const sfx = side > 0 ? 'R' : 'L';
      parts['a' + sfx] = teBox(upAt, 5.0, 8.4, 0.24, { back: 0.85, th: 0.07 }, wmat, side);
      parts['f' + sfx] = teBox(upAt, 1.0, 4.8, 0.24, { back: 0.85, th: 0.07 }, wmat, side);
      parts['f' + sfx + '2'] = teBox(loAt, 1.1, 6.4, 0.24, { back: 0.85, th: 0.07 }, wmat, side);
      root.add(parts['a' + sfx], parts['f' + sfx], parts['f' + sfx + '2']);
      // стойка между крыльями и расчалки
      const xs = 4.7, yu = UP.y + tan(UP.dih) * xs, yl = LO.y + tan(LO.dih) * xs;
      const st = new THREE.Mesh(new THREE.BoxGeometry(0.09, yu - yl, 0.42), grey); st.position.set(side * xs, (yu + yl) / 2, 0.25); root.add(st);
      for (const [xa, ya, xb, yb] of [[1.0, UP.y - 0.05, xs, yl + 0.1], [1.0, LO.y + 0.2, xs, yu - 0.1]]) {
        const len = Math.hypot(xb - xa, yb - ya);
        const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, len, 5), grey);
        wire.position.set(side * (xa + xb) / 2, (ya + yb) / 2, 0.3); wire.rotation.z = side * (Math.atan2(yb - ya, xb - xa) - Math.PI / 2); root.add(wire);
      }
    }
    // оперение
    const tm = M({ color: tailCol, roughness: 0.4 });
    const hy = 0.62, hz = 6.35;
    const hsec = [{ x: 0, le: 0, ch: 1.9, y: 0, t: 0.16 }, { x: 2.9, le: 0.25, ch: 1.6, y: 0, t: 0.13 }, { x: 3.6, le: 0.75, ch: 0.9, y: 0, t: 0.08 }];
    const hm = new THREE.Mesh(loft(hsec, { sym: true }), wmat); hm.position.set(0, hy, hz); root.add(hm, mirrorX(hm));
    const eg = new THREE.BoxGeometry(6.4, 0.07, 0.75); eg.translate(0, 0, 0.37);
    const elev = new THREE.Mesh(eg, wmat); elev.position.set(0, hy, hz + 1.5); root.add(elev); parts.elev = elev;
    for (const sd of [-1, 1]) { const st = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.3, 5), grey); st.position.set(sd * 1.15, 0.28, hz + 0.9); st.rotation.z = sd * 1.25; root.add(st); }
    const fsec = [{ x: 0, le: 0, ch: 2.7, y: 0, t: 0.2 }, { x: 1.5, le: 0.75, ch: 2.2, y: 0, t: 0.16 }, { x: 2.35, le: 1.55, ch: 1.35, y: 0, t: 0.1 }, { x: 2.65, le: 2.1, ch: 0.6, y: 0, t: 0.05 }];
    const fgeo = loft(fsec, { sym: true }); fgeo.rotateZ(Math.PI / 2);
    const fin = new THREE.Mesh(fgeo, tm); fin.position.set(0, 0.45, 5.55); root.add(fin);
    const rg = new THREE.BoxGeometry(0.08, 2.2, 0.95); rg.translate(0, 1.1, 0.47);
    const rud = new THREE.Mesh(rg, M({ color: classic ? mainCol : tailCol, roughness: 0.4 })); rud.position.set(0, 0.5, 8.05); rud.rotation.x = 0.08; root.add(rud); parts.rud = rud;
    // шасси: основные колёса на подкосах и хвостовое колесо — все стоят в одной плоскости земли
    const wr = 0.4, wy = an2Ground(AN2_WHEEL.z) + wr, rubber = M({ color: 0x151515, roughness: 0.9 });
    const UPV = new THREE.Vector3(0, 1, 0);
    for (const sd of [-1, 1]) {
      const wgeo = new THREE.CylinderGeometry(wr, wr, 0.26, 20); wgeo.rotateZ(Math.PI / 2);
      const wh = new THREE.Mesh(wgeo, rubber); wh.position.set(sd * AN2_WHEEL.x, wy, AN2_WHEEL.z); root.add(wh);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.28, 10).rotateZ(Math.PI / 2), grey); hub.position.copy(wh.position); root.add(hub);
      const strut = (xa, ya, za, rad) => { const a = new THREE.Vector3(sd * xa, ya, za), b = new THREE.Vector3(sd * (AN2_WHEEL.x - 0.16), wy, AN2_WHEEL.z); const len = a.distanceTo(b); const m = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, len, 6), grey); m.position.copy(a).add(b).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(UPV, b.clone().sub(a).normalize()); root.add(m); };
      strut(0.55, -0.95, -1.9, 0.05); strut(0.55, -0.95, -0.6, 0.05); strut(1.5, LO.y + 0.05, -0.2, 0.065);
    }
    const tz = AN2_WHEEL.tailZ, twr = 0.22, ty = an2Ground(tz) + twr;
    const tw = new THREE.Mesh(new THREE.CylinderGeometry(twr, twr, 0.14, 14).rotateZ(Math.PI / 2), rubber); tw.position.set(0, ty, tz); root.add(tw);
    const fb = yC(tz - 0.3) - rAt(tz - 0.3) * SY, tl = Math.max(0.1, fb - ty + 0.1);
    const tleg = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, tl, 6), grey); tleg.position.set(0, ty + tl / 2, tz - 0.12); tleg.rotation.x = -0.25; root.add(tleg);
    // винт: четыре лопасти
    const prop = new THREE.Group(); prop.position.set(0, 0, -3.95);
    const spinr = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 10), grey); spinr.scale.z = 1.3; prop.add(spinr);
    const blade = new THREE.Group();
    const bm = M({ color: 0x1b1d20, roughness: 0.5 }), tipM = M({ color: 0xe8c22a, roughness: 0.5 });
    for (const a of [0, Math.PI / 2]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.5, 0.045), bm); b.rotation.z = a; blade.add(b);
      for (const e of [-1, 1]) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.245, 0.16, 0.05), tipM); t.position.set(-Math.sin(a) * e * 1.7, Math.cos(a) * e * 1.7, 0); t.rotation.z = a; blade.add(t); }
    }
    prop.add(blade);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.8, 36), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide })); prop.add(disc);
    root.add(prop);
    Object.assign(parts, { prop, blade, disc });
    const L = (c, x, y, z, sz) => { const sp = K.lightSprite(c, sz); sp.position.set(x, y, z); root.add(sp); return sp; };
    const ty2 = UP.y + tan(UP.dih) * UP.half;
    parts.navL = L(0xff2a1a, -9.1, ty2, -0.4, 0.7); parts.navR = L(0x22ff55, 9.1, ty2, -0.4, 0.7); parts.navT = L(0xffffff, 0, 1.2, 8.9, 0.45);
    parts.beacon = L(0xff2020, 0, 1.55, 0.8, 0.8); parts.strobeL = L(0xffffff, -9.15, ty2, -0.2, 1.8); parts.strobeR = L(0xffffff, 9.15, ty2, -0.2, 1.8);
    parts.land = L(0xfff3d0, -5.5, LO.y + 0.4, -0.7, 1.6); parts.land2 = L(0xfff3d0, 5.5, LO.y + 0.4, -0.7, 1.6);
    parts.eyeHide = [fus, fusB, cowl, eng, cab, roof, prop];
    return { root, parts, kind: 'an2' };
  }
  /* паспорт Ан-2 для текстуры фюзеляжа (те же правила, что у лайнеров) */
  const AN2_LIV = { id: 'an2', L: 11.45, R: 0.95, hs: 1.16, livery: SOVIET, win: { rows: [{ h: 0.42, from: 3.3, to: 7.2 }], pitch: 0.95, w: 0.42, hgt: 0.42, doors: [7.9] }, cock: { z: -50, s: 0.5 } };

  /* ---------- регистрация ---------- */
  for (const id of Object.keys(SPECS)) {
    const s = SPECS[id];
    K.LIVERIES[id] = (skin) => fleetLivery(s, skin);
    window.PLANE_BUILDERS[id] = s.custom === 'concorde' ? (o) => buildConcorde(s, o) : (o) => buildAirliner(s, o);
  }
  K.LIVERIES.an2 = (skin) => fleetLivery(AN2_LIV, skin);
  window.PLANE_BUILDERS.an2 = buildAn2;
  Object.assign(window.Fleet, { loft, fleetLivery, buildAirliner, buildConcorde, buildAn2 });
})();
