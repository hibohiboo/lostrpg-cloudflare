import { damageTableRows } from '../game-data/speciality';
import { findItem, weaponAttack, weaponSpecialties } from './catalog';
import { lifepathData, type LifepathData } from './data';
import { createRng, hashSeed, shuffle, weightedPick, type Rng } from './rng';
import {
  ITEM_BUDGET_J,
  MAX_AGE,
  MIN_AGE,
  REPLACEABLE_WEAPONS,
  SAME_GOAL_WEIGHT,
  WEAPON_SPECIALTY_POINTS,
  WOUND_CLASS_POINTS,
  YEARS_SINCE_COLLAPSE,
  isBornAfterCollapse,
} from './rules';
import type {
  AgeRange,
  DrawResult,
  Gain,
  Goal,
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
const buildScenes = (age: number, rng: Rng, data: LifepathData): Scene[] => {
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
    // 崩壊の前の年までに始まった時期ごとに1回
    data.stages
      .filter((stage) => stage.minAge < collapseAge)
      .forEach((stage) =>
        scenes.push({
          kind: 'goal',
          stage,
          fromAge: stage.minAge,
          toAge: Math.min(stage.maxAge, collapseAge - 1),
        }),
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
    discardItems: false,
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
    out.discardItems = out.discardItems || !!g.discardItems;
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
  const item = weightedPick(ctx.rng, list, (e) => e.weight ?? 1);
  ctx.state.usedEvents.push(item.id);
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
    const item = weightedPick(ctx.rng, table.entries, (x) => x.p);
    ctx.state.origin[table.id] = item.label;
    const draw: DrawResult = {
      table: table.title,
      label: item.label,
      text: item.text,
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
      // その時期のどこかの年齢でできる目標
      const eligible = data.goals.filter(
        (g) => (g.minAge ?? MIN_AGE) <= scene.toAge && scene.fromAge <= (g.maxAge ?? 99),
      );
      const options: LifeOption[] = [];
      let rest = [...eligible];
      while (options.length < 3 && rest.length > 0) {
        const item = weightedPick(ctx.rng, rest, (g) => g.weight ?? 1);
        options.push(item);
        rest = rest.filter((g) => g !== item);
      }
      return {
        title: `${scene.stage.label}（${scene.fromAge}〜${scene.toAge}歳）`,
        text: 'このころ、何に打ち込んだ？',
        age: scene.fromAge,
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
  if (gain.discardItems && state.items.length > 0) {
    notes.push(`${state.items.join('、')}を手放した。`);
    state.items = [];
  }
  (gain.items ?? []).forEach((name) => {
    const item = findItem(name);
    if (!item) throw new Error(`アイテム「${name}」がありません`);
    const isBag = item.trait.includes('袋');
    const betterWeaponHeld =
      REPLACEABLE_WEAPONS.includes(name) &&
      state.items.some((held) => held === name || (weaponAttack(held) ?? -1) > (weaponAttack(name) ?? 0));
    if (isBag && state.items.includes(name)) {
      notes.push(`${name}はもう持っているので、仲間に譲った。`);
    } else if (betterWeaponHeld) {
      notes.push(`もっといい武器があるので、${name}は置いていった。`);
    } else if (spentJ(state.items) + item.j > ITEM_BUDGET_J) {
      notes.push(`${name}は持ちきれず、手放した。`);
    } else {
      state.items.push(name);
      notes.push(`${name}を手に入れた。`);
      // 攻撃力の高い武器に持ち替えたら、棍棒は手放す
      const attack = weaponAttack(name);
      const replaced = state.items.filter(
        (held) =>
          REPLACEABLE_WEAPONS.includes(held) &&
          held !== name &&
          attack !== null &&
          attack > (weaponAttack(held) ?? 0),
      );
      if (replaced.length > 0) {
        state.items = state.items.filter((held) => !replaced.includes(held));
        notes.push(`${name}に持ち替えて、${replaced.join('、')}は手放した。`);
      }
      // 武器を手に入れたら、使ううちにその指定特技に慣れる
      if (item.trait.includes('武器'))
        state.specialtyPoints = add(
          state.specialtyPoints,
          Object.fromEntries(weaponSpecialties(item.specialty).map((x) => [x, WEAPON_SPECIALTY_POINTS])),
        );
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
    stepLogFrom: 0,
    specialtyPoints: {},
    classPoints: {},
    abilityPoints: {},
    items: [],
    experiences: [],
    woundPart: null,
    usedEvents: [],
    origin: {},
  };
  return withCtx(initial, data, (ctx) => {
    ctx.state.scenes = buildScenes(age, ctx.rng, data);
    goToScene(ctx, 0);
  });
};

export const isFinished = (state: LifepathState) => state.pending === null;

/** 選択肢を選んで1場面すすめる。元の状態は変えない */
/** 選択肢の結果（判定を含む）を当てはめて、来歴を1行作る */
const resolveOption = (
  ctx: Ctx,
  option: LifeOption,
  base: Omit<LogEntry, 'notes' | 'text'> & { text?: string },
): LogEntry => {
  const { state: s, rng } = ctx;
  const notes: string[] = [];
  const entry: LogEntry = { ...base, text: base.text ?? option.text ?? '', notes };
  applyGain(ctx, option.gain, notes);
  if (option.check) {
    const bonus = checkBonus(s.specialtyPoints, option.check.specialties);
    const dice: [number, number] = [rng.int(1, 6), rng.int(1, 6)];
    const success = dice[0] + dice[1] + bonus >= option.check.target;
    const outcome = success ? option.check.success : option.check.failure;
    entry.roll = { dice, bonus, target: option.check.target, success };
    entry.text = [entry.text, outcome.text].filter(Boolean).join(' ');
    applyGain(ctx, outcome.gain, notes);
  }
  return entry;
};

/** 目標の特技（経験点の入る特技と、判定の特技） */
const goalSpecialties = (g: LifeOption) =>
  new Set([...Object.keys(g.gain?.specialties ?? {}), ...(g.check?.specialties ?? [])]);

/**
 * 選んだ目標に近い目標を、その年齢でできるものから選ぶ。
 * 近さ = 特技の重なり。同じ目標がいちばん選ばれやすい
 */
const pickSimilarGoal = (ctx: Ctx, chosen: Goal, age: number): Goal => {
  const base = goalSpecialties(chosen);
  const eligible = ctx.data.goals.filter((g) => inAge(g, age));
  const score = (g: Goal) => {
    if (g.id === chosen.id) return SAME_GOAL_WEIGHT;
    return [...goalSpecialties(g)].filter((x) => base.has(x)).length;
  };
  const similar = eligible.filter((g) => score(g) > 0);
  return weightedPick(ctx.rng, similar.length > 0 ? similar : eligible, (g) => score(g) || 1);
};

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
    const { state: s } = ctx;
    s.stepLogFrom = s.log.length;
    const scene = s.scenes[s.sceneIndex];
    s.log.push(
      resolveOption(ctx, option, {
        age: prompt.age,
        title: prompt.title,
        choice: option.label,
        text:
          prompt.draws.length > 0
            ? prompt.draws.map((d) => `${d.table}：${d.label}`).join(' / ')
            : undefined,
      }),
    );
    // 時期の残りの年は、選んだ目標に近いものを自動で進める
    if (scene?.kind === 'goal') {
      Array.from({ length: scene.toAge - scene.fromAge }, (_, i) => scene.fromAge + 1 + i).forEach(
        (age) => {
          const goal = pickSimilarGoal(ctx, option as Goal, age);
          s.log.push(
            resolveOption(ctx, goal, { age, title: `${age}歳`, choice: goal.label, auto: true }),
          );
        },
      );
    }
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
