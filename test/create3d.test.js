process.env.DB_FILE = ':memory:'; process.env.SECRET = 'x'; delete process.env.DATABASE_URL;
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('fs'), path = require('path');
const E = require('../lib/engine');
const { createServer } = require('../server');
const T0 = Date.UTC(2026, 11, 7, 15, 0, 0);
const fails = fn => assert.throws(fn, E.GameError);

// ---------- servidor: intenção de classe (preview) ----------
// (reescrito 2026-12-06: raças removidas — qualquer classe pode ser a
// intenção; só classe inexistente é recusada.)
test('criação: clsIntent é só uma intenção — não dá classe, atributos, habilidades ou SP', () => {
  const S = E.newState(T0);
  E.run(S, { a: 'create', name: 'Rin', clsIntent: 'mago', avatar: {} }, T0);
  assert.equal(S.clsIntent, 'mago');
  assert.deepEqual(S.cls, []);
  assert.deepEqual(S.skills.invested, {});
  assert.equal(S.skills.sp, 0);
  assert.deepEqual(S.stats, { FOR: 10, INT: 10, AGI: 10, RES: 10, VIT: 10, DIS: 10 });
  assert.equal(S.level, 1);
});
test('criação: qualquer classe pode ser a intenção; só classe inexistente é recusada', () => {
  for (const cls of ['guerreiro', 'mago', 'assassino', 'paladino', 'guardiao']) {
    const S = E.newState(T0);
    E.run(S, { a: 'create', name: 'Rin', clsIntent: cls, avatar: {} }, T0);
    assert.equal(S.clsIntent, cls);
    assert.deepEqual(S.cls, []);
  }
  const S3 = E.newState(T0);
  fails(() => E.run(S3, { a: 'create', name: 'Rin', clsIntent: 'ninja', avatar: {} }, T0));
});
test('criação: sem intenção, clsIntent fica vazio; classe efetiva só no nível 5', () => {
  const S = E.newState(T0);
  E.run(S, { a: 'create', name: 'Rin', avatar: {} }, T0);
  assert.equal(S.clsIntent, '');
  assert.deepEqual(S.cls, []);
  fails(() => E.run(S, { a: 'chooseClass', cls: 'mago' }, T0)); // nível 1
  S.level = 5;
  E.run(S, { a: 'chooseClass', cls: 'mago' }, T0);
  assert.deepEqual(S.cls, ['mago']);
  assert.equal(S.skills.invested.projetil_arcano, 10); // 10 SP iniciais na principal
});
test('criação: escolher outra classe no nível 5 (diferente da intenção) funciona', () => {
  const S = E.newState(T0);
  E.run(S, { a: 'create', name: 'Rin', clsIntent: 'mago', avatar: {} }, T0);
  S.level = 5;
  E.run(S, { a: 'chooseClass', cls: 'assassino' }, T0);
  assert.deepEqual(S.cls, ['assassino']);
  assert.equal(S.clsIntent, 'mago'); // intenção fica como registro
});
test('criação: migração — personagem antigo sem clsIntent ganha ""', () => {
  const S = E.newState(T0);
  delete S.clsIntent;
  E.ensureV22(S);
  assert.equal(S.clsIntent, '');
});
test('criação: caminho legado (cls na criação) continua atribuindo a classe', () => {
  const S = E.newState(T0);
  E.run(S, { a: 'create', name: 'Rin', cls: 'mago', avatar: {} }, T0);
  assert.deepEqual(S.cls, ['mago']);
  assert.equal(S.clsIntent, 'mago');
});

// ---------- HTTP: intenção registrada via API ----------
test('criação: API registra a intenção e recusa intenção inválida', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const call = async (m, p, b, tok) => { const x = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify(b) }); return { st: x.status, j: await x.json() }; };
  const r1 = await call('POST', '/api/auth/register', { email: 'c3d1@teste.com', pass: 'senha-forte-1' });
  const c1 = await call('POST', '/api/act', { a: 'create', name: 'Rin', clsIntent: 'mago', avatar: {} }, r1.j.token);
  assert.equal(c1.st, 200);
  assert.equal(c1.j.state.clsIntent, 'mago');
  assert.deepEqual(c1.j.state.cls, []);
  assert.equal(c1.j.state.level, 1);
  const r2 = await call('POST', '/api/auth/register', { email: 'c3d2@teste.com', pass: 'senha-forte-1' });
  const c2 = await call('POST', '/api/act', { a: 'create', name: 'Zed', clsIntent: 'ninja', avatar: {} }, r2.j.token);
  assert.equal(c2.st, 400);
  assert.match(c2.j.error, /classe/i);
});

// ---------- cliente: assistente de 3 etapas ----------
test('criação 3D: assistente em 3 etapas preserva escolhas, valida nome e conclui o Despertar', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const code = /<script>([\s\S]*)<\/script>/.exec(html)[1];
  const els = {}, handlers = {}, store = {};
  const el = () => ({ innerHTML: '', textContent: '', className: '', value: '', style: { setProperty() {} }, dataset: {}, querySelector: () => el() });
  const sandbox = {
    document: { getElementById: id => els[id] || (els[id] = el()), addEventListener: (t, f) => { handlers[t] = f; }, querySelector: () => null, querySelectorAll: () => [], body: { dataset: {} }, documentElement: { style: { setProperty() {} } }, createElement: () => ({ getContext: () => ({}) }) },
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    location: { hash: '', pathname: '/' }, history: { replaceState() {} }, navigator: {}, confirm: () => true, console,
    fetch: (u, o) => fetch(base + u, o), setInterval: () => 0, setTimeout, clearTimeout, URL, Intl, Date, Math, JSON, Promise
  };
  vm.createContext(sandbox);
  const call = async (m, p, b) => { const x = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return x.json(); };
  const r = await call('POST', '/api/auth/register', { email: 'c3dw@teste.com', pass: 'senha-forte-1' });
  store.st = r.token;
  const harness = `
  ;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms)); await wait(400);
    const out={};
    out.step1=$('app').innerHTML;
    const click=async(a,data={})=>{const b={dataset:{a,...data},disabled:false};await document_handlers.click({target:{closest:()=>b},preventDefault(){}});await wait(60)};
    // nome vazio não avança da etapa 1
    await click('cnext'); out.emptyName=$('app').innerHTML;
    $('cn').value='Rin';
    await click('cnext'); out.step2=$('app').innerHTML;
    await click('ccls',{k:'assassino'}); out.intent=$('app').innerHTML;
    // qualquer classe pode ser a intenção — trocar não bloqueia nada
    await click('ccls',{k:'paladino'}); out.intent2=$('app').innerHTML;
    await click('ccls',{k:'mago'}); out.intent3=$('app').innerHTML;
    await click('cnext'); out.step3=$('app').innerHTML;
    await click('cw',{s:'1'}); out.backTo1=$('app').innerHTML;
    // Despertar cinematográfico: cria o personagem com a intenção registrada
    await click('cw',{s:'3'});
    await click('cawake'); await wait(2800);
    out.created=ST.created; out.clsIntent=ST.clsIntent; out.cls=ST.cls; out.name=ST.name; out.race=ST.race;
    return out;
  })()`;
  sandbox.document_handlers = handlers;
  const out = await vm.runInContext(code + harness, sandbox);

  // etapa 1: terminal do Sistema + indicador de progresso + nome
  assert.match(out.step1, /INICIALIZANDO PROTOCOLO DE CRIAÇÃO/);
  assert.match(out.step1, /IDENTIDADE DO JOGADOR DETECTADA/);
  assert.match(out.step1, /1\. Identidade/); assert.match(out.step1, /3\. Despertar/);
  assert.match(out.step1, /Nome do personagem/);
  // nome vazio não avança
  assert.match(out.emptyName, /1 · Identidade/);
  // etapa 2: 5 classes, preview no nível 5, habilidade principal
  assert.match(out.step2, /2 · Classe/); assert.match(out.step2, /PREVIEW/);
  assert.match(out.step2, /será despertada no nível 5/);
  for (const n of ['Guerreiro', 'Mago', 'Assassino', 'Paladino', 'Guardião']) assert.match(out.step2, new RegExp(n));
  assert.match(out.step2, /Ataque Sombrio|Golpe Devastador|Projétil Arcano|Golpe Sagrado|Muralha/);
  assert.doesNotMatch(out.step2, /Bloqueada para|chipblk/);
  // intenção selecionada aparece no palco; trocar de intenção é livre
  assert.match(out.intent, /pretendida/); assert.match(out.intent, /pretende ser/); assert.match(out.intent, /Assassino/);
  assert.match(out.intent2, /pretende ser/); assert.match(out.intent2, /Paladino/);
  assert.match(out.intent3, /pretende ser/); assert.match(out.intent3, /Mago/);
  // etapa 3: resumo + botão do Despertar; voltar à etapa 1 preserva o nome
  assert.match(out.step3, /3 · Despertar/); assert.match(out.step3, /Rin/);
  assert.match(out.step3, /Mago/); assert.match(out.step3, /#3b82f6/);
  assert.doesNotMatch(out.step3, /Raça|Aparência/);
  assert.match(out.step3, /Iniciar Despertar/);
  assert.match(out.step3, /não muda atributos, habilidades ou recompensas/);
  assert.match(out.backTo1, /Rin/);
  // Despertar conclui a criação com a intenção registrada e sem classe efetiva
  assert.equal(out.created, true);
  assert.equal(out.clsIntent, 'mago');
  assert.deepEqual(out.cls, []);
  assert.equal(out.name, 'Rin');
  assert.equal(out.race, undefined, 'personagem criado não tem raça');
  assert.doesNotMatch(out.step1, /undefined|NaN|\[object/);
});

// ---------- 3D: código, arquitetura e responsividade ----------
test('criação 3D: Three.js via CDN com fallback, modelo procedural e slots GLB', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  // CDN do Three.js + carregamento dinâmico com fallback
  assert.match(html, /cdnjs\.cloudflare\.com\/ajax\/libs\/three\.js\/0\.160\.0\/three\.min\.js/);
  assert.match(html, /function loadThree/);
  assert.match(html, /C3D\.failed=true/); // offline ou sem WebGL mostra a mensagem de erro no palco
  assert.match(html, /showStageError/); // falha do 3D mostra mensagem de erro, nunca boneco 2D
  assert.doesNotMatch(html, /showStageFallback/);
  assert.doesNotMatch(html, /stageSvg/);
  // modelo procedural modular (nada de imagem estática fingindo ser 3D)
  assert.match(html, /function buildCharacter3D/);
  assert.match(html, /new THREE\.WebGLRenderer/);
  assert.match(html, /MeshStandardMaterial/);
  assert.match(html, /SphereGeometry|CylinderGeometry/);
  assert.match(html, /TorusGeometry/); // anéis de aura/portal na cor da classe
  assert.match(html, /PointsMaterial/); // partículas mágicas
  assert.match(html, /pointerdown/); // rotação interativa por arrastar
  assert.match(html, /wheel/); // zoom
  assert.match(html, /Math\.sin\(time\*1\.6\)/); // respiração
  // arquitetura para GLB futuro: slots por parte + loader
  assert.match(html, /PART_SLOTS=\['cabeca','torso','bracos','pernas','armadura','arma','acessorios'\]/);
  assert.match(html, /function registerPart/);
  assert.match(html, /async function loadGLB/);
  assert.match(html, /GLTFLoader/);
  // desempenho mobile + acessibilidade
  assert.match(html, /setPixelRatio/);
  assert.match(html, /prefers-reduced-motion/);
  assert.doesNotMatch(html, /Modo leve/); // sem modo leve: só 3D
  assert.doesNotMatch(html, /c3dlite/);
  assert.match(html, /Voltar para a conta/); // criação tem saída para a escolha de conta
  assert.match(html, /document\.hidden/); // pausa o loop com a aba oculta
  // palco 3D presente no assistente
  assert.match(html, /id="stage3d"/);
  assert.match(html, /Carregando o palco 3D/);
  assert.match(html, /Girar personagem/);
  // modelo procedural só por classe: aparência fixa, cor da classe,
  // sem estilos de cabelo nem vestimentas (personalização removida)
  assert.match(html, /function stageClassColor/);
  assert.match(html, /function makeRuneTexture/);
  assert.doesNotMatch(html, /OUTF3D/);
  assert.doesNotMatch(html, /st===4|st===6|st===7/);
});
test('criação 3D: layout do assistente é responsivo (desktop 3 colunas, mobile 1 coluna)', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.match(html, /\.wz\{display:grid;grid-template-columns:\.9fr 1\.4fr \.85fr/);
  assert.match(html, /@media \(max-width:1024px\)\{\s*\.wz\{grid-template-columns:1fr\}/);
  assert.match(html, /@media \(max-width:640px\)/);
  assert.match(html, /\.stage3d\{min-height:320px\}/);
  assert.match(html, /\.step\{[^}]*min-height:44px/);
  assert.match(html, /\.wz-nav button\{[^}]*min-height:48px/);
});
