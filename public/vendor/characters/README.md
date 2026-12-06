# Personagens premium — public/vendor/characters/

Modelos 3D premium vendados (mesmo padrão de `public/vendor/avatars/` e
`public/vendor/icons/`): o jogo não pode depender de download externo no
celular.

## Fonte (todos os modelos)

- **Pack:** **KayKit — Character Pack: Adventurers**, de Kay Lousberg.
- **Fonte:** https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0
  (página original: https://kaylousberg.itch.io/kaykit-adventurers)
- **Licença:** **CC0 1.0 Universal** (domínio público — sem atribuição
  obrigatória, uso comercial permitido). Manter este README como registro
  de origem, no mesmo padrão dos ícones e dos avatares. Cópia da licença
  em `LICENSE.txt` (nesta pasta).
- O ZIP do pack foi baixado pelo navegador (a pedido do Marcelo, depois
  de ele ser avisado de que o conteúdo tinha falhado em verificações de
  segurança e de ele confirmar que queria prosseguir mesmo assim) e
  extraído localmente. Vendados SÓ os arquivos abaixo — nada mais do
  pack (72 arquivos / 18 MB no total).

## Modelos por classe (config em `PREMIUM_CFG.models`, `lib/data.js`)

| classe | modelo KayKit | arquivo | tamanho | clips |
|---|---|---|---|---|
| assassino | Rogue_Hooded | `rogue_hooded.glb` | 699.313 bytes | 10 (Idle, Dualwield_Melee_Attack_Chop/Slice/Stab, Dodge_Left/Right, Hit_A/B, Death_A/B) |
| guerreiro | Barbarian | `barbarian.glb` | 721.909 bytes | 10 (Idle, 2H_Melee_Attack_Chop/Slice/Stab, Dodge_Left/Right, Hit_A/B, Death_A/B) |
| mago | Mage | `mage.glb` | 725.609 bytes | 10 (Idle, Spellcast_Long/Shoot, Spellcasting, Dodge_Left/Right, Hit_A/B, Death_A/B) |
| paladino | Knight | `knight.glb` | 692.786 bytes | 9 (Idle, 1H_Melee_Attack_Chop, Block, Dodge_Left/Right, Hit_A/B, Death_A/B) |
| guardião | Knight (textura verde) | `guardian.glb` | 692.786 bytes | 9 (iguais ao paladino) |

O pack só tem 5 personagens — não existe um 6º modelo para o guardião.
O guardião usa a mesma geometria do Knight do paladino, mas num
arquivo próprio (`guardian.glb`) com a textura verde da classe — antes
compartilhava o arquivo do paladino e as duas classes ficavam
idênticas. As evoluções (EVO) usam o modelo da sua classe-base
(campo `p`).

## Armas vendadas em `gear/` (config em `PREMIUM_CFG.gear` e `defaultGear`)

| arquivo | tamanho | uso |
|---|---|---|
| `gear/dagger.glb` | 25.728 bytes | assassino (duas mãos) |
| `gear/axe_1handed.glb` | 29.028 bytes | guerreiro 1H |
| `gear/axe_2handed.glb` | 38.460 bytes | guerreiro 2H (padrão) |
| `gear/staff.glb` | 36.284 bytes | mago 2H (padrão) |
| `gear/wand.glb` | 23.664 bytes | mago 1H |
| `gear/sword_1handed.glb` | 28.832 bytes | paladino/guardião (mão direita) |
| `gear/sword_2handed.glb` | 35.492 bytes | espada do Monarca / templário |
| `gear/shield_round.glb` | 27.588 bytes | paladino (mão esquerda) |
| `gear/shield_square.glb` | 26.304 bytes | guardião (mão esquerda) |

Todas com 1 mesh, textura PNG 1024×1024 embutida, sem URI externa.
`Rogue.glb` (sem capuz) não foi vendido — mesmo corpo do
Rogue_Hooded, sem nada a acrescentar.

## Correção do branco — textura recolorida (2026-12-06)

O modelo aparecia **todo branco** no jogo. Causa medida: o branco é o
modelo SEM a textura aplicada (material branco × luz) — o arquivo está
correto e a textura original é verde (média RGB 61,124,86). Nenhum
defeito nos arquivos produz branco; o gatilho exato no aparelho não foi
determinado sem navegador ao vivo.

Correção em duas camadas:

1. **Textura assada escuro+roxo** (`tools/recolor-kaykit.mjs`, Node
   puro, zero dependências): verde→roxo escuro, pele preservada, couro
   marrom→ameixa escuro, quase-branco→lavanda (nunca branco). Média do
   atlas do assassino: RGB (61,124,86) lum 108 → (73,43,60) lum 51.
   Aplicada aos 4 modelos (o albedo escuro não consegue clipar para
   branco com a iluminação atual).
2. **Trava no código** (`loadPremium` em `public/index.html`): se um
   material chegar sem mapa, a cor cai para roxo escuro `#241631` —
   o palco nunca mais mostra um personagem branco, mesmo se a textura
   falhar no aparelho.

## Medido nos GLBs reais (com o Three.js r160, 2026-12-06)

- **54 nós, 41 joints, esqueleto idêntico nos 4 modelos** (mesmos nomes
  e posições em repouso) — o mesmo `BONE_MAP`/attach serve para todos.
  **1 material** por modelo (atlas único embutido). Não há mesh de
  olhos (olhos pintados na textura) nem material `Wolf3D_*` — o tint
  de raça é best-effort sobre o atlas compartilhado.
- **Alturas nativas (Box3, com `updateMatrixWorld(true)`):** rogue
  2,25 m, barbarian 2,40 m, knight 2,47 m, mage 2,52 m (após o chapéu
  ser reduzido — ver abaixo). **Escala uniforme 0,9328** para todos
  (`PREMIUM_SCALE`): NÃO normalizar pela altura do Box3 — o chapéu do
  mago (3,0 m antes da redução) o encolheria para ~70% dos outros.
- **Chapéu do mago:** aba de 2,09 m de largura, ponta em y 3,00 —
  grande demais para o palco. Escala 0,6 assada no nó `Mage_Hat` do
  GLB (aba 1,26 m, ponta 2,52 m). Medido, não adivinhado.
- **Ossos (nomes no arquivo):** `head`, `hand.l`/`hand.r`,
  `handslot.l`/`handslot.r` (é neles que o KayKit prende as armas),
  `chest`, `spine`, `hips`, `upperarm.l`/`upperarm.r`. ATENÇÃO: o
  GLTFLoader higieniza os nomes ao interpretar (tira o `.`) — no palco
  eles se chamam `handslotl`, `handl`, `upperarml` etc. O
  `PREMIUM_BONES` já lista as duas grafias.
- **Acessórios de raça por modelo** (`PREMIUM_HEADGEAR`): medidos nos
  GLBs reais — capuz do assassino x ±0,55 / topo 2,25; elmo do
  cavaleiro x ±0,54 / topo 2,31; chapéu do mago x ±0,54 / topo 2,20;
  cobertura do bárbaro x ±0,54 / topo 2,19; osso da cabeça em y 1,241
  em todos. **Os acessórios ficam FORA do capuz/elmo/chapéu** (x além
  da borda, inclinados para fora; halo acima da ponta) — antes ficavam
  enterrados dentro e a raça não aparecia no jogo. **Broche luminoso
  no peito** com a cor da raça (osso `chest`, y 1,05; z por modelo:
  0,36 assassino, 0,52 bárbaro, 0,34 mago, 0,36 cavaleiro/guardião —
  a frente do peito é z 0,342 / 0,488 / 0,306 / 0,329).

## Cor por classe e raça visível (2026-12-06)

Depois que o Marcelo viu no jogo que **a raça não mudava nada** e o
modelo era **só preto e branco**, o recolor foi refeito por cima do
escuro+roxo (`tools/recolor-kaykit.mjs --from-purple`, paletas
`VIVID_PALETTES` por classe) e o efeito de raça no código foi
reescrito (`PREMIUM_RACE` + `applyRaceToPremium` em
`public/index.html`). Causas medidas: (1) o tint fraco do `RACE_FX`
era uma multiplicação sobre um atlas já escuro (Δlum ~10 entre raças
— invisível no celular); (2) os acessórios ficavam enterrados no
capuz/elmo/chapéu (ver acima); (3) as meshes do GLB têm nomes
genéricos — o tint por nome só casava o corpo.

- **Cor por classe (textura assada):** assassino roxo (média RGB
  119,72,117; sat 0,54; lum 85), guerreiro vermelho (135,79,77; sat
  0,37; lum 91), mago azul (87,93,117; sat 0,50; lum 93), paladino
  dourado (141,119,70; sat 0,41; lum 120), guardião verde (87,132,100;
  sat 0,41; lum 120). Pixels cinza caíram de 14–43% para 1–3%; pixels
  coloridos 97–99%. As armas em `gear/` foram recoloridas com a
  paleta `steel` (aço azul-escuro, lum 78–85 — antes as lâminas
  cinza-claras clipavam para branco sob a luz forte do palco).
- **Raça visível (código):** tint FORTE por raça (`PREMIUM_RACE` —
  elfo (0,55, 1, 0,6), demônio (1, 0,38, 0,32), celestial (1, 0,82,
  0,42), sombra (0,5, 0,35, 1); humano neutro) + emissivo na cor da
  raça (0,32–0,45; o Elfo usa 0,45 porque o tint verde neutraliza o
  atlas roxo do assassino — sem o emissivo forte, Elfo+Assassino
  ficava cinza) + acessórios fora do chapéu + broche no peito.
  Fallback: se nenhum nome de mesh casar, TODOS os materiais ganham
  o tint forte + emissivo, em vez de não mudar nada.
- A trava anti-branco continua: sem mapa, a cor cai para roxo escuro
  `#241631` (`loadPremium`).

## Limpeza dos clips (feita)

Cada GLB bruto tinha 76 clips e ~3,6 MB. Mantidos só os de
`PREMIUM_CFG.models[classe].clips` (9–10 por modelo, ver a tabela).
Também foram soltas as armas/acessórios que vinham presos nas mãos
dos modelos (todos renderizariam ao mesmo tempo). A arma é presa pelo
`attachPremiumGear()`/`loadPremiumGear()` a partir do `gearVisual()`
ou do `defaultGear` da classe — primeiro o GLB KayKit vendado, com
fallback para a arma procedural.

Orçamento: **cada modelo < 750 KB** (conferido em
`test/premium.test.js`). Total vendado em `characters/`: **3.803.775
bytes (~3,6 MB)** — 5 modelos (3.532.395) + 9 armas em `gear/`
(271.380).

## Pendente

- Confirmação visual do palco (criação e Perfil, todas as classes e
  raças): tamanho, pose Idle, armas nas mãos e acessórios de raça só
  foram validados em Node, sem screenshot do jogo rodando (não há
  Chromium na VM).
- Ajuste fino visual dos offsets das armas e dos acessórios de raça,
  quando houver um print do palco real.
