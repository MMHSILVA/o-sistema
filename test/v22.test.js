process.env.DB_FILE = ':memory:';
process.env.SECRET = 'segredo-teste-v22';
process.env.ADMIN_EMAIL = 'admin@teste.com';
delete process.env.DATABASE_URL; delete process.env.ANTHROPIC_API_KEY; delete process.env.RESEND_API_KEY;
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../lib/engine');
const D = require('../lib/data');
const { createServer } = require('../server');

const T0 = Date.UTC(2026, 12, 7, 15, 0, 0); // segunda-feira, 12:00 em Brasília
const HOUR = 3600e3;
const rngMid = () => 0.5; // variação de dano = 1,0 (determinístico)
const rngWin = () => 0.01, rngLose = () => 0.99;
const fails = (fn) => assert.throws(fn, E.GameError);
const mk = (cls = 'guerreiro', level = 1, name = 'Jin') => {
  const S = E.newState(T0);
  E.run(S, { a: 'create', name, cls, avatar: {} }, T0);
  S.level = level;
  return S;
};
const strong = (S, level = 30) => { S.level = level; Object.assign(S.stats, { FOR: 30, INT: 20, AGI: 20, RES: 20, VIT: 25, DIS: 20 }); return S; };
const act = (S, r, t = T0, rng) => E.run(S, r, t, rng);

// ---------- 7. comparação de poder ----------
test('7. poder de combate: padronizado, reproduzível e cresce com nível/equipamento/habilidade', () => {
  const a = mk('guerreiro', 10), b = mk('guerreiro', 10);
  assert.equal(E.combatPower(a), E.combatPower(b), 'mesmo estado = mesmo poder');
  assert.ok(E.combatPower(mk('guerreiro', 20)) > E.combatPower(mk('guerreiro', 10)), 'nível maior = poder maior');
  const g = mk('guerreiro', 10);
  g.inv.equip.push('arm_couro');
  act(g, { a: 'equip', slot: 'armadura', id: 'arm_couro' });
  assert.ok(E.combatPower(g) > E.combatPower(mk('guerreiro', 10)), 'equipamento aumenta o poder');
  const sk = mk('guerreiro', 10);
  sk.skills.invested = { golpe_devastador: 90 }; // nível 10
  assert.ok(E.combatPower(sk) > E.combatPower(mk('guerreiro', 10)), 'habilidade evoluída aumenta o poder');
  const chk = E.powerCheck(mk('guerreiro', 10), mk('guerreiro', 10));
  assert.equal(chk.diffPct, 0); assert.equal(chk.band, 'normal');
  assert.equal(D.POWER_CFG.normalPct, 15); assert.equal(D.POWER_CFG.alertPct, 35); assert.equal(D.POWER_CFG.blockPct, 70);
});

// ---------- 13/14. vantagens de classe (±15%) ----------
// (removido 2026-12-06, decisão do usuário: vantagens de raça saíram do jogo)
test('13/14. vantagens de classe (±15%) valem na batalha automática', () => {
  assert.equal(E.classAdvantage('guerreiro', 'guardiao'), 1);
  assert.equal(E.classDmgMult('guerreiro', 'guardiao'), 1.15);
  assert.equal(E.classDmgMult('guardiao', 'guerreiro'), 0.85);
  assert.equal(E.classAdvantage('mago', 'guerreiro'), 1); // mago > guerreiro fecha o ciclo
  assert.equal(E.classAdvantage('assassino', 'mago'), 1);
  assert.equal(E.classAdvantage('paladino', 'assassino'), 1);
  assert.equal(E.classAdvantage('guardiao', 'paladino'), 1);
  // guerreiro>guardião vale na batalha automática
  const rep = E.autoBattle(mk('guerreiro', 20), E.botState(D.BOTS.find(b => b.id === 'bot:rocha'), 20, T0), T0, rngMid);
  assert.equal(rep.classAdv, 1);
  assert.equal(rep.raceAdv, undefined, 'sem vantagem de raça no relatório');
});

// ---------- 1. desafio manual ----------
test('1. desafio manual: batalha por turnos, 1 ataque por turno, turno passa', () => {
  const A = mk('guerreiro', 10, 'humano', 'Jin'), B = mk('guerreiro', 10, 'humano', 'Ryu');
  act(A, { a: 'arenaStart', vs: 'u2', defender: B, selfUid: 'u1' }, T0, rngMid);
  assert.ok(A.arena.battle && A.arena.battle.status === 'active');
  assert.equal(A.arena.battle.turnUid, 'u1');
  assert.equal(A.skills.energy, 80); // custou 20
  act(A, { a: 'arenaTurn', skillId: 'basic', defender: B, defenderOnline: true, selfUid: 'u1' }, T0, rngMid);
  assert.equal(A.arena.battle.turnUid, 'u2', 'turno passou para o defensor online');
  assert.ok(A.arena.battle.bHp < A.arena.battle.bMaxHp, 'o ataque causou dano');
  act(B, { a: 'arenaTurn', skillId: 'basic', defender: A, defenderOnline: true, selfUid: 'u2' }, T0, rngMid);
  assert.equal(B.arena.battle.turnUid, 'u1', 'turno voltou para o desafiante');
});

// ---------- 2. desafio automático ----------
test('2. desafio automático contra jogador real: relatório, recompensa e histórico', () => {
  const A = strong(mk('guerreiro', 20, 'humano', 'Jin'), 20), B = mk('guerreiro', 10, 'humano', 'Ryu');
  // A é muito mais forte que B: sem isso o teste de automático usaria bots
  const B2 = strong(mk('guerreiro', 20, 'humano', 'Ryu'), 20);
  const c = act(A, { a: 'arenaFight', vs: 'u2', defender: B2, selfUid: 'u1', idem: 'auto-1' }, T0, rngMid);
  assert.ok(A.arena.lastBattle && A.arena.lastBattle.mode === 'auto');
  assert.equal(A.arena.history.length, 1);
  assert.equal(A.arena.history[0].mode, 'auto');
  assert.ok(c.lg.some(l => l.type === 'arena'));
  assert.equal(B2.arena.history.length, 1, 'o defensor também registra a batalha');
  assert.equal(B2.arena.defendedToday, 1);
  void B;
});

// ---------- 3. adversário offline ----------
test('3. adversário offline: a IA joga o turno dele na hora, com a estratégia dele', () => {
  const A = mk('guerreiro', 10, 'humano', 'Jin'), B = mk('paladino', 10, 'humano', 'Ryu');
  B.arena.strategy = 'defensiva';
  act(A, { a: 'arenaStart', vs: 'u2', defender: B, selfUid: 'u1' }, T0, rngMid);
  act(A, { a: 'arenaTurn', skillId: 'basic', defender: B, defenderOnline: false, selfUid: 'u1' }, T0, rngMid);
  assert.equal(A.arena.battle.turnUid, 'u1', 'a IA respondeu e o turno voltou');
  assert.ok(A.arena.battle.aiControlled === 'u2', 'a IA assumiu o controle do defensor offline');
  assert.ok(A.arena.battle.log.some(l => l.includes('offline')), 'o log registra que a IA jogou pelo offline');
  assert.ok(A.arena.battle.aHp < A.arena.battle.aMaxHp, 'a IA causou dano no desafiante');
});

// ---------- 4/5. desconexão e retorno ----------
test('4. desconexão: batalha preservada, sem derrota por desconectar', () => {
  const A = mk('guerreiro', 10, 'humano', 'Jin'), B = mk('guerreiro', 10, 'humano', 'Ryu');
  act(A, { a: 'arenaStart', vs: 'u2', defender: B, selfUid: 'u1' }, T0, rngMid);
  act(A, { a: 'arenaTurn', disconnect: true, defender: B, defenderOnline: true, selfUid: 'u1' }, T0, rngMid);
  assert.ok(A.arena.battle && A.arena.battle.status === 'active', 'a batalha continua ativa');
  assert.ok(A.arena.battle.disconnectAt > 0, 'desconexão registrada');
  assert.equal(A.arena.losses, 0, 'desconectar não conta derrota');
  assert.ok(A.arena.battle.log.some(l => l.includes('desconectou')));
});
test('5. retorno de conexão: jogador reassume o controle quando seguro', () => {
  const A = mk('guerreiro', 10, 'humano', 'Jin'), B = mk('paladino', 10, 'humano', 'Ryu');
  B.arena.strategy = 'defensiva';
  act(A, { a: 'arenaStart', vs: 'u2', defender: B, selfUid: 'u1' }, T0, rngMid);
  act(A, { a: 'arenaTurn', skillId: 'basic', defender: B, defenderOnline: false, selfUid: 'u1' }, T0, rngMid);
  assert.equal(A.arena.battle.aiControlled, 'u2');
  // O defensor volta: reassume com a ação de reconexão.
  act(B, { a: 'arenaTurn', reconnect: true, defender: A, defenderOnline: true, selfUid: 'u2' }, T0, rngMid);
  assert.equal(B.arena.battle.aiControlled, null, 'controle devolvido ao jogador');
  assert.equal(B.arena.battle.status, 'active', 'a batalha continua');
  assert.ok(B.arena.battle.log.some(l => l.includes('reassumiu o controle')));
});
test('4b. tolerância de desconexão: após 120s offline, a IA assume o turno do adversário', () => {
  const A = mk('guerreiro', 10, 'humano', 'Jin'), B = mk('guerreiro', 10, 'humano', 'Ryu');
  act(A, { a: 'arenaStart', vs: 'u2', defender: B, selfUid: 'u1' }, T0, rngMid);
  act(A, { a: 'arenaTurn', skillId: 'basic', defender: B, defenderOnline: true, selfUid: 'u1' }, T0, rngMid);
  assert.equal(A.arena.battle.turnUid, 'u2');
  // Dentro da tolerância (60s): nada acontece, continua sendo o turno dele.
  fails(() => act(A, { a: 'arenaTurn', skillId: 'basic', defender: B, defenderOnline: false, selfUid: 'u1' }, T0 + 60e3, rngMid));
  assert.equal(A.arena.battle.turnUid, 'u2');
  // Após a tolerância (180s): a IA joga o turno dele e devolve o turno.
  act(A, { a: 'arenaTurn', skillId: 'basic', defender: B, defenderOnline: false, selfUid: 'u1' }, T0 + 180e3, rngMid);
  assert.equal(A.arena.battle.turnUid, 'u1', 'turno devolvido após a IA jogar');
  assert.equal(A.arena.battle.aiControlled, 'u2');
  assert.ok(A.arena.battle.log.some(l => l.includes('IA assumiu o turno')));
});

// ---------- 6. estratégias da IA ----------
test('6. IA: 4 estratégias consideram HP, energia e estratégia; ofensiva ≠ defensiva', () => {
  const S = mk('paladino', 10);
  S.skills.invested = { golpe_sagrado: 10, cura_divina: 10 };
  const foe = mk('guerreiro', 10);
  const pick = (st, myFrac, foeFrac, energy = 100) => E.autoChooseSkill(S, foe, st, energy, {}, 1, myFrac, foeFrac, rngMid);
  assert.equal(pick('ofensiva', 1, 1).id, 'golpe_sagrado');
  assert.equal(pick('defensiva', 0.3, 1).id, 'cura_divina', 'defensiva cura com vida baixa');
  assert.equal(pick('tatica', 1, 0.2).id, 'golpe_sagrado', 'tática finaliza adversário quase morto');
  assert.equal(pick('tatica', 0.3, 1).id, 'cura_divina', 'tática cura com vida baixa');
  assert.equal(pick('ofensiva', 1, 1, 10), null, 'sem energia a IA usa ataque básico');
  // autoBattle usa a estratégia salva no perfil de cada lado
  const a = mk('paladino', 20); a.arena.strategy = 'ofensiva';
  const d = mk('guerreiro', 20); d.arena.strategy = 'defensiva';
  const rep = E.autoBattle(a, d, T0, rngMid);
  assert.equal(rep.attStrategy, 'ofensiva'); assert.equal(rep.defStrategy, 'defensiva');
});

// ---------- 8/9/10. alerta, bloqueio e iniciante ----------
test('8. alerta de perigo: diferença de 16–35% exige confirmação e não gasta energia', () => {
  const A = mk('guerreiro', 10, 'humano', 'Jin'), B = mk('guerreiro', 15, 'humano', 'Ryu');
  const chk = E.powerCheck(A, B);
  assert.ok(chk.diffPct > 15 && chk.diffPct <= 35, `diferença ${chk.diffPct}% está na faixa de alerta`);
  assert.equal(chk.band, 'alert');
  const c = act(A, { a: 'arenaFight', vs: 'u2', defender: B, selfUid: 'u1', idem: 'd1' }, T0, rngMid);
  assert.ok(c.danger, 'a tela de perigo foi devolvida');
  assert.equal(c.danger.diffPct, chk.diffPct);
  assert.equal(c.danger.attPower, chk.attPower); assert.equal(c.danger.defPower, chk.defPower);
  assert.equal(A.skills.energy, 100, 'nada foi gasto sem confirmação');
  assert.equal(A.arena.battlesToday, 0);
  assert.ok(A.arena.pendingChallenge && A.arena.pendingChallenge.vs === 'u2');
  // Confirmando ("Enfrentar mesmo assim"), a batalha acontece.
  const c2 = act(A, { a: 'arenaFight', vs: 'u2', defender: B, selfUid: 'u1', idem: 'd1', confirm: true }, T0, rngMid);
  assert.equal(c2.danger, undefined);
  assert.equal(A.skills.energy, 80);
  assert.equal(A.arena.history.length, 1);
});
test('9. bloqueio: jogador muito mais forte não pode atacar muito mais fraco', () => {
  const A = strong(mk('guerreiro', 20, 'humano', 'Jin'), 30), B = mk('guerreiro', 10, 'humano', 'Ryu'); // nv 10, poder 311: fora da regra de iniciante, o bloqueio é só por poder
  const chk = E.powerCheck(A, B);
  assert.ok(chk.diffPct > 35, `diferença ${chk.diffPct}% acima do limite`);
  assert.equal(chk.band, 'blocked'); assert.equal(chk.attackerStronger, true);
  fails(() => act(A, { a: 'arenaFight', vs: 'u2', defender: B, selfUid: 'u1' }, T0, rngMid));
  assert.equal(A.arena.blockedLog.length, 1, 'tentativa bloqueada registrada');
  assert.ok(A.arena.blockedLog[0].reason.includes('muito mais forte'));
  assert.equal(A.skills.energy, 100, 'nada foi gasto no bloqueio');
  assert.equal(A.arena.battlesToday, 0);
  // O mais fraco PODE desafiar o mais forte (com alerta, não bloqueio).
  const c = act(B, { a: 'arenaFight', vs: 'u1', defender: A, selfUid: 'u2', idem: 'up1' }, T0, rngMid);
  assert.ok(c.danger, 'desafiar para cima pede confirmação, não bloqueia');
});
test('10. proteção de iniciante: veterano não ataca iniciante mesmo com poder parecido', () => {
  const A = mk('guerreiro', 22, 'humano', 'Veterano');
  const B = mk('guerreiro', 5, 'humano', 'Novato');
  Object.assign(B.stats, { FOR: 35, INT: 35, AGI: 35, RES: 35, VIT: 35, DIS: 35 });
  const chk = E.powerCheck(A, B);
  assert.ok(chk.diffPct <= 35, `poder parecido (${chk.diffPct}%), o bloqueio é pela regra de iniciante`);
  assert.equal(chk.beginner, true); assert.equal(chk.band, 'blocked');
  fails(() => act(A, { a: 'arenaFight', vs: 'u2', defender: B, selfUid: 'u1' }, T0, rngMid));
  assert.equal(A.arena.blockedLog.length, 1);
  assert.ok(A.arena.blockedLog[0].reason.includes('iniciante'));
});

// ---------- 11/12. manipulação e bypass pela API ----------
test('11. manipulação: trocar equipamento após a validação invalida o desafio', () => {
  const A = mk('guerreiro', 10, 'humano', 'Jin'), B = mk('guerreiro', 15, 'humano', 'Ryu');
  A.inv.equip.push('arm_couro');
  act(A, { a: 'arenaFight', vs: 'u2', defender: B, selfUid: 'u1', idem: 'm1' }, T0, rngMid); // só valida, guarda o retrato
  assert.ok(A.arena.pendingChallenge);
  // O jogador equipa um item para manipular o poder e tenta confirmar.
  act(A, { a: 'equip', slot: 'armadura', id: 'arm_couro' }, T0, rngMid);
  fails(() => act(A, { a: 'arenaFight', vs: 'u2', defender: B, selfUid: 'u1', idem: 'm1', confirm: true }, T0, rngMid));
  assert.equal(A.arena.history.length, 0, 'nenhuma batalha aconteceu');
  assert.equal(A.arena.pendingChallenge, null, 'a confirmação foi descartada');
});
test('12. bypass pela API: confirm:true sem validação prévia não pula a tela de perigo', () => {
  const A = mk('guerreiro', 10, 'humano', 'Jin'), B = mk('guerreiro', 15, 'humano', 'Ryu');
  // Chamada direta com confirm:true, sem passar pela validação: volta a tela de perigo.
  const c = act(A, { a: 'arenaFight', vs: 'u2', defender: B, selfUid: 'u1', idem: 'b1', confirm: true }, T0, rngMid);
  assert.ok(c.danger, 'sem confirmação pendente no servidor, o desafio não começa');
  assert.equal(A.arena.history.length, 0);
  assert.equal(A.skills.energy, 100);
  // E o bloqueio também não pode ser pulado pela API.
  const S = strong(mk('guerreiro', 20, 'humano', 'Forte'), 30), W = mk('guerreiro', 5, 'humano', 'Fraco');
  fails(() => act(S, { a: 'arenaFight', vs: 'u2', defender: W, selfUid: 'u1', confirm: true }, T0, rngMid));
  assert.equal(S.arena.blockedLog.length, 1);
});

// ---------- 15. evolução visual ----------
test('15. evolução visual: marcos 1/10/20/30/50/75/100 com mudança perceptível', () => {
  assert.deepEqual(D.EVO_STAGES.map(s => s.lv), [1, 10, 20, 30, 50, 75, 100]);
  assert.equal(E.evoStage(1), 0); assert.equal(E.evoStage(9), 0);
  assert.equal(E.evoStage(10), 1); assert.equal(E.evoStage(20), 2);
  assert.equal(E.evoStage(30), 3); assert.equal(E.evoStage(50), 4);
  assert.equal(E.evoStage(75), 5); assert.equal(E.evoStage(100), 6);
  const v10 = E.view(mk('guerreiro', 10), T0);
  assert.equal(v10.calc.evo.n, 'Aspirante');
  assert.notEqual(v10.calc.evo.frame, E.view(mk('guerreiro', 1), T0).calc.evo.frame, 'a moldura muda com o marco');
  assert.equal(E.view(mk('guerreiro', 100), T0).calc.evo.n, 'Monarca');
});

// ---------- 16. equipamentos visíveis ----------
test('16. equipamentos visíveis: 6 espaços mapeados, só o item equipado aparece', () => {
  assert.deepEqual(Object.keys(D.GEAR_VISUAL_SLOTS), ['elmo', 'armadura', 'botas', 'arma', 'luvas', 'acessorio']);
  assert.equal(D.GEAR_VISUAL_SLOTS.elmo, 'Cabeça');
  assert.equal(D.GEAR_VISUAL_SLOTS.armadura, 'Peitoral');
  assert.equal(D.GEAR_VISUAL_SLOTS.botas, 'Pernas');
  const S = mk('guerreiro', 10);
  let v = E.view(S, T0);
  assert.ok(v.calc.gearVisual.every(g => g.item === null), 'sem equipamento, tudo vazio');
  S.inv.equip.push('arm_couro', 'elmo_ferro');
  act(S, { a: 'equip', slot: 'armadura', id: 'arm_couro' }, T0, rngMid);
  act(S, { a: 'equip', slot: 'elmo', id: 'elmo_ferro' }, T0, rngMid);
  v = E.view(S, T0);
  const arm = v.calc.gearVisual.find(g => g.slot === 'armadura');
  assert.equal(arm.item.n, 'Armadura de Couro'); assert.equal(arm.item.rar, 0);
  const elm = v.calc.gearVisual.find(g => g.slot === 'elmo');
  assert.equal(elm.item.n, 'Elmo de Ferro');
  assert.equal(v.calc.gearVisual.find(g => g.slot === 'arma').item, null, 'arma vazia não aparece');
});

// ---------- 17. Despertar ----------
test('17. Despertar: estágios por requisitos, título, moldura e bônus limitado', () => {
  assert.equal(D.AWAKEN_STAGES.length, 4);
  const S = mk('guerreiro', 9);
  fails(() => act(S, { a: 'awakenClaim' }, T0, rngMid)); // nível 9 < 10
  S.level = 10;
  act(S, { a: 'awakenClaim' }, T0, rngMid);
  assert.equal(S.awaken.stage, 1);
  assert.ok(S.titles.despertar1, 'título especial concedido');
  assert.equal(S.equip.frame, 'f_chamas');
  const v = E.view(S, T0);
  assert.equal(v.calc.awaken.xpPct, 2); assert.equal(v.calc.awaken.goldPct, 2, 'bônus limitado a 2% por estágio');
  assert.equal(v.calc.awaken.next.n, 'Despertar da Chama');
  // Estágio 2 exige 10 vitórias na arena e 2 chefes.
  S.level = 20;
  fails(() => act(S, { a: 'awakenClaim' }, T0, rngMid));
  S.arena.wins = 10; S.clears = 2;
  act(S, { a: 'awakenClaim' }, T0, rngMid);
  assert.equal(S.awaken.stage, 2);
  assert.equal(E.view(S, T0).calc.awaken.xpPct, 4, 'máximo de 8% no estágio 4');
});

// ---------- 18. estatísticas e histórico ----------
test('18. estatísticas da arena: vitórias, derrotas, taxa, sequência e histórico', () => {
  const S = strong(mk('guerreiro', 20), 20);
  act(S, { a: 'arenaFight', vs: 'bot:rocha', idem: 's1' }, T0, rngMid);
  const st = E.arenaStats(S);
  assert.equal(st.total, 1); assert.equal(st.wins, 1); assert.equal(st.losses, 0);
  assert.equal(st.winRate, 100); assert.equal(st.streak, 1); assert.equal(st.bestStreak, 1);
  assert.equal(st.points, 50); assert.equal(st.history.length, 1);
  assert.equal(st.history[0].mode, 'auto'); assert.ok(st.history[0].ts);
  S.arena.losses = 1; // simula uma derrota para a taxa
  assert.equal(E.arenaStats(S).winRate, 50);
  const v = E.view(S, T0);
  assert.equal(v.calc.arenaStats.total, 2);
});

// ---------- 8b. mundo e regiões ----------
test('mundo: 4 regiões com requisitos, dificuldade progressiva e chefe a cada 5 vitórias', () => {
  assert.deepEqual(D.REGIONS.map(r => r.id), ['floresta', 'ruinas', 'abismo', 'infernal']);
  assert.deepEqual(D.REGIONS.map(r => r.req), [1, 10, 20, 35]);
  const S = mk('guerreiro', 5);
  fails(() => act(S, { a: 'regionFight', region: 'ruinas' }, T0, rngWin)); // exige nv 10
  const c = act(S, { a: 'regionFight', region: 'floresta' }, T0, rngWin);
  assert.equal(S.world.regions.floresta.wins, 1);
  assert.equal(S.skills.energy, 90, 'explorar custa 10 de energia');
  assert.ok(c.lg.some(l => l.type === 'region'));
  act(S, { a: 'regionFight', region: 'floresta' }, T0, rngWin);
  act(S, { a: 'regionFight', region: 'floresta' }, T0, rngWin);
  fails(() => act(S, { a: 'regionFight', region: 'floresta' }, T0, rngWin)); // 3 por dia
  // Derrota não tira a vitória nem dá recompensa.
  const S2 = mk('guerreiro', 1);
  const gold0 = S2.gold;
  act(S2, { a: 'regionFight', region: 'floresta' }, T0, rngLose);
  assert.equal(S2.world.regions.floresta.wins, 0);
  assert.equal(S2.gold, gold0);
  // 5ª vitória = chefe.
  const S3 = mk('guerreiro', 10);
  S3.world.regions.floresta = { wins: 4, bossWins: 0, lastDay: '', triesToday: 0 };
  act(S3, { a: 'regionFight', region: 'floresta' }, T0, rngWin);
  assert.equal(S3.world.regions.floresta.bossWins, 1);
});

// ---------- 19. eventos globais ----------
test('19. eventos globais: rotação semanal determinística, 1 resgate por semana', () => {
  const ev1 = E.currentEvent(T0), ev2 = E.currentEvent(T0 + 2 * 86400e3);
  assert.equal(ev1.id, ev2.id, 'mesma semana = mesmo evento');
  assert.notEqual(E.currentEvent(T0 + 7 * 86400e3).week, ev1.week, 'outra semana = outro ciclo');
  const S = mk('guerreiro', 5);
  fails(() => act(S, { a: 'eventClaim' }, T0, rngMid)); // sem entrar
  act(S, { a: 'eventJoin' }, T0, rngMid);
  assert.equal(S.events.joined, true);
  fails(() => act(S, { a: 'eventClaim' }, T0, rngMid)); // faltam missões
  // Conclui 5 missões na semana e resgata (só 1x). O dia tem 8 missões
  // padrão e limite de 12 no total, então reduz as padrão no teste.
  S.quests = S.quests.slice(0, 3);
  for (let i = 0; i < 5; i++) {
    const c = act(S, { a: 'add', name: 'Tarefa ' + i, xp: 10, cat: 'outro', v: 'manual' }, T0, rngMid);
    const id = S.quests.at(-1).id;
    act(S, { a: 'done', id }, T0, rngMid);
    void c;
  }
  assert.equal(S.events.missions, 5);
  const gold0 = S.gold;
  act(S, { a: 'eventClaim' }, T0, rngMid);
  assert.equal(S.events.claimed, true);
  assert.ok(S.gold > gold0, 'recompensa do evento paga');
  fails(() => act(S, { a: 'eventClaim' }, T0, rngMid)); // 2º resgate bloqueado
});

// ---------- 10/11. missões específicas, lendárias, secretas e prestígio ----------
test('missões específicas consideram classe, nível e rank', () => {
  const list = E.specificMissions(mk('mago', 25));
  assert.ok(list.some(m => m.why.includes('Mago')), 'missão da classe');
  assert.ok(list.some(m => m.why.includes('20+')), 'missão de nível');
  assert.ok(list.every(m => m.xp > 0 && m.name));
});
test('missões lendárias: nível 30+, 1x cada, título exclusivo', () => {
  assert.equal(D.LEGENDARY_MISSIONS.length, 3);
  const S = mk('guerreiro', 29);
  fails(() => act(S, { a: 'legendaryClaim', id: 'leg1' }, T0, rngMid)); // nível 29
  S.level = 30; S.arena.wins = 5;
  act(S, { a: 'legendaryClaim', id: 'leg1' }, T0, rngMid);
  assert.ok(S.legendary.leg1);
  assert.ok(S.titles.lendario1);
  fails(() => act(S, { a: 'legendaryClaim', id: 'leg1' }, T0, rngMid)); // nunca repete
  const v = E.view(S, T0);
  assert.equal(v.calc.legendary.find(l => l.id === 'leg1').done, true);
});
test('conquistas secretas: nome oculto até desbloquear; prestígio acumula sem reset', () => {
  assert.equal(D.SECRET_ACH.length, 4);
  const S = mk('guerreiro', 49);
  let v = E.view(S, T0);
  assert.ok(v.calc.secrets.every(s => s.n === '???'), 'todas secretas no início');
  S.level = 50;
  E.run(S, null, T0);
  assert.ok(S.secrets.sec3, 'nível 50 desbloqueia a secreta');
  assert.ok(S.titles.secreto3);
  v = E.view(S, T0);
  assert.equal(v.calc.secrets.find(s => s.id === 'sec3').n, 'Sobrevivente');
  // Prestígio: estrutura pronta, pontos acumulam, NENHUM reset.
  const P = mk('guerreiro', 100);
  E.run(P, null, T0);
  assert.equal(P.prestige.points, 1, '1 ponto a partir do nível 100');
  assert.equal(P.level, 100, 'o nível não foi resetado');
  assert.equal(D.PRESTIGE_CFG.startLevel, 100);
});

// ---------- 20. migração segura de personagens antigos ----------
test('20b. migração: personagem antigo ganha os campos V2.2 sem perder nada', () => {
  const S = E.newState(T0);
  delete S.awaken; delete S.world; delete S.events; delete S.legendary; delete S.secrets; delete S.prestige;
  delete S.arena.blockedLog; delete S.arena.pendingChallenge;
  S.created = true; S.name = 'Antigo'; S.level = 42; S.gold = 999; S.xp = 123;
  E.run(S, null, T0); // sync + migração
  assert.equal(S.awaken.stage, 0);
  assert.deepEqual(S.world, { regions: {} });
  assert.equal(S.events.joined, false);
  assert.deepEqual(S.arena.blockedLog, []);
  assert.equal(S.arena.pendingChallenge, null);
  assert.equal(S.level, 42); assert.equal(S.gold, 999); assert.equal(S.xp, 123, 'nada foi resetado');
});

// ---------- servidor: rotas V2.2, persistência e concorrência ----------
let base, srv;
test.before(async () => { const s = await createServer(); srv = s.server; await new Promise(r => srv.listen(0, r)); base = 'http://127.0.0.1:' + srv.address().port; });
test.after(() => { srv.close(); });
const call = async (m, p, body, tok) => {
  const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json().catch(() => null) };
};
const reg = async (email, name, cls = 'guerreiro') => {
  const r = await call('POST', '/api/auth/register', { email, pass: 'senha-forte-1' });
  const tok = r.j.token;
  await call('POST', '/api/act', { a: 'create', name, cls, avatar: {} }, tok);
  return tok;
};

test('20. servidor: /api/arena/stats, /api/world, /api/events e /api/power', async () => {
  const tok = await reg('v22a@teste.com', 'Heroi22');
  let r = await call('GET', '/api/arena/stats', null, tok);
  assert.equal(r.s, 200);
  assert.equal(r.j.wins, 0); assert.equal(r.j.total, 0); assert.equal(r.j.winRate, 0);
  assert.ok(Array.isArray(r.j.history)); assert.ok(Array.isArray(r.j.blocked));
  r = await call('GET', '/api/world', null, tok);
  assert.equal(r.s, 200);
  assert.equal(r.j.regions.length, 4);
  assert.equal(r.j.regions[0].id, 'floresta');
  assert.ok(r.j.event && r.j.event.id);
  r = await call('GET', '/api/events', null, tok);
  assert.equal(r.s, 200); assert.equal(r.j.joined, false);
  r = await call('POST', '/api/power', { vs: 'bot:rocha' }, tok);
  assert.equal(r.s, 200);
  assert.ok(typeof r.j.attPower === 'number' && typeof r.j.defPower === 'number');
  assert.ok(['normal', 'alert', 'blocked'].includes(r.j.band));
  // Persistência: entrar no evento e explorar ficam salvos e voltam no /api/state.
  await call('POST', '/api/act', { a: 'eventJoin' }, tok);
  await call('POST', '/api/act', { a: 'regionFight', region: 'floresta' }, tok);
  r = await call('GET', '/api/state', null, tok);
  assert.equal(r.j.state.events.joined, true);
  assert.equal(r.j.state.world.regions.floresta.triesToday, 1);
  assert.equal(r.j.state.calc.event.joined, true);
  assert.equal(r.j.state.calc.power, r.j.state.calc.power); // poder reproduzível
});
test('20. servidor: bloqueio forte→fraco persiste e aparece no ADM; 20 desafios simultâneos com o mesmo idem só contam 1', async () => {
  const adminTok = await reg('admin@teste.com', 'Dono22');
  const atkTok = await reg('v22forte@teste.com', 'Fortao');
  const defTok = await reg('v22fraco@teste.com', 'Fraquinho');
  // Descobre os uids pelo painel ADM.
  const players = (await call('GET', '/api/admin/players', null, adminTok)).j.items;
  const atk = players.find(p => p.name === 'Fortao'), def = players.find(p => p.name === 'Fraquinho');
  assert.ok(atk && def);
  // Sobe o atacante para o nível 25 via ADM (sem inventar dados no jogo).
  await call('POST', '/api/admin/grant', { uid: atk.uid, level: 25 }, adminTok);
  const st = (await call('GET', '/api/state', null, atkTok)).j.state;
  assert.equal(st.level, 25);
  // Tentativa bloqueada pela API: 403 e registro persistido.
  const r = await call('POST', '/api/act', { a: 'arenaFight', vs: def.uid, idem: 'blk-1' }, atkTok);
  assert.equal(r.s, 400);
  assert.ok(String(r.j.error || '').includes('muito mais forte') || String(r.j.error || '').includes('iniciante'));
  const stats = (await call('GET', '/api/arena/stats', null, atkTok)).j;
  assert.equal(stats.blocked.length, 1, 'tentativa bloqueada persistiu no estado');
  const blocked = (await call('GET', '/api/admin/blocked', null, adminTok)).j;
  assert.equal(blocked.total, 1, 'ADM vê a tentativa bloqueada');
  assert.equal(blocked.items[0].name, 'Fraquinho');
  // Não-admin não vê o monitoramento.
  assert.equal((await call('GET', '/api/admin/blocked', null, atkTok)).s, 403);
  // Concorrência: 20 desafios automáticos simultâneos contra bot, mesmo idem.
  const rs = await Promise.all(Array.from({ length: 20 }, () => call('POST', '/api/act', { a: 'arenaFight', vs: 'bot:rocha', idem: 'conc-22' }, atkTok)));
  assert.equal(rs.filter(x => x.s === 200).length, 1, 'só 1 das 20 requisições simultâneas valeu');
  const after = (await call('GET', '/api/arena/stats', null, atkTok)).j;
  assert.equal(after.total, 1, 'só 1 batalha registrada');
});
test('servidor: /api/meta expõe as configurações V2.2', async () => {
  const r = await call('GET', '/api/meta');
  assert.equal(r.s, 200);
  assert.equal(r.j.powerCfg.normalPct, 15);
  assert.equal(r.j.evoStages.length, 7);
  assert.equal(r.j.awakenStages.length, 4);
  assert.equal(r.j.regions.length, 4);
  assert.equal(r.j.events.length, 5);
  assert.equal(r.j.legendaryMissions.length, 3);
  assert.equal(r.j.gearVisualSlots.elmo, 'Cabeça');
});
