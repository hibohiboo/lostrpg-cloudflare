/**
 * ライフパスのバランス検査。シードを変えて N 周自動で回し、分布を集計する。
 *   bun scripts/lifepath-balance.ts            # 1000周、年齢は0〜24を均等に
 *   bun scripts/lifepath-balance.ts 1000 15    # 1000周、15歳だけ
 */
import { classList } from '../src/game-data/character';
import { autoPlay, buildCharacter, MAX_AGE } from '../src/lifepath';

const runs = Number(process.argv[2] ?? 1000);
const fixedAge = process.argv[3] !== undefined ? Number(process.argv[3]) : null;

const count = new Map<string, Map<string, number>>();
const inc = (table: string, key: string, n = 1) => {
  if (!count.has(table)) count.set(table, new Map());
  const t = count.get(table)!;
  t.set(key, (t.get(key) ?? 0) + n);
};
const nums: Record<string, number[]> = { totalJ: [], scenes: [], lifeLog10: [], birthOneIn: [] };
const className = (id: string) => classList.find((c) => c.id === id)?.name ?? id;

for (let i = 0; i < runs; i += 1) {
  const age = fixedAge ?? i % (MAX_AGE + 1);
  const state = autoPlay(age, `balance-${i}`);
  const r = buildCharacter(state);
  inc('クラス', [...r.classes].sort().map(className).join('+'));
  inc('クラスの数', String(r.classes.length));
  r.classes.forEach((c) => inc('クラス（出現）', className(c)));
  r.specialties.forEach((s) => inc('特技', s));
  r.abilities.forEach((a) => inc('アビリティ', a));
  r.experiences.forEach((e) => inc('経験表', e.name));
  const allItems = [...r.belongings.carried, ...r.belongings.bags.flatMap((b) => b.items)];
  new Set(allItems).forEach((n) => inc('持ち物（持っている人）', n));
  inc('リュック', r.belongings.bags.some((b) => b.name === 'リュックサック') ? 'あり' : 'なし');
  inc('キズモノ', r.classes.includes('wounded') ? 'あり' : 'なし');
  inc('傷を負った', state.woundPart ? 'あり' : 'なし');
  nums.totalJ.push(r.belongings.totalJ);
  nums.scenes.push(state.scenes.length);
  nums.lifeLog10.push(-r.lifeLog10);
  nums.birthOneIn.push(r.birthOneIn);
}

const pct = (n: number) => `${((n / runs) * 100).toFixed(1)}%`;
const stat = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  return `平均 ${mean.toFixed(1)} / 最小 ${s[0]} / 中央 ${s[Math.floor(s.length / 2)]} / 最大 ${s[s.length - 1]}`;
};

const ageLabel = fixedAge !== null ? `・${fixedAge}歳` : '・0〜24歳均等';
console.log(`# ライフパス バランス検査（${runs}周${ageLabel}）\n`);
count.forEach((m, table) => {
  console.log(`## ${table}\n`);
  console.log('| 項目 | 回数 | 割合 |\n|---|---:|---:|');
  [...m].sort((a, b) => b[1] - a[1]).forEach(([k, v]) => console.log(`| ${k} | ${v} | ${pct(v)} |`));
  console.log();
});
console.log('## 数値\n');
console.log(`- 持ち物の合計J: ${stat(nums.totalJ)}`);
console.log(`- 場面の数: ${stat(nums.scenes)}`);
console.log(`- 生まれの希少度（何人に1人）: ${stat(nums.birthOneIn)}`);
console.log(`- 人生の希少度（log10）: ${stat(nums.lifeLog10.map((x) => Math.round(x * 10) / 10))}`);
