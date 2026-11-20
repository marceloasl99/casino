'use client';

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

/**
 * Mostra um número já formatado com dígitos que rolam até o novo valor, como um contador mecânico.
 * As colunas são identificadas a partir da direita, então ganhar uma casa não reinicia as demais.
 * O texto real fica disponível para leitores de tela; as colunas são só visuais.
 */
export default function Odometer({ value, className = '' }: { value: string; className?: string }) {
  const chars = Array.from(value);
  return (
    <span className={`odometer ${className}`}>
      <span className="sr-only">{value}</span>
      <span aria-hidden="true" className="odometer-track">
        {chars.map((char, index) => {
          const fromRight = chars.length - index;
          const digit = DIGITS.indexOf(char);
          return digit === -1
            ? <span key={`s${fromRight}`} className="odometer-sep">{char}</span>
            : (
              <span key={`d${fromRight}`} className="odometer-digit">
                <span className="odometer-strip" style={{ transform: `translateY(${-digit * 10}%)` }}>
                  {DIGITS.map((n) => <i key={n}>{n}</i>)}
                </span>
              </span>
            );
        })}
      </span>
    </span>
  );
}
