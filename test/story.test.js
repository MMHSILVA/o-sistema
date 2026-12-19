process.env.DB_FILE = ':memory:';
process.env.SECRET = 'segredo-teste-historia';
delete process.env.DATABASE_URL; delete process.env.ANTHROPIC_API_KEY; delete process.env.RESEND_API_KEY;
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm'), fs = require('fs'), path = require('path');
const E = require('../lib/engine');
const D = require('../lib/data');
const { createServer } = require('../server');

const T0 = Date.UTC(2026, 11, 7, 15, 0, 0); // segunda-feira, 12:00 em Brasília
const mk = (cls = 'assassino', level = 1) => {
  const S = E.newState(T0);
  E.run(S, { a: 'create', name: 'Jin', cls, avatar: {} }, T0);
  S.level = level;
  return S;
};
const act = (S, r, t = T0, rng) => E.run(S, r, t, rng);
const fails = (fn) => assert.throws(fn, E.GameError);
// Simula o progresso de mundo já registrado (o que regionFight escreveria).
const setWorld = (S, reg, wins, bossWins) => {
  S.world.regions[reg] = { wins, bossWins, lastDay: '', triesToday: 0 };
};

// ---------- 1. dados ----------
test('história: 4 capítulos, 1 por região, requisitos e recompensas exatos', () => {
  assert.equal(D.STORY_CHAPTERS.length, 4, 'são 4 capítulos');
  const ids = new Set(), regs = new Set();
  for (const ch of D.STORY_CHAPTERS) {
    assert.ok(ch.id && !ids.has(ch.id), 'id único: ' + ch.id); ids.add(ch.id);
    assert.ok(ch.n && ch.d, ch.id + ': nome e narrativa');
    assert.ok(!regs.has(ch.reg), 'uma região por capítulo: ' + ch.reg); regs.add(ch.reg);
    const reg = D.REGIONS.find(r => r.id === ch.reg);
    assert.ok(reg, ch.id + ': região existe em REGIONS');
    assert.ok(Number.isInteger(ch.wins) && ch.wins > 0, ch.id + ': wins');
    assert.ok(Number.isInteger(ch.bossWins) && ch.bossWins > 0, ch.id + ': bossWins');
    assert.ok(Number.isInteger(ch.clears) && ch.clears >= 0, ch.id + ': clears');
    assert.ok(ch.xp > 0 && ch.gold > 0, ch.id + ': XP e ouro');
    assert.ok(D.TITLES.some(t => t.id === ch.title), ch.id + ': título existe: ' + ch.title);
  }
  assert.deepEqual(D.STORY_CHAPTERS.map(c => c.reg), ['floresta', 'ruinas', 'abismo', 'infernal'], 'capítulos na ordem das regiões');
  const get = id => D.STORY_CHAPTERS.find(c => c.id === id);
  assert.deepEqual([get('cap1').wins, get('cap1').bossWins, get('cap1').clears, get('cap1').xp, get('cap1').gold], [3, 1, 0, 300, 200], 'cap1: 3 vitórias + 1 chefe, 300 XP, 200 ouro');
  assert.deepEqual([get('cap2').wins, get('cap2').bossWins, get('cap2').clears, get('cap2').xp, get('cap2').gold], [5, 1, 1, 600, 400], 'cap2: 5 + 1 + 1 chefe de dungeon, 600 XP, 400 ouro');
  assert.deepEqual([get('cap3').wins, get('cap3').bossWins, get('cap3').clears, get('cap3').xp, get('cap3').gold], [5, 2, 5, 1000, 800], 'cap3: 5 + 2 + 5 chefes, 1000 XP, 800 ouro');
  assert.deepEqual([get('cap4').wins, get('cap4').bossWins, get('cap4').clears, get('cap4').xp, get('cap4').gold, get('cap4').equipRar], [5, 2, 10, 2000, 1500, 3], 'cap4: 5 + 2 + 10 chefes, 2000 XP, 1500 ouro + épico');
  assert.equal(get('cap1').equipRar, undefined, 'só o cap4 dá equipamento');
});

test('história: 4 títulos novos, categoria História, tiers 1–4, nomes únicos, sem ouro e sem desbloqueio automático', () => {
  const names = D.TITLES.map(t => t.n);
  for (let i = 1; i <= 4; i++) {
    const t = D.TITLES.find(x => x.id === 'historia' + i);
    assert.ok(t, 'título historia' + i + ' existe');
    assert.equal(t.cat, 'História', 'historia' + i + ': categoria História');
    assert.equal(t.tier, i, 'historia' + i + ': tier ' + i);
    assert.equal(t.k, 'story', 'historia' + i + ': k story (fora do auto-desbloqueio de post())');
    assert.equal(t.gold, undefined, 'historia' + i + ': sem ouro no título (o ouro vem do capítulo)');
    assert.equal(names.filter(n => n === t.n).length, 1, 'nome único, sem colidir com "Lenda Viva": ' + t.n);
  }
  assert.equal(D.TITLES.length, 40, '35 títulos antigos + 4 da história + 1 do Natal 2026');
});

// ---------- 2. progresso ao vivo ----------
test('história: storyProgress lê o mundo e os chefes, sem salvar parcial', () => {
  const S = mk();
  assert.deepEqual(E.storyProgress(S, 'cap1'), { wins: 0, bossWins: 0, clears: 0, ok: false }, 'sem progresso');
  setWorld(S, 'floresta', 2, 1);
  assert.equal(E.storyProgress(S, 'cap1').ok, false, '2/3 vitórias ainda não basta');
  setWorld(S, 'floresta', 3, 1);
  assert.deepEqual(E.storyProgress(S, 'cap1'), { wins: 3, bossWins: 1, clears: 0, ok: true }, '3 vitórias + 1 chefe = completo');
  assert.equal(E.storyProgress(S, 'capX').ok, false, 'capítulo inexistente não explode');
  assert.equal(S.story.done.cap1, undefined, 'progresso parcial não marca nada como feito');
});

// ---------- 3. resgate: inválido, válido, duplo ----------
test('história: resgate recusado sem progresso, com região bloqueada e com id inválido', () => {
  const S = mk();
  fails(() => act(S, { a: 'storyClaim', id: 'cap1' }));
  fails(() => act(S, { a: 'storyClaim', id: 'capX' }));
  setWorld(S, 'floresta', 3, 1);
  // cap2 completo no progresso, mas o jogador é nível 1 e Ruínas exige 10.
  setWorld(S, 'ruinas', 5, 1); S.clears = 1;
  fails(() => act(S, { a: 'storyClaim', id: 'cap2' }));
  assert.equal(S.story.done.cap2, undefined, 'nada marcado após recusa');
});

test('história: resgate válido dá recompensa exata, título e marca 1x; duplo é recusado', () => {
  const S = mk();
  setWorld(S, 'floresta', 3, 1);
  const gold0 = S.gold, xpToday0 = S.xpToday;
  const c = act(S, { a: 'storyClaim', id: 'cap1' });
  assert.equal(S.gold, gold0 + 200, 'ouro exato: +200');
  assert.equal(S.xpToday, xpToday0 + 300, 'XP contabilizado no dia: +300');
  assert.ok(S.story.done.cap1, 'capítulo marcado como feito');
  assert.ok(S.titles.historia1, 'título historia1 concedido');
  const lg = c.lg.find(x => x.type === 'story' && x.ref === 'cap1');
  assert.ok(lg, 'ledger registra o resgate');
  assert.equal(lg.xp, 300, 'ledger: 300 XP');
  assert.equal(lg.gold, 200, 'ledger: 200 ouro');
  assert.match(c.ev.map(e => e.m).join(' '), /O Primeiro Uivo/, 'evento anuncia o capítulo');
  fails(() => act(S, { a: 'storyClaim', id: 'cap1' }));
  assert.equal(S.gold, gold0 + 200, 'resgate duplo não paga de novo');
});

// ---------- 4. jogador antigo sem S.story ----------
test('história: personagem antigo sem S.story resgata normalmente (ensureV22 preenche)', () => {
  const S = mk();
  delete S.story; // estado salvo antes da Frente 2
  setWorld(S, 'floresta', 3, 1);
  const c = act(S, { a: 'storyClaim', id: 'cap1' });
  assert.ok(S.story && S.story.done && S.story.done.cap1, 'ensureV22 criou S.story.done e o resgate marcou');
  assert.ok(S.titles.historia1, 'título concedido ao jogador antigo');
  assert.ok(c.lg.some(x => x.type === 'story'), 'ledger registra');
});

// ---------- 5. cap4: equipamento épico ----------
test('história: cap4 dá equipamento épico da classe, sem duplicar', () => {
  const S = mk('assassino', 35);
  setWorld(S, 'infernal', 5, 2); S.clears = 10;
  const c = act(S, { a: 'storyClaim', id: 'cap4' });
  assert.equal(S.gold, 1500, 'ouro exato: +1500');
  assert.ok(S.titles.historia4, 'título historia4 concedido');
  assert.ok(S.inv.equip.includes('lam_sistema'), 'épico da classe no inventário (Lâmina do Sistema)');
  assert.equal(S.inv.equip.filter(id => id === 'lam_sistema').length, 1, 'sem duplicar o equipamento');
  assert.match(c.ev.map(e => e.m).join(' '), /Lâmina do Sistema/, 'evento cita o equipamento');
});

// ---------- 6. títulos só via resgate ----------
test('história: cumprir os requisitos NÃO desbloqueia o título sozinho (só o resgate)', () => {
  const S = mk('assassino', 50);
  setWorld(S, 'floresta', 3, 1); setWorld(S, 'ruinas', 5, 1); setWorld(S, 'abismo', 5, 2); setWorld(S, 'infernal', 5, 2);
  S.clears = 10;
  E.run(S, null, T0); // sync + post, sem nenhuma ação
  for (let i = 1; i <= 4; i++) assert.equal(S.titles['historia' + i], undefined, 'historia' + i + ' não auto-desbloqueia');
});

// ---------- 7. servidor: state e meta ----------
test('história: /api/state expõe calc.story e /api/meta expõe storyChapters', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const call = async (m, p, b, tok) => { const x = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, ...(b ? { body: JSON.stringify(b) } : {}) }); return x.json(); };
  const meta = await call('GET', '/api/meta');
  assert.equal(meta.storyChapters.length, 4, 'meta: 4 capítulos');
  assert.equal(meta.storyChapters[0].id, 'cap1', 'meta: cap1 primeiro');
  const r = await call('POST', '/api/auth/register', { email: 'hist1@teste.com', pass: 'senha-forte-1' });
  await call('POST', '/api/act', { a: 'create', name: 'Hia', avatar: {} }, r.token);
  const st = await call('GET', '/api/state', null, r.token);
  assert.equal(st.state.calc.story.length, 4, 'state: 4 capítulos em calc.story');
  assert.deepEqual(st.state.calc.story[0].prog, { wins: 0, bossWins: 0, clears: 0, ok: false }, 'state: cap1 sem progresso');
  assert.equal(st.state.calc.story[0].done, false, 'state: cap1 não feito');
  const bad = await call('POST', '/api/act', { a: 'storyClaim', id: 'cap1' }, r.token);
  assert.ok(bad.error, 'API recusa resgate sem progresso');
});

// ---------- 8. cliente: aba História ----------
test('história: a aba História renderiza os capítulos com botão de resgate', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const code = /<script>([\s\S]*)<\/script>/.exec(html)[1];
  assert.match(html, /'hi','História'/, 'aba hi na lista de abas');
  assert.match(html, /hi:vStory/, 'render despacha hi para vStory');
  assert.match(html, /a==='storyClaim'/, 'storyClaim na whitelist do listener');
  const els = {}, handlers = {}, store = {};
  const el = () => ({ innerHTML: '', textContent: '', className: '', value: '', style: { setProperty() {} }, dataset: {}, querySelector: () => el() });
  const sandbox = {
    document: { getElementById: id => els[id] || (els[id] = el()), addEventListener: (t, f) => { handlers[t] = f; }, querySelector: () => null, querySelectorAll: () => [], body: { dataset: {} }, documentElement: { style: { setProperty() {} } }, createElement: () => ({ getContext: () => ({}) }) },
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } }, location: { hash: '', pathname: '/' }, history: { replaceState() {} }, navigator: {}, confirm: () => true, console,
    fetch: (u, o) => fetch(base + u, o), setInterval: () => 0, setTimeout, clearTimeout, URL, Intl, Date, Math, JSON, Promise
  };
  vm.createContext(sandbox);
  const call = async (m, p, b) => { const x = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return x.json(); };
  const r = await call('POST', '/api/auth/register', { email: 'hist2@teste.com', pass: 'senha-forte-1' });
  store.st = r.token;
  const out = await vm.runInContext(code + `
  ;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms)); await wait(400);
    const out={};
    await doAct('create',{name:'Hia',cls:'assassino',avatar:{mode:'manual',skin:1,hair:1,style:0,eyes:0,outfit:'armadura',consent:false}}); await wait(200);
    TAB='hi'; render();
    out.html=$('app').innerHTML;
    out.tabs=head();
    return out;
  })()`, sandbox);
  assert.match(out.tabs, /História/, 'o cabeçalho mostra a aba História');
  assert.match(out.html, /O Primeiro Uivo/, 'a aba lista o capítulo 1');
  assert.match(out.html, /Coroa do Inferno/, 'a aba lista o capítulo 4');
  assert.match(out.html, /data-a="storyClaim"/, 'botão de resgate presente');
  assert.match(out.html, /300 XP/, 'recompensa do cap1 visível');
  assert.doesNotMatch(out.html, /undefined/, 'nenhum "undefined" na renderização');
});
