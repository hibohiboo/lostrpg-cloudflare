import { damageTableRows } from '../game-data/speciality';
import { findItem } from './catalog';
import { lifepathData, type LifepathData } from './data';
import { createRng, hashSeed, shuffle, weightedPick, type Rng } from './rng';
import {
  CHILDHOOD_START_AGE,
  ITEM_BUDGET_J,
  MAX_AGE,
  MIN_AGE,
  WOUND_CLASS_POINTS,
  YEARS_SINCE_COLLAPSE,
  isBornAfterCollapse,
} from './rules';
import type {
  AgeRange,
  DrawResult,
  Gain,
  LifeEvent,
  LifeOption,
  LifepathState,
  LogEntry,
  Prompt,
  Scene,
  SurvivalCategory,
} from './types';

const NEXT_LABEL = '次へ';
const SURVIVAL_CATEGORIES: SurvivalCategory[] = [
  'food',
  'shelter',
  'companion',
  'danger',
];

const inAge = (r: AgeRange, age: number) =>
  (r.minAge ?? MIN_AGE) <= age && age <= (r.maxAge ?? 99);

/** 2D6 + bonus >= target になる確率 */
const DIE_FACES = [1, 2, 3, 4, 5, 6];
const checkProbability = (target: number, bonus: number) =>
  DIE_FACES.flatMap((a) => DIE_FACES.map((b) => a + b)).filter(
    (sum) => sum + bonus >= target,
  ).length / 36;

/** 判定の修正：指定特技の経験点の合計の半分（最大+3） */
export const checkBonus = (
  points: Record<string, number>,
  specialties: string[],
) =>
  Math.min(
    3,
    Math.floor(specialties.reduce((s, x) => s + (points[x] ?? 0), 0) / 2),
  );

/** 開始時に、その年齢の人生の場面をすべて並べる */
const buildScenes = (age: number, rng: Rng): Scene[] => {
  if (isBornAfterCollapse(age)) {
    const years: Scene[] = Array.from({ length: age }, (_, i) => ({
      kind: 'newbornYear',
      age: i,
    }));
    return [{ kind: 'newbornBirth' }, ...years];
  }
  const collapseAge = age - YEARS_SINCE_COLLAPSE;
  const scenes: Scene[] = [{ kind: 'birth' }];
  if (collapseAge >= 5) {
    Array.from({ length: collapseAge - CHILDHOOD_START_AGE }, (_, i) =>
      scenes.push({ kind: 'goal', age: CHILDHOOD_START_AGE + i }),
    );
  } else {
    scenes.push({ kind: 'fragment' });
  }
  scenes.push({ kind: 'crash' });
  shuffle(rng, SURVIVAL_CATEGORIES).forEach((category, i) =>
    scenes.push({
      kind: 'survival',
      year: i + 1,
      age: collapseAge + i,
      category,
    }),
  );
  scenes.push({ kind: 'arrival', age: collapseAge + YEARS_SINCE_COLLAPSE - 1 });
  return scenes;
};

export const mergeGains = (gains: (Gain | undefined)[]): Gain => {
  const out: Required<Gain> = {
    specialties: {},
    classes: {},
    abilities: {},
    items: [],
    experiences: [],
    wound: false,
  };
  gains.forEach((g) => {
    if (!g) return;
    (['specialties', 'classes', 'abilities'] as const).forEach((key) =>
      Object.entries(g[key] ?? {}).forEach(([k, v]) => {
        out[key][k] = (out[key][k] ?? 0) + v;
      }),
    );
    out.items.push(...(g.items ?? []));
    out.experiences.push(...(g.experiences ?? []));
    out.wound = out.wound || !!g.wound;
  });
  return out;
};

interface Ctx {
  state: LifepathState;
  rng: Rng;
  data: LifepathData;
}

const pickEvent = (
  ctx: Ctx,
  pool: LifeEvent[],
  age: number,
): LifeEvent => {
  const eligible = pool.filter((e) => inAge(e, age));
  const fresh = eligible.filter((e) => !ctx.state.usedEvents.includes(e.id));
  const list = fresh.length > 0 ? fresh : eligible;
  if (list.length === 0) throw new Error(`${age}歳で起きるイベントがありません`);
  const { item, probability } = weightedPick(ctx.rng, list, (e) => e.weight ?? 1);
  ctx.state.usedEvents.push(item.id);
  ctx.state.lifeLog10 += Math.log10(probability);
  return item;
};

const eventPrompt = (event: LifeEvent, age: number | null): Prompt => ({
  title: event.title,
  text: event.text,
  age,
  draws: [],
  options: event.options,
});

const drawPrompt = (
  ctx: Ctx,
  tables: LifepathData['birth'],
  title: string,
  text: string,
): Prompt => {
  const picked = tables.map((table) => {
    const { item, probability } = weightedPick(ctx.rng, table.entries, (x) => x.p);
    ctx.state.birthLog10 += Math.log10(probability);
    ctx.state.lifeLog10 += Math.log10(probability);
    ctx.state.origin[table.id] = item.label;
    const draw: DrawResult = {
      table: table.title,
      label: item.label,
      text: item.text,
      oneIn: Math.round(1 / probability),
    };
    return { draw, gain: item.gain };
  });
  const draws = picked.map((x) => x.draw);
  const gains = picked.map((x) => x.gain);
  return {
    title,
    text,
    age: null,
    draws,
    options: [{ label: NEXT_LABEL, gain: mergeGains(gains) }],
  };
};

const makePrompt = (ctx: Ctx, scene: Scene): Prompt => {
  const { data, state } = ctx;
  switch (scene.kind) {
    case 'birth':
      return drawPrompt(
        ctx,
        data.birth,
        '生まれ',
        'あなたがどこに、どんな家に生まれるかは、選べない。',
      );
    case 'newbornBirth':
      return drawPrompt(
        ctx,
        data.newborn,
        '崩壊のあとに生まれて',
        'あなたは大人のいない世界に生まれた。文明の記憶は、ひとつもない。',
      );
    case 'goal': {
      const eligible = data.goals.filter((g) => inAge(g, scene.age));
      const options: LifeOption[] = [];
      let rest = [...eligible];
      while (options.length < 3 && rest.length > 0) {
        const { item } = weightedPick(ctx.rng, rest, (g) => g.weight ?? 1);
        options.push(item);
        rest = rest.filter((g) => g !== item);
      }
      return {
        title: `${scene.age}歳 今年の目標`,
        text: '今年は何をがんばろう？',
        age: scene.age,
        draws: [],
        options,
      };
    }
    case 'fragment':
      return eventPrompt(pickEvent(ctx, data.fragments, 0), null);
    case 'crash': {
      const collapseAge = state.age - YEARS_SINCE_COLLAPSE;
      const p = eventPrompt(pickEvent(ctx, data.crash, collapseAge), collapseAge);
      return { ...p, title: `${collapseAge}歳 ${p.title}` };
    }
    case 'survival': {
      const pool = data.survival.filter((e) => e.category === scene.category);
      const p = eventPrompt(pickEvent(ctx, pool, scene.age), scene.age);
      return { ...p, title: `崩壊${scene.year}年目（${scene.age}歳） ${p.title}` };
    }
    case 'arrival': {
      const p = eventPrompt(pickEvent(ctx, data.arrival, scene.age), scene.age);
      return { ...p, title: `崩壊5年目（${scene.age}歳） ${p.title}` };
    }
    case 'newbornYear': {
      const p = eventPrompt(pickEvent(ctx, data.newbornYears, scene.age), scene.age);
      return { ...p, title: `${scene.age}歳 ${p.title}` };
    }
    default:
      throw new Error('知らない場面です');
  }
};

const rollWoundPart = (rng: Rng) => {
  for (;;) {
    const n = rng.int(1, 6) + rng.int(1, 6);
    const row = damageTableRows.find((r) => r.diceNumber === n);
    if (row) return row.name;
  }
};

const spentJ = (items: string[]) =>
  items.reduce((s, name) => s + (findItem(name)?.j ?? 0), 0);

const applyGain = (ctx: Ctx, gain: Gain | undefined, notes: string[]) => {
  if (!gain) return;
  const { state } = ctx;
  const add = (base: Record<string, number>, src?: Record<string, number>) =>
    Object.entries(src ?? {}).reduce(
      (acc, [k, v]) => ({ ...acc, [k]: (acc[k] ?? 0) + v }),
      base,
    );
  state.specialtyPoints = add(state.specialtyPoints, gain.specialties);
  state.classPoints = add(state.classPoints, gain.classes);
  state.abilityPoints = add(state.abilityPoints, gain.abilities);
  (gain.items ?? []).forEach((name) => {
    const item = findItem(name);
    if (!item) throw new Error(`アイテム「${name}」がありません`);
    const isBag = item.trait.includes('袋');
    if (isBag && state.items.includes(name)) {
      notes.push(`${name}はもう持っているので、仲間に譲った。`);
    } else if (spentJ(state.items) + item.j > ITEM_BUDGET_J) {
      notes.push(`${name}は持ちきれず、手放した。`);
    } else {
      state.items.push(name);
      notes.push(`${name}を手に入れた。`);
    }
  });
  (gain.experiences ?? []).forEach((d66) => {
    if (!state.experiences.includes(d66)) state.experiences.push(d66);
  });
  if (gain.wound) {
    state.classPoints.wounded = (state.classPoints.wounded ?? 0) + WOUND_CLASS_POINTS;
    if (!state.woundPart) {
      state.woundPart = rollWoundPart(ctx.rng);
      notes.push(`《${state.woundPart}》に消えない傷を負った。`);
    }
  }
};

const withCtx = (
  state: LifepathState,
  data: LifepathData,
  fn: (ctx: Ctx) => void,
): LifepathState => {
  const next = structuredClone(state);
  const rng = createRng(next.rng);
  fn({ state: next, rng, data });
  next.rng = rng.state();
  return next;
};

const goToScene = (ctx: Ctx, index: number) => {
  ctx.state.sceneIndex = index;
  const scene = ctx.state.scenes[index];
  ctx.state.pending = scene ? makePrompt(ctx, scene) : null;
};

export interface StartOptions {
  age: number;
  seed: string;
  data?: LifepathData;
}

export const startLifepath = ({
  age,
  seed,
  data = lifepathData,
}: StartOptions): LifepathState => {
  if (!Number.isInteger(age) || age < MIN_AGE || age > MAX_AGE)
    throw new Error(`年齢は${MIN_AGE}〜${MAX_AGE}で選んでください`);
  const initial: LifepathState = {
    seed,
    age,
    rng: hashSeed(`${seed}#${age}`),
    scenes: [],
    sceneIndex: 0,
    pending: null,
    choices: [],
    log: [],
    specialtyPoints: {},
    classPoints: {},
    abilityPoints: {},
    items: [],
    experiences: [],
    woundPart: null,
    birthLog10: 0,
    lifeLog10: 0,
    usedEvents: [],
    origin: {},
  };
  return withCtx(initial, data, (ctx) => {
    ctx.state.scenes = buildScenes(age, ctx.rng);
    goToScene(ctx, 0);
  });
};

export const isFinished = (state: LifepathState) => state.pending === null;

/** 選択肢を選んで1場面すすめる。元の状態は変えない */
export const advance = (
  state: LifepathState,
  choice: number,
  data: LifepathData = lifepathData,
): LifepathState => {
  const prompt = state.pending;
  if (!prompt) throw new Error('もう終わっています');
  const option = prompt.options[choice];
  if (!option) throw new Error(`選択肢 ${choice} はありません`);
  return withCtx(state, data, (ctx) => {
    const { state: s, rng } = ctx;
    const notes: string[] = [];
    const entry: LogEntry = {
      age: prompt.age,
      title: prompt.title,
      choice: option.label,
      text: option.text ?? '',
      notes,
    };
    if (prompt.draws.length > 0)
      entry.text = prompt.draws.map((d) => `${d.table}：${d.label}`).join(' / ');
    applyGain(ctx, option.gain, notes);
    if (option.check) {
      const bonus = checkBonus(s.specialtyPoints, option.check.specialties);
      const dice: [number, number] = [rng.int(1, 6), rng.int(1, 6)];
      const success = dice[0] + dice[1] + bonus >= option.check.target;
      const p = checkProbability(option.check.target, bonus);
      s.lifeLog10 += Math.log10(success ? p : 1 - p);
      const outcome = success ? option.check.success : option.check.failure;
      entry.roll = { dice, bonus, target: option.check.target, success };
      entry.text = [entry.text, outcome.text].filter(Boolean).join(' ');
      applyGain(ctx, outcome.gain, notes);
    }
    s.log.push(entry);
    s.choices.push(choice);
    goToScene(ctx, s.sceneIndex + 1);
  });
};

/** シード・年齢・選択の列から人生を再現する */
export const replayLifepath = (
  age: number,
  seed: string,
  choices: number[],
  data: LifepathData = lifepathData,
) =>
  choices.reduce(
    (state, c) => (isFinished(state) ? state : advance(state, c, data)),
    startLifepath({ age, seed, data }),
  );

/** 選択も乱数で決めて最後まで進める（バランス検査・テスト用） */
export const autoPlay = (
  age: number,
  seed: string,
  data: LifepathData = lifepathData,
) => {
  let state = startLifepath({ age, seed, data });
  const chooser = createRng(hashSeed(`choose:${seed}`));
  while (state.pending)
    state = advance(state, chooser.int(0, state.pending.options.length - 1), data);
  return state;
};
