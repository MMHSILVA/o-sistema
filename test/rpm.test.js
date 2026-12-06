process.env.DB_FILE = ':memory:'; process.env.SECRET = 'x'; delete process.env.DATABASE_URL;
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('fs'), path = require('path');
const E = require('../lib/engine');
const { createServer } = require('../server');
const T0 = Date.UTC(2026, 11, 7, 15, 0, 0);
const fails = fn => assert.throws(fn, E.GameError);
const GOOD = 'https://models.readyplayer.me/646d9dcdc8a5f5bddbfac913.glb';
const GOOD2 = 'https://models.readyplayer.me/67be034c9fab1c21c486eb14.glb';

// ---------- servidor: validação da URL do avatar ----------
test('rpm: aceita URL .glb do Ready Player Me (com e sem query)', () => {
  assert.equal(E.validateAvatarUrl(GOOD), GOOD);
  assert.equal(E.validateAvatarUrl(GOOD2), GOOD2);
  assert.equal(E.validateAvatarUrl('https://models.readyplayer.me/abc.glb?morphTargets=ARKit'), 'https://models.readyplayer.me/abc.glb?morphTargets=ARKit');
  assert.equal(E.validateAvatarUrl('  ' + GOOD + '  '), GOOD); // espaços nas pontas
  assert.equal(E.validateAvatarUrl(''), '');
  assert.equal(E.validateAvatarUrl(null), '');
  assert.equal(E.validateAvatarUrl(undefined), '');
});
test('rpm: recusa http, outra origem, subdomínio parecido, credencial e extensão errada', () => {
  fails(() => E.validateAvatarUrl('http://models.readyplayer.me/x.glb'));
  fails(() => E.validateAvatarUrl('https://evil.com/x.glb'));
  fails(() => E.validateAvatarUrl('https://models.readyplayer.me.evil.com/x.glb'));
  fails(() => E.validateAvatarUrl('https://models.readyplayer.me/x.png'));
  fails(() => E.validateAvatarUrl('https://models.readyplayer.me/x'));
  fails(() => E.validateAvatarUrl('https://user:pass@models.readyplayer.me/x.glb'));
  fails(() => E.validateAvatarUrl('javascript:alert(1)'));
  fails(() => E.validateAvatarUrl('https://models.readyplayer.me/' + 'a'.repeat(400) + '.glb'));
  fails(() => E.validateAvatarUrl('notaurl'));
});
test('rpm: exemplos do servidor são 2 URLs .glb do Ready Player Me', () => {
  assert.equal(E.D.RPM_CFG.host, 'models.readyplayer.me');
  assert.equal(E.D.RPM_CFG.examples.length, 2);
  for (const ex of E.D.RPM_CFG.examples) {
    assert.equal(E.validateAvatarUrl(ex.url), ex.url);
    assert.ok(ex.n.length > 3);
  }
});

// ---------- servidor: criar personagem e ação rpmAvatar ----------
test('rpm: criação salva a URL do avatar; sem URL fica vazio (procedural)', () => {
  const S = E.newState(T0);
  E.run(S, { a: 'create', name: 'Rin', avatar: { rpmUrl: GOOD } }, T0);
  assert.equal(S.avatar.rpmUrl, GOOD);
  assert.equal(S.clsIntent, '');
  const S2 = E.newState(T0);
  E.run(S2, { a: 'create', name: 'Zed', avatar: {} }, T0);
  assert.equal(S2.avatar.rpmUrl, '');
});
test('rpm: criação com URL inválida é recusada e não cria o personagem', () => {
  const S = E.newState(T0);
  fails(() => E.run(S, { a: 'create', name: 'Rin', avatar: { rpmUrl: 'https://evil.com/x.glb' } }, T0));
  assert.equal(S.created, false);
});
test('rpm: ação rpmAvatar troca e remove a URL sem mudar classe ou atributos', () => {
  const S = E.newState(T0);
  E.run(S, { a: 'create', name: 'Rin', avatar: {} }, T0);
  const stats = { ...S.stats };
  E.run(S, { a: 'rpmAvatar', url: GOOD }, T0);
  assert.equal(S.avatar.rpmUrl, GOOD);
  assert.deepEqual(S.stats, stats);
  assert.equal(S.race, undefined, 'sem raça no personagem');
  E.run(S, { a: 'rpmAvatar', url: '' }, T0);
  assert.equal(S.avatar.rpmUrl, '');
  assert.deepEqual(S.stats, stats);
  fails(() => E.run(S, { a: 'rpmAvatar', url: 'https://evil.com/x.glb' }, T0));
  assert.equal(S.avatar.rpmUrl, ''); // inválida não altera o valor anterior
});
test('rpm: cleanAvatar preserva as outras opções e valida a URL', () => {
  const a = E.cleanAvatar({ mode: 'manual', skin: 2, hair: 3, style: 4, eyes: 1, outfit: 'manto arcano', rpmUrl: GOOD });
  assert.equal(a.skin, 2); assert.equal(a.outfit, 'manto arcano'); assert.equal(a.rpmUrl, GOOD);
  fails(() => E.cleanAvatar({ rpmUrl: 'https://evil.com/x.glb' }));
});

// ---------- servidor: migração ----------
test('rpm: migração — personagem antigo sem rpmUrl ganha "" e URL inválida é limpa', () => {
  const S = E.newState(T0);
  delete S.avatar.rpmUrl;
  E.ensureV23(S);
  assert.equal(S.avatar.rpmUrl, '');
  S.avatar.rpmUrl = 'https://evil.com/x.glb';
  E.ensureV23(S);
  assert.equal(S.avatar.rpmUrl, ''); // limpa em vez de quebrar o personagem
  S.avatar.rpmUrl = GOOD;
  E.ensureV23(S);
  assert.equal(S.avatar.rpmUrl, GOOD);
  const S2 = E.newState(T0);
  delete S2.avatar;
  E.ensureV23(S2);
  assert.equal(S2.avatar.rpmUrl, '');
});

// ---------- HTTP: API ----------
test('rpm: API salva, troca, remove e recusa URL inválida; /api/meta expõe os exemplos', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const call = async (m, p, b, tok) => { const x = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, ...(m === 'GET' || m === 'HEAD' ? {} : { body: JSON.stringify(b) }) }); return { st: x.status, j: await x.json() }; };
  const meta = await (await fetch(base + '/api/meta')).json();
  assert.equal(meta.rpm.host, 'models.readyplayer.me');
  assert.equal(meta.rpm.examples.length, 2);
  assert.ok(meta.rpm.examples.every(e => e.url.startsWith('https://models.readyplayer.me/') && e.url.endsWith('.glb')));
  const r1 = await call('POST', '/api/auth/register', { email: 'rpm1@teste.com', pass: 'senha-forte-1' });
  const c1 = await call('POST', '/api/act', { a: 'create', name: 'Rin', avatar: { rpmUrl: GOOD } }, r1.j.token);
  assert.equal(c1.st, 200);
  assert.equal(c1.j.state.avatar.rpmUrl, GOOD);
  const c2 = await call('POST', '/api/act', { a: 'rpmAvatar', url: GOOD2 }, r1.j.token);
  assert.equal(c2.st, 200);
  assert.equal(c2.j.state.avatar.rpmUrl, GOOD2);
  const c3 = await call('POST', '/api/act', { a: 'rpmAvatar', url: '' }, r1.j.token);
  assert.equal(c3.st, 200);
  assert.equal(c3.j.state.avatar.rpmUrl, '');
  const c4 = await call('POST', '/api/act', { a: 'rpmAvatar', url: 'https://evil.com/x.glb' }, r1.j.token);
  assert.equal(c4.st, 400);
  const st = await call('GET', '/api/state', null, r1.j.token);
  assert.equal(st.j.state.avatar.rpmUrl, ''); // rejeitada não alterou o valor
  const r2 = await call('POST', '/api/auth/register', { email: 'rpm2@teste.com', pass: 'senha-forte-1' });
  const c5 = await call('POST', '/api/act', { a: 'create', name: 'Zed', avatar: { rpmUrl: 'https://evil.com/x.glb' } }, r2.j.token);
  assert.equal(c5.st, 400);
});

// ---------- cliente: código do palco 3D realista ----------
test('rpm: cliente tem importmap, loadRPM, fallback e honestidade visual', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  // importmap resolve o 'three' que o GLTFLoader importa (sem ele o import falharia)
  assert.match(html, /"three"\s*:\s*"\/vendor\/three\.module\.js"/);
  assert.match(html, /"three\/addons\/"\s*:\s*"\/vendor\/"/);
  assert.match(html, /async function loadRPM\(url/);
  assert.match(html, /import\('three\/addons\/loaders\/GLTFLoader\.js'\)/);
  assert.match(html, /function refreshStage/);
  assert.match(html, /function updateStageFX/);
  assert.match(html, /C3D\.rpmFailed=true/); // falha no GLB cai para o procedural
  assert.match(html, /Não foi possível carregar o avatar 3D realista — usando o modelo 3D do Sistema/);
  // a respiração não destrói a escala de normalização do modelo RPM
  assert.match(html, /C3D\.baseScale/);
  assert.match(html, /C3D\.baseY/);
  // honestidade: o que afeta / não afeta o modelo RPM está escrito na UI
  // (a armadura e os equipamentos ficam no modelo do Sistema, não no RPM)
  assert.match(html, /a armadura e os equipamentos continuam no modelo do Sistema/);
  assert.match(html, /modernas/);
  assert.match(html, /3D realista/);
  assert.match(html, /readyplayer\.me/);
  assert.match(html, /Ver em 3D/);
  assert.match(html, /Salvar avatar 3D/);
  assert.match(html, /Remover avatar 3D/);
});

// ---------- cliente: assistente de criação + Perfil (vm) ----------
async function vmClient(t, setup) {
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
  const call = async (m, p, b, tok) => { const x = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify(b) }); return x.json(); };
  const ctx = await setup(call, store);
  sandbox.document_handlers = handlers;
  return { sandbox, els, run: harness => vm.runInContext(code + harness, sandbox) };
}

test('rpm: criação não tem mais aba de RPM — o avatar realista é configurado no Perfil; o Despertar salva a intenção', async (t) => {
  // (reescrito 2026-12-06: a aba "3D Realista" da criação saiu junto com
  // a personalização, e o palco da criação NÃO carrega mais o exemplo
  // padrão do RPM: sem classe, mostra só cenário e runas; com classe,
  // mostra o modelo premium dela. A URL do avatar só é configurada no
  // Perfil — mas o Despertar continua salvando o exemplo como rpmUrl
  // padrão, para o palco do Perfil ter um fallback.)
  const { sandbox, els, run } = await vmClient(t, async (call, store) => {
    const r = await call('POST', '/api/auth/register', { email: 'rpmw1@teste.com', pass: 'senha-forte-1' });
    store.st = r.token;
  });
  const out = await run(`
  ;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms)); await wait(400);
    const out={};
    const click=async(a,data={})=>{const b={dataset:{a,...data},disabled:false};await document_handlers.click({target:{closest:()=>b},preventDefault(){}});await wait(80)};
    out.step1=$('app').innerHTML;
    out.defaultRpm=rpmStageUrl();
    $('cn').value='Rin';
    await click('cnext'); // etapa 2 — Classe
    await click('ccls',{k:'mago'});
    await click('cnext'); // etapa 3 — Despertar
    out.step3=$('app').innerHTML;
    await click('cawake'); await wait(3000);
    out.created=ST.created; out.savedRpm=ST.avatar&&ST.avatar.rpmUrl; out.name=ST.name; out.cls=ST.cls; out.clsIntent=ST.clsIntent;
    return out;
  })()`);
  assert.doesNotMatch(out.step1, /ccat|crpmExample|crpmSet|3D Realista/, 'a criação não tem aba nem botões de RPM');
  assert.doesNotMatch(out.step3, /ccat|crpmExample|crpmSet|3D Realista/);
  assert.equal(out.defaultRpm, '/vendor/avatars/aventureiro.glb', 'rpmStageUrl() ainda devolve o exemplo padrão vendado (padrão do Perfil)');
  assert.match(out.step3, /Modelo 3D premium da classe Mago/, 'o resumo do Despertar descreve o modelo premium da classe pretendida');
  assert.equal(out.created, true);
  assert.equal(out.savedRpm, GOOD, 'o Despertar salva a URL do exemplo padrão como rpmUrl');
  assert.equal(out.name, 'Rin');
  assert.equal(out.clsIntent, 'mago');
  assert.deepEqual(out.cls, []); // classe continua só no nível 5
});

test('rpm: Perfil — seção do avatar realista, salvar, exemplo, remover e palco 3D', async (t) => {
  const { sandbox, els, run } = await vmClient(t, async (call, store) => {
    const r = await call('POST', '/api/auth/register', { email: 'rpmw2@teste.com', pass: 'senha-forte-1' });
    const c = await call('POST', '/api/act', { a: 'create', name: 'Zed', avatar: {} }, r.token);
    store.st = r.token;
  });
  const out = await run(`
  ;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms)); await wait(400);
    const out={};
    const click=async(a,data={})=>{const b={dataset:{a,...data},disabled:false};await document_handlers.click({target:{closest:()=>b},preventDefault(){}});await wait(150)};
    await click('tab',{k:'pf'}); out.profile=$('app').innerHTML;
    $('rpmUrlProf').value='https://models.readyplayer.me/646d9dcdc8a5f5bddbfac913.glb';
    await click('rpmSave'); await wait(150); out.afterSave=ST.avatar.rpmUrl;
    await click('rpmClear'); await wait(150); out.afterClear=ST.avatar.rpmUrl;
    await click('rpmExample',{i:1}); await wait(150); out.afterExample=ST.avatar.rpmUrl;
    await click('prof3d'); out.stage=$('app').innerHTML; out.creRpm=CRE.rpmUrl;
    return out;
  })()`);
  assert.match(out.profile, /Personagem 3D realista/);
  assert.match(out.profile, /Salvar avatar 3D/);
  assert.match(out.profile, /Ver em 3D/);
  assert.match(out.profile, /exemplo do Ready Player Me \(padrão no palco 3D\)/);
  assert.equal(out.afterSave, GOOD);
  assert.equal(out.afterClear, '');
  assert.equal(out.afterExample, GOOD2);
  assert.match(out.stage, /Seu personagem em 3D/);
  assert.match(out.stage, /3D realista/);
  assert.equal(out.creRpm, GOOD2);
});
