process.env.DB_FILE = ':memory:'; process.env.SECRET = 'x'; delete process.env.DATABASE_URL;
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('fs'), path = require('path');
const { createServer } = require('../server');
const D = require('../lib/data');

const ADMIN_EMAIL = 'marcelohm214@gmail.com';

// Botão "Maxar jogador" no painel ADM (2026-12-06): um clique por jogador
// deixa o personagem no Nv 50, Rank S, com 1.000.000 de ouro e todos os
// 35 títulos, com confirmação em dois toques. O Rank S exige Nv 50 + 20
// chefes derrotados (rankOf), então o Maxar também concede 20 chefes.
// O endpoint /api/admin/grant já existia; o painel só tinha
// "Dar ouro/XP" (500 + 500 fixos).

async function boot(t) {
  const { server } = await createServer(); t.after(() => server.close());
  await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const call = async (m, p, b, tok) => {
    const x = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, ...(b ? { body: JSON.stringify(b) } : {}) });
    return x.json();
  };
  return { base, call };
}

async function mkChar(call, email, name, cls) {
  const r = await call('POST', '/api/auth/register', { email, pass: 'senha-forte-1' });
  assert.ok(r.token, 'registrou ' + email);
  const c = await call('POST', '/api/act', { a: 'create', name, cls: cls || 'assassino', avatar: { mode: 'manual', skin: 1, hair: 1, style: 0, eyes: 0, outfit: 'armadura', consent: false } }, r.token);
  assert.ok(!c.error, 'criou ' + name + ': ' + (c.error || ''));
  return r.token;
}

// ---------- 1. servidor: só o admin usa /api/admin/* ----------
test('adm: rotas /api/admin/* exigem o e-mail do admin; grant concede ouro, título e nível (limitado a 50)', async (t) => {
  const { call } = await boot(t);
  const userTok = await mkChar(call, 'jogador@teste.com', 'Jogador', 'guerreiro');
  const adminTok = await mkChar(call, ADMIN_EMAIL, 'Dono', 'mago');

  const denied = await call('GET', '/api/admin/players', null, userTok);
  assert.equal(denied.error, 'Acesso negado: só o administrador.', 'jogador comum não lista jogadores');
  const deniedGrant = await call('POST', '/api/admin/grant', { uid: 'x', gold: 1 }, userTok);
  assert.equal(deniedGrant.error, 'Acesso negado: só o administrador.', 'jogador comum não concede nada');

  const players = await call('GET', '/api/admin/players', null, adminTok);
  assert.ok(Array.isArray(players.items), 'admin lista jogadores');
  const target = players.items.find(p => p.name === 'Jogador');
  assert.ok(target, 'o jogador aparece na lista do admin');
  assert.equal(target.level, 1, 'jogador começa no Nv 1');

  const badTitle = await call('POST', '/api/admin/grant', { uid: target.uid, title: 'inexistente' }, adminTok);
  assert.ok(badTitle.error, 'título inexistente é recusado: ' + (badTitle.error || ''));

  const g = await call('POST', '/api/admin/grant', { uid: target.uid, gold: 1000000 }, adminTok);
  assert.equal(g.ok, true, 'grant de ouro ok');
  const ti = await call('POST', '/api/admin/grant', { uid: target.uid, title: 'arena_invicto' }, adminTok);
  assert.equal(ti.ok, true, 'grant de título ok');
  const lv = await call('POST', '/api/admin/grant', { uid: target.uid, level: 99 }, adminTok);
  assert.equal(lv.ok, true, 'grant de nível ok');

  const st = await call('GET', '/api/state', null, userTok);
  assert.equal(st.state.level, 50, 'nível 99 é limitado a 50');
  assert.equal(st.state.gold, 1000000, 'ouro concedido');
  assert.ok(st.state.titleList.find(x => x.id === 'arena_invicto' && x.got), 'título concedido aparece como desbloqueado');
  const led = await call('GET', '/api/admin/ledger?uid=' + target.uid, null, adminTok);
  assert.ok(led.items.some(x => (x.note || '').includes('Admin: concedeu')), 'o grant fica registrado no ledger como admin');
});

// ---------- 1b. servidor: grant de chefes (clears) ----------
test('adm: grant de chefes ajusta S.clears sem reduzir valor maior, e Nv 50 + 20 chefes é Rank S', async (t) => {
  const { call } = await boot(t);
  const userTok = await mkChar(call, 'chefe@teste.com', 'Chefe', 'paladino');
  const adminTok = await mkChar(call, ADMIN_EMAIL, 'Dono', 'mago');
  const players = await call('GET', '/api/admin/players', null, adminTok);
  const target = players.items.find(p => p.name === 'Chefe');
  assert.ok(target, 'o jogador aparece na lista do admin');

  // Nv 50 sem chefes é Rank D (S exige Nv 50 + 20 chefes).
  const lv = await call('POST', '/api/admin/grant', { uid: target.uid, level: 50 }, adminTok);
  assert.equal(lv.ok, true, 'grant de nível ok');
  let st = await call('GET', '/api/state', null, userTok);
  assert.equal(st.state.level, 50, 'jogador no Nv 50');
  assert.equal(st.state.calc.rank.k, 'D', 'Nv 50 sem chefes é Rank D');

  // Conceder 20 chefes eleva o rank para S.
  const c20 = await call('POST', '/api/admin/grant', { uid: target.uid, clears: 20 }, adminTok);
  assert.equal(c20.ok, true, 'grant de 20 chefes ok');
  st = await call('GET', '/api/state', null, userTok);
  assert.equal(st.state.calc.rank.k, 'S', 'Nv 50 + 20 chefes é Rank S');

  // Conceder menos chefes não reduz o valor que o jogador já tem.
  const c5 = await call('POST', '/api/admin/grant', { uid: target.uid, clears: 5 }, adminTok);
  assert.equal(c5.ok, true, 'grant de 5 chefes ok');
  st = await call('GET', '/api/state', null, userTok);
  assert.equal(st.state.calc.rank.k, 'S', 'conceder 5 chefes não tira o Rank S');

  // Conceder mais chefes sobe o valor; conceder menos depois não reduz.
  const c30 = await call('POST', '/api/admin/grant', { uid: target.uid, clears: 30 }, adminTok);
  assert.equal(c30.ok, true, 'grant de 30 chefes ok');
  const c10 = await call('POST', '/api/admin/grant', { uid: target.uid, clears: 10 }, adminTok);
  assert.equal(c10.ok, true, 'grant de 10 chefes ok');
  st = await call('GET', '/api/state', null, userTok);
  assert.equal(st.state.calc.rank.k, 'S', 'jogador continua Rank S');
  const led = await call('GET', '/api/admin/ledger?uid=' + target.uid, null, adminTok);
  assert.ok(led.items.some(x => (x.note || '').includes('chefes derrotados')), 'o grant de chefes fica registrado no ledger como admin');
});

// ---------- 2. cliente: botão Maxar, dois toques e a sequência exata ----------
test('adm: o botão Maxar pede dois toques e concede ouro → 35 títulos → 20 chefes → nível 50, só para o jogador clicado', async (t) => {
  const { base, call } = await boot(t);
  const adminTok = await mkChar(call, ADMIN_EMAIL, 'Dono', 'mago');
  const alvoTok = await mkChar(call, 'alvo@teste.com', 'Alvo', 'assassino');
  const players = await call('GET', '/api/admin/players', null, adminTok);
  const alvo = players.items.find(p => p.name === 'Alvo');
  assert.ok(alvo, 'alvo na lista do admin');

  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const code = /<script>([\s\S]*)<\/script>/.exec(html)[1];
  const grantCalls = [];
  const els = {}, handlers = {}, store = {};
  const el = () => ({ innerHTML: '', textContent: '', className: '', value: '', style: { setProperty() {} }, dataset: {}, querySelector: () => el() });
  const sandbox = {
    document: { getElementById: id => els[id] || (els[id] = el()), addEventListener: (ty, f) => { handlers[ty] = f; }, querySelector: () => null, querySelectorAll: () => [], body: { dataset: {} }, documentElement: { style: { setProperty() {} } }, createElement: () => ({ getContext: () => ({}) }) },
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    location: { hash: '', pathname: '/' }, history: { replaceState() {} }, navigator: {}, confirm: () => true, console,
    fetch: (u, o) => { if (String(u).includes('/api/admin/grant')) grantCalls.push(JSON.parse(o.body || '{}')); return fetch(base + u, o); },
    setInterval: () => 0, setTimeout, clearTimeout, URL, Intl, Date, Math, JSON, Promise, grantCalls
  };
  vm.createContext(sandbox);
  store.st = adminTok;
  sandbox.document_handlers = handlers;
  const out = await vm.runInContext(code + `
  ;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms)); await wait(400);
    const out={};
    out.isAdmin=ST&&ST.isAdmin;
    await loadAdm();
    TAB='adm'; render();
    out.panel=$('app').innerHTML;
    const b={dataset:{a:'admMax',uid:'${alvo.uid}'},disabled:false,style:{},textContent:'Maxar'};
    const ev={target:{closest:()=>b},preventDefault(){}};
    await document_handlers.click(ev);
    out.afterFirst={calls:grantCalls.length,text:b.textContent};
    await document_handlers.click(ev);
    await wait(200);
    out.afterSecond={calls:grantCalls.length,toast:$('toast').textContent};
    return out;
  })()`, sandbox);

  assert.equal(out.isAdmin, true, 'a sessão do admin carrega com isAdmin');
  assert.match(out.panel, /data-a="admMax"/, 'o painel ADM tem o botão Maxar');
  assert.match(out.panel, new RegExp('data-uid="' + alvo.uid + '"'), 'o botão Maxar carrega o uid do jogador');
  assert.match(out.panel, /Maxar.*Nv 50, Rank S.*35 títulos/, 'o painel explica que o Maxar deixa o jogador no Nv 50, Rank S, com 35 títulos');
  assert.equal(out.afterFirst.calls, 0, 'o primeiro toque NÃO executa nenhum grant');
  assert.equal(out.afterFirst.text, 'Toque de novo para maxar', 'o primeiro toque arma a confirmação');
  assert.equal(out.afterSecond.calls, 38, 'o segundo toque executa 38 chamadas (ouro + 35 títulos + 20 chefes + nível)');

  const expected = [{ uid: alvo.uid, gold: 1000000 }]
    .concat(D.TITLES.map(x => ({ uid: alvo.uid, title: x.id })))
    .concat([{ uid: alvo.uid, clears: 20 }, { uid: alvo.uid, level: 50 }]);
  assert.deepEqual(grantCalls, expected, 'a ordem é ouro → 35 títulos na ordem dos dados → 20 chefes → nível 50 por último');
  assert.match(out.afterSecond.toast, /Jogador maxado: Nv 50, Rank S, 35 títulos, 1\.000\.000 de ouro/, 'o toast final confirma o resultado');

  const st = await call('GET', '/api/state', null, alvoTok);
  assert.equal(st.state.level, 50, 'o alvo ficou no Nv 50');
  assert.equal(st.state.gold, 1000000, 'o alvo ficou com 1.000.000 de ouro');
  // Rank S exige Nv 50 + 20 chefes derrotados (RK); o Maxar agora concede
  // os 20 chefes antes do nível, então o alvo termina Rank S.
  assert.equal(st.state.calc.rank.k, 'S', 'Nv 50 + 20 chefes é Rank S');
  assert.equal(st.state.titleList.filter(x => x.got).length, 35, 'o alvo tem os 35 títulos desbloqueados');

  // nada no Viper/admin além do esperado: o admin não foi maxado junto
  const stAdm = await call('GET', '/api/state', null, adminTok);
  assert.equal(stAdm.state.level, 1, 'o admin continua no Nv 1 — o Maxar só age sobre o jogador clicado');
});
