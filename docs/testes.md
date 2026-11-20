# Testes

O repositório tem quatro suítes de integração, uma suíte de navegador e um script de medição do retorno dos jogos. Todas rodam contra um backend de verdade; não há testes unitários dos motores.

> **Nunca aponte um teste para o banco ou para o site em operação.** As suítes criam contas, fazem apostas com saldo real e zeram a banca do banco que recebem. As três que sobem o próprio backend recusam um banco cujo nome não contenha `test`.

## Resumo

| Suíte | Comando | O que cobre | Tamanho |
| :--- | :--- | :--- | :--- |
| Banca | `node scripts/bank/e2e.mjs` | Apostas com saldo real: mesas fechadas sem saldo, limite por jogo, repartição do lucro, teto de Mines e Crash, jackpot pago só com o pote, operações do administrador, devolução de rodada interrompida e 126 apostas concorrentes conferidas no centavo com o livro-razão | 19 verificações |
| Contas | `node scripts/accounts/e2e.mjs` | Cadastro, confirmação de e-mail, saque com código, senha, sessões, troca de e-mail, recuperação e gestão de contas | 46 verificações |
| Caixa Nano | `node scripts/nano-cashier/e2e.mjs` | Depósito, concorrência, saque, repetição do mesmo pedido, falha de envio, depósito simulado, aposta com saldo real e painel | 17 cenários |
| Geral | `node scripts/test_e2e.mjs` | Os seis jogos, carteira, verificação, permissões, Socket.IO e as páginas do site | 16 blocos |
| Navegador | `node scripts/test_mobile_demo.mjs` | Jornada de demonstração no celular: perda de resposta, retomada, débito único, foco dos diálogos e rolagem horizontal | Playwright |
| Retorno dos jogos | `backend/node_modules/.bin/tsx scripts/measure_returns.ts` | Retorno ao jogador de cada jogo, a partir dos motores | Não usa banco |

Todos os números acima foram conferidos na versão 7.0.

## Preparar o banco de teste

As suítes precisam de um PostgreSQL e de um Redis descartáveis. O banco precisa ter `test` no nome e as migrations aplicadas:

```bash
psql postgresql://postgres:SENHA@127.0.0.1:5432/postgres -c 'CREATE DATABASE matrix_test'

cd backend
npm ci
DATABASE_URL="postgresql://postgres:SENHA@127.0.0.1:5432/matrix_test?schema=public" ./node_modules/.bin/prisma migrate deploy
cd ..
```

Use um banco numerado do Redis que não seja o do site (o site usa o `0` por padrão): `redis://127.0.0.1:6379/5`.

## Banca, contas e caixa

Cada script sobe um backend próprio, em porta própria, com um simulador do nó Nano, e o derruba no fim. Rode da raiz do repositório:

```bash
export MATRIX_TEST_DATABASE_URL="postgresql://postgres:SENHA@127.0.0.1:5432/matrix_test"
export MATRIX_TEST_REDIS_URL="redis://127.0.0.1:6379/5"

node scripts/bank/e2e.mjs
node scripts/accounts/e2e.mjs

NANO_TEST_DATABASE_URL="$MATRIX_TEST_DATABASE_URL" NANO_TEST_REDIS_URL="$MATRIX_TEST_REDIS_URL" node scripts/nano-cashier/e2e.mjs
```

O script acrescenta `?schema=public` à URL do banco quando ela vem sem parâmetros. Rode um de cada vez: os três usam o mesmo banco.

| Variável | Efeito |
| :--- | :--- |
| `MATRIX_TEST_DATABASE_URL`, `MATRIX_TEST_REDIS_URL` | Banco e Redis de teste (banca e contas). |
| `NANO_TEST_DATABASE_URL`, `NANO_TEST_REDIS_URL` | O mesmo, para o teste do caixa. |
| `MATRIX_TEST_BACKEND_DIR`, `NANO_TEST_BACKEND_DIR` | Pasta de um backend já compilado. Com ela o teste roda `dist/main.js` em vez do código-fonte: é assim que se testa um build antes de publicar. |
| `MATRIX_TEST_API_PORT`, `MATRIX_TEST_MOCK_PORT`, `NANO_TEST_API_PORT`, `NANO_TEST_MOCK_PORT` | Portas do backend e do simulador, se as padrão (13900 a 13902 e 18080 a 18082) estiverem ocupadas. |

O teste da banca zera a banca do banco de teste antes de começar.

O simulador (`scripts/nano-cashier/mock-nano.mjs`) imita as chamadas que o código usa, mas não é um nó. O comportamento de um nó de verdade só é exercitado por `scripts/test_nano_cashier.cjs`, descrito abaixo.

## Suíte geral e suíte de navegador

Estas duas não sobem nada: precisam de um ambiente de teste completo já no ar, com o **site e a API no mesmo endereço** (um proxy na frente dos dois). A suíte geral confere também as páginas, então apontar direto para o backend faz o último bloco falhar.

```bash
export MATRIX_TEST_URL=http://127.0.0.1:33080
node scripts/test_e2e.mjs
node scripts/test_mobile_demo.mjs
```

O ambiente de teste precisa estar com o caixa desligado ou em rede `dev` e sem `WEB3_ORIGIN`: a suíte geral espera que apostas com saldo real, ajustes de saldo real e o login por carteira sejam recusados.

A suíte de navegador usa Playwright com Chromium. Instale o Playwright no ambiente de teste, ou indique um módulo já instalado em `MATRIX_PLAYWRIGHT_MODULE`. `scripts/test_ux_audit.mjs` é só um atalho para ela.

## Nó Nano de verdade, em rede de testes

`scripts/test_nano_cashier.cjs` exercita o caixa contra um nó Nano real na rede `dev`. Exige um banco exclusivo de teste, o backend compilado, o nó acessível e um endereço com saldo de teste:

```bash
cd backend && npm run build && cd ..
DATABASE_URL="postgresql://postgres:SENHA@127.0.0.1:5432/matrix_test?schema=public" \
NANO_NETWORK=dev \
NANO_RPC_URL="http://127.0.0.1:17076" \
NANO_WALLET_ID="<64 caracteres hexadecimais>" \
NANO_TEST_FAUCET="<endereço com saldo de teste>" \
node scripts/test_nano_cashier.cjs
```

O teste cria uma conta e consome fundos de teste.

## Retorno dos jogos

```bash
backend/node_modules/.bin/tsx scripts/measure_returns.ts            # 300 mil giros por máquina
backend/node_modules/.bin/tsx scripts/measure_returns.ts 1500000    # como na documentação
GAME_ODDS_FILE=/caminho/game-odds.json backend/node_modules/.bin/tsx scripts/measure_returns.ts
```

Mostra o retorno de cada máquina de caça-níqueis, de cada tabela do Plinko, a faixa do Mines e do Crash, e quantos giros passaram do valor que a banca reserva (precisa ser zero). Rode depois de mexer em tabela de prêmios, pesos de símbolos ou parâmetros de pagamento. Com saldo real, nenhum jogo pode devolver 100% ou mais. Como ler o resultado: [jogos.md](jogos.md).

## Antes de publicar uma versão

1. `npm run build` no backend e no frontend, sem erros.
2. As quatro suítes de integração, com `MATRIX_TEST_BACKEND_DIR` apontando para o backend compilado que vai ao ar.
3. `scripts/measure_returns.ts`, se algum motor de jogo mudou.
4. Se o `admin.html` mudou: `node --check` no script extraído e as ações alteradas exercitadas no navegador, contra o backend de teste.
5. No site publicado, só leitura: `/api/health`, as páginas e o painel. Não fazer apostas nem movimentar o caixa para testar.

## O que não tem teste automatizado

- Os motores dos jogos, isoladamente. A cobertura vem das suítes de integração e da medição de retorno.
- O visual, as animações e os sons.
- O painel `admin.html`. Ele fica fora do build, e nenhum teste do repositório o abre no navegador.
- O envio de e-mail por um provedor de verdade.

Levar esses roteiros para testes permanentes, com integração contínua, está no [roteiro](roteiro.md).
