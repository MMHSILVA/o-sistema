process.env.DB_FILE = ':memory:'; process.env.SECRET = 'x'; delete process.env.DATABASE_URL;
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('fs'), path = require('path'), http = require('http');
const E = require('../lib/engine');
const { createServer } = require('../server');

// V2.3.2 — Modelos premium (KayKit, CC0) para TODAS as classes e raças.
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
  assert.match(html, /esc\(\(\(ST\.titleList\|\|\[\]\)\.find\(t=>t\.id===ST\.title\)\|\|\{n:''\}\)\.n\)/, 'o .n é aplicado no objeto, antes do esc()');
  assert.doesNotMatch(html, /esc\(\(ST\.titleList\|\|\[\]\)\.find\(t=>t\.id===ST\.title\)\|\|\{n:''\}\)\.n/, 'o padrão bugado (esc() antes do .n) não existe mais');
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
    constructor(root) { this.root = root; this.played = []; this.updates = 0; this.stopped = false; this.uncached = null; }
    clipAction(clip) { const self = this; return { play() { self.played.push(clip.name || ''); } }; }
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

test('premium: premiumUrl vale para as 5 classes (e nunca no modo leve)', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const ctx = makeCtx(base, {});
  const out = await ctx.run(bootPremiumCtx());
  assert.equal(out.meta, true, 'META carregou do /api/meta');
  assert.equal(out.premiumModels.assassino.file, 'rogue_hooded.glb');
  assert.equal(out.premiumModels.guardiao.file, 'guardian.glb');
  const res = await ctx.runMore(`;(async()=>{
    const o={};
    CRE.lite=false;
    for(const c of ['assassino','guerreiro','mago','paladino','guardiao']){CRE.clsIntent=c;o[c]=premiumUrl()}
    CRE.clsIntent='berserker'; o.berserker=premiumUrl();
    CRE.clsIntent='feiticeiro'; o.feiticeiro=premiumUrl();
    CRE.clsIntent='templario'; o.templario=premiumUrl();
    CRE.clsIntent=''; o.semClasse=premiumUrl();
    CRE.clsIntent='arqueiro'; o.inexistente=premiumUrl();
    CRE.clsIntent='assassino'; CRE.lite=true; o.lite=premiumUrl();
    CRE.lite=false;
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
  assert.equal(res.lite, '', 'modo leve nunca usa o premium');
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

test('premium: applyRaceToPremium tinta FORTE, acende emissivo da raça e prende chifres + broche (Demônio)', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const ctx = makeCtx(base, {});
  await ctx.run(bootPremiumCtx());
  const res = await ctx.runMore(`;(async()=>{
    const o={};
    C3D.group=globalThis.__t.fakePremium(); C3D.premium=true;
    CRE.race='demonio';
    const pr=PREMIUM_RACE.demonio;
    applyRaceToPremium();
    const skin=globalThis.__t.skinMat, out=globalThis.__t.outfitMat, eye=globalThis.__t.eyeMat;
    o.skin={r:skin.color.r,g:skin.color.g,b:skin.color.b};
    o.out={r:out.color.r,g:out.color.g,b:out.color.b};
    o.skinEm={em:skin.emissive.getHexString(),int:skin.emissiveIntensity};
    o.outEm={em:out.emissive.getHexString(),int:out.emissiveIntensity};
    o.eye={em:eye.emissive.getHexString(),int:eye.emissiveIntensity};
    o.tint=pr.tint; o.emissive=pr.emissive; o.emInt=pr.emissiveIntensity; o.eyeGlow=RACE_FX.demonio.eyeGlow;
    const head=C3D.group.getObjectByName('mixamorig:Head');
    const horns=head.children.filter(c=>c.type==='Mesh'&&c.geometry&&c.geometry.type==='ConeGeometry');
    o.horns=horns.length;
    o.hornX=horns.map(c=>c.position.x);
    o.raceParts=(C3D.raceParts||[]).length;
    const brooch=(C3D.raceParts||[]).find(c=>c.geometry&&c.geometry.type==='OctahedronGeometry');
    o.brooch=brooch?1:0;
    o.broochEm=brooch?{em:brooch.material.emissive.getHexString(),int:brooch.material.emissiveIntensity}:null;
    return o;
  })()`);
  const close = (a, b) => Math.abs(a - b) < 0.01;
  assert.ok(close(res.skin.r, res.tint.r) && close(res.skin.g, res.tint.g) && close(res.skin.b, res.tint.b), 'pele multiplicada pelo tint FORTE do Demônio (PREMIUM_RACE — o tint fraco do RACE_FX era invisível)');
  assert.ok(close(res.out.r, res.tint.r) && close(res.out.g, res.tint.g) && close(res.out.b, res.tint.b), 'roupa com o mesmo tint forte');
  assert.equal(res.skinEm.em, res.emissive.replace('#', ''), 'pele com emissivo na cor da raça');
  assert.equal(res.skinEm.int, res.emInt, 'emissivo da raça com a intensidade do PREMIUM_RACE');
  assert.equal(res.outEm.em, res.emissive.replace('#', ''), 'roupa com emissivo na cor da raça');
  assert.equal(res.eye.em, res.eyeGlow.replace('#', ''), 'olhos com brilho na cor da raça');
  assert.equal(res.eye.int, 0.9, 'brilho dos olhos com intensidade 0.9');
  assert.equal(res.horns, 2, 'Demônio ganha 2 chifres presos à cabeça');
  assert.ok(res.hornX.every(x => Math.abs(x) >= 0.58), 'chifres FORA do capuz (x ±0,58 ou mais — antes ±0,32, enterrados dentro)');
  assert.equal(res.brooch, 1, 'broche luminoso no peito');
  assert.equal(res.broochEm.em, 'e5484d', 'broche com emissivo vermelho do Demônio');
  assert.equal(res.broochEm.int, 1, 'broche brilha com intensidade 1');
  assert.equal(res.raceParts, 3, 'raceParts guarda as 3 peças (2 chifres + broche)');
});

test('premium: applyRaceToPremium dá a cada raça um visual distinto (tint + emissivo + acessório)', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const ctx = makeCtx(base, {});
  await ctx.run(bootPremiumCtx());
  const res = await ctx.runMore(`;(async()=>{
    const o={};
    for(const race of ['humano','elfo','demonio','celestial','sombra']){
      C3D.group=globalThis.__t.fakePremium(); C3D.premium=true;
      CRE.race=race;
      applyRaceToPremium();
      const skin=globalThis.__t.skinMat;
      const brooch=(C3D.raceParts||[]).find(c=>c.geometry&&c.geometry.type==='OctahedronGeometry');
      o[race]={
        skin:[skin.color.r,skin.color.g,skin.color.b].map(v=>+v.toFixed(2)).join(','),
        skinEm:skin.emissive.getHexString(),
        acc:(C3D.raceParts||[]).filter(c=>c.geometry&&c.geometry.type!=='OctahedronGeometry').map(c=>c.geometry.type).join(','),
        brooch:brooch?1:0,
        broochEm:brooch?brooch.material.emissive.getHexString():'null'
      };
    }
    return o;
  })()`);
  const skins = ['humano', 'elfo', 'demonio', 'celestial', 'sombra'].map(r => res[r].skin);
  assert.equal(new Set(skins).size, 5, 'as 5 raças têm tint diferente');
  const ems = ['humano', 'elfo', 'demonio', 'celestial', 'sombra'].map(r => res[r].skinEm);
  assert.equal(new Set(ems).size, 5, 'as 5 raças têm emissivo diferente');
  assert.equal(res.humano.skin, '1,1,1', 'Humano neutro (sem tint)');
  assert.equal(res.humano.skinEm, '000000', 'Humano sem emissivo');
  assert.equal(res.elfo.acc, 'ConeGeometry,ConeGeometry', 'Elfo ganha 2 orelhas');
  assert.equal(res.demonio.acc, 'ConeGeometry,ConeGeometry', 'Demônio ganha 2 chifres');
  assert.equal(res.celestial.acc, 'TorusGeometry', 'Celestial ganha halo');
  assert.equal(res.sombra.acc, '', 'Sombra não tem acessório de cabeça');
  for (const r of ['humano', 'elfo', 'demonio', 'celestial', 'sombra']) assert.equal(res[r].brooch, 1, r + ': broche no peito');
  assert.equal(res.humano.broochEm, '3aa0ff', 'broche do Humano azul');
  assert.equal(res.elfo.broochEm, '2fbf71', 'broche do Elfo verde');
  assert.equal(res.demonio.broochEm, 'e5484d', 'broche do Demônio vermelho');
  assert.equal(res.celestial.broochEm, 'e6b422', 'broche do Celestial dourado');
  assert.equal(res.sombra.broochEm, 'a855f7', 'broche da Sombra roxo');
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

test('premium: applyRaceToPremium usa os offsets de cada modelo (halo acima do chapéu/elmo, fora dele)', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const ctx = makeCtx(base, {});
  await ctx.run(bootPremiumCtx());
  const res = await ctx.runMore(`;(async()=>{
    const o={};
    CRE.race='celestial';
    const haloDe=(file)=>{
      C3D.group=globalThis.__t.fakePremium(); C3D.premium=true; C3D.premiumFile=file;
      applyRaceToPremium();
      const head=C3D.group.getObjectByName('mixamorig:Head');
      const halo=head.children.find(c=>c.geometry&&c.geometry.type==='TorusGeometry');
      return halo?{y:halo.position.y,r:halo.geometry.args[0]}:null;
    };
    // Mago: halo acima da ponta do chapéu (y 1.85, raio 0.30).
    o.haloMago=haloDe('mage.glb');
    // Cavaleiro: halo acima do elmo (y 1.35, raio 0.30) — antes era
    // y 0.45, DENTRO do elmo (elmo vai até y 2,31).
    o.haloKnight=haloDe('knight.glb');
    // Assassino: halo acima do capuz (y 1.15, raio 0.30).
    o.haloRogue=haloDe('rogue_hooded.glb');
    // Bárbaro: halo acima da cabeça (y 1.30, raio 0.30).
    o.haloBarb=haloDe('barbarian.glb');
    return o;
  })()`);
  // (objetos criados no contexto VM têm protótipo diferente — comparar
  // por campo, não por deepStrictEqual)
  assert.equal(res.haloMago.y, 1.85, 'halo do mago acima do chapéu');
  assert.equal(res.haloMago.r, 0.3, 'raio do halo do mago');
  assert.equal(res.haloKnight.y, 1.35, 'halo do cavaleiro acima do elmo');
  assert.equal(res.haloKnight.r, 0.3, 'raio do halo do cavaleiro');
  assert.equal(res.haloRogue.y, 1.15, 'halo do assassino acima do capuz');
  assert.equal(res.haloRogue.r, 0.3, 'raio do halo do assassino');
  assert.equal(res.haloBarb.y, 1.3, 'halo do bárbaro acima da cabeça');
  assert.equal(res.haloBarb.r, 0.3, 'raio do halo do bárbaro');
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
  const src = fnSrc('loadPremium');
  assert.match(src, /rpmProbe/, 'loadPremium usa a sonda rpmProbe');
  assert.match(src, /new THREE\.Box3/, 'loadPremium centraliza por Box3');
  assert.match(src, /updateMatrixWorld/, 'loadPremium atualiza as matrizes dos ossos antes do Box3 (box errado sem isto)');
  assert.match(src, /AnimationMixer/, 'loadPremium cria o AnimationMixer');
  assert.match(src, /idle/i, 'loadPremium toca o clip Idle');
  assert.match(src, /attachPremiumGear/, 'loadPremium prende as armas');
  assert.match(src, /loadPremiumGear/, 'loadPremium tenta as armas KayKit vendadas');
  // Fonte: escala UNIFORME (não normalizar pela altura do Box3 — o
  // chapéu do mago encolheria o mago) + trava anti-branco (sem mapa, a
  // cor cai para roxo escuro em vez de branco).
  assert.match(src, /PREMIUM_SCALE/, 'loadPremium usa a escala uniforme PREMIUM_SCALE');
  assert.doesNotMatch(src, /2\.1\/Math\.max/, 'loadPremium NÃO normaliza pela altura do Box3');
  assert.match(src, /#241631/, 'loadPremium: material sem mapa cai para roxo escuro (nunca branco)');
  // Fonte: as armas KayKit são buscadas por sonda e clonadas para cada mão.
  const gear = fnSrc('loadPremiumGear');
  assert.match(gear, /rpmProbe/, 'loadPremiumGear sonda as armas vendadas');
  assert.match(gear, /clone\(true\)/, 'loadPremiumGear clona a arma para cada mão');
  assert.match(gear, /PREMIUM_GEAR_BUFS/, 'loadPremiumGear tem cache por arquivo');
  // Fonte: refreshStage tenta o premium ANTES do RPM.
  const rs = fnSrc('refreshStage');
  assert.ok(rs.indexOf('loadPremium') !== -1 && rs.indexOf('loadPremium') < rs.indexOf('rpmStageUrls'), 'refreshStage tenta o premium antes do RPM');
  // Fonte: no premium (qualquer classe), a arma em exposição some (já está na mão).
  assert.match(code, /if\(cls&&!C3D\.premium\)/, 'arma em exposição some em qualquer classe premium');
  // Fonte: a raça despacha para o ramo premium.
  assert.match(fnSrc('applyRaceToModel'), /applyRaceToPremium/, 'applyRaceToModel despacha para o premium');
});
