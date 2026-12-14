import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { isSameMessageKey } from '../src/utils/baileys-message-key';

const PN = '5522999990000@s.whatsapp.net';
const LID = '123456789012345@lid';

describe('getMessage pedido pelo Baileys', () => {
  test('mesma conversa e mesmo lado: aceita', () => {
    assert.equal(isSameMessageKey({ remoteJid: PN, fromMe: true, id: 'A' }, { remoteJid: PN, fromMe: true, id: 'A' }), true);
  });

  test('fromMe diferente: recusa (nao reenvia mensagem recebida)', () => {
    assert.equal(isSameMessageKey({ remoteJid: PN, fromMe: false, id: 'A' }, { remoteJid: PN, fromMe: true, id: 'A' }), false);
  });

  test('fromMe ausente no banco conta como false', () => {
    assert.equal(isSameMessageKey({ remoteJid: PN, id: 'A' }, { remoteJid: PN, fromMe: false, id: 'A' }), true);
    assert.equal(isSameMessageKey({ remoteJid: PN, id: 'A' }, { remoteJid: PN, fromMe: true, id: 'A' }), false);
  });

  test('conversa diferente: recusa (nao manda mensagem de um chat para outro contato)', () => {
    assert.equal(
      isSameMessageKey({ remoteJid: PN, fromMe: true, id: 'A' }, { remoteJid: '5522888880000@s.whatsapp.net', fromMe: true, id: 'A' }),
      false,
    );
  });

  test('aceita a forma LID quando o banco guardou o numero e o LID em remoteJidAlt', () => {
    assert.equal(
      isSameMessageKey({ remoteJid: PN, remoteJidAlt: LID, fromMe: true, id: 'A' }, { remoteJid: LID, fromMe: true, id: 'A' }),
      true,
    );
  });

  test('aceita quando o pedido traz a forma alternativa', () => {
    assert.equal(
      isSameMessageKey({ remoteJid: PN, fromMe: true, id: 'A' }, { remoteJid: LID, remoteJidAlt: PN, fromMe: true, id: 'A' } as any),
      true,
    );
  });

  test('ignora o numero do aparelho no jid', () => {
    assert.equal(
      isSameMessageKey({ remoteJid: PN, fromMe: true, id: 'A' }, { remoteJid: '5522999990000:12@s.whatsapp.net', fromMe: true, id: 'A' }),
      true,
    );
  });

  test('pedido sem conversa: confere so o lado', () => {
    assert.equal(isSameMessageKey({ remoteJid: PN, fromMe: true, id: 'A' }, { fromMe: true, id: 'A' }), true);
  });

  test('grupo: mesma conversa aceita, outro grupo recusa', () => {
    const g = '120363000000000000@g.us';
    assert.equal(isSameMessageKey({ remoteJid: g, fromMe: true, id: 'A' }, { remoteJid: g, fromMe: true, id: 'A' }), true);
    assert.equal(
      isSameMessageKey({ remoteJid: g, fromMe: true, id: 'A' }, { remoteJid: '120363111111111111@g.us', fromMe: true, id: 'A' }),
      false,
    );
  });

  test('chave salva vazia: recusa', () => {
    assert.equal(isSameMessageKey(undefined, { remoteJid: PN, fromMe: true, id: 'A' }), false);
  });
});
