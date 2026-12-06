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
| guardião | Knight (compartilhado) | `knight.glb` | — | 9 (iguais ao paladino) |

O pack só tem 5 personagens — não existe um 6º para o guardião. O
guardião usa o mesmo Knight do paladino e se diferencia pela arma
(espada + escudo quadrado "muralha") e pela cor da classe. As evoluções
(EVO) usam o modelo da sua classe-base (campo `p`).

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
- **Acessórios de raça por modelo** (`PREMIUM_HEADGEAR`): o capuz do
  assassino é alto (halo acima da ponta, chifres nas laterais); o
  elmo do cavaleiro cobre a cabeça; o chapéu do mago esconde
  parcialmente orelhas/chifres (limitação honesta do modelo) e o halo
  vai acima da ponta do chapéu.

## Limpeza dos clips (feita)

Cada GLB bruto tinha 76 clips e ~3,6 MB. Mantidos só os de
`PREMIUM_CFG.models[classe].clips` (9–10 por modelo, ver a tabela).
Também foram soltas as armas/acessórios que vinham presos nas mãos
dos modelos (todos renderizariam ao mesmo tempo). A arma é presa pelo
`attachPremiumGear()`/`loadPremiumGear()` a partir do `gearVisual()`
ou do `defaultGear` da classe — primeiro o GLB KayKit vendado, com
fallback para a arma procedural.

Orçamento: **cada modelo < 750 KB** (conferido em
`test/premium.test.js`). Total vendado em `characters/`: ~3,0 MB.

## Pendente

- Confirmação visual do palco (criação e Perfil, todas as classes e
  raças): tamanho, pose Idle, armas nas mãos e acessórios de raça só
  foram validados em Node, sem screenshot do jogo rodando (não há
  Chromium na VM).
- Ajuste fino visual dos offsets das armas e dos acessórios de raça,
  quando houver um print do palco real.
