# Histórico de versões

As versões seguem a numeração usada nas entregas do projeto. Cada versão publicada tem uma tag no git (`v3.0`, `v5.0`, `v6.0`, `v7.0`, `v8.0`, `v8.1`, `v8.2`). O que ainda falta fazer está no [roteiro](docs/roteiro.md).

## 8.2 (20/11/2026)

### Admin v2 Minimalista (`/admin2.html`)
- **Painel compacto (`admin2.html`):** tabelas densas com aproveitamento máximo de tela, seletor de tema **Claro/Escuro**, filtro rápido **LIVE**, aba dedicada **Caixa Nano / Cold Wallet** e links integrados no portal admin.

### Custódia Cold Wallet e Auditoria Forense de Saques (até 24h)
- **`PENDING_AUDIT` e schema (`backend/prisma/schema.prisma`, `backend/src/modules/nano/cashier.ts`):** saques em XNO entram por padrão em `PENDING_AUDIT` (`payoutMode: COLD_WALLET`) sem disparo automático de carteira quente, respeitando janela de auditoria de até 24 horas.
- **Exportação diária `.json` e Settlement (`backend/src/modules/nano/cashout-audit.service.ts`, `temp-admin.router.ts`):** geração de lote `matrix-cold-cashout-v1` com `integritySha256`, aportes Cash-In on-chain, ajustes manuais, reconciliação matemática (`mathCheckDeltaMxc`), todas as jogadas reais/sementes, livro-razão, `riskFlags` e `nanoPaymentUri`. Importação de `settlement.json` com aprovação ou recusa e estorno atômico em MXC (`WITHDRAW_REFUND`) + avisos por e-mail.
- **Ferramenta Offline (`tools/cold-wallet-reviewer.html`):** aplicativo HTML único 100% offline para notebook (também disponível em `/cold-wallet-reviewer.html`) com validação `SHA-256` em JS puro, QR Code Nano SVG nativo, inspeção por abas, tema Claro/Escuro, EN/PT e exportação de `settlement.json`.

### Diretrizes 24h, LGPD/GDPR, Suporte e Bilinguismo EN/PT-BR
- **Transparência e Conformidade:** `/disclaimer` atualizado com regras de custódia Cold Wallet e prazo de até 24h; `/lgpd` atualizado com DPO, bases legais LGPD/GDPR e inventário de cookies; `/suporte` com SLAs, tópicos pré-preenchidos e alerta anti-phishing.
- **Site 100% Bilíngue (`backend/src/modules/geo/geo.router.ts`, `frontend/src/lib/i18n/`):** inglês (`en`) como padrão global; português (`pt-BR`) carregado somente por geolocalização IP offline (`geoip-lite`) em países lusófonos ou seleção manual salva no cookie `xcm_lang` (sem usar `Accept-Language`). Tradução completa do lobby, carteira, histórico, ranking, conta, modal Provably Fair e todos os 6 jogos.
- **Padronização de versão:** atualização para **v8.2 / 8.2.0** no backend, frontend, painéis admin, ferramenta offline e documentação.

## 8.1 (20/11/2026)

### Visual e Experiência FullHD nos Jogos
- **Roda de Roleta em Alta Definição (`frontend/src/components/casino/RouletteWheel.tsx`):** roda vetorial SVG em camadas com madeira laqueada por estilo (`neon`, `holo`, `classic`, `retro`), frisos metálicos em latão, 8 defletores (canoas e losangos), torre central de 4 braços, destaque luminoso na casa sorteada e ponteiro superior de 12 horas.
- **Bola 3D maior com física aprimorada (`frontend/src/components/casino/RouletteTable.tsx`):** esfera perlada/marfim ampliada (`5.8%` do diâmetro), sombra de contato dinâmica por elevação radial, rastro luminoso proporcional à velocidade e quique amortecido ao encaixar no poço.
- **Tela única FullHD sem rolagem vertical (`1920×900+`):** cockpit lado a lado na Roleta (roda à esquerda; telemetria, tapete completo, fichas e confirmação à direita) e adaptação responsiva por `100dvh` no **Blackjack** (3 mãos do *Multi-Hand* em 1 linha horizontal), **Mines**, **Crash**, **Plinko** (`16` fileiras via `.matrix-plinko-canvas`) e **Caça-níqueis** (*Morpheus MegaWays* em `4` linhas sem desfoque na carga inicial).

### Plano Mestre de Produção, Arquitetura e Documentação
- **`plano.md`:** auditoria da v8.0, arquitetura de tesouraria Nano (`XNO`) com Hot/Cold Wallet, Sweep Worker e aprovação em 3 Tiers, hardening backend/frontend (`HttpOnly` + CSRF, CSP, `zod`, TOTP 2FA, Turnstile, PITR), SMTP transacional (SPF/DKIM/DMARC + BullMQ + fallback), dimensionamento para `50` a `500+` jogadores simultâneos, análise jurídica/jurisdicional (Lei nº 14.790/2023 e opções internacionais licenciadas), plano de negócio e **Waves 0 a 5**.
- Atualização cruzada de `README.md`, `docs/README.md`, `docs/roteiro.md`, `docs/manual-de-instalacao-e-seguranca.md`, `docs/nano-cashier.md` e `docs/contas-e-email.md`.

## 8.0 (20/11/2026)

### Console Técnico FullHD (`/admin.html`)
- **Tela cheia (FullHD) técnica** com barra superior fixa de telemetria (`Banca Total`, `Saldo de Prêmios`, `Livre p/ Apostas`, `Reservado`, `Teto/Rodada`, `Lucro Retido`, `Jackpot Real`, `Saldo Jogadores`).
- **Menu lateral esquerdo LIVE (`LIVE CLIENTS`)**: lista de clientes em tempo real com visão geral (`Online`, `Jogando`, `Abertas`, `Lucro Hoje`), busca, ordenação, filtros por jogo/estado, modo expandido (`⤢ Expandir`) e seleção de cliente.
- **Inspector LIVE por jogador** (`GET /api/crypto-admin/online-players/:id`): atividade atual, tempo online, saldo `REAL` (MXC/XNO) e `DEMO`, gasto/ganho na sessão e total, lucro da casa, sessões abertas, quebra por jogo, últimas 25 rodadas e últimos 20 lançamentos do livro-razão.
- **Simulador de códigos e Admin em 1 clique:** geração/cópia de códigos de e-mail na tela, confirmação direta inclusive de `pendingEmail`, criação imediata de conta `ADMIN` logada e entrada rápida como qualquer conta.

### Banca do cassino com Base Inicial em XNO
- `BankService.setBaseXno()` e `POST /api/crypto-admin/bank/set-base-xno` (e `/api/admin/bank/set-base-xno`) permitem definir o saldo de prêmios a partir de XNO (ex.: `100 XNO = 100.000,00 MXC`), com botões rápidos e campos sincronizados `XNO ↔ MXC`.
- `BankService.summary()` passa a devolver equivalentes em XNO e o passivo total das carteiras dos jogadores (`playersRealBalanceCents`, `playersRealBalanceXno`, `playersDemoBalanceCents`).
- Tabela técnica ao vivo de **Aposta Máxima Aceita Agora por Mesa** calculada sobre o limite por rodada.

### Odds selecionáveis por jogo e escolha (`winRates`)
- Novo módulo `backend/src/config/winRates.ts` (persistido em `win-rates.json`, editável sem reiniciar o servidor via `GET`/`PUT /api/crypto-admin/win-rates` e `/api/admin/win-rates`) com 23 parâmetros (`0` a `100`, padrão `60` = 40% de lucro esperado do cassino).
- Integrado aos 6 motores: Roleta (por tipo de aposta: cor/par/baixo-alto, dúzia/coluna, seisena, quadra, rua, split, pleno), Blackjack (por mesa), Mines (por variante), Crash (com recálculo preservado em `/api/games/verify-fair`), Plinko (por risco) e Caça-níqueis (por máquina).
- Variável `MATRIX_TEST_NATURAL_ODDS=true` mantém 100% natural durante suítes determinísticas de teste.

## 7.0 (20/11/2026)

### Banca do cassino
- **Saldo da banca**, visível só para administradores: saldo de prêmios, reservado em rodadas abertas, lucro retido, arrecadado em caixa e pote do jackpot.
- **Nenhum prêmio sai sem saldo.** Uma aposta com saldo real só é aceita se o maior prêmio possível dela couber no saldo de prêmios livre; o valor fica reservado até a rodada fechar. Sem saldo, a mesa recusa a aposta. Os sorteios não mudam.
- **Retenção do lucro** configurável (40% por padrão): do lucro novo dos jogos, essa parte fica com o cassino e o resto volta para o saldo de prêmios.
- **Limite por rodada** configurável (25% do saldo livre por padrão).
- Mines para de crescer quando a casa seguinte não cabe na banca; Crash nasce com retirada automática no multiplicador que a banca cobre.
- Aporte, retirada, uso do lucro retido e extrato da banca no painel.
- Detalhes em [docs/banca.md](docs/banca.md).

### Jogos
- **Três máquinas de caça-níqueis devolviam mais do que recebiam** e foram corrigidas: Morpheus MegaWays (de 1.121% para 94%), Neon Vault (de 102% para 94%) e Cyber Fruits (de 101% para 94%). O Morpheus ganhou teto de 500× a aposta por giro.
- **Jackpot com saldo real** passa a ser formado só por contribuições dos giros e fica guardado na banca (PostgreSQL). No acerto, 70% vão para o vencedor e 30% ficam no pote. A semente fixa fazia a casa perder em apostas pequenas.
- Plinko confere fileiras e risco antes de debitar a aposta.

### Backend
- Migration `20261120100000_house_bank`: tabelas `HouseBank` e `BankEntry` e coluna `GameSession.bankReserve`.
- Rodadas interrompidas por reinício do backend (Plinko, roleta, caça-níqueis e blackjack) têm a aposta devolvida. Antes, a aposta ficava debitada sem resultado.
- `scripts/bank/e2e.mjs`: 19 verificações com apostas em saldo real.

### Painel de gestão (`/admin.html`)
- **Simulador de Códigos por E-mail na tela:** exibe automaticamente os códigos de 6 dígitos extraídos dos e-mails com cópia e confirmação em 1 clique, além de gerador instantâneo sem trava de tempo (`POST /api/crypto-admin/users/:id/simulate-code`).
- **Admin e entrada rápida em 1 clique:** criação imediata de conta `ADMIN` logada no navegador (**Criar Conta ADMIN e Entrar Agora**), botão para entrar como qualquer conta (`🔑 Entrar`), promoção rápida (`👑 Admin`) e confirmação direta inclusive de `pendingEmail`.

### Documentação
- Documentação reorganizada, com índice em [docs/README.md](docs/README.md), e conferida contra o código.
- Documentos novos: [arquitetura](docs/arquitetura.md), [jogos](docs/jogos.md) (regras, pagamentos, retorno medido e verificação), [referência da API](docs/api.md), [painel de gestão](docs/painel-de-gestao.md), [configuração](docs/configuracao.md), [testes](docs/testes.md), [roteiro](docs/roteiro.md) e [registro de publicações](docs/historico/publicacoes.md).
- README, manual de instalação, caixa Nano e operação do caixa reescritos para a 7.0. Os documentos `mobile-demo.md`, `caixa-cripto.md` e `parametros-dos-jogos.md` foram incorporados aos demais; os planos das versões 5.0 e 6.0 foram para `docs/historico/`.
- `scripts/measure_returns.ts`: mede o retorno de cada jogo a partir dos motores. Os percentuais da documentação saem dele.
- Erros da documentação anterior corrigidos:
  - The Oracle e Cyber Fruits têm 20 linhas (constavam 25 e 15), e as rodadas grátis do Oracle não têm multiplicador.
  - A verificação por sementes recalcula o resultado só em Mines e Crash. Nos outros jogos ela confere apenas o hash; a documentação dizia que toda rodada era auditável.
  - `scripts/crypto-mode.sh` recusa qualquer cotação diferente da fixa: os exemplos com o argumento `100` falhavam.
  - A variável `NANO_CENTS_PER_XNO`, que aparecia nos exemplos de configuração, não é lida pelo backend.
  - O painel não tem tela para os parâmetros de pagamento nem para o fechamento mensal, que a documentação descrevia: só a API.
  - Portas, contagens de testes e nomes de versão desatualizados.
- Fatos que não estavam documentados:
  - O saque sai do endereço Nano da própria conta, o que impede o saque de ganhos acima do depositado sem intervenção da casa. Ver [docs/nano-cashier.md](docs/nano-cashier.md#onde-ficam-os-xno).
  - O Plinko devolve cerca de 99% (um comentário no código dizia 97%).
  - O Docker Compose não repassa todas as variáveis ao backend e serve só para demonstração.
  - Ativar o modo LIVE pelo painel libera o caixa em HTTP.
  - O ajuste de saldo real pelo painel cria saldo sem depósito e não passa pela banca.

### Correções
- O cartão do Neon Vault no lobby dizia que o símbolo máximo paga 450×. Com a correção de retorno desta versão ele paga 413×; o texto deixou de citar o número.

### Mudanças que pedem atenção
- Ao publicar, a banca abre com o resultado acumulado em saldo real. Se ele for pequeno, as mesas recusam apostas com saldo real até um aporte em prêmios.
- A banca só aparece para quem está no site com uma conta administradora.

## 6.0 (20/11/2026)

### Contas, e-mail e gestão
- **Cadastro com e-mail confirmado.** O cadastro pede usuário, e-mail e senha (8 caracteres ou mais) e envia um código de 6 números. Até confirmar, a conta joga no modo demonstração; depósito e saque ficam fechados.
- **Saque com código por e-mail.** Cada saque novo pede um código enviado ao e-mail da conta, válido por 10 minutos e preso àquele pedido (valor, destino e rede).
- **Minha conta** (`/conta`): confirmar ou trocar o e-mail, trocar a senha, encerrar as outras sessões. **Esqueci minha senha** (`/recuperar`). Login por usuário ou por e-mail.
- **Gestão de contas no painel** (`/admin.html`): busca e filtros, ficha da conta, corrigir e-mail, marcar ou desmarcar a confirmação, bloquear com motivo, encerrar sessões, enviar redefinição de senha, caixa de saída dos e-mails e registro de quem fez o quê.
- Bloqueio de conta e encerramento de sessões valem na hora, inclusive para abas abertas.
- Envio por SMTP configurável (`SMTP_HOST` e afins), também **pelo próprio painel**: o servidor é conferido antes de gravar e a troca vale na hora. Sem SMTP, as mensagens ficam só na caixa de saída do painel.
- **Papel de administrador** na ficha da conta (promover e rebaixar, com efeito imediato) e botão **Exigir login de administrador**, que só funciona para quem já está no site como administrador.
- Nomes de usuário novos aceitam só letras, números, ponto, hífen e sublinhado (3 a 24 caracteres).
- Detalhes em [docs/contas-e-email.md](docs/contas-e-email.md).

### Painel de gestão
- **O painel `admin.html` não funcionava em nenhum navegador desde a 2.5.0**: um erro de sintaxe (`??` misturado com `||`) impedia o script inteiro de rodar, e a tela ficava em "Carregando…". Corrigido.
- Com o script rodando, apareceram ações que mandavam dados diferentes do que a API espera. Corrigidas: o interruptor de apostas reais (enviava `enabled`, a API lê `allow`, então sempre desligava), o ajuste de saldo (agora em MXC), as tabelas de depósitos e saques, os números do nó e as estatísticas, que eram divididas por 100 uma segunda vez.
- Nomes, e-mails e mensagens vindos do banco passam por escape antes de entrar na página.
- Todas as operações que alteram algo (modo do caixa, apostas reais, ajuste de saldo, depósito simulado, saque pela gestão, carteira, consulta da seed) entram no registro de ações.
- O usuário de teste criado pelo painel recebe uma senha sorteada, mostrada uma única vez, no lugar da senha fixa.
- O painel não rola mais de lado no celular.

### Interface
- Lobby em galeria: 16 cartões, um por mesa ou máquina, com capa própria, agrupados em Instantâneos, Mesa e Caça-níqueis. Filtro por tipo e busca por nome.
- Favoritas e "jogadas por último" (guardadas no navegador), no lobby, no painel esquerdo e no cabeçalho de cada mesa.
- Busca rápida de mesas e páginas com `Ctrl+K`, `⌘K` ou `/`.
- Página **Ranking**: maiores prêmios, maiores multiplicadores e mais rodadas em 24 horas, 7 dias ou 30 dias.
- Histórico com resumo: quatro números principais, resultado por dia nos últimos 30 dias e rodadas por jogo.
- Cabeçalho da mesa com a capa, o nome da mesa e o que a distingue.
- Ícone do site, ícones de aplicativo, manifesto de instalação (PWA) e imagem de compartilhamento.
- Textos que ainda estavam em inglês nas mesas passaram para o português.

### Jogos
- **Caça-níqueis**: rolos com rolagem real, parada rolo a rolo com encaixe, linhas de pagamento desenhadas, símbolos fora do prêmio esmaecidos, contagem do valor ganho, tensão quando faltam símbolos de bônus e cascata animada no Morpheus MegaWays.
- **Roleta**: roda e bola coreografadas quadro a quadro (5,4 s; 2,6 s na mesa rápida). A bola perde velocidade, cai na casa e segue com a roda.
- **Plinko**: canvas nítido em qualquer densidade de tela, peça que quica de pino em pino até a faixa sorteada, faixas alinhadas às colunas, várias peças ao mesmo tempo e resultado revelado só na queda.
- **Crash**: gráfico com eixos, foguete, rastro e estilhaços; retorno estimado ao vivo; linha da retirada automática; últimas rodadas; atalhos de aposta e de retirada.
- **Mines**: casas que viram, revelação das minas em onda, tremor ao acertar uma mina e escada de multiplicadores (atual e próxima casa).
- **Blackjack**: cartas saem do baralho uma a uma, a carta fechada vira no lugar e o resultado aparece depois que a mesa termina de comprar.

### Som
- Motor de áudio novo (`frontend/src/lib/sound.ts`), ainda 100% sintetizado: sinos com parciais, ruído filtrado, reverberação, limitador e barramentos por categoria.
- Sons contínuos: rolos girando, bola na pista da roleta e motor do Crash, que sobe de tom com o multiplicador.
- Efeitos novos: parada de cada rolo, cascata, queda da bola, pino e faixa do Plinko, fanfarra de jackpot, aviso e erro.
- Música ambiente opcional (desligada por padrão) e botão de som no cabeçalho.

### Jackpot
- O jogador vê **apenas o prêmio em jogo**, que é exatamente o valor creditado a quem acerta. Percentuais de contribuição e de divisão saíram da interface, da API pública, do WebSocket, da resposta do giro e do histórico do jogador.
- A contribuição ao pote passou a ser uma única operação no Redis.

### Backend
- Migration `20261120000000_user_accounts`: só acrescenta colunas em `User` e as tabelas `EmailToken`, `EmailMessage` e `AdminAction`.
- Token de sessão com versão: trocar a senha ou encerrar sessões invalida os tokens anteriores. Tokens emitidos antes desta versão continuam válidos.
- `GET /api/games/leaderboard` e `GET /api/games/stats/me` (agora agregado no banco, com quebra por jogo e por dia).
- Plinko cria a sessão e debita a aposta na mesma transação.

### Mudanças que pedem atenção
- `POST /api/auth/register` passou a exigir `email`, e a senha mínima subiu de 6 para 8 caracteres (contas existentes continuam entrando com a senha que têm).
- `POST /api/wallet/nano/withdraw` passou a exigir `code` para um saque novo; o código vem de `POST /api/wallet/nano/withdraw/code`.
- Contas criadas antes desta versão não têm e-mail: continuam jogando, e precisam cadastrar e confirmar um e-mail em **Minha conta** para depositar ou sacar.

### Correções
- A lista de rodadas do histórico vinha vazia com o filtro de jogo em "Todos".
- O canvas do Plinko esticava o desenho (altura interna fixa de 420 px).

## 5.0 (20/11/2026)

- Moldura de três colunas: painel de jogos e conta à esquerda, painel de jackpot e rodadas ao vivo à direita.
- Lobby com filtros, regra de pagamento ativa em cada jogo e variantes à vista.
- `GET /api/games/pulse`: conexões, rodadas em 24 h, prêmio do jackpot e maiores prêmios do dia.
- `/api/crypto-admin/*` passou a exigir sessão ADMIN (`TEMP_ADMIN_NO_AUTH=true` devolve o acesso sem login em ambiente isolado).
- Pagamento do jackpot atômico no Redis; gatilho de teste desativado em produção.

## 3.0

- Jackpot progressivo nos caça-níqueis.
- Carteira com endereço e saldos centralizados.
- Manual de instalação, segurança e HTTPS.

## 2.5.0

- Primeira versão no repositório: caixa cripto, jogos com sorteio verificável e administração.
