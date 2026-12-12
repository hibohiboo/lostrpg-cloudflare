/** ライフパスの結果を URL で再現するための変換 */
export interface LifepathParams {
  age: number;
  seed: string;
  choices: number[];
  /** サプリ（終末列島百景・関ヶ原暴竜平原）を利用する */
  supplement?: boolean;
}

/** URL に debug=1 があると、特技・判定など結果までの伏せ札を途中でも見せる */
export const DEBUG_PARAM = 'debug';
export const isDebug = (search: URLSearchParams) => search.get(DEBUG_PARAM) === '1';
export const debugSearch = (debug: boolean) => (debug ? `?${DEBUG_PARAM}=1` : '');

/** 通常のプレイでは伏せる、来歴の注記の中の特技名（傷の部位など） */
export const maskSpecialties = (note: string): string => {
  const open = note.indexOf('《');
  const close = note.indexOf('》に', open);
  if (open < 0 || close < 0) return note;
  return maskSpecialties(note.slice(0, open) + note.slice(close + 2));
};

// シードは遊びの再現用で、秘密ではないので Math.random で足りる
// eslint-disable-next-line sonarjs/pseudo-random
export const randomSeed = () => Math.random().toString(36).slice(2, 8);

export const SUPPLEMENT_PARAM = 'sup';

export const toSearch = ({ age, seed, choices, supplement }: LifepathParams, debug = false) => {
  const p = new URLSearchParams({ age: String(age), seed });
  if (supplement) p.set(SUPPLEMENT_PARAM, '1');
  if (choices.length > 0) p.set('c', choices.join(''));
  if (debug) p.set(DEBUG_PARAM, '1');
  return `?${p.toString()}`;
};

export const fromSearch = (search: URLSearchParams): LifepathParams | null => {
  const age = Number(search.get('age'));
  const seed = search.get('seed');
  if (!seed || !Number.isInteger(age)) return null;
  // 選択肢は最大4つなので1桁ずつ並べる
  const choices = (search.get('c') ?? '').split('').map(Number).filter((n) => Number.isInteger(n));
  return { age, seed, choices, supplement: search.get(SUPPLEMENT_PARAM) === '1' };
};

/** キャラクター作成画面へ受け渡すときの sessionStorage のキー */
export const LIFEPATH_CHARACTER_KEY = 'lostrpg:lifepath:character';
