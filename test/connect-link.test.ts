import { scryptSync } from 'node:crypto';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  clientKey,
  CONNECT_LINK_TTL_MS,
  connectLinkBase,
  createConnectToken,
  decideAccess,
  getConnectLinkSecret,
  pickStartNumber,
  verifyConnectToken,
} from '../src/utils/connect-link';

const S = 'segredo-teste';
const KEY = 'chave-de-teste-com-32-caracteres';
const NOW = 1_800_000_000_000;

describe('token do link', () => {
  test('aceita link válido', () => {
    const { token } = createConnectToken('Loja', S, NOW);
    assert.equal(verifyConnectToken('Loja', token, S, NOW), 'ok');
  });

  test('vale 24 horas', () => {
    const { expiresAt } = createConnectToken('Loja', S, NOW);
    assert.equal(CONNECT_LINK_TTL_MS, 24 * 60 * 60 * 1000);
    assert.ok(expiresAt - NOW >= CONNECT_LINK_TTL_MS - 1000);
    assert.ok(expiresAt - NOW <= CONNECT_LINK_TTL_MS);
  });

  test('recusa assinatura alterada', () => {
    const { token } = createConnectToken('Loja', S, NOW);
    const last = token.slice(-1);
    const tampered = token.slice(0, -1) + (last === 'A' ? 'B' : 'A');
    assert.equal(verifyConnectToken('Loja', tampered, S, NOW), 'invalid');
  });

  test('recusa outra instância', () => {
    const { token } = createConnectToken('Loja', S, NOW);
    assert.equal(verifyConnectToken('Loja2', token, S, NOW), 'invalid');
  });

  test('recusa exp alterado', () => {
    const { token } = createConnectToken('Loja', S, NOW);
    const [exp, sig] = token.split('.');
    assert.equal(verifyConnectToken('Loja', `${Number(exp) + 3600}.${sig}`, S, NOW), 'invalid');
  });

  test('recusa link vencido', () => {
    const { token, expiresAt } = createConnectToken('Loja', S, NOW);
    assert.equal(verifyConnectToken('Loja', token, S, expiresAt + 1), 'expired');
  });

  test('recusa formato quebrado sem lançar erro', () => {
    for (const bad of ['', 'abc', undefined, 123, null, '1.2']) {
      assert.equal(verifyConnectToken('Loja', bad, S, NOW), 'invalid');
    }
  });

  test('recusa link assinado com outro segredo', () => {
    const { token } = createConnectToken('Loja', 'outro', NOW);
    assert.equal(verifyConnectToken('Loja', token, S, NOW), 'invalid');
  });

  test('nome com espaço no fim e acento', () => {
    const { token } = createConnectToken('Agente IA ', S, NOW);
    assert.equal(verifyConnectToken('Agente IA ', token, S, NOW), 'ok');
    assert.equal(verifyConnectToken('Agente IA', token, S, NOW), 'invalid');
    const acento = createConnectToken('Clínica São José', S, NOW).token;
    assert.equal(verifyConnectToken('Clínica São José', acento, S, NOW), 'ok');
  });
});

describe('segredo do link', () => {
  const OTHER = 'outra-chave-longa-para-o-segredo';

  test('CONNECT_LINK_SECRET ganha da chave da API', () => {
    const both = getConnectLinkSecret({ CONNECT_LINK_SECRET: OTHER, AUTHENTICATION_API_KEY: KEY });
    assert.equal(both, getConnectLinkSecret({ CONNECT_LINK_SECRET: OTHER }));
    assert.notEqual(both, getConnectLinkSecret({ AUTHENTICATION_API_KEY: KEY }));
  });

  test('deriva com scrypt, caro de adivinhar fora do servidor', () => {
    const secret = getConnectLinkSecret({ AUTHENTICATION_API_KEY: KEY });
    const expected = scryptSync(KEY, 'mkt51-connect-link-v1', 32, { N: 16384, r: 8, p: 1 }).toString('hex');
    assert.equal(secret, expected);
    assert.notEqual(secret, KEY);
  });

  test('chave curta desliga o link', () => {
    assert.equal(getConnectLinkSecret({ AUTHENTICATION_API_KEY: 'abc' }), null);
    assert.equal(getConnectLinkSecret({ AUTHENTICATION_API_KEY: 'a'.repeat(15) }), null);
    assert.match(getConnectLinkSecret({ AUTHENTICATION_API_KEY: 'a'.repeat(16) }), /^[0-9a-f]{64}$/);
  });

  test('CONNECT_LINK_SECRET curto desliga mesmo com chave boa', () => {
    assert.equal(getConnectLinkSecret({ CONNECT_LINK_SECRET: 'curto', AUTHENTICATION_API_KEY: KEY }), null);
  });

  test('chaves públicas ou ausentes desligam o link', () => {
    for (const key of ['BQYHJGJHJ', '429683C4C977415CAAFCCE10F7D57E11', '', undefined]) {
      assert.equal(getConnectLinkSecret({ AUTHENTICATION_API_KEY: key }), null);
    }
    assert.equal(getConnectLinkSecret({}), null);
  });
});

describe('decisão de acesso', () => {
  const env = { AUTHENTICATION_API_KEY: KEY };
  const secret = getConnectLinkSecret(env);

  test('link válido entra', () => {
    const { token } = createConnectToken('Loja', secret, NOW);
    assert.deepEqual(decideAccess({ instance: 'Loja', token }, env, NOW), { ok: true });
  });

  test('link vencido avisa para pedir outro', () => {
    const { token, expiresAt } = createConnectToken('Loja', secret, NOW);
    assert.deepEqual(decideAccess({ instance: 'Loja', token }, env, expiresAt + 1), {
      ok: false,
      error: 'Este link expirou. Peça um novo à MKT51.',
      countsAsFailure: false,
    });
  });

  test('senha padrão antiga não entra mais', () => {
    assert.deepEqual(decideAccess({ instance: 'Loja', password: 'Scale@2026' }, env, NOW), {
      ok: false,
      error: 'Acesso só pelo link enviado pela MKT51.',
      countsAsFailure: true,
    });
  });

  test('senha da variável CONNECT_PAGE_PASSWORD ainda funciona', () => {
    const withPassword = { CONNECT_PAGE_PASSWORD: 'x' };
    assert.deepEqual(decideAccess({ instance: 'Loja', password: 'x' }, withPassword, NOW), { ok: true });
    assert.deepEqual(decideAccess({ instance: 'Loja', password: 'y' }, withPassword, NOW), {
      ok: false,
      error: 'Senha incorreta.',
      countsAsFailure: true,
    });
  });

  test('link sem segredo configurado é inválido', () => {
    const { token } = createConnectToken('Loja', secret, NOW);
    assert.deepEqual(decideAccess({ instance: 'Loja', token }, {}, NOW), {
      ok: false,
      error: 'Link inválido. Peça um novo à MKT51.',
      countsAsFailure: true,
    });
  });

  test('link adulterado conta como tentativa errada', () => {
    const { token } = createConnectToken('Loja', secret, NOW);
    assert.deepEqual(decideAccess({ instance: 'Outra', token }, env, NOW), {
      ok: false,
      error: 'Link inválido. Peça um novo à MKT51.',
      countsAsFailure: true,
    });
  });
});

describe('número usado para conectar', () => {
  test('QR não usa o número salvo (não pede código de pareamento)', () => {
    assert.equal(pickStartNumber('qr', '', '5522999999999'), null);
  });

  test('código usa o número digitado', () => {
    assert.equal(pickStartNumber('code', '(22) 98888-7777', '5522999999999'), '22988887777');
  });

  test('código sem número digitado usa o salvo', () => {
    assert.equal(pickStartNumber('code', '', '+55 22 99999-9999'), '5522999999999');
  });

  test('sem número nenhum fica null', () => {
    assert.equal(pickStartNumber('code', '', ''), null);
    assert.equal(pickStartNumber('qr', undefined, undefined), null);
  });

  test('pedido sem modo segue como antes (código)', () => {
    assert.equal(pickStartNumber(undefined, '', '5522999999999'), '5522999999999');
  });
});

describe('IP do limite de tentativas', () => {
  test('usa o último IP do x-forwarded-for, posto pelo Traefik', () => {
    assert.equal(clientKey('1.1.1.1, 200.10.20.30', '10.0.0.5'), '200.10.20.30');
    assert.equal(clientKey(['9.9.9.9', '200.10.20.30'], '10.0.0.5'), '200.10.20.30');
  });

  test('sem x-forwarded-for usa o IP da conexão', () => {
    assert.equal(clientKey(undefined, '10.0.0.5'), '10.0.0.5');
    assert.equal(clientKey(' ', '10.0.0.5'), '10.0.0.5');
  });
});

describe('endereço do link', () => {
  test('usa SERVER_URL sem barra no fim', () => {
    assert.equal(connectLinkBase('https://api2.x.com/', 'http://h'), 'https://api2.x.com');
  });

  test('ignora SERVER_URL de exemplo com localhost', () => {
    assert.equal(connectLinkBase('http://localhost:8080', 'https://h'), 'https://h');
    assert.equal(connectLinkBase('http://127.0.0.1:8080', 'https://h'), 'https://h');
  });

  test('usa o endereço da requisição sem SERVER_URL', () => {
    assert.equal(connectLinkBase(undefined, 'https://h'), 'https://h');
    assert.equal(connectLinkBase('', 'https://h'), 'https://h');
  });
});
