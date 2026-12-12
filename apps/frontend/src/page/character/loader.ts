import { characterApi } from '@lostrpg/frontend/entities/character';
import { recordApi, setRecord } from '@lostrpg/frontend/entities/record';
import { resetCharacter, setCharacter } from '@lostrpg/frontend/features/character';
import { LIFEPATH_CHARACTER_KEY } from '@lostrpg/frontend/features/lifepath';
import type { LoaderFunctionArgs } from 'react-router';

export const createCharacterLoader =
  (dispatch: AppDispatch) =>
  async ({ params }: LoaderFunctionArgs) => {
    const { id } = params;
    if (!id) throw new Error('id が指定されていません');
    const ret = await dispatch(
      characterApi.endpoints.getCharacter.initiate(id),
    );
    if (ret.error) {
      throw new Error('データが見つかりません');
    }
    const { data } = ret;
    if (!data) {
      throw new Error('データが見つかりません');
    }
    const character = data.data;
    dispatch(setCharacter(character));
    return character;
  };
// 新規作成ページを開いたとき、前に編集していたデータが残らないようにリセットする
// ライフパス（/lifepath）から来たときは、その結果を初期値にする
export const createCharacterCreateLoader =
  (dispatch: AppDispatch) =>
  ({ request }: LoaderFunctionArgs) => {
    dispatch(resetCharacter());
    if (new URL(request.url).searchParams.get('from') === 'lifepath') {
      const saved = sessionStorage.getItem(LIFEPATH_CHARACTER_KEY);
      if (saved) {
        sessionStorage.removeItem(LIFEPATH_CHARACTER_KEY);
        dispatch(setCharacter(JSON.parse(saved)));
      }
    }
    return null;
  };

export const createRecordLoader =
  (dispatch: AppDispatch) =>
  async ({ params }: LoaderFunctionArgs) => {
    const { id: chracterId, recordId } = params;
    if (!chracterId) throw new Error('id が指定されていません');
    if (!recordId) throw new Error('recordId が指定されていません');
    const ret = await dispatch(
      recordApi.endpoints.getRecord.initiate(recordId),
    );
    if (ret.error) {
      throw new Error('データが見つかりません');
    }
    const { data } = ret;
    if (!data) {
      throw new Error('データが見つかりません');
    }
    const { character, record } = data.data;
    dispatch(setCharacter(character));
    dispatch(setRecord(record));

    return character;
  };
