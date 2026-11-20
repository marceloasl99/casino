# Implantação, Simulação e Operação do Caixa Crypto (Nano / XNO)

Este documento reúne o guia operacional do caixa cripto (**Nano / XNO**) do **xCyber MatriX Casino**, incluindo a troca rápida entre modos (`off`, `sim`, `dev`, `live`), roteiro de testes e o **runbook completo** para subir ou migrar o projeto para outro servidor.

---

## 1. Visão Geral e Arquitetura do Caixa Nano (XNO)

O caixa utiliza integração direta via JSON-RPC com um nó **Nano** controlado pela casa, sem gateways de pagamento externos (`backend/src/modules/nano/`).

- **Modelos de Dados (`backend/prisma/schema.prisma`)**:
  - `NanoAccount`: associa `userId` a um `index` único autoincremental e guarda `network`, `wallet` (`NANO_WALLET_ID`) e `address`.
  - `NanoDeposit`: armazena cada bloco de entrada (`block` único) para impedir crédito duplicado em `Wallet.realBalance`.
  - `NanoWithdrawal`: registra cada pedido de saque com deduplicação por `(userId, requestId)` e status (`PENDING`, `BROADCAST`, `CONFIRMED`).
  - `CreditLedger`: grava movimentações `DEPOSIT_CRYPTO` e `WITHDRAW_CRYPTO` com `mode = 'REAL'`.
- **Conversão e Precisão (`backend/src/modules/nano/cashier.ts`)**:
  - Valores on-chain são manipulados com `BigInt` em `raw` (`1 XNO = 10^30 raw`).
  - A conversão é fixa em 1 XNO = 1.000 MXC.
  - **Depósitos** arredondam para baixo (`floor`); **saques** arredondam para cima (`ceil`) e debitam `Wallet.realBalance` na mesma transação antes da chamada RPC `send`.
- **Segurança e Modos de Acesso em `live`**:
  - A rede `live` valida o `network_identifier` do bloco gênesis (`991CF190094C00F0B68E2E5F75F6BEE95A2E0BD93CEAA4A6734DB9F19B728948`) e, por padrão, exige conexão HTTPS (`req.secure === true`). Caso o ambiente esteja operando temporariamente em HTTP (porta 80 sem domínio/TLS), a variável `NANO_ALLOW_HTTP_LIVE=true` libera a rede `live` em HTTP via `isLiveAllowedOnRequest`.
  - Quando um usuário já possuía uma conta em `dev` ou sem a carteira `live` atual e não tem saques pendentes (`confirmed: false`), `accountFor` atualiza automaticamente `NanoAccount` para a nova rede/carteira e deriva o endereço correspondente no nó ativo.
  - Em `incomingBlocks` (`account_history`), o retorno `{"error": "Account not found"}` do nó Nano V28.2 real em endereços recém-criados (sem blocos on-chain) é tratado normalmente como histórico vazio (`[]`).
  - O RPC do nó Nano **não possui autenticação nativa** e deve ficar acessível apenas em `127.0.0.1` ou rede privada interna.

---

## 2. Operação em "1 Clique" (`scripts/crypto-mode.sh`)

O script `scripts/crypto-mode.sh` centraliza a troca entre os 4 perfis de operação no `.env` do backend (`backend/.env` por padrão, ou via `CRYPTO_ENV_FILE`):

| Modo | Aceita Cripto? | Apostas `REAL`? | Fonte RPC | Uso indicado |
| :--- | :---: | :---: | :--- | :--- |
| **`off`** | Não (`503` / UI oculta) | Bloqueadas (`403`) | *(vazio)* | Ambiente exclusivamente demonstrativo |
| **`sim`** | Sim (`dev` + simulador) | Bloqueadas | `http://127.0.0.1:18080` (`sim-daemon.mjs`) | Simulação completa sem nó Nano real |
| **`dev`** | Sim (`dev`) | Bloqueadas | Nó Nano real em rede `dev` | Homologação com blockchain de teste |
| **`live`** | Sim (`live`, exige HTTPS) | Liberadas | Nó Nano real Mainnet (`live`) | Produção com XNO real |

### Comandos principais

```bash
# Ver estado atual e testar resposta do RPC
./scripts/crypto-mode.sh status

# 1. Desligar crypto e travar apostas reais
./scripts/crypto-mode.sh off

# 2. Ligar modo simulador local (taxa padrão 100000 = 1000.00 MXC por XNO)
./scripts/crypto-mode.sh sim 100000

# 3. Apontar para um nó Nano real na rede dev
./scripts/crypto-mode.sh dev http://127.0.0.1:17076 <WALLET_ID_64_HEX> 100

# 4. Validar bloco gênesis e ativar rede live (Mainnet)
./scripts/crypto-mode.sh live http://127.0.0.1:7076 <WALLET_ID_64_HEX> 100
```

> **Reinício automático no PM2**: Para reiniciar automaticamente o processo do backend após trocar de modo, passe `CRYPTO_RESTART_PM2=<nome_do_processo>` (ex.: `CRYPTO_RESTART_PM2=matrix-backend ./scripts/crypto-mode.sh sim 100000`). Em modo `sim`, se quiser gerenciar o daemon simulador pelo PM2 (`matrix-nano-sim`), defina também `CRYPTO_USE_PM2=true`.

### Como simular depósitos no modo `sim`

1. **Pela interface web (`/wallet`)**: com `NANO_SIMULATOR=true`, o componente `NanoCashier.tsx` exibe o botão **"Simular depósito (+10 XNO)"**, que chama `POST /api/wallet/nano/simulate-deposit`, injeta 10 XNO no simulador, recebe o bloco e atualiza o saldo de demonstração.
2. **Pelo terminal**: copie o endereço exibido em `/wallet` e execute:
   ```bash
   ./scripts/crypto-mode.sh fund nano_1... 25.5
   ```
   Em seguida clique em **"Receber e atualizar saldo"** na interface.

### Troca de banco entre `sim`/`dev` e `live`

A tabela `NanoAccount` verifica se `entry.network === NANO_NETWORK` e `entry.wallet === NANO_WALLET_ID`. Se você usou o mesmo banco de dados em `sim` ou `dev` antes de migrar para `live`, limpe os registros de teste da rede `dev` antes de ativar `live`:

```sql
DELETE FROM "NanoWithdrawal";
DELETE FROM "NanoDeposit";
DELETE FROM "NanoAccount" WHERE network = 'dev';
```

*(Nunca execute esse `DELETE` em produção se já houver registros `live` ativos sem especificar o filtro adequado.)*

---

## 3. Suíte de Testes

### 3.1 Teste E2E automatizado com Mock RPC (`scripts/nano-cashier/e2e.mjs`)

Pré-requisitos: PostgreSQL e Redis de teste ativos, em um banco cujo nome contenha `test`.

```bash
# Criar banco de teste (caso ainda não exista) e aplicar migrations
psql postgresql://postgres:postgres@127.0.0.1:5432/postgres -c "CREATE DATABASE matrix_nano_test"

cd backend
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/matrix_nano_test?schema=public" ./node_modules/.bin/prisma migrate deploy

# Executar os 15 cenários E2E (depósito, concorrência, saque, idempotência, falha, simulate-deposit, aposta REAL e /api/crypto-admin)
cd ..
NANO_TEST_DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/matrix_nano_test" \
NANO_TEST_REDIS_URL="redis://127.0.0.1:6379" \
node scripts/nano-cashier/e2e.mjs
```

### 3.2 Teste contra nó Nano real em rede `dev` (`scripts/test_nano_cashier.cjs`)

Exige banco exclusivo de teste migrado, nó `dev` acessível e endereço de faucet financiado:

```bash
cd backend && npm run build && cd ..
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/matrix_nano_test?schema=public" \
NANO_NETWORK=dev \
NANO_RPC_URL="http://127.0.0.1:17076" \
NANO_WALLET_ID="<WALLET_ID_64_HEX>" \
NANO_TEST_FAUCET="<ENDERECO_FAUCET_FINANCIADO>" \
node scripts/test_nano_cashier.cjs
```

---

## 4. Runbook: Subindo do Zero em Outro Servidor

### 4.1 Requisitos e Firewall

- **SO recomendado**: Ubuntu 22.04 ou 24.04 LTS (x86_64).
- **Hardware**:
  - Cassino (Next.js + Express + Postgres + Redis): mínimo 2 vCPUs, 4 GB RAM, 40 GB SSD.
  - Nó Nano `live` (opcional no mesmo host, recomendado em VPS privada separada): +2 a 4 vCPUs, +8 GB RAM, +120 GB NVMe.
- **Regras de Firewall (UFW)**:
  - Liberar ao público: `22/tcp` (SSH), `80/tcp` (HTTP), `443/tcp` (HTTPS) e `7075/tcp` (P2P Nano, se rodar o nó).
  - Manter **fechadas** externamente (escutando apenas em `127.0.0.1`): `3000` (Frontend), `3001` (Backend), `5432` (PostgreSQL), `6379` (Redis), `7076` (RPC Nano), `18080` (Simulador).

### 4.2 Opção A — Instalação Nativa (PM2 + Nginx + PostgreSQL + Redis)

1. **Instalar dependências do sistema e Node.js 22**:
   ```bash
   sudo apt update && sudo apt upgrade -y
   sudo apt install -y curl git build-essential nginx postgresql postgresql-contrib redis-server certbot python3-certbot-nginx
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt install -y nodejs
   sudo npm install -g pm2
   sudo systemctl enable --now postgresql redis-server
   ```

2. **Criar banco PostgreSQL**:
   ```bash
   sudo -u postgres psql -c "ALTER USER postgres WITH PASSWORD 'TROQUE_ESTA_SENHA';"
   sudo -u postgres psql -c "CREATE DATABASE matrix_casino OWNER postgres;"
   ```

3. **Clonar o projeto e configurar `backend/.env`**:
   ```bash
   sudo mkdir -p /opt/xcyber-matrix-casino
   sudo chown -R "$USER:$USER" /opt/xcyber-matrix-casino
   git clone <URL_DO_REPOSITORIO> /opt/xcyber-matrix-casino
   cp /opt/xcyber-matrix-casino/.env.example /opt/xcyber-matrix-casino/backend/.env
   ```
   Edite `/opt/xcyber-matrix-casino/backend/.env`:
   ```dotenv
   PORT=3001
   NODE_ENV=production
   FRONTEND_URL=https://seudominio.com
   BIND_HOST=127.0.0.1
   TRUST_LOOPBACK_PROXY=true
   APP_REVISION=prod-1

   DATABASE_URL="postgresql://postgres:TROQUE_ESTA_SENHA@127.0.0.1:5432/matrix_casino?schema=public"
   REDIS_URL="redis://127.0.0.1:6379"
   JWT_SECRET="<SAIDA_DE_openssl_rand_-hex_32>"
   WEB3_ORIGIN=https://seudominio.com

   NANO_NETWORK=
   NANO_RPC_URL=
   NANO_WALLET_ID=
   NANO_SIMULATOR=false
   ALLOW_REAL_BETTING=false
   ```

4. **Compilar, rodar migrations e registrar no PM2**:
   ```bash
   cd /opt/xcyber-matrix-casino
   bash scripts/deploy.sh

   cd /opt/xcyber-matrix-casino/backend
   pm2 start dist/main.js --name matrix-backend

   cd /opt/xcyber-matrix-casino/frontend
   PORT=3000 pm2 start npm --name matrix-frontend -- start

   pm2 save
   pm2 startup
   ```

5. **Configurar Nginx e HTTPS (obrigatório para `NANO_NETWORK=live`)**:
   - Use `nginx/matrix.conf` como base em `/etc/nginx/sites-available/matrix.conf`, substituindo `frontend:3000` por `127.0.0.1:3000`, `backend:3001` por `127.0.0.1:3001` e `server_name` pelo domínio real.
   - Garanta `proxy_set_header X-Forwarded-Proto $scheme;` nos blocos `/api/`, `/socket.io/` e `/`, combinado com `TRUST_LOOPBACK_PROXY=true` no backend para que `req.secure` seja `true`.
   - Ative o site e gere o certificado SSL:
     ```bash
     sudo ln -s /etc/nginx/sites-available/matrix.conf /etc/nginx/sites-enabled/matrix.conf
     sudo rm -f /etc/nginx/sites-enabled/default
     sudo nginx -t && sudo systemctl reload nginx
     sudo certbot --nginx -d seudominio.com
     ```

### 4.3 Opção B — Instalação via Docker Compose

Para ambientes containerizados usando `docker-compose.yml`:

```bash
git clone <URL_DO_REPOSITORIO> /opt/xcyber-matrix-casino
cd /opt/xcyber-matrix-casino
cp .env.example .env
# Preencha JWT_SECRET, POSTGRES_PASSWORD, FRONTEND_URL e variáveis NANO_* no .env

docker compose up -d --build
docker compose exec backend ./node_modules/.bin/prisma migrate deploy
```

> Se usar Docker Compose em `live`, coloque um proxy reverso TLS (Nginx do host, Caddy ou Load Balancer) na frente da porta `80` repassando `X-Forwarded-Proto: https` e configure `TRUST_LOOPBACK_PROXY` / `trust proxy` conforme a topologia da rede Docker.

### 4.4 Provisionamento do Nó Nano (`live`)

1. Subir o nó com RPC estritamente em `127.0.0.1:7076`:
   ```bash
   mkdir -p /var/lib/nano-node/Nano

   docker run -d \
     --name nano_node \
     --restart unless-stopped \
     -p 7075:7075 \
     -p 127.0.0.1:7076:7076 \
     -v /var/lib/nano-node:/root \
     nanocurrency/nano:latest \
     nano_node --daemon --network=live \
     --config node.rpc_enable=true \
     --config rpc.enable_sign_hash=true \
     --config node.enable_voting=false
   ```
   *(Habilite `enable_control = true` em `/var/lib/nano-node/Nano/config-rpc.toml` somente se o RPC estiver isolado em `127.0.0.1` ou rede privada.)*

2. Verificar sincronia, criar a carteira e fazer backup offline da seed:
   ```bash
   curl -s -d '{"action":"block_count"}' http://127.0.0.1:7076
   curl -s -d '{"action":"wallet_create"}' http://127.0.0.1:7076
   # Guarde o valor retornado em "wallet" (64 hex chars = NANO_WALLET_ID)

   # Exporte e guarde a seed fora do servidor em local seguro!
   curl -s -d '{"action":"wallet_export","wallet":"<NANO_WALLET_ID>"}' http://127.0.0.1:7076
   ```

3. Ativar o modo `live` com 1 comando:
   ```bash
   CRYPTO_RESTART_PM2=matrix-backend ./scripts/crypto-mode.sh live http://127.0.0.1:7076 <NANO_WALLET_ID> 100
   ```

---

## 5. Backup e Migração entre Servidores

Para migrar para outro servidor sem risco de crédito duplicado ou reenvio de saques:

1. **No servidor de origem**:
   ```bash
   # 1. Desativar novas movimentações cripto antes do dump
   CRYPTO_RESTART_PM2=matrix-backend ./scripts/crypto-mode.sh off

   # 2. Gerar backup consistente do PostgreSQL
   PGDATABASE=matrix_casino MATRIX_BACKUP_DIR=/var/backups/xcyber-matrix-casino bash scripts/backup_db.sh
   ```
2. **Transferir arquivos**:
   - Copie o arquivo `.dump` gerado para o novo servidor.
   - Copie o backup seguro da seed da carteira Nano (ou os dados do nó parado).
3. **No servidor de destino**:
   ```bash
   # Restaurar PostgreSQL e garantir migrations atualizadas
   pg_restore --clean --if-exists --no-owner -d matrix_casino /caminho/do/matrix_db_TIMESTAMP.dump
   cd /opt/xcyber-matrix-casino/backend
   ./node_modules/.bin/prisma migrate deploy
   ```
   - No nó Nano do servidor novo, restaure a carteira com a mesma seed (`{"action":"wallet_create","seed":"<SEED>"}`).
   - Caso o novo nó gere um `NANO_WALLET_ID` diferente para a mesma seed, atualize o vínculo existente antes de religar o caixa:
     ```sql
     UPDATE "NanoAccount" SET wallet = '<NOVO_NANO_WALLET_ID>' WHERE network = 'live';
     ```
   - Por fim, execute `./scripts/crypto-mode.sh live ...` e valide `GET /api/health`, `GET /api/ready` e `GET /api/wallet/nano/status`.

---

## 6. Painel de Gestão (`admin.html` / `/api/crypto-admin`)

Desde a versão 5.0, todas as rotas de dados e de operação do painel exigem a sessão de uma conta ADMIN. O painel é o arquivo `admin.html` (na raiz e copiado para `frontend/public/admin.html`), servido por `backend/src/modules/nano/temp-admin.router.ts`:

- **Como acessar**:
  - Entre no site com uma conta ADMIN e abra `http://<SEU_HOST>/admin.html` no mesmo navegador. O painel envia o token da sessão em cada chamada.
  - Sem sessão ADMIN, as chamadas respondem `401` ou `403` e o painel pede o login.
  - Aberto como arquivo local, o painel não tem sessão e não funciona, a menos que o backend esteja com `TEMP_ADMIN_NO_AUTH=true`.
- **Ambiente isolado de homologação**: `TEMP_ADMIN_NO_AUTH=true` no `.env` do backend devolve o acesso sem login. O backend avisa no log ao iniciar. Não use essa opção em servidor acessível pela internet: entre as rotas estão a que exporta a seed da carteira e a que ajusta saldo real.
- **O que o painel permite fazer**:
  - Trocar entre **PROD · CRYPTO REAL (`LIVE`)**, **SIMULADOR (`SIM`)** e **SOMENTE DEMO (`OFF`)** com **1 clique**, além de alternar `ALLOW_REAL_BETTING` e configurar nó `DEV`/`LIVE` externo.
  - Acompanhar telemetria em tempo real do nó Nano (`blockCount` sincronizados/cimentados, `walletInfo`), copiar `Wallet ID`, revelar backup da seed (`GET /wallet-seed`) e gerar nova carteira no nó (`POST /wallet-create`).
  - Criar usuários de teste (`POST /create-test-user`), gerar/sincronizar endereços Nano (`POST /open-account`), simular depósitos (`+10 XNO` / `+100 XNO` no modo `SIM`), disparar saques XNO (`POST /test-withdraw`) e ajustar saldos `DEMO`/`REAL` (`POST /adjust-balance`).
  - Limpar contas `dev` ao migrar o banco para `live` (`POST /reset-dev-accounts`).
  - Acompanhar métricas do caixa e as tabelas de `NanoDeposit` e `NanoWithdrawal`.
  - **Gerir as contas de usuário (v6.0)**: buscar e filtrar, abrir a ficha, corrigir o e-mail, marcar ou desmarcar a confirmação, bloquear e desbloquear, encerrar sessões e enviar a redefinição de senha. Ver [contas-e-email.md](contas-e-email.md).
  - **Acompanhar os e-mails enviados (v6.0)**: situação do envio, últimas mensagens e e-mail de teste. Sem SMTP configurado, é aqui que os códigos aparecem.
  - **Consultar o registro das ações de gestão (v6.0)**: quem fez o quê e quando, incluindo ajuste de saldo, troca de modo, saque disparado pela gestão e consulta da seed.
- **Correção importante na 6.0**: da 2.5.0 até a 5.0 o script do painel tinha um erro de sintaxe e não rodava em nenhum navegador (a tela ficava em "Carregando…"); as rotas da API funcionavam, mas só por chamada direta. A 6.0 corrige o erro e as ações que enviavam dados diferentes do que a API espera (apostas reais, ajuste de saldo, tabelas e números do nó). O ajuste de saldo agora é informado em MXC.
- **Como desativar antes de abrir ao público**:
  - Para desligar o painel inteiro: defina `DISABLE_TEMP_ADMIN=true` no `.env` do backend e remova `admin.html` de `frontend/public/admin.html`. Todas as rotas `/api/crypto-admin/*` e `/admin.html` passam a responder `404`, e a gestão de contas fica indisponível.
  - Para manter a gestão de contas: deixe `DISABLE_TEMP_ADMIN=false`, remova `TEMP_ADMIN_NO_AUTH` (o painel passa a exigir uma conta ADMIN) e libere `/admin.html` e `/api/crypto-admin/` só para os IPs da operação no proxy.
  - No `docker-compose.yml`, `DISABLE_TEMP_ADMIN` já vem `true` por padrão.

---

## 7. Registro do Que Foi Implementado e Publicado (19/11/2026)

### 7.1 Nó Nano V28.2 Mainnet (`live`)
- Container Docker `matrix-nano-live` (`nanocurrency/nano:V28.2`) em execução com `--restart unless-stopped`, porta P2P `7075` e RPC isolado em `127.0.0.1:7076`.
- Dados e configurações persistidos em `/var/lib/nano-live/Nano` (`config-node.toml` com `[rpc] enable = true` e `[node] enable_voting = false`; `config-rpc.toml` com `address = "::ffff:0.0.0.0"`, `enable_control = true`, `port = 7076`).
- Carteira mestra gerada e validada no nó `live`, com ID persistido em `/var/lib/nano-live/wallet-id.txt` e backup da seed em `/var/lib/nano-live/wallet-seed.txt` (`chmod 600`, fora do repositório Git).
- Endereços `live` derivados para os 6 usuários existentes na base de produção.

### 7.2 Backend (`backend/src/`)
- [cashier.ts](file:///root/xcyber-matrix-casino/backend/src/modules/nano/cashier.ts) e [cashier.router.ts](file:///root/xcyber-matrix-casino/backend/src/modules/nano/cashier.router.ts):
  - `isSimulatorEnabled()` e `simulateDeposit()` com rota `POST /api/wallet/nano/simulate-deposit` (ativa apenas com `NANO_NETWORK=dev` e `NANO_SIMULATOR=true`).
  - `isLiveAllowedOnRequest()` (`NANO_ALLOW_HTTP_LIVE=true`), migração automática de `NanoAccount` entre redes/carteiras sem saque pendente e tratamento de `"Account not found"` em `account_history`.
  - `GET /api/wallet/nano/status` retornando `{ network, simulator, realBetting }`.
- [temp-admin.router.ts](file:///root/xcyber-matrix-casino/backend/src/modules/nano/temp-admin.router.ts): API de gestão com sessão ADMIN em `/api/crypto-admin`, incluindo auto-criação/carregamento da carteira `live` (`ensureLiveWallet`), telemetria do nó e sincronização com `scripts/crypto-mode.sh` e `.env` ativo.
- [games.router.ts](file:///root/xcyber-matrix-casino/backend/src/modules/games/games.router.ts), [mines.router.ts](file:///root/xcyber-matrix-casino/backend/src/modules/games/mines/mines.router.ts) e [crash.router.ts](file:///root/xcyber-matrix-casino/backend/src/modules/games/crash/crash.router.ts):
  - Liberação de apostas `mode = 'REAL'` controlada por `ALLOW_REAL_BETTING=true`.
  - Suporte completo a `mode: 'DEMO' | 'REAL'` em Mines (`/start`, `/reveal`, `/cashout`, `/current`) e Crash (`/start`, `/current`, `advanceRound`, `settleDueCrashRounds`).
- [admin.service.ts](file:///root/xcyber-matrix-casino/backend/src/modules/admin/admin.service.ts): retorno de `totalWithdrawnMxc` e `pendingNanoWithdrawalsCount` em `getSystemStats()`.
- [main.ts](file:///root/xcyber-matrix-casino/backend/src/main.ts): `GET /api/health` expondo `realBetting` e `cryptoNetwork`, além das rotas `/api/crypto-admin` e `/admin.html`.

### 7.3 Frontend (`frontend/src/` e `admin.html`)
- [store.ts](file:///root/xcyber-matrix-casino/frontend/src/lib/store.ts): `fetchServerStatus()` consulta `/api/health` em `initFromStorage()` e ativa `realBettingEnabled`, `cryptoNetwork` e `mode: 'REAL'` automaticamente quando o servidor está em modo real.
- Adaptação automática de textos (modo real/crypto vs. modo demonstração) em [layout.tsx](file:///root/xcyber-matrix-casino/frontend/src/app/layout.tsx), [lobby/page.tsx](file:///root/xcyber-matrix-casino/frontend/src/app/lobby/page.tsx), [login/page.tsx](file:///root/xcyber-matrix-casino/frontend/src/app/(auth)/login/page.tsx), [wallet/page.tsx](file:///root/xcyber-matrix-casino/frontend/src/app/wallet/page.tsx), [Navbar.tsx](file:///root/xcyber-matrix-casino/frontend/src/components/ui/Navbar.tsx) e [games/[gameType]/[variant]/page.tsx](file:///root/xcyber-matrix-casino/frontend/src/app/games/[gameType]/[variant]/page.tsx).
- [MinesGame.tsx](file:///root/xcyber-matrix-casino/frontend/src/components/casino/MinesGame.tsx) e [CrashGame.tsx](file:///root/xcyber-matrix-casino/frontend/src/components/casino/CrashGame.tsx): leitura de `mode` e `realBalance` da store.
- [NanoCashier.tsx](file:///root/xcyber-matrix-casino/frontend/src/components/ui/NanoCashier.tsx): carregamento automático da conta ao abrir `/wallet`, sincronização com `fetchWallet()` após depósito/saque e botão **"Simular depósito (+10 XNO)"** quando `simulator: true`.
- [history/page.tsx](file:///root/xcyber-matrix-casino/frontend/src/app/history/page.tsx): tradução do evento `WITHDRAW_CRYPTO` para `'Saque'`.

### 7.4 Automação, Testes e Publicação Ativa
- Criados [scripts/crypto-mode.sh](file:///root/xcyber-matrix-casino/scripts/crypto-mode.sh) e [scripts/nano-cashier/sim-daemon.mjs](file:///root/xcyber-matrix-casino/scripts/nano-cashier/sim-daemon.mjs).
- Atualizados [scripts/nano-cashier/mock-nano.mjs](file:///root/xcyber-matrix-casino/scripts/nano-cashier/mock-nano.mjs) e [scripts/nano-cashier/e2e.mjs](file:///root/xcyber-matrix-casino/scripts/nano-cashier/e2e.mjs) (15 cenários validados contra `matrix_nano_test`).
- Publicado nos releases ativos do PM2 na porta 80 (Nginx):
  - Backend: `/opt/xcyber-matrix-casino-releases/nano-cashier.20261119T181317Z/backend` (processo `matrix-backend-mobile`, porta `13001`, `.env` em `/etc/xcyber-matrix-casino/mobile-demo.env`).
  - Frontend: `/opt/xcyber-matrix-casino-releases/matrix-art.GFQS2P/frontend` (processo `matrix-frontend-art`, porta `13005`).

