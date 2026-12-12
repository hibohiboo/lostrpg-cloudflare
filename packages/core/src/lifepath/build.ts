import { specialties as allSpecialties } from '../game-data/speciality';
import {
  abilityGroupOf,
  abilitySpecialtyName,
  specialtyTarget,
  baseClassIds,
  findClass,
  findItem,
  weaponSpecialties,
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
  WEAPON_ABILITIES,
  WEAPON_REQUIRED_ABILITIES,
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

export interface WeaponChoice {
  name: string;
  /** 判定に使う武器の指定特技 */
  specialty: string;
  target: number;
}


/** 持っている武器のうち、指定特技の目標値がいちばん低いもの。武器がなければ null */
export const bestWeapon = (
  itemNames: readonly string[],
  specialties: readonly string[],
): WeaponChoice | null =>
  [...new Set(itemNames)]
    .map((n) => findItem(n)!)
    .filter((i) => i.trait.includes('武器'))
    .flatMap((i) =>
      weaponSpecialties(i.specialty).map((spec) => ({
        name: i.name,
        specialty: spec,
        target: specialtyTarget(spec, specialties),
      })),
    )
    .reduce<WeaponChoice | null>((best, w) => (!best || w.target < best.target ? w : best), null);

/**
 * アビリティの判定の目標値。指定特技がない（「-」「なし」「自由」）なら null。
 * 武器が前提のアビリティは、武器がなければ取れない（Infinity）。
 * 武器攻撃は「装備中の武器の指定特技」で判定するので、持っている武器で数える。
 */
export const abilityTarget = (
  a: { name: string; specialty: string },
  specialties: readonly string[],
  weapon: WeaponChoice | null,
) => {
  if (WEAPON_REQUIRED_ABILITIES.includes(a.name) && !weapon) return Infinity;
  if (WEAPON_ABILITIES.includes(a.name)) return weapon ? weapon.target : Infinity;
  const spec = abilitySpecialtyName(a.specialty);
  return spec ? specialtyTarget(spec, specialties) : null;
};

/** 取れるアビリティか：悪くても目標値7で判定できる（武器が前提なら武器を持っている） */
export const abilityReachable = (
  a: { name: string; specialty: string },
  specialties: readonly string[],
  weapon: WeaponChoice | null,
) => (abilityTarget(a, specialties, weapon) ?? 0) <= ABILITY_MAX_TARGET;

export const decideAbilities = (
  state: LifepathState,
  classes: string[],
  specialties: string[],
  weapon: WeaponChoice | null,
  rng: Rng,
) => {
  const count = abilityCountFor(classes.length);
  // 指定特技はなるべく習得しているものを。悪くても目標値7（2マス以内）で判定できるものを選ぶ
  const fit = (a: { name: string; specialty: string }) => {
    const t = abilityTarget(a, specialties, weapon);
    if (t === null) return 2;
    if (t === 5) return 4;
    if (t === 6) return 1;
    return 0.5;
  };
  const weight = (a: { name: string; specialty: string }) =>
    fit(a) * (1 + (state.abilityPoints[a.name] ?? 0) * 2);
  type AbilityData = NonNullable<ReturnType<typeof abilityGroupOf>>['list'][number];
  const chosen: AbilityData[] = [];
  const take = (groupIds: string[]) => {
    const ok = groupIds
      .flatMap((id) => abilityGroupOf(id)?.list ?? [])
      .filter((a) => !chosen.some((c) => c.name === a.name))
      .filter((a) => abilityReachable(a, specialties, weapon));
    if (ok.length > 0) chosen.push(weightedPick(rng, ok, weight));
  };
  // 取れるものがあれば、クラスごとに1つはそのクラスのアビリティを取る
  classes.forEach((id) => take([id]));
  // 残りは汎用と取得クラスから（汎用には指定特技のないアビリティが多いので尽きない）
  while (chosen.length < count) take(['general', ...classes]);
  return chosen;
};

const bagCapacity = (effect: string) => Number(effect.match(/総重量(\d+)/)?.[1] ?? 0);

export interface Belongings {
  /** 袋に入れずに持つもの（袋そのものも含む） */
  carried: string[];
  /** 装備しているもの（所持限界に数えない） */
  equipped: string[];
  bags: { name: string; capacity: number; items: string[] }[];
  totalJ: number;
  carriedWeight: number;
  dropped: string[];
  /** 15Jを超えた分：キャンプの生活で使いきったり壊れたりした物 */
  consumed: string[];
  /** 15Jに足りない分を埋めた食料（ジャーキーの数） */
  food: number;
}

/**
 * 持ち物を15J以内に収める（作者指定：超えた分はキャンプの生活で使いきったり壊れたりした）。
 * ふつうはプレイヤーが最後に選ぶ（engine の settle）。「おまかせ」のときと、念のための後始末にここを使う。
 * 袋と残す武器は残し、ほかの物から（シードで決まる順に）なくす
 */
export const settleBudget = (names: readonly string[], keepWeapon: string | null, rng: Rng) => {
  const spent = (list: readonly string[]) => list.reduce((acc, n) => acc + findItem(n)!.j, 0);
  const isKept = (n: string) => n === keepWeapon || findItem(n)!.trait.includes('袋');
  // なくす順：ほかの物（ばらばら）→ 袋 → 武器
  const order = [
    ...shuffle(rng, names.filter((n) => !isKept(n))),
    ...names.filter((n) => isKept(n) && n !== keepWeapon),
    ...names.filter((n) => n === keepWeapon),
  ];
  const consumed: string[] = [];
  let kept = [...names];
  order.forEach((n) => {
    if (spent(kept) <= ITEM_BUDGET_J) return;
    const i = kept.indexOf(n);
    kept = [...kept.slice(0, i), ...kept.slice(i + 1)];
    consumed.push(n);
  });
  return { kept, consumed };
};

/**
 * 持ち物をまとめる。15Jに足りない分はジャーキーにする（ルールブック：使いきらなかった分はジャーキー。作者指定：食料も集まった）。
 * 入りきらない物は後に手に入れた物から外す（ライフパスでは手に入れるときに選ばせるので、ここでは起きない）。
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
  let food = 0;
  while (budget > 0) {
    const trial = pack([...list, 'ジャーキー']);
    if (trial.carriedWeight > CARRYING_CAPACITY) break;
    list.push('ジャーキー');
    packed = trial;
    budget -= 1;
    food += 1;
  }
  return {
    carried: packed.carried,
    equipped: [],
    bags: packed.bags.map(({ name, capacity, items }) => ({ name, capacity, items })),
    totalJ: list.reduce((s, n) => s + findItem(n)!.j, 0),
    carriedWeight: packed.carriedWeight,
    dropped,
    consumed: [],
    food,
  };
};

/** 持ち物から1つ取り出して装備する。袋の中より手に持っているほうから先に取る */
export const equipItem = (b: Belongings, name: string): Belongings => {
  const fromCarried = b.carried.indexOf(name);
  if (fromCarried !== -1) {
    const carried = b.carried.filter((_, i) => i !== fromCarried);
    return {
      ...b,
      carried,
      equipped: [...b.equipped, name],
      carriedWeight: carried.reduce((s, n) => s + findItem(n)!.weight, 0),
    };
  }
  const bagIndex = b.bags.findIndex((bag) => bag.items.includes(name));
  if (bagIndex === -1) throw new Error(`${name}を持っていません`);
  const bags = b.bags.map((bag, i) => {
    if (i !== bagIndex) return bag;
    const at = bag.items.indexOf(name);
    return { ...bag, items: bag.items.filter((_, j) => j !== at) };
  });
  return { ...b, bags, equipped: [...b.equipped, name] };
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

/** 15Jに合わせてから、袋に詰める */
const settleAndPack = (state: LifepathState, specialties: readonly string[]): Belongings => {
  const weapon = bestWeapon(state.items, specialties);
  const settled = settleBudget(
    state.items,
    weapon ? weapon.name : null,
    createRng(hashSeed(`budget:${state.seed}#${state.age}`)),
  );
  return { ...packBelongings(settled.kept), consumed: [...state.consumed, ...settled.consumed] };
};

/** 最後に15Jに足りない分を食料で埋めたことを来歴に書く（なくなった物は来歴の「キャンプの生活」にある） */
const campLines = (b: Belongings) =>
  b.food > 0 ? [`キャンプの生活：食料も集まった（ジャーキー×${b.food}）。`] : [];

export interface LifepathResult {
  character: Omit<CreateCharacterRequest, 'password'>;
  /** 武器攻撃に使う装備中の武器（武器攻撃を取っていなければ null） */
  attackWeapon: WeaponChoice | null;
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
  const packed = settleAndPack(state, specialties);
  const weapon = bestWeapon(
    [...packed.carried, ...packed.bags.flatMap((b) => b.items)],
    specialties,
  );
  const abilities = decideAbilities(state, classes, specialties, weapon, rng);
  // 武器が前提のアビリティを取ったら、その武器を装備する
  const needsWeapon = abilities.some((a) => WEAPON_REQUIRED_ABILITIES.includes(a.name));
  const attackWeapon = abilities.some((a) => WEAPON_ABILITIES.includes(a.name)) ? weapon : null;
  const belongings = needsWeapon && weapon ? equipItem(packed, weapon.name) : packed;
  const woundPart = classes.includes('wounded') ? state.woundPart : null;
  const experiences = state.experiences
    .map((d) => data.experiences.find((e) => e.d66 === d))
    .filter((e): e is ExperienceEntry => !!e);
  const collapseAge = state.age - YEARS_SINCE_COLLAPSE;
  const {origin} = state;
  const summary = isBornAfterCollapse(state.age)
    ? `崩壊のあと、${origin.birthplace ?? ''}で生まれる。${origin.guardian ?? ''}に育てられた${state.age}歳。`
    : `${origin.region ?? ''}の${origin.family ?? ''}に生まれる。個性は「${origin.talent ?? ''}」。崩壊のとき${collapseAge}歳、5年を生き延びてキャンプに辿り着いた${state.age}歳。`;
  const freeWriting = [
    `【ライフパス】シード: ${state.seed} / ${state.age}歳`,
    ...state.log.map((l) => {
      const text = l.text ? ` ― ${l.text}` : '';
      const notes = l.notes.length ? `（${l.notes.join(' ')}）` : '';
      return `${l.title}：${l.choice}${text}${notes}`;
    }),
    ...campLines(packed),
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
    equipments: belongings.equipped.map((n, i) => ({
      id: `lp-equipment-${i + 1}`,
      ...findItem(n)!,
      equipedArea: findItem(n)!.area,
    })),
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
    attackWeapon,
    belongings,
    experiences,
    woundPart,
    collapseAge,
    summary,
  };
};
