import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { withoutMessageSecrets } from '../src/utils/without-message-secrets';

function fakeStore() {
  const sets: any[] = [];
  const gets: any[] = [];
  return {
    sets,
    gets,
    store: {
      get: async (type: string, ids: string[]) => {
        gets.push({ type, ids });
        return Object.fromEntries(ids.map((id) => [id, { type, id }]));
      },
      set: async (data: any) => {
        sets.push(data);
      },
    },
  };
}

describe('chaves message-secret do Baileys 7.2', () => {
  test('nao grava message-secret', async () => {
    const f = fakeStore();
    const keys = withoutMessageSecrets(f.store as any);
    await keys.set({ 'message-secret': { a: { secret: 'x' } as any } } as any);
    assert.equal(f.sets.length, 0);
  });

  test('grava os outros tipos e tira so o message-secret', async () => {
    const f = fakeStore();
    const keys = withoutMessageSecrets(f.store as any);
    await keys.set({ session: { s1: Buffer.from('1') as any }, 'message-secret': { a: { secret: 'x' } as any } } as any);
    assert.equal(f.sets.length, 1);
    assert.deepEqual(Object.keys(f.sets[0]), ['session']);
  });

  test('apagar (valor null) dos outros tipos continua chegando ao armazenamento', async () => {
    const f = fakeStore();
    const keys = withoutMessageSecrets(f.store as any);
    await keys.set({ 'pre-key': { 1: null } } as any);
    assert.deepEqual(f.sets, [{ 'pre-key': { 1: null } }]);
  });

  test('ler message-secret nao vai ao armazenamento e volta vazio', async () => {
    const f = fakeStore();
    const keys = withoutMessageSecrets(f.store as any);
    const got = await keys.get('message-secret' as any, ['a', 'b']);
    assert.deepEqual(got, {});
    assert.equal(f.gets.length, 0);
  });

  test('ler os outros tipos passa direto', async () => {
    const f = fakeStore();
    const keys = withoutMessageSecrets(f.store as any);
    const got = await keys.get('session', ['s1']);
    assert.deepEqual(got, { s1: { type: 'session', id: 's1' } });
  });

  test('nao oferece listIds, entao o Baileys nao tenta varrer os segredos', () => {
    const f = fakeStore();
    const keys = withoutMessageSecrets({ ...f.store, listIds: async function* () {} } as any);
    assert.equal((keys as any).listIds, undefined);
  });
});
