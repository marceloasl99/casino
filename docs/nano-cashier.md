# Caixa Nano (XNO)

O caixa recebe e envia XNO por um nó Nano controlado pela própria casa. Não há gateway nem processador de pagamento de terceiros: a casa custodia as chaves, na carteira do nó.

Este documento explica como o caixa funciona e quais são as regras do dinheiro. Para trocar de modo, simular depósitos e migrar de servidor, veja [implantacao-e-operacao-crypto.md](implantacao-e-operacao-crypto.md). O código fica em `backend/src/modules/nano/`.

## Em resumo

| Assunto | Regra |
| :--- | :--- |
| Cotação | Fixa no código: 1 XNO = 1.000 MXC. |
| Quem pode usar | Conta com e-mail confirmado. |
| Depósito | Cada conta tem um endereço próprio. O crédito entra depois da confirmação do bloco, uma vez por bloco. |
| Saque | Mínimo de 10 XNO, com código enviado por e-mail a cada pedido novo. No modo padrão **Cold Wallet** (`v8.2`), pedidos entram em `PENDING_AUDIT` para conferência individual e liquidação em até 24 horas (exportação diária `.json` e revisão offline em `tools/cold-wallet-reviewer.html`). |
| De onde sai o saque | **Do endereço Nano da própria conta.** Ver [Onde ficam os XNO](#onde-ficam-os-xno). |
| Redes | `dev` (testes, movimenta saldo de demonstração) e `live` (rede principal, saldo real). |
| HTTPS | A rede `live` só responde em HTTPS, salvo `NANO_ALLOW_HTTP_LIVE=true`. |

## Por que Nano

O requisito adotado foi taxa de transferência zero no protocolo. O Nano envia o ativo nativo sem descontar taxa do valor. Continuam por conta do operador o nó, o armazenamento e a geração de trabalho de cada bloco; uma corretora pode cobrar pelo saque dela; e o preço do XNO varia. Estar listado em uma corretora mostra um caminho de acesso, mas a adoção entre os jogadores do cassino ainda precisa ser validada. [Protocolo Nano](https://docs.nano.org/what-is-nano/overview/) · [Disponibilidade na Kraken](https://www.kraken.com/buy/nano)

A alternativa considerada foi USDC na Polygon, para receber uma moeda estável de carteiras que os jogadores já usam. Cada transação lá custa gás em POL; oferecer custo zero ao jogador exigiria que o operador pagasse também o envio de entrada. Essa troca pede outro adaptador, orçamento de gás e confirmação de quais carteiras o público usa. [USDC na Polygon](https://developers.circle.com/circle-mint/supported-chains-and-currencies)

## Como funciona

**Depósito**

1. Na página Carteira, a conta recebe um endereço Nano. O backend guarda um índice único por conta; o nó deriva o endereço e mantém a chave. O endereço é sempre o mesmo.
2. O jogador envia XNO para esse endereço.
3. O botão de receber processa até oito blocos confirmados por vez. A carteira do nó também pode receber sozinha.
4. O backend lê o histórico da conta no nó e credita cada bloco de recebimento confirmado, uma única vez. O crédito aparece no saldo real (ou no saldo de demonstração, na rede `dev`).

**Saque**

1. O jogador informa o endereço de destino e a quantidade, revisa e pede o código.
2. O servidor confere o pedido (endereço válido, mínimo, saldo, nenhum saque pendente) e envia um código de 6 números ao e-mail da conta. O código vale 10 minutos, tem cinco tentativas e fica preso àquele pedido: identificador, destino, valor e rede.
3. Com o código, o servidor debita o saldo e grava o pedido na mesma transação em `PENDING_AUDIT` (no modo Cold Wallet padrão) ou envia pelo nó local se `NANO_CASHOUT_MODE=hot_wallet` estiver explícito.
4. Na revisão diária offline (`tools/cold-wallet-reviewer.html`), cada saque é auditado contra aportes Cash-In e jogadas reais; aprovações geram `settlement.json` com hash on-chain, e recusas disparam estorno atômico em MXC (`WITHDRAW_REFUND`) para a carteira do jogador.
5. No modo hot wallet ou após importação do settlement, a tela mostra o hash do saque ou o motivo da recusa.

## Onde ficam os XNO

Cada conta tem o próprio endereço na carteira do nó, e **o saque de uma conta sai do endereço dela**. O servidor exige as duas coisas: saldo em MXC suficiente e XNO confirmado suficiente naquele endereço.

Isso tem três consequências que a operação precisa conhecer:

- **Quem ganha mais do que depositou não consegue sacar o ganho sozinho.** O saldo em MXC cresce, mas o endereço da conta só tem o XNO que ela depositou. O saque é recusado com "Saldo confirmado insuficiente" até a casa enviar XNO para o endereço daquela conta.
- **O XNO de quem perde fica parado no endereço de quem perdeu.** Ele pertence à casa (a chave está na carteira do nó), mas não vai sozinho para lugar nenhum.
- **Não há carteira central nem varredura.** Mover XNO entre endereços da carteira é feito à mão, pelo RPC do nó (`send`), fora do sistema.

A [banca](banca.md) é a contabilidade em MXC: ela não sabe quanto XNO existe em cada endereço. Antes de liberar valores, concilie o saldo real de cada conta com o saldo do endereço dela no nó. A especificação completa da **tesouraria de produção (Hot/Cold Wallet, Sweep Worker, saques em 3 Tiers, PoW dedicado e reconciliação com Circuit Breaker)** está na Wave 2 de [plano.md](../plano.md#2-produção-da-carteira-e-tesouraria-nano-xno) e no [roteiro](roteiro.md).

## Modos e configuração

O caixa só liga quando `NANO_NETWORK`, `NANO_RPC_URL` e `NANO_WALLET_ID` estão todos válidos. O backend confere a versão do nó contra o bloco gênesis da rede escolhida, então um nó de outra rede é recusado.

| Modo | Rede | O que movimenta | Apostas com saldo real |
| :--- | :--- | :--- | :--- |
| Desligado | — | Nada. A tela do caixa some. | Bloqueadas |
| Simulador | `dev`, com `NANO_SIMULATOR=true` | Saldo de demonstração, com um nó simulado | Bloqueadas |
| Testes | `dev`, com nó Nano de testes | Saldo de demonstração | Bloqueadas |
| Produção | `live` | Saldo real, com XNO de verdade | Liberadas com `ALLOW_REAL_BETTING=true` |

Contas e pedidos de saque são separados por rede. Quando a rede ou a carteira muda e a conta não tem saque pendente, o endereço dela é derivado de novo na carteira atual.

Todas as variáveis estão em [configuracao.md](configuracao.md#backend-caixa-nano). A troca de modo pelo painel ou pelo script está em [implantacao-e-operacao-crypto.md](implantacao-e-operacao-crypto.md).

## Regras financeiras

- **Conversão:** o crédito de depósito arredonda para baixo; o débito de saque arredonda para cima. O jogador nunca retira mais do que o saldo dele.
- **Crédito único:** a tabela `NanoDeposit` tem chave única por bloco. Um depósito recebido sozinho pelo nó também é creditado, na consulta seguinte.
- **Reserva antes do envio:** o débito do saque e o pedido são gravados juntos, antes da chamada ao nó.
- **Repetição segura:** repetir um saque com o mesmo identificador e os mesmos dados não debita nem envia de novo, e não pede outro código. Com outro valor ou destino, responde 409.
- **Um saque pendente por conta:** um pedido novo só entra depois de o anterior ser confirmado.
- **E-mail confirmado:** depósito e saque exigem conta com e-mail confirmado (`403 EMAIL_NOT_VERIFIED`). Regras dos códigos em [contas-e-email.md](contas-e-email.md).
- **Saque pela gestão:** `POST /api/crypto-admin/test-withdraw` não passa pelo código do jogador. Fica no registro de ações.
- **Livro-razão:** depósitos geram `DEPOSIT_CRYPTO` e saques geram `WITHDRAW_CRYPTO`.

Valores na rede são tratados em `raw`, com inteiros de precisão arbitrária (1 XNO = 10^30 raw).

## Operação do nó

- O nó precisa estar sincronizado e com a carteira desbloqueada. Com a carteira bloqueada, envio e recebimento falham.
- O RPC do nó **não tem autenticação**. Ele deve escutar só em `127.0.0.1` ou em rede interna, nunca na internet.
- A seed da carteira dá controle total sobre os fundos. Guarde uma cópia fora do servidor.
- Restaurar só a seed não recupera o controle de pedidos repetidos: o backup precisa incluir o PostgreSQL.
- Valide o fluxo primeiro na rede `dev`. Só depois aponte para `live`.
- A base de dados da rede principal é grande e cresce durante a sincronização. Reserve um disco para ela (ver [Limites conhecidos](#limites-conhecidos)).

Como subir o nó e criar a carteira: [manual de instalação](manual-de-instalacao-e-seguranca.md#7-nó-nano-rede-principal).

## Testes

`scripts/nano-cashier/e2e.mjs` sobe o backend e um simulador do RPC e percorre 17 cenários: depósito, concorrência, saque, repetição do mesmo pedido, falha de envio, depósito simulado, aposta com saldo real e painel. `scripts/test_nano_cashier.cjs` exercita um nó Nano de verdade na rede de testes. Como rodar os dois: [testes.md](testes.md).

O simulador imita as chamadas que o código usa, mas não é um nó.

## Antes de operar com valores reais

1. **Autorização.** Defina os países de operação e confirme a autorização para receber criptoativos de jogadores. Para atender no Brasil, confira a situação com a Secretaria de Prêmios e Apostas: as orientações oficiais sobre aportes em apostas de quota fixa vedam criptoativos. [Ministério da Fazenda](https://www.gov.br/fazenda/pt-br/composicao/orgaos/secretaria-de-premios-e-apostas/apostas-de-quota-fixa)
2. **Demanda.** Valide o XNO com as carteiras e corretoras que os jogadores usam.
3. **Tesouraria.** Decida como o XNO circula entre os endereços das contas e como os ganhos serão pagos (ver [Onde ficam os XNO](#onde-ficam-os-xno)). Defina o tratamento contábil e de câmbio: a cotação é fixa e o preço do XNO não é.
4. **Controles.** Identidade, limites de saque, aprovação manual acima de um valor e monitoramento, conforme a operação.
5. **Infraestrutura.** Domínio com HTTPS, nó sincronizado, RPC em rede interna, `NANO_ALLOW_HTTP_LIVE=false`.
6. **Backup.** Carteira do nó, seed e PostgreSQL, com restauração ensaiada. Concilie os pedidos pendentes com os blocos antes de retomar envios depois de uma restauração.
7. **Ensaio.** Depósito repetido, saque repetido com o mesmo identificador, falha de envio seguida de nova consulta e reinício do servidor. Uma transferência real de teste precisa de autorização expressa para o endereço e o valor.

A lista geral, com contas, banca e servidor, está no [manual de instalação](manual-de-instalacao-e-seguranca.md#11-antes-de-abrir-ao-público).

## Limites conhecidos

- **Sem carteira central.** O saque depende do XNO no endereço da própria conta (ver acima).
- **Conciliação pelo histórico inteiro.** A cada consulta o backend lê todo o histórico da conta no nó. Serve para poucas contas; com volume, será preciso guardar um cursor por conta.
- **Repetição do envio no nó.** A proteção contra envio em dobro depois de um tempo esgotado depende de o nó tratar o identificador do `send` como único. Isso foi exercitado na rede de testes e no simulador, não com um saque real na rede principal.
- **Sem estorno automático.** Um saque cujo envio falha fica pendente, com o saldo debitado, até ser reenviado.
- **Disco do nó.** Em 20/11/2026 a base da rede principal crescia cerca de 540 MB por hora durante a sincronização e encheu um disco de 30 GB. A rede completa precisa de disco dedicado, poda da base, ou de parar a sincronização enquanto o ambiente for só de teste.
- **Código legado.** `backend/src/modules/webhooks/` é do gateway anterior e está inacessível (as rotas respondem 503). Pode ser removido.

O estado do servidor de homologação e o registro de cada publicação estão em [historico/publicacoes.md](historico/publicacoes.md).
