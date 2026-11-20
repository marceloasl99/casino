# Jogos: regras, pagamentos e retorno

Seis jogos e 16 mesas. Este documento descreve o que cada motor faz de fato, quanto devolve ao jogador e como conferir uma rodada. Os motores ficam em `backend/src/modules/games/`.

Os percentuais de retorno abaixo foram calculados ou medidos com `scripts/measure_returns.ts`, com os parâmetros de pagamento padrão. Rode o script de novo depois de mexer em tabela de prêmios, pesos de símbolos ou parâmetros:

```bash
backend/node_modules/.bin/tsx scripts/measure_returns.ts 1500000
```

## Resumo

| Jogo | Mesas | Retorno ao jogador | Maior prêmio | Resultado recalculável pelas sementes |
| :--- | :--- | :--- | :--- | :--- |
| Mines | Matrix Mines, Sentinel High-Risk | 96,25% a 97,00% | Cresce a cada casa; com saldo real, até o limite da banca | Sim |
| Crash | Bullet Time | 96,05% a 97,00% | Até 10.000× (teto configurável) | Sim |
| Plinko | Katakana Plinko | 98,9% a 99,1% | 1.000× (16 fileiras, risco alto) | Não |
| Roleta | Zion European, Trinity Speed | 97,30% | 36× no número | Não |
| Roleta | Agent American | 94,74% | 36× no número | Não |
| Blackjack | Classic, Multi-Hand, Neo's Surrender | Depende das decisões do jogador | 2,5× no blackjack natural | Não |
| Caça-níqueis | Morpheus, Cyber Fruits, Neon Vault | Cerca de 94% | 500×, 324× e 413× | Não |
| Caça-níqueis | The Oracle | Cerca de 89% | 402× | Não |
| Caça-níqueis | Matrix Code | 50,6% | 300× | Não |
| Caça-níqueis | Red Pill / Blue Pill | 46,2% | 100× | Não |

**Red Pill e Matrix Code devolvem perto da metade do que recebem.** É muito menos que as outras máquinas e que o usual do mercado. As tabelas não foram alteradas: ajustar é uma decisão de produto (ver [roteiro](roteiro.md)).

Em modo demonstração não há limite da banca. Com saldo real, toda aposta passa antes pela [banca](banca.md), que pode recusá-la ou limitar o prêmio da rodada.

## Mines

Grade 5×5 com 1 a 24 minas. Cada casa segura aberta aumenta o multiplicador; o jogador retira quando quiser, depois da primeira casa. Abrir uma mina perde a aposta. As duas mesas usam o mesmo motor: **Matrix Mines** abre com 3 minas e **Sentinel High-Risk** com 10.

Multiplicador depois de `k` casas seguras, com `m` minas:

```
multiplicador(k) = 0,97 ÷ chance de abrir k casas seguras, truncado a 2 casas, com piso de 1,01×
chance = (25−m)/25 × (24−m)/24 × … × (25−m−k+1)/(25−k+1)
```

Exemplos: 3 minas, 1 casa: 1,10×; 3 minas, 5 casas: 1,95×; 10 minas, 3 casas: 4,90×; 24 minas, 1 casa: 24,25×. O truncamento faz o retorno variar de 96,25% (2 minas, retirada depois de 3 casas) a 97,00%.

A rodada fica gravada no banco: pode ser retomada depois de fechar a página ou de um reinício do servidor, e repetir o mesmo pedido de início não cria outra rodada nem debita de novo.

Com saldo real, a banca reserva o prêmio da próxima casa antes de cada abertura. Se a casa seguinte não couber, a rodada para de crescer e o jogador retira o acumulado. Rodada com saldo real parada há mais de 24 horas é fechada pelo valor acumulado.

## Crash

O multiplicador começa em 1,00× e cresce como `e^(0,0975 × segundos)`, truncado a duas casas. A rodada começa 1,5 s depois da aposta. O jogador retira a qualquer momento a partir de 1,01× ou define uma retirada automática; se a rodada parar antes, perde a aposta.

Ponto de parada, sorteado antes de a rodada começar:

```
U = número uniforme em [0, 1) derivado das sementes
se U < 0,03: para em 1,00× (3% das rodadas)
senão: 0,97 ÷ (1 − U), truncado a 2 casas, entre 1,01× e o teto (10.000× por padrão)
```

Uma retirada em `m×` é paga quando o ponto de parada passa de `m`. O retorno é `m × 0,97 ÷ (m + 0,01)`: 96,05% em 1,01×, 96,52% em 2×, 96,90% em 10×, perto de 97% acima disso.

O relógio é o do servidor. Ele confirma o multiplicador de cada retirada e fecha sozinho, a cada 2 segundos, as rodadas vencidas ou com retirada automática atingida, mesmo com a página fechada.

Com saldo real, a rodada nasce com uma retirada automática no multiplicador que a banca cobre, quando ele é menor que o pedido pelo jogador. A tela avisa que aquele é o prêmio máximo da rodada. A aposta é recusada quando a banca não cobre 2× (ou a retirada automática pedida, se ela for menor que 2×).

## Plinko

Pirâmide de 8, 12 ou 16 fileiras e três níveis de risco. Em cada fileira a peça desvia para a esquerda ou para a direita com chance igual; a faixa final é o número de desvios à direita e define o multiplicador.

| Fileiras | Risco | Retorno | Maior faixa | Menor faixa |
| :--- | :--- | :--- | :--- | :--- |
| 8 | baixo | 98,98% | 5,6× | 0,5× |
| 8 | médio | 98,91% | 13× | 0,4× |
| 8 | alto | 99,06% | 29× | 0,2× |
| 12 | baixo | 98,98% | 10× | 0,5× |
| 12 | médio | 98,99% | 33× | 0,3× |
| 12 | alto | 99,12% | 170× | 0,2× |
| 16 | baixo | 99,00% | 16× | 0,5× |
| 16 | médio | 98,99% | 110× | 0,3× |
| 16 | alto | 98,98% | 1.000× | 0,2× |

A margem da casa no Plinko é de cerca de 1%, a menor entre os jogos. Um comentário antigo no código dizia 97%; o valor acima é o calculado pelas tabelas.

Com saldo real, a banca reserva a maior faixa da tabela escolhida. Por isso a tabela de 16 fileiras e risco alto (1.000×) aceita apostas muito menores que as outras.

## Roleta

| Mesa | Casas | Retorno |
| :--- | :--- | :--- |
| Zion European (`european`) | 0 a 36 | 97,30% |
| Trinity Speed (`speed`) | 0 a 36, com giro mais rápido na tela | 97,30% |
| Agent American (`american`) | 0, 00 e 1 a 36 | 94,74% |

| Aposta | Números cobertos | Devolve (aposta incluída) |
| :--- | :--- | :--- |
| Pleno (`straight`) | 1 | 36× |
| Dois números (`split`) | 2 vizinhos | 18× |
| Rua (`street`) | 3 em linha | 12× |
| Quadra (`corner`) | 4 em quadrado | 9× |
| Linha dupla (`sixline`) | 6 | 6× |
| Dúzia e coluna (`dozen`, `column`) | 12 | 3× |
| Vermelho ou preto, par ou ímpar, 1–18 ou 19–36 | 18 | 2× |

O servidor confere cada aposta antes de debitar: números vizinhos de verdade, `00` só na mesa americana. No zero e no duplo zero, as apostas de fora perdem. Várias apostas podem ir no mesmo giro.

Com saldo real, a banca olha o melhor número possível para o conjunto de fichas e reserva esse prêmio.

## Blackjack

- Baralho de 6 maços, embaralhado de novo a cada rodada.
- A mesa compra até 17 e para em qualquer 17.
- Blackjack natural (ás e carta de valor 10 nas duas primeiras) devolve 2,5× a aposta (paga 3 para 2). Contra um natural da mesa, empata.
- Vitória comum devolve 2×; empate devolve a aposta.
- **Dobrar:** só nas duas primeiras cartas; recebe uma carta e para.
- **Dividir:** duas cartas de mesmo valor, até 4 mãos na mesa.
- **Desistir:** só na mesa Neo's Surrender, nas duas primeiras cartas; devolve metade da aposta.
- Não há seguro. A mesa não confere blackjack antes das decisões do jogador: quem dobra ou divide contra um natural da mesa perde também a aposta adicional.
- Um 21 de três ou mais cartas empata com o natural da mesa.

| Mesa | Diferença |
| :--- | :--- |
| Classic Cyber-21 (`classic`) | Uma mão. |
| Multi-Hand Matrix (`multihand`) | Até 3 mãos por rodada, cada uma com sua aposta. |
| Neo's Surrender (`surrender`) | Uma mão, com a opção de desistir. |

O retorno depende de como o jogador decide; por isso não há um percentual fixo.

As mãos abertas ficam na memória do servidor. Se ele reiniciar no meio de uma mão, a aposta volta para o jogador em até cerca de 10 minutos.

Com saldo real, a banca reserva a aposta × 1,5 no início e soma a reserva de cada dobra ou divisão.

## Caça-níqueis

| Máquina | Grade | Linhas | Recursos | Retorno | Maior prêmio de um giro |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Red Pill / Blue Pill (`red_pill`) | 3×3 | 5 | — | 46,2% | 100× |
| Matrix Code (`matrix_code`) | 5×3 | 20 | Curinga (Agent Smith) | 50,6% | 300× |
| The Oracle (`oracle`) | 5×3 | 20 | Curinga que ocupa a coluna inteira; 3 chaves ou mais dão 10 rodadas grátis | cerca de 89% | 402× |
| Morpheus MegaWays (`morpheus`) | 5×4 | caminhos | Cascatas com multiplicador 1×, 2×, 3×, 5× e 8× | cerca de 94% | 500× (teto) |
| Cyber Fruits (`cyber_fruits`) | 5×3 | 20 | Curinga | cerca de 94% | 324× |
| Neon Vault (`neon_vault`) | 5×3 | 20 | Curinga | cerca de 94% | 413× |

Como os números foram obtidos: 1,5 milhão de giros pagos por máquina. O retorno das máquinas de 94% varia poucos décimos entre execuções; o do Oracle varia mais (de 88,5% a 89,2%), porque depende de prêmios raros de 400×. Nenhum giro simulado passou do valor reservado pela banca. Os retornos não incluem os 2% que vão para o jackpot.

Regras comuns:

- A aposta do giro é dividida igualmente pelas linhas. Os multiplicadores da tabela de pagamentos valem sobre a aposta de uma linha. Uma linha paga da esquerda para a direita, a partir do primeiro rolo.
- **Morpheus** não tem linhas: paga por símbolo presente em 3 ou mais rolos seguidos a partir do primeiro, multiplicado pela quantidade de caminhos. Os símbolos premiados somem, outros caem e o multiplicador sobe, por até 5 cascatas. O prêmio de um giro é cortado em 500× a aposta; nas simulações o maior prêmio ficou entre 57× e 136×.
- **The Oracle:** 3 chaves ou mais em qualquer posição pagam 2× a aposta e dão 10 rodadas grátis. As rodadas grátis usam a aposta do giro que as gerou, ficam guardadas no servidor por até 7 dias e podem gerar outras.
- **Correção da 7.0:** Morpheus, Neon Vault e Cyber Fruits devolviam 1.121%, 102,4% e 101,4%. Os prêmios dessas três máquinas passaram a ser multiplicados por um fator (`returnScale` em `slots.engine.ts`: 0,0839, 0,918 e 0,927).

A tabela de pagamentos que o jogador abre na máquina vem de `GET /api/games/slots/configs` e já mostra os valores com os fatores aplicados.

### Jackpot progressivo

Há um pote para demonstração e outro para saldo real, compartilhados pelas seis máquinas.

**O que o jogador vê:** só o prêmio em jogo, que é exatamente o valor creditado a quem acerta. Ele aparece na máquina, no painel lateral e no lobby, com a conversão para XNO.

**Regras internas da casa. Não devem aparecer para o jogador** em tela, API pública, WebSocket ou histórico:

| Regra | Valor |
| :--- | :--- |
| Contribuição | 2% de cada giro pago (mínimo de 1 centavo). Rodada grátis não contribui. |
| Chance de acerto | 1 em 10.000 por giro pago, sorteada com `node:crypto`. Não depende do valor apostado. Rodada grátis não concorre. |
| Divisão no acerto | 70% do pote para o vencedor. |
| Pote de demonstração | Fica no Redis. Começa em 1.000,00 MXC e volta a esse valor depois de um acerto; os outros 30% ficam com a casa. |
| Pote com saldo real | Fica na banca (PostgreSQL). É formado só pelas contribuições; depois de um acerto, os 30% restantes continuam no pote. |

No código, tudo o que sai para o jogador passa pela função `prizeFor` (`jackpot.service.ts`), que devolve só o prêmio. O pote interno, a contribuição do giro e a parcela que não vai para o vencedor ficam no registro de auditoria da rodada, visível na administração.

## Verificação das rodadas

Toda rodada guarda uma semente do servidor (256 bits de `crypto.randomBytes`), o hash SHA-256 dela e a semente do cliente. O histórico e cada mesa abrem uma janela que confere se o hash corresponde à semente.

O alcance dessa verificação é diferente por jogo:

| Jogo | O que a verificação garante |
| :--- | :--- |
| Mines e Crash | **O resultado é recalculável.** O hash da semente é mostrado quando a rodada começa e a semente só é revelada no fim. As posições das minas e o ponto de parada saem de HMAC-SHA-256 sobre a semente do servidor, a semente do cliente e um contador. Qualquer pessoa refaz a conta com `POST /api/games/verify-fair`. |
| Plinko, roleta, caça-níqueis e blackjack | **Só o hash é conferido.** O resultado é sorteado direto com `crypto.randomInt` e não deriva da semente. A semente e o hash chegam juntos, depois do resultado: a conferência mostra que o registro não foi adulterado, não que o sorteio foi aquele. |

Não anuncie os quatro últimos como "comprovadamente justos". Estender a derivação por sementes a eles está no [roteiro](roteiro.md).

Conferir o hash por fora do site:

```bash
echo -n "SEMENTE_DO_SERVIDOR" | sha256sum
```

Recalcular uma rodada de Mines ou Crash (os dados vêm do histórico da rodada):

```bash
curl -s -X POST https://seucassino.com/api/games/verify-fair -H 'Content-Type: application/json' \
  -d '{"serverSeed":"...","clientSeed":"matrix-default","rngVersion":"mines-hmac-shuffle-v1","mineCount":3}'
```

Para o Crash, `rngVersion` é `crash-hmac-v1` (teto de 10.000×) ou `crash-cap-v1-<teto>`.

## Parâmetros de pagamento

Um número por jogo, comum aos modos demonstração e real. O jogador vê o valor ativo em **Como jogar**, em cada mesa, e em `GET /api/games/odds`.

| Jogo | Parâmetro | Padrão | Faixa | Efeito |
| :--- | :--- | :--- | :--- | :--- |
| Blackjack | Retorno do natural (×) | 2,5 | 2 a 2,5 | Quanto o blackjack natural devolve. |
| Roleta | Retorno do pleno (×) | 36 | 30 a 36 | Só o número pleno; as outras apostas seguem a tabela. |
| Mines | Numerador do multiplicador (%) | 97 | 90 a 99 | Retorno de todos os multiplicadores. |
| Crash | Teto do ponto de parada (×) | 10.000 | 2 a 10.000 | Maior multiplicador que uma rodada pode atingir. |
| Plinko | Escala das tabelas (%) | 100 | 50 a 100 | Multiplica todas as faixas. |
| Caça-níqueis | Escala dos prêmios (%) | 100 | 50 a 100 | Multiplica os prêmios de símbolos de todas as máquinas. O prêmio das chaves do Oracle não muda. |

Como funciona:

- O backend lê o arquivo de `GAME_ODDS_FILE` ao iniciar (padrão: `game-odds.json` no diretório de trabalho do processo). Sem arquivo, valem os padrões. Arquivo inválido impede o backend de iniciar.
- `PUT /api/admin/game-odds` (administrador) valida e grava o arquivo. **O valor novo só vale depois de reiniciar o backend.** `GET /api/admin/game-odds` mostra o ativo e o gravado.
- **Não há tela para isso no painel.** A troca é feita pela API ou editando o arquivo. Em contêiner, aponte `GAME_ODDS_FILE` para um diretório persistente e gravável.
- Rodadas de Mines e mãos de blackjack abertas guardam o parâmetro com que começaram.

Para trocar com segurança: agende a manutenção, pare novas apostas, espere as rodadas abertas terminarem (o blackjack guarda mãos em memória), guarde o arquivo anterior, reinicie e confira em demonstração. Para voltar, restaure o arquivo anterior e reinicie.

Aumentar um parâmetro aumenta o maior prêmio possível, e com ele o que a banca reserva por aposta. Confira o retorno com `scripts/measure_returns.ts` (use `GAME_ODDS_FILE` para medir o arquivo novo) antes de reiniciar: com saldo real, nenhum jogo pode devolver 100% ou mais.

### Fechamento mensal

`GET /api/admin/monthly-games?month=AAAA-MM` (administrador) soma, por jogo, as rodadas com saldo real liquidadas no mês (UTC): quantidade, total apostado e total de prêmios. Também não tem tela no painel.

Ao ler o resultado:

- O retorno observado é prêmios ÷ apostas. Em poucos milhares de rodadas ele se afasta bastante do teórico, e um mês de prejuízo em um jogo de margem positiva é possível. Olhe sempre a quantidade de rodadas junto.
- O resultado bruto não inclui custos, impostos nem movimentos do caixa.
- A referência britânica recomenda avaliar o desvio conforme o volume e a volatilidade do jogo, manter os resultados aleatórios e comunicar mudanças de regras: [monitoramento do retorno](https://www.gamblingcommission.gov.uk/authorities/codes-of-practice/guide/page/how-to-calculate-return-to-player-rtp) e [regras de aleatoriedade](https://www.gamblingcommission.gov.uk/strategy/remote-gambling-and-software-technical-standards/rts-7-generation-of-random-outcomes).

O cartão **Banca do cassino** do painel mostra o resultado acumulado dos jogos com saldo real a qualquer momento.
