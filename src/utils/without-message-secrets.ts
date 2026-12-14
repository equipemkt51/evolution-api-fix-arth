import { SignalDataSet, SignalKeyStore } from 'baileys';

// Baileys 7.2 guarda o messageSecret de cada mensagem enviada e recebida no tipo de chave
// 'message-secret', sem prazo. Nos armazenamentos do Evolution cada chave vira um arquivo
// (ou um campo no Redis), entao isso cresceria sem limite. O Evolution ja guarda as mensagens
// no banco com o messageSecret, e quando o Baileys nao acha o segredo salvo ele procura pelo
// getMessage. Por isso esse tipo nao e gravado: fica so no cache em memoria do proprio Baileys,
// como era no 7.1.
const NOT_PERSISTED = 'message-secret';

export function withoutMessageSecrets(keys: SignalKeyStore): SignalKeyStore {
  // Sem listIds/list: o Baileys entao nao tenta varrer segredos que nao existem.
  return {
    get: async (type, ids) => {
      if ((type as string) === NOT_PERSISTED) return {};
      return keys.get(type, ids);
    },
    set: async (data: SignalDataSet) => {
      if (!(NOT_PERSISTED in data)) return keys.set(data);
      const rest = { ...data };
      delete rest[NOT_PERSISTED];
      if (Object.keys(rest).length) await keys.set(rest);
    },
    ...(keys.clear ? { clear: () => keys.clear() } : {}),
  };
}
