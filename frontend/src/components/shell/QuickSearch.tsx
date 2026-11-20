'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { gameById, tables } from '../../lib/catalog';
import sounds from '../../lib/sound';

const pages = [
  { href: '/lobby', name: 'Lobby', hint: 'Todas as mesas' },
  { href: '/wallet', name: 'Carteira', hint: 'Saldo, depósito e saque' },
  { href: '/history', name: 'Histórico', hint: 'Rodadas, extrato e verificação' },
  { href: '/ranking', name: 'Ranking', hint: 'Maiores prêmios e multiplicadores' },
  { href: '/suporte', name: 'Suporte', hint: 'Atendimento' },
];

/** Busca rápida: Ctrl+K, ⌘K ou "/" abre; setas escolhem; Enter vai. */
export default function QuickSearch() {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);

  const entries = useMemo(() => [
    ...tables.map((table) => ({ href: table.href, name: table.name, hint: `${gameById(table.game)!.name} · ${table.blurb}`, art: `${table.art}-sm.webp` })),
    ...pages.map((page) => ({ ...page, art: '' })),
  ], []);
  const needle = query.trim().toLocaleLowerCase('pt-BR');
  const results = entries.filter((entry) => `${entry.name} ${entry.hint}`.toLocaleLowerCase('pt-BR').includes(needle)).slice(0, 8);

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
    <dialog ref={dialog} className="quick-search" aria-label="Busca rápida"
      onClick={(event) => { if (event.target === dialog.current) dialog.current?.close(); }}>
      <form method="dialog" onSubmit={(event) => { event.preventDefault(); if (results[selected]) go(results[selected].href); }}>
        <label className="quick-search-field">
          <Search size={18} aria-hidden="true" />
          <span className="sr-only">Ir para mesa ou página</span>
          <input ref={input} value={query} type="search" placeholder="Ir para mesa ou página" autoComplete="off"
            role="combobox" aria-expanded="true" aria-controls="quick-search-results"
            aria-activedescendant={results[selected] ? `quick-search-${selected}` : undefined}
            onChange={(event) => { setQuery(event.target.value); setSelected(0); }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') { event.preventDefault(); setSelected((value) => Math.min(results.length - 1, value + 1)); }
              if (event.key === 'ArrowUp') { event.preventDefault(); setSelected((value) => Math.max(0, value - 1)); }
            }} />
          <kbd>Esc</kbd>
        </label>
        <ul id="quick-search-results" role="listbox" aria-label="Resultados">
          {results.map((entry, index) => (
            <li key={entry.href} id={`quick-search-${index}`} role="option" aria-selected={index === selected}
              onMouseEnter={() => setSelected(index)} onClick={() => go(entry.href)}>
              {entry.art ? <img src={entry.art} width="48" height="36" alt="" loading="lazy" /> : <span className="quick-search-page" aria-hidden="true" />}
              <span><strong>{entry.name}</strong><small>{entry.hint}</small></span>
            </li>
          ))}
          {results.length === 0 && <li className="quick-search-empty">Nada encontrado. Tente o nome do jogo, como “roleta”.</li>}
        </ul>
      </form>
    </dialog>
  );
}
