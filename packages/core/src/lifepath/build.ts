import { specialties as allSpecialties } from '../game-data/speciality';
import {
  abilityGroupOf,
  abilitySpecialtyName,
  specialtyTarget,
  baseClassIds,
  findClass,
  findItem,
} from './catalog';
import { lifepathData, type LifepathData } from './data';
import { createRng, hashSeed, shuffle, weightedPick, type Rng } from './rng';
import {
  CARRYING_CAPACITY,
  ITEM_BUDGET_J,
  SECOND_CLASS_MIN_POINTS,
  SPECIALTY_COUNT,
  YEARS_SINCE_COLLAPSE,
  ABILITY_MAX_TARGET,
  abilityCountFor,
  classAgeAllowed,
  classesCompatible,
  isBornAfterCollapse,
} from './rules';
import type { ExperienceEntry, LifepathState } from './types';
import type {
  Ability,
  Bag,
  CreateCharacterRequest,
} from '@lostrpg/schemas/validation/character';
import type { CharacterItem } from '@lostrpg/schemas/validation/items';

/** 点数の高い順。同点は乱数で並べる */
const rank = (rng: Rng, keys: string[], points: Record<string, number>) =>
  shuffle(rng, keys).sort((a, b) => (points[b] ?? 0) - (points[a] ?? 0));

export const decideClasses = (state: LifepathState, rng: Rng): string[] => {
  if (isBornAfterCollapse(state.age)) return ['newage'];
  // キズモノは、実際に消えない傷を負ったときだけ候補になる
  const eligible = baseClassIds.filter(
    (id) => classAgeAllowed(id, state.age) && (id !== 'wounded' || state.woundPart),
  );
  const ranked = rank(rng, eligible, state.classPoints);
  const first = ranked[0];
  const second = ranked.find((id) => id !== first && classesCompatible(first, id));
  const p1 = state.classPoints[first] ?? 0;
  const p2 = second ? (state.classPoints[second] ?? 0) : 0;
  if (second && p2 >= SECOND_CLASS_MIN_POINTS && p2 * 2 >= p1) return [first, second];
  return [first];
};

export const decideSpecialties = (state: LifepathState, rng: Rng) =>
  rank(rng, allSpecialties, state.specialtyPoints).slice(0, SPECIALTY_COUNT);

export const decideAbilities = (
  state: LifepathState,
  classes: string[],
  specialties: string[],
  rng: Rng,
) => {
  const count = abilityCountFor(classes.length);
  /** 指定特技の目標値。指定特技がない（「-」「なし」「自由」）なら null */
  const targetOf = (a: { specialty: string }) => {
    const spec = abilitySpecialtyName(a.specialty);
    return spec ? specialtyTarget(spec, specialties) : null;
  };
  // 指定特技はなるべく習得しているものを。悪くても目標値7（2マス以内）で判定できるものを選ぶ
  const fit = (a: { specialty: string }) => {
    const t = targetOf(a);
    if (t === null) return 2;
    if (t === 5) return 4;
    if (t === 6) return 1;
    return 0.5;
  };
  const weight = (a: { name: string; specialty: string }) =>
    fit(a) * (1 + (state.abilityPoints[a.name] ?? 0) * 2);
  const reachable = (a: { specialty: string }) =>
    (targetOf(a) ?? 0) <= ABILITY_MAX_TARGET;
  type AbilityData = NonNullable<ReturnType<typeof abilityGroupOf>>['list'][number];
  const chosen: AbilityData[] = [];
  const take = (groupIds: string[]) => {
    const pool = groupIds
      .flatMap((id) => abilityGroupOf(id)?.list ?? [])
      .filter((a) => !chosen.some((c) => c.name === a.name));
    if (pool.length === 0) return;
    const ok = pool.filter(reachable);
    chosen.push(weightedPick(rng, ok.length > 0 ? ok : pool, weight));
  };
  // クラスごとに1つは、そのクラスのアビリティを取る
  classes.forEach((id) => take([id]));
  while (chosen.length < count) take(['general', ...classes]);
  return chosen;
};

const bagCapacity = (effect: string) => Number(effect.match(/総重量(\d+)/)?.[1] ?? 0);

export interface Belongings {
  /** 袋に入れずに持つもの（袋そのものも含む） */
  carried: string[];
  bags: { name: string; capacity: number; items: string[] }[];
  totalJ: number;
  carriedWeight: number;
  dropped: string[];
}

/**
 * 持ち物をまとめる。予算の残りはジャーキーにする（ルールブック：使いきらなかった分はジャーキー）。
 * 入りきらない物は後に手に入れた物から手放す。
 */
export const packBelongings = (names: string[]): Belongings => {
  const list = [...names];
  const dropped: string[] = [];
  const pack = (items: string[]) => {
    const bags = items
      .map((n) => findItem(n)!)
      .filter((i) => i.trait.includes('袋') && bagCapacity(i.effect) > 0)
      .map((i) => ({ name: i.name, capacity: bagCapacity(i.effect), items: [] as string[], used: 0 }));
    const carried: string[] = [];
    items.forEach((n) => {
      const item = findItem(n)!;
      const isBagItself = bags.some((b) => b.name === n);
      const bag =
        isBagItself || item.trait.includes('収納不可')
          ? undefined
          : bags.find((b) => b.used + item.weight <= b.capacity);
      if (bag) {
        bag.items.push(n);
        bag.used += item.weight;
      } else carried.push(n);
    });
    const carriedWeight = carried.reduce((s, n) => s + findItem(n)!.weight, 0);
    return { bags, carried, carriedWeight };
  };
  let packed = pack(list);
  while (packed.carriedWeight > CARRYING_CAPACITY && list.length > 0) {
    dropped.push(list.pop()!);
    packed = pack(list);
  }
  // 予算の残りでジャーキー
  const spent = list.reduce((s, n) => s + findItem(n)!.j, 0);
  let budget = ITEM_BUDGET_J - spent;
  while (budget > 0) {
    const trial = pack([...list, 'ジャーキー']);
    if (trial.carriedWeight > CARRYING_CAPACITY) break;
    list.push('ジャーキー');
    packed = trial;
    budget -= 1;
  }
  return {
    carried: packed.carried,
    bags: packed.bags.map(({ name, capacity, items }) => ({ name, capacity, items })),
    totalJ: list.reduce((s, n) => s + findItem(n)!.j, 0),
    carriedWeight: packed.carriedWeight,
    dropped,
  };
};

/** 同じ名前をまとめて、キャラクターシートのアイテム欄の形にする */
const toItems = (names: string[], prefix: string): CharacterItem[] => {
  const counts = new Map<string, number>();
  names.forEach((n) => counts.set(n, (counts.get(n) ?? 0) + 1));
  return [...counts].map(([name, number], i) => ({
    id: `${prefix}-${i + 1}`,
    number,
    ...findItem(name)!,
  }));
};

export interface LifepathResult {
  character: Omit<CreateCharacterRequest, 'password'>;
  classes: string[];
  specialties: string[];
  abilities: string[];
  belongings: Belongings;
  experiences: ExperienceEntry[];
  woundPart: string | null;
  collapseAge: number;
  summary: string;
}

export const buildCharacter = (
  state: LifepathState,
  data: LifepathData = lifepathData,
): LifepathResult => {
  if (state.pending) throw new Error('まだ人生の途中です');
  const rng = createRng(hashSeed(`build:${state.seed}#${state.age}:${state.rng}`));
  const classes = decideClasses(state, rng);
  const specialties = decideSpecialties(state, rng);
  const abilities = decideAbilities(state, classes, specialties, rng);
  const belongings = packBelongings(state.items);
  const woundPart = classes.includes('wounded') ? state.woundPart : null;
  const experiences = state.experiences
    .map((d) => data.experiences.find((e) => e.d66 === d))
    .filter((e): e is ExperienceEntry => !!e);
  const collapseAge = state.age - YEARS_SINCE_COLLAPSE;
  const {origin} = state;
  const summary = isBornAfterCollapse(state.age)
    ? `崩壊のあと、${origin.birthplace ?? ''}で生まれる。${origin.guardian ?? ''}に育てられた${state.age}歳。`
    : `${origin.region ?? ''}の${origin.family ?? ''}に生まれる。素質は「${origin.talent ?? ''}」。崩壊のとき${collapseAge}歳、5年を生き延びてキャンプに辿り着いた${state.age}歳。`;
  const freeWriting = [
    `【ライフパス】シード: ${state.seed} / ${state.age}歳`,
    ...state.log.map((l) => {
      const text = l.text ? ` ― ${l.text}` : '';
      const notes = l.notes.length ? `（${l.notes.join(' ')}）` : '';
      return `${l.title}：${l.choice}${text}${notes}`;
    }),
    '',
    ...experiences.map((e) => `【経験：${e.name}】${e.text}`),
  ].join('\n');
  const abilityRows: Ability[] = abilities.map((a, i) => ({ id: `lp-ability-${i + 1}`, ...a }));
  const bags: Bag[] = belongings.bags.map((b, i) => ({
    id: `lp-bag-${i + 1}`,
    name: b.name,
    capacity: b.capacity,
    items: toItems(b.items, `lp-bag-${i + 1}-item`),
  }));
  const character: LifepathResult['character'] = {
    name: '',
    playerName: '',
    classes: classes.map((id) => ({ id, name: findClass(id)!.name })),
    specialties,
    abilities: abilityRows,
    gaps: [],
    bags,
    items: toItems(belongings.carried, 'lp-item'),
    equipments: [],
    staminaBase: 5,
    stamina: 10,
    willPowerBase: 10,
    willPower: 10,
    statusAilments: [],
    carryingCapacity: CARRYING_CAPACITY,
    damagedSpecialties: woundPart ? [woundPart] : [],
    summary,
    freeWriting,
    quote: '',
    appearance: '',
    unusedExperience: 0,
    totalExperience: 0,
    backbones: [],
    trophies: [],
    supplements: { useStrangeField: false, useDragonPlain: false },
    hideFromList: false,
  };
  return {
    character,
    classes,
    specialties,
    abilities: abilities.map((a) => a.name),
    belongings,
    experiences,
    woundPart,
    collapseAge,
    summary,
  };
};
