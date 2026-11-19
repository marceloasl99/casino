import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { getAddress } from 'ethers';
import { SiweMessage } from 'siwe';
import redis from '../../utils/redis';
import { AuthService } from './auth.service';

function configuredOrigin() {
  if (!process.env.WEB3_ORIGIN) return null;
  const url = new URL(process.env.WEB3_ORIGIN);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('WEB3_ORIGIN must be an HTTPS origin.');
  }
  return url;
}

const origin = configuredOrigin();
const router = Router();
const ttl = 300;

router.get('/config', (_req, res) => res.json({ enabled: origin !== null }));
router.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!origin) return res.status(503).json({ error: 'Login por carteira indisponível.' });
  return next();
});

router.get('/nonce', async (req, res) => {
  const chainId = req.query.chainId === undefined ? 1 : Number(req.query.chainId);
  if (typeof req.query.address !== 'string' || ![1, 137].includes(chainId)) {
    return res.status(400).json({ error: 'Escolha uma carteira Ethereum ou Polygon.' });
  }
  let address: string;
  try {
    address = getAddress(req.query.address);
  } catch {
    return res.status(400).json({ error: 'Endereço de carteira inválido.' });
  }
  const site = origin!;
  const nonce = randomBytes(16).toString('hex');
  const issued = new Date();
  const message = new SiweMessage({
    domain: site.host,
    scheme: 'https',
    uri: site.origin,
    address,
    chainId,
    nonce,
    version: '1',
    issuedAt: issued.toISOString(),
    expirationTime: new Date(issued.getTime() + ttl * 1000).toISOString(),
  }).prepareMessage();

  try {
    const created = await redis.set(`siwe:${nonce}`, message, 'EX', ttl, 'NX');
    if (created !== 'OK') throw new Error('Nonce already in use');
    return res.json({ nonce, message });
  } catch {
    return res.status(503).json({ error: 'Desafio indisponível. Tente novamente.' });
  }
});

router.post('/verify', async (req, res) => {
  const site = origin!;
  if (req.get('origin') !== site.origin) return res.status(403).json({ error: 'Origem de autenticação inválida.' });
  const { nonce, signature } = req.body || {};
  if (typeof nonce !== 'string' || !/^[0-9a-f]{32}$/.test(nonce)
    || typeof signature !== 'string' || !/^0x(?:[0-9a-f]{128}|[0-9a-f]{130})$/i.test(signature)) {
    return res.status(400).json({ error: 'Desafio ou assinatura inválidos.' });
  }

  try {
    const key = `siwe:${nonce}`;
    const stored = await redis.get(key);
    if (!stored) return res.status(401).json({ error: 'Desafio expirado ou já usado.' });
    const challenge = new SiweMessage(stored);
    const checked = await challenge.verify({ signature, domain: site.host, nonce }, { suppressExceptions: true })
      .catch(() => null);
    if (!checked?.success) return res.status(401).json({ error: 'Assinatura da carteira inválida.' });

    // DEL is atomic. Only the first valid verification can issue a session.
    if (await redis.del(key) !== 1) return res.status(401).json({ error: 'Desafio expirado ou já usado.' });
    return res.json(await AuthService.loginWithVerifiedAddress(challenge.address.toLowerCase()));
  } catch {
    return res.status(503).json({ error: 'Não foi possível autenticar a carteira agora.' });
  }
});

export default router;
