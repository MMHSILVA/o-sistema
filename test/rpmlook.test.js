process.env.DB_FILE = ':memory:'; process.env.SECRET = 'x'; delete process.env.DATABASE_URL;
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), zlib = require('node:zlib');

// V2.3 — Avatar realista BRANCO/LAVADO no celular (bug de campo 2026-12-05,
// Chrome/Android do usuário, 15:14): o Aventureiro CARREGA (geometria,
// cabelo, portal e aura vermelhos de Demônio aparecem), mas pele, cabelo,
// camisa e shorts saem todos brancos/cinza-azulados, sem cor. E há uma
// barra cinza vertical estranha à direita do palco.
// CAUSA ENCONTRADA (com evidência, não palpite):
// 1. As texturas NÃO faltam: nos dois GLBs todas as imagens são EMBUTIDAS
//    (bufferView, sem URI externa) — extraídas e vistas aqui: a pele do
//    Aventureiro é #bd8173 (rosa-queimado, com barba), a camisa é azul-
//    marinho #1b2342 (polo "READY PLAYER ME"), o shorts é cinza #6f6f77 e
//    o cabelo é castanho #594443; a Heroína tem pele #a7684d, suéter bege
//    #af9177, calça preta #27272c e cabelo quase preto #0c0804. O print
//    mostra TUDO branco — ou seja, a textura está lá, mas a luz estoura.
// 2. A luz estourava: init3D somava ambiente 0.75 + direcional 1.1 +
//    PointLight 12 a ~1,9 m do peito (12/1,9² ≈ 3,3) ≈ 4,9× a cor da
//    textura, e o renderer usava o toneMapping padrão do r160 (NENHUM) —
//    tudo clipava para branco. Azul-marinho × 4,9 = branco-azulado;
//    pele × 4,9 = branca; cabelo × 4,9 = branco. Exatamente o print.
// 3. A barra cinza era a ESPADA do Guerreiro: o grupo da arma ficava em
//    x=1.15 (na borda do palco no celular) e a espada não tinha punho —
//    só uma lâmina fina cinza cortada na borda, parecendo artefato.
// CORREÇÃO: tone mapping ACES + exposure 1 (brilho comprime, não clipa),
// luz ambiente .55, direcional 1.0, luz do palco 2.5 (pico total na frente
// do avatar ≈ 2×, dentro da faixa do ACES); arma em x=0.85 (dentro do
// quadro) e espada com punho + lâmina mais larga (.09).

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const code = /<script>([\s\S]*)<\/script>/.exec(html)[1];
const avatarsDir = path.join(__dirname, '..', 'public', 'vendor', 'avatars');

// Extrai o texto de uma função do código real para inspecioná-la.
function fnSrc(name) {
  const re = new RegExp('(?:async function|function) ' + name + '\\([^)]*\\)\\s*\\{');
  const m = re.exec(code);
  assert.ok(m, name + ' existe no código do cliente');
  let i = m.index + m[0].length - 1, depth = 0;
  for (; i < code.length; i++) {
    if (code[i] === '{') depth++;
    else if (code[i] === '}') { depth--; if (depth === 0) return code.slice(m.index, i + 1); }
  }
  throw new Error('não achei o fim de ' + name);
}

// Lê o JSON do GLB (primeiro chunk) sem precisar do Three.js.
function glbJson(file) {
  const buf = fs.readFileSync(file);
  assert.equal(buf.slice(0, 4).toString('ascii'), 'glTF', file + ' é um GLB');
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen + 8;
  return { buf, json, binStart };
}
function imageBytes(g, img) {
  const bv = g.json.bufferViews[img.bufferView];
  return g.buf.slice(g.binStart + (bv.byteOffset || 0), g.binStart + (bv.byteOffset || 0) + bv.byteLength);
}

// Decodificador PNG mínimo (só o necessário: bit depth 8, sem entrelaço,
// tipos 2 RGB e 3 paleta, filtros 0–4) para medir a cor MÉDIA real das
// texturas da Heroína. As do Aventureiro são JPEG (sem decodificador no
// Node) e são verificadas pela estrutura + cores medidas e documentadas.
function pngAvg(buf) {
  assert.equal(buf.slice(0, 8).toString('hex'), '89504e470d0a1a0a', 'assinatura PNG');
  let off = 8, w, h, bitDepth, colorType, palette = null, idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off), type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.slice(off + 8, off + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bitDepth = data[8]; colorType = data[9]; assert.equal(data[12], 0, 'sem entrelaço'); }
    else if (type === 'PLTE') { palette = []; for (let i = 0; i < data.length; i += 3) palette.push([data[i], data[i + 1], data[i + 2]]); }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  assert.equal(bitDepth, 8, 'bit depth 8');
  const bpp = colorType === 2 ? 3 : colorType === 3 ? 1 : null;
  assert.ok(bpp, 'tipo de cor suportado pelo teste (2 RGB ou 3 paleta)');
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  let prev = Buffer.alloc(stride), r = 0, g = 0, b = 0, n = 0;
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], row = raw.slice(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const rec = Buffer.from(row);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? rec[x - bpp] : 0, up = prev[x], ul = x >= bpp ? prev[x - bpp] : 0;
      if (f === 1) rec[x] = (rec[x] + a) & 255;
      else if (f === 2) rec[x] = (rec[x] + up) & 255;
      else if (f === 3) rec[x] = (rec[x] + ((a + up) >> 1)) & 255;
      else if (f === 4) { const p = a + up - ul, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - ul); rec[x] = (rec[x] + (pa <= pb && pa <= pc ? a : pb <= pc ? up : ul)) & 255; }
    }
    prev = rec;
    // Amostra 1 pixel a cada 16 (1024² é muito pixel para o teste).
    for (let x = 0; x < w; x += 16) {
      let px;
      if (colorType === 2) px = [rec[x * 3], rec[x * 3 + 1], rec[x * 3 + 2]];
      else { px = palette[rec[x]]; assert.ok(px, 'índice de paleta válido'); }
      r += px[0]; g += px[1]; b += px[2]; n++;
    }
  }
  return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
}

// ---------- 1. texturas embutidas nos dois GLBs (nada de URL externa) ----------
test('rpm look: todas as texturas dos GLBs são embutidas, nenhuma por URL externa', () => {
  for (const file of ['aventureiro.glb', 'heroina.glb']) {
    const g = glbJson(path.join(avatarsDir, file));
    assert.ok((g.json.images || []).length >= 8, file + ' tem imagens de textura');
    for (const img of g.json.images) {
      assert.equal(typeof img.bufferView, 'number', file + ': imagem ' + img.name + ' é embutida (bufferView)');
      assert.equal(img.uri, undefined, file + ': imagem ' + img.name + ' não referencia URL externa (o host RPM está morto)');
      assert.ok(imageBytes(g, img).length > 50, file + ': imagem ' + img.name + ' tem dados reais (>50 B; texturas sólidas 2×2 de cabelo/corpo são legítimas e têm ~95 B)');
    }
    // Cada material com baseColor aponta para uma textura cuja imagem existe e é embutida.
    for (const m of g.json.materials || []) {
      const t = m.pbrMetallicRoughness && m.pbrMetallicRoughness.baseColorTexture;
      if (!t) continue;
      const src = g.json.textures[t.index].source;
      assert.equal(typeof g.json.images[src].bufferView, 'number', file + ': material ' + m.name + ' usa textura embutida');
    }
  }
});

// ---------- 2. cores reais das texturas da Heroína (decodificadas) ----------
test('rpm look: texturas da Heroína têm cor de verdade (pele, roupa e cabelo não são brancos)', () => {
  const g = glbJson(path.join(avatarsDir, 'heroina.glb'));
  // Índices via materiais: pele → imagem 1, suéter → imagem 6, calça → 9, cabelo → 4.
  const byName = {};
  for (const m of g.json.materials) {
    const t = m.pbrMetallicRoughness && m.pbrMetallicRoughness.baseColorTexture;
    if (t) byName[m.name] = g.json.images[g.json.textures[t.index].source];
  }
  const [sr, sg, sb] = pngAvg(imageBytes(g, byName.Wolf3D_Skin));
  assert.ok(sr >= 130 && sr <= 200 && sg >= 70 && sg <= 130 && sb >= 50 && sb <= 110, 'pele da Heroína é morena (#a7684d medida), média RGB ' + [sr, sg, sb]);
  const [tr, tg, tb] = pngAvg(imageBytes(g, byName.Wolf3D_Outfit_Top));
  assert.ok(tr >= 140 && tr <= 200 && tg >= 110 && tg <= 170 && tb >= 90 && tb <= 150, 'suéter da Heroína é bege (#af9177 medida), média RGB ' + [tr, tg, tb]);
  const [pr, pg, pb] = pngAvg(imageBytes(g, byName.Wolf3D_Outfit_Bottom));
  assert.ok(pr < 90 && pg < 90 && pb < 90, 'calça da Heroína é preta (#27272c medida), média RGB ' + [pr, pg, pb]);
  const [hr, hg, hb] = pngAvg(imageBytes(g, byName.Wolf3D_Hair));
  assert.ok(hr < 60 && hg < 60 && hb < 60, 'cabelo da Heroína é quase preto (#0c0804 medida), média RGB ' + [hr, hg, hb]);
});

// ---------- 3. cores documentadas do Aventureiro (JPEG, medidas em 2026-12-05) ----------
// As texturas do Aventureiro são JPEG (o Node não decodifica JPEG sem
// dependência). As médias abaixo foram medidas das imagens extraídas do
// GLB com decodificador externo e ficam registradas aqui; a estrutura
// (nomes, tamanhos, materiais) é verificada de verdade abaixo, então
// trocar o arquivo quebra o teste.
test('rpm look: Aventureiro tem as texturas certas, com dados reais (cores medidas #bd8173/#1b2342/#594443)', () => {
  const g = glbJson(path.join(avatarsDir, 'aventureiro.glb'));
  const names = g.json.images.map(i => i.name);
  assert.ok(names.some(n => /Wolf3D_Teeth|baseColor/.test(n)), 'tem textura de pele/dentes');
  assert.ok(names.some(n => /outfit-golf-02-v2-m-top-D/.test(n)), 'tem textura da camisa (azul-marinho #1b2342 medida)');
  assert.ok(names.some(n => /outfit-golf-02-v2-m-bottom-D/.test(n)), 'tem textura do shorts (cinza #6f6f77 medida)');
  const byName = {};
  for (const m of g.json.materials) {
    const t = m.pbrMetallicRoughness && m.pbrMetallicRoughness.baseColorTexture;
    if (t) byName[m.name] = g.json.images[g.json.textures[t.index].source];
  }
  assert.ok(imageBytes(g, byName.Wolf3D_Skin).length > 5000, 'pele do Aventureiro (#bd8173 medida) tem textura real');
  assert.ok(imageBytes(g, byName.Wolf3D_Outfit_Top).length > 1000, 'camisa do Aventureiro (#1b2342 medida) tem textura real');
  assert.ok(imageBytes(g, byName.Wolf3D_Outfit_Bottom).length > 5000, 'shorts do Aventureiro (#6f6f77 medida) tem textura real');
  assert.ok(imageBytes(g, byName.Wolf3D_Hair).length > 100, 'cabelo do Aventureiro (#594443 medida) tem textura real');
});

// ---------- 4. iluminação: ACES + luzes que não estouram ----------
test('rpm look: palco usa ACES e a soma das luzes não clipa as texturas para branco', () => {
  const src = fnSrc('init3D');
  assert.match(src, /toneMapping\s*=\s*THREE\.ACESFilmicToneMapping/, 'tone mapping ACES (brilho comprime, não clipa)');
  assert.match(src, /toneMappingExposure\s*=\s*1\b/, 'exposure 1');
  assert.doesNotMatch(src, /NoToneMapping/, 'nunca mais o padrão sem tone mapping');
  const amb = /new THREE\.AmbientLight\(0xffffff,\s*([\d.]+)\)/.exec(src);
  const dir = /new THREE\.DirectionalLight\(0xffffff,\s*([\d.]+)\)/.exec(src);
  const pt = /new THREE\.PointLight\([^,]+,\s*([\d.]+),\s*([\d.]+)\)/.exec(src);
  assert.ok(amb && dir && pt, 'as três luzes do palco existem no init3D');
  const a = parseFloat(amb[1]), d = parseFloat(dir[1]), p = parseFloat(pt[1]);
  assert.ok(a <= 0.6, 'ambiente ≤ 0.6 (era 0.75), atual ' + a);
  assert.ok(d <= 1.1, 'direcional ≤ 1.1, atual ' + d);
  assert.ok(p <= 4, 'luz do palco ≤ 4 (era 12), atual ' + p);
  // Pico na frente do avatar: ambiente + direcional×~0,6 (ângulo da luz
  // (2,4,3) sobre a normal frontal) + ponto/distância² (luz em (0,2.2,1.6),
  // peito em (0,1.1,0) → d≈1,94 m). O valor antigo dava ≈ 4,9× e clipava;
  // o novo tem que ficar abaixo de 3× para o ACES preservar as cores.
  const peak = a + d * 0.6 + p / (1.94 * 1.94);
  assert.ok(peak < 3, 'pico de luz na frente do avatar < 3× (atual ' + peak.toFixed(2) + '×; o antigo era ≈ 4,9× e lavava tudo)');
});

// ---------- 5. arma dentro do quadro e com punho (não é mais barra cinza) ----------
test('rpm look: arma da classe fica dentro do palco e a espada tem punho', () => {
  const src = fnSrc('updateStageFX');
  const pos = /w\.position\.set\(\s*([\d.]+)\s*,0,0\)/.exec(src);
  assert.ok(pos, 'posição da arma existe em updateStageFX');
  assert.ok(parseFloat(pos[1]) <= 0.95, 'arma em x ≤ 0.95 (era 1.15, na borda cortada), atual ' + pos[1]);
  assert.doesNotMatch(src, /w\.position\.set\(1\.15/, 'não resta a posição antiga na borda');
  // Espada do guerreiro/paladino: lâmina + guarda + PUNHO (sem punho ela
  // vira uma barra cinza solta, como no print de 2026-12-05).
  assert.match(src, /CylinderGeometry\(\.03,\.03,\.16,8\)/, 'espada tem punho (cilindro abaixo da guarda)');
  assert.match(src, /BoxGeometry\(\.09,\.85,\.02\)/, 'lâmina da espada mais larga (.09, era .07) para ler como espada no celular');
});
