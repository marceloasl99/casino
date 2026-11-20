# Banca do cassino (v7.0)

A banca é o caixa do cassino para apostas com **saldo real**. Ela garante três coisas:

1. **Todo prêmio sai do saldo de prêmios.** Não existe outra fonte de dinheiro para pagar jogador.
2. **Nenhuma aposta é aceita sem saldo para o maior prêmio que ela pode gerar.** O valor fica reservado enquanto a rodada está aberta.
3. **O lucro é repartido.** Uma parte fica retida para o cassino (40% por padrão) e o resto volta para o saldo de prêmios.

A banca não altera sorteios. Ela só decide se uma aposta pode ser aceita e até quanto uma rodada pode pagar. O modo demonstração não passa pela banca.

A banca só aparece para administradores: no painel (`/admin.html`, cartão **Banca do cassino**) e em `/api/admin/bank`. Mesmo com o painel aberto sem login, quem não está no site com uma conta administradora não vê nada dela.

## Os saldos

| Saldo | O que é |
| :--- | :--- |
| Saldo de prêmios | De onde sai todo prêmio. Cresce com aportes e com a parte do lucro que não é retida. |
| Reservado em rodadas abertas | Parte do saldo de prêmios comprometida com rodadas em andamento. |
| Livre para novas apostas | Saldo de prêmios menos o reservado. |
| Lucro retido | A parte do lucro que fica com o cassino. Não paga prêmios. |
| Arrecadado em caixa | Saldo de prêmios mais lucro retido. |
| Pote do jackpot | Dinheiro do jackpot real. Fica fora do saldo de prêmios e só recebe contribuições dos giros. |

## Como o lucro é repartido

A banca acompanha o resultado acumulado dos jogos (apostas menos prêmios) e guarda a maior marca que ele já atingiu.

- Quando a casa ganha uma rodada, o valor primeiro **repõe o que o saldo de prêmios pagou** desde a última marca. Só o que passar da marca é lucro novo.
- Do lucro novo, a retenção (40% por padrão) vai para o lucro retido e o restante vai para o saldo de prêmios.
- Quando um jogador ganha, o prêmio líquido sai inteiro do saldo de prêmios. O lucro retido não é tocado.

Exemplo, com retenção de 40% e banca recém-aberta:

| Rodada | Resultado para a casa | Saldo de prêmios | Lucro retido |
| :--- | :--- | :--- | :--- |
| Jogador perde 10,00 | +10,00 | +6,00 | +4,00 |
| Jogador ganha 1,00 líquido | −1,00 | −1,00 | 0 |
| Jogador perde 10,00 | +10,00 | +1,00 (reposição) + 5,40 | +3,60 |

Reter uma parte de cada rodada ganha, sem olhar o acumulado, esvaziaria o saldo de prêmios: nos jogos de retorno alto a casa ganha e perde quase o mesmo valor, e a retenção sairia de dinheiro que ainda vai voltar aos jogadores. Por isso a retenção incide só sobre o lucro de verdade.

## Limite por rodada

Cada rodada pode comprometer, no máximo, uma parte do saldo livre (25% por padrão). Isso impede que uma única aposta reserve a banca inteira e bloqueie as outras mesas, e que um prêmio grande esvazie a banca de uma vez.

O que isso significa em cada jogo:

| Jogo | O que a banca reserva | Efeito para o jogador |
| :--- | :--- | :--- |
| Plinko | Aposta × maior multiplicador da tabela escolhida | Aposta acima do limite é recusada, com o máximo aceito na mensagem |
| Roleta | O melhor resultado possível para as fichas colocadas | Idem |
| Caça-níqueis | O maior prêmio do giro (todas as linhas no melhor símbolo; 500× no Morpheus) | Idem. Rodadas grátis ficam guardadas se faltar saldo no momento |
| Blackjack | Aposta × fator do blackjack natural, mais as apostas de dobrar e dividir | Aposta, dobra ou divisão acima do limite é recusada |
| Mines | O prêmio da próxima casa, uma casa por vez | Se a casa seguinte não couber, a rodada para de crescer e o jogador retira o acumulado |
| Crash | Aposta × multiplicador que a banca cobre | A rodada nasce com retirada automática nesse multiplicador |

Com o saldo de prêmios zerado, todas as mesas recusam apostas com saldo real. O jogador vê só o limite de aposta da mesa, nunca o saldo da banca.

## Jackpot com saldo real

O pote do jackpot real fica guardado na banca e é formado só por contribuições: 2% de cada giro pago. No acerto, o vencedor recebe 70% do pote e os 30% restantes ficam no pote como ponto de partida do próximo prêmio. Não há mais semente fixa paga pela casa: com a semente antiga, a casa perdia dinheiro em apostas pequenas, porque a chance de acerto não depende do valor apostado.

O pote de demonstração continua como antes (semente fixa, no Redis).

## Operações do administrador

No cartão **Banca do cassino** do painel:

- **Aportar em prêmios**: coloca dinheiro no saldo de prêmios.
- **Retirar de prêmios**: só do saldo livre, nunca do que está reservado.
- **Passar retido para prêmios**: usa lucro retido para aumentar o saldo de prêmios.
- **Sacar lucro retido**: registra a retirada do lucro pelo cassino.
- **Regras**: retenção do lucro (0 a 100%) e limite por rodada (1 a 100% do saldo livre). A retenção nova vale para o lucro que entrar depois.

Cada movimento entra no extrato da banca com o valor, quem fez e a observação, e também no registro de ações do painel.

## Abertura da banca

Na primeira vez que o backend 7.0 inicia, a banca é aberta com o que o cassino já arrecadou em saldo real: apostas menos prêmios, segundo o livro-razão. Desse valor sai primeiro o pote do jackpot (só a parte que veio de contribuições) e o restante é repartido pela regra de retenção. Se o resultado acumulado for zero ou negativo, a banca abre vazia e as mesas só aceitam apostas com saldo real depois de um aporte.

## Rodadas interrompidas

- Plinko, roleta, caça-níqueis e blackjack: se o backend parar no meio de uma rodada, a aposta volta para o jogador e a reserva é solta quando o backend inicia de novo (e a cada 10 minutos). Rodada com resultado já gravado nunca é devolvida.
- Mines com saldo real aberto há mais de 24 horas: a rodada é retirada pelo valor acumulado, ou a aposta volta se nenhuma casa foi aberta.

## Retorno das máquinas de caça-níqueis

A simulação feita para dimensionar a banca mostrou que três máquinas devolviam mais do que recebiam. Elas foram corrigidas com um fator sobre a tabela de prêmios; as outras três não foram alteradas.

| Máquina | Retorno medido antes | Retorno na 7.0 | Maior prêmio reservado por giro |
| :--- | :--- | :--- | :--- |
| Morpheus MegaWays | 1.121% | 94,3% | 500× (teto novo) |
| Neon Vault | 102,4% | 93,8% | 413× |
| Cyber Fruits | 101,4% | 94,1% | 325× |
| The Oracle (com rodadas grátis) | 88,5% | sem alteração | 402× |
| Matrix Code | 50,6% | sem alteração | 300× |
| Red Pill | 46,3% | sem alteração | 100× |

Os valores são de simulações de 1,2 a 1,5 milhão de giros por máquina e não incluem os 2% que vão para o jackpot. Em 1,5 milhão de giros por máquina nenhum prêmio passou do valor reservado. Red Pill e Matrix Code devolvem bem menos que os cerca de 96% que a documentação anterior afirmava; ajustar é uma decisão de produto, e a escala geral dos caça-níqueis continua disponível nos parâmetros dos jogos.

## API (só administradores)

| Rota | O que faz |
| :--- | :--- |
| `GET /api/admin/bank` | Saldos, regras, limite por rodada atual, rodadas abertas e extrato. |
| `POST /api/admin/bank/allocate` | `{amountMxc, note}`. Aporte em prêmios. |
| `POST /api/admin/bank/withdraw` | Retirada do saldo livre de prêmios. |
| `POST /api/admin/bank/retained-to-pool` | Passa lucro retido para prêmios. |
| `POST /api/admin/bank/withdraw-retained` | Saque do lucro retido. |
| `PUT /api/admin/bank/config` | `{retainPercent, maxRoundPercent}`. |

Para o jogador, uma aposta recusada pela banca responde `409` com `code: "BANK_LIMIT"`, a mensagem e, quando há, `maxBetCents`.

## Banco de dados

Migration `20261120100000_house_bank`, só com acréscimos: tabela `HouseBank` (uma linha), tabela `BankEntry` (extrato) e coluna `GameSession.bankReserve`.

## Testes

```bash
MATRIX_TEST_DATABASE_URL=postgresql://.../matrix_test MATRIX_TEST_REDIS_URL=redis://127.0.0.1:6379/5 node scripts/bank/e2e.mjs
```

O teste zera a banca do banco de teste e percorre, com apostas em saldo real: mesas fechadas sem saldo, limite por jogo, repartição do lucro com resultados escolhidos, teto de Mines e Crash, jackpot pago só com o pote, operações do administrador, devolução de rodada interrompida e 126 apostas concorrentes de três jogadores conferidas no centavo com o livro-razão (19 verificações).

## Limites conhecidos

- A banca é contábil, em MXC. Ela não confere se o valor existe em XNO na carteira do nó: isso continua sendo responsabilidade do caixa.
- O teto de 500× do Morpheus corta um prêmio que passe disso. Nas simulações o maior prêmio ficou perto de 136×.
- Com vários processos de backend, a linha da banca serializa as apostas com saldo real (uma transação por vez). É o que garante a regra, e na instalação padrão, com um processo, não é perceptível.
