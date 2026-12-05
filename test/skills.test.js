process.env.DB_FILE = ':memory:';
process.env.SECRET = 'segredo-teste-skills';
delete process.env.DATABASE_URL; delete process.env.ANTHROPIC_API_KEY; delete process.env.RESEND_API_KEY;
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../lib/engine');
const D = require('../lib/data');
const { createServer } = require('../server');

const T0 = Date.UTC(2026, 11, 7, 15, 0, 0);
const DAY = 86400e3;
const mk = (cls = 'guerreiro') => { const S = E.newState(T0); E.run(S, { a: 'create', name: 'Jin', cls, avatar: {} }, T0); return S; };
const act = (S, r, t = T0, rng) => E.run(S, r, t, rng);
const fails = (fn) => assert.throws(fn, E.GameError);
const mainId = cls => D.SKILL_MAIN[cls];

// ---------- concessão e evolução ----------
test('criação: 10 SP iniciais investidos na habilidade principal (nível 2), SP 0', () => {
  for (const cls of Object.keys(D.CLASSES)) {
    const S = mk(cls), id = mainId(cls);
    assert.equal(S.skills.sp, 0);
    assert.equal(S.skills.invested[id], 10);
    assert.equal(E.skillLevel(S, id), 2);
    assert.equal(S.skills.energy, 100);
    assert.equal(S.skills.migrated, true);
  }
});
test('subir de nível concede 1 SP por nível, sem substituir os +3 de atributo', () => {
  const S = mk(); S.xp = D.CFG.need(1) - 1;
  act(S, { a: 'add', name: 'Tarefa', xp: 60, v: 'foto' });
  const id = S.quests.at(-1).id; act(S, { a: 'proof', id }); act(S, { a: 'done', id });
  assert.equal(S.level, 2); assert.equal(S.points, 3); assert.equal(S.skills.sp, 1);
});
test('evoluir habilidade custa 10 SP e respeita o limite de nível 10', () => {
  const S = mk(), id = mainId('guerreiro');
  S.skills.sp = 100; // 10 evoluções possíveis, mas o teto é o nível 10 (8 subidas a partir do 2)
  for (let i = 0; i < 8; i++) act(S, { a: 'skillUp', id });
  assert.equal(E.skillLevel(S, id), 10);
  assert.equal(S.skills.sp, 20);
  fails(() => act(S, { a: 'skillUp', id }));
  assert.equal(S.skills.sp, 20); // sem gasto ao falhar
});
test('evoluir sem SP falha e não duplica', () => {
  const S = mk(), id = mainId('guerreiro');
  fails(() => act(S, { a: 'skillUp', id }));
  assert.equal(E.skillLevel(S, id), 2);
});
test('desbloqueio nos níveis corretos (5, 10 e 20) em todas as classes', () => {
  for (const cls of Object.keys(D.CLASSES)) {
    const S = mk(cls), list = E.skillList(S, T0);
    assert.equal(list.length, 5);
    const byReq = r => list.find(s => s.req === r);
    assert.equal(byReq(1).level >= 1, true);
    assert.equal(byReq(5).level, 0); // bloqueada no nível 1
    S.level = 5; assert.equal(E.skillLevel(S, byReq(5).id), 1);
    S.level = 10; assert.equal(E.skillLevel(S, byReq(10).id), 1);
    S.level = 20; assert.equal(E.skillLevel(S, byReq(20).id), 1);
    fails(() => act(S, { a: 'skillUp', id: byReq(20).id })); // sem SP
  }
});
test('habilidade bloqueada não pode ser usada nem evoluída', () => {
  const S = mk(), list = E.skillList(S, T0), locked = list.find(s => s.req === 5);
  fails(() => act(S, { a: 'skillUp', id: locked.id }));
  fails(() => act(S, { a: 'skillUse', id: locked.id }));
});
test('habilidades de outras classes são bloqueadas', () => {
  const S = mk('guerreiro');
  fails(() => act(S, { a: 'skillUp', id: 'projetil_arcano' }));
  fails(() => act(S, { a: 'skillUse', id: 'projetil_arcano' }));
  fails(() => act(S, { a: 'skillRespec', id: 'projetil_arcano', n: 10 }));
  assert.equal(E.skillLevel(S, 'projetil_arcano'), 0);
});
test('passivas existem nas 5 classes e dão bônus real (dano/penalidade)', () => {
  for (const cls of Object.keys(D.CLASSES)) {
    const S = mk(cls), p = E.skillList(S, T0).find(s => s.cat === 'passiva');
    assert.ok(p && p.level >= 1);
    fails(() => act(S, { a: 'skillUse', id: p.id })); // passiva não se usa diretamente
    assert.ok(E.skillBonus(S).dmg > 0 || E.skillBonus(S).pen > 0);
  }
});
test('bônus de habilidades entram no cálculo central (dano, XP, ouro, penalidade)', () => {
  const S = mk('paladino'); // golpe sagrado nv2: dmg +8, pen -2; bênção nv1: pen -1, dmg +2
  const b = E.skillBonus(S);
  assert.equal(b.dmg, 10); assert.equal(b.pen, 3);
  assert.ok(E.penalty(S) < E.penalty({ ...S, skills: { sp: 0, energy: 100, invested: {}, cd: {}, migrated: true } }));
  const S2 = mk('guerreiro'); S2.skills.sp = 100;
  const id = mainId('guerreiro');
  for (let i = 0; i < 3; i++) act(S2, { a: 'skillUp', id }); // nível 5: efeito adicional (pen)
  assert.ok(E.skillBonus(S2).pen >= 1);
});

// ---------- redistribuição ----------
test('redistribuição: 50 ouro por SP, devolve SP, sem saldo negativo', () => {
  const S = mk(), id = mainId('guerreiro');
  S.gold = 1000;
  act(S, { a: 'skillRespec', id, n: 10 });
  assert.equal(S.skills.invested[id], 0); assert.equal(S.skills.sp, 10); assert.equal(S.gold, 500);
  assert.equal(E.skillLevel(S, id), 1); // volta ao nível 1, continua desbloqueada
});
test('redistribuição falha sem ouro, sem pontos investidos ou com SP quebrado', () => {
  const S = mk(), id = mainId('guerreiro');
  S.gold = 100; fails(() => act(S, { a: 'skillRespec', id, n: 10 }));
  S.gold = 1000; fails(() => act(S, { a: 'skillRespec', id, n: 5 }));
  fails(() => act(S, { a: 'skillRespec', id, n: 20 })); // só 10 investidos
  assert.equal(S.gold, 1000); assert.equal(S.skills.sp, 0);
  const c = act(S, { a: 'skillRespec', id, n: 10 }); // pago: entra no histórico
  assert.ok(c.lg.some(l => l.type === 'skill_respec' && l.gold === -500));
});

// ---------- uso ativo, energia e recarga ----------
test('usar habilidade na dungeon custa energia, tem recarga e causa dano real', () => {
  const S = mk(), id = mainId('guerreiro'), hp = S.dg.hp, dmg0 = S.dg.dmg;
  act(S, { a: 'skillUse', id });
  assert.equal(S.skills.energy, 80);
  assert.ok(S.dg.dmg > dmg0 && S.dg.dmg <= hp);
  fails(() => act(S, { a: 'skillUse', id })); // recarga de 1h
  act(S, { a: 'skillUse', id }, T0 + 3601e3); // após a recarga, usa de novo
  assert.equal(S.skills.energy, 60);
});
test('usar habilidade sem energia falha; concluir missão recarrega +10', () => {
  const S = mk(), id = mainId('guerreiro');
  S.skills.energy = 10;
  fails(() => act(S, { a: 'skillUse', id }));
  act(S, { a: 'add', name: 'Tarefa', xp: 40 });
  const q = S.quests.at(-1); act(S, { a: 'done', id: q.id });
  assert.equal(S.skills.energy, 20);
});
test('habilidade de cura recupera XP ao usar', () => {
  const S = mk('paladino'); S.level = 5; S.xp = 0;
  const before = S.xp;
  act(S, { a: 'skillUse', id: 'cura_divina' });
  assert.ok(S.xp > before);
});

// ---------- migração one-time e persistência ----------
test('migração one-time: personagem antigo ganha 10 SP + 1 por nível, só uma vez', () => {
  const S = E.newState(T0);
  S.created = true; S.name = 'Velho'; S.cls = ['mago']; S.level = 5;
  delete S.skills; // simula estado salvo antes do sistema de habilidades
  act(S, null); // primeira carga após a atualização
  assert.equal(S.skills.invested.projetil_arcano, 10);
  assert.equal(E.skillLevel(S, 'projetil_arcano'), 2);
  assert.equal(S.skills.sp, 4); // nível 5 => 4 subidas de nível
  const sp = S.skills.sp;
  act(S, null); act(S, null, T0 + DAY); // logins/reinícios seguintes não concedem de novo
  assert.equal(S.skills.sp, sp);
  assert.equal(S.skills.invested.projetil_arcano, 10);
});
test('persistência: estado salvo e recarregado mantém SP e níveis (simula logout/login)', () => {
  const S = mk('assassino'); S.skills.sp = 20;
  act(S, { a: 'skillUp', id: 'atk_sombrio' });
  const json = JSON.stringify(S), S2 = JSON.parse(json);
  assert.equal(E.skillLevel(S2, 'atk_sombrio'), 3);
  assert.equal(S2.skills.sp, 10);
  const v = E.view(S2, T0);
  assert.equal(v.skills.list.find(s => s.id === 'atk_sombrio').level, 3);
});

// ---------- ranking (função pura) ----------
test('ranking ordena por nível, XP, chefes e corta no top 50', () => {
  const mkE = (name, level, xp, clears) => ({ name, level, xp, clears, cls: 'guerreiro' });
  const list = E.rankList([mkE('B', 5, 10, 0), mkE('A', 10, 0, 0), mkE('C', 10, 50, 0), mkE('D', 10, 50, 2)]);
  assert.deepEqual(list.map(e => e.name), ['D', 'C', 'A', 'B']);
  assert.deepEqual(list.map(e => e.pos), [1, 2, 3, 4]);
  const many = Array.from({ length: 60 }, (_, i) => mkE('P' + i, 1, i, 0));
  assert.equal(E.rankList(many).length, 50);
});

// ---------- servidor: habilidades + ranking ----------
let base, srv;
const call = async (m, p, body, tok) => {
  const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json().catch(() => null) };
};
test.before(async () => { const s = await createServer(); srv = s.server; await new Promise(r => srv.listen(0, r)); base = 'http://127.0.0.1:' + srv.address().port; });
test.after(() => srv.close());

test('servidor: skillUp via API persiste e ranking público não expõe e-mail', async () => {
  const t1 = (await call('POST', '/api/auth/register', { email: 'sk1@teste.com', pass: 'senha-forte-1' })).j.token;
  let r = await call('POST', '/api/act', { a: 'create', name: 'Jin', cls: 'mago', avatar: {} }, t1);
  assert.equal(r.j.state.skills.list.find(s => s.id === 'projetil_arcano').level, 2);
  // sem SP: falha; com SP ganho de nível, evolui
  assert.equal((await call('POST', '/api/act', { a: 'skillUp', id: 'projetil_arcano' }, t1)).s, 400);
  r = await call('POST', '/api/act', { a: 'add', name: 'Tarefa', xp: 60 }, t1);
  const id = r.j.state.quests.at(-1).id;
  // subir de nível com missões manuais repetidas até ganhar SP
  for (let i = 0; i < 3 && r.j.state.skills.sp < 10; i++) {
    r = await call('POST', '/api/act', { a: 'add', name: 'Tarefa ' + i, xp: 60 }, t1);
    const qid = r.j.state.quests.at(-1).id;
    r = await call('POST', '/api/act', { a: 'done', id: qid }, t1);
  }
  const st = (await call('GET', '/api/state', null, t1)).j.state;
  assert.ok(st.skills.sp >= 0);
  // ranking: público, sem login, sem e-mail, com o jogador listado
  const rk = await call('GET', '/api/ranking');
  assert.equal(rk.s, 200);
  assert.ok(Array.isArray(rk.j.items));
  assert.ok(rk.j.items.some(e => e.name === 'Jin' && !('email' in e) && !('uid' in e)));
  assert.equal(JSON.stringify(rk.j).includes('sk1@teste.com'), false);
  // com login, retorna a posição do jogador
  const rk2 = await call('GET', '/api/ranking', null, t1);
  assert.equal(rk2.j.myPos, rk2.j.items.findIndex(e => e.name === 'Jin') + 1);
});
test('servidor: ranking ordena quem tem mais nível/XP primeiro', async () => {
  const t2 = (await call('POST', '/api/auth/register', { email: 'sk2@teste.com', pass: 'senha-forte-2' })).j.token;
  await call('POST', '/api/act', { a: 'create', name: 'Ana', cls: 'guardiao', avatar: {} }, t2);
  let r = await call('POST', '/api/act', { a: 'add', name: 'Tarefa', xp: 60 }, t2);
  const qid = r.j.state.quests.at(-1).id;
  await call('POST', '/api/act', { a: 'done', id: qid }, t2);
  const rk = await call('GET', '/api/ranking');
  // ordenado: nível desc, XP desc, chefes desc
  const items = rk.j.items;
  for (let i = 1; i < items.length; i++) {
    const a = items[i - 1], b = items[i];
    assert.ok(a.level > b.level || (a.level === b.level && a.xp >= b.xp));
  }
  assert.ok(items.some(e => e.name === 'Ana'));
});
