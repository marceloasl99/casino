# Caixa Nano (XNO)

O caixa recebe e envia XNO por um nó Nano controlado pela própria casa. Não há gateway nem processador de pagamento de terceiros. A casa continua custodiando as chaves da carteira do nó.

## Estado atual (19/11/2026)

| Item | Situação |
| --- | --- |
| Código do backend (`backend/src/modules/nano/`) | Implementado (inclui `cashier.ts`, `cashier.router.ts` e `temp-admin.router.ts`) |
| Migrations `20261119000200_nano_cashier` e `20261119000300_nano_deposits` | **Aplicadas em produção** e em banco de teste (`matrix_nano_test`) |
| Backend em produção | **Em execução** no release `/opt/xcyber-matrix-casino-releases/nano-cashier.20261119T181317Z/backend`, processo PM2 `matrix-backend-mobile` (porta `13001`). `/api/health` 200 retorna `realBetting: true` e `cryptoNetwork: "live"`. |
| Taxa | Fixa no caixa: 1 XNO = 1.000 MXC. |
| Nó Nano | **Em execução (`live`)**: container Docker `matrix-nano-live` (`nanocurrency/nano:V28.2`), P2P na porta `7075`, RPC em `127.0.0.1:7076`, dados em `/var/lib/nano-live/Nano`. |
| Caixa em produção | **Ativo em `LIVE`** (`NANO_ALLOW_HTTP_LIVE=true`, `ALLOW_REAL_BETTING=true`). Contas Nano `live` derivadas para os usuários. |
| Frontend (`NanoCashier.tsx`, `wallet/page.tsx`, `admin.html`) | Publicado no processo PM2 `matrix-frontend-fixed` (porta `13008`). |
| Painel de gestão (sessão ADMIN) | Disponível em `/admin.html` e `/api/crypto-admin` (desativável com `DISABLE_TEMP_ADMIN=true`). |
| Testes de integração (`scripts/nano-cashier/e2e.mjs`) | 15 cenários passando no código-fonte (`tsx`) e em `dist/main.js` contra `matrix_nano_test`. |
| Backup do banco de produção | `/var/backups/xcyber-matrix-casino/pre-nano-cashier-20261119T181317Z.dump`, restaurado em banco separado com as mesmas contagens (6 usuários, 6 carteiras, 2.467 lançamentos, 1.381 rodadas, 3 migrations) |
| Rollback | Release antigo `/opt/xcyber-matrix-casino-releases/mobile-demo.vaolDM` intacto. Configuração PM2 anterior em `/var/backups/xcyber-matrix-casino/pm2.pre-nano-cashier-20261119T181317Z.dump` |

Para detalhes completos de operação 1-clique (`scripts/crypto-mode.sh`), modo simulador (`sim`), painel `admin.html` e runbook para subir em outro servidor, consulte [implantacao-e-operacao-crypto.md](implantacao-e-operacao-crypto.md).

## Configuração

| Variável | Significado |
| --- | --- |
| `NANO_NETWORK` | `dev` ou `live`. `live` só responde em HTTPS |
| `NANO_RPC_URL` | RPC do nó. Deve estar em rede interna; o RPC do nó não tem autenticação |
| `NANO_WALLET_ID` | Id da carteira do nó que guarda as chaves (64 caracteres hex) |


O caixa só liga quando `NANO_NETWORK`, `NANO_RPC_URL` e `NANO_WALLET_ID` estão todos válidos. O backend valida o `version` do nó contra o hash do bloco gênesis da rede escolhida, então um nó de outra rede é recusado.

## Operação do nó

- O nó precisa estar sincronizado e com a carteira desbloqueada. Com carteira bloqueada, `send` e `receive` falham.
- O RPC deve escutar apenas em loopback ou em rede interna, nunca na internet pública.
- Use primeiro a rede `dev` para validar o fluxo. Só depois aponte para `live`.

No ambiente DEV/SIM, depósitos e saques movimentam apenas o saldo de demonstração, com contas e pedidos de saque separados por rede. As apostas reais ficam bloqueadas.

## Regras financeiras

- **Depósito (cash in):** o backend lê o histórico da conta (`account_history`) e credita cada bloco de recebimento confirmado (`block_info`) uma única vez. A tabela `NanoDeposit` tem chave única por bloco. Depósitos recebidos automaticamente pelo nó também são creditados, na próxima consulta a `/account` ou `/receive`.
- **Conversão:** crédito arredonda para baixo. Débito de saque arredonda para cima.
- **Saque (cash out):** o valor mínimo de um novo saque é 10 XNO. O débito em `realBalance` é feito na mesma transação que cria o pedido de saque. Só então o envio é feito. Se o envio falhar, o pedido fica pendente com o débito reservado e é reenviado com o mesmo `requestId` na próxima consulta. Não há estorno automático.
- **Idempotência:** repetir um saque com o mesmo `requestId` e os mesmos dados não debita nem envia de novo. Com outro valor ou destino, responde 409.
- **Ledger:** depósitos geram `DEPOSIT_CRYPTO` e saques geram `WITHDRAW_CRYPTO`, ambos com `mode = REAL`.

## Testes

Pré-requisitos: um Postgres e um Redis descartáveis, com as migrations aplicadas num banco cujo nome contenha `test`.

```bash
cd backend
DATABASE_URL="postgresql://postgres@127.0.0.1:55432/matrix_nano_test?schema=public" ./node_modules/.bin/prisma migrate deploy

cd ..
NANO_TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:55432/matrix_nano_test" \
NANO_TEST_REDIS_URL="redis://127.0.0.1:16379" \
node scripts/nano-cashier/e2e.mjs
```

Para testar um release já compilado, acrescente `NANO_TEST_BACKEND_DIR=/caminho/do/release/backend`; o script então roda `dist/main.js` em vez do código-fonte.

O script sobe o backend real e um mock do RPC Nano (`scripts/nano-cashier/mock-nano.mjs`). O mock simula o comportamento que o código usa, mas não é um nó. Ele é a única validação feita até aqui. O script recusa bancos cujo nome não contenha `test`.

Os testes de lógica pura de conversão e configuração foram rodados com `tsx` a partir de um arquivo auxiliar fora do repositório.

O repositório também tem `scripts/test_nano_cashier.cjs`, que não foi criado nesta implementação. Ele espera um nó Nano dev com saldo e não foi executado.

## Limitações conhecidas

- A conciliação lê todo o histórico da conta a cada consulta. Aceitável com poucas contas; para volume maior, será preciso guardar um cursor por conta.
- A idempotência do `send` com `id` ainda não foi confirmada com transação real de saque em Mainnet. Ela depende disso para não duplicar um envio em caso de timeout.
- O nó Nano `live` (`matrix-nano-live`) está em sincronização contínua da Mainnet; depósitos e saques reais dependem de o bloco relevante estar processado e cimentado pelo nó.
- `NANO_ALLOW_HTTP_LIVE=true` e o painel `/admin.html` (`/api/crypto-admin`) estão habilitados para operação/homologação em HTTP na porta 80; antes da abertura pública em produção, recomenda-se configurar domínio com HTTPS/TLS, remover `NANO_ALLOW_HTTP_LIVE` e definir `DISABLE_TEMP_ADMIN=true`.
- `backend/src/modules/webhooks/webhook.service.ts` ainda chama `creditDeposit`. Continua inacessível por causa do 503 em `/api/webhooks`. Pode ser removido.
- `APP_REVISION` não foi atualizado, então `/api/health` ainda mostra `mobile-demo-3cd92f474a4f`.
- Nada foi commitado. Os arquivos criados/alterados seguem como modificações locais no workspace Git.
