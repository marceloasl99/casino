# Manual de instalação e segurança

Como instalar o xCyber MatriX Casino (versão 8.2) em um servidor Linux, publicá-lo em HTTPS e deixá-lo pronto para operar. Vale para Ubuntu 22.04 ou 24.04, com instalação nativa: Nginx, PM2, PostgreSQL, Redis e, se houver caixa, um nó Nano em contêiner.

Para subir só uma demonstração com Docker Compose, veja [configuracao.md](configuracao.md#docker-compose). Para entender as peças, [arquitetura.md](arquitetura.md). Para a arquitetura alvo de produção (2 servidores com WireGuard, Cloudflare WAF, tesouraria Hot/Cold, dimensionamento em escala e plano de negócio), leia o [Plano Mestre (`plano.md`)](../plano.md).

| Seção | Assunto |
| :--- | :--- |
| 1 a 5 | Servidor, firewall e banco de dados |
| 6 | Instalar e iniciar o cassino |
| 7 | Nó Nano (só para operar com XNO) |
| 8 | Nginx com HTTPS |
| 9 | Depois de instalar: administradora, e-mail, caixa e banca |
| 10 | Backup e manutenção |
| 11 | Antes de abrir ao público |
| 12 | Atualizar para uma versão nova |
| 13 | Proteções do sistema |

## 1. Topologia

```mermaid
flowchart TD
    subgraph Internet
        Users["Navegadores"]
        NanoP2P["Rede Nano (P2P)"]
    end

    subgraph Firewall["Firewall (UFW)"]
        P443["443/tcp: HTTPS e WebSocket"]
        P80["80/tcp: redireciona para 443"]
        P22["22/tcp: SSH"]
        P7075["7075/tcp: Nano P2P"]
    end

    subgraph Host["Servidor (só em 127.0.0.1)"]
        Nginx["Nginx"]
        Frontend["Frontend Next.js :3000"]
        Backend["Backend :3001"]
        Postgres[("PostgreSQL :5432")]
        Redis[("Redis :6379")]
        NanoNode["Nó Nano, RPC :7076"]
    end

    Users --> P443 --> Nginx
    Users --> P80 --> Nginx
    NanoP2P <--> P7075 <--> NanoNode
    Nginx --> Frontend
    Nginx -->|/api e /socket.io| Backend
    Backend --> Postgres
    Backend --> Redis
    Backend --> NanoNode
```

**Regra de exposição.** Para a internet: só 80, 443, 22 e, com nó Nano, 7075. As portas 3000, 3001, 5432, 6379 e 7076 respondem só em `127.0.0.1`. O RPC do nó Nano (7076) não tem autenticação: quem o alcança movimenta os fundos.

## 2. Requisitos e Dimensionamento

### Mínimo para homologação / demonstração

| Parte | Mínimo |
| :--- | :--- |
| Cassino (site, API, PostgreSQL, Redis) | 2 vCPUs, 4 GB de RAM, 40 GB de SSD |
| Nó Nano da rede principal | Mais 2 a 4 vCPUs, 8 GB de RAM e 120 GB de NVMe **dedicados** à base do nó |

### Recomendado para produção com ~50 jogadores simultâneos

A arquitetura recomendada separa o aplicativo/banco do nó Nano por meio de rede privada (WireGuard):

| Host | Especificação | Observação |
| :--- | :--- | :--- |
| **Servidor 1 — App, Banco e Proxy** | **4 vCPUs**, **8 GB RAM**, **80–100 GB NVMe**, 1 Gbps (>= 2 TB/mês) | Nginx, Next.js 14, Backend Node.js, PostgreSQL 16 e Redis 7. |
| **Servidor 2 — Nó Nano + PoW** | **4 vCPUs**, **8–16 GB RAM**, **250–400 GB NVMe dedicado**, 1 Gbps (5–10 TB/mês) | `nano_node` + `nano-work-server` com RPC `:7076` acessível só via WireGuard. |

*(Em caso de servidor único para MVP, usar no mínimo **6–8 vCPUs**, **16 GB RAM**, **80 GB NVMe** para sistema/banco e um **segundo volume NVMe separado de 250–300 GB** montado exclusivamente em `/var/lib/nano-live`.)*

Detalhamento de cálculo, contenção da `HouseBank` e dimensionamento para **200 e 500+ jogadores simultâneos**: [plano.md — Dimensionamento de Hardware](../plano.md#5-dimensionamento-de-hardware-para-50-jogadores-simultâneos-e-escala).

O nó pode ficar em outro servidor, em rede privada. A base da rede principal cresce durante a sincronização e já encheu o disco de um servidor de homologação: não a coloque no mesmo volume do banco.

## 3. Preparar o servidor

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl git build-essential nginx postgresql postgresql-contrib redis-server certbot python3-certbot-nginx docker.io ufw

curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
sudo npm install -g pm2

sudo systemctl enable --now postgresql redis-server nginx docker
```

## 4. Firewall e serviços internos

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 22/tcp comment 'SSH'
sudo ufw allow 80/tcp comment 'HTTP (redirecionamento e Certbot)'
sudo ufw allow 443/tcp comment 'HTTPS'
sudo ufw allow 7075/tcp comment 'Nano P2P'   # só com nó Nano
sudo ufw enable
sudo ufw status verbose
```

Mantenha PostgreSQL e Redis só no loopback:

- `/etc/postgresql/*/main/postgresql.conf`: `listen_addresses = '127.0.0.1'`
- `/etc/redis/redis.conf`: `bind 127.0.0.1 ::1` e `protected-mode yes`

Reinicie os dois e confira com `ss -tlnp` que nenhuma dessas portas escuta em `0.0.0.0`.

## 5. Banco de dados

```bash
sudo -u postgres psql -c "ALTER USER postgres WITH PASSWORD 'UMA_SENHA_FORTE';"
sudo -u postgres psql -c "CREATE DATABASE matrix_casino OWNER postgres;"
```

## 6. Instalar o cassino

### 6.1 Código

```bash
sudo mkdir -p /opt/xcyber-matrix-casino
sudo chown -R $USER:$USER /opt/xcyber-matrix-casino
git clone <URL_DO_REPOSITORIO> /opt/xcyber-matrix-casino
cd /opt/xcyber-matrix-casino
```

### 6.2 Variáveis (`backend/.env`)

Comece sem caixa e sem e-mail; eles entram na seção 9. O significado de cada variável está em [configuracao.md](configuracao.md).

```dotenv
NODE_ENV=production
PORT=3001
BIND_HOST=127.0.0.1
TRUST_LOOPBACK_PROXY=true
FRONTEND_URL=https://seucassino.com
APP_REVISION=v8.2

DATABASE_URL="postgresql://postgres:UMA_SENHA_FORTE@127.0.0.1:5432/matrix_casino?schema=public"
REDIS_URL="redis://127.0.0.1:6379"

# Gere com: openssl rand -hex 32
JWT_SECRET="<64 caracteres hexadecimais>"

# Painel de gestão: exige conta administradora.
DISABLE_TEMP_ADMIN=false
TEMP_ADMIN_NO_AUTH=false

# Caixa desligado por enquanto
NANO_NETWORK=
NANO_RPC_URL=
NANO_WALLET_ID=
ALLOW_REAL_BETTING=false
```

Proteja o arquivo: `chmod 600 backend/.env`.

> O repositório traz um `backend/.env` de exemplo versionado. Substitua todo o conteúdo e não faça commit desse arquivo com os valores do servidor.

`TRUST_LOOPBACK_PROXY=true` é necessário com o Nginx na mesma máquina: sem ele, todos os visitantes dividem o mesmo limite de requisições e o caixa em rede `live` não abre.

### 6.3 Compilar e migrar

```bash
cd /opt/xcyber-matrix-casino
SITE_URL=https://seucassino.com bash scripts/deploy.sh
```

O script instala as dependências, compila o frontend e o backend e aplica as migrations. `SITE_URL` é lida no build do frontend e define os links de compartilhamento.

### 6.4 Iniciar com PM2

```bash
cd /opt/xcyber-matrix-casino/backend
pm2 start dist/main.js --name matrix-backend --time

cd /opt/xcyber-matrix-casino/frontend
pm2 start npm --name matrix-frontend --time -- start

pm2 save
pm2 startup
```

Confira:

```bash
curl -s http://127.0.0.1:3001/api/health    # "status":"ONLINE","version":"8.2.0"
curl -s http://127.0.0.1:3001/api/ready     # "status":"READY"
curl -sI http://127.0.0.1:3000/lobby        # HTTP 200
```

O backend escreve no log, ao iniciar, a situação do envio de e-mails e o saldo da banca.

## 7. Nó Nano (rede principal)

Só é necessário para operar com XNO. A configuração abaixo é a que roda no servidor de homologação.

```bash
sudo mkdir -p /var/lib/nano-live/Nano

sudo tee /var/lib/nano-live/Nano/config-node.toml >/dev/null <<'EOF'
[rpc]
enable = true

[node]
enable_voting = false
EOF

sudo tee /var/lib/nano-live/Nano/config-rpc.toml >/dev/null <<'EOF'
address = "::ffff:0.0.0.0"
enable_control = true
port = 7076
EOF

docker run -d \
  --name matrix-nano-live \
  --restart unless-stopped \
  -p 7075:7075 \
  -p 127.0.0.1:7076:7076 \
  -v /var/lib/nano-live:/root \
  nanocurrency/nano:V28.2 \
  nano_node daemon --network=live --data_path=/root/Nano
```

`enable_control = true` libera as chamadas que movimentam fundos (criar carteira, enviar, receber). Por isso a porta 7076 é publicada **só em `127.0.0.1`**: nunca troque por `-p 7076:7076`.

Criar a carteira e guardar a seed:

```bash
curl -s -d '{"action":"version"}' http://127.0.0.1:7076
curl -s -d '{"action":"wallet_create"}' http://127.0.0.1:7076
# Guarde o valor de "wallet": é o NANO_WALLET_ID (64 caracteres hexadecimais)

curl -s -d '{"action":"wallet_export","wallet":"<NANO_WALLET_ID>"}' http://127.0.0.1:7076
# A seed dá controle total sobre os fundos. Guarde uma cópia fora do servidor.
```

O painel de gestão também cria a carteira e guarda o identificador e a seed em `/var/lib/nano-live/` (arquivos `wallet-id.txt` e `wallet-seed.txt`, legíveis só pelo dono).

Acompanhe a sincronização com `curl -s -d '{"action":"block_count"}' http://127.0.0.1:7076`. Depósitos e saques dependem de o nó ter conferido e confirmado os blocos envolvidos.

## 8. Nginx com HTTPS

Crie `/etc/nginx/sites-available/matrix-casino.conf`:

```nginx
limit_req_zone $binary_remote_addr zone=auth_limit:10m rate=5r/s;
limit_req_zone $binary_remote_addr zone=api_limit:10m rate=30r/s;

upstream frontend_upstream { server 127.0.0.1:3000; keepalive 32; }
upstream backend_upstream  { server 127.0.0.1:3001; keepalive 32; }

server {
    listen 80;
    listen [::]:80;
    server_name seucassino.com www.seucassino.com;

    location /.well-known/acme-challenge/ { root /var/www/certbot; }
    location / { return 301 https://$host$request_uri; }
}

server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name seucassino.com www.seucassino.com;

    ssl_certificate     /etc/letsencrypt/live/seucassino.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/seucassino.com/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers off;
    ssl_session_timeout 1d;
    ssl_session_cache shared:SSL:10m;
    ssl_session_tickets off;

    add_header Strict-Transport-Security "max-age=63072000; includeSubDomains; preload" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    # Arquivos e pastas ocultos (.git, .env)
    location ~ /\. { deny all; access_log off; log_not_found off; }

    # Painel de gestão e administração: só os IPs da operação.
    location = /admin.html {
        allow 203.0.113.10;   # IP da operação
        deny all;
        proxy_pass http://frontend_upstream;
        proxy_set_header Host $host;
    }
    location ~ ^/api/(crypto-admin|admin)/ {
        allow 203.0.113.10;   # IP da operação
        deny all;
        proxy_pass http://backend_upstream;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }

    location /api/auth/ {
        limit_req zone=auth_limit burst=10 nodelay;
        proxy_pass http://backend_upstream;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }

    location /api/ {
        limit_req zone=api_limit burst=50 nodelay;
        proxy_pass http://backend_upstream;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_read_timeout 60s;
    }

    location /socket.io/ {
        proxy_pass http://backend_upstream;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_read_timeout 86400s;
    }

    location / {
        proxy_pass http://frontend_upstream;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }
}
```

O bloco do painel é a segunda barreira: a primeira é a exigência de conta administradora no backend. A banca, a gestão de contas e a configuração de e-mail dependem do painel, então ele precisa ficar acessível para a operação. Sem IP fixo, use uma VPN e libere a faixa dela. Para não ter painel nenhum, troque os dois blocos por `return 404;` e defina `DISABLE_TEMP_ADMIN=true`; nesse caso a banca só é alcançada pela API.

Ativar e emitir o certificado:

```bash
sudo ln -s /etc/nginx/sites-available/matrix-casino.conf /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx

sudo certbot --nginx -d seucassino.com -d www.seucassino.com
sudo certbot renew --dry-run
```

O arquivo `nginx/matrix.conf` do repositório é o do Docker Compose, em HTTP. Não o use em produção.

## 9. Depois de instalar

Nesta ordem.

**1. Primeira conta administradora.** Crie a conta e promova-a no banco: [painel-de-gestao.md](painel-de-gestao.md#a-primeira-conta-administradora). Entre no site com ela e abra `/admin.html`.

**2. E-mail.** No painel, **E-mails enviados → Configurar o envio de e-mails**. Use um remetente de um domínio seu, com SPF e DKIM. Envie um e-mail de teste e confira que chegou. Sem isso ninguém confirma o cadastro nem saca. Detalhes em [contas-e-email.md](contas-e-email.md#envio-dos-e-mails).

**3. Caixa.** Com o nó sincronizado e a carteira criada:

```bash
cd /opt/xcyber-matrix-casino
CRYPTO_RESTART_PM2=matrix-backend ./scripts/crypto-mode.sh live http://127.0.0.1:7076 <NANO_WALLET_ID>
```

Confirme que `NANO_ALLOW_HTTP_LIVE` não está `true` no `.env`. O painel liga essa variável quando o modo LIVE é ativado por ele; se usar o painel, volte-a para `false` e reinicie o backend. Operação do caixa: [implantacao-e-operacao-crypto.md](implantacao-e-operacao-crypto.md).

**4. Banca.** O modo `live` libera as apostas com saldo real, mas as mesas só aceitam apostas que a banca cobre. No cartão **Banca do cassino**, faça o aporte inicial em prêmios e ajuste as regras: [banca.md](banca.md#primeiros-passos).

**5. Conferência.** `/api/health` deve mostrar `realBetting: true` e `cryptoNetwork: "live"` quando consultado por HTTPS. Faça um cadastro de teste, confirme o e-mail e abra a Carteira.

## 10. Backup e manutenção

Backup diário do banco, no crontab do root (`sudo crontab -e`):

```cron
0 3 * * * MATRIX_BACKUP_DIR=/var/backups/matrix PGDATABASE=matrix_casino bash /opt/xcyber-matrix-casino/scripts/backup_db.sh >> /var/log/matrix-backup.log 2>&1
```

Guarde cópias fora do servidor e ensaie a restauração em um banco separado. O backup do banco não inclui a carteira do nó Nano: guarde a seed à parte.

Diagnóstico rápido:

```bash
pm2 status
pm2 logs matrix-backend --lines 100
curl -s http://127.0.0.1:3001/api/health
curl -s http://127.0.0.1:3001/api/ready
curl -s -d '{"action":"block_count"}' http://127.0.0.1:7076
df -h /            # e o volume do nó Nano
```

Rotina sugerida: saques pendentes, saldo livre da banca, situação do nó e espaço em disco, todos os dias. As tarefas do painel estão em [painel-de-gestao.md](painel-de-gestao.md#rotinas).

## 11. Antes de abrir ao público

**Servidor**

- [ ] HTTPS ativo, com renovação automática testada.
- [ ] Portas 3000, 3001, 5432, 6379 e 7076 fechadas para fora (`ss -tlnp` e um teste de outra máquina).
- [ ] `JWT_SECRET` gerado para este servidor, com 32 caracteres ou mais, fora do repositório.
- [ ] `TRUST_LOOPBACK_PROXY=true` e `NODE_ENV=production`.
- [ ] Backup diário rodando e restauração ensaiada.

**Painel e contas**

- [ ] `TEMP_ADMIN_NO_AUTH=false`. Com `true`, qualquer visitante lê códigos de e-mail, ajusta saldo real e revela a seed.
- [ ] `/admin.html`, `/api/crypto-admin/` e `/api/admin/` liberados só para a operação.
- [ ] Contas administradoras revisadas: só as necessárias, com senha forte.
- [ ] Contas de teste antigas bloqueadas ou com senha trocada.

**E-mail**

- [ ] SMTP configurado com domínio próprio (SPF e DKIM) e e-mail de teste recebido.
- [ ] `EMAIL_KEEP_BODY=false`.

**Caixa**

- [ ] `NANO_ALLOW_HTTP_LIVE=false`.
- [ ] Nó sincronizado, RPC só em rede interna, seed guardada fora do servidor.
- [ ] Disco dedicado para a base do nó.
- [ ] Decisão tomada sobre como os ganhos serão pagos em XNO: [nano-cashier.md](nano-cashier.md#onde-ficam-os-xno).
- [ ] Itens de autorização, demanda e controles de [nano-cashier.md](nano-cashier.md#antes-de-operar-com-valores-reais).

**Banca e jogos**

- [ ] Saldo de prêmios aportado e regras definidas.
- [ ] Retorno dos jogos conferido com `scripts/measure_returns.ts`. Decisão tomada sobre Red Pill e Matrix Code, que devolvem perto de 50%: [jogos.md](jogos.md).
- [ ] Texto do site revisado: só Mines e Crash têm resultado recalculável pelas sementes ([jogos.md](jogos.md#verificação-das-rodadas)).
- [ ] Site testado em aparelhos Android e iPhone de verdade, com leitor de tela, navegação por teclado, zoom e conexão instável.

**Jogo responsável**

- [ ] Limites de depósito e de perda, pausa, autoexclusão, verificação de idade e aceite de termos **não existem no sistema**. Estão no [roteiro](roteiro.md) e costumam ser exigência legal para operar com dinheiro real.

## 12. Atualizar para uma versão nova

1. Leia a seção da versão no [CHANGELOG](../CHANGELOG.md), em especial "Mudanças que pedem atenção".
2. Faça backup do banco: `bash scripts/backup_db.sh`.
3. Atualize o código (`git fetch` e `git checkout` da tag) e rode `bash scripts/deploy.sh`. As migrations só acrescentam tabelas e colunas, então a versão anterior do backend continua funcionando sobre o banco migrado.
4. Reinicie os dois processos juntos: `pm2 restart matrix-backend matrix-frontend`.
5. Confira `/api/health` (versão) e as páginas.

Para trocar de versão sem interromper o que está no ar, monte a versão nova em outra pasta, compile lá, pare os processos antigos e inicie os novos nas mesmas portas. Os antigos ficam parados, prontos para voltar.

**Banco criado antes das migrations.** Um banco antigo, criado com `prisma db push`, não tem o histórico de migrations. Compare o esquema com a migration inicial e, se forem equivalentes, registre-a como aplicada antes de aplicar as demais:

```bash
cd backend
./node_modules/.bin/prisma migrate resolve --applied 20261118000000_baseline
./node_modules/.bin/prisma migrate deploy
```

**Ao subir para a 7.0.** A banca abre sozinha com o resultado acumulado dos jogos em saldo real. Se ele for pequeno, as mesas recusam apostas com saldo real até um aporte: [banca.md](banca.md#abertura-da-banca).

## 13. Proteções do sistema

| Camada | Proteção |
| :--- | :--- |
| Saldo | Carteira travada (`SELECT ... FOR UPDATE`) em toda transação; cada movimento gera uma linha no livro-razão. Impede gasto em dobro em pedidos simultâneos. |
| Banca | Maior prêmio de cada aposta com saldo real reservado antes de aceitá-la; banca travada na mesma transação da carteira. |
| Sorteios | `node:crypto` em todos os jogos. Em Mines e Crash, resultado derivado por HMAC-SHA-256 de sementes, com o hash publicado antes e a semente revelada depois. |
| Jackpot | Sorteio com `node:crypto`. Pote real guardado no PostgreSQL, dentro da banca; pote de demonstração atualizado em operações únicas no Redis. API pública e WebSocket expõem só o prêmio em jogo. |
| Caixa | Um crédito por bloco (chave única); saque gravado antes do envio, com chave única por conta, rede e identificador; rede conferida pelo bloco gênesis; `live` só em HTTPS. |
| Contas | Senhas com bcrypt; sessões de 7 dias, revogáveis; e-mail confirmado para usar o caixa; código por e-mail em cada saque, preso ao pedido; códigos guardados só como HMAC, com cinco tentativas e limite de envios; bloqueio de conta imediato. |
| Painel | Sessão de administrador; registro de quem fez cada ação; banca só para administrador em qualquer configuração. |
| Entrada | Limite de requisições por IP no backend e no Nginx; Helmet; CORS restrito ao domínio; corpo de até 32 kB. |
