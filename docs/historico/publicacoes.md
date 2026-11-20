# Registro de publicações no servidor de homologação

Diário do que foi publicado no servidor de testes, com os caminhos, os backups e como voltar atrás. É um registro datado: descreve aquele servidor naquele dia, não como o sistema funciona. Para a referência atual, comece pelo [índice da documentação](../README.md).

## Estado em 20/11/2026

| Item | Situação |
| :--- | :--- |
| Versão no ar | 8.2 (`/api/health` responde `version: "8.2.0"`, `revision: "v8.2"`) |
| Publicação | Backend em `/opt/xcyber-matrix-casino-releases/v7.0.20261120T065109Z` (`matrix-backend-v7.0`, porta 13001, sincronizado com `v8.2`) e frontend em `/opt/xcyber-matrix-casino-releases/v7.0.20261120T122357Z` (`matrix-frontend-v7.0b`, porta 13008, sincronizado com `v8.2`) |
| Proxy | Nginx na porta 80, em HTTP, sem domínio: `/api` e `/socket.io` para `127.0.0.1:13001`, o resto para `127.0.0.1:13008` |
| Caixa | Modo `live`, `NANO_ALLOW_HTTP_LIVE=true`, `ALLOW_REAL_BETTING=true` e custódia Cold Wallet (`PENDING_AUDIT`, liquidação em até 24h) |
| Nó Nano | Contêiner `matrix-nano-live` (`nanocurrency/nano:V28.2`), P2P na 7075, RPC em `127.0.0.1:7076`, dados em `/var/lib/nano-live/Nano`, sincronizando a rede principal |
| Painel | `/admin.html` (Console Técnico v8.2), `/admin2.html` (Admin v2 Minimalista v8.2) e `/cold-wallet-reviewer.html` (auditor offline v8.2) |
| E-mail | Sem SMTP configurado: os códigos aparecem no **Simulador de Códigos** e na caixa de saída do painel |
| Banca | Base inicial definida em `100 XNO` (`100.000,00 MXC` iniciais; saldo livre atualizado conforme rodadas) e odds configuradas no padrão `60%` acerto / `40%` lucro do cassino |
| Git | 8.2 em `main` e `release/v8.2`, com a tag `v8.2` |
| Disco | 40 GB, 82% ocupados. A base do nó Nano tinha 6,8 GB e crescia cerca de 540 MB por hora |

Voltar para a 6.0 (as migrations só acrescentam; a 6.0 roda sobre o banco migrado, sem a banca):

```bash
pm2 stop matrix-backend-v7.0 matrix-frontend-v7.0b
pm2 start matrix-backend-v6.0 matrix-frontend-v6.0
```

Processos de versões anteriores ficaram parados no PM2 para permitir a volta: `matrix-backend-v6.0` e `matrix-frontend-v6.0` (iguais à tag `v6.0`), `-v6-contas`, `-v6`, `-v5`, `matrix-backend-mobile`, `matrix-frontend-v7.0` e os três frontends antigos sem tráfego (`matrix-frontend-art`, `-odds` e `-studio`, que foram parados).

### Como uma versão é publicada neste servidor

Não há script: `scripts/deploy.sh` só compila.

1. A versão é montada em `/opt/xcyber-matrix-casino-releases/<nome>/` com `git archive HEAD`, em pastas `backend` e `frontend`.
2. O backend é compilado lá, com uma cópia própria das dependências e o `.env` copiado da publicação anterior (`chmod 600`). O frontend é compilado lá com `MATRIX_API_ORIGIN=http://127.0.0.1:13001`.
3. Antes de aplicar migrations: `pg_dump -Fc` em `/var/backups/xcyber-matrix-casino/`. Depois, `prisma migrate deploy` a partir da pasta nova.
4. `pm2 stop` dos processos antigos, `pm2 start` dos novos nas mesmas portas, conferência de `/api/health` e `pm2 save`.

### Backups guardados

Em `/var/backups/xcyber-matrix-casino/`:

| Arquivo | Momento |
| :--- | :--- |
| `pre-mobile-demo-20261119T155155Z.dump`, `cutover-20261119T155436Z.dump` | Antes da troca para a jornada móvel |
| `pre-nano-cashier-20261119T181317Z.dump` | Antes das migrations do caixa Nano |
| `pre-contas-20261120T033306Z.dump` | Antes da migration de contas e e-mail (6.0) |
| `pre-banca-20261120T065109Z.dump` | Antes da migration da banca (7.0) |
| `nginx.pre-*.conf`, `pm2.pre-*.dump` | Configurações anteriores do Nginx e do PM2 |

## Linha do tempo

### 20/11/2026, 20:15 UTC: versão 8.2 (Admin v2 Minimalista, Custódia Cold Wallet 24h, LGPD/Suporte e Bilíngue EN/PT-BR)

- Lançamento do console compacto `/admin2.html` (`ADMIN v2 · v8.2`) com temas Claro/Escuro, tabelas densas e aba **Caixa Nano / Cold Wallet**.
- Implementado fluxo offline Cold Wallet com `NanoWithdrawal.status = 'PENDING_AUDIT'`, exportação diária `.json` (`matrix-cold-cashout-v1`, SHA-256, Cash-In, reconciliação e histórico jogada a jogada), ferramenta offline [`tools/cold-wallet-reviewer.html`](../../tools/cold-wallet-reviewer.html) (QR SVG Nano nativo) e importação de `settlement.json` com estorno atômico `WITHDRAW_REFUND`.
- Regras explícitas de saque auditado em até 24 horas (`/disclaimer`, caixa Nano e e-mails), atualização completa de `/lgpd` (LGPD + GDPR + inventário de cookies) e `/suporte`.
- Internacionalização completa (`EN` padrão global + `PT-BR` somente via GeoIP offline `geoip-lite` de países lusófonos ou cookie `xcm_lang`, sem uso de `Accept-Language`).
- Versão padronizada para `v8.2` (`8.2.0`) em toda a aplicação, releases PM2, tag git `v8.2`, branch `release/v8.2` e arquivo `v8.2.zip`.

### 20/11/2026, 13:55 UTC: versão 8.0 (Console Técnico FullHD, Monitor LIVE, Base XNO e Odds por Jogo)

- Atualização do painel `/admin.html` para layout técnico FullHD com barra superior de telemetria, menu lateral esquerdo **LIVE CLIENTS** (filtros, busca, ordenação e expansão) e **Inspector LIVE** por cliente (`/api/crypto-admin/online-players/:id`).
- Adicionada definição da base inicial da banca em XNO (`100 XNO = 100.000,00 MXC` via `/bank/set-base-xno`), passivo de saldos dos jogadores no resumo da banca e tabela ao vivo de aposta máxima aceita por mesa.
- Implementado controle de odds selecionáveis (`backend/src/config/winRates.ts`, `/api/crypto-admin/win-rates`) nos 6 motores, com padrão `60%` acerto / `40%` lucro do cassino.
- Adicionado simulador de códigos de e-mail na tela e criação/entrada rápida de conta `ADMIN` em 1 clique (`/admin.html`).
- Conta `mmm` (`ma0381@gmail.com`) confirmada e promovida para `ADMIN`. Publicação sincronizada nos releases ativos e tag `v8.0` enviada ao GitHub.

### 20/11/2026, 06:51 UTC: versão 7.0 (banca)

- Publicação `v7.0.20261120T065109Z`. Migration `20261120100000_house_bank`, precedida do backup `pre-banca-20261120T065109Z.dump`.
- A banca abriu com o resultado acumulado em saldo real: 3.464.959,00 MXC apostados e 3.461.676,85 pagos, sobra de 3.282,15. Desse valor, 3.266,30 eram contribuições ao jackpot; os 15,85 restantes foram repartidos em 9,51 de prêmios e 6,34 retidos.
- O prêmio do jackpot real exibido caiu de 2.986,41 para 2.286,41 MXC, porque a semente fixa de 1.000 MXC deixou de existir.
- Verificado antes de publicar, em ambiente isolado: teste da banca (19 verificações), contas (46), caixa (17 cenários), suíte geral (16 blocos) e os fluxos no navegador. No site publicado, só leitura: saúde, páginas, estado da banca e painel.
- Publicação do frontend `v7.0.20261120T122357Z` (`matrix-frontend-v7.0b`, porta 13008) com o cartão do Neon Vault atualizado; parada dos frontends antigos ociosos (`matrix-frontend-art`, `-odds`, `-studio`) e envio da versão com tag `v7.0` ao GitHub.

### 20/11/2026, 04:10 UTC: versão 6.0 final

- Publicação `v6.0.20261120T041040Z`, igual à tag `v6.0` enviada ao GitHub. Inclui a configuração de e-mail pelo painel, o papel de administrador na ficha da conta e o botão **Exigir login de administrador**.

### 20/11/2026, 03:33 UTC: contas e e-mail (6.0)

- Publicação `v6.0.20261120T033306Z`. Migration `20261120000000_user_accounts`, precedida do backup `pre-contas-20261120T033306Z.dump`.
- Contas criadas antes desta data ficaram sem e-mail: continuam jogando e precisam cadastrar e confirmar um endereço para usar o caixa.
- Descoberto e corrigido: o painel `admin.html` não rodava em nenhum navegador desde a 2.5.0, por um erro de sintaxe no script.

### 20/11/2026, 02:33 UTC: versão 6.0 (visual, animações e sons)

- Publicação `v6.0.20261120T023324Z`.
- Nesse dia o disco chegou a 100% por causa da base do nó Nano e foi ampliado de 30 GB para 40 GB.

### 20/11/2026, 01:22 UTC: versão 5.0

- Publicação `v5.0.20261120T012210Z`: painéis laterais, lobby novo, pulso da casa e exigência de sessão de administrador no painel.

### 19/11/2026: caixa Nano na rede principal

- Publicação `nano-cashier.20261119T181317Z` no processo `matrix-backend-mobile`. Migrations `20261119000200_nano_cashier` e `20261119000300_nano_deposits`, precedidas do backup `pre-nano-cashier-20261119T181317Z.dump`, restaurado em banco separado com as mesmas contagens (6 usuários, 6 carteiras, 2.467 lançamentos, 1.381 rodadas).
- Nó Nano V28.2 da rede principal no contêiner `matrix-nano-live`. Carteira criada no nó, com o identificador em `/var/lib/nano-live/wallet-id.txt` e a seed em `/var/lib/nano-live/wallet-seed.txt` (legíveis só pelo dono, fora do repositório). Endereços derivados para as 6 contas existentes.
- Caixa ativado em `live`, com apostas com saldo real liberadas.
- Entraram nessa entrega: o simulador de depósito, o modo `live` em HTTP para teste, a troca de modo pelo script e pelo painel, e Mines e Crash com saldo real.

### 19/11/2026: visual das mesas e do lobby

- Frontend `matrix-art.GFQS2P` no processo `matrix-frontend-art` (porta 13005). Configuração anterior do Nginx em `nginx.pre-matrix-art.conf`.
- Seis capas, os símbolos dos caça-níqueis, a imagem do lobby e as duas faces da roleta, em WebP, em `frontend/public/matrix/art`.
- Layout conferido em Chromium, em 16 rotas, como visitante e com sessão: o estado inicial coube em 1920×1080, 390×844 e 360×740; em 320×568 há rolagem vertical.

### 19/11/2026, 15:56 UTC: jornada móvel e demonstração

- Revisão `mobile-demo-3cd92f474a4f` ativada na porta 80, com API e frontend em loopback. Backup de corte em `cutover-20261119T155436Z.dump`, restaurado em outro banco e comparado.
- O banco existente, criado sem migrations, teve a migration inicial registrada depois de o esquema ser comparado; as seguintes acrescentaram o estado e o prazo das rodadas.
- O segredo das sessões foi trocado, o que encerrou as sessões abertas. As senhas públicas de quatro contas de teste, três delas administrativas, foram bloqueadas.
- Antes do corte, os saldos reais conferiam com o livro-razão.
- O que entrou: lobby com as mesas em grupos pesquisáveis, retorno ao jogo depois do login, preferências de movimento, som e vibração, Mines retomável depois de perda de conexão, Crash com o relógio do servidor, filtros de carteira e histórico aplicados no banco, e login por carteira Web3.

### Homologação do caixa em rede de testes

Antes da ativação, o caixa foi exercitado contra um nó Nano V28.2 em rede `dev` isolada e um PostgreSQL descartável. No navegador, em 390 px: abrir a carteira, receber 5 XNO de teste, enviar 2,25 e ver 2,75 de saldo. O teste de integração cobriu precisão, saldo insuficiente, perda da resposta depois da transmissão, tentativa concorrente com outro identificador, repetição com o mesmo identificador, recusa de alteração do pedido e conferência da rede.

### Homologação técnica da jornada móvel

- Dezesseis cenários de API pelo Nginx local: os seis jogos, a liquidação do Crash, o Socket.IO e a repetição concorrente do mesmo pedido de Mines.
- No navegador: perda da resposta de aposta, retomada, débito único, histórico, foco de diálogo e rolagem horizontal em 320, 390, 768 e 1280 px.
- A mesma rodada de Mines recuperada em duas instâncias da API. Uma carteira descartável concluiu o desafio de login Web3, e a segunda tentativa com o mesmo desafio foi recusada.

## Pendências deste servidor

- Aportar em prêmios para as mesas aceitarem apostas com saldo real. A banca só aparece para quem está no site com conta administradora.
- Configurar um provedor de e-mail e fechar o painel (**Exigir login de administrador**).
- Domínio com HTTPS, e então `NANO_ALLOW_HTTP_LIVE=false`.
- Disco: a base do nó Nano não cabe no volume atual. Disco dedicado, poda, ou parar a sincronização enquanto o ambiente for só de teste.
