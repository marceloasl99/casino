# Plano de melhorias e conteúdo da versão 5.0

Este documento registra o que entrou na versão 5.0 e o que fica para as próximas. A ordem das pendências é a ordem de prioridade.

> **Documento histórico.** Registra a entrega da 5.0 como foi escrita na época. As pendências abaixo foram revistas nas versões seguintes: a lista atual está no [roteiro](../roteiro.md). O item 4 (estatísticas pessoais agregadas no banco) foi entregue na 6.0; no item 3, o pote do jackpot real passou para o PostgreSQL na 7.0.

## Entregue na 5.0

### Interface

| Mudança | Onde |
| :--- | :--- |
| Moldura de três colunas: as bordas da tela, antes vazias, viram painéis fixos. A partir de 1280 px aparece o painel esquerdo; a partir de 1600 px, o direito. Abaixo disso o layout continua em coluna única. | `frontend/src/app/layout.tsx`, `globals.css` |
| Painel esquerdo: os seis jogos com miniatura, as variantes do jogo aberto, atalhos de conta e um quadro de estado (conexão, caixa, apostas reais, cotação, versão). | `components/shell/LeftRail.tsx` |
| Painel direito: jackpot progressivo ao vivo, conexões e rodadas em 24 h, desempenho da conta, maiores prêmios do dia e rodadas ao vivo. | `components/shell/RightRail.tsx` |
| Lobby refeito: faixa de fatos no topo, jackpot e movimento da casa, filtro por tipo de jogo, cartões com a regra de pagamento ativa no servidor e todas as variantes à vista. Em telas estreitas os painéis laterais aparecem dentro do próprio lobby. | `app/lobby/page.tsx` |
| Catálogo único de jogos, usado pelo lobby e pelos painéis. | `lib/catalog.ts` |
| Rodapé com versão e aviso de jogo responsável. | `app/layout.tsx` |

### Backend

| Mudança | Onde |
| :--- | :--- |
| `GET /api/games/pulse`: conexões, rodadas em 24 h, potes do jackpot e os cinco maiores prêmios do dia. Resposta guardada por 15 s. | `modules/games/games.router.ts` |
| `/api/crypto-admin/*` passa a exigir sessão ADMIN. O `admin.html` envia o token da sessão aberta no site. `TEMP_ADMIN_NO_AUTH=true` devolve o acesso sem login para máquina de desenvolvimento isolada. | `modules/nano/temp-admin.router.ts`, `admin.html` |
| O pagamento do jackpot lê e reinicia o pote em uma única operação no Redis. Dois acertos simultâneos não pagam o mesmo pote. | `modules/games/slots/jackpot.service.ts` |
| O gatilho `FORCE_JACKPOT_TEST` deixa de funcionar em produção. | idem |
| Versão 5.0.0 em `/api/health` e nos `package.json`. | `main.ts` |

### Ferramentas

Skills adicionadas em `.agents/skills/`: `react-best-practices` e `composition-patterns` (Vercel) e `webapp-testing` (Anthropic). Elas se somam a `frontend-design`, `ui-ux-pro-max` e `web-design-guidelines`.

## Antes de publicar a 5.0

1. Confirme que existe uma conta com função ADMIN no banco. Sem ela, o painel `/admin.html` fica inacessível.
2. Entre no site com essa conta e só então abra `/admin.html`. O painel aberto como arquivo local não tem sessão e deixa de funcionar.
3. Gere o build do frontend com a variável `MATRIX_API_ORIGIN` do ambiente e reinicie backend e frontend juntos: o lobby novo depende de `/api/games/pulse`.

## Pendências, em ordem de prioridade

1. **Segredos no git.** `backend/.env` está versionado desde o primeiro commit. Trocar `JWT_SECRET` e as chaves NOWPayments, tirar o arquivo do índice, incluir `.env` no `.gitignore` e decidir se o histórico será reescrito.
2. **Painel de gestão.** Mover as funções do `admin.html` para a página `/admin` do Next e remover o router temporário. A rota `GET /wallet-seed` deve sair da API e virar procedimento de terminal.
3. **Contabilidade do jackpot.** Registrar no `CreditLedger` a contribuição de 2%, o prêmio e os 30% da casa, e guardar o pote no PostgreSQL. Hoje ele vive só no Redis.
4. **Estatísticas pessoais.** `/api/games/stats/me` carrega todas as rodadas do usuário. Trocar por agregação no banco.
5. **Blackjack em memória.** As mãos abertas se perdem ao reiniciar o backend. Persistir no `GameSession.state`, como Mines e Crash.
6. **Testes.** Não há testes unitários dos motores. Cobrir pagamentos de slots, roleta e mines e rodar em CI junto com `tsc` e `next build`.
7. **Interface.** Página de detalhes de rodada com verificação embutida, ranking semanal, favoritos no painel esquerdo e versão recolhida do painel entre 1024 e 1280 px.
8. **Repositório.** Tirar os `.zip` de release do git e publicar como artefatos; alinhar o README à versão atual.
