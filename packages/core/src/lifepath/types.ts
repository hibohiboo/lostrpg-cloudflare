/** イベントの結果として得るもの。データ（JSON）から参照する */
export interface Gain {
  /** 特技名 → 経験の点数。点数の高い6つが最終的な特技になる */
  specialties?: Record<string, number>;
  /** クラスID → 適性の点数 */
  classes?: Record<string, number>;
  /** アビリティ名 → 選ばれやすさ */
  abilities?: Record<string, number>;
  /** 手に入れるアイテム名（予算15J以内で受け取る） */
  items?: string[];
  /** 経験表のd66（例: "14" = 形見） */
  experiences?: string[];
  /** 消えない傷を負う（キズモノの適性） */
  wound?: boolean;
}

export interface Outcome {
  text?: string;
  gain?: Gain;
}

/** 行為判定：2D6 + 修正 >= 目標値 で成功 */
export interface Check {
  specialties: string[];
  target: number;
  success: Outcome;
  failure: Outcome;
}

export interface LifeOption {
  label: string;
  text?: string;
  gain?: Gain;
  check?: Check;
}

export interface AgeRange {
  minAge?: number;
  maxAge?: number;
  /** サプリを利用するときだけ起きる（追加クラスの適性がたまる出来事など） */
  supplement?: boolean;
  /** この個性（生まれの抽選の「個性」のID）の子にだけ起きる */
  talents?: string[];
}

export interface LifeEvent extends AgeRange {
  id: string;
  title: string;
  text: string;
  weight?: number;
  options: LifeOption[];
}

/** 崩壊前の時期の区切り。時期ごとに1回、目標を選ぶ */
export interface ChildhoodStage {
  id: string;
  label: string;
  minAge: number;
  maxAge: number;
}

/** その時期の目標（崩壊前の子ども時代） */
/** 目標の場面：同じ目標でも、年齢によって起きることが変わる（判定の結果の文だけを差し替える） */
export interface GoalScene extends AgeRange {
  success: string;
  failure: string;
}

export interface Goal extends AgeRange, LifeOption {
  id: string;
  weight?: number;
  /** 年齢ごとの場面。同じ人生では、まだ出ていない場面から選ぶ */
  scenes?: GoalScene[];
}

/** 崩壊のあと、世界が変わっていく出来事（年ごと：1年目は大人が倒れ草木が伸びはじめ、5年目にはキャンプへ） */
export interface WorldEvent extends LifeEvent {
  year: number;
}

export interface SurvivalEvent extends LifeEvent {
  category: SurvivalCategory;
  /** 起きてよい崩壊からの年（1〜5）。序盤だけ・後半からの出来事に付ける。なければいつでも */
  minYear?: number;
  maxYear?: number;
}

export type SurvivalCategory = 'food' | 'shelter' | 'companion' | 'danger';

/** 抽選表の1行。p は重み（確率 = p / 合計） */
export interface DrawEntry extends AgeRange {
  id: string;
  label: string;
  text: string;
  p: number;
  gain?: Gain;
}

export interface DrawTable {
  id: string;
  title: string;
  entries: DrawEntry[];
}

export interface ExperienceEntry {
  /** ルールブックの経験表の d66。L で始まるのはライフパス独自の経歴 */
  d66: string;
  name: string;
  text: string;
  /** 印象の強さ。来歴で起きた回数に掛けて、いちばんその人生に合う経歴を選ぶ */
  weight?: number;
}

/** 進行の単位。開始時にすべて並べておく */
export type Scene =
  | { kind: 'birth' }
  | { kind: 'newbornBirth' }
  | { kind: 'goal'; stage: ChildhoodStage; fromAge: number; toAge: number }
  | { kind: 'fragment' }
  | { kind: 'crash' }
  | { kind: 'world'; age: number; year: number; auto?: boolean }
  | { kind: 'survival'; age: number; year: number; category: SurvivalCategory; auto?: boolean }
  | { kind: 'arrival'; age: number }
  | { kind: 'newbornYear'; age: number; auto?: boolean }
  | { kind: 'newbornWorld'; age: number; auto?: boolean }
  | { kind: 'animalBirth' }
  | { kind: 'animalYear'; age: number }
  | { kind: 'animalArrival'; age: number };

export interface DrawResult {
  table: string;
  label: string;
  text: string;
}

/** 画面に出す問い */
export interface Prompt {
  title: string;
  text: string;
  /** その年の年齢（崩壊前・後の年齢）。抽選など年齢のない場面は null */
  age: number | null;
  draws: DrawResult[];
  options: LifeOption[];
}

export interface LogEntry {
  age: number | null;
  title: string;
  choice: string;
  text: string;
  roll?: { dice: [number, number]; bonus: number; target: number; success: boolean };
  notes: string[];
  /** 選ばずに自動で進んだ年・出来事 */
  auto?: boolean;
}

/**
 * 持ち物について、プレイヤーに選んでもらうこと（勝手に捨てない）。
 * overflow: 手に入れた物が重くて持ちきれない。
 * settle: 最後に15Jを超えていたら、キャンプの生活でなくなった物を選ぶ
 */
export type ItemDecision =
  | { kind: 'overflow'; item: string }
  | { kind: 'settle' };

export interface LifepathState {
  seed: string;
  age: number;
  rng: number;
  scenes: Scene[];
  sceneIndex: number;
  pending: Prompt | null;
  choices: number[];
  log: LogEntry[];
  /** 直前の1手で増えた来歴の先頭（画面で「前の結果」を出すため） */
  stepLogFrom: number;
  specialtyPoints: Record<string, number>;
  classPoints: Record<string, number>;
  abilityPoints: Record<string, number>;
  /** 手に入れたアイテム名（順番どおり） */
  items: string[];
  /** 持ち物について、これから選んでもらうこと（先頭がいまの問い） */
  itemDecisions: ItemDecision[];
  /** 最後に15Jに合わせるため、キャンプの生活でなくなった物 */
  consumed: string[];
  /** 経歴の候補。起きた回数だけ並ぶ（同じものが何度も入る） */
  experiences: string[];
  woundPart: string | null;
  /** もう出たイベントのID（同じ人生で繰り返さない） */
  usedEvents: string[];
  /** 生まれの抽選で決まったラベル（要約用） */
  origin: Record<string, string>;
  /** 生まれの抽選で決まった個性のID（個性に合わせた出来事のため）。崩壊のあとの生まれは null */
  talent?: string | null;
  /** サプリ（終末列島百景・関ヶ原暴竜平原）を利用する：追加クラスも選ばれる */
  supplement: boolean;
  /** 動物生まれ（獣に育てられた）：ヤセイジになる（サプリ利用時・10歳以下で低確率） */
  animal: boolean;
}
