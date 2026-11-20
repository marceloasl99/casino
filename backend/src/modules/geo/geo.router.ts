import { Router, Request, Response } from 'express';
import geoip from 'geoip-lite';

/** Countries where Portuguese is an official language: only these auto-default to pt-BR when no cookie is set. */
export const LUSOPHONE_COUNTRIES = new Set(['BR', 'PT', 'AO', 'MZ', 'CV', 'GW', 'ST', 'TL', 'GQ']);

function cleanIp(raw: string): string {
  const first = raw.split(',')[0].trim();
  if (!first) return '';
  if (first.startsWith('::ffff:')) return first.slice(7);
  return first;
}

function isPrivateOrLoopback(ip: string): boolean {
  if (!ip) return true;
  if (ip === '127.0.0.1' || ip === '::1' || ip === '0.0.0.0') return true;
  if (ip.startsWith('10.') || ip.startsWith('192.168.') || ip.startsWith('169.254.')) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return true;
  if (/^(fc|fd|fe80)/i.test(ip)) return true;
  return false;
}

function isLoopbackSocket(addr: string | undefined): boolean {
  if (!addr) return false;
  const cleaned = cleanIp(addr);
  return cleaned === '127.0.0.1' || cleaned === '::1';
}

const router = Router();

/**
 * Resolves default site language ('en' default, 'pt-BR' strictly for Lusophone country IPs).
 * Never inspects Accept-Language so non-Lusophone visitors always receive English by default.
 */
router.get('/locale', (req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store');

  const allowQueryIp = isLoopbackSocket(req.socket.remoteAddress) && (!req.headers['x-forwarded-for'] || isLoopbackSocket(String(req.headers['x-forwarded-for'])));
  const queryIp = allowQueryIp && typeof req.query.ip === 'string' ? cleanIp(req.query.ip) : '';

  if (!queryIp) {
    const headerCountry = String(
      req.headers['cf-ipcountry']
      || req.headers['x-country-code']
      || req.headers['x-geoip-country']
      || req.headers['x-vercel-ip-country']
      || '',
    ).trim().toUpperCase();

    if (/^[A-Z]{2}$/.test(headerCountry) && headerCountry !== 'XX' && headerCountry !== 'T1') {
      const isLusophone = LUSOPHONE_COUNTRIES.has(headerCountry);
      return res.json({
        country: headerCountry,
        isLusophone,
        locale: isLusophone ? 'pt-BR' : 'en',
        source: 'header',
      });
    }
  }

  const candidateIp = queryIp || cleanIp(String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || req.ip || ''));
  if (!candidateIp || isPrivateOrLoopback(candidateIp)) {
    return res.json({ country: null, isLusophone: false, locale: 'en', source: 'default' });
  }

  const looked = geoip.lookup(candidateIp);
  const country = looked?.country?.toUpperCase() || null;
  const isLusophone = country ? LUSOPHONE_COUNTRIES.has(country) : false;

  return res.json({
    country,
    isLusophone,
    locale: isLusophone ? 'pt-BR' : 'en',
    source: country ? 'geoip' : 'default',
  });
});

export default router;
