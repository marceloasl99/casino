'use client';

import React, { useId, useMemo } from 'react';
import { useI18n } from '../../lib/i18n/I18nProvider';

export const WHEEL_VIEWBOX = 600;
export const TRACK_RADIUS = 258;
export const DEFLECTOR_RADIUS = 242;
export const POCKET_RADIUS = 163;

const CX = WHEEL_VIEWBOX / 2;
const CY = WHEEL_VIEWBOX / 2;

const RED_NUMS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

export type RouletteVariant = 'european' | 'american' | 'speed';
export type RouletteVisualStyle = 'neon' | 'holo' | 'classic' | 'retro';

export interface RouletteWheelProps {
  pockets: readonly string[];
  variant: RouletteVariant;
  visualStyle: RouletteVisualStyle;
  spinning: boolean;
  landedPocketIdx: number | null;
  winningColor?: 'red' | 'black' | 'green' | null;
  wheelRef: React.RefObject<HTMLDivElement | null>;
  orbitRef: React.RefObject<HTMLDivElement | null>;
  ballRef: React.RefObject<HTMLDivElement | null>;
  shadowRef: React.RefObject<HTMLDivElement | null>;
  trailRef: React.RefObject<HTMLDivElement | null>;
}

const STYLE_PALETTES: Record<
  RouletteVisualStyle,
  {
    woodLight: string;
    woodMid: string;
    woodDark: string;
    trackOuter: string;
    trackInner: string;
    coneLight: string;
    coneMid: string;
    coneDark: string;
    halo: string;
    jewel: string;
  }
> = {
  neon: {
    woodLight: '#3b1e16',
    woodMid: '#1e100c',
    woodDark: '#0b0807',
    trackOuter: '#221510',
    trackInner: '#0d0908',
    coneLight: '#4a261a',
    coneMid: '#24130d',
    coneDark: '#0d0806',
    halo: '#00ff41',
    jewel: '#00ff66',
  },
  holo: {
    woodLight: '#1c2a3a',
    woodMid: '#0e1722',
    woodDark: '#060a10',
    trackOuter: '#14202e',
    trackInner: '#070c12',
    coneLight: '#223346',
    coneMid: '#101a26',
    coneDark: '#060a10',
    halo: '#00d9ff',
    jewel: '#29e3ff',
  },
  classic: {
    woodLight: '#632915',
    woodMid: '#371409',
    woodDark: '#160703',
    trackOuter: '#3e190c',
    trackInner: '#1a0a05',
    coneLight: '#6e2e18',
    coneMid: '#3a160a',
    coneDark: '#170804',
    halo: '#f5b800',
    jewel: '#ef4444',
  },
  retro: {
    woodLight: '#562f12',
    woodMid: '#2c1607',
    woodDark: '#120802',
    trackOuter: '#331b0a',
    trackInner: '#140a04',
    coneLight: '#5e3415',
    coneMid: '#2e1808',
    coneDark: '#120903',
    halo: '#f59e0b',
    jewel: '#fbbf24',
  },
};

function polar(r: number, deg: number): [number, number] {
  const rad = ((deg - 90) * Math.PI) / 180;
  return [CX + r * Math.cos(rad), CY + r * Math.sin(rad)];
}

function annularSectorPath(rInner: number, rOuter: number, startDeg: number, endDeg: number): string {
  const [ox1, oy1] = polar(rOuter, startDeg);
  const [ox2, oy2] = polar(rOuter, endDeg);
  const [ix2, iy2] = polar(rInner, endDeg);
  const [ix1, iy1] = polar(rInner, startDeg);
  const large = endDeg - startDeg > 180 ? 1 : 0;
  return [
    `M ${ox1.toFixed(2)} ${oy1.toFixed(2)}`,
    `A ${rOuter} ${rOuter} 0 ${large} 1 ${ox2.toFixed(2)} ${oy2.toFixed(2)}`,
    `L ${ix2.toFixed(2)} ${iy2.toFixed(2)}`,
    `A ${rInner} ${rInner} 0 ${large} 0 ${ix1.toFixed(2)} ${iy1.toFixed(2)}`,
    'Z',
  ].join(' ');
}

const DEFLECTOR_ANGLES = [22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5];

export const RouletteWheel: React.FC<RouletteWheelProps> = React.memo(
  ({
    pockets,
    variant,
    visualStyle,
    spinning,
    landedPocketIdx,
    winningColor,
    wheelRef,
    orbitRef,
    ballRef,
    shadowRef,
    trailRef,
  }) => {
    const { t } = useI18n();
    const uid = useId().replace(/:/g, '');
    const pal = STYLE_PALETTES[visualStyle];
    const sliceAngle = 360 / pockets.length;

    const geometry = useMemo(() => {
      const half = sliceAngle / 2;
      return pockets.map((label, idx) => {
        const centerDeg = idx * sliceAngle;
        const startDeg = centerDeg - half;
        const endDeg = centerDeg + half;
        const isZero = label === '0' || label === '00';
        const isRed = !isZero && RED_NUMS.has(Number(label));
        const tone: 'green' | 'red' | 'black' = isZero ? 'green' : isRed ? 'red' : 'black';

        const [fretX1, fretY1] = polar(140, startDeg);
        const [fretX2, fretY2] = polar(233, startDeg);
        const [textX, textY] = polar(211, centerDeg);

        return {
          idx,
          label,
          tone,
          centerDeg,
          numberPath: annularSectorPath(188, 232, startDeg, endDeg),
          pocketPath: annularSectorPath(140, 188, startDeg, endDeg),
          highlightPath: annularSectorPath(140, 232, startDeg, endDeg),
          fretX1: fretX1.toFixed(2),
          fretY1: fretY1.toFixed(2),
          fretX2: fretX2.toFixed(2),
          fretY2: fretY2.toFixed(2),
          textX: textX.toFixed(2),
          textY: textY.toFixed(2),
        };
      });
    }, [pockets, sliceAngle]);

    const haloColor =
      winningColor === 'red'
        ? '#ff2a5f'
        : winningColor === 'green'
        ? '#00ff66'
        : winningColor === 'black'
        ? '#cbd5e1'
        : pal.halo;

    return (
      <div
        className="matrix-wheel relative shrink-0 flex items-center justify-center select-none"
        data-spinning={spinning ? 'true' : 'false'}
        data-landed={landedPocketIdx !== null ? 'true' : 'false'}
        data-style={visualStyle}
        style={{ '--wheel-halo': haloColor } as React.CSSProperties}
      >
        {/* Ambient radial halo underneath the cabinet */}
        <div className="roulette-halo" aria-hidden="true" />

        {/* Stationary 12 o'clock brass/jewel index marker */}
        <div className="roulette-pointer" aria-hidden="true">
          <svg viewBox="0 0 36 32" className="w-full h-full overflow-visible">
            <defs>
              <linearGradient id={`${uid}-ptr-gold`} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#fff3c4" />
                <stop offset="45%" stopColor="#e2b453" />
                <stop offset="100%" stopColor="#6e4b12" />
              </linearGradient>
            </defs>
            <polygon
              points="18,30 3,4 18,10 33,4"
              fill={`url(#${uid}-ptr-gold)`}
              stroke="#3b2608"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <circle cx="18" cy="14" r="3.4" fill={pal.jewel} stroke="#fff8dc" strokeWidth="0.9" />
          </svg>
        </div>

        {/* Layer 1: Stationary outer bowl housing, wood rim, ball track & diamond deflectors */}
        <svg
          viewBox="0 0 600 600"
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          <defs>
            <radialGradient id={`${uid}-wood-rim`} cx="38%" cy="32%" r="68%">
              <stop offset="0%" stopColor={pal.woodLight} />
              <stop offset="56%" stopColor={pal.woodMid} />
              <stop offset="100%" stopColor={pal.woodDark} />
            </radialGradient>
            <radialGradient id={`${uid}-ball-track`} cx="45%" cy="40%" r="55%">
              <stop offset="68%" stopColor={pal.trackInner} />
              <stop offset="88%" stopColor={pal.trackOuter} />
              <stop offset="100%" stopColor="#050404" />
            </radialGradient>
            <radialGradient id={`${uid}-bowl-vignette`} cx="50%" cy="50%" r="50%">
              <stop offset="72%" stopColor="#000000" stopOpacity="0" />
              <stop offset="86%" stopColor="#000000" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#000000" stopOpacity="0.72" />
            </radialGradient>
            <linearGradient id={`${uid}-brass-bevel`} x1="15%" y1="10%" x2="85%" y2="90%">
              <stop offset="0%" stopColor="#fff2bf" />
              <stop offset="28%" stopColor="#dfb152" />
              <stop offset="55%" stopColor="#94681c" />
              <stop offset="78%" stopColor="#f3d584" />
              <stop offset="100%" stopColor="#5e3e0c" />
            </linearGradient>
            <linearGradient id={`${uid}-deflector-metal`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#fff8d6" />
              <stop offset="48%" stopColor="#d9aa4e" />
              <stop offset="100%" stopColor="#694610" />
            </linearGradient>
          </defs>

          {/* Outer lacquered cabinet rim */}
          <circle cx={CX} cy={CY} r="298" fill={`url(#${uid}-wood-rim)`} />
          {/* Outer brass trim bead */}
          <circle
            cx={CX}
            cy={CY}
            r="295"
            fill="none"
            stroke={`url(#${uid}-brass-bevel)`}
            strokeWidth="3.5"
          />
          <circle cx={CX} cy={CY} r="283" fill="none" stroke="#ffffff14" strokeWidth="2" />

          {/* Sloped ball track & recessed bowl */}
          <circle cx={CX} cy={CY} r="275" fill={`url(#${uid}-ball-track)`} />
          <circle
            cx={CX}
            cy={CY}
            r="275"
            fill="none"
            stroke={`url(#${uid}-brass-bevel)`}
            strokeWidth="2.8"
          />
          {/* Ball track concentric groove rings */}
          <circle cx={CX} cy={CY} r="264" fill="none" stroke="#ffffff12" strokeWidth="1" />
          <circle cx={CX} cy={CY} r="252" fill="none" stroke="#00000080" strokeWidth="1.4" />
          <circle cx={CX} cy={CY} r="245" fill="none" stroke="#c89e4630" strokeWidth="1" />

          {/* Bowl depth vignette */}
          <circle cx={CX} cy={CY} r="274" fill={`url(#${uid}-bowl-vignette)`} />

          {/* 8 Raised Metallic Gold Deflectors (alternating diamonds and canoes) */}
          {DEFLECTOR_ANGLES.map((deg, idx) => (
            <g key={deg} transform={`rotate(${deg} ${CX} ${CY})`}>
              {idx % 2 === 0 ? (
                /* Horizontal canoe deflector */
                <g transform={`translate(${CX}, ${CY - DEFLECTOR_RADIUS})`}>
                  <ellipse cx="0" cy="2" rx="14" ry="4.4" fill="#00000088" />
                  <polygon
                    points="-13,0 0,-4.2 13,0 0,4.2"
                    fill={`url(#${uid}-deflector-metal)`}
                    stroke="#3b2607"
                    strokeWidth="0.9"
                  />
                  <line x1="-8" y1="-0.8" x2="8" y2="-0.8" stroke="#fff9db" strokeWidth="0.8" />
                </g>
              ) : (
                /* Raised diamond stud deflector */
                <g transform={`translate(${CX}, ${CY - DEFLECTOR_RADIUS})`}>
                  <polygon points="0,-6.5 9.5,2.5 0,9.5 -9.5,2.5" fill="#00000088" />
                  <polygon
                    points="0,-7.5 8.5,0 0,7.5 -8.5,0"
                    fill={`url(#${uid}-deflector-metal)`}
                    stroke="#3b2607"
                    strokeWidth="0.9"
                  />
                  <polygon points="0,-5.5 5.5,0 0,0.5 -5.5,0" fill="#fff7d166" />
                </g>
              )}
            </g>
          ))}

          {/* Shadow lip separating stationary bowl from spinning rotor */}
          <circle cx={CX} cy={CY} r="238" fill="#060403" stroke="#d4a64a55" strokeWidth="1.2" />
        </svg>

        {/* Layer 2: Spinning Rotor SVG (Numbers, Recessed Pockets, Gold Frets & 3D Brass Turret) */}
        <div
          ref={wheelRef}
          className="roulette-rotor absolute inset-0 pointer-events-none"
          aria-label={`${t.roulette.wheelAriaPrefix} (${t.roulette.variants[variant]})`}
        >
          <svg viewBox="0 0 600 600" className="w-full h-full">
            <defs>
              {/* Pocket surface gradients */}
              <radialGradient id={`${uid}-red-num`} cx="50%" cy="50%" r="50%">
                <stop offset="58%" stopColor="#9c1424" />
                <stop offset="82%" stopColor="#cb1d31" />
                <stop offset="100%" stopColor="#850e1c" />
              </radialGradient>
              <radialGradient id={`${uid}-red-well`} cx="50%" cy="50%" r="50%">
                <stop offset="35%" stopColor="#5e0914" />
                <stop offset="65%" stopColor="#890f1e" />
                <stop offset="100%" stopColor="#4f060f" />
              </radialGradient>

              <radialGradient id={`${uid}-blk-num`} cx="50%" cy="50%" r="50%">
                <stop offset="58%" stopColor="#14191c" />
                <stop offset="82%" stopColor="#21282d" />
                <stop offset="100%" stopColor="#0b0e10" />
              </radialGradient>
              <radialGradient id={`${uid}-blk-well`} cx="50%" cy="50%" r="50%">
                <stop offset="35%" stopColor="#07090b" />
                <stop offset="65%" stopColor="#13171a" />
                <stop offset="100%" stopColor="#050607" />
              </radialGradient>

              <radialGradient id={`${uid}-grn-num`} cx="50%" cy="50%" r="50%">
                <stop offset="58%" stopColor="#046c37" />
                <stop offset="82%" stopColor="#07944d" />
                <stop offset="100%" stopColor="#034c26" />
              </radialGradient>
              <radialGradient id={`${uid}-grn-well`} cx="50%" cy="50%" r="50%">
                <stop offset="35%" stopColor="#023c1e" />
                <stop offset="65%" stopColor="#046233" />
                <stop offset="100%" stopColor="#012914" />
              </radialGradient>

              {/* Center Cone & Turret gradients */}
              <radialGradient id={`${uid}-cone-grad`} cx="42%" cy="38%" r="62%">
                <stop offset="0%" stopColor={pal.coneLight} />
                <stop offset="58%" stopColor={pal.coneMid} />
                <stop offset="100%" stopColor={pal.coneDark} />
              </radialGradient>
              <linearGradient id={`${uid}-rotor-gold`} x1="15%" y1="10%" x2="85%" y2="90%">
                <stop offset="0%" stopColor="#fff4c4" />
                <stop offset="32%" stopColor="#e2b453" />
                <stop offset="68%" stopColor="#996d1e" />
                <stop offset="100%" stopColor="#f3d584" />
              </linearGradient>
              <radialGradient id={`${uid}-turret-cap`} cx="35%" cy="30%" r="68%">
                <stop offset="0%" stopColor="#fffbe6" />
                <stop offset="28%" stopColor="#f4d47c" />
                <stop offset="68%" stopColor="#b88428" />
                <stop offset="100%" stopColor="#523508" />
              </radialGradient>
              <radialGradient id={`${uid}-well-shadow`} cx="50%" cy="50%" r="50%">
                <stop offset="45%" stopColor="#000000" stopOpacity="0.45" />
                <stop offset="56%" stopColor="#000000" stopOpacity="0.08" />
                <stop offset="63%" stopColor="#000000" stopOpacity="0.32" />
                <stop offset="100%" stopColor="#000000" stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* Outer polished brass rotor bezel */}
            <circle cx={CX} cy={CY} r="235.5" fill={`url(#${uid}-rotor-gold)`} />

            {/* Number track & recessed pocket wells */}
            {geometry.map((slice) => {
              const numFill =
                slice.tone === 'green'
                  ? `url(#${uid}-grn-num)`
                  : slice.tone === 'red'
                  ? `url(#${uid}-red-num)`
                  : `url(#${uid}-blk-num)`;
              const wellFill =
                slice.tone === 'green'
                  ? `url(#${uid}-grn-well)`
                  : slice.tone === 'red'
                  ? `url(#${uid}-red-well)`
                  : `url(#${uid}-blk-well)`;
              const isLanded = landedPocketIdx === slice.idx;

              return (
                <g key={slice.label}>
                  <path d={slice.numberPath} fill={numFill} />
                  <path d={slice.pocketPath} fill={wellFill} />
                  {isLanded && (
                    <path
                      d={slice.highlightPath}
                      fill="#ffd9663d"
                      stroke="#ffe999"
                      strokeWidth="2.2"
                    />
                  )}
                </g>
              );
            })}

            {/* Inner pocket recess shading ring */}
            <circle cx={CX} cy={CY} r="188" fill={`url(#${uid}-well-shadow)`} />

            {/* Mid divider brass ring between numbers & pocket wells */}
            <circle cx={CX} cy={CY} r="188" fill="none" stroke="#3c2607" strokeWidth="2.8" />
            <circle cx={CX} cy={CY} r="188" fill="none" stroke="#f6dd95" strokeWidth="1.2" />

            {/* Raised metallic gold pocket divider frets */}
            {geometry.map((slice) => (
              <g key={`fret-${slice.label}`}>
                <line
                  x1={slice.fretX1}
                  y1={slice.fretY1}
                  x2={slice.fretX2}
                  y2={slice.fretY2}
                  stroke="#362207"
                  strokeWidth="2.4"
                />
                <line
                  x1={slice.fretX1}
                  y1={slice.fretY1}
                  x2={slice.fretX2}
                  y2={slice.fretY2}
                  stroke="#f5da8b"
                  strokeWidth="1.15"
                />
              </g>
            ))}

            {/* Crisp upright radial numbers */}
            {geometry.map((slice) => {
              const isLanded = landedPocketIdx === slice.idx;
              return (
                <text
                  key={`num-${slice.label}`}
                  x={slice.textX}
                  y={slice.textY}
                  fill={isLanded ? '#fff6bf' : '#fcfaf2'}
                  stroke="#00000099"
                  strokeWidth="0.9"
                  paintOrder="stroke"
                  fontSize={pockets.length === 38 ? '17.2' : '18.5'}
                  fontWeight="800"
                  fontFamily="'Space Grotesk', system-ui, sans-serif"
                  textAnchor="middle"
                  dominantBaseline="central"
                  transform={`rotate(${slice.centerDeg} ${slice.textX} ${slice.textY})`}
                >
                  {slice.label}
                </text>
              );
            })}

            {/* Outer & inner pocket rim bevels */}
            <circle cx={CX} cy={CY} r="232" fill="none" stroke="#2c1b05" strokeWidth="1.8" />
            <circle cx={CX} cy={CY} r="233.2" fill="none" stroke="#f8e3a1" strokeWidth="1" />

            {/* Sculpted inner cone & brass collar */}
            <circle
              cx={CX}
              cy={CY}
              r="140"
              fill={`url(#${uid}-cone-grad)`}
              stroke={`url(#${uid}-rotor-gold)`}
              strokeWidth="6.5"
            />
            <circle cx={CX} cy={CY} r="136.5" fill="none" stroke="#362207" strokeWidth="1.4" />

            {/* Subtle turned wood/brass concentric rings inside the cone */}
            <circle cx={CX} cy={CY} r="115" fill="none" stroke="#d8ab4c38" strokeWidth="1.2" />
            <circle cx={CX} cy={CY} r="94" fill="none" stroke="#00000055" strokeWidth="1.5" />
            <circle cx={CX} cy={CY} r="73" fill="none" stroke="#d8ab4c30" strokeWidth="1" />
            <circle cx={CX} cy={CY} r="52" fill="none" stroke={`url(#${uid}-rotor-gold)`} strokeWidth="3.2" />
            <circle cx={CX} cy={CY} r="49" fill="none" stroke="#2c1b05" strokeWidth="1" />

            {/* Sculpted 4-arm Brass Turret */}
            {[0, 90, 180, 270].map((deg) => (
              <g key={`arm-${deg}`} transform={`rotate(${deg} ${CX} ${CY})`}>
                {/* Cast shadow on cone */}
                <rect x={CX - 4.5} y={CY - 96} width="11" height="68" rx="5" fill="#00000055" />
                <circle cx={CX + 2} cy={CY - 94} r="9" fill="#00000055" />
                {/* Brass arm shaft */}
                <rect
                  x={CX - 4.5}
                  y={CY - 96}
                  width="9"
                  height="68"
                  rx="4.5"
                  fill={`url(#${uid}-rotor-gold)`}
                  stroke="#4d330a"
                  strokeWidth="1"
                />
                {/* Spherical tip finial */}
                <circle
                  cx={CX}
                  cy={CY - 95}
                  r="8.8"
                  fill={`url(#${uid}-turret-cap)`}
                  stroke="#4d330a"
                  strokeWidth="1"
                />
              </g>
            ))}

            {/* Central Crown Hub */}
            <circle cx={CX + 2} cy={CY + 3} r="29" fill="#00000066" />
            <circle
              cx={CX}
              cy={CY}
              r="28.5"
              fill={`url(#${uid}-turret-cap)`}
              stroke="#4d330a"
              strokeWidth="1.6"
            />
            <circle cx={CX} cy={CY} r="18" fill="none" stroke="#61411180" strokeWidth="1.4" />
            <circle cx={CX} cy={CY} r="10.5" fill={`url(#${uid}-turret-cap)`} stroke="#734f16" strokeWidth="1" />
          </svg>
        </div>

        {/* Layer 3: GPU-animated Ball Orbit Layer (trail, dynamic height shadow, 3D ivory pearl ball) */}
        <div ref={orbitRef} aria-hidden="true" className="roulette-orbit absolute inset-0 pointer-events-none">
          {/* Speed motion trail (positioned behind counter-clockwise spin) */}
          <div ref={trailRef} className="roulette-trail absolute inset-0">
            <div className="roulette-trail-rot" style={{ transform: 'rotate(4.2deg)' }}>
              <span className="roulette-trail-bead roulette-trail-bead--1" />
            </div>
            <div className="roulette-trail-rot" style={{ transform: 'rotate(9.2deg)' }}>
              <span className="roulette-trail-bead roulette-trail-bead--2" />
            </div>
            <div className="roulette-trail-rot" style={{ transform: 'rotate(15deg)' }}>
              <span className="roulette-trail-bead roulette-trail-bead--3" />
            </div>
          </div>

          {/* Dynamic contact shadow tracking ball elevation */}
          <div ref={shadowRef} className="roulette-ball-shadow" />

          {/* Large gleaming 3D Ivory/Pearl Roulette Ball */}
          <div ref={ballRef} className="roulette-ball" />
        </div>

        {/* Layer 4: Stationary studio overhead lighting & glass sheen */}
        <div className="roulette-glass-sheen" aria-hidden="true" />
      </div>
    );
  }
);

RouletteWheel.displayName = 'RouletteWheel';

export default RouletteWheel;
