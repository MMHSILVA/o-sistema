process.env.DB_FILE = ':memory:'; process.env.SECRET = 'x'; delete process.env.DATABASE_URL;
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('fs'), path = require('path');
const { createServer } = require('../server');
const D = require('../lib/data');

// Títulos com ranking e cor (2026-12-06): cada título tem `tier` (0–5,
// na escala de raridade do jogo) e `color` (a cor da raridade do tier).
// A lógica de desbloqueio (k/n_) e os nomes/descrições não mudaram.
const PALETTE = ['#9aa3b2', '#4ade80', '#3b9eff', '#a855f7', '#f59e0b', '#ff4d6d'];
const TIER_NAMES = ['Comum', 'Incomum', 'Raro', 'Épico', 'Lendário', 'Mítico'];

// ---------- 1. dados ----------
test('títulos: todos têm tier (0–5) e cor da paleta de raridade; mesmo tier, mesma cor', () => {
  assert.equal(D.TITLES.length, 40, 'são 40 títulos');
  const ids = new Set();
  const byTier = {};
  for (const t of D.TITLES) {
    assert.ok(t.id && !ids.has(t.id), 'id único: ' + t.id); ids.add(t.id);
    assert.ok(t.n && t.d && t.cat, t.id + ': nome, descrição e categoria');
    assert.ok(t.k !== undefined && t.n_ !== undefined, t.id + ': regra de desbloqueio (k/n_) intacta');
    assert.ok(Number.isInteger(t.tier) && t.tier >= 0 && t.tier <= 5, t.id + ': tier 0–5');
    // Exceção documentada: o título do Evento de Natal 2026 usa o ciano
    // da arte aprovada (#22d3ee) em vez do roxo do tier 3 — identidade
    // do evento, decisão do Marcelo ao aprovar a prévia.
    if (t.id === 'natal2026') { assert.equal(t.color, '#22d3ee', 'natal2026: ciano do evento'); }
    else {
      assert.ok(PALETTE.includes(t.color), t.id + ': cor na paleta de raridade (' + t.color + ')');
      assert.equal(t.color, PALETTE[t.tier], t.id + ': a cor é a da raridade do tier');
    }
    (byTier[t.tier] = byTier[t.tier] || []).push(t.id);
  }
  for (let i = 0; i <= 5; i++) assert.ok((byTier[i] || []).length >= 1, 'tier ' + i + ' (' + TIER_NAMES[i] + ') tem pelo menos um título');
  // pontos de referência da escala
  const get = id => D.TITLES.find(t => t.id === id);
  assert.equal(get('despertado').tier, 0, 'primeiro título é Comum');
  assert.equal(get('arena_primeira').tier, 0, 'primeira vitória na Arena é Comum');
  assert.equal(get('arena_invicto').tier, 2, 'Invicto é Raro');
  assert.equal(get('despertar4').tier, 5, 'Monarca Desperto é Mítico');
  assert.equal(get('lendario3').tier, 5, 'o título lendário final é Mítico');
});

// ---------- 2. servidor: titleList expõe tier e cor ----------
test('títulos: /api/state expõe tier e cor de cada título no titleList', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const call = async (m, p, b, tok) => { const x = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, ...(b ? { body: JSON.stringify(b) } : {}) }); return x.json(); };
  const r = await call('POST', '/api/auth/register', { email: 'tit1@teste.com', pass: 'senha-forte-1' });
  await call('POST', '/api/act', { a: 'create', name: 'Tia', avatar: {} }, r.token);
  const st = await call('GET', '/api/state', null, r.token);
  assert.equal(st.state.titleList.length, 40);
  for (const tl of st.state.titleList) {
    const src = D.TITLES.find(x => x.id === tl.id);
    assert.ok(src, 'titleList só tem títulos conhecidos: ' + tl.id);
    assert.equal(tl.tier, src.tier, tl.id + ': tier do servidor = tier dos dados');
    assert.equal(tl.color, src.color, tl.id + ': cor do servidor = cor dos dados');
  }
});

// ---------- 3. cliente: chip colorido + fallback ----------
test('títulos: o chip colorido aparece no cabeçalho, no cartão do Perfil e na lista; fallback para título antigo sem tier/cor', async (t) => {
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
  const r = await call('POST', '/api/auth/register', { email: 'tit2@teste.com', pass: 'senha-forte-1' });
  store.st = r.token;
  sandbox.document_handlers = handlers;
  const out = await vm.runInContext(code + `
  ;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms)); await wait(400);
    const out={};
    await doAct('create',{name:'Tia',cls:'assassino',avatar:{mode:'manual',skin:1,hair:1,style:0,eyes:0,outfit:'armadura',consent:false}}); await wait(200);
    // título Mítico em uso (só para renderizar — o desbloqueio não muda)
    ST.title='despertar4';
    TAB='pf'; render();
    out.profile=$('app').innerHTML;
    out.head=head();
    out.chipMytico=titleChip({n:'Monarca Desperto',tier:5,color:'#ff4d6d'});
    out.chipFallback=titleChip({n:'Antigo'});
    out.chipTierOnly=titleChip({n:'SemCor',tier:5});
    return out;
  })()`, sandbox);
  assert.match(out.head, /#ff4d6d/, 'o cabeçalho mostra o título Mítico em vermelho-rosa');
  assert.match(out.head, /Monarca Desperto/, 'o cabeçalho mostra o nome do título');
  assert.match(out.profile, /#ff4d6d/, 'o cartão do Perfil mostra o título na cor dele');
  assert.match(out.profile, /Despertar · Mítico/, 'a lista mostra a categoria e o nome do tier na cor do título');
  assert.match(out.profile, /Arena · Raro/, 'a lista mostra o tier de um título de Arena');
  assert.match(out.profile, /#3b9eff/, 'a lista mostra o Invicto em azul (Raro)');
  assert.match(out.chipMytico, /color:#ff4d6d;border-color:#ff4d6d/, 'o chip usa a cor do título no texto e na borda');
  assert.match(out.chipFallback, /color:#9aa3b2/, 'título antigo sem tier/cor cai no padrão Comum');
  assert.match(out.chipTierOnly, /color:#ff4d6d/, 'título sem cor usa a cor do tier');
  assert.doesNotMatch(out.profile, /undefined/, 'nenhum "undefined" na renderização do título');
});
