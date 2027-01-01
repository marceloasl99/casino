<a name="top"></a>

<p align="center">
  <b>Português</b> · <a href="#english-version">English</a>
</p>

<p align="center">
  <strong>🎰 xCyber MatriX Casino — Cassino autohospedado com 6 jogos e caixa crypto próprio</strong><br/>
  Seis jogos em 16 mesas, saldo de demonstração e saldo real em Nano (XNO),<br/>
  banca do cassino com reservas, painéis admin FullHD e auditoria forense de cold wallet.
</p>

<p align="center">
  <a href="docs/manual-de-instalacao-e-seguranca.md"><img src="https://img.shields.io/badge/🚀%20Instalação-Manual%20completo-238636?style=for-the-badge&logo=readthedocs&logoColor=white" alt="Manual de instalação" /></a>
  &nbsp;
  <a href="docs/README.md"><img src="https://img.shields.io/badge/📚%20Documentação-Índice%20completo-2563eb?style=for-the-badge&logo=gitbook&logoColor=white" alt="Documentação" /></a>
  &nbsp;
  <a href="CHANGELOG.md"><img src="https://img.shields.io/badge/🗂%20Versões-v8.2-181717?style=for-the-badge&logo=github&logoColor=white" alt="Changelog" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-8.2-238636?style=flat-square" alt="v8.2" />
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js" />
  <img src="https://img.shields.io/badge/Next.js-000000?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js" />
  <img src="https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/Redis-DC382D?style=flat-square&logo=redis&logoColor=white" alt="Redis" />
  <img src="https://img.shields.io/badge/Docker-2496ED?style=flat-square&logo=docker&logoColor=white" alt="Docker" />
  <img src="https://img.shields.io/badge/Nano-XNO-2b8fd6?style=flat-square" alt="Nano" />
  <img src="https://img.shields.io/badge/i18n-EN%20%2B%20PT--BR-8250df?style=flat-square" alt="i18n" />
  <img src="https://img.shields.io/badge/self--hosted-6e7681?style=flat-square" alt="self-hosted" />
</p>

> **O que é:** plataforma de cassino completa e autohospedada — frontend em Next.js 14, backend em Node.js 22 + Express, PostgreSQL 16 como fonte da verdade de saldos e livro-razão, Redis 7 para limites e cache, e um nó Nano próprio para depósitos e saques. O backend decide **tudo** que envolve dinheiro: aposta, sorteio, prêmio e saldo. O site só envia a jogada e mostra a resposta.

---

## 📑 Sumário

- [O que é](#-o-que-é)
- [Telas e mesas](#-telas-e-mesas)
- [O que tem](#-o-que-tem)
- [Como o sistema decide](#-como-o-sistema-decide)
- [Documentação](#-documentação)
- [Arquitetura](#-arquitetura)
- [Estrutura de arquivos](#-estrutura-de-arquivos)
- [Testes](#-testes)
- [Antes de operar com dinheiro real](#-antes-de-operar-com-dinheiro-real)
- [Versões](#-versões)

---

## 🎰 O que é

Um cassino online completo que roda na sua própria infraestrutura, com dois saldos por conta — **demonstração** (10.000,00 MXC no cadastro) e **real** (crédito por depósitos em XNO a **1 XNO = 1.000 MXC**). Não há intermediário de pagamento: o caixa é um nó Nano da própria casa.

| Área | O que entrega |
| :--- | :--- |
| **Jogos** | 6 jogos em 16 mesas: Mines, Crash, Plinko, roleta (europeia, americana e rápida), blackjack (3 mesas) e 6 caça-níqueis com jackpot progressivo |
| **Saldos** | Demo + real por conta, com livro-razão contábil imutável por transação |
| **Caixa Nano** | Depósito e saque direto no nó XNO da casa, sem gateway de pagamento |
| **Banca do cassino** | Base inicial configurável em XNO, controle em 3 pilares (banca total + passivo, saldo de prêmios & livre, lucro retido & jackpot), teto automático por mesa e retenção configurável |
| **Odds por jogo** | Ajuste fino de `0` a `100` (padrão `60%` acerto / `40%` lucro da casa) em `backend/src/config/winRates.ts` e no painel |
| **Contas** | Cadastro com e-mail confirmado, código por e-mail em cada saque, recuperação de senha, sessões revogáveis |
| **Admin** | Console técnico FullHD (`/admin.html`) e Admin v2 minimalista (`/admin2.html`): telemetria fixa, LIVE CLIENTS com filtros, Inspector LIVE por jogador, temas claro/escuro |
| **Cold wallet** | Reservas em XNO fora da rede; saques entram em `PENDING_AUDIT` (até 24h), lote `.json` diário com SHA-256, reconciliação contábil e estorno atômico em recusas (`tools/cold-wallet-reviewer.html`) |
| **Site** | Lobby em galeria, cockpit FullHD sem rolagem vertical, roda de roleta vetorial com bola 3D, ranking, histórico com resumo, busca rápida, PWA instalável, sons sintetizados |
| **i18n** | Interface em inglês (padrão) e português — PT-BR carregado automaticamente para IPs lusófonos via `geoip-lite` ou seleção manual com cookie `xcm_lang` |
| **Conformidade** | Regras de auditoria 24h (`/disclaimer`), LGPD/GDPR + tabela de cookies (`/lgpd`), central de suporte categorizada (`/suporte`) |

## 🖼 Telas e mesas

A arte de cada mesa é gerada pelo design system do projeto (`design-system/xcyber-matrix-casino/tables/`) e servida pelo frontend em `frontend/public/matrix/tables/`.

### Lobby

<img src="https://raw.githubusercontent.com/marceloasl99/casino/main/frontend/src/app/opengraph-image.jpg" alt="xCyber MatriX Casino — lobby" width="100%" />

### As 16 mesas

<table>
<tr>
<td width="25%" valign="top"><img src="https://raw.githubusercontent.com/marceloasl99/casino/main/frontend/public/matrix/tables/roulette-european.webp" alt="Roleta europeia" /><br/><sub><b>Roleta europeia</b></sub></td>
<td width="25%" valign="top"><img src="https://raw.githubusercontent.com/marceloasl99/casino/main/frontend/public/matrix/tables/roulette-american.webp" alt="Roleta americana" /><br/><sub><b>Roleta americana</b></sub></td>
<td width="25%" valign="top"><img src="https://raw.githubusercontent.com/marceloasl99/casino/main/frontend/public/matrix/tables/roulette-speed.webp" alt="Roleta rápida" /><br/><sub><b>Roleta rápida</b></sub></td>
<td width="25%" valign="top"><img src="https://raw.githubusercontent.com/marceloasl99/casino/main/frontend/public/matrix/tables/blackjack-classic.webp" alt="Blackjack clássico" /><br/><sub><b>Blackjack clássico</b></sub></td>
</tr>
<tr>
<td width="25%" valign="top"><img src="https://raw.githubusercontent.com/marceloasl99/casino/main/frontend/public/matrix/tables/blackjack-multihand.webp" alt="Blackjack multi-mão" /><br/><sub><b>Blackjack multi-mão</b></sub></td>
<td width="25%" valign="top"><img src="https://raw.githubusercontent.com/marceloasl99/casino/main/frontend/public/matrix/tables/blackjack-surrender.webp" alt="Blackjack surrender" /><br/><sub><b>Blackjack surrender</b></sub></td>
<td width="25%" valign="top"><img src="https://raw.githubusercontent.com/marceloasl99/casino/main/frontend/public/matrix/tables/mines-sentinel.webp" alt="Mines Sentinel" /><br/><sub><b>Mines Sentinel</b></sub></td>
<td width="25%" valign="top"><img src="https://raw.githubusercontent.com/marceloasl99/casino/main/frontend/public/matrix/tables/mines-highrisk.webp" alt="Mines High Risk" /><br/><sub><b>Mines High Risk</b></sub></td>
</tr>
<tr>
<td width="25%" valign="top"><img src="https://raw.githubusercontent.com/marceloasl99/casino/main/frontend/public/matrix/tables/crash-bullet_time.webp" alt="Crash Bullet Time" /><br/><sub><b>Crash Bullet Time</b></sub></td>
<td width="25%" valign="top"><img src="https://raw.githubusercontent.com/marceloasl99/casino/main/frontend/public/matrix/tables/plinko-12_medium.webp" alt="Plinko" /><br/><sub><b>Plinko</b></sub></td>
<td width="25%" valign="top"><img src="https://raw.githubusercontent.com/marceloasl99/casino/main/frontend/public/matrix/tables/slots-oracle.webp" alt="Slots Oracle" /><br/><sub><b>Slots Oracle</b></sub></td>
<td width="25%" valign="top"><img src="https://raw.githubusercontent.com/marceloasl99/casino/main/frontend/public/matrix/tables/slots-red_pill.webp" alt="Slots Red Pill" /><br/><sub><b>Slots Red Pill</b></sub></td>
</tr>
<tr>
<td width="25%" valign="top"><img src="https://raw.githubusercontent.com/marceloasl99/casino/main/frontend/public/matrix/tables/slots-morpheus.webp" alt="Slots Morpheus" /><br/><sub><b>Slots Morpheus</b></sub></td>
<td width="25%" valign="top"><img src="https://raw.githubusercontent.com/marceloasl99/casino/main/frontend/public/matrix/tables/slots-neon_vault.webp" alt="Slots Neon Vault" /><br/><sub><b>Slots Neon Vault</b></sub></td>
<td width="25%" valign="top"><img src="https://raw.githubusercontent.com/marceloasl99/casino/main/frontend/public/matrix/tables/slots-cyber_fruits.webp" alt="Slots Cyber Fruits" /><br/><sub><b>Slots Cyber Fruits</b></sub></td>
<td width="25%" valign="top"><img src="https://raw.githubusercontent.com/marceloasl99/casino/main/frontend/public/matrix/tables/slots-matrix_code.webp" alt="Slots Matrix Code" /><br/><sub><b>Slots Matrix Code</b></sub></td>
</tr>
</table>

> Capturas de tela do lobby e dos cockpits em gameplay serão adicionadas em `docs/img/` conforme as sessões de demonstração forem geradas.

## 🛡 Como o sistema decide

Cinco regras valem em todo o código:

1. O backend decide resultado e saldo; o navegador não.
2. Todo sorteio vem de `node:crypto`. `Math.random()` não é usado nos jogos.
3. Dinheiro é sempre um inteiro em centavos, nunca ponto flutuante.
4. Nenhum saldo muda sem uma linha no livro-razão, na mesma transação.
5. Com saldo real, nenhum prêmio sai sem saldo reservado na banca.

## 📚 Documentação

O índice completo está em [docs/README.md](docs/README.md).

| Quero… | Leia |
| :--- | :--- |
| Plano completo para produção (carteira XNO, segurança, SMTP, hardware, jurisdição, negócio e Waves) | [Plano mestre de produção e negócio](plano.md) |
| Instalar em um servidor, com HTTPS | [Manual de instalação e segurança](docs/manual-de-instalacao-e-seguranca.md) |
| Operar o painel | [Painel de gestão](docs/painel-de-gestao.md) |
| Liberar apostas com saldo real | [Banca do cassino](docs/banca.md) |
| Regras, pagamentos e retorno de cada jogo | [Jogos](docs/jogos.md) |
| Entender o caixa e operá-lo | [Caixa Nano](docs/nano-cashier.md) e [operação do caixa](docs/implantacao-e-operacao-crypto.md) |
| Contas, códigos e envio de e-mails | [Contas e e-mail](docs/contas-e-email.md) |
| Como o sistema é montado | [Arquitetura](docs/arquitetura.md) |
| Rotas e variáveis | [API](docs/api.md) e [configuração](docs/configuracao.md) |
| Rodar os testes | [Testes](docs/testes.md) |
| O que falta fazer | [Roteiro](docs/roteiro.md) |
| O que mudou em cada versão | [CHANGELOG](CHANGELOG.md) |

## 🏗 Arquitetura

```mermaid
flowchart LR
    Navegador --> Nginx
    Nginx -->|páginas| Front["Frontend<br/>Next.js 14"]
    Nginx -->|/api e /socket.io| Back["Backend<br/>Node.js 22 + Express"]
    Back --> PG[("PostgreSQL 16<br/>saldos, livro-razão, banca")]
    Back --> Redis[("Redis 7<br/>limites e cache")]
    Back --> Nano["Nó Nano<br/>(XNO)"]
```

## 📁 Estrutura de arquivos

```
frontend/    Next.js 14 — lobby, cockpits dos jogos, painéis admin, PWA
backend/     Node.js 22 + Express — API, jogos, banca, livro-razão, caixa Nano
nginx/       Proxy reverso e TLS para produção
docker-compose.yml   Stack de demonstração (Postgres + Redis + app)
docs/        Documentação completa (índice em docs/README.md)
scripts/     Testes de integração, medição de retorno, backup, troca de modo do caixa
tools/       Cold wallet reviewer (auditoria forense de saques)
design-system/  Cores, tipografia e mestres das capas das 16 mesas
admin.html / admin2.html   Painéis de gestão (o admin2 é o minimalista v2)
```

## 🧪 Testes

```bash
export MATRIX_TEST_DATABASE_URL="postgresql://postgres:SENHA@127.0.0.1:5432/matrix_test"
export MATRIX_TEST_REDIS_URL="redis://127.0.0.1:6379/5"

node scripts/bank/e2e.mjs        # banca: 19 verificações, com apostas em saldo real
node scripts/accounts/e2e.mjs    # contas e e-mail: 46 verificações
NANO_TEST_DATABASE_URL="$MATRIX_TEST_DATABASE_URL" NANO_TEST_REDIS_URL="$MATRIX_TEST_REDIS_URL" \
  node scripts/nano-cashier/e2e.mjs   # caixa: 17 cenários

backend/node_modules/.bin/tsx scripts/measure_returns.ts   # retorno de cada jogo
```

O banco de teste precisa ter `test` no nome e as migrations aplicadas. **Nunca aponte um teste para o banco em operação.** Preparação, a suíte geral e a de navegador estão em [docs/testes.md](docs/testes.md).

## ⚠️ Antes de operar com dinheiro real

O sistema roda apostas com saldo real, mas ainda não está pronto para abrir ao público. Os pontos principais:

- **Saque de ganhos.** O saque sai do endereço Nano da própria conta: quem ganha mais do que depositou não saca o ganho até a casa mover XNO para lá. Falta uma carteira central.
- **Jogo responsável.** Não há limites de depósito e de perda, autoexclusão nem verificação de idade.
- **Verificação das rodadas.** Só Mines e Crash são recalculáveis pelas sementes.
- **Duas máquinas devolvem perto de 50%.** Red Pill e Matrix Code.
- **Autorização.** A regra de cada país para receber criptoativos de jogadores precisa ser conferida.

A arquitetura completa de transição (tesouraria Hot/Cold, hardening de segurança, SMTP transacional, dimensionamento de hardware, análise jurídica, plano de negócio e Waves 0–5) está em [plano.md](plano.md). A lista resumida de pendências técnicas fica em [docs/roteiro.md](docs/roteiro.md), e a conferência de instalação, no [manual](docs/manual-de-instalacao-e-seguranca.md#11-antes-de-abrir-ao-público).

## 🗂 Versões

Cada versão publicada tem uma tag no git (`v3.0`, `v5.0`, `v6.0`, `v7.0`, `v8.0`, `v8.1`, `v8.2`) e pacote compactado ([`v8.2.zip`](v8.2.zip)). O que mudou em cada uma está no [CHANGELOG](CHANGELOG.md).

---
---

<a name="english-version"></a>

<p align="center">
  <a href="#top">← Português</a> · <b>English</b>
</p>

<p align="center">
  <strong>🎰 xCyber MatriX Casino — Self-hosted casino with 6 games and its own crypto cashier</strong><br/>
  Six games across 16 tables, demo and real balances in Nano (XNO),<br/>
  house-bank reserves, FullHD admin panels and forensic cold-wallet audit.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-8.2-238636?style=flat-square" alt="v8.2" />
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js" />
  <img src="https://img.shields.io/badge/Next.js-000000?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js" />
  <img src="https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/Redis-DC382D?style=flat-square&logo=redis&logoColor=white" alt="Redis" />
  <img src="https://img.shields.io/badge/Docker-2496ED?style=flat-square&logo=docker&logoColor=white" alt="Docker" />
  <img src="https://img.shields.io/badge/Nano-XNO-2b8fd6?style=flat-square" alt="Nano" />
  <img src="https://img.shields.io/badge/i18n-EN%20%2B%20PT--BR-8250df?style=flat-square" alt="i18n" />
  <img src="https://img.shields.io/badge/self--hosted-6e7681?style=flat-square" alt="self-hosted" />
</p>

> **What it is:** a complete, self-hosted online casino — Next.js 14 frontend, Node.js 22 + Express backend, PostgreSQL 16 as the source of truth for balances and the ledger, Redis 7 for limits and cache, and a house-run Nano node for deposits and withdrawals. The backend decides **everything** involving money: bet, draw, payout and balance. The site only sends the play and renders the response.

## What it does

| Area | What it delivers |
| :--- | :--- |
| **Games** | 6 games on 16 tables: Mines, Crash, Plinko, roulette (European, American, Speed), blackjack (3 tables) and 6 slots with progressive jackpot |
| **Balances** | Demo + real per account, with an immutable per-transaction accounting ledger |
| **Nano cashier** | Deposit and withdrawal straight to the house's own XNO node — no payment gateway |
| **House bank** | Configurable XNO float, 3-pillar control (total bank + player liability, prizes & free-for-bets balance, retained profit & jackpot), per-table auto cap, configurable hold |
| **Per-game odds** | Fine `0`–`100` tuning (default `60%` hit / `40%` house edge) in `backend/src/config/winRates.ts` and the panel |
| **Accounts** | Email-verified signup, per-withdrawal email codes, password recovery, revocable sessions |
| **Admin** | FullHD technical console (`/admin.html`) and minimalist Admin v2 (`/admin2.html`): fixed telemetry, LIVE CLIENTS filters, per-player LIVE Inspector, light/dark themes |
| **Cold wallet** | XNO reserves kept off-network; withdrawals enter `PENDING_AUDIT` (up to 24h), daily `.json` batch with SHA-256, accounting reconciliation and atomic refund on rejection (`tools/cold-wallet-reviewer.html`) |
| **Site** | Gallery lobby, FullHD no-scroll game cockpits, vector roulette wheel with 3D ball, leaderboard, searchable history, installable PWA, synthesized sounds |
| **i18n** | English (default) and Portuguese UI — PT-BR auto-loads for Lusophone IPs via `geoip-lite` or manual selection persisted in `xcm_lang` cookie |
| **Compliance** | 24h audit rules page (`/disclaimer`), LGPD/GDPR + cookie table (`/lgpd`), categorized support center (`/suporte`) |

## How the system decides

Five rules hold across the whole codebase:

1. The backend decides outcome and balance; the browser does not.
2. Every draw comes from `node:crypto`. `Math.random()` is never used in games.
3. Money is always an integer in cents, never floating point.
4. No balance changes without a ledger line, in the same transaction.
5. With real balance, no payout leaves without reserved house-bank funds.

## Documentation

The full index lives in [docs/README.md](docs/README.md) — production plan ([plano.md](plano.md)), install & security manual, bank operations, per-game rules, Nano cashier, accounts & email, architecture, API, configuration, tests and roadmap.

## Architecture

```mermaid
flowchart LR
    Browser --> Nginx
    Nginx -->|pages| Front["Frontend<br/>Next.js 14"]
    Nginx -->|/api and /socket.io| Back["Backend<br/>Node.js 22 + Express"]
    Back --> PG[("PostgreSQL 16<br/>balances, ledger, bank")]
    Back --> Redis[("Redis 7<br/>limits and cache")]
    Back --> Nano["Nano node<br/>(XNO)"]
```

## Before operating with real money

The system runs real-money bets, but is **not yet ready for public launch**. Key gaps:

- **Winnings withdrawal.** Payouts leave from the account's own Nano address — winnings above deposits can't be cashed out until the house funds that address. A central treasury wallet is missing.
- **Responsible gambling.** No deposit/loss limits, self-exclusion or age verification.
- **Round verification.** Only Mines and Crash are seed-recomputable.
- **Two machines pay near 50%.** Red Pill and Matrix Code.
- **Authorization.** Each country's rules for receiving crypto from players must be checked.

The full transition architecture (Hot/Cold treasury, security hardening, transactional SMTP, hardware sizing, legal analysis, business plan and Waves 0–5) is in [plano.md](plano.md). The condensed technical backlog is in [docs/roteiro.md](docs/roteiro.md) and the install checklist in the [manual](docs/manual-de-instalacao-e-seguranca.md#11-antes-de-abrir-ao-público).
