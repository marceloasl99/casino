# Referência da API

Todas as rotas ficam sob `/api` e trocam JSON. Valores em dinheiro vão e voltam em **centavos de MXC** (`betCents: 1000` são 10,00 MXC), salvo quando o nome do campo diz outra coisa (`amountMxc`, `amountXno`).

## Convenções

| Assunto | Regra |
| :--- | :--- |
| Sessão | Cabeçalho `Authorization: Bearer <token>`. O token vem do cadastro ou do login e vale 7 dias. |
| Modo | Campo `mode`: `"DEMO"` (padrão) ou `"REAL"`. Aposta com `"REAL"` responde 403 quando as apostas com saldo real estão desligadas. |
| Erros | `{ "error": "texto" }`, quase sempre com `code`. O texto das rotas de conta, caixa e banca é em português; alguns erros de validação dos jogos ainda são em inglês. |
| Limite de requisições | 180 por minuto por IP em cada grupo de rotas. Acima disso, 429. |
| Corpo | JSON de até 32 kB. |

Marcas usadas abaixo: 🔓 pública, 🔒 exige sessão, ✉️ exige sessão com e-mail confirmado, 🛡️ exige sessão de administrador.

Erros de sessão, em qualquer rota protegida:

| Resposta | Significado |
| :--- | :--- |
| `401` sem `code` | Token ausente, inválido ou vencido. |
| `401 SESSION_REVOKED` | As sessões da conta foram encerradas. Entrar de novo. |
| `403 ACCOUNT_BLOCKED` | Conta bloqueada pela gestão. |
| `403 EMAIL_NOT_VERIFIED` | Rota do caixa com e-mail não confirmado. |

## Estado do servidor

| Rota | O que devolve |
| :--- | :--- |
| 🔓 `GET /api/health` | `status`, `version`, `revision` (de `APP_REVISION`), `realBetting`, `cryptoNetwork`, `gameOdds`, `mxcPerXno`. |
| 🔓 `GET /api/ready` | `READY` (200) se PostgreSQL e Redis respondem; `DEGRADED` (503) se não. |

## Conta

| Rota | Corpo | O que faz |
| :--- | :--- | :--- |
| 🔓 `POST /api/auth/register` | `{username, email, password}` | Cria a conta com 10.000,00 MXC de demonstração, envia o código de confirmação e devolve `{token, user, verification}`. 10 por hora por IP. |
| 🔓 `POST /api/auth/login` | `{username, password}` | `username` aceita o e-mail. Devolve `{token, user}`. 30 a cada 10 minutos por IP. |
| 🔒 `GET /api/auth/me` | — | Dados da conta: `email`, `emailVerified`, `pendingEmail`, `role`, `hasPassword`, preferências e saldos. |
| 🔒 `PUT /api/auth/preferences` | `{preferences}` | Tema, volume, som e movimento reduzido. |
| 🔒 `POST /api/auth/email/send-code` | — | Reenvia o código de confirmação. |
| 🔒 `POST /api/auth/email/confirm` | `{code}` | Confirma o e-mail cadastrado. |
| 🔒 `POST /api/auth/email/change` | `{email, password}` | Cadastra ou troca o e-mail: envia o código ao endereço novo. |
| 🔒 `POST /api/auth/email/change/confirm` | `{code}` | Conclui a troca. |
| 🔒 `POST /api/auth/email/change/cancel` | — | Desiste da troca em andamento. |
| 🔒 `POST /api/auth/password/change` | `{currentPassword, newPassword}` | Troca a senha, encerra as outras sessões e devolve um token novo. |
| 🔓 `POST /api/auth/password/forgot` | `{email}` | Envia o código de redefinição. A resposta é a mesma, exista ou não a conta. 6 por hora por IP. |
| 🔓 `POST /api/auth/password/reset` | `{email, code, newPassword}` | Define a senha nova e devolve a sessão. 12 por hora por IP. |
| 🔒 `POST /api/auth/sessions/revoke` | — | Encerra as outras sessões e devolve um token novo. |

Quando um código é enviado, a resposta traz `sentTo` (e-mail mascarado), `expiresInSeconds`, `resendInSeconds` e `delivery` (`"email"`, ou `"outbox"` quando o servidor não tem SMTP).

Erros de código: `CODE_WRONG` (com `attemptsLeft`), `CODE_EXPIRED`, `CODE_LOCKED`, `CODE_MISMATCH`, `CODE_COOLDOWN` (com `retryInSeconds`), `CODE_LIMIT`, `EMAIL_FAILED`. Erros de cadastro: `INVALID_USERNAME`, `USERNAME_TAKEN`, `WEAK_PASSWORD`. Limite por IP: `RATE_LIMITED`. Regras completas em [contas-e-email.md](contas-e-email.md).

### Login por carteira Web3

Só funciona com `WEB3_ORIGIN` definido (uma origem HTTPS). Sem isso as rotas respondem 503. Aceita carteiras com chave privada nas redes Ethereum e Polygon; carteiras de contrato não são suportadas. A conta criada assim não tem senha nem e-mail.

| Rota | O que faz |
| :--- | :--- |
| 🔓 `GET /api/auth/web3/config` | `{enabled}`. |
| 🔓 `GET /api/auth/web3/nonce?address=&chainId=` | Cria o desafio SIWE (válido por 5 minutos, uso único). `chainId` 1 (Ethereum) ou 137 (Polygon). |
| 🔓 `POST /api/auth/web3/verify` | `{nonce, signature}`. Confere a assinatura e a origem e devolve a sessão. |

## Carteira

| Rota | O que faz |
| :--- | :--- |
| 🔒 `GET /api/wallet` | `demoBalance`, `realBalance` (centavos), versões formatadas e `lastDemoRefillAt`. |
| 🔒 `POST /api/wallet/refill-demo` | Repõe o saldo de demonstração em 10.000,00 MXC. Uma vez por minuto; imediata se o saldo estiver abaixo de 500,00 MXC. |
| 🔒 `GET /api/wallet/ledger?limit=50&mode=&days=` | Extrato do livro-razão. `mode`: `DEMO` ou `REAL`; `days`: `7` ou `30`. |

## Caixa Nano

Todas exigem sessão. As rotas `POST` exigem e-mail confirmado. Regras em [nano-cashier.md](nano-cashier.md).

| Rota | Corpo | O que faz |
| :--- | :--- | :--- |
| 🔒 `GET /api/wallet/nano/status` | — | `network` (`dev`, `live` ou `null` com o caixa desligado), `simulator`, `realBetting`, `emailVerified`. |
| ✉️ `POST /api/wallet/nano/account` | `{network?}` | Endereço de depósito, saldo no nó, saldos em MXC, cotação e os 10 saques mais recentes. Também credita depósitos confirmados e retoma um saque pendente. |
| ✉️ `POST /api/wallet/nano/receive` | `{network?}` | Recebe os blocos pendentes no nó e devolve o mesmo que `/account`. |
| ✉️ `POST /api/wallet/nano/withdraw/code` | `{destination, amount, requestId}` | Confere o saque e envia ao e-mail da conta o código que autoriza só aquele pedido. `amount` em XNO; `requestId` com 32 caracteres hexadecimais. |
| ✉️ `POST /api/wallet/nano/withdraw` | os mesmos campos mais `code` | Cria o saque. Repetir o mesmo `requestId` com os mesmos dados só retoma o envio: não pede outro código, não debita nem envia de novo. Com outro valor ou destino, 409. |
| ✉️ `POST /api/wallet/nano/simulate-deposit` | `{amount?}` | Só com o simulador ligado (`NANO_NETWORK=dev` e `NANO_SIMULATOR=true`). |

Se o corpo traz `network` e o ambiente mudou desde que a tela foi carregada, a resposta é 409 ("O ambiente mudou"). Saque mínimo: 10 XNO. Situação de um saque: `PENDING`, `BROADCAST` ou `CONFIRMED`.

## Jogos

Todas as rotas de aposta exigem sessão e aceitam `mode` e `clientSeed` (texto de até 64 caracteres, opcional).

Com saldo real, uma aposta que a banca não cobre responde `409` com `code: "BANK_LIMIT"`, a mensagem para o jogador e, quando há, `maxBetCents`. Nada é debitado.

### Mines

| Rota | Corpo | O que faz |
| :--- | :--- | :--- |
| 🔒 `POST /api/games/mines/start` | `{betCents, mineCount, variant?, requestId?, mode}` | Abre a rodada. `mineCount` de 1 a 24. `requestId` (32 hex) torna o pedido repetível: reenviar devolve a mesma rodada. |
| 🔒 `POST /api/games/mines/reveal` | `{tileIndex, sessionId?, mode}` | Abre uma casa (0 a 24). |
| 🔒 `POST /api/games/mines/cashout` | `{sessionId?, mode}` | Retira o acumulado. Exige ao menos uma casa aberta. |
| 🔒 `GET /api/games/mines/current?mode=` | — | Rodada aberta, para retomar. |

### Crash

| Rota | Corpo | O que faz |
| :--- | :--- | :--- |
| 🔒 `POST /api/games/crash/start` | `{betCents, autoCashoutMultiplier?, variant?, mode}` | Abre a rodada. Retirada automática de 1,01 até o teto. A resposta traz `cashoutCapped: true` quando a banca limitou o prêmio. |
| 🔒 `POST /api/games/crash/cashout` | `{sessionId?}` | Retira no multiplicador confirmado pelo relógio do servidor. |
| 🔒 `POST /api/games/crash/sync` | `{sessionId?}` | Atualiza o estado sem retirar. |
| 🔒 `GET /api/games/crash/current` | — | Rodada aberta, para retomar. |
| 🔓 `GET /api/games/crash/history` | — | Pontos de parada das 20 rodadas mais recentes. |

### Plinko

| Rota | Corpo | O que faz |
| :--- | :--- | :--- |
| 🔓 `GET /api/games/plinko/configs` | — | Tabelas de multiplicadores por fileiras e risco. |
| 🔒 `POST /api/games/plinko/drop` | `{betCents, rows, risk, mode}` | Lança uma peça. `rows`: 8, 12 ou 16; `risk`: `low`, `medium` ou `high`. Devolve o caminho, a faixa e o prêmio. |

### Roleta

| Rota | Corpo | O que faz |
| :--- | :--- | :--- |
| 🔒 `POST /api/games/roulette/spin` | `{variant, bets, mode}` | `variant`: `european`, `american` ou `speed`. `bets` é uma lista de `{type, value, amountCents}`. |

Tipos de aposta e o `value` de cada um: `straight` (número, ou `"00"` na americana), `split` (2 números vizinhos), `street` (3 em linha), `corner` (4 em quadrado), `sixline` (6 seguidos), `dozen` e `column` (1, 2 ou 3), e `red`, `black`, `even`, `odd`, `low`, `high` (sem `value`).

### Blackjack

| Rota | Corpo | O que faz |
| :--- | :--- | :--- |
| 🔒 `POST /api/games/blackjack/deal` | `{variant, betsCents, mode}` | `variant`: `classic`, `multihand` ou `surrender`. `betsCents` é uma lista: uma aposta, ou até 3 em `multihand`. |
| 🔒 `POST /api/games/blackjack/action` | `{action}` | `hit`, `stand`, `double`, `split` ou `surrender` (só na mesa `surrender`). |
| 🔒 `GET /api/games/blackjack/current` | — | Mão aberta, para retomar depois de recarregar a página. |

### Caça-níqueis

| Rota | Corpo | O que faz |
| :--- | :--- | :--- |
| 🔓 `GET /api/games/slots/configs` | — | Grade, linhas, símbolos e tabela de pagamentos das seis máquinas. |
| 🔓 `GET /api/games/slots/jackpot?mode=` | — | Prêmio do jackpot em jogo: `jackpotCents`, `jackpotMxc`, `jackpotXno`. |
| 🔒 `GET /api/games/slots/state?machine=&mode=` | — | Rodadas grátis guardadas naquela máquina. |
| 🔒 `POST /api/games/slots/spin` | `{machine, betCents, mode}` | `machine`: `red_pill`, `matrix_code`, `oracle`, `morpheus`, `cyber_fruits` ou `neon_vault`. Havendo rodada grátis, ela é usada e nada é debitado. |

A resposta do giro traz `jackpot: {isHit, jackpotCents}` e, no acerto, `playerPrizeCents`. Percentuais e o pote interno nunca aparecem aqui.

### Comuns a todos os jogos

| Rota | O que devolve |
| :--- | :--- |
| 🔓 `GET /api/games/odds` | Parâmetros de pagamento ativos e a descrição de cada um. |
| 🔓 `GET /api/games/pulse` | Conexões, rodadas e volume em 24 h, prêmio do jackpot por modo e os 5 maiores prêmios do dia. Resposta guardada por 15 s. |
| 🔓 `GET /api/games/live-feed?limit=20` | Rodadas recentes de todos os jogadores. |
| 🔓 `GET /api/games/leaderboard?period=&mode=` | Ranking: maiores prêmios, maiores multiplicadores e mais rodadas. `period`: `24h`, `7d` (padrão) ou `30d`. Guardada por 30 s. |
| 🔒 `GET /api/games/stats/me?mode=` | Totais do jogador, quebra por jogo e resultado diário dos últimos 30 dias. |
| 🔒 `GET /api/games/history?limit=30&mode=&game=&days=` | Rodadas do jogador, com sementes. `limit` até 100; `game`: nome do jogo; `days`: `7` ou `30`. |
| 🔓 `POST /api/games/verify-fair` | `{serverSeed, clientSeed?, nonce?, rngVersion?, mineCount?}`. Devolve o hash da semente, o HMAC e, para Mines e Crash, o resultado recalculado. Ver [jogos.md](jogos.md#verificação-das-rodadas). |

## Administração

Todas exigem sessão de administrador, sem exceção.

| Rota | Corpo | O que faz |
| :--- | :--- | :--- |
| 🛡️ `GET /api/admin/stats` | — | Totais: usuários, rodadas, apostado, prêmios, resultado, retorno observado, depósitos e saques, e a quebra por jogo. |
| 🛡️ `GET /api/admin/users` | — | 50 contas com saldos. A lista completa, com busca, está em `/api/crypto-admin/users`. |
| 🛡️ `GET /api/admin/rounds` | — | 100 rodadas mais recentes de todos os jogadores, com os dados de auditoria. |
| 🛡️ `POST /api/admin/adjust-balance` | `{targetUserId, mode, deltaCents, reason}` | Ajusta o saldo de **demonstração**. Para saldo real responde 403: use o painel de gestão. |
| 🛡️ `GET /api/admin/activity` | — | Quem está conectado, em qual jogo, e o resultado da casa no dia, na semana e no mês (saldo real). |
| 🛡️ `GET /api/admin/monthly-games?month=AAAA-MM` | — | Fechamento mensal por jogo, saldo real. |
| 🛡️ `GET /api/admin/game-odds` | — | Parâmetros ativos e gravados de pagamento (`gameOdds`). |
| 🛡️ `PUT /api/admin/game-odds` | os seis parâmetros | Grava os parâmetros de pagamento. Valem depois de reiniciar o backend. |
| 🛡️ `GET /api/admin/win-rates` | — | Taxas de acerto selecionáveis (`0` a `100`) por jogo e tipo de aposta (`winRates`). |
| 🛡️ `PUT /api/admin/win-rates` | `{chave: numero, ...}` | Atualiza em tempo real e grava em `win-rates.json` as taxas de acerto por jogo/escolha. |
| 🛡️ `GET /api/admin/invoices` | — | Faturas do gateway anterior. Nenhuma nova é criada. |

### Banca

| Rota | Corpo | O que faz |
| :--- | :--- | :--- |
| 🛡️ `GET /api/admin/bank` | — | Saldos (MXC e XNO), passivo dos jogadores, regras, limite por rodada, rodadas abertas e os 30 últimos movimentos. |
| 🛡️ `POST /api/admin/bank/set-base-xno` | `{amountXno, note?}` | Define o saldo de prêmios para a base informada em XNO (`1 XNO = 1.000 MXC`). |
| 🛡️ `POST /api/admin/bank/allocate` | `{amountMxc, note?}` | Aporte no saldo de prêmios. |
| 🛡️ `POST /api/admin/bank/withdraw` | `{amountMxc, note?}` | Retirada do saldo livre de prêmios. |
| 🛡️ `POST /api/admin/bank/retained-to-pool` | `{amountMxc, note?}` | Passa lucro retido para prêmios. |
| 🛡️ `POST /api/admin/bank/withdraw-retained` | `{amountMxc, note?}` | Saque do lucro retido. |
| 🛡️ `PUT /api/admin/bank/config` | `{retainPercent, maxRoundPercent}` | Retenção de 0 a 100; limite por rodada de 1 a 100. |

Campos de `GET /api/admin/bank`, em centavos e XNO: `prizePoolCents` (`prizePoolXno`), `reservedCents` (`reservedXno`), `freeCents` (`freeXno`), `roundLimitCents` (`roundLimitXno`), `retainedCents` (`retainedXno`), `collectedCents` (`collectedXno`), `jackpotPotCents` (`jackpotPotXno`), `playersRealBalanceCents` (`playersRealBalanceXno`), `playersDemoBalanceCents`, `gameResultCents`, `peakResultCents`, `totalStakedCents`, `totalPaidCents`; mais `retainPercent`, `maxRoundPercent`, `openRounds`, `startedAt` e `entries`. Significado de cada saldo em [banca.md](banca.md).

## Painel de gestão

Rotas em `/api/crypto-admin`, usadas pelo `admin.html`. Exigem sessão de administrador, **salvo com `TEMP_ADMIN_NO_AUTH=true`**, que as abre sem login. Com `DISABLE_TEMP_ADMIN=true`, todas respondem 404. Toda rota que altera algo grava uma linha no registro de ações.

### Monitor LIVE, banca e odds

| Rota | Corpo | O que faz |
| :--- | :--- | :--- |
| `GET /online-players` | — | Lista de clientes online/recentes, atividade atual, tempo online, saldos, gastos/ganhos e feed ao vivo. |
| `GET /online-players/:id` | — | Detalhe técnico do cliente: presença, quebra por jogo, sessões abertas, últimas 25 rodadas e 20 lançamentos do razão. |
| `GET /bank` · `PUT /bank/config` · `POST /bank/:move` | idem `/api/admin/bank` | Mesmas operações da banca integradas ao painel (`set-base-xno`, `allocate`, `withdraw`, `retained-to-pool`, `withdraw-retained`). |
| `GET /win-rates` · `PUT /win-rates` | `{chave: numero, ...}` | Consulta e atualização imediata das taxas de acerto por jogo e escolha (`winRates`). |

### Caixa e ambiente

| Rota | Corpo | O que faz |
| :--- | :--- | :--- |
| `GET /state` | — | Modo, nó, estatísticas, contas, depósitos, saques e como o painel está protegido. |
| `POST /mode` | `{mode, rpcUrl?, walletId?}` | Troca o modo do caixa: `off`, `sim`, `dev` ou `live`. Grava no `.env` e vale na hora. |
| `POST /toggle-real-betting` | `{allow}` | Liga ou desliga as apostas com saldo real. Ligar exige o modo `live`. |
| `POST /require-login` | — | Passa a exigir login no painel. Só aceita pedido de uma sessão de administrador. |
| `POST /wallet-create` | `{rpcUrl?, forceNew?}` | Cria ou carrega a carteira no nó. |
| `GET /wallet-seed` | — | Devolve a seed da carteira do nó. Fica no registro de ações. |
| `POST /reset-dev-accounts` | — | Apaga contas, depósitos e saques da rede `dev`. |

### Operações em uma conta

| Rota | Corpo | O que faz |
| :--- | :--- | :--- |
| `POST /adjust-balance` | `{userId, mode, deltaMxc, reason}` | Ajusta saldo de demonstração ou real, em MXC. Saldo real só no modo `live`. |
| `POST /open-account` | `{userId}` | Gera ou sincroniza o endereço Nano da conta. |
| `POST /simulate-deposit` | `{userId, amountXno?}` | Depósito simulado (só com o simulador). |
| `POST /test-withdraw` | `{userId, destination, amountXno}` | Saque disparado pela gestão. Não pede o código do jogador. Sem botão no painel. |
| `POST /create-test-user` | `{username?, password?, email?, role?}` | Cria conta de teste com e-mail confirmado (`USER` ou `ADMIN`) e senha sorteada ou informada. |

### Contas, e-mails e registro

| Rota | Corpo | O que faz |
| :--- | :--- | :--- |
| `GET /users?search=&filter=&page=&pageSize=` | — | Lista, busca e contagens por situação. |
| `GET /users/:id` | — | Ficha: códigos pendentes, e-mails e ações. |
| `POST /users/:id/email` | `{email, verified}` | Corrige o e-mail. |
| `POST /users/:id/verify-email` | `{verified}` | Marca ou desmarca a confirmação (também promove `pendingEmail`). |
| `POST /users/:id/simulate-code` | `{purpose?, email?}` | Simula código de 6 dígitos na tela sem cooldown e grava na caixa de saída. |
| `POST /users/:id/login-session` | — | Emite sessão JWT da conta para entrada direta pelo painel de testes. |
| `POST /users/:id/resend-verification` | — | Reenvia o código de confirmação. |
| `POST /users/:id/block` · `/unblock` | `{reason}` | Bloqueia ou desbloqueia. |
| `POST /users/:id/revoke-sessions` | — | Encerra as sessões. |
| `POST /users/:id/send-password-reset` | — | Envia o código de redefinição. |
| `POST /users/:id/role` | `{role}` | `"ADMIN"` ou `"USER"`. |
| `GET /emails` · `GET /email-config` | — | Caixa de saída e configuração do envio. A senha do SMTP nunca é devolvida. |
| `POST /email-config` | `{host, port, secure, user, pass, from, keepBody, siteUrl}` | Confere no servidor SMTP e grava. `host` vazio desliga o envio. |
| `POST /email-test` | `{to}` | Envia um e-mail de teste. |
| `GET /actions` | — | Registro das ações de gestão. |

## Rotas desligadas

`/api/crypto/*` e `/api/webhooks/*` respondem 503. São do gateway de pagamento anterior; o caixa Nano não as usa.

## Tempo real

Socket.IO em `/socket.io`. O token vai em `auth: { token }`. Os eventos estão em [arquitetura.md](arquitetura.md#tempo-real).
