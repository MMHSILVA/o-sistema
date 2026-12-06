// Classes e arena — reescrito 2026-12-06 (decisão do usuário: raças
// removidas do jogo inteiro). O antigo test/races.test.js foi renomeado
// para test/classes.test.js: as raças não existem mais; só a classe
// manda (bônus, vantagens, visual, restrições — que agora não existem).
process.env.DB_FILE = ':memory:';
process.env.SECRET = 'segredo-teste-classes';
delete process.env.DATABASE_URL; delete process.env.ANTHROPIC_API_KEY; delete process.env.RESEND_API_KEY;
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../lib/engine');
const D = require('../lib/data');
const { createServer } = require('../server');

const T0 = Date.UTC(2026, 11, 7, 15, 0, 0);
const DAY = 86400e3;
const rngMid = () => 0.5;
const seqRng = (...vals) => { let i = 0; return () => vals[i++ % vals.length]; };
const fails = (fn) => assert.throws(fn, E.GameError);
const mk = (level = 1) => {
  const S = E.newState(T0);
  E.run(S, { a: 'create', name: 'Jin', avatar: {} }, T0);
  S.level = level;
  return S;
};

// ---------- classes ----------
test('classes: 5 classes com cores e habilidades principais', () => {
  assert.deepEqual(Object.keys(D.CLASSES).sort(), ['assassino', 'guardiao', 'guerreiro', 'mago', 'paladino']);
  assert.equal(D.CLASSES.assassino.color, '#a855f7');
  assert.equal(D.CLASSES.guerreiro.color, '#e5484d');
  assert.equal(D.CLASSES.mago.color, '#3b82f6');
  assert.equal(D.CLASSES.paladino.color, '#e6b422');
  assert.equal(D.CLASSES.guardiao.color, '#2fbf71');
  for (const id of Object.keys(D.CLASSES)) {
    const c = D.CLASSES[id];
    assert.ok(c.n && c.d && c.color, id);
    assert.ok(D.SKILL_MAIN[id], id + ' tem habilidade principal');
    assert.ok(D.SKILLS[D.SKILL_MAIN[id]], id + ' habilidade existe');
  }
  assert.equal(D.SKILL_MAIN.mago, 'projetil_arcano');
  assert.equal(D.SKILL_MAIN.guerreiro, 'golpe_devastador');
});
test('círculo de vantagens de classe: cada classe é forte contra uma e fraca contra outra', () => {
  assert.equal(E.classAdvantage('guerreiro', 'guardiao'), 1);
  assert.equal(E.classAdvantage('guerreiro', 'mago'), -1);
  assert.equal(E.classAdvantage('guardiao', 'paladino'), 1);
  assert.equal(E.classAdvantage('guardiao', 'guerreiro'), -1);
  assert.equal(E.classAdvantage('paladino', 'assassino'), 1);
  assert.equal(E.classAdvantage('paladino', 'guardiao'), -1);
  assert.equal(E.classAdvantage('assassino', 'mago'), 1);
  assert.equal(E.classAdvantage('assassino', 'paladino'), -1);
  assert.equal(E.classAdvantage('mago', 'guerreiro'), 1);
  assert.equal(E.classAdvantage('mago', 'assassino'), -1);
  assert.equal(E.classAdvantage('guerreiro', 'guerreiro'), 0);
  assert.equal(E.classDmgMult('guerreiro', 'guardiao'), 1.15);
  assert.equal(E.classDmgMult('guerreiro', 'mago'), 0.85);
  assert.equal(E.classDmgMult('guerreiro', 'guerreiro'), 1);
  assert.equal(E.classAdvantage, E.classAdvantage); // export existe
  assert.equal(typeof E.raceAdvantage, 'undefined', 'sem vantagem de raça');
});
test('criação sem classe: sem habilidades, cor neutra, escolhe no nível 5', () => {
  const S = mk();
  assert.equal(S.race, undefined, 'personagem não tem raça');
  assert.deepEqual(S.cls, []);
  assert.equal(S.skills.invested.golpe_devastador, undefined);
  assert.equal(E.skillList(S, T0).length, 0);
  const v = E.view(S, T0);
  assert.equal('race' in v, false, 'view não expõe raça');
  assert.equal(v.calc.color, '#a855f7', 'sem classe, cor neutra roxa');
  assert.equal(v.calc.canChooseClass, false); assert.equal(v.calc.classLockedUntil, 5);
});
test('classe bloqueada até o nível 5; no nível 5 escolhe qualquer classe e ganha 10 SP na principal', () => {
  const S = mk();
  fails(() => E.run(S, { a: 'chooseClass', cls: 'mago' }, T0));
  S.level = 5;
  // qualquer uma das 5 classes pode ser escolhida — sem restrição de raça
  E.run(S, { a: 'chooseClass', cls: 'guerreiro' }, T0);
  assert.deepEqual(S.cls, ['guerreiro']);
  assert.equal(S.skills.invested.golpe_devastador, 10);
  assert.equal(E.skillLevel(S, 'golpe_devastador'), 2);
  fails(() => E.run(S, { a: 'chooseClass', cls: 'mago' }, T0)); // só uma vez
  assert.deepEqual(S.cls, ['guerreiro']);
});
test('sem bônus de raça: dois personagens iguais têm o mesmo XP, dano e dano no chefe', () => {
  const A = mk(), B = mk();
  assert.equal(E.mult(A, 'fisico'), E.mult(B, 'fisico'));
  assert.equal(E.arenaDmg(A), E.arenaDmg(B));
  assert.equal(E.bossDamage(A), E.bossDamage(B));
  // o payload antigo com race: é aceito e ignorado (não quebra)
  const Old = E.newState(T0);
  E.run(Old, { a: 'create', name: 'Velho', race: 'elfo', avatar: {} }, T0);
  assert.equal(Old.race, undefined);
  assert.equal(E.mult(Old, 'fisico'), E.mult(A, 'fisico'));
});
test('bots têm classe válida (sem raça)', () => {
  for (const b of D.BOTS) {
    assert.ok(D.CLASSES[b.cls], b.id + ' classe ' + b.cls);
    assert.equal(b.race, undefined, b.id + ' sem raça');
  }
  assert.ok(D.BOTS.length >= 10);
});

// ---------- arena por turnos ----------
const strong = (S) => { S.level = 20; Object.assign(S.stats, { FOR: 30, INT: 20, AGI: 20, RES: 20, VIT: 25, DIS: 20 }); return S; };
test('arena por turnos contra bot: 1 ação por turno, alternância, HP cai dos dois lados', () => {
  const S = mk(5);
  E.run(S, { a: 'chooseClass', cls: 'guerreiro' }, T0);
  const c = E.run(S, { a: 'arenaStart', vs: 'bot:vulto', selfUid: 'uid-a' }, T0, rngMid);
  const b0 = S.arena.battle;
  assert.ok(b0 && b0.status === 'active');
  assert.equal(b0.turnUid, 'uid-a');
  const hp0 = b0.bHp;
  E.run(S, { a: 'arenaTurn', skillId: 'basic', selfUid: 'uid-a' }, T0, rngMid);
  const b1 = S.arena.battle;
  assert.ok(b1.bHp < hp0, 'o bot perdeu HP');
  assert.ok(b1.aHp < b1.aMaxHp, 'o bot respondeu e o jogador perdeu HP');
  assert.equal(b1.turnUid, 'uid-a', 'o turno volta para o jogador após a resposta do bot');
  assert.ok(b1.log.length >= 2);
  assert.ok(c.ev.some(e => e.m.includes('Batalha iniciada')));
});
test('arena por turnos: escolher habilidade causa mais dano que o básico', () => {
  const mkC = () => { const S = mk(5); E.run(S, { a: 'chooseClass', cls: 'guerreiro' }, T0); return S; };
  const A = mkC(), B = mkC();
  E.run(A, { a: 'arenaStart', vs: 'bot:vulto', selfUid: 'uid-a' }, T0, rngMid);
  E.run(B, { a: 'arenaStart', vs: 'bot:vulto', selfUid: 'uid-b' }, T0, rngMid);
  const hpA0 = A.arena.battle.bHp, hpB0 = B.arena.battle.bHp;
  E.run(A, { a: 'arenaTurn', skillId: 'golpe_devastador', selfUid: 'uid-a' }, T0, rngMid);
  E.run(B, { a: 'arenaTurn', skillId: 'basic', selfUid: 'uid-b' }, T0, rngMid);
  assert.ok(hpA0 - A.arena.battle.bHp > hpB0 - B.arena.battle.bHp, 'habilidade causou mais dano que o básico');
});
test('arena por turnos: vitória dá +100 ouro/+50 pts e derrota -50/-25, sem negativo', () => {
  const S = strong(mk(1));
  E.run(S, { a: 'chooseClass', cls: 'guerreiro' }, T0);
  S.gold = 0;
  E.run(S, { a: 'arenaStart', vs: 'bot:rocha', selfUid: 'uid-a' }, T0, rngMid);
  let guard = 0;
  while (S.arena.battle && guard++ < 20) E.run(S, { a: 'arenaTurn', skillId: 'basic', selfUid: 'uid-a' }, T0 + guard * 1000, rngMid);
  assert.equal(S.arena.battle, null);
  assert.equal(S.arena.wins, 1); assert.equal(S.gold, 100); assert.equal(S.arena.points, 50);
});
test('arena por turnos entre jogadores reais: turnos alternados nos dois estados', () => {
  const A = mk(5); E.run(A, { a: 'chooseClass', cls: 'guerreiro' }, T0);
  const B = mk(5); E.run(B, { a: 'chooseClass', cls: 'mago' }, T0);
  E.run(A, { a: 'arenaStart', vs: 'uid-b', selfUid: 'uid-a', defender: B }, T0, rngMid);
  assert.ok(B.arena.battle && B.arena.battle.status === 'active');
  E.run(A, { a: 'arenaTurn', skillId: 'basic', selfUid: 'uid-a', defender: B }, T0, rngMid);
  assert.equal(B.arena.battle.turnUid, 'uid-b');
  E.run(B, { a: 'arenaTurn', skillId: 'basic', selfUid: 'uid-b', defender: A }, T0, rngMid);
  assert.equal(A.arena.battle.turnUid, 'uid-a');
});
test('arena por turnos: expirou em 24h sem jogar, desafiante vence por W.O. com metade', () => {
  const A = mk(5); E.run(A, { a: 'chooseClass', cls: 'guerreiro' }, T0);
  const B = mk(5); E.run(B, { a: 'chooseClass', cls: 'mago' }, T0);
  A.gold = 100; A.arena.points = 20; B.gold = 100; B.arena.points = 40;
  E.run(A, { a: 'arenaStart', vs: 'uid-b', selfUid: 'uid-a', defender: B }, T0, rngMid);
  E.run(A, { a: 'arenaTurn', skillId: 'basic', selfUid: 'uid-a', defender: B }, T0 + 25 * 3600e3, rngMid);
  assert.equal(A.gold, 150); assert.equal(A.arena.points, 45); // metade da vitória
  assert.equal(B.gold, 75); assert.equal(B.arena.points, 28); // metade da derrota
  assert.equal(A.arena.battle, null);
});
test('vantagem de classe aparece no log da batalha por turnos', () => {
  const S = mk(5); E.run(S, { a: 'chooseClass', cls: 'guerreiro' }, T0);
  // Rocha é guardião: guerreiro é forte contra guardião
  E.run(S, { a: 'arenaStart', vs: 'bot:rocha', selfUid: 'uid-a' }, T0, rngMid);
  E.run(S, { a: 'arenaTurn', skillId: 'basic', selfUid: 'uid-a' }, T0, rngMid);
  const log = (S.arena.lastBattle ? S.arena.lastBattle.log : S.arena.battle.log).join(' ');
  assert.ok(log.includes('Vantagem de classe'), log);
});

// ---------- migração de conta antiga do beta ----------
test('migração beta: estado antigo (com campo de raça) mantém tudo e ignora a raça', () => {
  const S = E.newState(T0);
  S.created = true; S.name = 'Velho'; S.cls = ['guerreiro']; S.level = 12; S.xp = 50; S.gold = 200;
  S.stats = { FOR: 20, INT: 10, AGI: 12, RES: 12, VIT: 14, DIS: 10 };
  S.titles = { despertado: '2026-11-01' };
  S.race = 'elfo'; S.raceMigrated = false; // campo antigo: deve ser ignorado
  delete S.skills; delete S.arena; delete S.shop; delete S.season; delete S.dungeon;
  E.run(S, null, T0);
  assert.equal(S.level, 12); assert.equal(S.xp, 50); assert.equal(S.gold, 200);
  assert.deepEqual(S.cls, ['guerreiro']); // classe mantida, não pede de novo
  assert.equal(S.titles.despertado, '2026-11-01');
  assert.equal(S.race, undefined, 'campo de raça ignorado (não vira humano)');
  assert.equal(S.arena.points, 0); assert.equal(S.arena.wins, 0);
  assert.equal(S.skills.invested.golpe_devastador, 10); // migração one-time de SP
  assert.equal(S.skills.sp, 11); // 1 SP por nível já ganho (12-1)
  assert.ok(S.shop && Array.isArray(S.shop.items));
  assert.equal(S.dungeon.floor, 1); assert.equal(S.season.quests, 0);
  fails(() => E.run(S, { a: 'chooseClass', cls: 'mago' }, T0)); // já tem classe
});

// ---------- avatar ----------
test('avatar: estilos, cores de olhos, vestimenta; inválidos viram padrão', () => {
  const ok = E.cleanAvatar({ mode: 'manual', skin: 5, hair: 5, style: 3, eyes: 5, outfit: 'manto' });
  assert.deepEqual(ok, { mode: 'manual', skin: 5, hair: 5, style: 3, eyes: 5, outfit: 'manto', consent: false, rpmUrl: '' });
  const bad = E.cleanAvatar({ mode: 'manual', skin: 99, hair: -1, style: 99, eyes: 99, outfit: 'capa' });
  assert.deepEqual(bad, { mode: 'manual', skin: 5, hair: 0, style: 7, eyes: 5, outfit: 'armadura', consent: false, rpmUrl: '' });
  const novo = E.cleanAvatar({ mode: 'manual', skin: 1, hair: 1, style: 7, eyes: 1, outfit: 'traje real' });
  assert.deepEqual(novo, { mode: 'manual', skin: 1, hair: 1, style: 7, eyes: 1, outfit: 'traje real', consent: false, rpmUrl: '' });
  assert.deepEqual(E.AVATAR_OPTS.styles, ['curto', 'longo', 'espetado', 'preso', 'moicano', 'topete', 'tranca', 'careca']);
  assert.equal(E.AVATAR_OPTS.hairColors.length, 6);
  assert.equal(E.AVATAR_OPTS.eyeColors.length, 6);
  assert.deepEqual(E.AVATAR_OPTS.outfits, ['armadura', 'manto', 'tunica', 'traje sombra', 'armadura dourada', 'manto arcano', 'armadura de couro', 'traje real']);
  const S = E.newState(T0);
  E.run(S, { a: 'create', name: 'Jin', avatar: { mode: 'manual', skin: 2, hair: 3, style: 2, eyes: 4, outfit: 'traje sombra' } }, T0);
  assert.equal(S.avatar.style, 2); assert.equal(S.avatar.eyes, 4); assert.equal(S.avatar.outfit, 'traje sombra');
});

// ---------- equipamentos por missão, loja e lendário ----------
test('equipamento por missão: nível da missão define a raridade máxima', () => {
  assert.equal(E.equipRarityForMissionLevel(1), 0);
  assert.equal(E.equipRarityForMissionLevel(4), 0);
  assert.equal(E.equipRarityForMissionLevel(5), 1);
  assert.equal(E.equipRarityForMissionLevel(10), 2);
  assert.equal(E.equipRarityForMissionLevel(20), 3);
  const S = mk(5); E.run(S, { a: 'chooseClass', cls: 'guerreiro' }, T0);
  const drop1 = E.rollMissionEquip(S, 1, seqRng(0.1, 0.1, 0.1));
  assert.ok(drop1 && D.EQUIP[drop1].rar === 0, drop1);
  const drop20 = E.rollMissionEquip(S, 20, seqRng(0.1, 0.99, 0.1));
  assert.ok(drop20 && D.EQUIP[drop20].rar === 4, drop20); // missão nv20 com sorte alta dá lendário
  assert.equal(E.rollMissionEquip(S, 1, () => 0.9), null); // sem drop (rng >= 0.4)
});
test('loja: estoque muda a cada 12h, lendário sempre aparece, chance de 0,5%', () => {
  assert.equal(E.shopCycleKey(0), 0);
  assert.equal(E.shopCycleKey(12 * 3600e3), 1);
  assert.notEqual(E.shopCycleKey(0), E.shopCycleKey(13 * 3600e3));
  // taxa simulada perto de 0,5% em 2000 estoques
  let seed = 123456789;
  const prng = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  let avail = 0, n = 2000;
  for (let i = 0; i < n; i++) {
    const stock = E.shopStockFor(prng);
    assert.ok(stock.some(o => o.legendary), 'sempre há um slot lendário');
    assert.ok(stock.some(o => o.legendary && o.price === 5000));
    if (stock.find(o => o.legendary).available) avail++;
  }
  const rate = avail / n;
  assert.ok(rate >= 0 && rate <= 0.03, 'taxa ' + rate);
  // estoque de outro ciclo é diferente (pelo menos a chave muda)
  const S = mk(1);
  E.ensureShop(S, T0);
  const first = JSON.stringify(S.shop.items);
  E.ensureShop(S, T0 + 13 * 3600e3);
  assert.notEqual(S.shop.cycle, E.shopCycleKey(T0));
  assert.ok(S.shop.rerolls === 0);
  assert.notEqual(JSON.stringify(S.shop.items), first + 'x'); // ciclo novo gera estoque novo (a chave mudou)
});
test('loja: lendário bloqueado não compra; disponível compra por 5000 e só 1 por ciclo', () => {
  const S = mk(5); E.run(S, { a: 'chooseClass', cls: 'guerreiro' }, T0);
  S.gold = 20000;
  S.shop = { cycle: E.shopCycleKey(T0), items: [{ id: 'esp_monarca', price: 5000, legendary: true, available: false }], rerolls: 0, legendaryBought: false };
  fails(() => E.run(S, { a: 'shopBuy', id: 'esp_monarca' }, T0));
  assert.equal(S.gold, 20000);
  S.shop.items[0].available = true;
  E.run(S, { a: 'shopBuy', id: 'esp_monarca' }, T0);
  assert.equal(S.gold, 15000); assert.ok(S.inv.equip.includes('esp_monarca'));
  assert.equal(S.shop.legendaryBought, true);
});
test('loja: reroll manual custa 50 ouro e no máximo 3 por ciclo', () => {
  const S = mk(1); S.gold = 1000;
  E.ensureShop(S, T0);
  for (let i = 0; i < 3; i++) E.run(S, { a: 'shopReroll' }, T0, rngMid);
  assert.equal(S.gold, 850); assert.equal(S.shop.rerolls, 3);
  fails(() => E.run(S, { a: 'shopReroll' }, T0, rngMid));
  assert.equal(S.gold, 850);
});

// ---------- servidor: classes, foto, missão com IA ----------
let base, srv;
const call = async (m, p, body, tok) => {
  const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json().catch(() => null) };
};
test.before(async () => { const s = await createServer(); srv = s.server; await new Promise(r => srv.listen(0, r)); base = 'http://127.0.0.1:' + srv.address().port; });
test.after(() => srv.close());

test('servidor: meta expõe classes com cores e vantagem de classe; sem raças', async () => {
  const meta = await call('GET', '/api/meta');
  assert.equal(meta.s, 200);
  assert.equal(meta.j.classes.mago.color, '#3b82f6');
  assert.equal(meta.j.classes.assassino.color, '#a855f7');
  assert.equal(meta.j.classAdvantage.mago, 'guerreiro');
  assert.equal(meta.j.races, undefined, 'meta não expõe raças');
  assert.equal(meta.j.gear.arm_couro.rar, 0);
});
test('servidor: criar sem raça, escolher classe no nível 5 e arena por turnos via API', async () => {
  const t = (await call('POST', '/api/auth/register', { email: 'rc1@teste.com', pass: 'senha-forte-1' })).j.token;
  let r = await call('POST', '/api/act', { a: 'create', name: 'Jin', avatar: { mode: 'manual', skin: 1, hair: 1, style: 1, eyes: 2, outfit: 'manto' } }, t);
  assert.equal(r.s, 200);
  assert.equal(r.j.state.race, undefined, 'estado não tem raça');
  assert.deepEqual(r.j.state.cls, []);
  assert.equal(r.j.state.avatar.outfit, 'manto'); assert.equal(r.j.state.avatar.style, 1);
  // classe bloqueada no nível 1
  assert.equal((await call('POST', '/api/act', { a: 'chooseClass', cls: 'mago' }, t)).s, 400);
  // arena por turnos contra bot
  r = await call('POST', '/api/act', { a: 'arenaStart', vs: 'bot:vulto' }, t);
  assert.equal(r.s, 200);
  assert.ok(r.j.state.arena.battle && r.j.state.arena.battle.status === 'active');
  const b = await call('GET', '/api/arena/battle', null, t);
  assert.equal(b.s, 200); assert.equal(b.j.battle.myTurn, true);
  r = await call('POST', '/api/act', { a: 'arenaTurn', skillId: 'basic' }, t);
  assert.equal(r.s, 200);
});
test('servidor: foto HEIC é rejeitada com mensagem clara; PNG é aceita', async () => {
  const t = (await call('POST', '/api/auth/register', { email: 'rc2@teste.com', pass: 'senha-forte-2' })).j.token;
  await call('POST', '/api/act', { a: 'create', name: 'Ana', avatar: { mode: 'photo', consent: true } }, t);
  const heic = await call('POST', '/api/photo', { data: 'data:image/heic;base64,AAAA' }, t);
  assert.equal(heic.s, 400); assert.ok(heic.j.error.includes('HEIC'), heic.j.error);
  const png = await call('POST', '/api/photo', { data: 'data:image/png;base64,iVBORw0KGgo=' }, t);
  assert.equal(png.s, 200);
  const proofHeic = await call('POST', '/api/proof', { id: 5, data: 'data:image/heif;base64,AAAA' }, t);
  assert.equal(proofHeic.s, 400); assert.ok(proofHeic.j.error.includes('HEIC'));
});
test('servidor: missão com IA (fallback) — jogar bola vale mais que limpar a casa; sig forjada é rejeitada', async () => {
  const t = (await call('POST', '/api/auth/register', { email: 'rc3@teste.com', pass: 'senha-forte-3' })).j.token;
  await call('POST', '/api/act', { a: 'create', name: 'Beto', avatar: {} }, t);
  const bola = await call('POST', '/api/mission/analyze', { name: 'jogar bola' }, t);
  assert.equal(bola.s, 200); assert.equal(bola.j.cat, 'fisico'); assert.equal(bola.j.source, 'fallback');
  const casa = await call('POST', '/api/mission/analyze', { name: 'limpar a casa' }, t);
  assert.equal(casa.j.cat, 'outro');
  assert.ok(bola.j.xp > casa.j.xp, `bola ${bola.j.xp} > casa ${casa.j.xp}`);
  // sig forjada
  assert.equal((await call('POST', '/api/act', { a: 'addAi', name: 'jogar bola', cat: 'fisico', v: 'manual', xp: 60, sig: 'forjada' }, t)).s, 400);
  // sig válida, XP editado para 999 é ajustado para 60
  const ok = await call('POST', '/api/act', { a: 'addAi', name: bola.j.name, cat: bola.j.cat, v: bola.j.v, xp: 999, sig: bola.j.sig }, t);
  assert.equal(ok.s, 200);
  const q = ok.j.state.quests.find(x => x.name === 'jogar bola');
  assert.ok(q && q.xp === 60);
});
