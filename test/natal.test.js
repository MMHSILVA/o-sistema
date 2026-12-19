process.env.DB_FILE = ':memory:';
process.env.SECRET = 'segredo-teste-natal';
delete process.env.DATABASE_URL; delete process.env.ANTHROPIC_API_KEY; delete process.env.RESEND_API_KEY;
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const E = require('../lib/engine');
const D = require('../lib/data');
const { createServer } = require('../server');

// Evento de Natal 2026 (aprovado pelo Marcelo em 2026-12-19): de 19/12 a
// 26/12 (Brasília) substitui a rotação semanal, com chave de estado
// própria ('natal-2026') — resgate 1x no evento inteiro, recompensa
// +500 XP, +500 ouro e o título exclusivo "Guardião do Natal".
const NOON = (d) => Date.UTC(2026, 11, d, 15, 0, 0); // 12:00 em Brasília
const rngMid = () => 0.5;
const fails = (fn) => assert.throws(fn, E.GameError);
const mk = (t, cls = 'assassino', name = 'Viper') => {
  const S = E.newState(t);
  E.run(S, { a: 'create', name, cls, avatar: {} }, t);
  return S;
};
const act = (S, r, t) => E.run(S, r, t, rngMid);
const doMissions = (S, t, n) => {
  S.quests = S.quests.slice(0, 3); // dia tem 8 padrão e limite de 12
  for (let i = 0; i < n; i++) {
    act(S, { a: 'add', name: 'Missão natalina ' + i, xp: 10, cat: 'outro', v: 'manual' }, t);
    act(S, { a: 'done', id: S.quests.at(-1).id }, t);
  }
};

// ---------- janela do evento ----------
test('natal: dentro da janela (19/12 a 26/12) currentEvent é o Evento de Natal', () => {
  for (const d of [19, 21, 25, 26]) {
    const ev = E.currentEvent(NOON(d));
    assert.equal(ev.id, 'natal', `dia ${d}/12 é Natal`);
    assert.equal(ev.week, 'natal-2026', 'chave de estado própria do evento');
    assert.equal(ev.need, 5);
    assert.equal(ev.gold, 500);
    assert.equal(ev.xp, 500);
    assert.equal(ev.title, 'natal2026');
  }
});

test('natal: fora da janela volta a rotação semanal normal', () => {
  for (const d of [18, 27]) {
    const ev = E.currentEvent(NOON(d));
    assert.notEqual(ev.id, 'natal', `dia ${d}/12 não é Natal`);
    assert.ok(D.EVENTS.some(e => e.id === ev.id), 'evento da rotação semanal');
    assert.match(ev.week, /^\d{4}-\d{2}-\d{2}$/, 'chave é a segunda-feira da semana');
    assert.equal(ev.title, undefined, 'evento semanal não concede título');
  }
});

// ---------- resgate ----------
test('natal: entrar + 5 missões + resgatar concede ouro, XP e o título, só 1x', () => {
  const T = NOON(21);
  const S = mk(T);
  assert.ok(!S.titles.natal2026, 'título não vem de graça na criação');
  act(S, { a: 'eventJoin' }, T);
  assert.equal(S.events.key, 'natal-2026');
  doMissions(S, T, 5);
  assert.equal(S.events.missions, 5);
  assert.ok(!S.titles.natal2026, 'título só sai no resgate, nunca automático');
  const gold0 = S.gold;
  const c = act(S, { a: 'eventClaim' }, T);
  assert.equal(S.events.claimed, true);
  assert.equal(S.gold, gold0 + 500, '+500 ouro');
  assert.ok(c.lg.some(l => l.type === 'event' && l.xp === 500 && l.gold === 500 && l.ref === 'natal'), 'ledger registra +500 XP e +500 ouro');
  assert.equal(S.titles.natal2026, '2026-12-21', 'título Guardião do Natal concedido com a data');
  assert.ok(c.ev.some(e => e.t === 'title' && /Guardião do Natal/.test(e.m)), 'aviso do título exclusivo');
  fails(() => act(S, { a: 'eventClaim' }, T)); // 2º resgate bloqueado
  // Continua bloqueado em outro dia dentro da janela (1x no evento inteiro).
  fails(() => act(S, { a: 'eventClaim' }, NOON(25)));
});

test('natal: resgatar sem missões suficientes falha (e sem entrar também)', () => {
  const T = NOON(20);
  const S = mk(T);
  fails(() => act(S, { a: 'eventClaim' }, T)); // sem entrar
  act(S, { a: 'eventJoin' }, T);
  fails(() => act(S, { a: 'eventClaim' }, T)); // 0 missões
  doMissions(S, T, 4);
  assert.equal(S.events.missions, 4);
  fails(() => act(S, { a: 'eventClaim' }, T)); // faltam missões
  assert.ok(!S.titles.natal2026, 'sem resgate, sem título');
});

// ---------- título e banner ----------
test('natal: título existe nos dados (40 no total) e o banner está vendado', () => {
  assert.equal(D.TITLES.length, 40);
  const tt = D.TITLES.find(t => t.id === 'natal2026');
  assert.ok(tt, 'título natal2026 existe');
  assert.equal(tt.n, 'Guardião do Natal');
  assert.equal(tt.cat, 'Evento');
  assert.equal(tt.tier, 3);
  const banner = path.join(__dirname, '..', 'public', 'vendor', 'natal-2026.webp');
  const size = fs.statSync(banner).size;
  assert.ok(size > 20000 && size <= 250 * 1024, `banner vendado com tamanho real e leve (${size} bytes)`);
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.match(html, /\/vendor\/natal-2026\.webp/, 'o cartão do evento usa o banner vendado');
  assert.match(html, /ev\.id==='natal'/, 'o visual festivo só aparece no evento de Natal');
});

test('natal: servidor serve o banner em /vendor/natal-2026.webp como image/webp', async (t) => {
  const { server } = await createServer(); t.after(() => server.close());
  await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const x = await fetch(base + '/vendor/natal-2026.webp');
  assert.equal(x.status, 200);
  assert.match(x.headers.get('content-type') || '', /image\/webp/);
  const buf = Buffer.from(await x.arrayBuffer());
  assert.ok(buf.length > 20000, 'banner servido com tamanho real');
  // A trava antiga continua: executável na raiz de vendor/ é proibido.
  const exe = await fetch(base + '/vendor/natal-2026.webp.exe');
  assert.ok(exe.status === 403 || exe.status === 404, 'só imagem é servida da raiz de vendor/');
});
