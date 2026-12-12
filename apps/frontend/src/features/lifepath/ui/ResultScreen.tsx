import {
  abilitySpecialtyName,
  specialtyTarget,
  usableSpecialties,
  type LifepathResult,
  type LifepathState,
} from '@lostrpg/core/lifepath/index';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { SpecialtiesTable } from '@lostrpg/frontend/shared/ui';
import { trackRegister, trackShare } from '../lib/analytics';
import { LIFEPATH_CHARACTER_KEY, toSearch } from '../lib/share';

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="rounded-2xl bg-white/5 border border-white/10 p-4 space-y-2">
    <h3 className="font-bold text-emerald-300">{title}</h3>
    {children}
  </section>
);

const HASHTAG = 'LOSTRPG';
const TWEET_SUMMARY_MAX = 70;
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

const itemLine = (i: { name: string; number: number; j: number; weight: number }) => {
  const count = i.number > 1 ? ` ×${i.number}` : '';
  return `${i.name}${count}（${i.j}J・重量${i.weight}）`;
};

export const ResultScreen = ({
  state,
  result,
  onRestart,
  debug = false,
}: {
  state: LifepathState;
  result: LifepathResult;
  onRestart: () => void;
  debug?: boolean;
}) => {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [copied, setCopied] = useState(false);
  const { character } = result;
  // 使用不能の特技（＜キズ＞とその周囲）は、代用判定のもとにできない
  const usable = usableSpecialties(character.specialties, character.damagedSpecialties);
  const classNames = character.classes.map((c) => c.name).join('／');
  const url = `${window.location.origin}/lifepath${toSearch({ age: state.age, seed: state.seed, choices: state.choices, supplement: state.supplement })}`;

  const headline = `${name || '名もなき子'}（${state.age}歳）${classNames}`;
  const shareText = ['LOST RPG ライフパス', headline, result.summary, url, `#${HASHTAG}`].join('\n');
  // X は全角を2文字と数えて280字まで。URL はリンクとして別に渡す
  const tweetText = ['LOST RPG ライフパス', headline, clip(result.summary, TWEET_SUMMARY_MAX), `#${HASHTAG}`].join('\n');
  const tweetUrl = `https://twitter.com/intent/tweet?${new URLSearchParams({ text: tweetText, url }).toString()}`;

  const share = async () => {
    trackShare(state.age);
    if (navigator.share) {
      try {
        await navigator.share({ text: shareText });
        return;
      } catch {
        // キャンセルされたらコピーにする
      }
    }
    await navigator.clipboard.writeText(shareText);
    setCopied(true);
  };

  const register = () => {
    trackRegister(state.age);
    sessionStorage.setItem(LIFEPATH_CHARACTER_KEY, JSON.stringify({ ...character, name }));
    navigate('/character/create?from=lifepath');
  };

  return (
    <div className="space-y-4">
      {/* シェア用の結果カード */}
      <div className="rounded-2xl p-5 bg-gradient-to-br from-emerald-900 via-slate-900 to-black border border-emerald-400/40 shadow-xl space-y-3">
        <p className="text-xs tracking-widest text-emerald-300">LOST RPG ライフパス</p>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="名前を入力"
          className="w-full bg-transparent border-b border-white/30 text-2xl font-bold font-mincho focus:outline-none"
        />
        <p className="text-sm text-gray-300">
          {state.age}歳{result.collapseAge >= 0 ? `（崩壊のとき${result.collapseAge}歳）` : '（崩壊のあとに生まれた）'}
        </p>
        <div className="flex flex-wrap gap-2">
          {character.classes.map((c) => (
            <span key={c.id} className="rounded-full bg-emerald-400 text-black px-3 py-1 text-sm font-bold">
              {c.name}
            </span>
          ))}
        </div>
        <p className="text-sm leading-relaxed">{result.summary}</p>
      </div>

      <a
        href={tweetUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="block w-full rounded-xl bg-black border border-white/30 py-3 text-center font-bold"
      >
        𝕏 #{HASHTAG} でポスト
      </a>

      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={share} className="rounded-xl bg-amber-400 text-black font-bold py-3">
          {copied ? 'コピーしました' : 'シェア'}
        </button>
        <button type="button" onClick={register} className="rounded-xl bg-emerald-500 text-black font-bold py-3">
          キャラシートにする
        </button>
      </div>

      <Section title="特技">
        <p className="text-sm">{result.specialties.map((s) => `《${s}》`).join('')}</p>
        <div className="overflow-x-auto bg-white rounded">
          <SpecialtiesTable
            gaps={[]}
            specialties={character.specialties}
            damagedSpecialties={character.damagedSpecialties}
            readOnly
          />
        </div>
        {result.woundPart && (
          <p className="text-sm text-rose-300">キズモノ：《{result.woundPart}》に部位ダメージ（＜キズ＞）</p>
        )}
      </Section>

      <Section title="アビリティ">
        <ul className="space-y-2">
          {character.abilities.map((a) => (
            <li key={a.id} className="text-sm">
              <p className="font-bold">
                【{a.name}】<span className="text-xs text-gray-400 font-normal">{a.group}／{a.type}／反動{a.recoil}／{a.specialty}</span>
              </p>
              {a.name === '武器攻撃' && result.attackWeapon && (
                <p className="text-xs text-amber-200">
                  装備：{result.attackWeapon.name}《{result.attackWeapon.specialty}》 判定の目標値 {result.attackWeapon.target}
                </p>
              )}
              {abilitySpecialtyName(a.specialty) && (
                <p className="text-xs text-amber-200">
                  判定の目標値 {specialtyTarget(abilitySpecialtyName(a.specialty)!, usable)}
                </p>
              )}
              <p className="text-gray-300">{a.effect}</p>
            </li>
          ))}
        </ul>
      </Section>

      <Section title={`持ち物（${result.belongings.totalJ}J分）`}>
        {result.belongings.equipped.length > 0 && (
          <p className="text-sm">装備：{result.belongings.equipped.join('、')}</p>
        )}
        {result.belongings.held.length > 0 && (
          <p className="text-sm">片手に持つ：{result.belongings.held.join('、')}</p>
        )}
        <p className="text-sm text-gray-400">
          所持品（重さ{result.belongings.carriedWeight}／{character.carryingCapacity}）
        </p>
        <ul className="text-sm space-y-1 pl-4">
          {character.items.map((i) => (
            <li key={i.id}>{itemLine(i)}</li>
          ))}
        </ul>
        {character.bags.map((b) => (
          <div key={b.id} className="text-sm">
            <p className="text-gray-400">{b.name}の中（容量{b.capacity}）</p>
            <ul className="pl-4">
              {b.items.map((i) => (
                <li key={i.id}>{itemLine(i)}</li>
              ))}
            </ul>
          </div>
        ))}
        {result.belongings.consumed.length > 0 && (
          <p className="text-xs text-gray-400">
            キャンプの生活で、{result.belongings.consumed.join('、')}は使いきったり壊れたりした。
          </p>
        )}
        {result.belongings.food > 0 && (
          <p className="text-xs text-gray-400">食料も集まった（ジャーキー×{result.belongings.food}）。</p>
        )}
      </Section>

      {result.experience && (
        <Section title="経歴">
          <p className="text-sm">
            <span className="font-bold">{result.experience.name}</span>
            <span className="text-gray-300"> ― {result.experience.text}</span>
          </p>
        </Section>
      )}

      <Section title="来歴">
        <ol className="space-y-2 text-sm">
          {state.log.map((l, i) => (
            <li key={i}>
              <p className="text-gray-400 text-xs">{l.title}</p>
              <p>
                {l.choice !== '次へ' && <span className="font-bold">{l.choice}</span>}
                {l.text && <span className="text-gray-300"> {l.text}</span>}
              </p>
              {l.notes.length > 0 && <p className="text-amber-200 text-xs">{l.notes.join(' ')}</p>}
            </li>
          ))}
        </ol>
      </Section>

      <button type="button" onClick={onRestart} className="w-full rounded-xl border border-white/30 py-3">
        別の人生をはじめる
      </button>
      {debug && <p className="text-xs text-gray-500 text-center">シード：{state.seed}</p>}
    </div>
  );
};
