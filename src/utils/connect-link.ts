// Link de conexao do cliente: token assinado por instancia, valido por 24 h.
// Formato do token: "<exp>.<assinatura>", exp em segundos, assinatura = HMAC-SHA256
// de "<instancia>.<exp>" em base64url (22 caracteres). Sem estado no servidor.
import { createHash, createHmac, scryptSync, timingSafeEqual } from 'crypto';

export const CONNECT_LINK_TTL_MS = 24 * 60 * 60 * 1000;

// Chaves publicadas no codigo (.env.example e padrao do env.config.ts):
// com elas o segredo derivado seria publico, entao o link fica desligado.
const PUBLIC_API_KEYS = ['BQYHJGJHJ', '429683C4C977415CAAFCCE10F7D57E11'];
const SECRET_LABEL = 'mkt51-connect-link-v1';
// Quem tem um link pode testar palpites do segredo fora do servidor:
// scrypt deixa cada palpite caro e chave curta desliga o link.
const MIN_SECRET_LENGTH = 16;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };
const derivedSecrets = new Map<string, string>();
const TOKEN_RE = /^(\d{1,12})\.([A-Za-z0-9_-]{22})$/;

const MSG_INVALID = 'Link inválido. Peça um novo à MKT51.';
const MSG_EXPIRED = 'Este link expirou. Peça um novo à MKT51.';
const MSG_LINK_ONLY = 'Acesso só pelo link enviado pela MKT51.';
const MSG_WRONG_PASSWORD = 'Senha incorreta.';

type Env = Record<string, string | undefined>;

export function getConnectLinkSecret(env: Env): string | null {
  // CONNECT_LINK_SECRET definido e curto desliga o link (nao cai para a chave da API).
  const source = env.CONNECT_LINK_SECRET || env.AUTHENTICATION_API_KEY;
  if (!source || source.length < MIN_SECRET_LENGTH) return null;
  if (!env.CONNECT_LINK_SECRET && PUBLIC_API_KEYS.includes(source)) return null;

  let secret = derivedSecrets.get(source);
  if (!secret) {
    secret = scryptSync(source, SECRET_LABEL, 32, SCRYPT_PARAMS).toString('hex');
    derivedSecrets.set(source, secret);
  }
  return secret;
}

function sign(instance: string, exp: number, secret: string): string {
  return createHmac('sha256', secret).update(`${instance}.${exp}`).digest('base64url').slice(0, 22);
}

export function createConnectToken(
  instance: string,
  secret: string,
  now: number = Date.now(),
): { token: string; expiresAt: number } {
  const exp = Math.floor((now + CONNECT_LINK_TTL_MS) / 1000);
  return { token: `${exp}.${sign(instance, exp, secret)}`, expiresAt: exp * 1000 };
}

export function verifyConnectToken(
  instance: string,
  token: unknown,
  secret: string,
  now: number = Date.now(),
): 'ok' | 'invalid' | 'expired' {
  if (typeof token !== 'string') return 'invalid';
  const match = TOKEN_RE.exec(token);
  if (!match) return 'invalid';

  const exp = Number(match[1]);
  const expected = Buffer.from(sign(instance, exp, secret));
  const given = Buffer.from(match[2]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return 'invalid';

  return exp * 1000 <= now ? 'expired' : 'ok';
}

const sha = (v: unknown) =>
  createHash('sha256')
    .update(String(v ?? ''))
    .digest();

// Comparacao em tempo constante de um valor recebido com o esperado.
export function safeEqual(given: unknown, expected: string): boolean {
  return timingSafeEqual(sha(given), sha(expected));
}

export function decideAccess(
  input: { instance: string; token?: unknown; password?: unknown },
  env: Env,
  now: number = Date.now(),
): { ok: true } | { ok: false; error: string; countsAsFailure: boolean } {
  if (input.token) {
    const secret = getConnectLinkSecret(env);
    if (!secret) return { ok: false, error: MSG_INVALID, countsAsFailure: true };
    const result = verifyConnectToken(input.instance, input.token, secret, now);
    if (result === 'ok') return { ok: true };
    // Link vencido mas assinado certo nao e palpite: reabrir nao bloqueia a internet de ninguem.
    if (result === 'expired') return { ok: false, error: MSG_EXPIRED, countsAsFailure: false };
    return { ok: false, error: MSG_INVALID, countsAsFailure: true };
  }

  const password = env.CONNECT_PAGE_PASSWORD;
  if (!password) return { ok: false, error: MSG_LINK_ONLY, countsAsFailure: true };
  if (!safeEqual(input.password, password)) return { ok: false, error: MSG_WRONG_PASSWORD, countsAsFailure: true };
  return { ok: true };
}

const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '');

// Numero para pedir codigo de pareamento. No modo QR nao usa o numero salvo:
// com numero o Baileys pede codigo, atrasa o QR e avisa o celular do cliente.
export function pickStartNumber(mode: unknown, bodyNumber: unknown, savedNumber: unknown): string | null {
  const typed = digits(bodyNumber);
  if (typed) return typed;
  if (mode === 'qr') return null;
  return digits(savedNumber) || null;
}

// Atras do Traefik, sem "trust proxy", req.ip e o IP do proxy para todo mundo.
// O ultimo item do x-forwarded-for e o que o Traefik viu (o primeiro pode ser forjado).
export function clientKey(forwardedFor: string | string[] | undefined, fallback: string): string {
  const header = Array.isArray(forwardedFor) ? forwardedFor.join(',') : forwardedFor || '';
  const last = header
    .split(',')
    .map((ip) => ip.trim())
    .filter(Boolean)
    .pop();
  return last || fallback;
}

export function connectLinkBase(serverUrl: string | undefined, requestBase: string): string {
  const base = (serverUrl || '').trim().replace(/\/+$/, '');
  if (!base || /localhost|127\.0\.0\.1/i.test(base)) return requestBase;
  return base;
}
