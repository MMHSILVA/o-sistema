# Ícones vendados — public/vendor/icons/

Ícones de imagem detalhados e coloridos usados pelo redesign de O Sistema.
São arquivos PNG (256×256, com sombreamento e glow) **servidos pelo próprio
servidor** (`/vendor/icons/*.png`), sem depender de download externo em
tempo de execução — o celular do usuário já bloqueou CDNs antes (mesmo
padrão dos arquivos do Three.js e dos GLBs vendados).

## Origem e licença

Todos os ícones foram gerados a partir dos SVGs do projeto
**game-icons.net** (https://game-icons.net), licenciados sob
**Creative Commons Attribution 3.0 (CC BY 3.0)** —
https://creativecommons.org/licenses/by/3.0/

O que foi feito aqui: cada SVG foi recolorido com a cor neon do jogo,
rasterizado para PNG e recebeu sombreamento vertical + glow. Os arquivos
originais (SVG, por autor) estão em
https://github.com/game-icons/icons (repositório oficial).

Autores dos ícones usados (conforme a pasta de cada SVG no repositório):

- **Delapouite** — push, stomach, weight, graduate-cap, briefcase,
  person, chest-armor, dungeon-gate, shopping-bag, gloves, ring, sparkles,
  biceps, cape, leather-armor, elf-ear, devil-mask, coins,
  weight-lifting-down
- **Lorc** — run, muscle-up, open-book, plasma-bolt, swords-emblem,
  trophy, targeting, globe, flying-flag, ghost, cog, rune-sword,
  leather-boot, gems, queen-crown, crystal-wand, scroll-unfurled, aura
- **Sbed** — helmet, shield
- **Carl Olsen** — flame
- **Darkzaitzev** — hooded-figure
- **Badges (game-icons)** — skull

Atribuição (CC BY 3.0): "Ícones: game-icons.net — Delapouite, Lorc, Sbed,
Carl Olsen, Darkzaitzev — CC BY 3.0".

## Arquivos

46 PNGs, ~1,4 MB no total. Nomes:

- `q-*` — missões (flexões, abdominais, agachamentos, correr, academia,
  estudar, ler, trabalhar) + `q-fisico`, `q-mente` (fallback por categoria)
- `tab-*` — abas (perfil, habilidades, equipamentos, arena, ranking,
  missões, dungeon, mundo, guilda, sombras, loja, conta, adm)
- `slot-*` — espaços de equipamento (arma, elmo, luvas, botas, acessório)
- `skill-ativa`, `skill-passiva` — categorias de habilidade
- `spark`, `muscle`, `crown`, `gems`, `skull`, `scroll`, `coins` — genéricos
- `step-personalizacao`, `step-despertar` — etapas da criação
- `out-manto`, `out-tunica`, `out-arcano`, `out-couro` — vestimentas
- `elfo`, `demonio`, `celestial` — raças (humano e sombra
  reutilizam `tab-perfil` e `tab-sombras`)

## Como regenerar

Os SVGs de origem e o gerador estão fora do projeto (não entram no deploy):
repositório game-icons clonado + `make_icons.py` (cairosvg + Pillow: recolore,
rasteriza em 256px, aplica gradiente claro/escuro e glow borrado).

## Fallback

Se um PNG falhar ao carregar, `public/index.html` troca a imagem por um SVG
simples embutido (`icfb()` + mapa `ICFB`) — nenhum slot fica vazio.
