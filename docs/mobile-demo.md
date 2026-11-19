# Jornada móvel e homologação da demonstração

## O que entrou nesta entrega

- O lobby reúne as variantes em seis grupos pesquisáveis. Quem tem uma rodada de Mines aberta encontra o link de retomada. A navegação usa Lobby, Carteira e Histórico em todas as larguras.
- Cadastro e login retornam ao jogo que originou a navegação. As preferências de movimento, efeitos sonoros e vibração podem ser ajustadas separadamente. Os diálogos de preferências e verificação retornam o foco ao controle de origem.
- Mines grava tabuleiro, estado da rodada, débito e retorno no banco. A repetição de uma mesma solicitação de início recupera a rodada existente. A revelação de uma casa repetida e a consulta de uma retirada concluída recuperam o estado registrado. O navegador consulta esse estado após perda de resposta e oferece recuperação com o mesmo identificador.
- Crash usa o relógio do servidor para confirmar retiradas. O servidor liquida rodadas vencidas ou com retirada automática mesmo que o jogador tenha fechado a página.
- Mines e Crash novos registram a versão do sorteio. Seus dados associados permitem recomputar o tabuleiro ou ponto de parada no verificador. Para registros anteriores e demais jogos, a interface apresenta a verificação do hash disponível.
- Carteira e histórico distinguem créditos de demonstração e saldos reais registrados. Os filtros de modo, período e jogo são aplicados na consulta ao banco, antes do limite de registros.
- O acesso Web3 usa uma mensagem SIWE de origem HTTPS explícita e validade de cinco minutos. Cada desafio aceito é consumido no Redis. A habilitação é opcional e suporta endereços com chave privada nas redes Ethereum e Polygon. Carteiras de contrato exigem uma integração adicional.
- A criação de contas concede perfil comum. O servidor consulta o perfil atual para autorizar rotas administrativas. Apostas e ajustes de saldo real, emissão de faturas, simulador e callbacks de pagamento estão bloqueados nesta entrega. O caixa Nano (XNO) é a única entrada de saldo real e só fica ativo com `NANO_CENTS_PER_XNO` e a rede configurados.

## Validação em ambiente isolado

Para iniciar um ambiente de homologação, use PostgreSQL e Redis próprios, um segredo JWT novo com no mínimo 32 caracteres e o Nginx à frente da API e do frontend. A variável APP_REVISION identifica o build no endpoint /api/health. O endpoint /api/ready verifica a conectividade com PostgreSQL e Redis.

Em um banco vazio, `prisma migrate deploy` aplica todas as migrações. Em um banco existente criado com `prisma db push`, compare o esquema com a migração inicial e, após verificar a equivalência, registre a migração inicial antes de aplicar as demais.

```bash
cd backend
./node_modules/.bin/prisma migrate resolve --applied 20261118000000_baseline
./node_modules/.bin/prisma migrate deploy
```

A suíte de API cria uma conta de teste e roda os seis jogos. A suíte de navegador cria outra conta demo, corta a resposta de início após o servidor registrar a aposta e verifica a retomada, o débito único, o histórico e o foco dos diálogos. Aponte ambas para o proxy de homologação.

```bash
export MATRIX_TEST_URL=http://127.0.0.1:33080
node scripts/test_e2e.mjs
node scripts/test_mobile_demo.mjs
```

A suíte móvel usa Playwright com Chromium. Instale Playwright no ambiente de testes ou indique o módulo instalado com MATRIX_PLAYWRIGHT_MODULE. Caso a máquina de testes exija bibliotecas de navegador, instale-as no ambiente de testes.

### Resultado da homologação técnica

- Builds do backend e frontend concluídos.
- Dezesseis cenários de API passaram através do Nginx local, incluindo os seis jogos, a liquidação do Crash, o Socket.IO e a repetição concorrente da mesma solicitação de Mines.
- O navegador passou pela jornada de demonstração, com perda da resposta de aposta, retomada, débito único, histórico, foco de diálogo e checagem de rolagem horizontal em 320, 390, 768 e 1280 px.
- A mesma rodada de Mines foi recuperada em duas instâncias da API. Uma carteira descartável concluiu o desafio SIWE e a segunda submissão do mesmo desafio foi rejeitada.
- O backup do banco de testes foi restaurado em outro banco. As contagens de usuários, carteiras, lançamentos, rodadas e migrações conferiram.

## Registro da publicação

Em 19/11/2026, 15:56 UTC, a revisão `mobile-demo-3cd92f474a4f` foi ativada pelo Nginx na porta 80. A API e o frontend escutam em loopback nas portas 13001 e 13000. O PM2 guarda a configuração para reinício pelo systemd.

A migração inicial foi registrada após comparar o esquema existente. As migrações seguintes adicionaram os campos de estado e prazo das rodadas. O backup de corte foi restaurado em outro cluster e comparado com o mesmo snapshot. Arquivo protegido `/var/backups/xcyber-matrix-casino/cutover-20261119T155436Z.dump`.

O segredo JWT foi renovado e as sessões anteriores precisam de novo login. As senhas públicas de quatro contas de teste foram bloqueadas no aplicativo, incluindo três contas administrativas. Seus perfis e registros foram preservados. As contas afetadas precisam de novas credenciais para voltar a entrar.

A conferência anterior ao corte encontrou os totais de saldo real conciliados com o livro-razão e os totais de faturas confirmadas conciliados com os respectivos créditos. Depósitos e apostas reais permanecem bloqueados. O arquivo `/var/backups/xcyber-matrix-casino/nginx.pre-mobile-demo.conf` e o registro PM2 anterior foram preservados para recuperação. Em caso de recuperação da versão antiga, mantenha as escritas protegidas até restabelecer o modo demonstração com seus bloqueios.

### Atualização visual dos jogos

O build de frontend `7WIL700PAa-qDzDbNUztj` entrou na porta 80 em 19/11/2026. O Nginx encaminha as páginas para o frontend em `127.0.0.1:13002` e a API para `127.0.0.1:13001`. A configuração anterior está em `/var/backups/xcyber-matrix-casino/nginx.pre-matrix-visual.conf`.

As seis telas compartilham identidade Matrix, navegação entre jogos, saldo demo e regras recolhíveis. Cada jogo tem uma prévia pública e um tabuleiro próprio. Na roleta móvel, a aposta total e a confirmação aparecem juntas após a seleção de um número ou grupo. As jogadas foram conferidas em Chromium com a API de homologação.

### Caixa Nano (XNO) — 19/11/2026

O release `/opt/xcyber-matrix-casino-releases/nano-cashier.20261119T181317Z` passou a rodar no processo `matrix-backend-mobile` (PM2, configuração salva). O release anterior, `mobile-demo.vaolDM`, segue intacto para rollback.

Foram aplicadas as migrations `20261119000200_nano_cashier` e `20261119000300_nano_deposits`, precedidas de backup verificado em `/var/backups/xcyber-matrix-casino/pre-nano-cashier-20261119T181317Z.dump`. As contagens de usuários, carteiras, lançamentos e rodadas foram conferidas após a restauração em banco separado.

O caixa está desligado: `NANO_NETWORK`, `NANO_RPC_URL` e `NANO_WALLET_ID` estão vazios. A taxa `NANO_CENTS_PER_XNO=100` (1 XNO = 1,00 MXC) já está no `.env` do release. O componente de frontend não foi publicado. `APP_REVISION` não foi atualizado. Detalhes e pendências em [nano-cashier.md](nano-cashier.md).

## Publicação na porta 80

1. Fazer backup e restaurar uma cópia separada. Comparar a contagem de usuários, carteiras, lançamentos e rodadas. Confirmar a existência de um ponto de recuperação antes da migração.
2. Substituir as credenciais legadas de contas de teste privilegiadas e gerar um novo segredo JWT fora do repositório. A rotação encerra as sessões assinadas com a chave anterior. Definir as contas autorizadas a administrar o ambiente.
3. Conferir rodadas antigas com estado ativo e reconciliar lançamentos de saldo real antes do corte. Os campos novos preservam os registros existentes. A recuperação automática opera com rodadas que já tenham estado persistido.
4. Preparar o build em diretório separado. Configurar a API e o Next.js em loopback para o deploy nativo. Ligar TRUST_LOOPBACK_PROXY apenas quando o Nginx local for o proxy de confiança. Configurar APP_REVISION com o commit do build.
5. Validar Nginx, rotas REST, Socket.IO e monitoramento no ambiente de homologação. Aplicar a migração e trocar os processos em janela acordada. Em falha de aplicação, restaurar o build aprovado com as mesmas restrições financeiras e preservar o banco até reconciliar gravações recentes.

## Condições antes do modo real

- Definir o domínio público e a terminação HTTPS. Homologar em aparelhos Android e iPhone reais, com navegação por teclado, VoiceOver e TalkBack, conexão instável e zoom.
- Caixa Nano (XNO), ver [nano-cashier.md](nano-cashier.md): definir `NANO_CENTS_PER_XNO` e validar o nó em rede `dev` e depois `live`. Testar depósito repetido, saque repetido com o mesmo `requestId`, falha de envio seguida de nova consulta e reinício do servidor. Conciliar `realBalance` do livro-razão com os saldos on-chain das contas de usuário antes de liberar valores.
- Reconciliar faturas, saldos e o livro-razão. Testar eventos repetidos, concorrência entre apostas e pagamentos, falha parcial e recuperação após reinício.
- Validar o sorteio dos demais jogos antes de expandir as alegações de verificabilidade. Medir o tempo até a primeira rodada demo e validar a jornada com jogadores em aparelhos reais.

## Visual das mesas e do lobby publicado em 19/11/2026

O Nginx na porta 80 encaminha o frontend para o processo PM2 `matrix-frontend-art`, em `127.0.0.1:13005`. O build `Ii-cnUgrpqTeeF1XcdJsW` fica em `/opt/xcyber-matrix-casino-releases/matrix-art.GFQS2P/frontend`. A cópia do vhost anterior fica em `/var/backups/xcyber-matrix-casino/nginx.pre-matrix-art.conf`.

As imagens WebP ficam em `frontend/public/matrix/art`. O ImageGen gerou as seis capas como um mosaico de objetos fotografados em metal e luz esmeralda, com um diamante, um foguete, cartas, uma roleta, uma máquina de rolos e pinos de Plinko. Para os símbolos, foi usada uma grade de seis por seis de objetos tridimensionais sobre fundo preto. Para o lobby, uma fotografia panorâmica de um salão subterrâneo vazio, com mesa circular, projeções de código verde e luz âmbar nas fichas. As duas faces da roleta foram renderizadas separadamente com a sequência de casas de cada variante.

O teste de layout usou Chromium, zoom padrão e 16 rotas do lobby, como visitante e com uma sessão simulada para exibir os controles de aposta. Foram medidas largura e altura do documento. O estado inicial coube em 1920 × 1080, 390 × 844 e 360 × 740. Em 320 × 568, há rolagem vertical. As configurações expandidas e os resultados detalhados podem aumentar a altura. A seleção de fichas da roleta, a troca de máquina e a seleção de fileiras do Plinko foram exercitadas no navegador.
