# Histórico de versões

As versões seguem a numeração usada nas entregas do projeto. Cada versão publicada tem uma tag no git (`v3.0`, `v5.0`).

## 6.0 (em homologação)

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
- `GET /api/games/leaderboard` e `GET /api/games/stats/me` (agora agregado no banco, com quebra por jogo e por dia).
- Plinko cria a sessão e debita a aposta na mesma transação.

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
