/* Над городом — параметры самолётов, городов и общие константы.
   Все внутренние расчёты в СИ (метры, секунды, кг). В кабине — узлы и футы, как в настоящей авиации. */
'use strict';

const KT = 1.943844;          // м/с → узлы
const FT = 3.28084;           // м → футы
const FPM = 196.8504;         // м/с → футы в минуту
const DEG = Math.PI / 180;
const G0 = 9.80665;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const wrap360 = (a) => ((a % 360) + 360) % 360;
const wrapPi = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const angDiff = (a, b) => ((a - b + 540) % 360) - 180; // градусы, a-b в [-180,180)

/* Стандартная атмосфера */
function isaDensity(h) {
  const t = Math.max(0.2, 1 - 2.25577e-5 * h);
  return 1.225 * Math.pow(t, 4.25588);
}

const AIRCRAFT = {
  c172: {
    id: 'c172',
    name: 'Cessna 172S Skyhawk',
    short: 'Cessna 172',
    role: 'Учебный самолёт',
    blurb: 'Лёгкий одномоторный самолёт с высоким крылом. На таком учатся почти все пилоты мира: он прощает ошибки, но честно реагирует на каждое движение штурвала.',
    kind: 'prop',
    mass: 1020, fuelMax: 144, fuelStart: 110,
    S: 16.17, b: 11.0, c: 1.49,
    CL0: 0.31, CLa: 4.8, alphaStall: 15.5, CLpost: 0.95,
    CD0: 0.034, k: 0.054,
    flaps: { deg: [0, 10, 20, 30], label: ['0°', '10°', '20°', '30°'], dCL: [0, 0.32, 0.56, 0.76], dCD: [0, 0.012, 0.033, 0.062], dAlpha: [0, -0.5, -1.0, -1.5], dCm: [0, 0.02, 0.03, 0.035], vfe: [999, 110, 85, 85], rate: 0.28 },
    gearFixed: true, gearDrag: 0,
    Cm0: 0.045, Cma: -0.95, Cmq: -12.4, CmDe: 0.52, CmTrim: 0.11,
    Clb: -0.089, Clp: -0.47, Clr: 0.096, ClDa: 0.042, ClDr: 0.004,
    Cnb: 0.065, Cnr: -0.099, Cnp: -0.03, CnDr: 0.024, CnDa: -0.005,
    CYb: -0.31, CYdr: 0.05,
    I: [1825, 2667, 1285],      // тангаж, рыскание, крен (кг·м²)
    propwash: 0.55, pFactor: 0.0045,
    engine: { count: 1, Pmax: 134000, Tstatic: 2900, idleRpm: 650, maxRpm: 2700, fuelFlowMax: 0.0080 },
    gear: [
      { name: 'nose', pos: [0, -1.20, -1.35], k: 36000, c: 3600, steer: 1 },
      { name: 'left', pos: [-1.25, -1.20, 0.55], k: 52000, c: 5200, brake: 1 },
      { name: 'right', pos: [1.25, -1.20, 0.55], k: 52000, c: 5200, brake: 1 },
    ],
    hard: [
      { name: 'левая консоль крыла', pos: [-5.5, 0.95, 0.1] },
      { name: 'правая консоль крыла', pos: [5.5, 0.95, 0.1] },
      { name: 'хвост', pos: [0, -0.2, 5.2], soft: true },
      { name: 'винт', pos: [0, -1.0, -2.25] },
      { name: 'фюзеляж', pos: [0, -0.75, -0.5] },
    ],
    eyePos: [-0.35, 0.42, -0.45],
    chase: { dist: 16, height: 4.2 },
    v: { s0: 40, s1: 48, r: 55, x: 62, y: 74, app: 65, cruise: 110, fe: 85, no: 129, ne: 163 },
    gLimit: [3.8, -1.52],
    hardVs: 2.6, crashVs: 4.6,
    maxSteer: 30 * DEG, brakeMu: 0.55, ap: 'kap140',
    climbRate: 700,
  },

  a320: {
    id: 'a320',
    name: 'Airbus A320neo',
    short: 'Airbus A320',
    role: 'Пассажирский лайнер',
    blurb: 'Двухмоторный лайнер на 180 пассажиров с электродистанционным управлением: боковая ручка задаёт перегрузку и скорость крена, компьютеры защищают от сваливания и опасного крена.',
    kind: 'jet', price: 1200,
    mass: 66000, fuelMax: 18700, fuelStart: 6500,
    S: 122.6, b: 35.8, c: 4.29,
    CL0: 0.24, CLa: 5.6, alphaStall: 13.0, CLpost: 1.0,
    CD0: 0.0225, k: 0.041,
    flaps: { deg: [0, 1, 2, 3, 4], label: ['0', '1', '2', '3', 'FULL'], dCL: [0, 0.36, 0.62, 0.86, 1.12], dCD: [0, 0.009, 0.021, 0.036, 0.066], dAlpha: [0, 1.6, 1.2, 0.6, 0.0], dCm: [0, -0.01, -0.02, -0.03, -0.04], vfe: [999, 230, 200, 185, 177], rate: 0.12 },
    gearFixed: false, gearDrag: 0.018, gearTime: 10,
    spoilers: { dCD: 0.045, groundDCL: -0.75, groundDCD: 0.09 },
    Cm0: 0.0, Cma: -1.3, Cmq: -22, CmDe: 0.75, CmTrim: 0.32,
    Clb: -0.12, Clp: -0.45, Clr: 0.10, ClDa: 0.05, ClDr: 0.006,
    Cnb: 0.12, Cnr: -0.18, Cnp: -0.02, CnDr: 0.05, CnDa: -0.004,
    CYb: -0.8, CYdr: 0.15,
    I: [3.2e6, 4.4e6, 1.3e6],
    propwash: 0, pFactor: 0,
    engine: { count: 2, Tmax: 120000, idleN1: 20.5, togaN1: 92, n2Idle: 58, fuelFlowMax: 1.35, fuelFlowIdle: 0.11, reverse: 0.32 },
    gear: [
      { name: 'nose', pos: [0, -3.55, -11.3], k: 1.6e6, c: 2.4e5, steer: 1 },
      { name: 'left', pos: [-3.8, -3.55, 1.25], k: 3.4e6, c: 5.0e5, brake: 1 },
      { name: 'right', pos: [3.8, -3.55, 1.25], k: 3.4e6, c: 5.0e5, brake: 1 },
    ],
    hard: [
      { name: 'левая консоль крыла', pos: [-17.9, -0.6, 4.5] },
      { name: 'правая консоль крыла', pos: [17.9, -0.6, 4.5] },
      { name: 'левый двигатель', pos: [-5.75, -2.95, -3.0] },
      { name: 'правый двигатель', pos: [5.75, -2.95, -3.0] },
      { name: 'хвост', pos: [0, -0.4, 16.5], soft: true },
      { name: 'фюзеляж', pos: [0, -2.2, -2.0] },
    ],
    eyePos: [-0.55, 0.9, -16.6],
    chase: { dist: 62, height: 13 },
    v: { s0: 108, s1: 140, r: 142, v1: 138, v2: 147, app: 136, cruise: 290, gd: 210, fe: 177, mo: 350, ne: 350, lo: 250 },
    gLimit: [2.5, -1.0],
    hardVs: 3.0, crashVs: 4.8,
    maxSteer: 70 * DEG, brakeMu: 0.5, ap: 'fcu', fbw: true,
    climbRate: 2200,
  },

  shmel: {
    id: 'shmel',
    name: 'Биплан «Шмель»',
    short: 'Шмель',
    role: 'Весёлый биплан',
    blurb: 'Маленький самолёт с двумя крыльями и открытой кабиной. Летает медленно, поворачивает быстро и прощает ошибки — идеален, чтобы рассматривать город.',
    kind: 'prop', price: 300,
    mass: 880, fuelMax: 100, fuelStart: 80,
    S: 24, b: 9.2, c: 1.4,
    CL0: 0.36, CLa: 4.3, alphaStall: 16, CLpost: 0.95,
    CD0: 0.052, k: 0.068,
    flaps: { deg: [0, 15], label: ['0°', '15°'], dCL: [0, 0.4], dCD: [0, 0.03], dAlpha: [0, -1], dCm: [0, 0.02], vfe: [999, 90], rate: 0.5 },
    gearFixed: true, gearDrag: 0,
    Cm0: 0.05, Cma: -0.9, Cmq: -11, CmDe: 0.6, CmTrim: 0.12,
    Clb: -0.11, Clp: -0.42, Clr: 0.09, ClDa: 0.07, ClDr: 0.005,
    Cnb: 0.07, Cnr: -0.11, Cnp: -0.03, CnDr: 0.03, CnDa: -0.004,
    CYb: -0.35, CYdr: 0.06,
    I: [1100, 1600, 850],
    propwash: 0.6, pFactor: 0.004,
    engine: { count: 1, Pmax: 125000, Tstatic: 2900, idleRpm: 600, maxRpm: 2500, fuelFlowMax: 0.0075 },
    gear: [
      { name: 'nose', pos: [0, -1.15, -1.75], k: 32000, c: 3200, steer: 1 },
      { name: 'left', pos: [-0.95, -1.15, 0.25], k: 46000, c: 4600, brake: 1 },
      { name: 'right', pos: [0.95, -1.15, 0.25], k: 46000, c: 4600, brake: 1 },
    ],
    hard: [
      { name: 'левое крыло', pos: [-4.6, -0.4, -0.3] }, { name: 'правое крыло', pos: [4.6, -0.4, -0.3] },
      { name: 'хвост', pos: [0, -0.2, 4.7], soft: true }, { name: 'винт', pos: [0, -0.95, -2.6] }, { name: 'фюзеляж', pos: [0, -0.7, 0] },
    ],
    eyePos: [0, 0.78, 0.35],
    chase: { dist: 13, height: 3.6 },
    v: { s0: 34, s1: 40, r: 44, x: 50, y: 58, app: 55, cruise: 85, fe: 90, no: 110, ne: 135 },
    gLimit: [5, -2.5], hardVs: 2.6, crashVs: 4.6,
    maxSteer: 32 * DEG, brakeMu: 0.55, ap: 'kap140', climbRate: 700,
  },

  strizh: {
    id: 'strizh',
    name: 'Реактивный «Стриж»',
    short: 'Стриж',
    role: 'Быстрый реактивный',
    blurb: 'Юркий учебный реактивный самолёт с одним двигателем и прозрачным фонарём кабины. Разгоняется за секунды и крутит бочки как настоящий истребитель.',
    kind: 'jet', price: 900,
    mass: 6400, fuelMax: 1800, fuelStart: 1400,
    S: 23.5, b: 9.8, c: 2.6,
    CL0: 0.12, CLa: 4.6, alphaStall: 22, CLpost: 1.0,
    CD0: 0.022, k: 0.1,
    flaps: { deg: [0, 1, 2], label: ['0', 'ВЗЛ', 'ПОС'], dCL: [0, 0.35, 0.6], dCD: [0, 0.015, 0.04], dAlpha: [0, 0, -1], dCm: [0, -0.01, -0.02], vfe: [999, 250, 200], rate: 0.4 },
    gearFixed: false, gearDrag: 0.02, gearTime: 4,
    spoilers: { dCD: 0.05, groundDCL: -0.4, groundDCD: 0.06 },
    Cm0: 0.0, Cma: -0.8, Cmq: -14, CmDe: 0.6, CmTrim: 0.25,
    Clb: -0.08, Clp: -0.35, Clr: 0.08, ClDa: 0.09, ClDr: 0.005,
    Cnb: 0.11, Cnr: -0.16, Cnp: -0.02, CnDr: 0.05, CnDa: -0.003,
    CYb: -0.6, CYdr: 0.12,
    I: [26000, 40000, 9000],
    propwash: 0, pFactor: 0,
    engine: { count: 1, Tmax: 52000, idleN1: 24, togaN1: 100, n2Idle: 60, fuelFlowMax: 0.9, fuelFlowIdle: 0.06, reverse: 0 },
    gear: [
      { name: 'nose', pos: [0, -1.45, -3.2], k: 2.4e5, c: 3.0e4, steer: 1 },
      { name: 'left', pos: [-1.35, -1.45, 0.7], k: 4.0e5, c: 5.0e4, brake: 1 },
      { name: 'right', pos: [1.35, -1.45, 0.7], k: 4.0e5, c: 5.0e4, brake: 1 },
    ],
    hard: [
      { name: 'левое крыло', pos: [-4.9, -0.3, 1.2] }, { name: 'правое крыло', pos: [4.9, -0.3, 1.2] },
      { name: 'хвост', pos: [0, -0.5, 6.2], soft: true }, { name: 'фюзеляж', pos: [0, -0.85, -1] },
    ],
    eyePos: [0, 0.82, -2.3],
    chase: { dist: 20, height: 5 },
    v: { s0: 95, s1: 110, r: 120, v1: 115, v2: 130, app: 130, cruise: 400, gd: 200, fe: 200, mo: 560, ne: 560, lo: 250 },
    gLimit: [8, -3], hardVs: 3.2, crashVs: 5,
    maxSteer: 45 * DEG, brakeMu: 0.55, ap: 'fcu', fbw: true, fbwRoll: 160, fbwBank: false, fbwG: 6, fbwPitch: [80, -80],
    climbRate: 6000,
  },

  kometa: {
    id: 'kometa',
    name: 'Космоплан «Комета»',
    short: 'Комета',
    role: 'Космический самолёт',
    blurb: 'Самолёт из будущего: дельтавидное крыло, два ракетных двигателя со светящимися соплами и огромная скорость. Может набирать высоту почти вертикально!',
    kind: 'jet', price: 1600, space: true,
    mass: 17000, fuelMax: 6000, fuelStart: 5000,
    S: 62, b: 14.2, c: 6.2,
    CL0: 0.04, CLa: 3.1, alphaStall: 30, CLpost: 1.1,
    CD0: 0.017, k: 0.12,
    flaps: { deg: [0, 1, 2], label: ['0', 'ВЗЛ', 'ПОС'], dCL: [0, 0.25, 0.45], dCD: [0, 0.012, 0.03], dAlpha: [0, 0, -1], dCm: [0, -0.01, -0.02], vfe: [999, 280, 230], rate: 0.4 },
    gearFixed: false, gearDrag: 0.016, gearTime: 5,
    spoilers: { dCD: 0.05, groundDCL: -0.3, groundDCD: 0.07 },
    Cm0: 0.0, Cma: -0.7, Cmq: -10, CmDe: 0.5, CmTrim: 0.25,
    Clb: -0.07, Clp: -0.3, Clr: 0.06, ClDa: 0.07, ClDr: 0.004,
    Cnb: 0.1, Cnr: -0.15, Cnp: -0.02, CnDr: 0.04, CnDa: -0.003,
    CYb: -0.5, CYdr: 0.1,
    I: [90000, 140000, 32000],
    propwash: 0, pFactor: 0,
    engine: { count: 2, Tmax: 95000, idleN1: 22, togaN1: 100, n2Idle: 60, fuelFlowMax: 1.6, fuelFlowIdle: 0.08, reverse: 0 },
    gear: [
      { name: 'nose', pos: [0, -2.4, -6.0], k: 6.0e5, c: 8.0e4, steer: 1 },
      { name: 'left', pos: [-2.3, -2.4, 1.6], k: 1.0e6, c: 1.4e5, brake: 1 },
      { name: 'right', pos: [2.3, -2.4, 1.6], k: 1.0e6, c: 1.4e5, brake: 1 },
    ],
    hard: [
      { name: 'левое крыло', pos: [-7.9, -0.7, 6.0] }, { name: 'правое крыло', pos: [7.9, -0.7, 6.0] },
      { name: 'хвост', pos: [0, -1.0, 10.2], soft: true }, { name: 'фюзеляж', pos: [0, -1.6, -2] },
    ],
    eyePos: [0, 1.25, -6.4],
    chase: { dist: 34, height: 8 },
    v: { s0: 115, s1: 130, r: 145, v1: 140, v2: 155, app: 160, cruise: 450, gd: 230, fe: 230, mo: 720, ne: 720, lo: 280 },
    gLimit: [7, -3], hardVs: 3.4, crashVs: 5.2,
    maxSteer: 45 * DEG, brakeMu: 0.55, ap: 'fcu', fbw: true, fbwRoll: 120, fbwBank: false, fbwG: 5, fbwPitch: [85, -85],
    climbRate: 9000,
  },
};
const AIRCRAFT_ORDER = ['c172', 'shmel', 'strizh', 'a320', 'kometa'];

/* Города. Высота местности над уровнем моря (м) — для приборов. */
const CITIES = {
  nyc: {
    lat: 40.7128, lon: -74.0060, country: 'США', flag: '🇺🇸',
    id: 'nyc', name: 'Нью-Йорк', sub: 'Манхэттен, Гудзон, Ист-Ривер',
    elev: 4, magVar: -13, tz: -5,
    files: ['data/nyc.js', 'data/nyc_tex.js'],
    blurb: 'Около 60 тысяч зданий Манхэттена и окрестностей из открытых данных OpenStreetMap. Высоты — реальные: от городских домов до 541-метрового One World Trade Center.',
  },
  moscow: {
    lat: 55.7558, lon: 37.6173, country: 'Россия', flag: '🇷🇺',
    id: 'moscow', name: 'Москва', sub: 'Кремль, Москва-Сити, Москва-река',
    elev: 160, magVar: 11, tz: 3,
    files: ['data/moscow.js', 'data/moscow_tex.js'],
    blurb: 'Центр Москвы с Кремлём, Садовым кольцом, Москва-Сити и сталинскими высотками. Аэропорт Внуково — в 25 километрах к юго-западу.',
  },
  spb: {
    lat: 59.9386, lon: 30.3141, country: 'Россия', flag: '🇷🇺',
    id: 'spb', name: 'Санкт-Петербург', sub: 'Нева, Эрмитаж, Лахта-центр',
    elev: 10, magVar: 12, tz: 3,
    files: ['data/spb.js', 'data/spb_tex.js'],
    blurb: 'Исторический центр Петербурга: Нева, Васильевский остров, Петропавловская крепость и Лахта-центр — самый высокий небоскрёб Европы. Аэропорт Пулково — к югу от города.',
  },
  paris: {
    lat: 48.8566, lon: 2.3522, country: 'Франция', flag: '🇫🇷',
    id: 'paris', name: 'Париж', sub: 'Эйфелева башня, Сена, Дефанс',
    elev: 35, magVar: 2, tz: 1,
    files: ['data/paris.js', 'data/paris_tex.js'],
    blurb: 'Париж внутри кольцевой дороги: Сена, Эйфелева башня, Лувр, Монмартр и деловой квартал Дефанс. Аэропорты Орли и Ле Бурже.',
  },
  london: {
    lat: 51.5074, lon: -0.1278, country: 'Великобритания', flag: '🇬🇧',
    id: 'london', name: 'Лондон', sub: 'Темза, Биг-Бен, Сити',
    elev: 15, magVar: 0, tz: 0,
    files: ['data/london.js', 'data/london_tex.js'],
    blurb: 'Лондон вдоль Темзы: Вестминстер, Тауэрский мост, небоскрёбы Сити и Канэри-Уорф. Аэропорт Лондон-Сити прямо в городе и Хитроу на западе.',
  },
  tokyo: {
    lat: 35.6762, lon: 139.6503, country: 'Япония', flag: '🇯🇵',
    id: 'tokyo', name: 'Токио', sub: 'Скайтри, Токийская башня, залив',
    elev: 5, magVar: -8, tz: 9,
    files: ['data/tokyo.js', 'data/tokyo_tex.js'],
    blurb: 'Центр Токио: Императорский дворец, Гиндза, Токийская телебашня, Скайтри высотой 634 метра и Токийский залив. Аэропорт Ханэда — на берегу залива.',
  },
};
const CITY_ORDER = ['moscow', 'nyc', 'spb', 'paris', 'london', 'tokyo'];

/* Достопримечательности с настоящими координатами — для миссий и подписей на карте */
const LANDMARKS = {
  nyc: {
    liberty: { name: 'Статуя Свободы', lat: 40.68925, lon: -74.04450, h: 93 },
    esb: { name: 'Эмпайр-стейт-билдинг', lat: 40.74844, lon: -73.98566, h: 443 },
    wtc: { name: 'One World Trade Center', lat: 40.71274, lon: -74.01338, h: 541 },
    cpark: { name: 'Центральный парк', lat: 40.78230, lon: -73.96530, h: 0 },
    brooklyn: { name: 'Бруклинский мост', lat: 40.70608, lon: -73.99686, h: 84 },
    chrysler: { name: 'Крайслер-билдинг', lat: 40.75162, lon: -73.97553, h: 319 },
    governors: { name: 'Остров Говернорс', lat: 40.68950, lon: -74.01670, h: 0 },
    intrepid: { name: 'Музей «Интрепид»', lat: 40.76453, lon: -73.99961, h: 0 },
    gwb: { name: 'Мост Джорджа Вашингтона', lat: 40.85170, lon: -73.95250, h: 184 },
    verrazzano: { name: 'Мост Верразано', lat: 40.60660, lon: -74.04470, h: 211 },
    roosevelt: { name: 'Остров Рузвельта', lat: 40.76200, lon: -73.94950, h: 0 },
    battery: { name: 'Бэттери-парк', lat: 40.70330, lon: -74.01700, h: 0 },
    ellis: { name: 'Остров Эллис', lat: 40.69930, lon: -74.03960, h: 0 },
    hudsonYards: { name: 'Хадсон-Ярдс', lat: 40.75380, lon: -74.00200, h: 387 },
    lga: { name: 'Аэропорт Ла-Гуардия', lat: 40.77690, lon: -73.87400, h: 0 },
    jfk: { name: 'Аэропорт имени Кеннеди', lat: 40.64130, lon: -73.77810, h: 0 },
    coney: { name: 'Кони-Айленд', lat: 40.57490, lon: -73.98590, h: 0 },
  },
  moscow: {
    kremlin: { name: 'Кремль', lat: 55.75200, lon: 37.61750, h: 80 },
    redsq: { name: 'Красная площадь', lat: 55.75393, lon: 37.62079, h: 0 },
    basil: { name: 'Храм Василия Блаженного', lat: 55.75253, lon: 37.62309, h: 65 },
    city: { name: 'Москва-Сити', lat: 55.74920, lon: 37.53780, h: 374 },
    msu: { name: 'Главное здание МГУ', lat: 55.70330, lon: 37.53020, h: 240 },
    luzhniki: { name: 'Стадион «Лужники»', lat: 55.71580, lon: 37.55370, h: 0 },
    savior: { name: 'Храм Христа Спасителя', lat: 55.74460, lon: 37.60550, h: 103 },
    ostankino: { name: 'Останкинская башня', lat: 55.81970, lon: 37.61170, h: 540 },
    kotel: { name: 'Высотка на Котельнической', lat: 55.74720, lon: 37.64300, h: 176 },
    ukraine: { name: 'Гостиница «Украина»', lat: 55.75170, lon: 37.56610, h: 206 },
    mid: { name: 'Здание МИД', lat: 55.74610, lon: 37.58370, h: 172 },
    gorky: { name: 'Парк Горького', lat: 55.72980, lon: 37.60110, h: 0 },
    zaryadye: { name: 'Парк «Зарядье»', lat: 55.75100, lon: 37.62890, h: 0 },
    vdnh: { name: 'ВДНХ', lat: 55.82640, lon: 37.63770, h: 0 },
    sparrow: { name: 'Воробьёвы горы', lat: 55.71000, lon: 37.54300, h: 0 },
    vko: { name: 'Аэропорт Внуково', lat: 55.59600, lon: 37.27500, h: 0 },
    peter: { name: 'Памятник Петру I', lat: 55.73800, lon: 37.60860, h: 98 },
  },
  spb: {
    palace: { name: 'Дворцовая площадь', lat: 59.93910, lon: 30.31550, h: 47 },
    isaac: { name: 'Исаакиевский собор', lat: 59.93430, lon: 30.30610, h: 101 },
    peterpaul: { name: 'Петропавловская крепость', lat: 59.95000, lon: 30.31670, h: 122 },
    strelka: { name: 'Стрелка Васильевского острова', lat: 59.94410, lon: 30.30650, h: 0 },
    lakhta: { name: 'Лахта-центр', lat: 59.98710, lon: 30.17760, h: 462 },
    smolny: { name: 'Смольный собор', lat: 59.94890, lon: 30.39580, h: 94 },
    aurora: { name: 'Крейсер «Аврора»', lat: 59.95540, lon: 30.33780, h: 0 },
    arena: { name: 'Газпром Арена', lat: 59.97300, lon: 30.22060, h: 79 },
    blood: { name: 'Спас на Крови', lat: 59.94010, lon: 30.32880, h: 81 },
    pulkovo: { name: 'Аэропорт Пулково', lat: 59.80030, lon: 30.26250, h: 0 },
  },
  paris: {
    eiffel: { name: 'Эйфелева башня', lat: 48.85840, lon: 2.29450, h: 330 },
    arc: { name: 'Триумфальная арка', lat: 48.87380, lon: 2.29500, h: 50 },
    louvre: { name: 'Лувр', lat: 48.86060, lon: 2.33760, h: 0 },
    notredame: { name: 'Собор Парижской Богоматери', lat: 48.85300, lon: 2.34990, h: 96 },
    sacre: { name: 'Базилика Сакре-Кёр', lat: 48.88670, lon: 2.34310, h: 83 },
    defense: { name: 'Дефанс', lat: 48.89240, lon: 2.23610, h: 231 },
    montparnasse: { name: 'Башня Монпарнас', lat: 48.84210, lon: 2.32190, h: 210 },
    invalides: { name: 'Дом инвалидов', lat: 48.85500, lon: 2.31250, h: 107 },
    orly: { name: 'Аэропорт Орли', lat: 48.72620, lon: 2.36520, h: 0 },
  },
  london: {
    bigben: { name: 'Биг-Бен', lat: 51.50070, lon: -0.12460, h: 96 },
    eye: { name: 'Лондонский глаз', lat: 51.50330, lon: -0.11960, h: 135 },
    towerbridge: { name: 'Тауэрский мост', lat: 51.50550, lon: -0.07540, h: 65 },
    shard: { name: 'Небоскрёб «Осколок»', lat: 51.50450, lon: -0.08650, h: 310 },
    stpauls: { name: 'Собор Святого Павла', lat: 51.51380, lon: -0.09840, h: 111 },
    buckingham: { name: 'Букингемский дворец', lat: 51.50140, lon: -0.14190, h: 0 },
    canary: { name: 'Канэри-Уорф', lat: 51.50540, lon: -0.02350, h: 235 },
    o2: { name: 'Арена O2', lat: 51.50300, lon: 0.00320, h: 52 },
    greenwich: { name: 'Гринвич', lat: 51.48260, lon: -0.00770, h: 0 },
    city: { name: 'Аэропорт Лондон-Сити', lat: 51.50530, lon: 0.05530, h: 0 },
  },
  tokyo: {
    tower: { name: 'Токийская телебашня', lat: 35.65860, lon: 139.74540, h: 333 },
    skytree: { name: 'Токио Скайтри', lat: 35.71010, lon: 139.81070, h: 634 },
    palace: { name: 'Императорский дворец', lat: 35.68520, lon: 139.75280, h: 0 },
    station: { name: 'Токийский вокзал', lat: 35.68120, lon: 139.76710, h: 0 },
    ginza: { name: 'Гиндза', lat: 35.67170, lon: 139.76500, h: 0 },
    rainbow: { name: 'Радужный мост', lat: 35.63650, lon: 139.76310, h: 126 },
    odaiba: { name: 'Одайба', lat: 35.62670, lon: 139.77680, h: 0 },
    asakusa: { name: 'Храм Сэнсо-дзи', lat: 35.71480, lon: 139.79670, h: 0 },
    haneda: { name: 'Аэропорт Ханэда', lat: 35.54940, lon: 139.77980, h: 0 },
  },
};

/* Частоты ILS — игровые (настоящие частоты здесь не нужны для обучения). */
const ILS_FREQ = {
  KLGA: { '4': 110.50, '22': 108.50, '13': 108.90, '31': 109.90 },
  KJFK: { '4L': 110.90, '4R': 109.50, '22L': 110.90, '22R': 111.50, '13L': 111.50, '31L': 109.90, '31R': 111.70, '13R': 109.70 },
  KEWR: { '4L': 109.30, '4R': 108.70, '22L': 108.70, '22R': 110.75, '11': 110.10, '29': 108.30 },
  UUWW: { '1': 110.70, '19': 109.90, '6': 111.30, '24': 109.50 },
  ULLI: { '10L': 111.30, '28R': 109.10, '10R': 108.90, '28L': 110.10 },
  LFPO: { '6': 108.50, '24': 110.30, '7': 110.90, '25': 108.15, '2': 110.10, '20': 109.70 },
  LFPB: { '7': 109.10, '25': 110.10, '3': 109.90, '21': 110.50 },
  EGLC: { '9': 111.15, '27': 111.15 },
  EGLL: { '9L': 110.30, '27R': 110.30, '9R': 109.50, '27L': 109.50 },
  RJTT: { '34R': 110.10, '16L': 111.50, '34L': 109.90, '16R': 110.70, '22': 110.30, '4': 109.30, '23': 108.50, '5': 111.70 },
};

/* Раскраски самолётов для магазина. Цвета: корпус, основная полоса, тонкая полоса, хвост */
const SKINS = [
  { id: 'classic', name: 'Классика', price: 0, pattern: 'stripe', body: '#f3f4f6', main: '#1c3f8f', accent: '#c8202a', tail: '#1c3f8f', wing: '#eef0f3' },
  { id: 'sky', name: 'Небо', price: 120, pattern: 'sweep', body: '#f4fbff', main: '#2f9be8', accent: '#ffd23f', tail: '#2f9be8' },
  { id: 'sunset', name: 'Закат', price: 200, pattern: 'split', body: '#fff3e6', main: '#ff6a2f', accent: '#ffcc33', tail: '#e8452c' },
  { id: 'flames', name: 'Пламя', price: 300, pattern: 'flames', body: '#1b1b1f', main: '#ff4d00', accent: '#ffd000', tail: '#d62200', wing: '#222226' },
  { id: 'lightning', name: 'Молния', price: 300, pattern: 'lightning', body: '#1d4ed8', main: '#ffe600', accent: '#ffffff', tail: '#ffe600', wing: '#1d4ed8' },
  { id: 'shark', name: 'Акула', price: 400, pattern: 'shark', body: '#6f8796', main: '#c1121f', accent: '#ffffff', tail: '#4f6573', wing: '#6f8796' },
  { id: 'tiger', name: 'Тигр', price: 450, pattern: 'tiger', body: '#ff9f1c', main: '#151515', accent: '#ffffff', tail: '#151515', wing: '#ff9f1c' },
  { id: 'camo', name: 'Камуфляж', price: 450, pattern: 'camo', body: '#6b7a4b', main: '#3f4a2c', accent: '#a39867', tail: '#2f3622', wing: '#6b7a4b' },
  { id: 'checker', name: 'Гонщик', price: 500, pattern: 'checker', body: '#ffffff', main: '#111111', accent: '#e10600', tail: '#e10600' },
  { id: 'rocket', name: 'Ракета', price: 650, pattern: 'rocket', body: '#f7f7f7', main: '#111111', accent: '#ff6b00', tail: '#ff6b00', wing: '#f0f0f0' },
  { id: 'mars', name: 'Марс', price: 700, pattern: 'mars', body: '#a8401f', main: '#ff8a3d', accent: '#5a1d0d', tail: '#5a1d0d', wing: '#8f3519' },
  { id: 'galaxy', name: 'Галактика', price: 900, pattern: 'galaxy', body: '#0b1033', main: '#7b2ff7', accent: '#00c2ff', tail: '#1a0f4d', wing: '#0b1033', glow: true },
  { id: 'neon', name: 'Неон', price: 1000, pattern: 'neon', body: '#0a0a12', main: '#00f0ff', accent: '#ff2bd6', tail: '#14142a', wing: '#0a0a12', glow: true },
  { id: 'gold', name: 'Золото', price: 1300, pattern: 'stripe', body: '#d4a93a', main: '#7a5a12', accent: '#fff3c4', tail: '#7a5a12', wing: '#c99d33', metal: true },
  { id: 'chrome', name: 'Хром', price: 1300, pattern: 'sweep', body: '#d9dde3', main: '#4b5563', accent: '#00b4ff', tail: '#4b5563', wing: '#cfd4da', metal: true },
  { id: 'rainbow', name: 'Радуга', price: 1500, pattern: 'stripe', body: '#ffffff', main: 'rainbow', accent: '#ffffff', tail: 'rainbow' },
];

const SETTINGS_DEFAULT = {
  autoTrim: true,        // автотриммер (для новичков)
  autoRudder: true,      // автокоординация разворотов
  invertPitch: false,    // W — нос вниз (как штурвал от себя). true — наоборот
  hints: true,
  units: 'aviation',     // aviation: узлы/футы, metric: км/ч и метры (только подсказки на экране)
  quality: 'high',       // low | medium | high
  drawDistance: 22000,
  volume: 0.7,
  voice: true,
  mouseYoke: false,
  quizEvery: 4,          // минут между задачками (0 — выключено)
  kidGuide: true,        // помощник-навигатор с крупными подсказками
  voiceGuide: true,      // помощник читает подсказки вслух
  quizKinds: ['chess', 'math', 'spell', 'world'],
  autoPause: true,
};
