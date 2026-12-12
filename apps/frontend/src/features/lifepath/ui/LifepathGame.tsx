import { useEffect } from 'react';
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

  // 終わったら URL に人生を書き込む（そのまま共有・再現できる）
  useEffect(() => {
    if (state && finished) {
      const next = toSearch({ age: state.age, seed: state.seed, choices: state.choices }, debug);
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
        {!state && <StartScreen onStart={start} debug={debug} />}
        {state && !finished && (
          <PlayScreen
            state={state}
            onChoose={choose}
            onReroll={() => start(state.age, randomSeed())}
            debug={debug}
          />
        )}
        {state && result && <ResultScreen state={state} result={result} onRestart={restart} />}
      </div>
    </div>
  );
};
