import type { LifepathState, LogEntry } from '@lostrpg/core/lifepath/index';

const LastResult = ({ entry }: { entry: LogEntry }) => (
  <div className="rounded-xl bg-black/30 border border-white/10 p-3 text-sm space-y-1">
    <p className="text-gray-400 text-xs">
      {entry.title}
      {entry.auto && '（このころの続き）'}
    </p>
    {entry.choice !== '次へ' && <p className="font-bold">▶ {entry.choice}</p>}
    {entry.roll && (
      <p className={entry.roll.success ? 'text-emerald-300' : 'text-rose-300'}>
        🎲 {entry.roll.dice[0]}+{entry.roll.dice[1]}
        {entry.roll.bonus > 0 && `+${entry.roll.bonus}`} = {entry.roll.dice[0] + entry.roll.dice[1] + entry.roll.bonus}
        （目標{entry.roll.target}）{entry.roll.success ? '成功' : '失敗'}
      </p>
    )}
    {entry.text && entry.choice !== '次へ' && <p className="text-gray-200">{entry.text}</p>}
    {entry.notes.map((n) => (
      <p key={n} className="text-amber-200">・{n}</p>
    ))}
  </div>
);

export const PlayScreen = ({
  state,
  onChoose,
}: {
  state: LifepathState;
  onChoose: (index: number) => void;
}) => {
  const prompt = state.pending;
  if (!prompt) return null;
  // 直前の1手で増えた来歴（時期の残りの年を自動で進めた分も含む）
  const lastStep = state.log.slice(state.stepLogFrom);
  const progress = (state.sceneIndex / state.scenes.length) * 100;
  return (
    <div className="space-y-4">
      <div className="h-1 rounded bg-white/10 overflow-hidden">
        <div className="h-full bg-emerald-400 transition-all" style={{ width: `${progress}%` }} />
      </div>

      {lastStep.length > 0 && (
        <div className="space-y-2">
          {lastStep.map((entry, i) => (
            <LastResult key={state.stepLogFrom + i} entry={entry} />
          ))}
        </div>
      )}

      <section className="space-y-3">
        <h2 className="text-xl font-bold font-serif">{prompt.title}</h2>
        <p className="text-gray-200 leading-relaxed">{prompt.text}</p>
        {prompt.draws.map((d) => (
          <div key={d.table} className="rounded-xl bg-white/5 border border-white/10 p-3">
            <span className="text-xs text-gray-400">{d.table}</span>
            <p className="text-lg font-bold">{d.label}</p>
            <p className="text-sm text-gray-300">{d.text}</p>
          </div>
        ))}
      </section>

      <div className="space-y-2">
        {prompt.options.map((o, i) => (
          <button
            key={o.label}
            type="button"
            onClick={() => onChoose(i)}
            className="w-full text-left rounded-xl bg-emerald-900/40 border border-emerald-400/30 px-4 py-3 active:scale-[0.98] transition hover:bg-emerald-800/50"
          >
            <span className="font-bold">{o.label}</span>
            {o.check && (
              <span className="block text-xs text-gray-400 mt-1">
                判定：{o.check.specialties.map((s) => `《${s}》`).join('')} 目標{o.check.target}
              </span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
};
