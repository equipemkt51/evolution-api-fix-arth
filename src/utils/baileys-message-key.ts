type StoredKey = {
  remoteJid?: string | null;
  remoteJidAlt?: string | null;
  fromMe?: boolean | null;
  id?: string | null;
};

// Tira o numero do aparelho (5522...:12@s.whatsapp.net -> 5522...@s.whatsapp.net).
const plainJid = (jid?: string | null) => (jid ? jid.replace(/:\d+@/, '@') : '');

// Baileys 7.2 usa o getMessage para reenviar uma mensagem a pedido do contato (retry) e para
// achar a mensagem-pai de votos, reacoes e edicoes. A busca no banco e so pelo id, entao aqui
// confere se a mensagem achada e do mesmo lado (fromMe) e da mesma conversa, aceitando a forma
// LID ou numero do contato. Sem isso uma mensagem de outra conversa, ou uma mensagem recebida,
// podia ser reenviada para quem pediu.
export function isSameMessageKey(stored: StoredKey | undefined | null, requested: StoredKey): boolean {
  if (!stored) return false;

  if (typeof requested.fromMe === 'boolean' && Boolean(stored.fromMe) !== requested.fromMe) return false;

  const wanted = [requested.remoteJid, requested.remoteJidAlt].map(plainJid).filter(Boolean);
  if (!wanted.length) return true;

  const have = [stored.remoteJid, stored.remoteJidAlt].map(plainJid).filter(Boolean);
  return have.some((jid) => wanted.includes(jid));
}
