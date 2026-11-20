# Configuração

Todas as variáveis de ambiente que o código lê, com o padrão e o efeito de cada uma. O modelo fica em `.env.example`, na raiz.

O backend carrega o arquivo `.env` do diretório de onde é iniciado (normalmente `backend/.env`). O painel de gestão e o script `scripts/crypto-mode.sh` gravam nesse mesmo arquivo quando trocam o modo do caixa, o envio de e-mails ou a exigência de login.

> `backend/.env` está versionado no repositório desde o primeiro commit, com valores de exemplo. Não faça commit dele com segredos de verdade. Tirá-lo do git está no [roteiro](roteiro.md).

## Backend: servidor

| Variável | Padrão | Efeito |
| :--- | :--- | :--- |
| `PORT` | `3001` | Porta do backend. |
| `BIND_HOST` | `0.0.0.0` | Endereço em que o backend escuta. Em servidor com proxy na mesma máquina, use `127.0.0.1`. |
| `NODE_ENV` | — | Use `production` em qualquer servidor. Com outro valor, o gatilho de teste do jackpot funciona no modo demonstração; com `development`, as consultas ao banco vão para o log e os erros internos trazem detalhes na resposta. |
| `FRONTEND_URL` | — | Origem do site, usada no CORS e no Socket.IO. Sem ela, só chamadas da mesma origem funcionam. |
| `TRUST_LOOPBACK_PROXY` | `false` | `true` faz o backend confiar no proxy da mesma máquina para saber o IP do visitante e se a conexão é HTTPS. Sem isso, com proxy na frente, todos os visitantes dividem o mesmo limite de requisições e o caixa em rede `live` não abre. |
| `APP_REVISION` | — | Texto livre mostrado em `/api/health` (`revision`). Serve para saber qual build está no ar. |
| `DATABASE_URL` | — | Conexão do PostgreSQL. **Obrigatória.** |
| `REDIS_URL` | `redis://localhost:6379` | Conexão do Redis. Se o Redis não responde, o backend usa reservas em memória. |
| `JWT_SECRET` | — | Segredo das sessões. **Obrigatória**, com 32 caracteres ou mais; sem isso o backend não inicia. Gere com `openssl rand -hex 32`. Trocar encerra todas as sessões. |
| `WEB3_ORIGIN` | — | Origem HTTPS do site (`https://seucassino.com`). Liga o login por carteira Ethereum ou Polygon. Vazia: login por carteira desligado. |
| `GAME_ODDS_FILE` | `game-odds.json` no diretório de trabalho | Arquivo com os parâmetros de pagamento dos jogos. Ver [jogos.md](jogos.md#parâmetros-de-pagamento). |

## Backend: caixa Nano

| Variável | Padrão | Efeito |
| :--- | :--- | :--- |
| `NANO_NETWORK` | — | `dev` ou `live`. Vazia: caixa desligado. |
| `NANO_RPC_URL` | — | Endereço do RPC do nó Nano. O RPC não tem autenticação: só em rede interna. |
| `NANO_WALLET_ID` | — | Identificador da carteira do nó (64 caracteres hexadecimais). |
| `ALLOW_REAL_BETTING` | `false` | `true` libera apostas com saldo real. Só tem efeito com `NANO_NETWORK=live`. |
| `NANO_SIMULATOR` | `false` | `true`, com `NANO_NETWORK=dev`, liga o botão e a rota de depósito simulado. |
| `NANO_ALLOW_HTTP_LIVE` | `false` | `true` deixa o caixa em rede `live` responder em HTTP. Só para teste sem domínio. O painel liga essa variável quando ativa o modo LIVE. |
| `NANO_SIM_PORT` | `18080` | Porta do simulador usada pelo painel e pelo script. |

O caixa só liga com as três primeiras válidas. A cotação é fixa no código: 1 XNO = 1.000 MXC. O script `crypto-mode.sh` grava também `NANO_CENTS_PER_XNO` no `.env`, mas o backend não lê essa variável.

## Backend: e-mails

| Variável | Padrão | Efeito |
| :--- | :--- | :--- |
| `SMTP_HOST` | — | Servidor SMTP. **Vazia: nenhum e-mail sai do servidor**; as mensagens ficam só na caixa de saída do painel. |
| `SMTP_PORT` | `587` (`465` com `SMTP_SECURE=true`) | Porta. |
| `SMTP_SECURE` | `false` | `true` para TLS direto. Na 587 o STARTTLS é negociado sozinho. |
| `SMTP_USER`, `SMTP_PASS` | — | Credenciais, quando o servidor pede. |
| `EMAIL_FROM` | — | Remetente, em um domínio seu com SPF e DKIM. |
| `EMAIL_KEEP_BODY` | `true` sem `SMTP_HOST`, `false` com | `true` guarda o texto dos e-mails, **com os códigos**, por cerca de um dia. Em operação real, `false`. |
| `SITE_URL` | — | Endereço público do site, citado nos e-mails. |

Tudo isso também pode ser configurado pelo painel, sem editar arquivo: ver [contas-e-email.md](contas-e-email.md#envio-dos-e-mails).

## Backend: painel de gestão

| Variável | Padrão | Efeito |
| :--- | :--- | :--- |
| `DISABLE_TEMP_ADMIN` | `false` | `true` desliga o painel inteiro: `/api/crypto-admin/*` e `/admin.html` (quando servido pelo backend) respondem 404. A gestão de contas e de e-mails fica indisponível. |
| `TEMP_ADMIN_NO_AUTH` | `false` | `true` abre o painel sem login. **Só em máquina isolada.** A banca continua exigindo administrador. |
| `CRYPTO_ENV_FILE` | `backend/.env` | Arquivo `.env` que o painel e o script alteram. |

## Frontend

Lidas no **build** do Next.js, não em execução. Mudou a variável, gere o build de novo.

| Variável | Padrão | Efeito |
| :--- | :--- | :--- |
| `MATRIX_API_ORIGIN` | `http://127.0.0.1:3001` | Endereço interno do backend para onde o Next encaminha `/api`. Com Nginx encaminhando `/api` direto ao backend, só importa para chamadas que passem pelo Next. |
| `SITE_URL` | `http://localhost:3000` | Endereço público, usado nos links e na imagem de compartilhamento. |

A porta do frontend é a do comando `next start -p <porta>` (3000 no `package.json`).

## Scripts

| Variável | Usada por | Efeito |
| :--- | :--- | :--- |
| `MATRIX_SEED_USERNAME`, `MATRIX_SEED_PASSWORD`, `MATRIX_SEED_EMAIL` | `npm run seed` (backend) | Cria uma conta comum. Senha de 12 caracteres ou mais; com e-mail, já confirmado. |
| `CRYPTO_RESTART_PM2` | `scripts/crypto-mode.sh` | Nome do processo PM2 do backend a reiniciar depois da troca de modo. |
| `CRYPTO_USE_PM2` | `scripts/crypto-mode.sh` | `true` mantém o simulador como processo PM2 (`matrix-nano-sim`). |
| `MATRIX_BACKUP_DIR`, `PGDATABASE`, `PGHOST`, `PGPORT`, `PGUSER`, `MATRIX_POSTGRES_CONTAINER` | `scripts/backup_db.sh` | Destino e conexão do backup. |

As variáveis dos testes estão em [testes.md](testes.md).

## Perfis prontos

**Demonstração** (sem caixa, sem e-mail):

```dotenv
NODE_ENV=production
PORT=3001
BIND_HOST=127.0.0.1
TRUST_LOOPBACK_PROXY=true
FRONTEND_URL=http://localhost
DATABASE_URL=postgresql://postgres:SENHA@127.0.0.1:5432/matrix_casino?schema=public
REDIS_URL=redis://127.0.0.1:6379
JWT_SECRET=<openssl rand -hex 32>
```

**Operação com saldo real**: o perfil acima, com `FRONTEND_URL` e `WEB3_ORIGIN` no domínio HTTPS, mais:

```dotenv
NANO_NETWORK=live
NANO_RPC_URL=http://127.0.0.1:7076
NANO_WALLET_ID=<64 caracteres hexadecimais>
ALLOW_REAL_BETTING=true
NANO_ALLOW_HTTP_LIVE=false

SMTP_HOST=smtp.seuprovedor.com
SMTP_PORT=587
SMTP_USER=usuario
SMTP_PASS=senha
EMAIL_FROM="xCyber MatriX Casino <no-reply@seucassino.com>"
EMAIL_KEEP_BODY=false
SITE_URL=https://seucassino.com

DISABLE_TEMP_ADMIN=false
TEMP_ADMIN_NO_AUTH=false
```

O passo a passo completo está no [manual de instalação](manual-de-instalacao-e-seguranca.md).

## Docker Compose

O `docker-compose.yml` sobe PostgreSQL, Redis, backend, frontend e Nginx na porta 80, e aplica as migrations ao iniciar o backend. Ele serve para **demonstração e desenvolvimento**. Para operar com saldo real, use a instalação nativa, por estes motivos:

- **O proxy não está na mesma máquina que o backend.** `TRUST_LOOPBACK_PROXY` só confia em proxy local, então o backend enxerga o IP do contêiner do Nginx: todos os visitantes dividem o mesmo limite de requisições, e a conexão nunca é vista como HTTPS.
- **Variáveis que o arquivo não repassa ao backend:** `TEMP_ADMIN_NO_AUTH`, `NANO_ALLOW_HTTP_LIVE`, `GAME_ODDS_FILE`, `BIND_HOST` e `TRUST_LOOPBACK_PROXY`. Para usá-las, acrescente-as em `environment` do serviço `backend`.
- **O painel vem desligado** (`DISABLE_TEMP_ADMIN` com padrão `true` no arquivo). Para usar a gestão de contas e a banca, defina `DISABLE_TEMP_ADMIN=false` no `.env` da raiz.
- **O painel não troca o modo do caixa.** A imagem do backend não leva `scripts/crypto-mode.sh`. Defina `NANO_*` no `.env` da raiz e recrie o contêiner.
- **Os parâmetros de pagamento não persistem** entre recriações do contêiner sem um volume para `GAME_ODDS_FILE`.

Uso:

```bash
cp .env.example .env    # defina ao menos JWT_SECRET e POSTGRES_PASSWORD
docker compose up -d --build
```
