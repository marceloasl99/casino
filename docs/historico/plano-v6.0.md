# Versão 6.0: o que entrou e o que propomos a seguir

> **Documento histórico.** Registra a entrega da 6.0 e as propostas como foram escritas na época. A lista atual de pendências, com o que a 7.0 já entregou, está no [roteiro](../roteiro.md). Entregues depois deste documento: a proposta 27 (limites de risco pela banca) e parte da 26 (pote do jackpot real no PostgreSQL), ambas na 7.0.

A lista completa de mudanças está no [CHANGELOG](../../CHANGELOG.md). Este documento resume a entrega, registra como ela foi verificada e traz as propostas de novas funcionalidades, em ordem de valor para o jogador e para a operação.

## Entregue na 6.0

| Frente | Resumo | Onde |
| :--- | :--- | :--- |
| Visual | Lobby em galeria com capa por mesa, cabeçalho da mesa com a capa, ranking, resumo do histórico, marca e ícones | `frontend/src/app/lobby`, `components/shell`, `app/ranking`, `components/ui/HistorySummary.tsx` |
| Imagens | 16 capas novas (1200×900 e 600×450, WebP), ícone, ícones de aplicativo e imagem de compartilhamento | `frontend/public/matrix/tables`, `frontend/public/brand`, `frontend/src/app/icon.svg` |
| Animações | Rolos, roleta, Plinko, Crash, Mines e Blackjack refeitos ou polidos; contador de dígitos do jackpot; contagem de valores | `components/casino/*`, `components/fx/*`, `games.css` |
| Sons | Motor de áudio novo, sons contínuos, música ambiente opcional | `frontend/src/lib/sound.ts` |
| Jackpot | Só o prêmio em jogo é público | `backend/src/modules/games/slots/jackpot.service.ts` |
| Funcionalidades | Favoritas e recentes, busca rápida, ranking, resumo com gráfico, instalação como aplicativo | ver CHANGELOG |
| Contas | Cadastro com e-mail confirmado, código por e-mail em cada saque, Minha conta, recuperação de senha e gestão de contas no painel | [contas-e-email.md](../contas-e-email.md) |

### Como as capas foram feitas

Os 16 mestres (1600×1200) estão em `design-system/xcyber-matrix-casino/tables/`. O script `scripts/build_table_art.py` gera as versões usadas pelo site. Para trocar uma capa, substitua o mestre e rode o script.

### Como foi verificado

- Rodadas reais de cada jogo em um ambiente isolado (banco e Redis próprios), com capturas de tela em sequência para conferir as animações.
- Jackpot forçado em demonstração: a tela, as respostas da API e os quadros do WebSocket não mostram percentuais nem o pote interno.
- Cada efeito sonoro renderizado fora do tempo real e medido: nenhum silencioso, nenhum estoura, inclusive com jackpot, grande prêmio, explosão e retirada tocando juntos no volume máximo.
- Par de cores do gráfico (ganho `#19a78c`, perda `#e0504f`) aprovado no validador de separação para daltonismo.
- Lobby em 1920, 1366 e 390 px sem rolagem horizontal.

- Contas e e-mail: `scripts/accounts/e2e.mjs` (42 verificações na época; 46 hoje) e `scripts/nano-cashier/e2e.mjs` (17 cenários, com o saque por código), além dos fluxos percorridos no navegador: cadastro, código, caixa fechado e aberto, saque, troca de senha e de e-mail, recuperação, bloqueio com a aba aberta e o painel de gestão, incluindo nomes e e-mails com HTML gravados direto no banco.

Para o visual, as animações e os sons não há testes automatizados no repositório; os roteiros acima foram executados manualmente com Playwright. Ver proposta 31.

## Propostas de novas funcionalidades

Esforço: **P** até dois dias, **M** até duas semanas, **G** mais que isso.

### Para o jogador

| # | Proposta | Por que vale | Esforço |
| :-- | :--- | :--- | :-- |
| 1 | **Corridas semanais com prêmio**: o ranking da 6.0 passa a pagar os primeiros colocados ao fim do período | Dá motivo para voltar toda semana; usa a base que já existe | M |
| 2 | **Missões diárias e conquistas** com experiência e níveis | Objetivos curtos aumentam o tempo de sessão sem depender de bônus em dinheiro | M |
| 3 | **Apostas automáticas com regras**: parar ao ganhar X, ao perder Y, dobrar após perda, em Crash, Plinko, Mines e Roleta | Pedido comum de jogadores frequentes; é quase todo no frontend | P |
| 4 | **Novos jogos no mesmo motor**: Dados, Limbo, Hi-Lo, Keno, Roda da fortuna, Torre | Cada um reutiliza carteira, sorteio verificável e histórico | P cada |
| 5 | **Página pública da rodada**: link compartilhável com o resultado e a verificação embutida | Transparência e divulgação espontânea | M |
| 6 | **Rakeback e níveis VIP**: devolve parte do volume apostado conforme o nível | Fideliza quem aposta com saldo real | M |
| 7 | **Códigos promocionais e bônus de depósito** com exigência de volume | Aquisição; exige contabilidade de bônus separada do saldo real | G |
| 8 | **Programa de indicação** | Aquisição com custo variável | M |
| 9 | **Chat e gorjetas entre jogadores** | Comunidade; exige moderação | G |
| 10 | **Modo anônimo** no ranking e nas rodadas ao vivo | Privacidade; hoje o nome de usuário é sempre público | P |
| 11 | **Central de avisos e notificações** no aplicativo instalado | Avisa depósito confirmado, saque enviado, corrida encerrando | M |
| 12 | **Inglês e espanhol** | Amplia o público | M |
| 13 | **Favoritas sincronizadas com a conta** | Hoje ficam só no navegador | P |

### Jogo responsável e conformidade

| # | Proposta | Por que vale | Esforço |
| :-- | :--- | :--- | :-- |
| 14 | **Limites de depósito, de perda e de tempo**, pausa e autoexclusão, aplicados no servidor | Requisito básico para operar com dinheiro real | M |
| 15 | **Lembrete de sessão**: aviso periódico com tempo jogado e resultado | Complementa a 14; pode sair antes | P |
| 16 | **Verificação de idade e aceite de termos** registrados | Exigência legal conforme a jurisdição | G |
| 17 | **Exportar histórico e extrato** (CSV) | Pedido recorrente e útil para auditoria | P |

### Confiança

| # | Proposta | Por que vale | Esforço |
| :-- | :--- | :--- | :-- |
| 18 | **Par de sementes por jogador, com contador de rodadas e rotação** | Padrão do mercado: o jogador vê o hash antes de apostar e confere uma série inteira ao girar a semente | M |
| 19 | **Verificador independente**: página estática ou script que confere a rodada sem depender do site | Prova que a verificação não é feita pela própria casa | P |
| 20 | **Retorno observado por jogo publicado** | Mostra o retorno real ao lado do teórico | P |

### Caixa e segurança da conta

| # | Proposta | Por que vale | Esforço |
| :-- | :--- | :--- | :-- |
| 21 | **Segundo fator (TOTP)** no login e no saque | Protege saldo real. **Parte entregue na 6.0:** o saque já pede um código enviado por e-mail; falta o aplicativo autenticador e o segundo fator no login | M |
| 22 | **Endereços de saque salvos** e lista de permissão | Reduz erro de digitação e desvio de saque | P |
| 23 | ~~Recuperação de conta por e-mail~~ | **Entregue na 6.0**, junto com o cadastro com e-mail confirmado | — |
| 24 | **Limite de saque e aprovação manual** acima de um valor; separação entre carteira quente e fria | Limita a perda em caso de invasão | M |

### Operação

| # | Proposta | Por que vale | Esforço |
| :-- | :--- | :--- | :-- |
| 25 | **Painel único em `/admin`**, absorvendo o `admin.html` | Remove o painel temporário. **Parte entregue na 6.0:** o `admin.html` ganhou a gestão de contas e o registro de quem fez o quê | M |
| 26 | **Jackpot no livro-razão**: contribuição, prêmio e parcela da casa lançados, pote guardado no PostgreSQL | Hoje o pote vive só no Redis e não aparece na contabilidade | M |
| 27 | **Limites de risco**: aposta máxima por jogo calculada pela banca e prêmio máximo por rodada | Protege a casa de uma sequência improvável | M |
| 28 | **Alertas**: retorno fora da faixa, saque grande, nó Nano fora de sincronia, disco cheio | O disco do servidor de homologação chegou a 100% durante esta entrega por causa do nó Nano | M |
| 29 | **Liga e desliga por mesa** e modo manutenção | Permite tirar uma mesa do ar sem publicar versão | P |

### Engenharia

| # | Proposta | Por que vale | Esforço |
| :-- | :--- | :--- | :-- |
| 30 | **Tirar `backend/.env` do git e trocar os segredos** | Está versionado desde o primeiro commit | P |
| 31 | **Testes dos motores e roteiros de tela em CI** | Os roteiros desta entrega viram testes permanentes | M |
| 32 | **Mãos de blackjack no banco** | Hoje ficam em memória e se perdem ao reiniciar | M |
| 33 | **Conciliação Nano com cursor por conta** | A leitura do histórico inteiro a cada consulta não escala | M |
| 34 | **Poda ou disco dedicado para o nó Nano** | A base da rede principal cresce cerca de 540 MB por hora durante a sincronização | P |

### Contas e e-mail (surgidas nesta entrega)

| # | Proposta | Por que vale | Esforço |
| :-- | :--- | :--- | :-- |
| 35 | **Provedor de envio com domínio próprio** (SPF, DKIM) | Sem isso os e-mails não chegam à caixa de entrada. Hoje o servidor de homologação não envia e-mail nenhum. A configuração já pode ser feita pelo painel; falta contratar o provedor | P |
| 36 | **Aviso por e-mail de saque concluído e de login em aparelho novo** | A pessoa descobre cedo um acesso que não foi dela | P |
| 37 | **Troca de e-mail em conta Web3 com código no endereço atual** | Nessas contas não há senha para proteger a troca | P |

## Ordem sugerida

1. Itens 30 e 34, que são riscos atuais.
2. Itens 14, 15, 21, 24 e 35, antes de abrir apostas reais ao público.
3. Itens 1, 2, 3 e 18, que mais mudam a experiência com o que já existe.
4. Itens 25 a 27, para a operação crescer com controle.
