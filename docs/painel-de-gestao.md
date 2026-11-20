# Painel de gestão

Guia de uso de `/admin.html` (Console Técnico FullHD) e `/admin2.html` (Admin v2 Minimalista com tema Claro/Escuro, tabelas compactas e fila Cold Wallet) na **v8.2**: telemetria da banca, monitor lateral **LIVE CLIENTS**, ajuste de odds por jogo/escolha, simulador de códigos, caixa Nano + auditoria Cold Wallet (exportação `.json` diária e importação de `settlement.json` gerado em `tools/cold-wallet-reviewer.html`), contas, e-mails e registro de ações. Existe também a página `/admin` do site, mais simples, descrita no fim.

## Como entrar

1. Entre no site com uma conta administradora.
2. Abra `/admin.html` **no mesmo navegador**. O painel usa a sessão do site.

O que cada pessoa vê:

| Situação | O que aparece |
| :--- | :--- |
| Sessão de administrador | Tudo, inclusive a banca. |
| Sem sessão de administrador, painel exigindo login (padrão) | Só o aviso e o link para entrar. |
| Sem sessão de administrador, painel aberto (`TEMP_ADMIN_NO_AUTH=true`) | Tudo, **menos a banca**. Um aviso no alto diz que o painel está aberto. |
| `DISABLE_TEMP_ADMIN=true` | O painel não carrega: as rotas respondem 404. |

A banca exige sessão de administrador em qualquer configuração.

### A primeira conta administradora

Toda conta nasce como usuária comum, inclusive a criada pelo comando de seed. A primeira administradora é promovida direto no banco; as seguintes, pelo painel.

1. Crie a conta pelo cadastro do site, ou pelo servidor:

   ```bash
   cd backend
   MATRIX_SEED_USERNAME=operacao MATRIX_SEED_PASSWORD='uma-senha-com-12-ou-mais' MATRIX_SEED_EMAIL=voce@seudominio.com npm run seed
   ```

   A senha precisa de 12 caracteres ou mais. Com `MATRIX_SEED_EMAIL`, o e-mail já nasce confirmado.

2. Promova a conta no banco:

   ```sql
   UPDATE "User" SET role = 'ADMIN' WHERE username = 'operacao';
   ```

3. Entre no site com ela. Se já estava logada, a troca leva até 15 segundos para valer.

Daí em diante, promova e rebaixe pela ficha da conta no painel (**Tornar administradora**, **Remover administração**), que vale na hora.

### Fechar um painel aberto

Com `TEMP_ADMIN_NO_AUTH=true`, qualquer pessoa que abra `/admin.html` lê os códigos enviados por e-mail, ajusta saldo real e revela a seed da carteira. Para fechar sem se trancar do lado de fora:

1. Torne a sua conta administradora (ficha da conta → **Tornar administradora**).
2. Entre no site com ela, no mesmo navegador.
3. No aviso do alto do painel, clique em **Exigir login de administrador**.

Vale na hora e fica gravado no `.env`. O botão só funciona para quem já está no site como administrador. Para reabrir o painel é preciso editar o `.env` no servidor.

## As seções, de cima para baixo

### Barra superior de telemetria e menu lateral LIVE CLIENTS

- **Barra fixa no topo:** mostra o modo do caixa e os números-chave em tempo real: `Banca Total (Caixa)`, `Saldo de Prêmios`, `Livre p/ Apostas`, `Reservado`, `Teto / Rodada`, `Lucro Retido`, `Jackpot Real` e `Saldo Jogadores`.
- **Menu lateral esquerdo (`LIVE CLIENTS`):** lista de clientes ativos atualizada a cada 5 segundos com contadores (`Online`, `Jogando`, `Abertas`, `Lucro Hoje`), busca instantânea, ordenação (`Mais recente`, `Maior gasto REAL`, `Maior ganho REAL`, `Maior saldo REAL`, `Tempo online`), filtros por jogo/estado e botão **Expandir / Recolher** (`360px` ↔ `640px`).
- **Inspector LIVE do cliente:** clicar em qualquer cliente abre o detalhe completo no topo da área principal: o que está fazendo agora, tempo online, saldos `REAL`/`DEMO`, gasto/ganho total e na sessão, sessões abertas, desempenho por jogo, últimas 25 rodadas e últimos 20 lançamentos do livro-razão.

### Banca do cassino

Exibe três blocos técnicos: **Saldo do Cassino / Banca Total** (com passivo das carteiras `REAL` e `DEMO`), **Saldo de Prêmios & Livre para Novas Apostas** (`Pool − Reservado = Livre` + teto por rodada) e **Lucro Retido & Jackpot Real**, acompanhados da tabela ao vivo de **Aposta Máxima Aceita Agora por Mesa**.

- **Base Inicial em XNO e movimentação:** botões rápidos (**Base 100 XNO**, **Base 500 XNO**, **+100 XNO**, **+500 XNO**) e campos sincronizados `XNO ↔ MXC` (`1 XNO = 1.000 MXC`) para **Definir Base XNO**, **Aportar Prêmios**, **Retirar Prêmios**, **Retido → Prêmios** ou **Sacar Retido**.
- **Regras:** retenção do lucro e limite por rodada. **Salvar Regras da Banca** vale na hora.
- **Extrato da banca:** cada movimento, com quem fez e a observação.

Significado de cada número e exemplos em [banca.md](banca.md).

### Controle de Odds e lucro por jogo / escolha

Permite configurar de `0` a `100` (padrão `60%` acerto / `40%` lucro esperado do cassino) a taxa aplicada sobre cada jogo e tipo de escolha do jogador — Roleta por tipo de aposta (cor/par/baixo-alto, dúzia/coluna, seisena, quadra, rua, split, pleno), Blackjack por mesa, Mines por variante, Crash por variante, Plinko por risco e Caça-níqueis por máquina. A tabela mostra em tempo real a chance natural, a chance real resultante para o cliente e o lucro esperado da casa, com botões de atalho (`60% / 40%`, `50% / 50%`, `100% Natural`).

### Simulador de códigos por e-mail e Admin 1-clique

Em ambiente de teste sem SMTP, o cartão **Simulador de Códigos por E-mail** exibe os códigos de 6 dígitos extraídos dos últimos e-mails com cópia rápida e confirmação direta, além de gerar códigos instantaneamente para qualquer conta (`VERIFY_EMAIL`, `CHANGE_EMAIL`, `RESET_PASSWORD`, `WITHDRAW`). Na barra de contas e no aviso do topo, **Criar ADMIN + Entrar** e **🔑 Entrar** emitem sessão imediata no navegador.

### Modo de operação

Três cartões; o ativo fica marcado.

| Cartão | O que liga |
| :--- | :--- |
| **PROD · Crypto Real (LIVE)** | Caixa na rede principal do Nano, com XNO de verdade. Aceita a URL do RPC e o identificador da carteira; sem eles, usa o nó local e a carteira guardada no servidor. Também liga as apostas com saldo real. |
| **SIMULADOR (SIM)** | Caixa com um nó simulado. Depósitos por botão, sem blockchain. Movimenta só saldo de demonstração. |
| **Somente DEMO (OFF)** | Sem caixa. Só créditos de demonstração; apostas com saldo real bloqueadas. |

Abaixo dos cartões, a chave **Permitir apostas em modo REAL** liga e desliga as apostas com saldo real sem mexer no caixa. Só liga no modo LIVE.

A troca vale na hora, fica gravada no `.env` e o site de todos os visitantes se atualiza. Ativar LIVE pelo painel também libera o caixa em HTTP (`NANO_ALLOW_HTTP_LIVE=true`): em produção com HTTPS, volte essa variável para `false` no `.env` e reinicie o backend. O modo com nó de testes (`dev`) é configurado pelo script: ver [implantacao-e-operacao-crypto.md](implantacao-e-operacao-crypto.md).

### Estatísticas do sistema e nó Nano

Usuários, total depositado, total sacado, saques pendentes, apostado e resultado da casa com saldo real. O quadro do nó mostra a rede, os blocos conferidos e confirmados e o saldo da carteira.

### Usuários

Busca por nome ou e-mail, filtros (e-mail confirmado, aguardando confirmação, sem e-mail, bloqueadas) e páginas. **Gerenciar** abre a ficha da conta:

| Bloco | Ações |
| :--- | :--- |
| E-mail | Corrigir o endereço, marcar ou desmarcar a confirmação, reenviar o código. |
| Acesso | Bloquear com motivo, desbloquear, encerrar as sessões abertas, enviar o código de redefinição de senha. |
| Papel | **Tornar administradora** e **Remover administração**. |
| Histórico | Códigos pendentes (sem mostrar o código), últimos e-mails e ações da gestão naquela conta. |

Bloqueio, encerramento de sessões e troca de papel valem na hora, inclusive em abas abertas. Sempre resta ao menos uma administradora ativa, e ninguém remove a própria administração.

**Criar usuário de teste** gera uma conta com e-mail fictício já confirmado e senha sorteada, mostrada uma única vez. **Limpar contas DEV** apaga endereços, depósitos e saques da rede de testes; use antes de passar um banco de testes para a rede principal.

### E-mails enviados

Situação do envio, as últimas mensagens e **Enviar e-mail de teste**. Sem SMTP configurado, **Ver texto** mostra o conteúdo de cada mensagem, com o código: é assim que se testa cadastro e saque sem servidor de e-mail.

**Configurar o envio de e-mails:** servidor, porta, usuário, senha e remetente. **Testar conexão e salvar** confere o servidor antes de gravar; se ele recusar, nada muda. **Desligar o envio** volta à caixa de saída. Detalhes em [contas-e-email.md](contas-e-email.md#envio-dos-e-mails).

### Registro das ações de gestão

Quem fez o quê, em qual conta e quando. Entram aqui: troca de modo, apostas reais, ajuste de saldo, depósito simulado, saque pela gestão, criação de carteira, consulta da seed, todas as ações em contas, configuração de e-mail e movimentos da banca. Com o painel aberto sem login, quem aparece é "painel sem login".

### Últimos depósitos e saques

Os movimentos mais recentes do caixa Nano, com a situação de cada saque.

### Operações manuais

- **Ajustar saldo de usuário:** saldo real ou de demonstração, em MXC; valor positivo credita, negativo debita. Fica no livro-razão como ajuste da gestão e no registro de ações.
- **Simular depósito XNO:** só no modo SIM.
- **Gerar endereço Nano:** cria ou sincroniza o endereço de depósito de uma conta.

> **Ajuste de saldo real cria ou remove dinheiro sem depósito.** Ele não passa pela banca nem pela carteira Nano: o jogador pode apostar e sacar esse valor. Use só para corrigir um erro, sempre com motivo.

### Carteira Nano e backup da seed

Identificador da carteira, **Revelar seed** e **Criar nova carteira**. A seed dá controle total sobre os fundos: revele só em local seguro e guarde uma cópia fora do servidor. Cada consulta fica no registro de ações.

## O que só existe na API

Estas funções não têm tela no painel. Use a API com o token de uma conta administradora ([api.md](api.md#administração)):

| Função | Rota |
| :--- | :--- |
| Parâmetros de pagamento dos jogos | `GET` e `PUT /api/admin/game-odds` |
| Fechamento mensal por jogo | `GET /api/admin/monthly-games?month=AAAA-MM` |
| Quem está conectado e resultado do dia, da semana e do mês | `GET /api/admin/activity` |
| Saque disparado pela gestão | `POST /api/crypto-admin/test-withdraw` |

Exemplo, com o token copiado do navegador (`localStorage.matrix_auth_token`):

```bash
curl -s https://seucassino.com/api/admin/monthly-games?month=2026-11 -H "Authorization: Bearer $TOKEN"
```

## Rotinas

| Quando | O que fazer |
| :--- | :--- |
| Antes de abrir apostas com saldo real | Conferir o saldo de prêmios da banca e aportar o que faltar. |
| Todo dia | Olhar saques pendentes, o saldo livre da banca e a situação do nó Nano. |
| Jogador sem receber o código | **E-mails enviados**: ver se a mensagem saiu, falhou ou ficou só na caixa de saída. |
| Jogador trancado fora da conta | Ficha da conta → **Enviar código de redefinição de senha**. |
| Suspeita de conta invadida | Ficha da conta → **Encerrar sessões abertas** e, se preciso, **Bloquear conta**. |
| Fim do mês | Fechamento mensal pela API e extrato da banca. |

## A página `/admin` do site

Página do próprio site, em inglês, só para administradores: volume apostado, resultado, retorno observado por jogo, lista de contas, rodadas recentes com os dados de auditoria e ajuste de saldo de **demonstração**. Usa as rotas `/api/admin/*`. Não mexe em caixa, banca nem contas.

## Antes de editar o `admin.html`

O arquivo é estático e fica fora do build: nenhum compilador nem teste do repositório o abre. Um erro de sintaxe no script deixou o painel inteiro parado da versão 2.5 à 5.0 sem ninguém perceber. A cada edição:

1. Extraia o `<script>` e confira com `node --check`.
2. Abra o painel contra um backend de teste e exercite a ação alterada, comparando o corpo enviado com o que a rota lê.
3. Passe por `esc()` todo valor vindo do banco antes de colocá-lo na página.
4. Copie o arquivo para `frontend/public/admin.html`. As duas cópias precisam ficar idênticas.
