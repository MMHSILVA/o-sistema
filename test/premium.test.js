process.env.DB_FILE = ':memory:'; process.env.SECRET = 'x'; delete process.env.DATABASE_URL;
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('fs'), path = require('path'), http = require('http');
const E = require('../lib/engine');
const { createServer } = require('../server');

// V2.3.2 — Modelos premium (KayKit, CC0) para TODAS as classes.
// GLBs VENDADOS em 2026-12-06 a partir do ZIP baixado pelo navegador,
// com aprovação do Marcelo depois de dois avisos de segurança. Estes
// testes cobrem: config no servidor (um modelo por classe-base,
// defaultGear, gear por EQUIP id), rota /vendor/characters/, gearVisual
// com `model`, os arquivos vendados de verdade (clips, ossos medidos,
// tamanho, textura vívida por classe), loader/mixer/attach/tint no
// cliente (stub de THREE + modelo falso com ossos no estilo
// KayKit/Rig_Medium), escala uniforme, trava anti-branco e a ordem de
// fallback premium → RPM → procedural. A confirmação visual do palco
// continua pendente (sem Chromium na VM).

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const code = /<script>([\s\S]*)<\/script>/.exec(html)[1];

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

// ---------- 0. config: PREMIUM_CFG no servidor — um modelo por classe ----------
test('premium: config com um modelo por classe-base (KayKit, CC0)', () => {
  const p = E.D.PREMIUM_CFG;
  assert.deepEqual(Object.keys(p.models).sort(), ['assassino', 'guardiao', 'guerreiro', 'mago', 'paladino'], 'as 5 classes-base têm modelo premium');
  assert.equal(p.models.assassino.file, 'rogue_hooded.glb');
  assert.equal(p.models.guerreiro.file, 'barbarian.glb');
  assert.equal(p.models.mago.file, 'mage.glb');
  assert.equal(p.models.paladino.file, 'knight.glb');
  assert.equal(p.models.guardiao.file, 'guardian.glb', 'guardião tem arquivo próprio (mesma geometria do Knight, textura verde)');
  for (const [cls, m] of Object.entries(p.models)) {
    assert.ok(m.clips.includes('Idle'), cls + ': Idle está na lista de clips');
    assert.ok(m.clips.length >= 9 && m.clips.length <= 10, cls + ': 9-10 clips (' + m.clips.length + ')');
  }
  assert.ok(p.models.assassino.clips.some(c => /Dualwield_Melee_Attack/.test(c)), 'assassino: ataque dual-wield');
  assert.ok(p.models.guerreiro.clips.some(c => /2H_Melee_Attack/.test(c)), 'guerreiro: ataque 2H');
  assert.ok(p.models.mago.clips.some(c => /Spellcast/.test(c)), 'mago: conjuração');
  assert.ok(p.models.paladino.clips.includes('Block'), 'paladino: bloqueio');
  // gear por EQUIP id (slot arma)
  assert.equal(p.gear.adg_couro.file, 'gear/dagger.glb');
  assert.equal(p.gear.adg_couro.attach, 'hand');
  assert.equal(p.gear.adg_couro.side, 'both');
  assert.equal(p.gear.esp_monarca.file, 'gear/sword_2handed.glb');
  assert.equal(p.gear.esp_monarca.attach, 'handR');
  assert.equal(p.gear.caj_iniciante.file, 'gear/staff.glb');
  assert.equal(p.gear.caj_monarca.file, 'gear/staff.glb');
  // arma padrão por classe (sem nada equipado no slot arma)
  assert.deepEqual(p.defaultGear.assassino, [{ file: 'gear/dagger.glb', attach: 'hand', side: 'both', scale: 1 }]);
  assert.equal(p.defaultGear.guerreiro[0].file, 'gear/axe_2handed.glb');
  assert.equal(p.defaultGear.mago[0].file, 'gear/staff.glb');
  assert.equal(p.defaultGear.paladino.length, 2, 'paladino: espada + escudo');
  assert.equal(p.defaultGear.paladino[1].file, 'gear/shield_round.glb');
  assert.equal(p.defaultGear.guardiao[1].file, 'gear/shield_square.glb', 'guardião: escudo quadrado (muralha)');
});

test('premium: /api/meta expõe os modelos por classe e o servidor serve /vendor/characters/', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const meta = await (await fetch(base + '/api/meta')).json();
  assert.equal(meta.premium.models.assassino.file, 'rogue_hooded.glb');
  assert.equal(meta.premium.models.guerreiro.file, 'barbarian.glb');
  assert.equal(meta.premium.models.mago.file, 'mage.glb');
  assert.equal(meta.premium.models.paladino.file, 'knight.glb');
  assert.equal(meta.premium.models.guardiao.file, 'guardian.glb');
  assert.ok(meta.premium.models.assassino.clips.includes('Idle'));
  assert.equal(meta.premium.defaultGear.paladino[1].file, 'gear/shield_round.glb');
  // Cada GLB vendado é servido com 200 e model/gltf-binary.
  for (const f of ['rogue_hooded.glb', 'barbarian.glb', 'mage.glb', 'knight.glb']) {
    const r = await fetch(base + '/vendor/characters/' + f);
    assert.equal(r.status, 200, f + ' é servido');
    assert.match(r.headers.get('content-type') || '', /model\/gltf-binary/, 'content-type do GLB ' + f);
  }
  for (const f of ['gear/dagger.glb', 'gear/axe_2handed.glb', 'gear/staff.glb', 'gear/sword_1handed.glb', 'gear/shield_round.glb', 'gear/shield_square.glb']) {
    const r = await fetch(base + '/vendor/characters/' + f);
    assert.equal(r.status, 200, f + ' é servido');
  }
  const png = await fetch(base + '/vendor/characters/x.png');
  assert.equal(png.status, 403, 'só .glb é servido de characters/');
  const raw = (p) => new Promise((res, rej) => {
    http.get({ host: '127.0.0.1', port: server.address().port, path: p }, (r) => {
      let b = ''; r.on('data', (c) => { b += c; }); r.on('end', () => res({ status: r.statusCode, body: b }));
    }).on('error', rej);
  });
  const trav = await raw('/vendor/characters/%2e%2e%2f..%2fserver.js');
  assert.doesNotMatch(trav.body, /createServer|DATABASE_URL/, 'traversal a partir de characters/ nunca devolve o server.js');
});

// ---------- 1. gearVisual devolve o modelo 3D da arma ----------
test('premium: gearVisual devolve {modelo, escala, attach} para a arma equipada (todas as classes)', () => {
  const T0 = Date.UTC(2026, 11, 7, 15, 0, 0);
  const S = E.newState(T0);
  S.equip = { frame: '', aura: '', gear: { arma: 'adg_couro' } };
  const gv = E.gearVisual(S);
  const arma = gv.find(g => g.slot === 'arma');
  assert.equal(arma.item.id, 'adg_couro');
  assert.deepEqual(arma.model, { file: 'gear/dagger.glb', attach: 'hand', side: 'both', scale: 1 });
  for (const g of gv.filter(g => g.slot !== 'arma')) assert.equal(g.model, null, g.slot + ' não tem modelo 3D');
  const S2 = E.newState(T0);
  S2.equip = { frame: '', aura: '', gear: {} };
  assert.equal(E.gearVisual(S2).find(g => g.slot === 'arma').model, null, 'sem arma equipada, sem modelo (o padrão da classe vem do defaultGear no cliente)');
  // Espada do Monarca (guerreiro) → espada 2H na mão direita.
  const S3 = E.newState(T0);
  S3.equip = { frame: '', aura: '', gear: { arma: 'esp_monarca' } };
  assert.deepEqual(E.gearVisual(S3).find(g => g.slot === 'arma').model, { file: 'gear/sword_2handed.glb', attach: 'handR', side: 'right', scale: 0.75 });
  // Cajado Iniciante (mago) → cajado na mão direita.
  const S4 = E.newState(T0);
  S4.equip = { frame: '', aura: '', gear: { arma: 'caj_iniciante' } };
  assert.deepEqual(E.gearVisual(S4).find(g => g.slot === 'arma').model, { file: 'gear/staff.glb', attach: 'handR', side: 'right', scale: 0.8 });
  // Paladino/guardião não têm arma no EQUIP (só escudo/muralha no slot
  // armadura) — o gearVisual não inventa arma; o padrão vem do cliente.
  const S5 = E.newState(T0);
  S5.equip = { frame: '', aura: '', gear: { armadura: 'esc_couro' } };
  assert.equal(E.gearVisual(S5).find(g => g.slot === 'arma').model, null, 'paladino sem arma equipada: sem modelo no gearVisual');
});

// ---------- 2. README de origem e orçamento dos GLBs ----------
test('premium: README de origem CC0 em vendor/characters/ e orçamento dos GLBs', () => {
  const dir = path.join(__dirname, '..', 'public', 'vendor', 'characters');
  const readme = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
  assert.match(readme, /CC0/, 'licença CC0 registrada');
  for (const f of ['rogue_hooded.glb', 'barbarian.glb', 'mage.glb', 'knight.glb', 'guardian.glb']) {
    assert.match(readme, new RegExp(f.replace('.', '\\.')), 'modelo ' + f + ' documentado');
    const glb = path.join(dir, f);
    assert.ok(fs.existsSync(glb), f + ' vendado');
    const st = fs.statSync(glb);
    assert.ok(st.size < 750 * 1024, f + ' limpo < 750KB (atual: ' + st.size + ' bytes)');
    const buf = fs.readFileSync(glb);
    assert.equal(buf.slice(0, 4).toString('ascii'), 'glTF', f + ' é um GLB');
    const jsonLen = buf.readUInt32LE(12);
    const json = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8'));
    assert.ok(Array.isArray(json.animations) && json.animations.length > 0, f + ' tem animações');
    assert.ok(json.animations.some(a => /idle/i.test(a.name || '')), f + ' tem clip Idle');
    assert.ok(json.nodes && json.nodes.some(n => /hand/i.test(n.name || '')), f + ' tem ossos de mão para o attach');
  }
  for (const f of ['gear/dagger.glb', 'gear/axe_2handed.glb', 'gear/staff.glb', 'gear/sword_1handed.glb', 'gear/shield_round.glb', 'gear/shield_square.glb']) {
    assert.ok(fs.existsSync(path.join(dir, f)), f + ' vendado');
  }
});

// ---------- 2b. GLBs vendados: clips, ossos e textura recolorida ----------
test('premium: GLBs vendados têm os clips da config, os ossos medidos e textura embutida', () => {
  const dir = path.join(__dirname, '..', 'public', 'vendor', 'characters');
  const bones = ['head', 'hand.l', 'hand.r', 'handslot.l', 'handslot.r', 'chest', 'spine', 'hips', 'upperarm.l', 'upperarm.r'];
  for (const [cls, m] of Object.entries(E.D.PREMIUM_CFG.models)) {
    const glbPath = path.join(dir, m.file);
    assert.ok(fs.existsSync(glbPath), cls + ': ' + m.file + ' vendado');
    const buf = fs.readFileSync(glbPath);
    assert.ok(buf.length < 750 * 1024, cls + ': GLB limpo < 750KB (atual: ' + buf.length + ' bytes)');
    const jsonLen = buf.readUInt32LE(12);
    const json = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8'));
    assert.deepEqual((json.animations || []).map(a => a.name).sort(), [...m.clips].sort(), cls + ': só os clips da config');
    const nodeNames = (json.nodes || []).map(n => n.name || '');
    for (const b of bones) assert.ok(nodeNames.includes(b), cls + ': osso ' + b + ' existe no GLB');
    assert.equal((json.materials || []).length, 1, cls + ': um material (atlas único)');
    assert.equal((json.images || []).length, 1, cls + ': uma imagem');
    assert.ok(json.images[0].bufferView !== undefined && json.images[0].uri === undefined, cls + ': textura embutida, sem URI externa');
  }
  // guardião tem arquivo próprio (mesma geometria do paladino, textura verde)
  assert.notEqual(E.D.PREMIUM_CFG.models.guardiao.file, E.D.PREMIUM_CFG.models.paladino.file);
  // armas: GLB válido, 1 mesh, textura embutida
  for (const f of ['gear/dagger.glb', 'gear/axe_1handed.glb', 'gear/axe_2handed.glb', 'gear/staff.glb', 'gear/wand.glb', 'gear/sword_1handed.glb', 'gear/sword_2handed.glb', 'gear/shield_round.glb', 'gear/shield_square.glb']) {
    const p = path.join(dir, f);
    assert.ok(fs.existsSync(p), f + ' vendado');
    const b = fs.readFileSync(p);
    assert.equal(b.slice(0, 4).toString('ascii'), 'glTF', f + ' é um GLB');
    const len = b.readUInt32LE(12);
    const j = JSON.parse(b.slice(20, 20 + len).toString('utf8'));
    assert.equal((j.meshes || []).length, 1, f + ' tem 1 mesh');
    assert.ok(j.images && j.images[0] && j.images[0].bufferView !== undefined, f + ': textura embutida');
  }
  // chapéu do mago reduzido no GLB (escala 0,6 assada no nó Mage_Hat)
  const mageBuf = fs.readFileSync(path.join(dir, 'mage.glb'));
  const mageLen = mageBuf.readUInt32LE(12);
  const mageJson = JSON.parse(mageBuf.slice(20, 20 + mageLen).toString('utf8'));
  const hat = (mageJson.nodes || []).find(n => n.name === 'Mage_Hat');
  assert.ok(hat, 'nó Mage_Hat existe');
  assert.deepEqual(hat.scale, [0.6, 0.6, 0.6], 'chapéu do mago reduzido para caber no palco');
});

// ---------- 2c. Texturas vívidas por classe (recolor 2026-12-06) ----------
// O recolor escuro+roxo deixou o jogo só preto e branco (sat 0,19–0,37,
// 14–43% de pixels cinza). O recolor vívido por classe (assassino roxo,
// guerreiro vermelho, mago azul, paladino dourado, guardião verde —
// tools/recolor-kaykit.mjs --from-purple) assa a cor de cada classe na
// textura; as armas ganham a paleta `steel` (aço escuro, sem clipar
// para branco). Mede a textura REAL embutida no GLB (PNG decodificado
// com o próprio decodePNG do script de recolor).
const { decodePNG } = require('../tools/recolor-kaykit.mjs');
function glbTextureStats(glbPath) {
  const buf = fs.readFileSync(glbPath);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8'));
  const bv = json.bufferViews[json.images[0].bufferView];
  const binOff = 20 + jsonLen + 8;
  const png = buf.slice(binOff + bv.byteOffset, binOff + bv.byteOffset + bv.byteLength);
  const { data } = decodePNG(png);
  let r = 0, g = 0, b = 0, sat = 0, lum = 0, grey = 0, n = 0;
  for (let i = 0; i < data.length; i += 4) {
    const R = data[i], G = data[i + 1], B = data[i + 2];
    const mx = Math.max(R, G, B), mn = Math.min(R, G, B);
    r += R; g += G; b += B;
    sat += mx === 0 ? 0 : (mx - mn) / mx;
    lum += 0.2126 * R + 0.7152 * G + 0.0722 * B;
    if (mx - mn < 12) grey++;
    n++;
  }
  return { mean: [r / n, g / n, b / n], sat: sat / n, lum: lum / n, grey: grey / n };
}

test('premium: texturas vívidas por classe — cor própria, saturada, sem branco/preto', () => {
  const dir = path.join(__dirname, '..', 'public', 'vendor', 'characters');
  const expect = {
    rogue_hooded: { hue: 'roxo', sat: 0.45, lum: [60, 110] },
    barbarian: { hue: 'vermelho', sat: 0.3, lum: [60, 115] },
    mage: { hue: 'azul', sat: 0.4, lum: [60, 115] },
    knight: { hue: 'dourado', sat: 0.35, lum: [90, 140] },
    guardian: { hue: 'verde', sat: 0.35, lum: [90, 140] },
  };
  for (const [f, e] of Object.entries(expect)) {
    const s = glbTextureStats(path.join(dir, f + '.glb'));
    const [R, G, B] = s.mean;
    assert.ok(s.sat > e.sat, f + ': saturação média ' + s.sat.toFixed(2) + ' > ' + e.sat + ' (antes 0,19–0,37)');
    assert.ok(s.lum > e.lum[0] && s.lum < e.lum[1], f + ': luminância ' + s.lum.toFixed(1) + ' dentro de ' + e.lum.join('–'));
    assert.ok(s.grey < 0.05, f + ': pixels cinza ' + (s.grey * 100).toFixed(1) + '% < 5% (antes 14–43%)');
    if (e.hue === 'roxo') assert.ok(R > G && B > G && Math.abs(R - B) < 25, f + ': roxo (R≈B>G), média ' + s.mean.map(v => Math.round(v)).join(','));
    if (e.hue === 'vermelho') assert.ok(R > G && R > B, f + ': vermelho dominante, média ' + s.mean.map(v => Math.round(v)).join(','));
    if (e.hue === 'azul') assert.ok(B > R && B > G, f + ': azul dominante, média ' + s.mean.map(v => Math.round(v)).join(','));
    if (e.hue === 'dourado') assert.ok(R > G && G > B, f + ': dourado (R>G>B), média ' + s.mean.map(v => Math.round(v)).join(','));
    if (e.hue === 'verde') assert.ok(G > R && G > B, f + ': verde dominante, média ' + s.mean.map(v => Math.round(v)).join(','));
  }
  // armas: aço escuro (nunca branco)
  for (const f of ['gear/dagger.glb', 'gear/axe_2handed.glb', 'gear/staff.glb', 'gear/sword_1handed.glb', 'gear/shield_round.glb']) {
    const s = glbTextureStats(path.join(dir, f));
    assert.ok(s.lum < 100, f + ': luminância ' + s.lum.toFixed(1) + ' < 100 (antes 118–133, clipava para branco)');
    assert.ok(s.sat > 0.25, f + ': aço com saturação ' + s.sat.toFixed(2));
  }
});

test('premium: legenda do palco mostra o título (sem "undefined")', () => {
  // Bug visto no print do Perfil em 2026-12-06: o `.n` estava fora do
  // esc(), aplicado na STRING devolvida — a legenda mostrava "undefined"
  // ("...Rank E · undefined · 3D realista"). O `.n` tem que ser aplicado
  // no objeto, ANTES do esc().
  assert.match(html, /titleChip\(\(\(ST\.titleList\|\|\[\]\)\.find\(t=>t\.id===ST\.title\)\)\)/, 'a legenda usa titleChip() para o título');
  assert.match(html, /function titleChip\(t\)[\s\S]*?esc\(\(t\|\|\{n:''\}\)\.n\)/, 'titleChip aplica .n no objeto, antes do esc()');
  assert.doesNotMatch(html, /esc\(\(\(ST\.titleList\|\|\[\]\)\.find\(t=>t\.id===ST\.title\)\|\|\{n:''\}\)\.n/, 'o padrão bugado (esc() antes do .n) não existe mais');
});

// ---------- 3. cliente: stub de THREE + modelo premium falso ----------
function makeThreeStub(GEO, MATS) {
  class Renderer {
    constructor(o) { this.domElement = o.canvas; this.opts = o; }
    setPixelRatio() {} setSize() {} dispose() {} render() {}
  }
  const pos = () => ({ x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } });
  const scl = () => ({ x: 1, y: 1, z: 1, set(x, y, z) { this.x = x; this.y = y; this.z = z; }, setScalar(s) { this.x = s; this.y = s; this.z = s; } });
  class Color {
    constructor(r, g, b) {
      if (typeof r === 'string') { const n = parseInt(r.slice(1), 16); this.r = ((n >> 16) & 255) / 255; this.g = ((n >> 8) & 255) / 255; this.b = (n & 255) / 255; }
      else if (typeof r === 'number' && g === undefined) { this.r = r; this.g = r; this.b = r; }
      else { this.r = r || 0; this.g = g || 0; this.b = b || 0; }
    }
    set(v) { if (typeof v === 'string') { const c = new Color(v); this.r = c.r; this.g = c.g; this.b = c.b; } else if (v && typeof v.r === 'number') { this.r = v.r; this.g = v.g; this.b = v.b; } return this; }
    clone() { const c = new Color(0, 0, 0); c.r = this.r; c.g = this.g; c.b = this.b; return c; }
    copy(c) { this.r = c.r; this.g = c.g; this.b = c.b; return this; }
    lerp(c, t) { this.r += (c.r - this.r) * t; this.g += (c.g - this.g) * t; this.b += (c.b - this.b) * t; return this; }
    multiply(c) { this.r *= c.r; this.g *= c.g; this.b *= c.b; return this; }
    getHexString() { const h = v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0'); return h(this.r) + h(this.g) + h(this.b); }
  }
  class Group {
    constructor() { this.type = 'Group'; this.name = ''; this.children = []; this.position = pos(); this.rotation = { x: 0, y: 0, z: 0 }; this.scale = scl(); }
    add(o) { o.parent = this; this.children.push(o); return o; }
    remove(o) { this.children = this.children.filter(c => c !== o); if (o) o.parent = null; return o; }
    getObjectByName(n) { if (this.name === n) return this; for (const c of this.children) { if (c.getObjectByName) { const f = c.getObjectByName(n); if (f) return f; } else if (c.name === n) return c; } return null; }
    traverse(fn) { fn(this); for (const c of [...this.children]) { if (c.traverse) c.traverse(fn); else fn(c); } }
  }
  class Mesh {
    constructor(geo, mat) { this.type = 'Mesh'; this.name = ''; this.geometry = geo; this.material = mat; this.position = pos(); this.rotation = { x: 0, y: 0, z: 0 }; this.scale = scl(); }
    traverse(fn) { fn(this); }
  }
  const geoCls = name => class { constructor(...a) { this.type = name; this.args = a; GEO.push(this); } dispose() {} };
  class Mat {
    constructor(o) { o = o || {}; this.opts = o; this.name = o.name || ''; this.color = new Color(o.color === undefined ? '#ffffff' : o.color); this.emissive = new Color(o.emissive || '#000000'); this.emissiveIntensity = o.emissiveIntensity || 0; this.userData = {}; MATS.push(this); }
    clone() { const m = new Mat({ name: this.name }); m.color = this.color.clone(); m.emissive = this.emissive.clone(); m.emissiveIntensity = this.emissiveIntensity; m.map = this.map; return m; }
    dispose() {}
  }
  class PointsMat {
    constructor(o) { o = o || {}; this.opts = o; this.color = new Color(o.color || '#ffffff'); MATS.push(this); }
    dispose() {}
  }
  class Points {
    constructor(geo, mat) { this.type = 'Points'; this.geometry = geo; this.material = mat; this.rotation = { x: 0, y: 0, z: 0 }; }
    traverse(fn) { fn(this); }
  }
  class BufferGeometry { constructor() { this.attrs = {}; } setAttribute(n, a) { this.attrs[n] = a; } dispose() {} }
  class BufferAttribute { constructor(arr, size) { this.array = arr; this.itemSize = size; } }
  class Camera { constructor() { this.position = pos(); this.aspect = 1; } lookAt() {} updateProjectionMatrix() {} }
  class Light { constructor(c) { this.position = pos(); this.color = new Color(c || '#ffffff'); } }
  class Fog { constructor(color, near, far) { this.color = new Color(color); this.near = near; this.far = far; } }
  class AnimationMixer {
    constructor(root) { this.root = root; this.played = []; this.updates = 0; this.stopped = false; this.uncached = null; this.lastAction = null; }
    clipAction(clip) {
      const self = this;
      const act = {
        clip, loop: null, clamped: false, stopped: false, faded: null,
        play() { self.played.push(clip.name || ''); return act; },
        reset() { return act; },
        stop() { act.stopped = true; return act; },
        setLoop(loop) { act.loop = loop; return act; },
        crossFadeTo(other, dur) { act.faded = { to: other && other.clip && other.clip.name, dur }; return act; },
      };
      Object.defineProperty(act, 'clampWhenFinished', { get() { return act.clamped; }, set(v) { act.clamped = v; } });
      self.lastAction = act;
      return act;
    }
    update(dt) { this.updates++; this.lastDt = dt; }
    stopAllAction() { this.stopped = true; }
    uncacheRoot(root) { this.uncached = root; }
  }
  class Box3 {
    constructor() { this.min = { x: 0, y: 0, z: 0 }; this.max = { x: 0, y: 3.2, z: 0 }; }
    setFromObject() { return this; }
    getSize(v) { v.x = 1; v.y = 3.2; v.z = 1; return v; }
  }
  class Vector3 { constructor() { this.x = 0; this.y = 0; this.z = 0; } }
  return {
    WebGLRenderer: Renderer, Scene: Group, PerspectiveCamera: Camera,
    AmbientLight: Light, DirectionalLight: Light, PointLight: Light,
    Group, Mesh, Points, PointsMaterial: PointsMat, MeshStandardMaterial: Mat,
    BufferGeometry, BufferAttribute, Color, Fog, AnimationMixer, Box3, Vector3,
    LoopOnce: 2200,
    TorusGeometry: geoCls('TorusGeometry'), CircleGeometry: geoCls('CircleGeometry'),
    CylinderGeometry: geoCls('CylinderGeometry'), SphereGeometry: geoCls('SphereGeometry'),
    ConeGeometry: geoCls('ConeGeometry'), BoxGeometry: geoCls('BoxGeometry'),
    OctahedronGeometry: geoCls('OctahedronGeometry'),
  };
}

function makeCtx(base, store) {
  const els = {}, GEO = [], MATS = [];
  const el = () => ({
    innerHTML: '', textContent: '', className: '', value: '', style: { setProperty() {} },
    dataset: {}, children: [], parentNode: null, clientWidth: 320, clientHeight: 400,
    querySelector: () => el(), querySelectorAll: () => [],
    appendChild(c) { c.parentNode = this; if (!this.children.includes(c)) this.children.push(c); return c; },
    addEventListener() {}, setAttribute(k, v) { this[k] = v; },
  });
  const sandbox = {
    document: {
      getElementById: id => els[id] || (els[id] = el()),
      addEventListener() {}, querySelector: () => null, querySelectorAll: () => [],
      body: { dataset: {} }, documentElement: { style: { setProperty() {} } },
      head: { appendChild() {} }, getElementsByTagName: () => [{ appendChild() {} }],
      hidden: false,
      createElement: tag => tag === 'script' ? { _h: {}, async: true, src: '', addEventListener(t, f) { this._h[t] = f; } }
        : tag === 'canvas' ? { getContext: () => ({}), addEventListener() {}, style: {}, setPointerCapture() {}, parentNode: null }
        : el(),
    },
    window: { innerWidth: 390, devicePixelRatio: 2, addEventListener() {} },
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    location: { hash: '', pathname: '/' }, history: { replaceState() {} }, navigator: {}, confirm: () => true, console,
    fetch: (u, o) => fetch(base + u, o), setInterval: () => 0, setTimeout, clearTimeout,
    requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false }),
    URL, Intl, Date, Math, JSON, Promise,
    THREE: makeThreeStub(GEO, MATS), GEO, MATS,
  };
  vm.createContext(sandbox);
  return {
    sandbox, GEO, MATS,
    run(harness) { return vm.runInContext(code + harness, sandbox); },
    runMore(harness) { return vm.runInContext(harness, sandbox); },
  };
}

const wait = ms => new Promise(r => setTimeout(r, ms));

// Modelo premium falso: ossos com os nomes do Rig_Medium/KayKit
// (mixamorig: + PascalCase) e materiais com nomes de parte, como no GLB.
function bootPremiumCtx() {
  return `;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    await wait(500);
    let skinMat, outfitMat, eyeMat;
    function fakePremium(){
      const g=new THREE.Group();
      const headMesh=new THREE.Mesh(new THREE.SphereGeometry(.1,8,8),skinMat); headMesh.name='Rogue_Hooded_Head';
      const eyeL=new THREE.Mesh(new THREE.SphereGeometry(.02,8,8),eyeMat); eyeL.name='Rogue_Hooded_Eye';
      const bodyMesh=new THREE.Mesh(new THREE.BoxGeometry(.3,.5,.2),outfitMat); bodyMesh.name='Rogue_Hooded_Body';
      const head=new THREE.Group(); head.name='mixamorig:Head'; head.add(headMesh); head.add(eyeL);
      const spine=new THREE.Group(); spine.name='mixamorig:Spine';
      const shL=new THREE.Group(); shL.name='mixamorig:LeftShoulder';
      const shR=new THREE.Group(); shR.name='mixamorig:RightShoulder';
      const handL=new THREE.Group(); handL.name='mixamorig:LeftHand';
      const handR=new THREE.Group(); handR.name='mixamorig:RightHand';
      spine.add(shL); spine.add(shR);
      g.add(head); g.add(spine); g.add(bodyMesh); g.add(handL); g.add(handR);
      return g;
    }
    skinMat=new THREE.MeshStandardMaterial({name:'Rogue_Hooded_Head',color:'#ffffff'});
    outfitMat=new THREE.MeshStandardMaterial({name:'Rogue_Hooded_Body',color:'#ffffff'});
    eyeMat=new THREE.MeshStandardMaterial({name:'Rogue_Hooded_Eye',color:'#ffffff'});
    globalThis.__t={fakePremium,skinMat,outfitMat,eyeMat};
    return {meta:!!META,premiumModels:META&&META.premium&&META.premium.models};
  })()`;
}

test('premium: premiumUrl vale para as 5 classes (não existe mais modo leve)', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const ctx = makeCtx(base, {});
  const out = await ctx.run(bootPremiumCtx());
  assert.equal(out.meta, true, 'META carregou do /api/meta');
  assert.equal(out.premiumModels.assassino.file, 'rogue_hooded.glb');
  assert.equal(out.premiumModels.guardiao.file, 'guardian.glb');
  const res = await ctx.runMore(`;(async()=>{
    const o={};
    for(const c of ['assassino','guerreiro','mago','paladino','guardiao']){CRE.clsIntent=c;o[c]=premiumUrl()}
    CRE.clsIntent='berserker'; o.berserker=premiumUrl();
    CRE.clsIntent='feiticeiro'; o.feiticeiro=premiumUrl();
    CRE.clsIntent='templario'; o.templario=premiumUrl();
    CRE.clsIntent=''; o.semClasse=premiumUrl();
    CRE.clsIntent='arqueiro'; o.inexistente=premiumUrl();
    o.semLite=('lite' in CRE)===false; // CRE não tem mais o campo lite
    return o;
  })()`);
  assert.equal(res.assassino, '/vendor/characters/rogue_hooded.glb');
  assert.equal(res.guerreiro, '/vendor/characters/barbarian.glb');
  assert.equal(res.mago, '/vendor/characters/mage.glb');
  assert.equal(res.paladino, '/vendor/characters/knight.glb');
  assert.equal(res.guardiao, '/vendor/characters/guardian.glb', 'guardião usa o próprio arquivo verde');
  assert.equal(res.berserker, '/vendor/characters/barbarian.glb', 'evolução usa o modelo da classe-base');
  assert.equal(res.feiticeiro, '/vendor/characters/mage.glb', 'evolução do mago usa o Mage');
  assert.equal(res.templario, '/vendor/characters/knight.glb', 'evolução do paladino usa o Knight');
  assert.equal(res.semClasse, '', 'sem classe pretendida, sem premium');
  assert.equal(res.inexistente, '', 'classe inexistente, sem premium');
  assert.equal(res.semLite, true, 'CRE não tem campo lite — modo leve removido');
});

test('premium: findBoneByRole acha os ossos KayKit por nome exato e por normalização', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const ctx = makeCtx(base, {});
  await ctx.run(bootPremiumCtx());
  const res = await ctx.runMore(`;(async()=>{
    const g=globalThis.__t.fakePremium();
    const o={};
    o.head=!!findBoneByRole(g,'head');
    o.handL=!!findBoneByRole(g,'handL');
    o.handR=!!findBoneByRole(g,'handR');
    o.shL=!!findBoneByRole(g,'shoulderL');
    o.spine=!!findBoneByRole(g,'spine');
    o.nope=findBoneByRole(g,'asa');
    // grafia minúscula sem prefixo também casa (normalização)
    const g2=new THREE.Group();
    const h2=new THREE.Group(); h2.name='lefthand'; g2.add(h2);
    o.lower=!!findBoneByRole(g2,'handL');
    o.empty=findBoneByRole(new THREE.Group(),'handL');
    o.nulo=findBoneByRole(null,'handL');
    return o;
  })()`);
  assert.equal(res.head, true, 'Head (mixamorig:Head) achado');
  assert.equal(res.handL, true, 'LeftHand achada');
  assert.equal(res.handR, true, 'RightHand achada');
  assert.equal(res.shL, true, 'LeftShoulder achado');
  assert.equal(res.spine, true, 'Spine achado');
  assert.equal(res.nope, null, 'papel inexistente devolve null, não explode');
  assert.equal(res.lower, true, 'lefthand minúsculo casa por normalização');
  assert.equal(res.empty, null, 'grupo sem ossos devolve null');
  assert.equal(res.nulo, null, 'modelo nulo devolve null');
});

test('premium: o modelo não recebe tint nenhum — só o palco segue a classe', async (t) => {
  // (reescrito 2026-12-06: raças removidas — applyRaceToPremium não existe
  // mais. O GLB chega pronto, com a textura viva da classe, e nada é
  // aplicado por cima. A cor do palco — anel, portal, luz — segue a
  // classe pretendida.)
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const ctx = makeCtx(base, {});
  await ctx.run(bootPremiumCtx());
  const res = await ctx.runMore(`;(async()=>{
    const o={};
    o.hasApplyRace=typeof applyRaceToPremium!=='undefined'||typeof applyRaceToModel!=='undefined';
    o.hasPremiumRace=typeof PREMIUM_RACE!=='undefined';
    // O boot do stub nem sempre deixa a cena pronta — cria uma cena mínima
    // aqui (o que o teste mede é o updateStageFX, não o boot).
    if(!C3D.scene){
      C3D.scene=new THREE.Scene();
      C3D.camera=new THREE.PerspectiveCamera(42,1,.1,100);
      const pl=new THREE.PointLight(stageClassColor(),2.5,7); pl.position.set(0,2.2,1.6);
      C3D.scene.add(pl); C3D.stageLight=pl;
    }
    o.sceneReady=!!C3D.scene;
    C3D.group=globalThis.__t.fakePremium(); C3D.premium=true;
    o.skinBefore=globalThis.__t.skinMat.color.getHexString();
    o.perClass={};
    for(const cls of ['mago','guerreiro','assassino','paladino','guardiao']){
      CRE.clsIntent=cls;
      updateStageFX();
      let ring=null;
      C3D.fx.traverse(m=>{if(m.type==='Mesh'&&m.geometry.type==='TorusGeometry'&&m.geometry.args[0]===.75)ring=m.material.color.getHexString()});
      o.perClass[cls]={
        skin:globalThis.__t.skinMat.color.getHexString(),
        skinEm:globalThis.__t.skinMat.emissive.getHexString(),
        skinEmInt:globalThis.__t.skinMat.emissiveIntensity,
        eyeEm:globalThis.__t.eyeMat.emissive.getHexString(),
        ring,
        light:C3D.stageLight?C3D.stageLight.color.getHexString():null,
        raceParts:('raceParts' in C3D),
      };
    }
    return o;
  })()`);
  assert.equal(res.sceneReady, true, 'cena pronta para o updateStageFX');
  assert.equal(res.hasApplyRace, false, 'applyRaceToPremium/applyRaceToModel não existem mais');
  assert.equal(res.hasPremiumRace, false, 'PREMIUM_RACE não existe mais');
  assert.equal(res.skinBefore, 'ffffff', 'o modelo falso começa branco (textura original)');
  const colors = { mago: '3b82f6', guerreiro: 'e5484d', assassino: 'a855f7', paladino: 'e6b422', guardiao: '2fbf71' };
  for (const [cls, color] of Object.entries(colors)) {
    const c = res.perClass[cls];
    assert.equal(c.skin, 'ffffff', cls + ': o modelo não recebe tint (pele intacta)');
    assert.equal(c.skinEm, '000000', cls + ': o modelo não recebe emissivo');
    assert.equal(c.skinEmInt, 0, cls + ': emissivo zerado no modelo');
    assert.equal(c.eyeEm, '000000', cls + ': olhos sem brilho de raça');
    assert.equal(c.ring, color, cls + ': o anel do palco é da cor da classe');
    assert.equal(c.light, color, cls + ': a luz do palco é da cor da classe');
    assert.equal(c.raceParts, false, cls + ': sem raceParts no palco');
  }
});

test('premium: attachPremiumGear prende uma adaga em cada mão (e nada sem arma/modelo)', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const ctx = makeCtx(base, {});
  await ctx.run(bootPremiumCtx());
  const res = await ctx.runMore(`;(async()=>{
    const o={};
    C3D.group=globalThis.__t.fakePremium(); C3D.premium=true;
    const gv=[{slot:'arma',label:'Arma',item:{id:'adg_couro',n:'Adaga de Couro',rar:0,color:'#9aa3b2'},model:{file:'gear/dagger.glb',attach:'hand',side:'both',scale:1}}];
    o.attached=attachPremiumGear(gv);
    const handL=C3D.group.getObjectByName('mixamorig:LeftHand');
    const handR=C3D.group.getObjectByName('mixamorig:RightHand');
    o.daggerL=handL.children.length; o.daggerR=handR.children.length;
    o.parts=(C3D.gearParts||[]).length;
    o.daggerKids=handL.children[0] ? handL.children[0].children.length : 0;
    o.semModelo=attachPremiumGear([{slot:'arma',label:'Arma',item:{id:'adg_couro'},model:null}]);
    o.semArma=attachPremiumGear([]);
    C3D.premium=false;
    o.naoPremium=attachPremiumGear(gv);
    return o;
  })()`);
  assert.equal(res.attached, true, 'adagas presas');
  assert.equal(res.daggerL, 1, 'adaga na mão esquerda');
  assert.equal(res.daggerR, 1, 'adaga na mão direita');
  assert.equal(res.parts, 2, 'gearParts guarda as 2 adagas');
  assert.equal(res.daggerKids, 4, 'adaga procedural tem lâmina + ponta + guarda + cabo');
  assert.equal(res.semModelo, false, 'sem model no gearVisual, nada é preso');
  assert.equal(res.semArma, false, 'sem arma equipada, nada é preso');
  assert.equal(res.naoPremium, false, 'fora do modelo premium, nada é preso');
});

test('premium: attachPremiumGear prende espada+escudo do paladino (defaultGear) e espada 2H do guerreiro', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const ctx = makeCtx(base, {});
  await ctx.run(bootPremiumCtx());
  const res = await ctx.runMore(`;(async()=>{
    const o={};
    // Paladino sem arma equipada: defaultGear (espada direita + escudo esquerda).
    C3D.group=globalThis.__t.fakePremium(); C3D.premium=true;
    CRE.clsIntent='paladino';
    o.paladino=attachPremiumGear([]);
    const handL=C3D.group.getObjectByName('mixamorig:LeftHand');
    const handR=C3D.group.getObjectByName('mixamorig:RightHand');
    o.espadaNaDireita=handR.children.length;
    o.escudoNaEsquerda=handL.children.length;
    o.espadaKids=handR.children[0] ? handR.children[0].children.length : 0;
    o.escudoKids=handL.children[0] ? handL.children[0].children.length : 0;
    o.parts=(C3D.gearParts||[]).length;
    // Guerreiro com a Espada do Monarca equipada: espada 2H só na direita.
    C3D.group=globalThis.__t.fakePremium(); C3D.premium=true;
    CRE.clsIntent='guerreiro';
    const gv=[{slot:'arma',label:'Arma',item:{id:'esp_monarca',n:'Espada do Monarca',rar:4,color:'#f59e0b'},model:{file:'gear/sword_2handed.glb',attach:'handR',side:'right',scale:0.75}}];
    o.guerreiro=attachPremiumGear(gv);
    const hL2=C3D.group.getObjectByName('mixamorig:LeftHand');
    const hR2=C3D.group.getObjectByName('mixamorig:RightHand');
    o.espada2H=hR2.children.length; o.maoEsquerdaVazia=hL2.children.length;
    return o;
  })()`);
  assert.equal(res.paladino, true, 'paladino ganha espada+escudo do defaultGear');
  assert.equal(res.espadaNaDireita, 1, 'espada na mão direita');
  assert.equal(res.escudoNaEsquerda, 1, 'escudo na mão esquerda');
  assert.equal(res.espadaKids, 4, 'espada procedural tem lâmina + ponta + guarda + punho');
  assert.equal(res.escudoKids, 2, 'escudo procedural tem disco + boss');
  assert.equal(res.parts, 2, 'gearParts guarda as 2 peças');
  assert.equal(res.guerreiro, true, 'guerreiro com espada equipada');
  assert.equal(res.espada2H, 1, 'espada 2H na mão direita');
  assert.equal(res.maoEsquerdaVazia, 0, 'espada 2H não duplica na esquerda');
});

test('premium: disposeMixer para o mixer antigo e o animate3D o atualiza', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const ctx = makeCtx(base, {});
  await ctx.run(bootPremiumCtx());
  const res = await ctx.runMore(`;(async()=>{
    const o={};
    C3D.group=globalThis.__t.fakePremium();
    C3D.mixer=new THREE.AnimationMixer(C3D.group);
    const m=C3D.mixer;
    disposeMixer();
    o.stopped=m.stopped; o.uncached=m.uncached===C3D.group; o.nulo=C3D.mixer===null;
    disposeMixer();
    o.duploOk=C3D.mixer===null;
    return o;
  })()`);
  assert.equal(res.stopped, true, 'stopAllAction chamado');
  assert.equal(res.uncached, true, 'mixer desvinculado do modelo antigo');
  assert.equal(res.nulo, true, 'C3D.mixer zerado');
  assert.equal(res.duploOk, true, 'disposeMixer duplo não explode');
  // O loop do animate3D avança o mixer (fonte — o loop em si não roda no stub de rAF).
  assert.match(fnSrc('animate3D'), /C3D\.mixer\.update/, 'animate3D atualiza o mixer');
});

test('premium: loadPremium falha sem o GLB; com o GLB, o stub não tem GLTFLoader', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const ctx = makeCtx(base, {});
  await ctx.run(bootPremiumCtx());
  const hasGlb = fs.existsSync(path.join(__dirname, '..', 'public', 'vendor', 'characters', 'rogue_hooded.glb'));
  const res = await ctx.runMore(`;(async()=>{
    const o={};
    o.probe=await rpmProbe('/vendor/characters/rogue_hooded.glb');
    o.ok=await loadPremium('/vendor/characters/rogue_hooded.glb');
    o.reason=C3D.premiumFailReason; o.premium=C3D.premium;
    return o;
  })()`);
  if (hasGlb) {
    assert.equal(res.probe.ok, true, 'com o GLB vendado, a sonda baixa os bytes');
    assert.equal(res.ok, false, 'no stub (sem import do GLTFLoader), loadPremium não completa');
    assert.equal(res.reason, 'invalid', 'o parse falha no stub por falta do GLTFLoader — no navegador ele existe');
  } else {
    assert.equal(res.ok, false, 'sem o arquivo, loadPremium retorna false');
    assert.equal(res.reason, 'notfound', 'sonda classifica como 404');
  }
  assert.equal(res.premium, false, 'não vira premium sem o modelo');
  // Fonte: o loader espelha o loadRPM (sonda + Box3 + mixer + Idle).
  // A sonda/parse/preparo vivem em loadPremiumModel/preparePremiumModel
  // (reaproveitados pela arena); loadPremium só instala no palco.
  const src = fnSrc('loadPremium');
  const mod = fnSrc('loadPremiumModel');
  const prep = fnSrc('preparePremiumModel');
  assert.match(src, /loadPremiumModel/, 'loadPremium carrega pelo loadPremiumModel');
  assert.match(mod, /rpmProbe/, 'loadPremiumModel usa a sonda rpmProbe');
  assert.match(prep, /new THREE\.Box3/, 'preparePremiumModel centraliza por Box3');
  assert.match(prep, /updateMatrixWorld/, 'preparePremiumModel atualiza as matrizes dos ossos antes do Box3 (box errado sem isto)');
  assert.match(src, /AnimationMixer/, 'loadPremium cria o AnimationMixer');
  assert.match(src, /idle/i, 'loadPremium toca o clip Idle');
  assert.match(src, /attachPremiumGear/, 'loadPremium prende as armas');
  assert.match(src, /loadPremiumGear/, 'loadPremium tenta as armas KayKit vendadas');
  // Fonte: escala UNIFORME (não normalizar pela altura do Box3 — o
  // chapéu do mago encolheria o mago) + trava anti-branco (sem mapa, a
  // cor cai para roxo escuro em vez de branco).
  assert.match(prep, /PREMIUM_SCALE/, 'preparePremiumModel usa a escala uniforme PREMIUM_SCALE');
  assert.doesNotMatch(prep, /2\.1\/Math\.max/, 'preparePremiumModel NÃO normaliza pela altura do Box3');
  assert.match(prep, /#241631/, 'preparePremiumModel: material sem mapa cai para roxo escuro (nunca branco)');
  // Fonte: as armas KayKit são buscadas por sonda e clonadas para cada mão.
  const gear = fnSrc('loadPremiumGearFor');
  assert.match(gear, /rpmProbe/, 'loadPremiumGearFor sonda as armas vendadas');
  assert.match(gear, /clone\(true\)/, 'loadPremiumGearFor clona a arma para cada mão');
  assert.match(gear, /PREMIUM_GEAR_BUFS/, 'loadPremiumGearFor tem cache por arquivo');
  assert.match(fnSrc('loadPremiumGear'), /loadPremiumGearFor/, 'loadPremiumGear delega para o loader genérico');
  // Fonte: refreshStage tenta o premium ANTES do RPM.
  const rs = fnSrc('refreshStage');
  assert.ok(rs.indexOf('loadPremium') !== -1 && rs.indexOf('loadPremium') < rs.indexOf('rpmStageUrls'), 'refreshStage tenta o premium antes do RPM');
  // Fonte: no premium (qualquer classe), a arma em exposição some (já está na mão).
  assert.match(code, /if\(cls&&!C3D\.premium&&C3D\.mode!=='battle'\)/, 'arma em exposição some em qualquer classe premium e na batalha');
  // Fonte: nada de raça no palco — sem PREMIUM_RACE, sem applyRaceTo*.
  // (Os nomes só aparecem em comentários "REMOVIDO" — o que não pode
  // existir é definição ou uso.)
  assert.doesNotMatch(code, /const PREMIUM_RACE|PREMIUM_RACE\[|applyRaceTo\w+\(/, 'nenhuma definição ou uso de tint/acessório de raça');
  assert.equal(typeof applyRaceToPremium, 'undefined', 'applyRaceToPremium não existe');
});

// ---------- 4. Batalhas 3D na Arena (Frente 1) ----------
// Só visual no cliente + eventos estruturados no servidor, ao lado do
// log (que continua sendo a fonte de verdade). Nenhum cálculo de batalha
// muda aqui: arena.test.js/classes.test.js continuam donos das regras.
// O replay usa os eventos; sem eles (batalha criada antes da Frente 1),
// o cliente recai para o parse do log.
const T0B = Date.UTC(2026, 11, 7, 15, 0, 0);
const rngMidB = () => 0.5;
const mkB = (cls = 'guerreiro', level = 5) => {
  const S = E.newState(T0B);
  E.run(S, { a: 'create', name: 'Jin', avatar: {} }, T0B);
  S.level = level;
  E.run(S, { a: 'chooseClass', cls }, T0B);
  return S;
};

test('battle3d: arenaStartBattle cria events:[] e arenaBattleView expõe os eventos', () => {
  const S = mkB();
  E.run(S, { a: 'arenaStart', vs: 'bot:vulto', selfUid: 'uid-a' }, T0B, rngMidB);
  const b = S.arena.battle;
  assert.ok(b && b.status === 'active');
  assert.deepEqual(b.events, [], 'batalha nova: nenhum golpe ainda');
  const v = E.arenaBattleView(b, 'uid-a');
  assert.deepEqual(v.events, [], 'a visão do servidor expõe events');
  assert.equal(v.myCls, 'guerreiro');
  assert.equal(v.vsCls, 'assassino', 'Vulto é assassino');
});

test('battle3d: arenaTurn registra 1 evento estruturado por golpe (jogador + resposta do bot)', () => {
  const S = mkB();
  E.run(S, { a: 'arenaStart', vs: 'bot:vulto', selfUid: 'uid-a' }, T0B, rngMidB);
  E.run(S, { a: 'arenaTurn', skillId: 'basic', selfUid: 'uid-a' }, T0B, rngMidB);
  const b = S.arena.battle;
  assert.equal(b.events.length, 2, 'golpe do jogador + resposta do bot');
  const [me, foe] = b.events;
  assert.deepEqual(Object.keys(me).sort(), ['actor', 'crit', 'dmg', 'heal', 'round', 'skillId', 'skillName']);
  assert.equal(me.round, 1); assert.equal(me.actor, 'a'); assert.equal(me.skillId, 'basic'); assert.equal(me.skillName, ''); assert.ok(me.dmg > 0); assert.equal(me.heal, 0);
  assert.equal(foe.actor, 'b'); assert.ok(foe.dmg > 0);
  assert.equal(b.log.length, 3, 'log: início + 2 golpes (o log continua sendo a fonte de verdade)');
  const v = E.arenaBattleView(b, 'uid-a');
  assert.equal(v.events.length, 2, 'a visão do servidor expõe os eventos');
  assert.deepEqual(v.events[0], me);
});

test('battle3d: arenaTurn com habilidade registra skillId/skillName no evento', () => {
  const S = mkB();
  E.run(S, { a: 'arenaStart', vs: 'bot:vulto', selfUid: 'uid-a' }, T0B, rngMidB);
  E.run(S, { a: 'arenaTurn', skillId: 'golpe_devastador', selfUid: 'uid-a' }, T0B, rngMidB);
  const ev = S.arena.battle.events[0];
  assert.equal(ev.skillId, 'golpe_devastador');
  assert.equal(ev.skillName, 'Golpe Devastador');
  assert.ok(ev.dmg > 0);
});

test('battle3d: autoBattle devolve events (1 por golpe) e o relatório guarda eventos + classes', () => {
  const S = mkB(), Df = mkB('mago', 5);
  const b = E.autoBattle(S, Df, T0B, rngMidB);
  assert.ok(Array.isArray(b.events) && b.events.length > 0);
  const strikes = b.log.filter(l => l.startsWith('Rodada'));
  assert.equal(b.events.length, strikes.length, '1 evento por linha de golpe do log');
  for (const e of b.events) {
    assert.ok(e.round >= 1 && e.round <= 12);
    assert.ok(e.actor === 'att' || e.actor === 'def');
    assert.equal(typeof e.skillId, 'string');
    assert.ok(e.dmg >= 1);
  }
  // relatório da luta automática
  const S2 = mkB();
  E.run(S2, { a: 'arenaFight', vs: 'bot:rocha' }, T0B, rngMidB);
  const last = S2.arena.lastBattle;
  assert.ok(last && Array.isArray(last.events) && last.events.length > 0);
  assert.equal(last.attCls, 'guerreiro');
  assert.equal(last.defCls, 'guardiao', 'Rocha é guardião');
});

test('battle3d: fim da batalha manual guarda os eventos no lastBattle', () => {
  const S = mkB('guerreiro', 20);
  Object.assign(S.stats, { FOR: 30, INT: 20, AGI: 20, RES: 20, VIT: 25, DIS: 20 });
  E.run(S, { a: 'arenaStart', vs: 'bot:rocha', selfUid: 'uid-a' }, T0B, rngMidB);
  let guard = 0;
  while (S.arena.battle && guard++ < 20) E.run(S, { a: 'arenaTurn', skillId: 'basic', selfUid: 'uid-a' }, T0B + guard * 1000, rngMidB);
  assert.equal(S.arena.battle, null);
  assert.ok(S.arena.lastBattle && S.arena.lastBattle.events.length > 0, 'lastBattle manual guarda os eventos');
  assert.equal(S.arena.lastBattle.mode, 'manual');
});

test('battle3d: arenaBattleView de batalha antiga (sem events) devolve events:[]', () => {
  const fake = { id: 'b-old', aUid: 'uid-a', bUid: 'uid-b', aName: 'A', bName: 'B', aCls: 'guerreiro', bCls: 'mago', aLevel: 1, bLevel: 1, aHp: 10, bHp: 10, aMaxHp: 100, bMaxHp: 100, turnUid: 'uid-a', round: 1, log: ['Turno 1: A atacou e causou 5 de dano.'], expiresAt: 1, status: 'active', winner: null, startedAt: 1 };
  assert.deepEqual(E.arenaBattleView(fake, 'uid-a').events, []);
});

test('battle3d: premiumUrlFor vale para as 5 classes e evoluções', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const ctx = makeCtx(base, {});
  await ctx.run(bootPremiumCtx());
  const res = await ctx.runMore(`;(async()=>{
    const o={};
    for(const c of ['assassino','guerreiro','mago','paladino','guardiao'])o[c]=premiumUrlFor(c);
    o.berserker=premiumUrlFor('berserker');
    o.feiticeiro=premiumUrlFor('feiticeiro');
    o.templario=premiumUrlFor('templario');
    o.inexistente=premiumUrlFor('arqueiro');
    o.vazio=premiumUrlFor('');
    return o;
  })()`);
  assert.equal(res.assassino, '/vendor/characters/rogue_hooded.glb');
  assert.equal(res.guerreiro, '/vendor/characters/barbarian.glb');
  assert.equal(res.mago, '/vendor/characters/mage.glb');
  assert.equal(res.paladino, '/vendor/characters/knight.glb');
  assert.equal(res.guardiao, '/vendor/characters/guardian.glb');
  assert.equal(res.berserker, '/vendor/characters/barbarian.glb', 'evolução usa o modelo da classe-base');
  assert.equal(res.feiticeiro, '/vendor/characters/mage.glb');
  assert.equal(res.templario, '/vendor/characters/knight.glb');
  assert.equal(res.inexistente, '', 'classe inexistente, sem modelo');
  assert.equal(res.vazio, '', 'sem classe, sem modelo');
});

test('battle3d: pickAttackClip escolhe o ataque da classe a partir dos clips reais', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const ctx = makeCtx(base, {});
  await ctx.run(bootPremiumCtx());
  const res = await ctx.runMore(`;(async()=>{
    const o={};
    for(const [cls,m] of Object.entries(META.premium.models))o[cls]=pickAttackClip(m.clips.map(n=>({name:n})));
    o.semClip=pickAttackClip([]);
    o.soIdle=pickAttackClip([{name:'Idle'}]);
    return o;
  })()`);
  assert.equal(res.assassino, 'Dualwield_Melee_Attack_Chop');
  assert.equal(res.guerreiro, '2H_Melee_Attack_Chop');
  assert.equal(res.mago, 'Spellcast_Shoot');
  assert.equal(res.paladino, '1H_Melee_Attack_Chop');
  assert.equal(res.guardiao, '1H_Melee_Attack_Chop');
  assert.equal(res.semClip, 'Idle', 'sem clip, cai para o Idle');
  assert.equal(res.soIdle, 'Idle');
});

test('battle3d: battleClipFor alterna Hit/Death e Block só onde existe', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const ctx = makeCtx(base, {});
  await ctx.run(bootPremiumCtx());
  const res = await ctx.runMore(`;(async()=>{
    const clips=['Idle','Dualwield_Melee_Attack_Chop','Hit_A','Hit_B','Death_A','Death_B','Dodge_Left'].map(n=>({name:n,duration:0.5}));
    const mageClips=['Idle','Spellcast_Shoot','Hit_A','Death_A'].map(n=>({name:n,duration:0.5}));
    const knightClips=['Idle','1H_Melee_Attack_Chop','Block','Hit_A','Death_A'].map(n=>({name:n,duration:0.5}));
    const o={};
    const f={clips};
    o.attack=battleClipFor(f,'attack');
    o.hit1=battleClipFor(f,'hit'); o.hit2=battleClipFor(f,'hit'); o.hit3=battleClipFor(f,'hit');
    o.death1=battleClipFor(f,'death'); o.death2=battleClipFor(f,'death');
    o.blockKnight=battleClipFor({clips:knightClips},'block');
    o.blockMage=battleClipFor({clips:mageClips},'block');
    o.blockRogue=battleClipFor(f,'block');
    o.idle=battleClipFor(f,'idle');
    o.semFighter=battleClipFor(null,'attack');
    return o;
  })()`);
  assert.equal(res.attack, 'Dualwield_Melee_Attack_Chop');
  assert.equal(res.hit1, 'Hit_A'); assert.equal(res.hit2, 'Hit_B'); assert.equal(res.hit3, 'Hit_A', 'Hit alterna A/B');
  assert.equal(res.death1, 'Death_A'); assert.equal(res.death2, 'Death_B', 'Death alterna A/B');
  assert.equal(res.blockKnight, 'Block', 'paladino/guardião bloqueiam');
  assert.equal(res.blockMage, null, 'mago não tem Block nem Dodge: defesa não anima');
  assert.equal(res.blockRogue, 'Dodge_Left', 'assassino sem Block esquiva');
  assert.equal(res.idle, 'Idle');
  assert.equal(res.semFighter, null);
});

test('battle3d: parseBattleLog lê golpes do log manual e automático e ignora o resto', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const ctx = makeCtx(base, {});
  await ctx.run(bootPremiumCtx());
  const res = JSON.parse(JSON.stringify(await ctx.runMore(`;(async()=>{
    const manual=[
      'A batalha começou: Viper vs Gideão.',
      'Turno 1: Viper atacou e causou 12 de dano.',
      'Turno 1: Gideão usou Golpe Sombrio e causou 30 de dano (CRÍTICO!) · Vantagem de classe (+15%).',
      'Turno 2: Viper usou Lâmina Mortal e causou 40 de dano · recuperou 15 de vida.',
      'Viper desconectou. A batalha fica salva — após 120s sem retorno, a IA assume o turno dele.',
      'Turno 2: Gideão atacou e causou 8 de dano.',
      'Turno 3: Estranho atacou e causou 99 de dano.',
    ];
    const auto=[
      'Batalha automática: Viper (Equilibrada) vs Rocha (Equilibrada).',
      'Rodada 1 — Viper atacou: 25 de dano.',
      'Rodada 1 — Rocha usou Golpe Devastador: 40 de dano (CRÍTICO) · +10 de vida.',
      'Vitória por vantagem ao fim dos 12 turnos.',
    ];
    return {manual:parseBattleLog(manual,'Viper','Gideão'),auto:parseBattleLog(auto,'Viper','Rocha'),vazio:parseBattleLog([],'Viper','Rocha')};
  })()`)));
  assert.equal(res.manual.length, 4, 'só os 4 golpes; início, desconexão e nome estranho fora');
  assert.deepEqual(res.manual[0], { round: 1, side: 'me', skillId: '', skillName: '', dmg: 12, heal: 0, crit: false });
  assert.deepEqual(res.manual[1], { round: 1, side: 'foe', skillId: '', skillName: 'Golpe Sombrio', dmg: 30, heal: 0, crit: true });
  assert.deepEqual(res.manual[2], { round: 2, side: 'me', skillId: '', skillName: 'Lâmina Mortal', dmg: 40, heal: 15, crit: false });
  assert.deepEqual(res.manual[3], { round: 2, side: 'foe', skillId: '', skillName: '', dmg: 8, heal: 0, crit: false });
  assert.equal(res.auto.length, 2);
  assert.deepEqual(res.auto[0], { round: 1, side: 'me', skillId: '', skillName: '', dmg: 25, heal: 0, crit: false });
  assert.deepEqual(res.auto[1], { round: 1, side: 'foe', skillId: '', skillName: 'Golpe Devastador', dmg: 40, heal: 10, crit: true });
  assert.deepEqual(res.vazio, []);
});

test('battle3d: battleEventsFor mapeia eventos estruturados (a/b, att/def) e recai para o log', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const ctx = makeCtx(base, {});
  await ctx.run(bootPremiumCtx());
  const res = JSON.parse(JSON.stringify(await ctx.runMore(`;(async()=>{
    const evs=[{round:1,actor:'a',skillId:'basic',skillName:'',dmg:10,heal:0,crit:false},{round:1,actor:'b',skillId:'golpe_devastador',skillName:'Golpe Devastador',dmg:20,heal:0,crit:true}];
    const autoEvs=[{round:2,actor:'att',skillId:'basic',skillName:'',dmg:5,heal:0,crit:false},{round:2,actor:'def',skillId:'basic',skillName:'',dmg:7,heal:3,crit:false}];
    const o={};
    o.meA=battleEventsFor({meA:true,events:evs,log:[]});
    o.meB=battleEventsFor({meA:false,events:evs,log:[]});
    o.auto=battleEventsFor({meA:true,events:autoEvs,log:[]});
    o.fallback=battleEventsFor({meA:true,events:[],log:['Turno 1: Viper atacou e causou 12 de dano.'],myName:'Viper',foeName:'Rocha'});
    o.nada=battleEventsFor(null);
    return o;
  })()`)));
  assert.deepEqual(res.meA.map(e => e.side), ['me', 'foe']);
  assert.deepEqual(res.meB.map(e => e.side), ['foe', 'me'], 'lado b: a/b inverte');
  assert.deepEqual(res.auto.map(e => e.side), ['me', 'foe']);
  assert.equal(res.auto[1].heal, 3);
  assert.equal(res.fallback.length, 1, 'sem eventos estruturados, o log é parseado');
  assert.deepEqual(res.nada, []);
});

test('battle3d: battleViewFor3D normaliza a batalha ativa e o relatório automático', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const ctx = makeCtx(base, {});
  await ctx.run(bootPremiumCtx());
  const res = await ctx.runMore(`;(async()=>{
    const o={};
    ST={_uid:'uid-a',name:'Viper',level:5,arena:{battle:{id:'b-1',status:'active',aUid:'uid-a',bUid:'uid-b',aName:'Viper',bName:'Gideão',aCls:'assassino',bCls:'guerreiro',aMaxHp:200,bMaxHp:180,events:[{round:1,actor:'a',skillId:'basic',skillName:'',dmg:12,heal:0,crit:false}],log:['Turno 1: Viper atacou e causou 12 de dano.']},lastBattle:null}};
    BATTLE=null;
    o.ativa=battleViewFor3D();
    ST.arena.battle=null;
    ST.arena.lastBattle={id:'auto-1',mode:'auto',name:'Rocha',attCls:'assassino',defCls:'guardiao',attMaxHp:200,defMaxHp:180,events:[{round:1,actor:'att',skillId:'basic',skillName:'',dmg:10,heal:0,crit:false}],log:['Rodada 1 — Viper atacou: 10 de dano.']};
    o.auto=battleViewFor3D();
    ST.arena.lastBattle=null;
    o.nada=battleViewFor3D();
    return o;
  })()`);
  assert.equal(res.ativa.kind, 'manual');
  assert.equal(res.ativa.myCls, 'assassino');
  assert.equal(res.ativa.foeCls, 'guerreiro');
  assert.equal(res.ativa.events.length, 1);
  assert.equal(res.auto.kind, 'auto');
  assert.equal(res.auto.myCls, 'assassino');
  assert.equal(res.auto.foeCls, 'guardiao');
  assert.equal(res.nada, null);
});

test('battle3d: playBattleClip valida o clip, toca uma vez e volta ao Idle; morte fica caída', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const ctx = makeCtx(base, {});
  await ctx.run(bootPremiumCtx());
  const res = await ctx.runMore(`;(async()=>{
    const o={};
    const clips=['Idle','Dualwield_Melee_Attack_Slice','Hit_A','Hit_B','Death_A'].map(n=>({name:n,duration:0.4}));
    const mkF=()=>({model:new THREE.Group(),mixer:new THREE.AnimationMixer(new THREE.Group()),clips,gearParts:[],idleTimer:0});
    C3D.battle={id:'b-1',me:mkF(),foe:mkF()};
    const m=C3D.battle.me.mixer;
    o.ok=playBattleClip('me','Dualwield_Melee_Attack_Slice');
    o.played=m.played.slice();
    o.loop=m.lastAction?m.lastAction.loop:null;
    o.clamped=m.lastAction?m.lastAction.clamped:null;
    o.invalido=playBattleClip('me','GolpeInexistente');
    o.semMixer=(C3D.battle.foe.mixer=null,playBattleClip('foe','Hit_A'));
    o.semLado=playBattleClip('ninguem','Hit_A');
    const mf=C3D.battle.foe;
    mf.mixer=new THREE.AnimationMixer(new THREE.Group());
    o.morte=playBattleClip('foe','Death_A',true);
    o.mortePlayed=mf.mixer.played.slice();
    await new Promise(r=>setTimeout(r,600));
    o.depois=m.played.slice();
    o.morteDepois=mf.mixer.played.slice();
    return o;
  })()`);
  assert.equal(res.ok, true, 'clip válido toca');
  assert.ok(res.played.includes('Dualwield_Melee_Attack_Slice'), 'o golpe foi disparado');
  assert.equal(res.loop, 2200, 'golpe em LoopOnce (não repete)');
  assert.equal(res.clamped, true, 'clampWhenFinished no golpe');
  assert.equal(res.invalido, false, 'clip inexistente não quebra nem toca');
  assert.equal(res.semMixer, false, 'sem mixer, sem golpe');
  assert.equal(res.semLado, false, 'lado inexistente, sem golpe');
  assert.equal(res.morte, true, 'morte toca');
  assert.ok(res.mortePlayed.includes('Death_A'));
  assert.ok(res.depois.includes('Idle'), 'depois do golpe, volta ao Idle');
  assert.ok(!res.morteDepois.includes('Idle'), 'morto fica caído, sem voltar ao Idle');
});

test('battle3d: placeBattleFighter põe os lutadores em ±0,9 virados um para o outro', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const ctx = makeCtx(base, {});
  await ctx.run(bootPremiumCtx());
  const res = await ctx.runMore(`;(async()=>{
    const o={};
    const a=placeBattleFighter(new THREE.Group(),'me');
    const b=placeBattleFighter(new THREE.Group(),'foe');
    o.ax=a.position.x; o.ar=a.rotation.y;
    o.bx=b.position.x; o.br=b.rotation.y;
    o.nulo=placeBattleFighter(null,'me');
    return o;
  })()`);
  assert.equal(res.ax, -0.9);
  assert.equal(res.bx, 0.9);
  assert.ok(Math.abs(res.ar - Math.PI / 2) < 1e-9, 'eu olho para a direita (+X)');
  assert.ok(Math.abs(res.br + Math.PI / 2) < 1e-9, 'adversário olha para a esquerda (−X)');
  assert.equal(res.nulo, null);
});

test('battle3d: render mantém o 3D vivo na Arena com batalha e vArena tem o palco', async (t) => {
  const r = fnSrc('render');
  assert.match(r, /battleViewFor3D/, 'render consulta a batalha para o palco 3D');
  assert.match(r, /maybeInitBattle3D/, 'render inicia o palco da batalha na Arena');
  assert.match(r, /stop3D/, 'render continua parando o 3D fora do Perfil/Arena');
  assert.match(code, /id="battle3d"/, 'vArena tem o palco da batalha (id battle3d)');
  assert.match(html, /\.bhp\{/, 'CSS do HP por cima do canvas');
  const a = fnSrc('animate3D');
  assert.match(a, /C3D\.battle/, 'animate3D atualiza os mixers da batalha');
  assert.match(a, /mode!=='battle'/, 'animate3D não balança nem gira os lutadores');
  assert.match(fnSrc('stop3D'), /clearBattleFighters/, 'stop3D limpa os lutadores da batalha');
  assert.match(fnSrc('refreshBattle3D'), /loadBattleFighter/, 'refreshBattle3D carrega um modelo por classe');
  assert.match(fnSrc('refreshBattle3D'), /applyStageCamera/, 'refreshBattle3D afasta a câmera (z 5,4)');
  assert.match(code, /BATTLE3D_CAM_Z=5\.4/, 'câmera da batalha afastada');
  assert.match(fnSrc('maybeInitBattle3D'), /init3D\(holder,'battle'\)/, 'palco da batalha inicia com o modo battle');
  assert.match(fnSrc('loadBattleFighter'), /premiumUrlFor/, 'lutador carrega o modelo da classe dele');
  assert.match(fnSrc('loadBattleFighter'), /premiumGearPieces\(gv,cls\)/, 'jogador usa a arma equipada; adversário, o padrão da classe');
  assert.match(fnSrc('refreshBattle3D'), /updateStageFX/, 'batalha reaproveita o cenário e o anel do palco');
  assert.match(fnSrc('loadPremiumModel'), /preparePremiumModel/, 'o preparo do modelo é o mesmo do palco');
});

// ---------- 5. Equipamento visível no modelo 3D (Frente 3) ----------
// Escudo/muralha no slot armadura, recolor por raridade, re-attach ao
// vivo sem reload e tint dos 6 slots por classe (tint vs overlay).

test('frente3: PREMIUM_CFG.gear mapeia os 10 escudos/muralhas e gearVisual os devolve no slot armadura', () => {
  const p = E.D.PREMIUM_CFG;
  for (const id of ['esc_couro', 'esc_aco', 'esc_runico', 'esc_lendario', 'esc_monarca']) {
    assert.deepEqual(p.gear[id], { file: 'gear/shield_round.glb', attach: 'handL', side: 'left', scale: 1 }, id + ': escudo redondo na mão esquerda');
  }
  for (const id of ['mur_couro', 'mur_ferro', 'mur_runica', 'mur_lendaria', 'mur_monarca']) {
    assert.deepEqual(p.gear[id], { file: 'gear/shield_square.glb', attach: 'handL', side: 'left', scale: 1 }, id + ': muralha quadrada na mão esquerda');
  }
  const T0 = Date.UTC(2026, 11, 7, 15, 0, 0);
  const S = E.newState(T0);
  S.equip = { frame: '', aura: '', gear: { armadura: 'esc_monarca' } };
  const gv = E.gearVisual(S);
  assert.equal(gv.find(g => g.slot === 'armadura').model.file, 'gear/shield_round.glb', 'escudo do Monarca tem modelo');
  assert.equal(gv.find(g => g.slot === 'armadura').item.rar, 4, 'escudo do Monarca é lendário');
  assert.equal(gv.find(g => g.slot === 'arma').model, null, 'paladino com escudo continua sem arma no gearVisual');
  const S2 = E.newState(T0);
  S2.equip = { frame: '', aura: '', gear: { armadura: 'mur_monarca' } };
  assert.equal(E.gearVisual(S2).find(g => g.slot === 'armadura').model.file, 'gear/shield_square.glb', 'muralha do Monarca tem modelo');
  const S3 = E.newState(T0);
  S3.equip = { frame: '', aura: '', gear: { armadura: 'arm_lendaria' } };
  assert.equal(E.gearVisual(S3).find(g => g.slot === 'armadura').model, null, 'armadura de guerreiro continua sem GLB (só tint no corpo)');
});

// Modelo falso com os NÓS REAIS dos GLBs KayKit (medidos em 2026-12-06):
// <Prefixo>_Body/ArmLeft/ArmRight/LegLeft/LegRight/Head(+Hooded) + elmo
// separado só em Knight/Mage/Barbarian. UM material compartilhado por
// todas as partes, como o atlas único do GLB real.
function fakeKayKitHarness() {
  return `;(async()=>{
    function fakeKayKit(prefix){
      const g=new THREE.Group();
      const mat=new THREE.MeshStandardMaterial({name:prefix+'_texture',color:'#ffffff'});
      const mk=n=>{const m=new THREE.Mesh(new THREE.BoxGeometry(.2,.4,.15),mat);m.name=n;g.add(m);return m};
      const parts={};
      parts.body=mk(prefix+'_Body');
      parts.armL=mk(prefix+'_ArmLeft');parts.armR=mk(prefix+'_ArmRight');
      parts.legL=mk(prefix+'_LegLeft');parts.legR=mk(prefix+'_LegRight');
      parts.head=mk(prefix==='Rogue'?'Rogue_Head_Hooded':prefix+'_Head');
      if(prefix==='Knight')parts.hat=mk('Knight_Helmet');
      if(prefix==='Mage')parts.hat=mk('Mage_Hat');
      if(prefix==='Barbarian')parts.hat=mk('Barbarian_Hat');
      const head=new THREE.Group();head.name='head';g.add(head);
      const chest=new THREE.Group();chest.name='chest';g.add(chest);
      const handL=new THREE.Group();handL.name='handslotl';g.add(handL);
      const handR=new THREE.Group();handR.name='handslotr';g.add(handR);
      return {model:g,parts,mat,head,chest,handL,handR};
    }
    globalThis.__k={fakeKayKit};
  })()`;
}

const GV_FULL = [
  { slot: 'arma', label: 'Arma', item: { id: 'adg_monarca', n: 'Adaga do Monarca', rar: 4, color: '#f59e0b' }, model: { file: 'gear/dagger.glb', attach: 'hand', side: 'both', scale: 1 } },
  { slot: 'armadura', label: 'Peitoral', item: { id: 'arm_lendaria', n: 'Armadura Lendária', rar: 4, color: '#f59e0b' }, model: null },
  { slot: 'elmo', label: 'Cabeça', item: { id: 'elmo_monarca', n: 'Elmo do Monarca', rar: 4, color: '#f59e0b' }, model: null },
  { slot: 'luvas', label: 'Acessório 1', item: { id: 'luvas_monarca', n: 'Luvas do Monarca', rar: 4, color: '#f59e0b' }, model: null },
  { slot: 'botas', label: 'Pernas', item: { id: 'botas_monarca', n: 'Botas do Monarca', rar: 4, color: '#f59e0b' }, model: null },
  { slot: 'acessorio', label: 'Acessório 2', item: { id: 'anel_monarca', n: 'Anel do Monarca', rar: 4, color: '#f59e0b' }, model: null },
];

test('frente3: premiumGearPieces soma o escudo equipado e mantém a espada padrão na mão direita', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const ctx = makeCtx(base, {});
  await ctx.run(bootPremiumCtx());
  const res = await ctx.runMore(`;(async()=>{
    const o={};
    const files=ps=>ps.map(p=>p.file);
    // Paladino com o Escudo de Couro equipado: escudo na esquerda +
    // espada padrão na direita (antes o escudo era ignorado).
    CRE.clsIntent='paladino';
    const gvEsc=[{slot:'armadura',label:'Peitoral',item:{id:'esc_couro',n:'Escudo de Couro',rar:0,color:'#9aa3b2'},model:{file:'gear/shield_round.glb',attach:'handL',side:'left',scale:1}}];
    o.paladino=premiumGearPieces(gvEsc);
    o.paladinoFiles=files(o.paladino);
    o.escudoRar=o.paladino.find(p=>/shield/.test(p.file)).rar;
    o.espadaSemRar=o.paladino.find(p=>/sword/.test(p.file)).rar===undefined;
    // Guardião com a Muralha de Ferro: escudo quadrado + espada padrão.
    CRE.clsIntent='guardiao';
    const gvMur=[{slot:'armadura',label:'Peitoral',item:{id:'mur_ferro',n:'Muralha de Ferro',rar:1,color:'#4ade80'},model:{file:'gear/shield_square.glb',attach:'handL',side:'left',scale:1}}];
    o.guardiaoFiles=files(premiumGearPieces(gvMur));
    // Guerreiro com a Espada do Monarca: só a espada (o machado padrão
    // não duplica a mão já ocupada).
    CRE.clsIntent='guerreiro';
    const gvEsp=[{slot:'arma',label:'Arma',item:{id:'esp_monarca',n:'Espada do Monarca',rar:4,color:'#f59e0b'},model:{file:'gear/sword_2handed.glb',attach:'handR',side:'right',scale:0.75}}];
    o.guerreiroFiles=files(premiumGearPieces(gvEsp));
    o.guerreiroRar=premiumGearPieces(gvEsp)[0].rar;
    // Assassino com adaga: uma peça 'both', sem duplicar o padrão.
    CRE.clsIntent='assassino';
    const gvAdg=[{slot:'arma',label:'Arma',item:{id:'adg_couro',n:'Adaga de Couro',rar:0,color:'#9aa3b2'},model:{file:'gear/dagger.glb',attach:'hand',side:'both',scale:1}}];
    o.assassinoFiles=files(premiumGearPieces(gvAdg));
    // Sem nada equipado, o padrão continua como antes.
    CRE.clsIntent='paladino';
    o.paladinoPadrao=files(premiumGearPieces([]));
    return o;
  })()`);
  // (arrays/objetos vindos do vm têm outro protótipo — comparar por string.)
  assert.equal(res.paladinoFiles.join('|'), 'gear/shield_round.glb|gear/sword_1handed.glb', 'paladino com escudo: escudo + espada padrão');
  assert.equal(res.escudoRar, 0, 'a raridade viaja junto da peça (recolor)');
  assert.equal(res.espadaSemRar, true, 'a espada padrão não tem raridade (sem recolor)');
  assert.equal(res.guardiaoFiles.join('|'), 'gear/shield_square.glb|gear/sword_1handed.glb', 'guardião com muralha: escudo quadrado + espada padrão');
  assert.equal(res.guerreiroFiles.join('|'), 'gear/sword_2handed.glb', 'guerreiro com espada equipada: sem o machado padrão');
  assert.equal(res.guerreiroRar, 4, 'espada do Monarca leva rar 4');
  assert.equal(res.assassinoFiles.join('|'), 'gear/dagger.glb', 'assassino com adaga: sem duplicar o padrão');
  assert.equal(res.paladinoPadrao.join('|'), 'gear/sword_1handed.glb|gear/shield_round.glb', 'paladino sem nada: padrão intacto');
});

test('frente3: recolor do gear por raridade — cor clara + emissivo forte, material clonado por mão', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const ctx = makeCtx(base, {});
  await ctx.run(bootPremiumCtx());
  const res = await ctx.runMore(`;(async()=>{
    const o={};
    // Comum: cor clara da raridade + emissivo fraco.
    const m0=new THREE.MeshStandardMaterial({color:'#c8ccd4'});
    tintGearMaterial(m0,0);
    o.comum={c:m0.color.getHexString(),e:m0.emissive.getHexString(),i:m0.emissiveIntensity};
    // Raro: emissivo intermediário.
    const m2=new THREE.MeshStandardMaterial({color:'#c8ccd4'});
    tintGearMaterial(m2,2);
    o.raro={c:m2.color.getHexString(),e:m2.emissive.getHexString(),i:m2.emissiveIntensity};
    // Lendário: cor clara + emissivo mais forte.
    const m4=new THREE.MeshStandardMaterial({color:'#c8ccd4'});
    tintGearMaterial(m4,4);
    o.lendario={c:m4.color.getHexString(),e:m4.emissive.getHexString(),i:m4.emissiveIntensity};
    // Sem raridade, nada muda.
    const mN=new THREE.MeshStandardMaterial({color:'#c8ccd4'});
    tintGearMaterial(mN,null);
    o.semRar={c:mN.color.getHexString(),e:mN.emissive.getHexString(),i:mN.emissiveIntensity};
    // tintGearClone: cada mesh ganha o SEU clone — o material
    // compartilhado (atlas) fica intacto e as mãos não se tingem juntas.
    const shared=new THREE.MeshStandardMaterial({color:'#ffffff'});
    const g=new THREE.Group();
    const a=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),shared);g.add(a);
    const b=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),shared);g.add(b);
    tintGearClone(g,4);
    o.cloneA=a.material!==shared;o.cloneB=b.material!==shared;
    o.clonesDiferentes=a.material!==b.material;
    o.sharedIntacto=shared.emissive.getHexString()==='000000'&&shared.color.getHexString()==='ffffff';
    o.cloneEm=a.material.emissive.getHexString();
    // attachPremiumGear aplica o recolor na adaga procedural.
    C3D.group=globalThis.__t.fakePremium();C3D.premium=true;
    const gv=[{slot:'arma',label:'Arma',item:{id:'adg_monarca',n:'Adaga do Monarca',rar:4,color:'#f59e0b'},model:{file:'gear/dagger.glb',attach:'hand',side:'both',scale:1}}];
    attachPremiumGear(gv);
    const handL=C3D.group.getObjectByName('mixamorig:LeftHand');
    let em='',it=0;handL.children[0].traverse(m=>{if(m.material&&m.material.emissive){em=m.material.emissive.getHexString();it=m.material.emissiveIntensity}});
    o.adaga={em,it};
    return o;
  })()`);
  assert.equal(res.comum.c, 'cdd1d9', 'comum: cor clara');
  assert.equal(res.comum.e, '9aa3b2', 'comum: emissivo da raridade');
  assert.ok(Math.abs(res.comum.i - 0.3) < 1e-9, 'comum: emissivo 0,3');
  assert.equal(res.raro.c, '9dcfff', 'raro: cor clara');
  assert.equal(res.raro.e, '3b9eff', 'raro: emissivo da raridade');
  assert.ok(Math.abs(res.raro.i - 0.9) < 1e-9, 'raro: emissivo 0,9');
  assert.equal(res.lendario.c, 'facf85', 'lendário: cor clara');
  assert.equal(res.lendario.e, 'f59e0b', 'lendário: emissivo da raridade');
  assert.ok(Math.abs(res.lendario.i - 1.5) < 1e-9, 'lendário: emissivo 1,5 (o canal que aparece sobre o aço escuro)');
  assert.equal(res.semRar.c, 'c8ccd4', 'sem raridade, a cor não muda');
  assert.equal(res.semRar.e, '000000', 'sem raridade, sem emissivo');
  assert.equal(res.semRar.i, 0, 'sem raridade, emissivo zerado');
  assert.equal(res.cloneA, true, 'mesh A ganha clone do material');
  assert.equal(res.cloneB, true, 'mesh B ganha clone do material');
  assert.equal(res.clonesDiferentes, true, 'as duas mãos não compartilham o material tingido');
  assert.equal(res.sharedIntacto, true, 'o material original (atlas) fica intacto');
  assert.equal(res.cloneEm, 'f59e0b', 'o clone leva o emissivo da raridade');
  assert.equal(res.adaga.em, 'f59e0b', 'a adaga procedural equipada leva o emissivo Lendário');
  assert.equal(res.adaga.it, 1.5, 'a adaga procedural equipada leva a intensidade Lendária');
});

test('frente3: applyEquippedGear re-anexa ao vivo sem recarregar o modelo', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const ctx = makeCtx(base, {});
  await ctx.run(bootPremiumCtx());
  const res = await ctx.runMore(`;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    const o={};
    const g=globalThis.__t.fakePremium();
    C3D.group=g;C3D.premium=true;C3D.premiumUrl='/vendor/characters/rogue_hooded.glb';C3D.premiumFile='rogue_hooded.glb';
    CRE.clsIntent='assassino';
    const gvAdg=[{slot:'arma',label:'Arma',item:{id:'adg_couro',n:'Adaga de Couro',rar:0,color:'#9aa3b2'},model:{file:'gear/dagger.glb',attach:'hand',side:'both',scale:1}}];
    ST={calc:{gearVisual:gvAdg}};
    o.first=applyEquippedGear();
    o.groupSame=C3D.group===g;
    o.parts1=(C3D.gearParts||[]).length;
    o.sig1=C3D.gearSig;
    // Troca para a Lâmina do Sistema (rar 3): re-anexa, mesmo modelo.
    const gvLam=[{slot:'arma',label:'Arma',item:{id:'lam_sistema',n:'Lâmina do Sistema',rar:3,color:'#a855f7'},model:{file:'gear/dagger.glb',attach:'hand',side:'both',scale:1}}];
    ST={calc:{gearVisual:gvLam}};
    o.second=applyEquippedGear();
    o.groupStillSame=C3D.group===g;
    o.parts2=(C3D.gearParts||[]).length;
    o.sig2=C3D.gearSig;o.sigChanged=o.sig1!==o.sig2;
    const handL=g.getObjectByName('mixamorig:LeftHand');
    let em='';handL.children[0].traverse(m=>{if(m.material&&m.material.emissive)em=m.material.emissive.getHexString()});
    o.em=em;
    // Desequipar: volta o padrão da classe (2 adagas), sem reload.
    ST={calc:{gearVisual:[]}};
    o.third=applyEquippedGear();
    o.parts3=(C3D.gearParts||[]).length;
    // updateCharacter3D (gancho morto) delega para a atualização ao vivo.
    const g2=C3D.group;updateCharacter3D();o.hookSame=C3D.group===g2;
    // Sem modelo premium, nada acontece (não explode).
    C3D.premium=false;o.semPremium=applyEquippedGear();
    await wait(400); // deixa o loadPremiumGear assíncrono assentar
    o.partsAfterWait=(C3D.gearParts||[]).length;
    return o;
  })()`);
  assert.equal(res.first, true, 'aplica com modelo premium');
  assert.equal(res.groupSame, true, 'o modelo não é recarregado');
  assert.equal(res.parts1, 2, 'adaga nas duas mãos');
  assert.equal(res.second, true, 'reaplica na troca de arma');
  assert.equal(res.groupStillSame, true, 'a troca não recarrega o modelo');
  assert.equal(res.parts2, 2, 'adaga re-anexada nas duas mãos');
  assert.equal(res.sigChanged, true, 'a assinatura muda com a troca');
  assert.equal(res.em, 'a855f7', 'a adaga nova leva o emissivo Épico');
  assert.equal(res.third, true, 'desequipar reaplica');
  assert.equal(res.parts3, 2, 'sem arma, volta o padrão da classe');
  assert.equal(res.hookSame, true, 'updateCharacter3D não recarrega o modelo');
  assert.equal(res.semPremium, false, 'sem modelo premium, não aplica');
  assert.equal(res.partsAfterWait, 2, 'o loadPremiumGear assíncrono não derruba as peças');
});

test('frente3: applyEquippedTint tinge os 6 slots por classe — tint nas partes, overlay só onde não há mesh', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const ctx = makeCtx(base, {});
  await ctx.run(bootPremiumCtx());
  await ctx.runMore(fakeKayKitHarness());
  const res = await ctx.runMore(`;(async()=>{
    const o={};
    const gvFull=${JSON.stringify(GV_FULL)};
    const clsColor={assassino:'a855f7',guerreiro:'e5484d',mago:'3b82f6',paladino:'e6b422',guardiao:'2fbf71'};
    const cases=[
      {prefix:'Rogue',file:'rogue_hooded.glb',cls:'assassino',hat:null},
      {prefix:'Barbarian',file:'barbarian.glb',cls:'guerreiro',hat:'Barbarian_Hat'},
      {prefix:'Mage',file:'mage.glb',cls:'mago',hat:'Mage_Hat'},
      {prefix:'Knight',file:'knight.glb',cls:'paladino',hat:'Knight_Helmet'},
      {prefix:'Knight',file:'guardian.glb',cls:'guardiao',hat:'Knight_Helmet'},
    ];
    for(const c of cases){
      const k=globalThis.__k.fakeKayKit(c.prefix);
      C3D.group=k.model;C3D.premium=true;C3D.premiumFile=c.file;
      const ring=new THREE.Mesh(new THREE.TorusGeometry(.75,.03,8,48),new THREE.MeshStandardMaterial({color:'#a855f7',emissive:'#a855f7',emissiveIntensity:1}));
      C3D.fxRing=ring;
      CRE.clsIntent=c.cls;
      ST={calc:{gearVisual:gvFull}};
      applyEquippedTint();
      const r={};
      r.bodyCloned=k.parts.body.material!==k.mat;
      r.bodyColor=k.parts.body.material.color.getHexString();
      r.bodyEm=k.parts.body.material.emissive.getHexString();
      r.bodyEmInt=k.parts.body.material.emissiveIntensity;
      r.armsEm=k.parts.armL.material.emissive.getHexString();
      r.armsIndependent=k.parts.armL.material!==k.parts.armR.material;
      r.legsEm=k.parts.legL.material.emissive.getHexString();
      r.sharedIntact=k.mat.emissive.getHexString()==='000000';
      if(c.hat){r.hatEm=k.parts.hat.material.emissive.getHexString();r.hatCloned=k.parts.hat.material!==k.mat}
      else{r.hatEm=null;r.headUntouched=k.parts.head.material===k.mat}
      r.overlays=(C3D.tintParts||[]).length;
      r.ring=C3D.fxRing.material.color.getHexString();
      // Desequipar tudo: restaura o material original e tira os overlays.
      ST={calc:{gearVisual:[]}};
      applyEquippedTint();
      r.bodyRestored=k.parts.body.material===k.mat;
      r.armsRestored=k.parts.armL.material===k.mat;
      r.overlaysAfter=(C3D.tintParts||[]).length;
      r.ringAfter=C3D.fxRing.material.color.getHexString();
      r.ringAfterEsperado=clsColor[c.cls];
      o[c.cls]=r;
    }
    return o;
  })()`);
  for (const cls of ['assassino', 'guerreiro', 'mago', 'paladino', 'guardiao']) {
    const r = res[cls];
    assert.equal(r.bodyCloned, true, cls + ': corpo (armadura) ganha material clonado');
    assert.equal(r.bodyColor, 'facf85', cls + ': corpo leva a cor clara da raridade');
    assert.equal(r.bodyEm, 'f59e0b', cls + ': corpo leva o emissivo Lendário');
    assert.equal(r.bodyEmInt, 1.5, cls + ': emissivo Lendário é 1,5');
    assert.equal(r.armsEm, 'f59e0b', cls + ': braços (luvas) com emissivo Lendário');
    assert.equal(r.armsIndependent, true, cls + ': cada braço tem o seu clone (material compartilhado não vaza)');
    assert.equal(r.legsEm, 'f59e0b', cls + ': pernas (botas) com emissivo Lendário');
    assert.equal(r.sharedIntact, true, cls + ': o atlas original fica intacto');
    assert.equal(r.bodyRestored, true, cls + ': desequipar restaura o material original do corpo');
    assert.equal(r.armsRestored, true, cls + ': desequipar restaura o material original dos braços');
    assert.equal(r.overlaysAfter, 0, cls + ': desequipar tira os overlays');
    assert.equal(r.ring, 'f59e0b', cls + ': anel do palco na cor do acessório');
    assert.equal(r.ringAfter, r.ringAfterEsperado, cls + ': sem acessório, o anel volta para a cor da classe');
    if (cls === 'assassino') {
      assert.equal(r.hatEm, null, 'assassino: sem mesh de elmo (capuz = cabeça)');
      assert.equal(r.headUntouched, true, 'assassino: a cabeça/capuz NÃO é tingida (tingiria o rosto junto)');
      assert.equal(r.overlays, 2, 'assassino: overlay de elmo (aro+gema) + cristal do acessório');
    } else {
      assert.equal(r.hatEm, 'f59e0b', cls + ': elmo/chapéu tingido na raridade');
      assert.equal(r.hatCloned, true, cls + ': elmo/chapéu ganha material clonado');
      assert.equal(r.overlays, 1, cls + ': só o cristal do acessório como overlay');
    }
  }
});

test('frente3: refreshStage re-anexa ao vivo quando o gear muda; o clique equip chama applyEquippedGear', () => {
  const rs = fnSrc('refreshStage');
  assert.match(rs, /gearSig\(\)!==C3D\.gearSig/, 'refreshStage detecta a troca de gear pela assinatura');
  assert.match(rs, /applyEquippedGear\(\)/, 'refreshStage re-anexa ao vivo sem reload (early-return não ignora mais o gear)');
  assert.match(rs, /applyEquippedTint\(\)/, 'refreshStage reaplica o tint no early-return');
  const lp = fnSrc('loadPremium');
  assert.match(lp, /applyEquippedTint\(\)/, 'loadPremium aplica o tint após prender o gear');
  assert.match(lp, /C3D\.gearSig=gearSig\(\)/, 'loadPremium registra a assinatura do gear');
  assert.match(code, /a==='equip'\)\{await doAct\('equip',\{slot:d\.s,id:d\.id\}\);applyEquippedGear\(\)\}/, 'o clique equip re-anexa ao vivo depois do doAct');
  const upd = fnSrc('updateCharacter3D');
  assert.match(upd, /applyEquippedGear/, 'updateCharacter3D (gancho morto) vira a atualização ao vivo');
  assert.match(fnSrc('attachPremiumGearFor'), /tintGearClone/, 'a arma procedural recebe o recolor');
  assert.match(fnSrc('loadPremiumGearFor'), /tintGearClone/, 'a arma KayKit recebe o recolor');
  assert.match(fnSrc('applyEquippedTint'), /PREMIUM_PARTS/, 'tint por slot usa o mapa de partes por modelo');
  assert.match(fnSrc('applyEquippedTint'), /clearTintParts/, 'tint limpa os overlays antigos antes de reaplicar');
  assert.match(fnSrc('premiumGearPieces'), /slot==='armadura'/, 'premiumGearPieces inclui o slot armadura (escudo/muralha)');
  assert.match(fnSrc('updateStageFX'), /C3D\.fxRing=ring/, 'updateStageFX guarda o anel do palco para o tint do acessório');
});
