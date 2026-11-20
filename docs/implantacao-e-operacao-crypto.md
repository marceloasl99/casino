# Operação do caixa Nano

Como ligar e desligar o caixa, trocar de rede, simular depósitos, diagnosticar problemas e levar o cassino para outro servidor. As regras do caixa estão em [nano-cashier.md](nano-cashier.md); a instalação do servidor e do nó, no [manual de instalação](manual-de-instalacao-e-seguranca.md).

## Os quatro modos

| Modo | Caixa | Apostas com saldo real | Nó | Para que serve |
| :--- | :--- | :--- | :--- | :--- |
| `off` | Desligado | Bloqueadas | Nenhum | Ambiente só de demonstração. |
| `sim` | Ligado, rede `dev` | Bloqueadas | Simulador local (`scripts/nano-cashier/sim-daemon.mjs`, porta 18080) | Testar depósito e saque sem nó Nano. |
| `dev` | Ligado, rede `dev` | Bloqueadas | Nó Nano de testes | Homologar com uma blockchain de teste. |
| `live` | Ligado, rede `live` | Liberadas | Nó Nano da rede principal | Operação com XNO de verdade. |

Nos modos `sim` e `dev`, depósitos e saques movimentam só o saldo de demonstração.

Há dois jeitos de trocar: pelo painel ou pelo script. Os dois gravam no mesmo `.env` do backend.

| | Painel (`/admin.html`) | Script (`scripts/crypto-mode.sh`) |
| :--- | :--- | :--- |
| Quando vale | Na hora, sem reiniciar | Depois de reiniciar o backend |
| Modos | `off`, `sim`, `live` | `off`, `sim`, `dev`, `live` |
| HTTP em `live` | Liga `NANO_ALLOW_HTTP_LIVE=true` | Não mexe nessa variável |
| Registro | Fica no registro de ações | Não fica |

## Pelo painel

Cartões **PROD · Crypto Real (LIVE)**, **SIMULADOR (SIM)** e **Somente DEMO (OFF)**, e a chave **Permitir apostas em modo REAL**. Ver [painel-de-gestao.md](painel-de-gestao.md#modo-de-operação).

Ao ativar LIVE pelo painel, o caixa passa a responder também em HTTP. Em produção com HTTPS, depois de ativar, defina `NANO_ALLOW_HTTP_LIVE=false` no `.env` e reinicie o backend.

## Pelo script

```bash
# Ver o modo atual e testar o RPC
./scripts/crypto-mode.sh status

# Desligar o caixa e bloquear apostas com saldo real
./scripts/crypto-mode.sh off

# Simulador local
./scripts/crypto-mode.sh sim

# Nó Nano de testes
./scripts/crypto-mode.sh dev http://127.0.0.1:17076 <WALLET_ID_64_HEX>

# Rede principal: confere o bloco gênesis do nó antes de gravar
./scripts/crypto-mode.sh live http://127.0.0.1:7076 <WALLET_ID_64_HEX>
```

O script altera `backend/.env`. O backend só lê esse arquivo ao iniciar, então reinicie depois. Para o script reiniciar sozinho:

```bash
CRYPTO_RESTART_PM2=matrix-backend ./scripts/crypto-mode.sh live http://127.0.0.1:7076 <WALLET_ID_64_HEX>
```

| Variável | Efeito |
| :--- | :--- |
| `CRYPTO_ENV_FILE` | Outro arquivo `.env` (padrão: `backend/.env`). |
| `CRYPTO_RESTART_PM2` | Nome do processo PM2 do backend a reiniciar. |
| `CRYPTO_USE_PM2=true` | Mantém o simulador como processo PM2 (`matrix-nano-sim`). |
| `NANO_SIM_PORT` | Porta do simulador (padrão 18080). |

A cotação é fixa em 1 XNO = 1.000 MXC. O script ainda aceita um último argumento de cotação por compatibilidade, mas só o valor `100000` (centavos por XNO) passa: qualquer outro encerra com erro. Não informe esse argumento.

## Simular depósitos

No modo `sim`:

- **Pelo site:** a página Carteira mostra o botão **Simular depósito (+10 XNO)**.
- **Pelo painel:** botões **+10 XNO** e **+100 XNO** no cartão do simulador, o atalho na lista de usuários, ou **Simular depósito XNO** em Operações manuais.
- **Pelo terminal:** copie o endereço mostrado na Carteira e rode:

  ```bash
  ./scripts/crypto-mode.sh fund nano_1... 25.5
  ```

  Depois clique em **Receber e atualizar saldo** na Carteira.

## De um banco de testes para a rede principal

Contas e saques são separados por rede, então registros de `dev` não se misturam com os de `live`. Para limpar o que sobrou dos testes antes de operar:

- **Pelo painel:** **Limpar contas DEV**, na seção Usuários.
- **Pelo banco**, com o caixa desligado:

  ```sql
  DELETE FROM "NanoWithdrawal" WHERE network = 'dev';
  DELETE FROM "NanoDeposit" WHERE network = 'dev';
  DELETE FROM "NanoAccount" WHERE network = 'dev';
  ```

Nunca apague registros da rede `live`: a tabela de depósitos é o que impede crédito em dobro, e a de saques é o que impede envio em dobro.

O saldo de demonstração movimentado nos testes não vira saldo real.

## Diagnóstico

```bash
./scripts/crypto-mode.sh status                                   # modo gravado no .env e resposta do RPC
curl -s http://127.0.0.1:3001/api/health                          # realBetting e cryptoNetwork em uso
curl -s -d '{"action":"block_count"}' http://127.0.0.1:7076       # blocos conferidos e confirmados no nó
curl -s -d '{"action":"version"}' http://127.0.0.1:7076           # rede do nó
```

| O que o jogador ou o painel mostra | Causa provável |
| :--- | :--- |
| "Caixa cripto indisponível neste ambiente." | Caixa desligado, ou rede `live` acessada por HTTP sem `NANO_ALLOW_HTTP_LIVE=true`. Com proxy na frente, confira `TRUST_LOOPBACK_PROXY=true` e o cabeçalho `X-Forwarded-Proto`. |
| "Não foi possível consultar o nó Nano." | RPC fora do ar, nó de outra rede, ou carteira bloqueada. |
| "Confirme seu e-mail em Minha conta para usar o caixa." | Conta sem e-mail confirmado. |
| "Saldo confirmado insuficiente." | O endereço Nano da conta não tem XNO confirmado para o saque, mesmo havendo saldo em MXC. Ver [Onde ficam os XNO](nano-cashier.md#onde-ficam-os-xno). |
| "Aguarde a confirmação do saque anterior." | Há um saque pendente. Ele é reenviado a cada consulta da Carteira. |
| "O ambiente mudou. Atualize a carteira." | O modo do caixa foi trocado com a página aberta. |
| Depósito enviado e não creditado | O bloco ainda não foi confirmado pelo nó, ou o nó não terminou de sincronizar. O crédito entra na consulta seguinte à confirmação. |
| `cryptoNetwork: null` em `/api/health` com o `.env` em `live` | A requisição chegou por HTTP. |

## Levar para outro servidor

A migração precisa preservar duas coisas: o PostgreSQL, que guarda o controle de depósitos já creditados e de saques já pedidos, e a seed da carteira do nó.

**No servidor de origem**

```bash
# 1. Parar as movimentações do caixa
CRYPTO_RESTART_PM2=matrix-backend ./scripts/crypto-mode.sh off

# 2. Backup do PostgreSQL
PGDATABASE=matrix_casino MATRIX_BACKUP_DIR=/var/backups/xcyber-matrix-casino bash scripts/backup_db.sh
```

Copie o arquivo `.dump` e a seed da carteira (ou os dados do nó parado) para o servidor novo, por um canal seguro.

**No servidor de destino**

1. Instale o cassino e o nó pelo [manual de instalação](manual-de-instalacao-e-seguranca.md), sem ligar o caixa.
2. Restaure o banco e aplique as migrations:

   ```bash
   pg_restore --clean --if-exists --no-owner -d matrix_casino /caminho/matrix_db_TIMESTAMP.dump
   cd /opt/xcyber-matrix-casino/backend && ./node_modules/.bin/prisma migrate deploy
   ```

3. Restaure a carteira no nó com a mesma seed: `{"action":"wallet_create","seed":"<SEED>"}`.
4. Se o nó novo der outro identificador à carteira, atualize o vínculo antes de ligar o caixa:

   ```sql
   UPDATE "NanoAccount" SET wallet = '<NOVO_WALLET_ID>' WHERE network = 'live';
   ```

5. Espere o nó sincronizar, ative o modo `live` e confira `GET /api/health`, `GET /api/ready` e a Carteira de uma conta de teste.
6. Concilie os saques pendentes com os blocos na rede antes de liberar novos saques.

Restaurar só a seed, sem o banco, perde o controle de pedidos repetidos e de depósitos já creditados.

## Backup de rotina

`scripts/backup_db.sh` gera um arquivo no formato próprio do PostgreSQL e confere se ele é legível. Configure a conexão com `PGHOST`, `PGPORT`, `PGUSER` e `PGDATABASE`; o destino, com `MATRIX_BACKUP_DIR`. Com PostgreSQL em contêiner, informe `MATRIX_POSTGRES_CONTAINER`. Restaure primeiro em um banco separado e compare as contagens de usuários, carteiras, lançamentos e rodadas.

Agendamento diário: [manual de instalação](manual-de-instalacao-e-seguranca.md#10-backup-e-manutenção).
