const credits = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signedCredits = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero',
});

export function formatMxc(cents: number, signed = false) {
  return `${(signed ? signedCredits : credits).format(cents / 100)} MXC`;
}
