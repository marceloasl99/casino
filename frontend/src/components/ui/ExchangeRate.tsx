'use client';

import { useI18n } from '../../lib/i18n/I18nProvider';

export default function ExchangeRate() {
  const { formatNumber } = useI18n();
  return <strong className="tabular-nums">1 XNO = {formatNumber(1000)} MXC</strong>;
}
