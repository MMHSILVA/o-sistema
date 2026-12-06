# Personagens premium — public/vendor/characters/

Modelos 3D premium vendados (mesmo padrão de `public/vendor/avatars/` e
`public/vendor/icons/`): o jogo não pode depender de download externo no
celular.

## Piloto: Viper / Assassino

- **Modelo:** `Rogue_Hooded`, do pack **KayKit — Character Pack:
  Adventurers**, de Kay Lousberg.
- **Fonte:** https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0
  (página original: https://kaylousberg.itch.io/kaykit-adventurers)
- **Licença:** **CC0 1.0 Universal** (domínio público — sem atribuição
  obrigatória, uso comercial permitido). Manter este README como registro
  de origem, no mesmo padrão dos ícones e dos avatares. Cópia da licença
  em `LICENSE.txt` (nesta pasta).
- **Arquivo:** `rogue_hooded.glb` (nesta pasta).
- **Acessórios:** `gear/dagger.glb` (adaga do pack, para as duas mãos do
  Assassino — ver `PREMIUM_CFG.gear` em `lib/data.js`).

## ✅ STATUS (2026-12-06): GLB VENDADO

O ZIP do pack foi baixado pelo navegador (a pedido do Marcelo, depois
de ele ser avisado duas vezes de que o conteúdo tinha falhado em
verificações de segurança e de ele confirmar que queria prosseguir
mesmo assim) e extraído localmente. Vendados SÓ estes arquivos:

| arquivo | tamanho | origem no pack |
|---|---|---|
| `rogue_hooded.glb` | 667.048 bytes | `Characters/gltf/Rogue_Hooded.glb` (bruto 3.597.652 bytes) |
| `gear/dagger.glb` | 25.728 bytes | `Assets/gltf/dagger.gltf` + `dagger.bin` + `rogue_texture.png`, convertidos para GLB com a textura embutida |
| `LICENSE.txt` | 891 bytes | raiz do pack |

Nada mais do pack foi vendido (72 arquivos / 18 MB no total).

## Limpeza dos clips (feita)

O GLB bruto tinha 76 clips. Mantidos só os 10 de `PREMIUM_CFG.clips`
em `lib/data.js`:

`Idle`, `Dualwield_Melee_Attack_Chop`, `Dualwield_Melee_Attack_Slice`,
`Dualwield_Melee_Attack_Stab`, `Dodge_Left`, `Dodge_Right`, `Hit_A`,
`Hit_B`, `Death_A`, `Death_B`.

(Walk/Run — `Walking_A`, `Running_A` — ficaram de fora para o piloto
caber no orçamento; podem voltar depois.)

Também foram soltas as armas/acessórios que vinham presos nas mãos do
modelo (`Knife`, `Knife_Offhand`, `1H_Crossbow`, `2H_Crossbow`,
`Throwable`): todos renderizariam ao mesmo tempo. A arma do piloto é
presa pelo `attachPremiumGear()`/`loadPremiumGear()` a partir do
`gearVisual()` — primeiro a adaga KayKit vendada, com fallback para a
adaga procedural.

Orçamento do piloto: **rogue_hooded.glb 667 KB < 1 MB** (conferido em
`test/premium.test.js`). Accessors 8827 → 1233, buffer 1.628.204 →
388.084 bytes. Ferramenta: script Node próprio (não vendado) que
filtra os clips e reconstrói o buffer só com os dados usados.

## Medido no GLB real (com o Three.js r160, 2026-12-06)

- **54 nós, 41 joints**, 7 meshes (6 do corpo + capa), **1 material**
  (`rogue_texture`, atlas único embutido, PNG 16.670 bytes). Não há
  mesh de olhos (olhos pintados na textura) nem material `Wolf3D_*` —
  o tint de raça é best-effort sobre o atlas compartilhado.
- **Altura nativa 2,25 m** (Box3 medido com `updateMatrixWorld(true)` —
  sem ele o box sai errado, 1,36 m; ver o comentário no `loadPremium`).
  Normalização para ~2,1 m (escala 0,9328).
- **Ossos (nomes no arquivo):** `head`, `hand.l`/`hand.r`,
  `handslot.l`/`handslot.r` (é neles que o KayKit prende as armas),
  `chest`, `spine`, `hips`, `upperarm.l`/`upperarm.r`. ATENÇÃO: o
  GLTFLoader higieniza os nomes ao interpretar (tira o `.`) — no palco
  eles se chamam `handslotl`, `handl`, `upperarml` etc. O
  `PREMIUM_BONES` já lista as duas grafias.
- **Capuz:** osso da cabeça em y 1,158 (mundo normalizado), capuz de y
  1,119 a 2,10, meia-largura máx 0,55. Os acessórios de raça usam
  offsets medidos para o capuz (chifres nas laterais, halo acima da
  ponta) — ver `applyRaceToPremium()`. Posição exata ainda sem
  confirmação visual (não há Chromium na VM).
- **Adaga:** 1,206 unidades de comprimento (mesma da Knife do pack);
  1 mesh (`dagger`), textura embutida.
- **Idle:** 1,07 s; o mixer avança e o osso da mão gira (validado com
  o `three.module.js` real).

## Pendente

- Confirmação visual do palco (criação e Perfil como Viper): o
  tamanho, a pose Idle, as adagas nas mãos e os acessórios de raça
  só foram validados em Node, sem screenshot do jogo rodando.
- Ajuste fino visual dos offsets das adagas e dos acessórios de raça,
  quando houver um print do palco real.
