import {
  advance,
  buildCharacter,
  isFinished,
  replayLifepath,
  startLifepath,
  type LifepathState,
} from '@lostrpg/core/lifepath/index';
import { useCallback, useMemo, useState } from 'react';
import type { LifepathParams } from '../lib/share';

export const useLifepath = (initial: LifepathParams | null) => {
  const [state, setState] = useState<LifepathState | null>(() => {
    if (!initial) return null;
    try {
      return replayLifepath(initial.age, initial.seed, initial.choices, undefined, initial.supplement);
    } catch {
      return null;
    }
  });

  const start = useCallback((age: number, seed: string, supplement = false) => {
    setState(startLifepath({ age, seed, supplement }));
  }, []);
  const choose = useCallback((index: number) => {
    setState((s) => (s ? advance(s, index) : s));
  }, []);
  const reset = useCallback(() => setState(null), []);

  const finished = state ? isFinished(state) : false;
  const result = useMemo(
    () => (state && finished ? buildCharacter(state) : null),
    [state, finished],
  );

  return { state, finished, result, start, choose, reset };
};
