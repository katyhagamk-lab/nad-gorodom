/* Над городом — парк настоящих самолётов.
   1) «Паспорта» (SPECS): размеры и данные настоящих машин.
   2) Из паспорта выводятся лётные параметры в формате config.js (AIRCRAFT[id]) — масштабированием от A320 / Cessna.
   3) Из того же паспорта строится 3D-модель: параметрический конструктор лайнера (фюзеляж, крыло с механизацией,
      двигатели по типу, оперение, шасси с тележками и створками, антенны, огни) — см. раздел 4.
   Оси модели: нос −Z, правое крыло +X, вверх +Y; начало координат — центр тяжести.

   Важно для физики (js/flight.js): у реактивных в engine.count всегда 2 — расчёт тяги там рассчитан на пару двигателей.
   Настоящее число двигателей лежит в real.engines, на модели нарисованы все. */
'use strict';

(function () {
  const A = AIRCRAFT.a320, C = AIRCRAFT.c172;
  const tan = (d) => Math.tan(d * DEG);
  const r2 = (x) => Math.round(x * 100) / 100;

  /* ======================= 1. Паспорта ======================= */
  /* Ливреи «Классика» — по мотивам исторических окрасок, без логотипов и надписей авиакомпаний:
     soviet — «Аэрофлот» 1970–80-х (белый верх, синяя полоса по окнам, серый низ, флаг на киле, номер СССР-…);
     retro — американская классика 1970–80-х (синяя полоса, синий киль); modern — белый лайнер с цветным хвостом;
     stripe2 — две полосы (синяя и жёлтая); plain — белый с тонкой полосой. reg — бортовой номер. */
  const SOVIET = { style: 'soviet', main: '#1d4f9c', accent: '#1d4f9c', belly: '#b9c0c9' };
  const sov = (reg, o) => Object.assign({}, SOVIET, { reg }, o || {});
  const SPECS = {
    yak40: {
      name: 'Як-40', short: 'Як-40', role: 'Маленький реактивный', price: 700,
      blurb: 'Небольшой реактивный самолёт на 32 пассажира с тремя двигателями в хвосте и прямым крылом. Взлетает с коротких полос и летает спокойно, почти как учебный.',
      real: { maker: 'ОКБ Яковлева', country: 'СССР', year: 1966, seats: 32, rangeKm: 1800, cruiseKmh: 550, lengthM: 20.4, spanM: 25.0, engines: 3, fact: 'Первый в мире реактивный самолёт для коротких местных рейсов. У него свой трап в хвосте: лестница опускается прямо из-под киля.' },
      mass: 13500, fuelMax: 3900, S: 70, b: 25.0, thrust: 44100, app: 105, cruiseKt: 240, vmo: 300, climb: 1800,
      aero: { CLa: 5.8, aS: 14.5, CD0: 0.026 },
      L: 20.36, R: 1.2, wingPos: 0.5,
      nose: { len: 3.0, pow: 0.62, droop: 0.3 }, tail: { len: 7.0, pow: 0.95, up: 0.75, end: 0.24 },
      wing: { cr: 3.9, ct: 1.6, sweep: 5, dih: 5.5, tr: 0.15, y: -0.6, slats: false, canoes: 0, spoilers: 0 },
      eng: { n: 3, pos: 'tail', r: 0.43, len: 2.6, type: 'lb', center: true },
      fin: { cr: 4.4, ct: 2.7, h: 3.5, sweep: 50, back: 0.3 }, ttail: true,
      hstab: { half: 3.75, cr: 2.1, ct: 1.0, sweep: 14, dih: 0 },
      gear: { base: 7.47, track: 4.52, h: 2.2, wheelR: 0.5, bogie: 1, noseR: 0.32, noseN: 1 },
      win: { rows: [{ h: 0.3, from: 4.0, to: 12.6 }], pitch: 0.95, w: 0.4, hgt: 0.44, doors: [3.1] },
      cock: { z: 1.25, s: 0.62, style: 'soviet' }, eye: [0.42, 1.9],
      livery: sov('СССР-87914'),
    },
    tu134: {
      name: 'Ту-134А', short: 'Ту-134', role: 'Лайнер-«Свисток»', price: 1000,
      blurb: 'Советский лайнер на 76 пассажиров: стреловидное крыло, два двигателя в хвосте, Т-образное оперение и стеклянный нос, где сидел штурман. Садится быстрее других — заходи на посадку заранее.',
      real: { maker: 'ОКБ Туполева', country: 'СССР', year: 1963, seats: 76, rangeKm: 2800, cruiseKmh: 850, lengthM: 37.1, spanM: 29.0, engines: 2, fact: 'За тонкий свист двигателей его прозвали «Свисток». В стеклянном носу у него настоящая кабина штурмана.' },
      mass: 40000, fuelMax: 13200, S: 127.3, b: 29.0, thrust: 133400, app: 138, cruiseKt: 290, vmo: 340, climb: 2000,
      aero: { CLa: 5.1, aS: 14, CD0: 0.024 },
      L: 37.1, R: 1.45, wingPos: 0.54,
      nose: { len: 5.0, pow: 0.7, droop: 0.2 }, tail: { len: 9.5, pow: 0.95, up: 0.8, end: 0.05 },
      wing: { cr: 7.6, ct: 1.75, kink: [0.33, 4.9], sweep: 37, dih: -1.5, tr: 0.12, y: -0.55, slats: false, fences: [0.42, 0.66], canoes: 0, spoilers: 3 },
      eng: { n: 2, pos: 'tail', r: 0.62, len: 5.2, type: 'lb', rev: 'bucket' },
      fin: { cr: 5.8, ct: 3.4, h: 4.7, sweep: 42, back: 1.2 }, ttail: true,
      hstab: { half: 4.6, cr: 3.1, ct: 1.3, sweep: 40, dih: 0 },
      gear: { base: 16.0, track: 9.45, h: 2.75, wheelR: 0.46, bogie: 4, noseR: 0.33, pods: true },
      win: { rows: [{ h: 0.28, from: 6.3, to: 25.5 }], pitch: 0.78, w: 0.32, hgt: 0.4, doors: [5.2], cargo: [8.5, 28.5] },
      cock: { z: 2.9, s: 0.72, style: 'soviet' }, eye: [0.5, 3.4], glassNose: true,
      livery: sov('СССР-65970'),
    },
    yak42: {
      name: 'Як-42', short: 'Як-42', role: 'Лайнер на 120 мест', price: 1300,
      blurb: 'Трёхдвигательный лайнер на 120 пассажиров. Все двигатели стоят в хвосте, поэтому крыло чистое, а в салоне тихо. Послушный и неторопливый.',
      real: { maker: 'ОКБ Яковлева', country: 'СССР', year: 1975, seats: 120, rangeKm: 2900, cruiseKmh: 740, lengthM: 36.4, spanM: 34.9, engines: 3, fact: 'Як-42 установил несколько мировых рекордов и однажды пролетел без посадки от Москвы до Хабаровска — через всю страну.' },
      mass: 48000, fuelMax: 18500, S: 150, b: 34.88, thrust: 191000, app: 125, cruiseKt: 280, vmo: 330, climb: 2100,
      aero: { CLa: 5.5, aS: 13.5, CD0: 0.023 },
      L: 36.38, R: 1.9, wingPos: 0.5,
      nose: { len: 4.8, pow: 0.62, droop: 0.3 }, tail: { len: 10.5, pow: 0.9, up: 0.8, end: 0.2 },
      wing: { cr: 6.6, ct: 2.0, sweep: 25, dih: 0, tr: 0.12, y: -0.55, slats: true, canoes: 3, spoilers: 4 },
      eng: { n: 3, pos: 'tail', r: 0.82, len: 3.9, type: 'hb', center: true },
      fin: { cr: 6.2, ct: 3.7, h: 4.9, sweep: 45, back: 0.4 }, ttail: true,
      hstab: { half: 5.4, cr: 3.3, ct: 1.4, sweep: 30, dih: 0 },
      gear: { base: 14.78, track: 5.63, h: 2.95, wheelR: 0.47, bogie: 4, noseR: 0.36 },
      win: { rows: [{ h: 0.22, from: 5.6, to: 24.5 }], pitch: 0.62, w: 0.28, hgt: 0.38, doors: [4.4, 16.0], cargo: [8.0, 26.0] },
      cock: { z: 2.2, s: 0.9, style: 'soviet' }, eye: [0.45, 2.8],
      livery: sov('СССР-42305'),
    },
    ssj100: {
      name: 'Sukhoi Superjet 100', short: 'Суперджет 100', role: 'Современный ближний лайнер', price: 1500,
      blurb: 'Российский лайнер на 98 пассажиров. Управляется боковой ручкой, как Airbus: компьютеры помогают держать крен и не дают свалиться.',
      real: { maker: 'Гражданские самолёты Сухого', country: 'Россия', year: 2008, seats: 98, rangeKm: 3050, cruiseKmh: 830, lengthM: 29.9, spanM: 27.8, engines: 2, fact: 'Первый пассажирский самолёт, созданный в России уже после СССР. Пилоты управляют им боковой ручкой, похожей на джойстик.' },
      mass: 39000, fuelMax: 12700, S: 84, b: 27.8, thrust: 154000, app: 130, cruiseKt: 290, vmo: 340, climb: 2300,
      aero: {},
      L: 29.94, R: 1.62, wingPos: 0.46,
      nose: { len: 4.3, pow: 0.6, droop: 0.38 }, tail: { len: 8.5, pow: 0.9, up: 0.85, end: 0.05 },
      wing: { cr: 5.6, ct: 1.15, kink: [0.36, 3.4], sweep: 28, dih: 5, tr: 0.12, y: -0.55, winglet: 'saber', wl: 1.3, slats: true, canoes: 3, spoilers: 4 },
      eng: { n: 2, pos: 'wing', eta: [0.34], r: 0.74, len: 3.2, type: 'hb', rev: 'cascade' },
      fin: { cr: 4.7, ct: 1.7, h: 5.2, sweep: 40, back: 1.6 },
      hstab: { half: 5.0, cr: 3.0, ct: 1.1, sweep: 33, dih: 5, back: 0.9 },
      gear: { base: 11.25, track: 5.74, h: 2.95, wheelR: 0.5, bogie: 2, noseR: 0.34 },
      win: { rows: [{ h: 0.22, from: 5.0, to: 23.0 }], pitch: 0.6, w: 0.27, hgt: 0.38, doors: [3.9, 24.2], cargo: [7.0, 20.5] },
      cock: { z: 1.9, s: 0.85, style: 'airbus' }, eye: [0.45, 2.5],
      livery: { style: 'modern', main: '#c8202a', accent: '#1b4fa0', reg: 'RA-89001' },
    },
    tu154: {
      name: 'Ту-154М', short: 'Ту-154', role: 'Трёхмоторный лайнер', price: 1800,
      blurb: 'Самый известный советский лайнер: три двигателя в хвосте, сильно стреловидное крыло с опущенными концами и Т-образный хвост. Быстрый и мощный, но тяжёлый — тормози заранее.',
      real: { maker: 'ОКБ Туполева', country: 'СССР', year: 1968, seats: 180, rangeKm: 3900, cruiseKmh: 900, lengthM: 47.9, spanM: 37.6, engines: 3, fact: 'Самый массовый советский реактивный лайнер: построили больше тысячи. Много лет на нём летал каждый второй пассажир страны.' },
      mass: 80000, fuelMax: 39750, S: 201.5, b: 37.55, thrust: 309000, app: 140, cruiseKt: 300, vmo: 350, climb: 2400,
      aero: { CLa: 5.1, aS: 14, CD0: 0.0235 },
      L: 47.9, R: 1.9, wingPos: 0.545,
      nose: { len: 6.0, pow: 0.66, droop: 0.3 }, tail: { len: 11.5, pow: 0.9, up: 0.8, end: 0.26 },
      wing: { cr: 9.3, ct: 2.1, kink: [0.3, 6.0], sweep: 37, dih: -1.2, tr: 0.11, y: -0.55, slats: true, fences: [0.36, 0.56, 0.76], canoes: 0, spoilers: 4 },
      eng: { n: 3, pos: 'tail', r: 0.76, len: 5.6, type: 'lb', center: true, rev: 'bucket' },
      fin: { cr: 7.4, ct: 4.1, h: 5.6, sweep: 45, back: 0.5 }, ttail: true,
      hstab: { half: 6.7, cr: 4.2, ct: 1.6, sweep: 42, dih: 0 },
      gear: { base: 18.92, track: 11.5, h: 3.1, wheelR: 0.46, bogie: 6, noseR: 0.4, pods: true },
      win: { rows: [{ h: 0.22, from: 6.8, to: 33.0 }], pitch: 0.62, w: 0.28, hgt: 0.38, doors: [5.3, 17.5], cargo: [10.0, 26.0] },
      cock: { z: 2.6, s: 0.9, style: 'soviet' }, eye: [0.45, 3.2],
      livery: sov('СССР-85600'),
    },
    b737: {
      name: 'Boeing 737-800', short: 'Boeing 737', role: 'Самый массовый лайнер', price: 2000,
      blurb: 'Американский лайнер на 189 пассажиров. Узнать легко: острый нос, низкая посадка, приплюснутые снизу двигатели и высокие загнутые законцовки крыла.',
      real: { maker: 'Boeing', country: 'США', year: 1997, seats: 189, rangeKm: 5400, cruiseKmh: 840, lengthM: 39.5, spanM: 35.8, engines: 2, fact: 'Самолётов семейства 737 построено больше 11 тысяч — это один из самых массовых пассажирских лайнеров в мире.' },
      mass: 66000, fuelMax: 20900, S: 124.6, b: 35.8, thrust: 242000, app: 140, cruiseKt: 290, vmo: 340, climb: 2200,
      aero: {},
      L: 39.5, R: 1.88, wingPos: 0.455,
      nose: { len: 5.4, pow: 0.78, droop: 0.42 }, tail: { len: 10.5, pow: 0.9, up: 0.85, end: 0.05 },
      wing: { cr: 7.3, ct: 1.3, kink: [0.3, 4.3], sweep: 27.5, dih: 6, tr: 0.12, y: -0.55, half: 17.2, winglet: 'blended', wl: 2.5, slats: true, canoes: 3, spoilers: 4 },
      eng: { n: 2, pos: 'wing', eta: [0.29], r: 0.88, len: 3.7, type: 'hb', drop: 0.02, fwd: 0.95, flat: 0.86, rev: 'cascade' },
      fin: { cr: 6.2, ct: 1.8, h: 6.8, sweep: 38, back: 1.9, dorsal: true },
      hstab: { half: 7.15, cr: 3.9, ct: 1.3, sweep: 33, dih: 7, back: 0.9 },
      gear: { base: 15.6, track: 5.72, h: 3.2, wheelR: 0.56, bogie: 2, noseR: 0.35 },
      win: { rows: [{ h: 0.2, from: 6.0, to: 31.5 }], pitch: 0.58, w: 0.27, hgt: 0.38, doors: [4.6, 33.0], exits: [16.4, 17.4], cargo: [8.5, 26.5] },
      cock: { z: 2.5, s: 0.95, style: 'boeing' }, eye: [0.45, 3.0],
      livery: { style: 'modern', main: '#12327a', accent: '#e0b000', reg: 'N737NG' },
    },
    tu204: {
      name: 'Ту-204', short: 'Ту-204', role: 'Среднемагистральный лайнер', price: 2300,
      blurb: 'Российский лайнер на 210 пассажиров с двумя большими двигателями под крылом и высокими законцовками. В кабине вместо стрелочных приборов — экраны.',
      real: { maker: 'ОКБ Туполева', country: 'СССР / Россия', year: 1989, seats: 210, rangeKm: 4300, cruiseKmh: 830, lengthM: 46.1, spanM: 41.8, engines: 2, fact: 'Первый отечественный лайнер с экранами в кабине и управлением «по проводам». Двигатели у него такие же, как у огромного Ил-96.' },
      mass: 86000, fuelMax: 32700, S: 184.2, b: 41.8, thrust: 316000, app: 135, cruiseKt: 290, vmo: 340, climb: 2300,
      aero: {},
      L: 46.14, R: 1.95, wingPos: 0.45,
      nose: { len: 5.6, pow: 0.62, droop: 0.38 }, tail: { len: 12, pow: 0.9, up: 0.85, end: 0.05 },
      wing: { cr: 8.2, ct: 1.6, kink: [0.32, 5.2], sweep: 30, dih: 4, tr: 0.12, y: -0.55, half: 20.2, winglet: 'blended', wl: 2.2, slats: true, canoes: 4, spoilers: 5 },
      eng: { n: 2, pos: 'wing', eta: [0.31], r: 1.08, len: 5.2, type: 'hb', long: true, rev: 'cascade' },
      fin: { cr: 6.8, ct: 2.5, h: 7.4, sweep: 40, back: 2.0 },
      hstab: { half: 7.5, cr: 4.4, ct: 1.6, sweep: 35, dih: 6, back: 1.0 },
      gear: { base: 17.0, track: 7.82, h: 3.8, wheelR: 0.54, bogie: 4, noseR: 0.4 },
      win: { rows: [{ h: 0.2, from: 6.5, to: 37.5 }], pitch: 0.6, w: 0.27, hgt: 0.38, doors: [5.0, 15.0, 39.0], cargo: [9.0, 30.0] },
      cock: { z: 2.5, s: 0.95, style: 'boeing' }, eye: [0.45, 3.0],
      livery: { style: 'modern', main: '#1b4fa0', accent: '#c8202a', reg: 'RA-64021' },
    },
    il76: {
      name: 'Ил-76', short: 'Ил-76', role: 'Грузовой великан', price: 2800,
      blurb: 'Тяжёлый грузовой самолёт: крыло сверху, четыре двигателя, Т-образный хвост и стеклянный нос. Сзади у него рампа, по которой внутрь заезжают машины.',
      real: { maker: 'ОКБ Ильюшина', country: 'СССР', year: 1971, seats: 140, rangeKm: 4200, cruiseKmh: 780, lengthM: 46.6, spanM: 50.5, engines: 4, fact: 'Поднимает 48 тонн груза — это как восемь слонов. А ещё умеет тушить лесные пожары: сбрасывает сразу 42 тонны воды.' },
      mass: 150000, fuelMax: 84800, S: 300, b: 50.5, thrust: 472000, app: 128, cruiseKt: 280, vmo: 330, climb: 2000,
      aero: { CLa: 5.5, aS: 14, CD0: 0.026 },
      L: 46.6, R: 2.4, wingPos: 0.43,
      nose: { len: 5.6, pow: 0.6, droop: 0.25 }, tail: { len: 15, pow: 0.95, up: 0.97, end: 0.06 },
      wing: { cr: 8.6, ct: 3.1, sweep: 27, dih: -3, tr: 0.13, y: 0.86, slats: true, canoes: 4, spoilers: 4 },
      eng: { n: 4, pos: 'wing', eta: [0.25, 0.43], r: 0.78, len: 5.4, type: 'lb', drop: 0.75, fwd: 1.0, rev: 'cascade' },
      fin: { cr: 8.6, ct: 5.6, h: 7.2, sweep: 39, back: 0.6 }, ttail: true,
      hstab: { half: 8.65, cr: 5.0, ct: 2.2, sweep: 32, dih: 0 },
      gear: { base: 14.17, track: 6.6, h: 3.5, wheelR: 0.62, bogie: 4, noseR: 0.5, noseN: 4, fuselage: { rows: 2, pitch: 2.4, wheels: 4 } },
      win: { rows: [{ h: 0.25, from: 7.0, to: 9.0 }], pitch: 1.0, w: 0.4, hgt: 0.4, doors: [5.6] },
      cock: { z: 3.3, s: 1.1, style: 'soviet' }, eye: [0.55, 4.0], glassNose: true,
      livery: sov('СССР-76500', { belly: '#aeb5bd' }),
    },
    a330: {
      name: 'Airbus A330-300', short: 'Airbus A330', role: 'Дальний широкий лайнер', price: 3200,
      blurb: 'Широкофюзеляжный лайнер на 295 пассажиров: в салоне два прохода. Всего два двигателя, но каждый размером с автобус. Летает через океаны.',
      real: { maker: 'Airbus', country: 'Европа', year: 1992, seats: 295, rangeKm: 11750, cruiseKmh: 870, lengthM: 63.7, spanM: 60.3, engines: 2, fact: 'Может пролететь без посадки больше 11 тысяч километров. Из такого самолёта сделали пузатого грузовика «Белуга XL», похожего на кита.' },
      mass: 195000, fuelMax: 97500, S: 361.6, b: 60.3, thrust: 632000, app: 140, cruiseKt: 300, vmo: 340, climb: 2200,
      aero: {},
      L: 63.67, R: 2.82, wingPos: 0.44,
      nose: { len: 7.2, pow: 0.6, droop: 0.4 }, tail: { len: 16, pow: 0.9, up: 0.88, end: 0.04 },
      wing: { cr: 11.6, ct: 2.3, kink: [0.31, 7.3], sweep: 32, dih: 5.5, tr: 0.12, y: -0.55, half: 29.3, winglet: 'canted', wl: 2.7, slats: true, canoes: 4, spoilers: 6 },
      eng: { n: 2, pos: 'wing', eta: [0.31], r: 1.48, len: 5.8, type: 'hb', rev: 'cascade' },
      fin: { cr: 9.2, ct: 3.3, h: 9.4, sweep: 45, back: 2.4 },
      hstab: { half: 9.7, cr: 6.0, ct: 2.0, sweep: 35, dih: 6, back: 1.2 },
      gear: { base: 25.4, track: 10.7, h: 5.0, wheelR: 0.7, bogie: 4, noseR: 0.52 },
      win: { rows: [{ h: 0.18, from: 8.5, to: 53.0 }], pitch: 0.6, w: 0.27, hgt: 0.38, doors: [6.4, 18.5, 38.0, 55.0], cargo: [12.0, 44.0] },
      cock: { z: 3.0, s: 1.15, style: 'airbus' }, eye: [0.42, 3.6],
      livery: { style: 'modern', main: '#0f4c81', accent: '#f2a900', reg: 'F-WWKA' },
    },
    il96: {
      name: 'Ил-96-300', short: 'Ил-96', role: 'Четырёхмоторный дальний', price: 3600,
      blurb: 'Широкофюзеляжный лайнер на 300 пассажиров с четырьмя двигателями и огромными законцовками крыла. Очень надёжный: спокойно летит, даже если один двигатель отключён.',
      real: { maker: 'ОКБ Ильюшина', country: 'СССР / Россия', year: 1988, seats: 300, rangeKm: 11000, cruiseKmh: 870, lengthM: 55.3, spanM: 60.1, engines: 4, fact: 'Первый отечественный широкофюзеляжный лайнер для дальних рейсов. На специальном Ил-96 летает президент России.' },
      mass: 200000, fuelMax: 114900, S: 350, b: 60.1, thrust: 628000, app: 140, cruiseKt: 300, vmo: 340, climb: 2100,
      aero: {},
      L: 55.35, R: 3.04, wingPos: 0.45,
      nose: { len: 7.4, pow: 0.6, droop: 0.38 }, tail: { len: 15, pow: 0.9, up: 0.88, end: 0.04 },
      wing: { cr: 11.8, ct: 2.6, kink: [0.33, 7.6], sweep: 32, dih: 5, tr: 0.12, y: -0.55, half: 28.8, winglet: 'blended', wl: 3.4, slats: true, canoes: 4, spoilers: 6 },
      eng: { n: 4, pos: 'wing', eta: [0.3, 0.6], r: 1.08, len: 5.2, type: 'hb', long: true, rev: 'cascade' },
      fin: { cr: 9.8, ct: 3.6, h: 9.8, sweep: 45, back: 2.2 },
      hstab: { half: 10.2, cr: 6.3, ct: 2.1, sweep: 37, dih: 6, back: 1.2 },
      gear: { base: 20.07, track: 10.4, h: 5.1, wheelR: 0.65, bogie: 4, noseR: 0.5, body: 'center' },
      win: { rows: [{ h: 0.16, from: 8.5, to: 45.0 }], pitch: 0.6, w: 0.27, hgt: 0.38, doors: [6.4, 20.0, 46.5], cargo: [12.0, 36.0] },
      cock: { z: 3.1, s: 1.2, style: 'airbus' }, eye: [0.42, 3.7],
      livery: sov('СССР-96005', { belly: '#c3c9d0' }),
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
      wing: { cr: 15.5, ct: 3.9, kink: [0.38, 8.6], sweep: 41, dih: 7, tr: 0.115, y: -0.55, half: 31.0, winglet: 'canted', wl: 2.2, slats: true, canoes: 4, spoilers: 6 },
      eng: { n: 4, pos: 'wing', eta: [0.38, 0.68], r: 1.32, len: 5.4, type: 'hb', rev: 'cascade' },
      fin: { cr: 12.0, ct: 3.8, h: 10.2, sweep: 50, back: 2.6 },
      hstab: { half: 11.1, cr: 7.6, ct: 2.2, sweep: 40, dih: 7, back: 1.4 },
      gear: { base: 25.6, track: 11.0, h: 5.35, wheelR: 0.62, bogie: 4, noseR: 0.58, body: 'pair' },
      win: { rows: [{ h: 0.12, from: 6.5, to: 58.0 }, { v: 0.105, from: 7.4, to: 24.0, pitch: 0.9 }], pitch: 0.6, w: 0.27, hgt: 0.38, doors: [9.5, 22.0, 34.0, 47.0, 59.5], cargo: [14.0, 50.0] },
      cock: { z: 4.6, s: 1.0, style: 'boeing' }, eye: [1.2, 5.4],
      livery: { style: 'retro', main: '#0b4fa8', accent: '#0b4fa8', belly: '#d9dde2', reg: 'N747PA' },
    },
    concorde: {
      name: 'Concorde', short: 'Конкорд', role: 'Сверхзвуковой лайнер', price: 5500, custom: 'sst',
      blurb: 'Сверхзвуковой пассажирский самолёт: треугольное крыло, тонкий как игла фюзеляж и опущенный нос. Летает вдвое быстрее звука, а садится очень быстро и с высоко задранным носом.',
      real: { maker: 'Aérospatiale и British Aircraft Corporation', country: 'Франция и Великобритания', year: 1969, seats: 100, rangeKm: 7200, cruiseKmh: 2150, lengthM: 61.7, spanM: 25.6, engines: 4, fact: 'Летал вдвое быстрее звука: из Лондона в Нью-Йорк всего за три с половиной часа. От нагрева в полёте он становился длиннее сантиметров на двадцать.' },
      mass: 120000, fuelMax: 95700, S: 358, b: 25.6, c: 22, thrust: 600000, app: 160, cruiseKt: 400, vmo: 530, climb: 4500,
      aero: { CL0: 0.0, CLa: 3.3, aS: 24, CD0: 0.013, k: 0.2 }, flapK: 0.2, v: { app: 160, r: 180, v1: 172, v2: 195, gd: 250 }, tailAngle: 15, dAlpha0: true,
      L: 61.66, R: 1.44, wingPos: 0.548,
      nose: { len: 13, pow: 1.12, droop: 0.55 }, tail: { len: 14, pow: 1.05, up: 0.75, end: 0.03 },
      delta: [[0, 0, 36], [1.7, 9.8, 26.2], [4.6, 19.6, 16.4], [9.0, 27.8, 8.2], [12.8, 33.4, 2.6]], wing: { tr: 0.035, y: -0.45, dih: -0.6 },
      eng: { n: 4, pos: 'box', r: 0.62, len: 11, boxX: 4.9, boxW: 2.9, boxH: 1.45 },
      fin: { cr: 11.0, ct: 2.2, h: 5.6, sweep: 58, back: 5.5 },
      gear: { base: 18.2, track: 7.72, h: 4.5, wheelR: 0.58, bogie: 4, noseR: 0.4 },
      win: { rows: [{ h: 0.25, from: 9.5, to: 43.0 }], pitch: 0.5, w: 0.17, hgt: 0.24, doors: [8.3, 24.5] },
      cock: { z: 5.7, s: 0.7, style: 'boeing' }, eye: [0.5, 6.2],
      livery: { style: 'plain', main: '#12327a', accent: '#c8202a', reg: 'F-BVFA' },
    },
    a380: {
      name: 'Airbus A380', short: 'Airbus A380', role: 'Самый большой лайнер', price: 6000,
      blurb: 'Самый большой пассажирский самолёт в мире: два этажа по всей длине, четыре двигателя и огромное крыло. Разгоняется и тормозит долго — думай на два шага вперёд.',
      real: { maker: 'Airbus', country: 'Европа', year: 2005, seats: 525, rangeKm: 14800, cruiseKmh: 900, lengthM: 72.7, spanM: 79.8, engines: 4, fact: 'Два этажа и до 853 пассажиров на борту. На одном его крыле поместилось бы 70 легковых машин.' },
      mass: 410000, fuelMax: 254000, S: 845, b: 79.75, thrust: 1244000, app: 140, cruiseKt: 310, vmo: 340, climb: 2000,
      aero: {},
      L: 72.72, R: 3.57, hs: 1.18, egg: 0.14, wingPos: 0.44,
      nose: { len: 9.5, pow: 0.56, droop: 0.5 }, tail: { len: 19, pow: 0.9, up: 0.86, end: 0.04 },
      wing: { cr: 17.7, ct: 4.0, kink: [0.37, 12.0], sweep: 36, dih: 5.6, tr: 0.125, y: -0.62, winglet: 'fence', wl: 2.3, slats: true, canoes: 5, spoilers: 8 },
      eng: { n: 4, pos: 'wing', eta: [0.33, 0.63], r: 1.62, len: 5.8, type: 'hb', rev: 'cascade' },
      fin: { cr: 13.5, ct: 5.0, h: 13.0, sweep: 45, back: 3.0 },
      hstab: { half: 15.2, cr: 9.5, ct: 3.5, sweep: 38, dih: 6, back: 1.6 },
      gear: { base: 29.0, track: 12.46, h: 6.3, wheelR: 0.7, bogie: 4, noseR: 0.62, body: 'pair6' },
      win: { rows: [{ h: -0.22, from: 8.5, to: 61.0 }, { h: 0.52, from: 9.5, to: 58.0 }], pitch: 0.6, w: 0.27, hgt: 0.38, doors: [7.0, 20.0, 33.0, 46.0, 62.0], updoors: [12.0, 40.0, 56.0], cargo: [14.0, 52.0] },
      cock: { z: 4.2, s: 1.15, v0: 0.035, style: 'airbus' }, eye: [0.2, 4.8],
      livery: { style: 'modern', main: '#0e7c86', accent: '#f2a900', reg: 'F-WWOW' },
    },

    /* ---------- новые самолёты ---------- */
    il62: {
      name: 'Ил-62М', short: 'Ил-62', role: 'Дальний четырёхмоторный', price: 2600,
      blurb: 'Первый советский дальний реактивный лайнер на 186 пассажиров. Все четыре двигателя у него сзади, парами по бокам хвоста, а на стоянке под хвост ставят маленькую опору, чтобы самолёт не сел на хвост.',
      real: { maker: 'ОКБ Ильюшина', country: 'СССР', year: 1963, seats: 186, rangeKm: 10000, cruiseKmh: 850, lengthM: 53.1, spanM: 43.2, engines: 4, fact: 'Ил-62 летал без посадки из Москвы в Гавану и Нью-Йорк. Пока самолёт пустой, его центр тяжести сзади — поэтому под хвост ставят опору с колёсиком.' },
      mass: 120000, fuelMax: 83300, S: 279.6, b: 43.2, thrust: 431600, app: 140, cruiseKt: 300, vmo: 340, climb: 2000,
      aero: { CLa: 5.3, aS: 14, CD0: 0.0235 },
      L: 53.12, R: 1.875, wingPos: 0.53,
      nose: { len: 5.8, pow: 0.64, droop: 0.32 }, tail: { len: 13, pow: 0.92, up: 0.8, end: 0.06 },
      wing: { cr: 9.0, ct: 2.4, kink: [0.3, 6.4], sweep: 35, dih: 0, tr: 0.115, y: -0.55, slats: false, claw: 0.55, canoes: 0, spoilers: 4 },
      eng: { n: 4, pos: 'tail', pair: true, r: 0.68, len: 5.4, type: 'lb', rev: 'cascade' },
      fin: { cr: 7.4, ct: 4.4, h: 5.8, sweep: 45, back: 0.4 }, ttail: true,
      hstab: { half: 6.1, cr: 3.9, ct: 1.6, sweep: 40, dih: 0 },
      gear: { base: 24.49, track: 6.8, h: 3.0, wheelR: 0.6, bogie: 4, noseR: 0.46, tailProp: true },
      win: { rows: [{ h: 0.24, from: 6.6, to: 41.0 }], pitch: 0.92, w: 0.3, hgt: 0.4, doors: [5.4, 19.5], cargo: [9.0, 30.0] },
      cock: { z: 3.2, s: 0.9, style: 'soviet' }, eye: [0.48, 3.8],
      livery: sov('СССР-86492'),
    },
    il86: {
      name: 'Ил-86', short: 'Ил-86', role: 'Первый советский аэробус', price: 3000,
      blurb: 'Первый советский широкофюзеляжный лайнер на 350 пассажиров. Пассажиры входят через нижний этаж, оставляют там чемоданы и поднимаются в салон по лестницам. Четыре двигателя висят на длинных пилонах далеко впереди крыла.',
      real: { maker: 'ОКБ Ильюшина', country: 'СССР', year: 1976, seats: 350, rangeKm: 3600, cruiseKmh: 900, lengthM: 59.5, spanM: 48.1, engines: 4, fact: 'В нём было три встроенных трапа: пассажиры поднимались прямо с земли на нижний этаж, где был гардероб и багаж.' },
      mass: 160000, fuelMax: 88000, S: 320, b: 48.06, thrust: 510000, app: 138, cruiseKt: 300, vmo: 340, climb: 1900,
      aero: { CLa: 5.3, aS: 13.5 },
      L: 59.54, R: 3.04, wingPos: 0.45,
      nose: { len: 7.4, pow: 0.6, droop: 0.38 }, tail: { len: 16, pow: 0.9, up: 0.88, end: 0.04 },
      wing: { cr: 11.0, ct: 2.6, kink: [0.3, 7.6], sweep: 35, dih: 5.5, tr: 0.12, y: -0.55, slats: true, canoes: 4, spoilers: 6 },
      eng: { n: 4, pos: 'wing', eta: [0.33, 0.6], r: 0.98, len: 6.4, type: 'lb', drop: 0.18, fwd: 1.32, rev: 'cascade' },
      fin: { cr: 10.0, ct: 3.8, h: 9.2, sweep: 45, back: 2.2 },
      hstab: { half: 10.4, cr: 6.0, ct: 2.0, sweep: 40, dih: 5, back: 1.2 },
      gear: { base: 21.34, track: 11.15, h: 5.0, wheelR: 0.65, bogie: 4, noseR: 0.5, body: 'center' },
      win: { rows: [{ h: 0.18, from: 8.5, to: 50.0 }], pitch: 0.62, w: 0.27, hgt: 0.38, doors: [8.3, 21.5, 34.0, 49.0], ldoors: [12.6, 26.0, 39.4], cargo: [17.0, 44.0] },
      cock: { z: 3.0, s: 1.15, style: 'soviet' }, eye: [0.42, 3.6],
      livery: sov('СССР-86000', { belly: '#c3c9d0' }),
    },
    an124: {
      name: 'Ан-124 «Руслан»', short: 'Ан-124', role: 'Сверхтяжёлый грузовик', price: 5000,
      blurb: 'Огромный грузовой самолёт: крыло сверху, четыре мотора и 24 колеса. Нос у него поднимается целиком, а самолёт умеет «приседать», чтобы машины заезжали внутрь своим ходом.',
      real: { maker: 'ОКБ Антонова', country: 'СССР', year: 1982, seats: 88, rangeKm: 4800, cruiseKmh: 800, lengthM: 69.1, spanM: 73.3, engines: 4, fact: 'В его грузовой кабине поместится железнодорожный вагон или целый автобус. «Руслан» возил по воздуху паровозы, яхты и даже части ракет.' },
      mass: 300000, fuelMax: 212000, S: 628, b: 73.3, thrust: 918000, app: 132, cruiseKt: 290, vmo: 330, climb: 1800,
      aero: { CLa: 5.4, aS: 14, CD0: 0.025 },
      L: 68.96, R: 3.65, hs: 1.1, lowK: 0.86, wingPos: 0.45,
      nose: { len: 8.5, pow: 0.45, droop: 0.12 }, tail: { len: 22, pow: 0.95, up: 0.95, end: 0.05 },
      hump: { to: 34, fade: 12, h: 0.1, narrow: 0.2 },
      wing: { cr: 13.5, ct: 3.6, kink: [0.33, 8.2], sweep: 32, dih: -3.5, tr: 0.12, y: 0.88, slats: true, canoes: 5, spoilers: 6 },
      eng: { n: 4, pos: 'wing', eta: [0.3, 0.51], r: 1.45, len: 7.0, type: 'hb', long: true, drop: 0.3, fwd: 0.9, rev: 'cascade' },
      fin: { cr: 12.5, ct: 5.5, h: 10.0, sweep: 40, back: 1.2 },
      hstab: { half: 13.0, cr: 8.0, ct: 3.0, sweep: 35, dih: 0, back: 1.8 },
      gear: { base: 22.85, track: 6.9, h: 5.0, wheelR: 0.62, noseR: 0.6, noseTwin: 1.0, fuselage: { rows: 5, pitch: 2.5, wheels: 2 } },
      win: { rows: [{ h: 0.62, from: 10.0, to: 30.0 }], pitch: 1.6, w: 0.3, hgt: 0.34, doors: [6.8] },
      cock: { z: 2.0, s: 1.0, v0: 0.02, style: 'soviet' }, eye: [0.7, 3.0],
      livery: sov('СССР-82005', { belly: '#c3c9d0' }),
    },
    an225: {
      name: 'Ан-225 «Мрия»', short: 'Ан-225', role: 'Самый тяжёлый самолёт', price: 7000,
      blurb: 'Самый большой и тяжёлый самолёт, который когда-либо летал: шесть двигателей, двойной хвост и 32 колеса. Его строили, чтобы носить на спине космический корабль «Буран».',
      real: { maker: 'ОКБ Антонова', country: 'СССР / Украина', year: 1988, seats: 6, rangeKm: 4000, cruiseKmh: 800, lengthM: 84.0, spanM: 88.4, engines: 6, fact: 'Мрия по-украински значит «мечта». Самолёт поднимал 250 тонн — больше, чем весит синий кит. Хвост двойной, чтобы не мешать грузу на спине.' },
      mass: 450000, fuelMax: 300000, S: 905, b: 88.4, thrust: 1377000, app: 135, cruiseKt: 290, vmo: 330, climb: 1600,
      aero: { CLa: 5.4, aS: 14, CD0: 0.025 },
      L: 84.0, R: 3.65, hs: 1.1, lowK: 0.86, wingPos: 0.46,
      nose: { len: 8.5, pow: 0.45, droop: 0.12 }, tail: { len: 20, pow: 0.92, up: 0.8, end: 0.06 },
      hump: { to: 36, fade: 12, h: 0.1, narrow: 0.2 },
      wing: { cr: 14.5, ct: 3.6, kink: [0.3, 9.0], sweep: 32, dih: -3.5, tr: 0.12, y: 0.88, slats: true, canoes: 6, spoilers: 8 },
      eng: { n: 6, pos: 'wing', eta: [0.25, 0.39, 0.53], r: 1.45, len: 7.0, type: 'hb', long: true, drop: 0.3, fwd: 0.9, rev: 'cascade' },
      fin: { cr: 7.0, ct: 4.4, h: 8.0, sweep: 35, back: 0.8, twin: 0.97 },
      hstab: { half: 16.3, cr: 8.6, ct: 5.0, sweep: 30, dih: 8, back: 0.6, high: 0.55 },
      gear: { base: 29.8, track: 8.8, h: 5.0, wheelR: 0.62, noseR: 0.6, noseTwin: 1.0, fuselage: { rows: 7, pitch: 2.4, wheels: 2 } },
      win: { rows: [{ h: 0.62, from: 10.0, to: 32.0 }], pitch: 1.6, w: 0.3, hgt: 0.34, doors: [6.8] },
      cock: { z: 2.0, s: 1.0, v0: 0.02, style: 'soviet' }, eye: [0.7, 3.0],
      livery: { style: 'stripe2', main: '#1d4f9c', accent: '#f2c200', belly: '#d7dbe0', reg: 'СССР-82060' },
    },
    b777: {
      name: 'Boeing 777-300ER', short: 'Boeing 777', role: 'Самый мощный двухмоторный', price: 4200,
      blurb: 'Длинный дальний лайнер на 396 пассажиров с самыми большими в мире двигателями на лайнере. У основных шасси по шесть колёс, а хвост заканчивается плоским «ножом».',
      real: { maker: 'Boeing', country: 'США', year: 2003, seats: 396, rangeKm: 13650, cruiseKmh: 905, lengthM: 73.9, spanM: 64.8, engines: 2, fact: 'Его двигатель GE90 такой толстый, что в него влез бы фюзеляж маленького лайнера. Это самый мощный двигатель, который ставили на пассажирский самолёт.' },
      mass: 255000, fuelMax: 145500, S: 436.8, b: 64.8, thrust: 1026000, app: 149, cruiseKt: 310, vmo: 330, climb: 2300,
      aero: { CLa: 5.5 },
      L: 73.86, R: 3.1, wingPos: 0.44,
      nose: { len: 8.4, pow: 0.58, droop: 0.38 }, tail: { len: 19, pow: 0.9, up: 0.8, end: 0.05, flatX: 0.55 },
      wing: { cr: 13.6, ct: 2.6, kink: [0.32, 8.4], sweep: 33, dih: 6, tr: 0.12, y: -0.6, half: 32.4, winglet: 'raked', rake: [4.2, 0.9], slats: true, canoes: 4, spoilers: 7 },
      eng: { n: 2, pos: 'wing', eta: [0.31], r: 1.98, len: 7.3, type: 'hb', drop: 0.0, fwd: 0.78, rev: 'cascade' },
      fin: { cr: 11.5, ct: 4.0, h: 11.2, sweep: 42, back: 2.6 },
      hstab: { half: 10.7, cr: 7.5, ct: 2.6, sweep: 37, dih: 7, back: 1.4 },
      gear: { base: 31.2, track: 10.97, h: 5.6, wheelR: 0.67, bogie: 6, noseR: 0.6 },
      win: { rows: [{ h: 0.18, from: 8.5, to: 66.0 }], pitch: 0.62, w: 0.3, hgt: 0.42, doors: [7.8, 18.5, 41.5, 55.0, 67.5], cargo: [13.0, 50.0] },
      cock: { z: 3.4, s: 1.25, style: 'boeing' }, eye: [0.42, 4.0],
      livery: { style: 'modern', main: '#0b3c7d', accent: '#c8202a', reg: 'N777ER' },
    },
    b787: {
      name: 'Boeing 787-9 Dreamliner', short: 'Boeing 787', role: 'Лайнер из углепластика', price: 3400,
      blurb: 'Современный лайнер на 290 пассажиров, сделанный в основном из углепластика. Узнать легко: гладкий нос, четыре больших окна в кабине, гибкие крылья и зубчатые края сопел у двигателей.',
      real: { maker: 'Boeing', country: 'США', year: 2013, seats: 290, rangeKm: 14000, cruiseKmh: 900, lengthM: 62.8, spanM: 60.1, engines: 2, fact: 'Его крылья в полёте изгибаются вверх на несколько метров — как у птицы. Зубчики на соплах двигателей делают самолёт тише.' },
      mass: 185000, fuelMax: 101000, S: 360.5, b: 60.12, thrust: 640000, app: 145, cruiseKt: 300, vmo: 340, climb: 2300,
      aero: { CLa: 5.6 },
      L: 62.81, R: 2.88, hs: 1.03, wingPos: 0.45,
      nose: { len: 7.6, pow: 0.62, droop: 0.45 }, tail: { len: 17, pow: 0.9, up: 0.85, end: 0.04 },
      wing: { cr: 12.0, ct: 2.0, kink: [0.33, 7.4], sweep: 32, dih: 6.5, tr: 0.11, y: -0.6, half: 30.06, winglet: 'raked', rake: [4.6, 0.6], slats: true, canoes: 4, spoilers: 7 },
      eng: { n: 2, pos: 'wing', eta: [0.32], r: 1.64, len: 6.3, type: 'hb', chev: true, drop: 0.0, fwd: 0.8, rev: 'cascade' },
      fin: { cr: 10.0, ct: 3.4, h: 9.6, sweep: 42, back: 2.4 },
      hstab: { half: 9.65, cr: 6.3, ct: 2.0, sweep: 36, dih: 7, back: 1.3 },
      gear: { base: 25.6, track: 9.8, h: 5.0, wheelR: 0.64, bogie: 4, noseR: 0.53 },
      win: { rows: [{ h: 0.17, from: 8.0, to: 54.0 }], pitch: 0.66, w: 0.34, hgt: 0.5, doors: [7.3, 16.5, 40.5, 55.5], cargo: [12.0, 46.0] },
      cock: { z: 3.1, s: 1.15, style: 'b787' }, eye: [0.38, 3.7],
      livery: { style: 'modern', main: '#1d3b8f', accent: '#3fa9f5', reg: 'N787BX' },
    },
    mc21: {
      name: 'МС-21-300', short: 'МС-21', role: 'Новый российский лайнер', price: 1900,
      blurb: 'Новейший российский лайнер на 211 пассажиров. Крыло у него из композитов — длинное и тонкое, поэтому он экономно расходует топливо. Салон шире, чем у других лайнеров такого размера.',
      real: { maker: 'Корпорация «Иркут»', country: 'Россия', year: 2017, seats: 211, rangeKm: 6000, cruiseKmh: 850, lengthM: 42.3, spanM: 35.9, engines: 2, fact: 'Первый лайнер в мире с композитным крылом, которое делают не в автоклаве, а методом вакуумной пропитки. На нём стоят новые российские двигатели ПД-14.' },
      mass: 62000, fuelMax: 20400, S: 113.8, b: 35.91, thrust: 274000, app: 135, cruiseKt: 290, vmo: 340, climb: 2400,
      aero: {},
      L: 42.25, R: 2.03, wingPos: 0.45,
      nose: { len: 5.2, pow: 0.62, droop: 0.4 }, tail: { len: 11, pow: 0.9, up: 0.85, end: 0.05 },
      wing: { cr: 7.0, ct: 1.25, kink: [0.32, 4.2], sweep: 28, dih: 5.5, tr: 0.115, y: -0.55, slats: true, canoes: 3, spoilers: 5 },
      eng: { n: 2, pos: 'wing', eta: [0.32], r: 1.14, len: 4.6, type: 'hb', fwd: 0.95, drop: 0.05, rev: 'cascade' },
      fin: { cr: 6.0, ct: 2.0, h: 7.0, sweep: 40, back: 1.8 },
      hstab: { half: 6.9, cr: 3.8, ct: 1.3, sweep: 33, dih: 6, back: 1.0 },
      gear: { base: 15.0, track: 7.7, h: 3.6, wheelR: 0.6, bogie: 2, noseR: 0.4 },
      win: { rows: [{ h: 0.2, from: 6.0, to: 35.0 }], pitch: 0.6, w: 0.28, hgt: 0.4, doors: [4.6, 36.5], exits: [17.6, 18.5], cargo: [9.0, 28.0] },
      cock: { z: 2.3, s: 0.98, style: 'airbus' }, eye: [0.45, 2.8],
      livery: { style: 'modern', main: '#1b4fa0', accent: '#c8202a', reg: 'RA-73051' },
    },
    a350: {
      name: 'Airbus A350-900', short: 'Airbus A350', role: 'Дальний лайнер с «маской»', price: 3800,
      blurb: 'Современный дальний лайнер на 315 пассажиров. Его легко узнать по чёрной «маске» вокруг окон кабины и изогнутым вверх законцовкам крыла, похожим на крылья птицы.',
      real: { maker: 'Airbus', country: 'Европа', year: 2013, seats: 315, rangeKm: 15000, cruiseKmh: 900, lengthM: 66.8, spanM: 64.8, engines: 2, fact: 'Больше половины его конструкции — из углепластика. Чёрная рамка вокруг окон кабины нужна не для красоты: так пилотов меньше слепит солнце.' },
      mass: 205000, fuelMax: 110500, S: 442, b: 64.75, thrust: 748000, app: 140, cruiseKt: 300, vmo: 340, climb: 2300,
      aero: { CLa: 5.6 },
      L: 66.8, R: 2.98, hs: 1.02, wingPos: 0.445,
      nose: { len: 7.8, pow: 0.6, droop: 0.42 }, tail: { len: 17.5, pow: 0.9, up: 0.85, end: 0.04 },
      wing: { cr: 13.8, ct: 2.3, kink: [0.33, 8.0], sweep: 31.9, dih: 6, tr: 0.11, y: -0.6, half: 30.2, winglet: 'curved', wl: 4.3, slats: true, canoes: 4, spoilers: 7 },
      eng: { n: 2, pos: 'wing', eta: [0.31], r: 1.78, len: 6.6, type: 'hb', fwd: 0.85, drop: 0.0, rev: 'cascade' },
      fin: { cr: 10.8, ct: 3.6, h: 9.8, sweep: 42, back: 2.4 },
      hstab: { half: 9.6, cr: 6.4, ct: 2.1, sweep: 36, dih: 6, back: 1.3 },
      gear: { base: 28.7, track: 10.6, h: 5.2, wheelR: 0.67, bogie: 4, noseR: 0.53 },
      win: { rows: [{ h: 0.17, from: 8.5, to: 58.0 }], pitch: 0.63, w: 0.3, hgt: 0.44, doors: [7.4, 17.8, 44.5, 59.5], cargo: [13.0, 48.0] },
      cock: { z: 3.2, s: 1.2, style: 'a350' }, eye: [0.4, 3.8],
      livery: { style: 'modern', main: '#2a3d66', accent: '#e2a13b', reg: 'F-WXWB' },
    },
    tu144: {
      name: 'Ту-144', short: 'Ту-144', role: 'Советский сверхзвуковой', price: 5800, custom: 'sst',
      blurb: 'Первый в мире сверхзвуковой пассажирский самолёт. Треугольное крыло с изломом, опускающийся нос и выдвижные «усы» за кабиной, которые помогают лететь медленно на взлёте и посадке.',
      real: { maker: 'ОКБ Туполева', country: 'СССР', year: 1968, seats: 140, rangeKm: 6500, cruiseKmh: 2200, lengthM: 65.7, spanM: 28.8, engines: 4, fact: 'Ту-144 поднялся в небо 31 декабря 1968 года — на два месяца раньше «Конкорда». Он возил почту и пассажиров из Москвы в Алма-Ату.' },
      mass: 135000, fuelMax: 95000, S: 507, b: 28.8, c: 24, thrust: 650000, app: 155, cruiseKt: 400, vmo: 530, climb: 4200,
      aero: { CL0: 0.0, CLa: 3.0, aS: 24, CD0: 0.014, k: 0.21 }, flapK: 0.24, v: { app: 155, r: 175, v1: 168, v2: 190, gd: 245 }, tailAngle: 14, dAlpha0: true,
      L: 65.7, R: 1.62, hs: 1.06, wingPos: 0.56,
      nose: { len: 14, pow: 1.1, droop: 0.5 }, tail: { len: 12, pow: 1.05, up: 0.55, end: 0.04 },
      delta: [[0, 0, 38], [1.8, 7.5, 30.5], [4.4, 15.8, 22.4], [9.0, 22.5, 13.6], [14.4, 30.4, 5.0]], wing: { tr: 0.032, y: -0.5, dih: -1.0 },
      eng: { n: 4, pos: 'box', r: 0.7, len: 22, boxX: 1.72, boxW: 3.1, boxH: 1.9 },
      canard: { z: 10.2, half: 3.2, ch: 2.2 },
      fin: { cr: 13.0, ct: 3.0, h: 6.4, sweep: 55, back: 3.2 },
      gear: { base: 19.6, track: 6.05, h: 4.6, wheelR: 0.48, bogie: 12, noseR: 0.38 },
      win: { rows: [{ h: 0.24, from: 10.5, to: 48.0 }], pitch: 0.52, w: 0.2, hgt: 0.28, doors: [8.6, 27.0] },
      cock: { z: 6.4, s: 0.7, style: 'soviet' }, eye: [0.5, 7.0],
      livery: sov('СССР-77110', { belly: '#e6e9ed' }),
    },
  };
  for (const id of Object.keys(SPECS)) SPECS[id].id = id;

  /* Модель A320 из того же конструктора (физика A320 остаётся в config.js, точки шасси — оттуда же) */
  const A320_MODEL = {
    id: 'a320', L: 37.57, R: 1.98, hs: 1.04, wingPos: 0.437, S: 122.6, b: 35.8, c: 4.29, mass: 66000,
    nose: { len: 5.2, pow: 0.62, droop: 0.42 }, tail: { len: 11, pow: 0.9, up: 0.85, end: 0.04 },
    wing: { cr: 6.9, ct: 1.5, kink: [0.33, 4.3], sweep: 27, dih: 5.1, tr: 0.12, y: -0.58, winglet: 'sharklet', wl: 2.4, slats: true, canoes: 3, spoilers: 5 },
    eng: { n: 2, pos: 'wing', eta: [0.32], r: 1.18, len: 4.7, type: 'hb', fwd: 0.9, drop: -0.12, rev: 'cascade' },
    fin: { cr: 6.0, ct: 2.1, h: 6.3, sweep: 36, back: 1.8 },
    hstab: { half: 6.2, cr: 3.7, ct: 1.3, sweep: 32, dih: 6, back: 1.0 },
    gear: { base: 12.55, track: 7.6, h: 3.55, wheelR: 0.57, bogie: 2, noseR: 0.37 },
    fix: { yG: -3.55, zMain: 1.25, zNose: -11.3 },
    win: { rows: [{ h: 0.2, from: 5.9, to: 31.5 }], pitch: 0.53, w: 0.27, hgt: 0.38, doors: [4.6, 32.6], exits: [14.8, 15.7], cargo: [8.0, 26.0] },
    cock: { z: 2.3, s: 0.95, style: 'airbus' },
    livery: { style: 'modern', main: '#1c3f8f', accent: '#c8202a', reg: 'F-WNEO' },
  };

  /* ======================= 2. Геометрия (чистая математика, нужна и физике, и модели) ======================= */
  const smooth01 = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  function fusShape(s) {
    const zN = -s.wingPos * s.L, zT = zN + s.L, R = s.R, hs = s.hs || 1, lowK = s.lowK || 1;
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
    const hump = (z) => {
      if (!s.hump) return 0;
      const d = z - zN;
      return smooth01(d / 3.0) * (1 - smooth01((d - (s.hump.to - s.hump.fade)) / s.hump.fade));
    };
    const yTop = (z) => yC(z) + rAt(z) * hs * (1 + (s.hump ? s.hump.h * hump(z) : 0));
    const yBot = (z) => yC(z) - rAt(z) * hs * lowK;
    // «нож» хвоста (777): к концу хвостового конуса сечение сплющивается с боков
    const flatAt = (z) => (s.tail.flatX ? s.tail.flatX * smooth01((z - (zT - tl * 0.45)) / (tl * 0.45)) : 0);
    // образующая: от хвоста к носу
    const zs = [];
    const NT = 14, NN = 18;
    for (let i = 0; i <= NT; i++) zs.push(zT - tl * Math.pow(i / NT, 1.4));
    const mid0 = zT - tl, mid1 = zN + nl, nMid = s.hump ? 14 : 6;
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
        } else if (lowK !== 1) y *= lowK;
        const fl = flatAt(z); if (fl) x *= 1 - fl;
        pa.setX(i, x); pa.setY(i, y * hs + yC(z));
      }
    };
    return { zN, zT, R, hs, lowK, rAt, yC, yTop, yBot, profile, modify, hump };
  }

  function wingShape(s) {
    const w = s.wing, half = w.half || s.b / 2;
    let secs;
    if (s.delta) secs = s.delta.map(([x, le, ch]) => ({ x, le, ch }));
    else {
      const rk = w.rake;                     // скошенная законцовка (777, 787): [длина, во сколько раз хорда меньше]
      const hm = rk ? half - rk[0] : half;
      secs = [{ x: 0, le: 0, ch: w.cr }];
      if (w.kink) secs.push({ x: w.kink[0] * half, le: tan(w.sweep) * w.kink[0] * half, ch: w.kink[1] });
      secs.push({ x: hm, le: tan(w.sweep) * hm, ch: w.ct });
      if (rk) secs.push({ x: half, le: tan(w.sweep) * hm + rk[0] * tan(w.sweep + 22), ch: w.ct * (1 - rk[1]) * 0.9 + 0.1 * w.ct });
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
    const g = s.gear;
    if (s.fix) return { c, yG: s.fix.yG, zMain: s.fix.zMain, zNose: s.fix.zNose };
    const yG = -g.h;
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
      const y = F.yC(z) + 0.28 * s.R * F.hs;
      out.push({ x, y, z, r: e.r, len: e.len, type: e.type, pod: true, inner: true });
      if (e.pair) out.push({ x: x + e.r * 2.08, y, z: z + 0.15, r: e.r, len: e.len, type: e.type, pod: true });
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
    hard.push({ name: 'фюзеляж', pos: [0, r2(-s.R * hs * (s.lowK || 1) - 0.12), -2] });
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

  /* ----- Як-52: учебно-спортивный, звездообразный мотор, убирающееся шасси ----- */
  const YAK52 = { yG: -1.38, zN: -1.55, zM: 0.42, track: 2.7 };
  function yak52Def() {
    const m = 1290, kr = m / C.mass, cr = m / C.mass;
    return {
      id: 'yak52', name: 'Як-52', short: 'Як-52', role: 'Учебный пилотажный', price: 500, group: 'train',
      blurb: 'Двухместный учебный самолёт, на котором учились летать будущие лётчики. Мощный звездообразный мотор, крутит фигуры высшего пилотажа, а колёса после уборки немного выглядывают — так безопаснее садиться.',
      real: { maker: 'ОКБ Яковлева', country: 'СССР', year: 1976, seats: 2, rangeKm: 550, cruiseKmh: 270, lengthM: 7.7, spanM: 9.3, engines: 1, fact: 'Колёса у Як-52 убираются не до конца: если лётчик забудет их выпустить, самолёт сядет на колёса, а не на живот. Таких самолётов построили почти 2000.' },
      kind: 'prop',
      mass: m, fuelMax: 90, fuelStart: 70,
      S: 15.0, b: 9.3, c: 1.65,
      CL0: 0.28, CLa: 4.7, alphaStall: 16, CLpost: 0.95,
      CD0: 0.031, k: 0.065,
      flaps: { deg: [0, 15, 45], label: ['0°', '15°', '45°'], dCL: [0, 0.22, 0.5], dCD: [0, 0.015, 0.065], dAlpha: [0, -0.5, -1.2], dCm: [0, 0.015, 0.03], vfe: [999, 110, 100], rate: 0.4 },
      gearFixed: false, gearDrag: 0.012, gearTime: 5,
      Cm0: 0.03, Cma: -0.85, Cmq: -11, CmDe: 0.62, CmTrim: 0.12,
      Clb: -0.07, Clp: -0.46, Clr: 0.08, ClDa: 0.065, ClDr: 0.004,
      Cnb: 0.07, Cnr: -0.1, Cnp: -0.03, CnDr: 0.03, CnDa: -0.004,
      CYb: -0.33, CYdr: 0.055,
      I: [1650, 2550, 1250],
      propwash: 0.55, pFactor: 0.005,
      engine: { count: 1, Pmax: 268000, Tstatic: 5600, idleRpm: 700, maxRpm: 2900, fuelFlowMax: 0.019 },
      gear: [
        { name: 'nose', pos: [0, YAK52.yG, YAK52.zN], k: Math.round(36000 * kr), c: Math.round(3600 * cr), steer: 1 },
        { name: 'left', pos: [-YAK52.track / 2, YAK52.yG, YAK52.zM], k: Math.round(52000 * kr), c: Math.round(5200 * cr), brake: 1 },
        { name: 'right', pos: [YAK52.track / 2, YAK52.yG, YAK52.zM], k: Math.round(52000 * kr), c: Math.round(5200 * cr), brake: 1 },
      ],
      hard: [
        { name: 'левая консоль крыла', pos: [-4.65, -0.2, 0.3] }, { name: 'правая консоль крыла', pos: [4.65, -0.2, 0.3] },
        { name: 'хвост', pos: [0, -0.35, 4.9], soft: true }, { name: 'винт', pos: [0, -1.2, -2.45] }, { name: 'фюзеляж', pos: [0, -0.75, -0.3] },
      ],
      eyePos: [0, 0.72, -0.15],
      chase: { dist: 14, height: 3.8 },
      v: { s0: 50, s1: 57, r: 60, x: 66, y: 76, app: 70, cruise: 135, fe: 110, no: 160, ne: 194 },
      gLimit: [7, -5], hardVs: 2.8, crashVs: 4.8,
      maxSteer: 32 * DEG, brakeMu: 0.55, ap: 'kap140', climbRate: 1400,
    };
  }

  /* ----- Ан-28: двухмоторный турбовинтовой (физика считает оба мотора одним, как у Ан-2) ----- */
  function an28Def() {
    const m = 6100, kr = m / C.mass * 1.6, cr = m / C.mass * 1.3;
    return {
      id: 'an28', name: 'Ан-28', short: 'Ан-28', role: 'Местный двухмоторный', price: 600,
      blurb: 'Маленький самолёт для коротких полос на 18 пассажиров: высокое крыло, два турбовинтовых мотора и двойной хвост. Колёса не убираются, зато садится он почти на любую поляну.',
      real: { maker: 'ОКБ Антонова', country: 'СССР', year: 1969, seats: 18, rangeKm: 1360, cruiseKmh: 335, lengthM: 13.1, spanM: 22.1, engines: 2, fact: 'Даже если оба мотора остановятся, Ан-28 не сваливается в штопор, а плавно планирует — на его крыле стоят автоматические предкрылки.' },
      kind: 'prop',
      mass: m, fuelMax: 1500, fuelStart: 900,
      S: 39.7, b: 22.06, c: 1.9,
      CL0: 0.45, CLa: 4.9, alphaStall: 16, CLpost: 0.95,
      CD0: 0.05, k: 0.04,
      flaps: { deg: [0, 15, 25, 40], label: ['0°', '15°', '25°', '40°'], dCL: [0, 0.32, 0.55, 0.8], dCD: [0, 0.014, 0.035, 0.07], dAlpha: [0, -0.5, -1.0, -1.5], dCm: [0, 0.02, 0.03, 0.035], vfe: [999, 130, 120, 110], rate: 0.25 },
      gearFixed: true, gearDrag: 0,
      Cm0: 0.04, Cma: -1.1, Cmq: -15, CmDe: 0.45, CmTrim: 0.12,
      Clb: -0.11, Clp: -0.55, Clr: 0.09, ClDa: 0.036, ClDr: 0.004,
      Cnb: 0.075, Cnr: -0.11, Cnp: -0.03, CnDr: 0.028, CnDa: -0.005,
      CYb: -0.35, CYdr: 0.05,
      I: [18000, 36000, 22000],
      propwash: 0.35, pFactor: 0.001,
      engine: { count: 1, Pmax: 1430000, Tstatic: 21000, idleRpm: 900, maxRpm: 1700, fuelFlowMax: 0.11 },
      gear: [
        { name: 'nose', pos: [0, -1.79, -3.9], k: Math.round(36000 * kr), c: Math.round(3600 * cr), steer: 1 },
        { name: 'left', pos: [-1.6, -1.98, 0.48], k: Math.round(52000 * kr), c: Math.round(5200 * cr), brake: 1 },
        { name: 'right', pos: [1.6, -1.98, 0.48], k: Math.round(52000 * kr), c: Math.round(5200 * cr), brake: 1 },
      ],
      hard: [
        { name: 'левое крыло', pos: [-11.0, 1.85, -0.3] }, { name: 'правое крыло', pos: [11.0, 1.85, -0.3] },
        { name: 'хвост', pos: [0, -0.6, 7.6], soft: true },
        { name: 'левый винт', pos: [-2.67, -0.5, -2.2] }, { name: 'правый винт', pos: [2.67, -0.5, -2.2] },
        { name: 'фюзеляж', pos: [0, -1.25, -1.5] },
      ],
      eyePos: [-0.45, 0.62, -3.3],
      chase: { dist: 30, height: 7 },
      v: { s0: 55, s1: 64, r: 68, x: 78, y: 92, app: 80, cruise: 165, fe: 120, no: 185, ne: 205 },
      gLimit: [3.5, -1.5], hardVs: 2.8, crashVs: 4.8,
      maxSteer: 32 * DEG, brakeMu: 0.5, ap: 'kap140', climbRate: 1100,
    };
  }

  /* ----- записываем в общий список ----- */
  Object.assign(AIRCRAFT.c172, { real: { maker: 'Cessna', country: 'США', year: 1955, seats: 4, rangeKm: 1185, cruiseKmh: 226, lengthM: 8.3, spanM: 11.0, engines: 1, fact: 'Самый массовый самолёт в истории: построено больше 44 тысяч. На нём учились летать пилоты почти во всех странах мира.' } });
  Object.assign(AIRCRAFT.a320, { real: { maker: 'Airbus', country: 'Европа', year: 1987, seats: 180, rangeKm: 6300, cruiseKmh: 830, lengthM: 37.6, spanM: 35.8, engines: 2, fact: 'Первый пассажирский лайнер, которым управляют боковой ручкой, как джойстиком: команды пилота идут к рулям по проводам через компьютеры.' } });
  AIRCRAFT.an2 = an2Def();
  AIRCRAFT.yak52 = yak52Def();
  AIRCRAFT.an28 = an28Def();
  for (const id of Object.keys(SPECS)) AIRCRAFT[id] = jetDef(SPECS[id]);
  const ORDER = ['c172', 'shmel', 'yak52', 'an2', 'an28', 'strizh', 'yak40', 'tu134', 'a320', 'yak42', 'ssj100', 'kometa', 'tu154', 'mc21', 'b737', 'tu204', 'il62', 'il76', 'il86', 'a330', 'b787', 'il96', 'a350', 'b777', 'b747', 'an124', 'concorde', 'tu144', 'a380', 'an225'];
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

  const NEW = ['an2', 'yak52', 'an28'].concat(Object.keys(SPECS));
  window.Fleet = { SPECS, NEW, A320_MODEL, fusShape, wingShape, layout, enginePods };

  /* ======================= 4. 3D-модели ======================= */
  if (typeof THREE === 'undefined' || !window.ModelKit || typeof document === 'undefined') return;
  const K = window.ModelKit, M = K.M;
  const colOf = (x, alt) => (x === 'rainbow' ? (alt || '#5e35b1') : x);
  const QK = { low: 0.5, medium: 0.75, high: 1 };
  const segN = (q, n) => Math.max(6, Math.round(n * (QK[q] || 1)));
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const UPV = V3(0, 1, 0);

  /* ---------- профиль крыла и обвод по сечениям ---------- */
  const PROF_LO = [[0, 0], [0.025, 0.42], [0.09, 0.76], [0.28, 1], [0.55, 0.8], [0.8, 0.42], [1, 0.06]];
  const PROF_HI = [[0, 0], [0.008, 0.22], [0.025, 0.42], [0.05, 0.6], [0.09, 0.76], [0.17, 0.92], [0.28, 1], [0.42, 0.95], [0.55, 0.8], [0.68, 0.6], [0.8, 0.42], [0.9, 0.24], [1, 0.06]];
  const profAt = (c) => { const p = PROF_HI; for (let i = 1; i < p.length; i++) if (c <= p[i][0]) return lerp(p[i - 1][1], p[i][1], (c - p[i - 1][0]) / (p[i][0] - p[i - 1][0] || 1)); return p[p.length - 1][1]; };
  function foilRing(o) {
    const prof = o.q === 'low' ? PROF_LO : PROF_HI;
    const kt = o.sym ? 0.5 : 0.6, kb = o.sym ? 0.5 : 0.4;
    const ring = [];
    for (let i = 0; i < prof.length; i++) ring.push([prof[i][0], prof[i][1] * kt]);
    for (let i = prof.length - 2; i >= 1; i--) ring.push([prof[i][0], -prof[i][1] * kb]);
    return ring;
  }
  /* закрылок / руль: передняя кромка — ось вращения */
  const FLAP_RING = [[0, 0], [0.04, 0.5], [0.15, 0.9], [0.35, 1], [0.6, 0.72], [1, 0.08], [0.6, -0.12], [0.35, -0.3], [0.15, -0.42], [0.04, -0.34]];
  const SYM_HINGE = [[0, 0], [0.06, 0.8], [0.25, 1], [0.6, 0.6], [1, 0.06], [0.6, -0.6], [0.25, -1], [0.06, -0.8]];
  /* предкрылок: носок профиля чуть больше крыла, чтобы закрывать его в убранном положении */
  const SLAT_RING = (() => { const cs = [0.13, 0.09, 0.05, 0.025, 0.008], r = []; for (const c of cs) r.push([c - 0.006, profAt(c) * 0.6 * 1.06]); r.push([-0.008, 0]); for (let i = cs.length - 1; i >= 0; i--) r.push([cs[i] - 0.006, -profAt(cs[i]) * 0.4 * 1.06]); return r; })();

  /* обвод по сечениям: secs = [{x, y, le, ch, t, a}] — a: наклон сечения (0 — крыло, π/2 — вертикаль, для законцовок) */
  function loft(secs, o = {}) {
    const ring = o.ring || foilRing(o);
    const m = ring.length;
    const pos = [], uv = [], idx = [];
    let zMin = Infinity, zMax = -Infinity;
    for (const q of secs) { zMin = Math.min(zMin, q.le); zMax = Math.max(zMax, q.le + q.ch); }
    const sl = [0]; for (let i = 1; i < secs.length; i++) sl.push(sl[i - 1] + Math.hypot(secs[i].x - secs[i - 1].x, (secs[i].y || 0) - (secs[i - 1].y || 0)));
    const tot = sl[sl.length - 1] || 1;
    const put = (q, j, u) => {
      const [c, t] = ring[j], a = q.a || 0, off = t * q.t, z = q.le + c * q.ch;
      pos.push(q.x - off * Math.sin(a), (q.y || 0) + off * Math.cos(a), z);
      uv.push(u, (z - zMin) / (zMax - zMin || 1));
    };
    secs.forEach((q, i) => { for (let j = 0; j < m; j++) put(q, j, sl[i] / tot); });
    for (let s = 0; s < secs.length - 1; s++) for (let j = 0; j < m; j++) {
      const a = s * m + j, b = s * m + (j + 1) % m, c = (s + 1) * m + (j + 1) % m, d = (s + 1) * m + j;
      idx.push(a, b, c, a, c, d);
    }
    // законцовка (свои вершины — плоская грань)
    const cap = (q, u, flip) => {
      const base = pos.length / 3;
      for (let j = 0; j < m; j++) put(q, j, u);
      const a = q.a || 0, mid = (o.capT || 0) * q.t;
      pos.push(q.x - mid * Math.sin(a), (q.y || 0) + mid * Math.cos(a), q.le + q.ch * 0.45); uv.push(u, 0.5);
      for (let j = 0; j < m; j++) flip ? idx.push(base + m, base + (j + 1) % m, base + j) : idx.push(base + m, base + j, base + (j + 1) % m);
    };
    if (!o.noTip) cap(secs[secs.length - 1], 1, false);
    if (o.rootCap) cap(secs[0], 0, true);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
  /* сечения крыла с вырезами под закрылки и элероны: cuts = [{xa, xb, cf}] — там хорда короче на долю cf */
  function cutSecs(base, cuts) {
    const eps = 0.004;
    const interp = (x) => {
      let i = 1; while (i < base.length - 1 && base[i].x < x) i++;
      const a = base[i - 1], b = base[i], t = clamp((x - a.x) / (b.x - a.x || 1), 0, 1);
      return { x, le: lerp(a.le, b.le, t), ch: lerp(a.ch, b.ch, t), y: lerp(a.y || 0, b.y || 0, t), t: lerp(a.t, b.t, t) };
    };
    const cfAt = (x) => { for (const c of cuts) if (x > c.xa && x < c.xb) return c.cf; return 0; };
    const x0 = base[0].x, x1 = base[base.length - 1].x;
    const xs = new Set(base.map((q) => q.x));
    for (const c of cuts) { if (c.xa > x0 && c.xa < x1) xs.add(c.xa); if (c.xb > x0 && c.xb < x1) xs.add(c.xb); }
    const out = [];
    for (const x of [...xs].sort((a, b) => a - b)) {
      const before = x > x0 ? cfAt(x - eps) : null, after = x < x1 ? cfAt(x + eps) : null;
      const mk = (xx, cf) => { const q = interp(xx); q.x = xx; q.ch *= 1 - cf; return q; };
      if (before === null) out.push(mk(x, after));
      else if (after === null || before === after) out.push(mk(x, before));
      else { out.push(mk(x - eps, before)); out.push(mk(x + eps, after)); }
    }
    return out;
  }
  const mirrorX = (mesh) => { const m = mesh.clone(); m.scale.x *= -1; m.position.x *= -1; m.rotation.y *= -1; m.rotation.z *= -1; return m; };
  /* поверхность управления с осью по передней кромке. at(x) → {le, ch, y, t}; правая сторона; side −1 — зеркально */
  function hingeFoil(at, xa, xb, cf, o, mat, side) {
    const A0 = at(xa), B0 = at(xb);
    const teA = A0.le + A0.ch, teB = B0.le + B0.ch, dx = xb - xa;
    const fcA = cf * A0.ch, fcB = cf * B0.ch, fcM = (fcA + fcB) / 2;
    const len = Math.hypot(dx, teB - teA, B0.y - A0.y);
    const th = o.th || 0.3, gap = o.gap === undefined ? 0.03 : o.gap;
    const geo = loft([{ x: -len / 2 + gap, le: fcM - fcA, ch: fcA, y: 0, t: th * A0.t }, { x: len / 2 - gap, le: fcM - fcB, ch: fcB, y: 0, t: th * B0.t }], { ring: o.ring || FLAP_RING, rootCap: true });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.order = 'YZX';
    mesh.position.set((xa + xb) / 2, (A0.y + B0.y) / 2 + (o.yOff || 0) * (A0.t + B0.t) / 2, (teA + teB) / 2 - fcM * (o.back === undefined ? 1 : o.back));
    mesh.rotation.y = -Math.atan2(teB - teA, dx);
    mesh.rotation.z = Math.atan2(B0.y - A0.y, dx);
    return side < 0 ? mirrorX(mesh) : mesh;
  }
  /* интерцепторы: n щитков на одной оси по верху крыла перед закрылком */
  function spoilerSet(at, xa, xb, n, cfCut, mat, side) {
    const A0 = at(xa), B0 = at(xb), dx = xb - xa;
    const c0 = 0.6, c1 = 0.93;                                   // доли укороченной хорды
    const zA = A0.le + A0.ch * (1 - cfCut) * c0, zB = B0.le + B0.ch * (1 - cfCut) * c0;
    const topA = A0.y + A0.t * 0.6 * profAt(c0), topB = B0.y + B0.t * 0.6 * profAt(c0);
    const len = Math.hypot(dx, zB - zA, topB - topA);
    const geos = [], w = len / n;
    for (let i = 0; i < n; i++) {
      const xm = -len / 2 + w * (i + 0.5), f = (i + 0.5) / n, ch = lerp(A0.ch, B0.ch, f) * (1 - cfCut) * (c1 - c0), tt = lerp(A0.t, B0.t, f);
      const drop = tt * 0.6 * (profAt(c0) - profAt(c1));
      const g = new THREE.BoxGeometry(w - 0.06, Math.max(0.025, tt * 0.035), ch); g.translate(0, 0, ch / 2);
      g.rotateX(Math.atan2(drop, ch)); g.translate(xm, 0, 0); geos.push(g);
    }
    const mesh = new THREE.Mesh(K.mergeGeos(geos), mat);
    mesh.rotation.order = 'YZX';
    mesh.position.set((xa + xb) / 2, (topA + topB) / 2 + 0.008, (zA + zB) / 2);
    mesh.rotation.y = -Math.atan2(zB - zA, dx); mesh.rotation.z = Math.atan2(topB - topA, dx);
    return side < 0 ? mirrorX(mesh) : mesh;
  }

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
  function spinGeo(pts, seg, phi0, phiLen) {
    const arr = pts.slice().sort((a, b) => b[0] - a[0]).map(([z, r]) => new THREE.Vector2(Math.max(r, 0.001), -z));
    const g = new THREE.LatheGeometry(arr, seg, phi0 || 0, phiLen || Math.PI * 2);
    g.rotateX(-Math.PI / 2);
    return g;
  }
  const spin = (pts, seg, mat) => new THREE.Mesh(spinGeo(pts, seg), mat);
  /* стержень между двумя точками */
  function rod(a, b, r, mat, seg) {
    const len = a.distanceTo(b);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg || 6), mat);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(UPV, b.clone().sub(a).normalize());
    return m;
  }

  /* общая (кэшируемая) текстура вентилятора двигателя */
  let FAN_TEX = null;
  function fanTexture() {
    if (FAN_TEX) return FAN_TEX;
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#0c0e11'; g.fillRect(0, 0, 256, 256);
    g.translate(128, 128);
    for (let i = 0; i < 24; i++) {
      g.rotate(Math.PI * 2 / 24);
      const gr = g.createLinearGradient(-8, 0, 12, 0); gr.addColorStop(0, '#2b3036'); gr.addColorStop(0.5, '#9aa1a9'); gr.addColorStop(1, '#30353b');
      g.fillStyle = gr; g.beginPath(); g.moveTo(-3, -28); g.quadraticCurveTo(18, -80, 8, -126); g.lineTo(-12, -126); g.quadraticCurveTo(2, -80, -9, -28); g.closePath(); g.fill();
    }
    g.fillStyle = '#16191d'; g.beginPath(); g.arc(0, 0, 36, 0, 7); g.fill();
    FAN_TEX = new THREE.CanvasTexture(c); FAN_TEX.encoding = THREE.sRGBEncoding; FAN_TEX.userData = { shared: true };
    return FAN_TEX;
  }
  /* кок вентилятора со спиралью (как на настоящих двигателях) */
  let SPIN_TEX = null;
  function spinnerTexture() {
    if (SPIN_TEX) return SPIN_TEX;
    const c = document.createElement('canvas'); c.width = 128; c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#c7ccd2'; g.fillRect(0, 0, 128, 64);
    g.strokeStyle = '#1b1e22'; g.lineWidth = 7; g.beginPath(); g.moveTo(0, 64); g.quadraticCurveTo(40, 30, 64, 0); g.stroke();
    SPIN_TEX = new THREE.CanvasTexture(c); SPIN_TEX.encoding = THREE.sRGBEncoding; SPIN_TEX.userData = { shared: true };
    return SPIN_TEX;
  }

  /* зубчатый край сопла (шевроны, как у GEnx на 787): кольцо из треугольных лепестков */
  function chevronGeo(r, n, dz, inK) {
    const pos = [];
    for (let i = 0; i < n; i++) {
      const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2, am = (a0 + a1) / 2;
      pos.push(Math.sin(a0) * r, Math.cos(a0) * r, 0, Math.sin(a1) * r, Math.cos(a1) * r, 0, Math.sin(am) * r * inK, Math.cos(am) * r * inK, dz);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
    return g;
  }

  /* ---------- гондола двигателя по типу; центр в начале координат, вход спереди (−Z). Возвращает { g, fan } ----------
     hb — двухконтурный с коротким капотом (CFM56, GE90, Trent): виден газогенератор с конусом;
     hb + long — длинный общий капот со смешением потоков (ПС-90А, Д-18Т); lb — узкий длинный (Д-30, НК-8, АИ-25).
     rev: cascade — шов сдвижного капота реверса; bucket — ковши реверса на сопле (Ту-134, Ту-154). */
  function nacelle(e, P, q) {
    const g = new THREE.Group(), r = e.r, L = e.len, f = -L / 2, seg = segN(q, 32), hi = q !== 'low';
    const sep = e.type === 'hb' && !e.long;
    let shell;
    if (sep) shell = [[f, 0.86 * r], [f + 0.02 * L, 0.955 * r], [f + 0.07 * L, 0.995 * r], [f + 0.2 * L, r], [f + 0.42 * L, 0.985 * r], [f + 0.56 * L, 0.94 * r], [f + 0.64 * L, 0.87 * r]];
    else if (e.type === 'hb') shell = [[f, 0.86 * r], [f + 0.02 * L, 0.955 * r], [f + 0.08 * L, 0.995 * r], [f + 0.25 * L, r], [f + 0.6 * L, 0.98 * r], [f + 0.84 * L, 0.86 * r], [f + 0.95 * L, 0.72 * r]];
    else shell = [[f, 0.8 * r], [f + 0.025 * L, 0.93 * r], [f + 0.1 * L, 0.99 * r], [f + 0.2 * L, r], [f + 0.7 * L, 0.98 * r], [f + 0.9 * L, 0.86 * r], [f + L, 0.74 * r]];
    const sh = spin(shell, seg, P.nac); g.add(sh);
    const fl = e.flat;
    if (fl) { const pa = sh.geometry.attributes.position; for (let i = 0; i < pa.count; i++) if (pa.getY(i) < 0) pa.setY(i, pa.getY(i) * fl); sh.geometry.computeVertexNormals(); }
    const sy = fl ? (1 + fl) / 2 : 1;
    // губа воздухозаборника и тёмный канал до вентилятора
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.9 * r, 0.06 * r, hi ? 8 : 5, seg), P.metal); lip.position.z = f + 0.01 * L; lip.scale.y = sy; g.add(lip);
    const zFan = f + (e.type === 'lb' ? 0.08 : 0.11) * L;
    const duct = new THREE.Mesh(new THREE.CylinderGeometry(0.86 * r, 0.86 * r, zFan - f, seg, 1, true), P.duct); duct.rotation.x = Math.PI / 2; duct.position.z = (f + zFan) / 2; duct.scale.z = sy; g.add(duct);
    const fan = new THREE.Mesh(new THREE.CircleGeometry(0.86 * r, seg), P.fan); fan.position.z = zFan; g.add(fan);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.26 * r, 0.5 * r, segN(q, 16)), P.spinner); cone.rotation.x = -Math.PI / 2; cone.position.z = zFan - 0.24 * r; g.add(cone);
    if (e.rev === 'cascade' && hi) {
      const zs = sep ? f + 0.4 * L : f + 0.5 * L;
      const seam = new THREE.Mesh(new THREE.TorusGeometry(0.985 * r, 0.012 * r, 4, seg), P.dark); seam.position.z = zs; seam.scale.y = sy; g.add(seam);
    }
    if (sep) {
      // сопло наружного контура, газогенератор, сопло внутреннего контура и конус
      const zx = f + 0.64 * L;
      const back = new THREE.Mesh(new THREE.RingGeometry(0.56 * r, 0.86 * r, seg), P.dark); back.position.z = zx - 0.01; back.rotation.y = Math.PI; g.add(back);
      const core = spin([[zx - 0.04 * L, 0.6 * r], [f + 0.8 * L, 0.55 * r], [f + 0.93 * L, 0.42 * r]], segN(q, 24), P.core); g.add(core);
      const cex = new THREE.Mesh(new THREE.RingGeometry(0.22 * r, 0.42 * r, segN(q, 20)), P.dark); cex.position.z = f + 0.93 * L; cex.rotation.y = Math.PI; g.add(cex);
      const plug = new THREE.Mesh(new THREE.ConeGeometry(0.26 * r, 0.2 * L, segN(q, 16)), P.plug); plug.rotation.x = Math.PI / 2; plug.position.z = f + 0.93 * L + 0.1 * L; g.add(plug);
      if (e.chev) {
        const ch1 = new THREE.Mesh(chevronGeo(0.87 * r, 14, 0.07 * L, 0.93), P.nac); ch1.position.z = zx; g.add(ch1);
        const ch2 = new THREE.Mesh(chevronGeo(0.42 * r, 10, 0.05 * L, 0.88), P.core); ch2.position.z = f + 0.93 * L; g.add(ch2);
      }
    } else {
      const ze = e.type === 'hb' ? f + 0.95 * L : f + L, re = e.type === 'hb' ? 0.72 * r : 0.74 * r;
      const noz = spin([[ze - 0.06 * L, re * 1.02], [ze + 0.02 * L, re * 0.96]], segN(q, 24), P.core); g.add(noz);
      const hole = new THREE.Mesh(new THREE.CircleGeometry(re * 0.93, segN(q, 20)), P.dark); hole.position.z = ze + 0.015 * L; hole.rotation.y = Math.PI; g.add(hole);
      const plug = new THREE.Mesh(new THREE.ConeGeometry(re * 0.4, 0.12 * L, segN(q, 14)), P.core); plug.rotation.x = Math.PI / 2; plug.position.z = ze; g.add(plug);
      if (e.rev === 'bucket' && hi) {
        // ковши реверса: две створки сверху и снизу на сопле
        for (const a of [0, Math.PI]) {
          const bk = new THREE.Mesh(spinGeo([[ze - 0.14 * L, re * 1.08], [ze - 0.02 * L, re * 1.06]], 12, a - 1.1, 2.2), P.core); g.add(bk);
        }
        const sm = new THREE.Mesh(new THREE.TorusGeometry(re * 1.08, 0.01 * r, 4, seg), P.dark); sm.position.z = ze - 0.14 * L; g.add(sm);
      }
    }
    return { g, fan };
  }

  /* ---------- шасси ---------- */
  function gearKit(q) {
    const cache = {}, hi = q !== 'low';
    const tire = (r, w) => {
      const k = 't' + r.toFixed(3) + '_' + w.toFixed(3);
      if (!cache[k]) {
        const pr = hi ? [[0.58, -0.5], [0.86, -0.5], [0.96, -0.42], [1, -0.26], [1, 0.26], [0.96, 0.42], [0.86, 0.5], [0.58, 0.5]] : [[0.6, -0.5], [1, -0.5], [1, 0.5], [0.6, 0.5]];
        const g = new THREE.LatheGeometry(pr.map(([a, b]) => new THREE.Vector2(a * r, b * w)), hi ? 22 : 12);
        g.rotateZ(Math.PI / 2); cache[k] = g;
      }
      return cache[k];
    };
    const hub = (r, w) => { const k = 'h' + r.toFixed(3) + '_' + w.toFixed(3); if (!cache[k]) { cache[k] = new THREE.CylinderGeometry(r * 0.6, r * 0.6, w * 0.92, hi ? 16 : 8); cache[k].rotateZ(Math.PI / 2); } return cache[k]; };
    return {
      hi, tire, hub,
      paint: M({ color: 0xd9dde2, roughness: 0.45, metalness: 0.35 }),
      chrome: M({ color: 0xe3e7ec, roughness: 0.12, metalness: 0.95 }),
      hubM: M({ color: 0x9aa0a6, roughness: 0.35, metalness: 0.7 }),
      rubber: M({ color: 0x141414, roughness: 0.92 }),
      door: null,
    };
  }
  /* одна стойка: начало координат — точка крепления, центр колёс на глубине len.
     o: { wr, ww, axles (1|2|3), per (колёс на оси: 1|2|4), side (±1 — куда «наружу»), brace, door, doorMat, links, fwdTilt } */
  function gearUnit(len, o, GK) {
    const g = new THREE.Group();
    const wr = o.wr, ww = o.ww || wr * 0.62, sr = Math.max(0.05, wr * 0.15);
    const up = new THREE.Mesh(new THREE.CylinderGeometry(sr * 1.3, sr * 1.3, len * 0.58, GK.hi ? 10 : 6), GK.paint); up.position.y = -len * 0.29; g.add(up);
    const pis = new THREE.Mesh(new THREE.CylinderGeometry(sr * 0.85, sr * 0.85, len * 0.5, GK.hi ? 10 : 6), GK.chrome); pis.position.y = -len * 0.72; g.add(pis);
    if (GK.hi && o.links !== false) {
      // шлиц-шарнир (ножницы) спереди стойки
      const a = V3(0, -len * 0.5, -sr * 1.2), b = V3(0, -len * 0.68, -sr * 3.2), c = V3(0, -len * 0.86, -sr * 1.1);
      g.add(rod(a, b, sr * 0.35, GK.paint, 4), rod(b, c, sr * 0.35, GK.paint, 4));
    }
    if (o.brace) {
      const sd = o.side || 1;
      g.add(rod(V3(0, -len * 0.42, 0), V3(-sd * len * 0.42, -len * 0.04, sr), sr * 0.5, GK.paint, 6));
    }
    const axles = o.axles || 1, per = o.per || 2, pitch = o.pitch || wr * 2.25;
    const rows = axles === 3 ? [-pitch, 0, pitch] : axles === 2 ? [-pitch / 2, pitch / 2] : [0];
    const xs = per === 1 ? [0] : per === 4 ? [-ww * 1.68, -ww * 0.56, ww * 0.56, ww * 1.68] : [-ww * 0.62, ww * 0.62];
    if (axles > 1) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(sr * 1.5, sr * 1.3, rows[rows.length - 1] - rows[0] + wr * 0.5), GK.paint); beam.position.y = -len; g.add(beam);
    }
    for (const z of rows) {
      if (per > 1) { const ax = new THREE.Mesh(new THREE.CylinderGeometry(sr * 0.55, sr * 0.55, (xs[xs.length - 1] - xs[0]) + ww * 0.6, 6), GK.paint); ax.rotation.z = Math.PI / 2; ax.position.set(0, -len, z); g.add(ax); }
      for (const x of xs) {
        const t = new THREE.Mesh(GK.tire(wr, ww), GK.rubber); t.position.set(x, -len, z); g.add(t);
        const h = new THREE.Mesh(GK.hub(wr, ww), GK.hubM); h.position.copy(t.position); g.add(h);
      }
    }
    if (o.door && o.doorMat) {
      // створка на стойке (снаружи)
      const sd = o.side || 1, dh = len * 0.62, dw = Math.max(wr * 1.5, 0.5);
      const d = new THREE.Mesh(new THREE.BoxGeometry(0.035, dh, dw), o.doorMat);
      d.position.set(sd * (sr * 1.6 + 0.04), -dh / 2 - len * 0.04, 0); g.add(d);
    }
    return g;
  }

  /* ---------- текстура фюзеляжа: раскраска, иллюминаторы, двери, кабина, номер ---------- */
  function fleetLivery(s, skin) {
    const qd = K.quality({}) === 'low' ? 2 : 1;
    const W = (s.L > 44 ? 4096 : s.L > 22 ? 2048 : 1024) / qd, H = (s.L > 44 ? 1024 : 512) / qd;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    const lv = s.livery || {}, classic = skin.id === 'classic';
    const Rh = s.R * (s.hs || 1), circ = 2 * Math.PI * Rh;
    const vOf = (h) => Math.acos(clamp(h / Rh, -1, 1)) / (2 * Math.PI);
    const X = (d) => W * (1 - d / s.L);          // d — метры от носа
    const pxM = W / s.L, pxV = H / circ;          // пикселей на метр вдоль и по кругу
    const rows = s.win.rows.map((r) => Object.assign({ vv: r.v !== undefined ? r.v : vOf(r.h * s.R) }, r));
    // правый борт — нижняя половина холста (v<0.5 → y = (1−v)·H), левый — верхняя
    const both = (fn) => { fn((v) => v * H, -1); fn((v) => (1 - v) * H, 1); };
    const band = (Y, v0, v1, x0, x1) => { const y0 = Y(v0), y1 = Y(v1); g.fillRect(x0 || 0, Math.min(y0, y1), (x1 || W) - (x0 || 0), Math.abs(y1 - y0)); };
    const vr = rows[0].vv;
    if (classic && lv.style) {
      g.fillStyle = '#f4f5f7'; g.fillRect(0, 0, W, H);
      if (lv.style === 'soviet' || lv.style === 'retro' || lv.style === 'stripe2') {
        const dv = 0.42 / circ;
        g.fillStyle = lv.belly || '#c9ced6'; g.fillRect(0, (vr + dv + 0.5 / circ) * H, W, (1 - 2 * (vr + dv + 0.5 / circ)) * H);
        both((Y) => {
          g.fillStyle = lv.main; band(Y, vr - dv, vr + dv, 0, X(0.3));
          if (lv.style === 'stripe2') { g.fillStyle = lv.accent; band(Y, vr + dv + 0.05 / circ, vr + dv + 0.3 / circ, 0, X(0.6)); }
          else { g.fillStyle = lv.main; band(Y, vr + dv + 0.12 / circ, vr + dv + 0.2 / circ, 0, X(0.6)); }
        });
      } else if (lv.style === 'modern') {
        g.fillStyle = '#e3e7ec'; g.fillRect(0, 0.37 * H, W, 0.26 * H);
        const xt = W - (W - X(s.L * 0.8)), xb = X(s.L * 0.965), dxa = 0.9 * pxM;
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
    // тонкие линии обшивки (стыки панелей) — только в классике
    if (classic) {
      g.strokeStyle = 'rgba(60,70,82,0.18)'; g.lineWidth = Math.max(1, pxM * 0.02);
      for (let d = 2.5; d < s.L - 1; d += 2.2) { g.beginPath(); g.moveTo(X(d), 0); g.lineTo(X(d), H); g.stroke(); }
    }
    // иллюминаторы
    const rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); g.fill(); };
    const ww = Math.max(3, s.win.w * pxM), wh = Math.max(4, s.win.hgt * pxV);
    const doors = s.win.doors || [], exits = s.win.exits || [];
    const blocked = (d) => doors.some((q) => Math.abs(q - d) < 0.75) || exits.some((q) => Math.abs(q - d) < 0.3);
    for (const r of rows) both((Y) => {
      const pitch = r.pitch || s.win.pitch;
      for (let d = r.from; d <= r.to + 0.01; d += pitch) {
        if (r === rows[0] && blocked(d)) continue;
        const x = X(d), y = Y(r.vv);
        g.fillStyle = 'rgba(205,212,220,0.95)'; rr(x - ww / 2 - 1.5, y - wh / 2 - 1.5, ww + 3, wh + 3, ww * 0.45);
        g.fillStyle = '#121a24'; rr(x - ww / 2, y - wh / 2, ww, wh, ww * 0.42);
        g.fillStyle = 'rgba(160,190,220,0.22)'; rr(x - ww / 2 + 1, y - wh / 2 + 1, ww * 0.5, wh * 0.45, ww * 0.25);
      }
    });
    // двери: контур, ручка и окошко
    g.lineWidth = Math.max(2, pxM * 0.045);
    const hr = rows[0].h !== undefined ? rows[0].h * s.R : 0;
    const door = (Y, d, h0, h1, wM, win, yv) => {
      const y0 = Y(vOf(Math.min(Rh * 0.95, h1))), y1 = Y(vOf(h0)), x0 = X(d) - wM / 2 * pxM;
      g.strokeStyle = 'rgba(55,64,76,0.9)'; g.strokeRect(x0, Math.min(y0, y1), wM * pxM, Math.abs(y1 - y0));
      if (win) { g.fillStyle = '#121a24'; rr(X(d) - ww * 0.4, Y(yv) - wh * 0.35, ww * 0.8, wh * 0.7, ww * 0.3); }
      g.fillStyle = 'rgba(55,64,76,0.9)'; g.fillRect(X(d) + wM * 0.28 * pxM, (y0 + y1) / 2 - 2, Math.max(3, 0.12 * pxM), 4);
    };
    for (const d of doors) both((Y) => door(Y, d, hr - 1.05, hr + 0.78, 0.86, true, rows[0].vv));
    for (const d of exits) both((Y) => door(Y, d, hr - 0.55, hr + 0.45, 0.5, true, rows[0].vv));
    if (rows[1] && s.win.updoors) { const h2 = rows[1].h * s.R; for (const d of s.win.updoors) both((Y) => door(Y, d, h2 - 1.0, h2 + 0.75, 0.86, true, rows[1].vv)); }
    for (const d of s.win.ldoors || []) both((Y) => door(Y, d, -Rh * 0.72, -Rh * 0.72 + 1.65, 0.8, false));
    for (const d of s.win.cargo || []) both((Y) => door(Y, d, -Rh * 0.86, -Rh * 0.86 + Math.min(1.7, Rh * 0.55), Math.min(2.7, s.R * 0.9), false));
    // остекление кабины
    const ck = s.cock, k = ck.s, v0 = ck.v0 || 0;
    const PANES = {
      airbus: [[[0, 0.006], [0.82, 0.006], [1.0, 0.074], [0.14, 0.074]], [[0.22, 0.084], [1.08, 0.084], [1.24, 0.15], [0.46, 0.15]], [[0.56, 0.16], [1.32, 0.16], [1.4, 0.214], [0.86, 0.214]]],
      boeing: [[[0, 0.006], [0.78, 0.006], [0.95, 0.07], [0.12, 0.07]], [[0.2, 0.08], [1.02, 0.08], [1.16, 0.14], [0.42, 0.14]], [[0.5, 0.15], [1.2, 0.15], [1.26, 0.198], [0.74, 0.205]]],
      b787: [[[0, 0.006], [1.06, 0.006], [1.3, 0.095], [0.18, 0.095]], [[0.36, 0.106], [1.5, 0.106], [1.62, 0.19], [0.78, 0.2]]],
      soviet: [[[0, 0.006], [0.6, 0.006], [0.74, 0.058], [0.1, 0.058]], [[0.16, 0.066], [0.84, 0.066], [0.98, 0.118], [0.34, 0.118]], [[0.44, 0.126], [1.1, 0.126], [1.2, 0.172], [0.64, 0.176]], [[0.72, 0.012], [1.16, 0.012], [1.22, 0.05], [0.84, 0.05]]],
    };
    PANES.a350 = PANES.airbus;
    const panes = PANES[ck.style] || PANES.airbus;
    const poly = (Y, pts) => { g.beginPath(); pts.forEach(([dz, v], i) => { const x = X(ck.z + dz * k), y = Y(v0 + v); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); g.fill(); };
    both((Y) => {
      if (ck.style === 'a350') { g.fillStyle = '#16191d'; poly(Y, [[-0.25, 0.0], [1.75, 0.0], [1.95, 0.12], [1.6, 0.235], [0.7, 0.2], [0.05, 0.12]]); }
      g.fillStyle = '#0d151d';
      for (const p of panes) poly(Y, p);
      g.fillStyle = 'rgba(150,190,230,0.18)';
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
    // бортовой номер у хвоста, над полосой. Правый борт на холсте перевёрнут по вертикали, левый — по горизонтали
    if (classic && lv.reg) {
      const fh = Math.max(10, 0.55 * pxV), d = s.L * 0.8;
      g.font = `bold ${Math.round(fh)}px Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = lv.style === 'modern' ? '#2a2f36' : lv.main;
      both((Y, sd) => {
        const y = Y(Math.max(0.03, vr - 0.75 / circ));
        g.save(); g.translate(X(d), y); g.scale(sd > 0 ? 1 : -1, sd > 0 ? -1 : 1); g.fillText(lv.reg, 0, 0); g.restore();
      });
    }
    const tx = new THREE.CanvasTexture(c);
    tx.encoding = THREE.sRGBEncoding; tx.anisotropy = 8;
    tx.userData = { glow: K.glowMap(skin, 1024, 512, [0.25, 0.75]) };
    return tx;
  }

  /* цвета и материалы деталей для выбранной раскраски */
  function palette(s, skin) {
    const lv = s.livery || {}, classic = skin.id === 'classic' && !!lv.style;
    const metal = !!skin.metal;
    const P = {};
    P.classic = classic;
    P.wing = classic ? M({ color: 0xd3d7dc, roughness: 0.42, metalness: 0.32 }) : K.wingMat(skin);
    P.flap = classic ? M({ color: 0xc9ced4, roughness: 0.46, metalness: 0.35 }) : P.wing;
    P.le = M({ color: 0xc6ccd3, roughness: 0.22, metalness: 0.85 });            // кромки — некрашеный металл
    const soviet = lv.style === 'soviet' || lv.style === 'stripe2';
    const tailCol = classic ? (soviet || lv.style === 'plain' ? '#f4f5f7' : lv.main) : colOf(skin.tail);
    P.tail = M({ color: tailCol, roughness: metal ? 0.25 : 0.34, metalness: metal ? 0.75 : 0.12 });
    P.accentCol = classic ? lv.accent : colOf(skin.accent, '#ffffff');
    P.mainCol = classic ? lv.main : colOf(skin.main);
    P.bodyCol = classic ? '#f4f5f7' : colOf(skin.body);
    const nacCol = classic ? (lv.style === 'modern' ? lv.main : soviet ? '#c2c7ce' : '#eceef1') : colOf(skin.wing || skin.body);
    P.nac = M({ color: nacCol, roughness: 0.3, metalness: metal ? 0.75 : (classic && soviet ? 0.5 : 0.22), side: THREE.DoubleSide });
    P.belly = M({ color: classic ? (lv.belly || '#e3e7ec') : colOf(skin.body), roughness: 0.4, metalness: metal ? 0.7 : (classic && soviet ? 0.45 : 0.15) });
    P.bodyM = M({ color: P.bodyCol, roughness: 0.34, metalness: metal ? 0.75 : 0.12 });
    P.tip = M({ color: classic ? (soviet ? '#f4f5f7' : lv.main) : colOf(skin.tail), roughness: 0.34, metalness: 0.15 });
    P.metal = M({ color: 0xc9ced4, roughness: 0.22, metalness: 0.9 });
    P.core = M({ color: 0x9ba1a8, roughness: 0.32, metalness: 0.85, side: THREE.DoubleSide });
    P.plug = M({ color: 0x5c6168, roughness: 0.45, metalness: 0.7 });
    P.dark = M({ color: 0x15171a, roughness: 0.6, metalness: 0.3, side: THREE.DoubleSide });
    P.duct = M({ color: 0x2a2e33, roughness: 0.5, metalness: 0.5, side: THREE.DoubleSide });
    P.fan = new THREE.MeshStandardMaterial({ map: fanTexture(), roughness: 0.45, metalness: 0.55, side: THREE.DoubleSide });
    P.spinner = new THREE.MeshStandardMaterial({ map: spinnerTexture(), roughness: 0.3, metalness: 0.6 });
    P.ant = M({ color: 0x2c3036, roughness: 0.5, metalness: 0.3 });
    P.flag = M({ color: '#c8202a', roughness: 0.45 });
    P.band = M({ color: classic ? lv.main : P.mainCol, roughness: 0.45 });
    P.glass = M({ color: 0x0d1418, roughness: 0.06, metalness: 0.7 });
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

  /* законцовка крыла в осях конца крыла (x — наружу, y — вверх, z — назад от передней кромки конца).
     type: blended (737, Ту-204, Ил-96), canted (747, A330), sharklet (A320neo), curved (A350), fence (A380), saber (SSJ) */
  function wingletGeo(type, h, ct, tt, q) {
    const secs = [], n = q === 'low' ? 4 : 9;
    const add = (x, y, a, le, ch, t) => secs.push({ x, y, a, le, ch, t });
    if (type === 'fence') {
      const up = [], dn = [];
      for (const [arr, sg, hh] of [[up, 1, h * 0.62], [dn, -1, h * 0.45]]) {
        arr.push({ x: 0.02, y: 0, a: sg * Math.PI / 2, le: ct * 0.1, ch: ct * 0.85, t: tt * 0.6 });
        arr.push({ x: 0.02, y: sg * hh, a: sg * Math.PI / 2, le: ct * 0.62, ch: ct * 0.28, t: tt * 0.3 });
      }
      return [loft(up, { sym: true, rootCap: true, q }), loft(dn, { sym: true, rootCap: true, q })];
    }
    const P = { blended: [0.22, 1.42, 30, 0.33], canted: [0.12, 1.05, 34, 0.42], sharklet: [0.55, 1.36, 32, 0.32], curved: [0.85, 1.4, 52, 0.22], saber: [0.35, 1.25, 38, 0.36] }[type] || [0.22, 1.42, 30, 0.33];
    const [rbK, aEnd, sw, tipK] = P, rb = rbK * h;
    const arc = rb * aEnd;
    const total = Math.max(arc, h) + (h > arc ? 0 : 0);
    let x = 0, y = 0, sl = 0;
    for (let i = 0; i <= n; i++) {
      const f = i / n, s2 = f * total;
      let a;
      if (s2 <= arc) { a = s2 / rb; x = rb * Math.sin(a); y = rb * (1 - Math.cos(a)); }
      else { a = aEnd; const d = s2 - arc; x = rb * Math.sin(aEnd) + d * Math.cos(aEnd); y = rb * (1 - Math.cos(aEnd)) + d * Math.sin(aEnd); }
      sl = s2;
      const ch = ct * lerp(1, tipK, Math.pow(f, 0.8));
      add(x, y, a, sl * tan(sw) + (ct - ch) * 0.2, ch, tt * lerp(1, 0.5, f));
    }
    const out = [loft(secs, { sym: true, q })];
    if (type === 'saber') out.push(loft([{ x: 0.05, y: 0, a: -Math.PI / 2, le: ct * 0.15, ch: ct * 0.7, t: tt * 0.6 }, { x: 0.18, y: -h * 0.4, a: -Math.PI / 2 - 0.25, le: ct * 0.62, ch: ct * 0.3, t: tt * 0.3 }], { sym: true, rootCap: true, q }));
    return out;
  }

  /* лопаточная антенна: высота h, хорда c */
  function bladeGeo(h, c) {
    const g = loft([{ x: 0, le: 0, ch: c, y: 0, t: c * 0.12 }, { x: h, le: c * 0.75, ch: c * 0.35, y: 0, t: c * 0.06 }], { sym: true, q: 'low' });
    g.rotateZ(Math.PI / 2);
    return g;
  }

  /* ---------- параметрический лайнер ---------- */
  function buildAirliner(s, opts = {}) {
    const q = opts.q || 'high', hi = q !== 'low', top = q === 'high';
    const root = new THREE.Group(), parts = { movers: [], fans: [] };
    const skin = K.skinOf(opts.skin);
    const F = fusShape(s), W = wingShape(s), G = layout(s), P = palette(s, skin), GK = gearKit(q);
    const R = s.R, hs = F.hs, lv = s.livery || {}, w = s.wing;
    const sizeK = Math.max(s.L, s.b) / 37.6;
    const bin = new K.Bin(), st = (m) => { bin.add(m); return m; };
    const highWing = w.y > 0;

    // фюзеляж из двух половин (при аварии разламывается)
    const body = K.liveryMat(s.id, skin, { roughness: 0.3, metalness: skin.metal ? 0.75 : 0.12 });
    const SEG = segN(q, 56);
    const [fusB, fus] = K.splitLathe(F.profile, -(W.z0 + W.secs[0].ch * 0.5), SEG, body, F.modify);
    for (const f of [fus, fusB]) { fixSeam(f, SEG); root.add(f); }
    parts.eyeHide = [fus, fusB];

    // крыло с вырезами под закрылки и элероны
    const half = W.half, xe = w.rake ? half - w.rake[0] : half;
    const xk = w.kink ? w.kink[0] * half : half * 0.36, x0 = R * (highWing ? 0.75 : 1.0);
    const fIn = [x0 + 0.1, xk - 0.1], fOut = [xk + 0.1, xe * 0.7], ail = [xe * 0.72, xe * 0.95];
    const CF = 0.27;
    const cuts = [{ xa: fIn[0], xb: fIn[1], cf: CF }, { xa: fOut[0], xb: fOut[1], cf: CF }, { xa: ail[0], xb: ail[1], cf: CF }];
    const wR = new THREE.Mesh(loft(cutSecs(W.secs, cuts), { q }), P.wing); wR.position.set(0, W.y0, W.z0);
    st(wR); st(mirrorX(wR));
    const tip = W.at(half), dihA = Math.atan(tan(w.dih || 0));
    for (const side of [1, -1]) {
      const sf = side > 0 ? 'R' : 'L';
      const fi = hingeFoil(W.at, fIn[0], fIn[1], CF, { back: 1.07 }, P.flap, side);
      const fo = hingeFoil(W.at, fOut[0], fOut[1], CF, { back: 1.07 }, P.flap, side);
      const ai = hingeFoil(W.at, ail[0], ail[1], CF, { back: 1.05 }, P.flap, side);
      parts['f' + sf] = fi; parts['f' + sf + '2'] = fo; parts['a' + sf] = ai;
      root.add(fi, fo, ai);
      for (const [fm, xa, xb] of [[fi, fIn[0], fIn[1]], [fo, fOut[0], fOut[1]]]) {
        const fc = W.at((xa + xb) / 2).ch * CF;
        parts.movers.push({ o: fm, by: 'flaps', base: fm.position.clone(), d: V3(0, -0.1 * fc, 0.5 * fc) });
      }
      if (w.spoilers) { const sp = spoilerSet(W.at, fOut[0] + 0.2, fOut[1] - 0.2, w.spoilers, CF, P.flap, side); parts['sp' + sf] = sp; root.add(sp); }
    }
    // предкрылки: одна сетка на оба крыла, выдвигаются вперёд и вниз
    if (w.slats) {
      const sb = new K.Bin(), segs = [[x0 + 0.4, xk - 0.1]];
      const nO = Math.max(2, Math.round((xe * 0.97 - xk) / Math.max(3, 4 * sizeK)));
      for (let i = 0; i < nO; i++) segs.push([lerp(xk + 0.1, xe * 0.97, i / nO) + 0.05, lerp(xk + 0.1, xe * 0.97, (i + 1) / nO) - 0.05]);
      const rel = (x) => { const a = W.at(x); return { x, le: a.le - W.z0, ch: a.ch, y: a.y - W.y0, t: a.t }; };
      for (const [xa, xb] of segs) {
        const m = new THREE.Mesh(loft([rel(xa), rel(xb)], { ring: SLAT_RING, rootCap: true }), P.le); m.position.set(0, W.y0, W.z0);
        sb.add(m); sb.add(mirrorX(m));
      }
      const sl = sb.build('slats'); root.add(sl);
      const c = W.at(half * 0.5).ch;
      parts.movers.push({ o: sl, by: 'flapsAny', base: V3(0, 0, 0), d: V3(0, -0.03 * c, -0.075 * c) });
    }
    // «зуб» на передней кромке (Ил-62)
    if (w.claw) {
      const xc = w.claw * half, rel = (x) => { const a = W.at(x); return { x, le: a.le - W.z0 - a.ch * 0.045, ch: a.ch, y: a.y - W.y0, t: a.t * 1.02 }; };
      const m = new THREE.Mesh(loft([rel(xc), rel(half * 0.985)], { ring: SLAT_RING, rootCap: true }), P.wing); m.position.set(0, W.y0, W.z0); st(m); st(mirrorX(m));
    }
    // аэродинамические гребни (Ту-134, Ту-154)
    for (const eta of w.fences || []) {
      const x = eta * half, a = W.at(x), hF = Math.max(0.16, 0.2 * sizeK);
      const fm = new THREE.Mesh(new THREE.BoxGeometry(0.04, hF, a.ch * 0.82), P.wing);
      fm.position.set(x, a.y + a.t * 0.5 + hF / 2 - 0.04, a.le + a.ch * 0.38); fm.rotation.z = dihA; st(fm); st(mirrorX(fm));
    }
    // обтекатели направляющих закрылков («каноэ»)
    if (w.canoes && hi) {
      const engX = (s.eng.pos === 'wing' ? s.eng.eta : []).map((e) => e * half);
      const n = w.canoes, xa = fIn[0] + Math.min(1.2, (fIn[1] - fIn[0]) * 0.4), xb = fOut[1] - 0.4;
      for (let i = 0; i < n; i++) {
        const x = n === 1 ? (xa + xb) / 2 : lerp(xa, xb, i / (n - 1));
        if (engX.some((ex) => Math.abs(ex - x) < 1.0)) continue;
        const a = W.at(x), Lc = a.ch * 0.92, rc = Math.max(0.12, a.ch * 0.07), z0c = a.le + a.ch * 0.42;
        const cm = spin([[z0c, 0.01], [z0c + 0.14 * Lc, 0.62 * rc], [z0c + 0.4 * Lc, rc], [z0c + 0.72 * Lc, 0.8 * rc], [z0c + Lc, 0.05]], segN(q, 12), P.flap);
        cm.scale.x = 0.55; cm.position.set(x, a.y - a.t * 0.32 - rc * 0.42, 0); st(cm); st(mirrorX(cm));
      }
    }
    // законцовки
    if (w.winglet && w.winglet !== 'raked') {
      for (const geo of wingletGeo(w.winglet, w.wl || 2, tip.ch, tip.t, q)) {
        const m = new THREE.Mesh(geo, P.tip); m.position.set(half - 0.03, tip.y, tip.le); m.rotation.z = dihA; st(m); st(mirrorX(m));
      }
    }
    // обтекатель стыка крыла с фюзеляжем
    if (!highWing) {
      const fair = new THREE.Mesh(new THREE.SphereGeometry(1, segN(q, 24), segN(q, 14)), P.belly);
      fair.scale.set(R * 1.04, R * hs * 0.42, W.secs[0].ch * 0.86); fair.position.set(0, -R * hs * 0.7, W.z0 + W.secs[0].ch * 0.52); st(fair);
    } else {
      const fair = new THREE.Mesh(new THREE.SphereGeometry(1, segN(q, 24), segN(q, 14)), P.bodyM);
      fair.scale.set(R * 0.85, R * hs * 0.34, W.secs[0].ch * 0.8); fair.position.set(0, F.yTop(W.z0 + W.secs[0].ch * 0.5) - R * hs * 0.16, W.z0 + W.secs[0].ch * 0.5); st(fair);
    }

    // гондолы шасси на крыле (Ту-134, Ту-154)
    const gear = s.gear, yG = G.yG, track = gear.track, wr = gear.wheelR;
    if (gear.pods) {
      const a = W.at(track / 2), len = a.ch * 1.15, pr = wr * (gear.bogie >= 6 ? 1.55 : 1.4);
      for (const sd of [1, -1]) {
        const pod = spin([[-0.5 * len, 0.02], [-0.42 * len, 0.55 * pr], [-0.2 * len, pr], [0.12 * len, pr], [0.4 * len, 0.55 * pr], [0.5 * len, 0.03]], segN(q, 18), P.wing);
        pod.position.set(sd * track / 2, a.y - a.t * 0.2, a.le + a.ch * 0.88); st(pod);
      }
    }
    // боковые обтекатели шасси на фюзеляже (Ил-76, Ан-124, Ан-225)
    // боковые обтекатели шасси: от борта фюзеляжа вниз почти до верха колёс
    const blis = { top: -R * hs * F.lowK * 0.45, bot: yG + wr * 2.25 };
    if (gear.fuselage) {
      const fz = gear.fuselage, len = fz.rows * fz.pitch + wr * 3.2;
      const yc = (blis.top + blis.bot) / 2, sy = Math.max(0.4, (blis.top - blis.bot) / 2);
      for (const sd of [1, -1]) {
        const bl = new THREE.Mesh(new THREE.SphereGeometry(1, segN(q, 28), segN(q, 14)), P.belly);
        bl.scale.set(R * 0.4, sy * 1.15, len / 2); bl.position.set(sd * R * 0.74, yc, G.zMain); st(bl);
        const cy = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, len * 0.7, segN(q, 28), 1, true), P.belly);
        cy.rotation.x = Math.PI / 2; cy.scale.set(R * 0.4, 1, sy * 1.15); cy.position.copy(bl.position); st(cy);
      }
    }

    // двигатели
    for (const p of enginePods(s)) for (const sd of [-1, 1]) {
      const e = Object.assign({}, s.eng, { r: p.r, len: p.len, type: p.type });
      if (p.pod && s.eng.pair && p.inner) e.rev = null;          // у Ил-62 реверс только на внешних
      const n = nacelle(e, P, q);
      n.g.position.set(sd * p.x, p.y, p.z);
      n.g.remove(n.fan); n.fan.position.set(sd * p.x, p.y, p.z + n.fan.position.z); root.add(n.fan); parts.fans.push(n.fan);
      st(n.g);
      if (!p.pod) {
        // пилон: от гондолы вверх-назад к нижней поверхности крыла
        const yTop = p.y + p.r * (s.eng.flat ? 0.8 : 0.84), hgt = Math.max(0.3, p.wingY - yTop + 0.25);
        const zA = p.z - p.len * 0.3, chA = p.len * (e.type === 'hb' && !e.long ? 0.98 : 0.86);
        const zB = zA + p.len * 0.2, chB = Math.max(p.len * 0.6, p.le + p.ch * 0.62 - zB);
        const geo = loft([{ x: 0, le: zA, ch: chA, y: 0, t: p.r * 0.34 }, { x: hgt, le: zB, ch: chB, y: 0, t: p.r * 0.3 }], { sym: true, rootCap: true, q });
        geo.rotateZ(Math.PI / 2);
        const py = new THREE.Mesh(geo, P.nac); py.position.set(sd * p.x, yTop, 0); st(py);
      } else {
        // короткое крыло-пилон от фюзеляжа (или от соседней гондолы у Ил-62)
        const xin = p.inner || !s.eng.pair ? F.rAt(p.z) * 0.85 : p.x - p.r * 2.08 + p.r * 0.6, xout = p.x - p.r * 0.75;
        const geo = loft([{ x: xin, le: p.z - p.len * 0.22, ch: p.len * 0.55, y: 0, t: p.r * 0.36 }, { x: xout, le: p.z - p.len * 0.18, ch: p.len * 0.48, y: 0, t: p.r * 0.32 }], { sym: true, q });
        const py = new THREE.Mesh(geo, P.nac); py.position.set(0, p.y, 0); st(sd < 0 ? mirrorX(py) : py);
      }
    }

    // киль с рулём направления
    const fn = s.fin;
    const zFinRootTE = F.zT - fn.back, zFin = zFinRootTE - fn.cr;
    const yFin = Math.min(F.yTop(zFin + fn.cr * 0.35), F.yTop(zFinRootTE)) - 0.35;
    const buildFin = (h, cr, ct, sweep, yB, zB, xB, rudKey) => {
      const ry0 = h * 0.06, rh = h * (s.ttail ? 0.78 : 0.86), rcf = 0.3;
      const fsecs = [{ x: 0, le: 0, ch: cr, y: 0, t: cr * 0.1 }, { x: h, le: tan(sweep) * h, ch: ct, y: 0, t: ct * 0.1 }];
      const fg = loft(cutSecs(fsecs, [{ xa: ry0, xb: ry0 + rh, cf: rcf }]), { sym: true, q }); fg.rotateZ(Math.PI / 2);
      const fm = new THREE.Mesh(fg, P.tail); fm.position.set(xB, yB, zB); st(fm);
      const at = (x) => ({ le: zB + tan(sweep) * x, ch: lerp(cr, ct, x / h), t: lerp(cr, ct, x / h) * 0.1 });
      const A0 = at(ry0), B0 = at(ry0 + rh), teA = A0.le + A0.ch, teB = B0.le + B0.ch;
      const fcA = rcf * A0.ch, fcB = rcf * B0.ch, fcM = (fcA + fcB) / 2, len = Math.hypot(rh, teB - teA);
      const rg = loft([{ x: 0.03, le: fcM - fcA, ch: fcA, y: 0, t: A0.t * 0.5 }, { x: len - 0.03, le: fcM - fcB, ch: fcB, y: 0, t: B0.t * 0.5 }], { ring: SYM_HINGE, rootCap: true });
      rg.rotateZ(Math.PI / 2);
      const rud = new THREE.Mesh(rg, P.tail);
      rud.position.set(xB, yB + ry0, teA - fcM * 1.04); rud.rotation.x = Math.atan2(teB - teA, rh);
      root.add(rud); parts[rudKey] = rud;
      return { tipLE: zB + tan(sweep) * h };
    };
    let tipLE = zFin + tan(fn.sweep) * fn.h;
    if (!fn.twin) {
      tipLE = buildFin(fn.h, fn.cr, fn.ct, fn.sweep, yFin, zFin, 0, 'rud').tipLE;
      if (fn.dorsal) {
        const dg = loft([{ x: 0, le: 0, ch: fn.cr, y: 0, t: 0.3 }, { x: fn.h * 0.28, le: fn.cr * 0.95, ch: 0.3, y: 0, t: 0.1 }], { sym: true }); dg.rotateZ(Math.PI / 2);
        const dm = new THREE.Mesh(dg, P.tail); dm.position.set(0, yFin + 0.1, zFin - fn.cr * 0.72); st(dm);
      }
      if (P.classic && (lv.style === 'soviet' || lv.style === 'stripe2')) {
        // красный флаг и полоса на киле
        const chAt = (f) => fn.cr + (fn.ct - fn.cr) * f, leAt = (f) => zFin + tan(fn.sweep) * fn.h * f;
        const fw = fn.ct * 0.46, fh = fw * 0.56;
        const flag = new THREE.Mesh(new THREE.BoxGeometry(chAt(0.62) * 0.104 + 0.03, fh, fw), P.flag); flag.position.set(0, yFin + fn.h * 0.62, leAt(0.62) + chAt(0.62) * 0.26 + fw / 2); st(flag);
        const bnd = new THREE.Mesh(new THREE.BoxGeometry(chAt(0.2) * 0.104 + 0.03, fn.h * 0.045, chAt(0.2) * 0.5), P.band); bnd.position.set(0, yFin + fn.h * 0.2, leAt(0.2) + chAt(0.2) * 0.28); st(bnd);
      }
    }
    // средний двигатель в основании киля (Ту-154, Як-42, Як-40)
    if (s.eng.center) {
      const r = s.eng.r * 1.05, len = r * 5.2;
      const zc = zFin + fn.cr * 0.12, yc = F.yTop(zc) + r * 0.72;
      const duct = spin([[-len * 0.5, 0.84 * r], [-len * 0.46, 0.97 * r], [-len * 0.3, r], [0, r], [len * 0.3, 0.8 * r], [len * 0.5, 0.35 * r]], segN(q, 24), P.nac);
      duct.position.set(0, yc, zc); st(duct);
      const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.85 * r, 0.85 * r, len * 0.06, segN(q, 22), 1, true), P.duct); inner.rotation.x = Math.PI / 2; inner.position.set(0, yc, zc - len * 0.47); st(inner);
      const fan = new THREE.Mesh(new THREE.CircleGeometry(0.85 * r, segN(q, 22)), P.fan); fan.position.set(0, yc, zc - len * 0.44); root.add(fan); parts.fans.push(fan);
      const lip = new THREE.Mesh(new THREE.TorusGeometry(0.9 * r, 0.06 * r, 8, segN(q, 22)), P.metal); lip.position.set(0, yc, zc - len * 0.49); st(lip);
      const ze = F.zT, re = R * (s.tail.end || 0.2) * 1.02;
      const noz = new THREE.Mesh(new THREE.CylinderGeometry(re, re * 1.04, 0.5, segN(q, 20), 1, true), P.core); noz.rotation.x = Math.PI / 2; noz.position.set(0, F.yC(ze), ze + 0.1); st(noz);
      const hole = new THREE.Mesh(new THREE.CircleGeometry(re * 0.96, segN(q, 20)), P.dark); hole.position.set(0, F.yC(ze), ze + 0.3); st(hole);
    } else if (top) {
      // выхлоп ВСУ в хвостовом конусе
      const re = Math.max(0.1, R * (s.tail.end || 0.04) * 0.75);
      const apu = new THREE.Mesh(new THREE.CircleGeometry(re, 12), P.dark); apu.position.set(0, F.yC(F.zT), F.zT + 0.02); st(apu);
    }
    // стабилизатор и рули высоты
    const h = s.hstab;
    let hy, hz;
    if (s.ttail) { hy = yFin + fn.h - 0.12; hz = tipLE - h.cr * 0.12; }
    else { hz = F.zT - (h.back || 1.2) - h.cr; hy = F.yC(hz + h.cr * 0.5) + (h.high || 0.25) * F.rAt(hz + h.cr * 0.5) * hs; }
    const xi = s.ttail ? 0.25 : F.rAt(hz + h.cr) * 0.9 + 0.2;
    const hsecs = [{ x: 0, le: 0, ch: h.cr, y: 0, t: h.cr * 0.1 }, { x: h.half, le: tan(h.sweep) * h.half, ch: h.ct, y: tan(h.dih || 0) * h.half, t: h.ct * 0.09 }];
    const hm = new THREE.Mesh(loft(cutSecs(hsecs, [{ xa: xi, xb: h.half * 0.96, cf: 0.3 }]), { sym: true, q }), P.wing); hm.position.set(0, hy, hz); st(hm); st(mirrorX(hm));
    const hat = (x) => { const t = clamp(x / h.half, 0, 1); return { le: hz + tan(h.sweep) * h.half * t, ch: lerp(h.cr, h.ct, t), y: hy + tan(h.dih || 0) * h.half * t, t: lerp(h.cr, h.ct, t) * 0.1 }; };
    parts.elR = hingeFoil(hat, xi, h.half * 0.96, 0.3, { ring: SYM_HINGE, th: 0.42, back: 1.04 }, P.flap, 1);
    parts.elL = hingeFoil(hat, xi, h.half * 0.96, 0.3, { ring: SYM_HINGE, th: 0.42, back: 1.04 }, P.flap, -1);
    root.add(parts.elR, parts.elL);
    if (s.ttail) {
      const bl = spin([[-h.cr * 0.42, 0.02], [-h.cr * 0.25, h.cr * 0.085], [h.cr * 0.3, h.cr * 0.1], [h.cr * 0.95, h.cr * 0.05], [h.cr * 1.15, 0.02]], segN(q, 14), P.tail);
      bl.position.set(0, hy, hz + h.cr * 0.1); st(bl);
    }
    // двойное оперение (Ан-225): кили на концах стабилизатора
    if (fn.twin) {
      const xt = fn.twin * h.half, a = hat(xt);
      buildFin(fn.h, fn.cr, fn.ct, fn.sweep, a.y - fn.h * 0.25, a.le + (h.ct - fn.cr) * 0.5, xt, 'rud');
      buildFin(fn.h, fn.cr, fn.ct, fn.sweep, a.y - fn.h * 0.25, a.le + (h.ct - fn.cr) * 0.5, -xt, 'rud2');
    }

    // шасси
    const nosePer = gear.noseN === 1 ? 1 : gear.noseN === 4 ? 4 : 2;
    for (const sd of [-1, 1]) {
      const g = new THREE.Group();
      if (gear.fuselage) {
        const fz = gear.fuselage, yA = blis.bot + wr * 0.5;
        g.position.set(sd * track / 2, yA, G.zMain);
        for (let i = 0; i < fz.rows; i++) {
          const u = gearUnit(yA - (yG + wr), { wr, per: fz.wheels, side: sd, links: false }, GK);
          u.position.z = (i - (fz.rows - 1) / 2) * fz.pitch; g.add(u);
        }
      } else {
        const a = W.at(track / 2);
        const yA = highWing ? -R * hs * 0.55 : a.y - a.t * 0.3;
        g.position.set(sd * track / 2, yA, G.zMain);
        const axles = gear.bogie >= 6 ? 3 : gear.bogie >= 4 ? 2 : 1, per = gear.bogie === 1 ? 1 : 2;
        g.add(gearUnit(yA - (yG + wr), { wr, axles, per, side: sd, brace: !gear.pods, door: !gear.pods && hi, doorMat: P.belly }, GK));
      }
      root.add(g); parts['gear' + (sd < 0 ? 'L' : 'R')] = g;
    }
    // дополнительные стойки под фюзеляжем (747, A380, Ил-96, Ил-86): свои группы, убираются вперёд
    if (gear.body) {
      parts.gearX = [];
      const yB = -R * hs * 0.82;
      const list = gear.body === 'center' ? [0] : [-1.95, 1.95];
      for (const bx of list) {
        const bg = new THREE.Group(); bg.position.set(bx, yB, G.zMain + (gear.body === 'center' ? 0.3 : wr * 4.4));
        bg.add(gearUnit(yB - (yG + wr), { wr, axles: gear.body === 'pair6' ? 3 : 2, per: 2, side: bx >= 0 ? 1 : -1 }, GK));
        root.add(bg); parts.gearX.push(bg);
        parts.movers.push({ o: bg, by: 'gear', rx0: -1.5, rx1: 0 });
      }
    }
    // носовая стойка (у Ан-124/225 — две рядом), фара руления и створки ниши
    const ng = new THREE.Group();
    const yN = F.yBot(G.zNose) + 0.25;
    ng.position.set(0, yN, G.zNose);
    const nlen = yN - (yG + gear.noseR), twin = gear.noseTwin || 0;
    for (const dx of twin ? [-twin / 2, twin / 2] : [0]) { const u = gearUnit(nlen, { wr: gear.noseR, per: nosePer, side: 1 }, GK); u.position.x = dx; ng.add(u); }
    const taxi = K.lightSprite(0xfff3d0, 1.6 * Math.max(0.7, sizeK)); taxi.position.set(0, -nlen * 0.35, -0.35); ng.add(taxi); parts.taxi = taxi;
    root.add(ng); parts.gearN = ng;
    if (hi) {
      const dl = Math.max(1.2, gear.noseR * 5.5), hw = twin ? twin / 2 + gear.noseR * 1.1 : gear.noseR * 1.15;
      for (const sd of [-1, 1]) {
        const dg = new THREE.BoxGeometry(hw, 0.04, dl); dg.translate(-sd * hw / 2, 0, 0);
        const d = new THREE.Mesh(dg, P.belly); d.position.set(sd * hw, yN + 0.02, G.zNose - dl * 0.15);
        root.add(d);
        parts.movers.push({ o: d, by: 'gear', rz0: 0, rz1: sd * Math.PI / 2 * 0.94, k0: 0, k1: 0.3 });
      }
    }
    // опора под хвостом на стоянке (Ил-62)
    if (gear.tailProp) {
      const zt = F.zT - s.tail.len * 0.62, yb = F.yBot(zt), tg = new THREE.Group();
      tg.add(rod(V3(0, yb + 0.1, zt), V3(0, yG + 0.3, zt + 0.15), 0.07, GK.paint, 8));
      const tw = new THREE.Mesh(GK.tire(0.3, 0.18), GK.rubber); tw.position.set(0, yG + 0.3, zt + 0.15); tg.add(tw);
      root.add(tg); parts.parkOnly = [tg];
    }

    // обтекатель радара под стеклянным носом
    if (s.glassNose) {
      const rd = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), M({ color: 0x8e959d, roughness: 0.5 }));
      const zr = F.zN + s.nose.len * 0.62; rd.scale.set(R * 0.42, R * 0.3, R * 0.95); rd.position.set(0, F.yBot(zr) + R * 0.1, zr); st(rd);
    }
    // антенны сверху и снизу, приёмники воздушного давления у носа
    if (hi) {
      const ah = Math.max(0.22, 0.32 * Math.sqrt(sizeK));
      const ag = bladeGeo(ah, ah * 1.1);
      for (const [z, up] of [[F.zN + s.L * 0.22, 1], [F.zN + s.L * 0.4, 1], [F.zN + s.L * 0.3, -1], [F.zN + s.L * 0.55, -1]]) {
        const m = new THREE.Mesh(ag, P.ant);
        m.position.set(0, up > 0 ? F.yTop(z) - 0.03 : F.yBot(z) + 0.03, z); if (up < 0) m.rotation.z = Math.PI; st(m);
      }
      if (top) {
        const zp = F.zN + s.nose.len * 0.55;
        for (const sd of [-1, 1]) {
          const rp = F.rAt(zp);
          st(rod(V3(sd * rp * 0.92, F.yC(zp) - rp * 0.1, zp), V3(sd * (rp * 0.92 + 0.12), F.yC(zp) - rp * 0.1, zp - 0.28), 0.025, P.metal, 5));
        }
      }
    }

    addLights(root, parts, {
      k: Math.max(0.7, sizeK), tip: [s.b / 2, tip.y + 0.1, tip.le + tip.ch * 0.4], tail: [0, F.yC(F.zT) + 0.2, F.zT + 0.4],
      top: [0, F.yTop(0) + 0.25, 0], bot: [0, F.yBot(2) - 0.2, 2], land: [R * 1.15, W.y0, W.z0 + 0.3],
    });
    const merged = bin.build('static'); if (merged) root.add(merged);
    return { root, parts, kind: s.id };
  }

  /* ---------- сверхзвуковые: Конкорд и Ту-144 ---------- */
  function buildSST(s, opts = {}) {
    const q = opts.q || 'high', hi = q !== 'low';
    const root = new THREE.Group(), parts = { movers: [], fans: [], flames: [], flameBase: [] };
    const skin = K.skinOf(opts.skin);
    const F = fusShape(s), W = wingShape(s), G = layout(s), P = palette(s, skin), GK = gearKit(q);
    const yG = G.yG, e = s.eng, bin = new K.Bin(), st = (m) => { bin.add(m); return m; };
    const body = K.liveryMat(s.id, skin, { roughness: 0.28, metalness: skin.metal ? 0.75 : 0.12 });
    const SEG = segN(q, 40);
    const [fusB, fus] = K.splitLathe(F.profile, -(W.z0 + W.secs[0].ch * 0.5), SEG, body, F.modify);
    for (const f of [fus, fusB]) { fixSeam(f, SEG); root.add(f); }
    parts.eyeHide = [fus, fusB];
    // треугольное крыло с вырезами под элевоны
    const half = W.half, xb0 = Math.max(1.0, e.boxX - e.boxW / 2 - 0.2);
    const sp = [[xb0 + 0.2, half * 0.42], [half * 0.44, half * 0.68], [half * 0.7, half * 0.96]];
    const ecf = (a, b) => Math.min(0.4, 2.3 / W.at((a + b) / 2).ch);
    const cuts = sp.map(([a, b]) => ({ xa: a, xb: b, cf: ecf(a, b) }));
    const wR = new THREE.Mesh(loft(cutSecs(W.secs, cuts), { q }), P.wing); wR.position.set(0, W.y0, W.z0); st(wR); st(mirrorX(wR));
    // элевоны: внутренние работают как закрылки, средние — руль высоты, внешние — элероны
    for (const side of [1, -1]) {
      const sf = side > 0 ? 'R' : 'L';
      parts['f' + sf] = hingeFoil(W.at, sp[0][0], sp[0][1], cuts[0].cf, { back: 1.05, th: 0.45 }, P.flap, side);
      parts['el' + sf] = hingeFoil(W.at, sp[1][0], sp[1][1], cuts[1].cf, { back: 1.05, th: 0.45 }, P.flap, side);
      parts['a' + sf] = hingeFoil(W.at, sp[2][0], sp[2][1], cuts[2].cf, { back: 1.05, th: 0.45 }, P.flap, side);
      root.add(parts['f' + sf], parts['el' + sf], parts['a' + sf]);
    }
    // двигатели: две гондолы по два двигателя
    const te = W.at(e.boxX).le + W.at(e.boxX).ch, bw = e.boxW, bh = e.boxH, bl = e.len;
    const nozM = M({ color: 0xb9bec5, roughness: 0.3, metalness: 0.85, side: THREE.DoubleSide });
    for (const sd of [-1, 1]) {
      const a = W.at(e.boxX), by = a.y - a.t * 0.3 - bh / 2, cx = sd * e.boxX, z1 = te + 0.9, z0 = z1 - bl;
      const box = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bl), P.nac); box.position.set(cx, by, (z0 + z1) / 2); st(box);
      // воздухозаборник с клином и тёмным каналом
      const inl = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.9, bh * 0.8, 1.6), P.dark); inl.position.set(cx, by - bh * 0.02, z0 + 0.75); st(inl);
      const lipT = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.08, 0.5), P.metal); lipT.position.set(cx, by + bh * 0.46, z0 - 0.18); st(lipT);
      const lipB = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.08, 0.9), P.metal); lipB.position.set(cx, by - bh * 0.46, z0 - 0.38); lipB.rotation.x = -0.12; st(lipB);
      const div = new THREE.Mesh(new THREE.BoxGeometry(0.1, bh * 0.96, 2.4), P.nac); div.position.set(cx, by, z0 + 0.6); st(div);
      const wedge = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.86, 0.06, 2.6), P.metal); wedge.position.set(cx, by + bh * 0.3, z0 + 1.3); wedge.rotation.x = 0.14; st(wedge);
      for (const dx of [-bw * 0.25, bw * 0.25]) {
        const noz = new THREE.Mesh(new THREE.CylinderGeometry(0.6 * bh / 1.45, 0.66 * bh / 1.45, 1.3, segN(q, 20), 1, true), nozM); noz.rotation.x = Math.PI / 2; noz.position.set(cx + dx, by, z1 + 0.6); st(noz);
        const hole = new THREE.Mesh(new THREE.CircleGeometry(0.58 * bh / 1.45, segN(q, 18)), P.dark); hole.position.set(cx + dx, by, z1 + 1.0); hole.rotation.y = Math.PI; st(hole);
        const fl = K.flame(0xffa040, 2.6); fl.position.set(cx + dx, by, z1 + 2.0); fl.visible = false; root.add(fl);
        if (dx < 0) { const fm = new THREE.Object3D(); fm.position.set(cx, by, z0 + 1.5); root.add(fm); (parts.focusEngine = parts.focusEngine || []).push(fm); }
        parts.flames.push(fl); parts.flameBase.push(2.6);
      }
    }
    // «усы» Ту-144: выдвигаются вместе с закрылками
    if (s.canard) {
      const cd = s.canard, zc = F.zN + cd.z, yc = F.yTop(zc) - 0.35, rc = F.rAt(zc);
      for (const sd of [1, -1]) {
        const geo = loft([{ x: 0, le: 0, ch: cd.ch, y: 0, t: cd.ch * 0.08 }, { x: cd.half, le: cd.ch * 0.35, ch: cd.ch * 0.6, y: 0, t: cd.ch * 0.05 }], { q, rootCap: true });
        let cm = new THREE.Mesh(geo, P.wing); cm.position.set(rc * 0.62, yc, zc);
        if (sd < 0) cm = mirrorX(cm);
        root.add(cm);
        parts.movers.push({ o: cm, by: 'flapsAny', ry0: sd * -1.45, ry1: 0, hide: true });
      }
    }
    // киль и руль направления
    const fn = s.fin, zFin = F.zT - fn.back - fn.cr, yFin = F.yTop(zFin + fn.cr * 0.5) - 0.3;
    const fsecs = [{ x: 0, le: 0, ch: fn.cr, y: 0, t: fn.cr * 0.035 }, { x: fn.h, le: tan(fn.sweep) * fn.h, ch: fn.ct, y: 0, t: fn.ct * 0.05 }];
    const fg = loft(fsecs, { sym: true, q }); fg.rotateZ(Math.PI / 2);
    const finM = new THREE.Mesh(fg, P.tail); finM.position.set(0, yFin, zFin); st(finM);
    const tipLE = zFin + tan(fn.sweep) * fn.h, dTE = (tipLE + fn.ct) - (zFin + fn.cr), tau = Math.atan2(dTE, fn.h);
    const rc = 1.9, rh = fn.h * 0.8;
    const rgeo = new THREE.BoxGeometry(0.16, rh, rc); rgeo.translate(0, rh / 2, rc / 2);
    const rud = new THREE.Mesh(rgeo, P.classic && s.livery.style === 'plain' ? M({ color: s.livery.main, roughness: 0.4 }) : P.tail); rud.position.set(0, yFin + fn.h * 0.08, zFin + fn.cr - rc * 0.8); rud.rotation.x = tau; root.add(rud);
    parts.rud = rud;
    if (P.classic) {
      if (s.livery.style === 'soviet') { const fw = 2.2, fh = 1.2, flag = new THREE.Mesh(new THREE.BoxGeometry(0.42, fh, fw), P.flag); flag.position.set(0, yFin + fn.h * 0.55, zFin + tan(fn.sweep) * fn.h * 0.55 + fn.cr * 0.3); st(flag); }
      else { const stp = new THREE.Mesh(new THREE.BoxGeometry(0.42, fn.h * 0.1, fn.cr * 0.5), M({ color: s.livery.accent, roughness: 0.5 })); stp.position.set(0, yFin + fn.h * 0.45, zFin + tan(fn.sweep) * fn.h * 0.45 + fn.cr * 0.33); st(stp); }
    }
    // шасси: Конкорд — 4 колеса на стойке, Ту-144 — 12 (три ряда по четыре)
    const g12 = s.gear.bogie >= 12;
    for (const sd of [-1, 1]) {
      const g = new THREE.Group(), a = W.at(s.gear.track / 2), yA = a.y - a.t * 0.3 - (g12 ? e.boxH * 0.8 : 0);
      g.position.set(sd * s.gear.track / 2, yA, G.zMain);
      g.add(gearUnit(yA - (yG + s.gear.wheelR), { wr: s.gear.wheelR, axles: g12 ? 3 : 2, per: g12 ? 4 : 2, side: sd, brace: !g12, door: hi, doorMat: P.belly }, GK));
      root.add(g); parts['gear' + (sd < 0 ? 'L' : 'R')] = g;
    }
    const ng = new THREE.Group(), yN = F.yBot(G.zNose) + 0.2;
    ng.position.set(0, yN, G.zNose); ng.add(gearUnit(yN - (yG + s.gear.noseR), { wr: s.gear.noseR, per: 2 }, GK)); root.add(ng); parts.gearN = ng;
    const taxi = K.lightSprite(0xfff3d0, 1.6); taxi.position.set(0, -(yN - yG) * 0.35, -0.35); ng.add(taxi); parts.taxi = taxi;
    const tip = W.at(W.half);
    addLights(root, parts, { k: 1.2, tip: [W.half, tip.y + 0.05, tip.le + 1], tail: [0, F.yC(F.zT) + 0.1, F.zT + 0.3], top: [0, F.yTop(0) + 0.2, 0], bot: [0, F.yBot(2) - 0.2, 2], land: [1.6, W.y0 - 0.2, G.zNose + 2] });
    const merged = bin.build('static'); if (merged) root.add(merged);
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
    const cowlM = M({ color: mainCol, roughness: 0.35, metalness: 0.3, side: THREE.DoubleSide });
    const dark = M({ color: 0x17191c, roughness: 0.7, side: THREE.DoubleSide }), grey = M({ color: 0x9aa0a6, roughness: 0.4, metalness: 0.6 });
    const cowl = spin([[-3.85, 0.56], [-3.74, 0.68], [-3.5, 0.74], [-2.9, 0.76]], 24, cowlM); cowl.scale.set(SX * 1.04, SY, 1); root.add(cowl);
    const eng = new THREE.Mesh(new THREE.CircleGeometry(0.6, 22), dark); eng.position.z = -3.7; eng.scale.set(SX, SY, 1); root.add(eng);
    const glass = M({ color: 0x101a22, roughness: 0.08, metalness: 0.6 });
    const cab = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), glass); cab.scale.set(0.98, 0.62, 1.05); cab.position.set(0, 0.72, -2.0); root.add(cab);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.1, 1.5), M({ color: classic ? '#f4f5f7' : colOf(skin.body), roughness: 0.4 })); roof.position.set(0, 1.26, -1.75); root.add(roof);
    const wmat = classic ? M({ color: 0xd6dade, roughness: 0.42, metalness: 0.25 }) : K.wingMat(skin);
    const wsec = (half, ch, dih, tr) => [{ x: 0, le: 0, ch, y: 0, t: ch * tr }, { x: half - 0.55, le: 0, ch, y: tan(dih) * (half - 0.55), t: ch * tr }, { x: half - 0.15, le: 0.18, ch: ch * 0.8, y: tan(dih) * (half - 0.15), t: ch * tr * 0.7 }, { x: half, le: 0.5, ch: ch * 0.48, y: tan(dih) * half, t: ch * tr * 0.4 }];
    const UP = { half: 9.09, ch: 2.4, dih: 2.8, y: 1.3, z: -1.05 }, LO = { half: 7.12, ch: 2.0, dih: 4.2, y: -0.82, z: -0.5 };
    const up = new THREE.Mesh(loft(wsec(UP.half, UP.ch, UP.dih, 0.14), { q: 'low' }), wmat); up.position.set(0, UP.y, UP.z); root.add(up, mirrorX(up));
    const lo = new THREE.Mesh(loft(wsec(LO.half, LO.ch, LO.dih, 0.14), { q: 'low' }), wmat); lo.position.set(0, LO.y, LO.z); root.add(lo, mirrorX(lo));
    const upAt = (x) => ({ le: UP.z, ch: UP.ch, y: UP.y + tan(UP.dih) * x, t: UP.ch * 0.14 }), loAt = (x) => ({ le: LO.z, ch: LO.ch, y: LO.y + tan(LO.dih) * x, t: LO.ch * 0.14 });
    for (const side of [1, -1]) {
      const sfx = side > 0 ? 'R' : 'L';
      parts['a' + sfx] = hingeFoil(upAt, 5.0, 8.4, 0.24, { back: 0.85, th: 0.5 }, wmat, side);
      parts['f' + sfx] = hingeFoil(upAt, 1.0, 4.8, 0.24, { back: 0.85, th: 0.5 }, wmat, side);
      parts['f' + sfx + '2'] = hingeFoil(loAt, 1.1, 6.4, 0.24, { back: 0.85, th: 0.5 }, wmat, side);
      root.add(parts['a' + sfx], parts['f' + sfx], parts['f' + sfx + '2']);
      const xs = 4.7, yu = UP.y + tan(UP.dih) * xs, yl = LO.y + tan(LO.dih) * xs;
      const stt = new THREE.Mesh(new THREE.BoxGeometry(0.09, yu - yl, 0.42), grey); stt.position.set(side * xs, (yu + yl) / 2, 0.25); root.add(stt);
      for (const [xa, ya, xb, yb] of [[1.0, UP.y - 0.05, xs, yl + 0.1], [1.0, LO.y + 0.2, xs, yu - 0.1]]) root.add(rod(V3(side * xa, ya, 0.3), V3(side * xb, yb, 0.3), 0.022, grey, 5));
    }
    const tm = M({ color: tailCol, roughness: 0.4 });
    const hy = 0.62, hz = 6.35;
    const hsec = [{ x: 0, le: 0, ch: 1.9, y: 0, t: 0.16 }, { x: 2.9, le: 0.25, ch: 1.6, y: 0, t: 0.13 }, { x: 3.6, le: 0.75, ch: 0.9, y: 0, t: 0.08 }];
    const hm = new THREE.Mesh(loft(hsec, { sym: true, q: 'low' }), wmat); hm.position.set(0, hy, hz); root.add(hm, mirrorX(hm));
    const eg = new THREE.BoxGeometry(6.4, 0.07, 0.75); eg.translate(0, 0, 0.37);
    const elev = new THREE.Mesh(eg, wmat); elev.position.set(0, hy, hz + 1.5); root.add(elev); parts.elev = elev;
    for (const sd of [-1, 1]) { const stt = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.3, 5), grey); stt.position.set(sd * 1.15, 0.28, hz + 0.9); stt.rotation.z = sd * 1.25; root.add(stt); }
    const fsec = [{ x: 0, le: 0, ch: 2.7, y: 0, t: 0.2 }, { x: 1.5, le: 0.75, ch: 2.2, y: 0, t: 0.16 }, { x: 2.35, le: 1.55, ch: 1.35, y: 0, t: 0.1 }, { x: 2.65, le: 2.1, ch: 0.6, y: 0, t: 0.05 }];
    const fgeo = loft(fsec, { sym: true, q: 'low' }); fgeo.rotateZ(Math.PI / 2);
    const fin = new THREE.Mesh(fgeo, tm); fin.position.set(0, 0.45, 5.55); root.add(fin);
    const rg = new THREE.BoxGeometry(0.08, 2.2, 0.95); rg.translate(0, 1.1, 0.47);
    const rud = new THREE.Mesh(rg, M({ color: classic ? mainCol : tailCol, roughness: 0.4 })); rud.position.set(0, 0.5, 8.05); rud.rotation.x = 0.08; root.add(rud); parts.rud = rud;
    const wr = 0.4, wy = an2Ground(AN2_WHEEL.z) + wr, rubber = M({ color: 0x151515, roughness: 0.9 });
    for (const sd of [-1, 1]) {
      const wgeo = new THREE.CylinderGeometry(wr, wr, 0.26, 20); wgeo.rotateZ(Math.PI / 2);
      const wh = new THREE.Mesh(wgeo, rubber); wh.position.set(sd * AN2_WHEEL.x, wy, AN2_WHEEL.z); root.add(wh);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.28, 10).rotateZ(Math.PI / 2), grey); hub.position.copy(wh.position); root.add(hub);
      const b = V3(sd * (AN2_WHEEL.x - 0.16), wy, AN2_WHEEL.z);
      root.add(rod(V3(sd * 0.55, -0.95, -1.9), b, 0.05, grey), rod(V3(sd * 0.55, -0.95, -0.6), b, 0.05, grey), rod(V3(sd * 1.5, LO.y + 0.05, -0.2), b, 0.065, grey));
    }
    const tz = AN2_WHEEL.tailZ, twr = 0.22, ty = an2Ground(tz) + twr;
    const tw = new THREE.Mesh(new THREE.CylinderGeometry(twr, twr, 0.14, 14).rotateZ(Math.PI / 2), rubber); tw.position.set(0, ty, tz); root.add(tw);
    const fb = yC(tz - 0.3) - rAt(tz - 0.3) * SY, tl = Math.max(0.1, fb - ty + 0.1);
    const tleg = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, tl, 6), grey); tleg.position.set(0, ty + tl / 2, tz - 0.12); tleg.rotation.x = -0.25; root.add(tleg);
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
  const AN2_LIV = { id: 'an2', L: 11.45, R: 0.95, hs: 1.16, livery: SOVIET, win: { rows: [{ h: 0.42, from: 3.3, to: 7.2 }], pitch: 0.95, w: 0.42, hgt: 0.42, doors: [7.9] }, cock: { z: -50, s: 0.5 } };

  /* ---------- общее для лёгких винтовых: винт с лопастями и диском ---------- */
  function propeller(r, nBl, chord, mats, q) {
    const prop = new THREE.Group(), blade = new THREE.Group();
    const spn = new THREE.Mesh(new THREE.SphereGeometry(r * 0.14, segN(q, 14), 10), mats.spin); spn.scale.z = 1.7; prop.add(spn);
    for (let i = 0; i < nBl; i++) {
      const a = i / nBl * Math.PI * 2;
      const g = loft([{ x: r * 0.1, le: -chord * 0.5, ch: chord, y: 0, t: chord * 0.18 }, { x: r * 0.55, le: -chord * 0.55, ch: chord * 1.05, y: 0, t: chord * 0.12 }, { x: r, le: -chord * 0.3, ch: chord * 0.55, y: 0, t: chord * 0.08 }], { sym: true, q: 'low' });
      g.rotateZ(Math.PI / 2); g.rotateY(0.35);
      const b = new THREE.Mesh(g, mats.blade); b.rotation.z = a; blade.add(b);
    }
    prop.add(blade);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 36), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide })); prop.add(disc);
    return { prop, blade, disc };
  }

  /* ---------- Як-52 ---------- */
  const YAK52_LIV = { id: 'yak52', L: 7.75, R: 0.56, hs: 1.12, livery: { style: 'stripe2', main: '#1d4f9c', accent: '#c8202a', belly: '#d7dbe0' }, win: { rows: [{ h: 2, from: 50, to: 50 }], pitch: 1, w: 0.1, hgt: 0.1 }, cock: { z: -50, s: 0.5 } };
  function buildYak52(opts = {}) {
    const q = opts.q || 'high';
    const root = new THREE.Group(), parts = { movers: [] };
    const skin = K.skinOf(opts.skin), classic = skin.id === 'classic';
    const body = K.liveryMat('yak52', skin, { roughness: 0.36 });
    const SY = 1.12;
    const PR = [[-2.28, 0.47], [-2.2, 0.53], [-1.9, 0.56], [-0.6, 0.56], [0.8, 0.52], [2.4, 0.36], [4.2, 0.17], [5.45, 0.06]];
    const rAt = (z) => { for (let i = 1; i < PR.length; i++) if (z <= PR[i][0]) return lerp(PR[i - 1][1], PR[i][1], clamp((z - PR[i - 1][0]) / (PR[i][0] - PR[i - 1][0]), 0, 1)); return 0.05; };
    const yC = (z) => (z > 0.8 ? (0.56 - rAt(z)) * 0.55 : 0);
    const zs = [5.45, 5.2, 4.2, 3.3, 2.4, 1.6, 0.8, -0.6, -1.9, -2.2, -2.28];
    const SEG = segN(q, 28);
    const [fusB, fus] = K.splitLathe(zs.map((z) => [rAt(z), -z]), -0.3, SEG, body, (pa) => { for (let i = 0; i < pa.count; i++) { const z = pa.getZ(i); pa.setY(i, pa.getY(i) * SY + yC(z)); } });
    for (const f of [fus, fusB]) { fixSeam(f, SEG); root.add(f); }
    const mainCol = classic ? '#1d4f9c' : colOf(skin.main), tailCol = classic ? '#f4f5f7' : colOf(skin.tail);
    const grey = M({ color: 0x9aa0a6, roughness: 0.4, metalness: 0.6 }), dark = M({ color: 0x17191c, roughness: 0.7, side: THREE.DoubleSide });
    // капот звездообразного мотора с жалюзи и патрубками
    const cowl = spin([[-2.36, 0.4], [-2.3, 0.5], [-2.15, 0.55], [-1.75, 0.565]], segN(q, 26), M({ color: classic ? '#c8202a' : mainCol, roughness: 0.35, metalness: 0.3, side: THREE.DoubleSide })); cowl.scale.y = SY * 0.95; root.add(cowl);
    const front = new THREE.Mesh(new THREE.CircleGeometry(0.4, 22), dark); front.position.z = -2.33; front.rotation.y = Math.PI; root.add(front);
    for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2, c = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.2, 0.06), grey); c.position.set(Math.sin(a) * 0.27, Math.cos(a) * 0.27 * SY * 0.95, -2.31); c.rotation.z = -a; root.add(c); }
    // фонарь: два места друг за другом
    const glass = M({ color: 0x9fc3dd, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.55 });
    const can = new THREE.Mesh(new THREE.SphereGeometry(1, segN(q, 22), 12, 0, Math.PI * 2, 0, Math.PI / 2), glass); can.scale.set(0.42, 0.5, 1.45); can.position.set(0, 0.5, 0.05); root.add(can);
    const frame = M({ color: classic ? '#e8eaed' : colOf(skin.body), roughness: 0.4 });
    for (const z of [-0.6, 0.0, 0.7]) { const fr = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.025, 4, 16, Math.PI), frame); fr.position.set(0, 0.5, z); fr.scale.y = 1.15; root.add(fr); }
    const seats = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.25, 1.6), dark); seats.position.set(0, 0.45, 0.05); root.add(seats);
    // крыло с элеронами и щитками
    const wmat = classic ? M({ color: 0xe8eaed, roughness: 0.4, metalness: 0.15 }) : K.wingMat(skin);
    const WS = { cr: 2.0, ct: 1.2, half: 4.65, dih: 2, y: -0.42, z: -0.7 };
    const wsecs = [{ x: 0, le: 0, ch: WS.cr, y: 0, t: WS.cr * 0.15 }, { x: WS.half, le: 0.3, ch: WS.ct, y: tan(WS.dih) * WS.half, t: WS.ct * 0.11 }];
    const wR = new THREE.Mesh(loft(cutSecs(wsecs, [{ xa: 2.6, xb: 4.4, cf: 0.25 }]), { q }), wmat); wR.position.set(0, WS.y, WS.z); root.add(wR, mirrorX(wR));
    const wat = (x) => { const t = x / WS.half; return { le: WS.z + 0.3 * t, ch: lerp(WS.cr, WS.ct, t), y: WS.y + tan(WS.dih) * x, t: lerp(WS.cr * 0.15, WS.ct * 0.11, t) }; };
    const tipC = M({ color: classic ? '#c8202a' : tailCol, roughness: 0.4 });
    for (const side of [1, -1]) {
      const sf = side > 0 ? 'R' : 'L';
      parts['a' + sf] = hingeFoil(wat, 2.6, 4.4, 0.25, { back: 1.04 }, wmat, side); root.add(parts['a' + sf]);
      const fl = hingeFoil(wat, 0.6, 2.5, 0.2, { back: 0.9, th: 0.15, yOff: -0.35 }, wmat, side); parts['f' + sf] = fl; root.add(fl);
      const tp = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, WS.ct * 0.9), tipC); tp.position.set(side * (WS.half + 0.02), wat(WS.half).y, wat(WS.half).le + WS.ct * 0.45); root.add(tp);
    }
    // оперение
    const tm = M({ color: tailCol, roughness: 0.4 });
    const hs = [{ x: 0, le: 0, ch: 1.15, y: 0, t: 0.12 }, { x: 1.58, le: 0.3, ch: 0.7, y: 0, t: 0.07 }];
    const hm = new THREE.Mesh(loft(cutSecs(hs, [{ xa: 0.15, xb: 1.5, cf: 0.4 }]), { sym: true, q }), wmat); hm.position.set(0, 0.12, 4.0); root.add(hm, mirrorX(hm));
    const hat = (x) => { const t = x / 1.58; return { le: 4.0 + 0.3 * t, ch: lerp(1.15, 0.7, t), y: 0.12, t: lerp(0.12, 0.07, t) }; };
    parts.elR = hingeFoil(hat, 0.15, 1.5, 0.4, { ring: SYM_HINGE, th: 0.5 }, wmat, 1); parts.elL = hingeFoil(hat, 0.15, 1.5, 0.4, { ring: SYM_HINGE, th: 0.5 }, wmat, -1); root.add(parts.elR, parts.elL);
    const fs = [{ x: 0, le: 0, ch: 1.4, y: 0, t: 0.13 }, { x: 1.35, le: 0.75, ch: 0.62, y: 0, t: 0.07 }];
    const fgeo = loft(fs, { sym: true, q }); fgeo.rotateZ(Math.PI / 2);
    const fin = new THREE.Mesh(fgeo, tm); fin.position.set(0, 0.25, 3.9); root.add(fin);
    const rg = loft([{ x: 0, le: 0, ch: 0.55, y: 0, t: 0.07 }, { x: 1.35, le: 0.1, ch: 0.4, y: 0, t: 0.05 }], { ring: SYM_HINGE, rootCap: true }); rg.rotateZ(Math.PI / 2);
    const rud = new THREE.Mesh(rg, M({ color: classic ? '#c8202a' : mainCol, roughness: 0.4 })); rud.position.set(0, 0.22, 5.28); rud.rotation.x = 0.22; root.add(rud); parts.rud = rud;
    // шасси: убирается не полностью — колёса остаются видны (основные вперёд, переднее назад)
    const GK = gearKit(q);
    const mk = (x, z, wr, fold) => {
      const g = new THREE.Group(), yA = x ? WS.y - 0.05 : -0.55;
      g.position.set(x, yA, z);
      g.add(gearUnit(yA - (YAK52.yG + wr), { wr, per: 1, ww: wr * 0.62, links: x === 0 }, GK));
      root.add(g); parts.movers.push({ o: g, by: 'gear', rx0: fold, rx1: 0 });
      return g;
    };
    mk(-YAK52.track / 2, YAK52.zM, 0.25, 1.3); mk(YAK52.track / 2, YAK52.zM, 0.25, 1.3); mk(0, YAK52.zN, 0.2, -1.25);
    // двухлопастный деревянный винт
    const pr = propeller(1.2, 2, 0.2, { spin: M({ color: classic ? '#c8202a' : mainCol, roughness: 0.35, metalness: 0.3 }), blade: M({ color: 0x5a3b22, roughness: 0.55 }) }, q);
    pr.prop.position.set(0, 0, -2.5); root.add(pr.prop);
    Object.assign(parts, { prop: pr.prop, blade: pr.blade, disc: pr.disc });
    const L = (c, x, y, z, sz) => { const sp = K.lightSprite(c, sz); sp.position.set(x, y, z); root.add(sp); return sp; };
    const ty = wat(WS.half).y;
    parts.navL = L(0xff2a1a, -4.7, ty, -0.3, 0.5); parts.navR = L(0x22ff55, 4.7, ty, -0.3, 0.5); parts.navT = L(0xffffff, 0, 0.2, 5.5, 0.35);
    parts.beacon = L(0xff2020, 0, 1.0, 1.2, 0.5); parts.strobeL = L(0xffffff, -4.72, ty, -0.1, 1.2); parts.strobeR = L(0xffffff, 4.72, ty, -0.1, 1.2);
    parts.land = L(0xfff3d0, -1.8, WS.y - 0.05, -0.75, 1.0); parts.land2 = L(0xfff3d0, 1.8, WS.y - 0.05, -0.75, 1.0);
    parts.eyeHide = [fus, fusB, can, seats];
    return { root, parts, kind: 'yak52' };
  }

  /* ---------- Ан-28 (процедурная; в классической раскраске поверх неё грузится настоящая 3D-модель) ---------- */
  const AN28_LIV = { id: 'an28', L: 13.1, R: 0.98, hs: 1.02, livery: SOVIET, win: { rows: [{ h: 0.25, from: 4.5, to: 9.2 }], pitch: 0.75, w: 0.36, hgt: 0.36, doors: [10.4] }, cock: { z: 1.3, s: 0.62, style: 'soviet' } };
  function buildAn28(opts = {}) {
    const q = opts.q || 'high';
    const root = new THREE.Group(), parts = { props: [], blades: [], discs: [] };
    const skin = K.skinOf(opts.skin), classic = skin.id === 'classic';
    const body = K.liveryMat('an28', skin, { roughness: 0.36 });
    const SX = 1.0, SY = 1.02;
    const PR = [[-4.51, 0.05], [-4.3, 0.42], [-3.7, 0.78], [-2.8, 0.96], [-1.6, 0.98], [3.6, 0.98], [5.4, 0.8], [7.2, 0.5], [8.55, 0.2]];
    const rAt = (z) => { for (let i = 1; i < PR.length; i++) if (z <= PR[i][0]) return lerp(PR[i - 1][1], PR[i][1], clamp((z - PR[i - 1][0]) / (PR[i][0] - PR[i - 1][0]), 0, 1)); return 0.05; };
    const yC = (z) => (z > 3.6 ? (0.98 - rAt(z)) * 0.9 : z < -2.8 ? -(0.98 - rAt(z)) * 0.35 : 0);
    const zs = [8.55, 7.9, 7.2, 6.3, 5.4, 4.5, 3.6, 1.0, -1.6, -2.8, -3.3, -3.7, -4.05, -4.3, -4.51];
    const SEG = segN(q, 28);
    const [fusB, fus] = K.splitLathe(zs.map((z) => [rAt(z), -z]), -0.5, SEG, body, (pa) => { for (let i = 0; i < pa.count; i++) { const z = pa.getZ(i); let x = pa.getX(i), y = pa.getY(i); const sq = 1 + 0.12 * Math.abs(Math.sin(Math.atan2(y, x) * 2)); pa.setX(i, x * SX * sq); pa.setY(i, y * SY * sq + yC(z)); } });
    for (const f of [fus, fusB]) { fixSeam(f, SEG); root.add(f); }
    const wmat = classic ? M({ color: 0xd8dce0, roughness: 0.4, metalness: 0.25 }) : K.wingMat(skin);
    const WS = { cr: 2.1, ct: 1.3, half: 11.03, y: 1.2, z: -1.2, xk: 3.4 };
    const wsecs = [{ x: 0, le: 0, ch: WS.cr, y: 0, t: WS.cr * 0.15 }, { x: WS.xk, le: 0, ch: WS.cr, y: 0, t: WS.cr * 0.15 }, { x: WS.half, le: 0.4, ch: WS.ct, y: tan(2) * (WS.half - WS.xk), t: WS.ct * 0.12 }];
    const wR = new THREE.Mesh(loft(cutSecs(wsecs, [{ xa: 1.1, xb: 7.0, cf: 0.28 }, { xa: 7.2, xb: 10.6, cf: 0.28 }]), { q }), wmat); wR.position.set(0, WS.y, WS.z); root.add(wR, mirrorX(wR));
    const wat = (x) => { if (x <= WS.xk) return { le: WS.z, ch: WS.cr, y: WS.y, t: WS.cr * 0.15 }; const t = (x - WS.xk) / (WS.half - WS.xk); return { le: WS.z + 0.4 * t, ch: lerp(WS.cr, WS.ct, t), y: WS.y + tan(2) * (x - WS.xk), t: lerp(WS.cr * 0.15, WS.ct * 0.12, t) }; };
    for (const side of [1, -1]) {
      const sf = side > 0 ? 'R' : 'L';
      parts['f' + sf] = hingeFoil(wat, 1.1, WS.xk - 0.05, 0.28, { back: 1.06 }, wmat, side);
      parts['f' + sf + '2'] = hingeFoil(wat, WS.xk + 0.05, 7.0, 0.28, { back: 1.06 }, wmat, side);
      parts['a' + sf] = hingeFoil(wat, 7.2, 10.6, 0.28, { back: 1.05 }, wmat, side);
      root.add(parts['f' + sf], parts['f' + sf + '2'], parts['a' + sf]);
    }
    // мотогондолы под крылом
    const nacM = M({ color: classic ? '#e8eaed' : colOf(skin.wing || skin.body), roughness: 0.35, metalness: 0.2 });
    const PROP = { x: 2.67, y: 0.73, z: -2.12 };
    for (const sd of [-1, 1]) {
      const n = spin([[-2.2, 0.16], [-2.0, 0.36], [-1.4, 0.44], [0.2, 0.42], [1.2, 0.3], [1.6, 0.05]], segN(q, 18), nacM); n.scale.y = 1.2; n.position.set(sd * PROP.x, PROP.y + 0.05, 0); root.add(n);
      const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.35, 8), M({ color: 0x3a3d42, roughness: 0.4, metalness: 0.7 })); ex.rotation.x = 1.2; ex.position.set(sd * (PROP.x + 0.32), PROP.y + 0.05, -0.9); root.add(ex);
      const pr = propeller(1.25, 3, 0.24, { spin: M({ color: 0xd8dce0, roughness: 0.3, metalness: 0.5 }), blade: M({ color: 0x1b1d20, roughness: 0.5 }) }, q);
      pr.prop.position.set(sd * PROP.x, PROP.y, PROP.z - 0.12); root.add(pr.prop);
      parts.props.push(pr.prop); parts.blades.push(pr.blade); parts.discs.push(pr.disc);
    }
    // подкосы крыла и спонсоны с основными колёсами
    const grey = M({ color: 0x9aa0a6, roughness: 0.4, metalness: 0.6 }), GK = gearKit(q);
    for (const sd of [-1, 1]) {
      root.add(rod(V3(sd * 0.9, -0.75, 0.4), V3(sd * 4.6, WS.y - 0.05, -0.5), 0.05, grey, 6));
      const sp = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), wmat); sp.scale.set(0.55, 0.32, 1.25); sp.position.set(sd * 1.12, -1.05, 0.48); root.add(sp);
      const g = gearUnit(-1.05 - (-1.98 + 0.36), { wr: 0.36, per: 1, links: false }, GK); g.position.set(sd * 1.6, -1.05, 0.48); root.add(g);
    }
    const ng = gearUnit(-0.85 - (-1.79 + 0.28), { wr: 0.28, per: 1 }, GK); ng.position.set(0, -0.85, -3.9); root.add(ng);
    // двойное оперение
    const tm = M({ color: classic ? '#f4f5f7' : colOf(skin.tail), roughness: 0.4 });
    const HS = { half: 2.6, cr: 1.4, ct: 1.2, y: 0.55, z: 6.9 };
    const hs = [{ x: 0, le: 0, ch: HS.cr, y: 0, t: 0.15 }, { x: HS.half, le: 0.1, ch: HS.ct, y: 0, t: 0.13 }];
    const hm = new THREE.Mesh(loft(cutSecs(hs, [{ xa: 0.3, xb: 2.4, cf: 0.32 }]), { sym: true, q }), wmat); hm.position.set(0, HS.y, HS.z); root.add(hm, mirrorX(hm));
    const hat = (x) => { const t = x / HS.half; return { le: HS.z + 0.1 * t, ch: lerp(HS.cr, HS.ct, t), y: HS.y, t: lerp(0.15, 0.13, t) }; };
    parts.elR = hingeFoil(hat, 0.3, 2.4, 0.32, { ring: SYM_HINGE, th: 0.5 }, wmat, 1); parts.elL = hingeFoil(hat, 0.3, 2.4, 0.32, { ring: SYM_HINGE, th: 0.5 }, wmat, -1); root.add(parts.elR, parts.elL);
    for (const [sd, key] of [[1, 'rud'], [-1, 'rud2']]) {
      const fs = [{ x: -0.7, le: 0.3, ch: 1.2, y: 0, t: 0.13 }, { x: 0, le: 0, ch: 1.5, y: 0, t: 0.15 }, { x: 1.3, le: 0.45, ch: 1.0, y: 0, t: 0.1 }];
      const fg = loft(cutSecs(fs, [{ xa: -0.6, xb: 1.2, cf: 0.32 }]), { sym: true, q, rootCap: true }); fg.rotateZ(Math.PI / 2);
      const fm = new THREE.Mesh(fg, tm); fm.position.set(sd * HS.half, HS.y, HS.z - 0.05); root.add(fm);
      const rg = loft([{ x: 0, le: 0, ch: 0.42, y: 0, t: 0.07 }, { x: 1.8, le: 0.05, ch: 0.32, y: 0, t: 0.05 }], { ring: SYM_HINGE, rootCap: true }); rg.rotateZ(Math.PI / 2);
      const rd = new THREE.Mesh(rg, M({ color: classic ? '#1d4f9c' : colOf(skin.main), roughness: 0.4 })); rd.position.set(sd * HS.half, HS.y - 0.6, HS.z + 1.08); rd.rotation.x = 0.15; root.add(rd); parts[key] = rd;
    }
    const L = (c, x, y, z, sz) => { const sp = K.lightSprite(c, sz); sp.position.set(x, y, z); root.add(sp); return sp; };
    const ty = wat(WS.half).y;
    parts.navL = L(0xff2a1a, -11.05, ty, -0.6, 0.7); parts.navR = L(0x22ff55, 11.05, ty, -0.6, 0.7); parts.navT = L(0xffffff, 0, 0.4, 8.6, 0.45);
    parts.beacon = L(0xff2020, 0, 1.65, 1.0, 0.8); parts.beacon2 = L(0xff2020, 0, -1.05, 1.0, 0.8);
    parts.strobeL = L(0xffffff, -11.1, ty, -0.4, 1.8); parts.strobeR = L(0xffffff, 11.1, ty, -0.4, 1.8);
    parts.land = L(0xfff3d0, -1.3, -0.95, -1.0, 1.4); parts.land2 = L(0xfff3d0, 1.3, -0.95, -1.0, 1.4);
    parts.eyeHide = [fus, fusB];
    return { root, parts, kind: 'an28' };
  }

  /* ---------- настоящие 3D-модели из открытых источников (CC0, см. assets/models/README.md) ---------- */
  /* узел, который будет вращаться, кладём в «шарнир» с его исходным поворотом: тогда анимация крутит его вокруг своих осей */
  function hingeNode(o) {
    const p = o.parent; if (!p) return o;
    const h = new THREE.Group(); h.name = o.name + '_hinge';
    h.position.copy(o.position); h.quaternion.copy(o.quaternion); h.scale.copy(o.scale);
    p.add(h); h.add(o); o.position.set(0, 0, 0); o.quaternion.identity(); o.scale.set(1, 1, 1);
    return o;
  }
  function addDisc(prop, r) {
    const d = new THREE.Mesh(new THREE.CircleGeometry(r, 36), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    prop.parent.add(d); d.position.copy(prop.position); d.quaternion.copy(prop.quaternion);
    return d;
  }
  K.assets.register('an2', {
    file: 'assets/models/an2',
    parts: { Aileron_UR: 'aR', Aileron_UL: 'aL', Aileron_BR: 'fR2', Aileron_BL: 'fL2', Elevator: 'elev', Rudder: 'rud', Prop: 'prop' },
    setup(root, parts) {
      for (const k of ['aR', 'aL', 'fR2', 'fL2', 'elev', 'rud', 'prop']) if (parts[k]) hingeNode(parts[k]);
      if (parts.prop) { parts.blade = parts.prop; parts.disc = addDisc(parts.prop, 1.84); }
    },
  });
  K.assets.register('an28', {
    file: 'assets/models/an28',
    parts: { Prop_L: 'props[]', Prop_R: 'props[]' },
    setup(root, parts) {
      parts.props = (parts.props || []).map(hingeNode);
      parts.blades = parts.props.slice(); parts.discs = parts.props.map((p) => addDisc(p, 1.25));
    },
  });

  /* ---------- регистрация ---------- */
  for (const id of Object.keys(SPECS)) {
    const s = SPECS[id];
    K.LIVERIES[id] = (skin) => fleetLivery(s, skin);
    window.PLANE_BUILDERS[id] = s.custom === 'sst' ? (o) => buildSST(s, o) : (o) => buildAirliner(s, o);
  }
  K.LIVERIES.a320 = (skin) => fleetLivery(A320_MODEL, skin);
  window.PLANE_BUILDERS.a320 = (o) => buildAirliner(A320_MODEL, o);
  K.LIVERIES.an2 = (skin) => fleetLivery(AN2_LIV, skin);
  window.PLANE_BUILDERS.an2 = buildAn2;
  K.LIVERIES.yak52 = (skin) => fleetLivery(YAK52_LIV, skin);
  window.PLANE_BUILDERS.yak52 = buildYak52;
  K.LIVERIES.an28 = (skin) => fleetLivery(AN28_LIV, skin);
  window.PLANE_BUILDERS.an28 = buildAn28;
  Object.assign(window.Fleet, { loft, cutSecs, hingeFoil, fleetLivery, buildAirliner, buildSST, buildAn2, buildYak52, buildAn28, nacelle, gearUnit });
})();
