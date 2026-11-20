# Documentação

Versão 8.1. Cada documento responde a uma pergunta; comece pelo que você precisa fazer.

## Por onde começar

| Quero… | Leia |
| :--- | :--- |
| Plano completo para produção, segurança, hardware (50+ jogadores), jurisdição, negócio e Waves | [Plano mestre (`plano.md`)](../plano.md) |
| Entender o que é o sistema e rodá-lo na minha máquina | [README](../README.md) |
| Instalar em um servidor, com HTTPS | [Manual de instalação e segurança](manual-de-instalacao-e-seguranca.md) |
| Operar o dia a dia: contas, e-mails, caixa, banca | [Painel de gestão](painel-de-gestao.md) |
| Liberar apostas com saldo real sem risco para a casa | [Banca do cassino](banca.md) |
| Saber quanto cada jogo devolve e como conferir uma rodada | [Jogos](jogos.md) |
| Ligar o caixa, trocar de rede ou mudar de servidor | [Operação do caixa Nano](implantacao-e-operacao-crypto.md) |
| Integrar ou depurar uma chamada | [Referência da API](api.md) |
| Saber o que falta antes de abrir ao público | [Roteiro](roteiro.md) e a [lista de abertura](manual-de-instalacao-e-seguranca.md#11-antes-de-abrir-ao-público) |

## Todos os documentos

### Operação

| Documento | Conteúdo |
| :--- | :--- |
| [painel-de-gestao.md](painel-de-gestao.md) | Como entrar no painel, o que cada seção faz, rotinas e o que só existe na API. |
| [banca.md](banca.md) | Saldo de prêmios, reserva por aposta, retenção do lucro, limite por rodada e quanto cada mesa aceita. |
| [contas-e-email.md](contas-e-email.md) | Cadastro com e-mail confirmado, códigos, sessões, bloqueio, envio de e-mails e gestão de contas. |
| [nano-cashier.md](nano-cashier.md) | Como o caixa funciona, regras do dinheiro, onde ficam os XNO e o que conferir antes de operar com valores reais. |
| [implantacao-e-operacao-crypto.md](implantacao-e-operacao-crypto.md) | Modos do caixa, simulação de depósitos, diagnóstico, backup e migração de servidor. |

### Instalação e configuração

| Documento | Conteúdo |
| :--- | :--- |
| [manual-de-instalacao-e-seguranca.md](manual-de-instalacao-e-seguranca.md) | Servidor, firewall, banco, nó Nano, Nginx com HTTPS, primeiros passos depois de instalar, atualização de versão e lista de abertura. |
| [configuracao.md](configuracao.md) | Todas as variáveis de ambiente, perfis prontos e os limites do Docker Compose. |

### Referência técnica

| Documento | Conteúdo |
| :--- | :--- |
| [arquitetura.md](arquitetura.md) | Componentes, regras de projeto, caminho de uma aposta, módulos, tabelas, eventos em tempo real e limites conhecidos. |
| [jogos.md](jogos.md) | Regras e pagamentos dos seis jogos, retorno medido, jackpot, verificação das rodadas e parâmetros de pagamento. |
| [api.md](api.md) | Todas as rotas, com quem pode chamar, o corpo e os erros. |
| [testes.md](testes.md) | As suítes, como preparar o banco de teste, a medição de retorno e o que conferir antes de publicar. |

### Planejamento e histórico

| Documento | Conteúdo |
| :--- | :--- |
| [plano.md](../plano.md) | Plano mestre de produção: tesouraria Nano Hot/Cold, segurança, SMTP, hardware, jurisdição, plano de negócio e Waves 0–5. |
| [roteiro.md](roteiro.md) | O que falta fazer, por prioridade e mapeado nas Waves. |
| [CHANGELOG](../CHANGELOG.md) | O que mudou em cada versão. |
| [historico/publicacoes.md](historico/publicacoes.md) | Diário do servidor de homologação: o que está no ar, backups e como voltar atrás. |
| [historico/plano-v6.0.md](historico/plano-v6.0.md), [historico/plano-v5.0.md](historico/plano-v5.0.md) | Planos das versões anteriores, como foram escritos. |

Fora desta pasta: `design-system/xcyber-matrix-casino/MASTER.md` descreve cores, tipografia e componentes visuais.

## Três coisas que todo operador precisa saber

1. **Com saldo real, as mesas só aceitam apostas que a banca cobre.** Banca vazia significa mesas fechadas para saldo real. O aporte é feito no painel, por uma conta administradora. [banca.md](banca.md)
2. **O saque de uma conta sai do endereço Nano dela.** Quem ganha mais do que depositou não saca o ganho até a casa mover XNO para aquele endereço. Não há carteira central. [nano-cashier.md](nano-cashier.md#onde-ficam-os-xno)
3. **Sem servidor de e-mail, ninguém confirma o cadastro nem saca.** Em teste, os códigos aparecem na caixa de saída do painel; em operação, isso precisa estar desligado. [contas-e-email.md](contas-e-email.md)

## Como manter esta documentação

- Um fato mora em um documento só; os outros apontam para ele.
- O que é datado (o que está no ar, backups, resultados de uma homologação) vai em [historico/publicacoes.md](historico/publicacoes.md), não nos documentos de referência.
- Percentual de retorno só entra depois de medido com `scripts/measure_returns.ts`. Contagem de testes só entra depois de a suíte rodar.
- Regra interna do jackpot (contribuição, chance e divisão) fica só em [jogos.md](jogos.md) e [banca.md](banca.md), nunca em texto que o jogador vê.
- Mudou uma rota, uma variável ou uma regra de jogo: atualize [api.md](api.md), [configuracao.md](configuracao.md) ou [jogos.md](jogos.md) no mesmo commit.
