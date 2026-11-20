# Contas, e-mail e códigos de confirmação

Desde a versão 6.0 toda conta tem um e-mail. Ele serve para três coisas: confirmar o cadastro, autorizar cada saque e recuperar a senha. Este documento descreve as regras, a configuração do envio e a gestão das contas. O uso do painel, tela por tela, está em [painel-de-gestao.md](painel-de-gestao.md).

## O que muda para o jogador

| Momento | O que acontece |
| :--- | :--- |
| Cadastro | Usuário, e-mail e senha (8 caracteres ou mais). A conta já entra logada e recebe um código de 6 números por e-mail. |
| Antes de confirmar | Joga normalmente no modo demonstração. Depósito e saque ficam fechados, e um aviso no alto das páginas leva para **Minha conta**. |
| Depois de confirmar | O caixa abre: endereço de depósito, saldo e saque. |
| Saque | Depois de revisar o saque, a pessoa pede o código, que chega por e-mail e autoriza **só aquele pedido** (mesmo valor, destino e rede). |
| Entrar | Com o nome de usuário ou com o e-mail. |
| Esqueci a senha | Em `/recuperar`: código por e-mail e senha nova. As sessões abertas são encerradas. |
| Minha conta (`/conta`) | Confirmar ou trocar o e-mail, trocar a senha, encerrar as outras sessões e sair. |

Contas criadas antes da 6.0 não têm e-mail. Elas continuam entrando e jogando; para usar o caixa, cadastram um e-mail em **Minha conta** e confirmam.

## Regras dos códigos

- Seis dígitos, sorteados com `crypto.randomInt`. O banco guarda apenas o HMAC-SHA256 do código, nunca o código.
- Validade: 30 minutos para confirmar ou trocar o e-mail, 15 para redefinir a senha, 10 para saque.
- Cinco tentativas por código. Na quinta errada o código é descartado e é preciso pedir outro.
- Um pedido novo invalida o anterior do mesmo tipo.
- Por conta e por tipo: um envio a cada 60 segundos, no máximo 6 por hora e 20 por dia.
- O código de saque fica preso ao identificador do pedido, ao endereço de destino, ao valor e à rede. Não serve para outro saque.
- Repetir um saque que já existe no servidor (mesmo identificador) só retoma o envio: não pede outro código nem debita de novo.
- Trocar a senha, trocar o e-mail ou bloquear a conta invalida os códigos pendentes.

## Sessões e bloqueio

- O token de sessão (JWT, 7 dias) leva a versão das sessões da conta. Trocar a senha, redefinir a senha, "encerrar as outras sessões" e a ação equivalente do painel aumentam essa versão: os tokens antigos deixam de valer.
- Conta bloqueada: as sessões abertas param de funcionar, o login é recusado e a conexão em tempo real cai para visitante. O saldo não é alterado.
- O estado da conta (situação, versão das sessões, e-mail confirmado, papel) fica em memória por até 15 segundos em cada processo do backend. Com um processo só, como na instalação padrão, bloqueio e confirmação valem na hora. Com vários processos, podem levar até 15 segundos nos demais.
- Trocar o e-mail exige a senha atual, e o endereço novo só passa a valer depois de confirmado com o código enviado para ele. O endereço antigo recebe um aviso. Assim, quem só roubou uma sessão aberta não consegue desviar os códigos de saque.
- Limitação conhecida: contas que entram por carteira Web3 não têm senha. Nelas a troca de e-mail depende só da sessão e do código enviado ao endereço novo.

## Envio dos e-mails

O backend envia por SMTP. Variáveis no `.env` do backend:

| Variável | Para que serve |
| :--- | :--- |
| `SMTP_HOST` | Servidor SMTP. **Sem ela, nenhum e-mail sai do servidor**: as mensagens ficam só na caixa de saída do painel. |
| `SMTP_PORT` | Porta. Padrão 587 (465 quando `SMTP_SECURE=true`). |
| `SMTP_SECURE` | `true` para TLS direto (porta 465). Na 587 o STARTTLS é negociado sozinho. |
| `SMTP_USER`, `SMTP_PASS` | Credenciais do SMTP, quando o servidor pede. |
| `EMAIL_FROM` | Remetente, por exemplo `xCyber MatriX Casino <no-reply@seucassino.com>`. O domínio precisa ser seu e ter SPF e DKIM, senão as mensagens caem no spam ou são recusadas. |
| `EMAIL_KEEP_BODY` | `true` guarda o texto de cada e-mail na caixa de saída, **inclusive os códigos**, por cerca de um dia. Sem `SMTP_HOST` o padrão é `true`; com `SMTP_HOST` o padrão é `false`. Em operação real deixe `false`. |
| `SITE_URL` | Endereço público do site, usado no texto dos e-mails. Opcional. |

Exemplo com um provedor de envio:

```dotenv
SMTP_HOST=smtp.seuprovedor.com
SMTP_PORT=587
SMTP_USER=usuario
SMTP_PASS=senha
EMAIL_FROM=xCyber MatriX Casino <no-reply@seucassino.com>
EMAIL_KEEP_BODY=false
SITE_URL=https://seucassino.com
```

Depois de alterar o `.env`, reinicie o backend e use **Enviar e-mail de teste** no painel. Ao iniciar, o backend registra no log como o envio está configurado.

### Configurar pelo painel, sem editar arquivos

Em `/admin.html`, **E-mails enviados → Configurar o envio de e-mails**: informe servidor, porta, usuário, senha e remetente e clique em **Testar conexão e salvar**. O painel confere a conexão e o login no servidor SMTP antes de gravar; se o servidor recusar, nada muda. A configuração vale na hora e fica gravada no `.env` do backend. A senha nunca volta para a tela nem entra no registro de ações. **Desligar o envio** volta à caixa de saída e apaga a senha do servidor.

Para testar com uma conta do Gmail: escolha o modelo **Gmail**, use o endereço completo como usuário e como remetente, e uma **senha de app** de 16 letras (Conta Google → Segurança → Verificação em duas etapas → Senhas de app). A senha normal da conta não funciona. Para operação real, prefira um provedor de envio com domínio próprio.

Situações de cada mensagem na caixa de saída:

| Situação | Significado |
| :--- | :--- |
| enviado | O servidor SMTP aceitou a mensagem. Não garante a entrega na caixa de entrada. |
| só na caixa de saída | Não há SMTP configurado. A mensagem não saiu. |
| falhou | O SMTP recusou ou não respondeu. O motivo aparece ao lado. Um código cujo envio falhou é apagado para a pessoa poder pedir outro na hora. |

### Ambiente de teste sem SMTP

Sem `SMTP_HOST` o site funciona inteiro: as telas avisam que o ambiente não envia e-mails, e o código aparece em **E-mails enviados → Ver texto**, no painel de gestão. Use isso só para testar. Com o painel sem login (`TEMP_ADMIN_NO_AUTH=true`), qualquer pessoa que abra `/admin.html` lê os códigos.

## Gestão de contas no painel (`/admin.html`)

A seção **Usuários** lista as contas com busca por usuário ou e-mail, filtros (e-mail confirmado, aguardando confirmação, sem e-mail, bloqueadas) e páginas. **Gerenciar** abre a ficha da conta:

- **E-mail**: corrigir o endereço (já confirmado ou não), marcar ou desmarcar a confirmação, reenviar o código de confirmação.
- **Acesso**: bloquear com motivo, desbloquear, encerrar as sessões abertas, enviar o código de redefinição de senha.
- Códigos pendentes (sem mostrar o código), últimos e-mails e as ações de gestão feitas naquela conta.

A seção **E-mails enviados** mostra como o envio está configurado, as últimas mensagens e o envio de teste. O **Registro das ações de gestão** guarda quem fez o quê e quando (tabela `AdminAction`).

**Criar usuário de teste** gera uma conta com e-mail fictício já confirmado e senha sorteada, mostrada uma única vez.

### Papel de administrador e acesso ao painel

- Na ficha da conta, **Tornar administradora** e **Remover administração**. Vale na hora, sem novo login. Sempre resta pelo menos uma administradora ativa, ninguém remove a própria administração, e contas bloqueadas ou de carteira Web3 não podem ser promovidas.
- A primeira administradora de uma instalação é promovida direto no banco: ver [painel-de-gestao.md](painel-de-gestao.md#a-primeira-conta-administradora).
- A banca do cassino exige sessão de administradora mesmo com o painel aberto sem login.
- Com `TEMP_ADMIN_NO_AUTH=true` o painel mostra, no alto, um aviso de que está aberto. Para fechá-lo sem se trancar do lado de fora: torne a sua conta administradora, entre no site com ela no mesmo navegador e clique em **Exigir login de administrador**. A troca vale na hora e fica gravada no `.env`. O caminho de volta não existe pelo painel: exige editar o `.env` no servidor.
- Com login exigido, quem abre `/admin.html` sem sessão de administrador vê só o aviso e o link para entrar.

As rotas ficam em `/api/crypto-admin` e seguem a regra do painel: exigem sessão ADMIN, salvo com `TEMP_ADMIN_NO_AUTH=true`. `DISABLE_TEMP_ADMIN=true` desliga o painel inteiro, inclusive a gestão de contas.

## API

Conta (rotas marcadas com 🔒 exigem sessão):

| Rota | O que faz |
| :--- | :--- |
| `POST /api/auth/register` | `{username, email, password}`. Cria a conta, envia o código e devolve a sessão. |
| `POST /api/auth/login` | `{username, password}`; `username` aceita o e-mail. |
| 🔒 `POST /api/auth/email/send-code` | Reenvia o código de confirmação. |
| 🔒 `POST /api/auth/email/confirm` | `{code}`. Confirma o e-mail cadastrado. |
| 🔒 `POST /api/auth/email/change` | `{email, password}`. Cadastra ou troca o e-mail: envia o código ao endereço novo. |
| 🔒 `POST /api/auth/email/change/confirm` | `{code}`. Conclui a troca. |
| 🔒 `POST /api/auth/email/change/cancel` | Desiste da troca em andamento. |
| 🔒 `POST /api/auth/password/change` | `{currentPassword, newPassword}`. Devolve um token novo. |
| `POST /api/auth/password/forgot` | `{email}`. Resposta igual, exista ou não a conta. |
| `POST /api/auth/password/reset` | `{email, code, newPassword}`. Devolve a sessão. |
| 🔒 `POST /api/auth/sessions/revoke` | Encerra as outras sessões e devolve um token novo. |
| 🔒 `POST /api/wallet/nano/withdraw/code` | `{destination, amount, requestId}`. Confere o saque e envia o código. |
| 🔒 `POST /api/wallet/nano/withdraw` | Os mesmos campos mais `code`. Sem `code`, só retoma um saque que já existe. |

A referência de todas as rotas está em [api.md](api.md). Erros trazem `error` (texto em português) e `code`. Os mais usados pela interface: `EMAIL_NOT_VERIFIED` (403, caixa fechado), `ACCOUNT_BLOCKED` (403), `SESSION_REVOKED` (401), `CODE_WRONG` (com `attemptsLeft`), `CODE_EXPIRED`, `CODE_LOCKED`, `CODE_MISMATCH`, `CODE_COOLDOWN` (com `retryInSeconds`), `CODE_LIMIT`, `EMAIL_FAILED`, `RATE_LIMITED`.

Gestão (em `/api/crypto-admin`):

| Rota | O que faz |
| :--- | :--- |
| `GET /users?search=&filter=&page=&pageSize=` | Lista, busca e contagens por situação. |
| `GET /users/:id` | Ficha: códigos pendentes, e-mails e ações. |
| `POST /users/:id/email` | `{email, verified}`. Corrige o e-mail. |
| `POST /users/:id/verify-email` | `{verified}`. Marca ou desmarca a confirmação. |
| `POST /users/:id/resend-verification` | Reenvia o código de confirmação. |
| `POST /users/:id/block` · `/unblock` | Bloqueia (com `reason`) ou desbloqueia. |
| `POST /users/:id/revoke-sessions` | Encerra as sessões. |
| `POST /users/:id/send-password-reset` | Envia o código de redefinição. |
| `GET /emails` · `GET /email-config` · `POST /email-test` | Caixa de saída, configuração e envio de teste. |
| `POST /email-config` | `{host, port, secure, user, pass, from, keepBody, siteUrl}`. Confere no servidor SMTP e grava. `host` vazio desliga o envio. |
| `POST /users/:id/role` | `{role: "ADMIN" \| "USER"}`. Promove ou rebaixa a conta. |
| `POST /require-login` | Passa a exigir login no painel. Só aceita pedido de uma sessão de administrador. |
| `GET /actions` | Registro das ações de gestão. |

## Banco de dados

A migration `20261120000000_user_accounts` só acrescenta colunas e tabelas; versões anteriores do backend continuam funcionando com o banco migrado.

- `User`: `email` (único), `emailVerifiedAt`, `pendingEmail`, `status`, `blockedReason`, `blockedAt`, `tokenVersion`, `lastLoginAt`.
- `EmailToken`: códigos pedidos (hash, validade, tentativas, dados do saque). Apagados depois de 7 dias.
- `EmailMessage`: caixa de saída. O texto, quando guardado, some depois de cerca de um dia; o registro, depois de 90 dias.
- `AdminAction`: registro das ações de gestão.

## Testes

```bash
MATRIX_TEST_DATABASE_URL=postgresql://.../matrix_test MATRIX_TEST_REDIS_URL=redis://127.0.0.1:6379/5 node scripts/accounts/e2e.mjs
```

O teste sobe um backend próprio com o simulador do nó Nano e percorre cadastro, confirmação, saque com código, senha, sessões, troca de e-mail, recuperação e gestão (46 verificações). O banco precisa ter `test` no nome. Preparação do banco em [testes.md](testes.md).

## Antes de abrir ao público

1. Configure o envio pelo painel com um domínio próprio (subdomínio dedicado com SPF `-all`, DKIM 2048-bit e DMARC `p=reject`) via provedor transacional aprovado para iGaming, conforme detalhado em [plano.md](../plano.md#4-e-mails-transacionais-em-produção-cadastro-recuperação-e-cashout-smtp), e confirme a entrega com o e-mail de teste.
2. Desmarque "Guardar o texto dos e-mails" (`EMAIL_KEEP_BODY=false`).
3. Clique em **Exigir login de administrador** no painel (`TEMP_ADMIN_NO_AUTH=false`).
4. `TRUST_LOOPBACK_PROXY=true` quando houver proxy na frente, para os limites por IP usarem o endereço real do visitante.

A lista completa, com caixa, banca e servidor, está no [manual de instalação](manual-de-instalacao-e-seguranca.md#11-antes-de-abrir-ao-público).
