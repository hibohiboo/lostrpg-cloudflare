import type { LifepathResult, LifepathState } from '@lostrpg/core/lifepath/index';

/**
 * ライフパスの GA4 イベント送信。gtag は index.html で読み込む。
 * URL に debug があるとき、gtag がないとき（読み込み前・ブロック）は何もしない。
 * 個人を特定する情報（名前・シード・自由入力）は送らない。
 */
declare global {
  interface Window {
    gtag?: (command: 'event', name: string, params: Record<string, string | number>) => void;
  }
}

const isAnalyticsDisabled = () => new URLSearchParams(window.location.search).has('debug');

/** 空の値は送らない */
const compact = (params: Record<string, string | number | null | undefined>) =>
  Object.fromEntries(
    Object.entries(params).filter((e): e is [string, string | number] => e[1] !== null && e[1] !== undefined && e[1] !== ''),
  );

const send = (name: string, params: Record<string, string | number | null | undefined>) => {
  if (isAnalyticsDisabled() || !window.gtag) return;
  // シードの入った URL を送らないよう、ページの場所はパスだけにする
  window.gtag('event', name, {
    ...compact(params),
    page_location: `${window.location.origin}${window.location.pathname}`,
  });
};

export const ageBand = (age: number) => {
  if (age < 5) return '0-4';
  if (age < 10) return '5-9';
  if (age < 15) return '10-14';
  if (age < 20) return '15-19';
  return '20+';
};

/** ラベルが長いときは切る（GA4 のパラメータ値は100字まで） */
const PICK_MAX = 40;
const clip = (text: string) => (text.length > PICK_MAX ? text.slice(0, PICK_MAX) : text);

export const trackStart = (age: number) => send('lifepath_start', { age, age_band: ageBand(age) });

/**
 * プレイヤーが選択肢を選んだ（選ぶ前の状態を渡す）。
 * 自動で進んだ場面はもともと問いにならないので来ない。選択肢が1つだけ（次へ）の場面は選んでいないので送らない
 */
export const trackChoice = (state: LifepathState, index: number) => {
  const prompt = state.pending;
  const option = prompt?.options[index];
  if (!prompt || !option || prompt.options.length < 2) return;
  const scene = state.scenes[state.sceneIndex];
  const isItem = state.itemDecisions.length > 0;
  send('choice', {
    phase: isItem ? 'item' : scene?.kind,
    category: !isItem && scene?.kind === 'survival' ? scene.category : null,
    age: prompt.age,
    age_band: ageBand(state.age),
    pick: clip(option.label),
  });
};

export const trackComplete = (state: LifepathState, result: LifepathResult) => {
  const [class1, class2] = result.character.classes;
  send('lifepath_complete', {
    age: state.age,
    age_band: ageBand(state.age),
    class1: class1?.name,
    class2: class2?.name,
    experience: result.experience?.name,
  });
};

export const trackShare = (age: number) => send('share', { age_band: ageBand(age) });

export const trackRegister = (age: number) => send('register', { age_band: ageBand(age) });
