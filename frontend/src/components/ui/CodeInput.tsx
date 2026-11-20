'use client';

/**
 * Campo do código de 6 números recebido por e-mail. Aceita o código com espaços ou traços, colado ou
 * preenchido de uma vez pelo teclado do celular; por isso o limite fica no onChange, não em maxLength.
 */
export default function CodeInput({ value, onChange, disabled, id = 'email-code', autoFocus = false }: {
  value: string;
  onChange: (code: string) => void;
  disabled?: boolean;
  id?: string;
  autoFocus?: boolean;
}) {
  return (
    <input
      id={id}
      className="code-input focus-ring"
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9]{6}"
      placeholder="000000"
      required
      autoFocus={autoFocus}
      disabled={disabled}
      value={value}
      onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, 6))}
      onPaste={(event) => {
        event.preventDefault();
        onChange(event.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6));
      }}
    />
  );
}
