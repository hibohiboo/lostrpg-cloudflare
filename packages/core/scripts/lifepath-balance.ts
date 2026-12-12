/**
 * ライフパスのバランス検査。シードを変えて N 周自動で回し、分布を集計する。
 *   bun scripts/lifepath-balance.ts            # 1000周、年齢は0〜24を均等に
 *   bun scripts/lifepath-balance.ts 1000 15    # 1000周、15歳だけ
 *   SUPPLEMENT=1 bun scripts/lifepath-balance.ts  # サプリを利用（追加クラス・動物生まれ）
 */
import {
  classList,
  dragonPlainClassList,
  strangeFieldsClassList,
} from '../src/game-data/character';
import {
  abilitySpecialtyName,
  allBelongings,
  autoPlay,
  buildCharacter,
  MAX_AGE,
  specialtyTarget,
} from '../src/lifepath';
import { findItem, isSpecialty } from '../src/lifepath/catalog';

const runs = Number(process.argv[2] ?? 1000);
const fixedAge = process.argv[3] !== undefined ? Number(process.argv[3]) : null;
const supplement = process.env.SUPPLEMENT === '1';

const count = new Map<string, Map<string, number>>();
const inc = (table: string, key: string, n = 1) => {
  if (!count.has(table)) count.set(table, new Map());
  const t = count.get(table)!;
  t.set(key, (t.get(key) ?? 0) + n);
};
const nums: Record<string, number[]> = { totalJ: [], scenes: [] };
const className = (id: string) =>
  [...classList, ...strangeFieldsClassList, ...dragonPlainClassList].find((c) => c.id === id)?.name ?? id;

for (let i = 0; i < runs; i += 1) {
  const age = fixedAge ?? i % (MAX_AGE + 1);
  const state = autoPlay(age, `balance-${i}`, undefined, supplement);
  const r = buildCharacter(state);
  inc('クラス', [...r.classes].sort().map(className).join('+'));
  inc('クラスの数', String(r.classes.length));
  r.classes.forEach((c) => inc('クラス（出現）', className(c)));
  r.specialties.forEach((s) => inc('特技', s));
  r.abilities.forEach((a) => inc('アビリティ', a));
  r.character.abilities.forEach((a) => {
    const spec = abilitySpecialtyName(a.specialty);
    // 指定特技のあるアビリティだけを数える（「-」「なし」「自由」は除く）
    if (spec && isSpecialty(spec)) inc('アビリティの指定特技の目標値', `目標値${specialtyTarget(spec, r.specialties)}`);
    // 武器攻撃は装備中の武器の指定特技で数える
    if (a.name === '武器攻撃' && r.attackWeapon)
      inc('アビリティの指定特技の目標値', `目標値${r.attackWeapon.target}`);
  });
  inc('経歴', r.experience?.name ?? 'なし');
  const allItems = allBelongings(r.belongings);
  new Set(allItems).forEach((n) => inc('持ち物（持っている人）', n));
  // 一度でも手に入れた武器（持ち替えで手放したものも含む）
  const gotten = new Set(
    state.log.flatMap((l) => l.notes).flatMap((n) => n.match(/^(.+)を手に入れた。$/)?.[1] ?? []),
  );
  gotten.forEach((n) => {
    if (findItem(n)?.trait.includes('武器')) inc('武器（一度でも手に入れた）', n);
  });
  new Set(allItems).forEach((n) => {
    if (findItem(n)?.trait.includes('武器')) inc('武器（最後に持っている）', n);
  });
  inc('リュック', r.belongings.bags.some((b) => b.name === 'リュックサック') ? 'あり' : 'なし');
  inc('キズモノ', r.classes.includes('wounded') ? 'あり' : 'なし');
  inc('傷を負った', state.woundPart ? 'あり' : 'なし');
  nums.totalJ.push(r.belongings.totalJ);
  nums.scenes.push(state.scenes.length);
}

const pct = (n: number) => `${((n / runs) * 100).toFixed(1)}%`;
const stat = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  return `平均 ${mean.toFixed(1)} / 最小 ${s[0]} / 中央 ${s[Math.floor(s.length / 2)]} / 最大 ${s[s.length - 1]}`;
};

const ageLabel = fixedAge !== null ? `・${fixedAge}歳` : '・0〜24歳均等';
console.log(`# ライフパス バランス検査（${runs}周${ageLabel}）\n`);
// 割合は周回数に対して。ただし「目標値」の表は、その表の合計に対して
const perTable = new Set(['アビリティの指定特技の目標値']);
count.forEach((m, table) => {
  const total = [...m.values()].reduce((a, b) => a + b, 0);
  const share = (v: number) => (perTable.has(table) ? `${((v / total) * 100).toFixed(1)}%` : pct(v));
  console.log(`## ${table}\n`);
  console.log('| 項目 | 回数 | 割合 |\n|---|---:|---:|');
  [...m].sort((a, b) => b[1] - a[1]).forEach(([k, v]) => console.log(`| ${k} | ${v} | ${share(v)} |`));
  console.log();
});
console.log('## 数値\n');
console.log(`- 持ち物の合計J: ${stat(nums.totalJ)}`);
console.log(`- 場面の数: ${stat(nums.scenes)}`);
