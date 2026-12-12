import { damageTableRows } from '../game-data/speciality';
import { packBelongings, settleBudget } from './build';
import { findItem, weaponAttack, weaponSpecialties } from './catalog';
import { lifepathData, type LifepathData } from './data';
import { createRng, hashSeed, shuffle, weightedPick, type Rng } from './rng';
import {
  CARRYING_CAPACITY,
  ITEM_BUDGET_J,
  MAX_AGE,
  MIN_AGE,
  REPLACEABLE_WEAPONS,
  SIMILAR_GOAL_DRAWS,
  WEAPON_SPECIALTY_POINTS,
  WOUND_CLASS_POINTS,
  YEARS_SINCE_COLLAPSE,
  isBornAfterCollapse,
  ANIMAL_BIRTH_MAX_AGE,
  ANIMAL_BIRTH_PERCENT,
} from './rules';
import type {
  AgeRange,
  DrawResult,
  Gain,
  ItemDecision,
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
/** 生まれの抽選表のうち、個性の表のID（個性に合わせた出来事に使う） */
const TALENT_TABLE_ID = 'talent';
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

/**
 * 崩壊のあとの5年。1年に3〜5つの出来事で、世界の変わりようとサバイバルを描く（作者指定）。
 * 変化のいちばん激しい1年目は5つ（世界3・サバイバル2）、2〜4年目は3つ（世界2・サバイバル1）、
 * 5年目は世界・サバイバル・キャンプへの到着。
 * テンポのため、選ぶのは1年目に2つ・2年目からは1つで、残りは自動で進む（作者指定）。
 * 'auto' の付いた種類が自動
 */
type PlanItem = 'world' | 'survival' | 'arrival' | 'survival-auto';
const YEAR_PLAN: PlanItem[][] = [
  ['world', 'survival', 'world', 'survival', 'world'],
  ['world', 'survival', 'world'],
  ['world', 'survival', 'world'],
  ['world', 'survival', 'world'],
  ['world', 'survival-auto', 'arrival'],
];

/** サバイバルの種類を、4種類が偏らないように並べる（同じ種類が続かない） */
const survivalOrder = (rng: Rng, count: number): SurvivalCategory[] => {
  const order: SurvivalCategory[] = [];
  while (order.length < count) {
    const next = shuffle(rng, SURVIVAL_CATEGORIES);
    if (next[0] === order[order.length - 1]) next.push(next.shift()!);
    order.push(...next);
  }
  return order.slice(0, count);
};

const afterCollapseScenes = (collapseAge: number, rng: Rng): Scene[] => {
  const categories = survivalOrder(
    rng,
    YEAR_PLAN.flat().filter((k) => k.startsWith('survival')).length,
  );
  let next = 0;
  return YEAR_PLAN.flatMap((kinds, i): Scene[] => {
    const year = i + 1;
    const age = collapseAge + i;
    return kinds.map((kind): Scene => {
      if (kind === 'arrival') return { kind, age };
      // 世界の出来事は、いつも自動で進む
      if (kind === 'world') return { kind, age, year, auto: true };
      next += 1;
      const survival: Scene = { kind: 'survival', age, year, category: categories[next - 1] };
      return kind === 'survival-auto' ? { ...survival, auto: true } : survival;
    });
  });
};

/**
 * 動物生まれ：獣に育てられる。獣と暮らした年（崩壊のあとの年、または生まれてから）を1年ずつ選び、
 * 最後に人間のキャンプへ。崩壊の前の暮らしは覚えていない
 */
const animalScenes = (age: number): Scene[] => {
  const from = Math.max(0, age - YEARS_SINCE_COLLAPSE);
  const years: Scene[] = Array.from({ length: age - from }, (_, i) => ({
    kind: 'animalYear',
    age: from + i,
  }));
  return [{ kind: 'animalBirth' }, ...years, { kind: 'animalArrival', age: Math.max(age - 1, 0) }];
};

/**
 * 崩壊のあとに生まれた子：生まれ（場所・育ての親・個性）のあと、1年ごとに3つの出来事（作者指定）。
 * キャンプと世界の出来事（自動）・選ぶ出来事・このころの続き（自動）。0歳からいまの年齢までの1年ずつ
 */
const NEWBORN_YEAR_PLAN = ['world', 'choice', 'auto'] as const;
const newbornScenes = (age: number): Scene[] => {
  const years = Array.from({ length: age + 1 }, (_, i) => i);
  return [
    { kind: 'newbornBirth' },
    ...years.flatMap((a) =>
      NEWBORN_YEAR_PLAN.map((k): Scene => {
        if (k === 'world') return { kind: 'newbornWorld', age: a, auto: true };
        return k === 'auto' ? { kind: 'newbornYear', age: a, auto: true } : { kind: 'newbornYear', age: a };
      }),
    ),
  ];
};

/** 開始時に、その年齢の人生の場面をすべて並べる */
const buildScenes = (age: number, rng: Rng, data: LifepathData, animal: boolean): Scene[] => {
  if (animal) return animalScenes(age);
  if (isBornAfterCollapse(age)) return newbornScenes(age);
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
  return [...scenes, ...afterCollapseScenes(collapseAge, rng)];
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

/** サプリの出来事・目標は、サプリを利用するときだけ。個性の出来事は、その個性の子にだけ */
const usable = (ctx: Ctx, r: AgeRange) =>
  (!r.supplement || ctx.state.supplement) &&
  (!r.talents || r.talents.includes(ctx.state.talent ?? ''));

const pickEvent = (
  ctx: Ctx,
  pool: LifeEvent[],
  age: number,
): LifeEvent => {
  const eligible = pool.filter((e) => inAge(e, age) && usable(ctx, e));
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
    const entries = table.entries.filter((x) => usable(ctx, x));
    const item = weightedPick(ctx.rng, entries, (x) => x.p);
    ctx.state.origin[table.id] = item.label;
    if (table.id === TALENT_TABLE_ID) ctx.state.talent = item.id;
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

/** 目標を重みつきで、重ならないようにn個引く */
const drawGoals = <T extends Goal>(rng: Rng, goals: T[], n: number): T[] => {
  const drawn: T[] = [];
  let rest = [...goals];
  while (drawn.length < n && rest.length > 0) {
    const item = weightedPick(rng, rest, (g) => g.weight ?? 1);
    drawn.push(item);
    rest = rest.filter((g) => g !== item);
  }
  return drawn;
};

const makePrompt = (ctx: Ctx, scene: Scene): Prompt => {
  const { data, state } = ctx;
  switch (scene.kind) {
    case 'birth':
      return drawPrompt(ctx, data.birth, '生まれ', 'まだ街に明かりが灯っていたころ、あなたは生まれた。');
    case 'newbornBirth':
      return drawPrompt(
        ctx,
        data.newborn,
        '崩壊のあとに生まれて',
        'あなたは、緑に呑まれた街に生まれた。明かりの灯る夜も、車の走る道も、話でしか知らない。',
      );
    case 'goal': {
      // その時期のどこかの年齢でできる目標
      const eligible = data.goals.filter(
        (g) =>
          (g.minAge ?? MIN_AGE) <= scene.toAge &&
          scene.fromAge <= (g.maxAge ?? 99) &&
          usable(ctx, g),
      );
      const options: LifeOption[] = drawGoals(ctx.rng, eligible, 3);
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
    case 'world': {
      const pool = data.world.filter((e) => e.year === scene.year);
      const p = eventPrompt(pickEvent(ctx, pool, scene.age), scene.age);
      return { ...p, title: `崩壊${scene.year}年目（${scene.age}歳） ${p.title}` };
    }
    case 'survival': {
      // 序盤だけの出来事は後半に、後半からの出来事は序盤に起きない。
      // 個性の出来事は1つずつしかないので、サバイバルの種類を問わず候補に入れる
      const pool = data.survival.filter(
        (e) =>
          (e.category === scene.category || !!e.talents) &&
          (e.minYear ?? 1) <= scene.year &&
          scene.year <= (e.maxYear ?? YEARS_SINCE_COLLAPSE),
      );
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
    case 'newbornWorld': {
      const p = eventPrompt(pickEvent(ctx, data.newbornWorld, scene.age), scene.age);
      return { ...p, title: `${scene.age}歳 ${p.title}` };
    }
    case 'animalBirth': {
      const collapseAge = state.age - YEARS_SINCE_COLLAPSE;
      const text = isBornAfterCollapse(state.age)
        ? '崩壊のあとに生まれたあなたは、すぐに親を失った。泣き声を聞きつけたのは、人ではなかった。'
        : `崩壊のとき${collapseAge}歳。混乱のなかで、あなたは家族とはぐれた。森に消えかけた小さな体を拾ったのは、人ではなかった。`;
      return drawPrompt(ctx, data.animal, '獣の子', text);
    }
    case 'animalYear': {
      const p = eventPrompt(pickEvent(ctx, data.animalYears, scene.age), scene.age);
      return { ...p, title: `${scene.age}歳 ${p.title}` };
    }
    case 'animalArrival': {
      const p = eventPrompt(pickEvent(ctx, data.animalArrival, scene.age), scene.age);
      return { ...p, title: `${state.age}歳 ${p.title}` };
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

/**
 * 重さ（通常ルール：袋の容量と所持限界）の中に収まるか。
 * 15Jは人生の途中では問わず、最後にキャンプの生活として合わせる（buildCharacter）
 */
const fits = (items: string[], name: string) =>
  packBelongings([...items, name]).dropped.length === 0;

const carriedWeightText = (items: string[]) => {
  const b = packBelongings(items);
  const bags = b.bags.map((bag) => {
    const used = bag.items.reduce((acc, n) => acc + (findItem(n)?.weight ?? 0), 0);
    return `${bag.name}の中 ${used}／${bag.capacity}`;
  });
  return [
    `所持品の重さ ${b.carriedWeight}／${CARRYING_CAPACITY}`,
    ...bags,
    ...(b.equipped.length > 0 ? [`装備：${b.equipped.join('、')}`] : []),
    ...(b.held.length > 0 ? [`片手に持つ：${b.held.join('、')}`] : []),
  ].join('・');
};

const addPoints = (base: Record<string, number>, src?: Record<string, number>) =>
  Object.entries(src ?? {}).reduce(
    (acc, [k, v]) => ({ ...acc, [k]: (acc[k] ?? 0) + v }),
    base,
  );

/** 持ち物に加える（重さに余裕があれば、前の武器もそのまま持っていく） */
const takeItem = (ctx: Pick<Ctx, 'state'>, name: string, notes: string[]) => {
  const { state } = ctx;
  const item = findItem(name)!;
  state.items.push(name);
  notes.push(`${name}を手に入れた。`);
  // 武器を手に入れたら、使ううちにその指定特技に慣れる
  if (item.trait.includes('武器'))
    state.specialtyPoints = addPoints(
      state.specialtyPoints,
      Object.fromEntries(weaponSpecialties(item.specialty).map((x) => [x, WEAPON_SPECIALTY_POINTS])),
    );
};

const applyGain = (ctx: Ctx, gain: Gain | undefined, notes: string[]) => {
  if (!gain) return;
  const { state } = ctx;
  state.specialtyPoints = addPoints(state.specialtyPoints, gain.specialties);
  state.classPoints = addPoints(state.classPoints, gain.classes);
  state.abilityPoints = addPoints(state.abilityPoints, gain.abilities);
  (gain.items ?? []).forEach((name) => {
    const item = findItem(name);
    if (!item) throw new Error(`アイテム「${name}」がありません`);
    const isBag = item.trait.includes('袋');
    const betterWeaponHeld =
      REPLACEABLE_WEAPONS.includes(name) &&
      state.items.some((held) => held === name || (weaponAttack(held) ?? -1) > (weaponAttack(name) ?? 0));
    const waiting = state.itemDecisions.some((d) => d.kind === 'overflow');
    if (isBag && state.items.includes(name)) {
      notes.push(`${name}はもう持っているので、仲間に譲った。`);
    } else if (betterWeaponHeld) {
      notes.push(`もっといい武器があるので、${name}は置いていった。`);
    } else if (!waiting && fits(state.items, name)) {
      takeItem(ctx, name, notes);
    } else if (fits([], name)) {
      // 何を捨てるかは、この場面のあとでプレイヤーが選ぶ
      notes.push(`${name}を見つけたが、もう持ちきれない。`);
      state.itemDecisions.push({ kind: 'overflow', item: name });
    } else {
      notes.push(`${name}は大きすぎて、持っていけなかった。`);
    }
  });
  // 経歴の候補。起きた回数を数えるので、同じものも重ねて入れる
  state.experiences.push(...(gain.experiences ?? []));
  if (gain.wound) {
    state.classPoints.wounded = (state.classPoints.wounded ?? 0) + WOUND_CLASS_POINTS;
    if (!state.woundPart) {
      state.woundPart = rollWoundPart(ctx.rng);
      state.experiences.push('L1');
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
  /** サプリを利用する（追加クラス・サプリの出来事・動物生まれ） */
  supplement?: boolean;
}

export const startLifepath = ({
  age,
  seed,
  data = lifepathData,
  supplement = false,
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
    itemDecisions: [],
    consumed: [],
    experiences: [],
    woundPart: null,
    usedEvents: [],
    origin: {},
    talent: null,
    supplement,
    animal: false,
  };
  return withCtx(initial, data, (ctx) => {
    // 動物生まれはサプリを利用するときだけ（ヤセイジはサプリのクラス）。サプリなしの人生の乱数は変えない
    ctx.state.animal =
      supplement && age <= ANIMAL_BIRTH_MAX_AGE && ctx.rng.int(1, 100) <= ANIMAL_BIRTH_PERCENT;
    ctx.state.scenes = buildScenes(age, ctx.rng, data, ctx.state.animal);
    goToScene(ctx, 0);
  });
};

export const isFinished = (state: LifepathState) => state.pending === null;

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
 * 時期の残りの年の目標。その年齢でできる目標からランダムに3つ引き、
 * 選んだ目標にいちばん近いもの（特技の重なりが多いもの）を選ぶ（作者指定）。
 * 同じ時期で選んだ目標・もう自動で進めた目標は引かない（同じ目標が何年も続かない）
 */
const pickSimilarGoal = (ctx: Ctx, chosen: Goal, age: number, done: string[]): Goal => {
  const base = goalSpecialties(chosen);
  const eligible = ctx.data.goals.filter((g) => inAge(g, age) && usable(ctx, g));
  const fresh = eligible.filter((g) => g.id !== chosen.id && !done.includes(g.id));
  const drawn = drawGoals(ctx.rng, fresh.length > 0 ? fresh : eligible, SIMILAR_GOAL_DRAWS);
  const overlap = (g: Goal) => [...goalSpecialties(g)].filter((x) => base.has(x)).length;
  // 引いた順はランダムなので、重なりが同じなら先に引いたもの
  return drawn.reduce((best, g) => (overlap(g) > overlap(best) ? g : best), drawn[0] ?? chosen);
};

const spentJ = (items: readonly string[]) =>
  items.reduce((acc, name) => acc + (findItem(name)?.j ?? 0), 0);

/** 1つずつ捨てる（同じ物を2つ持っていたら1つだけ） */
const removeItems = (items: string[], names: string[]) =>
  names.reduce((acc, name) => {
    const i = acc.indexOf(name);
    return i < 0 ? acc : [...acc.slice(0, i), ...acc.slice(i + 1)];
  }, items);

const SETTLE_TITLE = 'キャンプの生活';
const AUTO_SETTLE_LABEL = 'あとはおまかせ（袋といちばん強い武器を残す）';

/** 持ち物の問いの選択肢。何を捨てるか（null は手に入れた物を置いていく、'auto' はおまかせ） */
const MAX_DISCARD_OPTIONS = 7;
const decisionChoices = (
  state: LifepathState,
  d: ItemDecision,
): { label: string; discard: string[] | null | 'auto' }[] => {
  if (d.kind === 'settle') {
    // 袋をなくすと中身が持てなくなるときは、その袋は選べない（重さは通常ルール）
    const held = [...new Set(state.items)]
      .filter((name) => packBelongings(removeItems(state.items, [name])).dropped.length === 0)
      .sort((a, b) => (findItem(b)?.j ?? 0) - (findItem(a)?.j ?? 0));
    return [
      ...held.slice(0, MAX_DISCARD_OPTIONS + 1).map((name) => ({
        label: `${name}（${findItem(name)?.j ?? 0}J）がなくなった`,
        discard: [name],
      })),
      { label: AUTO_SETTLE_LABEL, discard: 'auto' as const },
    ];
  }
  const held = [...new Set(state.items)].sort(
    (a, b) => (findItem(b)?.weight ?? 0) - (findItem(a)?.weight ?? 0),
  );
  return [
    { label: `${d.item}は置いていく`, discard: null },
    ...held.slice(0, MAX_DISCARD_OPTIONS).map((name) => ({
      label: `${name}（重さ${findItem(name)?.weight ?? 0}）を捨てる`,
      discard: [name],
    })),
    ...(held.length > 1
      ? [{ label: `持ち物を全部置いて、${d.item}を持つ`, discard: [...state.items] }]
      : []),
  ];
};

const decisionPrompt = (state: LifepathState, d: ItemDecision): Prompt => {
  if (d.kind === 'settle')
    return {
      title: SETTLE_TITLE,
      text: `キャンプで暮らすうちに、道具のいくつかは使いきったり壊れたりした。持ち物は${ITEM_BUDGET_J}Jまで。なくなった物を選んでください。`,
      age: null,
      draws: [
        {
          table: 'いまの持ち物',
          label: state.items.join('、'),
          text: `${spentJ(state.items)}J／${ITEM_BUDGET_J}J`,
        },
      ],
      options: decisionChoices(state, d).map((c) => ({ label: c.label })),
    };
  const item = findItem(d.item)!;
  const heldDraw: DrawResult = {
    table: 'いまの持ち物',
    label: state.items.join('、') || 'なし',
    text: carriedWeightText(state.items),
  };
  return {
    title: '持ち物がいっぱい',
    text: `${d.item}（重さ${item.weight}）を見つけた。でも、もう重くて持ちきれない。何かを捨てる？`,
    age: null,
    draws: [heldDraw],
    options: decisionChoices(state, d).map((c) => ({ label: c.label })),
  };
};

/** いちばん攻撃力の高い武器（おまかせで残す） */
const strongestWeapon = (items: readonly string[]) =>
  items
    .filter((n) => weaponAttack(n) !== null)
    .sort((a, b) => (weaponAttack(b) ?? 0) - (weaponAttack(a) ?? 0))[0] ?? null;

/** キャンプの生活でなくなった物を選ぶ。15J以内になるまで問う */
const resolveSettle = (ctx: Ctx, picked: { label: string; discard: string[] | 'auto' }): LogEntry => {
  const { state: s } = ctx;
  const gone =
    picked.discard === 'auto'
      ? settleBudget(s.items, strongestWeapon(s.items), ctx.rng).consumed
      : picked.discard;
  s.items = removeItems(s.items, gone);
  s.consumed.push(...gone);
  if (spentJ(s.items) <= ITEM_BUDGET_J) s.itemDecisions.shift();
  return {
    age: null,
    title: SETTLE_TITLE,
    choice: picked.label,
    text: '',
    notes: [`${gone.join('、')}は使いきったり壊れたりした。`],
  };
};

const resolveDecision = (ctx: Ctx, choice: number): LogEntry => {
  const { state: s } = ctx;
  const d = s.itemDecisions[0];
  const picked = decisionChoices(s, d)[choice];
  if (!picked) throw new Error(`選択肢 ${choice} はありません`);
  if (d.kind === 'settle' || picked.discard === 'auto')
    return resolveSettle(ctx, { label: picked.label, discard: picked.discard ?? [] });
  const notes: string[] = [];
  const title = '持ち物の整理';
  if (picked.discard === null) {
    notes.push(`${d.item}は置いていった。`);
    s.itemDecisions.shift();
  } else {
    if (picked.discard.length > 0) {
      s.items = removeItems(s.items, picked.discard);
      notes.push(`${[...new Set(picked.discard)].join('、')}を手放した。`);
    }
    // 持ちきれないなら、もう一度問う（overflow は先頭に残したまま）
    if (fits(s.items, d.item)) {
      s.itemDecisions.shift();
      takeItem(ctx, d.item, notes);
    }
  }
  return { age: null, title, choice: picked.label, text: '', notes };
};

const isAutoScene = (scene: Scene | undefined) =>
  !!scene && 'auto' in scene && scene.auto === true;

/** 自動で進む場面。選択肢も乱数で選び、来歴に「このころの続き」として残す */
const playAutoScene = (ctx: Ctx, prompt: Prompt) => {
  const option = prompt.options[ctx.rng.int(0, prompt.options.length - 1)];
  ctx.state.log.push(
    resolveOption(ctx, option, {
      age: prompt.age,
      title: prompt.title,
      choice: option.label,
      text: [prompt.text, option.text].filter(Boolean).join(''),
      auto: true,
    }),
  );
};

/**
 * 持ち物の問いが残っていればそれを、なければ次の場面を出す。
 * 次の場面が自動なら、その場で進めてまた次を探す（自動の出来事で持ち物の問いが生まれることもある）
 */
const nextPrompt = (ctx: Ctx) => {
  const { state: s } = ctx;
  // もう問わなくてよくなったもの（捨てて空きができた）は片づける
  const settle = (): void => {
    const d = s.itemDecisions[0];
    if (!d) return;
    if (d.kind === 'overflow' && fits(s.items, d.item)) {
      s.itemDecisions.shift();
      takeItem(ctx, d.item, s.log[s.log.length - 1].notes);
      settle();
    }
  };
  settle();
  // 最後の場面のあと、15Jを超えていたらキャンプの生活でなくなった物を選ぶ
  const isLastScene = s.sceneIndex + 1 >= s.scenes.length;
  if (isLastScene && s.itemDecisions.length === 0 && spentJ(s.items) > ITEM_BUDGET_J)
    s.itemDecisions.push({ kind: 'settle' });
  const d = s.itemDecisions[0];
  if (d) {
    s.pending = decisionPrompt(s, d);
    return;
  }
  goToScene(ctx, s.sceneIndex + 1);
  if (s.pending && isAutoScene(s.scenes[s.sceneIndex])) {
    playAutoScene(ctx, s.pending);
    nextPrompt(ctx);
  }
};

/**
 * その年齢での目標の場面を選び、判定の結果の文を差し替える。
 * 同じ人生では、まだ出ていない場面から選ぶ（同じ目標が続いても同じ文が並ばない）
 */
const goalAt = (ctx: Ctx, goal: Goal, age: number): LifeOption => {
  const { check } = goal;
  const eligible = (goal.scenes ?? [])
    .map((scene, i) => ({ scene, key: `${goal.id}@${i}` }))
    .filter(({ scene }) => inAge(scene, age));
  if (!check || eligible.length === 0) return goal;
  const fresh = eligible.filter(({ key }) => !ctx.state.usedEvents.includes(key));
  const { scene, key } = weightedPick(ctx.rng, fresh.length > 0 ? fresh : eligible, () => 1);
  ctx.state.usedEvents.push(key);
  return {
    ...goal,
    check: {
      ...check,
      success: { ...check.success, text: scene.success },
      failure: { ...check.failure, text: scene.failure },
    },
  };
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
    s.choices.push(choice);
    if (s.itemDecisions.length > 0) {
      s.log.push(resolveDecision(ctx, choice));
      nextPrompt(ctx);
      return;
    }
    const scene = s.scenes[s.sceneIndex];
    s.log.push(
      resolveOption(ctx, scene?.kind === 'goal' ? goalAt(ctx, option as Goal, scene.fromAge) : option, {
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
      const done: string[] = [];
      Array.from({ length: scene.toAge - scene.fromAge }, (_, k) => scene.fromAge + 1 + k).forEach(
        (age) => {
          const goal = pickSimilarGoal(ctx, option as Goal, age, done);
          done.push(goal.id);
          s.log.push(
            resolveOption(ctx, goalAt(ctx, goal, age), {
              age,
              title: `${age}歳`,
              choice: goal.label,
              auto: true,
            }),
          );
        },
      );
    }
    nextPrompt(ctx);
  });
};

/** シード・年齢・選択の列から人生を再現する */
export const replayLifepath = (
  age: number,
  seed: string,
  choices: number[],
  data: LifepathData = lifepathData,
  supplement = false,
) =>
  choices.reduce(
    (state, c) => (isFinished(state) ? state : advance(state, c, data)),
    startLifepath({ age, seed, data, supplement }),
  );

/** 選択も乱数で決めて最後まで進める（バランス検査・テスト用） */
export const autoPlay = (
  age: number,
  seed: string,
  data: LifepathData = lifepathData,
  supplement = false,
) => {
  let state = startLifepath({ age, seed, data, supplement });
  const chooser = createRng(hashSeed(`choose:${seed}`));
  while (state.pending)
    state = advance(state, chooser.int(0, state.pending.options.length - 1), data);
  return state;
};
