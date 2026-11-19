# Caixa cripto do xCyber MatriX

## Escolha da rede

O requisito adotado foi taxa de transferência zero no protocolo. Nano permite enviar o ativo nativo XNO sem descontar taxa do valor. O operador ainda precisa custear nó, armazenamento e geração de trabalho. Uma corretora pode cobrar pelo saque. XNO tem preço variável. A Kraken permite comprar e retirar o ativo. A presença em uma corretora comprova um caminho de acesso, mas a adoção entre os jogadores do cassino continua por validar. [Protocolo Nano](https://docs.nano.org/what-is-nano/overview/) · [Disponibilidade na Kraken](https://www.kraken.com/buy/nano)

Se a prioridade comercial for receber uma stablecoin de carteiras que os jogadores já usam, Polygon PoS suporta USDC nativo. Cada transação tem custo em POL. Oferecer custo zero ao jogador exige que o operador pague inclusive pelo envio de entrada, por meio de um fluxo compatível com a carteira de origem. Uma transferência iniciada na interface de uma corretora continua sujeita às regras dela. Esta alternativa exige orçamento de gas e confirmação de cobertura das carteiras do público. [Polygon](https://docs.polygon.technology/tools/dApp-development/common-tools/remix/) · [USDC na Polygon](https://developers.circle.com/circle-mint/supported-chains-and-currencies)

## Fluxo implementado

1. Na página Carteira, o usuário autenticado abre a carteira Nano. O backend associa a conta do cassino a um índice único no PostgreSQL. O nó deriva e mantém o endereço e as chaves. Novas consultas devolvem o mesmo endereço.
2. Para depositar, o jogador envia XNO para esse endereço pela rede indicada. A tela distingue valores a receber de saldo confirmado. O comando de recebimento processa até oito blocos confirmados por consulta. A carteira do nó também pode receber automaticamente.
3. Para sacar, o jogador informa endereço e quantidade, revisa o destino e confirma. O servidor valida o endereço no nó e verifica o saldo confirmado em unidades inteiras de até 30 casas decimais. O pedido fica gravado antes da transmissão. Há no máximo um saque sem confirmação por usuário.
4. Em caso de timeout, a carteira permite retomar o mesmo pedido. A aplicação reutiliza o identificador persistido no comando de envio do nó. A confirmação confere a conta de origem, o destino, o valor e o bloco confirmado. A tela registra o hash do saque.
5. O saldo XNO depende da cadeia. Créditos demo e saldos MXC legados têm contabilidade própria. A conversão XNO/MXC e o uso de ativos reais nos jogos dependem de decisão sobre denominação, cotação, validade da oferta e arredondamento.

## Homologação

O código foi compilado em frontend e backend. Uma instância Nano V28.2 em rede dev isolada e um PostgreSQL descartável receberam a migração. O teste com o navegador Chromium em 390 px abriu a carteira, recebeu 5 XNO de teste, enviou 2,25 e mostrou 2,75 de saldo. O teste de integração confirmou precisão, saldo insuficiente, perda de resposta após transmissão, tentativa concorrente com outro identificador, repetição com o mesmo identificador, recusa de alteração do pedido e validação da rede. A perda de resposta foi induzida depois que o nó retornou um bloco válido.

Para reproduzir, use uma base exclusiva de testes e uma carteira financiada de rede dev em um nó privado. Configure DATABASE_URL, NANO_NETWORK=dev, NANO_RPC_URL, NANO_WALLET_ID e NANO_TEST_FAUCET (endereço financiado da carteira dev). No backend, execute `npm ci`, `npx prisma generate`, `npx prisma migrate deploy` e `npm run build`. Na raiz execute `node scripts/test_nano_cashier.cjs`. Esse teste cria uma conta e consome fundos de teste. O frontend usa as rotas autenticadas sob `/api/wallet/nano`. [Comandos RPC de Nano](https://docs.nano.org/commands/rpc-protocol/)

## Plano de ativação com valores reais

1. Definir países de operação e de atendimento e validar a autorização para receber criptoativos de jogadores. Para atendimento no Brasil, conferir a situação vigente com a Secretaria de Prêmios e Apostas. As orientações oficiais sobre aportes em apostas de quota fixa vedam criptoativos. [Ministério da Fazenda](https://www.gov.br/fazenda/pt-br/composicao/orgaos/secretaria-de-premios-e-apostas/apostas-de-quota-fixa)
2. Validar a demanda por XNO com as carteiras e corretoras usadas pelos jogadores. Se a prioridade for USDC com gas patrocinado, substituir o adaptador e testar depósitos originados em cada carteira suportada.
3. Definir tratamento contábil e de câmbio antes de ligar saldo cripto a apostas. Implementar os controles de identidade, autorização de saque, limites e monitoramento adequados à operação.
4. Preparar domínio HTTPS e nó sincronizado. Usar carteira dedicada e RPC privado com controle de acesso. O nó permite movimentar fundos. Manter as chaves e o identificador da carteira fora do repositório. Fazer backup consistente da carteira do nó, dos identificadores de envio e do PostgreSQL. Ensaiar restauração e reconciliar pedidos pendentes com os blocos antes de retomar envios. Restaurar só a seed não recupera a deduplicação de pedidos.
5. Publicar a migração aditiva e os builds em janela de implantação. Configurar o nó aprovado no ambiente do backend. A integração verifica o bloco de origem da rede e exige HTTPS para live. Testar a validação de titularidade, reconciliação, indisponibilidade do nó e recuperação do extrato. Uma transferência real de homologação exige autorização expressa para endereço e valor.

Nesta entrega, a migração e a movimentação foram exercitadas no ambiente isolado. A porta 80 continua servindo a versão de demonstração.
