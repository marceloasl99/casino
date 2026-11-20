'use client';

import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { ArrowLeft, ArrowUpRight, ChevronDown, CircleHelp, Maximize, Minimize, Star } from 'lucide-react';
import { useCasinoStore } from '../../../../lib/store';
import { useReducedMotion } from '../../../../lib/motion';
import { formatMxc } from '../../../../lib/format';
import { tableFor } from '../../../../lib/catalog';
import { useLibrary } from '../../../../lib/library';
import sounds from '../../../../lib/sound';
import CountUp from '../../../../components/fx/CountUp';
import './games.css';

const BlackjackTable = dynamic(() => import('../../../../components/casino/BlackjackTable'));
const RouletteTable = dynamic(() => import('../../../../components/casino/RouletteTable'));
const SlotsGame = dynamic(() => import('../../../../components/casino/SlotsGame'));
const MinesGame = dynamic(() => import('../../../../components/casino/MinesGame'));
const CrashGame = dynamic(() => import('../../../../components/casino/CrashGame'));
const PlinkoGame = dynamic(() => import('../../../../components/casino/PlinkoGame'));

const games = {
  mines: {
    title: 'Matrix Mines', label: 'Mines', color: '#67ff93',
    href: '/games/mines/sentinel',
    rules: 'Escolha a aposta e a quantidade de minas. Abra casas seguras para aumentar o retorno. Você pode retirar após a primeira casa segura. Encontrar uma mina encerra a rodada.',
  },
  crash: {
    title: 'Bullet Time Crash', label: 'Crash', color: '#56e8fa',
    href: '/games/crash/bullet_time',
    rules: 'O multiplicador sobe durante a rodada. Retire antes de ele parar ou configure uma retirada automática. Se a rodada acabar primeiro, você perde a aposta.',
  },
  blackjack: {
    title: 'Blackjack', label: 'Blackjack', color: '#84ffa9',
    href: '/games/blackjack/classic',
    rules: 'Chegue o mais perto possível de 21 sem passar. Escolha pedir carta ou parar. A mesa revela sua mão depois das suas decisões.',
  },
  roulette: {
    title: 'Roleta', label: 'Roleta', color: '#ffc871',
    href: '/games/roulette/european',
    rules: 'Escolha o valor da ficha e marque números ou grupos. Confira o total da aposta, depois confirme para girar a roda.',
  },
  slots: {
    title: 'Caça-níqueis', label: 'Caça-níqueis', color: '#dbb0ff',
    href: '/games/slots/red_pill',
    rules: 'Escolha uma máquina e confira o custo do giro. A tabela de pagamentos mostra as combinações de cada máquina.',
  },
  plinko: {
    title: 'Plinko', label: 'Plinko', color: '#ffd074',
    href: '/games/plinko/12_medium',
    rules: 'Defina a aposta, as fileiras e o risco. A faixa em que a peça cair determina o multiplicador.',
  },
};

export default function GamePage() {
  const dev = useCasinoStore((s) => s.cryptoNetwork === 'dev');
  const reducedMotion = useReducedMotion();
  const frame = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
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
      try { await frame.current?.requestFullscreen?.(); } catch { /* Use viewport layout where browser fullscreen is unavailable. */ }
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
    blackjack: 'Retorno total do blackjack natural vencedor',
    roulette: 'Retorno total do número pleno vencedor',
    mines: 'Percentual usado no multiplicador de sobrevivência',
    crash: 'Teto do ponto de queda',
    slots: 'Percentual aplicado à tabela base dos símbolos',
    plinko: 'Percentual aplicado à tabela base das faixas',
  };
  const variant = params.variant.toLowerCase();
  const game = Object.hasOwn(games, gameType) ? games[gameType as keyof typeof games] : null;
  const table = tableFor(gameType, variant);
  const favorite = useLibrary((state) => !!table && state.favorites.includes(table.href));
  const libraryReady = useLibrary((state) => state.ready);
  const tableHref = table?.href;
  // Registra a visita para os atalhos "jogadas por último" do lobby e do painel lateral.
  useEffect(() => {
    if (libraryReady && tableHref) useLibrary.getState().visit(tableHref);
  }, [libraryReady, tableHref]);

  if (!game) {
    return <div className="matrix-game space-y-3"><Link href="/lobby">Voltar ao lobby</Link><h1>Jogo indisponível</h1></div>;
  }

  const login = `/login?next=${encodeURIComponent(`/games/${gameType}/${variant}`)}`;

  return (
    <div className="matrix-game" ref={frame} data-expanded={expanded} data-motion={reducedMotion ? "reduced" : "full"} data-game={gameType} style={{ '--game-accent': game.color, '--game-art': `url(/matrix/art/${gameType}.webp)`, '--table-art': table ? `url(${table.art}.webp)` : `url(/matrix/art/${gameType}.webp)` } as CSSProperties}>
      {dev && expanded && <div role="status" className="dev-bar">AMBIENTE DEV · Créditos de teste sem valor real</div>}
      <div className="matrix-game-navigation">
        <Link href="/lobby" className="matrix-back focus-ring"><ArrowLeft size={17} aria-hidden="true" /> Lobby</Link>
        <details className="matrix-rules">
          <summary className="focus-ring"><CircleHelp size={17} aria-hidden="true" /> Como jogar <ChevronDown size={14} aria-hidden="true" /></summary>
          <div className="rule-body"><p>{game.rules}</p>
          {parameter !== undefined && <p>{parameterLabels[gameType]}: {parameter.toLocaleString('pt-BR')}{['mines', 'slots', 'plinko'].includes(gameType) ? '%' : '×'}.</p>}</div>
        </details>
        <button type="button" className="game-fullscreen focus-ring" aria-pressed={expanded} onClick={toggleFullscreen} aria-label={expanded ? 'Sair da tela cheia' : 'Jogar em tela cheia'} title={expanded ? 'Sair da tela cheia' : 'Jogar em tela cheia'}>{expanded ? <Minimize size={18} /> : <Maximize size={18} />}</button>
        <details className="matrix-game-menu">
          <summary className="focus-ring">Jogos <ChevronDown size={15} aria-hidden="true" /></summary>
          <nav aria-label="Escolher jogo">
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
            <p className="matrix-mode"><span aria-hidden="true" /> {mode === 'REAL' ? 'Modo real' : 'Demonstração'}{table && <em className="matrix-mode-game"> · {game.label}</em>}</p>
            <h1>{table?.name ?? game.title}</h1>
            {table && <p className="matrix-table-blurb">{table.blurb}</p>}
          </div>
          {table && (
            <button type="button" className="matrix-favorite focus-ring" aria-pressed={favorite}
              aria-label={favorite ? `Tirar ${table.name} das favoritas` : `Marcar ${table.name} como favorita`}
              onClick={() => sounds.playToggle(useLibrary.getState().toggleFavorite(table.href))}>
              <Star size={18} aria-hidden="true" fill={favorite ? 'currentColor' : 'none'} />
            </button>
          )}
        </div>
        {token && <Link href="/wallet" className="matrix-balance focus-ring">
          <span>{mode === 'REAL' ? 'Saldo real' : 'Saldo demo'}</span><strong><CountUp cents={mode === 'REAL' ? realBalance : demoBalance} format={formatMxc} duration={650} /></strong>
        </Link>}
        {!token && <div className="matrix-preview">
          <Link href={login} className="matrix-primary focus-ring">Entrar para jogar <ArrowUpRight size={17} aria-hidden="true" /></Link>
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
