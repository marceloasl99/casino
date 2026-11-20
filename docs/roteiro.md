# Roteiro

O que falta fazer, em ordem de prioridade. Reúne as propostas ainda abertas da versão 6.0 e o que apareceu na 7.0 e na revisão da documentação. O que já foi entregue está no [CHANGELOG](../CHANGELOG.md); os planos antigos, em [historico/](historico/).

Esforço: **P** até dois dias, **M** até duas semanas, **G** mais que isso. A coluna "Origem" indica o número da proposta no [plano da 6.0](historico/plano-v6.0.md), quando há.

## 1. Antes de abrir apostas reais ao público

Estes itens são riscos de dinheiro, de segurança ou legais. Nenhum é opcional para operar com valores de terceiros.

| Item | Por quê | Esforço | Origem |
| :--- | :--- | :--- | :--- |
| **Tesouraria em XNO: carteira central e pagamento de ganhos** | Hoje o saque sai do endereço Nano da própria conta. Quem ganha mais do que depositou não consegue sacar o ganho até alguém mover XNO à mão, e o XNO de quem perde fica parado no endereço de quem perdeu. Falta uma carteira da casa, a varredura dos depósitos para ela e o saque a partir dela. Ver [nano-cashier.md](nano-cashier.md#onde-ficam-os-xno). | M | novo |
| **Conciliação entre banca, saldos e XNO** | A banca é contábil, em MXC. Nada confere se o saldo real das contas e o saldo de prêmios existem em XNO na carteira do nó. | M | novo |
| **Limites de depósito, de perda e de tempo; pausa e autoexclusão** | Requisito básico de jogo responsável, aplicado no servidor. | M | 14 |
| **Verificação de idade e aceite de termos registrados** | Exigência legal conforme a jurisdição. Hoje há só o aviso no rodapé. | G | 16 |
| **Limite de saque e aprovação manual acima de um valor** | Limita a perda em caso de invasão de conta ou de erro. | M | 24 |
| **Tirar `backend/.env` do git e trocar os segredos** | O arquivo está versionado desde o primeiro commit. | P | 30 |
| **Provedor de envio de e-mail com domínio próprio** | Sem SPF e DKIM os códigos não chegam. A configuração já é feita pelo painel; falta contratar e configurar. | P | 35 |
| **Decidir o retorno de Red Pill e Matrix Code** | Devolvem 46% e 51%, contra cerca de 94% das outras máquinas. Ou se ajusta a tabela, ou se assume e se informa. | P | novo |
| **Ajuste de saldo real com controle** | O painel credita saldo real sem depósito, com um clique. Exigir motivo obrigatório e segunda aprovação, ou restringir a correções com referência a um depósito. | P | novo |
| **O painel não deve liberar o caixa em HTTP sozinho** | Ativar LIVE pelo painel liga `NANO_ALLOW_HTTP_LIVE=true`. Em produção isso precisa ser desfeito à mão. | P | novo |
| **Segundo fator no login e no saque (aplicativo autenticador)** | O saque já pede código por e-mail; o login não tem segundo fator. | M | 21 |

## 2. Operação

| Item | Por quê | Esforço | Origem |
| :--- | :--- | :--- | :--- |
| **Alertas** | Retorno fora da faixa, saque grande, saldo livre da banca baixo, nó fora de sincronia, disco cheio. O disco do servidor de homologação já encheu por causa do nó. | M | 28 |
| **Tela para parâmetros de pagamento e fechamento mensal** | As rotas existem; o painel não tem tela. Hoje é por API ou editando arquivo. | P | novo |
| **Painel único em `/admin`**, absorvendo o `admin.html` | O painel atual é um arquivo estático fora do build, sem testes, e já ficou quebrado sem ninguém notar. A página `/admin` do site está em inglês e cobre pouco. | M | 25 |
| **Liga e desliga por mesa e modo manutenção** | Tirar uma mesa do ar sem publicar versão. | P | 29 |
| **Jackpot no livro-razão** | O pote real já fica no PostgreSQL, dentro da banca. Falta lançar contribuição e prêmio como linhas próprias. | P | 26 |
| **Poda ou disco dedicado para o nó Nano** | A base da rede principal não cabe no disco do servidor de homologação. | P | 34 |
| **Conciliação Nano com cursor por conta** | A leitura do histórico inteiro a cada consulta não escala. | M | 33 |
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
