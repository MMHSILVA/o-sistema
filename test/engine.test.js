const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../lib/engine');
const D = require('../lib/data');

const T0 = Date.UTC(2026, 11, 7, 15, 0, 0);   // segunda, 12:00 em Brasília
const DAY = 86400e3;
const mk = (cls = 'guerreiro') => { const S = E.newState(T0); E.run(S, { a: 'create', name: 'Jin', cls, avatar: {} }, T0); return S; };
const act = (S, r, t = T0, rng) => E.run(S, r, t, rng);
const fails = (fn) => assert.throws(fn, E.GameError);

test('criação: classe, atributos iniciais e título', () => {
  const S = mk();
  assert.equal(S.created, true); assert.deepEqual(S.cls, ['guerreiro']); assert.equal(S.stats.FOR, 14);
  assert.ok(S.titles.despertado); assert.ok(S.quests.every(q => q.custom || q.t > 0));
});
test('nenhuma ação antes de criar o personagem', () => {
  const S = E.newState(T0);
  fails(() => act(S, { a: 'add', name: 'Teste' }));
});
test('classe inválida e nome curto são recusados', () => {
  fails(() => act(E.newState(T0), { a: 'create', name: 'Jin', cls: 'xyz' }));
  fails(() => act(E.newState(T0), { a: 'create', name: 'J', cls: 'mago' }));
});
test('missão sem prova rende 50% e gera lançamento', () => {
  const S = mk(); act(S, { a: 'add', name: 'Arrumar a casa', xp: 40 });
  const q = S.quests.at(-1), c = act(S, { a: 'done', id: q.id }, T0, () => 0.9); // rng 0,9: sem drop de equipamento (o drop é aleatório e adicionaria um 2º lançamento)
  assert.equal(q.earned, 20); assert.equal(S.xp, 20); assert.equal(c.lg.length, 1); assert.equal(c.lg[0].xp, 20); // 40 × 50% (sem prova; sem bônus de raça)
});
test('não conclui duas vezes (sem recompensa duplicada)', () => {
  const S = mk(); act(S, { a: 'add', name: 'Arrumar a casa', xp: 40 });
  const id = S.quests.at(-1).id; act(S, { a: 'done', id }); const xp = S.xp;
  fails(() => act(S, { a: 'done', id })); assert.equal(S.xp, xp);
});
test('cronômetro é medido pelo servidor', () => {
  const S = mk(), q = S.quests[0], need = E.reqSec(q);
  act(S, { a: 'tstart', id: q.id });
  fails(() => act(S, { a: 'done', id: q.id }, T0 + 10e3));
  act(S, { a: 'done', id: q.id }, T0 + (need + 1) * 1000);
  assert.equal(q.done, true);
});
test('foto: exige prova registrada', () => {
  const S = mk(), q = S.quests.find(x => x.v === 'foto');
  fails(() => act(S, { a: 'done', id: q.id }));
  act(S, { a: 'proof', id: q.id }); act(S, { a: 'done', id: q.id }); assert.equal(q.done, true);
});
test('missão declarada (sem prova) rende 50%', () => {
  const S = mk(), q = S.quests.find(x => x.v === 'foto'); act(S, { a: 'done', id: q.id, how: 'declared' });
  const S2 = mk(), q2 = S2.quests.find(x => x.v === 'foto'); act(S2, { a: 'proof', id: q2.id }); act(S2, { a: 'done', id: q2.id });
  assert.equal(q.earned, Math.round(q2.earned * 0.5)); assert.equal(q.how, 'declarada');
});
test('quiz: respostas corretas ficam no servidor e há limite de tentativas', () => {
  const S = mk(), q = S.quests.find(x => x.v === 'quiz');
  const qs = [0, 1, 2].map(i => ({ p: 'P' + i, o: ['a', 'b', 'c', 'd'], c: i }));
  act(S, { a: 'quizStart', id: q.id }); act(S, { a: 'quizSet', id: q.id, qs });
  const v = E.view(S, T0); assert.equal(v.quiz[q.id].qs[0].c, undefined);
  act(S, { a: 'quizAnswer', id: q.id, ans: [3, 3, 3] }); fails(() => act(S, { a: 'done', id: q.id }));
  act(S, { a: 'quizStart', id: q.id }); act(S, { a: 'quizSet', id: q.id, qs });
  act(S, { a: 'quizAnswer', id: q.id, ans: [0, 1, 3] }); act(S, { a: 'done', id: q.id }); assert.equal(q.done, true);
});
test('quiz: limite de 3 tentativas por dia', () => {
  const S = mk(), q = S.quests.find(x => x.v === 'quiz');
  for (let i = 0; i < 3; i++) act(S, { a: 'quizStart', id: q.id });
  fails(() => act(S, { a: 'quizStart', id: q.id }));
});
test('gps: ignora velocidade impossível e soma percurso real', () => {
  const S = mk(), q = S.quests.find(x => x.v === 'gps');
  const p = (m, s) => ({ la: -23 + m / 111000, lo: -46, t: T0 - 3600e3 + s * 1000, ac: 10 });
  act(S, { a: 'gps', id: q.id, pts: [p(0, 0), p(500, 100), p(1000, 200)] });   // 5 m/s
  assert.ok(Math.abs(S.gps[q.id] - 1) < 0.02);
  const S2 = mk(), q2 = S2.quests.find(x => x.v === 'gps');
  act(S2, { a: 'gps', id: q2.id, pts: [p(0, 0), p(3000, 100)] });               // 30 m/s (carro)
  assert.equal(S2.gps[q2.id], 0);
});
test('gps: não credita mais do que o tempo real permite', () => {
  const S = mk(), q = S.quests.find(x => x.v === 'gps'), p = (m, s) => ({ la: -23 + m / 111000, lo: -46, t: T0 - 5e3 + s * 1000, ac: 10 });
  act(S, { a: 'gps', id: q.id, pts: [p(0, 0), p(6, 1)] }); act(S, { a: 'gps', id: q.id, pts: [p(6, 1), p(40, 6)] });
  assert.ok(S.gps[q.id] < 0.2);
});
test('dia seguinte: penalidade por missão incompleta e sequência zerada', () => {
  const S = mk(); S.xp = 100; S.streak = 4; const c = act(S, null, T0 + DAY);
  assert.equal(S.xp, 100 - E.penalty(S)); assert.equal(S.streak, 0); assert.equal(c.lg[0].type, 'penalty');
});
test('escudo absorve a penalidade', () => {
  const S = mk(); S.xp = 100; S.inv.shield = 1; act(S, null, T0 + DAY);
  assert.equal(S.xp, 100); assert.equal(S.inv.shield, 0);
});
test('todas concluídas no dia: sequência cresce sem penalidade', () => {
  const S = mk(); for (const q of S.quests) act(S, { a: 'done', id: q.id, how: 'declared' });
  const xp = S.xp; act(S, null, T0 + DAY); assert.equal(S.streak, 1); assert.equal(S.xp, xp);
  assert.ok(S.quests.every(q => !q.done));
});
test('ficar dias sem entrar quebra a sequência', () => {
  const S = mk(); for (const q of S.quests) act(S, { a: 'done', id: q.id, how: 'declared' });
  act(S, null, T0 + 3 * DAY); assert.equal(S.streak, 0);
});
test('metas aumentam com o nível, só no dia seguinte', () => {
  const S = mk(), q = S.quests[0], antes = q.t; S.level = 11; assert.equal(q.t, antes);
  act(S, null, T0 + DAY); assert.ok(q.t > antes);
});
test('atributos: exige pontos e todos têm função', () => {
  const S = mk(); fails(() => act(S, { a: 'alloc', k: 'FOR' }));
  S.points = 2; act(S, { a: 'alloc', k: 'FOR' }); assert.equal(S.stats.FOR, 15);
  const base = E.mult(mk(), 'fisico'); assert.ok(E.mult(S, 'fisico') > base);
});
test('evolução só entre variações da classe inicial e no nível certo', () => {
  const S = mk('mago'); fails(() => act(S, { a: 'evolve', k: 'feiticeiro' }));
  S.level = 10; assert.deepEqual(E.nextEvo(S).sort(), ['alquimista', 'feiticeiro']);
  fails(() => act(S, { a: 'evolve', k: 'berserker' })); act(S, { a: 'evolve', k: 'feiticeiro' });
  assert.deepEqual(S.cls, ['mago', 'feiticeiro']); fails(() => act(S, { a: 'evolve', k: 'alquimista' }));
});
test('rank depende de nível e dungeons e nunca é escolhido', () => {
  const S = mk(); S.level = 20; act(S, null); assert.equal(S.rank, 1);
  S.clears = 4; act(S, null); assert.equal(S.rank, 3);
  fails(() => act(S, { a: 'rank', k: 5 }));
});
test('teto diário de XP reduz recompensas excessivas', () => {
  const A = mk(), B = mk(); B.xpToday = D.CFG.xpCap(1);
  for (const S of [A, B]) { act(S, { a: 'add', name: 'Tarefa', cat: 'fisico', xp: 60, v: 'foto' }); const id = S.quests.at(-1).id; act(S, { a: 'proof', id }); act(S, { a: 'done', id }); }
  assert.ok(B.quests.at(-1).earned < A.quests.at(-1).earned / 2);
});
test('loja: ouro insuficiente, limites e itens cosméticos', () => {
  const S = mk(); fails(() => act(S, { a: 'buy', k: 'scroll' }));
  S.gold = 5000; act(S, { a: 'buy', k: 'f_chamas' }); fails(() => act(S, { a: 'buy', k: 'f_chamas' }));
  fails(() => act(S, { a: 'equip', slot: 'frame', id: 'f_eterna' })); act(S, { a: 'equip', slot: 'frame', id: 'f_chamas' });
  assert.equal(S.equip.frame, 'f_chamas');
  act(S, { a: 'buy', k: 'elixir' }); act(S, { a: 'buy', k: 'elixir' }); fails(() => act(S, { a: 'buy', k: 'elixir' }));
  for (let i = 0; i < 3; i++) act(S, { a: 'buy', k: 'shield' }); fails(() => act(S, { a: 'buy', k: 'shield' }));
});
test('pergaminho dobra o XP da próxima missão uma única vez', () => {
  const S = mk(); S.gold = 500; act(S, { a: 'buy', k: 'scroll' }); act(S, { a: 'use', k: 'scroll' }); assert.equal(S.boost, true);
  const q = S.quests.find(x => x.v === 'foto'); act(S, { a: 'proof', id: q.id }); act(S, { a: 'done', id: q.id });
  assert.equal(S.boost, false); const S2 = mk(); const q2 = S2.quests.find(x => x.v === 'foto'); act(S2, { a: 'proof', id: q2.id }); act(S2, { a: 'done', id: q2.id });
  assert.equal(q.earned, q2.earned * 2);
});
test('redistribuir atributos devolve os pontos gastos', () => {
  const S = mk(); S.points = 3; for (let i = 0; i < 3; i++) act(S, { a: 'alloc', k: 'INT' });
  S.gold = 500; act(S, { a: 'buy', k: 'respec' }); assert.equal(S.points, 3); assert.equal(S.stats.INT, 10);
});
test('dungeon: só resgata com o chefe derrotado, uma vez, e libera extração', () => {
  const S = mk(); fails(() => act(S, { a: 'claim' }));
  S.dg.dmg = S.dg.hp; const gold = S.gold; act(S, { a: 'claim' });
  assert.ok(S.gold > gold); assert.equal(S.clears, 1); assert.equal(S.extract, 1); assert.ok(S.titles.dg1);
  fails(() => act(S, { a: 'claim' }));
});
test('semana nova reinicia a dungeon', () => {
  const S = mk(); S.dg.dmg = S.dg.hp; act(S, null, T0 + 7 * DAY); assert.equal(S.dg.dmg, 0);
});
test('sombras: extração sorteada pelo servidor e evolução com ouro', () => {
  const S = mk(); S.extract = 2; act(S, { a: 'extract' }, T0, () => 0.1); assert.equal(S.shadows.length, 1);
  act(S, { a: 'extract' }, T0, () => 0.95); assert.equal(S.shadows.length, 1); fails(() => act(S, { a: 'extract' }));
  const i = S.shadows[0].i; fails(() => act(S, { a: 'shUp', i })); S.gold = 500; act(S, { a: 'shUp', i }); assert.equal(S.shadows[0].l, 2);
});
test('objetivos semanais: só resgata ao cumprir', () => {
  const S = mk(); fails(() => act(S, { a: 'obj', p: 'wk', id: 'w_fis' }));
  S.wk.c.fisico = 99; act(S, { a: 'obj', p: 'wk', id: 'w_fis' }); fails(() => act(S, { a: 'obj', p: 'wk', id: 'w_fis' }));
});
test('títulos: só seleciona os desbloqueados', () => {
  const S = mk(); fails(() => act(S, { a: 'title', id: 'rankS' })); act(S, { a: 'title', id: 'despertado' }); assert.equal(S.title, 'despertado');
});
test('subir de nível concede pontos e carrega o XP restante', () => {
  const S = mk(); act(S, { a: 'add', name: 'Tarefa', cat: 'fisico', xp: 60, v: 'foto' }); S.xp = D.CFG.need(1) - 1;
  const id = S.quests.at(-1).id; act(S, { a: 'proof', id }); const c = act(S, { a: 'done', id });
  assert.equal(S.level, 2); assert.equal(S.points, 3); assert.ok(c.ev.some(e => e.t === 'level'));
});
test('missões padrão não podem ser removidas; personalizadas sim', () => {
  const S = mk(); fails(() => act(S, { a: 'drop', id: 1 }));
  act(S, { a: 'add', name: 'Extra', xp: 20 }); const id = S.quests.at(-1).id; act(S, { a: 'drop', id }); assert.ok(!S.quests.some(q => q.id === id));
});
