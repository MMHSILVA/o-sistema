# Avatares 3D realistas vendados (Ready Player Me)

O palco 3D da criação e do Perfil carrega o avatar de exemplo do Ready
Player Me a partir de **arquivos locais** desta pasta, servidos pelo próprio
servidor (`/vendor/avatars/*.glb`, `Content-Type: model/gltf-binary`).

## Por que local?

No celular do usuário (Chrome/Android, 2026-12-05), o GLB remoto de
`models.readyplayer.me` **não carregou** — o mesmo padrão dos CDNs do
Three.js no hotfix 2: a rede/aparelho dele bloqueia downloads externos
mesmo com internet funcionando. O palco tenta o arquivo local primeiro e
só usa a URL remota como fallback.

## Como completar (falta só isso — nenhum código precisa mudar)

Baixe os dois GLBs de exemplo e salve exatamente com estes nomes:

| Arquivo nesta pasta | Baixar de |
|---|---|
| `aventureiro.glb` | https://models.readyplayer.me/646d9dcdc8a5f5bddbfac913.glb |
| `heroina.glb` | https://models.readyplayer.me/67be034c9fab1c21c486eb14.glb |

**STATUS (2026-12-05): COMPLETO — os dois arquivos já estão nesta pasta.**
O host original morreu (a Ready Player Me foi comprada e está encerrando;
`models.readyplayer.me` não resolve DNS em lugar nenhum que tentamos, nem
no celular do usuário). Os arquivos vieram por rotas alternativas:

| Arquivo | Origem real | Tamanho | Verificação |
|---|---|---|---|
| `aventureiro.glb` | Arquivo EXATO da URL original, espelhado no tutorial público da Wawa Sensei (repo `wass08/r3f-lipsync-tutorial`, `public/models/`), baixado de `raw.githubusercontent.com` e `cdn.jsdelivr.net` (idênticos) | 1.343.152 bytes | Cabeçalho `glTF` 2.0, generator/copyright "Ready Player Me", carregado com o GLTFLoader local: 9 meshes skinned, altura 1,85 m |
| `heroina.glb` | Avatar feminina EQUIVALENTE, também gerada pelo Ready Player Me: `female-avatar1.glb` do repo público `ecruhue/DialogLab` (`client/public/assets/`), cujos avatares são documentados como Ready Player Me. O arquivo exato da URL original não está espelhado em lugar nenhum | 4.246.852 bytes | Cabeçalho `glTF` 2.0, generator/copyright "Ready Player Me", carregado com o GLTFLoader local: 9 meshes skinned, altura 1,82 m |

Licença: avatares do Ready Player Me são CC BY-NC-SA 4.0 (uso não
comercial, com crédito ao Ready Player Me).

Depois de colocar os arquivos, suba a pasta `public/vendor/avatars/` ao
GitHub junto com o resto do deploy — o Railway serve os arquivos
automaticamente. O palco passa a abrir o avatar realista sem nenhum
download externo.

## Regras

- Só `.glb` dentro de `avatars/` é servido; qualquer outro arquivo fora
  dessa regra recebe 403 do servidor.
- O caminho local **nunca** é salvo no banco: o que vai para o servidor na
  criação é sempre a URL remota (validação em `validateAvatarUrl`).
- A URL própria do jogador (colada por ele) continua remota — não dá para
  vendá-la. Se ela falhar, o palco cai para o modelo procedural do Sistema.
- Não coloque aqui arquivos que não sejam GLBs de avatar: cada arquivo
  tem de começar com o cabeçalho `glTF` (o servidor não valida o conteúdo;
  o cliente rejeita o que não for GLB com motivo `invalid`).
