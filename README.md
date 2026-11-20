# xCyber MatriX Casino — Master Technical Documentation (v7.0)

[![Matrix Core Status](https://img.shields.io/badge/Matrix%20Core-OPERATIONAL%20v6.0-00FF41.svg?style=flat-square)](http://localhost)
[![RNG Security](https://img.shields.io/badge/RNG-Cryptographic%20Node%20Crypto%20(No%20Math.random)-00D9FF.svg?style=flat-square)](http://localhost)
[![Provably Fair](https://img.shields.io/badge/Fairness-SHA--256%20HMAC%20Provably%20Fair-FFB000.svg?style=flat-square)](http://localhost)
[![Stack](https://img.shields.io/badge/Stack-Next.js%2014%20%7C%20Node.js%2022%20%7C%20Postgres%2016%20%7C%20Redis%207-00FF41.svg?style=flat-square)](http://localhost)

**xCyber MatriX Casino** é uma plataforma autohospedada de apostas e entretenimento de alta performance, concebida sob uma estética rigorosa de terminal hacker cyberpunk inspirada na franquia *Matrix*. O sistema opera em arquitetura híbrida com separação estrita de camadas: todo o motor de regras, cálculo de probabilidades, resolução matemática, controle de sessões e concorrência financeira reside no **Backend**, enquanto o **Frontend** atua estritamente como uma interface visual responsiva e interativa.

> 🔒 **Manual de Produção e Segurança:**
> Para subir em servidor de produção com HTTPS na porta 443, SSL/TLS, firewall UFW e nó Nano Mainnet, consulte o **[Manual de Instalação, Hardening de Segurança e Operação em Produção (HTTPS 443)](docs/manual-de-instalacao-e-seguranca.md)**.

> 🧭 **Versão 6.0:** o que mudou em cada versão está no [CHANGELOG](CHANGELOG.md). A entrega da 6.0 e as propostas de novas funcionalidades estão em [docs/plano-v6.0.md](docs/plano-v6.0.md).

A entrega atual executa jogos com suporte a demonstração e modo real cripto. Consulte também a [jornada móvel](docs/mobile-demo.md) e a [operação do caixa cripto](docs/implantacao-e-operacao-crypto.md).

---

## 1. Princípios Inegociáveis de Arquitetura e Segurança

```mermaid
flowchart TD
    Client["Browser / Frontend Next.js 14"]
    Nginx["Nginx Reverse Proxy (:80)"]
    Backend["Node.js 22 LTS API Engine (:3001)"]
    Redis["Redis 7 (Rate Limit & Session Cache)"]
    RNG["Cripto-RNG (node:crypto)"]
    DB[("PostgreSQL 16 (ACID DB)")]
    Ledger[("CreditLedger (Log Imutável)")]

    Client -->|HTTP REST / WebSocket| Nginx
    Nginx -->|Proxy Pass /api & /socket.io| Backend
    Backend <-->|Rate Limit & Cache| Redis
    Backend -->|Sorteio Seguro| RNG
    Backend -->|prisma.$transaction| DB
    DB -->|Escrita Estrita| Ledger
```

### 1.1 Zero `Math.random()`
Todo e qualquer evento estocástico do sistema deriva exclusivamente do módulo nativo `node:crypto` (`crypto.randomInt` e `crypto.randomBytes`). O gerador genérico `Math.random()` é categoricamente banido de toda a árvore de dependências para prevenir qualquer previsibilidade temporal baseada em seed do V8.

### 1.2 Transações Atômicas e Livro-Razão Imutável (`CreditLedger`)
Nenhum saldo é alterado diretamente com `UPDATE wallets SET balance = x`. Toda operação de crédito ou débito é executada dentro de um bloco de transação serializada do PostgreSQL (`prisma.$transaction`) com validação de saldo prévio e gravação instantânea de linha contábil imutável na tabela `CreditLedger`:
* `DEMO_INITIAL_GRANT`: Concessão cadastral (10.000,00 MXC);
* `DEMO_DAILY_REFILL`: Recarga de emergência protegida por cooldown;
* `GAME_STAKE`: Bloqueio atômico de aposta (delta negativo);
* `GAME_RESULT`: Crédito de premiação apurada pelo backend (delta positivo);
* `DEPOSIT_CRYPTO`: Depósito Nano (XNO) confirmado na blockchain, creditado uma única vez por bloco (tabela `NanoDeposit`);
* `WITHDRAW_CRYPTO`: Saque Nano (XNO) debitado do saldo real no momento do pedido;
* `ADMIN_TEST_ADJUSTMENT`: Ajuste manual autenticado para suporte e auditoria.

### 1.3 Unidade Financeira em Centavos Inteiros (`BigInt`)
O sistema utiliza os **MatriX Credits (MXC)**. Para blindar a plataforma contra falhas de ponto flutuante inerentes ao padrão IEEE 754 de números decimais em JavaScript, todos os valores são processados e armazenados em centavos inteiros (`1.000.000 centavos` = `10.000,00 MXC`).

### 1.4 Dualidade Econômica
O topo da interface disponibiliza uma alternância instantânea entre:
* **Modo Demo (`demoBalance`):** Saldo virtual de treinamento; recarregável via cooldown.
* **Modo Matrix Real (`realBalance`):** Saldo creditado por depósitos Nano (XNO) confirmados no nó próprio da casa, sem gateway de terceiros. Apostas em modo real seguem bloqueadas; o saldo real sai apenas por saque XNO.

---

## 2. Catálogo de Jogos e Regras Matemáticas

O sistema isola a lógica matemática em submódulos dedicados em `backend/src/modules/games/`, permitindo que o frontend carregue skins temáticas variadas para o mesmo motor backend.

### 2.1 Blackjack (21)
* **Motor Backend:** Shoe de 6 baralhos com embaralhamento criptográfico Fisher-Yates (`crypto.randomInt`). O dealer obedece à regra internacional de parar em todos os 17s (hard e soft). O Blackjack natural inicial (Ás + 10/J/Q/K) paga 3:2 imediatamente.
* **Ações Disponíveis:** `Hit`, `Stand`, `Double Down` (aposta adicional atômica + 1 carta obrigatória), `Split` (duplicação de mão para cartas de mesmo valor) e `Surrender`.
* **Variantes de Regra:**
  1. `Classic Cyber-21`: Blackjack tradicional de mão única.
  2. `Multi-Hand Matrix`: O jogador aposta e controla até 3 posições simultâneas independentes contra o mesmo Dealer.
  3. `Neo's Surrender`: Permite desistência calculada nas duas primeiras cartas, estornando 50% da aposta para a carteira.
* **Skins Visuais da Mesa:** *Neon Matrix* (padrão HUD verde), *Classic Green Felt* (estilo cassino físico), *Cyber Gold* (luxo cyberpunk), *Glitch Arcade* (ciano/magenta synthwave) e *Minimal Terminal* (modo de telemetria pura com cartas ASCII).

### 2.2 Roleta (Roulette)
* **Motor Backend:** Resolução criptográfica com range configurável de 0 a 36 ou 37 (onde 37 representa `00`).
* **Tipos de Aposta Suportados:**
  * *Straight Up* (Número Único): Payout 35:1 (retorna 36x aposta);
  * *Split* (2 Números adjacentes): Payout 17:1 (retorna 18x aposta);
  * *Street* (3 Números em linha): Payout 11:1 (retorna 12x aposta);
  * *Corner* (4 Números em quadrado): Payout 8:1 (retorna 9x aposta);
  * *Six Line* (6 Números em duas linhas): Payout 5:1 (retorna 6x aposta);
  * *Dozens / Columns* (12 Números): Payout 2:1 (retorna 3x aposta);
  * *Outside Bets* (Red/Black, Even/Odd, Low 1-18 / High 19-36): Payout 1:1 (retorna 2x aposta).
* **Variantes de Regra:**
  1. `Zion European`: Apenas um zero (`0`), com retorno teórico ao jogador (RTP) de 97,30%.
  2. `Agent American`: Zero e duplo zero (`0` e `00`), com RTP de 94,74%.
  3. `Trinity Speed`: Ciclo de rotação acelerado com resolução instantânea.
* **Estilos Visuais:** *Neon Grid HUD*, *Holo Table*, *Classic European*, *Retro Casino 50s*.

### 2.3 Caça-Níqueis (Slot Machines — 6 Máquinas & Jackpot Progressivo)
* **Motor Backend:** Matrizes com pesos e tabelas de prêmios por máquina. Retorno medido por simulação na 7.0 (sem os 2% do jackpot): Morpheus 94,3%, Cyber Fruits 94,1%, Neon Vault 93,8%, The Oracle 88,5%, Matrix Code 50,6% e Red Pill 46,3%. As três primeiras foram corrigidas na 7.0 porque devolviam mais de 100%; ver [docs/banca.md](docs/banca.md).
* **Jackpot Progressivo (um pote para demonstração e outro para saldo real):**
  * **O que o jogador vê:** apenas o **prêmio em jogo**, que é exatamente o valor creditado a quem acerta. Esse número aparece no caça-níqueis, no painel lateral e no lobby, com a conversão para XNO, e é atualizado em tempo real pelo evento `jackpot:update`.
  * **Saldo real (v7.0):** o pote fica na banca, é formado só por contribuições dos giros e, no acerto, os 30% que não vão para o vencedor continuam no pote. As regras abaixo valem para o pote de demonstração.
  * **Regras internas da casa (não exibidas ao jogador):** cada giro pago soma 2% da aposta ao pote (`jackpot:slots:${mode}` no Redis, com reserva em memória); a chance de acerto é de 1 em 10.000 por giro, sorteada com `node:crypto`; no acerto, 70% do pote vai para o jogador e 30% ficam com a casa, e o pote volta à semente de 100.000 centavos. Esses parâmetros estão em `backend/src/modules/games/slots/jackpot.service.ts`.
  * **Separação garantida no código:** a API pública (`GET /api/games/slots/jackpot`, `GET /api/games/pulse`), o WebSocket, a resposta do giro e o histórico do jogador passam pela função `prizeFor`, que devolve só o prêmio. O pote interno, a contribuição do giro e a parcela da casa ficam no registro de auditoria da rodada, visível apenas na administração.
* **Máquinas:**
  1. `Red Pill / Blue Pill`: Clássico de 3 colunas e 3 linhas com 5 paylines. Símbolos: Pílula Vermelha (50x), Pílula Azul (25x), Óculos Escuros (15x), Telefone Hardline (8x), Matrix 7 Jackpot (100x).
  2. `Matrix Code`: 5 colunas e 3 linhas com 20 paylines. Símbolos de blocos Katakana japoneses e Wild do Agente Smith.
  3. `The Oracle`: 5 colunas e 3 linhas com 25 paylines. Possui *Expanding Wild* (o Biscoito da Oráculo que se expande por toda a coluna vertical) e *Scatters* de Chave Dourada (3 ou mais ativam 10 Rodadas Grátis com multiplicador 2x gerenciadas pelo servidor).
  4. `Morpheus MegaWays`: Sistema de colapso de símbolos premiados (*Glitch Cascading*). Os símbolos vencedores explodem em glitch, abrindo espaço para novos blocos caírem em cascata com multiplicadores progressivos: **1x → 2x → 3x → 5x → 8x**.
  5. `Cyber Fruits`: Estética Synthwave LED com frutas de neon, cerejas fluorescentes e barras de plasma (15 paylines).
  6. `Neon Vault`: Invasão a servidores corporativos com símbolos hexagonais, rotas de barramento e Chave Mestra de IA (pagamento de até 450x).

### 2.4 Matrix Mines (Sentinels Grid)
* **Motor Backend:** Grid de segurança 5x5 (25 nós). O jogador escolhe entre 1 e 24 sentinelas inimigos ocultos.
* **Cálculo de Multiplicador Justo (97% RTP):**
  $$\text{Multiplicador}(k) = \left\lfloor \frac{0{,}97}{\prod_{i=0}^{k-1} \frac{25 - m - i}{25 - i}} \times 100 \right\rfloor \div 100$$
* **Mecânica:** A cada nó seguro decifrado, o multiplicador e o valor de resgate sobem. O jogador pode optar por realizar `Cashout` a qualquer instante ou continuar até limpar todos os nós seguros.

### 2.5 Crash (Bullet Time)
* **Motor Backend:** o multiplicador cresce como `e^(0,0975 × segundos)`, truncado a duas casas. O ponto de parada vem de HMAC-SHA-256 sobre as sementes, com teto configurável. A rodada começa 1,5 s depois da aposta.
* **Mecânica:** o jogador retira a qualquer momento ou define uma retirada automática. O servidor confirma o multiplicador da retirada e liquida sozinho as rodadas vencidas a cada 2 s.

### 2.6 Plinko
* **Motor Backend:** pirâmide de 8, 12 ou 16 fileiras e três níveis de risco. Cada fileira desvia a peça para a esquerda ou para a direita com `crypto.randomInt`; a faixa final é a soma dos desvios à direita e define o multiplicador pela tabela do risco escolhido.

### 2.7 Interface (v6.0)
* **Lobby em galeria:** um cartão por mesa ou máquina (16 no total), com capa própria, agrupados por tipo; busca, filtro, favoritas e jogadas por último.
* **Painéis laterais:** jogos, atalhos e estado da conexão à esquerda; jackpot, movimento da casa, desempenho do jogador e rodadas ao vivo à direita.
* **Busca rápida:** `Ctrl+K`, `⌘K` ou `/` abrem a busca de mesas e páginas.
* **Ranking e resumo:** página `/ranking` e resumo no histórico, com resultado por dia e por jogo.
* **Movimento e som:** animações quadro a quadro nos seis jogos e áudio sintetizado com música ambiente opcional. Tudo respeita a preferência "Reduzir movimento".
* **Aplicativo instalável:** manifesto, ícones e imagem de compartilhamento. Defina `SITE_URL` no build do frontend para que os links de compartilhamento apontem para o domínio público.
* **Minha conta:** página `/conta` com o e-mail da conta, troca de senha e encerramento de sessões; `/recuperar` para quem esqueceu a senha.

### 2.9 Banca do cassino (v7.0)
* **Saldo de prêmios:** todo prêmio em saldo real sai dele. Uma aposta só é aceita se o maior prêmio possível couber no saldo livre; o valor fica reservado até a rodada fechar.
* **Retenção do lucro:** do lucro novo dos jogos, uma parte configurável (40% por padrão) fica com o cassino e o resto volta para o saldo de prêmios.
* **Só para administradores:** cartão **Banca do cassino** em `/admin.html`, com aporte, retirada, regras e extrato. Rotas em `/api/admin/bank`.
* Regras, exemplos e limites por jogo em [docs/banca.md](docs/banca.md).

### 2.8 Contas, e-mail e códigos de confirmação (v6.0)
* **Cadastro com e-mail confirmado:** usuário, e-mail e senha. A conta recebe um código de 6 números e, até confirmar, joga só no modo demonstração: depósito e saque ficam fechados.
* **Saque com código por e-mail:** cada saque novo pede um código enviado ao e-mail da conta, válido por 10 minutos e preso àquele pedido (valor, destino e rede).
* **Recuperação de senha**, troca de e-mail com confirmação no endereço novo, login por usuário ou e-mail, bloqueio de conta e encerramento de sessões com efeito imediato.
* **Gestão pelo painel (`/admin.html`):** busca e filtros de contas, ficha com e-mail, bloqueio, sessões, redefinição de senha e papel de administrador, configuração do envio de e-mails, caixa de saída e registro de quem fez o quê.
* Regras, variáveis do SMTP e API em [docs/contas-e-email.md](docs/contas-e-email.md). **Sem `SMTP_HOST` nenhum e-mail sai do servidor**: os códigos ficam visíveis só na caixa de saída do painel, o que serve para teste.

---

## 3. Arquitetura Provably Fair (Criptografia Verificável)

Para cada rodada de jogo gerada no sistema:
1. O backend gera um **Server Seed** criptograficamente seguro com 256 bits de entropia (`crypto.randomBytes(32).toString('hex')`);
2. O hash de compromisso público SHA-256 é computado antes da aposta:
   $$\text{serverSeedHash} = \text{SHA-256}(\text{serverSeed})$$
3. O cliente pode enviar ou manter seu **Client Seed** customizado;
4. Ao término da rodada, o `serverSeed` original é revelado no objeto da rodada;
5. Qualquer usuário pode abrir o **Modal Provably Fair** no frontend ou usar terminal Linux para auditar a legitimidade da semente:
   ```bash
   echo -n "SERVER_SEED_REVELADO" | sha256sum
   ```

---

## 4. Stack Tecnológica e Infraestrutura

| Camada | Tecnologia | Propósito / Benefício |
| :--- | :--- | :--- |
| **Backend Runtime** | Node.js 22 LTS + TypeScript | Alta performance de I/O não-bloqueante e tipagem estrita |
| **Framework Backend**| Express 4.21 + Helmet + CORS | Roteamento modular ágil com cabeçalhos de segurança OWASP |
| **Banco de Dados** | PostgreSQL 16 | ACID compliance total, integridade relacional e transações atômicas |
| **ORM** | Prisma ORM 6 | Tipagem de schema end-to-end e migrations determinísticas |
| **Cache / Rate Limit**| Redis 7 + Fallback In-Memory | Limitação de requisições por IP (180 req/min) evitando abusos |
| **WebSockets** | Socket.IO 4.8 | Notificações em tempo real (atualização de saldo e feed ao vivo) |
| **Frontend** | Next.js 14.2 (React 18) | Renderização híbrida otimizada, App Router e rotas dinâmicas |
| **Estilização** | Tailwind CSS 3.4 + Custom Tokens | Design System consistente em tons neon com CSS variables |
| **Áudio** | Web Audio API (`lib/sound.ts`) | Efeitos, sons contínuos e música ambiente sintetizados em código, com reverberação e limitador (nenhum arquivo de som) |
| **Efeitos Visuais** | HTML5 Canvas, CSS e Framer Motion | Chuva Matrix, gráfico do Crash, Plinko e roleta animados quadro a quadro; tudo desligável em "Reduzir movimento" |
| **Proxy Reverso** | Nginx 1.24 | Compressão Gzip, terminação HTTP/HTTPS e upgrade para WebSockets |
| **Gerenciador de Processos**| PM2 | Monitoramento, auto-restart em falhas e balanceamento de carga |
| **Containers** | Docker & Docker Compose | Isolamento e portabilidade multiplataforma em um único comando |

---

## 5. Instalação, Deploy e Operação

### Execução nativa

Configure um arquivo de ambiente local para o backend a partir de `.env.example`, com credenciais próprias. Em uma cópia de implantação, execute `scripts/deploy.sh` para compilar a aplicação e aplicar migrações. Inicie o backend e o frontend com o supervisor de processos do ambiente e encaminhe o tráfego pelo Nginx.

### Docker Compose

Configure `.env` com credenciais próprias e execute `docker compose up --build -d`. O Nginx publica a porta 80 e encaminha para os serviços na rede interna.

### Caixa Nano (XNO)

O caixa usa um nó Nano próprio da casa, sem intermediário de pagamento. O nó precisa estar em rede interna, com RPC habilitado apenas para o backend e com a carteira que guarda as chaves desbloqueada (o nó recusa `send` e `receive` em carteira bloqueada). Detalhes, testes e plano de publicação estão em [docs/nano-cashier.md](docs/nano-cashier.md).

Variáveis: `NANO_NETWORK` (`dev` ou `live`; `live` exige HTTPS), `NANO_RPC_URL`, `NANO_WALLET_ID` (64 caracteres hex). A cotação é fixa em 1 XNO = 1.000 MXC. SIM e DEV movimentam apenas créditos de demonstração.

Regras de conciliação:
* Depósitos são lidos do histórico da conta (`account_history`). Só creditam blocos confirmados (`block_info`), uma vez por bloco, mesmo que o nó tenha recebido o valor sozinho.
* Crédito arredonda para baixo; débito de saque arredonda para cima, de modo que o usuário nunca retira mais do que o saldo real.
* O saque é reservado no `realBalance` antes do envio. Se o envio falhar, o pedido fica pendente e é reenviado com o mesmo `requestId` na próxima consulta.

### Backup

`scripts/backup_db.sh` gera um arquivo em formato customizado do PostgreSQL. Configure a conexão com as variáveis PGHOST, PGPORT, PGUSER e PGDATABASE. Para PostgreSQL em contêiner, informe MATRIX_POSTGRES_CONTAINER. Restaure primeiro em um banco de testes.

## 6. Contas de demonstração

O cadastro pelo site cria um usuário comum com 10.000,00 MXC demo e pede a confirmação do e-mail. O botão **Criar usuário de teste** do painel gera uma conta com e-mail fictício já confirmado e senha sorteada. Crie contas de teste exclusivas por ambiente. As permissões administrativas dependem do perfil atribuído no banco. Revise as contas legadas antes de publicar a versão.

## 7. Referência Completa da API REST

Todas as rotas sob `/api/*` operam com JSON. Rotas protegidas exigem o cabeçalho `Authorization: Bearer <TOKEN_JWT>`.

### 7.1 Autenticação e Perfil
* `POST /api/auth/register` — `{username, email, password}`. Cria a conta com 10.000,00 MXC Demo, envia o código de confirmação e devolve a sessão;
* `POST /api/auth/login` — Autentica com usuário **ou e-mail** e senha e emite token JWT;
* `GET /api/auth/me` — Retorna dados do usuário autenticado (inclui `email`, `emailVerified`, `pendingEmail`) e preferências;
* `PUT /api/auth/preferences` — Atualiza preferências (tema, volume, som mutado, reduced motion);
* `POST /api/auth/email/send-code` e `POST /api/auth/email/confirm` — Reenviam e conferem o código de confirmação do e-mail;
* `POST /api/auth/email/change`, `/email/change/confirm` e `/email/change/cancel` — Cadastram ou trocam o e-mail (senha atual + código no endereço novo);
* `POST /api/auth/password/change` — Troca a senha e encerra as outras sessões;
* `POST /api/auth/password/forgot` e `POST /api/auth/password/reset` — Recuperação de senha por código (a resposta não revela se o e-mail tem conta);
* `POST /api/auth/sessions/revoke` — Encerra as outras sessões.

Sessão recusada: `401 SESSION_REVOKED` (sessões encerradas) ou `403 ACCOUNT_BLOCKED` (conta bloqueada pela gestão).

### 7.2 Carteira e Livro-Razão
* `GET /api/wallet` — Consulta saldos atuais (`demoBalance` e `realBalance`);
* `POST /api/wallet/refill-demo` — Recarga de 10.000,00 MXC Demo (com proteção de cooldown);
* `GET /api/wallet/ledger?limit=50` — Histórico imutável de transações do CreditLedger.

### 7.2.1 Caixa Nano (XNO)
Todas as rotas `POST` do caixa exigem e-mail confirmado (`403 EMAIL_NOT_VERIFIED`).
* `GET /api/wallet/nano/status` — Rede configurada (ou `null` se o caixa estiver desligado) e `emailVerified`;
* `POST /api/wallet/nano/account` — Endereço de depósito, saldo on-chain, saldo real em MXC e saques recentes. Também credita depósitos confirmados;
* `POST /api/wallet/nano/receive` — Recebe os blocos pendentes no nó e credita os depósitos;
* `POST /api/wallet/nano/withdraw/code` — Confere o saque (`destination`, `amount` em XNO, `requestId` de 32 hex) e envia ao e-mail da conta o código que autoriza só aquele pedido;
* `POST /api/wallet/nano/withdraw` — Cria o saque com os mesmos campos mais `code`. Repetir o mesmo `requestId` com os mesmos dados só retoma o envio: não pede outro código, não debita nem envia de novo.

### 7.3 Carteira Web3 e pagamentos

O login Web3 pode ser habilitado com WEB3_ORIGIN em homologação HTTPS. Os endpoints sob `/api/crypto` e `/api/webhooks` retornam HTTP 503 durante a homologação de pagamentos.

### 7.4 Motores de Jogos
* `POST /api/games/blackjack/deal` — Inicia rodada de Blackjack (Classic, MultiHand, Surrender);
* `POST /api/games/blackjack/action` — Executa ação (`hit`, `stand`, `double`, `split`, `surrender`);
* `GET /api/games/blackjack/current` — Recupera estado ativo em caso de reconexão;
* `POST /api/games/roulette/spin` — Executa giro criptográfico da roleta com array de apostas;
* `GET /api/games/slots/configs` — Retorna especificações, paylines e símbolos das 6 máquinas;
* `GET /api/games/slots/jackpot?mode=DEMO|REAL` — Prêmio do jackpot em jogo (`jackpotCents`, `jackpotMxc`, `jackpotXno`);
* `GET /api/games/slots/state` — Giros grátis pendentes na máquina;
* `POST /api/games/slots/spin` — Aciona giro de caça-níqueis (incluindo cascatas do Morpheus MegaWays);
* `POST /api/games/mines/start` — Inicia sessão 5x5 do Matrix Mines;
* `POST /api/games/mines/reveal` — Revela nó do grid (0 a 24);
* `POST /api/games/mines/cashout` — Realiza saque da premiação acumulada;
* `GET /api/games/mines/current` — Recupera sessão ativa de Mines;
* `POST /api/games/crash/start` — Inicia rodada de Crash, com retirada automática opcional;
* `POST /api/games/crash/cashout` — Retira a aposta no multiplicador confirmado pelo servidor;
* `POST /api/games/crash/sync` e `GET /api/games/crash/current` — Sincronizam e recuperam a rodada;
* `GET /api/games/crash/history` — Pontos de parada das 20 rodadas mais recentes (público);
* `GET /api/games/plinko/configs` — Tabelas de multiplicadores por fileiras e risco;
* `POST /api/games/plinko/drop` — Lança uma peça e devolve o caminho e a faixa;
* `GET /api/games/live-feed?limit=20` — Rodadas recentes de todos os jogadores (público);
* `GET /api/games/leaderboard?period=24h|7d|30d&mode=DEMO|REAL` — Ranking do período: maiores prêmios, maiores multiplicadores e mais rodadas (público, cache de 30 s);
* `GET /api/games/stats/me?mode=DEMO|REAL` — Estatísticas do jogador: totais, quebra por jogo e resultado diário dos últimos 30 dias;
* `POST /api/games/verify-fair` — Recalcula hash e resultado a partir das sementes;
* `GET /api/games/pulse` — Conexões, rodadas em 24 h, prêmio do jackpot em jogo e maiores prêmios do dia (público, cache de 15 s);
* `GET /api/games/history?limit=50` — Consulta rodadas finalizadas com sementes de auditoria.

### 7.5 Administração e Auditoria Root (Requer Role ADMIN)
* `GET /api/admin/stats` — Métricas globais (Volume apostado, premiações pagas, margem da casa, RTP real);
* `GET /api/admin/users` — Lista de usuários com saldos detalhados;
* `POST /api/admin/adjust-balance` — Concede crédito/débito manual via `ADMIN_TEST_ADJUSTMENT`;
* `GET /api/admin/rounds` — Inspeção global de rodadas de todos os jogadores para auditoria.
* `GET /api/admin/invoices` — Faturas de cripto legadas (`CryptoInvoice`). Nenhuma fatura nova é gerada; o caixa Nano não usa esta tabela.
* `GET|PUT /api/admin/game-odds` — Parâmetros de pagamento por jogo (valem na próxima inicialização);
* `/api/crypto-admin/*` e `/admin.html` — Painel de gestão: caixa, contas de usuário, e-mails e registro de ações (rotas de contas em [docs/contas-e-email.md](docs/contas-e-email.md)). Exige sessão ADMIN desde a v5.0. `DISABLE_TEMP_ADMIN=true` desliga o painel inteiro; `TEMP_ADMIN_NO_AUTH=true` remove a exigência de login e só deve ser usado em ambiente isolado.

---

## 8. Verificação e Suíte de Testes Automatizados

Execute as suítes em um ambiente isolado com o proxy ativo.

```bash
export MATRIX_TEST_URL=http://127.0.0.1:33080
node scripts/test_e2e.mjs
node scripts/test_mobile_demo.mjs
```

Caixa Nano e contas (usam Postgres e Redis descartáveis, com banco cujo nome contenha `test`; cada script sobe o próprio backend com o simulador do nó):

```bash
NANO_TEST_DATABASE_URL=postgresql://... NANO_TEST_REDIS_URL=redis://... node scripts/nano-cashier/e2e.mjs
MATRIX_TEST_DATABASE_URL=postgresql://... MATRIX_TEST_REDIS_URL=redis://... node scripts/accounts/e2e.mjs
MATRIX_TEST_DATABASE_URL=postgresql://... MATRIX_TEST_REDIS_URL=redis://... node scripts/bank/e2e.mjs
```

A suíte móvel usa Playwright e Chromium. Consulte os detalhes da [homologação](docs/mobile-demo.md).

### Imagens

As capas das mesas ficam em `frontend/public/matrix/tables`. Os mestres estão em `design-system/xcyber-matrix-casino/tables`; para regenerar as versões do site depois de trocar um mestre:

```bash
python3 scripts/build_table_art.py
```

# casino
