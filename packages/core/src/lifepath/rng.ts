/* eslint-disable no-bitwise -- ハッシュと乱数のアルゴリズムはビット演算でできている */
/**
 * シード固定の乱数。状態は1つの uint32 なので、ライフパスの状態にそのまま保存できる。
 * mulberry32 を使う。
 */
export const hashSeed = (seed: string): number =>
  seed
    .split('')
    .reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619), 2166136261) >>>
  0;

export interface Rng {
  /** 0以上1未満 */
  next: () => number;
  /** min以上max以下の整数 */
  int: (min: number, max: number) => number;
  /** 現在の状態（保存用） */
  state: () => number;
}

export const createRng = (initial: number): Rng => {
  let s = initial >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    state: () => s,
  };
};

/** 重み付き抽選。選ばれた要素と、その確率を返す */
export const weightedPick = <T>(
  rng: Rng,
  list: readonly T[],
  weightOf: (x: T) => number,
): { item: T; probability: number } => {
  const total = list.reduce((sum, x) => sum + weightOf(x), 0);
  if (list.length === 0 || total <= 0) throw new Error('抽選対象がありません');
  const r = rng.next() * total;
  let acc = 0;
  const index = list.findIndex((x) => {
    acc += weightOf(x);
    return r < acc;
  });
  const item = list[index === -1 ? list.length - 1 : index];
  return { item, probability: weightOf(item) / total };
};

/** シャッフル（Fisher–Yates）。元の配列は変えない */
export const shuffle = <T>(rng: Rng, list: readonly T[]): T[] => {
  const a = [...list];
  a.forEach((_, k) => {
    const i = a.length - 1 - k;
    if (i === 0) return;
    const j = rng.int(0, i);
    [a[i], a[j]] = [a[j], a[i]];
  });
  return a;
};
