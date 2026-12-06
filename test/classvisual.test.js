process.env.DB_FILE = ':memory:'; process.env.SECRET = 'x'; delete process.env.DATABASE_URL;
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('fs'), path = require('path');
const { createServer } = require('../server');

// V2.3 — SÓ A CLASSE MANDA NO VISUAL (decisão do usuário 2026-12-06:
// a raça saiu do jogo inteiro). O palco 3D é o mesmo para qualquer
// personagem: modelo, arma e cor seguem a CLASSE pretendida (ou a classe
// do personagem). Sem tint de raça, sem chifres/orelhas/halo, sem broche,
// sem cenário por raça. O palco é Dark Fantasy para as 5 classes: torres
// góticas, lua cheia, braseiros, círculo de runas na cor da classe,
// névoa em camadas, luz de palco e de contorno na cor da classe, câmera
// fechada. Tudo instantâneo ao trocar de classe, sem recarregar o GLB,
// e com fallback para o procedural/2D com os mesmos efeitos.

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const code = /<script>([\s\S]*)<\/script>/.exec(html)[1];
const GOOD = 'https://models.readyplayer.me/646d9dcdc8a5f5bddbfac913.glb';
const LOCAL1 = '/vendor/avatars/aventureiro.glb';

// Stub de THREE com cor, getObjectByName, Fog, CanvasTexture e
// MeshBasicMaterial (para conferir palco, runas, lua e cenário por
// classe sem um navegador de verdade).
function makeThreeStub(GEO, MATS) {
  class Renderer {
    constructor(o) { Renderer.count = (Renderer.count || 0) + 1; Renderer.lastOpts = o; this.domElement = o.canvas; this.opts = o; }
    setPixelRatio() {} setSize() {} dispose() {} render() {}
  }
  Renderer.count = 0; Renderer.lastOpts = null;
  const pos = () => ({ x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } });
  const scl = () => ({ x: 1, y: 1, z: 1, set(x, y, z) { this.x = x; this.y = y; this.z = z; }, setScalar(s) { this.x = s; this.y = s; this.z = s; } });
  class Color {
    constructor(r, g, b) {
      if (typeof r === 'string') { const n = parseInt(r.slice(1), 16); this.r = ((n >> 16) & 255) / 255; this.g = ((n >> 8) & 255) / 255; this.b = (n & 255) / 255; }
      else if (typeof r === 'number' && g === undefined) { this.r = r; this.g = r; this.b = r; }
      else { this.r = r || 0; this.g = g || 0; this.b = b || 0; }
    }
    set(v) { if (typeof v === 'string') { const c = new Color(v); this.r = c.r; this.g = c.g; this.b = c.b; } else if (v && typeof v.r === 'number') { this.r = v.r; this.g = v.g; this.b = v.b; } return this; }
    clone() { const c = new Color(0, 0, 0); c.r = this.r; c.g = c.g; this.b = this.b; return c; }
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
    constructor(o) { o = o || {}; this.opts = o; this.name = o.name || ''; this.map = o.map || null; this.color = new Color(o.color === undefined ? '#ffffff' : o.color); this.emissive = new Color(o.emissive || '#000000'); this.emissiveIntensity = o.emissiveIntensity || 0; this.transparent = !!o.transparent; this.opacity = o.opacity === undefined ? 1 : o.opacity; this.userData = {}; MATS.push(this); }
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
  class CanvasTexture {
    constructor(canvas) { this.canvas = canvas; this.repeat = { set() {} }; this.wrapS = 0; this.wrapT = 0; }
  }
  return {
    WebGLRenderer: Renderer, Scene: Group, PerspectiveCamera: Camera,
    AmbientLight: Light, DirectionalLight: Light, PointLight: Light, HemisphereLight: Light,
    Group, Mesh, Points, PointsMaterial: PointsMat, MeshStandardMaterial: Mat,
    MeshBasicMaterial: Mat, CanvasTexture, RepeatWrapping: 1,
    BufferGeometry, BufferAttribute, Color, Fog,
    TorusGeometry: geoCls('TorusGeometry'), CircleGeometry: geoCls('CircleGeometry'),
    CylinderGeometry: geoCls('CylinderGeometry'), SphereGeometry: geoCls('SphereGeometry'),
    ConeGeometry: geoCls('ConeGeometry'), BoxGeometry: geoCls('BoxGeometry'),
    OctahedronGeometry: geoCls('OctahedronGeometry'),
    _Renderer: Renderer, _Color: Color,
  };
}

// Contexto 2d falso: registra as cores usadas (strokeStyle/fillStyle)
// para conferir a textura do círculo de runas.
function makeFakeCtx2d() {
  const ctx = {
    fillRect() {}, strokeRect() {}, beginPath() {}, arc() {}, moveTo() {}, lineTo() {},
    save() {}, restore() {}, translate() {}, rotate() {}, clearRect() {}, stroke() {}, fill() {},
    createRadialGradient() { return { addColorStop() {} }; },
    _strokes: [], _fills: [],
  };
  let _s = '', _f = '';
  Object.defineProperty(ctx, 'strokeStyle', { get() { return _s; }, set(v) { _s = v; ctx._strokes.push(v); } });
  Object.defineProperty(ctx, 'fillStyle', { get() { return _f; }, set(v) { _f = v; ctx._fills.push(v); } });
  return ctx;
}

function makeCtx(base, store, width, withThree) {
  const els = {}, handlers = {}, scripts = [], GEO = [], MATS = [];
  const fake2d = makeFakeCtx2d();
  let canvasCtx = fake2d;
  const el = () => ({
    innerHTML: '', textContent: '', className: '', value: '', style: { setProperty() {} },
    dataset: {}, children: [], parentNode: null, clientWidth: 320, clientHeight: 400,
    querySelector: () => el(), querySelectorAll: () => [],
    appendChild(c) { c.parentNode = this; if (!this.children.includes(c)) this.children.push(c); return c; },
    addEventListener() {}, setAttribute(k, v) { this[k] = v; },
  });
  const scriptStub = () => { const s = { _h: {}, async: true, src: '', addEventListener(t, f) { this._h[t] = f; } }; return s; };
  const canvasStub = () => ({ getContext: () => canvasCtx, addEventListener() {}, style: {}, setPointerCapture() {}, parentNode: null });
  const sandbox = {
    document: {
      getElementById: id => els[id] || (els[id] = el()),
      addEventListener: (t, f) => { handlers[t] = f; }, querySelector: () => null, querySelectorAll: () => [],
      body: { dataset: {} }, documentElement: { style: { setProperty() {} } },
      head: { appendChild: s => { scripts.push(s); } },
      getElementsByTagName: () => [{ appendChild: s => { scripts.push(s); } }],
      hidden: false,
      createElement: tag => tag === 'script' ? scriptStub() : tag === 'canvas' ? canvasStub() : el(),
    },
    window: { innerWidth: width, devicePixelRatio: 2, addEventListener() {} },
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    location: { hash: '', pathname: '/' }, history: { replaceState() {} }, navigator: {}, confirm: () => true, console,
    fetch: (u, o) => fetch(base + u, o), setInterval: () => 0, setTimeout, clearTimeout,
    requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false }),
    URL, Intl, Date, Math, JSON, Promise,
    makeThreeStub, GEO, MATS, els, scripts, document_handlers: handlers, GOOD, LOCAL1, fake2d,
  };
  if (withThree) sandbox.THREE = makeThreeStub(GEO, MATS);
  vm.createContext(sandbox);
  return {
    sandbox, els, handlers, scripts, GEO, MATS, fake2d,
    setCanvasCtx(v) { canvasCtx = v; },
    run(harness) { return vm.runInContext(code + harness, sandbox); },
    // Roda SÓ o harness no mesmo contexto (o código do cliente já foi
    // avaliado pelo run() do boot — avaliar de novo daria "Identifier
    // '$' has already been declared").
    runMore(harness) { return vm.runInContext(harness, sandbox); },
  };
}

const wait = ms => new Promise(r => setTimeout(r, ms));
async function register(base, email) {
  const x = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, pass: 'senha-forte-1' }) });
  return x.json();
}

// Sobe o cliente com o THREE stub e um RPM falso (ossos Head/ombros/coluna
// e materiais Wolf3D_Skin/Outfit_Top/Eye, como no GLB vendado de verdade).
async function bootWithFakeRPM(t, base, email, width) {
  // (reescrito 2026-12-06: na criação o RPM de exemplo nunca carrega —
  // sem classe, o palco mostra só cenário e runas; com classe, o modelo
  // premium da classe. O stub aqui simula o PREMIUM, não o RPM: o boot
  // define a intenção 'mago' e o loadPremium falso instala o modelo.)
  const r = await register(base, email);
  const ctx = makeCtx(base, { st: r.token }, width || 390, false);
  const out = await ctx.run(`;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    let loads=0, ploads=0;
    let skinMat, outfitMat, eyeMat;
    function fakeRPM(){
      const g=new THREE.Group();
      const headMesh=new THREE.Mesh(new THREE.SphereGeometry(.1,8,8),skinMat); headMesh.name='Wolf3D_Head';
      const eyeL=new THREE.Mesh(new THREE.SphereGeometry(.02,8,8),eyeMat); eyeL.name='EyeLeft';
      const bodyMesh=new THREE.Mesh(new THREE.BoxGeometry(.3,.5,.2),outfitMat); bodyMesh.name='Wolf3D_Body';
      const head=new THREE.Group(); head.name='Head'; head.add(headMesh); head.add(eyeL);
      const spine=new THREE.Group(); spine.name='Spine2';
      const shL=new THREE.Group(); shL.name='LeftShoulder';
      const shR=new THREE.Group(); shR.name='RightShoulder';
      spine.add(shL); spine.add(shR);
      g.add(head); g.add(spine); g.add(bodyMesh);
      return g;
    }
    loadRPM=async u=>{loads++; C3D.rpm=true; C3D.rpmUrl=u; C3D.group=fakeRPM(); updateStageFX(); return true};
    loadPremium=async u=>{ploads++; C3D.premium=true; C3D.premiumUrl=u; C3D.group=fakeRPM(); C3D.rpm=false; C3D.rpmUrl=''; updateStageFX(); return true};
    await wait(600);
    if(!scripts[0]) throw new Error('o boot não criou o script do Three.js (a criação não renderizou a tempo)');
    // Só AGORA o THREE existe: se ele já estivesse definido no boot, o
    // loadThree desistiria de criar o script (typeof THREE!=='undefined').
    THREE=makeThreeStub(GEO,MATS);
    skinMat=new THREE.MeshStandardMaterial({name:'Wolf3D_Skin',color:'#ffffff'});
    outfitMat=new THREE.MeshStandardMaterial({name:'Wolf3D_Outfit_Top',color:'#ffffff'});
    eyeMat=new THREE.MeshStandardMaterial({name:'Wolf3D_Eye',color:'#ffffff'});
    CRE.clsIntent='mago';
    scripts[0]._h.load(); await wait(150);
    const o={};
    o.booted=!!C3D.renderer; o.rpm=C3D.rpm; o.premium=C3D.premium; o.loads=loads; o.ploads=ploads;
    o.group=C3D.group;
    o.skinMat=skinMat; o.outfitMat=outfitMat; o.eyeMat=eyeMat;
    // expõe os controles para os testes
    globalThis.__t={skinMat,outfitMat,eyeMat,get loads(){return loads},get ploads(){return ploads}};
    return o;
  })()`);
  return { ctx, out };
}

// Percorre um grupo e devolve todos os meshes (com geometria e material).
function collectMeshes(group) {
  const out = [];
  const walk = o => {
    if (o && o.type === 'Mesh') out.push(o);
    if (o && o.children) for (const c of o.children) walk(c);
  };
  walk(group);
  return out;
}

// ---------- 0. configuração: só a classe, sem código de raça ----------
test('visual por classe: stageClassColor cobre as 5 classes + neutro; nenhum código de raça no palco', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const r = await register(base, 'cv0@teste.com');
  const ctx = makeCtx(base, { st: r.token }, 390, true);
  const out = await ctx.run(`;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    await wait(400);
    const o={};
    o.colors={};
    for(const id of Object.keys(META.classes)){CRE.clsIntent=id;o.colors[id]=stageClassColor()}
    CRE.clsIntent=''; o.colors.neutro=stageClassColor();
    o.classFx={};
    for(const id of Object.keys(META.classes)){o.classFx[id]=CLASS_FX[id].c}
    o.hasRaceFx=typeof RACE_FX!=='undefined';
    o.hasPremiumRace=typeof PREMIUM_RACE!=='undefined';
    o.hasApplyRace=typeof applyRaceToModel!=='undefined'||typeof applyRaceToPremium!=='undefined'||typeof applyRaceToRPM!=='undefined';
    return o;
  })()`);
  assert.equal(out.colors.assassino, '#a855f7');
  assert.equal(out.colors.guerreiro, '#e5484d');
  assert.equal(out.colors.mago, '#3b82f6');
  assert.equal(out.colors.paladino, '#e6b422');
  assert.equal(out.colors.guardiao, '#2fbf71');
  assert.equal(out.colors.neutro, '#a855f7', 'sem classe, o roxo do Sistema');
  assert.equal(out.classFx.mago, '#3b82f6');
  assert.equal(out.classFx.guerreiro, '#ff6b35', 'guerreiro tem brasas laranja nas partículas');
  assert.equal(out.classFx.paladino, '#ffd36b', 'paladino tem luz dourada nas partículas');
  assert.equal(out.hasRaceFx, false, 'RACE_FX não existe mais');
  assert.equal(out.hasPremiumRace, false, 'PREMIUM_RACE não existe mais');
  assert.equal(out.hasApplyRace, false, 'applyRaceTo* não existe mais');
  // Os nomes antigos só aparecem em comentários "REMOVIDO" — o que não
  // pode existir é definição ou uso: const RACE_FX, PREMIUM_RACE[...] ou
  // applyRaceTo*(...). 
  assert.doesNotMatch(code, /const RACE_FX|PREMIUM_RACE\[|applyRaceTo\w+\(/, 'nenhuma definição ou uso de tint/acessório de raça no código');
  assert.doesNotMatch(code, /function raceCard|function vCat/, 'raceCard e vCat (personalização) não existem mais');
});

// ---------- 1. palco do Mago ----------
test('visual por classe: palco do Mago — anel, portal, emblema, luz e partículas azuis', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const { ctx, out } = await bootWithFakeRPM(t, base, 'cv1@teste.com');
  assert.equal(out.booted, true);
  assert.equal(out.premium, true, 'o boot com intenção de Mago carregou o modelo premium');
  assert.equal(out.rpm, false, 'na criação não há RPM — só o modelo premium da classe');
  const res = await ctx.runMore(`;(async()=>{
    CRE.clsIntent='mago'; updateStageFX();
    const o={};
    const meshes=[];
    C3D.fx.traverse(m=>{if(m.type==='Mesh')meshes.push(m)});
    const ring=meshes.find(m=>m.geometry.type==='TorusGeometry'&&m.geometry.args[0]===.75);
    const portal=meshes.find(m=>m.geometry.type==='TorusGeometry'&&m.geometry.args[0]===.95);
    o.ringHex=ring.material.color.getHexString();
    o.ringEmissive=ring.material.emissive.getHexString();
    o.portalHex=portal.material.color.getHexString();
    o.emblemHex=C3D.fxEmblem.material.color.getHexString();
    o.groundHex=meshes.find(m=>m.geometry.type==='CircleGeometry').material.color.getHexString();
    o.bg=C3D.scene.background.getHexString();
    o.fog=C3D.scene.fog.color.getHexString();
    o.partsColor=C3D.parts.material.color.getHexString();
    o.partsCount=C3D.parts.geometry.attrs.position.array.length/3;
    o.stageLight=C3D.stageLight.color.getHexString();
    o.rimLight=C3D.rimLight?C3D.rimLight.color.getHexString():null;
    o.hasRaceLight=('raceLight' in C3D);
    o.hasRaceParts=('raceParts' in C3D);
    o.skinHex=__t.skinMat.color.getHexString();
    return o;
  })()`);
  assert.equal(res.ringHex, '3b82f6', 'anel na cor do Mago');
  assert.equal(res.ringEmissive, '3b82f6', 'anel com brilho azul');
  assert.equal(res.portalHex, '3b82f6', 'portal na cor do Mago');
  assert.equal(res.emblemHex, '3b82f6', 'emblema flutuante na cor do Mago');
  assert.equal(res.groundHex, '0a0c12', 'chão neutro escuro');
  assert.equal(res.bg, '0b0d12', 'fundo neutro (não muda por raça — não há raça)');
  assert.equal(res.fog, '0b0d12', 'névoa no tom do fundo');
  assert.equal(res.partsColor, '3b82f6', 'partículas azuis do Mago');
  assert.equal(res.partsCount, 70, '70 partículas');
  assert.equal(res.stageLight, '3b82f6', 'a luz do palco acompanha a troca de classe');
  assert.equal(res.rimLight, '3b82f6', 'a luz de contorno acompanha a troca de classe');
  assert.equal(res.hasRaceLight, false, 'sem raceLight no palco');
  assert.equal(res.hasRaceParts, false, 'sem raceParts no palco');
  assert.equal(res.skinHex, 'ffffff', 'o modelo premium não recebe tint nenhum — a pele fica a original');
});

// ---------- 2. palco do Guerreiro e troca de classe ----------
// (reescrito 2026-12-06: cada classe tem seu próprio modelo premium, então
// trocar de classe RECARREGA o GLB (um por classe); só repetir a mesma
// classe não recarrega. O anel, as partículas e a luz repintam junto.)
test('visual por classe: palco do Guerreiro é vermelho/laranja; trocar de classe troca o modelo premium e repinta tudo; mesma classe não recarrega', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const { ctx } = await bootWithFakeRPM(t, base, 'cv2@teste.com');
  const res = await ctx.runMore(`;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    const o={};
    const ringHex=()=>{let r=null;C3D.fx.traverse(m=>{if(m.type==='Mesh'&&m.geometry.type==='TorusGeometry'&&m.geometry.args[0]===.75)r=m.material.color.getHexString()});return r};
    CRE.clsIntent='guerreiro'; updateStageFX();
    o.warRing=ringHex();
    o.warParts=C3D.parts.material.color.getHexString();
    o.warLight=C3D.stageLight.color.getHexString();
    o.loadsBefore=__t.ploads;
    const groupBefore=C3D.group;
    CRE.clsIntent='assassino'; await refreshStage(); await wait(50);
    o.loadsAfter=__t.ploads;
    o.sameGroup=C3D.group===groupBefore;
    o.rogueRing=ringHex();
    o.rogueParts=C3D.parts.material.color.getHexString();
    o.rogueLight=C3D.stageLight.color.getHexString();
    const groupRogue=C3D.group;
    const loadsRogue=__t.ploads;
    CRE.clsIntent='assassino'; await refreshStage(); await wait(50);
    o.loadsSameClass=__t.ploads;
    o.sameGroupSameClass=C3D.group===groupRogue;
    o.loadsRogue=loadsRogue;
    return o;
  })()`);
  assert.equal(res.warRing, 'e5484d', 'anel do Guerreiro vermelho');
  assert.equal(res.warParts, 'ff6b35', 'partículas do Guerreiro são brasas laranja');
  assert.equal(res.warLight, 'e5484d', 'luz do palco vermelha');
  assert.equal(res.loadsBefore, 1, 'só o boot carregou o premium até aqui');
  assert.equal(res.loadsAfter, 2, 'trocar de classe carregou o modelo premium da nova classe');
  assert.equal(res.sameGroup, false, 'cada classe tem seu próprio modelo — o grupo trocou');
  assert.equal(res.rogueRing, 'a855f7', 'anel do Assassino roxo após a troca');
  assert.equal(res.rogueParts, 'a855f7', 'partículas do Assassino roxas');
  assert.equal(res.rogueLight, 'a855f7', 'luz do palco roxa após a troca');
  assert.equal(res.loadsSameClass, res.loadsRogue, 'repetir a mesma classe não recarrega o GLB');
  assert.equal(res.sameGroupSameClass, true, 'mesma classe, mesmo modelo');
});

// ---------- 3. cenário Dark Fantasy do Mago ----------
test('visual por classe: cenário do Mago — lua, torres, braseiros, cristais e círculo de runas azuis', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const { ctx } = await bootWithFakeRPM(t, base, 'cv3@teste.com');
  const res = await ctx.runMore(`;(async()=>{
    CRE.clsIntent='mago'; updateStageFX();
    const o={};
    const meshes=[];
    C3D.scenery.traverse(m=>{if(m.type==='Mesh')meshes.push(m)});
    o.hasScenery=!!C3D.scenery;
    const moon=meshes.find(m=>m.geometry.type==='CircleGeometry'&&m.geometry.args[0]===.85);
    o.moonHex=moon?moon.material.color.getHexString():null;
    o.moonPos=moon?[moon.position.x,moon.position.y,moon.position.z]:null;
    const halo=meshes.find(m=>m.geometry.type==='CircleGeometry'&&m.geometry.args[0]===1.15&&m.geometry.args[1]===32);
    o.haloOpacity=halo?halo.material.opacity:null;
    o.towers=meshes.filter(m=>m.geometry.type==='BoxGeometry'&&m.geometry.args[0]===1.1&&m.geometry.args[1]===5.2).length;
    o.towerX=meshes.filter(m=>m.geometry.type==='BoxGeometry'&&m.geometry.args[0]===1.1&&m.geometry.args[1]===5.2).map(m=>m.position.x).sort();
    o.braziers=meshes.filter(m=>m.geometry.type==='ConeGeometry'&&m.geometry.args[0]===.13&&m.geometry.args[1]===.34).length;
    o.flames=meshes.filter(m=>m.geometry.type==='ConeGeometry'&&m.geometry.args[0]===.07&&m.geometry.args[1]===.24).length;
    o.crystals=meshes.filter(m=>m.geometry.type==='OctahedronGeometry'&&m.geometry.args[0]===.07).map(m=>m.material.color.getHexString());
    const trim=meshes.find(m=>m.geometry.type==='TorusGeometry'&&m.geometry.args[0]===1.35&&m.geometry.args[1]===.03);
    o.trimHex=trim?trim.material.color.getHexString():null;
    o.runeRing=!!C3D.runeRing;
    o.runeGeo=C3D.runeRing?C3D.runeRing.geometry.type:null;
    o.runeArgs=C3D.runeRing?C3D.runeRing.geometry.args:null;
    o.runeHasMap=C3D.runeRing?!!C3D.runeRing.material.map:null;
    o.runeStroke=fake2d._strokes[fake2d._strokes.length-1];
    o.mistPlanes=(C3D.mistPlanes||[]).length;
    o.torches=(C3D.torches||[]).length;
    o.runeLightMobile=C3D.runeLight;
    return o;
  })()`);
  assert.equal(res.hasScenery, true, 'o cenário existe');
  assert.equal(res.moonHex, 'dfe6ff', 'lua cheia clara ao fundo');
  assert.deepEqual([...res.moonPos], [2.4, 3.6, -5.9], 'lua entre as torres, ao fundo');
  assert.equal(res.haloOpacity, 0.12, 'halo da lua suave');
  assert.equal(res.towers, 2, 'duas torres góticas ao fundo');
  assert.deepEqual([...res.towerX], [-4.6, 4.6], 'torres dos dois lados da lua');
  assert.equal(res.braziers, 2, 'dois braseiros com fogo');
  assert.equal(res.flames, 2, 'duas tochas com chama');
  assert.equal(res.crystals.length, 4, 'quatro cristais flutuantes');
  assert.ok(res.crystals.every(c => c === '3b82f6'), 'cristais na cor do Mago: ' + res.crystals);
  assert.equal(res.trimHex, '3b82f6', 'filete do arco na cor do Mago');
  assert.equal(res.runeRing, true, 'círculo de runas existe no chão');
  assert.equal(res.runeGeo, 'CircleGeometry');
  assert.deepEqual([...res.runeArgs], [1.15, 40], 'círculo de runas com raio 1,15');
  assert.equal(res.runeHasMap, true, 'o círculo tem a textura procedural de runas');
  assert.equal(res.runeStroke, '#3b82f6', 'as runas são desenhadas na cor do Mago');
  assert.equal(res.mistPlanes, 3, 'névoa em 3 camadas');
  assert.equal(res.torches, 2, 'duas tochas');
  assert.equal(res.runeLightMobile, null, 'no celular não há luz de baixo do círculo (só desktop)');
});

// ---------- 4. cenário do Guerreiro + luz de runas no desktop ----------
test('visual por classe: cenário do Guerreiro é vermelho; no desktop o círculo acende o personagem por baixo', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  // desktop (1280px): runeLight existe; celular (390px): não existe.
  const { ctx } = await bootWithFakeRPM(t, base, 'cv4@teste.com', 1280);
  const res = await ctx.runMore(`;(async()=>{
    CRE.clsIntent='guerreiro'; updateStageFX();
    const o={};
    const meshes=[];
    C3D.scenery.traverse(m=>{if(m.type==='Mesh')meshes.push(m)});
    o.crystals=meshes.filter(m=>m.geometry.type==='OctahedronGeometry'&&m.geometry.args[0]===.07).map(m=>m.material.color.getHexString());
    o.runeStroke=fake2d._strokes[fake2d._strokes.length-1];
    o.runeLight=!!C3D.runeLight;
    o.runeLightHex=C3D.runeLight?C3D.runeLight.color.getHexString():null;
    o.runeLightY=C3D.runeLight?C3D.runeLight.position.y:null;
    o.cameraZ=C3D.camera.position.z;
    o.cameraY=C3D.camera.position.y;
    return o;
  })()`);
  assert.ok(res.crystals.length === 4 && res.crystals.every(c => c === 'e5484d'), 'cristais na cor do Guerreiro: ' + res.crystals);
  assert.equal(res.runeStroke, '#e5484d', 'as runas são desenhadas na cor do Guerreiro');
  assert.equal(res.runeLight, true, 'no desktop há luz de baixo do círculo de runas');
  assert.equal(res.runeLightHex, 'e5484d', 'a luz de runas é da cor da classe');
  assert.equal(res.runeLightY, 0.35, 'a luz fica rente ao chão, sob o personagem');
  assert.equal(res.cameraZ, 3.7, 'câmera mais fechada no personagem (era 4,4)');
  assert.equal(res.cameraY, 1.35, 'câmera na altura do peito');
});

// ---------- 5. fallback procedural com os mesmos efeitos ----------
test('visual por classe: GLB falha → procedural com armadura da classe, sem chifre/orelha/halo', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const rr = await register(base, 'cv5@teste.com');
  const ctx = makeCtx(base, { st: rr.token }, 390, false);
  const res = await ctx.run(`;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    loadRPM=async u=>false; // GLB sempre falha (na criação o RPM nem é chamado)
    await wait(600);
    if(!scripts[0]) throw new Error('o boot não criou o script do Three.js (a criação não renderizou a tempo)');
    THREE=makeThreeStub(GEO,MATS);
    // Com intenção de classe, o boot tenta o premium: sem GLTFLoader no
    // stub ele falha e cai direto para o procedural (o RPM não é tentado).
    CRE.clsIntent='mago';
    scripts[0]._h.load(); await wait(150);
    const o={};
    o.rpmFailed=C3D.rpmFailed; o.isRpm=C3D.rpm;
    const collect=g=>{const ms=[];const w=x=>{if(x.type==='Mesh')ms.push(x);if(x.children)for(const c of x.children)w(c)};w(g);return ms};
    const skinHex=SK[1];
    // Mago no procedural
    CRE.clsIntent='mago'; CRE.skin=1; CRE.hair=1; CRE.style=0; CRE.eyes=1; CRE.outfit='armadura';
    buildCharacter3D();
    let ms=collect(C3D.group);
    o.magoHorns=ms.filter(m=>m.geometry.type==='ConeGeometry'&&(m.geometry.args[1]===.26||m.geometry.args[1]===.22)).length;
    o.magoSkin=ms.some(m=>m.material&&m.material.color&&m.material.color.getHexString()===skinHex.slice(1));
    o.magoArmor=ms.some(m=>m.material&&m.material.color&&m.material.color.getHexString()==='3b82f6');
    o.magoRing=ms.filter(m=>m.geometry.type==='TorusGeometry'&&m.geometry.args[0]===.75).map(m=>m.material.color.getHexString());
    o.magoHighTorus=ms.filter(m=>m.geometry.type==='TorusGeometry'&&m.position.y>1.5).length;
    o.magoParts=C3D.parts?C3D.parts.material.color.getHexString():null;
    // Paladino no procedural: armadura dourada, sem halo
    CRE.clsIntent='paladino'; buildCharacter3D();
    ms=collect(C3D.group);
    o.palArmor=ms.some(m=>m.material&&m.material.color&&m.material.color.getHexString()==='e6b422');
    o.palHorns=ms.filter(m=>m.geometry.type==='ConeGeometry'&&(m.geometry.args[1]===.26||m.geometry.args[1]===.22)).length;
    o.palHighTorus=ms.filter(m=>m.geometry.type==='TorusGeometry'&&m.position.y>1.5).length;
    o.palRing=ms.filter(m=>m.geometry.type==='TorusGeometry'&&m.geometry.args[0]===.75).map(m=>m.material.color.getHexString());
    return o;
  })()`);
  assert.equal(res.rpmFailed, false, 'na criação o RPM nem é tentado — o premium falhou e caiu direto para o procedural');
  assert.equal(res.isRpm, false, 'caiu para o procedural');
  assert.equal(res.magoHorns, 0, 'procedural Mago não tem chifre nem orelha');
  assert.equal(res.magoSkin, true, 'a pele do procedural é a fixa SK[1], sem tint');
  assert.equal(res.magoArmor, true, 'a armadura do procedural é azul (Mago)');
  assert.deepEqual([...res.magoRing], ['3b82f6'], 'o anel do procedural é azul (Mago)');
  assert.equal(res.magoHighTorus, 0, 'nenhum halo acima da cabeça no procedural');
  assert.equal(res.magoParts, '3b82f6', 'partículas do procedural azuis (Mago)');
  assert.equal(res.palArmor, true, 'a armadura do procedural é dourada (Paladino)');
  assert.equal(res.palHorns, 0, 'procedural Paladino não tem chifre nem orelha');
  assert.equal(res.palHighTorus, 0, 'procedural Paladino não tem halo');
  assert.deepEqual([...res.palRing], ['e6b422'], 'o anel do procedural é dourado (Paladino)');
});

// ---------- 6. avatar 2D (Perfil, Arena, fallback) ----------
test('visual por classe: avatar 2D tem a cor da classe e a mesma estrutura em todas as classes', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const r = await register(base, 'cv6@teste.com');
  const ctx = makeCtx(base, { st: r.token }, 390, true);
  const out = await ctx.run(`;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    await wait(400);
    const o={};
    o.svgs={};
    for(const id of ['guerreiro','mago','assassino','paladino','guardiao']) o.svgs[id]=avatar(fighterState(id,1),56);
    o.skin=SK[1];
    return o;
  })()`);
  const colors = { guerreiro: '#e5484d', mago: '#3b82f6', assassino: '#a855f7', paladino: '#e6b422', guardiao: '#2fbf71' };
  for (const [id, color] of Object.entries(colors)) {
    assert.match(out.svgs[id], new RegExp(color.replace('#', '#')), id + ' 2D tem o corpo na cor da classe');
    assert.match(out.svgs[id], new RegExp(out.skin.replace('#', '#')), id + ' 2D tem a pele fixa SK[1]');
  }
  // A estrutura é idêntica entre as classes: só a cor muda.
  const normalized = Object.values(out.svgs).map(s => s.replace(/#[0-9a-f]{6}/gi, '#C'));
  assert.ok(normalized.every(s => s === normalized[0]), 'o SVG 2D é o mesmo para as 5 classes, só a cor muda');
  for (const id of Object.keys(colors)) {
    assert.doesNotMatch(out.svgs[id], /#3a0d0d/, id + ' 2D não tem chifre');
    assert.doesNotMatch(out.svgs[id], /M38 46 L24 34/, id + ' 2D não tem orelha pontuda');
  }
});
