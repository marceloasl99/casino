'use client';

import { ShieldCheck, ShieldAlert, Mail, Clock, Cookie } from 'lucide-react';
import { useI18n } from '../../lib/i18n/I18nProvider';

export function DisclaimerContent() {
  const { t } = useI18n();
  const d = t.info.disclaimer;

  return (
    <div className="space-y-4">
      <h1>{d.h1}</h1>
      <p>{d.pIntro}</p>

      <section className="rounded-xl border border-amber-500/45 bg-amber-950/20 p-4 space-y-2.5">
        <h2 className="!mt-0 flex items-center gap-2 text-amber-300">
          <Clock size={18} aria-hidden="true" />
          <span>{d.h2Custody}</span>
        </h2>
        <ul className="list-disc pl-5 space-y-2 text-sm text-[#dce8e0] leading-relaxed">
          {d.coldBullets.map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ul>
      </section>

      <h2>{d.h2Wagering}</h2>
      <p>{d.pWagering}</p>

      <h2>{d.h2Nano}</h2>
      <p>{d.pNano}</p>
    </div>
  );
}

export function LgpdContent() {
  const { t } = useI18n();
  const l = t.info.lgpd;

  return (
    <div className="space-y-4">
      <h1>{l.h1}</h1>
      <p>{l.pLead}</p>

      <h2>{l.h2Controller}</h2>
      <p>{l.pController}</p>

      <h2>{l.h2Data}</h2>
      <ul className="list-disc pl-5 space-y-2 text-sm text-[#cfddd3] leading-relaxed">
        {l.dataItems.map((item, idx) => (
          <li key={idx}>{item}</li>
        ))}
      </ul>

      <h2 className="flex items-center gap-2">
        <Cookie size={18} className="text-[#7afaa1]" aria-hidden="true" />
        <span>{l.h2Cookies}</span>
      </h2>
      <div className="overflow-x-auto rounded-xl border border-emerald-900/70 bg-[#050c09]">
        <table className="w-full text-left text-xs text-[#dce8e0] border-collapse">
          <thead>
            <tr className="border-b border-emerald-900/80 bg-emerald-950/60 text-[#7afaa1]">
              {l.cookieHeaders.map((hdr) => (
                <th key={hdr} scope="col" className="px-3 py-2 font-semibold">{hdr}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-emerald-950/80">
            {l.cookieRows.map((row, rIdx) => (
              <tr key={rIdx}>
                <td className="px-3 py-2 font-mono text-[#7afaa1] whitespace-nowrap">{row[0]}</td>
                <td className="px-3 py-2">{row[1]}</td>
                <td className="px-3 py-2 whitespace-nowrap">{row[2]}</td>
                <td className="px-3 py-2 whitespace-nowrap">{row[3]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>{l.h2Blockchain}</h2>
      <p>{l.pBlockchain}</p>

      <h2>{l.h2Rights}</h2>
      <p>{l.pRights}</p>
      <div className="flex flex-col gap-1.5 text-sm pt-1">
        <a href="https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm" target="_blank" rel="noreferrer">
          {l.lawLinkLabel}
        </a>
        <a href="https://eur-lex.europa.eu/eli/reg/2016/679/oj" target="_blank" rel="noreferrer">
          {l.gdprLinkLabel}
        </a>
      </div>
    </div>
  );
}

export function SuporteContent() {
  const { t } = useI18n();
  const s = t.info.suporte;

  return (
    <div className="space-y-4">
      <h1>{s.h1}</h1>
      <p>{s.pLead}</p>

      <section className="rounded-xl border border-emerald-800/70 bg-[#06120c] p-4 space-y-2">
        <h2 className="!mt-0 flex items-center gap-2 text-[#7afaa1]">
          <ShieldCheck size={18} aria-hidden="true" />
          <span>{s.h2Sla}</span>
        </h2>
        <ul className="list-disc pl-5 space-y-1.5 text-sm text-[#cfddd3] leading-relaxed">
          {s.slaItems.map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ul>
      </section>

      <h2>{s.h2Categories}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {s.categories.map((cat) => {
          const href = `mailto:xcybermatrixcasino@gmail.com?subject=${encodeURIComponent(cat.subject)}&body=${encodeURIComponent(cat.body)}`;
          return (
            <a
              key={cat.title}
              href={href}
              className="focus-ring block rounded-xl border border-emerald-900 bg-[#06100c] p-3.5 !no-underline hover:border-[#00ff41]/70 transition-colors"
            >
              <div className="flex items-center gap-2 font-semibold text-sm text-[#7afaa1]">
                <Mail size={15} aria-hidden="true" />
                <span>{cat.title}</span>
              </div>
              <p className="!my-1.5 !text-xs !text-[#b9cbc0]">{cat.desc}</p>
            </a>
          );
        })}
      </div>

      <h2>{s.h2Checklist}</h2>
      <p>{s.pChecklist}</p>

      <section className="rounded-xl border border-rose-500/45 bg-rose-950/20 p-4 space-y-1.5">
        <h2 className="!mt-0 flex items-center gap-2 text-rose-300 text-sm">
          <ShieldAlert size={17} aria-hidden="true" />
          <span>{s.antiPhishingTitle}</span>
        </h2>
        <p className="!my-0 !text-xs !text-rose-100/90">{s.antiPhishingBody}</p>
      </section>
    </div>
  );
}
