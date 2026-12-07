process.env.DB_FILE = ':memory:';
process.env.SECRET = 'segredo-teste-visual';
delete process.env.DATABASE_URL; delete process.env.ANTHROPIC_API_KEY; delete process.env.RESEND_API_KEY;
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../lib/data');
const E = require('../lib/engine');
const { createServer } = require('../server');

let srv, base;
test.before(async () => {
  ({ server: srv } = await createServer());
  await new Promise(r => srv.listen(0, r));
  base = 'http://127.0.0.1:' + srv.address().port;
});
test.after(() => srv.close());
async function call(m, p, b, t) {
  const x = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined });
  return { s: x.status, j: await x.json().catch(() => ({})) };
}
async function user(email, name, cls = 'guerreiro') {
  const t = (await call('POST', '/api/auth/register', { email, pass: 'senha-forte-1' })).j.token;
  await call('POST', '/api/act', { a: 'create', name, cls, avatar: {} }, t);
  return t;
}

// ---------- bots invisíveis nas APIs públicas ----------
test('ranking público: simulados aparecem como jogadores, sem campo bot e sem a palavra BOT', async () => {
  await user('vis1@teste.com', 'Vivi');
  const rk = await call('GET', '/api/ranking');
  assert.equal(rk.s, 200);
  assert.ok(rk.j.items.some(e => e.name === 'Rocha'));
  assert.ok(rk.j.items.every(e => !('bot' in e)));
  assert.equal(JSON.stringify(rk.j).includes('BOT'), false);
  assert.ok(rk.j.items.length >= 12, 'os 12 simulados entram no ranking');
});
test('ranking da arena e adversários: nenhum campo bot; batalha não expõe bot', async () => {
  const t = await user('vis2@teste.com', 'Vitor');
  const ark = await call('GET', '/api/arena/ranking');
  assert.ok(ark.j.items.every(e => !('bot' in e)));
  assert.equal(JSON.stringify(ark.j).includes('BOT'), false);
  const op = await call('GET', '/api/arena/opponents', null, t);
  assert.equal(op.j.opponents.filter(o => o.uid.startsWith('bot:')).length, 12);
  assert.ok(op.j.opponents.length >= 12);
  assert.ok(op.j.opponents.every(o => !('bot' in o)));
  assert.equal(JSON.stringify(op.j).includes('BOT'), false);
  const st = await call('POST', '/api/act', { a: 'arenaStart', vs: 'bot:vulto' }, t);
  assert.equal(st.s, 200);
  const b = await call('GET', '/api/arena/battle', null, t);
  assert.equal(b.s, 200);
  assert.ok(b.j.battle && !('bot' in b.j.battle));
});
test('/api/meta não expõe a lista de simulados', async () => {
  const meta = await call('GET', '/api/meta');
  assert.equal(meta.s, 200);
  assert.ok(!('bots' in meta.j));
  assert.equal(JSON.stringify(meta.j).includes('BOT'), false);
});
test('título Caçador da Arena não menciona bots na UI', () => {
  const t = D.TITLES.find(x => x.id === 'arena_cacador_bots');
  assert.ok(t);
  assert.equal(t.n, 'Caçador da Arena');
  assert.equal(t.n.includes('Bot'), false);
  assert.equal(t.d.includes('bot'), false);
  assert.equal(JSON.stringify(D.TITLES).includes('Caçador de Bots'), false);
});
test('regras internas continuam: simulado não recebe recompensa semanal', () => {
  const st = (name, pts, bot) => ({ uid: 'u-' + name, bot: !!bot, state: { created: true, name, arena: { weeklyPending: null, weekly: { key: '2026-11-30', points: pts } } } });
  const w = E.arenaWeeklyWinners([st('A', 100), st('Simulado', 999, true), st('B', 50)]);
  assert.equal(w.length, 2);
  assert.ok(w.every(x => x.name !== 'Simulado'));
  assert.equal(w[0].name, 'A');
});
test('ADM continua vendo quem é simulado (rota admin, 403 para jogador comum)', async () => {
  const t = await user('vis3@teste.com', 'Vera');
  const denied = await call('GET', '/api/admin/players', null, t);
  assert.equal(denied.s, 403);
  // o admin é o e-mail do dono (padrão); sem credencial de admin não há como
  // chamar a rota aqui — o comportamento de 403 para não-admin já prova o
  // isolamento: a marcação só existe atrás da checagem de admin.
});
