# Roteiro

O que falta fazer, em ordem de prioridade. Reúne as propostas ainda abertas da versão 6.0, o que apareceu na 7.0/8.0 e os itens levantados na revisão de produção. Para o **plano estratégico e operacional completo** (tesouraria Hot/Cold, segurança Web/Auth, SMTP, hardware para 50+ simultâneos, análise jurídica/domínio, plano de negócio e **Waves 0 a 5**), consulte o [Plano Mestre (`plano.md`)](../plano.md). O que já foi entregue está no [CHANGELOG](../CHANGELOG.md); os planos antigos, em [historico/](historico/).

Esforço: **P** até dois dias, **M** até duas semanas, **G** mais que isso. A coluna "Origem / Wave" indica a origem ou a Wave correspondente em [plano.md](../plano.md).

## 1. Antes de abrir apostas reais ao público

Estes itens são riscos de dinheiro, de segurança ou legais. Nenhum é opcional para operar com valores de terceiros.

| Item | Por quê | Esforço | Origem / Wave |
| :--- | :--- | :--- | :--- |
| **Tesouraria em XNO: Hot/Cold Wallet, sweep e saque em tiers** | Hoje o saque sai do endereço Nano da própria conta. Quem ganha mais do que depositou não saca até envio manual, e falta separação Hot (5–15%) / Cold (85–95%) com aprovação por valor. Ver [nano-cashier.md](nano-cashier.md#onde-ficam-os-xno) e [plano.md](../plano.md#2-produção-da-carteira-e-tesouraria-nano-xno). | G | Wave 2 |
| **Conciliação on-chain vs. PostgreSQL + Circuit Breaker** | A banca é contábil, em MXC. Precisa conferir automaticamente (15/15 min) se `Hot + Cold + não varrido` cobre `realBalance + prizePool + jackpotPot + retained`, travando saques se divergir. | M | Wave 2 |
| **Remover `wallet-seed.txt` em disco e acesso HTTP à seed** | `temp-admin.router.ts` grava seed em texto puro no disco; em produção o backup da seed deve ser 100% offline/fora do datacenter. | P | Wave 2 |
| **Migrar JWT do `localStorage` para cookies `HttpOnly` + CSRF + CSP + `zod`** | Evita sequestro de sessão por XSS, habilita `Content-Security-Policy` estrita no `helmet` e valida entradas em todas as rotas. | M | Wave 0 |
| **Trava estrita de boot em produção** | Recusar boot se `TEMP_ADMIN_NO_AUTH=true`, `NANO_ALLOW_HTTP_LIVE=true` ou `EMAIL_KEEP_BODY=true` com `NODE_ENV=production`. | P | Wave 0 |
| **Limites de depósito, de perda e de tempo; pausa e autoexclusão** | Requisito básico de jogo responsável, aplicado no servidor. | M | 14 · Wave 3 |
| **Verificação de idade (+18), KYC/AML escalonado, Geo-Blocking e aceite de termos** | Exigência legal internacional e mitigação de risco regulatório (ex.: mercados onde cripto/aposta sem licença local são vedados). Ver [plano.md](../plano.md#6-jurisdição-licenciamento-domínio-e-servidor). | G | 16 · Wave 3 |
| **Limite de saque, whitelist de endereços (24h) e aprovação manual** | Limita a perda em caso de invasão de conta ou erro operacional. | M | 24 · Wave 1/2 |
| **Tirar `backend/.env` do git e trocar os segredos** | O arquivo está versionado desde o primeiro commit; inclui rotação completa e criação de `EMAIL_CODE_SECRET`. | P | 30 · Wave 0 |
| **Provedor de envio de e-mail (SMTP) com domínio próprio + fila BullMQ + fallback** | Subdomínio isolado com SPF `-all`, DKIM 2048-bit e DMARC `p=reject`, provedor aprovado para iGaming e fila com failover. | P | 35 · Wave 1 |
| **Decidir o retorno de Red Pill/Matrix Code e alinhar `winRates` em produção** | Red Pill (46%) e Matrix Code (51%) estão muito abaixo do mercado; fator padrão `60%` (40% de margem) em `winRates.ts` deve ir a `100%` (RTP transparente) em produção aberta. Ver [plano.md](../plano.md#72-revisão-crítica-da-economia-do-jogo-margem-de-40-vs-mercado). | P | Wave 3 |
| **Ajuste de saldo real com controle** | O painel credita saldo real sem depósito, com um clique. Exigir motivo obrigatório e segunda aprovação, ou restringir a correções com referência a um depósito. | P | Wave 2 |
| **Segundo fator TOTP no login (obrigatório p/ admin) e proteção anti-bot (Turnstile)** | O saque já pede código por e-mail; falta TOTP e mitigação anti-bot no cadastro, login e recuperação de senha. | M | 21 · Wave 1 |

## 2. Operação

| Item | Por quê | Esforço | Origem |
| :--- | :--- | :--- | :--- |
| **Alertas** | Retorno fora da faixa, saque grande, saldo livre da banca baixo, nó fora de sincronia, disco cheio. O disco do servidor de homologação já encheu por causa do nó. | M | 28 |
| **Tela para parâmetros de pagamento e fechamento mensal** | As rotas existem; o painel não tem tela. Hoje é por API ou editando arquivo. | P | novo |
| **Painel único em `/admin`**, absorvendo o `admin.html` | O painel atual é um arquivo estático fora do build, sem testes, e já ficou quebrado sem ninguém notar. A página `/admin` do site está em inglês e cobre pouco. | M | 25 |
| **Liga e desliga por mesa e modo manutenção** | Tirar uma mesa do ar sem publicar versão. | P | 29 |
| **Jackpot no livro-razão** | O pote real já fica no PostgreSQL, dentro da banca. Falta lançar contribuição e prêmio como linhas próprias. | P | 26 |
| **PoW dedicado + servidor isolado para o nó Nano** | O ledger mainnet cresce rápido e PoW local trava CPU em picos; separar nó + `nano-work-server` via WireGuard em NVMe dedicado (250–400 GB). | M | 34 · Wave 2/4 |
| **Conciliação Nano com cursor por conta e WebSocket** | A leitura do histórico inteiro a cada consulta não escala. | M | 33 · Wave 2 |
| **Docker Compose apto a produção** | Repassar as variáveis que faltam e permitir confiar em um proxy que não está na mesma máquina. Ver [configuracao.md](configuracao.md#docker-compose). | P | novo |
| **Exportar histórico, extrato e extrato da banca (CSV)** | Pedido recorrente e útil para auditoria. | P | 17 |

## 3. Confiança

| Item | Por quê | Esforço | Origem |
| :--- | :--- | :--- | :--- |
| **Sorteio derivado de sementes em todos os jogos** | Hoje só Mines e Crash são recalculáveis. Plinko, roleta, caça-níqueis e blackjack mostram um hash que não determina o resultado. | M | novo |
| **Par de sementes por jogador, com contador e rotação** | Padrão do mercado: o jogador vê o hash antes de apostar e confere uma série inteira ao girar a semente. | M | 18 |
| **Verificador independente** | Página estática ou script que confere a rodada sem depender do site. | P | 19 |
| **Retorno observado por jogo publicado** | Mostra o retorno real ao lado do teórico. | P | 20 |

## 4. Para o jogador

| Item | Por quê | Esforço | Origem |
| :--- | :--- | :--- | :--- |
| Corridas semanais com prêmio | O ranking passa a pagar os primeiros colocados. Precisa de verba reservada na banca. | M | 1 |
| Missões diárias, conquistas e níveis | Objetivos curtos sem depender de bônus em dinheiro. | M | 2 |
| Apostas automáticas com regras | Parar ao ganhar X, ao perder Y, dobrar após perda. Quase tudo no frontend. | P | 3 |
| Novos jogos no mesmo motor | Dados, Limbo, Hi-Lo, Keno, Roda da fortuna, Torre. Cada um precisa do maior prêmio reservado na banca e do retorno medido. | P cada | 4 |
| Página pública da rodada | Link compartilhável com o resultado e a verificação. | M | 5 |
| Rakeback e níveis VIP | Devolve parte do volume apostado. Sai do lucro, não do saldo de prêmios. | M | 6 |
| Códigos promocionais e bônus de depósito | Exige contabilidade de bônus separada do saldo real. | G | 7 |
| Programa de indicação | Aquisição com custo variável. | M | 8 |
| Chat e gorjetas | Exige moderação. | G | 9 |
| Modo anônimo no ranking e nas rodadas ao vivo | Hoje o nome de usuário é sempre público. | P | 10 |
| Central de avisos e notificações | Depósito confirmado, saque enviado. | M | 11 |
| Inglês e espanhol | Amplia o público. | M | 12 |
| Favoritas sincronizadas com a conta | Hoje ficam só no navegador. | P | 13 |
| Lembrete de sessão | Aviso periódico com tempo jogado e resultado. | P | 15 |
| Endereços de saque salvos e lista de permissão | Reduz erro de digitação e desvio de saque. | P | 22 |
| Aviso por e-mail de saque concluído e de login em aparelho novo | A pessoa descobre cedo um acesso que não foi dela. | P | 36 |
| Troca de e-mail em conta Web3 com código no endereço atual | Nessas contas não há senha para proteger a troca. | P | 37 |

## 5. Engenharia

| Item | Por quê | Esforço | Origem |
| :--- | :--- | :--- | :--- |
| **Testes dos motores e roteiros de tela em integração contínua** | Não há testes unitários nem CI. As suítes de integração rodam à mão. | M | 31 |
| **Mãos de blackjack no banco** | Ficam em memória; um reinício encerra a mão e devolve a aposta. | M | 32 |
| **Remover o código do gateway anterior** | `modules/webhooks`, tabela `CryptoInvoice`, rota de faturas e as variáveis `NOWPAYMENTS_*` do `backend/.env` versionado. | P | novo |
| **Tirar os `.zip` de versão do git** | `v3.0.zip`, `v5.0.zip` e `v6.0.zip` somam cerca de 11 MB no repositório. Publicar como artefatos da versão. | P | plano 5.0 |
| **Mensagens de erro dos jogos em português** | Parte das validações dos motores ainda responde em inglês. | P | novo |
| **Variável `NANO_CENTS_PER_XNO`** | O script ainda a grava no `.env`; o backend não a lê. | P | novo |
| **Vários processos de backend** | A situação da conta fica em memória por processo e a banca serializa as apostas reais. Medir antes de escalar. | M | novo |

## Ordem sugerida

1. Seção 1 inteira, começando pela tesouraria em XNO e pelos segredos no git.
2. Alertas e a tela de parâmetros, que dão controle à operação.
3. Sorteio por sementes em todos os jogos, antes de anunciar verificação.
4. Itens para o jogador que usam o que já existe: apostas automáticas, corridas, missões.
