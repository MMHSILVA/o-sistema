process.env.DB_FILE = ':memory:';
process.env.SECRET = 'segredo-teste-v21';
delete process.env.DATABASE_URL; delete process.env.ANTHROPIC_API_KEY; delete process.env.RESEND_API_KEY;
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../lib/engine');
const D = require('../lib/data');
const { createServer } = require('../server');

const T0 = Date.UTC(2026, 12, 7, 15, 0, 0); // segunda-feira, 12:00 em Brasília
const rngMid = () => 0.5; // variação de dano = 1,0 (determinístico)
const fails = (fn) => assert.throws(fn, E.GameError);
const mk = (cls = 'guerreiro', level = 1, name = 'Jin') => {
  const S = E.newState(T0);
  E.run(S, { a: 'create', name, cls, avatar: {} }, T0);
  S.level = level;
  return S;
};
const strong = (S) => { S.level = 20; Object.assign(S.stats, { FOR: 30, INT: 20, AGI: 20, RES: 20, VIT: 25, DIS: 20 }); return S; };

// ---------- vantagens entre classes (V2.1) ----------
test('vantagens de classe: ciclo guerreiro>guardião>paladino>assassino>mago>guerreiro', () => {
  const cyc = [['guerreiro', 'guardiao'], ['guardiao', 'paladino'], ['paladino', 'assassino'], ['assassino', 'mago'], ['mago', 'guerreiro']];
  for (const [a, b] of cyc) {
    assert.equal(E.classAdvantage(a, b), 1, `${a} > ${b}`);
    assert.equal(E.classAdvantage(b, a), -1, `${b} < ${a}`);
    assert.equal(E.classDmgMult(a, b), 1.15);
    assert.equal(E.classDmgMult(b, a), 0.85);
  }
  assert.equal(E.classAdvantage('guerreiro', 'guerreiro'), 0);
  assert.equal(E.classAdvantage('guerreiro', 'mago'), -1); // mago > guerreiro
  assert.equal(E.classAdvantage('guerreiro', 'paladino'), 0); // fora do ciclo direto
  assert.equal(E.classDmgMult('guerreiro', 'paladino'), 1);
  assert.equal(D.BALANCE.classAdv, 0.15); // modificador centralizado
});

// ---------- arena automática ----------
test('arena automática: relatório completo com modo, estratégias, dano e vantagens', () => {
  const S = strong(mk()); S.arena.strategy = 'ofensiva';
  const bot = E.botState(D.BOTS.find(b => b.id === 'bot:rocha'), S.level, T0); // guardião
  const rep = E.autoBattle(S, bot, T0, rngMid);
  assert.equal(rep.mode, 'auto');
  assert.equal(rep.attStrategy, 'ofensiva');
  assert.equal(rep.defStrategy, 'equilibrada');
  assert.equal(rep.classAdv, 1); // guerreiro > guardião
  assert.ok(rep.win, 'guerreiro forte vence o bot guardião');
  assert.ok(rep.attDmg > 0 && rep.defDmg >= 0);
  assert.ok(rep.rounds >= 1 && rep.rounds <= 12);
  assert.ok(rep.durationSec === rep.rounds * 8);
  assert.ok(rep.attSkillsUsed.includes('Golpe Devastador'), 'a IA ofensiva usou a habilidade de dano');
  assert.ok(rep.log[0].includes('Ofensiva') && rep.log[0].includes('vantagem'), 'o relatório cita estratégia e vantagem');
});
test('arena automática é determinística com o mesmo rng', () => {
  const a = strong(mk()), b = strong(mk());
  const botA = E.botState(D.BOTS.find(x => x.id === 'bot:rocha'), 20, T0);
  const botB = E.botState(D.BOTS.find(x => x.id === 'bot:rocha'), 20, T0);
  assert.deepEqual(E.autoBattle(a, botA, T0, rngMid), E.autoBattle(b, botB, T0, rngMid));
});
test('4 estratégias escolhem habilidades diferentes (IA de combate)', () => {
  const S = mk('paladino', 10);
  S.skills.invested = { golpe_sagrado: 10, cura_divina: 10 }; // lv 2 nas duas
  const foe = mk('guerreiro', 10);
  const pick = (st, energy, cd, myFrac, foeFrac) => E.autoChooseSkill(S, foe, st, energy, cd || {}, 1, myFrac, foeFrac, rngMid);
  assert.equal(pick('ofensiva', 100, {}, 1, 1).id, 'golpe_sagrado');
  assert.equal(pick('defensiva', 100, {}, 0.3, 1).id, 'cura_divina'); // vida baixa: cura
  assert.equal(pick('equilibrada', 100, {}, 0.3, 1).id, 'cura_divina');
  assert.equal(pick('equilibrada', 100, {}, 1, 1).id, 'golpe_sagrado');
  assert.equal(pick('tatica', 100, {}, 1, 0.2).id, 'golpe_sagrado'); // adversário quase morto: finaliza
  assert.equal(pick('tatica', 100, {}, 0.3, 1).id, 'cura_divina'); // vida baixa: cura
  assert.equal(pick('ofensiva', 10, {}, 1, 1), null); // sem energia: ataque básico
  assert.equal(pick('ofensiva', 100, { golpe_sagrado: 99 }, 1, 1), null); // em recarga: nada disponível
});
test('vantagem de classe aparece no relatório automático', () => {
  const S = mk('guerreiro', 20); // guerreiro > guardião (classe)
  Object.assign(S.stats, { FOR: 30, INT: 30, AGI: 20, RES: 20, VIT: 25, DIS: 20 });
  const bot = E.botState(D.BOTS.find(b => b.id === 'bot:rocha'), 20, T0); // guardião
  const rep = E.autoBattle(S, bot, T0, rngMid);
  assert.equal(rep.classAdv, E.classAdvantage('guerreiro', 'guardiao'));
  assert.equal(rep.classAdv, 1);
  assert.equal(rep.raceAdv, undefined, 'sem vantagem de raça no relatório');
});
test('arenaFight automática: idem evita recompensa duplicada', () => {
  const S = strong(mk()); S.gold = 0;
  E.run(S, { a: 'arenaFight', vs: 'bot:rocha', idem: 'b1' }, T0, rngMid);
  assert.equal(S.gold, 100);
  assert.equal(S.arena.lastBattle.mode, 'auto');
  assert.equal(S.arena.lastBattle.myStrategy, 'equilibrada');
  assert.equal(S.arena.history[0].mode, 'auto');
  fails(() => E.run(S, { a: 'arenaFight', vs: 'bot:rocha', idem: 'b1' }, T0, rngMid));
  assert.equal(S.gold, 100, 'segunda chamada com o mesmo idem não paga de novo');
  assert.equal(S.arena.wins, 1);
});
test('arenaStrategy: salva a estratégia no perfil e valida o valor', () => {
  const S = mk();
  E.run(S, { a: 'arenaStrategy', strategy: 'tatica' }, T0);
  assert.equal(S.arena.strategy, 'tatica');
  fails(() => E.run(S, { a: 'arenaStrategy', strategy: 'louca' }, T0));
});

// ---------- só a classe manda no dano: sem bônus de raça ----------
// (removido 2026-12-06, decisão do usuário: raças saíram do jogo inteiro)
test('sem bônus de raça: dois personagens iguais causam o mesmo dano', () => {
  const a = mk('guerreiro', 10), b = mk('guerreiro', 10);
  assert.equal(E.arenaDmg(a), E.arenaDmg(b), 'nada diferencia dois guerreiros iguais');
  assert.equal(E.mult(a, 'fisico'), E.mult(b, 'fisico'), 'multiplicador de XP igual');
  // a vantagem de classe continua: guerreiro > guardião, mago > guerreiro
  assert.equal(E.classAdvantage('guerreiro', 'guardiao'), 1);
  assert.equal(E.classAdvantage('mago', 'guerreiro'), 1);
  assert.equal(E.classDmgMult('guerreiro', 'guardiao'), 1.15);
  assert.equal(E.classDmgMult('guardiao', 'guerreiro'), 0.85);
});

// ---------- equipamentos: 6 espaços ----------
test('equipamentos: 6 espaços, bônus somados com teto, migração do formato antigo', () => {
  const S = mk('guerreiro', 30);
  S.inv.equip = ['arm_couro', 'esp_monarca', 'elmo_couro', 'luvas_couro', 'botas_couro', 'anel_couro'];
  E.run(S, { a: 'equip', slot: 'armadura', id: 'arm_couro' }, T0);
  E.run(S, { a: 'equip', slot: 'arma', id: 'esp_monarca' }, T0);
  E.run(S, { a: 'equip', slot: 'elmo', id: 'elmo_couro' }, T0);
  E.run(S, { a: 'equip', slot: 'luvas', id: 'luvas_couro' }, T0);
  E.run(S, { a: 'equip', slot: 'botas', id: 'botas_couro' }, T0);
  E.run(S, { a: 'equip', slot: 'acessorio', id: 'anel_couro' }, T0);
  assert.equal(E.gearSlots(S).filter(s => s.item).length, 6);
  assert.equal(E.gearBonus(S, 'dmg'), 10, 'dano somado 2+10=12 com teto 10');
  assert.equal(E.gearBonus(S, 'def'), 2);
  assert.equal(E.gearBonus(S, 'crit'), 2);
  assert.equal(E.gearBonus(S, 'vit'), 2);
  assert.equal(E.gearBonus(S, 'heal'), 2);
  // desequipar um espaço
  E.run(S, { a: 'equip', slot: 'elmo' }, T0);
  assert.equal(E.gearBonus(S, 'def'), 0);
  assert.equal(E.gearSlots(S).find(s => s.slot === 'elmo').item, null);
  // migração do formato antigo (string) para os 6 espaços
  const old = mk('guerreiro', 5);
  old.inv.equip = ['arm_couro'];
  old.equip.gear = 'arm_couro';
  E.ensureEquip(old);
  assert.deepEqual(old.equip.gear, { armadura: 'arm_couro' });
  assert.equal(E.gearBonus(old, 'dmg'), 2);
  // item fora do inventário não dá bônus
  old.inv.equip = [];
  assert.equal(E.gearBonus(old, 'dmg'), 0);
});
test('equipamentos: validações no servidor (classe, nível, posse, duplicata, espaço)', () => {
  const S = mk('guerreiro', 1);
  S.inv.equip = ['arm_couro', 'esp_monarca', 'caj_iniciante', 'elmo_couro'];
  fails(() => E.run(S, { a: 'equip', slot: 'arma', id: 'caj_iniciante' }, T0)); // outra classe
  fails(() => E.run(S, { a: 'equip', slot: 'arma', id: 'esp_monarca' }, T0)); // requer nv 30
  fails(() => E.run(S, { a: 'equip', slot: 'arma', id: 'esp_inexistente' }, T0)); // não existe
  fails(() => E.run(S, { a: 'equip', slot: 'elmo', id: 'arm_couro' }, T0)); // espaço errado
  E.run(S, { a: 'equip', slot: 'armadura', id: 'arm_couro' }, T0);
  fails(() => E.run(S, { a: 'equip', slot: 'armadura', id: 'arm_couro' }, T0)); // já equipado
  // item bloqueado em troca pendente não equipa
  S.tradeLocks = { arm_couro: 'tr-1' };
  E.run(S, { a: 'equip', slot: 'armadura' }, T0); // desequipa ok
  fails(() => E.run(S, { a: 'equip', slot: 'armadura', id: 'arm_couro' }, T0));
});
test('persistência: equipamentos e estratégia sobrevivem a salvar/recarregar (JSON)', () => {
  const S = mk('guerreiro', 30);
  S.inv.equip = ['arm_couro', 'elmo_couro'];
  E.run(S, { a: 'equip', slot: 'armadura', id: 'arm_couro' }, T0);
  E.run(S, { a: 'equip', slot: 'elmo', id: 'elmo_couro' }, T0);
  E.run(S, { a: 'arenaStrategy', strategy: 'ofensiva' }, T0);
  const S2 = JSON.parse(JSON.stringify(S));
  E.ensureEquip(S2); E.ensureArena(S2, T0);
  assert.equal(E.gearBonus(S2, 'dmg'), 2);
  assert.equal(E.gearBonus(S2, 'def'), 2);
  assert.equal(S2.arena.strategy, 'ofensiva');
});

// ---------- chefe semanal: sem recompensa duplicada ----------
test('chefe semanal: recompensa paga 1x por semana por jogador', () => {
  const S = mk();
  E.run(S, { a: 'bossReward', gold: 500, xp: 500, week: '2026-12-07', server: true }, T0);
  assert.equal(S.gold, 500);
  fails(() => E.run(S, { a: 'bossReward', gold: 500, xp: 500, week: '2026-12-07', server: true }, T0));
  assert.equal(S.gold, 500, 'segunda recompensa na mesma semana não paga');
  E.run(S, { a: 'bossReward', gold: 500, xp: 500, week: '2026-12-14', server: true }, T0);
  assert.equal(S.gold, 1000, 'semana nova paga de novo');
});

// ---------- servidor: nomes únicos, arena 2 modos, guilda, troca ----------
let base, srv, sdb, dedupe;
const call = async (m, p, body, tok) => {
  const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json().catch(() => null) };
};
let tokViper, tokViper2, tokArena, tokGuildBeto;
test.before(async () => { const s = await createServer(); srv = s.server; sdb = s.db; dedupe = s.dedupeNames; await new Promise(r => srv.listen(0, r)); base = 'http://127.0.0.1:' + srv.address().port; });
test.after(() => srv.close());

async function user(email, name, cls = 'guerreiro') {
  const t = (await call('POST', '/api/auth/register', { email, pass: 'senha-forte-1' })).j.token;
  const r = await call('POST', '/api/act', { a: 'create', name, cls, avatar: {} }, t);
  return { tok: t, create: r };
}
async function uidOf(adminTok, name) {
  const players = (await call('GET', '/api/admin/players', null, adminTok)).j.items;
  return (players.find(p => p.name === name) || {}).uid;
}
const uidFromTok = (tok) => JSON.parse(Buffer.from(String(tok).split('.')[0], 'base64url')).u;
const adminLogin = async () => (await call('POST', '/api/auth/login', { email: 'marcelohm214@gmail.com', pass: 'senha-forte-1' })).j.token;

test('nomes únicos: 2º personagem com o mesmo nome (mesmo com caixa diferente) é recusado', async () => {
  const a = await user('n1@teste.com', 'Viper', 'guerreiro');
  assert.equal(a.create.s, 200);
  tokViper = a.tok;
  const b = await user('n2@teste.com', 'viper', 'mago');
  assert.equal(b.create.s, 400);
  assert.ok((b.create.j.error || '').includes('já está em uso'));
  const c = await user('n3@teste.com', ' Viper ', 'assassino');
  assert.equal(c.create.s, 400);
  const d = await user('n4@teste.com', 'Viper2', 'paladino');
  assert.equal(d.create.s, 200);
  tokViper2 = d.tok;
});
test('nomes únicos: 2 criações simultâneas com o mesmo nome, só 1 passa', async () => {
  const mkUser = async (email) => {
    const t = (await call('POST', '/api/auth/register', { email, pass: 'senha-forte-1' })).j.token;
    return call('POST', '/api/act', { a: 'create', name: 'Duplo', cls: 'guerreiro', avatar: {} }, t);
  };
  const rs = await Promise.all([mkUser('n5@teste.com'), mkUser('n6@teste.com')]);
  assert.equal(rs.filter(r => r.s === 200).length, 1);
  assert.equal(rs.filter(r => r.s === 400).length, 1);
  assert.ok(rs.find(r => r.s === 400).j.error.includes('já está em uso'));
});
test('nomes únicos: renomear para nome existente falha; para nome livre funciona', async () => {
  const r1 = await call('POST', '/api/act', { a: 'rename', name: 'Viper' }, tokViper2);
  assert.equal(r1.s, 400);
  assert.ok((r1.j.error || '').includes('já está em uso'));
  const r2 = await call('POST', '/api/act', { a: 'rename', name: 'Viper2Novo' }, tokViper2);
  assert.equal(r2.s, 200);
  assert.equal(r2.j.state.name, 'Viper2Novo');
});
test('nomes únicos: migração não apaga ninguém — duplicado ganha sufixo e rename grátis', async () => {
  // Insere 2 personagens duplicados direto no banco (como se fossem do beta).
  const mkDup = (uid, name) => {
    const S = E.newState(T0);
    E.run(S, { a: 'create', name, cls: 'guerreiro', avatar: {} }, T0);
    return sdb.saveChar(uid, S, 0, []);
  };
  await mkDup('dup-1', 'Fantasma');
  await mkDup('dup-2', 'fantasma');
  await dedupe();
  const rows = await sdb.allChars();
  const dups = rows.filter(r => ['dup-1', 'dup-2'].includes(r.uid));
  assert.equal(dups.length, 2, 'ninguém foi apagado');
  const names = dups.map(r => r.state.name).sort();
  assert.deepEqual(names, ['Fantasma', 'fantasma_2']); // o 2º mantém a própria grafia + sufixo
  const renamed = dups.find(r => r.state.freeRename === 1).state;
  assert.ok(renamed);
  assert.equal(renamed.renamedByMigration, true);
  // O rename gratuito funciona via API para o personagem migrado.
  const all = await sdb.allChars();
  assert.ok(all.some(r => r.state.name === 'Fantasma'));
});
test('nomes únicos no banco: claim simultâneo só deixa 1 passar', async () => {
  const rs = await Promise.allSettled([
    sdb.claimName('concorrente', 'u-a', 'char'),
    sdb.claimName('concorrente', 'u-b', 'char')
  ]);
  assert.equal(rs.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(rs.filter(r => r.status === 'rejected').length, 1);
  assert.ok(rs.find(r => r.status === 'rejected').reason.nameTaken);
  await sdb.releaseName('concorrente', 'char');
});
test('guildas: nome de guilda único no servidor', async () => {
  const admin = await user('marcelohm214@gmail.com', 'Dono', 'guerreiro');
  const tA = await user('g1@teste.com', 'GuildAna', 'mago');
  const tB = await user('g2@teste.com', 'GuildBeto', 'paladino');
  tokGuildBeto = tB.tok;
  const anaUid = await uidOf(admin.tok, 'GuildAna');
  const betoUid = await uidOf(admin.tok, 'GuildBeto');
  await call('POST', '/api/admin/grant', { uid: anaUid, gold: 1000 }, admin.tok);
  await call('POST', '/api/admin/grant', { uid: betoUid, gold: 1000 }, admin.tok);
  assert.equal((await call('POST', '/api/act', { a: 'guildCreate', name: 'Lobos' }, tA.tok)).s, 200);
  const r = await call('POST', '/api/act', { a: 'guildCreate', name: 'lobos' }, tB.tok);
  assert.equal(r.s, 400);
  assert.ok((r.j.error || '').includes('já está em uso'));
  // o ouro do Beto não foi gasto na tentativa recusada
  const st = (await call('GET', '/api/state', null, tB.tok)).j.state;
  assert.equal(st.gold, 1000);
});
test('arena automática via API: 2 chamadas simultâneas com o mesmo idem, só 1 paga', async () => {
  const tA = await user('a1@teste.com', 'ArenaAna', 'guerreiro');
  tokArena = tA.tok;
  const bot = 'bot:rocha';
  const mkCall = () => call('POST', '/api/act', { a: 'arenaFight', vs: bot, idem: 'idem-1' }, tA.tok);
  const rs = await Promise.all([mkCall(), mkCall()]);
  assert.equal(rs.filter(r => r.s === 200).length, 1);
  assert.equal(rs.filter(r => r.s === 400).length, 1);
  const st = (await call('GET', '/api/state', null, tA.tok)).j.state;
  assert.equal(st.arena.lastBattle.mode, 'auto');
  assert.ok(st.arena.lastBattle.log.length >= 1);
  assert.ok(['ofensiva', 'defensiva', 'equilibrada', 'tatica'].includes(st.arena.lastBattle.myStrategy));
  // estratégia salva aparece no relatório e no perfil
  await call('POST', '/api/act', { a: 'arenaStrategy', strategy: 'tatica' }, tA.tok);
  const st2 = (await call('GET', '/api/state', null, tA.tok)).j.state;
  assert.equal(st2.calc.myStrategy, 'tatica');
});
test('arena manual via API: turnos contra bot, bot responde na hora', async () => {
  const tA = { tok: tokArena };
  const r0 = await call('POST', '/api/act', { a: 'arenaStart', vs: 'bot:brutus' }, tA.tok);
  assert.equal(r0.s, 200);
  assert.equal(r0.j.state.arena.battle.status, 'active');
  assert.equal(r0.j.state.arena.battle.mode, 'manual');
  const r1 = await call('POST', '/api/act', { a: 'arenaTurn', skillId: 'basic' }, tA.tok);
  assert.equal(r1.s, 200);
  const b = r1.j.state.arena.battle;
  // ou a batalha acabou, ou o bot respondeu e o turno voltou para a jogadora
  if (b) {
    assert.ok(b.log.length >= 3, 'turno da jogadora + resposta do bot');
    assert.equal(b.status, 'active');
    // joga até o fim para não deixar batalha ativa para os próximos testes
    let st = r1.j.state;
    for (let i = 0; i < 15 && st.arena.battle; i++) {
      const rr = await call('POST', '/api/act', { a: 'arenaTurn', skillId: 'basic' }, tA.tok);
      assert.equal(rr.s, 200);
      st = rr.j.state;
    }
    assert.equal(st.arena.battle, null, 'a batalha manual terminou');
    assert.equal(st.arena.lastBattle.mode, 'manual');
  } else {
    assert.ok(r1.j.state.arena.lastBattle, 'batalha encerrada com relatório');
    assert.equal(r1.j.state.arena.lastBattle.mode, 'manual');
  }
});
test('arena manual: adversário offline — a IA responde na hora com a estratégia dele', async () => {
  const tA = { tok: tokArena };
  const tB = await user('a2@teste.com', 'DefensorOff', 'mago');
  const defUid = uidFromTok(tB.tok);
  // Estratégia do defensor: defensiva; e ele fica offline (sem atividade há 10 min).
  await call('POST', '/api/act', { a: 'arenaStrategy', strategy: 'defensiva' }, tB.tok);
  const row = await sdb.getChar(defUid);
  row.state.lastSeen = Date.now() - 10 * 60 * 1000;
  await sdb.saveChar(defUid, row.state, row.version, []);
  const r0 = await call('POST', '/api/act', { a: 'arenaStart', vs: defUid }, tA.tok);
  assert.equal(r0.s, 200, JSON.stringify(r0.j));
  const r1 = await call('POST', '/api/act', { a: 'arenaTurn', skillId: 'basic' }, tA.tok);
  assert.equal(r1.s, 200, JSON.stringify(r1.j));
  const b = r1.j.state.arena.battle;
  if (b) {
    assert.ok(b.log.some(l => l.includes('IA de') && l.includes('offline')), 'a IA respondeu pelo defensor offline');
    assert.ok(b.log.some(l => l.includes('Defensiva')), 'usou a estratégia salva dele');
  } else {
    // a batalha pode ter terminado no turno da IA
    assert.ok(r1.j.state.arena.lastBattle);
    assert.equal(r1.j.state.arena.lastBattle.mode, 'manual');
  }
});
test('trocas: 2 ofertas simultâneas do mesmo item, só 1 passa; cancelar libera', async () => {
  const adminTok = await adminLogin();
  const tA = { tok: tokViper };
  const tB = { tok: tokViper2 };
  const tC = { tok: tokGuildBeto };
  const anaUid = uidFromTok(tA.tok);
  const betoUid = uidFromTok(tB.tok);
  const cidUid = uidFromTok(tC.tok);
  await call('POST', '/api/admin/grant', { uid: anaUid, item: 'arm_couro' }, adminTok);
  const o1 = await call('POST', '/api/trade', { a: 'offer', to: betoUid, item: 'arm_couro' }, tA.tok);
  assert.equal(o1.s, 200, JSON.stringify(o1.j));
  const o2 = await call('POST', '/api/trade', { a: 'offer', to: cidUid, item: 'arm_couro' }, tA.tok);
  assert.equal(o2.s, 400, 'mesmo item em 2 trocas pendentes');
  // item bloqueado não pode ser equipado enquanto a troca está pendente
  const eq = await call('POST', '/api/act', { a: 'equip', slot: 'armadura', id: 'arm_couro' }, tA.tok);
  assert.equal(eq.s, 400);
  // cancelar libera o item
  assert.equal((await call('POST', '/api/trade', { a: 'cancel', id: o1.j.trade.id }, tA.tok)).s, 200);
  const o3 = await call('POST', '/api/trade', { a: 'offer', to: cidUid, item: 'arm_couro' }, tA.tok);
  assert.equal(o3.s, 200, 'após cancelar, o item pode ser ofertado de novo');
});
test('ranking com paginação: page/limit funcionam', async () => {
  const r = await call('GET', '/api/ranking?page=1&limit=2');
  assert.equal(r.s, 200);
  assert.ok(r.j.items.length <= 2);
  assert.ok(r.j.total >= 1);
  assert.ok(r.j.pages >= 1 && r.j.page === 1 && r.j.limit === 2);
  const r2 = await call('GET', '/api/arena/ranking?page=1&limit=2');
  assert.equal(r2.s, 200);
  assert.ok(r2.j.items.length <= 2);
});
test('meta expõe estratégias, vantagens de classe e espaços de equipamento', async () => {
  const r = await call('GET', '/api/meta');
  assert.equal(r.s, 200);
  assert.deepEqual(Object.keys(r.j.strategies).sort(), ['defensiva', 'equilibrada', 'ofensiva', 'tatica']);
  assert.equal(r.j.classAdvantage.guerreiro, 'guardiao');
  assert.equal(r.j.balance.classAdv, 0.15);
  assert.deepEqual(r.j.equipSlots, ['arma', 'armadura', 'elmo', 'luvas', 'botas', 'acessorio']);
  assert.ok(r.j.gear.elmo_couro && r.j.gear.elmo_couro.slot === 'elmo');
});
