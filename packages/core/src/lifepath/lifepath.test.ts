import { describe, expect, it } from 'vitest';
import { items } from '../game-data/item';
import { bodyParts, damagedWithSurroundings } from '../game-data/speciality';
import {
  abilityReachable,
  allBelongings,
  bestWeapon,
  buildCharacter,
  chooseExperience,
  packBelongings,
  settleBudget,
  usableSpecialties,
} from './build';
import {
  abilityGroupOf,
  findAbility,
  findClass,
  abilitySpecialtyName,
  findItem,
  isSpecialty,
  specialtyTarget,
} from './catalog';
import { lifepathData } from './data';
import { advance, autoPlay, replayLifepath, startLifepath } from './engine';
import { createRng, hashSeed } from './rng';
import {
  ITEM_BUDGET_J,
  MAX_AGE,
  CARRYING_CAPACITY,
  SPECIALTY_COUNT,
  ABILITY_MAX_TARGET,
  WEAPON_REQUIRED_ABILITIES,
  abilityCountFor,
  SUPPLEMENT_CLASS_IDS,
  ANIMAL_BIRTH_MAX_AGE,
} from './rules';
import type { Gain, LifeOption, LifepathState } from './types';

const ages = Array.from({ length: MAX_AGE + 1 }, (_, i) => i);
const seeds = Array.from({ length: 30 }, (_, i) => `test-${i}`);

const allGains = (): { where: string; gain: Gain }[] => {
  const out: { where: string; gain: Gain }[] = [];
  const fromOption = (where: string, o: LifeOption) => {
    if (o.gain) out.push({ where, gain: o.gain });
    if (o.check) {
      if (o.check.success.gain) out.push({ where: `${where}/成功`, gain: o.check.success.gain });
      if (o.check.failure.gain) out.push({ where: `${where}/失敗`, gain: o.check.failure.gain });
    }
  };
  [...lifepathData.birth, ...lifepathData.newborn, ...lifepathData.animal].forEach((t) =>
    t.entries.forEach((e) => {
      if (e.gain) out.push({ where: `${t.id}/${e.id}`, gain: e.gain });
    }),
  );
  lifepathData.goals.forEach((g) => fromOption(`goal/${g.id}`, g));
  [
    ...lifepathData.fragments,
    ...lifepathData.crash,
    ...lifepathData.world,
    ...lifepathData.survival,
    ...lifepathData.arrival,
    ...lifepathData.newbornYears,
    ...lifepathData.newbornWorld,
    ...lifepathData.animalYears,
    ...lifepathData.animalArrival,
  ].forEach((e) => e.options.forEach((o, i) => fromOption(`${e.id}/${i}`, o)));
  return out;
};

const allChecks = () => {
  const out: { where: string; specialties: string[] }[] = [];
  const opts: [string, LifeOption][] = [
    ...lifepathData.goals.map((g) => [`goal/${g.id}`, g] as [string, LifeOption]),
    ...[
      ...lifepathData.fragments,
      ...lifepathData.crash,
      ...lifepathData.world,
      ...lifepathData.survival,
      ...lifepathData.arrival,
      ...lifepathData.newbornYears,
      ...lifepathData.newbornWorld,
      ...lifepathData.animalYears,
      ...lifepathData.animalArrival,
    ].flatMap((e) => e.options.map((o, i) => [`${e.id}/${i}`, o] as [string, LifeOption])),
  ];
  opts.forEach(([where, o]) => {
    if (o.check) out.push({ where, specialties: o.check.specialties });
  });
  return out;
};

describe('データの参照（公式データにない名前を使わない）', () => {
  const gains = allGains();
  it.each(gains)('$where の特技・クラス・アビリティ・アイテム・経験表が存在する', ({ gain }) => {
    Object.keys(gain.specialties ?? {}).forEach((s) => expect(isSpecialty(s), s).toBe(true));
    Object.keys(gain.classes ?? {}).forEach((c) =>
      expect(!!findClass(c), c).toBe(true),
    );
    Object.keys(gain.abilities ?? {}).forEach((a) => expect(findAbility(a), a).toBeDefined());
    (gain.items ?? []).forEach((i) => expect(findItem(i), i).toBeDefined());
    (gain.experiences ?? []).forEach((d) =>
      expect(lifepathData.experiences.some((e) => e.d66 === d), d).toBe(true),
    );
  });
  it.each(allChecks())('$where の判定の指定特技が存在する', ({ specialties }) => {
    specialties.forEach((s) => expect(isSpecialty(s), s).toBe(true));
  });
  it('カタナは特別な場所（博物館・趣味人の家・刃物の町）でしか手に入らない', () => {
    const special = ['shelter-museum', 'shelter-collector', 'shelter-bladetown'];
    gains
      .filter(({ gain }) => (gain.items ?? []).includes('カタナ'))
      .forEach(({ where }) => {
        expect(special.some((id) => where.startsWith(`${id}/`)), where).toBe(true);
      });
  });
  it('イベントIDが重複しない', () => {
    const ids = [
      ...lifepathData.fragments,
      ...lifepathData.crash,
      ...lifepathData.world,
      ...lifepathData.survival,
      ...lifepathData.arrival,
      ...lifepathData.newbornYears,
      ...lifepathData.newbornWorld,
      ...lifepathData.animalYears,
      ...lifepathData.animalArrival,
    ].map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('どの年齢でもイベントが尽きない', () => {
  const inAge = (r: { minAge?: number; maxAge?: number }, a: number) =>
    (r.minAge ?? 0) <= a && a <= (r.maxAge ?? 99);
  // n年目のサバイバルは、崩壊のときの年齢（0〜19歳）＋(n-1)歳。種類は1人に2回まで出るので、2つ以上ある
  it.each(['food', 'shelter', 'companion', 'danger'])(
    'サバイバル %s は、どの年・どの年齢でも（サプリなしで）2つ以上ある',
    (cat) => {
      [1, 2, 3, 4, 5].forEach((year) => {
        for (let a = year - 1; a <= 19 + year - 1; a += 1) {
          const n = lifepathData.survival.filter(
            (e) =>
              e.category === cat &&
              !e.supplement &&
              !e.talents &&
              inAge(e, a) &&
              (e.minYear ?? 1) <= year &&
              year <= (e.maxYear ?? 5),
          ).length;
          expect(n, `${year}年目 ${a}歳`).toBeGreaterThanOrEqual(2);
        }
      });
    },
  );
  it('序盤だけの出来事は後半に、後半からの出来事は序盤に起きない', () => {
    [6, 12, 20].forEach((age) =>
      seeds.forEach((seed) => {
        const state = autoPlay(age, seed);
        state.log
          .filter((l) => l.title.startsWith('崩壊'))
          .forEach((l) => {
            const year = Number(l.title.match(/崩壊(\d)年目/)?.[1]);
            const e = lifepathData.survival.find((x) => l.title.endsWith(` ${x.title}`) || l.title.endsWith(` ${x.title}（このころの続き）`));
            if (e) {
              expect(year, `${e.id} ${l.title}`).toBeGreaterThanOrEqual(e.minYear ?? 1);
              expect(year, `${e.id} ${l.title}`).toBeLessThanOrEqual(e.maxYear ?? 5);
            }
          });
      }),
    );
  });
  // 崩壊のとき0〜19歳。n年目は崩壊のときの年齢＋(n-1)歳。その年に起きる世界の出来事の数だけ、違う出来事がある
  it.each([
    { year: 1, need: 3 },
    { year: 2, need: 2 },
    { year: 3, need: 2 },
    { year: 4, need: 2 },
    { year: 5, need: 1 },
  ])('崩壊$year年目の世界の出来事は、どの年齢でも$need つ以上ある', ({ year, need }) => {
    for (let c = 0; c <= 19; c += 1) {
      const a = c + year - 1;
      const n = lifepathData.world.filter((e) => e.year === year && inAge(e, a)).length;
      expect(n, `${a}歳`).toBeGreaterThanOrEqual(need);
    }
  });
  it('崩壊は0〜19歳のどこでも起きる', () => {
    for (let a = 0; a <= 19; a += 1) expect(lifepathData.crash.some((e) => inAge(e, a)), `${a}歳`).toBe(true);
  });
  it('キャンプへの到着は4〜23歳のどこでも起きる', () => {
    for (let a = 4; a <= 23; a += 1) expect(lifepathData.arrival.some((e) => inAge(e, a)), `${a}歳`).toBe(true);
  });
  it('崩壊前の時期は3〜19歳を切れ目なく覆う', () => {
    const { stages } = lifepathData;
    expect(stages[0].minAge).toBe(3);
    expect(stages[stages.length - 1].maxAge).toBe(19);
    stages.slice(1).forEach((s, i) => expect(s.minAge, s.label).toBe(stages[i].maxAge + 1));
  });
  it('どの時期でも（崩壊で途中までになっても）目標が3つ以上ある', () => {
    lifepathData.stages.forEach((s) => {
      for (let to = s.minAge; to <= s.maxAge; to += 1) {
        const n = lifepathData.goals.filter(
          (g) => (g.minAge ?? 0) <= to && s.minAge <= (g.maxAge ?? 99),
        ).length;
        expect(n, `${s.label}（〜${to}歳）`).toBeGreaterThanOrEqual(3);
      }
    });
  });
});

/** 追加クラスはサプリを利用するときだけ。動物生まれはヤセイジ（サプリ利用時・10歳以下だけ） */
const expectSupplementRules = (
  state: LifepathState,
  r: ReturnType<typeof buildCharacter>,
  supplement: boolean,
) => {
  if (!supplement) r.classes.forEach((id) => expect(SUPPLEMENT_CLASS_IDS).not.toContain(id));
  expect(r.character.supplements).toEqual({ useStrangeField: supplement, useDragonPlain: supplement });
  if (state.animal) {
    expect(supplement && state.age <= ANIMAL_BIRTH_MAX_AGE).toBe(true);
    expect(r.classes).toContain('wild');
  } else expect(r.classes).not.toContain('wild');
};

describe('できあがるキャラクターがルールを守る', () => {
  const cases = [false, true].flatMap((supplement) =>
    ages.flatMap((age) =>
      seeds.slice(0, supplement ? 15 : seeds.length).map((seed) => ({ age, seed, supplement })),
    ),
  );
  it.each(cases)('$age 歳 / $seed / サプリ $supplement', ({ age, seed, supplement }) => {
    const state = autoPlay(age, seed, undefined, supplement);
    const r = buildCharacter(state);
    const { character } = r;
    const ids = r.classes;
    expectSupplementRules(state, r, supplement);
    // クラスは1か2
    expect(ids.length).toBeGreaterThanOrEqual(1);
    expect(ids.length).toBeLessThanOrEqual(2);
    expect(new Set(ids).size).toBe(ids.length);
    // 5歳未満はニューエイジ固定
    if (age < 5) expect(ids).toEqual(state.animal ? ['newage', 'wild'] : ['newage']);
    // 年齢制限：オトナは20歳以上、ニューエイジは10歳以下
    if (ids.includes('adult')) expect(age).toBeGreaterThanOrEqual(20);
    if (ids.includes('newage')) expect(age).toBeLessThanOrEqual(10);
    // ビッグとチビは同時に取れない
    expect(ids.includes('big') && ids.includes('little')).toBe(false);
    // 特技は6つ（リハビリを取ったら、＜キズ＞の周囲から1つ足して7つ）、重複なし、実在
    const hasRehab = r.abilities.includes('リハビリ');
    expect(r.specialties).toHaveLength(SPECIALTY_COUNT + (hasRehab ? 1 : 0));
    expect(new Set(r.specialties).size).toBe(r.specialties.length);
    r.specialties.forEach((s) => expect(isSpecialty(s)).toBe(true));
    // アビリティはクラス1なら4、クラス2なら3。重複なし。汎用か取得クラスのもの
    expect(r.abilities).toHaveLength(abilityCountFor(ids.length));
    expect(new Set(r.abilities).size).toBe(r.abilities.length);
    const allowed = ['general', ...ids].flatMap((g) =>
      abilityGroupOf(g, supplement)!.list.map((a) => a.name),
    );
    r.abilities.forEach((a) => expect(allowed).toContain(a));
    // 各クラスから1つ以上（そのクラスに、取れるアビリティがあれば）
    const weapon = bestWeapon(
      allBelongings(r.belongings),
      usableSpecialties(r.specialties, character.damagedSpecialties),
    );
    ids.forEach((id) => {
      const group = abilityGroupOf(id, supplement)!.list;
      if (group.some((x) => abilityReachable(x, usableSpecialties(r.specialties, character.damagedSpecialties), weapon)))
        expect(r.abilities.some((a) => group.some((x) => x.name === a)), id).toBe(true);
    });
    // 武器が前提のアビリティを取ったなら、武器を装備している
    if (r.abilities.some((a) => WEAPON_REQUIRED_ABILITIES.includes(a)))
      expect(character.equipments.some((e) => e.trait.includes('武器'))).toBe(true);
    // キズモノは使用不能の特技（＜キズ＞とその周囲）を持たない。リハビリで足した特技は周囲のもので、使用可能
    const damaged = character.damagedSpecialties;
    expect(r.specialties.filter((x) => damaged.includes(x))).toEqual([]);
    if (hasRehab) {
      const added = r.specialties[SPECIALTY_COUNT];
      expect(damagedWithSurroundings(r.woundPart!)).toContain(added);
      expect(damaged).toEqual(damagedWithSurroundings(r.woundPart!).filter((x) => x !== added));
    }
    const usable = usableSpecialties(r.specialties, damaged);
    // アビリティの指定特技は、使える特技から数えて、悪くても目標値7で判定できる
    character.abilities.forEach((a) => {
      const spec = abilitySpecialtyName(a.specialty);
      if (spec && isSpecialty(spec))
        expect(specialtyTarget(spec, usable), `${a.name}${a.specialty}`).toBeLessThanOrEqual(
          ABILITY_MAX_TARGET,
        );
    });
    // 武器攻撃は、持っている武器の指定特技で、悪くても目標値7で判定できる。その武器を装備している
    if (r.abilities.includes('武器攻撃')) {
      expect(r.attackWeapon).not.toBeNull();
      const w = r.attackWeapon!;
      expect(findItem(w.name)!.trait).toContain('武器');
      expect(findItem(w.name)!.specialty).toContain(`《${w.specialty}》`);
      expect(specialtyTarget(w.specialty, usable)).toBe(w.target);
      expect(w.target).toBeLessThanOrEqual(ABILITY_MAX_TARGET);
      expect(character.equipments.map((e) => e.name)).toContain(w.name);
    } else {
      expect(r.attackWeapon).toBeNull();
    }
    // 持ち物は15J以内、所持限界を超えない、袋の容量を超えない
    expect(r.belongings.totalJ).toBeLessThanOrEqual(ITEM_BUDGET_J);
    expect(r.belongings.carriedWeight).toBeLessThanOrEqual(CARRYING_CAPACITY);
    r.belongings.bags.forEach((b) =>
      expect(b.items.reduce((s, n) => s + findItem(n)!.weight, 0)).toBeLessThanOrEqual(b.capacity),
    );
    // キズモノなら部位ダメージが1つ（＜キズ＞）と、その周囲8マスの特技が使用不能。キズモノでなければなし
    if (ids.includes('wounded')) {
      expect(r.character.damagedSpecialties.filter((x) => bodyParts.includes(x))).toEqual([r.woundPart]);
      expect(damagedWithSurroundings(r.woundPart!)).toEqual(
        expect.arrayContaining(r.character.damagedSpecialties),
      );
    } else expect(r.character.damagedSpecialties).toHaveLength(0);
  });
});

describe('シード固定で再現できる', () => {
  it('同じシード・年齢・選択なら同じ人生になる', () => {
    [0, 3, 7, 12, 24].forEach((age) => {
      const a = autoPlay(age, 'same');
      const b = replayLifepath(age, 'same', a.choices);
      expect(b).toEqual(a);
      expect(buildCharacter(b)).toEqual(buildCharacter(a));
    });
  });
  it('シードが違えば違う人生になる', () => {
    const results = new Set(seeds.map((s) => JSON.stringify(buildCharacter(autoPlay(15, s)).character)));
    expect(results.size).toBeGreaterThan(seeds.length / 2);
  });
  it('進めても元の状態は変わらない', () => {
    const s = startLifepath({ age: 12, seed: 'immut' });
    const copy = structuredClone(s);
    replayLifepath(12, 'immut', [0, 0, 0]);
    expect(s).toEqual(copy);
  });
});

describe('崩壊前は時期ごとに1回選び、残りの年は自動で進む', () => {
  it.each([10, 12, 17, 24])('%i歳：3歳から崩壊の前の年まで1年ずつ来歴に残る', (age) => {
    const state = autoPlay(age, 'stage');
    const collapseAge = age - 5;
    const childhood = state.log.filter((l) => l.age !== null && l.age >= 3 && l.age < collapseAge);
    expect(childhood.map((l) => l.age)).toEqual(
      Array.from({ length: collapseAge - 3 }, (_, i) => 3 + i),
    );
    const chosen = childhood.filter((l) => !l.auto).length;
    expect(chosen).toBe(lifepathData.stages.filter((st) => st.minAge < collapseAge).length);
  });
  it('同じ時期のなかで、同じ目標は続かない（ランダムに3つ引いて、選んだ目標にいちばん近いもの）', () => {
    [12, 17, 24].forEach((age) =>
      seeds.forEach((seed) => {
        const collapseAge = age - 5;
        const childhood = autoPlay(age, seed).log.filter(
          (l) => l.age !== null && l.age >= 3 && l.age < collapseAge,
        );
        const groups = childhood.reduce<string[][]>(
          (acc, l) => (l.auto ? [...acc.slice(0, -1), [...acc[acc.length - 1], l.choice]] : [...acc, [l.choice]]),
          [],
        );
        groups.forEach((g) => expect(new Set(g).size, `${age}歳 ${seed} ${g.join(',')}`).toBe(g.length));
      }),
    );
  });
});

describe('年齢が低いほど短い', () => {
  it('場面の数は年齢とともに増えるか同じ', () => {
    const counts = ages.map((age) => startLifepath({ age, seed: 'len' }).scenes.length);
    for (let i = 1; i < counts.length; i += 1) expect(counts[i]).toBeGreaterThanOrEqual(counts[i - 1]);
  });
  it('年齢の範囲外はエラー', () => {
    expect(() => startLifepath({ age: -1, seed: 'x' })).toThrow();
    expect(() => startLifepath({ age: MAX_AGE + 1, seed: 'x' })).toThrow();
  });
});

describe('行為判定の目標値（ルールブック：5＋マス数、ギャップも1マス）', () => {
  it('習得している特技なら5', () => {
    expect(specialtyTarget('走る', ['走る'])).toBe(5);
  });
  it('同じ分野は上下のマス数を足す（ルールブックFAQ：《操作》で《締める》は15）', () => {
    expect(specialtyTarget('締める', ['操作'])).toBe(15);
  });
  it('隣の分野はギャップを挟んで2マス', () => {
    expect(specialtyTarget('聴く', ['追跡'])).toBe(7);
  });
  it('塗りつぶしたギャップは数えない', () => {
    expect(specialtyTarget('聴く', ['追跡'], ['A'])).toBe(6);
  });
  it('いちばん近い特技から数える', () => {
    expect(specialtyTarget('締める', ['操作', '刺す'])).toBe(7);
  });
});

describe('武器攻撃の武器', () => {
  it('持っている武器のうち、指定特技の目標値がいちばん低いものを使う', () => {
    // ほうちょう《斬る》《刺す》と棍棒《殴る》。《刺す》を習得していれば、ほうちょうの《刺す》で目標値5
    expect(bestWeapon(['棍棒', 'ほうちょう'], ['刺す'])).toEqual({ name: 'ほうちょう', specialty: '刺す', target: 5 });
    expect(bestWeapon(['棍棒', 'ほうちょう'], ['殴る'])).toEqual({ name: '棍棒', specialty: '殴る', target: 5 });
  });
  it('武器を持っていなければ null', () => {
    expect(bestWeapon(['リュックサック', 'ジャーキー'], ['殴る'])).toBeNull();
  });
  it('武器を持っていなければ武器攻撃は取らない', () => {
    ages.forEach((age) =>
      seeds.forEach((seed) => {
        const r = buildCharacter(autoPlay(age, seed));
        if (!bestWeapon(allBelongings(r.belongings), r.specialties))
          expect(r.abilities).not.toContain('武器攻撃');
      }),
    );
  });
});

describe('持ち物', () => {
  it('装備と片手に持った物は所持限界に数えない（ルールブック）', () => {
    // バールを片手に装備、もう片方の手にポリタンク、所持品はポリタンク(3)＋棍棒(2)で5
    const b = packBelongings(['ポリタンク', 'ポリタンク', 'バール', '棍棒']);
    expect(b.dropped).toEqual([]);
    expect(b.equipped).toEqual(['バール']);
    expect(b.held).toEqual(['ポリタンク']);
    expect(b.carriedWeight).toBe(5);
  });
  it('両手の武器を装備すると、ほかの物は手に持てない', () => {
    const b = packBelongings(['スリング', 'ポリタンク', 'ポリタンク']);
    expect(b.equipped).toEqual(['スリング']);
    expect(b.held).toEqual([]);
    expect(b.dropped).toEqual(['ポリタンク']);
  });
  it('15Jを超えたら、袋といちばん使える武器を残して15J以内にする', () => {
    const names = ['リュックサック', 'バール', 'ほうちょう', 'ロープ', '火付け道具', '毛布', '棍棒'];
    const { kept, consumed } = settleBudget(names, 'バール', createRng(1));
    const j = (list: string[]) => list.reduce((acc, n) => acc + findItem(n)!.j, 0);
    expect(j(kept)).toBeLessThanOrEqual(ITEM_BUDGET_J);
    expect(kept).toContain('リュックサック');
    expect(kept).toContain('バール');
    expect([...kept, ...consumed].sort()).toEqual([...names].sort());
  });
  it('15Jに足りなければ、重さの許すかぎりジャーキーで埋める', () => {
    ages.forEach((age) =>
      seeds.slice(0, 10).forEach((seed) => {
        const b = buildCharacter(autoPlay(age, seed)).belongings;
        if (b.totalJ < ITEM_BUDGET_J) {
          const names = [...allBelongings(b), 'ジャーキー'];
          const weapon = b.equipped.find((n) => findItem(n)!.trait.includes('武器'));
          // 同じ武器を装備したままでは、もうジャーキーを持てない
          const more = packBelongings(names, weapon);
          const fitsWithSameWeapon =
            more.dropped.length === 0 && (weapon ? more.equipped.includes(weapon) : true);
          expect(fitsWithSameWeapon, `${age}歳 ${seed}`).toBe(false);
        }
      }),
    );
  });
  it('袋のデータから容量が読める', () => {
    expect(items.find((i) => i.name === 'リュックサック')?.effect).toContain('総重量10');
  });

  // 選択も乱数で、1手ずつ遊ぶ。持ち物の問いを数え、勝手に捨てていないかを見る
  const playStepByStep = (age: number, seed: string) => {
    let state = startLifepath({ age, seed });
    const chooser = createRng(hashSeed(`step:${seed}`));
    const asked = { overflow: 0, settle: 0 };
    let maxOptions = 0;
    let lostWithoutAsking: string[] = [];
    while (state.pending) {
      const before: LifepathState = state;
      const deciding = before.itemDecisions[0];
      if (deciding) asked[deciding.kind] += 1;
      maxOptions = Math.max(maxOptions, state.pending.options.length);
      state = advance(state, chooser.int(0, state.pending.options.length - 1));
      if (!deciding) {
        const rest = state.items.slice();
        const lost = before.items.filter((name) => {
          const i = rest.indexOf(name);
          if (i < 0) return true;
          rest.splice(i, 1);
          return false;
        });
        lostWithoutAsking = [...lostWithoutAsking, ...lost];
      }
    }
    return { state, asked, maxOptions, lostWithoutAsking };
  };
  const runs = ages.flatMap((age) => seeds.map((seed) => ({ age, seed, ...playStepByStep(age, seed) })));

  it('持ち物は、プレイヤーが選んだときにしか減らない', () => {
    runs.forEach(({ age, seed, lostWithoutAsking }) =>
      expect(lostWithoutAsking, `${age}歳 ${seed}`).toEqual([]),
    );
  });
  it('最後に15Jを超えた分は、プレイヤーが選んでなくす（buildCharacter が勝手になくさない）', () => {
    runs.forEach(({ age, seed, state }) => {
      const b = buildCharacter(state).belongings;
      expect(b.consumed, `${age}歳 ${seed}`).toEqual(state.consumed);
      expect(b.totalJ, `${age}歳 ${seed}`).toBeLessThanOrEqual(ITEM_BUDGET_J);
    });
  });
  it('持ちきれない物は最後に勝手に手放されない', () => {
    runs.forEach(({ age, seed, state }) =>
      expect(buildCharacter(state).belongings.dropped, `${age}歳 ${seed}`).toEqual([]),
    );
  });
  it('持ち物の問い（持ちきれない・キャンプの生活）が実際に出る', () => {
    expect(runs.some((r) => r.asked.overflow > 0)).toBe(true);
    expect(runs.some((r) => r.asked.settle > 0)).toBe(true);
  });
  it('選択肢は10個未満（URL に1桁ずつ書ける）', () => {
    runs.forEach(({ maxOptions }) => expect(maxOptions).toBeLessThan(10));
  });
  it('持ち物の問いを含めても、選択の列から同じ人生が再現できる', () => {
    runs
      .filter((r) => r.asked.overflow + r.asked.settle > 0)
      .slice(0, 20)
      .forEach(({ age, seed, state }) =>
        expect(replayLifepath(age, seed, state.choices).items).toEqual(state.items),
      );
  });
});

describe('部位ダメージ（ルールブック：周囲8マスの特技も使用不能。ギャップは無視）', () => {
  it('《脳》なら、まわりの8つの特技も使えない', () => {
    expect(damagedWithSurroundings('脳').sort()).toEqual(
      ['脳', '雑学', '閃く', '撃つ', '機械', '掴む', '作る', '考える', '投げる'].sort(),
    );
  });
  it('分野の端なら、ある分だけ', () => {
    expect(damagedWithSurroundings('口').sort()).toEqual(
      ['口', '料理', '叫ぶ', '刺す', '伝える', '振る', '歌う', '噛む', '締める'].sort(),
    );
  });
});

describe('目標の場面（同じ目標でも年齢で起きることが変わる）', () => {
  const {goals} = lifepathData;
  it.each(goals.map((g) => ({ id: g.id, g })))('$id の場面は目標の年齢の中にある', ({ g }) => {
    expect(g.scenes?.length ?? 0).toBeGreaterThan(0);
    (g.scenes ?? []).forEach((s) => {
      expect(s.minAge ?? 0).toBeGreaterThanOrEqual(g.minAge ?? 0);
      expect(s.maxAge ?? 99).toBeLessThanOrEqual(g.maxAge ?? 99);
    });
  });
  it('場面の文が重ならない', () => {
    const texts = goals.flatMap((g) => (g.scenes ?? []).flatMap((s) => [s.success, s.failure]));
    expect(new Set(texts).size).toBe(texts.length);
  });
  // 時期の中で同じ目標が毎年続いても、年ごとに違う場面を割り当てられる
  const canAssign = (years: number[], scenes: { minAge?: number; maxAge?: number }[]): boolean => {
    if (years.length === 0) return true;
    const [year, ...rest] = years;
    return scenes.some(
      (s, i) =>
        (s.minAge ?? 0) <= year &&
        year <= (s.maxAge ?? 99) &&
        canAssign(rest, scenes.filter((_, j) => j !== i)),
    );
  };
  const cases = goals.flatMap((g) =>
    lifepathData.stages.flatMap((stage) => {
      const from = Math.max(stage.minAge, g.minAge ?? 0);
      const to = Math.min(stage.maxAge, g.maxAge ?? 99);
      if (from > to) return [];
      return [{ id: g.id, stage: stage.label, years: Array.from({ length: to - from + 1 }, (_, i) => from + i), g }];
    }),
  );
  it.each(cases)('$id は「$stage」の毎年、違う場面になる', ({ years, g }) => {
    expect(canAssign(years, g.scenes ?? [])).toBe(true);
  });
});

describe('個性と、個性に合わせた出来事', () => {
  const talentTable = lifepathData.birth.find((t) => t.id === 'talent')!;
  const talentIds = talentTable.entries.map((e) => e.id);
  const talentEvents = [
    ...lifepathData.survival,
    ...lifepathData.world,
    ...lifepathData.newbornYears,
  ].filter((e) => e.talents);
  it('個性の出来事が指す個性は、生まれの個性の表にある', () => {
    talentEvents.forEach((e) => e.talents!.forEach((t) => expect(talentIds, e.id).toContain(t)));
  });
  it('どの個性にも、選んで遊ぶサバイバルの出来事がある（サプリの個性にはサプリの出来事）', () => {
    talentTable.entries.forEach((t) => {
      const own = lifepathData.survival.filter((e) => e.talents?.includes(t.id));
      expect(own.length, t.id).toBeGreaterThan(0);
      own.forEach((e) => expect(!!e.supplement, e.id).toBe(!!t.supplement));
    });
  });
  const lives = (supplement: boolean) =>
    Array.from({ length: MAX_AGE - 4 }, (_, i) => i + 5).flatMap((age) =>
      Array.from({ length: 30 }, (_, k) => autoPlay(age, `talent-${k}`, undefined, supplement)),
    );
  it('個性の出来事は、その個性の子にだけ起きる。サプリの個性はサプリを利用するときだけ', () => {
    const supplementTalents = talentTable.entries.filter((t) => t.supplement).map((t) => t.id);
    [false, true].forEach((supplement) => {
      lives(supplement).forEach((st) => {
        if (!supplement) expect(supplementTalents).not.toContain(st.talent);
        st.usedEvents
          .map((id) => talentEvents.find((e) => e.id === id))
          .forEach((e) => e && expect(e.talents, e.id).toContain(st.talent));
      });
    });
  });
  it('崩壊のあとに生まれた子にも個性があり（生まれの個性の表と同じID）、その個性の出来事がある', () => {
    const newbornTalents = lifepathData.newborn.find((t) => t.id === 'talent')!.entries;
    newbornTalents.forEach((t) => {
      expect(talentIds, t.id).toContain(t.id);
      expect(lifepathData.newbornYears.some((e) => e.talents?.includes(t.id)), t.id).toBe(true);
    });
  });
  it('崩壊のあとに生まれた子は、1年ごとに3つの出来事（世界・選ぶ・このころの続き）。選ぶのは1年に1つ', () => {
    [0, 1, 2, 3, 4].forEach((age) => {
      Array.from({ length: 20 }, (_, k) => autoPlay(age, `nb-${k}`)).forEach((st) => {
        if (st.animal) return;
        expect(talentIds).toContain(st.talent);
        const years = age + 1;
        expect(st.scenes).toHaveLength(1 + years * 3);
        const chosen = st.log.filter((l) => !l.auto && l.age !== null);
        expect(chosen).toHaveLength(years);
        st.usedEvents
          .map((id) => talentEvents.find((e) => e.id === id))
          .forEach((e) => e && expect(e.talents, e.id).toContain(st.talent));
      });
    });
  });
  it('崩壊の前に生まれた子は個性が決まり、個性の出来事がよく起きる', () => {
    const all = lives(false);
    all.forEach((st) => expect(talentIds).toContain(st.talent));
    const met = all.filter((st) => st.usedEvents.some((id) => talentEvents.some((e) => e.id === id)));
    expect(met.length / all.length).toBeGreaterThan(0.5);
  });
});

describe('サプリ・動物生まれ・ニューエイジ', () => {
  const lives = (supplement: boolean, from: number, to: number, n = 60) =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i).flatMap((age) =>
      Array.from({ length: n }, (_, k) => autoPlay(age, `sup-${k}`, undefined, supplement)),
    );
  it('サプリを利用しないと、サプリの出来事・目標・動物生まれは起きない', () => {
    const supplementIds = [
      ...lifepathData.survival,
      ...lifepathData.world,
      ...lifepathData.goals,
    ]
      .filter((e) => e.supplement)
      .map((e) => e.id);
    lives(false, 0, MAX_AGE, 10).forEach((st) => {
      expect(st.animal).toBe(false);
      st.usedEvents.forEach((id) => expect(supplementIds).not.toContain(id.split('@')[0]));
    });
  });
  it('サプリを利用すると、追加クラスがどれも選ばれうる', () => {
    const got = new Set(lives(true, 0, MAX_AGE, 25).flatMap((st) => buildCharacter(st).classes));
    SUPPLEMENT_CLASS_IDS.forEach((id) => expect(got, id).toContain(id));
  });
  it('動物生まれは10歳以下で、ときどき起きる。獣と暮らした年を1年ずつ選び、最後に人間のキャンプへ', () => {
    const young = lives(true, 0, ANIMAL_BIRTH_MAX_AGE);
    const animal = young.filter((st) => st.animal);
    expect(animal.length).toBeGreaterThan(0);
    expect(animal.length / young.length).toBeLessThan(0.15);
    expect(lives(true, ANIMAL_BIRTH_MAX_AGE + 1, MAX_AGE, 20).some((st) => st.animal)).toBe(false);
    animal.forEach((st) => {
      const kinds = st.scenes.map((sc) => sc.kind);
      expect(kinds[0]).toBe('animalBirth');
      expect(kinds[kinds.length - 1]).toBe('animalArrival');
      expect(kinds.filter((k) => k === 'animalYear')).toHaveLength(Math.min(st.age, 5));
    });
  });
  it('獣と暮らした年の出来事は、どの年齢でも5つ以上ある', () => {
    for (let a = 0; a < ANIMAL_BIRTH_MAX_AGE; a += 1)
      expect(
        lifepathData.animalYears.filter((e) => (e.minAge ?? 0) <= a && a <= (e.maxAge ?? 99)).length,
        `${a}歳`,
      ).toBeGreaterThanOrEqual(5);
  });
  it('5〜10歳でもニューエイジになりうる（11歳以上はならない）', () => {
    [5, 7, 9, 10].forEach((age) =>
      expect(
        Array.from({ length: 80 }, (_, k) => buildCharacter(autoPlay(age, `na-${k}`)).classes).some(
          (c) => c.includes('newage'),
        ),
        `${age}歳`,
      ).toBe(true),
    );
  });
  it('サプリの利用も URL の選択の列で再現できる', () => {
    const st = autoPlay(8, 'replay-sup', undefined, true);
    const again = replayLifepath(8, 'replay-sup', st.choices, undefined, true);
    expect(again.log).toEqual(st.log);
    expect(again.animal).toBe(st.animal);
  });
});

describe('経歴は1人に1つ', () => {
  it('どの人生にも、その人生で候補になった経歴が1つ選ばれる', () => {
    ages.forEach((age) =>
      seeds.slice(0, 10).forEach((seed) => {
        const state = autoPlay(age, seed);
        const { experience } = buildCharacter(state);
        expect(experience, `${age}歳 ${seed}`).not.toBeNull();
      }),
    );
  });
  it('起きた回数 × 印象の強さがいちばん大きいもの。同点なら後で起きたもの', () => {
    const base = autoPlay(15, 'exp');
    const pick = (experiences: string[]) => chooseExperience({ ...base, woundPart: null, experiences })?.d66;
    // 恩人（重さ1）が2回 ＞ 師（重さ2）が… 同点2なら後の師
    expect(pick(['23', '23', '46'])).toBe('46');
    expect(pick(['46', '23', '23'])).toBe('23');
    expect(pick(['23', '23', '23', '46'])).toBe('23');
    // 死（重さ3）は1回でも強い
    expect(pick(['46', '66', '23', '23'])).toBe('66');
  });
});

describe('崩壊のあとの5年', () => {
  it('1年目は5つ、2〜5年目は3つの出来事がある', () => {
    const { scenes } = startLifepath({ age: 15, seed: 'years' });
    const perYear = [1, 2, 3, 4, 5].map(
      (y) =>
        scenes.filter(
          (s) =>
            ((s.kind === 'world' || s.kind === 'survival') && s.year === y) ||
            (y === 5 && s.kind === 'arrival'),
        ).length,
    );
    expect(perYear).toEqual([5, 3, 3, 3, 3]);
  });
  it('選ぶのは1年目に2つ・2〜5年目に1つで、残りは自動で来歴に残る', () => {
    [6, 12, 15, 24].forEach((age) =>
      seeds.forEach((seed) => {
        const { log } = autoPlay(age, seed);
        const count = (y: number, auto: boolean) =>
          log.filter((l) => l.title.startsWith(`崩壊${y}年目`) && !!l.auto === auto).length;
        const years = [1, 2, 3, 4, 5];
        expect(years.map((y) => count(y, false)), `${age}歳 ${seed}`).toEqual([2, 1, 1, 1, 1]);
        expect(years.map((y) => count(y, true)), `${age}歳 ${seed}`).toEqual([3, 2, 2, 2, 2]);
      }),
    );
  });
  it('自動の出来事は、問いとして出てこない', () => {
    seeds.forEach((seed) => {
      let state = startLifepath({ age: 17, seed });
      while (state.pending) {
        const scene = state.scenes[state.sceneIndex];
        expect(scene && 'auto' in scene && scene.auto && state.itemDecisions.length === 0).toBeFalsy();
        state = advance(state, 0);
      }
    });
  });
  it('同じ人生で、同じ出来事は二度起きない', () => {
    ages.slice(5).forEach((age) =>
      seeds.forEach((seed) => {
        const { usedEvents } = autoPlay(age, seed);
        const events = usedEvents.filter((id) => !id.includes('@'));
        expect(new Set(events).size, `${age}歳 ${seed}`).toBe(events.length);
      }),
    );
  });
});
