process.env.DB_FILE = ':memory:'; process.env.SECRET = 'x'; delete process.env.DATABASE_URL;
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('fs'), path = require('path');
const { createServer } = require('../server');

// HOTFIX V2.3 — 3D robusto no celular + Modo 2D premium.
// O bug: o palco carregava o Three.js de UM único CDN e marcava
// C3D.failed=true para sempre na primeira falha, sem retry e sem dizer o
// motivo. Estes testes simulam a falha (CDN bloqueado, WebGL ausente) no
// navegador do usuário e conferem a correção — e o 2D premium que aparece
// no lugar, na criação, no Perfil e no card da Arena.

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const code = /<script>([\s\S]*)<\/script>/.exec(html)[1];

// Stub de THREE para o vm: renderer, cena, câmera e luzes suficientes para
// o init3D() rodar até o refreshStage() (que o harness substitui).
function makeThreeStub() {
  class Renderer {
    constructor(o) { Renderer.lastOpts = o; Renderer.count = (Renderer.count || 0) + 1; this.opts = o; }
    setPixelRatio() {} setSize() {} dispose() {} render() {}
  }
  Renderer.count = 0; Renderer.lastOpts = null;
  class Scene { constructor() { this.children = []; } add(o) { this.children.push(o); return o; } }
  class Camera { constructor() { this.position = { set() {} }; this.aspect = 1; } lookAt() {} updateProjectionMatrix() {} }
  class Light { constructor() { this.position = { set() {} }; } }
  return { WebGLRenderer: Renderer, Scene, PerspectiveCamera: Camera, AmbientLight: Light, DirectionalLight: Light, PointLight: Light, _Renderer: Renderer };
}

function makeSandbox(base, store, width) {
  const els = {}, handlers = {}, scripts = [];
  let canvasCtx = {}; // o harness troca para null para simular "sem WebGL"
  const el = () => ({ innerHTML: '', textContent: '', className: '', value: '', style: { setProperty() {} }, dataset: {}, querySelector: () => el(), querySelectorAll: () => [], appendChild() {}, clientWidth: 320, clientHeight: 400, addEventListener() {} });
  const scriptStub = () => { const s = { _h: {}, async: true, src: '', addEventListener(t, f) { this._h[t] = f; } }; return s; };
  const canvasStub = () => ({ getContext: () => canvasCtx, addEventListener() {}, style: {}, setPointerCapture() {} });
  const sandbox = {
    document: {
      getElementById: id => els[id] || (els[id] = el()),
      addEventListener: (t, f) => { handlers[t] = f; }, querySelector: () => null, querySelectorAll: () => [],
      body: { dataset: {} }, documentElement: { style: { setProperty() {} } },
      head: { appendChild: s => { scripts.push(s); } },
      getElementsByTagName: () => [{ appendChild: s => { scripts.push(s); } }],
      hidden: false,
      createElement: tag => tag === 'script' ? scriptStub() : tag === 'canvas' ? canvasStub() : { getContext: () => ({}), style: {}, addEventListener() {}, appendChild() {} },
    },
    window: { innerWidth: width, devicePixelRatio: 2, addEventListener() {} },
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    location: { hash: '', pathname: '/' }, history: { replaceState() {} }, navigator: {}, confirm: () => true, console,
    fetch: (u, o) => fetch(base + u, o), setInterval: () => 0, setTimeout, clearTimeout,
    requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false }),
    URL, Intl, Date, Math, JSON, Promise,
    makeThreeStub, __setCanvasCtx: v => { canvasCtx = v; },
    scripts, document_handlers: handlers,
  };
  vm.createContext(sandbox);
  return {
    sandbox, els, handlers, scripts,
    setCanvasCtx(v) { canvasCtx = v; },
    run(harness) { return vm.runInContext(code + harness, sandbox); },
  };
}

const wait = ms => new Promise(r => setTimeout(r, ms));
async function register(base, email) {
  const x = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, pass: 'senha-forte-1' }) });
  return x.json();
}
async function act(base, tok, b) {
  const x = await fetch(base + '/api/act', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify(b) });
  return x.json();
}

// ---------- 1. cadeia de CDNs, mensagem específica e retry ----------
test('hotfix 3D: cadeia local + CDNs — falha do local, do 1º e do 2º CDN; falha total dá motivo específico e retry funciona', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const r = await register(base, 'hf1@teste.com');
  const store = { st: r.token };
  const ctx = makeSandbox(base, store, 390);
  const out = await ctx.run(`;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms)); await wait(400);
    const o={};
    // boot: o 3D é tentado PRIMEIRO pelo arquivo LOCAL (/vendor/, mesma origem)
    o.scripts0=scripts.length; o.firstSrc=scripts[0]?scripts[0].src:'';
    o.loadingAfterBoot=C3D.loading;
    // local falha -> tenta o 1º CDN (jsdelivr)
    scripts[0]._h.error(); o.afterErr1={n:scripts.length,src:scripts[1]?scripts[1].src:'',failed:C3D.failed};
    // CDN 1 falha -> tenta o 2º (cdnjs)
    scripts[1]._h.error(); o.afterErr2={n:scripts.length,src:scripts[2]?scripts[2].src:'',failed:C3D.failed};
    // CDN 2 falha -> tenta o 3º (unpkg), ainda sem falha definitiva
    scripts[2]._h.error(); o.afterErr3a={n:scripts.length,src:scripts[3]?scripts[3].src:'',failed:C3D.failed};
    // CDN 3 falha -> falha total, com motivo ESPECÍFICO
    scripts[3]._h.error();
    o.afterErr3={failed:C3D.failed,reason:C3D.failReason,msg:failReasonMsg(),toast:$('toast').textContent,msgShown:($('stageMsg')||{}).style?($('stageMsg').style.display||'(vazio)'):'?'};
    o.stageFailed=stageHTML();
    // "Girar personagem" com 3D falhado TENTA DE NOVO (não só mostra toast)
    await document_handlers.click({target:{closest:()=>({dataset:{a:'c3drot'},disabled:false})},preventDefault(){}}); await wait(60);
    o.afterRot={failed:C3D.failed,reason:C3D.failReason,n:scripts.length,src:scripts[4]?scripts[4].src:''};
    // falha total de novo, agora pelo botão "Tentar o 3D novamente"
    scripts[4]._h.error(); scripts[5]._h.error(); scripts[6]._h.error(); scripts[7]._h.error();
    o.failedAgain={failed:C3D.failed,reason:C3D.failReason};
    await document_handlers.click({target:{closest:()=>({dataset:{a:'c3dretry'},disabled:false})},preventDefault(){}}); await wait(60);
    o.afterRetry={failed:C3D.failed,reason:C3D.failReason,cdnIdx:C3D.cdnIdx,n:scripts.length,src:scripts[8]?scripts[8].src:''};
    // desta vez o arquivo local responde: o 3D sobe de verdade
    THREE=makeThreeStub(); refreshStage=()=>{refreshCalled=true}; var refreshCalled=false;
    scripts[8]._h.load(); await wait(60);
    o.afterLoad={renderer:!!C3D.renderer,failed:C3D.failed,opts:THREE._Renderer.lastOpts,refreshCalled};
    return o;
  })()`);
  assert.equal(out.scripts0, 1, 'o 3D é tentado primeiro, antes do fallback');
  assert.equal(out.firstSrc, '/vendor/three.min.js', 'a primeira tentativa é o arquivo LOCAL, não um CDN');
  assert.equal(out.loadingAfterBoot, true);
  assert.equal(out.afterErr1.n, 2); assert.match(out.afterErr1.src, /cdn\.jsdelivr\.net\/npm\/three@0\.160\.0\/build\/three\.min\.js/);
  assert.equal(out.afterErr1.failed, false, 'falha do arquivo local não marca falha definitiva');
  assert.equal(out.afterErr2.n, 3); assert.match(out.afterErr2.src, /cdnjs\.cloudflare\.com/);
  assert.equal(out.afterErr2.failed, false);
  assert.equal(out.afterErr3a.n, 4); assert.match(out.afterErr3a.src, /unpkg\.com/);
  assert.equal(out.afterErr3a.failed, false);
  assert.equal(out.afterErr3.failed, true);
  assert.equal(out.afterErr3.reason, 'cdn');
  assert.match(out.afterErr3.msg, /internet/i);
  assert.match(out.afterErr3.toast, /internet/i, 'o toast diz o motivo específico, não o genérico');
  assert.doesNotMatch(out.afterErr3.msg, /indisponível neste aparelho/);
  assert.doesNotMatch(out.stageFailed, /Modo 2D premium/);
  assert.match(out.stageFailed, /stageMsg/, 'o palco tem a área de mensagem de erro');
  assert.match(out.stageFailed, /Tentar o 3D novamente/);
  assert.match(out.stageFailed, /internet/i);
  assert.doesNotMatch(out.stageFailed, /av-breathe/, 'nenhum boneco 2D no palco');
  // Girar tenta de novo
  assert.equal(out.afterRot.failed, false, 'Girar com 3D falhado tenta de novo');
  assert.equal(out.afterRot.n, 5); assert.equal(out.afterRot.src, '/vendor/three.min.js', 'o retry volta a tentar o arquivo local primeiro');
  // Retry pelo botão
  assert.equal(out.failedAgain.failed, true);
  assert.equal(out.afterRetry.failed, false);
  assert.equal(out.afterRetry.cdnIdx, 0, 'retry zera a cadeia de fontes');
  assert.equal(out.afterRetry.n, 9); assert.equal(out.afterRetry.src, '/vendor/three.min.js');
  // 3D sobe com renderer tolerante no celular
  assert.equal(out.afterLoad.renderer, true);
  assert.equal(out.afterLoad.failed, false);
  assert.equal(out.afterLoad.opts.failIfMajorPerformanceCaveat, false);
  assert.equal(out.afterLoad.opts.powerPreference, 'default');
  assert.equal(out.afterLoad.opts.antialias, false, 'sem antialias no celular');
});

// ---------- 2. WebGL ausente ----------
test('hotfix 3D: sem WebGL o motivo é webgl, o renderer nem é criado e a mensagem orienta a ativar a aceleração', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const r = await register(base, 'hf2@teste.com');
  const store = { st: r.token };
  const ctx = makeSandbox(base, store, 390);
  const out = await ctx.run(`;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms)); await wait(400);
    const o={};
    THREE=makeThreeStub();
    C3D.loading=false;C3D.failed=false;C3D.failReason='';C3D.cdnIdx=0;
    __setCanvasCtx(null);
    init3D(document.getElementById('stage3d'));
    o.webgl={failed:C3D.failed,reason:C3D.failReason,msg:failReasonMsg(),rendererBuilt:THREE._Renderer.count,toast:$('toast').textContent};
    // mensagens por motivo
    C3D.failReason='cdn'; o.msgCdn=failReasonMsg();
    C3D.failReason='webgl'; o.msgWebgl=failReasonMsg();
    C3D.failReason='init'; o.msgInit=failReasonMsg();
    C3D.failReason='rpm'; o.msgRpm=failReasonMsg();
    return o;
  })()`);
  assert.equal(out.webgl.failed, true);
  assert.equal(out.webgl.reason, 'webgl');
  assert.equal(out.webgl.rendererBuilt, 0, 'sem WebGL o renderer nem é tentado');
  assert.match(out.webgl.msg, /WebGL/i);
  assert.match(out.webgl.msg, /aceleração de hardware/i);
  assert.match(out.webgl.toast, /WebGL/i);
  assert.match(out.msgCdn, /internet/i);
  assert.match(out.msgWebgl, /WebGL/i);
  assert.match(out.msgInit, /Tentar o 3D novamente/);
  assert.match(out.msgRpm, /realista/);
});

// ---------- 3. avatar 2D (Arena/cartão): detalhes, equipamentos ----------
test('hotfix 2D: avatar premium renderiza com detalhes, aura, portal, partículas e os 6 equipamentos com a cor da raridade', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const r = await register(base, 'hf3@teste.com');
  const store = { st: r.token };
  const ctx = makeSandbox(base, store, 390);
  const out = await ctx.run(`;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms)); await wait(400);
    const S={name:'Rin',level:35,previewColor:'#e5484d',
      avatar:{mode:'manual',skin:2,hair:2,style:4,eyes:1,outfit:'armadura dourada'},
      equip:{frame:'',aura:''},
      calc:{color:'#e5484d',rank:{i:4},evo:{frame:'#ffd36b'},awaken:{stage:2},
        gearVisual:[
          {slot:'arma',item:{n:'Lâmina',color:'#a855f7'}},
          {slot:'elmo',item:{n:'Elmo',color:'#3b82f6'}},
          {slot:'armadura',item:{n:'Peitoral',color:'#e6b422'}},
          {slot:'luvas',item:{n:'Luvas',color:'#2fbf71'}},
          {slot:'botas',item:{n:'Botas',color:'#e5484d'}},
          {slot:'acessorio',item:{n:'Amuleto',color:'#ffd36b'}}]}};
    const o={};
    o.svg=avatar(S,150);
    o.foe=avatar(fighterState('mago',12),56);
    o.normal=avatar(S,150);
    o.noLite=('lite' in CRE)===false;
    o.stageOk=stageHTML();
    return o;
  })()`);
  const svg = out.svg;
  // detalhes premium
  assert.match(svg, /class="av2d"/);
  assert.match(svg, /av-breathe/, 'respiração');
  assert.match(svg, /class="au"/, 'aura pulsando');
  assert.match(svg, /class="ring"/, 'portal girando');
  assert.match(svg, /class="ring2"/, 'segundo anel de portal');
  assert.match(svg, /class="pt"/, 'partículas mágicas');
  assert.match(svg, /radialGradient id="bg2"/, 'fundo com gradiente na cor da classe');
  assert.match(svg, /M60 54v6/, 'sombra do nariz / rosto com luz e sombra');
  assert.match(svg, /M48 30q8-5 16-2/, 'brilho do cabelo');
  assert.match(svg, /M36 100l20 34/, 'brilho metálico da armadura');
  assert.match(svg, /✦ ✦ ✦/, 'emblema de rank');
  // equipamentos com a cor da raridade
  for (const col of ['#a855f7', '#3b82f6', '#e6b422', '#2fbf71', '#e5484d', '#ffd36b']) assert.ok(svg.includes(col), 'cor de equipamento ' + col + ' presente');
  assert.doesNotMatch(svg, /undefined|NaN/);
  // adversário da arena também usa o 2D premium
  assert.match(out.foe, /av-breathe/);
  assert.ok(out.foe.includes('#3b82f6'), 'cor da classe do adversário (mago)');
  assert.doesNotMatch(out.foe, /undefined|NaN/);
  // não existe mais modo leve: o avatar nunca tem a variante av-lite
  assert.equal(out.noLite, true, 'CRE não tem campo lite');
  assert.doesNotMatch(out.normal, /av-lite/);
  assert.match(out.normal, /av-breathe/);
  // palco da criação: 3D em primeiro lugar, sem boneco 2D
  assert.match(out.stageOk, /Carregando o palco 3D/);
  assert.match(out.stageOk, /stageMsg/);
  assert.doesNotMatch(out.stageOk, /av-breathe/, 'nenhum boneco 2D no palco');
  assert.match(out.stageOk, /Girar personagem/);
});

// ---------- 4. fluxo real: falha do 3D -> Perfil com erro, Arena com avatares ----------
test('hotfix 3D: com o 3D falhado, o Perfil mostra a mensagem de erro e a Arena mantém os avatares 2D', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const reg = await register(base, 'hf4@teste.com');
  await act(base, reg.token, { a: 'create', name: 'Rin', clsIntent: 'mago', avatar: { skin: 2, hair: 2, style: 4, eyes: 1, outfit: 'armadura dourada' } });
  const store = { st: reg.token };
  const ctx = makeSandbox(base, store, 390);
  const out = await ctx.run(`;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms)); await wait(400);
    const o={};
    // abre o palco 3D do Perfil: é ele que tenta baixar o Three.js
    TAB='pf'; PROF3D=true; ARENA={opponents:[],battlesLeft:5,energy:100,points:0}; ARK={items:[],myPos:1};
    render();
    // simula o celular do usuário: o local e os 3 CDNs falham
    scripts[0]._h.error(); scripts[1]._h.error(); scripts[2]._h.error(); scripts[3]._h.error();
    o.failed={failed:C3D.failed,reason:C3D.failReason};
    await load();
    // Perfil com o palco 3D aberto
    TAB='pf'; PROF3D=true;
    render();
    o.perfil=$('app').innerHTML;
    // Arena com batalha ativa: os dois lutadores usam o avatar 2D premium
    ST.arena.battle={status:'active',aUid:ST._uid,bUid:'bot:rocha',aHp:80,bHp:100,aMaxHp:100,bMaxHp:100,round:1,log:[],turnUid:ST._uid,aName:ST.name,bName:'Rocha',aCls:'mago',bCls:'guerreiro',aLevel:1,bLevel:2,aiControlled:null};
    TAB='ar'; render();
    o.arena=$('app').innerHTML;
    return o;
  })()`);
  assert.equal(out.failed.failed, true);
  assert.equal(out.failed.reason, 'cdn');
  // Perfil: o palco mostra a mensagem de erro (o cartão do personagem continua com o avatar)
  assert.match(out.perfil, /stageMsg/, 'Perfil tem a área de mensagem no palco');
  assert.match(out.perfil, /internet/i, 'o motivo da falha aparece no Perfil');
  assert.doesNotMatch(out.perfil, /Modo 2D premium/);
  assert.match(out.perfil, /Tentar o 3D novamente/);
  assert.match(out.perfil, /Rin/);
  assert.doesNotMatch(out.perfil, /undefined|NaN/);
  // Arena: dois avatares 2D completos, sem o círculo de letra antigo
  assert.match(out.arena, /Batalha na arena/);
  assert.match(out.arena, /avt2d/);
  assert.ok((out.arena.match(/av-breathe/g) || []).length >= 2, 'os dois lutadores têm avatar 2D animado');
  assert.match(out.arena, /Rocha/);
  assert.doesNotMatch(out.arena, /class="avt"/, 'o círculo com a inicial do nome não existe mais');
  assert.doesNotMatch(out.arena, /undefined|NaN/);
});

// ---------- 5. desktop: criação com 3D falhado mostra a mensagem de erro ----------
test('hotfix 3D: no desktop (1280px) a criação com 3D falhado mostra a mensagem de erro, sem boneco 2D', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const r = await register(base, 'hf5@teste.com');
  const store = { st: r.token };
  const ctx = makeSandbox(base, store, 1280);
  const out = await ctx.run(`;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms)); await wait(400);
    const o={};
    scripts[0]._h.error(); scripts[1]._h.error(); scripts[2]._h.error(); scripts[3]._h.error();
    o.failed={failed:C3D.failed,reason:C3D.failReason};
    render(); // re-renderiza o palco com o estado de falha (botão de retry + mensagem de erro)
    o.html=$('app').innerHTML;
    o.counts={breathe:(o.html.match(/av-breathe/g)||[]).length,ring:(o.html.match(/class="ring"/g)||[]).length,pt:(o.html.match(/class="pt"/g)||[]).length};
    return o;
  })()`);
  assert.equal(out.failed.failed, true);
  assert.match(out.html, /stageMsg/);
  assert.match(out.html, /internet/i);
  assert.match(out.html, /Tentar o 3D novamente/);
  assert.equal(out.counts.breathe, 0, 'nenhum boneco 2D na criação');
  assert.doesNotMatch(out.html, /undefined|NaN/);
});

// ---------- 6. código-fonte: cadeia, motivos, retry e 2D ----------
test('hotfix: código contém a cadeia de CDNs, os motivos, o retry e a mensagem de erro (sem 2D)', () => {
  assert.match(html, /THREE_CDNS=\['\/vendor\/three\.min\.js','https:\/\/cdn\.jsdelivr\.net\/npm\/three@0\.160\.0\/build\/three\.min\.js','https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/three\.js\/0\.160\.0\/three\.min\.js','https:\/\/unpkg\.com\/three@0\.160\.0\/build\/three\.min\.js'\]/);
  assert.match(html, /function failReasonMsg/);
  assert.match(html, /function set3DFailed/);
  assert.match(html, /function retry3D/);
  assert.match(html, /failReason:'cdn'|failReason==='cdn'/);
  assert.match(html, /getContext\('webgl2'\)/);
  assert.match(html, /failIfMajorPerformanceCaveat:false/);
  assert.match(html, /powerPreference:'default'/);
  assert.match(html, /data-a="c3dretry"/);
  assert.match(html, /showStageError/);
  assert.match(html, /stageMsg/);
  assert.doesNotMatch(html, /Modo leve/);
  assert.match(html, /Tentar o 3D novamente/);
  assert.match(html, /@keyframes breathe/);
  assert.doesNotMatch(html, /\.av-lite/);
  assert.match(html, /function fighterState/);
  assert.match(html, /avatar\(fighterState\(foeCls,foeLevel\),56\)/);
  assert.match(html, /avatar\(S,56\)/);
  assert.match(html, /class="avt2d"/);
  assert.match(html, /@media \(prefers-reduced-motion:reduce\)/);
  assert.doesNotMatch(html, /Modelo 3D indisponível neste aparelho/, 'o toast genérico não existe mais');
});
