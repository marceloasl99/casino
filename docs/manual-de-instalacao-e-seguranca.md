# Manual de Instalação, Hardening de Segurança e Operação em Produção (HTTPS 443)
### xCyber MatriX Casino v2.5.0

Este documento é o guia definitivo para provisionar, endurecer (hardening) e operar o **xCyber MatriX Casino** em um servidor Linux de produção (Ubuntu 22.04 / 24.04 LTS), expondo publicamente o serviço de forma segura através de **HTTPS (porta 443)** com terminação SSL/TLS no Nginx e caixa criptográfico Nano (XNO) em rede Mainnet (live).

---

## 1. Arquitetura de Produção e Topologia de Rede

```mermaid
flowchart TD
    subgraph Internet ["🌐 Internet Pública"]
        Users["Usuários / Navegadores"]
        NanoP2P["Rede Nano (P2P Gossip)"]
    end

    subgraph Firewall ["🛡️ Firewall (UFW)"]
        P443["Porta 443/TCP (HTTPS & WSS)"]
        P80["Porta 80/TCP (Redireciona 301 para 443)"]
        P22["Porta 22/TCP (SSH)"]
        P7075["Porta 7075/TCP (Nano P2P)"]
    end

    subgraph Host ["💻 Servidor de Produção (127.0.0.1 Loopback)"]
        Nginx["Nginx Reverse Proxy & SSL"]
        Frontend["Next.js Frontend (Porta 3000)"]
        Backend["Express API Engine (Porta 3001)"]
        Postgres[("PostgreSQL 16 (Porta 5432)")]
        Redis[("Redis Cache & RateLimit (Porta 6379)")]
        NanoNode["Nó Nano Mainnet (Docker RPC 7076)"]
    end

    Users -->|HTTPS / WSS| P443 --> Nginx
    Users -->|HTTP| P80 --> Nginx
    NanoP2P <-->|P2P 7075| P7075 <--> NanoNode

    Nginx -->|Proxy HTTP| Frontend
    Nginx -->|Proxy /api/ & /socket.io/| Backend
    Backend -->|Prisma Pool| Postgres
    Backend -->|PubSub / Limiter| Redis
    Backend -->|RPC Loopback| NanoNode
```

### Regra de Ouro de Exposição:
* **Expostos publicamente:** Apenas as portas `80/tcp` (redirecionamento HTTP), `443/tcp` (HTTPS / WebSocket seguro), `22/tcp` (SSH) e opcionalmente `7075/tcp` (P2P Nano).
* **Restritos estritamente ao Loopback (`127.0.0.1`):** Portas `3000` (Frontend), `3001` (Backend), `5432` (PostgreSQL), `6379` (Redis) e `7076` (RPC do Nó Nano). **Nenhuma dessas portas deve responder para a internet externa.**

---

## 2. Requisitos de Infraestrutura

* **Sistema Operacional:** Ubuntu 22.04 LTS ou Ubuntu 24.04 LTS (x86_64).
* **Recursos para o Cassino (Web + API + Postgres + Redis):**
  * Mínimo: 2 vCPUs, 4 GB de RAM, 40 GB SSD.
* **Recursos Adicionais para o Nó Nano (Mainnet):**
  * +2 a 4 vCPUs, +8 GB de RAM, +120 GB NVMe dedicados ao ledger LMDB.
  * *Recomendação:* em ambientes de alta carga, o nó Nano pode residir em container isolado na mesma VPC ou servidor dedicado via rede privada.

---

## 3. Preparação do Servidor e Dependências

Execute os comandos abaixo como `root` ou usuário com privilégios `sudo`:

```bash
# 1. Atualizar repositórios e pacotes do sistema
sudo apt update && sudo apt upgrade -y

# 2. Instalar ferramentas essenciais, Nginx, PostgreSQL, Redis e Certbot
sudo apt install -y curl git build-essential nginx postgresql postgresql-contrib redis-server certbot python3-certbot-nginx docker.io ufw

# 3. Instalar Node.js 22 LTS e PM2 globalmente
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
sudo npm install -g pm2

# 4. Habilitar serviços essenciais no boot
sudo systemctl enable --now postgresql redis-server nginx docker
```

---

## 4. Hardening do Firewall (UFW) e Serviços Internos

### 4.1 Configuração Estrita do Firewall UFW

```bash
# Definir políticas padrão: negar entrada, permitir saída
sudo ufw default deny incoming
sudo ufw default allow outgoing

# Liberar portas necessárias
sudo ufw allow 22/tcp comment 'SSH'
sudo ufw allow 80/tcp comment 'HTTP (Redirecionamento / Certbot)'
sudo ufw allow 443/tcp comment 'HTTPS Seguro'
sudo ufw allow 7075/tcp comment 'Nano Mainnet P2P'

# Ativar firewall
sudo ufw enable
sudo ufw status verbose
```

### 4.2 Isolar PostgreSQL e Redis no Loopback

* **PostgreSQL:** No arquivo `/etc/postgresql/*/main/postgresql.conf`, verifique:
  ```ini
  listen_addresses = '127.0.0.1'
  ```
* **Redis:** No arquivo `/etc/redis/redis.conf`, certifique-se de:
  ```ini
  bind 127.0.0.1 ::1
  protected-mode yes
  ```
* Reiniciar os serviços e conferir com `ss -tlnp` que nenhuma dessas portas escuta em `0.0.0.0`.

---

## 5. Provisionamento do Banco de Dados

```bash
# Criar usuário e base de dados para o cassino
sudo -u postgres psql -c "ALTER USER postgres WITH PASSWORD 'DEFINA_UMA_SENHA_MUITO_FORTE_AQUI';"
sudo -u postgres psql -c "CREATE DATABASE matrix_casino OWNER postgres;"
```

---

## 6. Instalação e Configuração do Cassino

### 6.1 Clonar o Repositório

```bash
sudo mkdir -p /opt/xcyber-matrix-casino
sudo chown -R $USER:$USER /opt/xcyber-matrix-casino
git clone https://github.com/marceloasl99/casino.git /opt/xcyber-matrix-casino
cd /opt/xcyber-matrix-casino
```

### 6.2 Configurar o Arquivo de Variáveis (`backend/.env`)

Crie o arquivo `/opt/xcyber-matrix-casino/backend/.env` com as configurações estritas de produção:

```ini
# ==========================================
# xCyber MatriX Casino - Produção (HTTPS)
# ==========================================

NODE_ENV=production
PORT=3001
BIND_HOST=127.0.0.1
TRUST_LOOPBACK_PROXY=true
FRONTEND_URL=https://seucassino.com
WEB3_ORIGIN=https://seucassino.com

# Banco de Dados & Cache
DATABASE_URL="postgresql://postgres:DEFINA_UMA_SENHA_MUITO_FORTE_AQUI@127.0.0.1:5432/matrix_casino?schema=public"
REDIS_URL="redis://127.0.0.1:6379"

# Segredo JWT (gere um novo com: openssl rand -hex 32)
JWT_SECRET="GERAR_STRING_HEX_DE_64_CARACTERES"

# Painel de gestão (/admin.html e /api/crypto-admin): caixa, contas de usuário, e-mails e registro de ações.
# Exige sessão ADMIN. DISABLE_TEMP_ADMIN=true desliga o painel inteiro, inclusive a gestão de contas.
# Para usar a gestão de contas em produção, deixe false e restrinja o acesso por IP no proxy (seção 7).
DISABLE_TEMP_ADMIN=true
# Nunca defina TEMP_ADMIN_NO_AUTH=true em produção: remove o login do painel.

# E-mails: confirmação de cadastro, código de saque e recuperação de senha (docs/contas-e-email.md).
# Sem SMTP_HOST nenhum e-mail sai do servidor e ninguém consegue confirmar a conta nem sacar.
SMTP_HOST=smtp.seuprovedor.com
SMTP_PORT=587
SMTP_USER=USUARIO_DO_SMTP
SMTP_PASS=SENHA_DO_SMTP
EMAIL_FROM="xCyber MatriX Casino <no-reply@seucassino.com>"
EMAIL_KEEP_BODY=false   # true guarda o texto dos e-mails, com os códigos: só em teste
SITE_URL=https://seucassino.com

# Caixa Cripto Nano (XNO) - Modo Real (LIVE)
NANO_NETWORK=live
NANO_RPC_URL=http://127.0.0.1:7076
NANO_WALLET_ID=SUA_CARTEIRA_NANO_WALLET_ID_64_HEX
NANO_CENTS_PER_XNO=1000
ALLOW_REAL_BETTING=true
NANO_SIMULATOR=false
NANO_ALLOW_HTTP_LIVE=false   # OBRIGA REQUISIÇÕES VIA HTTPS!
```

> [!CAUTION]
> **Atenção:** Mantenha `NANO_ALLOW_HTTP_LIVE=false` em produção e não defina `TEMP_ADMIN_NO_AUTH`. Com `DISABLE_TEMP_ADMIN=true` as rotas do painel de gestão respondem 404, e a gestão de contas (bloqueio, e-mail, sessões) fica indisponível. Para usá-la, defina `DISABLE_TEMP_ADMIN=false`, mantenha uma conta ADMIN e libere o painel só para os IPs da operação.
>
> O remetente (`EMAIL_FROM`) precisa ser de um domínio seu com SPF e DKIM configurados no provedor de envio. Depois de subir, use **Enviar e-mail de teste** no painel.
>
> No build do frontend, defina `SITE_URL=https://seucassino.com` para que os links de compartilhamento usem o domínio público.

### 6.3 Instalar Dependências e Compilar

```bash
# 1. Backend
cd /opt/xcyber-matrix-casino/backend
npm ci
npx prisma migrate deploy
npm run build

# 2. Frontend
cd /opt/xcyber-matrix-casino/frontend
npm ci
npm run build
```

### 6.4 Configurar Inicialização no PM2

```bash
# Iniciar Backend
cd /opt/xcyber-matrix-casino/backend
pm2 start dist/main.js --name matrix-backend --time

# Iniciar Frontend na porta 3000
cd /opt/xcyber-matrix-casino/frontend
PORT=3000 pm2 start npm --name matrix-frontend --time -- start

# Salvar e habilitar inicialização com o sistema operacional
pm2 save
pm2 startup
```

---

## 7. Configuração do Nó Nano (XNO) Mainnet

Suba o container oficial do Nó Nano com a porta RPC restrita a `127.0.0.1`:

```bash
mkdir -p /var/lib/nano-live

docker run -d \
  --name matrix-nano-live \
  --restart unless-stopped \
  -p 7075:7075 \
  -p 127.0.0.1:7076:7076 \
  -v /var/lib/nano-live:/root \
  nanocurrency/nano:V28.2 \
  nano_node --daemon --network=live \
  --config node.rpc_enable=true \
  --config rpc.enable_sign_hash=true \
  --config node.enable_voting=false
```

### Criar Carteira e Fazer Backup da Seed:
```bash
# 1. Testar RPC do nó
curl -s -d '{"action":"version"}' http://127.0.0.1:7076

# 2. Criar carteira interna no nó (retorna o WALLET_ID de 64 caracteres)
curl -s -d '{"action":"wallet_create"}' http://127.0.0.1:7076

# 3. Exportar SEED de backup (CRÍTICO: anote em cofre offline seguro!)
curl -s -d '{"action":"wallet_export","wallet":"<WALLET_ID>"}' http://127.0.0.1:7076
```

---

## 8. Configuração do Nginx com SSL/TLS (Porta 443)

Crie o arquivo `/etc/nginx/sites-available/matrix-casino.conf`:

```nginx
# =========================================================
# xCyber MatriX Casino - Nginx Reverse Proxy (HTTPS 443)
# =========================================================

# Zonas de Rate Limiting para defesa de força bruta e DDoS
limit_req_zone $binary_remote_addr zone=auth_limit:10m rate=5r/s;
limit_req_zone $binary_remote_addr zone=api_limit:10m rate=30r/s;

upstream frontend_upstream {
    server 127.0.0.1:3000;
    keepalive 32;
}

upstream backend_upstream {
    server 127.0.0.1:3001;
    keepalive 32;
}

# Redirecionamento forçado de HTTP (80) para HTTPS (443)
server {
    listen 80;
    listen [::]:80;
    server_name seucassino.com www.seucassino.com;

    location /.well-known/acme-challenge/ {
        root /var/www/certbot;
    }

    location / {
        return 301 https://$host$request_uri;
    }
}

# Servidor Principal HTTPS (443)
server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name seucassino.com www.seucassino.com;

    # Certificados SSL gerenciados pelo Certbot
    ssl_certificate /etc/letsencrypt/live/seucassino.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/seucassino.com/privkey.pem;

    # Parâmetros TLS Modernos (A+ SSL Labs)
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers off;
    ssl_ciphers ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:DHE-RSA-AES128-GCM-SHA256:DHE-RSA-AES256-GCM-SHA384;
    ssl_session_timeout 1d;
    ssl_session_cache shared:SSL:10m;
    ssl_session_tickets off;

    # Headers de Segurança
    add_header Strict-Transport-Security "max-age=63072000; includeSubDomains; preload" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-XSS-Protection "1; mode=block" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    # Bloqueio estrito a arquivos e diretórios ocultos (.git, .env)
    location ~ /\. {
        deny all;
        access_log off;
        log_not_found off;
    }

    # Painel de gestão: bloqueado por padrão.
    location = /admin.html {
        return 404;
    }
    # Para usar o painel (gestão de contas, e-mails e caixa), troque o bloco acima por estes dois,
    # com os IPs da operação, e defina DISABLE_TEMP_ADMIN=false no backend:
    #
    # location = /admin.html {
    #     allow 203.0.113.10;   # IP da operação
    #     deny all;
    #     proxy_pass http://frontend_upstream;
    # }
    # location /api/crypto-admin/ {
    #     allow 203.0.113.10;
    #     deny all;
    #     proxy_pass http://backend_upstream;
    #     proxy_set_header Host $host;
    #     proxy_set_header X-Real-IP $remote_addr;
    #     proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    #     proxy_set_header X-Forwarded-Proto https;
    # }

    # Rotas de Autenticação com proteção contra força bruta
    location /api/auth/ {
        limit_req zone=auth_limit burst=10 nodelay;
        proxy_pass http://backend_upstream;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }

    # Endpoints da API REST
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

    # WebSocket Seguro (WSS - Socket.IO)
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

    # Frontend Next.js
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

### Ativação do Site e Emissão do Certificado Let's Encrypt:
```bash
sudo ln -s /etc/nginx/sites-available/matrix-casino.conf /etc/nginx/sites-enabled/matrix-casino.conf
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx

# Emitir certificado SSL gratuito
sudo certbot --nginx -d seucassino.com -d www.seucassino.com

# Testar renovação automática
sudo certbot renew --dry-run
```

---

## 9. Auditoria de Segurança do Código e Boas Práticas

| Camada | Proteção Implementada | Requisito de Produção |
| :--- | :--- | :--- |
| **Carteira / Saldo** | `SELECT ... FOR UPDATE` com locking de linha atômico em transações Prisma. | Impede race condition e gasto duplo simultâneo de saldo real. |
| **Caixa Cripto** | Chave única `userId_network_requestId` em saques; verificação de bloco confirmado em depósitos. | Impede saques repetidos por clique duplo ou instabilidade de rede. |
| **Motor de Jogos** | `node:crypto` para RNG; HMAC-SHA-256 para Provably Fair. Semente oculta até o fim da rodada. | Impede predição matemática de cartas, minas ou multiplicador de crash. |
| **Jackpot Progressivo** | Contribuição e pagamento atômicos no Redis (scripts Lua), sorteio com `node:crypto` (1 em 10.000) e reinício do pote na semente. A API pública e o WebSocket expõem só o prêmio em jogo. | Os percentuais de contribuição e de divisão são internos (`jackpot.service.ts`) e não aparecem para o jogador. |
| **Autenticação** | Senhas hasheadas com `bcryptjs` (custo 10); JWT com tempo de expiração e segredo forte. | `JWT_SECRET` deve possuir alta entropia (mínimo 32 caracteres). |
| **Painel de Gestão** | Sessão ADMIN obrigatória em `/api/crypto-admin/*` (v5.0); registro de quem fez cada ação (v6.0); `DISABLE_TEMP_ADMIN=true` desliga o painel. | **Obrigatório:** nunca use `TEMP_ADMIN_NO_AUTH=true`. Mantenha o painel desligado ou liberado só para os IPs da operação. |
| **Contas e e-mail** | E-mail confirmado para usar o caixa; código por e-mail em cada saque, preso ao pedido; códigos guardados só como HMAC, com cinco tentativas e limite de envios; sessões revogáveis; bloqueio de conta imediato (v6.0). | `SMTP_HOST` com domínio próprio (SPF e DKIM) e `EMAIL_KEEP_BODY=false`. |

---

## 10. Rotinas de Backup e Manutenção Contínua

### Backup Automatizado do Banco de Dados via Cron:
Adicione ao crontab do root (`sudo crontab -e`):

```cron
# Backup diário do banco de dados às 03:00 da manhã
0 3 * * * MATRIX_BACKUP_DIR=/var/backups/matrix PGDATABASE=matrix_casino bash /opt/xcyber-matrix-casino/scripts/backup_db.sh >> /var/log/matrix-backup.log 2>&1
```

### Comandos de Diagnóstico e Saúde Rápida:
```bash
# Status dos processos da aplicação
pm2 status

# Verificar logs em tempo real
pm2 logs matrix-backend
pm2 logs matrix-frontend

# Verificar saúde da API localmente
curl -s http://127.0.0.1:3001/api/health | jq .
curl -s http://127.0.0.1:3001/api/ready | jq .

# Verificar saúde do Nó Nano
curl -s -d '{"action":"block_count"}' http://127.0.0.1:7076 | jq .
```
