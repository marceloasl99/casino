# xCyber MatriX Casino — Plano Mestre de Produção, Segurança, Infraestrutura e Negócio

> **Status do documento:** Plano estratégico e técnico de evolução pós-**v8.0** (somente planejamento; nenhuma Wave abaixo foi executada ainda).
> **Base auditada:** código-fonte e documentação atuais em `README.md`, `docs/`, `backend/` e `frontend/` (versão `8.0.0`, incluindo cockpit FullHD sem rolagem e roleta vetorial em alta definição).

---

## Sumário

1. [Resumo Executivo e Revisão do Estado Atual (Auditoria v8.0)](#1-resumo-executivo-e-revisão-do-estado-atual-auditoria-v80)
2. [Produção da Carteira e Tesouraria Nano (XNO)](#2-produção-da-carteira-e-tesouraria-nano-xno)
3. [Arquitetura de Segurança Completa (Backend, Frontend, Banco e Rede)](#3-arquitetura-de-segurança-completa-backend-frontend-banco-e-rede)
4. [E-mails Transacionais em Produção: Cadastro, Recuperação e Cashout (SMTP)](#4-e-mails-transacionais-em-produção-cadastro-recuperação-e-cashout-smtp)
5. [Dimensionamento de Hardware para 50 Jogadores Simultâneos (e Escala)](#5-dimensionamento-de-hardware-para-50-jogadores-simultâneos-e-escala)
6. [Jurisdição, Licenciamento, Domínio e Servidor](#6-jurisdição-licenciamento-domínio-e-servidor)
7. [Plano de Negócio Completo (Business Plan)](#7-plano-de-negócio-completo-business-plan)
8. [Propostas de Melhorias Priorizadas](#8-propostas-de-melhorias-priorizadas)
9. [Waves de Implementação (Wave 0 a Wave 5)](#9-waves-de-implementação-wave-0-a-wave-5)
10. [Passo a Passo Operacional até o Go-Live](#10-passo-a-passo-operacional-até-o-go-live)

---

## 1. Resumo Executivo e Revisão do Estado Atual (Auditoria v8.0)

### 1.1 O que o sistema já entrega com solidez

A base técnica construída até a v8.0 resolve os fundamentos mais difíceis de um cassino online próprio:

- **Decisão e contabilidade 100% no servidor:** todos os seis motores de jogo (Roleta, Blackjack, Mines, Crash, Plinko e Caça-níqueis em 16 mesas) rodam no backend Node.js/Express usando exclusivamente `node:crypto` (`backend/src/utils/rng.ts`).
- **Dinheiro inteiro e livro-razão imutável:** saldos (`Wallet.demoBalance`, `Wallet.realBalance`), apostas e prêmios operam em centavos inteiros (`BigInt`), com trava pessimista `SELECT ... FOR UPDATE` e registro obrigatório no livro-razão (`CreditLedger`) na mesma transação PostgreSQL.
- **Gestão de risco determinística (`HouseBank`):** nenhuma aposta com saldo real é aceita sem que o maior prêmio possível caiba no saldo livre (`prizePool - reserved`), protegido por teto por rodada (`maxRoundPercent`, padrão 25%) e repartição de lucro novo (`retainPercent`, padrão 40%).
- **Caixa Nano (XNO) idempotente em construção:** derivação de índice único por usuário (`NanoAccount`), depósito único por bloco (`NanoDeposit`), débito antes do envio (`NanoWithdrawal`), código de 6 dígitos por e-mail via HMAC-SHA256 vinculado ao saque (`email-code.service.ts`) e verificação contra o bloco gênesis da rede.
- **Experiência visual diferenciada:** interface Next.js 14 com layout **FullHD sem rolagem vertical** nos 6 jogos, roda de roleta SVG em alta definição com bola 3D, áudio sintetizado via Web Audio API e console técnico administrativo em tela cheia (`/admin.html`) com monitoramento **LIVE CLIENTS**.

### 1.2 Bloqueios e riscos encontrados na auditoria para produção

Antes de receber depósitos reais de público aberto, a auditoria direta no repositório identificou os seguintes bloqueios críticos:

| Área | Evidência no Código Atual | Impacto em Produção | Onde Resolver |
| :--- | :--- | :--- | :--- |
| **Tesouraria XNO** | `cashier.ts` envia saques usando `source: a.account` (endereço individual do usuário); `incomingBlocks` varre todo `account_history`. | Jogador vencedor não consegue sacar o lucro ("Saldo confirmado insuficiente"); XNO de perdedores fica fragmentado; latência cresce com o histórico. | Wave 2 |
| **Custódia da Seed e Modo LIVE** | `temp-admin.router.ts` grava `wallet-seed.txt` em texto puro em `/var/lib/nano-live/` e habilita `NANO_ALLOW_HTTP_LIVE=true` ao ativar LIVE pelo painel. | Risco crítico de roubo total da carteira do nó em caso de comprometimento de disco ou tráfego HTTP inseguro. | Wave 0 e Wave 2 |
| **Segredos e Auth Admin** | `backend/.env` versionado no Git; modo de teste permite `TEMP_ADMIN_NO_AUTH=true`; painel permite ajuste direto de saldo real sem segunda aprovação. | Qualquer acesso ao repositório expõe defaults históricos; descuido de `.env` em produção expõe códigos de e-mail, saldos e administração. | Wave 0 |
| **Sessão e Cabeçalhos Web** | `frontend/src/lib/api.ts` lê JWT do `localStorage` (`matrix_auth_token`); `backend/src/main.ts` usa `helmet({ contentSecurityPolicy: false })`. | Vulnerabilidade clássica a roubo de token caso surja qualquer XSS; ausência de CSP e CSRF por cookie `HttpOnly`. | Wave 0 |
| **Autenticação e Validação** | Sem 2FA TOTP para administradores/jogadores; rotas sem validação estrita por esquema (`zod`); ausência de proteção anti-bot (Turnstile) em `/register`, `/login` e `/password/forgot`; sem código legado removido (`modules/webhooks`, `CryptoInvoice`). | Risco de brute-force/credential stuffing distribuído, criação em massa de contas e abuso de rotas SMTP. | Wave 0 e Wave 1 |
| **Estado Volátil e Cache** | Mãos abertas de Blackjack vivem na memória do processo; `accountState` usa cache de 15s por processo. | Reinício interrompe mãos de Blackjack; impossibilidade de escalar para múltiplos processos sem perder coerência imediata de bloqueio. | Wave 0 |
| **SMTP e Entregabilidade** | Ambiente de teste sem SMTP configurado (`EMAIL_KEEP_BODY=true`); envio síncrono no request HTTP sem fila ou provedor secundário. | Sem SPF/DKIM/DMARC e provedor transacional, códigos de cadastro e cashout caem no spam ou falham quando o provedor oscila. | Wave 1 |
| **Economia e Provably Fair** | `winRates.ts` aplica fator padrão de `60%` (margem de 40%); apenas Mines e Crash são verificáveis pelas sementes; *Red Pill* (~46%) e *Matrix Code* (~51%) têm RTP anômalo. | Margem de 40% gera rejeição de jogadores experientes em cripto e incompatibilidade com transparência *Provably Fair* e licenças sérias. | Wave 3 e Seção 7 |
| **Compliance e Jurisdição** | Sem limites de depósito/perda, autoexclusão, KYC/AML, geo-blocking ou aceite versionado de Termos. | Operação ilegal ou sujeita a bloqueio de domínio (Anatel/Brasil) e sanções civis/criminais/tributárias. | Wave 3 e Seção 6 |

---

## 2. Produção da Carteira e Tesouraria Nano (XNO)

### 2.1 Por que o modelo atual não funciona em produção

Em `backend/src/modules/nano/cashier.ts`, cada conta recebe um índice no nó (`NanoAccount`) e **todo saque sai exclusivamente do próprio endereço de depósito do jogador**. Se um jogador deposita `10 XNO`, ganha `50 XNO` na roleta e solicita saque de `50 XNO`, o servidor bloqueia a operação com `"Saldo confirmado insuficiente"`, mesmo o cassino tendo liquidez em outros endereços do nó. Ao mesmo tempo, o XNO perdido por outros usuários fica disperso em dezenas ou milhares de sub-endereços.

### 2.2 Arquitetura de Custódia em 3 Camadas

Em produção, o fluxo financeiro precisa separar **endereços de entrada**, **carteira operacional (Hot Wallet)** e **cofre frio (Cold Wallet)**:

```mermaid
flowchart LR
    Player["Jogador"] -->|"1. Deposita XNO"| DepAddr["Enderecos de Deposito (1 por usuario / NanoAccount)"]
    DepAddr -->|"2. Block confirmado + Cursor"| Credit["Credito na Wallet (PostgreSQL BigInt + CreditLedger)"]
    DepAddr -->|"3. Sweep Worker automatico"| Hot["Hot Wallet do Cassino (5% a 15% da liquidez)"]
    Cold["Cold Wallet Offline / Hardware (85% a 95% das reservas)"] <-->|"Reabastecimento ou recolhimento manual"| Hot
    Hot -->|"4. Saques aprovados (Tier 1, 2 e 3)"| Player
```

Regras operacionais dessa custódia:

1. **Hot Wallet centralizada (5% a 15% do passivo líquido):** único conjunto controlado pelo nó ativo para pagar saques rapidamente. O limite máximo mantido na Hot Wallet deve cobrir de 24 a 72 horas de volume típico de saques, nunca todo o capital da empresa.
2. **Cold Wallet offline (85% a 95% das reservas):** seed gerada em máquina *air-gapped* ou hardware wallet compatível, com cópia em backup metálico dividido geograficamente. Nunca fica armazenada no servidor web nem no nó RPC conectado à internet.
3. **Sweep Worker automatizado:** serviço assíncrono separado que monitora depósitos já confirmados (via WebSocket/callback de confirmação do nó Nano + fallback por cursor) e consolida os fundos dos endereços de jogadores para o endereço coletor da **Hot Wallet**.

### 2.3 Fluxo Seguro de Cashout em 3 Níveis (Tiers)

Hoje `POST /api/wallet/nano/withdraw` envia qualquer saque automaticamente após validar o código de 6 dígitos por e-mail. Em produção, deve existir classificação de risco e filas de aprovação:

| Tier | Critério Sugerido (ajustável em XNO/USD) | Validações Exigidas | Execução |
| :--- | :--- | :--- | :--- |
| **Tier 1 (Automático)** | Até `25 XNO` por saque e `50 XNO` em 24h; conta > 48h; endereço na whitelist; lucro compatível com histórico. | Código de 6 dígitos por e-mail + TOTP 2FA (se ativo/obrigatório) + checagem antifraude e saldo na banca. | Envio imediato pela Hot Wallet via fila com idempotência. |
| **Tier 2 (Revisão Única)** | Entre `25 XNO` e `250 XNO`, conta nova, primeira retirada ou ganho rápido fora do desvio padrão. | Passa pelo estado `PENDING_REVIEW`; exige aprovação de **1 administrador autenticado com TOTP** no painel. | Disparo para Hot Wallet somente após aprovação explícita. |
| **Tier 3 (Dupla Aprovação / Cold)** | Acima de `250 XNO` ou soma acima de `50%` do saldo atual da Hot Wallet. | Estado `PENDING_COLD_REFILL` / `PENDING_DUAL_APPROVAL`; exige confirmação de **2 operadores** (ou 1 sócio com Cold Wallet). | Reabastece Hot Wallet a partir da Cold Wallet (se necessário) e executa envio único auditado. |

### 2.4 Melhorias Técnicas Obrigatórias no Módulo Nano

1. **Lista branca de endereços (`WithdrawalWhitelist`):** permitir que o jogador cadastre endereços de saque confiáveis com **quarentena de 24 horas** após alteração ou inclusão (notificando o e-mail cadastrado).
2. **Conciliação incremental por cursor:** substituir `incomingBlocks` (que pagina todo `account_history`) por assinatura em tempo real no WebSocket de confirmações do nó (`confirmation`) combinada com campo `lastCheckedFrontier` / cursor por conta no PostgreSQL.
3. **Proof of Work (PoW) dedicado:** nunca usar geração de PoW na CPU principal da API. Rodar `nano-work-server` isolado (CPU dedicada ou GPU) ou provedor de PoW autenticado com *fallback* local controlado, evitando que vários saques ou *sweeps* simultâneos travem o nó.
4. **Eliminação de `wallet-seed.txt` em disco:** remover do `temp-admin.router.ts` a gravação de seed em texto claro e bloquear qualquer rota HTTP que retorne a seed da carteira. Em caso de perda de disco, a recuperação deve ocorrer exclusivamente a partir do backup offline da seed guardado fora do datacenter.
5. **Reconciliação contábil automática + Circuit Breaker (a cada 15 min):**
   - Fórmula de solvência:
     `OnChain_Total (Hot + Cold + Endereços Não Varridos)` **>=** `SUM(Wallet.realBalance) + HouseBank.prizePool + HouseBank.jackpotPot + HouseBank.retained` (convertidos na taxa contábil do sistema).
   - Se a divergência ultrapassar uma tolerância mínima de arredondamento (ex.: `0,01 XNO`), disparar **alerta crítico imediato** e acionar o **Circuit Breaker** (pausar novos saques automáticos e novas rodadas reais até auditoria humana).
6. **Gestão de risco cambial do XNO (`1 XNO = 1.000 MXC`):** como o cassino opera com unidade fixa em MXC atrelada ao XNO, o passivo dos jogadores varia junto com o preço do XNO se as reservas também estiverem 100% em XNO (casamento natural de ativo/passivo em XNO). Porém, **despesas operacionais (servidores, licenças, equipe, afiliados em USD/EUR)** exigem que a parcela de `HouseBank.retained` destinada a OPEX seja convertida periodicamente para stablecoins/fiat ou coberta por fluxo estável (`USDC`/`USDT` na Polygon ou Solana em fases futuras).

---

## 3. Arquitetura de Segurança Completa (Backend, Frontend, Banco e Rede)

### 3.1 Hardening de Backend (`backend/`)

- **Remover segredos do Git imediatamente:** executar `git rm --cached backend/.env`, limpar o histórico antes de publicar qualquer imagem ou abrir o repositório, e **rotacionar 100% das chaves** (`JWT_SECRET`, senhas de PostgreSQL, Redis, SMTP e seeds Nano).
- **Trava rígida de boot em produção (`NODE_ENV=production`):** o processo deve **recusar iniciar (`process.exit(1)`)** se qualquer uma destas chaves estiver insegura:
  - `TEMP_ADMIN_NO_AUTH=true`
  - `DISABLE_TEMP_ADMIN=false` sem proteção equivalente
  - `NANO_ALLOW_HTTP_LIVE=true`
  - `EMAIL_KEEP_BODY=true`
  - `JWT_SECRET` ausente ou menor que 64 caracteres aleatórios.
- **Migração de JWT em `localStorage` para Cookies `HttpOnly`:**
  - Hoje `frontend/src/lib/api.ts` usa `localStorage.getItem('matrix_auth_token')`.
  - Substituir por **Access Token (15 min)** em cookie `HttpOnly; Secure; SameSite=Lax` + **Refresh Token rotativo (7 dias)** armazenado com hash no banco/Redis (permitindo detecção de roubo e revogação instantânea), acompanhado de **token CSRF** (*double-submit* ou header customizado validado no backend).
- **Autenticação em Dois Fatores (TOTP RFC 6238):**
  - **Obrigatória** para todas as contas `ADMIN` (tanto no login quanto em ações sensíveis: banca, parâmetros de jogos, aprovação de saques Tier 2/3 e bloqueios).
  - Disponível para jogadores no `/conta` e exigida automaticamente acima de um valor de saque.
- **Validação estrita de entrada com `zod`:** validar corpo, query e parâmetros em todas as rotas de jogos, carteira, auth e admin, garantindo limites numéricos, tipos e rejeição de campos extras.
- **Proteção anti-bot e Rate Limiting em camadas:**
  - **Cloudflare Turnstile** (CAPTCHA não intrusivo) no cadastro (`/register`), login após falha (`/login`) e recuperação de senha (`/password/forgot`), sem jamais usar truques locais.
  - Rate limit por IP **e** por `userId` no Redis (ex.: máximo 30 req/s por conta, 5 tentativas de saque/hora).
- **Persistência e coerência entre processos:**
  - Gravar as mãos abertas de Blackjack em `GameSession.state` (como já ocorre em Mines e Crash), eliminando perda de estado em reinícios ou múltiplas réplicas.
  - Substituir o cache em memória de 15s do `accountState` por invalidação instantânea via `Redis Pub/Sub` sempre que houver bloqueio, troca de senha ou revogação de sessões.
  - Remover completamente o código legado inativo (`backend/src/modules/webhooks/`, tabela `CryptoInvoice`, `NOWPAYMENTS_*`).

### 3.2 Hardening de Frontend (`frontend/` e `/admin`)

- **Content Security Policy (CSP) estrita:** ativar CSP no `helmet` e no Nginx com `nonce` por requisição no Next.js (`script-src 'self' 'nonce-...'`, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, `upgrade-insecure-requests`).
- **Cabeçalhos de segurança obrigatórios no Nginx:**
  - `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`
  - `X-Frame-Options: DENY`
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy: camera=(), microphone=(), geolocation=()`
- **Extinção do `admin.html` estático:** absorver todas as funcionalidades de `/admin.html` (banca, WIN_RATES, LIVE CLIENTS, caixa Nano, fila de e-mails e aprovação de saques) para a rota protegida `/admin` do Next.js sob **VPN/IP Allowlist + Sessão ADMIN + TOTP 2FA**, removendo `frontend/public/admin.html` para que nenhum CDN ou cache sirva a interface administrativa publicamente.
- **Higiene da cadeia de dependências:** rodar `npm audit --audit-level=high`, Trivy/Grype em imagens Docker e manter scripts automatizados de Playwright/UX rodando no CI antes de cada deploy.

### 3.3 Topologia de Rede, Sistema Operacional e Backups

```mermaid
flowchart TD
    Users["Jogadores (HTTPS / WSS)"] -->|"TLS 1.3 + WAF + Anti-DDoS"| CF["Cloudflare WAF / CDN (IP de origem oculto)"]
    Admin["Operadores Admin"] -->|"WireGuard VPN + Allowlist"| Nginx["Servidor 1: Nginx Reverse Proxy (TLS 1.3 Cloudflare)"]
    CF -->|"Origin Pull / Firewall IPs CF"| Nginx

    subgraph AppHost["Servidor 1: Aplicacao e Dados (4 vCPU / 8 GB RAM)"]
        Nginx --> Next["Next.js 14 (:3000 localhost)"]
        Nginx --> API["Backend Node.js (:3001 localhost)"]
        Nginx --> WS["Socket.IO WebSocket"]
        API --> PG[("PostgreSQL 16 + WAL Archive")]
        API --> Redis[("Redis 7 ACL + Senha")]
    end

    subgraph NanoHost["Servidor 2: No Nano Isolado (4 vCPU / 8-16 GB RAM / NVMe)"]
        NanoRPC["Nano Node RPC (:7076 WireGuard)"]
        PoW["nano-work-server (PoW)"]
        NanoLedger[("Ledger Nano NVMe Dedicado 250-400 GB")]
        NanoRPC --- PoW
        NanoRPC --- NanoLedger
    end

    API <-->|"Tunel WireGuard (10.8.0.2 -> 10.8.0.3:7076)"| NanoRPC
    NanoP2P["Rede P2P Nano (7075/tcp)"] <--> NanoRPC
    PG -->|"Backup 3-2-1 Criptografado (age/GPG)"| Offsite[("Object Storage Offsite S3 / R2 / B2")]
```

Práticas essenciais de infraestrutura e banco:

1. **Ocultação do IP de origem:** aceitar conexões nas portas `80/443` **exclusivamente dos ranges oficiais da Cloudflare** via UFW/iptables + *Authenticated Origin Pulls* (certificado cliente mTLS da Cloudflare), impedindo ataques DDoS diretos ao IP do VPS.
2. **Isolamento administrativo:** porta SSH movida ou restrita à VPN WireGuard (apenas chave Ed25519, `PasswordAuthentication no`, `PermitRootLogin no`, `fail2ban` ativo). Painel `/admin` e rotas `/api/admin/*` exigem **VPN + ADMIN + TOTP**.
3. **Banco de dados e Redis:**
   - Usuário da aplicação no PostgreSQL com menor privilégio; usuário separado somente para leitura/analytics.
   - `credit_ledger` e `admin_actions` com permissão **append-only** (revogar `UPDATE` e `DELETE` do usuário da API).
   - Redis protegido com `requirepass` / ACL (`ACL SETUSER`) e `protected-mode yes`.
4. **Backup 3-2-1 com Point-in-Time Recovery (PITR):**
   - Arquivamento contínuo de WAL (`pgBackRest` ou `wal-g`) + dump diário criptografado (`age` ou `gpg`) enviado automaticamente para um bucket S3/R2/B2 com **Object Lock (imutabilidade contra ransomware)** em região distinta, com **simulação mensal de restauração completa**.

---

## 4. E-mails Transacionais em Produção: Cadastro, Recuperação e Cashout (SMTP)

### 4.1 Por que NÃO enviar e-mails direto da VPS do cassino

Configurar Postfix local na mesma VPS de jogo gera três problemas graves em produção:
1. A maioria dos provedores de nuvem bloqueia a porta `25/tcp` de saída por padrão para evitar spam.
2. Um IP novo sem reputação histórica tem alta taxa de rejeição silenciosa ou queda na caixa de SPAM do Gmail, Outlook e Yahoo — bloqueando cadastros e saques legítimos.
3. E-mails enviados diretamente pelo VPS expõem o IP real do servidor de origem nos cabeçalhos `Received:`, furando a proteção Anti-DDoS da Cloudflare.

### 4.2 Provedores Transacionais Recomendados e Redundância

Contratar um **provedor SMTP/API dedicado para e-mails transacionais**, **validando explicitamente nos Termos de Uso (AUP)** a aceitação do segmento de jogos online devidamente licenciado:

| Provedor | Papel Sugerido | Vantagens | Pontos de Atenção |
| :--- | :--- | :--- | :--- |
| **Postmark** | Primário (códigos 2FA/saque) | Melhor entregabilidade e latência (< 2s) para e-mails transacionais puros (zero mistura com marketing). | Exige aprovação rigorosa da conta e comprovação do negócio/licença. |
| **AWS SES** | Secundário / Fallback ou Primário | Custo baixíssimo (US$ 0,10 / 1.000 e-mails), IP dedicado opcional, alta confiabilidade. | Saída do Sandbox exige justificativa formal de compliance; monitorar taxa de bounce (< 5%) e reclamações (< 0,1%). |
| **Resend / Mailgun / Brevo** | Alternativa ou Secundário | API moderna e SMTP padrão fáceis de integrar com `nodemailer`; ótimo painel de webhooks de bounce/delivery. | Conferir cláusula de iGaming no plano escolhido e isolar IP/subdomínio de envio. |

### 4.3 Configuração DNS Obrigatória (Subdomínio Isolado)

Nunca envie e-mails transacionais usando o domínio raiz da marca se você também envia newsletters; isole o envio transacional em um subdomínio dedicado (ex.: `no-reply@mail.seudominio.com` ou `seguranca@tx.seudominio.com`):

1. **SPF (`TXT`):** autoriza apenas os servidores do provedor escolhido e termina com `-all` (rejeição estrita), por exemplo:
   `v=spf1 include:_spf.provedor.com -all`
2. **DKIM (`TXT` ou `CNAME`):** chaves de **2048 bits** geradas pelo provedor para assinatura criptográfica de toda mensagem enviada.
3. **DMARC (`TXT` em `_dmarc.seudominio.com`):** iniciar com `v=DMARC1; p=quarantine; rua=mailto:dmarc@seudominio.com; pct=100; adkim=s; aspf=s` e migrar para `p=reject` após 14 dias sem falsos positivos.
4. **Return-Path / Bounce Domain customizado:** `CNAME` dedicado (ex.: `bounce.mail.seudominio.com`) para alinhamento perfeito de DMARC e captura automática de endereços inválidos.
5. **MTA-STS & TLS Reporting:** força entrega criptografada entre servidores de e-mail que suportam TLS.

### 4.4 Evoluções Necessárias no Fluxo de E-mail do Código

Melhorias diretas sobre `backend/src/modules/email/mailer.ts` e `backend/src/modules/auth/email-code.service.ts`:

- **Segredo exclusivo para HMAC:** criar variável `EMAIL_CODE_SECRET` independente de `JWT_SECRET` (se uma chave precisar ser rotacionada, não invalida a outra).
- **Desligar armazenamento de corpo em produção:** manter `EMAIL_KEEP_BODY=false` garantido no boot; nunca gravar códigos de verificação em logs nem em `EmailMessage.body`.
- **Fila assíncrona com retentativa (`BullMQ` + `Redis`):** desacoplar o disparo SMTP da requisição HTTP para que oscilações temporárias de rede não travem workers Node.js; após 2 falhas no provedor primário, acionar automaticamente o **SMTP secundário (fallback)**.
- **E-mails transacionais de segurança faltantes:**
  - Confirmação de saque enviado/confirmado na rede Nano (com link do bloco no explorer).
  - Alerta de login em novo IP / dispositivo.
  - Alerta de tentativa de alteração de endereço na whitelist de saque ou alteração de senha.
- **Proteção contra abuso (Email Bombing / Contas Descartáveis):** bloquear domínios descartáveis conhecidos no `/register`, aplicar Turnstile antes de disparar e-mails públicos e manter teto rígido por IP + domínio de destino.

---

## 5. Dimensionamento de Hardware para 50 Jogadores Simultâneos (e Escala)

### 5.1 Anatomia de Carga para 50 Jogadores Simultâneos

Medindo o consumo real da arquitetura atual em produção:

1. **Conexões WebSocket (Socket.IO):** 50 conexões simultâneas em Node.js consumem menos de **5 MB de RAM** extras e ~20–50 KB/s de banda para broadcast de `casino:live_round`, `jackpot:update` e `wallet:updated`.
2. **Vazão de Apostas e PostgreSQL:** mesmo em rajada intensa (50 usuários apostando 1 vez a cada 1,5–3 segundos, especialmente em *Crash*, *Plinko* e *Slots* turbo), o pico fica entre **15 e 40 apostas/segundo** (~40 a 80 transações/segundo no PostgreSQL).
   - **Gargalo observado:** como `HouseBank (id = 1)` faz `SELECT ... FOR UPDATE` em todas as apostas reais para garantir a reserva de prêmio, as transações reais são serializadas uma por vez. Em PostgreSQL sobre disco **NVMe local** com conexões locais, cada transação curta leva ~2–5 ms (~150–300 TPS reais), portanto **50 jogadores simultâneos cabem com folga em 1 único servidor de aplicação**.
3. **Memória do Site + Banco + Cache:**
   - Next.js 14 (SSR/RSC): ~150–300 MB RAM
   - Backend Node.js 22: ~150–350 MB RAM
   - Redis 7: ~50–150 MB RAM
   - PostgreSQL 16 (`shared_buffers` + conexões): ~1,5–2,5 GB RAM
   - Nginx + SO + monitoramento: ~400 MB RAM
   - **Total Aplicação + Banco:** cerca de **3 a 4 GB em uso típico** (8 GB garante folga para cache de páginas e backups sem swap).
4. **O Componente Mais Pesado — Nó Nano (`nano_node` Rede Principal):**
   - Ao contrário do backend web, **o nó Nano mainnet é intensivo em RAM, IOPS de disco aleatório e tráfego de rede P2P**.
   - Conforme já registrado na homologação (`docs/nano-cashier.md`), a base da rede principal cresce rapidamente durante a sincronização e pode estourar discos compartilhados de 30 GB, causando queda do PostgreSQL caso compartilhem a mesma partição!

### 5.2 Arquitetura e Hardware Recomendados para 50 Jogadores Simultâneos

#### Opção A — Recomendada para Produção: 2 Servidores Isolados (App + Nó Nano Separado)

| Recurso | Servidor 1 — Aplicação, Banco & Proxy | Servidor 2 — Nó Nano Mainnet + PoW |
| :--- | :--- | :--- |
| **Serviços** | Nginx, Next.js 14, Backend Node.js, PostgreSQL 16, Redis 7 | Docker `nanocurrency/nano` (`--network=live`), `nano-work-server` (PoW), Worker de Sweep |
| **Processador (CPU)** | **4 vCPUs** dedicados/alta frequência (AMD EPYC / Intel Xeon) | **4 vCPUs** (idealmente dedicados para validação de votos/blocos e PoW) |
| **Memória RAM** | **8 GB RAM** | **8 GB a 16 GB RAM** (16 GB evita throttling de I/O no LMDB/RocksDB) |
| **Disco** | **80 a 100 GB NVMe SSD** (SO, builds, Postgres, WAL e snapshots locais) | **250 a 400 GB NVMe SSD dedicado** (alta IOPS para ledger mainnet; usar poda `enable_pruning` se desejar conter crescimento futuro) |
| **Rede / Banda** | **1 Gbps** / >= **2 TB/mês** | **1 Gbps** / **5 a 10 TB/mês** (ou tráfego ilimitado; nó P2P consome banda contínua) |
| **Rede Privada** | Túnel WireGuard (`10.8.0.2`) | Túnel WireGuard (`10.8.0.3`, RPC `:7076` vinculado apenas ao IP WireGuard) |
| **Custo Estimado** | ~US$ 10–24/mês (Hetzner / Vultr / Netcup / OVH) | ~US$ 20–45/mês (VPS NVMe ou dedicado de entrada) |

#### Opção B — MVP Consolidado em 1 Servidor (com Volume Separado Obrigatório)

Se optar por começar com um único host físico/VPS antes da separação completa:
- **CPU:** **6 a 8 vCPUs** (para que picos de sincronização P2P ou PoW do Nano não atrasem a latência das jogadas nem o tick do Crash).
- **RAM:** **16 GB RAM** (mínimo seguro para PostgreSQL + Redis + Node + LMDB/RocksDB sem `OOM killer`).
- **Armazenamento (CRÍTICO — 2 volumes distintos):**
  - Volume 1 (Sistema + PostgreSQL + Redis + App): **80 GB NVMe**
  - Volume 2 (Montado em `/var/lib/nano-live` exclusivamente): **250 a 300 GB NVMe dedicado** — garante que, mesmo se a base do nó encher 100%, o PostgreSQL e o Linux nunca travem nem corrompam transações.

### 5.3 Tabela de Escala: 50 vs. 200 vs. 500+ Jogadores Simultâneos

| Métrica / Recurso | 50 Simultâneos (Atual Alvo) | 200 Simultâneos | 500+ Simultâneos |
| :--- | :--- | :--- | :--- |
| **Picos de apostas/s** | 15 – 40 req/s | 60 – 140 req/s | 180 – 450+ req/s |
| **Servidor App / API** | 4 vCPU, 8 GB RAM, 80–100 GB NVMe (1 nó) | 8 vCPU, 16 GB RAM, 160 GB NVMe | Load Balancer + 2–4 instâncias Node (Redis adapter no Socket.IO) |
| **PostgreSQL** | No mesmo host do App (NVMe) | Host dedicado: 8 vCPU, 32 GB RAM, NVMe RAID-10 | Host dedicado 16 vCPU + réplica de leitura para histórico/ranking/admin |
| **Contenção `HouseBank`** | Sem gargalo (~200–300 TPS max) | Próximo do limite em rajadas; reduzir escopo do lock na TX | **Sharding da Banca** ou **Batching / Pre-allocation buckets** em memória transacional para remover lock único por aposta |
| **Nó Nano Mainnet** | 4 vCPU, 8–16 GB RAM, 250–400 GB NVMe | 8 vCPU, 16–32 GB RAM, 500 GB NVMe + PoW externo GPU | Nós redundantes (Primary + Standby) + serviço PoW em GPU |
| **Largura de banda total** | 5 – 10 TB/mês | 10 – 20 TB/mês | Tráfego ilimitado + Cloudflare Pro/Business |

---

## 6. Jurisdição, Licenciamento, Domínio e Servidor

> **Aviso importante de conformidade:** Esta seção apresenta uma análise estratégica e técnica realista baseada na legislação pública aplicável. Ela **não substitui parecer jurídico formal** de advogado especializado em iGaming e direito tributário antes da abertura ao público.

### 6.1 Realidade Jurídica sobre o Brasil ("Evitar Leis do Brasil")

Existe um mito comum de que basta registrar o domínio no exterior e hospedar o servidor em outro país para operar no Brasil fora do alcance da lei brasileira. **Na prática e na legislação brasileira, isso não protege um operador residente nem impede bloqueios:**

1. **Critério da territorialidade pelo mercado-alvo e residência do jogador (Lei nº 14.790/2023 e Portarias da SPA/MF):** a regulamentação de apostas de quota fixa e jogos online no Brasil aplica-se a qualquer plataforma que **oferte ou aceite jogadores localizados no Brasil**, independentemente de onde esteja o servidor ou o domínio.
2. **Proibição de criptoativos na rota regulada brasileira:** as diretrizes oficiais da Secretaria de Prêmios e Apostas do Ministério da Fazenda (SPA/MF) para operadores licenciados no Brasil permitem exclusivamente meios de pagamento autorizados pelo Banco Central (como PIX/TED em BRL a partir de contas bancárias identificadas do próprio titular) e **vedam depósitos em criptoativos** nas operações reguladas sob a lei nacional.
3. **Bloqueio de infraestrutura e consequências para operadores residentes:**
   - Domínios não autorizados direcionados ao público brasileiro sofrem **bloqueio direto pelas operadoras de telecomunicações/DNS no Brasil por ordem da Anatel/SPA**, além de bloqueio em provedores de pagamento e publicidade.
   - Sócios ou administradores **residentes no Brasil** que operem cassino não licenciado para o mercado local ou recebam valores sem estrutura jurídica/fiscal legítima ficam expostos a riscos penais (contravenção/exploração ilegal de jogos, crimes contra o sistema financeiro/tributário e acusações de lavagem de dinheiro se não houver KYC/AML) e bloqueio patrimonial local.

**Conclusão objetiva:** não se deve tentar "burlar" a legislação operando clandestinamente para residentes no Brasil a partir de um servidor estrangeiro. A estratégia segura e sustentável exige seguir **um dos dois caminhos lícitos abaixo**.

### 6.2 Os Dois Caminhos Legítimos de Operação

#### Caminho A — Operação Internacional de Cassino Cripto (Recomendado para o modelo XNO)

Você estrutura o negócio como um **operador internacional licenciado focado em criptoativos**, atuando exclusivamente nas jurisdições onde o serviço é permitido pela licença obtida e **bloqueando geograficamente mercados restritos** (incluindo Brasil, Estados Unidos, Reino Unido, França, Países Baixos, Austrália, países sancionados pela OFAC/ONU, entre outros conforme orientação jurídica da licença).

| Jurisdição de Licença | Custo Inicial (Setup + Licença Ano 1) | Prazo Médio | Cripto Permitido? | Observações Reais |
| :--- | :--- | :--- | :--- | :--- |
| **Curaçao (CGA sob LOK)** | ~US$ 25.000 – US$ 55.000 (inclui empresa local, conformidade, diretores e taxas) | 2 a 4 meses | **Sim** (muito usada por cassinos cripto globais) | Reforma recente (LOK) exige presença local real, compliance AML e auditoria RNG formal; encerrou as antigas "sublicenças fáceis". |
| **Anjouan (Comores) / Tobique** | ~US$ 18.000 – US$ 32.000 | 3 a 6 semanas | **Sim** | Entrada rápida e menor custo para MVP internacional; porém possui menor aceitação em bancos, PSPs fiat e alguns estúdios/afiliados tier-1. |
| **Ilha de Man (GSC)** | ~US$ 60.000 – US$ 120.000+ | 4 a 6 meses | **Sim** (sob regras rígidas de custódia) | Altíssimo prestígio internacional; exige capital robusto, contas segregadas e presença administrativa na ilha. |
| **Malta (MGA)** | ~US$ 80.000 – US$ 150.000+ | 6 a 12 meses | Restrito / sandbox rigoroso | Padrão ouro europeu, mas caro e lento para um MVP inicial em XNO puro. |

*Requisitos indispensáveis para operar no Caminho A:*
- Constituição de **empresa operadora na jurisdição compatível** com a licença (ex.: Curaçao, Costa Rica, Chipre como holding de pagamento quando aplicável, sob orientação tributária internacional).
- Implementação técnica de **Geo-Blocking na borda (Cloudflare WAF)** e no **Backend**, mais verificação **KYC/AML e idade (+18)** antes de liberar saques/contas acima dos limiares de risco.

#### Caminho B — Atuação Regulada no Brasil ou Licenciamento B2B de Software

Caso seu foco seja comercializar o produto diretamente para o mercado brasileiro ou reduzir drasticamente o CAPEX regulatório inicial:
1. **Fornecedor B2B de Tecnologia (Software Licensing):** licenciar o código/motor do **xCyber MatriX Casino** em modelo *White-Label* ou *SaaS B2B* (taxa de setup + % de GGR ou mensalidade fixa) para operadores já licenciados internacionalmente ou no Brasil (neste último caso, adaptando o módulo de caixa do Nano para **PIX/BRL via PSP homologado** e submetendo os RNGs à certificação exigida pela SPA/MF).
2. **Cassino Social / Free-to-Play:** operar o site em modo puramente recreativo (`DEMO` / fichas virtuais sem qualquer resgate financeiro em XNO ou dinheiro), comercializando apenas cosméticos ou pacotes sem prêmio conversível.

### 6.3 Onde Hospedar Servidor e Registrar Domínio (para Operação Internacional Licenciada)

Para uma operação internacional devidamente licenciada (Caminho A):

| Item | Melhores Países / Fornecedores | Por que escolher | Cuidados |
| :--- | :--- | :--- | :--- |
| **Data Center / VPS App + Nano** | **Países Baixos (Amsterdã)**, **Alemanha (Frankfurt)**, **Finlândia (Helsinque)**, **Suíça** ou **Malta / Ilha de Man**.<br/>Provedores: **Leaseweb**, **OVHcloud**, **Vultr**, **Hetzner** (conferir AUP), **AWS/GCP** (região EU). | Conectividade de baixa latência para Europa/Américas/Ásia, estabilidade jurídica de proteção de dados (GDPR), alta capacidade NVMe e tolerância clara a jogos online **mediante apresentação da licença válida**. | **Hetzner** e **AWS** podem suspender contas caso haja denúncia sem comprovação de licença ou violação de AUP; tenha sempre a cópia da licença e contato de compliance prontos e backup offsite em outro provedor. |
| **CDN / WAF / Anti-DDoS** | **Cloudflare** (em frente ao Nginx). | Oculta o IP real do servidor, mitiga DDoS, executa **Geo-Blocking na borda** (antes mesmo de chegar à VPS) e aplica WAF contra bots. | Nunca deixe subdomínios (`direct`, `mail`, `ftp`, `node`) expostos sem proxy se apontarem para o mesmo IP. |
| **Domínio e Registrador** | **TLDs neutros:** `.com`, `.io`, `.gg`, `.bet`, `.casino` (evitar `.com.br` para operação cripto internacional).<br/>**Registradores:** Cloudflare Registrar, Porkbun, Gandi ou Namecheap (com proteção WHOIS). | Alta portabilidade e proteção contra sequestro de DNS. | Registrar em nome da **entidade jurídica licenciada**, ativar **Registrar Lock**, **DNSSEC** e **2FA por chave física (FIDO2/YubiKey)** na conta do registrador. |

---

## 7. Plano de Negócio Completo (Business Plan)

### 7.1 Proposta de Valor e Diferenciais Competitivos

1. **Motores 100% próprios (`0%` de taxa de agregador):** cassinos tradicionais pagam de **10% a 18% do GGR** em royalties para provedores externos de slots e jogos de mesa. No xCyber MatriX, os 6 jogos são propriedade da casa, elevando drasticamente a margem líquida.
2. **Liquidação instantânea sem taxas em Nano (XNO):** depósitos confirmam em ~1 segundo sem taxa de rede (*feeless / taxa zero*), eliminando chargebacks de cartão e custos de intermediários.
3. **Cockpit FullHD e identidade estética forte:** todos os 6 jogos abrem inteiros na tela FullHD sem rolagem, com roleta vetorial em alta definição e som sintetizado sem assets pesados, reduzindo custo de banda e melhorando conversão em dispositivos desktop e mobile.
4. **Risco matematicamente limitado (`HouseBank`):** ao contrário de plataformas sem trava de reserva, o servidor garante por transação que a banca nunca entra em insolvência por uma única aposta desproporcional.

### 7.2 Revisão Crítica da Economia do Jogo: Margem de 40% vs. Mercado

> **Alerta estratégico fundamental do plano:** na v8.0, `backend/src/config/winRates.ts` define como padrão `winRates = 60%`, o que equivale a **40% de margem da casa** em praticamente todos os jogos (por exemplo, fazer o Preto na Roleta pagar só 28,8% das vezes em vez de 48,65%).

Por que **manter 40% de margem em produção destrói o negócio**:
1. **Churn imediato e reputação:** jogadores de cripto percebem rapidamente quando a Roleta ou o Blackjack pagam quase metade do esperado estatisticamente. Em comunidades cripto (Reddit, Discord, Telegram, X/Nano), uma única acusação comprovada de "roleta adulterada" destrói a marca permanentemente.
2. **Conflito com Provably Fair:** um cassino cripto só conquista confiança orgânica quando o jogador pode verificar matematicamente que os números saíram de `HMAC-SHA256(serverSeed, clientSeed, nonce)` com distribuição justa.
3. **Incompatibilidade regulatória:** nenhuma certificadora RNG ou órgão licenciador sério (Curaçao LOK, MGA, Ilha de Man) aprova jogos onde as probabilidades declaradas ao jogador divergem da probabilidade real sorteada.

**Recomendação de Negócio (Modelo Sustentável de Alto Giro):**
- Manter os **sliders de `winRates` (em 60% ou outro valor) estritamente para simulações internas/testes**, ou configurá-los em **100% (probabilidades reais honestas)** em produção pública.
- Lucrar pela **vantagem natural da casa (House Edge transparente de 1% a 5%) multiplicada pelo volume de giro (*turnover*) e retenção**, exatamente como operam os maiores cassinos cripto do mundo (Stake, BC.Game, Rollbit):
  - **Roleta Europeia:** House Edge natural de **2,70%** (RTP **97,30%**).
  - **Roleta Americana:** House Edge natural de **5,26%** (RTP **94,74%**).
  - **Mines / Crash / Plinko:** House Edge configurado de **2,0% a 3,5%** no motor matemático honesto (RTP **96,5% a 98,0%**).
  - **Caça-níqueis:** calibrar todas as 6 máquinas entre **RTP 94,0% e 96,5%** (corrigindo *Red Pill* de 46,2% e *Matrix Code* de 50,6%).
  - **Blended House Edge médio da plataforma:** **~3,5% sobre o volume total apostado**.

### 7.3 Capitalização da Banca (`HouseBank`) vs. Limites de Aposta

Usando a fórmula já implementada em `docs/banca.md` (`limite por rodada = saldo livre × 25%`):

| Capital Inicial da Banca | Saldo Livre (`prizePool`) | Limite por Rodada (25%) | Aposta Máx. Roleta Pleno (36×) | Aposta Máx. Morpheus (500×) | Adequação Comercial |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **100 XNO** | 100.000 MXC | 25.000 MXC | **714 MXC (0,71 XNO)** | **50 MXC (0,05 XNO)** | Apenas **Soft Launch / Micro-stakes**; jogadores médios baterão no `BANK_LIMIT`. |
| **1.000 XNO** | 1.000.000 MXC | 250.000 MXC | **7.142 MXC (7,14 XNO)** | **501 MXC (0,50 XNO)** | Bom nível inicial para **50 jogadores simultâneos** casuais/médios. |
| **5.000 XNO** | 5.000.000 MXC | 1.250.000 MXC | **35.714 MXC (35,7 XNO)** | **2.505 MXC (2,50 XNO)** | Operação madura confortável para atrair jogadores médios e *high rollers* leves. |

### 7.4 Projeções Financeiras Mensais (Cenário com ~50 Jogadores Simultâneos)

Premissas baseadas em operação internacional honesta com **House Edge médio ponderado (blended) de 3,5%**:
- 50 jogadores simultâneos médios ao longo do dia equivalem tipicamente a **400 – 800 DAU** (usuários ativos diários) e **2.500 – 6.000 MAU** (usuários ativos no mês), dependendo de retenção.
- Supondo giro médio (*wager/turnover*) realista por usuário ativo mensal no segmento cripto:

| Cenário Mensal | Usuários Depositantes Ativos (Mês) | Volume Total Apostado (Turnover) | GGR Bruto (~3,5% House Edge) | Comissões Afiliados + Bônus (~30% GGR) | NGR Líquido Antes de Infra/Licença |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Conservador (Soft Launch)** | 250 jogadores | **40.000 XNO** (160 XNO/jogador) | **1.400 XNO** | 420 XNO | **980 XNO/mês** |
| **Base (Meta 50 Simultâneos)** | 700 jogadores | **150.000 XNO** (~214 XNO/jogador) | **5.250 XNO** | 1.575 XNO | **3.675 XNO/mês** |
| **Otimista (Tração Orgânica)** | 1.800 jogadores | **450.000 XNO** (250 XNO/jogador) | **15.750 XNO** | 4.725 XNO | **11.025 XNO/mês** |

*(Observação sobre `HouseBank.retainPercent = 40%`: mantendo retenção contábil de 40% sobre o lucro líquido positivo para cobrir OPEX/retirada dos sócios, 60% do lucro permanece capitalizando automaticamente o `prizePool`, aumentando os limites máximos de aposta de todas as mesas mês a mês sem novos aportes dos sócios.)*

### 7.5 Estrutura Estimada de Custos (CAPEX e OPEX)

| Categoria | Descrição | Caminho A — Operador Internacional (Curaçao/Anjouan) | Alternativa B2B / Licenciamento Software |
| :--- | :--- | :--- | :--- |
| **CAPEX Jurídico & Licença** | Abertura empresa + licença + certificação RNG básica + termos jurídicos | **US$ 20.000 – US$ 50.000** (único / anual inicial) | **US$ 2.000 – US$ 6.000** (contratos B2B e PI) |
| **CAPEX Capital de Banca (`prizePool`)** | Liquidez inicial XNO (Hot + Cold Wallet) | **1.000 – 5.000 XNO** (capital próprio em tesouraria) | Responsabilidade do operador contratante |
| **OPEX Infraestrutura & Ferramentas** | 2 Servidores NVMe + Cloudflare Pro + Storage S3/R2 + SMTP + Monitoramento | **US$ 80 – US$ 220/mês** | **US$ 50 – US$ 150/mês** (ambiente demo/staging) |
| **OPEX Compliance, Contábil & Licença** | Renovação mensal/anual, agente local, KYC por verificação, contabilidade | **US$ 1.500 – US$ 3.500/mês** | Contabilidade local simples (US$ 150–400/mês) |
| **Aquisição / Marketing** | Afiliados (25–35% NGR RevShare — custo variável) + criadores cripto | Variável sobre NGR + US$ 500–2.000/mês inicial | Venda direta B2B / parcerias White-Label |

### 7.6 Estratégia de Aquisição (Go-to-Market) e Retenção

1. **Funil Demo → Real sem atrito:** visitante entra direto no lobby, joga nos 6 jogos FullHD com `10.000 MXC` demo em segundos; após confirmar e-mail, ganha acesso imediato ao endereço único de depósito em XNO.
2. **Comunidade Nano (XNO) como ponta de lança:** fóruns, Reddit (`r/nanocurrency`), Discord e influenciadores de Nano buscam utilidade real com taxa zero (*feeless / taxa zero*); oferecer **torneios semanais** e micro-apostas sem taxa cria tração orgânica sem CAC inflado.
3. **Motor de retenção dentro da margem:** financiar **Corridas Semanais no Ranking**, **Missões Diárias** e **Rakeback VIP (5% a 15% do house edge)** exclusivamente usando parte da conta de lucro retido (`retained`) ou reserva específica de marketing — jamais pagando bônus a partir do `prizePool`.
4. **Expansão Multi-Moeda (Wave 5):** após consolidar XNO, plugar um segundo adaptador de caixa para **USDC/USDT (Polygon e Solana)** mantendo o mesmo modelo de livro-razão em centavos, multiplicando o mercado endereçável em 10x+.

### 7.7 Matriz de Riscos e Mitigação

| Risco | Probabilidade | Severidade | Mitigação Direta |
| :--- | :--- | :--- | :--- |
| **Invasão de servidor / roubo de Hot Wallet** | Média | Crítica | 85–95% dos XNO em Cold Wallet offline; Tier 2/3 com aprovação humana + TOTP; 2 servidores isolados via WireGuard; sem seed no código/disco web. |
| **Bloqueio de domínio / ação regulatória** | Alta (se operar sem licença/geo-block) | Crítica | Licenciamento internacional formal + Geo-Blocking na Cloudflare e Backend + bloqueio estrito de mercados vedados + advogado iGaming. |
| **Esgotamento ou fraude de saldo (`SHORTFALL`)** | Baixa | Alta | Trava `SELECT ... FOR UPDATE`, reserva prévia na `HouseBank`, reconciliação 15/15min com Circuit Breaker e testes de carga automatizados. |
| **Queda de entrega SMTP (códigos não chegam)** | Média | Alta | Domínio isolado com SPF/DKIM/DMARC, provedor transacional aprovado (Postmark/SES) + fallback secundário via fila BullMQ. |
| **Oscilação brusca do preço do XNO** | Alta | Média | Manter passivo real em XNO lastreado 1:1 em XNO; converter mensalmente parte do lucro retido (`retained`) para stablecoins visando pagar OPEX em USD/EUR. |
| **Churn por percepção de manipulação (`winRates`)** | Alta (se manter 60%) | Alta | Operar em produção com probabilidades naturais transparentes + Provably Fair verificável em 100% dos 6 jogos + ajuste de Red Pill/Matrix Code. |

---

## 8. Propostas de Melhorias Priorizadas

| Prioridade | Frente | Melhoria Proposta | Benefício Principal |
| :--- | :--- | :--- | :--- |
| **P0** | Segurança | Remover `backend/.env` do Git, trocar segredos e proibir boot inseguro em produção. | Elimina risco de exposição de segredos e painel aberto. |
| **P0** | Segurança | Migrar autenticação de `localStorage` para cookies `HttpOnly` + CSRF + CSP rigorosa + `zod`. | Bloqueia roubo de sessão via XSS e entrada malformada. |
| **P0** | Tesouraria | Arquitetura Hot Wallet / Cold Wallet + Sweep Worker + Tiers 1/2/3 de saque + remoção de `wallet-seed.txt`. | Permite saques de lucros de ganhadores e limita perda em incidentes. |
| **P0** | Infra/Nano | Isolar Nó Nano em servidor/volume NVMe próprio + PoW dedicado + reconciliação por cursor + circuit breaker. | Impede disco cheio, quedas do banco e envio descontrolado. |
| **P0** | Compliance | Implementar limites de depósito/perda, autoexclusão, KYC/AML por faixa, Geo-Blocking e aceite de Termos (+18). | Pré-requisito para licenciamento e operação legal segura. |
| **P1** | E-mail/Auth | Fila BullMQ para SMTP com fallback, TOTP 2FA, Turnstile anti-bot, whitelist de saque (24h) e alertas de login/saque. | Garante entregabilidade dos códigos e proteção contra invasão de conta. |
| **P1** | Jogos/Confiança | Provably Fair determinístico por par de sementes (client + server + nonce) nos **6 jogos** + corrigir RTP de Red Pill/Matrix Code + retornar `winRates` ao modelo justo em produção. | Credibilidade auditável junto a jogadores e licenciadores. |
| **P1** | Engenharia | Persistir mãos de Blackjack em `GameSession.state`, usar Redis Pub/Sub para bloqueios em tempo real, remover `modules/webhooks` e unificar `/admin.html` em `/admin`. | Permite múltiplas réplicas Node.js e elimina arquivo estático fora do build. |
| **P1** | Observabilidade | Prometheus/Grafana + alertas em Telegram/Slack/PagerDuty (sync Nano, divergência contábil, disco > 80%, fila de saque, taxa de erro SMTP). | Detecção rápida de incidentes antes de afetar jogadores. |
| **P2** | Crescimento | Adaptador de pagamentos **USDC/USDT**, corridas semanais no ranking, rakeback VIP pago do lucro retido, apostas automáticas, i18n (EN/ES) e página pública de verificação da rodada. | Aumenta conversão, retenção e mercado internacional. |

---

## 9. Waves de Implementação (Wave 0 a Wave 5)

### Wave 0 — Higiene de Segurança, Autenticação Web e Persistência Base
- **Objetivo:** fechar brechas de desenvolvimento presentes no repositório antes de qualquer exposição pública ou carga multi-processo.
- **Entregas principais:**
  - Retirar `backend/.env` e arquivos `.zip` antigos do versionamento Git; atualizar `.env.example` e rotacionar todos os segredos.
  - Implementar guardas de boot em `backend/src/main.ts` que abortam inicialização com `NODE_ENV=production` se `TEMP_ADMIN_NO_AUTH=true`, `NANO_ALLOW_HTTP_LIVE=true` ou `EMAIL_KEEP_BODY=true`.
  - Migrar JWT de `localStorage` (`frontend/src/lib/api.ts`, `store.ts`) para cookies `HttpOnly; Secure; SameSite=Lax` com Access Token curto (15 min), Refresh Token rotativo e proteção CSRF.
  - Ativar CSP estrita baseada em `nonce` no `helmet` e no Next.js; aplicar validação com `zod` em todas as rotas de API.
  - Mover estado ativo do Blackjack (`BlackjackTable` / `blackjack.router.ts`) de memória para `GameSession.state` e sincronizar `accountState` via Redis Pub/Sub.
  - Remover `backend/src/modules/webhooks/` legado e a tabela obsoleta `CryptoInvoice`.
- **Dependências:** nenhuma (primeira Wave obrigatória).
- **Esforço estimado:** **1,5 a 2 semanas**.
- **Critério de conclusão (DoD):** boot falha automaticamente com variáveis inseguras; autenticação funciona sem `localStorage`; nenhum segredo no histórico novo; Blackjack retoma mão após `pm2 restart`; CSP sem violações no console do navegador.

### Wave 1 — SMTP Transacional em Produção, Filas, 2FA TOTP e Anti-Bot
- **Objetivo:** garantir entrega confiável (< 5s) dos códigos de cadastro, recuperação e cashout em caixa de entrada e proteger todas as contas contra brute-force e roubo de sessão.
- **Entregas principais:**
  - Configurar provedor SMTP primário + fallback com subdomínio isolado (`SPF -all`, `DKIM 2048-bit`, `DMARC p=reject`, Return-Path customizado).
  - Separar `EMAIL_CODE_SECRET` de `JWT_SECRET` em `email-code.service.ts`; garantir `EMAIL_KEEP_BODY=false`.
  - Migrar envio de `mailer.ts` para fila assíncrona no Redis (`BullMQ`) com retry exponencial e failover automático entre provedores.
  - Adicionar 2FA **TOTP** obrigatório para administradores e opcional/por limite de saque para jogadores.
  - Integrar **Cloudflare Turnstile** nas rotas `/register`, `/login` e `/password/forgot`, além de bloqueio de e-mails descartáveis.
  - Implementar e-mails automáticos de alerta de login em dispositivo novo, alteração de senha e confirmação de saque realizado.
- **Dependências:** Wave 0 + domínio próprio registrado.
- **Esforço estimado:** **1 a 2 semanas**.
- **Critério de conclusão (DoD):** testes em Gmail, Outlook e ProtonMail com nota máxima em `SPF`/`DKIM`/`DMARC`; fallback SMTP simulado com entrega garantida; admin sem TOTP bloqueado de operar banca e usuários.

### Wave 2 — Tesouraria e Carteira Nano (XNO) de Produção
- **Objetivo:** substituir a custódia por endereço individual pelo modelo completo Hot/Cold Wallet, varredura automatizada, aprovação em tiers e reconciliação contínua.
- **Entregas principais:**
  - Criar modelo **Hot Wallet única** para saques + documentação/procedimento de **Cold Wallet offline**; remover geração/gravação de `wallet-seed.txt` no servidor.
  - Implementar **Sweep Worker** separado varrendo depósitos confirmados para a Hot Wallet com otimização de PoW via `nano-work-server` dedicado.
  - Substituir leitura integral de `account_history` por indexação por WebSocket do nó + cursor persistido por conta no PostgreSQL.
  - Implementar fila `NanoWithdrawal` em **3 Tiers** (automático, revisão de 1 admin com TOTP, dupla aprovação/Cold refill) + **Withdrawal Whitelist** com quarentena de 24h.
  - Criar cron/worker de **reconciliação automática a cada 15 minutos** comparando saldo on-chain com `PostgreSQL (realBalance + HouseBank)` e **Circuit Breaker** automático em caso de divergência.
  - Remover ajuste manual irrestrito de saldo real em 1 clique no painel, exigindo motivo tipado + segunda autorização / vínculo de depósito.
- **Dependências:** Waves 0 e 1 + servidor isolado de nó Nano disponível.
- **Esforço estimado:** **2 a 3 semanas**.
- **Critério de conclusão (DoD):** jogador que ganha mais que o valor depositado saca automaticamente na rede `dev`/testnet a partir da Hot Wallet; `wallet-seed.txt` inexistente no host; reconciliação acusa divergência proposital em teste e aciona Circuit Breaker em até 60s.

### Wave 3 — Compliance, Jogo Responsável, Provably Fair Universal e Calibração de RTP
- **Objetivo:** preparar produto e regras matemáticas para auditoria regulatória e confiança máxima dos jogadores.
- **Entregas principais:**
  - Implementar **Geo-Blocking** duplo (Cloudflare + middleware backend) com lista configurável de jurisdições restritas.
  - Criar módulo de **Jogo Responsável** server-side: limites diário/semanal/mensal de depósito e perda, pausa temporária (*cool-off*), autoexclusão permanente, lembrete de sessão e exportação de extrato CSV.
  - Fluxo de **Verificação de Idade (+18), Aceite Versionado de Termos e KYC/AML escalonado** por volume de depósito/saque acumulado (integração com provedor de KYC ou revisão documental cifrada).
  - Unificar sistema **Provably Fair** (`serverSeed` + `clientSeed` + `nonce` rotacionáveis com verificador independente estático) para gerar determinísticamente os resultados de **todos os 6 jogos** (incluindo Roleta, Blackjack, Plinko e Caça-níqueis).
  - Calibrar *Red Pill* e *Matrix Code* para RTP competitivo (~94–96%) e configurar operação pública com probabilidades naturais transparentes + relatório público de RTP observado vs. teórico.
- **Dependências:** Waves 0 a 2 + definição jurídica da jurisdição de licença.
- **Esforço estimado:** **2 a 3 semanas**.
- **Critério de conclusão (DoD):** todos os 6 jogos têm rodada 100% reproduzível no verificador independente offline a partir das sementes reveladas; jogador autoexcluído ou em jurisdição bloqueada não consegue apostar nem depositar; suite `measure_returns.ts` valida RTP entre 94% e 99%.

### Wave 4 — Infraestrutura de Produção (2 Servidores), Observabilidade e Painel Unificado
- **Objetivo:** colocar em pé o ambiente resiliente dimensionado para 50+ jogadores simultâneos, com monitoramento ativo, backups testados e gestão unificada.
- **Entregas principais:**
  - Provisionar **Servidor 1 (App + PG + Redis + Nginx TLS 1.3)** e **Servidor 2 (Nó Nano NVMe dedicado + PoW)** interligados exclusivamente por **WireGuard**, atrás da **Cloudflare**.
  - Implantar backup 3-2-1 com **WAL Archiving PITR (`pgBackRest`/`wal-g`)** criptografado em object storage imutável offsite.
  - Absorver 100% do `admin.html` para `/admin` no Next.js com acesso restrito via VPN + ADMIN + TOTP, removendo `frontend/public/admin.html`.
  - Implementar modo manutenção granular (global ou por mesa/jogo), monitoramento com **Prometheus + Grafana** e alertas críticos (Telegram/Slack/PagerDuty para sync do nó, fila de saques, saldo livre da banca, disco > 80% e falhas SMTP).
  - Pipeline de CI/CD automatizado rodando `tsc`, testes unitários dos motores, suítes `accounts/e2e`, `bank/e2e`, `nano-cashier/e2e`, testes Playwright em desktop/mobile e `npm audit`.
- **Dependências:** Waves 0 a 3.
- **Esforço estimado:** **2 semanas**.
- **Critério de conclusão (DoD):** teste de carga k6/Artillery sustentando **50+ jogadores simultâneos** (p95 de aposta < 120 ms, zero erro de banco, zero falha de reconciliação); simulação completa de restauração de backup + failover de e-mail concluída e documentada.

### Wave 5 — Crescimento, Retenção e Expansão Multi-Moeda
- **Objetivo:** escalar receita líquida (NGR) e retenção de jogadores sobre uma base segura e auditada.
- **Entregas principais:**
  - Adaptador adicional de tesouraria para **USDC e USDT** (Polygon / Solana) compartilhando o mesmo livro-razão em centavos e controles em tiers.
  - **Corridas Semanais** automatizadas sobre o ranking + **Missões Diárias** e **Sistema VIP / Rakeback** financiados estritamente pela parcela alocada do `retained`.
  - Apostas automáticas avançadas (Stop Win / Stop Loss / estratégias configuráveis no frontend), modo anônimo configurável, sincronização de favoritas na conta e i18n completo (**Inglês** e **Espanhol**).
  - Sistema de **Afiliados com link rastreável e painel próprio de RevShare** + **2 novos jogos proprietários** (ex.: *Dados/Dice* e *Limbo*) reaproveitando o motor e `HouseBank`.
- **Dependências:** Go-Live estável após Waves 0–4.
- **Esforço estimado:** **Contínuo (sprints de 2 semanas por módulo)**.
- **Critério de conclusão (DoD):** novas moedas e programas de fidelidade auditados financeiramente sem impacto no `prizePool`; conversões e retenção medidas por coorte.

---

## 10. Passo a Passo Operacional até o Go-Live

Ordem prática de execução do início ao lançamento público:

1. **Decisão jurídica e societária (Semana 1–2):** contratar assessoria jurídica especializada em iGaming para definir o Caminho A (licença internacional + Geo-Blocking) ou B (B2B/parceria local), abrir a entidade jurídica e registrar o domínio neutro em nome dela.
2. **Wave 0 e Wave 1 no código (Semana 2–4):** fechar segurança web (`HttpOnly`, CSRF, CSP, `zod`, remover `.env` do Git, persistir Blackjack no banco), ativar TOTP 2FA e configurar o provedor SMTP transacional + registros DNS (`SPF`, `DKIM`, `DMARC`, subdomínio isolado). Validar entregabilidade de 100% nos principais webmails.
3. **Provisionamento da Infraestrutura de 2 Servidores (Semana 4–5):** subir Servidor 1 (4 vCPU / 8 GB / NVMe) e Servidor 2 (4 vCPU / 8–16 GB / 250–400 GB NVMe), fechar túnel WireGuard, ativar Cloudflare WAF + Origin Pull, configurar WAL archiving PITR e testar restauração em um banco limpo.
4. **Sincronização do Nó Nano e Wave 2 (Semana 5–7):** sincronizar o nó Nano na mainnet no disco NVMe dedicado, gerar a **Cold Wallet offline** (backup metálico/offsite), criar a **Hot Wallet** operacional e validar depósito → Sweep Worker → saque Tier 1/2/3 + reconciliação de 15 minutos em rede de teste e depois com microvalores reais.
5. **Wave 3 — Compliance e Provably Fair (Semana 7–9):** ativar Geo-Blocking, KYC/AML por faixa, ferramentas de jogo responsável, Termos & Política de Privacidade elaborados por advogado e Provably Fair em todos os 6 jogos com ajuste honesto de RTP.
6. **Wave 4 — Teste de Carga e Ensaio de Desastre (Semana 9–10):** rodar simulação automatizada com **50 a 100 bots simultâneos** apostando em saldo real em ambiente staging espelhado, medir latência/locks do PostgreSQL, testar queda forçada do processo durante mão de Blackjack/Crash e conferir alertas no Prometheus/Grafana.
7. **Capitalização e Soft Launch Fechado (Semana 10–11):** aportar banca inicial em XNO (`100–500 XNO` na Hot/Cold conforme fase), abrir para 20–50 beta testers convidados com saques auditados manualmente por 7 a 14 dias.
8. **Go-Live Público + Início da Wave 5 (Semana 12+):** ampliar limites conforme crescimento orgânico da banca (`1.000–5.000 XNO`), lançar campanhas de comunidade Nano e afiliados, e iniciar entregas incrementais de retenção e multi-cripto.
