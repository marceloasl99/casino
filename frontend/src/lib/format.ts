import { getClientLocale } from './i18n/client-locale';
import type { Locale } from './i18n/types';

const creditsEn = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signedCreditsEn = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero',
});

const creditsPt = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signedCreditsPt = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero',
});

export function formatMxc(cents: number, signed = false, locale?: Locale) {
  const active = locale ?? getClientLocale();
  const formatter = active === 'pt-BR'
    ? (signed ? signedCreditsPt : creditsPt)
    : (signed ? signedCreditsEn : creditsEn);
  return `${formatter.format(cents / 100)} MXC`;
}
