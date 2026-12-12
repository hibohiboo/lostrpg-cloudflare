import { abilityList, classList } from '../game-data/character';
import { items } from '../game-data/item';
import { specialties } from '../game-data/speciality';

/** 基本ルールのデータだけを使う（サプリは使わない） */
export const findItem = (name: string) => items.find((x) => x.name === name);
export const findClass = (id: string) => classList.find((x) => x.id === id);
export const abilityGroupOf = (id: string) => abilityList.find((g) => g.id === id);
export const findAbility = (name: string) =>
  abilityList.flatMap((g) => g.list).find((a) => a.name === name);
export const isSpecialty = (name: string) => specialties.includes(name);
export const baseClassIds = classList.map((c) => c.id);

/** アビリティの指定特技「《かわす/胴部9》」から特技名を取り出す */
export const abilitySpecialtyName = (specialty: string) => {
  const m = specialty.match(/《([^/》]+)/);
  return m ? m[1] : null;
};

/** 特技表の分野の数と、1分野の特技の数 */
const ROWS_PER_FIELD = 11;
const GAP_NAMES = ['A', 'B', 'C', 'D', 'E'];

/** 特技表の上の位置。x は分野とギャップを並べた列（分野 c は 2c、ギャップは奇数）、y は行 */
const specialtyPosition = (name: string) => {
  const index = specialties.indexOf(name);
  if (index === -1) return null;
  return {
    field: Math.floor(index / ROWS_PER_FIELD),
    row: index % ROWS_PER_FIELD,
  };
};

/**
 * 行為判定の目標値（ルールブック「行為判定 B・C」）。
 * 5 + 習得している特技から《指定特技》までの上下左右のマス数。分野の間のギャップも1マス、塗りつぶしたギャップは数えない。
 * 習得している特技がない場合は Infinity。
 */
export const specialtyTarget = (
  target: string,
  owned: readonly string[],
  filledGaps: readonly string[] = [],
) => {
  const to = specialtyPosition(target);
  if (!to) throw new Error(`特技「${target}」がありません`);
  const distances = owned.map((name) => {
    const from = specialtyPosition(name);
    if (!from) throw new Error(`特技「${name}」がありません`);
    const [lo, hi] = [Math.min(from.field, to.field), Math.max(from.field, to.field)];
    const gapsBetween = GAP_NAMES.slice(lo, hi).filter((g) => !filledGaps.includes(g)).length;
    return Math.abs(from.row - to.row) + (hi - lo) + gapsBetween;
  });
  return 5 + Math.min(Infinity, ...distances);
};

/** 武器の指定特技（「《斬る》《刺す》」→ ['斬る', '刺す']） */
export const weaponSpecialties = (specialty: string) =>
  specialty.split(/[《》]/).filter((x) => isSpecialty(x));

/** 武器の攻撃力（効果の「攻撃力N」）。武器でなければ null */
export const weaponAttack = (name: string) => {
  const item = findItem(name);
  if (!item || !item.trait.includes('武器')) return null;
  return Number(item.effect.match(/攻撃力(\d+)/)?.[1] ?? 0);
};
