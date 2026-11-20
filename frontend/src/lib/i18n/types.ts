export type Locale = 'en' | 'pt-BR';

export const DEFAULT_LOCALE: Locale = 'en';
export const LANG_COOKIE = 'xcm_lang';

/** ISO 3166-1 alpha-2 country codes where Portuguese is an official/primary language. */
export const LUSOPHONE_COUNTRIES = new Set([
  'BR', // Brazil
  'PT', // Portugal
  'AO', // Angola
  'MZ', // Mozambique
  'CV', // Cabo Verde
  'GW', // Guinea-Bissau
  'ST', // Sao Tome and Principe
  'TL', // Timor-Leste
  'GQ', // Equatorial Guinea
]);

export function normalizeLocale(raw: unknown): Locale | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim().toLowerCase();
  if (v === 'pt-br' || v === 'pt_br' || v === 'pt') return 'pt-BR';
  if (v === 'en' || v === 'en-us' || v === 'en-gb') return 'en';
  return null;
}

export function isLusophoneCountry(code: unknown): boolean {
  if (typeof code !== 'string') return false;
  return LUSOPHONE_COUNTRIES.has(code.trim().toUpperCase());
}
