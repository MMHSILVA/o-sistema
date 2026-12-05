# O Sistema

Produtividade gamificada inspirada em Solo Leveling. O **servidor é a fonte oficial**: XP, ouro, rank, atributos,
recompensas e validações são calculados em `lib/engine.js`. O navegador só mostra a tela e envia pedidos.

## Estrutura
- `server.js`: HTTP, login (e-mail/senha, Google, recuperação), API, IA opcional, cabeçalhos de segurança.
- `lib/engine.js`: todas as regras do jogo (puras e testadas). `lib/data.js`: classes, ranks, itens, títulos e balanceamento.
- `lib/db.js`: banco. Sem `DATABASE_URL` usa SQLite local (Node 22.5+); com `DATABASE_URL` usa Postgres (Neon).
- `public/index.html`: interface (temas por classe, insígnias, molduras, auras, animações).
- `test/`: 154 testes (regras, API e interface).

## Rodar localmente
```
npm install        # só necessário para Postgres (pacote pg)
npm test
npm start          # http://localhost:3000  (SQLite em ./data)
```

## Publicar (Railway + Neon — ambiente real em produção)
O app está no ar em **https://o-sistema-production.up.railway.app/** (Railway, deploy automático a partir do GitHub `MMHSILVA/o-sistema`, branch main). O banco de produção é o Neon Postgres (projeto gratuito).
1. **Neon**: crie um projeto e copie a *connection string* (começa com `postgresql://`).
2. Suba esta pasta para um repositório no GitHub.
3. **Railway**: *New Project → Deploy from GitHub*, escolha o repositório. Build: `npm install`. Start: `npm start`.
4. Em *Variables* defina:

| Variável | Para quê |
|---|---|
| `DATABASE_URL` | string do Neon (obrigatória em produção) |
| `SECRET` | texto longo e aleatório; assina as sessões (obrigatória) |
| `PUBLIC_URL` | endereço final, ex. `https://o-sistema-production.up.railway.app` (links de e-mail e Google) |
| `TRUST_PROXY` | `1` (a Railway fica atrás de proxy; necessário para o limite de tentativas por IP) |
| `ANTHROPIC_API_KEY` | opcional: quiz de estudo/leitura e sugestões de missões |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | opcional: login com Google (URI de redirecionamento: `PUBLIC_URL/api/auth/google/cb`) |
| `RESEND_API_KEY`, `MAIL_FROM` | opcional: envio do e-mail de recuperação de senha (sem isso o link vai para o log do servidor) |

Node **22.5 ou superior** (o SQLite embutido `node:sqlite` exige 22.5+; ver `engines` no `package.json`). Use HTTPS (a Railway já usa): câmera e GPS só funcionam assim.

## Roteiro para conferir no Neon (Postgres)
O caminho do Postgres (`lib/db.js`, pacote `pg`) é revisado e tem os mesmos SQLs do SQLite (com `?` → `$n`). **Não foi possível testar com Postgres local neste ambiente** (não há `psql`, Docker nem servidor Postgres disponível): os testes automatizados rodam contra SQLite em memória, e a verificação em produção foi feita no app em produção (Railway + Neon). Antes de considerar o Postgres validado, rode: 1. Abra o app, crie uma conta e um personagem. 2. No painel do Neon, confira as tabelas `users`, `chars`, `ledger`, `names`. 3. Conclua uma missão e veja uma linha nova em `ledger`. 4. Reinicie o serviço na Railway e entre de novo: o progresso deve continuar. 5. Em *Conta*, baixe seus dados e depois exclua a conta: as linhas somem das tabelas.

## Regras principais
- Cliente nunca envia XP/ouro/rank. Ações internas (`quizSet`, `proof`, etc.) não são aceitas da rede.
- Recompensas passam por um histórico de transações (`ledger`). Concluir uma missão duas vezes é impossível (testado com 20 pedidos simultâneos).
- Validação por missão: cronômetro (tempo medido no servidor), GPS (filtros de precisão, velocidade e tempo real), foto, quiz (respostas corretas ficam no servidor).
  Qualquer missão pode ser concluída "sem prova" por 50% da recompensa; GPS ausente não é tratado como inatividade.
- Anti-inflação: teto diário de XP (acima rende 25%), missões personalizadas limitadas a 60 XP e 12 por dia, limites de itens.
- Rank é calculado por nível + dungeons derrotadas; não pode ser escolhido. Classe inicial é permanente; evoluções só dentro dela.
- Privacidade: foto só com consentimento explícito, apagável; exportação e exclusão de conta; trajeto de GPS não é guardado.

## V2.1 — Arena automática, equipamentos em 6 espaços, nomes únicos
- **Arena com 2 modos** (o jogador escolhe antes da batalha): **Automático** — o servidor executa tudo com a IA de combate e a estratégia salva no perfil (Ofensiva, Defensiva, Equilibrada, Tática); **Manual** — por turnos, 1 ataque/habilidade por turno. Contra adversário **offline**, a IA joga por ele com a estratégia dele (online = atividade nos últimos 5 min; online, ele joga quando entrar). Relatório de batalha com modo, estratégias, dano causado/recebido, habilidades usadas, vantagens de classe/raça, HP restante, duração, ouro e pontos. Histórico registra modo e estratégia.
- **Vantagens entre classes** (centralizadas em `BALANCE`): guerreiro > guardião > paladino > assassino > mago > guerreiro, +15%/−15% de dano; coexistem com as vantagens entre raças (+10%/−10%).
- **Equipamentos em 6 espaços** (Arma, Armadura, Elmo, Luvas, Botas, Acessório), com bônus somados e teto por tipo, requisitos de classe e nível, validação no servidor. Migração automática do formato antigo (1 item) sem perda de inventário.
- **Nomes únicos**: personagens e guildas com nome único no servidor (normalização: minúsculas, sem espaços nas pontas), garantido por restrição única na tabela `names` — 2 criações simultâneas com o mesmo nome só deixam 1 passar. Migração na inicialização: duplicados antigos ganham sufixo (`Nome_2`) e 1 renomeação gratuita; ninguém é apagado.
- **Integridade**: batalha automática com chave de idempotência (`idem`) — repetir não duplica recompensas; recompensa do chefe semanal 1x por semana por jogador; trocas com bloqueio de item pendente e transferência atômica (restaura em caso de falha); rankings com paginação (`?page=&limit=`, máx. 50).

## Limites conhecidos
- Avatar por IA a partir da foto **não** está implementado (precisa de uma API de imagem de terceiros). A foto é usada como rosto do personagem, com corpo, armadura, aura e moldura em SVG que evoluem com nível, classe e rank.
- Login com Google e e-mail de recuperação estão implementados, mas só funcionam com as variáveis acima e não foram testados contra os serviços reais.
- Nada impede alguém de combinar com um amigo para fingir uma foto ou um trajeto. As regras no servidor reduzem a fraude, não eliminam.
