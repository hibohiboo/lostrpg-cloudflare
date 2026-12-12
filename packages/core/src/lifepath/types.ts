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
}

export interface LifeEvent extends AgeRange {
  id: string;
  title: string;
  text: string;
  weight?: number;
  options: LifeOption[];
}

/** 今年の目標（子ども時代） */
export interface Goal extends AgeRange, LifeOption {
  id: string;
  weight?: number;
}

export interface SurvivalEvent extends LifeEvent {
  category: SurvivalCategory;
}

export type SurvivalCategory = 'food' | 'shelter' | 'companion' | 'danger';

/** 抽選表の1行。p は重み（確率 = p / 合計） */
export interface DrawEntry {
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
  d66: string;
  name: string;
  text: string;
}

/** 進行の単位。開始時にすべて並べておく */
export type Scene =
  | { kind: 'birth' }
  | { kind: 'newbornBirth' }
  | { kind: 'goal'; age: number }
  | { kind: 'fragment' }
  | { kind: 'crash' }
  | { kind: 'survival'; age: number; year: number; category: SurvivalCategory }
  | { kind: 'arrival'; age: number }
  | { kind: 'newbornYear'; age: number };

export interface DrawResult {
  table: string;
  label: string;
  text: string;
  /** 何人に1人か */
  oneIn: number;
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
}

export interface LifepathState {
  seed: string;
  age: number;
  rng: number;
  scenes: Scene[];
  sceneIndex: number;
  pending: Prompt | null;
  choices: number[];
  log: LogEntry[];
  specialtyPoints: Record<string, number>;
  classPoints: Record<string, number>;
  abilityPoints: Record<string, number>;
  /** 手に入れたアイテム名（順番どおり） */
  items: string[];
  experiences: string[];
  woundPart: string | null;
  /** 生まれの抽選の確率の log10 の和（負の数） */
  birthLog10: number;
  /** 人生全体の抽選の確率の log10 の和（負の数） */
  lifeLog10: number;
  /** もう出たイベントのID（同じ人生で繰り返さない） */
  usedEvents: string[];
  /** 生まれの抽選で決まったラベル（要約用） */
  origin: Record<string, string>;
}
