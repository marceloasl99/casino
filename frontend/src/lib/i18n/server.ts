import { cookies, headers } from 'next/headers';
import { DEFAULT_LOCALE, LANG_COOKIE, Locale, isLusophoneCountry, normalizeLocale } from './types';

interface CacheEntry {
  locale: Locale;
  expiresAt: number;
}

const IP_CACHE = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 2000;

function stripIp(raw: string): string {
  let ip = raw.trim();
  if (!ip) return '';
  if (ip.startsWith('[')) {
    const end = ip.indexOf(']');
    if (end > 0) ip = ip.slice(1, end);
  }
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx > 0) ip = ip.slice(0, zoneIdx);
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  // Strip IPv4 port suffix (a.b.c.d:port)
  const ipv4Port = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(ip);
  if (ipv4Port) ip = ipv4Port[1];
  return ip;
}

function isPrivateOrLoopback(ip: string): boolean {
  if (!ip) return true;
  if (ip === '127.0.0.1' || ip === '::1' || ip === 'localhost') return true;
  if (ip.startsWith('127.') || ip.startsWith('10.') || ip.startsWith('192.168.') || ip.startsWith('169.254.')) return true;
  const m172 = /^172\.(\d{1,3})\./.exec(ip);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  const lower = ip.toLowerCase();
  if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')) return true;
  return false;
}

function extractClientIp(hdrs: Headers): string {
  const candidates: string[] = [];
  const xff = hdrs.get('x-forwarded-for');
  if (xff) {
    for (const part of xff.split(',')) candidates.push(stripIp(part));
  }
  const realIp = hdrs.get('x-real-ip');
  if (realIp) candidates.push(stripIp(realIp));
  const cfIp = hdrs.get('cf-connecting-ip');
  if (cfIp) candidates.push(stripIp(cfIp));

  for (const ip of candidates) {
    if (ip && !isPrivateOrLoopback(ip)) return ip;
  }
  return '';
}

function getCached(ip: string): Locale | null {
  const entry = IP_CACHE.get(ip);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    IP_CACHE.delete(ip);
    return null;
  }
  return entry.locale;
}

function setCached(ip: string, locale: Locale) {
  if (IP_CACHE.size >= CACHE_MAX) {
    const firstKey = IP_CACHE.keys().next().value;
    if (firstKey) IP_CACHE.delete(firstKey);
  }
  IP_CACHE.set(ip, { locale, expiresAt: Date.now() + CACHE_TTL_MS });
}

function backendOrigins(): string[] {
  const list = [
    process.env.MATRIX_API_ORIGIN,
    'http://127.0.0.1:13001',
    'http://127.0.0.1:3001',
  ].filter((v): v is string => Boolean(v && v.trim()));
  return Array.from(new Set(list.map((u) => u.replace(/\/$/, ''))));
}

/**
 * Resolves initial request locale on the server:
 * 1. Explicit `xcm_lang` cookie wins (supports user forcing either `en` or `pt-BR`).
 * 2. Edge/proxy country headers (`cf-ipcountry`, `x-vercel-ip-country`, `x-country-code`, `x-geoip-country`).
 * 3. Offline GeoIP lookup via backend `/api/geo/locale?ip=...` for public client IPs.
 * 4. Default `'en'` (never inspects `Accept-Language`).
 */
export async function detectRequestLocale(): Promise<Locale> {
  try {
    const cookieStore = await cookies();
    const fromCookie = normalizeLocale(cookieStore.get(LANG_COOKIE)?.value);
    if (fromCookie) return fromCookie;

    const hdrs = await headers();
    const headerCountry =
      hdrs.get('cf-ipcountry') ||
      hdrs.get('x-vercel-ip-country') ||
      hdrs.get('x-country-code') ||
      hdrs.get('x-geoip-country');

    if (headerCountry) {
      const code = headerCountry.trim().toUpperCase();
      if (/^[A-Z]{2}$/.test(code) && code !== 'XX' && code !== 'T1') {
        return isLusophoneCountry(code) ? 'pt-BR' : 'en';
      }
    }

    const clientIp = extractClientIp(hdrs);
    if (!clientIp) return DEFAULT_LOCALE;

    const cached = getCached(clientIp);
    if (cached) return cached;

    for (const origin of backendOrigins()) {
      try {
        const res = await fetch(`${origin}/api/geo/locale?ip=${encodeURIComponent(clientIp)}`, {
          cache: 'no-store',
          signal: AbortSignal.timeout(500),
        });
        if (!res.ok) continue;
        const data = (await res.json()) as { locale?: unknown; isLusophone?: boolean; country?: unknown };
        const resolved: Locale =
          normalizeLocale(data.locale) ?? (data.isLusophone || isLusophoneCountry(data.country) ? 'pt-BR' : 'en');
        setCached(clientIp, resolved);
        return resolved;
      } catch {
        // Try next backend origin
      }
    }
  } catch {
    // Static build or missing request context falls back to English default
  }

  return DEFAULT_LOCALE;
}
