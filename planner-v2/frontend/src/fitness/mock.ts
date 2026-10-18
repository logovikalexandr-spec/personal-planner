// Мок-данные стенда «Тренер и питание» (варианты 18.10): программа «масса + сила + взрывная сила» (тренер/программа.md),
// цель «84 кг к 31.12», питание 3250 ккал / Б185 / Ж80 / У445 (runs/mass-gain-20261018). День стенда — пн 16.11:
// первый день блока 2 «Сила», четыре недели от старта 19.10. Тексты интерфейса — без тире (правило облика).

export type Dir = "up" | "hold" | "down";

export type Speed = "fast" | "slow";

/** Подход; speed — у взрыва (A) вместо запаса: «быстро / просела» (API: speed fast | slow). */
export type SetRow = { w: number; r: number; rir: number | null; done: boolean; speed?: Speed };

export type Exercise = {
  code: string;
  name: string;
  short?: string;
  scheme: string;
  target: string;
  state: "done" | "now" | "next";
  note?: string;
  step?: number; // шаг веса, если не штанга (медбол — 1 кг)
  sets?: SetRow[];
};

export const WORKOUT = {
  title: "Низ · Сила",
  block: "Блок 2 «Сила» · неделя 1",
  elapsed: 34,
  setsDone: 6,
  setsTotal: 32,
  rest: { left: 134, total: 180 },
  why: "В блоке 1 все подходы 80 × 6 шли с запасом 2: блок 2 начинается с +5 кг.",
  exercises: [
    { code: "A1", name: "Броски медбола вверх", short: "Броски", scheme: "4 × 3", target: "6 кг", step: 1, state: "done", note: "скорость держалась" },
    {
      code: "B1", name: "Присед со штангой", short: "Присед", scheme: "5 × 4", target: "85 кг", state: "now",
      sets: [
        { w: 85, r: 4, rir: 2, done: true },
        { w: 85, r: 4, rir: 2, done: true },
        { w: 85, r: 4, rir: null, done: false },
        { w: 85, r: 4, rir: null, done: false },
        { w: 85, r: 4, rir: null, done: false },
      ],
    },
    { code: "B2", name: "Жим гантелей на наклонной 30°", short: "Жим 30°", scheme: "3 × 8–10", target: "26 кг", state: "next" },
    { code: "C1", name: "Румынская тяга", short: "Румынская", scheme: "3 × 8–10", target: "70 кг", state: "next" },
    { code: "C2", name: "Тяга гантели в наклоне", short: "Тяга гантели", scheme: "3 × 10–12", target: "32 кг", state: "next" },
    { code: "C3", name: "Болгарские выпады", short: "Болгарские", scheme: "3 × 8–10", target: "18 кг", state: "next" },
    { code: "C4", name: "Махи в стороны + трицепс", short: "Махи", scheme: "3 × 12–15", target: "10 кг", state: "next" },
    { code: "C5", name: "Шея с диском", short: "Шея", scheme: "2 × 15–20", target: "5 кг", state: "next" },
    { code: "D1", name: "Подъём ног в висе", short: "Подъём ног", scheme: "3 × 8–12", target: "свой вес", state: "next" },
    { code: "D2", name: "Паллоф-пресс", short: "Паллоф", scheme: "3 × 10", target: "15 кг", state: "next" },
  ] as Exercise[],
};

/** Разминка программы, 10 мин (services/program.py WARMUP; тренер/программа.md «Устройство каждой тренировки»): шаги с
 *  минутами идут по таймеру, остальные отмечаются нажатием. У шаблона A своей разминки, кроме дыхания, нет. */
export const WARMUP: { name: string; short: string; how: string; min: number | null }[] = [
  { name: "Дыхание 90/90", short: "90/90", how: "лёжа, голени на скамье: вдох носом в живот и нижние рёбра, полный выдох ртом 6–8 с; 6–8 циклов", min: 3 },
  { name: "Ходьба в подъём или велотренажёр", short: "Ходьба", how: "без усталости", min: 5 },
  { name: "Мобилизация бёдер и грудного отдела", short: "Мобилизация", how: "", min: null },
  { name: "Броски медбола с нарастанием", short: "Броски", how: "2 подхода", min: null },
];

/** «Сколько ещё мог?» — запас повторов; нажатие записывает подход (RPE: 3+ → 7, 2 → 8, 1 → 9, отказ → 10). */
export const RESERVE = [
  { v: 3, label: "3+", sub: "легко" },
  { v: 2, label: "2", sub: "норм" },
  { v: 1, label: "1", sub: "тяжело" },
  { v: 0, label: "0", sub: "отказ" },
];

export type Change = { name: string; from: string; to: string; unit: string; dir: Dir; why: string };

export const SUMMARY = {
  title: "Низ · Сила",
  date: "пн 16.11",
  block: "блок 2, неделя 1",
  minutes: 78,
  sets: 32,
  tonnage: 10.2,
  record: { what: "Присед 85 × 4", why: "тяжелее прежнего на 5 кг" },
  goal: { pct: 77, prev: 76, part: "Тренировки 91 → 92" },
  week: { done: 1, total: 3 },
  changes: [
    { name: "Присед со штангой", from: "85", to: "90", unit: "кг", dir: "up", why: "все 5 подходов с запасом 2" },
    { name: "Броски медбола вверх", from: "6", to: "7", unit: "кг", dir: "up", why: "скорость держалась" },
    { name: "Жим гантелей 30°", from: "26", to: "28", unit: "кг", dir: "up", why: "10 повторов во всех подходах" },
    { name: "Болгарские выпады", from: "18", to: "18", unit: "кг", dir: "hold", why: "10, 9, 8: до верха не дошёл" },
    { name: "Румынская тяга", from: "70", to: "70", unit: "кг", dir: "hold", why: "запаса не осталось" },
    { name: "Тяга гантели", from: "32", to: "30", unit: "кг", dir: "down", why: "повторы падают 2 тренировки подряд" },
  ] as Change[],
  same: 4,
  aura: [
    "Присед пошёл легко: все пять подходов с запасом, в следующий понедельник 90.",
    "Тяга гантели второй раз проседает. Ставлю 30, чтобы вернуться к 12 повторам.",
    "Белка сегодня 96 из 185. Коктейль и скир по плану закроют, не пропускай.",
  ],
  next: { what: "Верх · Сила", when: "ср 18.11" },
};

export type Meal = {
  time: string;
  slot: string;
  name: string;
  kcal: number;
  p: number;
  f: number;
  c: number;
  photo?: string;
  state: "ok" | "seen" | "plan";
  /** Состав с фото: у съеденного — что разобрала AURA (граммы правятся), у плана — нет. */
  items?: SeenItem[];
  /** Плановый приём, к которому AURA поставила фото по времени (снято в его окне) — «вместо»; нет — «сверх плана». */
  plan?: { slot: string; time: string; name: string; kcal: number; p: number };
};

const IMG = "/app/_mock/food/";

export type SeenItem = { name: string; g: number; max: number; kcal: number; p: number; f: number; c: number };

const OATS: SeenItem[] = [
  { name: "Овсяные хлопья", g: 100, max: 200, kcal: 371, p: 15, f: 7, c: 60 },
  { name: "Греческий йогурт", g: 220, max: 400, kcal: 165, p: 22, f: 4, c: 9 },
  { name: "Банан", g: 120, max: 250, kcal: 107, p: 1, f: 0, c: 27 },
  { name: "Черника", g: 80, max: 200, kcal: 46, p: 1, f: 0, c: 11 },
  { name: "Грецкий орех", g: 20, max: 60, kcal: 131, p: 3, f: 13, c: 3 },
];
const PASTA: SeenItem[] = [
  { name: "Паста варёная", g: 300, max: 500, kcal: 470, p: 17, f: 3, c: 88 },
  { name: "Тунец", g: 120, max: 250, kcal: 160, p: 34, f: 2, c: 0 },
  { name: "Томатный соус", g: 150, max: 300, kcal: 75, p: 3, f: 5, c: 10 },
  { name: "Оливковое масло", g: 10, max: 30, kcal: 90, p: 0, f: 10, c: 0 },
];

export const FOOD = {
  day: "Пн, 16 нояб.",
  now: "13:10",
  target: { kcal: 3250, p: 185, f: 80, c: 445 },
  eaten: { kcal: 1615, p: 96, f: 44, c: 208 },
  meals: [
    { time: "08:30", slot: "Завтрак", name: "Овсянка на ночь с бананом и черникой", kcal: 820, p: 42, f: 24, c: 110, photo: IMG + "oats.jpg", state: "ok", items: OATS,
      plan: { slot: "Завтрак", time: "08:30", name: "Овсянка на ночь", kcal: 830, p: 44 } },
    { time: "12:40", slot: "Обед", name: "Паста с тунцом в томате", kcal: 795, p: 54, f: 20, c: 98, photo: IMG + "pasta.jpg", state: "seen", items: PASTA,
      // в плане на обед — дал: паста съедена вместо него (на стенде — чтобы замена была видна)
      plan: { slot: "Обед", time: "12:30", name: "Дал из красной чечевицы", kcal: 745, p: 31 } },
    { time: "16:00", slot: "Коктейль", name: "Молоко, овсянка, банан, протеин", kcal: 625, p: 41, f: 12, c: 70, state: "plan" },
    { time: "19:30", slot: "Ужин", name: "Чили с говядиной и рисом", kcal: 845, p: 45, f: 22, c: 120, photo: IMG + "chili.jpg", state: "plan" },
    { time: "22:30", slot: "Перед сном", name: "Скир с ягодами", kcal: 275, p: 24, f: 2, c: 28, photo: IMG + "skyr.jpg", state: "plan" },
  ] as Meal[],
  /** Что AURA увидела на фото обеда: граммы правятся ползунком, ккал и БЖУ пересчитываются. */
  seen: {
    photo: IMG + "pasta.jpg",
    time: "12:40",
    slot: "Обед",
    title: "Паста с тунцом в томате",
    items: PASTA,
  },
  advice: "Белка не хватает 89 г: коктейль в 16:00 и скир перед сном закроют.",
};

export const GOAL = {
  name: "Набор массы",
  pct: 77,
  prev: 76,
  spark: [73, 74, 74, 75, 75, 76, 77],
  milestone: { kg: 84, date: "31.12", left: "3,7", days: 45 },
  next: { kg: "88,5", date: "10.2027" },
  start: { kg: "78,8", date: "19.10" },
  now: { kg: "80,3", plan: "80,8", date: "16.11" },
  forecast: { date: "24.01", late: "на 3 недели позже вехи" },
  parts: [
    { id: "weight", word: "Вес", share: 40, value: 75, prev: 69, pts: "30", why: "80,3 кг при плане 80,8 · взвешивался 6 из 7 дней" },
    { id: "train", word: "Тренировки", share: 30, value: 92, prev: 91, pts: "27,6", why: "11 из 12 за 4 недели" },
    { id: "food", word: "Питание", share: 30, value: 64, prev: 71, pts: "19,2", why: "9 дней в норме из 14 · белок недобран 4 дня" },
  ],
  /** Средний вес по неделям (факт) и линия плана +0,5 кг/нед от 78,8 к 84 на 31.12. */
  weeks: ["19.10", "26.10", "02.11", "09.11", "16.11", "23.11", "30.11", "07.12", "14.12", "21.12", "31.12"],
  fact: [78.8, 79.2, 79.7, 79.9, 80.3],
  plan: [78.8, 79.3, 79.8, 80.3, 80.8, 81.3, 81.8, 82.3, 82.8, 83.3, 84],
};
