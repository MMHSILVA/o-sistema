process.env.DB_FILE = ':memory:';
process.env.SECRET = 'segredo-de-teste';
delete process.env.DATABASE_URL; delete process.env.ANTHROPIC_API_KEY; delete process.env.RESEND_API_KEY;
const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('../server');

let base, srv, logs = [];
const origLog = console.log; console.log = (...a) => { logs.push(a.join(' ')); };
test.before(async () => { const s = await createServer(); srv = s.server; await new Promise(r => srv.listen(0, r)); base = 'http://127.0.0.1:' + srv.address().port; });
test.after(() => { console.log = origLog; srv.close(); });

const call = async (m, p, body, tok) => {
  const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json().catch(() => null) };
};
const JPG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
let tok;

test('cadastro, login e erros de credenciais', async () => {
  let r = await call('POST', '/api/auth/register', { email: 'jin@teste.com', pass: 'senha-forte-1' }); assert.equal(r.s, 200); tok = r.j.token;
  assert.equal((await call('POST', '/api/auth/register', { email: 'JIN@teste.com', pass: 'senha-forte-1' })).s, 409);
  assert.equal((await call('POST', '/api/auth/register', { email: 'x@teste.com', pass: '123' })).s, 400);
  assert.equal((await call('POST', '/api/auth/login', { email: 'jin@teste.com', pass: 'errada!!' })).s, 401);
  assert.equal((await call('POST', '/api/auth/login', { email: 'jin@teste.com', pass: 'senha-forte-1' })).s, 200);
});
test('rotas do jogo exigem login e token adulterado é recusado', async () => {
  assert.equal((await call('GET', '/api/state')).s, 401);
  assert.equal((await call('GET', '/api/state', null, tok.slice(0, -2) + 'xx')).s, 401);
});
test('criar personagem e ler o estado', async () => {
  let r = await call('GET', '/api/state', null, tok); assert.equal(r.j.state.created, false);
  assert.equal((await call('POST', '/api/act', { a: 'done', id: 1 }, tok)).s, 400);
  r = await call('POST', '/api/act', { a: 'create', name: 'Jin', cls: 'paladino', avatar: { mode: 'manual', skin: 2, hair: 1 } }, tok);
  assert.equal(r.s, 200); assert.deepEqual(r.j.state.cls, ['paladino']); assert.equal(r.j.state.calc.color, '#e6b422');
});
test('ações internas não podem ser chamadas pelo navegador', async () => {
  for (const a of ['quizSet', 'quizStart', 'quizFail', 'proof', 'rank', 'xp'])
    assert.equal((await call('POST', '/api/act', { a, id: 6, qs: [] }, tok)).s, 400);
});
test('o navegador não consegue alterar XP, ouro ou rank', async () => {
  const r = await call('POST', '/api/act', { a: 'rename', name: 'Jin', xp: 99999, gold: 99999, level: 50, rank: 5 }, tok);
  assert.equal(r.j.state.xp, 0); assert.equal(r.j.state.gold, 0); assert.equal(r.j.state.level, 1); assert.equal(r.j.state.rank, 0);
});
test('missão com validação não conclui sem prova', async () => {
  const r = await call('POST', '/api/act', { a: 'done', id: 8 }, tok); assert.equal(r.s, 400);
});
test('missão manual rende XP e entra no histórico de transações', async () => {
  let r = await call('POST', '/api/act', { a: 'add', name: 'Arrumar a mesa', xp: 40 }, tok);
  const id = r.j.state.quests.at(-1).id;
  r = await call('POST', '/api/act', { a: 'done', id }, tok); assert.ok(r.j.state.xp > 0);
  const l = await call('GET', '/api/ledger', null, tok); assert.equal(l.j.items[0].type, 'quest'); assert.equal(l.j.items[0].note, 'Arrumar a mesa');
});
test('20 pedidos simultâneos concluem a missão uma única vez', async () => {
  let r = await call('POST', '/api/act', { a: 'add', name: 'Outra tarefa', xp: 40 }, tok);
  const id = r.j.state.quests.at(-1).id, xp0 = r.j.state.xp;
  const rs = await Promise.all(Array.from({ length: 20 }, () => call('POST', '/api/act', { a: 'done', id }, tok)));
  assert.equal(rs.filter(x => x.s === 200).length, 1);
  const s = (await call('GET', '/api/state', null, tok)).j.state; assert.equal(s.xp - xp0, s.quests.find(q => q.id === id).earned);
});
test('foto de prova libera a missão de foto', async () => {
  assert.equal((await call('POST', '/api/proof', { id: 5, data: 'data:text/html;base64,AAAA' }, tok)).s, 400);
  assert.equal((await call('POST', '/api/proof', { id: 5, data: JPG }, tok)).s, 200);
  assert.equal((await call('POST', '/api/act', { a: 'done', id: 5 }, tok)).s, 200);
});
test('foto do avatar exige consentimento e pode ser apagada', async () => {
  assert.equal((await call('POST', '/api/photo', { data: JPG }, tok)).s, 403);
  await call('POST', '/api/act', { a: 'avatar', mode: 'photo', consent: true }, tok);
  assert.equal((await call('POST', '/api/photo', { data: JPG }, tok)).s, 200);
  assert.equal((await call('GET', '/api/photo', null, tok)).j.data, JPG);
  await call('POST', '/api/act', { a: 'avatar', mode: 'manual' }, tok);   // sem consentimento: apaga a foto
  assert.equal((await call('GET', '/api/photo', null, tok)).j.data, null);
});
test('quiz sem chave de IA devolve erro e devolve a tentativa', async () => {
  const r = await call('POST', '/api/quiz/gen', { id: 6, topic: 'história do Brasil' }, tok); assert.equal(r.s, 503);
  const s = (await call('GET', '/api/state', null, tok)).j.state; assert.equal(s.qa[6] || 0, 0); assert.equal(s.quiz[6], undefined);
});
test('recuperação de senha: token de uso único e sessões antigas caem', async () => {
  logs = []; assert.equal((await call('POST', '/api/auth/forgot', { email: 'jin@teste.com' })).s, 200);
  assert.equal((await call('POST', '/api/auth/forgot', { email: 'ninguem@teste.com' })).s, 200);
  const rt = /#reset=([0-9a-f]+)/.exec(logs.join('\n'))[1];
  assert.equal((await call('POST', '/api/auth/reset', { token: rt, pass: 'nova-senha-22' })).s, 200);
  assert.equal((await call('POST', '/api/auth/reset', { token: rt, pass: 'outra-senha-33' })).s, 400);
  assert.equal((await call('GET', '/api/state', null, tok)).s, 401);
  assert.equal((await call('POST', '/api/auth/login', { email: 'jin@teste.com', pass: 'senha-forte-1' })).s, 401);
  const r = await call('POST', '/api/auth/login', { email: 'jin@teste.com', pass: 'nova-senha-22' }); assert.equal(r.s, 200); tok = r.j.token;
  assert.equal((await call('GET', '/api/state', null, tok)).j.state.created, true);   // o progresso continua
});
test('sair de todos os aparelhos invalida o token', async () => {
  const t2 = (await call('POST', '/api/auth/login', { email: 'jin@teste.com', pass: 'nova-senha-22' })).j.token;
  assert.equal((await call('POST', '/api/auth/logout-all', null, t2)).s, 200);
  assert.equal((await call('GET', '/api/state', null, t2)).s, 401); assert.equal((await call('GET', '/api/state', null, tok)).s, 401);
  tok = (await call('POST', '/api/auth/login', { email: 'jin@teste.com', pass: 'nova-senha-22' })).j.token;
});
test('dados de uma conta não vazam para outra', async () => {
  const t2 = (await call('POST', '/api/auth/register', { email: 'outra@teste.com', pass: 'senha-forte-2' })).j.token;
  const s = (await call('GET', '/api/state', null, t2)).j.state; assert.equal(s.created, false); assert.equal(s.xp, 0);
  assert.equal((await call('GET', '/api/ledger', null, t2)).j.items.length, 0);
});
test('exportar e excluir a conta', async () => {
  const ex = await call('GET', '/api/export', null, tok); assert.equal(ex.s, 200); assert.equal(ex.j.email, 'jin@teste.com'); assert.ok(ex.j.ledger.length > 0);
  assert.equal((await call('DELETE', '/api/account', null, tok)).s, 200);
  assert.equal((await call('GET', '/api/state', null, tok)).s, 401);
  assert.equal((await call('POST', '/api/auth/login', { email: 'jin@teste.com', pass: 'nova-senha-22' })).s, 401);
});
test('login com Google desligado sem configuração', async () => {
  assert.equal((await call('GET', '/api/auth/google')).s, 503); assert.equal((await call('GET', '/api/meta')).j.google, false);
});
