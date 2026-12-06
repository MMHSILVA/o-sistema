process.env.DB_FILE = ':memory:'; process.env.SECRET = 'x'; delete process.env.DATABASE_URL;
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('fs'), path = require('path');
const { createServer } = require('../server');

// V2.3 — RPM como modelo PRINCIPAL + performance da criação.
// 1. (reescrito 2026-12-06) O palco 3D da criação NÃO abre com
//    personagem: sem classe pretendida, mostra só cenário e runas; com
//    classe, mostra o modelo premium dela. O RPM de exemplo nunca carrega
//    na criação — só existe no Perfil (rpmStageUrl/rpmSaveUrl).
// 2. Performance: trocar de classe/opção era lento e às vezes a troca nem
//    acontecia. Causas encontradas no código:
//    (a) refreshStage() descartava a troca feita durante um carregamento
//        de GLB (trava `if(C3D.rpmLoading)return`);
//    (b) dois carregamentos de GLB em sequência corriam sem token — o
//        mais lento vencia, não o mais recente;
//    (c) cada clique recriava o HTML do palco e deixava o canvas do 3D
//        órfão no div antigo (o renderer existia, mas fora do DOM);
//    (d) cada clique reconstruía o modelo 3D na hora, sem debounce.
//    Correção: geração (rpmGen) por refreshStage, debounce de 150ms no
//    palco, canvas reanexado ao novo div (renderer/cena/câmera intactos)
//    e Three.js carregado uma única vez.

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const code = /<script>([\s\S]*)<\/script>/.exec(html)[1];
const GOOD = 'https://models.readyplayer.me/646d9dcdc8a5f5bddbfac913.glb';
const GOOD2 = 'https://models.readyplayer.me/67be034c9fab1c21c486eb14.glb';
const LOCAL1 = '/vendor/avatars/aventureiro.glb';
const LOCAL2 = '/vendor/avatars/heroina.glb';

// Stub de THREE com gravação de geometrias/materiais (para conferir
// escudo, rosto, aura e efeitos por classe sem um navegador de verdade).
function makeThreeStub(GEO, MATS) {
  class Renderer {
    constructor(o) { Renderer.count = (Renderer.count || 0) + 1; Renderer.lastOpts = o; this.domElement = o.canvas; this.opts = o; }
    setPixelRatio() {} setSize() {} dispose() {} render() {}
  }
  Renderer.count = 0; Renderer.lastOpts = null;
  const pos = () => ({ x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } });
  const scl = () => ({ x: 1, y: 1, z: 1, set(x, y, z) { this.x = x; this.y = y; this.z = z; }, setScalar(s) { this.x = s; this.y = s; this.z = s; } });
  class Group {
    constructor() { this.type = 'Group'; this.children = []; this.position = pos(); this.rotation = { x: 0, y: 0, z: 0 }; this.scale = scl(); }
    add(o) { o.parent = this; this.children.push(o); return o; }
    remove(o) { this.children = this.children.filter(c => c !== o); return o; }
    traverse(fn) { fn(this); for (const c of [...this.children]) { if (c.traverse) c.traverse(fn); else fn(c); } }
  }
  class Mesh {
    constructor(geo, mat) { this.type = 'Mesh'; this.geometry = geo; this.material = mat; this.position = pos(); this.rotation = { x: 0, y: 0, z: 0 }; this.scale = scl(); }
    traverse(fn) { fn(this); }
  }
  const geoCls = name => class { constructor(...a) { this.type = name; this.args = a; GEO.push(this); } dispose() {} };
  class Mat {
    constructor(o) { this.opts = o || {}; MATS.push({ kind: 'Mat', ...this.opts }); }
    dispose() {}
  }
  class PointsMat {
    constructor(o) { this.opts = o || {}; MATS.push({ kind: 'PointsMaterial', ...this.opts }); }
    dispose() {}
  }
  class Points {
    constructor(geo, mat) { this.type = 'Points'; this.geometry = geo; this.material = mat; this.rotation = { x: 0, y: 0, z: 0 }; }
    traverse(fn) { fn(this); }
  }
  class BufferGeometry { constructor() { this.attrs = {}; } setAttribute(n, a) { this.attrs[n] = a; } dispose() {} }
  class BufferAttribute { constructor(arr, size) { this.array = arr; this.itemSize = size; } }
  class Camera { constructor() { this.position = pos(); this.aspect = 1; } lookAt() {} updateProjectionMatrix() {} }
  class Light { constructor() { this.position = pos(); } }
  return {
    WebGLRenderer: Renderer, Scene: Group, PerspectiveCamera: Camera,
    AmbientLight: Light, DirectionalLight: Light, PointLight: Light,
    Group, Mesh, Points, PointsMaterial: PointsMat, MeshStandardMaterial: Mat,
    BufferGeometry, BufferAttribute,
    TorusGeometry: geoCls('TorusGeometry'), CircleGeometry: geoCls('CircleGeometry'),
    CylinderGeometry: geoCls('CylinderGeometry'), SphereGeometry: geoCls('SphereGeometry'),
    ConeGeometry: geoCls('ConeGeometry'), BoxGeometry: geoCls('BoxGeometry'),
    OctahedronGeometry: geoCls('OctahedronGeometry'),
    _Renderer: Renderer,
  };
}

function makeCtx(base, store, width, withThree) {
  const els = {}, handlers = {}, scripts = [], GEO = [], MATS = [];
  let canvasCtx = {};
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
    makeThreeStub, GEO, MATS, els, scripts, document_handlers: handlers, GOOD, GOOD2, LOCAL1, LOCAL2,
  };
  if (withThree) sandbox.THREE = makeThreeStub(GEO, MATS);
  vm.createContext(sandbox);
  return {
    sandbox, els, handlers, scripts, GEO, MATS,
    setCanvasCtx(v) { canvasCtx = v; },
    run(harness) { return vm.runInContext(code + harness, sandbox); },
  };
}

const wait = ms => new Promise(r => setTimeout(r, ms));
async function register(base, email) {
  const x = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, pass: 'senha-forte-1' }) });
  return x.json();
}

// ---------- código-fonte: as peças da correção existem ----------
test('rpm padrão: rpmStageUrl, geração, debounce e evoScale existem no código', () => {
  assert.match(html, /function rpmStageUrl\(\)/);
  assert.match(html, /rpmOff/);
  assert.match(html, /C3D\.rpmGen/);
  assert.match(html, /function scheduleStage\(\)/);
  assert.match(html, /150/);
  assert.match(html, /function evoScale\(lv\)/);
  assert.match(html, /CLASS_FX/);
  assert.match(html, /OctahedronGeometry/);
  assert.match(html, /a armadura e os equipamentos continuam no modelo do Sistema/);
});

// ---------- 1. sem classe, o palco não carrega personagem ----------
test('rpm padrão: sem classe pretendida, o palco da criação não carrega personagem nenhum — só cenário e runas', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const r = await register(base, 'rpd1@teste.com');
  const ctx = makeCtx(base, { st: r.token }, 390, true);
  const out = await ctx.run(`;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    const rpmLoads=[];
    loadRPM=async u=>{rpmLoads.push(u); C3D.rpm=true; C3D.rpmUrl=u; C3D.group=new THREE.Group(); updateStageFX(); return true};
    await wait(400);
    const o={};
    o.defaultUrl=rpmStageUrl();
    o.loads=rpmLoads.slice();
    o.rpmUrl=C3D.rpmUrl; o.isRpm=C3D.rpm;
    o.group=C3D.group;
    o.stage=stageHTML();
    o.urls=rpmStageUrls();
    o.saveUrl=rpmSaveUrl();
    o.effDefault=rpmStageUrls()[0]===LOCAL1&&rpmStageUrls()[1]===GOOD&&rpmSaveUrl()===GOOD;
    return o;
  })()`);
  assert.equal(out.defaultUrl, LOCAL1, 'sem URL própria, o palco usa o GLB local vendado do Aventureiro primeiro');
  assert.equal(out.loads.length, 0, 'sem classe pretendida, nenhum carregamento aconteceu no boot');
  assert.equal(out.rpmUrl, '');
  assert.equal(out.isRpm, false);
  assert.equal(out.group, null, 'nenhum modelo no palco — só cenário e runas');
  assert.equal(out.effDefault, true, 'local primeiro, remoto como fallback, e o que vai para o servidor continua sendo a URL remota');
  assert.equal(JSON.stringify(out.urls), JSON.stringify([LOCAL1, GOOD]), 'ordem: local primeiro, remoto como fallback');
  assert.match(out.stage, /Escolha uma classe para ver o modelo 3D dela no palco/, 'a legenda avisa que falta escolher a classe');
});

// ---------- 2. trocar de exemplo ----------
test('rpm padrão: trocar para o exemplo Heroína no Perfil funciona e o palco usa ela', async (t) => {
  // (reescrito 2026-12-06: o exemplo Heroína agora é escolhido no Perfil,
  // não mais na criação — a aba de RPM da criação saiu com a personalização.)
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const r = await register(base, 'rpd2@teste.com');
  // personagem já criado: o boot abre direto no Perfil
  await fetch(base + '/api/act', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + r.token }, body: JSON.stringify({ a: 'create', name: 'Zed', avatar: {} }) });
  const ctx = makeCtx(base, { st: r.token }, 390, true);
  const out = await ctx.run(`;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    const rpmLoads=[];
    loadRPM=async u=>{rpmLoads.push(u); C3D.rpm=true; C3D.rpmUrl=u; C3D.group=new THREE.Group(); updateStageFX(); return true};
    await wait(400);
    const o={};
    const click=async(a,data={})=>{const b={dataset:{a,...data},disabled:false};await document_handlers.click({target:{closest:()=>b},preventDefault(){}});await wait(80)};
    o.before=CRE.rpmUrl;
    await click('rpmExample',{i:1}); await wait(200);
    o.afterExample=ST.avatar.rpmUrl;
    await click('tab',{k:'pf'}); await wait(100);
    await click('prof3d'); await wait(400);
    o.creRpm=CRE.rpmUrl;
    o.rpmUrl=C3D.rpmUrl; o.loads=rpmLoads.slice();
    return o;
  })()`);
  assert.equal(out.before, '');
  assert.equal(out.afterExample, GOOD2);
  assert.equal(out.creRpm, GOOD2, 'o palco 3D do Perfil sincroniza a URL da Heroína');
  assert.equal(out.rpmUrl, LOCAL2, 'o palco carregou o GLB local da Heroína primeiro');
  assert.ok(out.loads.includes(LOCAL2));
});

// ---------- 3. token: a troca mais recente vence ----------
test('performance: duas trocas de avatar em sequência — a última vence, não a mais lenta', async (t) => {
  // (reescrito 2026-12-06: o boot da criação não carrega mais o exemplo —
  // sem classe, nenhum carregamento acontece. As trocas aqui usam URLs
  // próprias (não exemplos), que carregam sozinhas, sem fallback.)
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const r = await register(base, 'rpd3@teste.com');
  const ctx = makeCtx(base, { st: r.token }, 390, true);
  const out = await ctx.run(`;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    const applied=[], pending=[];
    loadRPM=async u=>{ const myGen=C3D.rpmGen; let res; const p=new Promise(r=>{res=r}); pending.push({u,res}); await p; if(myGen!==C3D.rpmGen) return false; applied.push(u); C3D.rpm=true; C3D.rpmUrl=u; C3D.group=new THREE.Group(); updateStageFX(); return true; };
    await wait(400);
    const o={};
    o.bootLoads=pending.length; // 0 — sem classe, o boot não carrega nada
    o.bootApplied=applied.slice();
    // troca A (lenta) e, antes dela terminar, troca B (rápida)
    const U1='https://models.readyplayer.me/aaaa1111.glb';
    const U2='https://models.readyplayer.me/bbbb2222.glb';
    CRE.rpmUrl=U1; const p1=refreshStage();
    CRE.rpmUrl=U2; const p2=refreshStage();
    pending[1].res(); await p2; await wait(20);
    pending[0].res(); await p1; await wait(20);
    o.applied=applied.slice();
    o.rpmUrl=C3D.rpmUrl;
    return o;
  })()`);
  assert.equal(out.bootLoads, 0, 'o boot não carregou nada — criação sem classe pretendida');
  assert.equal(out.bootApplied.length, 0);
  assert.equal(out.applied.length, 1, 'só o carregamento mais recente é aplicado');
  assert.equal(out.applied[0], 'https://models.readyplayer.me/bbbb2222.glb');
  assert.equal(out.rpmUrl, 'https://models.readyplayer.me/bbbb2222.glb', 'a última troca é a que fica');
});

// ---------- 4. fallback em camadas ----------
test('rpm padrão: GLB premium falha → procedural; procedural falha → mensagem de erro no palco', async (t) => {
  // (reescrito 2026-12-06: na criação o RPM nem é tentado — com classe
  // pretendida, o boot tenta o premium; sem GLTFLoader no stub ele falha
  // e cai direto para o procedural.)
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const r = await register(base, 'rpd4@teste.com');
  const ctx = makeCtx(base, { st: r.token }, 390, true);
  const out = await ctx.run(`;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    let builds=0; const _b=buildCharacter3D;
    buildCharacter3D=function(){builds++; return _b.apply(this,arguments)};
    loadRPM=async u=>false; // GLB sempre falha (offline)
    await wait(400);
    const o={};
    // (o boot reseta CRE via resetCRE() — a intenção só vale depois dele)
    CRE.clsIntent='mago'; // com classe, tenta o premium (falha no stub) e cai para o procedural
    await refreshStage(); await wait(50);
    o.rpmFailed=C3D.rpmFailed; o.buildsAfterFail=builds; o.isRpm=C3D.rpm;
    o.msgHidden=($('stageMsg')||{}).style?($('stageMsg').style.display||'(visível)'):'?';
    // agora o procedural também falha
    buildCharacter3D=()=>{throw new Error('procedural quebrou')};
    C3D.rpmFailed=false; C3D.rpmFailedUrls=[];
    await refreshStage(); await wait(50);
    o.msgAfterProcFail=($('stageMsg').style.display===undefined)?'?':$('stageMsg').style.display;
    o.msgText=$('stageMsg').innerHTML;
    return o;
  })()`);
  assert.equal(out.rpmFailed, false, 'na criação o RPM nem é tentado — o premium falhou e caiu direto para o procedural');
  assert.equal(out.isRpm, false);
  assert.ok(out.buildsAfterFail >= 1, 'caiu para o modelo procedural');
  assert.equal(out.msgAfterProcFail, '', 'procedural falhou → a mensagem de erro aparece no palco');
  assert.match(out.msgText, /Tentar o 3D novamente/, 'a mensagem orienta a tentar o 3D de novo');
  assert.doesNotMatch(out.msgText, /av-breathe/, 'nenhum boneco 2D no palco');
});

// ---------- 5. performance: 1 load, 1 renderer, última raça vence ----------
test('performance: trocas rápidas de classe — última vence, Three.js carrega 1 vez, renderer não é recriado', async (t) => {
  // (reescrito 2026-12-06: as trocas rápidas agora são de intenção de
  // classe, não de raça. Com a intenção definida, o refreshStage tenta o
  // premium primeiro — no stub o GLTFLoader não existe e ele cai para o
  // procedural. O RPM não é tentado na criação.)
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const r = await register(base, 'rpd5@teste.com');
  const ctx = makeCtx(base, { st: r.token }, 390, false);
  const out = await ctx.run(`;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    await wait(400);
    const o={};
    const click=async(a,data={})=>{const b={dataset:{a,...data},disabled:false};await document_handlers.click({target:{closest:()=>b},preventDefault(){}})};
    o.scriptsAfterBoot=scripts.length;
    o.firstSrc=scripts[0]?scripts[0].src:'';
    // 4 trocas de classe em sequência, sem esperar o 3D entre elas
    await click('ccls',{k:'mago'});
    await click('ccls',{k:'guerreiro'});
    await click('ccls',{k:'assassino'});
    await click('ccls',{k:'paladino'});
    o.intentAfterClicks=CRE.clsIntent;
    o.scriptsAfterClicks=scripts.length;
    // agora o arquivo local responde: o 3D sobe
    THREE=makeThreeStub(GEO,MATS);
    loadRPM=async u=>{C3D.rpm=true; C3D.rpmUrl=u; C3D.group=new THREE.Group(); updateStageFX(); return true};
    scripts[0]._h.load(); await wait(300);
    o.rendererAfterLoad=THREE._Renderer.count;
    o.rpmAfterLoad=C3D.rpm;
    o.groupAfterLoad=!!C3D.group;
    // mais trocas rápidas com o 3D já no ar
    await click('ccls',{k:'mago'});
    await click('ccls',{k:'guerreiro'});
    await click('ccls',{k:'paladino'});
    await wait(350);
    o.intentFinal=CRE.clsIntent;
    o.rendererFinal=THREE._Renderer.count;
    o.scriptsFinal=scripts.length;
    return o;
  })()`);
  assert.equal(out.scriptsAfterBoot, 1, 'o Three.js é pedido 1 vez no boot');
  assert.equal(out.firstSrc, '/vendor/three.min.js', 'primeiro o arquivo local');
  assert.equal(out.intentAfterClicks, 'paladino', 'a última classe clicada é a que fica');
  assert.equal(out.scriptsAfterClicks, 1, 'trocas rápidas não recarregam o Three.js');
  assert.equal(out.rendererAfterLoad, 1, 'o renderer é criado 1 vez');
  assert.equal(out.rpmAfterLoad, false, 'na criação não há RPM — o modelo é o premium/procedural da classe');
  assert.equal(out.groupAfterLoad, true, 'o modelo da classe subiu quando o 3D carregou');
  assert.equal(out.intentFinal, 'paladino', 'trocas com o 3D no ar: última vence');
  assert.equal(out.rendererFinal, 1, 'o renderer NÃO é recriado a cada troca');
  assert.equal(out.scriptsFinal, 1, 'o Three.js continua carregado 1 única vez');
});

// ---------- 6. procedural melhorado ----------
test('procedural: escudo não cobre o corpo, cabeça menor com rosto, armadura continua no modelo do Sistema', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const r = await register(base, 'rpd6@teste.com');
  const ctx = makeCtx(base, { st: r.token }, 390, true);
  const out = await ctx.run(`;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    loadRPM=async u=>{C3D.rpm=true; C3D.rpmUrl=u; C3D.group=new THREE.Group(); updateStageFX(); return true};
    await wait(400);
    const o={};
    CRE.clsIntent='paladino'; CRE.outfit='armadura';
    GEO.length=0; MATS.length=0;
    buildCharacter3D();
    const geos=GEO.slice();
    const shields=geos.filter(g=>g.type==='CylinderGeometry'&&g.args[2]===0.05);
    o.shieldRadii=shields.map(g=>g.args[0]);
    o.hasMouth=geos.some(g=>g.type==='BoxGeometry'&&g.args[0]===0.07&&g.args[1]===0.014);
    o.hasNose=geos.some(g=>g.type==='ConeGeometry'&&g.args[0]===0.018);
    o.headRadii=geos.filter(g=>g.type==='SphereGeometry').map(g=>g.args[0]);
    o.hasPeitoral=geos.some(g=>g.type==='BoxGeometry'&&g.args[0]===0.5&&g.args[1]===0.38);
    return o;
  })()`);
  assert.ok(out.shieldRadii.length >= 1, 'o escudo existe');
  assert.ok(out.shieldRadii.every(r => r <= 0.15), 'escudo com no máximo 60% da largura do torso (.3 de diâmetro)');
  assert.equal(out.hasMouth, true, 'o rosto tem boca');
  assert.equal(out.hasNose, true, 'o rosto tem nariz');
  assert.ok(out.headRadii.includes(0.18), 'cabeça menor (.18, antes .22)');
  assert.ok(!out.headRadii.includes(0.22), 'a cabeça gigante antiga sumiu');
  assert.equal(out.hasPeitoral, true, 'a armadura continua no modelo do Sistema');
});

// ---------- 7. FX do RPM: aura evolui, efeitos por classe, emblema ----------
test('rpm: aura evolui com o nível, efeitos mudam com a classe, emblema de rank existe', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const r = await register(base, 'rpd7@teste.com');
  const ctx = makeCtx(base, { st: r.token }, 390, true);
  const out = await ctx.run(`;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    loadRPM=async u=>{C3D.rpm=true; C3D.rpmUrl=u; C3D.group=new THREE.Group(); updateStageFX(); return true};
    await wait(400);
    const o={};
    const lastPointsColor=()=>{const ps=MATS.filter(m=>m.kind==='PointsMaterial'); return ps.length?ps[ps.length-1].color:null};
    const ringRadii=()=>GEO.filter(g=>g.type==='TorusGeometry').map(g=>g.args[0]);
    CRE.level=1; CRE.clsIntent=''; GEO.length=0; MATS.length=0;
    updateStageFX();
    o.ringLv1=ringRadii();
    o.emblemLv1=GEO.some(g=>g.type==='OctahedronGeometry');
    CRE.level=50; CRE.clsIntent='mago'; GEO.length=0; MATS.length=0;
    updateStageFX();
    o.ringLv50=ringRadii();
    o.particlesMago=lastPointsColor();
    o.emblemLv50=GEO.some(g=>g.type==='OctahedronGeometry');
    CRE.clsIntent='guerreiro'; GEO.length=0; MATS.length=0;
    updateStageFX();
    o.particlesGuerreiro=lastPointsColor();
    CRE.clsIntent='paladino'; GEO.length=0; MATS.length=0;
    updateStageFX();
    o.particlesPaladino=lastPointsColor();
    CRE.clsIntent='assassino'; GEO.length=0; MATS.length=0;
    updateStageFX();
    o.particlesAssassino=lastPointsColor();
    return o;
  })()`);
  assert.ok(out.ringLv1.includes(0.75), 'nível 1: aura no tamanho base');
  assert.ok(out.ringLv50.some(r => Math.abs(r - 0.975) < 0.001), 'nível 50: aura maior (.75 × 1.3)');
  assert.equal(out.emblemLv1, true, 'emblema de rank existe no palco');
  assert.equal(out.emblemLv50, true);
  assert.equal(out.particlesMago, '#3b82f6', 'mago: partículas azuis');
  assert.equal(out.particlesGuerreiro, '#ff6b35', 'guerreiro: brasas vermelhas/laranja');
  assert.equal(out.particlesPaladino, '#ffd36b', 'paladino: luz dourada');
  assert.equal(out.particlesAssassino, '#a855f7', 'assassino: sombras roxas');
});

// ---------- 8. canvas preservado no re-render ----------
test('performance: o canvas do 3D sobrevive ao re-render da criação', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const r = await register(base, 'rpd8@teste.com');
  const ctx = makeCtx(base, { st: r.token }, 390, true);
  const out = await ctx.run(`;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    loadRPM=async u=>{C3D.rpm=true; C3D.rpmUrl=u; C3D.group=new THREE.Group(); updateStageFX(); return true};
    await wait(400);
    const o={};
    o.rendererBefore=THREE._Renderer.count;
    const canvas=C3D.renderer.domElement;
    o.canvasOk=!!canvas;
    // simula o parser recriando o div do palco a cada render()
    delete els['stage3d'];
    const click=async(a,data={})=>{const b={dataset:{a,...data},disabled:false};await document_handlers.click({target:{closest:()=>b},preventDefault(){}});await wait(80)};
    await click('ccls',{k:'mago'});
    o.clsIntent=CRE.clsIntent;
    o.canvasInNewStage=($('stage3d').children||[]).includes(canvas);
    o.holderIsNew=C3D.holder===$('stage3d');
    o.rendererAfter=THREE._Renderer.count;
    return o;
  })()`);
  assert.equal(out.canvasOk, true);
  assert.equal(out.clsIntent, 'mago');
  assert.equal(out.canvasInNewStage, true, 'o mesmo canvas foi reanexado ao novo div do palco');
  assert.equal(out.holderIsNew, true);
  assert.equal(out.rendererBefore, 1);
  assert.equal(out.rendererAfter, 1, 'nenhum renderer novo foi criado');
});

// ---------- 9. Despertar salva o exemplo por padrão ----------
test('rpm padrão: Despertar sem tocar no RPM salva o exemplo Aventureiro no personagem', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const r = await register(base, 'rpd9@teste.com');
  const store = { st: r.token };
  const ctx = makeCtx(base, store, 390, false);
  const out = await ctx.run(`;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms)); await wait(400);
    const out={};
    const click=async(a,data={})=>{const b={dataset:{a,...data},disabled:false};await document_handlers.click({target:{closest:()=>b},preventDefault(){}});await wait(80)};
    $('cn').value='Rin';
    await click('cnext'); await click('cnext');
    out.step3=$('app').innerHTML;
    await click('cawake'); await wait(3000);
    out.created=ST.created; out.savedRpm=ST.avatar&&ST.avatar.rpmUrl; out.name=ST.name;
    return out;
  })()`);
  assert.match(out.step3, /Sem classe pretendida/, 'sem classe, o Despertar avisa que o palco mostra só cenário e runas');
  assert.equal(out.created, true);
  assert.equal(out.savedRpm, GOOD, 'o personagem nasce com o avatar realista de exemplo');
  assert.equal(out.name, 'Rin');
});

// ---------- 10. o exemplo não carrega mais na criação ----------
test('rpm padrão: sem classe, a criação não carrega o exemplo — só cenário e runas', async (t) => {
  // (reescrito 2026-12-06: o exemplo padrão do RPM não carrega mais no
  // palco da criação. Sem classe pretendida, o palco mostra só cenário e
  // runas; o exemplo continua sendo o padrão do Perfil, via
  // rpmStageUrl/rpmSaveUrl — coberto em test/rpm.test.js.)
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const r = await register(base, 'rpd10@teste.com');
  const ctx = makeCtx(base, { st: r.token }, 390, true);
  const out = await ctx.run(`;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    loadRPM=async u=>{C3D.rpm=true; C3D.rpmUrl=u; C3D.group=new THREE.Group(); updateStageFX(); return true};
    await wait(400);
    const o={};
    o.defaultUrl=rpmStageUrl();
    o.creation=$('app').innerHTML;
    o.isRpm=C3D.rpm; o.rpmUrl=C3D.rpmUrl; o.group=C3D.group;
    return o;
  })()`);
  assert.equal(out.defaultUrl, LOCAL1, 'o padrão do Perfil continua sendo o GLB local do exemplo');
  assert.equal(out.rpmUrl, '', 'nenhum avatar carregou no palco da criação');
  assert.equal(out.isRpm, false);
  assert.equal(out.group, null, 'sem classe, o palco não tem personagem');
  assert.doesNotMatch(out.creation, /crpmClear|ccat/, 'a criação não tem botão de desligar o RPM nem aba de RPM');
});
