import {
  specialties as allSpecialties,
  damagedWithSurroundings,
  surroundingSpecialties,
} from '../game-data/speciality';
import {
  abilityGroupOf,
  abilitySpecialtyName,
  specialtyTarget,
  baseClassIds,
  findClass,
  findItem,
  isSpecialty,
  weaponSpecialties,
  weaponAttack,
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
  SUPPLEMENT_CLASS_IDS,
  NEWAGE_MIN_POINTS,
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

/** 2つめのクラス：1つめと同時に取れて、適性が足りるもの（1つめの半分以上は、強制のクラスには求めない） */
const secondClass = (ranked: string[], first: string, points: Record<string, number>, forced: boolean) => {
  const second = ranked.find((id) => id !== first && classesCompatible(first, id));
  const p1 = points[first] ?? 0;
  const p2 = second ? (points[second] ?? 0) : 0;
  return second && p2 >= SECOND_CLASS_MIN_POINTS && (forced || p2 * 2 >= p1) ? second : null;
};

export const decideClasses = (state: LifepathState, rng: Rng): string[] => {
  // 動物生まれはヤセイジ。崩壊後の生まれはニューエイジでもある（作者指定：5歳未満はニューエイジ固定）
  if (state.animal && isBornAfterCollapse(state.age)) return ['newage', 'wild'];
  if (isBornAfterCollapse(state.age)) return ['newage'];
  // キズモノは、実際に消えない傷を負ったときだけ候補になる。追加クラスはサプリを利用するときだけ
  const eligible = [...baseClassIds, ...(state.supplement ? SUPPLEMENT_CLASS_IDS : [])].filter(
    (id) =>
      classAgeAllowed(id, state.age) &&
      (id !== 'wounded' || state.woundPart) &&
      (id !== 'newage' || (state.classPoints.newage ?? 0) >= NEWAGE_MIN_POINTS) &&
      (id !== 'wild' || state.animal),
  );
  const ranked = rank(rng, eligible, state.classPoints);
  const first = state.animal ? 'wild' : ranked[0];
  const second = secondClass(ranked, first, state.classPoints, state.animal);
  return second ? [first, second] : [first];
};

/** 点数の高い6つ。使用不能の特技（＜キズ＞とその周囲）は取らない */
export const decideSpecialties = (state: LifepathState, rng: Rng, damaged: readonly string[] = []) =>
  rank(
    rng,
    allSpecialties.filter((x) => !damaged.includes(x)),
    state.specialtyPoints,
  ).slice(0, SPECIALTY_COUNT);

/**
 * リハビリ（キズモノ）で追加で習得する特技：＜キズ＞の周囲8マスのうち、経験の点数がいちばん高いもの。
 * 点数のある特技がなければ null（リハビリは取らない）
 */
export const rehabSpecialty = (state: LifepathState, woundPart: string, rng: Rng) =>
  rank(rng, surroundingSpecialties(woundPart), state.specialtyPoints).find(
    (x) => (state.specialtyPoints[x] ?? 0) > 0,
  ) ?? null;

/** ＜キズ＞の周囲の特技を1つ追加で習得するキズモノのアビリティ */
export const REHAB_ABILITY = 'リハビリ';

/**
 * ＜キズ＞の身体部位と、その周囲8マスの特技は使用不能（ルールブック：部位ダメージ）。6つの特技には取らない。
 * リハビリ（キズモノ）：周囲の特技を1つ追加で習得し、使用可能にする。周囲に経験があれば取る
 */
const decideSpecialtiesWithWound = (state: LifepathState, woundPart: string | null, rng: Rng) => {
  if (!woundPart) return { specialties: decideSpecialties(state, rng), damaged: [], rehab: null };
  const allDamaged = damagedWithSurroundings(woundPart);
  const base = decideSpecialties(state, rng, allDamaged);
  const rehab = rehabSpecialty(state, woundPart, rng);
  return {
    specialties: rehab ? [...base, rehab] : base,
    damaged: allDamaged.filter((x) => x !== rehab),
    rehab,
  };
};

/** 判定に使える特技（使用不能の特技は、代用判定のもとにもできない） */
export const usableSpecialties = (specialties: readonly string[], damaged: readonly string[]) =>
  specialties.filter((x) => !damaged.includes(x));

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
  // 《相棒》など特技でない指定は、自分では判定しない
  return spec && isSpecialty(spec) ? specialtyTarget(spec, specialties) : null;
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
  { forced = [], excluded = [] }: { forced?: string[]; excluded?: string[] } = {},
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
  const chosen: AbilityData[] = classes
    .flatMap((id) => abilityGroupOf(id, state.supplement)?.list ?? [])
    .filter((a) => forced.includes(a.name));
  const take = (groupIds: string[]) => {
    const ok = groupIds
      .flatMap((id) => abilityGroupOf(id, state.supplement)?.list ?? [])
      .filter((a) => !chosen.some((c) => c.name === a.name) && !excluded.includes(a.name))
      .filter((a) => abilityReachable(a, specialties, weapon));
    if (ok.length > 0) chosen.push(weightedPick(rng, ok, weight));
  };
  // 取れるものがあれば、クラスごとに1つはそのクラスのアビリティを取る
  classes
    .filter((id) => !chosen.some((c) => abilityGroupOf(id, state.supplement)?.list.some((a) => a.name === c.name)))
    .forEach((id) => take([id]));
  // 残りは汎用と取得クラスから（汎用には指定特技のないアビリティが多いので尽きない）
  while (chosen.length < count) take(['general', ...classes]);
  return chosen;
};

const bagCapacity = (effect: string) => Number(effect.match(/総重量(\d+)/)?.[1] ?? 0);

export interface Belongings {
  /** 所持品：袋に入れずに持つもの（袋そのものも含む）。所持限界まで */
  carried: string[];
  /** 装備しているもの（所持限界に数えない） */
  equipped: string[];
  /** 片手に持っているもの（装備の代わりに1つずつ。所持限界に数えない） */
  held: string[];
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

const HAND_AREAS = ['片手', '両手'];
const BODY_AREAS = ['頭部', '胴部', '腕部', '脚部'];

/**
 * 装備するものを決める（ルールブック：装備の重量は所持限界から無視。同じ部位に1つ）。
 * 武器は1つ（preferredWeapon か、いちばん攻撃力の高いもの）。防具などは頭部・胴部・腕部・脚部に1つずつ。
 * 残った手の数も返す（片手には装備の代わりに、任意のアイテムを1つ持てる）
 */
const chooseEquipment = (names: readonly string[], preferredWeapon?: string | null) => {
  const weapons = names.filter((n) => findItem(n)!.trait.includes('武器') && HAND_AREAS.includes(findItem(n)!.area));
  const strongest = [...weapons].sort((x, y) => (weaponAttack(y) ?? 0) - (weaponAttack(x) ?? 0))[0];
  const weapon = preferredWeapon && weapons.includes(preferredWeapon) ? preferredWeapon : strongest;
  const equipped: string[] = weapon ? [weapon] : [];
  const usedAreas = new Set<string>();
  names.forEach((n) => {
    const item = findItem(n)!;
    if (n === weapon || item.type !== '装備' || !BODY_AREAS.includes(item.area) || usedAreas.has(item.area)) return;
    usedAreas.add(item.area);
    equipped.push(n);
  });
  const handsUsed = { 両手: 2, 片手: 1 }[weapon ? findItem(weapon)!.area : ''] ?? 0;
  const hands = 2 - handsUsed;
  return { equipped, hands };
};

const weightOf = (names: readonly string[]) => names.reduce((acc, n) => acc + findItem(n)!.weight, 0);
const heaviestNonBag = (names: readonly string[], bagNames: readonly string[]) =>
  names
    .filter((n) => !bagNames.includes(n))
    .sort((x, y) => findItem(y)!.weight - findItem(x)!.weight)[0];

/** 1つずつ外す（同じ物を2つ持っていたら1つだけ） */
const without = (items: readonly string[], names: readonly string[]) =>
  names.reduce<string[]>((acc, name) => {
    const i = acc.indexOf(name);
    return i < 0 ? acc : [...acc.slice(0, i), ...acc.slice(i + 1)];
  }, [...items]);

/**
 * 持ち物をルールブックどおりに持つ。
 * 装備と片手に持った物、袋の中身（袋の容量まで）は所持限界に数えない。残り（袋そのものを含む）が所持品で、所持限界（5）まで。
 * 15Jに足りない分はジャーキーにする（ルールブック：使いきらなかった分はジャーキー。作者指定：食料も集まった）。重さの許すかぎり。
 * 入りきらない物は後に手に入れた物から外す（ライフパスでは手に入れるときに選ばせるので、ここでは起きない）。
 */
const packWith = (names: readonly string[], preferredWeapon?: string | null): Belongings => {
  const list = [...names];
  const dropped: string[] = [];
  const pack = (items: string[]) => {
    const { equipped, hands } = chooseEquipment(items, preferredWeapon);
    const rest = without(items, equipped);
    const bags = rest
      .map((n) => findItem(n)!)
      .filter((i) => i.trait.includes('袋') && bagCapacity(i.effect) > 0)
      .map((i) => ({ name: i.name, capacity: bagCapacity(i.effect), items: [] as string[], used: 0 }));
    let carried: string[] = [];
    rest.forEach((n) => {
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
    // 所持限界を超えるときだけ、空いている手に重い物から持つ（袋は手に持たない）
    const bagNames = bags.map((b) => b.name);
    const held: string[] = [];
    Array.from({ length: hands }).forEach(() => {
      if (weightOf(carried) <= CARRYING_CAPACITY) return;
      const heaviest = heaviestNonBag(carried, bagNames);
      if (!heaviest) return;
      held.push(heaviest);
      carried = without(carried, [heaviest]);
    });
    return { bags, carried, equipped, held, carriedWeight: weightOf(carried) };
  };
  let packed = pack(list);
  while (packed.carriedWeight > CARRYING_CAPACITY && list.length > 0) {
    dropped.push(list.pop()!);
    packed = pack(list);
  }
  // 価値が15Jに足りない分をジャーキーで埋める（重さの許すかぎり）
  const spent = list.reduce((acc, n) => acc + findItem(n)!.j, 0);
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
    equipped: packed.equipped,
    held: packed.held,
    bags: packed.bags.map(({ name, capacity, items }) => ({ name, capacity, items })),
    totalJ: list.reduce((acc, n) => acc + findItem(n)!.j, 0),
    carriedWeight: packed.carriedWeight,
    dropped,
    consumed: [],
    food,
  };
};

/**
 * 装備する武器を指定して持つ。その武器では重さが収まらないときは、いちばん強い武器を装備して持つ
 * （人生の途中は、いちばん強い武器を装備して持てるかを決めているため）
 */
export const packBelongings = (names: readonly string[], preferredWeapon?: string | null): Belongings => {
  const preferred = packWith(names, preferredWeapon);
  if (!preferredWeapon || preferred.dropped.length === 0) return preferred;
  const fallback = packWith(names);
  return fallback.dropped.length < preferred.dropped.length ? fallback : preferred;
};

/** 持っている物すべての名前 */
export const allBelongings = (b: Belongings) => [
  ...b.equipped,
  ...b.held,
  ...b.carried,
  ...b.bags.flatMap((x) => x.items),
];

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
  // 残した武器を装備する
  return {
    ...packBelongings(settled.kept, weapon ? weapon.name : null),
    consumed: [...state.consumed, ...settled.consumed],
  };
};

/** 最後に15Jに足りない分を食料で埋めたことを来歴に書く（なくなった物は来歴の「キャンプの生活」にある） */
const campLines = (b: Belongings) =>
  b.food > 0 ? [`キャンプの生活：食料も集まった（ジャーキー×${b.food}）。`] : [];

/** 崩壊のときこの年齢以上なら、崩壊前の暮らしをはっきり覚えている（経歴「古い世界」の候補） */
const OLD_WORLD_AGE = 15;

/**
 * その人生にいちばん合う経歴を1つ選ぶ（作者指定：経歴は1つ）。
 * 来歴で起きた回数 × 印象の強さ（weight）がいちばん大きいもの。同点なら後で起きたもの。
 * 崩壊後の生まれ・崩壊のときの年齢からも候補を足す（同点なら出来事を優先）。消えない傷は負ったときに候補になる
 */
export const chooseExperience = (
  state: LifepathState,
  data: LifepathData = lifepathData,
): ExperienceEntry | null => {
  const collapseAge = state.age - YEARS_SINCE_COLLAPSE;
  const background = [
    ...(isBornAfterCollapse(state.age) ? ['L2'] : []),
    ...(collapseAge >= OLD_WORLD_AGE ? ['L6'] : []),
  ];
  const votes = [...background, ...state.experiences];
  const scored = data.experiences
    .map((e) => ({
      e,
      score: votes.filter((d) => d === e.d66).length * (e.weight ?? 1),
      last: votes.lastIndexOf(e.d66),
    }))
    .filter(({ score }) => score > 0);
  if (scored.length === 0) return null;
  return scored.reduce((best, x) =>
    x.score > best.score || (x.score === best.score && x.last > best.last) ? x : best,
  ).e;
};

export interface LifepathResult {
  character: Omit<CreateCharacterRequest, 'password'>;
  /** 武器攻撃に使う装備中の武器（武器攻撃を取っていなければ null） */
  attackWeapon: WeaponChoice | null;
  classes: string[];
  specialties: string[];
  abilities: string[];
  belongings: Belongings;
  /** その人生にいちばん合う経歴 */
  experience: ExperienceEntry | null;
  woundPart: string | null;
  collapseAge: number;
  summary: string;
}

const summaryOf = (state: LifepathState, collapseAge: number) => {
  const { origin } = state;
  if (state.animal) {
    const lost = isBornAfterCollapse(state.age)
      ? '崩壊のあとに生まれ'
      : `崩壊のとき${collapseAge}歳で家族とはぐれ`;
    return `${lost}、${origin.beast ?? '獣'}に育てられた${state.age}歳。人の言葉は、キャンプで覚えた。`;
  }
  if (isBornAfterCollapse(state.age))
    return `崩壊のあと、${origin.birthplace ?? ''}で生まれる。個性は「${origin.talent ?? ''}」。${origin.guardian ?? ''}に育てられた${state.age}歳。`;
  return `${origin.region ?? ''}の${origin.family ?? ''}に生まれる。個性は「${origin.talent ?? ''}」。崩壊のとき${collapseAge}歳、5年を生き延びてキャンプに辿り着いた${state.age}歳。`;
};

export const buildCharacter = (
  state: LifepathState,
  data: LifepathData = lifepathData,
): LifepathResult => {
  if (state.pending) throw new Error('まだ人生の途中です');
  const rng = createRng(hashSeed(`build:${state.seed}#${state.age}:${state.rng}`));
  const classes = decideClasses(state, rng);
  const woundPart = classes.includes('wounded') ? state.woundPart : null;
  const { specialties, damaged, rehab } = decideSpecialtiesWithWound(state, woundPart, rng);
  const usable = usableSpecialties(specialties, damaged);
  const packed = settleAndPack(state, usable);
  // 武器は装備している（いちばん使える）もの
  const weapon = bestWeapon(packed.equipped, usable);
  const abilities = decideAbilities(state, classes, usable, weapon, rng, {
    forced: rehab ? [REHAB_ABILITY] : [],
    excluded: rehab ? [] : [REHAB_ABILITY],
  });
  const attackWeapon = abilities.some((a) => WEAPON_ABILITIES.includes(a.name)) ? weapon : null;
  const belongings = packed;
  const collapseAge = state.age - YEARS_SINCE_COLLAPSE;
  const experience = chooseExperience(state, data);
  const summary = summaryOf(state, collapseAge);
  const freeWriting = [
    `【ライフパス】シード: ${state.seed} / ${state.age}歳`,
    ...state.log.map((l) => {
      const text = l.text ? ` ― ${l.text}` : '';
      const notes = l.notes.length ? `（${l.notes.join(' ')}）` : '';
      return `${l.title}：${l.choice}${text}${notes}`;
    }),
    ...campLines(packed),
    '',
    ...(experience ? [`【経歴：${experience.name}】${experience.text}`] : []),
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
    // 片手に持った物は、キャラシートでは部位「片手」の装備として書く（所持限界に数えないため）
    equipments: [
      ...belongings.equipped.map((n) => ({ name: n, area: findItem(n)!.area })),
      ...belongings.held.map((n) => ({ name: n, area: '片手' })),
    ].map(({ name: n, area }, i) => ({
      id: `lp-equipment-${i + 1}`,
      ...findItem(n)!,
      equipedArea: area,
    })),
    staminaBase: 5,
    stamina: 10,
    willPowerBase: 10,
    willPower: 10,
    statusAilments: [],
    carryingCapacity: CARRYING_CAPACITY,
    damagedSpecialties: damaged,
    summary,
    freeWriting,
    quote: '',
    appearance: '',
    unusedExperience: 0,
    totalExperience: 0,
    backbones: [],
    trophies: [],
    supplements: { useStrangeField: state.supplement, useDragonPlain: state.supplement },
    hideFromList: false,
  };
  return {
    character,
    classes,
    specialties,
    abilities: abilities.map((a) => a.name),
    attackWeapon,
    belongings,
    experience,
    woundPart,
    collapseAge,
    summary,
  };
};
