process.env.DB_FILE = ':memory:';
process.env.SECRET = 'segredo-teste-arena';
delete process.env.DATABASE_URL; delete process.env.ANTHROPIC_API_KEY; delete process.env.RESEND_API_KEY;
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../lib/engine');
const D = require('../lib/data');
const { createServer } = require('../server');

const T0 = Date.UTC(2026, 11, 7, 15, 0, 0); // segunda-feira, 12:00 em Brasília
const DAY = 86400e3;
const HOUR = 3600e3;
const rngMid = () => 0.5; // variação de dano = 1,0 (determinístico)
const mk = (cls = 'guerreiro', level = 1) => {
  const S = E.newState(T0);
  E.run(S, { a: 'create', name: 'Jin', cls, avatar: {} }, T0);
  S.level = level;
  return S;
};
const act = (S, r, t = T0, rng) => E.run(S, r, t, rng);
const fails = (fn) => assert.throws(fn, E.GameError);
const strong = (S) => { S.level = 20; Object.assign(S.stats, { FOR: 30, INT: 20, AGI: 20, RES: 20, VIT: 25, DIS: 20 }); return S; };

// ---------- bots ----------
test('bots: 12 bots, 2 a 3 por classe, sem conta e sem e-mail', () => {
  assert.equal(D.BOTS.length, 12);
  const per = {};
  for (const b of D.BOTS) { per[b.cls] = (per[b.cls] || 0) + 1; assert.ok(b.id.startsWith('bot:')); assert.ok(!('email' in b)); }
  for (const cls of Object.keys(D.CLASSES)) assert.ok(per[cls] >= 2 && per[cls] <= 3, cls);
  assert.ok(D.BOTS.every(b => b.level >= 1 && b.level <= 30));
});
test('bots no ranking: nível exibido progride com as semanas, teto 50, combate inalterado', () => {
  const rocha = D.BOTS.find(b => b.id === 'bot:rocha'); // base 2
  assert.deepEqual(E.botRankLevel(rocha, T0), { level: 2, xp: 0 }); // semana da época
  assert.deepEqual(E.botRankLevel(rocha, T0 + 7 * DAY), { level: 2, xp: 80 }); // +1 sem: metade do ciclo (need 2 = 160)
  assert.deepEqual(E.botRankLevel(rocha, T0 + 14 * DAY), { level: 3, xp: 0 }); // +2 sem: +1 nível
  const juiz = D.BOTS.find(b => b.id === 'bot:juiz'); // base 30
  assert.equal(E.botRankLevel(juiz, T0 + 200 * 7 * DAY).level, 50); // teto
  assert.equal(E.botRankLevel(rocha, T0 - 7 * DAY).level, 2); // antes da época: base
  // combate inalterado: botState continua usando a base como piso/teto
  assert.equal(E.botState(rocha, 20, T0).level, 12);
  assert.equal(E.botState(juiz, 1, T0).level, 30);
});
test('bot escala com o nível do desafiante, com teto base+10', () => {
  const bot = D.BOTS.find(b => b.id === 'bot:rocha'); // base 2
  assert.equal(E.botState(bot, 1, T0).level, 2); // jogador nv1: nível base
  assert.equal(E.botState(bot, 20, T0).level, 12); // jogador nv20: 20-5=15, teto 2+10=12
  assert.equal(E.botState(bot, 40, T0).level, 12); // teto não passa de base+10
  const b30 = D.BOTS.find(b => b.id === 'bot:juiz'); // base 30
  assert.equal(E.botState(b30, 1, T0).level, 30);
  assert.equal(E.botState(b30, 10, T0).level, 30); // nunca abaixo da base
  const bs = E.botState(bot, 20, T0);
  assert.ok(E.skillLevel(bs, D.SKILL_MAIN.guardiao) >= 2); // bot tem habilidade evoluída
});

// ---------- batalha: valores exatos ----------
test('vitória contra bot: +100 ouro, +50 pontos, energia -20, histórico', () => {
  const S = strong(mk()); S.gold = 0;
  const c = act(S, { a: 'arenaFight', vs: 'bot:rocha' }, T0, rngMid);
  assert.equal(S.gold, 100); assert.equal(S.arena.points, 50);
  assert.equal(S.arena.wins, 1); assert.equal(S.arena.streak, 1); assert.equal(S.arena.botWins, 1);
  assert.equal(S.skills.energy, 80); assert.equal(S.arena.battlesToday, 1);
  assert.equal(S.arena.history.length, 1);
  assert.equal(S.arena.history[0].win, true); assert.equal(S.arena.history[0].bot, true);
  assert.ok(S.arena.lastBattle && S.arena.lastBattle.log.length >= 1);
  assert.ok(c.lg.some(l => l.type === 'arena' && l.gold === 100));
  assert.ok(c.ev.some(e => e.m.includes('Vitória')));
});
test('derrota contra bot forte: -50 ouro, -25 pontos, sem ficar negativo', () => {
  const S = mk('mago', 1); S.gold = 10; S.arena.points = 0;
  act(S, { a: 'arenaFight', vs: 'bot:juiz' }, T0, rngMid); // bot nv30
  assert.equal(S.gold, 0); assert.equal(S.arena.points, 0);
  assert.equal(S.arena.losses, 1); assert.equal(S.arena.streak, 0);
  const S2 = mk('mago', 1); S2.gold = 200; S2.arena.points = 40;
  act(S2, { a: 'arenaFight', vs: 'bot:juiz' }, T0, rngMid);
  assert.equal(S2.gold, 150); assert.equal(S2.arena.points, 15);
});
test('batalha é decidida no servidor: mesmo estado e mesmo rng dão o mesmo resultado', () => {
  const run1 = () => { const S = strong(mk()); return act(S, { a: 'arenaFight', vs: 'bot:rocha' }, T0, rngMid), S.arena.wins; };
  assert.equal(run1(), run1());
  // rng favorável ao defensor muda o resultado: poder igual, rng 0 sempre favorece o atacante
  const S = mk('guerreiro', 5), Df = mk('guerreiro', 5);
  const b1 = E.arenaBattle(S, Df, T0, () => 0.5);
  const b2 = E.arenaBattle(S, Df, T0, () => 0.5);
  assert.deepEqual(b1.win, b2.win); assert.deepEqual(b1.log, b2.log);
});

// ---------- limites e validações ----------
test('limite de 5 batalhas por dia e recarga de 1h por adversário', () => {
  const S = strong(mk());
  S.arena.battlesToday = 5;
  fails(() => act(S, { a: 'arenaFight', vs: 'bot:rocha' }, T0, rngMid));
  S.arena.battlesToday = 0;
  act(S, { a: 'arenaFight', vs: 'bot:rocha' }, T0, rngMid);
  fails(() => act(S, { a: 'arenaFight', vs: 'bot:rocha' }, T0 + 30 * 60e3, rngMid)); // 30 min depois
  act(S, { a: 'arenaFight', vs: 'bot:vulto' }, T0 + 30 * 60e3, rngMid); // outro adversário pode
  act(S, { a: 'arenaFight', vs: 'bot:rocha' }, T0 + HOUR + 1e3, rngMid); // após 1h pode de novo
});
test('energia insuficiente impede a batalha (custo 20)', () => {
  const S = strong(mk()); S.skills.energy = 10;
  fails(() => act(S, { a: 'arenaFight', vs: 'bot:rocha' }, T0, rngMid));
  assert.equal(S.skills.energy, 10); // sem gasto ao falhar
});
test('não pode desafiar a si mesmo nem adversário inexistente', () => {
  const S = strong(mk());
  fails(() => act(S, { a: 'arenaFight', vs: 'uid-eu', selfUid: 'uid-eu' }, T0, rngMid));
  fails(() => act(S, { a: 'arenaFight', vs: 'uid-outro' }, T0, rngMid)); // sem defensor injetado
  fails(() => act(S, { a: 'arenaFight', vs: 'bot:inexistente' }, T0, rngMid));
  fails(() => act(S, { a: 'arenaFight', vs: '' }, T0, rngMid));
});

// ---------- defensor real: metade offline ----------
test('vitória contra jogador real: defensor perde metade (-25 ouro, -12 pontos)', () => {
  // V2.2: oponentes com poder equivalente (a proteção PvP bloqueia forte vs fraco).
  const A = strong(mk('mago')); A.name = 'Atacante'; A.gold = 0;
  const B = strong(mk('guerreiro')); B.name = 'Defensor'; B.gold = 100; B.arena.points = 40;
  act(A, { a: 'arenaFight', vs: 'uid-b', selfUid: 'uid-a', defender: B }, T0, rngMid);
  assert.equal(A.gold, 100); assert.equal(A.arena.points, 50);
  assert.equal(B.gold, 75); assert.equal(B.arena.points, 28); // metade, arredondado
  assert.equal(B.arena.losses, 1); assert.equal(B.arena.defendedToday, 1);
  assert.equal(B.arena.history[0].offline, true);
  assert.equal(B.arena.history[0].win, false);
});
test('derrota contra jogador real: defensor ganha metade (+50 ouro, +25 pontos)', () => {
  // V2.2: oponentes com poder equivalente (a proteção PvP bloqueia forte vs fraco).
  const A = strong(mk('guerreiro')); A.name = 'Atacante'; A.gold = 100; A.arena.points = 30;
  const B = strong(mk('mago')); B.name = 'Defensor'; B.gold = 100; B.arena.points = 40;
  act(A, { a: 'arenaFight', vs: 'uid-b', selfUid: 'uid-a', defender: B }, T0, rngMid);
  assert.equal(A.gold, 50); assert.equal(A.arena.points, 5);
  assert.equal(B.gold, 150); assert.equal(B.arena.points, 65);
  assert.equal(B.arena.wins, 1); assert.equal(B.arena.streak, 1);
});
test('defensor só pode ser desafiado 3 vezes por dia', () => {
  const A = strong(mk('guerreiro'));
  const B = strong(mk('mago')); B.arena.defendedToday = 3; // V2.2: poder equivalente
  fails(() => act(A, { a: 'arenaFight', vs: 'uid-b', selfUid: 'uid-a', defender: B }, T0, rngMid));
  B.arena.defendedToday = 2;
  act(A, { a: 'arenaFight', vs: 'uid-b', selfUid: 'uid-a', defender: B }, T0, rngMid);
  assert.equal(B.arena.defendedToday, 3);
});
test('defensor sem ouro/pontos não fica negativo', () => {
  // V2.2: poder equivalente; o atacante (mago) vence e o defensor perde metade.
  const A = strong(mk('mago'));
  const B = strong(mk('guerreiro')); B.gold = 5; B.arena.points = 3;
  act(A, { a: 'arenaFight', vs: 'uid-b', selfUid: 'uid-a', defender: B }, T0, rngMid);
  assert.equal(B.gold, 0); assert.equal(B.arena.points, 0);
});

// ---------- títulos de arena ----------
test('títulos de arena desbloqueiam: primeira vitória, gladiador, invicto, caçador da arena', () => {
  const S = strong(mk()); S.arena.wins = 9; S.arena.streak = 4; S.arena.botWins = 9;
  act(S, { a: 'arenaFight', vs: 'bot:rocha' }, T0, rngMid);
  assert.equal(S.arena.wins, 10); assert.equal(S.arena.streak, 5); assert.equal(S.arena.botWins, 10);
  for (const id of ['arena_primeira', 'arena_gladiador', 'arena_invicto', 'arena_cacador_bots']) assert.ok(S.titles[id], id);
  const v = E.view(S, T0);
  for (const id of ['arena_primeira', 'arena_gladiador', 'arena_invicto', 'arena_cacador_bots']) assert.ok(v.titleList.find(t => t.id === id && t.got), id);
});
test('derrota zera a sequência de vitórias (invicto exige 5 seguidas)', () => {
  const S = mk('mago', 1); S.arena.streak = 4;
  act(S, { a: 'arenaFight', vs: 'bot:juiz' }, T0, rngMid);
  assert.equal(S.arena.streak, 0); assert.equal(S.titles.arena_invicto, undefined);
});

// ---------- recompensa semanal ----------
test('ranking semanal: top 3 por pontos da semana, bots fora', () => {
  const st = (name, pts, bot) => ({ uid: 'u-' + name, bot: !!bot, state: { created: true, name, arena: { weeklyPending: null, weekly: { key: '2026-11-30', points: pts } } } });
  const w = E.arenaWeeklyWinners([st('A', 100), st('B', 200), st('C', 50), st('Bot', 999, true), st('D', 0)]);
  assert.deepEqual(w.map(x => x.name), ['B', 'A', 'C']);
  assert.deepEqual(w.map(x => x.gold), [500, 300, 150]);
});
test('acerto semanal: premia top 3, dá título e zera os pontos semanais', () => {
  const mkE = (name, pts) => {
    const S = E.newState(T0); S.created = true; S.name = name; S.cls = ['guerreiro']; S.gold = 0;
    S.arena.weeklyPending = { key: '2026-11-30', points: pts }; S.arena.weekly = { key: '2026-11-30', points: pts };
    return { uid: 'u-' + name, state: S };
  };
  const es = [mkE('A', 100), mkE('B', 200), mkE('C', 50), mkE('D', 10)];
  const res = E.settleWeeklyArena(es, '2026-12-07', false);
  assert.deepEqual(res.awards.map(a => a.name), ['B', 'A', 'C']);
  assert.equal(es[1].state.gold, 500); assert.equal(es[0].state.gold, 300); assert.equal(es[2].state.gold, 150);
  assert.equal(es[3].state.gold, 0);
  assert.ok(es[1].state.titles.arena_top3);
  for (const e of es) { assert.equal(e.state.arena.weeklyPending, null); assert.equal(e.state.arena.weekly.points, 0); assert.equal(e.state.arena.weekly.key, '2026-12-07'); }
  // segunda chamada na mesma semana não premia de novo
  const res2 = E.settleWeeklyArena(es, '2026-12-07', true);
  assert.equal(res2.awards.length, 0); assert.equal(es[1].state.gold, 500);
});
test('virada de semana guarda os pontos pendentes e zera a semana nova', () => {
  const S = E.newState(T0 - 7 * DAY); // segunda anterior
  E.run(S, { a: 'create', name: 'Jin', cls: 'guerreiro', avatar: {} }, T0 - 7 * DAY);
  S.arena.weekly.points = 120;
  act(S, null, T0); // segunda seguinte
  assert.deepEqual(S.arena.weeklyPending, { key: '2026-11-30', points: 120 });
  assert.equal(S.arena.weekly.points, 0); assert.equal(S.arena.weekly.key, '2026-12-07');
});
test('vitórias semanais da arena: contam para a guerra e zeram na virada', () => {
  const S = strong(mk()); S.gold = 0;
  assert.equal(S.arena.weekly.wins, 0);
  act(S, { a: 'arenaFight', vs: 'bot:rocha' }, T0, rngMid); // vitória
  assert.equal(S.arena.weekly.wins, 1);
  assert.equal(S.arena.weekly.points, 50);
  // derrota não soma vitória (bot forte, jogador fraco)
  const W = mk('mago', 1); W.gold = 10;
  act(W, { a: 'arenaFight', vs: 'bot:juiz' }, T0, rngMid);
  assert.equal(W.arena.weekly.wins, 0);
  // virada de semana zera vitórias e pontos
  act(S, null, T0 + 7 * DAY);
  assert.equal(S.arena.weekly.wins, 0); assert.equal(S.arena.weekly.points, 0); assert.equal(S.arena.weekly.key, '2026-12-14');
  // settleArenaPlayer (batalha manual): vitória soma, derrota não
  const M = mk(); E.ensureArena(M);
  E.settleArenaPlayer(M, true, false, false, T0);
  assert.equal(M.arena.weekly.wins, 1);
  E.settleArenaPlayer(M, false, false, false, T0);
  assert.equal(M.arena.weekly.wins, 1);
});

// ---------- ranking da arena e persistência ----------
test('ranking da arena ordena por pontos e corta no top 50', () => {
  const e = (name, points, wins) => ({ name, points, wins, bot: false });
  const list = E.arenaList([e('B', 50, 1), e('A', 100, 2), e('C', 100, 3)]);
  assert.deepEqual(list.map(x => x.name), ['C', 'A', 'B']); // empate em pontos: mais vitórias primeiro
  const many = Array.from({ length: 60 }, (_, i) => e('P' + i, i, 0));
  assert.equal(E.arenaList(many).length, 50);
});
test('persistência: estado salvo e recarregado mantém arena e histórico', () => {
  const S = strong(mk()); act(S, { a: 'arenaFight', vs: 'bot:rocha' }, T0, rngMid);
  const S2 = JSON.parse(JSON.stringify(S));
  assert.equal(S2.arena.points, 50); assert.equal(S2.arena.wins, 1); assert.equal(S2.arena.history.length, 1);
  assert.equal(E.view(S2, T0).arena.points, 50);
});
test('migração: personagem antigo ganha arena zerada sem quebrar', () => {
  const S = E.newState(T0); S.created = true; S.name = 'Velho'; S.cls = ['mago']; S.level = 5;
  delete S.skills; delete S.arena;
  act(S, null);
  assert.equal(S.arena.points, 0); assert.equal(S.arena.wins, 0); assert.ok(S.arena.weekly.key);
});

// ---------- servidor ----------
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
test('servidor: luta contra bot via API persiste e aparece no ranking da arena', async () => {
  const t1 = await user('ar1@teste.com', 'Jin');
  // adversários incluem os 12 simulados, sem nenhum campo que os identifique
  const op = await call('GET', '/api/arena/opponents', null, t1);
  assert.equal(op.s, 200);
  assert.equal(op.j.opponents.filter(o => o.uid.startsWith('bot:')).length, 12);
  assert.ok(op.j.opponents.every(o => !('bot' in o)));
  assert.equal(op.j.battlesLeft, 5);
  const r = await call('POST', '/api/act', { a: 'arenaFight', vs: 'bot:rocha' }, t1);
  assert.equal(r.s, 200);
  assert.ok(r.j.state.arena.wins + r.j.state.arena.losses >= 1);
  assert.equal(r.j.state.skills.energy, 80);
  // ranking da arena é público e não expõe e-mail
  const rk = await call('GET', '/api/arena/ranking');
  assert.equal(rk.s, 200);
  assert.ok(rk.j.items.some(e => e.name === 'Jin' && !('email' in e) && !('uid' in e)));
  assert.ok(rk.j.items.every(e => !('bot' in e)));
  assert.ok(rk.j.items.some(e => e.name === 'Rocha'));
  assert.equal(JSON.stringify(rk.j).includes('ar1@teste.com'), false);
  // ranking de nível também lista os simulados como jogadores normais
  const rk2 = await call('GET', '/api/ranking');
  assert.ok(rk2.j.items.some(e => e.name === 'Rocha'));
  assert.ok(rk2.j.items.every(e => !('bot' in e)));
  assert.equal(JSON.stringify(rk2.j).includes('BOT'), false);
});
test('servidor: luta entre jogadores reais persiste nos dois lados', async () => {
  const tA = await user('arA@teste.com', 'Ana', 'assassino');
  const tB = await user('arB@teste.com', 'Beto', 'guardiao');
  const op = await call('GET', '/api/arena/opponents', null, tA);
  const beto = op.j.opponents.find(o => o.name === 'Beto');
  assert.ok(beto && beto.uid);
  const beforeB = (await call('GET', '/api/state', null, tB)).j.state;
  const r = await call('POST', '/api/act', { a: 'arenaFight', vs: beto.uid }, tA);
  assert.equal(r.s, 200);
  const afterB = (await call('GET', '/api/state', null, tB)).j.state;
  // defensor mudou: ouro/pontos e/ou vitórias/derrotas e defesa contada
  assert.equal(afterB.arena.defendedToday, beforeB.arena.defendedToday + 1);
  assert.notDeepEqual(
    [afterB.gold, afterB.arena.points, afterB.arena.wins, afterB.arena.losses],
    [beforeB.gold, beforeB.arena.points, beforeB.arena.wins, beforeB.arena.losses]);
  assert.ok(afterB.gold >= 0 && afterB.arena.points >= 0);
  // o navegador não consegue forjar o defensor: enviar estado falso não muda nada
  const r2 = await call('POST', '/api/act', { a: 'arenaFight', vs: beto.uid, defender: { created: true, name: 'Falso', level: 99, gold: 0, stats: { FOR: 1, INT: 1, AGI: 1, RES: 1, VIT: 1, DIS: 1 } } }, tA);
  assert.equal(r2.s, 400); // cooldown de 1h contra o mesmo adversário — o estado falso foi ignorado
});
test('servidor: limites da arena validados (si mesmo, energia, limite diário)', async () => {
  const t1 = await user('arL@teste.com', 'Lia', 'mago');
  const op = await call('GET', '/api/arena/opponents', null, t1);
  const me = op.j.opponents.find(o => o.name === 'Lia');
  assert.equal(me, undefined); // você não aparece como seu próprio adversário
  // sem energia: gasta a energia em batalhas contra bots diferentes
  for (let i = 0; i < 5; i++) {
    const bot = D.BOTS[i];
    const r = await call('POST', '/api/act', { a: 'arenaFight', vs: bot.id }, t1);
    assert.equal(r.s, 200, bot.id);
  }
  // 6ª batalha: limite diário
  assert.equal((await call('POST', '/api/act', { a: 'arenaFight', vs: D.BOTS[5].id }, t1)).s, 400);
  // meta NÃO expõe a lista de simulados, só a config da arena
  const meta = await call('GET', '/api/meta');
  assert.ok(!('bots' in meta.j));
  assert.equal(meta.j.arenaCfg.winGold, 100); assert.equal(meta.j.arenaCfg.maxBattlesDay, 5);
});
test('servidor: ranking mostra o nível exibido dos bots (botRankLevel), sem identificá-los', async () => {
  const rk = await call('GET', '/api/ranking');
  assert.equal(rk.s, 200);
  // nível e XP exibidos são os de botRankLevel — determinístico, igual ao motor
  for (const b of D.BOTS) {
    const e = rk.j.items.find(x => x.name === b.name);
    assert.ok(e, b.name + ' no ranking');
    const rl = E.botRankLevel(b, Date.now());
    assert.equal(e.level, rl.level, b.name);
    assert.equal(e.xp, rl.xp, b.name);
    assert.equal(e.clears, 0);
    assert.ok(!('bot' in e));
  }
  // ranking da arena inalterado: bots seguem com 0 pontos
  const ark = await call('GET', '/api/arena/ranking');
  assert.ok(ark.j.items.filter(x => D.BOTS.some(b => b.name === x.name)).every(x => x.points === 0));
});
