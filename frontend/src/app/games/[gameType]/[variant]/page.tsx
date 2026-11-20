'use client';

import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { ArrowLeft, ArrowUpRight, ChevronDown, CircleHelp, Maximize, Minimize, Star } from 'lucide-react';
import { useCasinoStore } from '../../../../lib/store';
import { useReducedMotion } from '../../../../lib/motion';
import { gameLabel, tableFor } from '../../../../lib/catalog';
import { useLibrary } from '../../../../lib/library';
import { useI18n } from '../../../../lib/i18n/I18nProvider';
import sounds from '../../../../lib/sound';
import CountUp from '../../../../components/fx/CountUp';
import './games.css';

const BlackjackTable = dynamic(() => import('../../../../components/casino/BlackjackTable'));
const RouletteTable = dynamic(() => import('../../../../components/casino/RouletteTable'));
const SlotsGame = dynamic(() => import('../../../../components/casino/SlotsGame'));
const MinesGame = dynamic(() => import('../../../../components/casino/MinesGame'));
const CrashGame = dynamic(() => import('../../../../components/casino/CrashGame'));
const PlinkoGame = dynamic(() => import('../../../../components/casino/PlinkoGame'));

export default function GamePage() {
  const { locale, t, formatMxc, formatNumber } = useI18n();
  const dev = useCasinoStore((s) => s.cryptoNetwork === 'dev');
  const reducedMotion = useReducedMotion();
  const frame = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);

  const games = {
    mines: {
      title: 'Matrix Mines', label: gameLabel('MINES', locale), color: '#67ff93',
      href: '/games/mines/sentinel', rules: t.gamePage.rules.mines,
    },
    crash: {
      title: 'Bullet Time Crash', label: gameLabel('CRASH', locale), color: '#56e8fa',
      href: '/games/crash/bullet_time', rules: t.gamePage.rules.crash,
    },
    blackjack: {
      title: 'Blackjack', label: gameLabel('BLACKJACK', locale), color: '#84ffa9',
      href: '/games/blackjack/classic', rules: t.gamePage.rules.blackjack,
    },
    roulette: {
      title: gameLabel('ROULETTE', locale), label: gameLabel('ROULETTE', locale), color: '#ffc871',
      href: '/games/roulette/european', rules: t.gamePage.rules.roulette,
    },
    slots: {
      title: gameLabel('SLOTS', locale), label: gameLabel('SLOTS', locale), color: '#dbb0ff',
      href: '/games/slots/red_pill', rules: t.gamePage.rules.slots,
    },
    plinko: {
      title: 'Plinko', label: gameLabel('PLINKO', locale), color: '#ffd074',
      href: '/games/plinko/12_medium', rules: t.gamePage.rules.plinko,
    },
  };

  useEffect(() => {
    const sync = () => setExpanded(document.fullscreenElement === frame.current);
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setExpanded(false); };
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('keydown', escape);
    };
  }, []);

  async function toggleFullscreen() {
    if (expanded) {
      if (document.fullscreenElement) await document.exitFullscreen();
      setExpanded(false);
    } else {
      try { await frame.current?.requestFullscreen?.(); } catch { /* Fallback layout */ }
      setExpanded(true);
    }
  }

  const params = useParams<{ gameType: string; variant: string }>();
  const token = useCasinoStore((state) => state.token);
  const demoBalance = useCasinoStore((state) => state.demoBalance);
  const realBalance = useCasinoStore((state) => state.realBalance);
  const mode = useCasinoStore((state) => state.mode);
  const gameType = params.gameType.toLowerCase();
  const parameter = useCasinoStore((state) => state.gameOdds[gameType]);
  const parameterLabels: Record<string, string> = {
    blackjack: t.gamePage.oddsDesc.blackjack,
    roulette: t.gamePage.oddsDesc.roulette,
    mines: t.gamePage.oddsDesc.mines,
    crash: t.gamePage.oddsDesc.crash,
    slots: t.gamePage.oddsDesc.slots,
    plinko: t.gamePage.oddsDesc.plinko,
  };
  const variant = params.variant.toLowerCase();
  const game = Object.hasOwn(games, gameType) ? games[gameType as keyof typeof games] : null;
  const table = tableFor(gameType, variant, locale);
  const favorite = useLibrary((state) => !!table && state.favorites.includes(table.href));
  const libraryReady = useLibrary((state) => state.ready);
  const tableHref = table?.href;

  useEffect(() => {
    if (libraryReady && tableHref) useLibrary.getState().visit(tableHref);
  }, [libraryReady, tableHref]);

  if (!game) {
    return <div className="matrix-game space-y-3"><Link href="/lobby">{t.common.backToLobby}</Link><h1>{t.gamePage.unavailable}</h1></div>;
  }

  const login = `/login?next=${encodeURIComponent(`/games/${gameType}/${variant}`)}`;

  return (
    <div className="matrix-game" ref={frame} data-expanded={expanded} data-motion={reducedMotion ? "reduced" : "full"} data-game={gameType}
      style={{ '--game-accent': game.color, '--game-art': `url(/matrix/art/${gameType}.webp)`, '--table-art': table ? `url(${table.art}.webp)` : `url(/matrix/art/${gameType}.webp)` } as CSSProperties}>
      {dev && expanded && <div role="status" className="dev-bar">{t.shell.devBar}</div>}
      <div className="matrix-game-navigation">
        <Link href="/lobby" className="matrix-back focus-ring"><ArrowLeft size={17} aria-hidden="true" /> {t.shell.navLobby}</Link>
        <details className="matrix-rules">
          <summary className="focus-ring"><CircleHelp size={17} aria-hidden="true" /> {t.gamePage.howToPlay} <ChevronDown size={14} aria-hidden="true" /></summary>
          <div className="rule-body"><p>{game.rules}</p>
            {parameter !== undefined && <p>{parameterLabels[gameType]}: {formatNumber(parameter)}{['mines', 'slots', 'plinko'].includes(gameType) ? '%' : '×'}.</p>}
          </div>
        </details>
        <button type="button" className="game-fullscreen focus-ring" aria-pressed={expanded} onClick={toggleFullscreen}
          aria-label={expanded ? t.gamePage.exitFullscreen : t.gamePage.enterFullscreen}
          title={expanded ? t.gamePage.exitFullscreen : t.gamePage.enterFullscreen}>
          {expanded ? <Minimize size={18} /> : <Maximize size={18} />}
        </button>
        <details className="matrix-game-menu">
          <summary className="focus-ring">{t.gamePage.gamesMenu} <ChevronDown size={15} aria-hidden="true" /></summary>
          <nav aria-label={t.gamePage.chooseGameAria}>
            {Object.entries(games).map(([id, item]) => (
              <Link className="focus-ring" key={id} href={item.href} onClick={(event) => event.currentTarget.closest('details')?.removeAttribute('open')} aria-current={id === gameType ? 'page' : undefined}>
                <img src={`/matrix/art/${id}.webp`} width="32" height="32" alt="" /> {item.label}
              </Link>
            ))}
          </nav>
        </details>
      </div>

      <header className="matrix-game-heading">
        <div className="matrix-game-title">
          <span className="matrix-game-icon"><img src={`/matrix/art/${gameType}.webp`} alt="" /></span>
          <div className="min-w-0">
            <p className="matrix-mode"><span aria-hidden="true" /> {mode === 'REAL' ? t.gamePage.realModeTag : t.gamePage.demoModeTag}{table && <em className="matrix-mode-game">{game.label}</em>}</p>
            <h1>{table?.name ?? game.title}</h1>
            {table && <p className="matrix-table-blurb">{table.blurb}</p>}
          </div>
          {table && (
            <button type="button" className="matrix-favorite focus-ring" aria-pressed={favorite}
              aria-label={favorite ? `${t.common.cancel} ${table.name} ${t.shell.starRemove}` : `${table.name} ${t.shell.starAdd}`}
              onClick={() => sounds.playToggle(useLibrary.getState().toggleFavorite(table.href))}>
              <Star size={18} aria-hidden="true" fill={favorite ? 'currentColor' : 'none'} />
            </button>
          )}
        </div>
        {token && <Link href="/wallet" className="matrix-balance focus-ring">
          <span>{mode === 'REAL' ? t.gamePage.realBalance : t.gamePage.demoBalance}</span><strong><CountUp cents={mode === 'REAL' ? realBalance : demoBalance} format={formatMxc} duration={650} /></strong>
        </Link>}
        {!token && <div className="matrix-preview">
          <Link href={login} className="matrix-primary focus-ring">{t.gamePage.signInToPlay} <ArrowUpRight size={17} aria-hidden="true" /></Link>
        </div>}
      </header>

      <fieldset key={`${gameType}:${variant}:${token ? 'session' : 'guest'}`} className="matrix-game-cabinet" disabled={!token} aria-label={game.title}>
        {gameType === 'blackjack' && <BlackjackTable initialVariant={variant} />}
        {gameType === 'roulette' && <RouletteTable initialVariant={variant} />}
        {gameType === 'slots' && <SlotsGame initialMachine={variant} />}
        {gameType === 'mines' && <MinesGame initialVariant={variant} />}
        {gameType === 'crash' && <CrashGame initialVariant={variant} />}
        {gameType === 'plinko' && <PlinkoGame initialVariant={variant} />}
      </fieldset>
    </div>
  );
}
