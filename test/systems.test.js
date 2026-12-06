process.env.DB_FILE = ':memory:';
process.env.SECRET = 'segredo-teste-sistemas';
delete process.env.DATABASE_URL; delete process.env.ANTHROPIC_API_KEY; delete process.env.RESEND_API_KEY;
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../lib/engine');
const D = require('../lib/data');
const { createServer } = require('../server');

const T0 = Date.UTC(2026, 11, 7, 15, 0, 0);
const DAY = 86400e3;
const rngMid = () => 0.5;
const fails = (fn) => assert.throws(fn, E.GameError);
const mk = (cls = 'guerreiro') => {
  const S = E.newState(T0);
  E.run(S, { a: 'create', name: 'Jin', cls, avatar: {} }, T0);
  return S;
};

// ---------- guilda (motor) ----------
test('guilda: criar custa 500 ouro, entrar, limite de 20 membros, expulsar só o líder', () => {
  const S = mk(); S.gold = 400;
  fails(() => E.run(S, { a: 'guildCreate', name: 'Lobos', guildId: 'g-1', selfUid: 'u-a' }, T0));
  S.gold = 600;
  E.run(S, { a: 'guildCreate', name: 'Lobos', guildId: 'g-1', selfUid: 'u-a' }, T0);
  assert.equal(S.gold, 100); assert.equal(S.guildId, 'g-1');
  fails(() => E.run(S, { a: 'guildCreate', name: 'Outra', guildId: 'g-2', selfUid: 'u-a' }, T0));
  const B = mk(); B.name = 'Beto';
  E.run(B, { a: 'guildJoin', guild: { id: 'g-1', name: 'Lobos', members: ['u-a'] }, selfUid: 'u-b' }, T0);
  assert.equal(B.guildId, 'g-1');
  const full = mk();
  fails(() => E.run(full, { a: 'guildJoin', guild: { id: 'g-1', name: 'Lobos', members: Array.from({ length: 20 }, (_, i) => 'u' + i) }, selfUid: 'u-c' }, T0));
  fails(() => E.run(B, { a: 'guildKick', guild: { id: 'g-1', leaderUid: 'u-a', members: ['u-a', 'u-b'] }, uid: 'u-a', selfUid: 'u-b' }, T0));
  E.run(S, { a: 'guildKick', guild: { id: 'g-1', leaderUid: 'u-a', members: ['u-a', 'u-b'] }, uid: 'u-b', selfUid: 'u-a' }, T0);
  assert.equal(E.guildWeeklyNeed(2), 15);
  assert.equal(E.guildWeeklyNeed(1), 10);
});

// ---------- guerra de guildas (motor) ----------
test('guerra de guildas: placar é a média por membro ativo, desempate por missões e nome', () => {
  const gs = [
    { id: 'g1', name: 'Lobos', members: ['a', 'b'], war: { key: '2026-11-30', byUid: { a: { q: 6, a: 2, b: 1 }, b: { q: 4, a: 5, b: 0 } } } },
    { id: 'g2', name: 'Falcões', members: ['c'], war: { key: '2026-11-30', byUid: { c: { q: 10, a: 0, b: 2 } } } },
    { id: 'g3', name: 'Ursos', members: ['d'], war: { key: '2026-11-30', byUid: { d: { q: 0, a: 9, b: 7 } } } }
  ];
  const r = E.guildWarRanking(gs);
  assert.deepEqual(r.map(x => x.id), ['g1', 'g2']); // Ursos fora: ninguém com ≥1 missão
  assert.equal(r[0].score, 16.5); // (6+6+2) + (4+15+0) = 33 / 2 ativos
  assert.equal(r[1].score, 14); // 10 + 0 + 4
  assert.equal(r[0].quests, 10); assert.equal(r[0].active, 2);
  // empate na média: mais missões vence; empate total: nome
  const tie = [
    { id: 'gA', name: 'Beta', members: ['x'], war: { key: '2026-11-30', byUid: { x: { q: 4, a: 2, b: 0 } } } },
    { id: 'gB', name: 'Alfa', members: ['y'], war: { key: '2026-11-30', byUid: { y: { q: 10, a: 0, b: 0 } } } }
  ];
  assert.deepEqual(E.guildWarRanking(tie).map(x => x.id), ['gB', 'gA']); // 10 pts cada; 10 missões > 4
  const tie2 = [
    { id: 'gA', name: 'Beta', members: ['x'], war: { key: '2026-11-30', byUid: { x: { q: 10, a: 0, b: 0 } } } },
    { id: 'gB', name: 'Alfa', members: ['y'], war: { key: '2026-11-30', byUid: { y: { q: 10, a: 0, b: 0 } } } }
  ];
  assert.deepEqual(E.guildWarRanking(tie2).map(x => x.id), ['gB', 'gA']); // empate: Alfa antes
});
test('guerra de guildas: acerto congela a semana, premia Top 3 só para ativos e não paga 2x', () => {
  const mkS = (name) => { const S = mk(); S.name = name; S.gold = 0; S.xp = 0; return S; };
  const SA = mkS('Ana'), SB = mkS('Beto'), SC = mkS('Cleo');
  const gs = [
    { id: 'g1', name: 'Lobos', members: ['u-a', 'u-b'], war: { key: '2026-11-30', byUid: { 'u-a': { q: 6, a: 2, b: 1 }, 'u-b': { q: 4, a: 5, b: 0 } } } },
    { id: 'g2', name: 'Falcões', members: ['u-c'], war: { key: '2026-11-30', byUid: { 'u-c': { q: 10, a: 0, b: 2 } } } }
  ];
  const states = { 'u-a': SA, 'u-b': SB, 'u-c': SC };
  const res = E.settleGuildWar(gs, '2026-12-07', false);
  assert.equal(res.oldWeek, '2026-11-30');
  assert.deepEqual(res.ranking.map(r => r.id), ['g1', 'g2']);
  assert.deepEqual(res.awards.map(a => a.uid), ['u-a', 'u-c']); // u-b fez 4 < 5 missões
  assert.deepEqual(res.awards.map(a => [a.pos, a.gold, a.xp]), [[1, 300, 300], [2, 200, 200]]);
  for (const aw of res.awards) E.run(states[aw.uid], { a: 'guildWarReward', gold: aw.gold, xp: aw.xp, pos: aw.pos, server: true }, T0, rngMid);
  assert.equal(SA.gold, 300); assert.equal(SA.level, 3); assert.equal(SA.xp, 20); // 300 XP: 120 + 160
  assert.equal(SB.gold, 0); assert.equal(SC.gold, 200);
  // segunda chamada (marcador settled) não premia de novo
  const res2 = E.settleGuildWar(gs, '2026-12-07', true);
  assert.equal(res2.awards.length, 0);
  assert.deepEqual(res2.ranking.map(r => r.id), ['g1', 'g2']); // o ranking ainda é calculado
  // sem guerra na semana anterior: nada a acertar
  assert.deepEqual(E.settleGuildWar(gs, '2026-11-30', false), { ranking: [], awards: [], oldWeek: null });
  // ação interna: navegador não pode se premiar
  fails(() => E.run(SA, { a: 'guildWarReward', gold: 300, xp: 300, pos: 1 }, T0));
});
test('chefe semanal: dano somado, 1 ataque por dia, divisão de recompensa com piso', () => {
  const S = mk();
  const boss = { week: '2026-12-07', hp: 100, maxHp: 100, damage: {}, attacked: {}, defeated: false };
  const dmg = E.bossDamage(S);
  assert.ok(dmg >= 10);
  E.run(S, { a: 'bossHit', boss, selfUid: 'u-a' }, T0);
  assert.equal(boss.damage['u-a'], dmg);
  assert.equal(boss.hp, Math.max(0, 100 - dmg));
  fails(() => E.run(S, { a: 'bossHit', boss, selfUid: 'u-a' }, T0)); // já atacou hoje
  const shares = E.bossShares({ 'u-a': 300, 'u-b': 100 });
  assert.equal(shares[0].uid, 'u-a');
  assert.ok(shares[0].gold > shares[1].gold);
  assert.ok(shares.every(x => x.gold >= 100 && x.xp >= 100), 'piso de 100 para quem participou');
  assert.ok(shares.reduce((a, x) => a + x.gold, 0) <= 5000 + 2);
});
test('passe de temporada: faixas, recompensa uma vez por semana, título aos 30', () => {
  const S2 = mk();
  S2.season = { week: S2.wk.key, quests: 5, claimed: [] };
  fails(() => E.run(S2, { a: 'seasonClaim', tier: 1 }, T0));
  const gold0 = S2.gold;
  E.run(S2, { a: 'seasonClaim', tier: 0 }, T0);
  assert.equal(S2.gold, gold0 + 100);
  fails(() => E.run(S2, { a: 'seasonClaim', tier: 0 }, T0)); // já resgatado
  S2.season.quests = 30;
  E.run(S2, { a: 'seasonClaim', tier: 3 }, T0);
  assert.ok(S2.titles.pass30);
});
test('dungeon com andares: vence e avança, 1 tentativa por dia, derrota não avança', () => {
  const S = mk(); S.level = 20; Object.assign(S.stats, { FOR: 30, INT: 20, AGI: 20, RES: 20, VIT: 25, DIS: 20 });
  const gold0 = S.gold;
  E.run(S, { a: 'floorFight', floor: 1 }, T0, rngMid);
  assert.equal(S.dungeon.floor, 2); assert.ok(S.gold > gold0);
  fails(() => E.run(S, { a: 'floorFight', floor: 1 }, T0, rngMid)); // não está mais no andar 1
  // andar diferente pode ser tentado no mesmo dia (1 tentativa por andar por dia)
  E.run(S, { a: 'floorFight', floor: 2 }, T0, rngMid);
  assert.equal(S.dungeon.floor, 3);
  const W = mk(); W.level = 1; W.dungeon.floor = 10;
  E.run(W, { a: 'floorFight', floor: 10 }, T0, rngMid);
  assert.equal(W.dungeon.floor, 10); // derrota: fica no mesmo andar
  fails(() => E.run(W, { a: 'floorFight', floor: 10 }, T0, rngMid)); // 1 tentativa por dia
});
test('conquistas: 30 dias, 100 missões e 50 vitórias na arena dão título e ouro', () => {
  const S = mk(); S.best = 30;
  E.run(S, null, T0);
  assert.ok(S.titles.seq30); assert.ok(S.gold >= 500);
  const S2 = mk(); S2.ctr.quests = 100;
  E.run(S2, null, T0);
  assert.ok(S2.titles.missoes100);
  const S3 = mk(); S3.arena.wins = 50;
  E.run(S3, null, T0);
  assert.ok(S3.titles.arena50);
});
test('proteção de sequência: gratuita 1x por mês, paga 200 ouro, salva a sequência por 1 dia', () => {
  const S = mk(); S.streak = 5; S.best = 5; S.xp = 100;
  E.run(S, { a: 'streakProtect', free: true }, T0);
  assert.equal(S.streakShield, true);
  fails(() => E.run(S, { a: 'streakProtect', free: true }, T0)); // já tem proteção ativa
  // dia seguinte sem concluir missões: sequência mantida
  E.run(S, null, T0 + DAY);
  assert.equal(S.streak, 5); assert.equal(S.streakShield, false);
  // paga
  S.gold = 500;
  E.run(S, { a: 'streakProtect', free: false }, T0 + DAY);
  assert.equal(S.gold, 300); assert.equal(S.streakShield, true);
  // sem proteção: sequência zera
  const S2 = mk(); S2.streak = 4; S2.xp = 100;
  E.run(S2, null, T0 + DAY);
  assert.equal(S2.streak, 0);
});

// ---------- servidor: guilda, chefe, troca, admin ----------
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
test('servidor: guilda criada, membros entram, missão semanal recompensa todos', async () => {
  const admin = await user('marcelohm214@gmail.com', 'Dono', 'guerreiro');
  const tA = await user('gA@teste.com', 'Ana', 'mago');
  const tB = await user('gB@teste.com', 'Beto', 'paladino');
  // admin dá ouro para Ana criar a guilda
  assert.equal((await call('POST', '/api/admin/grant', { uid: 'x' }, tA)).s, 403); // comum não usa admin
  const rk = await call('GET', '/api/ranking', null, admin);
  assert.ok(rk.j.items.some(e => e.name === 'Ana'));
  // descobre o uid da Ana pelo painel admin
  const players = (await call('GET', '/api/admin/players', null, admin)).j.items;
  const ana = players.find(p => p.name === 'Ana');
  assert.ok(ana && ana.uid);
  assert.equal((await call('POST', '/api/admin/grant', { uid: ana.uid, gold: 1000 }, admin)).s, 200);
  let r = await call('POST', '/api/act', { a: 'guildCreate', name: 'Lobos' }, tA);
  assert.equal(r.s, 200);
  assert.ok(r.j.state.guildId);
  r = await call('POST', '/api/act', { a: 'guildJoin', id: r.j.state.guildId }, tB);
  assert.equal(r.s, 200);
  const gs = await call('GET', '/api/guilds', null, tA);
  assert.equal(gs.s, 200);
  assert.equal(gs.j.items[0].count, 2);
  assert.equal(gs.j.items[0].weeklyNeed, 15);
  // missão semanal: 8 missões declaradas por membro = 16 >= 15
  for (const t of [tA, tB]) {
    const st = (await call('GET', '/api/state', null, t)).j.state;
    for (const q of st.quests.slice(0, 8)) {
      await call('POST', '/api/act', { a: 'done', id: q.id, how: 'declared' }, t);
    }
  }
  const after = (await call('GET', '/api/state', null, tA)).j.state;
  assert.ok(after.gold >= 100, 'recompensa da guilda chegou');
  const gs2 = await call('GET', '/api/guilds', null, tA);
  assert.equal(gs2.j.items[0].weeklyRewarded, true);
});
test('servidor: guerra de guildas soma missões, arena e chefe e aparece em /api/guilds', async () => {
  // O admin já pode existir (outro teste do arquivo o registrou): tenta
  // login primeiro, registra só se ainda não existir. O próprio Dono entra
  // como segundo membro — assim o teste usa só 2 chamadas de auth (o
  // limite é 15/10min por IP e o arquivo já estava em 13).
  let admin = (await call('POST', '/api/auth/login', { email: 'marcelohm214@gmail.com', pass: 'senha-forte-1' })).j.token;
  if (!admin) admin = await user('marcelohm214@gmail.com', 'Dono', 'guerreiro');
  const tA = await user('wA@teste.com', 'Lia', 'guerreiro');
  const players = (await call('GET', '/api/admin/players', null, admin)).j.items;
  const lia = players.find(p => p.name === 'Lia');
  assert.ok(lia && lia.uid);
  assert.equal((await call('POST', '/api/admin/grant', { uid: lia.uid, gold: 1000 }, admin)).s, 200);
  let r = await call('POST', '/api/act', { a: 'guildCreate', name: 'Falcões' }, tA);
  assert.equal(r.s, 200);
  const gid = r.j.state.guildId;
  assert.equal((await call('POST', '/api/act', { a: 'guildJoin', id: gid }, admin)).s, 200);
  // 8 missões da Lia + 6 do Dono (14 no total, abaixo da meta semanal de
  // 15: sem o 100/100). A Lia faz 8 para o placar passar o da guilda do
  // teste anterior mesmo se perder a luta na arena.
  for (const [t, n] of [[tA, 8], [admin, 6]]) {
    const st = (await call('GET', '/api/state', null, t)).j.state;
    for (const q of st.quests.slice(0, n)) {
      assert.equal((await call('POST', '/api/act', { a: 'done', id: q.id, how: 'declared' }, t)).s, 200);
    }
  }
  // Lia no nível 30 luta na arena (vitória quase certa contra bot:rocha) e
  // os dois atacam o chefe uma vez cada.
  assert.equal((await call('POST', '/api/admin/grant', { uid: lia.uid, level: 30 }, admin)).s, 200);
  const fight = await call('POST', '/api/act', { a: 'arenaFight', vs: 'bot:rocha' }, tA);
  assert.equal(fight.s, 200);
  const won = fight.j.state.arena.lastBattle.win;
  assert.equal(fight.j.state.arena.weekly.wins, won ? 1 : 0);
  assert.equal((await call('POST', '/api/act', { a: 'bossHit' }, tA)).s, 200);
  assert.equal((await call('POST', '/api/act', { a: 'bossHit' }, admin)).s, 200);
  // placar esperado: média por membro ativo = (q + 3a + 2b) de cada um / 2
  const stA = (await call('GET', '/api/state', null, tA)).j.state;
  const stB = (await call('GET', '/api/state', null, admin)).j.state;
  assert.equal(stA.wk.c.any, 8); assert.equal(stB.wk.c.any, 6);
  const exp = Math.round((((stA.wk.c.any + 3 * stA.arena.weekly.wins + 2) + (stB.wk.c.any + 3 * stB.arena.weekly.wins + 2)) / 2) * 100) / 100;
  const gs = await call('GET', '/api/guilds', null, tA);
  assert.equal(gs.s, 200);
  const mine = gs.j.items.find(g => g.id === gid);
  assert.ok(mine);
  assert.equal(mine.warScore, exp);
  assert.equal(mine.warPos, 1);
  assert.equal(mine.warActive, 2);
  assert.equal(mine.warPending, false);
  assert.equal(mine.warLast, null); // nada acertado ainda
  assert.ok(gs.j.warCfg && gs.j.warCfg.minQuests === 5 && gs.j.warCfg.rewardTop[0].gold === 300);
});
test('servidor: chefe semanal — dano somado, 1 ataque por dia, ranking de dano', async () => {
  const tA = await user('bA@teste.com', 'Ana2', 'guerreiro');
  const b0 = await call('GET', '/api/boss', null, tA);
  assert.equal(b0.s, 200);
  assert.ok(b0.j.maxHp > 0); assert.ok(b0.j.hp > 0);
  const r = await call('POST', '/api/act', { a: 'bossHit' }, tA);
  assert.equal(r.s, 200);
  const b1 = await call('GET', '/api/boss', null, tA);
  assert.ok(b1.j.hp < b0.j.hp);
  assert.ok(b1.j.myDamage > 0);
  assert.equal(b1.j.attackedToday, true);
  assert.equal((await call('POST', '/api/act', { a: 'bossHit' }, tA)).s, 400); // 1x por dia
});
test('servidor: troca — oferta, confirmação dos dois lados, lendário bloqueado, sem duplicar', async () => {
  const admin = (await call('POST', '/api/auth/login', { email: 'marcelohm214@gmail.com', pass: 'senha-forte-1' })).j.token;
  const tA = await user('tA@teste.com', 'Ana3', 'guerreiro');
  const tB = await user('tB@teste.com', 'Beto3', 'guerreiro');
  const players = (await call('GET', '/api/admin/players', null, admin)).j.items;
  const ana = players.find(p => p.name === 'Ana3'), beto = players.find(p => p.name === 'Beto3');
  await call('POST', '/api/admin/grant', { uid: ana.uid, item: 'arm_couro' }, admin);
  await call('POST', '/api/admin/grant', { uid: beto.uid, item: 'arm_ferro' }, admin);
  await call('POST', '/api/admin/grant', { uid: ana.uid, item: 'esp_monarca' }, admin);
  // lendário não pode ser trocado
  assert.equal((await call('POST', '/api/trade', { a: 'offer', toName: 'Beto3', item: 'esp_monarca' }, tA)).s, 400);
  const offer = await call('POST', '/api/trade', { a: 'offer', toName: 'Beto3', item: 'arm_couro', wantItem: 'arm_ferro' }, tA);
  assert.equal(offer.s, 200);
  const id = offer.j.trade.id;
  // só a confirmação de um lado não executa
  await call('POST', '/api/trade', { a: 'confirm', id }, tA);
  let stA = (await call('GET', '/api/state', null, tA)).j.state;
  assert.ok(stA.inv.equip.includes('arm_couro'), 'ainda não trocou');
  // o outro lado confirma: troca acontece
  assert.equal((await call('POST', '/api/trade', { a: 'confirm', id }, tB)).s, 200);
  stA = (await call('GET', '/api/state', null, tA)).j.state;
  const stB = (await call('GET', '/api/state', null, tB)).j.state;
  assert.ok(stA.inv.equip.includes('arm_ferro') && !stA.inv.equip.includes('arm_couro'));
  assert.ok(stB.inv.equip.includes('arm_couro') && !stB.inv.equip.includes('arm_ferro'));
  // ledger dos dois registra a troca
  const lgA = (await call('GET', '/api/ledger', null, tA)).j.items;
  assert.ok(lgA.some(l => l.type === 'trade'));
});
test('servidor: admin — comum recebe 403, admin dá ouro/XP e aparece no ledger, painel só para admin', async () => {
  const tA = await user('adA@teste.com', 'Ana4', 'mago');
  assert.equal((await call('GET', '/api/admin/players', null, tA)).s, 403);
  assert.equal((await call('POST', '/api/admin/grant', { uid: 'x', gold: 1 }, tA)).s, 403);
  const stA = (await call('GET', '/api/state', null, tA)).j.state;
  assert.equal(stA.isAdmin, false);
  const admin = (await call('POST', '/api/auth/login', { email: 'marcelohm214@gmail.com', pass: 'senha-forte-1' })).j.token;
  const stAdmin = (await call('GET', '/api/state', null, admin)).j.state;
  assert.equal(stAdmin.isAdmin, true);
  const players = (await call('GET', '/api/admin/players', null, admin)).j.items;
  assert.ok(players.length >= 1);
  assert.ok(players.every(p => !('email' in p)), 'sem e-mail exposto');
  const ana = players.find(p => p.name === 'Ana4');
  const before = (await call('GET', '/api/state', null, tA)).j.state;
  assert.equal((await call('POST', '/api/admin/grant', { uid: ana.uid, gold: 500, xp: 100 }, admin)).s, 200);
  const after = (await call('GET', '/api/state', null, tA)).j.state;
  assert.equal(after.gold, before.gold + 500);
  assert.ok(after.xp >= before.xp);
  const lg = (await call('GET', '/api/ledger', null, tA)).j.items;
  assert.ok(lg.some(l => l.type === 'admin' && l.gold === 500));
  // resetar arena
  assert.equal((await call('POST', '/api/admin/reset-arena', { uid: ana.uid }, admin)).s, 200);
});
test('servidor: diário mostra evolução por dia', async () => {
  const tA = await user('dA@teste.com', 'Ana5', 'mago');
  const d = await call('GET', '/api/diary', null, tA);
  assert.equal(d.s, 200);
  assert.ok(Array.isArray(d.j.days));
  assert.equal(d.j.level, 1);
});

// ---------- inventário duplicado (2026-12-06): Adaga de Couro 2x "Em uso" ----------
// Causa: o drop de missão empilhava o item sem checar se o jogador já o
// tinha; para um Assassino de nível baixo, o pool de raridade 0 era só a
// Adaga de Couro, então toda missão gerava outra cópia.
test('inventário: completar missões nunca duplica equipamento; estado antigo com cópias é limpo na leitura', () => {
  const S = mk('assassino');
  for (const q of S.quests.slice()) E.run(S, { a: 'done', id: q.id, how: 'declared' }, T0, () => 0.1);
  const eq = S.inv.equip;
  assert.equal(new Set(eq).size, eq.length, 'sem itens repetidos: ' + eq.join(','));
  assert.ok(eq.filter(x => x === 'adg_couro').length <= 1);
  // Estado salvo antigo com cópias: a leitura deduplica sem apagar os
  // itens legítimos diferentes.
  S.inv.equip = ['adg_couro', 'adg_couro', 'elmo_couro', 'adg_couro'];
  assert.deepEqual(E.gearList(S).map(g => g.id), ['adg_couro', 'elmo_couro']);
  assert.deepEqual(S.inv.equip, ['adg_couro', 'elmo_couro']);
});
test('inventário: drop sorteado exclui o que já se tem; sem nada novo, não dropa', () => {
  const S = mk('assassino');
  S.inv.equip = ['adg_couro'];
  const d = E.rollMissionEquip(S, 1, () => 0.1);
  assert.ok(d && d !== 'adg_couro', d);
  S.inv.equip = ['adg_couro', 'elmo_couro', 'luvas_couro', 'botas_couro', 'anel_couro'];
  assert.equal(E.rollMissionEquip(S, 1, () => 0.1), null);
});
test('loja: comprar equipamento que já se tem é recusado sem cobrar ouro', () => {
  const S = mk('guerreiro'); S.gold = 20000;
  S.shop = { cycle: E.shopCycleKey(T0), items: [{ id: 'esp_monarca', price: 5000, legendary: true, available: true }], rerolls: 0, legendaryBought: false };
  S.inv.equip = ['esp_monarca'];
  fails(() => E.run(S, { a: 'shopBuy', id: 'esp_monarca' }, T0));
  assert.equal(S.gold, 20000);
});
test('servidor: troca recusada quando o outro jogador já possui o equipamento ofertado', async () => {
  // O admin já pode existir (outro teste do arquivo o registrou): tenta
  // login primeiro, registra só se ainda não existir.
  let admin = (await call('POST', '/api/auth/login', { email: 'marcelohm214@gmail.com', pass: 'senha-forte-1' })).j.token;
  if (!admin) admin = await user('marcelohm214@gmail.com', 'Dono', 'guerreiro');
  const tA = await user('tA9@teste.com', 'AnaT', 'guerreiro');
  const tB = await user('tB9@teste.com', 'BetoT', 'guerreiro');
  const players = (await call('GET', '/api/admin/players', null, admin)).j.items;
  const ana = players.find(p => p.name === 'AnaT'), beto = players.find(p => p.name === 'BetoT');
  assert.ok(ana && beto);
  assert.equal((await call('POST', '/api/admin/grant', { uid: ana.uid, item: 'arm_couro' }, admin)).s, 200);
  assert.equal((await call('POST', '/api/admin/grant', { uid: beto.uid, item: 'arm_couro' }, admin)).s, 200);
  const r = await call('POST', '/api/trade', { a: 'offer', toName: 'BetoT', item: 'arm_couro' }, tA);
  assert.equal(r.s, 400);
  assert.ok(r.j.error.includes('já possui'), r.j.error);
});
