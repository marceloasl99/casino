# Arquitetura

Como o sistema é montado, onde fica cada regra e o que acontece com o dinheiro em uma aposta. Para instalar, veja o [manual de instalação](manual-de-instalacao-e-seguranca.md); para as rotas, a [referência da API](api.md).

## Componentes

```mermaid
flowchart LR
    Navegador["Navegador"]
    Nginx["Nginx<br/>(80 / 443)"]
    Front["Frontend Next.js 14<br/>(porta 3000)"]
    Back["Backend Node.js 22 + Express<br/>(porta 3001)"]
    PG[("PostgreSQL 16")]
    Redis[("Redis 7")]
    Nano["Nó Nano<br/>(RPC 7076)"]
    SMTP["Servidor SMTP"]

    Navegador -->|HTTPS e WebSocket| Nginx
    Nginx -->|páginas e /admin.html| Front
    Nginx -->|/api e /socket.io| Back
    Back --> PG
    Back --> Redis
    Back -->|JSON-RPC, rede interna| Nano
    Back -->|e-mails| SMTP
```

| Componente | Papel |
| :--- | :--- |
| Nginx | Único ponto exposto. Encaminha `/api/` e `/socket.io/` para o backend e o resto para o frontend. |
| Frontend | Telas. Não decide resultado nem saldo: mostra o que o backend responde. |
| Backend | Regras dos jogos, sorteios, carteira, banca, contas, caixa Nano e painel. |
| PostgreSQL | Tudo o que é dinheiro ou registro: saldos, livro-razão, rodadas, banca, contas, saques. |
| Redis | Limite de requisições, pote do jackpot de demonstração, rodadas grátis e desafios de login por carteira. Se cair, o backend segue com reservas em memória. |
| Nó Nano | Guarda as chaves e envia e recebe XNO. Opcional: sem ele o cassino funciona só em demonstração. |
| SMTP | Opcional. Sem ele os e-mails ficam só na caixa de saída do painel. |

As portas 3000 e 3001 são as padrão do código. A instalação decide as reais (variável `PORT` no backend, `-p` no `next start`).

## Regras de projeto

1. **O backend decide.** Aposta, sorteio, prêmio e saldo são calculados no servidor. O navegador só envia a intenção ("girar com 10,00") e desenha a resposta.
2. **Aleatoriedade só de `node:crypto`.** Todo sorteio usa `crypto.randomInt` ou `crypto.randomBytes` (`backend/src/utils/rng.ts`). `Math.random()` não é usado em nenhum motor.
3. **Dinheiro em centavos inteiros.** A moeda do site é o MXC (MatriX Credit). Todo valor é guardado e calculado em centavos, como `BigInt`: 10.000,00 MXC são `1000000`. Não há ponto flutuante em saldo.
4. **Nenhum saldo muda sem lançamento.** Cada débito ou crédito trava a carteira (`SELECT ... FOR UPDATE`), confere o saldo e grava uma linha no livro-razão (`CreditLedger`) na mesma transação.
5. **Com saldo real, prêmio só com saldo na banca.** Antes de aceitar a aposta, o maior prêmio possível dela é reservado no saldo de prêmios. Ver [banca.md](banca.md).

## Dois saldos

| Saldo | De onde vem | Para que serve |
| :--- | :--- | :--- |
| Demonstração (`demoBalance`) | 10.000,00 MXC no cadastro. A recarga repõe o saldo em 10.000,00 MXC (uma por minuto; imediata abaixo de 500,00 MXC). | Jogar sem valor. Não passa pela banca. |
| Real (`realBalance`) | Depósitos em XNO confirmados no nó da casa, a 1 XNO = 1.000 MXC. | Apostar de verdade e sacar em XNO. |

Apostas com saldo real só são aceitas com `NANO_NETWORK=live` e `ALLOW_REAL_BETTING=true`. Em qualquer outra configuração o servidor responde 403 a uma aposta com `mode: "REAL"`.

### Lançamentos do livro-razão

| `eventType` | Quando |
| :--- | :--- |
| `DEMO_INITIAL_GRANT` | Cadastro: 10.000,00 MXC de demonstração. |
| `DEMO_DAILY_REFILL` | Recarga do saldo de demonstração. O nome é histórico: a espera é de um minuto. |
| `GAME_STAKE` | Aposta debitada (valor negativo). |
| `GAME_RESULT` | Prêmio creditado, ou aposta devolvida em rodada interrompida. |
| `DEPOSIT_CRYPTO` | Depósito Nano confirmado, uma vez por bloco. |
| `WITHDRAW_CRYPTO` | Saque Nano, debitado no momento do pedido. |
| `ADMIN_TEST_ADJUSTMENT` | Ajuste manual feito pela gestão, com motivo. |

Cada linha guarda o saldo antes e depois, o modo (`DEMO` ou `REAL`) e a rodada que a originou.

## O que acontece em uma aposta

```mermaid
sequenceDiagram
    participant J as Jogador
    participant B as Backend
    participant D as PostgreSQL

    J->>B: POST /api/games/.../spin (aposta, modo)
    B->>D: transação 1: cria a sessão, debita a aposta (GAME_STAKE)
    Note over B,D: saldo real: trava a banca e reserva o maior prêmio possível.<br/>Se não couber, a transação é desfeita e a aposta é recusada (409 BANK_LIMIT).
    B->>B: sorteia o resultado (node:crypto)
    B->>D: transação 2: fecha a rodada na banca, credita o prêmio (GAME_RESULT), grava a rodada
    B-->>J: resultado, prêmio e saldo
    B-->>J: WebSocket: wallet:updated e casino:live_round
```

Mines e Crash duram mais que uma requisição: o estado da rodada fica gravado em `GameSession.state` e a rodada pode ser retomada depois de uma queda de conexão ou de um reinício do backend. No blackjack as mãos abertas ficam em memória (ver [Estado fora do banco](#estado-fora-do-banco)).

## Backend

Código em `backend/src/`. Entrada em `main.ts`: sobe o Express, o Socket.IO, o limite de requisições e as tarefas periódicas.

| Pasta | Responsabilidade |
| :--- | :--- |
| `modules/auth` | Cadastro, login, sessões, códigos por e-mail, login por carteira Web3 (SIWE) e os middlewares `requireAuth`, `requireVerifiedEmail` e `requireAdmin`. |
| `modules/email` | Envio por SMTP, caixa de saída e modelos das mensagens. |
| `modules/wallet` | Carteira e livro-razão: travar, debitar aposta, creditar prêmio, creditar depósito, ajuste da gestão. |
| `modules/games` | Um motor (`*.engine.ts`, regras puras) e um roteador (`*.router.ts`, dinheiro e gravação) por jogo, mais o jackpot. `games.router.ts` reúne as rotas comuns: histórico, ranking, estatísticas e verificação. |
| `modules/bank` | Banca do cassino (`bank.service.ts`) e devolução de rodadas interrompidas (`recovery.ts`). |
| `modules/nano` | Caixa Nano (`cashier.ts`, `cashier.router.ts`) e o painel de gestão (`temp-admin.router.ts`). |
| `modules/admin` | Rotas de administração (`/api/admin`), gestão de contas e registro de ações. |
| `modules/webhooks` | Código legado do gateway de pagamento anterior. As rotas `/api/webhooks` e `/api/crypto` respondem 503. |
| `config` | Segredo das sessões, envio de e-mails e parâmetros de pagamento dos jogos. |
| `utils` | Sorteio seguro, Redis e limite de requisições, banco, feed ao vivo, escrita segura do `.env`. |

O painel de gestão é o arquivo estático `admin.html` (na raiz, com cópia idêntica em `frontend/public/admin.html`). Não passa pelo build: toda edição pede conferência manual. Ver [painel-de-gestao.md](painel-de-gestao.md).

## Frontend

Next.js 14 (App Router), React 18, Tailwind e zustand. Código em `frontend/src/`. As chamadas a `/api` passam por um `rewrite` do Next para o endereço em `MATRIX_API_ORIGIN`, lido no build.

| Página | Conteúdo |
| :--- | :--- |
| `/lobby` | Galeria das 16 mesas, busca, filtros, favoritas e jogadas por último. `/` redireciona para cá. |
| `/games/[jogo]/[mesa]` | Uma mesa. Os seis jogos ficam em `components/casino/`. |
| `/wallet` | Saldos, caixa Nano (depósito e saque) e extrato. |
| `/history` | Rodadas, resumo com gráfico diário e verificação de cada rodada. |
| `/ranking` | Maiores prêmios, maiores multiplicadores e mais rodadas do período. |
| `/login`, `/recuperar`, `/conta` | Entrar e cadastrar, recuperar a senha, e-mail, senha e sessões. |
| `/admin` | Estatísticas, usuários, rodadas e ajuste de saldo de demonstração. Só para administradores. |
| `/disclaimer`, `/lgpd`, `/suporte` | Páginas informativas. |
| `/admin.html` | Painel de gestão (arquivo estático). |

O áudio é sintetizado em código (`lib/sound.ts`, Web Audio API): não há arquivos de som. As capas das mesas ficam em `frontend/public/matrix/tables`, geradas a partir dos mestres em `design-system/` por `scripts/build_table_art.py`.

## Banco de dados

Esquema em `backend/prisma/schema.prisma`, com migrations em `backend/prisma/migrations/`. Todas as migrations desde a primeira só acrescentam tabelas e colunas.

| Tabela | O que guarda |
| :--- | :--- |
| `User` | Conta: usuário, senha (bcrypt), e-mail e confirmação, situação (ativa ou bloqueada), versão das sessões, papel (`USER` ou `ADMIN`), preferências. |
| `Wallet` | Saldo de demonstração e saldo real, um registro por conta. |
| `CreditLedger` | Livro-razão. Nunca é alterado nem apagado pelo sistema. |
| `GameSession` | Uma rodada ou mão aberta: jogo, mesa, modo, situação, estado para retomada e a reserva feita na banca. |
| `GameRound` | Resultado gravado: aposta, prêmio, dados da rodada e sementes. |
| `HouseBank` | Banca: uma linha só, com saldo de prêmios, reservado, retido, pote do jackpot real e regras. |
| `BankEntry` | Extrato da banca: aportes, retiradas, mudanças de regra e ocorrências. |
| `NanoAccount` | Endereço Nano de cada conta, por rede. |
| `NanoDeposit` | Um registro por bloco recebido. A chave única por bloco impede crédito em dobro. |
| `NanoWithdrawal` | Pedidos de saque. Chave única por conta, rede e identificador do pedido. |
| `EmailToken` | Códigos enviados por e-mail. Só o HMAC do código é guardado. |
| `EmailMessage` | Caixa de saída: cada e-mail que o sistema tentou enviar. |
| `AdminAction` | Registro das ações de gestão: quem, o quê, em qual conta, quando. |
| `CryptoInvoice` | Faturas do gateway anterior. Nenhuma nova é criada. |

## Tempo real

Socket.IO no mesmo servidor do backend. Conexão sem token é aceita como visitante; com token válido, o cliente entra na sala privada da conta. Conta bloqueada ou com sessões encerradas conecta só como visitante.

| Evento | Para quem | Conteúdo |
| :--- | :--- | :--- |
| `wallet:updated` | A conta | Saldos depois de qualquer movimento. |
| `casino:live_round` | Todos | Uma rodada concluída, para o feed ao vivo. |
| `jackpot:update` | Todos | Prêmio do jackpot em jogo. Só o valor que o vencedor recebe. |
| `jackpot:won` | Todos | Alguém levou o jackpot: prêmio pago e novo prêmio em jogo. |
| `environment:changed` | Todos | A gestão trocou o modo do caixa ou as apostas reais; o site recarrega o estado. |
| `presence:game` (cliente → servidor) | — | Jogo em que a pessoa está, usado no quadro de atividade da gestão. |

## Tarefas periódicas

| Tarefa | Frequência | O que faz |
| :--- | :--- | :--- |
| Liquidação do Crash | 2 s | Fecha rodadas vencidas ou com retirada automática atingida, mesmo com a página fechada. |
| Manutenção da banca | Ao iniciar e a cada 10 min | Devolve apostas de rodadas interrompidas e fecha Mines com saldo real parado há mais de 24 h. Ao iniciar, também abre a banca (na primeira vez) e confere a soma das reservas. |
| Limpeza de e-mails | Ao iniciar e a cada 6 h | Apaga códigos e textos antigos. |
| Feed ao vivo | Ao iniciar | Carrega as rodadas recentes do banco. |

## Estado fora do banco

O que não está no PostgreSQL se perde ou se divide quando há reinício ou mais de um processo do backend. A instalação padrão usa um processo.

| Estado | Onde fica | Consequência |
| :--- | :--- | :--- |
| Mãos abertas de blackjack | Memória do processo | Um reinício encerra a mão. A aposta volta para o jogador em até 10 minutos. |
| Rodadas grátis dos caça-níqueis | Redis (7 dias), com cópia em memória | Sem Redis, somem ao reiniciar. |
| Pote do jackpot de demonstração | Redis, com cópia em memória | Sem Redis, volta à semente ao reiniciar. O pote com saldo real fica na banca, no PostgreSQL. |
| Situação da conta | Memória, por 15 s | Com vários processos, bloqueio e encerramento de sessões podem levar até 15 s nos outros. |
| Respostas do pulso e do ranking | Memória, 15 s e 30 s | Números públicos com esse atraso. |
| Parâmetros de pagamento | Lidos ao iniciar | Mudança só vale depois de reiniciar. |
| Configuração de e-mail e modo do caixa | Memória e `.env` | Trocadas pelo painel, valem na hora no processo que recebeu o pedido. |

## Segurança

- **Sessão:** JWT de 7 dias com a versão das sessões da conta. Trocar a senha, redefinir a senha ou encerrar sessões invalida os tokens anteriores. `JWT_SECRET` precisa ter 32 caracteres ou mais, senão o backend não inicia.
- **Senhas:** bcrypt, custo 10. Mínimo de 8 caracteres.
- **Administração:** o papel vem do estado da conta no banco, não do token. Promover ou rebaixar uma conta vale na hora, sem novo login.
- **Limite de requisições:** 180 por minuto por IP em cada grupo de rotas (`auth`, `games`, `wallet`…). Cadastro, login e recuperação de senha têm limites próprios, mais apertados. `/api/health` e `/api/ready` ficam de fora.
- **IP do visitante:** com proxy na frente, `TRUST_LOOPBACK_PROXY=true` faz o backend usar o IP real, desde que o proxy esteja na mesma máquina. Sem isso, todos os visitantes dividem o mesmo limite.
- **Cabeçalhos e entrada:** Helmet, CORS restrito a `FRONTEND_URL`, corpo JSON de até 32 kB.
- **Caixa:** rede `live` só responde em HTTPS, salvo `NANO_ALLOW_HTTP_LIVE=true`. O RPC do nó Nano não tem autenticação e deve ficar em rede interna.
- **Painel:** exige sessão de administrador, salvo `TEMP_ADMIN_NO_AUTH=true`. A banca exige sessão de administrador sempre.

## Limites conhecidos

- O blackjack guarda as mãos abertas em memória.
- A conciliação do caixa Nano lê o histórico inteiro da conta a cada consulta.
- A banca serializa as apostas com saldo real: uma transação por vez. Com um processo não se percebe.
- O `docker-compose.yml` não repassa todas as variáveis ao backend e não deixa o proxy na mesma máquina. Ver [configuracao.md](configuracao.md#docker-compose).
- A verificação por sementes recalcula o resultado só em Mines e Crash. Ver [jogos.md](jogos.md#verificação-das-rodadas).

A lista de pendências, com prioridade, está no [roteiro](roteiro.md).
