# O Sistema

Produtividade gamificada inspirada em Solo Leveling. O **servidor é a fonte oficial**: XP, ouro, rank, atributos,
recompensas e validações são calculados em `lib/engine.js`. O navegador só mostra a tela e envia pedidos.

## Estrutura
- `server.js`: HTTP, login (e-mail/senha, Google, recuperação), API, IA opcional, cabeçalhos de segurança.
- `lib/engine.js`: todas as regras do jogo (puras e testadas). `lib/data.js`: classes, ranks, itens, títulos e balanceamento.
- `lib/db.js`: banco. Sem `DATABASE_URL` usa SQLite local (Node 22.5+); com `DATABASE_URL` usa Postgres (Neon).
- `public/index.html`: interface (temas por classe, insígnias, molduras, auras, animações).
- `test/`: 48 testes (regras, API e interface).

## Rodar localmente
```
npm install        # só necessário para Postgres (pacote pg)
npm test
npm start          # http://localhost:3000  (SQLite em ./data)
```

## Publicar (Render + Neon, ambos com plano grátis)
1. **Neon**: crie um projeto e copie a *connection string* (começa com `postgresql://`).
2. Suba esta pasta para um repositório no GitHub.
3. **Render**: *New → Web Service*, escolha o repositório. Build: `npm install`. Start: `npm start`.
4. Em *Environment* defina:

| Variável | Para quê |
|---|---|
| `DATABASE_URL` | string do Neon (obrigatória em produção) |
| `SECRET` | texto longo e aleatório; assina as sessões (obrigatória) |
| `PUBLIC_URL` | endereço final, ex. `https://meu-app.onrender.com` (links de e-mail e Google) |
| `TRUST_PROXY` | `1` (o Render fica atrás de proxy; necessário para o limite de tentativas por IP) |
| `ANTHROPIC_API_KEY` | opcional: quiz de estudo/leitura e sugestões de missões |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | opcional: login com Google (URI de redirecionamento: `PUBLIC_URL/api/auth/google/cb`) |
| `RESEND_API_KEY`, `MAIL_FROM` | opcional: envio do e-mail de recuperação de senha (sem isso o link vai para o log do servidor) |

Use HTTPS (o Render já usa): câmera e GPS só funcionam assim.

## Roteiro para conferir no Neon (o Postgres não foi testado no ambiente de desenvolvimento)
1. Abra o app, crie uma conta e um personagem. 2. No painel do Neon, confira as tabelas `users`, `chars`, `ledger`.
3. Conclua uma missão e veja uma linha nova em `ledger`. 4. Reinicie o serviço no Render e entre de novo: o progresso deve continuar.
5. Em *Conta*, baixe seus dados e depois exclua a conta: as linhas somem das 4 tabelas.

## Regras principais
- Cliente nunca envia XP/ouro/rank. Ações internas (`quizSet`, `proof`, etc.) não são aceitas da rede.
- Recompensas passam por um histórico de transações (`ledger`). Concluir uma missão duas vezes é impossível (testado com 20 pedidos simultâneos).
- Validação por missão: cronômetro (tempo medido no servidor), GPS (filtros de precisão, velocidade e tempo real), foto, quiz (respostas corretas ficam no servidor).
  Qualquer missão pode ser concluída "sem prova" por 50% da recompensa; GPS ausente não é tratado como inatividade.
- Anti-inflação: teto diário de XP (acima rende 25%), missões personalizadas limitadas a 60 XP e 12 por dia, limites de itens.
- Rank é calculado por nível + dungeons derrotadas; não pode ser escolhido. Classe inicial é permanente; evoluções só dentro dela.
- Privacidade: foto só com consentimento explícito, apagável; exportação e exclusão de conta; trajeto de GPS não é guardado.

## Limites conhecidos
- Avatar por IA a partir da foto **não** está implementado (precisa de uma API de imagem de terceiros). A foto é usada como rosto do personagem, com corpo, armadura, aura e moldura em SVG que evoluem com nível, classe e rank.
- Login com Google e e-mail de recuperação estão implementados, mas só funcionam com as variáveis acima e não foram testados contra os serviços reais.
- Nada impede alguém de combinar com um amigo para fingir uma foto ou um trajeto. As regras no servidor reduzem a fraude, não eliminam.
