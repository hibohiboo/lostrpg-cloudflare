import animalJson from './data/animal.json';
import animalArrivalJson from './data/animalArrival.json';
import animalYearsJson from './data/animalYears.json';
import arrivalJson from './data/arrival.json';
import birthJson from './data/birth.json';
import crashJson from './data/crash.json';
import experienceJson from './data/experience.json';
import fragmentJson from './data/fragment.json';
import goalsJson from './data/goals.json';
import newbornJson from './data/newborn.json';
import newbornWorldJson from './data/newbornWorld.json';
import newbornYearsJson from './data/newbornYears.json';
import stagesJson from './data/stages.json';
import survivalJson from './data/survival.json';
import worldJson from './data/world.json';
import type {
  ChildhoodStage,
  DrawTable,
  ExperienceEntry,
  Goal,
  LifeEvent,
  SurvivalEvent,
  WorldEvent,
} from './types';

/**
 * イベントと文章のデータ。中身は data/*.json を直す。
 * JSON は型が合っているか TypeScript で確かめられないので、参照の正しさは lifepath.test.ts で検査する。
 */
export const lifepathData = {
  birth: birthJson as unknown as DrawTable[],
  newborn: newbornJson as unknown as DrawTable[],
  stages: stagesJson as ChildhoodStage[],
  goals: goalsJson as unknown as Goal[],
  fragments: fragmentJson as unknown as LifeEvent[],
  crash: crashJson as unknown as LifeEvent[],
  world: worldJson as unknown as WorldEvent[],
  survival: survivalJson as unknown as SurvivalEvent[],
  arrival: arrivalJson as unknown as LifeEvent[],
  newbornYears: newbornYearsJson as unknown as LifeEvent[],
  /** 崩壊のあとに生まれた子の、キャンプと世界の出来事（自動） */
  newbornWorld: newbornWorldJson as unknown as LifeEvent[],
  experiences: experienceJson as unknown as ExperienceEntry[],
  /** 動物生まれ（サプリ利用時）：育てた獣・獣と暮らした年・人間のキャンプへ */
  animal: animalJson as unknown as DrawTable[],
  animalYears: animalYearsJson as unknown as LifeEvent[],
  animalArrival: animalArrivalJson as unknown as LifeEvent[],
};

export type LifepathData = typeof lifepathData;
