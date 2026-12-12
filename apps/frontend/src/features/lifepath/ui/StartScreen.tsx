import { MAX_AGE, MIN_AGE, ageBand } from '@lostrpg/core/lifepath/index';
import { useState } from 'react';
import { randomSeed } from '../lib/share';

const bandText: Record<ReturnType<typeof ageBand>, string> = {
  newborn: '崩壊のあとに生まれた。文明の記憶はない。クラスはニューエイジに決まる。',
  fragment: '崩壊のとき0〜4歳。断片的な記憶しかない。',
  child: '崩壊のとき5〜9歳。親や先生の顔は覚えている。',
  youth: '崩壊のとき10歳以上。読み書きや社会の仕組みを知っている。',
};

export const StartScreen = ({ onStart }: { onStart: (age: number, seed: string) => void }) => {
  const [age, setAge] = useState(12);
  const [seed, setSeed] = useState(randomSeed);
  const collapseAge = age - 5;
  return (
    <div className="space-y-6">
      <header className="space-y-2 text-center">
        <p className="text-sm tracking-widest text-emerald-300">LOST RPG ライフパス</p>
        <h1 className="text-3xl font-bold font-serif">崩壊から5年</h1>
        <p className="text-sm text-gray-300 leading-relaxed">
          5年前、隕石と未知の病で大人はみんな死んだ。
          <br />
          あなたはどう生まれ、どう生き延びたのか。
        </p>
      </header>

      <section className="rounded-2xl bg-white/5 border border-white/10 p-4 space-y-4">
        <label className="block">
          <span className="text-sm text-gray-300">いまの年齢</span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-5xl font-bold tabular-nums">{age}</span>
            <span>歳</span>
            <span className="ml-auto text-sm text-gray-400">
              {collapseAge >= 0 ? `崩壊のとき ${collapseAge}歳` : `崩壊の${-collapseAge}年後に生まれた`}
            </span>
          </div>
          <input
            type="range"
            min={MIN_AGE}
            max={MAX_AGE}
            value={age}
            onChange={(e) => setAge(Number(e.target.value))}
            className="w-full mt-3 accent-emerald-400"
          />
        </label>
        <p className="text-sm text-gray-300 min-h-10">{bandText[ageBand(age)]}</p>
        <p className="text-xs text-gray-400">
          年齢だけは選べる。生まれ・素質・崩壊のあとの出来事は選べない。
        </p>
      </section>

      <details className="text-sm text-gray-400">
        <summary className="cursor-pointer">シード（同じシードなら同じ人生）</summary>
        <div className="flex gap-2 mt-2">
          <input
            value={seed}
            onChange={(e) => setSeed(e.target.value)}
            className="flex-1 rounded-lg bg-black/40 border border-white/20 px-3 py-2 text-white"
          />
          <button type="button" onClick={() => setSeed(randomSeed())} className="rounded-lg border border-white/20 px-3">
            変える
          </button>
        </div>
      </details>

      <button
        type="button"
        disabled={!seed}
        onClick={() => onStart(age, seed)}
        className="w-full rounded-2xl bg-emerald-500 py-4 text-lg font-bold text-black active:scale-95 transition disabled:opacity-50"
      >
        人生をはじめる
      </button>
    </div>
  );
};
