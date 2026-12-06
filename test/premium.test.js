process.env.DB_FILE = ':memory:'; process.env.SECRET = 'x'; delete process.env.DATABASE_URL;
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('fs'), path = require('path'), http = require('http');
const E = require('../lib/engine');
const { createServer } = require('../server');

// V2.3.2 — Piloto premium (Viper/Assassino): KayKit Rogue_Hooded (CC0).
// GLB VENDADO em 2026-12-06 (667 KB, 10 clips) a partir do ZIP baixado
// pelo navegador, com aprovação do Marcelo depois de dois avisos de
// segurança. Estes testes cobrem: config no servidor, rota
// /vendor/characters/, gearVisual com `model`, o arquivo vendado de
// verdade (clips, ossos medidos, tamanho), loader/mixer/attach/tint no
// cliente (stub de THREE + modelo falso com ossos no estilo
// KayKit/Rig_Medium) e a ordem de fallback premium → RPM → procedural.
// A confirmação visual do palco continua pendente (sem Chromium na VM).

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

// ---------- 0. config: PREMIUM_CFG no servidor e no /api/meta ----------
test('premium: config do piloto no servidor (KayKit Rogue_Hooded, CC0, só Assassino)', () => {
  const p = E.D.PREMIUM_CFG;
  assert.equal(p.path, '/vendor/characters/rogue_hooded.glb');
  assert.deepEqual(p.classes, ['assassino']);
  assert.ok(p.clips.includes('Idle'), 'Idle está na lista de clips a manter');
  assert.ok(p.clips.some(c => /Dualwield_Melee_Attack/.test(c)), 'ataque dual-wield está na lista');
  assert.equal(p.gear.adg_couro.file, 'gear/dagger.glb');
  assert.equal(p.gear.adg_couro.attach, 'hand');
  assert.equal(p.gear.adg_couro.side, 'both');
});

test('premium: /api/meta expõe o piloto e o servidor serve a rota /vendor/characters/', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const meta = await (await fetch(base + '/api/meta')).json();
  assert.equal(meta.premium.path, '/vendor/characters/rogue_hooded.glb');
  assert.deepEqual(meta.premium.classes, ['assassino']);
  assert.ok(meta.premium.clips.includes('Idle'));
  // Com o GLB vendado, a rota devolve 200 com model/gltf-binary; sem
  // ele, aceita a pasta e devolve 404 (não 403).
  const glbPath = path.join(__dirname, '..', 'public', 'vendor', 'characters', 'rogue_hooded.glb');
  const miss = await fetch(base + '/vendor/characters/rogue_hooded.glb');
  if (fs.existsSync(glbPath)) {
    assert.equal(miss.status, 200, 'GLB vendado é servido');
    assert.match(miss.headers.get('content-type') || '', /model\/gltf-binary/, 'content-type do GLB');
  } else {
    assert.equal(miss.status, 404, 'personagem ausente dá 404, não 403 — a rota aceita characters/');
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
test('premium: gearVisual devolve {modelo, escala, attach} para a adaga equipada', () => {
  const T0 = Date.UTC(2026, 11, 7, 15, 0, 0);
  const S = E.newState(T0);
  S.equip = { frame: '', aura: '', gear: { arma: 'adg_couro' } };
  const gv = E.gearVisual(S);
  const arma = gv.find(g => g.slot === 'arma');
  assert.equal(arma.item.id, 'adg_couro');
  assert.deepEqual(arma.model, { file: 'gear/dagger.glb', attach: 'hand', side: 'both', scale: 1 });
  for (const g of gv.filter(g => g.slot !== 'arma')) assert.equal(g.model, null, g.slot + ' não tem modelo 3D no piloto');
  const S2 = E.newState(T0);
  S2.equip = { frame: '', aura: '', gear: {} };
  assert.equal(E.gearVisual(S2).find(g => g.slot === 'arma').model, null, 'sem arma equipada, sem modelo');
});

// ---------- 2. README de origem e orçamento do GLB ----------
test('premium: README de origem CC0 em vendor/characters/ e orçamento do GLB', () => {
  const dir = path.join(__dirname, '..', 'public', 'vendor', 'characters');
  const readme = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
  assert.match(readme, /CC0/, 'licença CC0 registrada');
  assert.match(readme, /Rogue_Hooded/, 'modelo documentado');
  assert.match(readme, /rogue_hooded\.glb/, 'arquivo esperado documentado');
  const glb = path.join(dir, 'rogue_hooded.glb');
  if (!fs.existsSync(glb)) {
    assert.match(readme, /AINDA NÃO VENDADO/, 'sem o arquivo, o README diz que a vendagem está bloqueada/pendente');
    return;
  }
  // Com o arquivo no repo, o orçamento vale: piloto < 1 MB, GLB válido,
  // com os clips do piloto (o bruto de 3,6 MB não pode subir).
  const st = fs.statSync(glb);
  assert.ok(st.size < 1024 * 1024, 'rogue_hooded.glb limpo < 1MB (atual: ' + st.size + ' bytes)');
  const buf = fs.readFileSync(glb);
  assert.equal(buf.slice(0, 4).toString('ascii'), 'glTF', 'é um GLB');
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8'));
  assert.ok(Array.isArray(json.animations) && json.animations.length > 0, 'GLB tem animações');
  assert.ok(json.animations.some(a => /idle/i.test(a.name || '')), 'tem clip Idle');
  assert.ok(json.nodes && json.nodes.some(n => /hand/i.test(n.name || '')), 'tem ossos de mão para o attach');
});

// ---------- 2b. GLB vendado: medidas reais do arquivo ----------
test('premium: GLB vendado tem os 10 clips do piloto, os ossos medidos e nenhuma arma do pack', () => {
  const dir = path.join(__dirname, '..', 'public', 'vendor', 'characters');
  const glbPath = path.join(dir, 'rogue_hooded.glb');
  if (!fs.existsSync(glbPath)) return; // sem o arquivo, o teste do README cobre o estado
  const buf = fs.readFileSync(glbPath);
  assert.equal(buf.slice(0, 4).toString('ascii'), 'glTF', 'é um GLB');
  assert.ok(buf.length < 1024 * 1024, 'GLB limpo < 1MB (atual: ' + buf.length + ' bytes)');
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8'));
  assert.deepEqual((json.animations || []).map(a => a.name).sort(), [...E.D.PREMIUM_CFG.clips].sort(), 'só os 10 clips do piloto');
  const nodeNames = (json.nodes || []).map(n => n.name || '');
  for (const b of ['head', 'hand.l', 'hand.r', 'handslot.l', 'handslot.r', 'chest', 'spine', 'hips', 'upperarm.l', 'upperarm.r']) {
    assert.ok(nodeNames.includes(b), 'osso ' + b + ' existe no GLB');
  }
  // as armas do pack foram soltas: os nós continuam, mas sem mesh
  for (const p of ['Knife', 'Knife_Offhand', '1H_Crossbow', '2H_Crossbow', 'Throwable']) {
    const n = (json.nodes || []).find(x => x.name === p);
    assert.ok(n && n.mesh === undefined, p + ' está sem mesh (a arma é presa pelo gear, não pelo modelo)');
  }
  assert.equal((json.materials || []).length, 1, 'um material (atlas único)');
  assert.equal(json.materials[0].name, 'rogue_texture', 'atlas rogue_texture');
  assert.equal((json.images || []).length, 1, 'uma imagem');
  assert.ok(json.images[0].bufferView !== undefined && json.images[0].uri === undefined, 'textura embutida, sem URI externa');
  // adaga vendada: GLB válido, 1 mesh, textura embutida
  const dgPath = path.join(dir, 'gear', 'dagger.glb');
  assert.ok(fs.existsSync(dgPath), 'gear/dagger.glb vendado');
  const dg = fs.readFileSync(dgPath);
  assert.equal(dg.slice(0, 4).toString('ascii'), 'glTF', 'dagger é um GLB');
  const dgLen = dg.readUInt32LE(12);
  const dj = JSON.parse(dg.slice(20, 20 + dgLen).toString('utf8'));
  assert.equal((dj.meshes || []).length, 1, 'dagger tem 1 mesh');
  assert.ok(dj.images && dj.images[0] && dj.images[0].bufferView !== undefined, 'textura da dagger embutida');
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
    return {meta:!!META,premiumPath:META&&META.premium&&META.premium.path};
  })()`;
}

test('premium: premiumUrl só vale para Assassino (e nunca no modo leve)', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const ctx = makeCtx(base, {});
  const out = await ctx.run(bootPremiumCtx());
  assert.equal(out.meta, true, 'META carregou do /api/meta');
  assert.equal(out.premiumPath, '/vendor/characters/rogue_hooded.glb');
  const res = await ctx.runMore(`;(async()=>{
    const o={};
    CRE.clsIntent='assassino'; CRE.lite=false; o.assassino=premiumUrl();
    CRE.clsIntent='guerreiro'; o.guerreiro=premiumUrl();
    CRE.clsIntent=''; o.semClasse=premiumUrl();
    CRE.clsIntent='assassino'; CRE.lite=true; o.lite=premiumUrl();
    CRE.lite=false;
    return o;
  })()`);
  assert.equal(res.assassino, '/vendor/characters/rogue_hooded.glb');
  assert.equal(res.guerreiro, '', 'Guerreiro continua no RPM');
  assert.equal(res.semClasse, '', 'sem classe pretendida, sem premium');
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

test('premium: applyRaceToPremium tinta pele/roupa, acende os olhos e prende chifres (Demônio)', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const ctx = makeCtx(base, {});
  await ctx.run(bootPremiumCtx());
  const res = await ctx.runMore(`;(async()=>{
    const o={};
    C3D.group=globalThis.__t.fakePremium(); C3D.premium=true;
    CRE.race='demonio';
    const t=RACE_FX.demonio.tint, ot=RACE_FX.demonio.outfitTint;
    applyRaceToPremium();
    const skin=globalThis.__t.skinMat, out=globalThis.__t.outfitMat, eye=globalThis.__t.eyeMat;
    o.skin={r:skin.color.r,g:skin.color.g,b:skin.color.b};
    o.out={r:out.color.r,g:out.color.g,b:out.color.b};
    o.eye={em:eye.emissive.getHexString(),int:eye.emissiveIntensity};
    o.tint=t; o.outTint=ot; o.eyeGlow=RACE_FX.demonio.eyeGlow;
    const head=C3D.group.getObjectByName('mixamorig:Head');
    o.horns=head.children.filter(c=>c.type==='Mesh'&&c.geometry&&c.geometry.type==='ConeGeometry').length;
    o.raceParts=(C3D.raceParts||[]).length;
    return o;
  })()`);
  const close = (a, b) => Math.abs(a - b) < 0.01;
  assert.ok(close(res.skin.r, res.tint.r) && close(res.skin.g, res.tint.g) && close(res.skin.b, res.tint.b), 'pele multiplicada pelo tint do Demônio');
  assert.ok(close(res.out.r, res.outTint.r) && close(res.out.g, res.outTint.g) && close(res.out.b, res.outTint.b), 'roupa multiplicada pelo outfitTint do Demônio');
  assert.equal(res.eye.em, res.eyeGlow.replace('#', ''), 'olhos com brilho na cor da raça');
  assert.equal(res.eye.int, 0.9, 'brilho dos olhos com intensidade 0.9');
  assert.equal(res.horns, 2, 'Demônio ganha 2 chifres presos à cabeça');
  assert.equal(res.raceParts, 2, 'raceParts guarda as 2 peças');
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
  assert.match(src, /new THREE\.Box3/, 'loadPremium normaliza por Box3');
  assert.match(src, /updateMatrixWorld/, 'loadPremium atualiza as matrizes dos ossos antes do Box3 (box errado sem isto)');
  assert.match(src, /AnimationMixer/, 'loadPremium cria o AnimationMixer');
  assert.match(src, /idle/i, 'loadPremium toca o clip Idle');
  assert.match(src, /attachPremiumGear/, 'loadPremium prende as adagas');
  assert.match(src, /loadPremiumGear/, 'loadPremium tenta a adaga KayKit vendada');
  // Fonte: a adaga KayKit é buscada por sonda e clonada para cada mão.
  const gear = fnSrc('loadPremiumGear');
  assert.match(gear, /rpmProbe/, 'loadPremiumGear sonda a adaga vendada');
  assert.match(gear, /clone\(true\)/, 'loadPremiumGear clona a adaga para cada mão');
  // Fonte: refreshStage tenta o premium ANTES do RPM.
  const rs = fnSrc('refreshStage');
  assert.ok(rs.indexOf('loadPremium') !== -1 && rs.indexOf('loadPremium') < rs.indexOf('rpmStageUrls'), 'refreshStage tenta o premium antes do RPM');
  // Fonte: no premium, a arma em exposição some (já está na mão).
  assert.match(code, /C3D\.premium&&clsId==='assassino'/, 'arma em exposição some no Assassino premium');
  // Fonte: a raça despacha para o ramo premium.
  assert.match(fnSrc('applyRaceToModel'), /applyRaceToPremium/, 'applyRaceToModel despacha para o premium');
});
