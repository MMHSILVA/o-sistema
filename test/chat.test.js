process.env.DB_FILE = ':memory:';
process.env.SECRET = 'segredo-teste-chat';
delete process.env.DATABASE_URL; delete process.env.ANTHROPIC_API_KEY; delete process.env.RESEND_API_KEY;
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm'), fs = require('fs'), path = require('path');
const { open } = require('../lib/db');
const { createServer } = require('../server');

// ---------- chat global e da guilda (2026-12-06) ----------
let base, srv;
const call = async (m, p, body, tok) => {
  const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json().catch(() => null) };
};
test.before(async () => { const s = await createServer(); srv = s.server; await new Promise(r => srv.listen(0, r)); base = 'http://127.0.0.1:' + srv.address().port; });
test.after(() => srv.close());

async function user(email, name, cls = 'guerreiro') {
  const t = (await call('POST', '/api/auth/register', { email, pass: 'senha-forte-1' })).j.token;
  await call('POST', '/api/act', { a: 'create', name, cls, avatar: {} }, t);
  return t;
}
async function uidOf(adminTok, name) {
  const players = (await call('GET', '/api/admin/players', null, adminTok)).j.items;
  return players.find(p => p.name === name).uid;
}

test('chat global: enviar e ler; o nome exibido é o do personagem, não o enviado pelo navegador', async () => {
  const tA = await user('cA@teste.com', 'AnaC');
  const tB = await user('cB@teste.com', 'BetoC');
  const r = await call('POST', '/api/chat', { channel: 'global', text: 'Olá, pessoal!', name: 'Falso' }, tA);
  assert.equal(r.s, 200);
  assert.equal(r.j.item.name, 'AnaC', 'nome vem do servidor, não do corpo');
  assert.equal(r.j.item.text, 'Olá, pessoal!');
  const read = await call('GET', '/api/chat?channel=global', null, tB);
  assert.equal(read.s, 200);
  assert.ok(read.j.items.some(m => m.name === 'AnaC' && m.text === 'Olá, pessoal!'));
});

test('chat: texto vazio e acima de 200 caracteres são recusados; 200 caracteres passam', async () => {
  const t = await user('cD@teste.com', 'DudaC');
  assert.equal((await call('POST', '/api/chat', { channel: 'global', text: '   ' }, t)).s, 400);
  assert.equal((await call('POST', '/api/chat', { channel: 'global', text: 'x'.repeat(201) }, t)).s, 400);
  assert.equal((await call('POST', '/api/chat', { channel: 'global', text: 'y'.repeat(200) }, t)).s, 200);
});

test('chat: limite de envio — 1 mensagem a cada 3 segundos por jogador', async () => {
  const t = await user('cE@teste.com', 'EvaC');
  assert.equal((await call('POST', '/api/chat', { channel: 'global', text: 'primeira' }, t)).s, 200);
  const fast = await call('POST', '/api/chat', { channel: 'global', text: 'segunda' }, t);
  assert.equal(fast.s, 429);
  await new Promise(r => setTimeout(r, 3100));
  assert.equal((await call('POST', '/api/chat', { channel: 'global', text: 'terceira' }, t)).s, 200);
});

test('chat: sem personagem criado, não envia; sem login, 401', async () => {
  const t = (await call('POST', '/api/auth/register', { email: 'cF@teste.com', pass: 'senha-forte-1' })).j.token;
  assert.equal((await call('POST', '/api/chat', { channel: 'global', text: 'oi' }, t)).s, 400);
  assert.equal((await call('GET', '/api/chat?channel=global')).s, 401);
  assert.equal((await call('POST', '/api/chat', { channel: 'global', text: 'oi' })).s, 401);
});

test('chat da guilda: membros enviam e leem; quem não é membro leva 403 na leitura e no envio', async () => {
  const admin = await user('marcelohm214@gmail.com', 'Dono', 'guerreiro');
  const tA = await user('gA2@teste.com', 'AnaG', 'mago');
  const tB = await user('gB2@teste.com', 'BetoG', 'paladino');
  const tC = await user('gC2@teste.com', 'CleoG', 'assassino');
  await call('POST', '/api/admin/grant', { uid: await uidOf(admin, 'AnaG'), gold: 1000 }, admin);
  const created = await call('POST', '/api/act', { a: 'guildCreate', name: 'LobosC' }, tA);
  assert.equal(created.s, 200);
  const gid = created.j.state.guildId;
  assert.ok(gid);
  assert.equal((await call('POST', '/api/act', { a: 'guildJoin', id: gid }, tB)).s, 200);
  const ch = 'guild:' + gid;
  assert.equal((await call('POST', '/api/chat', { channel: ch, text: 'Bora, guilda!' }, tA)).s, 200);
  const readB = await call('GET', '/api/chat?channel=' + encodeURIComponent(ch), null, tB);
  assert.equal(readB.s, 200);
  assert.ok(readB.j.items.some(m => m.name === 'AnaG' && m.text === 'Bora, guilda!'));
  // quem não é membro não lê nem envia
  assert.equal((await call('GET', '/api/chat?channel=' + encodeURIComponent(ch), null, tC)).s, 403);
  assert.equal((await call('POST', '/api/chat', { channel: ch, text: 'invasão' }, tC)).s, 403);
  // canal malformado
  assert.equal((await call('GET', '/api/chat?channel=guild:..%2F..', null, tA)).s, 400);
  assert.equal((await call('GET', '/api/chat?channel=outro', null, tA)).s, 400);
});

test('chat: banco guarda só as últimas 100 mensagens por canal', async () => {
  const db = await open();
  for (let i = 0; i < 105; i++) await db.chatAdd('global', 'u1', 'Ana', 'msg ' + i);
  const items = await db.chatList('global', 100);
  assert.equal(items.length, 100);
  assert.equal(items[0].text, 'msg 5', 'as 5 mais antigas foram apagadas');
  assert.equal(items[99].text, 'msg 104');
  // outro canal não é afetado
  await db.chatAdd('guild:g-1', 'u1', 'Ana', 'só da guilda');
  assert.equal((await db.chatList('guild:g-1', 100)).length, 1);
  assert.equal((await db.chatList('global', 100)).length, 100);
});

// ---------- cliente: aba Chat, aba Guilda e Loja ----------
test('cliente: aba Chat envia e mostra a mensagem (sem HTML do usuário); aba Guilda com benefícios; Loja com preço sem quebra', async (t) => {
  const { server } = await createServer(); t.after(() => server.close());
  await new Promise(r => server.listen(0, r));
  const base2 = 'http://127.0.0.1:' + server.address().port;
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const code = /<script>([\s\S]*)<\/script>/.exec(html)[1];
  const els = {}, handlers = {}, store = {};
  const el = () => ({ innerHTML: '', textContent: '', className: '', value: '', style: { setProperty() {} }, dataset: {}, querySelector: () => el() });
  const sandbox = {
    document: { getElementById: id => els[id] || (els[id] = el()), addEventListener: (t, f) => { handlers[t] = f; }, querySelector: () => null, querySelectorAll: () => [], body: { dataset: {} }, documentElement: { style: { setProperty() {} } }, createElement: () => ({ getContext: () => ({}) }) },
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    location: { hash: '', pathname: '/' }, history: { replaceState() {} }, navigator: {}, confirm: () => true, console,
    fetch: (u, o) => fetch(base2 + u, o), setInterval: () => 0, setTimeout, clearTimeout, URL, Intl, Date, Math, JSON, Promise
  };
  vm.createContext(sandbox);
  const reg = await (await fetch(base2 + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'ui2@teste.com', pass: 'senha-forte-1' }) })).json();
  store.st = reg.token;
  const harness = `
  ;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms)); await wait(400);
    const out={};
    const click=async(a,data={})=>{const b={dataset:{a,...data},disabled:false};await document_handlers.click({target:{closest:()=>b},preventDefault(){}});await wait(60)};
    await doAct('create',{name:'Jin',cls:'mago',avatar:{mode:'manual',skin:1,hair:1,style:0,eyes:0,outfit:'armadura',consent:false}});await wait(200);
    TAB='ch';render();await wait(400);out.chat=$('app').innerHTML;
    $('chatIn').value='Olá, mundo!';await click('chatSend',{ch:'global',in:'chatIn'});await wait(400);out.chatAfter=$('app').innerHTML;
    await wait(3100);await api('/api/chat',{channel:'global',text:'<b>oi</b>'});await loadChat('global');await wait(400);out.chatXss=$('app').innerHTML;
    TAB='gu';render();await wait(400);out.guild=$('app').innerHTML;
    // simula estar numa guilda (o fluxo criar/entrar é coberto nos testes de servidor)
    ST.guildId='g-x';GUILD={items:[{id:'g-x',name:'Lobos',leaderUid:ST._uid,leaderName:'Jin',members:[{uid:ST._uid,name:'Jin',level:1,cls:'mago'}],count:1,maxMembers:20,weeklyQuests:3,weeklyNeed:15,weeklyRewarded:false,score:3}]};
    TAB='gu';render();await wait(400);out.guildMine=$('app').innerHTML;
    TAB='lo';render();await wait(400);out.shop=$('app').innerHTML;
    TAB='pf';render();out.pf=$('app').innerHTML;
    return out;
  })()`;
  sandbox.document_handlers = handlers;
  const out = await vm.runInContext(code + harness, sandbox);
  assert.match(out.chat, /Chat global/);
  assert.match(out.chat, /chatIn/);
  assert.match(out.chatAfter, /Olá, mundo!/);
  assert.doesNotMatch(out.chatXss, /<b>oi<\/b>/);
  assert.match(out.chatXss, /&lt;b&gt;oi&lt;\/b&gt;/);
  assert.match(out.guild, /Por que ter uma guilda/);
  assert.match(out.guild, /Nenhuma guilda ainda/);
  assert.doesNotMatch(out.guild, /gchatIn/); // sem guilda, não há seção de chat da guilda
  assert.match(out.guildMine, /Chat da guilda/);
  assert.match(out.guildMine, /gchatIn/);
  assert.match(out.guildMine, /Líder/);
  assert.match(out.guildMine, /Você/);
  assert.match(out.guildMine, /Missão semanal: 3\/15/);
  assert.match(out.shop, /shopbtn/);
  assert.match(out.shop, /5000 ouro/);
  assert.match(out.pf, /Rank <b/);
  assert.match(out.pf, /Ferro/);
  // Arena: o oponente é espelhado (item 5) — verificado no CSS da página
  assert.match(html, /\.fighter\.foe \.avt2d svg\{transform:scaleX\(-1\)\}/);
});
