import { instanceController, waMonitor } from '@api/server.module';
import {
  clientKey,
  connectLinkBase,
  createConnectToken,
  decideAccess,
  getConnectLinkSecret,
  pickStartNumber,
  safeEqual,
} from '@utils/connect-link';
import { NextFunction, Request, Response, Router } from 'express';
import path from 'path';

const MAX_FAILS = 8;
const BLOCK_MS = 10 * 60 * 1000;
const MAX_TRACKED_IPS = 5000;

const fails = new Map<string, { count: number; until: number }>();

function ipOf(req: Request) {
  return clientKey(req.headers['x-forwarded-for'], req.ip || req.socket.remoteAddress || 'unknown');
}

function isBlocked(ip: string) {
  const entry = fails.get(ip);
  return !!entry && entry.until > Date.now() && entry.count >= MAX_FAILS;
}

function registerFail(ip: string) {
  const now = Date.now();
  if (fails.size >= MAX_TRACKED_IPS) {
    for (const [key, entry] of fails) if (entry.until <= now) fails.delete(key);
  }
  const entry = fails.get(ip);
  const count = entry && entry.until > now ? entry.count + 1 : 1;
  fails.set(ip, { count, until: now + BLOCK_MS });
}

const tooMany = (res: Response) => res.status(429).json({ error: 'Muitas tentativas. Aguarde alguns minutos.' });

// Nome exato primeiro (existe instancia com espaco no fim), depois aparado.
function resolveInstanceName(raw: string) {
  if (waMonitor.waInstances[raw]) return raw;
  const trimmed = raw.trim();
  if (waMonitor.waInstances[trimmed]) return trimmed;
  return raw;
}

function checkAccess(req: Request, res: Response, next: NextFunction) {
  const ip = ipOf(req);
  if (isBlocked(ip)) return tooMany(res);

  const instance = resolveInstanceName(String(req.body?.instance ?? ''));
  const decision = decideAccess({ instance, token: req.body?.t, password: req.body?.password }, process.env);
  if (decision.ok === false) {
    if (decision.countsAsFailure) registerFail(ip);
    return res.status(401).json({ error: decision.error });
  }

  fails.delete(ip);
  next();
}

function getInstance(req: Request, res: Response) {
  const name = resolveInstanceName(String(req.body?.instance ?? ''));
  const instance = name ? waMonitor.waInstances[name] : undefined;
  if (!instance) {
    res.status(404).json({ error: 'Instância não encontrada.' });
    return null;
  }
  return { name, instance };
}

function payload(instance: any) {
  const state = instance?.connectionStatus?.state ?? 'close';
  const qr = state === 'connecting' ? instance.qrCode : undefined;
  return {
    state,
    hasNumber: !!String(instance?.number ?? '').replace(/\D/g, ''),
    number: state === 'open' ? String(instance.wuid ?? '').split('@')[0] : undefined,
    pairingCode: qr?.pairingCode ?? null,
    qrcode: qr?.base64 ?? null,
  };
}

export class ConnectRouter {
  public readonly router: Router = Router();

  constructor() {
    this.router.get('/', (req, res) => {
      res.set('Cache-Control', 'no-store');
      res.sendFile(path.join(process.cwd(), 'public', 'connect.html'));
    });

    // Link do cliente: so com a chave global (a mesma que o Manager guarda).
    this.router.post('/api/link', (req, res) => {
      const ip = ipOf(req);
      if (isBlocked(ip)) return tooMany(res);

      const apiKey = process.env.AUTHENTICATION_API_KEY;
      if (!apiKey || !safeEqual(req.get('apikey'), apiKey)) {
        registerFail(ip);
        return res.status(401).json({ error: 'Chave inválida.' });
      }

      const secret = getConnectLinkSecret(process.env);
      if (!secret) return res.status(503).json({ error: 'Links de conexão desativados neste servidor.' });

      const found = getInstance(req, res);
      if (!found) return;

      const { token, expiresAt } = createConnectToken(found.name, secret);
      const proto = String(req.get('x-forwarded-proto') || req.protocol)
        .split(',')[0]
        .trim();
      const base = connectLinkBase(process.env.SERVER_URL, `${proto}://${req.get('host')}`);
      res.set('Cache-Control', 'no-store');
      res.json({ url: `${base}/connect?instance=${encodeURIComponent(found.name)}&t=${token}`, expiresAt });
    });

    this.router.post('/api/status', checkAccess, (req, res) => {
      const found = getInstance(req, res);
      if (!found) return;
      res.json(payload(found.instance));
    });

    this.router.post('/api/start', checkAccess, async (req, res) => {
      const found = getInstance(req, res);
      if (!found) return;
      const { name, instance } = found;

      try {
        const mode = req.body?.mode;
        const number = pickStartNumber(mode, req.body?.number, instance?.number);
        const state = instance?.connectionStatus?.state;

        if (state === 'open') return res.json(payload(instance));

        if (state === 'connecting') {
          // Already showing a QR: restart the socket if a pairing code was requested now.
          if (number && !instance.qrCode?.pairingCode) {
            instance.phoneNumber = number;
            instance.client?.ws?.close();
            await new Promise((r) => setTimeout(r, 3000));
          }
        } else {
          // So QR: esquece o numero de um pedido de codigo anterior (fica na memoria da instancia).
          if (mode === 'qr' && !number) instance.phoneNumber = null;
          await instanceController.connectToWhatsapp({ instanceName: name, number });
        }

        res.json(payload(instance));
      } catch (error) {
        res.status(500).json({ error: String(error?.message ?? error) });
      }
    });
  }
}
