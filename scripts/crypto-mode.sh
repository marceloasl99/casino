#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${CRYPTO_ENV_FILE:-$APP_DIR/backend/.env}"
SIM_PORT="${NANO_SIM_PORT:-18080}"
SIM_URL="http://127.0.0.1:${SIM_PORT}"
SIM_PID_FILE="/tmp/matrix-nano-sim.pid"
SIM_LOG_FILE="/tmp/matrix-nano-sim.log"
SIM_WALLET="abababababababababababababababababababababababababababababababab"
LIVE_GENESIS="991CF190094C00F0B68E2E5F75F6BEE95A2E0BD93CEAA4A6734DB9F19B728948"

usage() {
  cat <<'EOF'
Uso: ./scripts/crypto-mode.sh <comando> [argumentos]

Comandos:
  status                                  Exibe o modo atual e testa conexão com o RPC
  off                                     Desliga o caixa cripto e bloqueia apostas REAL
  sim                                     Ativa o simulador com créditos de teste
  dev <rpc_url> <wallet_id>               Configura nó Nano de testes com créditos demo
  live <rpc_url> <wallet_id>              Valida nó live (Mainnet) e ativa produção
  fund <nano_address> [amount_xno]        Injeta XNO no simulador para testes (padrão: 10 XNO)

Variáveis opcionais:
  CRYPTO_ENV_FILE=/caminho/.env           Altera o arquivo .env alvo (padrão: backend/.env)
  CRYPTO_USE_PM2=true                     Gerencia o daemon do simulador via PM2 (matrix-nano-sim)
  CRYPTO_RESTART_PM2=<nome_processo>      Reinicia o processo PM2 do backend após alterar o .env
EOF
}

ensure_env_file() {
  if [[ ! -f "$ENV_FILE" ]]; then
    mkdir -p "$(dirname "$ENV_FILE")"
    touch "$ENV_FILE"
  fi
}

update_env_vars() {
  ensure_env_file
  node -e '
    const fs = require("fs");
    const file = process.argv[1];
    const updates = {};
    for (const pair of process.argv.slice(2)) {
      const idx = pair.indexOf("=");
      updates[pair.slice(0, idx)] = pair.slice(idx + 1);
    }
    const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
    const seen = new Set();
    const out = lines.map((line) => {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/);
      if (m && Object.hasOwn(updates, m[1])) {
        seen.add(m[1]);
        return `${m[1]}=${updates[m[1]]}`;
      }
      return line;
    });
    if (out.length && out[out.length - 1] === "") out.pop();
    for (const [k, v] of Object.entries(updates)) {
      if (!seen.has(k)) out.push(`${k}=${v}`);
    }
    fs.writeFileSync(file, out.join("\n") + "\n", "utf8");
  ' "$ENV_FILE" "$@"
}

read_env_vars() {
  if [[ ! -f "$ENV_FILE" ]]; then
    return 0
  fi
  node -e '
    const fs = require("fs");
    const keys = new Set(process.argv.slice(2));
    const map = {};
    for (const line of fs.readFileSync(process.argv[1], "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!m || !keys.has(m[1])) continue;
      let v = m[2].trim();
      if ((v.startsWith("\"") && v.endsWith("\"")) || (v.startsWith("\x27") && v.endsWith("\x27"))) {
        v = v.slice(1, -1);
      }
      map[m[1]] = v;
    }
    console.log(JSON.stringify(map));
  ' "$ENV_FILE" "$@"
}

stop_sim_daemon() {
  if [[ -f "$SIM_PID_FILE" ]]; then
    local pid
    pid="$(cat "$SIM_PID_FILE" 2>/dev/null || true)"
    if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
      for _ in $(seq 1 20); do
        kill -0 "$pid" 2>/dev/null || break
        sleep 0.1
      done
    fi
    rm -f "$SIM_PID_FILE"
  fi
  if command -v pm2 >/dev/null 2>&1; then
    if pm2 describe matrix-nano-sim >/dev/null 2>&1; then
      pm2 delete matrix-nano-sim >/dev/null 2>&1 || true
    fi
  fi
}

start_sim_daemon() {
  stop_sim_daemon
  if [[ "${CRYPTO_USE_PM2:-false}" == "true" ]] && command -v pm2 >/dev/null 2>&1; then
    NANO_SIM_PORT="$SIM_PORT" pm2 start "$APP_DIR/scripts/nano-cashier/sim-daemon.mjs" --name matrix-nano-sim --interpreter node >/dev/null
  else
    NANO_SIM_PORT="$SIM_PORT" nohup node "$APP_DIR/scripts/nano-cashier/sim-daemon.mjs" >"$SIM_LOG_FILE" 2>&1 &
    echo $! > "$SIM_PID_FILE"
  fi

  local ok=0
  for _ in $(seq 1 30); do
    if node -e '
      fetch(process.argv[1], { method: "POST", body: JSON.stringify({ action: "version" }), signal: AbortSignal.timeout(1000) })
        .then(r => r.ok ? process.exit(0) : process.exit(1))
        .catch(() => process.exit(1));
    ' "$SIM_URL" 2>/dev/null; then
      ok=1
      break
    fi
    sleep 0.2
  done
  if [[ "$ok" -ne 1 ]]; then
    echo "Erro: simulador Nano não respondeu em $SIM_URL" >&2
    exit 1
  fi
}

maybe_restart_backend() {
  if [[ -n "${CRYPTO_RESTART_PM2:-}" ]]; then
    if command -v pm2 >/dev/null 2>&1; then
      echo "Reiniciando processo PM2 '$CRYPTO_RESTART_PM2'..."
      pm2 restart "$CRYPTO_RESTART_PM2" --update-env
    else
      echo "Aviso: CRYPTO_RESTART_PM2 definido, mas 'pm2' não foi encontrado." >&2
    fi
  else
    echo "Configuração gravada em $ENV_FILE."
    echo "Para aplicar no backend em execução, reinicie-o com --update-env (ou defina CRYPTO_RESTART_PM2=<nome_processo>)."
  fi
}

validate_wallet_id() {
  if [[ ! "$1" =~ ^[0-9A-Fa-f]{64}$ ]]; then
    echo "Erro: wallet_id inválido. Esperado 64 caracteres hexadecimais." >&2
    exit 1
  fi
}

cmd="${1:-status}"

case "$cmd" in
  status)
    ensure_env_file
    json="$(read_env_vars NANO_NETWORK NANO_RPC_URL NANO_WALLET_ID NANO_CENTS_PER_XNO NANO_SIMULATOR ALLOW_REAL_BETTING)"
    node -e '
      const cfg = JSON.parse(process.argv[1] || "{}");
      let mode = "OFF";
      if (cfg.NANO_NETWORK && cfg.NANO_RPC_URL && cfg.NANO_WALLET_ID) {
        if (cfg.NANO_NETWORK === "dev" && cfg.NANO_SIMULATOR === "true") mode = "SIM";
        else if (cfg.NANO_NETWORK === "dev") mode = "DEV";
        else if (cfg.NANO_NETWORK === "live") mode = "LIVE";
      }
      console.log("Arquivo .env:", process.argv[2]);
      console.log("Modo calculado:", mode);
      console.log("NANO_NETWORK:", cfg.NANO_NETWORK || "(vazio)");
      console.log("NANO_RPC_URL:", cfg.NANO_RPC_URL || "(vazio)");
      console.log("NANO_WALLET_ID:", cfg.NANO_WALLET_ID || "(vazio)");
      console.log("Cotação fixa: 1 XNO = 1.000 MXC");
      console.log("NANO_SIMULATOR:", cfg.NANO_SIMULATOR || "false");
      console.log("ALLOW_REAL_BETTING:", cfg.ALLOW_REAL_BETTING || "false");
      if (cfg.NANO_RPC_URL) {
        fetch(cfg.NANO_RPC_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "version" }),
          signal: AbortSignal.timeout(3000),
        })
          .then(r => r.json())
          .then(v => console.log("RPC version:", JSON.stringify({ network: v.network, network_identifier: v.network_identifier })))
          .catch(err => console.log("RPC status: INDISPONÍVEL (" + err.message + ")"));
      }
    ' "$json" "$ENV_FILE"
    ;;
  off)
    stop_sim_daemon
    update_env_vars \
      "NANO_NETWORK=" \
      "NANO_RPC_URL=" \
      "NANO_WALLET_ID=" \
      "NANO_CENTS_PER_XNO=" \
      "NANO_SIMULATOR=false" \
      "ALLOW_REAL_BETTING=false"
    echo "Modo OFF aplicado."
    maybe_restart_backend
    ;;
  sim)
    rate="${2:-100000}"
    [[ "$rate" == 100000 ]] || { echo "Cotação fixa: 1 XNO = 1.000 MXC." >&2; exit 1; }
    start_sim_daemon
    update_env_vars \
      "NANO_NETWORK=dev" \
      "NANO_RPC_URL=$SIM_URL" \
      "NANO_WALLET_ID=$SIM_WALLET" \
      "NANO_CENTS_PER_XNO=$rate" \
      "NANO_SIMULATOR=true" \
      "ALLOW_REAL_BETTING=false"
    echo "Modo SIM ativado (simulador em $SIM_URL, taxa=$rate centavos/XNO)."
    maybe_restart_backend
    ;;
  dev)
    if [[ $# -lt 3 ]]; then
      echo "Uso: $0 dev <rpc_url> <wallet_id> [cents_per_xno]" >&2
      exit 1
    fi
    rpc_url="$2"
    wallet_id="$3"
    rate="${4:-100000}"
    validate_wallet_id "$wallet_id"
    [[ "$rate" == 100000 ]] || { echo "Cotação fixa: 1 XNO = 1.000 MXC." >&2; exit 1; }
    stop_sim_daemon
    update_env_vars \
      "NANO_NETWORK=dev" \
      "NANO_RPC_URL=$rpc_url" \
      "NANO_WALLET_ID=$wallet_id" \
      "NANO_CENTS_PER_XNO=$rate" \
      "NANO_SIMULATOR=false" \
      "ALLOW_REAL_BETTING=false"
    echo "Modo DEV ativado ($rpc_url, taxa=$rate centavos/XNO)."
    maybe_restart_backend
    ;;
  live)
    if [[ $# -lt 3 ]]; then
      echo "Uso: $0 live <rpc_url> <wallet_id> <cents_per_xno>" >&2
      exit 1
    fi
    rpc_url="$2"
    wallet_id="$3"
    rate="${4:-100000}"
    validate_wallet_id "$wallet_id"
    [[ "$rate" == 100000 ]] || { echo "Cotação fixa: 1 XNO = 1.000 MXC." >&2; exit 1; }
    node -e '
      const [rpcUrl, expectedGenesis] = process.argv.slice(1);
      fetch(rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "version" }),
        signal: AbortSignal.timeout(5000),
      })
        .then(async r => {
          if (!r.ok) throw new Error("HTTP " + r.status);
          return r.json();
        })
        .then(v => {
          if (v.network !== "live" || v.network_identifier !== expectedGenesis) {
            throw new Error("Nó não pertence à rede live: " + JSON.stringify(v));
          }
          console.log("Nó Nano live validado:", v.network_identifier);
        })
        .catch(err => {
          console.error("Erro ao validar nó live:", err.message);
          process.exit(1);
        });
    ' "$rpc_url" "$LIVE_GENESIS"
    stop_sim_daemon
    update_env_vars \
      "NANO_NETWORK=live" \
      "NANO_RPC_URL=$rpc_url" \
      "NANO_WALLET_ID=$wallet_id" \
      "NANO_CENTS_PER_XNO=$rate" \
      "NANO_SIMULATOR=false" \
      "ALLOW_REAL_BETTING=true"
    echo "Modo LIVE ativado ($rpc_url, taxa=$rate centavos/XNO)."
    maybe_restart_backend
    ;;
  fund)
    if [[ $# -lt 2 ]]; then
      echo "Uso: $0 fund <nano_address> [amount_xno]" >&2
      exit 1
    fi
    addr="$2"
    amount_xno="${3:-10}"
    node -e '
      const [simUrl, to, amountStr] = process.argv.slice(1);
      if (!/^nano_[13][13456789abcdefghijkmnopqrstuwxyz]{59}$/.test(to)) {
        console.error("Endereço Nano inválido:", to);
        process.exit(1);
      }
      if (!/^\d{1,9}([.,]\d{1,30})?$/.test(amountStr)) {
        console.error("Valor XNO inválido:", amountStr);
        process.exit(1);
      }
      const [whole, frac = ""] = amountStr.replace(",", ".").split(".");
      const raw = (BigInt(whole) * (10n ** 30n) + BigInt(frac.padEnd(30, "0"))).toString();
      fetch(simUrl + "/ctl", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "fund", to, amount: raw }),
        signal: AbortSignal.timeout(5000),
      })
        .then(async r => {
          const data = await r.json();
          if (!r.ok || data.error) throw new Error(data.error || ("HTTP " + r.status));
          console.log("Depósito simulado enviado:", JSON.stringify({ to, amountXno: amountStr, block: data.hash }));
        })
        .catch(err => {
          console.error("Erro ao injetar fundos no simulador:", err.message);
          process.exit(1);
        });
    ' "$SIM_URL" "$addr" "$amount_xno"
    ;;
  -h|--help|help)
    usage
    ;;
  *)
    echo "Comando desconhecido: $cmd" >&2
    usage >&2
    exit 1
    ;;
esac
