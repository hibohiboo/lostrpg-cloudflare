import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { debugSearch, fromSearch, isDebug, randomSeed, toSearch } from '../lib/share';
import { useLifepath } from '../model/useLifepath';
import { PlayScreen } from './PlayScreen';
import { ResultScreen } from './ResultScreen';
import { StartScreen } from './StartScreen';

export const LifepathGame = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const debug = isDebug(searchParams);
  const { state, finished, result, start, choose, reset } = useLifepath(fromSearch(searchParams));
  // 「もう一度」のあとも、サプリを利用するかどうかは覚えておく
  const [supplement, setSupplement] = useState(state?.supplement ?? false);

  // 終わったら URL に人生を書き込む（そのまま共有・再現できる）
  useEffect(() => {
    if (state && finished) {
      const next = toSearch(
        { age: state.age, seed: state.seed, choices: state.choices, supplement: state.supplement },
        debug,
      );
      if (`?${searchParams.toString()}` !== next) setSearchParams(next, { replace: true });
    }
  }, [state, finished, searchParams, setSearchParams, debug]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [state?.sceneIndex, finished]);

  const restart = () => {
    reset();
    setSearchParams(debugSearch(debug), { replace: true });
  };

  return (
    <div className="flex-grow min-h-screen bg-slate-950 text-white">
      <div className="mx-auto max-w-md px-4 py-6">
        {!state && (
          <StartScreen
            onStart={(age, seed, sup) => {
              setSupplement(sup);
              start(age, seed, sup);
            }}
            supplement={supplement}
            debug={debug}
          />
        )}
        {state && !finished && (
          <PlayScreen
            state={state}
            onChoose={choose}
            onReroll={() => start(state.age, randomSeed(), state.supplement)}
            debug={debug}
          />
        )}
        {state && result && <ResultScreen state={state} result={result} onRestart={restart} />}
      </div>
    </div>
  );
};
