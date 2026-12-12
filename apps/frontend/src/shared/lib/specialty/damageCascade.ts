import {
  bodyParts,
  surroundingSpecialties as getSurroundingSpecialties,
} from '@lostrpg/core/game-data/speciality';

// 特技のダメージ状態を切り替える（身体部位は周囲8マスの特技ダメージも連動する）
export const toggleDamagedSpecialtyList = (
  damagedSpecialties: string[],
  specialtyName: string,
): string[] => {
  const next = [...damagedSpecialties];
  const index = next.indexOf(specialtyName);
  const isBodyPart = bodyParts.includes(specialtyName);

  if (index !== -1) {
    // ダメージを削除
    next.splice(index, 1);

    // 身体部位の場合、周囲8マスの特技からもダメージを削除
    if (isBodyPart) {
      const surrounding = getSurroundingSpecialties(specialtyName);

      // 他のダメージを受けている身体部位の周囲8マスを集計
      const otherDamagedBodyParts = next.filter(
        (s) => bodyParts.includes(s) && s !== specialtyName,
      );
      const protectedSpecialties = new Set<string>();
      otherDamagedBodyParts.forEach((bodyPart) => {
        getSurroundingSpecialties(bodyPart).forEach((s) =>
          protectedSpecialties.add(s),
        );
      });

      // 他の身体部位の影響を受けていない特技のみダメージを削除
      surrounding.forEach((surroundingSpecialty) => {
        if (!protectedSpecialties.has(surroundingSpecialty)) {
          const surroundingIndex = next.indexOf(surroundingSpecialty);
          if (surroundingIndex !== -1) {
            next.splice(surroundingIndex, 1);
          }
        }
      });
    }
  } else {
    // ダメージを追加
    next.push(specialtyName);

    // 身体部位の場合、周囲8マスの特技にもダメージを追加
    if (isBodyPart) {
      const surrounding = getSurroundingSpecialties(specialtyName);
      surrounding.forEach((surroundingSpecialty) => {
        if (!next.includes(surroundingSpecialty)) {
          next.push(surroundingSpecialty);
        }
      });
    }
  }

  return next;
};
