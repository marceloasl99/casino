import fs from 'node:fs';
import path from 'node:path';

/** Arquivo .env de onde o backend em execução leu a configuração (ou CRYPTO_ENV_FILE, em testes). */
export function resolveEnvFile(fallback?: string) {
  if (process.env.CRYPTO_ENV_FILE) return process.env.CRYPTO_ENV_FILE;
  const cwdEnv = path.resolve(process.cwd(), '.env');
  if (fs.existsSync(cwdEnv)) return cwdEnv;
  return fallback ?? cwdEnv;
}

/**
 * Escreve o valor de modo que o dotenv leia exatamente o mesmo texto de volta.
 * Valores simples ficam sem aspas; os demais vão entre aspas simples, crases ou aspas duplas,
 * conforme o que o próprio valor não contém. Devolve null quando não há forma segura.
 */
export function quoteEnvValue(value: string): string | null {
  if (/[\u0000-\u001f\u007f]/.test(value)) return null;
  if (/^[A-Za-z0-9_./:@+,-]*$/.test(value)) return value;
  if (!value.includes("'")) return `'${value}'`;
  if (!value.includes('`')) return `\`${value}\``;
  if (!value.includes('"') && !value.includes('\\')) return `"${value}"`;
  return null;
}

/** Grava ou substitui uma chave no .env, mantendo as outras linhas e as permissões do arquivo. */
export function persistEnvKey(key: string, value: string, envFile = resolveEnvFile()) {
  const quoted = quoteEnvValue(value);
  if (quoted === null) throw new Error(`O valor de ${key} tem caracteres que não podem ser gravados no arquivo de configuração.`);
  if (!fs.existsSync(envFile)) fs.writeFileSync(envFile, '', { encoding: 'utf8', mode: 0o600 });
  const lines = fs.readFileSync(envFile, 'utf8').split(/\r?\n/);
  let found = false;
  const out = lines.map((line) => {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (match && match[1] === key) {
      found = true;
      return `${key}=${quoted}`;
    }
    return line;
  });
  if (out.length && out[out.length - 1] === '') out.pop();
  if (!found) out.push(`${key}=${quoted}`);
  fs.writeFileSync(envFile, out.join('\n') + '\n', 'utf8');
}
