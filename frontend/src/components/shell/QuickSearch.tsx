'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { gameById, getTables } from '../../lib/catalog';
import { useI18n } from '../../lib/i18n/I18nProvider';
import sounds from '../../lib/sound';

export default function QuickSearch() {
  const router = useRouter();
  const { locale, t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);

  const pages = useMemo(() => [
    { href: '/lobby', name: t.shell.navLobby, hint: t.shell.qsLobbyHint },
    { href: '/wallet', name: t.shell.navWallet, hint: t.shell.qsWalletHint },
    { href: '/history', name: t.shell.navHistory, hint: t.shell.qsHistoryHint },
    { href: '/ranking', name: t.shell.navRanking, hint: t.shell.qsRankingHint },
    { href: '/suporte', name: t.shell.support, hint: t.shell.qsSupportHint },
  ], [t]);

  const entries = useMemo(() => [
    ...getTables(locale).map((table) => ({ href: table.href, name: table.name, hint: `${gameById(table.game, locale)!.name} · ${table.blurb}`, art: `${table.art}-sm.webp` })),
    ...pages.map((page) => ({ ...page, art: '' })),
  ], [locale, pages]);

  const cmpLoc = locale === 'pt-BR' ? 'pt-BR' : 'en-US';
  const needle = query.trim().toLocaleLowerCase(cmpLoc);
  const results = entries.filter((entry) => `${entry.name} ${entry.hint}`.toLocaleLowerCase(cmpLoc).includes(needle)).slice(0, 8);

  useEffect(() => {
    const open = () => {
      if (dialog.current?.open) return;
      setQuery('');
      setSelected(0);
      dialog.current?.showModal();
      sounds.playClick(900);
      requestAnimationFrame(() => input.current?.focus());
    };
    const onKey = (event: KeyboardEvent) => {
      const typing = event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]');
      if ((event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey)) || (event.key === '/' && !typing && !event.ctrlKey && !event.metaKey)) {
        event.preventDefault();
        open();
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('matrix:quick-search', open);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('matrix:quick-search', open);
    };
  }, []);

  function go(href: string) {
    dialog.current?.close();
    router.push(href);
  }

  return (
    <dialog ref={dialog} className="quick-search" aria-label={t.shell.quickSearchAria}
      onClick={(event) => { if (event.target === dialog.current) dialog.current?.close(); }}>
      <form method="dialog" onSubmit={(event) => { event.preventDefault(); if (results[selected]) go(results[selected].href); }}>
        <label className="quick-search-field">
          <Search size={18} aria-hidden="true" />
          <span className="sr-only">{t.shell.quickSearchPrompt}</span>
          <input ref={input} value={query} type="search" placeholder={t.shell.quickSearchPrompt} autoComplete="off"
            role="combobox" aria-expanded="true" aria-controls="quick-search-results"
            aria-activedescendant={results[selected] ? `quick-search-${selected}` : undefined}
            onChange={(event) => { setQuery(event.target.value); setSelected(0); }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') { event.preventDefault(); setSelected((value) => Math.min(results.length - 1, value + 1)); }
              if (event.key === 'ArrowUp') { event.preventDefault(); setSelected((value) => Math.max(0, value - 1)); }
            }} />
          <kbd>Esc</kbd>
        </label>
        <ul id="quick-search-results" role="listbox" aria-label={t.shell.quickSearchResultsAria}>
          {results.map((entry, index) => (
            <li key={entry.href} id={`quick-search-${index}`} role="option" aria-selected={index === selected}
              onMouseEnter={() => setSelected(index)} onClick={() => go(entry.href)}>
              {entry.art ? <img src={entry.art} width="48" height="36" alt="" loading="lazy" /> : <span className="quick-search-page" aria-hidden="true" />}
              <span><strong>{entry.name}</strong><small>{entry.hint}</small></span>
            </li>
          ))}
          {results.length === 0 && <li className="quick-search-empty">{t.shell.quickSearchEmpty}</li>}
        </ul>
      </form>
    </dialog>
  );
}
