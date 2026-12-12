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
