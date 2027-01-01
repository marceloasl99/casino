# xCyber MatriX Casino — v8.2

[![Version](https://img.shields.io/badge/version-8.2-238636?style=flat-square)](CHANGELOG.md)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)](frontend)
[![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white)](backend)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white)](docker-compose.yml)
[![Redis](https://img.shields.io/badge/Redis-DC382D?style=flat-square&logo=redis&logoColor=white)](docker-compose.yml)
[![Docker](https://img.shields.io/badge/Docker-2496ED?style=flat-square&logo=docker&logoColor=white)](docker-compose.yml)
[![Self-hosted](https://img.shields.io/badge/self--hosted-6e7681?style=flat-square)](docs/manual-de-instalacao-e-seguranca.md)
[![i18n](https://img.shields.io/badge/i18n-EN%20%2B%20PT--BR-8250df?style=flat-square)](frontend)

> **English:** Self-hosted online casino — 6 games (16 tables), demo and real balances in Nano (XNO), house-bank reserves, built-in crypto cashier, bilingual admin panels and forensic cold-wallet audit. Backend-authoritative: every bet, draw and payout is decided server-side. See [docs/README.md](docs/README.md) for the full documentation index.


Cassino autohospedado com seis jogos, saldo de demonstração e saldo real em Nano (XNO). **Versão 8.2.**

O backend decide tudo o que envolve dinheiro: aposta, sorteio, prêmio e saldo. O site só envia a jogada e mostra a resposta. Com saldo real, uma aposta só é aceita quando a banca do cassino tem saldo reservado para o maior prêmio que ela pode pagar.

## O que tem

- **Seis jogos, 16 mesas:** Mines, Crash, Plinko, roleta (europeia, americana e rápida), blackjack (três mesas) e seis máquinas de caça-níqueis com jackpot progressivo.
- **Dois saldos:** demonstração (10.000,00 MXC no cadastro) e real, creditado por depósitos em XNO a 1 XNO = 1.000 MXC.
- **Caixa Nano:** depósito e saque por um nó Nano da própria casa, sem intermediário de pagamento.
- **Contas:** cadastro com e-mail confirmado, código por e-mail em cada saque, recuperação de senha, sessões revogáveis.
- **Banca do cassino:** base inicial configurável em XNO (`100 XNO = 100.000 MXC`), controle em três pilares (banca total + passivo de jogadores, saldo de prêmios & livre para apostas, lucro retido & jackpot), teto automático por mesa e retenção configurável do lucro.
- **Odds selecionáveis por jogo e escolha:** ajuste fino de `0` a `100` (padrão `60%` acerto / `40%` lucro do cassino) para Roleta (por tipo de aposta), Blackjack, Mines, Crash, Plinko e Caça-níqueis em `backend/src/config/winRates.ts` e no painel.
- **Console Técnico FullHD (`/admin.html`) e Admin v2 Minimalista (`/admin2.html`):** telemetria fixa no topo, menu lateral esquerdo **LIVE CLIENTS** com filtros/expansão e **Inspector LIVE** por jogador, temas Claro/Escuro, tabelas densas, simulador de códigos por e-mail e fila dedicada para auditoria Cold Wallet.
- **Custódia Offline Cold Wallet + Auditoria Forense 24h (`tools/cold-wallet-reviewer.html`):** reservas em XNO fora da rede; saques entram em `PENDING_AUDIT` (prazo de até 24h, sem disparo automático), exportam lote `.json` diário (`SHA-256`) com Cash-In, reconciliação contábil e todas as jogadas/ledger para conferência offline com QR Code Nano nativo e importação de `settlement.json` com estorno atômico automático em recusas.
- **Bilíngue (`EN` padrão + `PT-BR`) e Conformidade:** interface integralmente traduzida (padrão inglês; português carregado automaticamente apenas para IPs geolocalizáveis em países lusófonos via `geoip-lite` ou quando o usuário seleciona português com persistência em cookie `xcm_lang`), regras claras de auditoria 24h (`/disclaimer`), LGPD/GDPR + tabela de cookies (`/lgpd`) e central de suporte categorizada (`/suporte`).
- **Site:** lobby em galeria, cockpit **FullHD sem rolagem vertical** em todos os jogos, roda de roleta vetorial em alta definição com bola 3D, ranking, histórico com resumo, busca rápida, instalação como aplicativo, animações e som sintetizado.

## Documentação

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

## Arquitetura em uma figura

```mermaid
flowchart LR
    Navegador --> Nginx
    Nginx -->|páginas| Front["Frontend<br/>Next.js 14"]
    Nginx -->|/api e /socket.io| Back["Backend<br/>Node.js 22 + Express"]
    Back --> PG[("PostgreSQL 16<br/>saldos, livro-razão, banca")]
    Back --> Redis[("Redis 7<br/>limites e cache")]
    Back --> Nano["Nó Nano<br/>(XNO)"]
```

Cinco regras valem em todo o código:

1. O backend decide resultado e saldo; o navegador não.
2. Todo sorteio vem de `node:crypto`. `Math.random()` não é usado nos jogos.
3. Dinheiro é sempre um inteiro em centavos, nunca ponto flutuante.
4. Nenhum saldo muda sem uma linha no livro-razão, na mesma transação.
5. Com saldo real, nenhum prêmio sai sem saldo reservado na banca.

Detalhes em [docs/arquitetura.md](docs/arquitetura.md).

## Jogos e retorno

| Jogo | Retorno ao jogador | Observação |
| :--- | :--- | :--- |
| Plinko | 98,9% a 99,1% | Nove tabelas: 8, 12 ou 16 fileiras, três riscos |
| Roleta europeia e rápida | 97,30% | Um zero |
| Mines | 96,25% a 97,00% | 1 a 24 minas |
| Crash | 96,05% a 97,00% | Teto de 10.000× |
| Roleta americana | 94,74% | Zero e duplo zero |
| Morpheus, Cyber Fruits, Neon Vault | cerca de 94% | Caça-níqueis |
| The Oracle | cerca de 89% | Caça-níqueis com rodadas grátis |
| Matrix Code | 50,6% | Caça-níqueis |
| Red Pill / Blue Pill | 46,2% | Caça-níqueis |
| Blackjack | depende das decisões | Natural paga 3 para 2 |

Os valores foram calculados ou medidos com `scripts/measure_returns.ts`. Só Mines e Crash têm o resultado recalculável pelas sementes da rodada; nos outros, a verificação confere apenas o hash. Regras completas em [docs/jogos.md](docs/jogos.md).

## Rodar na sua máquina

Requisitos: Node.js 22, PostgreSQL 16 e Redis 7.

```bash
# 1. Banco
psql -U postgres -c 'CREATE DATABASE matrix_casino'

# 2. Backend (porta 3001)
cd backend
npm ci
# Edite backend/.env: DATABASE_URL, REDIS_URL, FRONTEND_URL=http://localhost:3000
# e JWT_SECRET com 32 caracteres ou mais (openssl rand -hex 32)
./node_modules/.bin/prisma migrate deploy
npm run dev

# 3. Frontend (porta 3000), em outro terminal
cd frontend
npm ci
npm run dev
```

Abra `http://localhost:3000`, cadastre-se e jogue em demonstração. Sem servidor de e-mail configurado, os códigos de confirmação aparecem direto no painel de gestão (`/admin.html` → **Simulador de Códigos por E-mail** e **E-mails enviados**), onde também é possível simular códigos na hora com 1 clique.

Para abrir o painel, promova a sua conta a administradora ([como fazer](docs/painel-de-gestao.md#a-primeira-conta-administradora)) ou, em ambiente de teste com `TEMP_ADMIN_NO_AUTH=true`, clique em **Criar Conta ADMIN e Entrar Agora** no topo de `/admin.html`.

Para testar depósito e saque sem um nó Nano, ligue o simulador: `./scripts/crypto-mode.sh sim` e reinicie o backend.

> `backend/.env` está versionado com valores de exemplo. Não faça commit dele com segredos de verdade.

Outras formas de subir:

- **Servidor com HTTPS:** [manual de instalação](docs/manual-de-instalacao-e-seguranca.md).
- **Docker Compose**, para demonstração: `cp .env.example .env`, defina `JWT_SECRET` e rode `docker compose up -d --build`. Os limites desse modo estão em [docs/configuracao.md](docs/configuracao.md#docker-compose).

## Estrutura do repositório

```
backend/                 API, regras dos jogos, carteira, banca, caixa e contas (Node.js, Express, Prisma)
  src/modules/           um módulo por assunto: auth, wallet, games, bank, nano, admin, email
  prisma/                esquema do banco e migrations
frontend/                site (Next.js 14, React 18, Tailwind)
  src/app/               páginas
  src/components/casino/ os seis jogos
  public/admin.html      cópia do painel de gestão
admin.html               painel de gestão (arquivo estático; as duas cópias são idênticas)
docs/                    documentação
scripts/                 testes de integração, medição de retorno, troca de modo do caixa, backup
nginx/, docker-compose.yml   instalação em contêiner, para demonstração
design-system/           cores, tipografia e os mestres das capas das mesas
```

## Testes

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

## Antes de operar com dinheiro real

O sistema roda apostas com saldo real, mas ainda não está pronto para abrir ao público. Os pontos principais:

- **Saque de ganhos.** O saque sai do endereço Nano da própria conta: quem ganha mais do que depositou não saca o ganho até a casa mover XNO para lá. Falta uma carteira central.
- **Jogo responsável.** Não há limites de depósito e de perda, autoexclusão nem verificação de idade.
- **Verificação das rodadas.** Só Mines e Crash são recalculáveis pelas sementes.
- **Duas máquinas devolvem perto de 50%.** Red Pill e Matrix Code.
- **Autorização.** A regra de cada país para receber criptoativos de jogadores precisa ser conferida.

A arquitetura completa de transição (tesouraria Hot/Cold, hardening de segurança, SMTP transacional, dimensionamento de hardware, análise jurídica, plano de negócio e Waves 0–5) está em [plano.md](plano.md). A lista resumida de pendências técnicas fica em [docs/roteiro.md](docs/roteiro.md), e a conferência de instalação, no [manual](docs/manual-de-instalacao-e-seguranca.md#11-antes-de-abrir-ao-público).

## Versões

Cada versão publicada tem uma tag no git (`v3.0`, `v5.0`, `v6.0`, `v7.0`, `v8.0`, `v8.1`, `v8.2`) e pacote compactado ([`v8.2.zip`](v8.2.zip)). O que mudou em cada uma está no [CHANGELOG](CHANGELOG.md).
