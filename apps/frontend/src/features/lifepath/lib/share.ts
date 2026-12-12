/** ライフパスの結果を URL で再現するための変換 */
export interface LifepathParams {
  age: number;
  seed: string;
  choices: number[];
}

// シードは遊びの再現用で、秘密ではないので Math.random で足りる
// eslint-disable-next-line sonarjs/pseudo-random
export const randomSeed = () => Math.random().toString(36).slice(2, 8);

export const toSearch = ({ age, seed, choices }: LifepathParams) => {
  const p = new URLSearchParams({ age: String(age), seed });
  if (choices.length > 0) p.set('c', choices.join(''));
  return `?${p.toString()}`;
};

export const fromSearch = (search: URLSearchParams): LifepathParams | null => {
  const age = Number(search.get('age'));
  const seed = search.get('seed');
  if (!seed || !Number.isInteger(age)) return null;
  // 選択肢は最大4つなので1桁ずつ並べる
  const choices = (search.get('c') ?? '').split('').map(Number).filter((n) => Number.isInteger(n));
  return { age, seed, choices };
};

/** キャラクター作成画面へ受け渡すときの sessionStorage のキー */
export const LIFEPATH_CHARACTER_KEY = 'lostrpg:lifepath:character';
