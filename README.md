# O Sistema

Produtividade gamificada inspirada em Solo Leveling. O **servidor é a fonte oficial**: XP, ouro, rank, atributos,
recompensas e validações são calculados em `lib/engine.js`. O navegador só mostra a tela e envia pedidos.

## Estrutura
- `server.js`: HTTP, login (e-mail/senha, Google, recuperação), API, IA opcional, cabeçalhos de segurança.
- `lib/engine.js`: todas as regras do jogo (puras e testadas). `lib/data.js`: classes, ranks, itens, títulos e balanceamento.
- `lib/db.js`: banco. Sem `DATABASE_URL` usa SQLite local (Node 22.5+); com `DATABASE_URL` usa Postgres (Neon).
- `public/index.html`: interface (temas por classe, insígnias, molduras, auras, animações).
- `test/`: 199 testes (regras, API e interface, incluindo responsividade e criação 3D).

## V2.3 — Personagem 3D realista (Ready Player Me)
- **Avatar realista no palco 3D**: se o jogador colar a URL `.glb` do avatar dele no Ready Player Me (criação, aba **3D Realista**, ou Perfil → **Personagem 3D realista**), o palco carrega o modelo realista de corpo inteiro com Three.js + `GLTFLoader` (via importmap), com rotação por arrastar, zoom, animação de respiração e aura/portal na cor da raça e da classe pretendida. A URL é validada no servidor: só `https://models.readyplayer.me/*.glb` (query permitida, ex.: `?morphTargets=ARKit`); qualquer outra origem, `http`, credencial embutida ou extensão diferente é recusada.
- **2 avatares de exemplo** (botões na criação e no Perfil, claramente marcados como demonstração): Aventureiro e Heroína — URLs públicas de exemplo do Ready Player Me citadas em tutoriais. Nenhum arquivo `.glb` é hospedado pelo projeto: o modelo é carregado do CDN do Ready Player Me no navegador do jogador.
- **Fallback garantido**: se o GLB não carregar (offline, sem WebGL, URL inválida, modo leve), o palco usa o modelo procedural da V2.2 — o jogador nunca fica sem personagem.
- **Honestidade visual**: no modelo RPM valem de verdade a aura, o portal, a arma da classe em exposição e a iluminação por raça/classe. Pele, cabelo, olhos e vestimenta **não** mudam o modelo RPM — as roupas do Ready Player Me são modernas, não medievais — e isso está escrito na interface; essas opções continuam valendo no avatar do Sistema e ficam salvas no servidor. A arma aparece em exposição ao lado do personagem (não na mão, porque a posição da mão varia por modelo).
- **Como criar o seu avatar**: 1. Abra [readyplayer.me](https://readyplayer.me) e crie seu avatar. 2. Copie a URL `.glb` dele (no Hub, baixar como `.glb`). 3. Cole na criação ou no Perfil e salve. **Limitações**: precisa de internet para carregar o GLB; não há conta/subdomínio próprio do Ready Player Me no projeto (cada jogador usa a conta dele); não existem modelos medievais definitivos — o RPM usa roupas modernas.
- **Migração**: personagens antigos ganham `avatar.rpmUrl: ''` (modelo procedural, sem reset); URL antiga inválida é limpa em vez de quebrar o personagem. Testes: `test/rpm.test.js`.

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

## V2.2 — Arena híbrida, proteção PvP, evolução visual, mundo e eventos
- **Arena híbrida**: o jogador escolhe o modo antes do desafio — **Manual** (1 ataque por turno) ou **Automático** (IA com 4 estratégias). Adversário offline é controlado pela IA. **Desconexão**: tolerância configurável de 120s (`POWER_CFG.disconnectToleranceMs`) antes de a IA assumir o turno; ao reconectar, o jogador reassume o controle quando seguro; o estado da batalha é preservado e desconectar não evita a derrota. Botão "Estou com problema de conexão" marca a queda; "Reassumir controle" devolve o comando.
- **Comparação de poder e alerta de perigo**: poder calculado no servidor (`combatPower`: nível, atributos, classe, raça, habilidades/níveis, equipamentos, Despertar e evolução — padronizado e reproduzível). Faixas centralizadas em `POWER_CFG`: até 15% desafio normal; 16–35% tela de perigo com botões **Voltar / Enfrentar mesmo assim** (vale para desafiar alguém mais forte e para o mais forte desafiar alguém mais fraco); acima de 35% o mais forte **não pode** atacar o mais fraco (bloqueio total documentado em 70%). **Proteção de iniciante**: defensor nível ≤5 ou poder ≤300 não pode ser atacado por veterano (10+ níveis acima, ou nível ≥20). **Anti-manipulação**: o servidor congela o retrato dos dados de combate (equipamentos + atributos) na validação; trocar equipamento, atributo ou mandar `confirm:true` direto na API sem a confirmação pendente não pula a proteção — o desafio é invalidado e precisa recomeçar. Tentativas bloqueadas ficam em `arena.blockedLog` e no `ledger` (`arena_blocked`), visíveis no ADM em `/api/admin/blocked`. A proteção vale para jogadores reais; adversários simulados (bots) escalam com o desafiante e são oponentes do sistema, não PvP.
- **Vantagens entre classes** (já existiam, mantidas): guerreiro > guardião > paladino > assassino > mago > guerreiro, ±15%, independentes das vantagens raciais (±10%).
- **Evolução visual**: marcos nos níveis 1, 10, 20, 30, 50, 75 e 100 (Desperto, Aspirante, Caçador, Elite, Mestre, Lendário, Monarca), cada um com moldura/cor próprias no avatar, sem mudar a identidade básica.
- **Equipamentos visíveis**: os 6 espaços aparecem no personagem — Cabeça (elmo), Peitoral (armadura), Pernas (botas), Arma, Acessório 1 (luvas) e Acessório 2 (acessório) — com a cor da raridade do item efetivamente equipado (arma e elmo desenhados no avatar).
- **Despertar**: 4 estágios (nível 10/20/35/50 + vitórias na arena + chefes), cada um com título especial, moldura, aura e animação. Bônus limitados e equilibrados: +2% XP e +2% ouro por estágio (máx. 8%), sem dano direto em PvP.
- **Estatísticas da arena**: vitórias, derrotas, taxa de vitória, sequência, maior sequência, total de batalhas, pontos e posição no ranking, com histórico detalhado (resultado, data, adversário, recompensas). Rota `/api/arena/stats`.
- **Mundo e regiões**: Floresta Sombria (nv 1), Ruínas Antigas (nv 10), Abismo (nv 20) e Território Infernal (nv 35), cada uma com inimigos, chefe (a cada 5 vitórias), recompensas próprias e visual próprio; a dificuldade acompanha o nível do jogador. Explorar custa 10 de energia, 3 tentativas/dia por região. Nova aba **Mundo**.
- **Eventos globais**: rotação semanal determinística (Invasão de Monstros, Caçada ao Chefe, Exploração, Desafio Coletivo, Evento de XP), dura 7 dias; entrar é grátis, a recompensa exige 5 missões na semana e só pode ser resgatada 1x por semana (sem repetição/automação).
- **Missões específicas**: sugestões geradas no servidor por classe, raça, nível e rank (aba Mundo, botão Aceitar). **Missões lendárias** (nível 30+, 1x cada, título exclusivo), **conquistas secretas** (nome oculto até desbloquear) e **prestígio** (pontos a partir do nível 100 — estrutura pronta, **sem reset de personagem nem perda de progressão** nesta versão).
- **Segurança**: nada depende só do frontend — poder, validação, snapshot, bloqueio, recompensas e persistência são todos no servidor; idempotência e travas por usuário mantidas; 20 requisições simultâneas com o mesmo `idem` só contam 1 batalha (testado).
- **Migração**: personagens antigos ganham os campos V2.2 (Despertar, mundo, eventos, lendárias, secretas, prestígio, `blockedLog`, `pendingChallenge`) na primeira leitura, sem perder nível, XP, ouro, habilidades, equipamentos ou histórico.
- **Interface multi-telas (responsiva)**: mesmo estilo único (tema escuro, 1 estilo, só a cor muda por raça/classe), com 3 breakpoints — **celular até 640px** (1 coluna, botões e abas com 44px para tocar, texto de 16px legível sem zoom, sem rolagem horizontal), **tablet 641–1024px** (intermediário: conteúdo com 860px, grades com mais colunas; 900–1024px em paisagem já usa 2 colunas de cards) e **desktop acima de 1024px** (conteúdo centralizado com no máximo 1120px, cards em 2 colunas, abas sem rolagem). Telas de 1 card só ocupam a largura toda no desktop. Verificação: `test/responsive.test.js` (8 testes) confere os breakpoints, as larguras, os 44px de toque, a ausência de rolagem horizontal (nada com `100vw`, nenhuma largura fixa maior que a tela, grades só com `fr`) e renderiza as 12 telas principais dentro do container de colunas. Verificação em navegador/aparelho real ainda não foi feita neste ambiente — conferir visualmente no computador, no tablet e no celular antes de lançar.
- **Redesign da criação — Dark Fantasy + Futuristic System + 3D**: assistente em 5 etapas com indicador de progresso e transições — **1. Identidade** (terminal "INICIALIZANDO PROTOCOLO DE CRIAÇÃO..." → "IDENTIDADE DO JOGADOR DETECTADA.", nome único validado), **2. Raça** (cards com prós/contras, forte/fraco e classes permitidas), **3. Classe** (seleção visual das 5 classes com cor, descrição e habilidade principal; classes bloqueadas mostram o requisito), **4. Personalização** (abas Rosto, Pele, Cabelo, Olhos e Vestimenta — 8 estilos de cabelo e 8 vestimentas, com atualização ao vivo) e **5. Despertar** (resumo + sequência cinematográfica "DESPERTAR INICIADO" → "DESPERTAR CONCLUÍDO", só visual). Nada se perde ao navegar entre as etapas. **Regra preservada**: a classe na criação é só uma **intenção/preview** (`clsIntent`, validada contra os bloqueios da raça e registrada no servidor); a classe efetiva continua sendo escolhida só no nível 5 (`chooseClass`), sem conceder atributos, habilidades ou SP. Trocar a raça limpa a intenção se ela ficar bloqueada. **Personagem 3D**: Three.js via CDN (carregamento dinâmico, com fallback para o avatar 2D se offline, sem WebGL ou no modo leve) com modelo **procedural** construído em código — malha modular por partes (cabeça, torso, braços, pernas, armadura, arma), cores por raça/classe, cabelo e vestimenta trocando de verdade, traços raciais (orelhas de elfo, chifres de demônio, halo celestial), arma da classe pretendida, anel de aura, portal e partículas mágicas, respiração, rotação por arrastar e zoom; respeita `prefers-reduced-motion`, pausa com a aba oculta e usa `pixelRatio` menor no celular. Arquitetura pronta para modelos GLB/GLTF definitivos (`PART_SLOTS` + `loadGLB()` com `GLTFLoader`), mas **não existem modelos GLB no projeto** — o modelo atual é procedural. **Layout**: desktop em 3 colunas (opções à esquerda, personagem no centro, informações à direita), celular com o personagem em destaque no topo e controles abaixo em abas, sem rolagem horizontal. Testes: `test/create3d.test.js` (10 testes) + `test/create.test.js` reescrito para o assistente.

## Limites conhecidos
- Avatar por IA a partir da foto **não** está implementado (precisa de uma API de imagem de terceiros). A foto é usada como rosto do personagem, com corpo, armadura, aura e moldura em SVG que evoluem com nível, classe e rank.
- Login com Google e e-mail de recuperação estão implementados, mas só funcionam com as variáveis acima e não foram testados contra os serviços reais.
- Nada impede alguém de combinar com um amigo para fingir uma foto ou um trajeto. As regras no servidor reduzem a fraude, não eliminam.
- V2.2 — pendências honestas: o caminho Postgres continua sem teste local (só SQLite em memória; validar no Neon/Railway com o roteiro acima). Online/offline na arena continua sendo a heurística de 5 min de inatividade. A tolerância de desconexão (120s) vale para o turno em andamento; batalhas manuais assíncronas continuam expirando em 24h (W.O.). Os eventos globais seguem uma rotação semanal fixa — não há ainda criação de eventos pelo ADM. O prestígio é só acúmulo de pontos; reset de personagem **não** foi implementado (por decisão do spec). O modelo 3D da criação era procedural (sem modelos GLB definitivos) até a V2.3, que carrega o avatar realista do Ready Player Me via URL — ver seção V2.3; a verificação visual do 3D e do layout responsivo em navegador/aparelho real (computador, tablet e celular) ainda não foi feita neste ambiente.
