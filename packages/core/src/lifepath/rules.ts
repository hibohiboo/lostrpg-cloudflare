/** ライフパスの数値のきまり。ルールブックと作者の指定による */

/** 崩壊は何年前か */
export const YEARS_SINCE_COLLAPSE = 5;
/** 選べる年齢（作者指定：最大24。ルールブックの上限は25） */
export const MIN_AGE = 0;
export const MAX_AGE = 24;
/** 持ち物の予算（作者指定：15J以内。ルールブックFAQの「リュックを売って15J」に相当） */
export const ITEM_BUDGET_J = 15;
/** 特技の数（ルールブック 2.特技の決定） */
export const SPECIALTY_COUNT = 6;
/** アビリティの数（クラス1なら4、クラス2なら3。ルールブック 1.クラスの決定） */
export const abilityCountFor = (classCount: number) => (classCount === 1 ? 4 : 3);
/** アビリティの指定特技は、悪くてもこの目標値で判定できるものにする（作者指定） */
export const ABILITY_MAX_TARGET = 7;
/** 指定特技が「自由」でも、装備中の武器の指定特技で判定するアビリティ（作者指定） */
export const WEAPON_ABILITIES = ['武器攻撃'];
/** 装備している武器が前提のアビリティ。武器を持っていなければ取らない（作者指定） */
export const WEAPON_REQUIRED_ABILITIES = [
  '武器攻撃',
  '渾身撃',
  'なぎ払い',
  '一刀流',
  '愛刀',
  '限界突破',
  '改造',
  '修理',
  '乱舞',
];
/** もっと攻撃力の高い武器を持っていたら、見つけても拾わない武器（作者指定：棍棒は手に入りやすいが、最後はバールやナタを使う） */
export const REPLACEABLE_WEAPONS = ['棍棒'];
/** 所持限界（ルールブック 8.所持限界の決定） */
export const CARRYING_CAPACITY = 5;
/** 2つめのクラスを取る条件（仮）：1つめの適性の半分以上、かつこの点数以上 */
export const SECOND_CLASS_MIN_POINTS = 2;

/** クラスの年齢制限（ルールブック 1.クラスの決定） */
export const classAgeAllowed = (classId: string, age: number) => {
  if (classId === 'adult') return age >= 20;
  if (classId === 'newage') return age <= 10;
  return true;
};

/** 同時に選べないクラス（ルールブック：ビッグとチビ） */
export const classesCompatible = (a: string, b: string) =>
  !((a === 'big' && b === 'little') || (a === 'little' && b === 'big'));

/** 崩壊の前に生まれた子（5〜10歳）がニューエイジになるのに要る適性（仮）。崩壊の病で変わった子だけ */
export const NEWAGE_MIN_POINTS = 3;
/** サプリの追加クラス（ストレンジフィールド・ドラゴンプレイン）。サプリを利用するときだけ候補になる */
export const SUPPLEMENT_CLASS_IDS = ['merchant', 'tamer', 'sherman', 'idol', 'wild', 'gale'];
/** 動物生まれ（獣に育てられ、ヤセイジになる）が起きうる年齢の上限（作者指定：10歳以下） */
export const ANIMAL_BIRTH_MAX_AGE = 10;
/** 動物生まれの確率（%）（作者指定：低確率。値は仮） */
export const ANIMAL_BIRTH_PERCENT = 8;

/** 崩壊後に生まれた子（作者指定：5歳未満はニューエイジ固定） */
export const isBornAfterCollapse = (age: number) => age < YEARS_SINCE_COLLAPSE;

/** 年齢帯 */
export const ageBand = (age: number) => {
  if (age < 5) return 'newborn' as const;
  if (age < 10) return 'fragment' as const;
  if (age < 15) return 'child' as const;
  if (age < 20) return 'youth' as const;
  return 'elder' as const;
};

/** 消えない傷を負ったときのキズモノの適性（仮） */
export const WOUND_CLASS_POINTS = 2;

/** 武器を手に入れたとき、その武器の指定特技に入る経験点（仮） */
export const WEAPON_SPECIALTY_POINTS = 1;

/** 時期の残りの年を自動で進めるとき、ランダムに引く目標の数。その中から選んだ目標にいちばん近いものを選ぶ（作者指定） */
export const SIMILAR_GOAL_DRAWS = 3;
