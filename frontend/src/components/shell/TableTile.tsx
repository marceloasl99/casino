'use client';

import Link from 'next/link';
import type { CSSProperties } from 'react';
import { Star } from 'lucide-react';
import { gameById, type CatalogTable } from '../../lib/catalog';
import { useLibrary } from '../../lib/library';
import { useI18n } from '../../lib/i18n/I18nProvider';
import sounds from '../../lib/sound';

export default function TableTile({ table, fact, compact = false, onOpen }: {
  table: CatalogTable;
  fact?: string;
  compact?: boolean;
  onOpen?: () => void;
}) {
  const { locale, t } = useI18n();
  const game = gameById(table.game, locale)!;
  const favorite = useLibrary((state) => state.favorites.includes(table.href));
  const toggleFavorite = useLibrary((state) => state.toggleFavorite);

  return (
    <article className="table-tile" data-compact={compact || undefined} style={{ '--tile-accent': game.accent } as CSSProperties}>
      <Link href={table.href} className="table-tile-link focus-ring" onClick={onOpen}>
        <img src={`${table.art}-sm.webp`} srcSet={compact ? undefined : `${table.art}-sm.webp 600w, ${table.art}.webp 1200w`}
          sizes={compact ? undefined : '(min-width: 1280px) 20rem, (min-width: 640px) 45vw, 92vw'}
          width="600" height="450" loading="lazy" decoding="async" alt="" />
        <span className="table-tile-text">
          <span className="table-tile-game">{game.name}</span>
          <strong>{table.name}</strong>
          {!compact && <span className="table-tile-blurb">{table.blurb}{fact ? ` · ${fact}` : ''}</span>}
        </span>
      </Link>
      <button type="button" className="table-tile-star focus-ring" aria-pressed={favorite}
        aria-label={favorite ? `${t.common.cancel} ${table.name} ${t.shell.starRemove}` : `${table.name} ${t.shell.starAdd}`}
        onClick={() => sounds.playToggle(toggleFavorite(table.href))}>
        <Star size={compact ? 15 : 17} aria-hidden="true" fill={favorite ? 'currentColor' : 'none'} />
      </button>
    </article>
  );
}
