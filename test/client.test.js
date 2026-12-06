process.env.DB_FILE = ':memory:'; process.env.SECRET = 'x'; delete process.env.DATABASE_URL;
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('fs'), path = require('path');
const { createServer } = require('../server');

test('a interface renderiza todas as telas e executa as ações contra o servidor', async (t) => {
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
  const errors = [];
  vm.createContext(sandbox);
  const r = await call('POST', '/api/auth/register', { email: 'ui@teste.com', pass: 'senha-forte-1' });
  async function call(m, p, b) { const x = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return x.json(); }
  store.st = r.token;
  const harness = `
  ;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms)); await wait(400);
    const out={};
    out.create=$('app').innerHTML; 
    const click=async(a,data={})=>{const b={dataset:{a,...data},disabled:false};await document_handlers.click({target:{closest:()=>b},preventDefault(){}});await wait(60)};
    CRE.name='Jin';CRE.step=3;CRE.clsIntent='mago';render();out.createMage=$('app').innerHTML;
    // O assistente cria com clsIntent (preview); para testar as telas com
    // classe, este teste usa o caminho legado da API (cls na criação), que
    // continua suportado pelo servidor. O fluxo do assistente é coberto em
    // test/create3d.test.js (cawake).
    await doAct('create',{name:'Jin',cls:'mago',avatar:{mode:'manual',skin:1,hair:1,style:0,eyes:0,outfit:'armadura',consent:false}});await wait(200);
    out.created=ST&&ST.created;
    out.tabs={};
    for(const t of ['pf','hb','mi','du','so','lo','ct']){TAB=t;render();out.tabs[t]=$('app').innerHTML}
    TAB='rk';render();await wait(400);out.tabs.rk=$('app').innerHTML;
    TAB='ar';render();await wait(400);out.tabs.ar=$('app').innerHTML;
    await click('add');  // nome vazio deve dar erro tratado, sem quebrar
    $('qn').value='Arrumar a mesa';$('qx').value='30';$('qc').value='outro';$('qv').value='manual';TAB='mi';await click('add');
    const q=ST.quests.at(-1);await click('finish',{id:q.id});
    out.xp=ST.xp;out.done=ST.quests.at(-1).done;
    ST.points=0;await click('alloc',{k:'INT'}); out.err=$('toast').textContent;
    await click('op',{id:1});TAB='mi';render();out.timerPanel=$('app').innerHTML;
    await click('tst',{id:1});out.running=ST.quests[0].run;
    await click('op',{id:6});out.quizPanel=$('app').innerHTML;
    await click('op',{id:5});out.fotoPanel=$('app').innerHTML;
    await click('op',{id:4});out.gpsPanel=$('app').innerHTML;
    await click('ledger');TAB='ct';render();out.ledger=$('app').innerHTML;
    out.avatar=avatar(ST,100);out.badges=[0,1,2,3,4,5].map(i=>badge(i)).join('');
    return out;
  })()`;
  sandbox.document_handlers = handlers;
  const out = await vm.runInContext(code + harness, sandbox);
  assert.match(out.create, /O Despertar/); assert.match(out.createMage, /Mago/);
  assert.equal(out.created, true);
  assert.match(out.tabs.pf, /Atributos/); assert.match(out.tabs.pf, /Rank E/); assert.match(out.tabs.mi, /Missões de hoje/); assert.match(out.tabs.du, /Rei Goblin/);
  assert.match(out.tabs.hb, /Habilidades/); assert.match(out.tabs.hb, /Projétil Arcano/); assert.match(out.tabs.hb, /SP disponível/);
  assert.match(out.tabs.rk, /Ranking online/);
  assert.match(out.tabs.ar, /Arena PvP/); assert.match(out.tabs.ar, /Adversários/); assert.doesNotMatch(out.tabs.ar, /BOT/); assert.match(out.tabs.ar, /Desafiar/); assert.match(out.tabs.ar, /Ranking da arena/);
  assert.match(out.tabs.rk, /pod/); assert.match(out.tabs.ar, /pod/); assert.match(out.tabs.ar, /ti/);
  assert.doesNotMatch(Object.values(out.tabs).join(''), /BOT/);
  assert.match(out.tabs.so, /Exército das sombras/); assert.match(out.tabs.lo, /Moldura Obsidiana/); assert.match(out.tabs.ct, /Excluir minha conta/);
  assert.ok(out.xp > 0); assert.equal(out.done, true);
  assert.match(out.timerPanel, /Cronômetro/); assert.equal(out.running, true);
  assert.match(out.quizPanel, /Quiz|quiz/); assert.match(out.fotoPanel, /foto|Foto/); assert.match(out.gpsPanel, /Iniciar GPS/);
  assert.match(out.ledger, /Arrumar a mesa/);
  assert.match(out.avatar, /<svg/); assert.equal((out.badges.match(/<svg/g) || []).length, 6);
  assert.doesNotMatch(Object.values(out.tabs).join(''), /undefined|NaN|\[object/);
});
