import { MAX_AGE, MIN_AGE, YEARS_SINCE_COLLAPSE, ageBand } from '@lostrpg/core/lifepath/index';
import { useState } from 'react';
import { randomSeed } from '../lib/share';

const bandText: Record<ReturnType<typeof ageBand>, string> = {
  newborn: '崩壊のあとに生まれた。昔の暮らしは、話でしか知らない。',
  fragment: '崩壊のとき0〜4歳。覚えているのは、誰かのぬくもりと匂いだけ。',
  child: '崩壊のとき5〜9歳。呼べば振り向いてくれた顔を、まだ覚えている。',
  youth: '崩壊のとき10〜14歳。教室のざわめきも、駅の改札も、ちゃんと覚えている。',
  elder: '崩壊のとき15歳以上。あと少しだけ、子どもでいられるはずだった。',
};

const collapseText = (age: number) => {
  const collapseAge = age - YEARS_SINCE_COLLAPSE;
  return collapseAge >= 0 ? `崩壊のとき ${collapseAge}歳` : `崩壊の${-collapseAge}年後に生まれた`;
};

const bandOrder = ['newborn', 'fragment', 'child', 'youth', 'elder'] as const;
const bandLabel: Record<(typeof bandOrder)[number], string> = {
  newborn: '崩壊のあとに生まれた',
  fragment: '崩壊のとき0〜4歳',
  child: '崩壊のとき5〜9歳',
  youth: '崩壊のとき10〜14歳',
  elder: '崩壊のとき15歳以上',
};
const allAges = Array.from({ length: MAX_AGE - MIN_AGE + 1 }, (_, i) => MIN_AGE + i);

const AgePicker = ({
  current,
  onSelect,
  onClose,
}: {
  current: number;
  onSelect: (age: number) => void;
  onClose: () => void;
}) => (
  <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
    <button type="button" aria-label="閉じる" onClick={onClose} className="absolute inset-0 bg-black/70" />
    <div
      role="dialog"
      aria-modal="true"
      aria-label="年齢を選ぶ"
      className="relative w-full max-w-md max-h-[85vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-gray-900 border border-white/10 p-4 space-y-4"
    >
      <div className="flex items-center">
        <h2 className="text-lg font-bold">いまの年齢を選ぶ</h2>
        <button type="button" onClick={onClose} className="ml-auto rounded-lg border border-white/20 px-3 py-1 text-sm">
          閉じる
        </button>
      </div>
      {bandOrder.map((band) => (
        <section key={band} className="space-y-2">
          <h3 className="text-sm text-gray-300">{bandLabel[band]}</h3>
          <div className="grid grid-cols-5 gap-2">
            {allAges
              .filter((a) => ageBand(a) === band)
              .map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => onSelect(a)}
                  className={`rounded-xl border py-2 tabular-nums ${
                    a === current ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200' : 'border-white/20 bg-white/5'
                  }`}
                >
                  <span className="block text-xl font-bold">{a}</span>
                  <span className="block text-[10px] text-gray-400">
                    {a - YEARS_SINCE_COLLAPSE >= 0 ? `崩壊時${a - YEARS_SINCE_COLLAPSE}` : '崩壊後'}
                  </span>
                </button>
              ))}
          </div>
        </section>
      ))}
    </div>
  </div>
);

export const StartScreen = ({
  onStart,
  supplement: initialSupplement = false,
  debug = false,
}: {
  onStart: (age: number, seed: string, supplement: boolean) => void;
  supplement?: boolean;
  debug?: boolean;
}) => {
  const [age, setAge] = useState(12);
  const [seed, setSeed] = useState(randomSeed);
  const [supplement, setSupplement] = useState(initialSupplement);
  const [pickerOpen, setPickerOpen] = useState(false);
  return (
    <div className="space-y-6">
      <header className="space-y-2 text-center">
        <p className="text-sm tracking-widest text-emerald-300">LOST RPG ライフパス</p>
        {debug && (
          <p className="inline-block rounded bg-amber-500/20 px-2 text-xs text-amber-200">
            デバッグモード：特技と判定を途中でも表示します
          </p>
        )}
        <h1 className="text-3xl font-bold font-mincho">文明崩壊から5年</h1>
        <p className="text-sm text-gray-300 leading-relaxed">
          5年前、未知の病で大人はみんな死んだ。
          <br />
          あなたはどう生まれ、どう生き延びたのか。
        </p>
      </header>

      <section className="rounded-2xl bg-white/5 border border-white/10 p-4 space-y-4">
        <div>
          <span className="text-sm text-gray-300">いまの年齢</span>
          <div className="flex items-baseline gap-2 mt-1">
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              aria-label={`いまの年齢 ${age}歳。タップで選ぶ`}
              className="flex items-baseline gap-2 rounded-xl border border-white/20 bg-black/30 px-3 py-1 active:scale-95 transition"
            >
              <span className="text-5xl font-bold tabular-nums">{age}</span>
              <span>歳</span>
              <span className="text-xs text-emerald-300">▼ 選ぶ</span>
            </button>
            <span className="ml-auto text-sm text-gray-400">{collapseText(age)}</span>
          </div>
          <input
            type="range"
            min={MIN_AGE}
            max={MAX_AGE}
            value={age}
            aria-label="いまの年齢"
            onChange={(e) => setAge(Number(e.target.value))}
            className="w-full mt-3 accent-emerald-400"
          />
        </div>
        <p className="text-sm text-gray-300 min-h-10">{bandText[ageBand(age)]}</p>
        {debug && (
          <p className="text-xs text-gray-400">
            年齢だけは選べる。生まれ・個性・崩壊のあとの出来事は選べない。
          </p>
        )}
      </section>

      <label className="flex items-start gap-3 rounded-2xl bg-white/5 border border-white/10 p-4 cursor-pointer">
        <input
          type="checkbox"
          checked={supplement}
          onChange={(e) => setSupplement(e.target.checked)}
          className="mt-1 h-5 w-5 accent-emerald-400"
        />
        <span className="text-sm">
          <span className="font-bold">サプリを利用</span>
          <span className="block text-xs text-gray-400 mt-1">追加クラスが選ばれるかも</span>
        </span>
      </label>

      {/* 生まれは遊ぶ画面で引き直せるので、シードはデバッグのときだけ見せる */}
      {debug && (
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
      )}

      <button
        type="button"
        disabled={!seed}
        onClick={() => onStart(age, seed, supplement)}
        className="w-full rounded-2xl bg-emerald-500 py-4 text-lg font-bold text-black active:scale-95 transition disabled:opacity-50"
      >
        背景を作成する
      </button>

      {pickerOpen && (
        <AgePicker
          current={age}
          onSelect={(a) => {
            setAge(a);
            setPickerOpen(false);
          }}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </div>
  );
};
