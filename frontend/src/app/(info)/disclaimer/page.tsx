import type { Metadata } from 'next';
import { detectRequestLocale } from '../../../lib/i18n/server';
import { dictionaries } from '../../../lib/i18n/dictionaries';
import { DisclaimerContent } from '../InfoViews';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await detectRequestLocale();
  return { title: dictionaries[locale].meta.disclaimerTitle };
}

export default function Disclaimer() {
  return <DisclaimerContent />;
}
