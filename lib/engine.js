// Motor de regras. Sem rede e sem banco: recebe o estado + um pedido e devolve eventos e lançamentos.
const D = require('./data');
const { CFG } = D;

class GameError extends Error {}
const bad = m => { throw new GameError(m); };

const FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
function br(ms) {
  const o = {}; FMT.formatToParts(new Date(ms)).forEach(x => o[x.type] = x.value);
  return { key: `${o.year}-${o.month}-${o.day}`, y: +o.year, m: +o.month, d: +o.day, sec: (+o.hour) * 3600 + (+o.minute) * 60 + (+o.second) };
}
function weekKey(t) { const dt = new Date(Date.UTC(t.y, t.m - 1, t.d)); dt.setUTCDate(dt.getUTCDate() - (dt.getUTCDay() + 6) % 7); return dt.toISOString().slice(0, 10); }
const monthKey = t => t.key.slice(0, 7);
const dayNum = key => Date.parse(key + 'T00:00:00Z') / 864e5;
const hav = (a, b) => { const R = 6371000, r = x => x * Math.PI / 180, h = Math.sin(r(b.la - a.la) / 2) ** 2 + Math.cos(r(a.la)) * Math.cos(r(b.la)) * Math.sin(r(b.lo - a.lo) / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };

function newState(now) {
  const t = br(now);
  return {
    v: 1, created: false, name: '', cls: [], clsIntent: '', guildId: '', boss: { week: '', dmg: 0 }, streakShield: false, protectFree: { month: '', used: false }, avatar: { mode: 'manual', skin: 0, hair: 0, style: 0, eyes: 0, outfit: 'armadura', consent: false, rpmUrl: '' },
    xp: 0, level: 1, points: 0, gold: 0, rank: 0, stats: { FOR: 10, INT: 10, AGI: 10, RES: 10, VIT: 10, DIS: 10 },
    day: t.key, streak: 0, best: 0, xpToday: 0,
    quests: D.QUESTS.map(q => ({ ...q, done: false })), timers: {}, gps: {}, gpsAt: {}, qa: {}, quiz: {}, quizOk: {}, proofs: {},
    inv: { scroll: 0, shield: 0, equip: [] }, boost: false, own: [], equip: { frame: '', aura: '', gear: {} }, title: '', titles: {},
    dg: { L: 1, hp: 0, dmg: 0, claimed: false }, clears: 0, extract: 0, shadows: [],
    wk: { key: weekKey(t), c: {}, claimed: [], elx: 0 }, mo: { key: monthKey(t), c: {}, claimed: [] },
    ctr: { quests: 0, declared: 0, gpsKm: 0, quizzes: 0, photos: 0 }, customDay: { key: '', n: 0 }, hist: [], acts: [], seq: 100,
    skills: { sp: 0, energy: CFG.energyMax, invested: {}, cd: {}, migrated: false },
    arena: { points: 0, wins: 0, losses: 0, streak: 0, bestStreak: 0, botWins: 0, top3: 0, battlesToday: 0, day: t.key, defendedToday: 0, lastVs: {}, weekly: { key: weekKey(t), points: 0, wins: 0 }, weeklyPending: null, history: [], lastBattle: null, battle: null, strategy: 'equilibrada', processed: [], blockedLog: [], pendingChallenge: null },
    shop: { cycle: -1, items: [], rerolls: 0 },
    season: { week: '', quests: 0, claimed: [] },
    dungeon: { floor: 1, lastAttempt: { floor: 0, day: '' } },
    tradeLocks: {},
    // V2.2: Despertar, mundo, eventos, lendárias, secretas e prestígio.
    // Migração segura: ensureV22() preenche tudo em personagens antigos.
    awaken: { stage: 0, claimedAt: null },
    world: { regions: {} },
    events: { key: '', joined: false, missions: 0, claimed: false },
    legendary: {}, secrets: {}, prestige: { points: 0 },
    story: { done: {} }
  };
}
function ensureV22(S) {
  if (!S.awaken || typeof S.awaken !== 'object') S.awaken = { stage: 0, claimedAt: null };
  if (S.awaken.stage == null) S.awaken.stage = 0;
  if (!S.world || typeof S.world !== 'object' || !S.world.regions) S.world = { regions: {} };
  if (!S.events || typeof S.events !== 'object') S.events = { key: '', joined: false, missions: 0, claimed: false };
  if (!S.legendary || typeof S.legendary !== 'object') S.legendary = {};
  if (!S.story || typeof S.story !== 'object' || !S.story.done || typeof S.story.done !== 'object') S.story = { done: {} };
  if (!S.secrets || typeof S.secrets !== 'object') S.secrets = {};
  if (!S.prestige || typeof S.prestige !== 'object') S.prestige = { points: 0 };
  if (typeof S.clsIntent !== 'string') S.clsIntent = '';
  if (S.arena) {
    if (!Array.isArray(S.arena.blockedLog)) S.arena.blockedLog = [];
    if (!('pendingChallenge' in S.arena)) S.arena.pendingChallenge = null;
  }
}
// V2.3 — Personagem 3D realista (Ready Player Me): validação da URL do
// avatar. Só aceita https://models.readyplayer.me/*.glb (query permitida,
// ex.: ?morphTargets=ARKit). Qualquer outra origem, http, credenciais
// embutidas ou extensão diferente é recusada — nada de carregar modelo
// arbitrário de outro servidor. String vazia = sem avatar RPM (usa o
// modelo procedural do Sistema).
function validateAvatarUrl(u) {
  if (u == null || u === '') return '';
  const s = String(u).trim();
  if (s.length > D.RPM_CFG.maxUrlLen) bad('URL do avatar muito longa (máximo ' + D.RPM_CFG.maxUrlLen + ' caracteres).');
  let url;
  try { url = new URL(s); } catch (e) { bad('URL do avatar inválida. Cole a URL .glb do seu avatar Ready Player Me.'); }
  if (url.protocol !== 'https:') bad('A URL do avatar precisa começar com https://.');
  if (url.hostname !== D.RPM_CFG.host) bad('A URL do avatar precisa ser do Ready Player Me (models.readyplayer.me).');
  if (url.username || url.password) bad('URL do avatar inválida.');
  if (!/\.glb$/i.test(url.pathname)) bad('A URL do avatar precisa terminar em .glb.');
  return url.href;
}
// Migração V2.3: personagens antigos ganham rpmUrl '' (modelo procedural,
// sem reset). URL antiga inválida é limpa em vez de quebrar o personagem.
function ensureV23(S) {
  if (!S.avatar || typeof S.avatar !== 'object') S.avatar = { mode: 'manual', skin: 0, hair: 0, style: 0, eyes: 0, outfit: 'armadura', consent: false, rpmUrl: '' };
  if (typeof S.avatar.rpmUrl !== 'string') S.avatar.rpmUrl = '';
  else if (S.avatar.rpmUrl) { try { S.avatar.rpmUrl = validateAvatarUrl(S.avatar.rpmUrl); } catch (e) { S.avatar.rpmUrl = ''; } }
}

// ---------- habilidades ----------
// Estado fica dentro do personagem (S.skills), persistido junto com chars.state:
// sp = SP disponíveis; invested[id] = SP investidos (múltiplo de 10); cd[id] = ms do último uso;
// energy = energia atual (0-100); migrated = migração one-time já aplicada.
const mainSkillId = cls => D.SKILL_MAIN[cls] || null;
// ---------- Vantagens entre classes (V2.1) ----------
// Ciclo: guerreiro > guardião > paladino >
// assassino > mago > guerreiro. Modificador centralizado em BALANCE.classAdv.
function classAdvantage(attCls, defCls) {
  if (!attCls || !defCls || attCls === defCls) return 0;
  if (D.CLASS_ADVANTAGE[attCls] === defCls) return 1;
  if (D.CLASS_ADVANTAGE[defCls] === attCls) return -1;
  return 0;
}
function classDmgMult(attCls, defCls) {
  const adv = classAdvantage(attCls, defCls);
  return adv > 0 ? 1 + D.BALANCE.classAdv : adv < 0 ? 1 - D.BALANCE.classAdv : 1;
}
// Migração do formato antigo (1 item em S.equip.gear como string) para o
// novo (6 espaços em S.equip.gear como objeto). Sem perda de inventário:
// o item antigo vai para o espaço dele e os demais espaços começam vazios.
function ensureEquip(S) {
  if (!S.equip || typeof S.equip !== 'object') S.equip = { frame: '', aura: '', gear: {} };
  if (typeof S.equip.gear === 'string') {
    const id = S.equip.gear, g = id && D.EQUIP[id];
    S.equip.gear = g ? { [g.slot || 'arma']: id } : {};
  }
  if (!S.equip.gear || typeof S.equip.gear !== 'object') S.equip.gear = {};
  // Descarta entradas inválidas (item inexistente ou espaço desconhecido).
  for (const slot of Object.keys(S.equip.gear)) {
    const id = S.equip.gear[slot];
    if (!D.EQUIP_SLOTS.includes(slot) || !D.EQUIP[id] || D.EQUIP[id].slot !== slot) delete S.equip.gear[slot];
  }
  // Inventário sem cópias: estados salvos antigos podem ter o mesmo item
  // várias vezes (ex.: Adaga de Couro dropada em toda missão). Limpa na
  // leitura, sem apagar itens legítimos diferentes.
  if (Array.isArray(S.inv && S.inv.equip)) {
    const seen = new Set(), clean = [];
    for (const id of S.inv.equip) if (D.EQUIP[id] && !seen.has(id)) { seen.add(id); clean.push(id); }
    S.inv.equip = clean;
  }
  if (!S.tradeLocks || typeof S.tradeLocks !== 'object') S.tradeLocks = {};
  return S.equip.gear;
}
// Bônus somado dos 6 equipamentos em uso (V2.1), com teto por tipo em
// BALANCE.gearCap. Só conta item que pertence ao jogador e é da classe dele
// (ou sem classe). Sem duplicação: cada espaço contribui uma única vez.
function gearBonus(S, kind) {
  ensureEquip(S);
  let total = 0;
  for (const slot of D.EQUIP_SLOTS) {
    const id = S.equip.gear[slot];
    if (!id) continue;
    const g = D.EQUIP[id];
    if (!g || g.slot !== slot) continue;
    if (g.cls && g.cls !== S.cls[0]) continue;
    if (!(S.inv && S.inv.equip && S.inv.equip.includes(id))) continue;
    total += g.b[kind] || 0;
  }
  const cap = D.BALANCE.gearCap[kind];
  return cap != null ? Math.min(cap, total) : total;
}
// Atributos somados dos equipamentos em uso (FOR/INT/AGI/RES/VIT/DIS),
// com teto em BALANCE.statCap. Itens atuais não dão atributo direto, mas
// o cálculo já existe para itens futuros e para o Acessório (vit etc.).
function gearStats(S) {
  ensureEquip(S);
  const out = {};
  for (const slot of D.EQUIP_SLOTS) {
    const id = S.equip.gear[slot];
    if (!id) continue;
    const g = D.EQUIP[id];
    if (!g || g.slot !== slot) continue;
    if (g.cls && g.cls !== S.cls[0]) continue;
    if (!(S.inv && S.inv.equip && S.inv.equip.includes(id))) continue;
    for (const k of ['FOR', 'INT', 'AGI', 'RES', 'VIT', 'DIS']) if (g.b[k]) out[k] = (out[k] || 0) + g.b[k];
  }
  for (const k of Object.keys(out)) out[k] = Math.min(D.BALANCE.statCap, out[k]);
  return out;
}
// Atributos efetivos = base + equipamentos (usado no poder e no dano).
function effStats(S) {
  const gs = gearStats(S), out = { ...(S.stats || {}) };
  for (const k of Object.keys(gs)) out[k] = (out[k] || 0) + gs[k];
  return out;
}
// Equipamentos que o jogador possui (inventário), com espaço e flag de equipado.
function gearList(S) {
  ensureEquip(S);
  const owned = (S.inv && S.inv.equip) || [];
  return owned.map(id => ({ id, ...D.EQUIP[id], equipped: S.equip.gear[D.EQUIP[id].slot] === id })).filter(g => g.n);
}
// Os 6 espaços com o item em uso em cada um (ou null).
function gearSlots(S) {
  ensureEquip(S);
  return D.EQUIP_SLOTS.map(slot => ({ slot, item: S.equip.gear[slot] ? { id: S.equip.gear[slot], ...D.EQUIP[S.equip.gear[slot]] } : null }));
}
// Raridade máxima que uma missão pode dropar, pelo nível da missão.
function equipRarityForMissionLevel(lv) {
  for (const [max, rar] of D.EQUIP_RARITY) if (lv <= max) return rar;
  return 3;
}
function equipRarityName(rar) { return ['Comum', 'Incomum', 'Raro', 'Épico', 'Lendário'][rar] || 'Comum'; }
// Sorteio de equipamento ao concluir uma missão: 40% de chance de dropar;
// a raridade sobe com o nível da missão (comum 1-4, incomum 5-9, raro 10-19,
// épico/lendário 20+). O item é da classe do jogador (ou qualquer classe se
// ele ainda não escolheu classe). rng() controla o sorteio, no servidor.
// Itens que podem ser dropados para o jogador numa raridade: da classe
// dele ou sem classe (elmo/luvas/botas/anel servem para qualquer classe),
// excluindo os que ele já possui — sem isso, um Assassino de nível baixo
// só tinha a Adaga de Couro no pool de raridade 0 e ganhava a mesma adaga
// em toda missão, empilhando cópias no inventário.
function equipDropPool(S, rar) {
  const owned = (S.inv && S.inv.equip) || [];
  return Object.entries(D.EQUIP).filter(([id, g]) => g.rar === rar && (!S.cls[0] || !g.cls || g.cls === S.cls[0]) && !owned.includes(id));
}
// Concede um equipamento ao inventário sem duplicar: se o jogador já tem
// o item, não empilha outra cópia (cópias não dão nada — o bônus conta por
// espaço, não por cópia). Devolve false quando já possuía.
function grantEquip(S, id) {
  if (!id || !D.EQUIP[id]) return false;
  if (!S.inv.equip) S.inv.equip = [];
  if (S.inv.equip.includes(id)) return false;
  S.inv.equip.push(id); return true;
}
function rollMissionEquip(S, missionLevel, rng) {
  if (rng() >= 0.4) return null;
  const maxRar = equipRarityForMissionLevel(missionLevel);
  // Peso por raridade: quanto maior o nível da missão, mais chance de raro.
  const weightsByMax = { 0: [100], 1: [60, 40], 2: [45, 35, 20], 3: [30, 35, 25, 9, 1] };
  const weights = weightsByMax[maxRar] || [100];
  let total = weights.reduce((a, v) => a + v, 0), x = rng() * total, rar = 0;
  for (let i = 0; i < weights.length; i++) { x -= weights[i]; if (x < 0) { rar = i; break; } rar = i; }
  rar = Math.min(rar, 4);
  const pool = equipDropPool(S, rar);
  if (!pool.length) return null;
  return pool[Math.floor(rng() * pool.length)][0];
}
// ---------- Loja da Sorte (reroll a cada 12h) ----------
// O ciclo é do relógio do servidor (12h em ms desde a época Unix).
function shopCycleKey(now) { return Math.floor(now / D.SHOP_CFG.cycleMs); }
function shopNextIn(now) { return D.SHOP_CFG.cycleMs - (now % D.SHOP_CFG.cycleMs); }
function shopStockFor(rng) {
  // 3 itens normais (sem lendário) + 1 slot lendário FIXO, sempre visível.
  // O lendário só fica comprável com 0,5% de chance por estoque; nos outros
  // 99,5% ele aparece bloqueado ("Chance de 0,5% — tente no próximo reroll").
  // Preço alto (5.000 ouro) e só 1 por jogador por ciclo.
  const ids = Object.keys(D.EQUIP).filter(id => D.EQUIP[id].rar < 4), out = [];
  for (let i = 0; i < D.SHOP_CFG.itemsPerStock; i++) {
    const id = ids[Math.floor(rng() * ids.length)];
    if (!out.some(o => o.id === id)) out.push({ id, price: D.EQUIP[id].price });
  }
  const legPool = Object.keys(D.EQUIP).filter(id => D.EQUIP[id].rar === 4);
  const legId = legPool[Math.floor(rng() * legPool.length)];
  out.push({ id: legId, price: 5000, legendary: true, available: rng() < 0.005 });
  return out;
}
function ensureShop(S, now, rng) {
  if (!S.shop || typeof S.shop !== 'object') S.shop = { cycle: -1, items: [], rerolls: 0 };
  const key = shopCycleKey(now);
  if (S.shop.cycle !== key) {
    S.shop = { cycle: key, items: shopStockFor(rng || Math.random), rerolls: 0 };
  }
  if (!Array.isArray(S.shop.items)) S.shop.items = [];
  if (S.shop.rerolls == null) S.shop.rerolls = 0;
}

function ensureSkills(S) {
  if (!S.skills || typeof S.skills !== 'object') S.skills = { sp: 0, energy: CFG.energyMax, invested: {}, cd: {}, migrated: false };
  if (!S.skills.invested) S.skills.invested = {};
  if (!S.skills.cd) S.skills.cd = {};
  if (S.skills.energy == null) S.skills.energy = CFG.energyMax;
  if (S.skills.sp == null) S.skills.sp = 0;
  if (!S.created) return; // sem concessão antes de criar o personagem
  if (!S.cls[0]) return; // sem classe ainda (classe só no nível 5): nada a conceder agora
  if (S.skills.migrated) return;
  // Migração one-time para personagens já existentes: 10 SP iniciais + 1 SP por
  // nível já conquistado; os 10 iniciais vão para a habilidade principal.
  const main = mainSkillId(S.cls[0]);
  S.skills.sp = Math.max(0, S.level - 1);
  if (main) S.skills.invested[main] = CFG.skillInitialSp;
  S.skills.migrated = true;
}
function skillDef(id) { return D.SKILLS[id] || null; }
function skillLevel(S, id) {
  const def = skillDef(id);
  if (!def || !S.created || def.cls !== S.cls[0]) return 0;
  if (S.level < def.req) return 0; // bloqueada pelo nível do personagem
  const inv = (S.skills && S.skills.invested && S.skills.invested[id]) || 0;
  return Math.min(CFG.skillMaxLevel, 1 + Math.floor(inv / CFG.skillSpPerLevel));
}
function skillCdLeft(S, id, now) {
  const def = skillDef(id); if (!def || !def.cd) return 0;
  const last = (S.skills && S.skills.cd && S.skills.cd[id]) || 0;
  return Math.max(0, Math.ceil((last + def.cd * 1000 - now) / 1000));
}
// Soma centralizada dos bônus de habilidades (mesma regra para dungeon, missões e futuro PvP).
// kind: dmg (% dano), xp (% XP), gold (% ouro), pen (XP a menos na penalidade, fixo).
const SKILL_CAP = { dmg: 80, xp: 25, gold: 25, pen: 20 };
function skillSum(S, kind) {
  if (!S.created || !S.cls[0]) return 0;
  let a = 0;
  for (const id in D.SKILLS) {
    const def = D.SKILLS[id], lv = skillLevel(S, id);
    if (lv < 1) continue;
    a += (def.fx[kind] || 0) * lv;
    if (lv >= 5) a += (def.fx5[kind] || 0) * lv;
    if (lv >= 10) a += def.fx10[kind] || 0;
  }
  return Math.min(a, SKILL_CAP[kind] || a);
}
function skillBonus(S) { return { dmg: skillSum(S, 'dmg'), xp: skillSum(S, 'xp'), gold: skillSum(S, 'gold'), pen: skillSum(S, 'pen') }; }
function skillList(S, now) {
  if (!S.created || !S.cls[0]) return [];
  return Object.entries(D.SKILLS).filter(([, d]) => d.cls === S.cls[0]).map(([id, def]) => {
    const lv = skillLevel(S, id), inv = (S.skills.invested[id]) || 0;
    return {
      id, ...def, level: lv, invested: inv, unlocked: lv >= 1,
      nextCost: lv >= CFG.skillMaxLevel ? 0 : CFG.skillSpPerLevel,
      cdLeft: skillCdLeft(S, id, now),
      milestone: lv >= 10 ? 'Domínio máximo' : lv >= 7 ? 'Avançado' : lv >= 5 ? 'Efeito adicional' : lv >= 3 ? 'Eficiente' : lv >= 1 ? 'Básico' : 'Bloqueada'
    };
  });
}
// Ranking: nível, depois XP, depois chefes derrotados, depois nome. Top 50.
function rankList(entries) {
  const sorted = [...entries].filter(e => e && e.name).sort((a, b) =>
    (b.level - a.level) || (b.xp - a.xp) || (b.clears - a.clears) || String(a.name).localeCompare(String(b.name), 'pt-BR'));
  return sorted.slice(0, 50).map((e, i) => ({ pos: i + 1, ...e }));
}

// ---------- arena ----------
function ensureArena(S, now) {
  const t = now ? br(now) : null;
  if (!S.arena || typeof S.arena !== 'object') S.arena = {};
  const A = S.arena;
  if (A.points == null) A.points = 0;
  if (A.wins == null) A.wins = 0;
  if (A.losses == null) A.losses = 0;
  if (A.streak == null) A.streak = 0;
  if (A.bestStreak == null) A.bestStreak = 0;
  if (A.botWins == null) A.botWins = 0;
  if (A.top3 == null) A.top3 = 0;
  if (A.battlesToday == null) A.battlesToday = 0;
  if (A.defendedToday == null) A.defendedToday = 0;
  if (!A.lastVs || typeof A.lastVs !== 'object') A.lastVs = {};
  if (!A.weekly || typeof A.weekly !== 'object') A.weekly = { key: '', points: 0, wins: 0 };
  if (A.weekly.points == null) A.weekly.points = 0;
  if (A.weekly.wins == null) A.weekly.wins = 0; // vitórias na semana (guerra de guildas)
  if (!Array.isArray(A.history)) A.history = [];
  if (!('battle' in A)) A.battle = null;
  if (!D.ARENA_STRATEGIES[A.strategy]) A.strategy = 'equilibrada'; // estratégia da IA (padrão: Equilibrada)
  if (!Array.isArray(A.processed)) A.processed = []; // ids de batalhas automáticas já processadas (anti-duplicata)
  if (!Array.isArray(A.blockedLog)) A.blockedLog = []; // tentativas de ataque bloqueadas (monitoramento)
  if (!('pendingChallenge' in A)) A.pendingChallenge = null; // confirmação de perigo pendente
  if (t) {
    if (A.day && A.day !== t.key) { A.battlesToday = 0; A.defendedToday = 0; }
    A.day = t.key;
    if (!A.weekly.key) A.weekly.key = weekKey(t);
  }
}
// Estado de combate de um bot: nível efetivo escala com o desafiante —
// no mínimo o nível base do bot, no máximo base+10, e nunca mais que 5 abaixo
// do nível do jogador (para não ficar fácil demais nem impossível).
function botState(bot, attackerLevel, now) {
  const S = newState(now);
  S.created = true; S.name = bot.name; S.cls = [bot.cls];
  Object.assign(S.stats, D.CLASSES[bot.cls].stats);
  const eff = Math.min(bot.level + 10, Math.max(bot.level, attackerLevel - 5));
  S.level = eff; S.xp = 0;
  const bump = Math.floor((eff - 1) / 3);
  for (const k in S.stats) S.stats[k] += bump;
  const target = Math.min(7, Math.max(2, 2 + Math.floor(eff / 6)));
  S.skills = { sp: 0, energy: CFG.energyMax, invested: { [mainSkillId(bot.cls)]: (target - 1) * CFG.skillSpPerLevel }, cd: {}, migrated: true };
  ensureArena(S, now);
  return S;
}
// Nível exibido de um bot no ranking: progride de forma determinística
// pela semana, SEM tocar no nível de combate (botState usa a base como
// piso). 1 nível a cada weeksPerLevel semanas desde epochWeek, teto
// maxLevel; o XP é a fração do ciclo dentro do nível, para o jogador ver
// progresso mesmo sem subida de nível. clears continua 0.
function botRankLevel(bot, now) {
  const C = D.BOT_CFG;
  const t = br(now), wk = weekKey(t);
  const weekNum = Math.floor(Date.parse(wk + 'T00:00:00Z') / (7 * 864e5));
  const epochNum = Math.floor(Date.parse(C.epochWeek + 'T00:00:00Z') / (7 * 864e5));
  const elapsed = Math.max(0, weekNum - epochNum);
  const level = Math.min(C.maxLevel, bot.level + Math.floor(elapsed / C.weeksPerLevel));
  const frac = (elapsed % C.weeksPerLevel) / C.weeksPerLevel;
  return { level, xp: Math.floor(frac * need(level)) };
}
// Poder de combate: nível, atributos (base + equipamentos), bônus de
// habilidades, rank e chefes.
function arenaPower(S) {
  const st = effStats(S);
  const sum = Object.values(st).reduce((a, v) => a + v, 0);
  return 100 + S.level * 12 + (sum - 60) * 1.5 + skillSum(S, 'dmg') * 3 + skillSum(S, 'pen') + rankOf(S) * 10 + S.clears * 2;
}
// ---------- V2.2: poder padronizado, evolução visual e Despertar ----------
// combatPower = poder padrão e reproduzível da comparação de poder (spec §2):
// arenaPower + bônus de Despertar e de evolução visual (marcos de nível).
// Mesmo cálculo para desafiante e defensor, sempre no servidor.
function evoStage(level) {
  let idx = 0;
  D.EVO_STAGES.forEach((s, i) => { if (level >= s.lv) idx = i; });
  return idx;
}
function awakenBonus(S) {
  const st = (S.awaken && S.awaken.stage) || 0;
  const def = D.AWAKEN_STAGES[st - 1];
  return { stage: st, xpPct: def ? def.xpPct : 0, goldPct: def ? def.goldPct : 0 };
}
function combatPower(S) {
  ensureV22(S);
  return Math.round(arenaPower(S) + awakenBonus(S).stage * 15 + evoStage(S.level) * 10 + gearBonus(S, 'dmg') * 2);
}
// Impressão dos dados de combate usados na validação: equipamentos em uso
// + atributos. Qualquer troca entre a validação e o início invalida o desafio.
function gearHash(S) {
  ensureEquip(S);
  const gear = D.EQUIP_SLOTS.map(s => s + '=' + (S.equip.gear[s] || '')).join('|');
  return gear + '##' + JSON.stringify(S.stats || {});
}
// Comparação de poder (spec §2). diffPct é relativo ao poder do MAIS FRACO.
// band: 'normal' (≤15%), 'alert' (16–35%, exige confirmação), 'blocked'
// (>35%, o mais forte não pode atacar o mais fraco). Proteção de iniciante:
// defensor iniciante (nível ≤5 ou poder ≤600) não pode ser atacado por
// veterano (10+ níveis acima, ou nível ≥20).
function powerCheck(att, def) {
  const attPower = combatPower(att), defPower = combatPower(def);
  const weaker = Math.min(attPower, defPower), stronger = Math.max(attPower, defPower);
  const diffPct = weaker > 0 ? Math.round((stronger - weaker) / weaker * 100) : 0;
  const attackerStronger = attPower > defPower;
  const P = D.POWER_CFG;
  let band = 'normal';
  if (diffPct > P.alertPct) band = 'blocked';
  else if (diffPct > P.normalPct) band = 'alert';
  let beginner = false, reason = '';
  const defBeginner = def.level <= P.beginnerMaxLevel || defPower <= P.beginnerMaxPower;
  if (defBeginner && attackerStronger && (att.level - def.level >= P.beginnerLevelGap || att.level >= P.beginnerMinLevel)) {
    beginner = true; band = 'blocked';
    reason = `Proteção de iniciante: ${def.name} está no nível ${def.level} e você no nível ${att.level}.`;
  }
  if (band === 'blocked' && attackerStronger && !reason) {
    reason = diffPct > P.blockPct
      ? `Diferença de poder de ${diffPct}% (limite ${P.blockPct}%). Você é muito mais forte que ${def.name}.`
      : `Diferença de poder de ${diffPct}% (limite ${P.alertPct}%). Você é muito mais forte que ${def.name}.`;
  }
  return { attPower, defPower, weaker, diffPct, band, attackerStronger, beginner, reason, normalPct: P.normalPct, alertPct: P.alertPct, blockPct: P.blockPct };
}
// Valida um desafio ANTES de gastar energia ou criar a batalha.
// Retorna {check} ou {needsConfirm:true, check}. Bloqueio lança GameError
// e registra a tentativa em S.arena.blockedLog + ledger (monitoramento).
// confirm=true só vale com a confirmação pendente guardada no servidor,
// com os mesmos dados de combate (gearHash) — trocar equipamento, atributo
// ou mandar a requisição direto na API sem passar pela validação não funciona.
function checkChallenge(S, def, vs, isBot, now, c, confirm) {
  ensureArena(S, now); ensureV22(S);
  const check = powerCheck(S, def);
  if (check.band === 'blocked' && check.attackerStronger) {
    const entry = { vs, name: def.name, ts: new Date(now).toISOString(), reason: check.reason, diffPct: check.diffPct, attPower: check.attPower, defPower: check.defPower };
    S.arena.blockedLog = [entry, ...(S.arena.blockedLog || [])].slice(0, 20);
    c.lg.push({ type: 'arena_blocked', xp: 0, gold: 0, ref: vs, note: `Ataque bloqueado vs ${def.name}: ${check.reason}` });
    bad(check.reason);
  }
  // Alerta (16–35%): o desafiante confirma, seja ele o mais fraco (desafia
  // alguém superior) ou o mais forte. Acima de 35% com o desafiante mais
  // fraco, também pede confirmação; só o mais forte é bloqueado.
  const needsAlert = check.band === 'alert' || (check.band === 'blocked' && !check.attackerStronger);
  if (needsAlert) {
    const pend = S.arena.pendingChallenge;
    if (!confirm || !pend || pend.vs !== vs || now - pend.ts > D.POWER_CFG.challengeConfirmMs) {
      S.arena.pendingChallenge = { vs, attPower: check.attPower, defPower: check.defPower, attGear: gearHash(S), defGear: gearHash(def), ts: now };
      return { needsConfirm: true, check };
    }
    // Confirmado: os dados de combate têm que ser idênticos aos validados.
    if (pend.attGear !== gearHash(S) || pend.defGear !== gearHash(def) || pend.attPower !== check.attPower || pend.defPower !== check.defPower) {
      S.arena.pendingChallenge = null;
      bad('Seus dados de combate mudaram após a validação (equipamento ou atributo). Desafie novamente.');
    }
    S.arena.pendingChallenge = null;
  } else {
    S.arena.pendingChallenge = null;
  }
  return { check };
}
// Estatísticas da arena (spec §7): tudo calculado do estado, sem inventar.
function arenaStats(S) {
  ensureArena(S);
  const A = S.arena, total = (A.wins || 0) + (A.losses || 0);
  return {
    wins: A.wins || 0, losses: A.losses || 0, total,
    winRate: total ? Math.round(A.wins / total * 100) : 0,
    streak: A.streak || 0, bestStreak: A.bestStreak || 0,
    points: A.points || 0, weeklyPoints: (A.weekly && A.weekly.points) || 0,
    battlesToday: A.battlesToday || 0, top3: A.top3 || 0,
    history: (A.history || []).slice(0, 20)
  };
}
// Equipamentos visíveis (spec §5): os 6 espaços mapeados para o avatar —
// Cabeça (elmo), Peitoral (armadura), Pernas (botas), Arma, Acessório 1
// (luvas) e Acessório 2 (acessório). Só o item efetivamente equipado aparece.
// Piloto premium: a arma equipada também devolve `model` (arquivo GLB do
// acessório, onde prender e de que lado) para o palco 3D prender a arma
// de verdade na mão — só visual, sem mudar dano, preço ou regras.
function gearVisual(S) {
  ensureEquip(S);
  return D.EQUIP_SLOTS.map(slot => {
    const id = S.equip.gear[slot];
    const g = id ? D.EQUIP[id] : null;
    const pg = (g && D.PREMIUM_CFG && D.PREMIUM_CFG.gear && D.PREMIUM_CFG.gear[id]) || null;
    return { slot, label: D.GEAR_VISUAL_SLOTS[slot] || slot, item: g ? { id, n: g.n, rar: g.rar, color: ['#9aa3b2', '#4ade80', '#3b9eff', '#a855f7', '#f59e0b'][g.rar] || '#9aa3b2' } : null, model: pg ? { file: pg.file, attach: pg.attach, side: pg.side, scale: pg.scale || 1 } : null };
  });
}
// ---------- V2.2: mundo, eventos, missões específicas, lendárias ----------
// Evento global da semana: rotação determinística pela semana do ano
// (mesmo para todos os jogadores, sem precisar de servidor de eventos).
function currentEvent(now) {
  const t = br(now);
  // Evento de Natal 2026: de 19/12 a 26/12 (Brasília) substitui a rotação
  // semanal, com chave de estado própria — resgate 1x no evento inteiro.
  if (t.key >= '2026-12-19' && t.key <= '2026-12-26') return { ...D.CHRISTMAS_EVENT, week: 'natal-2026', need: D.EVENT_NEED };
  const wk = weekKey(t);
  const weekNum = Math.floor(Date.parse(wk + 'T00:00:00Z') / (7 * 864e5));
  const ev = D.EVENTS[((weekNum % D.EVENTS.length) + D.EVENTS.length) % D.EVENTS.length];
  return { ...ev, week: wk, need: D.EVENT_NEED };
}
function ensureEvent(S, now) {
  ensureV22(S);
  const ev = currentEvent(now);
  if (!S.events || S.events.key !== ev.week) S.events = { key: ev.week, joined: false, missions: 0, claimed: false };
  return ev;
}
// Missões específicas para o jogador: classe, nível e rank.
function specificMissions(S) {
  const out = [];
  const cls = S.cls[0];
  if (cls && D.SPECIFIC_MISSIONS.byClass[cls]) out.push(...D.SPECIFIC_MISSIONS.byClass[cls].map(m => ({ ...m, why: `Para ${D.CLASSES[cls].n}` })));
  if (S.level >= 20) out.push({ name: 'Concluir 3 missões difíceis hoje', cat: 'trabalho', xp: 40, why: 'Nível 20+' });
  if (rankOf(S) >= 3) out.push({ name: 'Liderar pelo exemplo: concluir todas as missões de hoje', cat: 'outro', xp: 50, why: 'Rank B+' });
  return out.slice(0, 4);
}
function legendaryProgress(S, id) {
  const def = D.LEGENDARY_MISSIONS.find(l => l.id === id);
  if (!def) return 0;
  if (def.kind === 'arenaWins') return (S.arena && S.arena.wins) || 0;
  if (def.kind === 'clears') return S.clears || 0;
  if (def.kind === 'quests') return (S.ctr && S.ctr.quests) || 0;
  return 0;
}
// Modo história: progresso ao vivo, sem salvar parcial — lê direto de
// S.world.regions[reg] (wins/bossWins da região) e S.clears. ok = todos os
// requisitos do capítulo cumpridos. O nível mínimo é o da região (REGIONS).
function storyProgress(S, id) {
  const def = D.STORY_CHAPTERS.find(c => c.id === id);
  if (!def) return { wins: 0, bossWins: 0, clears: 0, ok: false };
  const st = (S.world && S.world.regions && S.world.regions[def.reg]) || {};
  const wins = st.wins || 0, bossWins = st.bossWins || 0, clears = S.clears || 0;
  return { wins, bossWins, clears, ok: wins >= def.wins && bossWins >= def.bossWins && clears >= (def.clears || 0) };
}
// Conquistas secretas: verificadas a cada ação; o nome só aparece depois
// de desbloqueada (o cliente mostra "???" enquanto secreta).
function checkSecrets(S, c, t) {
  ensureV22(S);
  const vals = { arenaStreak: (S.arena && S.arena.streak) || 0, early: t.sec < 6 * 3600 ? 1 : 0, level: S.level, shadows: (S.shadows || []).length };
  for (const s of D.SECRET_ACH) {
    if (S.secrets[s.id]) continue;
    if ((vals[s.kind] || 0) >= s.need) {
      S.secrets[s.id] = t.key;
      if (!S.titles[s.title]) { S.titles[s.title] = t.key; c.ev.push({ t: 'title', m: `Conquista secreta desbloqueada: ${s.n}! Título "${s.n}" liberado.` }); }
    }
  }
}
function arenaHp(S) { const st = effStats(S); return 120 + S.level * 10 + (st.VIT + st.RES) * 3 + gearBonus(S, 'vit') * 3; }
function arenaDmg(S) { const st = effStats(S); return Math.max(5, 8 + S.level * 1.2 + (st.FOR + st.INT) / 4 + skillSum(S, 'dmg') * 0.5 + gearBonus(S, 'dmg') * 0.5); }
// Soma de bônus de habilidades a partir de um retrato (classe, investidos, nível).
function skillSumSnap(cls, invested, level) {
  let a = 0;
  for (const id in D.SKILLS) {
    const def = D.SKILLS[id];
    if (def.cls !== cls) continue;
    if (level < def.req) continue;
    const inv = (invested && invested[id]) || 0;
    const lv = Math.min(CFG.skillMaxLevel, 1 + Math.floor(inv / CFG.skillSpPerLevel));
    if (lv < 1) continue;
    a += (def.fx.dmg || 0) * lv;
    if (lv >= 5) a += (def.fx5.dmg || 0) * lv;
    if (lv >= 10) a += def.fx10.dmg || 0;
  }
  return Math.min(a, SKILL_CAP.dmg);
}
function arenaHpSnap(level, stats) { return 120 + level * 10 + (stats.VIT + stats.RES) * 3; }
function arenaDmgSnap(level, stats, cls, invested) {
  return Math.max(5, 8 + level * 1.2 + (stats.FOR + stats.INT) / 4 + skillSumSnap(cls, invested, level) * 0.5);
}
// Batalha instantânea no servidor (modo automático antigo / dungeon).
// rng() controla a variação de dano (0,85–1,15). Aplica vantagem de classe
// (±15%) e crítico de equipamento.
// Empate no mesmo turno ou ao fim de 12 turnos: vence o maior poder;
// persistindo, o atacante.
function arenaBattle(att, def, now, rng) {
  const attPower = arenaPower(att), defPower = arenaPower(def);
  let attHp = arenaHp(att), defHp = arenaHp(def);
  const attMax = attHp, defMax = defHp;
  const log = [];
  let win = null, rounds = 0;
  const attMult = classDmgMult(att.cls[0], def.cls[0]);
  const defMult = classDmgMult(def.cls[0], att.cls[0]);
  for (let i = 1; i <= 12; i++) {
    rounds = i;
    let aDmg = Math.round(arenaDmg(att) * attMult * (0.85 + 0.3 * rng()));
    let dDmg = Math.round(arenaDmg(def) * defMult * (0.85 + 0.3 * rng()));
    if (gearBonus(att, 'crit') > 0 && rng() * 100 < gearBonus(att, 'crit')) aDmg = Math.round(aDmg * D.BALANCE.critMult);
    if (gearBonus(def, 'crit') > 0 && rng() * 100 < gearBonus(def, 'crit')) dDmg = Math.round(dDmg * D.BALANCE.critMult);
    defHp -= aDmg; attHp -= dDmg;
    log.push(`Rodada ${i}: você causou ${aDmg} de dano · adversário causou ${dDmg} de dano.`);
    const aDead = attHp <= 0, dDead = defHp <= 0;
    if (aDead && dDead) { win = attPower >= defPower; break; }
    if (dDead) { win = true; break; }
    if (aDead) { win = false; break; }
  }
  if (win === null) {
    const aFrac = attHp / arenaHp(att), dFrac = defHp / arenaHp(def);
    win = aFrac > dFrac || (aFrac === dFrac && attPower >= defPower);
    log.push(win ? 'Vitória por vantagem ao fim dos 12 turnos.' : 'Derrota por desvantagem ao fim dos 12 turnos.');
  }
  return { win, log, rounds, attPower, defPower, attHpLeft: Math.max(0, attHp), defHpLeft: Math.max(0, defHp) };
}

// ---------- arena automática (V2.1) ----------
// A IA escolhe 1 habilidade por turno conforme a estratégia salva no perfil.
// Habilidades ativas só são usadas com energia e cooldown suficientes;
// passivas já entram no dano base (skillSum). Cooldown em rodadas:
// 1800s = 1 rodada, 3600s = 2, 7200s = 4.
function skillCdRounds(def) { return Math.max(1, Math.round((def.cd || 0) / 1800)); }
function autoSkills(S) {
  if (!S.created || !S.cls[0]) return [];
  return Object.entries(D.SKILLS).filter(([, d]) => d.cls === S.cls[0] && d.cat === 'ativa')
    .map(([id, def]) => ({ id, def, lv: skillLevel(S, id) }))
    .filter(s => s.lv >= 1);
}
// Escolhe a habilidade da IA para este turno (ou null = ataque básico).
function autoChooseSkill(S, foe, strategy, energy, cdReady, round, myFrac, foeFrac, rng) {
  const avail = autoSkills(S).filter(s => s.def.cost <= energy && (cdReady[s.id] || 0) <= round);
  if (!avail.length) return null;
  const dmgSkills = avail.filter(s => s.def.use === 'dano');
  const supSkills = avail.filter(s => s.def.use === 'cura' || s.def.use === 'defesa');
  const best = arr => arr.sort((a, b) => (b.def.pot * b.lv) - (a.def.pot * a.lv))[0] || null;
  const bestValue = arr => arr.sort((a, b) => (b.def.pot * b.lv / Math.max(1, b.def.cost)) - (a.def.pot * a.lv / Math.max(1, a.def.cost)))[0] || null;
  const clsAdv = classAdvantage(S.cls[0], foe.cls && foe.cls[0]);
  switch (strategy) {
    case 'ofensiva': return best(dmgSkills);
    case 'defensiva':
      if (myFrac < 0.6 && supSkills.length) return best(supSkills);
      return dmgSkills.sort((a, b) => a.def.cost - b.def.cost)[0] || null;
    case 'tatica':
      if (foeFrac < 0.25) return best(dmgSkills);
      if (myFrac < 0.4 && supSkills.length) return best(supSkills);
      if (clsAdv > 0) return best(dmgSkills);
      return bestValue(avail);
    case 'equilibrada':
    default:
      if (myFrac < 0.35 && supSkills.length) return best(supSkills);
      return best(dmgSkills);
  }
}
// Batalha automática completa no servidor. Retorna o relatório detalhado
// (usado pela arena automática e pelo modo manual contra adversário offline).
function autoBattle(att, def, now, rng) {
  const attStrat = (att.arena && D.ARENA_STRATEGIES[att.arena.strategy]) ? att.arena.strategy : 'equilibrada';
  const defStrat = (def.arena && D.ARENA_STRATEGIES[def.arena.strategy]) ? def.arena.strategy : 'equilibrada';
  const attPower = arenaPower(att), defPower = arenaPower(def);
  let attHp = arenaHp(att), defHp = arenaHp(def);
  const attMax = attHp, defMax = defHp;
  let attEnergy = CFG.energyMax, defEnergy = CFG.energyMax;
  const attCd = {}, defCd = {};
  let attDmg = 0, defDmg = 0, attHeal = 0, defHeal = 0;
  const attSkills = [], defSkills = [];
  const log = [];
  const events = [];
  const clsAdv = classAdvantage(att.cls[0], def.cls[0]);
  const advText = [];
  if (clsAdv > 0) advText.push(`${(D.CLASSES[att.cls[0]] || {}).n || att.cls[0]} tem vantagem sobre ${(D.CLASSES[def.cls[0]] || {}).n || def.cls[0]} (+15% de dano)`);
  else if (clsAdv < 0) advText.push(`${(D.CLASSES[def.cls[0]] || {}).n || def.cls[0]} tem vantagem sobre ${(D.CLASSES[att.cls[0]] || {}).n || att.cls[0]} (−15% de dano)`);
  log.push(`Batalha automática: ${att.name} (${D.ARENA_STRATEGIES[attStrat].n}) vs ${def.name} (${D.ARENA_STRATEGIES[defStrat].n}).${advText.length ? ' ' + advText.join('. ') + '.' : ''}`);
  let win = null, rounds = 0;
  const strike = (actor, foe, strat, energy, cdMap, myHp, myMax, foeHp, foeMax, isAtt) => {
    const myFrac = myHp / myMax, foeFrac = foeHp / foeMax;
    const pick = autoChooseSkill(actor, foe, strat, energy, cdMap, rounds, myFrac, foeFrac, rng);
    let dmg = Math.round(arenaDmg(actor) * (0.85 + 0.3 * rng()));
    let heal = 0, skillName = '', crit = false;
    if (pick) {
      const { def, lv } = pick;
      energy -= def.cost;
      cdMap[pick.id] = rounds + skillCdRounds(def);
      skillName = def.n;
      if (def.use === 'cura') { heal = Math.round(15 * lv); dmg = Math.round(dmg / 2); }
      else if (def.use === 'defesa') { heal = Math.round(5 * lv); dmg = Math.round(dmg / 2); }
      else dmg = Math.round(dmg * (1 + def.pot * lv / 100));
    }
    dmg = Math.round(dmg * classDmgMult(actor.cls[0], foe.cls[0]));
    const critCh = gearBonus(actor, 'crit');
    if (critCh > 0 && rng() * 100 < critCh) { dmg = Math.round(dmg * D.BALANCE.critMult); crit = true; }
    dmg = Math.max(1, dmg);
    foeHp -= dmg;
    if (heal) { myHp = Math.min(myMax, myHp + heal); }
    return { energy, dmg, heal, crit, skillName, skillId: pick ? pick.id : 'basic', myHp, foeHp };
  };
  for (let i = 1; i <= 12; i++) {
    rounds = i;
    const a = strike(att, def, attStrat, attEnergy, attCd, attHp, attMax, defHp, defMax, true);
    attEnergy = a.energy; defHp = a.foeHp; attHp = a.myHp; attDmg += a.dmg; attHeal += a.heal;
    if (a.skillName && !attSkills.includes(a.skillName)) attSkills.push(a.skillName);
    log.push(`Rodada ${i} — ${att.name}${a.skillName ? ' usou ' + a.skillName : ' atacou'}: ${a.dmg} de dano${a.crit ? ' (CRÍTICO)' : ''}${a.heal ? ` · +${a.heal} de vida` : ''}.`);
    events.push(battleEvent(i, 'att', a.skillId, a));
    if (defHp <= 0) { win = true; break; }
    const d = strike(def, att, defStrat, defEnergy, defCd, defHp, defMax, attHp, attMax, false);
    defEnergy = d.energy; attHp = d.foeHp; defHp = d.myHp; defDmg += d.dmg; defHeal += d.heal;
    if (d.skillName && !defSkills.includes(d.skillName)) defSkills.push(d.skillName);
    log.push(`Rodada ${i} — ${def.name}${d.skillName ? ' usou ' + d.skillName : ' atacou'}: ${d.dmg} de dano${d.crit ? ' (CRÍTICO)' : ''}${d.heal ? ` · +${d.heal} de vida` : ''}.`);
    events.push(battleEvent(i, 'def', d.skillId, d));
    if (attHp <= 0) { win = false; break; }
  }
  if (win === null) {
    const aFrac = attHp / attMax, dFrac = defHp / defMax;
    win = aFrac > dFrac || (aFrac === dFrac && attPower >= defPower);
    log.push(win ? 'Vitória por vantagem ao fim dos 12 turnos.' : 'Derrota por desvantagem ao fim dos 12 turnos.');
  }
  return {
    mode: 'auto', win, log, events, rounds, attPower, defPower,
    attHpLeft: Math.max(0, attHp), defHpLeft: Math.max(0, defHp), attMaxHp: attMax, defMaxHp: defMax,
    attDmg, defDmg, attHeal, defHeal, attSkillsUsed: attSkills, defSkillsUsed: defSkills,
    attStrategy: attStrat, defStrategy: defStrat, classAdv: clsAdv,
    durationSec: rounds * 8, energyLeft: { att: attEnergy, def: defEnergy }
  };
}

// ---------- arena por turnos ----------
// Batalha guardada no estado dos dois jogadores (S.arena.battle), com HP,
// turno de quem é (turnUid), log e expiração em 24h. O navegador só escolhe
// a habilidade; todo o cálculo é feito aqui, no servidor.
const ARENA_TURN_EXPIRE_MS = 24 * 3600e3;
// Eventos estruturados da batalha (Frente 1 — Batalhas 3D): um por golpe,
// ao lado do log textual (que continua sendo a fonte de verdade). O cliente
// repete os golpes no palco 3D a partir daqui; batalhas criadas antes desta
// mudança não têm `events` e o cliente recai para o parse do log. Nenhum
// cálculo muda — o evento só registra o que arenaTurnDmg/autoBattle já
// decidiram. {round, actor, skillId, skillName, dmg, heal, crit}.
// actor: 'a'/'b' no manual (lado da batalha), 'att'/'def' no automático.
function pushBattleEvent(b, ev) {
  if (!b) return;
  if (!Array.isArray(b.events)) b.events = [];
  b.events.push(ev);
}
function battleEvent(round, actor, skillId, res) {
  return { round, actor, skillId: skillId || 'basic', skillName: (res && res.skillName) || '', dmg: (res && res.dmg) || 0, heal: (res && res.heal) || 0, crit: !!(res && res.crit) };
}
function battleSnap(S) {
  return { level: S.level, stats: { ...S.stats }, cls: S.cls[0] || '', invested: { ...((S.skills && S.skills.invested) || {}) } };
}
function arenaStartBattle(att, def, vs, isBot, now, selfUid) {
  const a = battleSnap(att), b = def.botSnap ? def.botSnap : battleSnap(def);
  const aHp = arenaHpSnap(a.level, a.stats), bHp = arenaHpSnap(b.level, b.stats);
  return {
    id: 'b-' + now + '-' + vs, mode: 'manual', aUid: selfUid || '', bUid: vs,
    aName: att.name, bName: def.name,
    aCls: a.cls, bCls: b.cls, aLevel: a.level, bLevel: b.level,
    aStats: a.stats, bStats: b.stats, aSkills: a.invested, bSkills: b.invested,
    aStrategy: (att.arena && att.arena.strategy) || 'equilibrada',
    bStrategy: (def.arena && def.arena.strategy) || 'equilibrada',
    aEnergy: CFG.energyMax, bEnergy: CFG.energyMax, aiCd: {},
    aHp, bHp, aMaxHp: aHp, bMaxHp: bHp, turnUid: selfUid || '', round: 1,
    log: [`A batalha começou: ${att.name} vs ${def.name}.`],
    events: [],
    startedAt: now, expiresAt: now + ARENA_TURN_EXPIRE_MS, bot: isBot,
    aPlayed: false, bPlayed: false, status: 'active', winner: null,
    // V2.2: tolerância de desconexão — aiControlled = uid de quem a IA
    // está controlando; disconnectAt = quando o jogador desconectou.
    aiControlled: null, aiTakeoverAt: 0, disconnectAt: 0, disconnectedUid: '', lastTurnAt: now
  };
}
// Dano de um turno: ataque básico ou habilidade ativa desbloqueada.
// Retorna {dmg, heal, log, crit, advantage} — advantage: 1/-1/0 no círculo.
function arenaTurnDmg(actor, foe, skillId, rng) {
  const base = arenaDmgSnap(actor.level, actor.stats, actor.cls, actor.invested);
  let dmg = base, heal = 0, crit = false, note = '';
  if (skillId && skillId !== 'basic') {
    const def = D.SKILLS[skillId];
    if (!def || def.cls !== actor.cls || def.cat !== 'ativa') bad('Habilidade inválida para este turno.');
    const inv = (actor.invested[skillId]) || 0;
    const lv = Math.min(CFG.skillMaxLevel, 1 + Math.floor(inv / CFG.skillSpPerLevel));
    if (actor.level < def.req || lv < 1) bad('Habilidade bloqueada.');
    dmg = Math.round(base * (1 + def.pot * lv / 100));
    if (def.use === 'cura') { heal = Math.round(15 * lv); dmg = Math.round(dmg / 2); note = def.n; }
    else if (def.use === 'defesa') { heal = Math.round(5 * lv); dmg = Math.round(dmg / 2); note = def.n; }
    else note = def.n;
  }
  const clsAdv = classAdvantage(actor.cls, foe.cls);
  dmg = Math.round(dmg * classDmgMult(actor.cls, foe.cls));
  return { dmg: Math.max(1, dmg), heal, crit, advantage: clsAdv, classAdvantage: clsAdv, skillName: note };
}
// Aplica recompensa/penalidade de fim de batalha a um jogador vivo (S).
// half = metade (W.O. por expiração ou defensor offline).
function settleArenaPlayer(S, won, isBot, half, now) {
  const A = D.ARENA_CFG;
  let gold, pts;
  if (won) { gold = half ? Math.floor(A.winGold / 2) : A.winGold; pts = half ? Math.floor(A.winPoints / 2) : A.winPoints; }
  else { gold = half ? -A.defLoseGold : -A.loseGold; pts = half ? -A.defLosePoints : -A.losePoints; }
  S.gold = Math.max(0, S.gold + gold);
  S.arena.points = Math.max(0, (S.arena.points || 0) + pts);
  S.arena.weekly.points = Math.max(0, ((S.arena.weekly && S.arena.weekly.points) || 0) + pts);
  if (won) { S.arena.wins++; S.arena.streak++; S.arena.bestStreak = Math.max(S.arena.bestStreak || 0, S.arena.streak); if (S.arena.weekly) S.arena.weekly.wins = (S.arena.weekly.wins || 0) + 1; if (isBot) S.arena.botWins++; }
  else { S.arena.losses++; S.arena.streak = 0; }
  const ts = new Date(now).toISOString();
  return { gold, points: pts, ts };
}
function arenaBattleView(battle, selfUid) {
  if (!battle) return null;
  const meA = battle.aUid === selfUid;
  return {
    id: battle.id, vs: meA ? battle.bUid : battle.aUid,
    vsName: meA ? battle.bName : battle.aName,
    vsCls: meA ? battle.bCls : battle.aCls, vsLevel: meA ? battle.bLevel : battle.aLevel,
    myCls: meA ? battle.aCls : battle.bCls,
    myHp: meA ? battle.aHp : battle.bHp, myMaxHp: meA ? battle.aMaxHp : battle.bMaxHp,
    foeHp: meA ? battle.bHp : battle.aHp, foeMaxHp: meA ? battle.bMaxHp : battle.aMaxHp,
    myTurn: battle.turnUid === selfUid, round: battle.round, log: battle.log,
    events: battle.events || [],
    expiresAt: battle.expiresAt, status: battle.status, winner: battle.winner,
    startedAt: battle.startedAt
  };
}

// Ranking da arena: pontos, depois vitórias, depois nome. Top 50.
function arenaList(entries) {
  const sorted = [...entries].filter(e => e && e.name).sort((a, b) =>
    (b.points - a.points) || (b.wins - a.wins) || String(a.name).localeCompare(String(b.name), 'pt-BR'));
  return sorted.slice(0, 50).map((e, i) => ({ pos: i + 1, ...e }));
}
// Top 3 semanal: só jogadores reais, por pontos da semana (weeklyPending ou weekly).
function arenaWeeklyWinners(entries) {
  const cands = entries.filter(e => e && !e.bot && e.state && e.state.created)
    .map(e => {
      const A = e.state.arena || {};
      const pending = A.weeklyPending && typeof A.weeklyPending.points === 'number' ? A.weeklyPending.points : null;
      const pts = pending !== null ? pending : (A.weekly ? A.weekly.points || 0 : 0);
      return { uid: e.uid, name: e.state.name, points: pts };
    }).filter(e => e.points > 0)
    .sort((a, b) => (b.points - a.points) || String(a.name).localeCompare(String(b.name), 'pt-BR'));
  return cands.slice(0, 3).map((e, i) => ({ ...e, pos: i + 1, gold: D.ARENA_CFG.weeklyGold[i] }));
}
// Acerto semanal da arena (chamado pelo servidor quando um jogador vira a semana).
// Premia o top 3 real da semana anterior e zera os pontos semanais de todos.
// alreadySettled: a semana já foi premiada — só limpa, sem premiar de novo.
function settleWeeklyArena(entries, newWeekKey, alreadySettled) {
  const winners = alreadySettled ? [] : arenaWeeklyWinners(entries);
  const byUid = {};
  for (const w of winners) byUid[w.uid] = w;
  const changed = [], awards = [];
  for (const e of entries) {
    if (!e || !e.state || !e.state.created) continue;
    const S = e.state; ensureArena(S);
    const hadPending = !!S.arena.weeklyPending;
    const w = byUid[e.uid];
    if (w) {
      S.gold += w.gold; S.arena.top3 = (S.arena.top3 || 0) + 1;
      S.titles['arena_top3'] = newWeekKey; // data da premiação (segunda-feira)
      awards.push({ uid: e.uid, name: S.name, pos: w.pos, gold: w.gold });
    }
    const oldWeekly = S.arena.weekly && S.arena.weekly.key;
    S.arena.weeklyPending = null;
    S.arena.weekly = { key: newWeekKey, points: 0, wins: 0 };
    if (w || hadPending || oldWeekly !== newWeekKey) changed.push(e.uid);
  }
  awards.sort((a, b) => a.pos - b.pos); // ordem do ranking, não da lista de entrada
  return { awards, changed };
}

// ---------- cálculos ----------
const need = CFG.need;
function elapsed(S, id, now) { const t = S.timers[id]; return t ? (t.acc || 0) + (t.start ? (now - t.start) / 1000 : 0) : 0; }
const reqSec = q => q.unit === 'h' ? q.t * 3600 : Math.max(60, Math.round(q.t * 2));
function perf(S) {
  const h = S.hist.slice(-7), tot = h.reduce((a, x) => a + x.total, 0);
  if (h.length < 3 || !tot) return 1;
  const r = h.reduce((a, x) => a + x.done, 0) / tot;
  return r >= 0.85 ? 1.1 : r < 0.5 ? 0.9 : 1;
}
function tgt(S, q) {
  let v = Math.round(q.base * (1 + (S.level - 1) * CFG.scaleT) * perf(S) / q.round) * q.round;
  if (q.cap) v = Math.min(q.cap, v);
  return Math.max(q.base, v);
}
function dayTargets(S) {
  for (const q of S.quests) {
    q.lv = S.level; // nível da missão = nível do personagem ao gerar a missão
    if (q.custom) q.xpv = q.xp;
    else { q.t = tgt(S, q); q.xpv = Math.round(q.xpBase * (1 + (S.level - 1) * CFG.scaleXp)); }
  }
}
const clsList = S => S.cls.map((k, i) => i ? D.EVO[k] : D.CLASSES[k]);
const bsum = (S, k) => clsList(S).reduce((a, c) => a + ((c && c.b[k]) || 0), 0);
function shSum(S, k) {
  let a = 0;
  for (const s of S.shadows) { const h = D.SH[s.i]; if (h.kind === k) a += h.val * (1 + 0.25 * (s.l - 1)); }
  if (k === 'xp') a += Math.floor(S.shadows.length / 3) * 2;
  return Math.min(a, k === 'xp' ? 25 : k === 'gold' ? 30 : 20);
}
function mult(S, cat) {
  const sk = { fisico: 'FOR', mente: 'INT', trabalho: 'DIS', outro: 'DIS' }[cat];
  return 1 + shSum(S, 'xp') / 100 + skillSum(S, 'xp') / 100 + gearBonus(S, 'xp') / 100 + awakenBonus(S).xpPct / 100 + (S.stats[sk] - 10) * 0.01 + (bsum(S, { fisico: 'f', mente: 'm', trabalho: 't' }[cat] || 'z') + bsum(S, 'a')) / 100;
}
const goldMult = S => 1 + (S.stats.AGI - 10) * 0.01 + shSum(S, 'gold') / 100 + skillSum(S, 'gold') / 100 + gearBonus(S, 'gold') / 100 + awakenBonus(S).goldPct / 100 + bsum(S, 'g') / 100;
const penalty = S => Math.max(10, CFG.penBase + S.level * CFG.penLv - (S.stats.RES - 10) - shSum(S, 'pen') - bsum(S, 'p') - skillSum(S, 'pen') - gearBonus(S, 'pen'));
const rankOf = S => { let r = 0; D.RK.forEach((x, i) => { if (S.level >= x.lv && S.clears >= x.cl) r = i; }); return r; };
function nextEvo(S) {
  const t = S.cls.length;
  if (t < 1 || t >= 3 || S.level < CFG.evoLv[t]) return [];
  return Object.keys(D.EVO).filter(k => D.EVO[k].p === S.cls[t - 1]);
}
const objScale = (S, o) => ({
  need: Math.round(o.need * (1 + Math.floor((S.level - 1) / 10) * 0.2)),
  xp: Math.round(o.xp * (1 + (S.level - 1) * 0.03)), gold: Math.round(o.gold * (1 + (S.level - 1) * 0.03))
});
const setDungeon = S => { S.dg = { L: S.level, hp: CFG.dgGoal(S.level) * CFG.hpPer, dmg: 0, claimed: false }; };

function capXp(S, x) { // limite contra inflação: acima do teto diário rende 25%
  const cap = CFG.xpCap(S.level); let g = x;
  if (S.xpToday + x > cap) { const ok = Math.max(0, cap - S.xpToday); g = ok + Math.round((x - ok) * 0.25); }
  S.xpToday += x; return g;
}
function gain(S, x, c) {
  S.xp += x; let up = 0;
  while (S.xp >= need(S.level)) { S.xp -= need(S.level); S.level++; S.points += 3; if (S.skills) S.skills.sp += CFG.spPerLevel; up++; }
  if (up) {
    c.ev.push({ t: 'level', m: `Nível ${S.level}! +${3 * up} pontos de atributo, +${up} SP` });
    if (nextEvo(S).length) c.ev.push({ t: 'info', m: 'Evolução de classe disponível!' });
  }
}
function post(S, c, t) {
  const r = rankOf(S);
  if (r > S.rank) { S.rank = r; c.ev.push({ t: 'rank', m: `Rank ${D.RK[r].k} (${D.RK[r].n})!` }); }
  const g = { level: S.level, rank: S.rank, best: S.best, quests: S.ctr.quests, dg: S.clears, shadows: S.shadows.length, tier: S.cls.length, km: S.ctr.gpsKm, quizzes: S.ctr.quizzes,
    arenaWins: (S.arena && S.arena.wins) || 0, arenaStreak: (S.arena && S.arena.streak) || 0, arenaBotWins: (S.arena && S.arena.botWins) || 0, arenaTop3: (S.arena && S.arena.top3) || 0, season30: (S.titles && S.titles.pass30) ? 1 : 0 };
  if (S.created) for (const T of D.TITLES) if (!S.titles[T.id] && g[T.k] >= T.n_) { S.titles[T.id] = t.key; if (T.gold) { S.gold += T.gold; c.lg.push({ type: 'title', xp: 0, gold: T.gold, ref: T.id, note: `Conquista: ${T.n}` }); } c.ev.push({ t: 'title', m: `Título desbloqueado: ${T.n}${T.gold ? ` (+${T.gold} ouro)` : ''}` }); }
  // V2.2: conquistas secretas e pontos de prestígio (sem reset, só acumulam).
  if (S.created) {
    checkSecrets(S, c, t);
    if (S.level >= D.PRESTIGE_CFG.startLevel) {
      const pts = (S.level - D.PRESTIGE_CFG.startLevel + 1) * D.PRESTIGE_CFG.pointsPerLevel;
      if ((S.prestige.points || 0) < pts) S.prestige.points = pts;
    }
  }
}

// ---------- rollover de dia, semana e mês ----------
function sync(S, now, c) {
  // LEGADO 2026-12-06 (raças removidas do jogo): personagem antigo salvo
  // com campo de raça não quebra — o campo é apagado no carregamento.
  if ('race' in S) delete S.race;
  if ('raceMigrated' in S) delete S.raceMigrated;
  ensureSkills(S); ensureArena(S, now); ensureShop(S, now); ensureEquip(S); ensureV22(S); ensureEvent(S, now); ensureV23(S);
  if (!S.season) S.season = { week: S.wk.key, quests: 0, claimed: [] };
  if (!S.dungeon) S.dungeon = { floor: 1, lastAttempt: { floor: 0, day: '' } };
  if (!S.customDay) S.customDay = { key: S.day, n: 0 };
  if (S.inv && !S.inv.equip) S.inv.equip = [];
  if (!S.equip) S.equip = { frame: '', aura: '', gear: {} };
  if (S.guildId == null) S.guildId = '';
  if (!S.boss) S.boss = { week: '', dmg: 0 };
  if (S.streakShield == null) S.streakShield = false;
  if (!S.protectFree) S.protectFree = { month: '', used: false };
  const t = br(now);
  if (S.day !== t.key) {
    if (S.created) {
      const total = S.quests.length, done = S.quests.filter(q => q.done).length, gap = dayNum(t.key) - dayNum(S.day);
      const miss = done < total;
      S.hist = [...S.hist, { d: S.day, done, total }].slice(-14);
      if (total && !miss && gap === 1) { S.streak++; S.best = Math.max(S.best, S.streak); }
      else if (S.streakShield && gap === 1) { /* proteção de sequência: mantém a sequência por 1 dia falho */ }
      else S.streak = 0;
      if (miss || gap > 1) {
        if (S.streakShield) { S.streakShield = false; c.ev.push({ t: 'info', m: 'Proteção de sequência ativada: sua sequência foi salva!' }); }
        else if (S.inv.shield > 0) { S.inv.shield--; c.ev.push({ t: 'info', m: 'Escudo da penalidade ativado. Nenhum XP perdido.' }); }
        else {
          const p = Math.min(S.xp, penalty(S));
          S.xp -= p;
          if (p) { c.lg.push({ type: 'penalty', xp: -p, gold: 0, note: 'Missões incompletas' }); c.ev.push({ t: 'bad', m: `Penalidade: −${p} XP` }); }
        }
      }
    }
    S.customDay = { key: t.key, n: 0 };
    for (const q of S.quests) { q.done = false; q.earned = 0; q.gold = 0; q.how = ''; }
    S.timers = {}; S.gps = {}; S.gpsAt = {}; S.qa = {}; S.quiz = {}; S.quizOk = {}; S.proofs = {}; S.xpToday = 0; S.day = t.key;
    dayTargets(S); c.fx.push({ blobDel: 'proof:' });
  }
  const wk = weekKey(t); if (S.wk.key !== wk) {
    S.season = { week: wk, quests: 0, claimed: [] };
    // Virada de semana: guarda os pontos da arena da semana anterior para o
    // acerto semanal do servidor e zera os pontos da nova semana.
    if (S.arena.weekly && S.arena.weekly.key && S.arena.weekly.key !== wk) {
      S.arena.weeklyPending = { key: S.arena.weekly.key, points: S.arena.weekly.points || 0 };
    }
    S.arena.weekly = { key: wk, points: 0, wins: 0 };
    S.wk = { key: wk, c: {}, claimed: [], elx: 0 }; setDungeon(S);
  }
  const mk = monthKey(t); if (S.mo.key !== mk) S.mo = { key: mk, c: {}, claimed: [] };
}


// ---------- guilda, chefe semanal e proteção de sequência ----------
// Dano do chefe semanal: cálculo centralizado (nível, atributos, habilidades).
function bossDamage(S) { return Math.max(10, Math.round(arenaDmg(S) * 10 + S.level * 5)); }
function guildWeeklyNeed(members) { return D.GUILD_CFG.weeklyNeedBase + D.GUILD_CFG.weeklyNeedPerMember * Math.max(0, members - 1); }
// ---------- guerra de guildas (semanal) ----------
// Placar de uma guilda na semana: MÉDIA de pontos por membro ativo
// (≥1 missão na semana). Pontos: missão 1, vitória na arena 3, dia de
// ataque ao chefe 2. Membro sem missão não entra na média nem soma pontos
// (os pontos dele só passam a valer se ele fizer ao menos 1 missão).
function guildWarEntry(g) {
  const C = D.GUILD_WAR_CFG;
  const byUid = (g.war && g.war.byUid) || {};
  const act = Object.values(byUid).filter(p => (p.q || 0) >= 1);
  const pts = p => (p.q || 0) * C.questPts + (p.a || 0) * C.arenaWinPts + (p.b || 0) * C.bossDayPts;
  const total = act.reduce((s, p) => s + pts(p), 0);
  return { id: g.id, name: g.name, score: act.length ? Math.round(total / act.length * 100) / 100 : 0, quests: act.reduce((s, p) => s + (p.q || 0), 0), active: act.length, total };
}
// Ranking da guerra: média, depois total de missões, depois nome (mesmo
// padrão de rankList). Guildas sem membro ativo não entram no ranking.
function guildWarRanking(guilds) {
  return guilds.map(guildWarEntry).filter(r => r.active > 0)
    .sort((a, b) => (b.score - a.score) || (b.quests - a.quests) || String(a.name).localeCompare(String(b.name), 'pt-BR'))
    .map((r, i) => ({ ...r, pos: i + 1 }));
}
// Acerto semanal da guerra (espelha settleWeeklyArena, mas puro e sem
// tocar em estados): congela o placar da semana anterior e lista os
// prêmios do Top 3 — só membros AINDA na guilda com ≥ minQuests missões.
// alreadySettled: a semana já foi premiada — devolve o ranking sem prêmios.
// O servidor persiste o resultado em g.warLast e reseta g.war.
function settleGuildWar(guilds, newWeekKey, alreadySettled) {
  const C = D.GUILD_WAR_CFG;
  const old = guilds.filter(g => g.war && g.war.key && g.war.key !== newWeekKey);
  if (!old.length) return { ranking: [], awards: [], oldWeek: null };
  const oldWeek = old[0].war.key;
  const ranking = guildWarRanking(old);
  const awards = [];
  if (!alreadySettled) {
    for (const r of ranking.slice(0, 3)) {
      const g = old.find(x => x.id === r.id);
      const rw = C.rewardTop[r.pos - 1];
      if (!g || !rw) continue;
      const members = new Set(g.members || []);
      for (const [uid, p] of Object.entries((g.war && g.war.byUid) || {})) {
        if (members.has(uid) && (p.q || 0) >= C.minQuests) awards.push({ uid, guildId: g.id, guildName: g.name, pos: r.pos, gold: rw.gold, xp: rw.xp });
      }
    }
  }
  return { ranking, awards, oldWeek };
}
// Divisão da recompensa do chefe: proporcional ao dano, com piso para quem participou.
function bossShares(damageByUid) {
  const entries = Object.entries(damageByUid).filter(([, d]) => d > 0);
  const total = entries.reduce((a, [, d]) => a + d, 0);
  if (!total) return [];
  const floorG = D.BOSS_CFG.floorGold, floorX = D.BOSS_CFG.floorXp;
  let goldLeft = D.BOSS_CFG.rewardGold - floorG * entries.length;
  let xpLeft = D.BOSS_CFG.rewardXp - floorX * entries.length;
  if (goldLeft < 0) goldLeft = 0; if (xpLeft < 0) xpLeft = 0;
  return entries.map(([uid, dmg]) => ({
    uid, dmg, gold: floorG + Math.round(goldLeft * dmg / total), xp: floorX + Math.round(xpLeft * dmg / total)
  })).sort((a, b) => b.dmg - a.dmg);
}

// ---------- recompensas ----------
function finish(S, q, factor, c, rng) {
  let x = Math.round(q.xpv * mult(S, q.cat) * factor);
  if (S.boost) { x *= 2; S.boost = false; c.ev.push({ t: 'info', m: 'Pergaminho consumido: XP em dobro' }); }
  x = capXp(S, x);
  const g = Math.round(q.xpv / 3 * goldMult(S) * factor);
  q.done = true; q.earned = x; q.gold = g; q.how = factor < 1 ? 'declarada' : q.v;
  S.gold += g; S.ctr.quests++; if (!S.season || S.season.week !== S.wk.key) S.season = { week: S.wk.key, quests: 0, claimed: [] }; S.season.quests++; if (factor < 1) S.ctr.declared++;
  // V2.2: missão concluída conta para o evento global da semana (se entrou).
  if (S.events && S.events.joined && !S.events.claimed) S.events.missions = (S.events.missions || 0) + 1;
  S.skills.energy = Math.min(CFG.energyMax, (S.skills.energy || 0) + CFG.energyPerQuest); // concluir missão recarrega energia
  // Recompensa de equipamento: sorteada pelo nível da missão.
  const missionLevel = q.lv || S.level;
  const dropId = rollMissionEquip(S, missionLevel, rng || Math.random);
  if (dropId && grantEquip(S, dropId)) {
    const g = D.EQUIP[dropId];
    c.lg.push({ type: 'equip_drop', xp: 0, gold: 0, ref: dropId, note: `Equipamento dropado: ${g.n} (${equipRarityName(g.rar)})` });
    c.ev.push({ t: 'evolve', m: `Equipamento dropado: ${g.n} (${equipRarityName(g.rar)})! Veja no inventário.` });
  }
  S.dg.dmg = Math.min(S.dg.hp, S.dg.dmg + Math.round(q.xpv * (1 + (S.stats.VIT - 10) * 0.02) * (1 + skillSum(S, 'dmg') / 100) * (1 + gearBonus(S, 'dmg') / 100)));
  for (const P of [S.wk, S.mo]) { P.c[q.cat] = (P.c[q.cat] || 0) + 1; P.c.any = (P.c.any || 0) + 1; }
  c.lg.push({ type: 'quest', ref: String(q.id), xp: x, gold: g, note: q.name });
  c.ev.push({ t: 'quest', m: `+${x} XP, +${g} ouro` });
  gain(S, x, c);
}

const qOf = (S, id) => S.quests.find(q => q.id === +id) || bad('Missão não encontrada.');
// Avatar: pele (6 tons), cabelo (6 cores), estilo de cabelo (0 curto, 1 longo,
// 2 espetado, 3 preso, 4 moicano, 5 topete, 6 trança, 7 careca), olhos
// (6 cores) e vestimenta (armadura, manto, túnica, traje sombra, armadura
// dourada, manto arcano, armadura de couro, traje real). Valores
// inválidos/ausentes viram o padrão (compatível com personagens antigos,
// que só tinham skin/hair).
const AVATAR_OPTS = {
  styles: ['curto', 'longo', 'espetado', 'preso', 'moicano', 'topete', 'tranca', 'careca'],
  hairColors: ['#1a1a1a', '#4a2c12', '#8b5a2b', '#d9b36c', '#c0392b', '#e8e8ee'],
  eyeColors: ['#3b2f2f', '#2f6b3a', '#2f5a8a', '#7a5a2b', '#6b3a8a', '#8a8a8a'],
  outfits: ['armadura', 'manto', 'tunica', 'traje sombra', 'armadura dourada', 'manto arcano', 'armadura de couro', 'traje real']
};
const cleanAvatar = a => {
  a = a || {};
  const n = (v, max) => Math.max(0, Math.min(max, v | 0));
  const m = a.mode === 'photo' ? 'photo' : 'manual';
  const outfit = AVATAR_OPTS.outfits.includes(a.outfit) ? a.outfit : 'armadura';
  return { mode: m, skin: n(a.skin, 5), hair: n(a.hair, 5), style: n(a.style, 7), eyes: n(a.eyes, 5), outfit, consent: m === 'photo' && a.consent === true, rpmUrl: validateAvatarUrl(a.rpmUrl) };
};

function doAct(S, r, now, rng, c) {
  const a = r.a;
  if (!S.created && a !== 'create') bad('Crie seu personagem primeiro.');
  switch (a) {
    case 'create': {
      if (S.created) bad('Personagem já criado.');
      const nm = String(r.name || '').trim().slice(0, 24); if (nm.length < 2) bad('Escolha um nome com pelo menos 2 letras.');
      // Tudo é validado ANTES de qualquer mutação: uma criação recusada
      // (nome duplicado, classe inválida, URL de avatar inválida) não
      // pode deixar o personagem meio-criado (S.created=true sem dados).
      const av = cleanAvatar(r.avatar);
      let intent = '';
      if (r.clsIntent) {
        if (!D.CLASSES[r.clsIntent]) bad('Classe pretendida inválida.');
        intent = r.clsIntent;
      }
      let legacyCls = null;
      if (r.cls) {
        if (!D.CLASSES[r.cls]) bad('Classe inválida.');
        legacyCls = r.cls;
      }
      S.created = true; S.name = nm; S.avatar = av;
      // V2.2 (redesign da criação): a classe na criação é só uma INTENÇÃO
      // (preview). A classe efetiva continua sendo escolhida só no nível 5
      // (chooseClass). A intenção é registrada — nunca concede classe,
      // atributos, habilidades ou SP.
      S.clsIntent = intent;
      if (legacyCls) {
        // Caminho legado / compatível: classe informada na criação (testes e API antiga).
        const cl = D.CLASSES[legacyCls];
        S.cls = [legacyCls]; S.clsIntent = legacyCls; Object.assign(S.stats, cl.stats);
        S.skills = { sp: 0, energy: CFG.energyMax, invested: { [mainSkillId(legacyCls)]: CFG.skillInitialSp }, cd: {}, migrated: true };
        dayTargets(S); setDungeon(S);
        c.ev.push({ t: 'awaken', m: `${nm} despertou como ${cl.n}.` }); break;
      }
      // Novo fluxo: a classe é escolhida no nível 5.
      S.cls = [];
      S.skills = { sp: 0, energy: CFG.energyMax, invested: {}, cd: {}, migrated: false };
      dayTargets(S); setDungeon(S);
      c.ev.push({ t: 'awaken', m: `${nm} despertou.${S.clsIntent ? ` Pretende seguir ${D.CLASSES[S.clsIntent].n} —` : ''} A classe será liberada no nível 5.` }); break;
    }
    case 'chooseClass': {
      if (S.cls.length > 0) bad('Você já escolheu sua classe.');
      if (S.level < 5) bad('A classe é liberada no nível 5.');
      const cl = D.CLASSES[r.cls] || bad('Classe inválida.');
      S.cls = [r.cls];
      for (const k in cl.stats) S.stats[k] = Math.max(S.stats[k], cl.stats[k]);
      // 10 SP iniciais já investidos na habilidade principal (nível 2), exatamente uma vez.
      S.skills = { sp: (S.skills && S.skills.sp) || 0, energy: (S.skills && S.skills.energy) || CFG.energyMax, invested: { [mainSkillId(r.cls)]: CFG.skillInitialSp }, cd: (S.skills && S.skills.cd) || {}, migrated: true };
      c.lg.push({ type: 'class', xp: 0, gold: 0, ref: r.cls, note: `Escolheu a classe ${cl.n}` });
      c.ev.push({ t: 'evolve', m: `Você se tornou ${cl.n}! +10 SP investidos em ${D.SKILLS[mainSkillId(r.cls)].n} (nível 2).` });
      break;
    }
    case 'skillUp': {
      if (!S.cls[0]) bad('Escolha sua classe no nível 5 para usar habilidades.');
      const def = skillDef(r.id) || bad('Habilidade inexistente.');
      if (def.cls !== S.cls[0]) bad('Essa habilidade é de outra classe.');
      const lv = skillLevel(S, r.id);
      if (lv < 1) bad(`Habilidade bloqueada: requer nível ${def.req}.`);
      if (lv >= CFG.skillMaxLevel) bad('Habilidade já está no nível máximo (10).');
      if ((S.skills.sp || 0) < CFG.skillSpPerLevel) bad('SP insuficiente.');
      S.skills.sp -= CFG.skillSpPerLevel;
      S.skills.invested[r.id] = ((S.skills.invested[r.id]) || 0) + CFG.skillSpPerLevel;
      const nl = skillLevel(S, r.id);
      c.lg.push({ type: 'skill', xp: 0, gold: 0, ref: r.id, note: `Evoluir ${def.n} para o nível ${nl}` });
      c.ev.push({ t: 'evolve', m: `${def.n} evoluiu para o nível ${nl}!${nl === 5 ? ' Efeito adicional desbloqueado!' : nl === 7 ? ' Melhoria avançada!' : nl === 10 ? ' DOMÍNIO MÁXIMO!' : ''}` });
      break;
    }
    case 'skillRespec': {
      if (!S.cls[0]) bad('Escolha sua classe no nível 5 para usar habilidades.');
      const def = skillDef(r.id) || bad('Habilidade inexistente.');
      if (def.cls !== S.cls[0]) bad('Essa habilidade é de outra classe.');
      const n = Math.max(0, Math.round(+r.n || CFG.skillSpPerLevel)); // SP a retirar
      if (n <= 0 || n % CFG.skillSpPerLevel) bad('Retire SP em múltiplos de 10.');
      const inv = (S.skills.invested[r.id]) || 0;
      if (inv < n) bad('Você não investiu tantos SP nessa habilidade.');
      const cost = n * CFG.skillRespecGoldPerSp;
      if (S.gold < cost) bad('Ouro insuficiente.');
      S.gold -= cost; S.skills.invested[r.id] = inv - n; S.skills.sp += n;
      c.lg.push({ type: 'skill_respec', xp: 0, gold: -cost, ref: r.id, note: `Redistribuir ${n} SP de ${def.n} (${cost} ouro)` });
      c.ev.push({ t: 'info', m: `${n} SP devolvidos de ${def.n} por ${cost} ouro.` });
      break;
    }
    case 'skillUse': {
      if (!S.cls[0]) bad('Escolha sua classe no nível 5 para usar habilidades.');
      const def = skillDef(r.id) || bad('Habilidade inexistente.');
      if (def.cls !== S.cls[0]) bad('Essa habilidade é de outra classe.');
      if (def.cat === 'passiva') bad('Passivas são aplicadas automaticamente, não são usadas diretamente.');
      const lv = skillLevel(S, r.id);
      if (lv < 1) bad(`Habilidade bloqueada: requer nível ${def.req}.`);
      if ((S.skills.energy || 0) < def.cost) bad('Energia insuficiente.');
      const left = skillCdLeft(S, r.id, now);
      if (left > 0) bad(`Habilidade em recarga: aguarde ${left}s.`);
      S.skills.energy -= def.cost; S.skills.cd[r.id] = now;
      const base = def.use === 'dano' ? 15 + 10 * lv : 8 + 5 * lv;
      const dmg = Math.round(base * (1 + skillSum(S, 'dmg') / 100));
      S.dg.dmg = Math.min(S.dg.hp, S.dg.dmg + dmg);
      if (def.use === 'cura') { const heal = Math.round(15 * lv); c.ev.push({ t: 'quest', m: `${def.n} usada! +${dmg} de dano e +${heal} XP de cura.` }); gain(S, heal, c); }
      else if (def.use === 'defesa') { const heal = Math.round(5 * lv); c.ev.push({ t: 'quest', m: `${def.n} usada! +${dmg} de dano e +${heal} XP.` }); gain(S, heal, c); }
      else c.ev.push({ t: 'quest', m: `${def.n} usada! +${dmg} de dano no chefe.` });
      c.lg.push({ type: 'skill_use', xp: 0, gold: 0, ref: r.id, note: `Usar ${def.n} (nível ${lv})` });
      break;
    }
    case 'arenaFight': {
      // Batalha AUTOMÁTICA 1v1, decidida no servidor pela IA de combate.
      // r.defender / r.selfUid são injetados pelo servidor (nunca confiados
      // no que vem do navegador). r.idem é a chave de idempotência do
      // cliente: repetir a mesma batalha não duplica recompensas.
      const A = D.ARENA_CFG, vs = String(r.vs || '');
      if (!vs) bad('Escolha um adversário.');
      ensureArena(S, now);
      const idem = String(r.idem || '');
      if (idem && (S.arena.processed || []).includes(idem)) bad('Batalha já processada.');
      if ((S.skills.energy || 0) < A.energyCost) bad('Energia insuficiente para batalhar (20).');
      if ((S.arena.battlesToday || 0) >= A.maxBattlesDay) bad('Limite diário de batalhas da arena atingido (5).');
      const last = (S.arena.lastVs && S.arena.lastVs[vs]) || 0;
      if (now - last < A.cooldownMs) bad(`Aguarde ${Math.ceil((A.cooldownMs - (now - last)) / 60000)} min para desafiar este adversário de novo.`);
      let def, isBot = false;
      if (vs.startsWith('bot:')) {
        const bot = D.BOTS.find(b => b.id === vs) || bad('Bot inexistente.');
        def = botState(bot, S.level, now); isBot = true;
      } else {
        if (r.selfUid && vs === r.selfUid) bad('Você não pode desafiar a si mesmo.');
        if (!r.defender || !r.defender.created) bad('Adversário não encontrado.');
        def = r.defender;
        ensureArena(def, now);
        if ((def.arena.defendedToday || 0) >= A.maxDefensesDay) bad('Este jogador já foi desafiado 3 vezes hoje.');
      }
      // V2.2: comparação de poder / alerta de perigo / proteção de iniciante.
      // Antes de gastar energia: bloqueio lança erro (e registra a tentativa);
      // alerta devolve a tela de perigo sem criar a batalha. Só vale para
      // jogadores reais: adversários simulados escalam com o desafiante e
      // são oponentes do sistema, não PvP entre jogadores.
      if (!isBot) {
        const chk = checkChallenge(S, def, vs, isBot, now, c, !!r.confirm);
        if (chk.needsConfirm) { c.danger = { ...chk.check, name: def.name, vs, mode: 'auto' }; break; }
      }
      S.skills.energy -= A.energyCost;
      S.arena.battlesToday = (S.arena.battlesToday || 0) + 1;
      S.arena.lastVs[vs] = now;
      if (idem) S.arena.processed = [idem, ...(S.arena.processed || [])].slice(0, 20);
      // A IA joga pelos dois lados com a estratégia salva no perfil de cada
      // um (Equilibrada quando não escolhida). O defensor está offline:
      // metade da penalidade se perder, metade da recompensa se vencer.
      const b = autoBattle(S, def, now, rng);
      const report = {
        id: 'auto-' + now + '-' + vs, mode: 'auto', vs, name: def.name, bot: isBot, win: b.win,
        log: b.log, events: b.events, rounds: b.rounds, attPower: b.attPower, defPower: b.defPower,
        attCls: (S.cls && S.cls[0]) || '', defCls: (def.cls && def.cls[0]) || '',
        attHp: b.attHpLeft, defHp: b.defHpLeft, attMaxHp: b.attMaxHp, defMaxHp: b.defMaxHp,
        attDmg: b.attDmg, defDmg: b.defDmg, attHeal: b.attHeal, defHeal: b.defHeal,
        attSkills: b.attSkillsUsed, defSkills: b.defSkillsUsed,
        myStrategy: b.attStrategy, foeStrategy: b.defStrategy,
        classAdv: b.classAdv, durationSec: b.durationSec, ts: new Date(now).toISOString()
      };
      let aGold, aPts, dGold = 0, dPts = 0;
      if (b.win) { aGold = A.winGold; aPts = A.winPoints; if (!isBot) { dGold = -A.defLoseGold; dPts = -A.defLosePoints; } }
      else { aGold = -A.loseGold; aPts = -A.losePoints; if (!isBot) { dGold = A.defWinGold; dPts = A.defWinPoints; } }
      report.gold = aGold; report.points = aPts;
      S.gold = Math.max(0, S.gold + aGold);
      S.arena.points = Math.max(0, S.arena.points + aPts);
      S.arena.weekly.points = Math.max(0, (S.arena.weekly.points || 0) + aPts);
      if (b.win) {
        S.arena.wins++; S.arena.streak++; S.arena.bestStreak = Math.max(S.arena.bestStreak || 0, S.arena.streak);
        S.arena.weekly.wins = (S.arena.weekly.wins || 0) + 1; // guerra de guildas
        c.warArenaWin = true; // o servidor soma 3 pts na guerra da guilda
        if (isBot) S.arena.botWins++;
      } else { S.arena.losses++; S.arena.streak = 0; }
      const ts = new Date(now).toISOString();
      S.arena.history = [{ vs, name: def.name, bot: isBot, win: b.win, gold: aGold, points: aPts, mode: 'auto', strategy: b.attStrategy, foeStrategy: b.defStrategy, ts }, ...(S.arena.history || [])].slice(0, 20);
      S.arena.lastBattle = report;
      c.lg.push({ type: 'arena', xp: 0, gold: aGold, ref: vs, note: `Arena automática vs ${def.name}: ${b.win ? 'vitória' : 'derrota'} (${aPts >= 0 ? '+' : ''}${aPts} pts)` });
      c.ev.push({ t: b.win ? 'quest' : 'bad', m: b.win ? `Vitória na arena contra ${def.name}! +${aGold} ouro, +${aPts} pontos.` : `Derrota na arena contra ${def.name}. ${aGold} ouro, ${aPts} pontos.` });
      if (!isBot) {
        def.gold = Math.max(0, def.gold + dGold);
        def.arena.points = Math.max(0, def.arena.points + dPts);
        def.arena.weekly.points = Math.max(0, (def.arena.weekly.points || 0) + dPts);
        def.arena.defendedToday = (def.arena.defendedToday || 0) + 1;
        if (b.win) { def.arena.losses++; def.arena.streak = 0; }
        else { def.arena.wins++; def.arena.streak++; def.arena.bestStreak = Math.max(def.arena.bestStreak || 0, def.arena.streak); def.arena.weekly.wins = (def.arena.weekly.wins || 0) + 1; c.defenderWarWin = true; }
        def.arena.history = [{ vs: r.selfUid || '', name: S.name, bot: false, win: !b.win, gold: dGold, points: dPts, offline: true, mode: 'auto', strategy: b.defStrategy, ts }, ...(def.arena.history || [])].slice(0, 20);
        c.defender = { uid: vs, win: !b.win, gold: dGold, points: dPts, offline: true };
        c.defenderLg = [{ type: 'arena', xp: 0, gold: dGold, ref: r.selfUid || '', note: `Arena: defesa automática contra ${S.name} (${!b.win ? 'vitória' : 'derrota'} offline, ${dPts >= 0 ? '+' : ''}${dPts} pts)` }];
      }
      break;
    }
    case 'arenaStrategy': {
      // Estratégia da IA de combate, escolhida ANTES da batalha e salva no perfil.
      const st = String(r.strategy || '');
      if (!D.ARENA_STRATEGIES[st]) bad('Estratégia inválida.');
      ensureArena(S, now);
      S.arena.strategy = st;
      c.ev.push({ t: 'info', m: `Estratégia da arena: ${D.ARENA_STRATEGIES[st].n}.` });
      break;
    }
    case 'awakenClaim': {
      // V2.2: Despertar — estágios por requisitos e desafios. Bônus limitados
      // (+2% XP/ouro por estágio, máx. 8%), sem dano direto em PvP.
      ensureV22(S);
      const next = D.AWAKEN_STAGES[(S.awaken.stage || 0)];
      if (!next) bad('Você já alcançou o Despertar máximo.');
      const wins = (S.arena && S.arena.wins) || 0;
      if (S.level < next.lv) bad(`O ${next.n} exige nível ${next.lv}.`);
      if (wins < next.wins) bad(`O ${next.n} exige ${next.wins} vitórias na arena.`);
      if ((S.clears || 0) < next.clears) bad(`O ${next.n} exige ${next.clears} chefes derrotados.`);
      S.awaken.stage = next.stage; S.awaken.claimedAt = new Date(now).toISOString();
      S.titles[next.title] = br(now).key;
      if (next.frame) S.equip.frame = next.frame;
      if (next.aura) S.equip.aura = next.aura;
      c.lg.push({ type: 'awaken', xp: 0, gold: 0, ref: 'awaken' + next.stage, note: `Despertar ${next.stage}: ${next.n}` });
      c.ev.push({ t: 'awaken', m: `${next.n} desbloqueado! +${next.xpPct}% XP, +${next.goldPct}% ouro, título especial, nova moldura e aura.` });
      break;
    }
    case 'regionFight': {
      // V2.2: exploração do mundo — 1 região por vez, 3 tentativas/dia,
      // custo 10 de energia. A dificuldade acompanha o nível do jogador.
      ensureV22(S);
      const reg = D.REGIONS.find(x => x.id === String(r.region || ''));
      if (!reg) bad('Região não encontrada.');
      if (S.level < reg.req) bad(`A ${reg.n} exige nível ${reg.req}.`);
      if ((S.skills.energy || 0) < 10) bad('Energia insuficiente para explorar (10).');
      const day = br(now).key;
      const st = S.world.regions[reg.id] || (S.world.regions[reg.id] = { wins: 0, bossWins: 0, lastDay: '', triesToday: 0 });
      if (st.lastDay !== day) { st.lastDay = day; st.triesToday = 0; }
      if (st.triesToday >= 3) bad('Você já explorou esta região 3 vezes hoje.');
      S.skills.energy -= 10; st.triesToday++;
      const foePower = reg.diff + S.level * 8;
      const myPower = combatPower(S);
      const winChance = Math.max(0.15, Math.min(0.9, 0.5 + (myPower - foePower) / (foePower * 2)));
      const won = rng() < winChance;
      const isBoss = (st.wins + 1) % 5 === 0;
      const xp = Math.round((isBoss ? 300 : 100) * reg.xpMult * (1 + (S.level - 1) * 0.02));
      const gold = Math.round((isBoss ? 300 : 100) * reg.goldMult);
      if (won) {
        st.wins++;
        if (isBoss) { st.bossWins++; c.ev.push({ t: 'quest', m: `Chefe da ${reg.n} derrotado: ${reg.boss}! +${xp} XP, +${gold} ouro.` }); }
        else c.ev.push({ t: 'quest', m: `Vitória na ${reg.n}! +${xp} XP, +${gold} ouro.` });
        S.gold += gold;
        c.lg.push({ type: 'region', xp, gold, ref: reg.id, note: `${reg.n}: vitória${isBoss ? ' contra o chefe ' + reg.boss : ''}` });
        gain(S, capXp(S, xp), c);
      } else {
        c.ev.push({ t: 'bad', m: `Derrota na ${reg.n}. O inimigo era forte demais — suba de nível e tente de novo.` });
        c.lg.push({ type: 'region', xp: 0, gold: 0, ref: reg.id, note: `${reg.n}: derrota` });
      }
      break;
    }
    case 'eventJoin': {
      // V2.2: entrar no evento global da semana (1x por semana, sem custo).
      const ev = ensureEvent(S, now);
      if (S.events.joined) bad(ev.id === 'natal' ? 'Você já entrou no Evento de Natal.' : 'Você já entrou no evento desta semana.');
      S.events.joined = true; S.events.missions = 0;
      c.ev.push({ t: 'info', m: `Você entrou no evento "${ev.n}"! Conclua ${ev.need} missões ${ev.id === 'natal' ? 'durante o evento' : 'nesta semana'} para resgatar a recompensa.` });
      break;
    }
    case 'eventClaim': {
      // V2.2: resgatar a recompensa do evento — só 1x por semana e só com
      // participação (5 missões concluídas na semana). Sem repetição.
      const ev = ensureEvent(S, now);
      if (!S.events.joined) bad('Entre no evento primeiro.');
      if (S.events.claimed) bad(ev.id === 'natal' ? 'Recompensa do Evento de Natal já resgatada (só 1x no evento).' : 'Recompensa desta semana já resgatada (só 1x por semana).');
      if ((S.events.missions || 0) < ev.need) bad(`Faltam ${ev.need - (S.events.missions || 0)} missões para resgatar a recompensa do evento.`);
      S.events.claimed = true;
      S.gold += ev.gold;
      c.lg.push({ type: 'event', xp: ev.xp, gold: ev.gold, ref: ev.id, note: `Evento ${ev.n}: recompensa resgatada` });
      gain(S, capXp(S, ev.xp), c);
      c.ev.push({ t: 'quest', m: `Recompensa do evento "${ev.n}" resgatada! +${ev.xp} XP, +${ev.gold} ouro.` });
      // Evento com título exclusivo (ex.: Natal 2026): concede junto, 1x.
      if (ev.title && !S.titles[ev.title]) {
        S.titles[ev.title] = br(now).key;
        const tt = D.TITLES.find(x => x.id === ev.title);
        c.ev.push({ t: 'title', m: `Título exclusivo desbloqueado: ${tt ? tt.n : ev.title}!` });
      }
      break;
    }
    case 'legendaryClaim': {
      // V2.2: missão lendária — nível 30+, 1x cada, nunca repete.
      ensureV22(S);
      const def = D.LEGENDARY_MISSIONS.find(l => l.id === String(r.id || ''));
      if (!def) bad('Missão lendária não encontrada.');
      if (S.legendary[def.id]) bad('Missão lendária já concluída (só 1x).');
      if (S.level < def.lv) bad(`"${def.n}" exige nível ${def.lv}.`);
      const prog = legendaryProgress(S, def.id);
      if (prog < def.need) bad(`Faltam ${def.need - prog} para concluir "${def.n}".`);
      S.legendary[def.id] = br(now).key;
      S.titles[def.title] = br(now).key;
      S.gold += def.gold;
      c.lg.push({ type: 'legendary', xp: def.xp, gold: def.gold, ref: def.id, note: `Missão lendária concluída: ${def.n}` });
      gain(S, capXp(S, def.xp), c);
      c.ev.push({ t: 'title', m: `Missão lendária concluída: ${def.n}! +${def.xp} XP, +${def.gold} ouro e título exclusivo.` });
      break;
    }
    case 'storyClaim': {
      // Modo história: capítulo 1x, com região desbloqueada por nível e
      // progresso completo (vitórias/chefes da região + chefes de dungeon).
      ensureV22(S);
      const def = D.STORY_CHAPTERS.find(c => c.id === String(r.id || ''));
      if (!def) bad('Capítulo da história não encontrado.');
      if (S.story.done[def.id]) bad('Capítulo já concluído (só 1x).');
      const reg = D.REGIONS.find(x => x.id === def.reg);
      if (reg && S.level < reg.req) bad(`"${def.n}" exige nível ${reg.req} (${reg.n} ainda bloqueada).`);
      const prog = storyProgress(S, def.id);
      if (!prog.ok) {
        const miss = [];
        if (prog.wins < def.wins) miss.push(`${def.wins - prog.wins} vitória(s) na ${reg ? reg.n : def.reg}`);
        if (prog.bossWins < def.bossWins) miss.push(`${def.bossWins - prog.bossWins} chefe(s) da ${reg ? reg.n : def.reg}`);
        if (prog.clears < (def.clears || 0)) miss.push(`${(def.clears || 0) - prog.clears} chefe(s) de dungeon`);
        bad(`Falta(m) ${miss.join(', ')} para concluir "${def.n}".`);
      }
      S.story.done[def.id] = br(now).key;
      S.titles[def.title] = br(now).key;
      S.gold += def.gold;
      let equipMsg = '';
      if (def.equipRar != null) {
        // Cap4: equipamento épico do pool da classe (sem duplicar o que o
        // jogador já tem); se ele já tem todos os épicos, só não há extra.
        const pool = equipDropPool(S, def.equipRar);
        if (pool.length) { const gid = pool[0][0]; if (grantEquip(S, gid)) equipMsg = `, o equipamento épico ${D.EQUIP[gid].n}`; }
      }
      c.lg.push({ type: 'story', xp: def.xp, gold: def.gold, ref: def.id, note: `Capítulo da história concluído: ${def.n}` });
      gain(S, capXp(S, def.xp), c);
      c.ev.push({ t: 'title', m: `Capítulo concluído: ${def.n}! +${def.xp} XP, +${def.gold} ouro${equipMsg} e título exclusivo.` });
      break;
    }
    case 'arenaStart': {
      // Inicia uma batalha por turnos. r.defender / r.selfUid são injetados
      // pelo servidor (nunca confiados no que vem do navegador).
      const A = D.ARENA_CFG, vs = String(r.vs || '');
      if (!vs) bad('Escolha um adversário.');
      ensureArena(S, now);
      if (S.arena.battle && S.arena.battle.status === 'active') bad('Você já tem uma batalha ativa. Termine-a antes de desafiar outro.');
      if ((S.skills.energy || 0) < A.energyCost) bad('Energia insuficiente para batalhar (20).');
      if ((S.arena.battlesToday || 0) >= A.maxBattlesDay) bad('Limite diário de batalhas da arena atingido (5).');
      const last = (S.arena.lastVs && S.arena.lastVs[vs]) || 0;
      if (now - last < A.cooldownMs) bad(`Aguarde ${Math.ceil((A.cooldownMs - (now - last)) / 60000)} min para desafiar este adversário de novo.`);
      let def, isBot = false;
      if (vs.startsWith('bot:')) {
        const bot = D.BOTS.find(b => b.id === vs) || bad('Bot inexistente.');
        def = botState(bot, S.level, now); isBot = true;
      } else {
        if (r.selfUid && vs === r.selfUid) bad('Você não pode desafiar a si mesmo.');
        if (!r.defender || !r.defender.created) bad('Adversário não encontrado.');
        ensureArena(r.defender, now);
        if ((r.defender.arena.defendedToday || 0) >= A.maxDefensesDay) bad('Este jogador já foi desafiado 3 vezes hoje.');
        if (r.defender.arena.battle && r.defender.arena.battle.status === 'active') bad('Este jogador já está em uma batalha.');
        def = r.defender;
      }
      // V2.2: comparação de poder / alerta / proteção (antes de gastar energia).
      // Só para jogadores reais (ver arenaFight: bots são oponentes do sistema).
      if (!isBot) {
        const chk2 = checkChallenge(S, def, vs, isBot, now, c, !!r.confirm);
        if (chk2.needsConfirm) { c.danger = { ...chk2.check, name: def.name, vs, mode: 'manual' }; break; }
      }
      S.skills.energy -= A.energyCost;
      S.arena.battlesToday = (S.arena.battlesToday || 0) + 1;
      S.arena.lastVs[vs] = now;
      const battle = arenaStartBattle(S, def, vs, isBot, now, r.selfUid || '');
      S.arena.battle = battle;
      if (!isBot) {
        r.defender.arena.defendedToday = (r.defender.arena.defendedToday || 0) + 1;
        r.defender.arena.battle = battle;
        c.defenderBattle = battle; c.defenderUid = vs;
      }
      c.ev.push({ t: 'quest', m: `Batalha iniciada contra ${def.name}! É o seu turno — escolha um ataque.` });
      break;
    }
    case 'arenaTurn': {
      // Um turno da batalha: o jogador escolhe 1 ataque/habilidade.
      // r.defender / r.selfUid são injetados pelo servidor.
      ensureArena(S, now);
      const b = S.arena.battle;
      if (!b || b.status !== 'active') bad('Nenhuma batalha ativa.');
      const selfUid = r.selfUid || '';
      const meA = b.aUid === selfUid;
      if (!meA && b.bUid !== selfUid) bad('Você não participa desta batalha.');
      const foeName = meA ? b.bName : b.aName;
      const foeUid = meA ? b.bUid : b.aUid;
      // V2.2: desconexão e retorno de conexão no combate manual.
      // disconnect: marca a queda; o estado da batalha é preservado e a
      // derrota não some — após a tolerância, a IA assume o turno.
      if (r.disconnect) {
        b.disconnectAt = now; b.disconnectedUid = selfUid;
        b.log.push(`${S.name} desconectou. A batalha fica salva — após ${Math.round(D.POWER_CFG.disconnectToleranceMs / 1000)}s sem retorno, a IA assume o turno dele.`);
        S.arena.battle = b;
        if (!b.bot && r.defender) { r.defender.arena.battle = b; c.defenderBattle = b; c.defenderUid = foeUid; }
        break;
      }
      // reconnect: reassume o controle quando seguro (batalha ativa e a IA
      // estava controlando este jogador). Se a batalha já acabou, nada muda.
      if (r.reconnect) {
        if (b.aiControlled === selfUid) {
          b.aiControlled = null; b.disconnectAt = 0; b.disconnectedUid = '';
          b.log.push(`${S.name} reconectou e reassumiu o controle da batalha.`);
          c.ev.push({ t: 'info', m: 'Você reconectou e reassumiu o controle da batalha.' });
        } else c.ev.push({ t: 'info', m: 'Conexão restabelecida. A batalha continua de onde parou.' });
        S.arena.battle = b;
        if (!b.bot && r.defender) { r.defender.arena.battle = b; c.defenderBattle = b; c.defenderUid = foeUid; }
        break;
      }
      const finishBattle = (winnerUid, half, reason) => {
        const meWon = winnerUid === selfUid;
        const res = settleArenaPlayer(S, meWon, b.bot, half, now);
        if (meWon) c.warArenaWin = true; // o servidor soma 3 pts na guerra da guilda
        b.status = half ? 'expired' : 'finished'; b.winner = winnerUid;
        b.log.push(reason);
        S.arena.history = [{ vs: foeUid, name: foeName, bot: b.bot, win: meWon, gold: res.gold, points: res.points, wo: half, mode: 'manual', strategy: meA ? b.aStrategy : b.bStrategy, ts: res.ts }, ...(S.arena.history || [])].slice(0, 20);
        S.arena.lastBattle = { vs: foeUid, name: foeName, bot: b.bot, win: meWon, log: [...b.log], events: [...(b.events || [])], attHp: meA ? b.aHp : b.bHp, defHp: meA ? b.bHp : b.aHp, ts: res.ts, mode: 'manual', myStrategy: meA ? b.aStrategy : b.bStrategy, foeStrategy: meA ? b.bStrategy : b.aStrategy, rounds: b.round };
        c.lg.push({ type: 'arena', xp: 0, gold: res.gold, ref: foeUid, note: `Arena vs ${foeName}: ${meWon ? 'vitória' : 'derrota'} (${res.points >= 0 ? '+' : ''}${res.points} pts)${half ? ' (W.O.)' : ''}` });
        if (!b.bot && r.defender) {
          const dRes = settleArenaPlayer(r.defender, !meWon, false, half, now);
          if (!meWon) c.defenderWarWin = true; // defensor venceu: 3 pts na guerra da guilda dele
          r.defender.arena.history = [{ vs: selfUid, name: S.name, bot: false, win: !meWon, gold: dRes.gold, points: dRes.points, wo: half, mode: 'manual', ts: dRes.ts }, ...(r.defender.arena.history || [])].slice(0, 20);
          r.defender.arena.battle = b;
          c.defenderBattle = b; c.defenderUid = foeUid;
          c.defenderLg = [{ type: 'arena', xp: 0, gold: dRes.gold, ref: selfUid, note: `Arena: ${!meWon ? 'vitória' : 'derrota'} contra ${S.name} (${dRes.points >= 0 ? '+' : ''}${dRes.points} pts)${half ? ' (W.O.)' : ''}` }];
        }
        S.arena.battle = null;
        c.ev.push({ t: meWon ? 'quest' : 'bad', m: meWon ? `Vitória na arena contra ${foeName}! +${res.gold} ouro, +${res.points} pontos.` : `Derrota na arena contra ${foeName}. ${res.gold} ouro, ${res.points} pontos.` });
      };
      if (now > b.expiresAt) {
        // Expirou (24h sem jogar): o desafiante vence por W.O. com metade.
        finishBattle(b.aUid, true, 'Batalha expirada (24h sem jogar): vitória por W.O. do desafiante, com metade da recompensa.');
        break;
      }
      // V2.2: tolerância de desconexão. Não é o meu turno, o adversário
      // está offline há mais que a tolerância: a IA joga o turno dele e o
      // turno volta para mim. A batalha não trava e a desconexão não evita
      // a derrota — a IA pode vencer por ele.
      if (b.turnUid !== selfUid) {
        const foeOffline = !b.bot && r.defenderOnline === false;
        const sinceLast = now - (b.lastTurnAt || b.startedAt);
        if (foeOffline && sinceLast > D.POWER_CFG.disconnectToleranceMs) {
          const aiSide = meA ? 'b' : 'a';
          const aiActor = meA ? { level: b.bLevel, stats: b.bStats, cls: b.bCls, invested: b.bSkills, name: b.bName } : { level: b.aLevel, stats: b.aStats, cls: b.aCls, invested: b.aSkills, name: b.aName };
          const aiFoe = meA ? { level: b.aLevel, stats: b.aStats, cls: b.aCls, invested: b.aSkills, name: b.aName } : { level: b.bLevel, stats: b.bStats, cls: b.bCls, invested: b.bSkills, name: b.bName };
          const aiState = { created: true, level: aiActor.level, cls: [aiActor.cls], skills: { invested: aiActor.invested } };
          const aiStrat = meA ? (b.bStrategy || 'equilibrada') : (b.aStrategy || 'equilibrada');
          const aiEnergyKey = meA ? 'bEnergy' : 'aEnergy';
          if (b[aiEnergyKey] == null) b[aiEnergyKey] = CFG.energyMax;
          const aiCd = b.aiCd || (b.aiCd = {});
          const aiHp = meA ? b.bHp : b.aHp, aiMax = meA ? b.bMaxHp : b.aMaxHp;
          const myHp = meA ? b.aHp : b.bHp, myMax = meA ? b.aMaxHp : b.bMaxHp;
          const pick = autoChooseSkill(aiState, { cls: [aiFoe.cls] }, aiStrat, b[aiEnergyKey], aiCd, b.round, aiHp / aiMax, myHp / myMax, rng);
          let aiSkill = 'basic';
          if (pick) { aiSkill = pick.id; b[aiEnergyKey] -= pick.def.cost; aiCd[pick.id] = b.round + skillCdRounds(pick.def); }
          // applyTurn está definido abaixo; replica-se a chamada via closure
          // atrasada: usa arenaTurnDmg diretamente aqui.
          const res = arenaTurnDmg(aiActor, aiFoe, aiSkill, rng);
          const defKey = aiSide === 'a' ? 'b' : 'a';
          b[defKey + 'Hp'] = Math.max(0, b[defKey + 'Hp'] - res.dmg);
          if (res.heal) b[aiSide + 'Hp'] = Math.min(b[aiSide + 'MaxHp'], b[aiSide + 'Hp'] + res.heal);
          b.log.push(`Turno ${b.round}: ${aiActor.name}${res.skillName ? ' usou ' + res.skillName : ' atacou'} e causou ${res.dmg} de dano${res.crit ? ' (CRÍTICO!)' : ''}.`);
          pushBattleEvent(b, battleEvent(b.round, aiSide, aiSkill, res));
          b.log.push(`(A IA assumiu o turno de ${aiActor.name} — desconectado há mais de ${Math.round(D.POWER_CFG.disconnectToleranceMs / 1000)}s, estratégia ${D.ARENA_STRATEGIES[aiStrat].n}.)`);
          b.aiControlled = foeUid; b.aiTakeoverAt = now; b.lastTurnAt = now;
          const myHpNow = meA ? b.aHp : b.bHp;
          if (myHpNow <= 0) { finishBattle(foeUid, false, `${foeName} venceu a batalha!`); break; }
          b.turnUid = selfUid; b.round++;
          S.arena.battle = b;
          if (r.defender) { r.defender.arena.battle = b; c.defenderBattle = b; c.defenderUid = foeUid; }
          c.ev.push({ t: 'info', m: `A IA assumiu o turno de ${foeName} (desconectado). Agora é a sua vez.` });
          break;
        }
        bad('Não é o seu turno.');
      }
      // V2.2: se a IA estava controlando este jogador e ele voltou a jogar,
      // ele reassume o controle no próprio turno (quando seguro).
      if (b.aiControlled === selfUid) {
        b.aiControlled = null; b.disconnectAt = 0; b.disconnectedUid = '';
        b.log.push(`${S.name} reconectou e reassumiu o controle da batalha.`);
      }
      const actor = meA ? { level: b.aLevel, stats: b.aStats, cls: b.aCls, invested: b.aSkills, name: b.aName } : { level: b.bLevel, stats: b.bStats, cls: b.bCls, invested: b.bSkills, name: b.bName };
      const foe = meA ? { level: b.bLevel, stats: b.bStats, cls: b.bCls, invested: b.bSkills, name: b.bName } : { level: b.aLevel, stats: b.aStats, cls: b.aCls, invested: b.aSkills, name: b.aName };
      let skillId = r.skillId || r.skill || 'basic';
      if (skillId && skillId !== 'basic') {
        const def = D.SKILLS[skillId] || bad('Habilidade inexistente.');
        if (def.cls !== actor.cls) bad('Essa habilidade é de outra classe.');
        if (def.cat === 'passiva') bad('Passivas são aplicadas automaticamente, não são usadas diretamente.');
        const inv = (actor.invested[skillId]) || 0;
        const lv = Math.min(CFG.skillMaxLevel, 1 + Math.floor(inv / CFG.skillSpPerLevel));
        if (actor.level < def.req || lv < 1) bad('Habilidade bloqueada.');
        if ((S.skills.energy || 0) < def.cost) bad('Energia insuficiente para usar esta habilidade.');
        const left = skillCdLeft(S, skillId, now);
        if (left > 0) bad(`Habilidade em recarga: aguarde ${left}s.`);
        S.skills.energy -= def.cost; S.skills.cd[skillId] = now;
      }
      const applyTurn = (att, defSide, sid, attSide) => {
        const res = arenaTurnDmg(att, defSide, sid, rng);
        // Aplica pelo lado: quem ataca é o lado passado (a ou b).
        const defSideKey = attSide === 'a' ? 'b' : 'a';
        b[defSideKey + 'Hp'] = Math.max(0, b[defSideKey + 'Hp'] - res.dmg);
        if (res.heal) b[attSide + 'Hp'] = Math.min(b[attSide + 'MaxHp'], b[attSide + 'Hp'] + res.heal);
        const skillTxt = res.skillName ? ` usou ${res.skillName}` : ' atacou';
        b.log.push(`Turno ${b.round}: ${att.name}${skillTxt} e causou ${res.dmg} de dano${res.crit ? ' (CRÍTICO!)' : ''}${res.classAdvantage > 0 ? ' · Vantagem de classe (+15%)' : res.classAdvantage < 0 ? ' · Desvantagem de classe (−15%)' : ''}${res.heal ? ` · recuperou ${res.heal} de vida` : ''}.`);
        pushBattleEvent(b, battleEvent(b.round, attSide, sid, res));
        return res;
      };
      if (meA) { b.aPlayed = true; } else { b.bPlayed = true; }
      applyTurn(actor, foe, skillId, meA ? 'a' : 'b');
      b.lastTurnAt = now;
      const foeHpNow = meA ? b.bHp : b.aHp;
      if (foeHpNow <= 0) { finishBattle(selfUid, false, `${foeName} foi derrotado!`); break; }
      b.turnUid = foeUid; b.round++;
      if (b.bot) {
        // O bot responde no mesmo turno, no servidor.
        const botActor = { level: b.bLevel, stats: b.bStats, cls: b.bCls, invested: b.bSkills, name: b.bName };
        const humanFoe = { level: b.aLevel, stats: b.aStats, cls: b.aCls, invested: b.aSkills, name: b.aName };
        const opts = Object.entries(D.SKILLS).filter(([id, d]) => d.cls === botActor.cls && d.cat === 'ativa' && botActor.level >= d.req)
          .sort(([, x], [, y]) => y.pot - x.pot);
        let botSkill = 'basic';
        const cdMap = b.botCd || (b.botCd = {});
        for (const [id, d] of opts) {
          if ((cdMap[id] || 0) + d.cd * 1000 <= now && rng() < 0.7) { botSkill = id; cdMap[id] = now; break; }
        }
        applyTurn(botActor, humanFoe, botSkill, 'b');
        if (b.aHp <= 0) { finishBattle(b.bUid, false, `${b.bName} venceu a batalha!`); break; }
        b.turnUid = selfUid; b.round++;
      } else if (r.defender && r.defenderOnline === false) {
        // Adversário real OFFLINE: a IA joga o turno dele na hora, com a
        // estratégia salva no perfil dele (Equilibrada se não escolheu).
        // O desafiante continua no modo que escolheu (manual).
        const aiSide = meA ? 'b' : 'a';
        const aiActor = meA ? { level: b.bLevel, stats: b.bStats, cls: b.bCls, invested: b.bSkills, name: b.bName } : { level: b.aLevel, stats: b.aStats, cls: b.aCls, invested: b.aSkills, name: b.aName };
        const aiFoe = meA ? actor : foe;
        const aiState = { created: true, level: aiActor.level, cls: [aiActor.cls], skills: { invested: aiActor.invested } };
        const aiStrat = meA ? (b.bStrategy || 'equilibrada') : (b.aStrategy || 'equilibrada');
        const aiEnergyKey = meA ? 'bEnergy' : 'aEnergy';
        if (b[aiEnergyKey] == null) b[aiEnergyKey] = CFG.energyMax;
        const aiCd = b.aiCd || (b.aiCd = {});
        const aiHp = meA ? b.bHp : b.aHp, aiMax = meA ? b.bMaxHp : b.aMaxHp;
        const myHp = meA ? b.aHp : b.bHp, myMax = meA ? b.aMaxHp : b.bMaxHp;
        const pick = autoChooseSkill(aiState, { cls: [aiFoe.cls] }, aiStrat, b[aiEnergyKey], aiCd, b.round, aiHp / aiMax, myHp / myMax, rng);
        let aiSkill = 'basic';
        if (pick) { aiSkill = pick.id; b[aiEnergyKey] -= pick.def.cost; aiCd[pick.id] = b.round + skillCdRounds(pick.def); }
        applyTurn(aiActor, aiFoe, aiSkill, aiSide);
        b.aiControlled = foeUid; b.aiTakeoverAt = now; b.lastTurnAt = now;
        b.log.push(`(A IA de ${aiActor.name} respondeu por ele — offline, estratégia ${D.ARENA_STRATEGIES[aiStrat].n}.)`);
        const myHpNow = meA ? b.aHp : b.bHp;
        if (myHpNow <= 0) { finishBattle(foeUid, false, `${foeName} venceu a batalha!`); break; }
        b.turnUid = selfUid; b.round++;
        if (r.defender) { r.defender.arena.battle = b; c.defenderBattle = b; c.defenderUid = foeUid; }
      } else {
        // Adversário real online: a batalha fica salva para ele jogar o turno dele.
        if (r.defender) { r.defender.arena.battle = b; c.defenderBattle = b; c.defenderUid = foeUid; }
      }
      S.arena.battle = b;
      break;
    }
    case 'shopBuy': {
      ensureShop(S, now);
      const item = (S.shop.items || []).find(o => o.id === r.id) || bad('Este equipamento não está na loja agora.');
      if (item.legendary) {
        if (!item.available) bad('Item lendário indisponível neste ciclo (chance de 0,5%). Tente no próximo reroll.');
        if (S.shop.legendaryBought) bad('Você já comprou o item lendário deste ciclo (só 1 por ciclo).');
      }
      const g = D.EQUIP[r.id];
      if ((S.inv.equip || []).includes(r.id)) bad('Você já possui este equipamento.');
      if (S.gold < item.price) bad('Ouro insuficiente.');
      S.gold -= item.price;
      if (!S.inv.equip) S.inv.equip = [];
      S.inv.equip.push(r.id);
      S.shop.items = S.shop.items.filter(o => o.id !== r.id);
      if (item.legendary) S.shop.legendaryBought = true;
      c.lg.push({ type: 'buy', xp: 0, gold: -item.price, ref: r.id, note: `Loja da Sorte: ${g.n}` });
      c.ev.push({ t: 'quest', m: `Você comprou ${g.n} por ${item.price} ouro!` });
      break;
    }
    case 'shopReroll': {
      ensureShop(S, now);
      if ((S.shop.rerolls || 0) >= D.SHOP_CFG.maxRerolls) bad('Limite de rerolls deste ciclo atingido (3). Aguarde o próximo reroll automático.');
      if (S.gold < D.SHOP_CFG.rerollCost) bad('Ouro insuficiente para o reroll (50).');
      S.gold -= D.SHOP_CFG.rerollCost;
      S.shop.rerolls = (S.shop.rerolls || 0) + 1;
      S.shop.items = shopStockFor(rng);
      c.lg.push({ type: 'buy', xp: 0, gold: -D.SHOP_CFG.rerollCost, ref: 'reroll', note: 'Reroll da Loja da Sorte' });
      c.ev.push({ t: 'info', m: `Loja sorteada de novo! (${S.shop.rerolls}/3 rerolls neste ciclo)` });
      break;
    }
    case 'guildCreate': {
      if (S.guildId) bad('Você já está em uma guilda.');
      const nm = String(r.name || '').trim().slice(0, 24); if (nm.length < 2) bad('Escolha um nome para a guilda com pelo menos 2 letras.');
      if (S.gold < D.GUILD_CFG.createCost) bad('Ouro insuficiente para criar uma guilda (500).');
      if (!r.guildId) bad('Não foi possível criar a guilda.');
      S.gold -= D.GUILD_CFG.createCost;
      S.guildId = r.guildId;
      c.guildOp = { op: 'create', id: r.guildId, name: nm, leaderUid: r.selfUid || '' };
      c.lg.push({ type: 'guild', xp: 0, gold: -D.GUILD_CFG.createCost, ref: r.guildId, note: `Criou a guilda ${nm}` });
      c.ev.push({ t: 'quest', m: `Guilda ${nm} criada!` });
      break;
    }
    case 'guildJoin': {
      if (S.guildId) bad('Você já está em uma guilda.');
      const g = r.guild || bad('Guilda não encontrada.');
      if ((g.members || []).length >= D.GUILD_CFG.maxMembers) bad('Esta guilda já tem 20 membros.');
      S.guildId = g.id;
      c.guildOp = { op: 'join', id: g.id, uid: r.selfUid || '' };
      c.ev.push({ t: 'quest', m: `Você entrou na guilda ${g.name}!` });
      break;
    }
    case 'guildLeave': {
      if (!S.guildId) bad('Você não está em uma guilda.');
      c.guildOp = { op: 'leave', id: S.guildId, uid: r.selfUid || '', leaderUid: (r.guild && r.guild.leaderUid) || '' };
      S.guildId = '';
      c.ev.push({ t: 'info', m: 'Você saiu da guilda.' });
      break;
    }
    case 'guildKick': {
      if (!S.guildId) bad('Você não está em uma guilda.');
      const g = r.guild || bad('Guilda não encontrada.');
      if (g.leaderUid !== (r.selfUid || '')) bad('Só o líder pode expulsar membros.');
      const target = String(r.uid || '');
      if (!target || target === (r.selfUid || '')) bad('Você não pode expulsar a si mesmo.');
      if (!(g.members || []).includes(target)) bad('Este jogador não está na guilda.');
      c.guildOp = { op: 'kick', id: g.id, uid: target };
      c.ev.push({ t: 'info', m: 'Membro expulso da guilda.' });
      break;
    }
    case 'guildReward': {
      // Só o servidor injeta esta ação (r.server): recompensa da missão semanal da guilda.
      if (!r.server) bad('Ação interna.');
      S.gold += Math.max(0, +r.gold || 0);
      gain(S, Math.max(0, +r.xp || 0), c);
      c.lg.push({ type: 'guild', xp: +r.xp || 0, gold: +r.gold || 0, ref: 'weekly', note: 'Missão semanal da guilda concluída' });
      break;
    }
    case 'guildWarReward': {
      // Só o servidor injeta esta ação (r.server): recompensa da guerra de
      // guildas para membros ativos do Top 3. Acumula com a missão semanal.
      if (!r.server) bad('Ação interna.');
      S.gold += Math.max(0, +r.gold || 0);
      gain(S, Math.max(0, +r.xp || 0), c);
      c.lg.push({ type: 'guild', xp: +r.xp || 0, gold: +r.gold || 0, ref: 'war', note: `Guerra de guildas: ${r.pos}º lugar da semana` });
      break;
    }
    case 'bossHit': {
      const boss = r.boss || bad('Chefe semanal indisponível.');
      if (boss.defeated) bad('O chefe desta semana já foi derrotado.');
      const today = S.day;
      if (boss.attacked && boss.attacked[r.selfUid || ''] === today) bad('Você já atacou o chefe hoje. Volte amanhã.');
      const dmg = bossDamage(S);
      if (!boss.damage) boss.damage = {};
      if (!boss.attacked) boss.attacked = {};
      boss.damage[r.selfUid || ''] = (boss.damage[r.selfUid || ''] || 0) + dmg;
      boss.attacked[r.selfUid || ''] = today;
      boss.hp = Math.max(0, (boss.hp || 0) - dmg);
      if (!S.boss || S.boss.week !== boss.week) S.boss = { week: boss.week, dmg: 0 };
      S.boss.dmg = (S.boss.dmg || 0) + dmg;
      c.boss = { dmg, hpLeft: boss.hp, defeated: boss.hp <= 0 };
      if (boss.hp <= 0) boss.defeated = true;
      c.ev.push({ t: 'quest', m: `Você causou ${dmg} de dano no chefe semanal! HP restante: ${boss.hp}.` });
      break;
    }
    case 'bossReward': {
      if (!r.server) bad('Ação interna.');
      // Uma recompensa por semana por jogador: segunda chamada na mesma
      // semana não paga de novo (prevenção de duplicada).
      if (S.bossRewardedWeek === r.week) bad('Recompensa do chefe desta semana já recebida.');
      S.bossRewardedWeek = r.week;
      S.gold += Math.max(0, +r.gold || 0);
      gain(S, Math.max(0, +r.xp || 0), c);
      c.lg.push({ type: 'boss', xp: +r.xp || 0, gold: +r.gold || 0, ref: 'weekly', note: 'Recompensa do chefe semanal' });
      break;
    }
    case 'streakProtect': {
      if (S.streakShield) bad('Você já tem uma proteção de sequência ativa.');
      const mk = monthKey(br(now));
      if (r.free) {
        if (!S.protectFree) S.protectFree = { month: '', used: false };
        if (S.protectFree.month === mk && S.protectFree.used) bad('Você já usou sua proteção gratuita deste mês.');
        S.protectFree = { month: mk, used: true };
        S.streakShield = true;
        c.ev.push({ t: 'info', m: 'Proteção de sequência gratuita ativada (1 por mês). Se falhar 1 dia, sua sequência não zera.' });
      } else {
        if (S.gold < D.STREAK_CFG.protectCost) bad('Ouro insuficiente para a proteção de sequência (200).');
        S.gold -= D.STREAK_CFG.protectCost;
        S.streakShield = true;
        c.lg.push({ type: 'buy', xp: 0, gold: -D.STREAK_CFG.protectCost, ref: 'streak', note: 'Proteção de sequência' });
        c.ev.push({ t: 'info', m: 'Proteção de sequência ativada por 200 ouro. Se falhar 1 dia, sua sequência não zera.' });
      }
      break;
    }
    case 'seasonClaim': {
      if (!S.season || S.season.week !== S.wk.key) S.season = { week: S.wk.key, quests: 0, claimed: [] };
      const tier = D.SEASON_TIERS[+r.tier];
      if (!tier) bad('Faixa de temporada inexistente.');
      if ((S.season.quests || 0) < tier.quests) bad(`Você precisa de ${tier.quests} missões nesta semana (tem ${S.season.quests || 0}).`);
      if ((S.season.claimed || []).includes(+r.tier)) bad('Recompensa desta faixa já resgatada nesta semana.');
      S.season.claimed.push(+r.tier);
      if (tier.gold) { S.gold += tier.gold; c.lg.push({ type: 'season', xp: 0, gold: tier.gold, ref: 'tier' + r.tier, note: `Passe de temporada: ${tier.label}` }); }
      if (tier.equipRar != null) {
        const pool = equipDropPool(S, tier.equipRar);
        if (pool.length) {
          const id = pool[Math.floor(rng() * pool.length)][0];
          if (grantEquip(S, id)) {
            c.lg.push({ type: 'season', xp: 0, gold: 0, ref: id, note: `Passe de temporada: ${D.EQUIP[id].n}` });
            c.ev.push({ t: 'evolve', m: `Passe de temporada: você ganhou ${D.EQUIP[id].n}!` });
          }
        }
      }
      if (tier.title) { S.titles[tier.title] = br(now).key; c.ev.push({ t: 'title', m: `Título desbloqueado: ${D.TITLES.find(t => t.id === tier.title).n}!` }); }
      c.ev.push({ t: 'quest', m: `Recompensa do passe resgatada: ${tier.label}.` });
      break;
    }
    case 'floorFight': {
      // Dungeon com andares: 1 tentativa por dia por andar; vence, avança.
      if (!S.dungeon) S.dungeon = { floor: 1, lastAttempt: { floor: 0, day: '' } };
      const fl = D.FLOORS[+r.floor - 1] || bad('Andar inexistente.');
      if (fl.floor !== S.dungeon.floor) bad(`Você está no andar ${S.dungeon.floor}.`);
      if (S.dungeon.lastAttempt.floor === fl.floor && S.dungeon.lastAttempt.day === S.day) bad('Você já tentou este andar hoje.');
      S.dungeon.lastAttempt = { floor: fl.floor, day: S.day };
      const def = newState(now);
      def.created = true; def.name = `Guardião do andar ${fl.floor}`; def.cls = ['guerreiro'];
      def.level = fl.floor * 2; Object.assign(def.stats, { FOR: 10 + fl.floor * 2, INT: 10, AGI: 10, RES: 10 + fl.floor, VIT: 10 + fl.floor * 2, DIS: 10 });
      def.skills = { sp: 0, energy: 100, invested: {}, cd: {}, migrated: true };
      const b = arenaBattle(S, def, now, rng);
      if (b.win) {
        S.dungeon.floor = Math.min(10, S.dungeon.floor + 1);
        S.gold += fl.gold;
        c.lg.push({ type: 'floor', xp: fl.xp, gold: fl.gold, ref: 'floor' + fl.floor, note: `Andar ${fl.floor} da dungeon concluído` });
        c.ev.push({ t: 'quest', m: `Andar ${fl.floor} vencido! +${fl.xp} XP, +${fl.gold} ouro.` });
        if (fl.floor >= 3) {
          const pool = equipDropPool(S, fl.rar);
          if (pool.length && rng() < 0.5) {
            const id = pool[Math.floor(rng() * pool.length)][0];
            if (grantEquip(S, id)) c.ev.push({ t: 'evolve', m: `Equipamento dropado no andar ${fl.floor}: ${D.EQUIP[id].n}!` });
          }
        }
        gain(S, fl.xp, c);
      } else {
        c.ev.push({ t: 'bad', m: `Você foi derrotado no andar ${fl.floor}. Tente de novo amanhã.` });
      }
      break;
    }
    case 'adminGrant': {
      // Só o servidor injeta esta ação (r.admin), nunca o navegador.
      if (!r.admin) bad('Ação interna.');
      if (r.gold) S.gold = Math.max(0, S.gold + (+r.gold || 0));
      if (r.xp) gain(S, Math.max(0, +r.xp || 0), c);
      if (r.item) {
        const g = D.EQUIP[r.item] || bad('Equipamento inexistente.');
        if (!S.inv.equip) S.inv.equip = [];
        if (!S.inv.equip.includes(r.item)) S.inv.equip.push(r.item);
      }
      if (r.level) { const lv = Math.max(1, Math.min(50, +r.level | 0)); S.level = lv; S.xp = 0; }
      if (r.clears) { const cl = Math.max(0, +r.clears | 0); S.clears = Math.max(S.clears || 0, cl); }
      if (r.title) {
        const t = D.TITLES.find(t => t.id === r.title) || bad('Título inexistente.');
        S.titles[r.title] = br(now).key;
      }
      c.lg.push({ type: 'admin', xp: +r.xp || 0, gold: +r.gold || 0, ref: 'admin', note: `Admin: concedeu ${r.gold ? r.gold + ' ouro ' : ''}${r.xp ? r.xp + ' XP ' : ''}${r.item ? D.EQUIP[r.item].n + ' ' : ''}${r.level ? 'nível ' + r.level + ' ' : ''}${r.clears ? r.clears + ' chefes derrotados ' : ''}${r.title ? 'título ' + r.title : ''}`.trim() });
      break;
    }
    case 'adminResetArena': {
      if (!r.admin) bad('Ação interna.');
      S.arena = { points: 0, wins: 0, losses: 0, streak: 0, bestStreak: 0, botWins: 0, top3: 0, battlesToday: 0, day: S.day, defendedToday: 0, lastVs: {}, weekly: { key: S.wk.key, points: 0, wins: 0 }, weeklyPending: null, history: [], lastBattle: null, battle: null };
      c.lg.push({ type: 'admin', xp: 0, gold: 0, ref: 'admin', note: 'Admin: arena resetada' });
      break;
    }
    case 'avatar': S.avatar = cleanAvatar(r); if (!S.avatar.consent) c.fx.push({ blobDel: 'photo' }); break;
    case 'rpmAvatar': ensureV23(S); S.avatar.rpmUrl = validateAvatarUrl(r.url); c.ev.push({ t: 'evolve', m: S.avatar.rpmUrl ? 'Avatar 3D realista ativado — ele aparece no palco 3D.' : 'Avatar 3D realista removido — voltando ao modelo do Sistema.' }); break;
    case 'rename': {
      const nm = String(r.name || '').trim().slice(0, 24); if (nm.length < 2) bad('Nome muito curto.');
      if (nm.toLowerCase() === String(S.name || '').trim().toLowerCase()) break; // mesmo nome: nada a fazer
      // Renomeação gratuita da migração (nome duplicado): 1x, sem ouro.
      if ((S.freeRename || 0) > 0) S.freeRename--;
      S.name = nm; break;
    }
    case 'add': {
      const nm = String(r.name || '').trim().slice(0, 60); if (nm.length < 3) bad('Nome muito curto.');
      if (S.quests.length >= CFG.maxQuests) bad('Limite de missões atingido.');
      const cat = ['fisico', 'mente', 'trabalho', 'outro'].includes(r.cat) ? r.cat : 'outro';
      const xp = Math.max(10, Math.min(60, Math.round(+r.xp || 20)));
      S.quests.push({ id: S.seq++, name: nm, cat, custom: true, xp, xpv: xp, v: r.v === 'foto' ? 'foto' : 'manual', done: false });
      break;
    }
    case 'addAi': {
      // Missão criada a partir da sugestão da IA: a assinatura (sig) é
      // verificada no servidor — o navegador não pode inventar categoria,
      // validação nem XP fora do intervalo 5-60.
      const nm = String(r.name || '').trim().slice(0, 60); if (nm.length < 3) bad('Nome muito curto.');
      if (S.quests.length >= CFG.maxQuests) bad('Limite de missões atingido.');
      const day = S.customDay && S.customDay.key === S.day ? S.customDay : { key: S.day, n: 0 };
      if (day.n >= 20) bad('Limite de 20 missões personalizadas por dia atingido.');
      const cat = ['fisico', 'mente', 'trabalho', 'outro'].includes(r.cat) ? r.cat : bad('Categoria inválida.');
      const v = r.v === 'foto' ? 'foto' : 'manual';
      const xp = Math.max(5, Math.min(60, Math.round(+r.xp || 10)));
      // A assinatura cobre nome+categoria+validação; sem ela, a sugestão é inválida.
      if (typeof r.sig !== 'string' || !r.sig) bad('Sugestão da IA inválida. Analise a missão de novo.');
      S.customDay = { key: S.day, n: day.n + 1 };
      S.quests.push({ id: S.seq++, name: nm, cat, custom: true, xp, xpv: xp, v, done: false, ai: true });
      c.ev.push({ t: 'info', m: `Missão "${nm}" criada (${xp} XP).` });
      break;
    }
    case 'drop': { const q = qOf(S, r.id); if (!q.custom) bad('As missões padrão não podem ser removidas.'); if (q.done) bad('Missão concluída não pode ser removida.'); S.quests = S.quests.filter(x => x !== q); break; }
    case 'tstart': {
      const q = qOf(S, r.id); if (q.v !== 'timer' || q.done) bad('Esta missão não usa cronômetro.');
      const t = S.timers[q.id] || (S.timers[q.id] = { acc: 0, start: 0 });
      if (t.start) { t.acc += (now - t.start) / 1000; t.start = 0; } else t.start = now; break;
    }
    case 'gps': {
      const q = qOf(S, r.id); if (q.v !== 'gps' || q.done) bad('Esta missão não usa GPS.');
      const pts = (Array.isArray(r.pts) ? r.pts : []).slice(0, 300).filter(p => p && [p.la, p.lo, p.t, p.ac].every(Number.isFinite)).sort((x, y) => x.t - y.t);
      let km = 0, prev = null;
      for (const p of pts) {
        if (p.ac > 40 || p.t > now + 6e4 || p.t < now - 6 * 36e5) continue;
        if (prev) {
          const d = hav(prev, p), dt = (p.t - prev.t) / 1000;
          if (d < 3) continue;
          if (dt > 0 && dt <= 600 && d / dt <= 7) km += d / 1000;
        }
        prev = p;
      }
      km = Math.min(km, ((now - (S.gpsAt[q.id] || now - 36e5)) / 1000) * 7 / 1000); // limite físico por tempo real
      S.gps[q.id] = (S.gps[q.id] || 0) + km; S.gpsAt[q.id] = now; S.ctr.gpsKm += km; break;
    }
    case 'quizStart': {
      const q = qOf(S, r.id); if (q.v !== 'quiz' || q.done) bad('Esta missão não usa quiz.');
      if ((S.qa[q.id] || 0) >= CFG.quizTries) bad('Tentativas de hoje esgotadas.');
      S.qa[q.id] = (S.qa[q.id] || 0) + 1; S.quiz[q.id] = { pending: true }; break;
    }
    case 'quizSet': {
      const q = qOf(S, r.id), qs = Array.isArray(r.qs) ? r.qs.slice(0, 3) : [];
      if (qs.length < 3 || qs.some(x => !x || typeof x.p !== 'string' || !Array.isArray(x.o) || x.o.length < 2 || !(x.c >= 0 && x.c < x.o.length))) bad('Quiz inválido.');
      S.quiz[q.id] = { qs: qs.map(x => ({ p: x.p.slice(0, 300), o: x.o.slice(0, 4).map(s => String(s).slice(0, 200)), c: x.c | 0 })) }; break;
    }
    case 'quizFail': { const q = qOf(S, r.id); S.qa[q.id] = Math.max(0, (S.qa[q.id] || 0) - 1); delete S.quiz[q.id]; break; }
    case 'quizAnswer': {
      const q = qOf(S, r.id), z = S.quiz[q.id]; if (!z || !z.qs) bad('Nenhum quiz ativo.');
      const ans = Array.isArray(r.ans) ? r.ans : [], ok = z.qs.reduce((n, x, i) => n + (ans[i] === x.c ? 1 : 0), 0);
      delete S.quiz[q.id];
      if (ok >= 2) { S.quizOk[q.id] = true; S.ctr.quizzes++; c.ev.push({ t: 'info', m: `Quiz aprovado: ${ok} de 3.` }); }
      else c.ev.push({ t: 'bad', m: `Você acertou ${ok} de 3. Revise e tente de novo.` });
      break;
    }
    case 'proof': { const q = qOf(S, r.id); if (q.v !== 'foto' || q.done) bad('Esta missão não usa foto.'); S.proofs[q.id] = true; S.ctr.photos++; break; }
    case 'done': {
      const q = qOf(S, r.id); if (q.done) bad('Missão já concluída.');
      const declared = r.how === 'declared' && q.v !== 'manual';
      if (!declared) {
        if (q.v === 'timer' && elapsed(S, q.id, now) < reqSec(q)) bad('O cronômetro ainda não atingiu o tempo mínimo.');
        if (q.v === 'gps' && (S.gps[q.id] || 0) < q.t) bad('Distância insuficiente.');
        if (q.v === 'foto' && !S.proofs[q.id]) bad('Envie a foto de prova.');
        if (q.v === 'quiz' && !S.quizOk[q.id]) bad('Passe no quiz primeiro.');
      }
      const t = S.timers[q.id]; if (t && t.start) { t.acc = elapsed(S, q.id, now); t.start = 0; }
      if (q.v === 'gps' && !declared) S.acts = [...S.acts, { d: S.day, km: +(S.gps[q.id] || 0).toFixed(2) }].slice(-30);
      finish(S, q, declared || q.v === 'manual' ? CFG.declared : 1, c, rng); break;
    }
    case 'alloc': if (!(r.k in S.stats) || S.points < 1) bad('Sem pontos disponíveis.'); S.points--; S.stats[r.k]++; break;
    case 'evolve': {
      if (!nextEvo(S).includes(r.k)) bad('Evolução indisponível para a sua classe.');
      S.cls.push(r.k); c.ev.push({ t: 'evolve', m: `Sua classe evoluiu para ${D.EVO[r.k].n}!` }); break;
    }
    case 'reclass': {
      if (S.cls.length < 2) bad('Você ainda não evoluiu a classe.');
      if (S.gold < CFG.reclass) bad('Ouro insuficiente.');
      S.gold -= CFG.reclass; S.cls = S.cls.slice(0, 1); c.lg.push({ type: 'buy', xp: 0, gold: -CFG.reclass, note: 'Reiniciar evoluções' }); break;
    }
    case 'buy': {
      const it = D.SHOP[r.k] || bad('Item inexistente.');
      if (S.gold < it.p) bad('Ouro insuficiente.');
      if (it.type === 'frame' || it.type === 'aura') { if (S.own.includes(r.k)) bad('Você já possui este item.'); S.own.push(r.k); }
      else if (r.k === 'scroll') S.inv.scroll++;
      else if (r.k === 'shield') { if (S.inv.shield >= 3) bad('Limite de 3 escudos.'); S.inv.shield++; }
      else if (r.k === 'elixir') { if (S.wk.elx >= CFG.shopElixirWeek) bad('Limite semanal de elixires atingido.'); S.wk.elx++; S.points++; }
      else if (r.k === 'respec') { for (const k in S.stats) { const base = (D.CLASSES[S.cls[0]].stats[k] || 10); S.points += S.stats[k] - base; S.stats[k] = base; } }
      S.gold -= it.p; c.lg.push({ type: 'buy', xp: 0, gold: -it.p, note: it.n }); break;
    }
    case 'use': if (r.k !== 'scroll' || S.inv.scroll < 1 || S.boost) bad('Não é possível usar agora.'); S.inv.scroll--; S.boost = true; break;
    case 'equip': {
      ensureEquip(S);
      if (r.slot === 'gear' || D.EQUIP_SLOTS.includes(r.slot)) {
        const slot = r.slot === 'gear' ? null : r.slot;
        if (!r.id) { // desequipar
          if (slot) delete S.equip.gear[slot];
          else S.equip.gear = {};
          break;
        }
        const g = D.EQUIP[r.id] || bad('Equipamento inexistente.');
        const targetSlot = slot || g.slot;
        if (g.slot !== targetSlot) bad(`Esse equipamento vai no espaço ${D.SLOT_NAMES[g.slot]}.`);
        if (!(S.inv.equip || []).includes(r.id)) bad('Você não possui este equipamento.');
        if (g.cls && g.cls !== S.cls[0]) bad('Esse equipamento é de outra classe.');
        if ((S.level || 1) < (g.req || 1)) bad(`Requer nível ${g.req}.`);
        if (S.tradeLocks && S.tradeLocks[r.id]) bad('Este equipamento está bloqueado em uma troca pendente.');
        if (S.equip.gear[targetSlot] === r.id) bad('Este equipamento já está equipado.');
        S.equip.gear[targetSlot] = r.id; c.ev.push({ t: 'info', m: `Você equipou ${g.n} (${D.SLOT_NAMES[targetSlot]}).` }); break;
      }
      if (r.slot !== 'frame' && r.slot !== 'aura') bad('Espaço inválido.');
      if (r.id && !(S.own.includes(r.id) && D.SHOP[r.id].type === r.slot)) bad('Você não possui este item.');
      S.equip[r.slot] = r.id || ''; break;
    }
    case 'claim': {
      if (S.dg.claimed) bad('Dungeon já resgatada.'); if (S.dg.dmg < S.dg.hp) bad('O chefe ainda está vivo.');
      const L = S.dg.L, g = 100 + L * 20, x = 150 + L * 30;
      S.dg.claimed = true; S.clears++; S.extract++; S.gold += g;
      c.lg.push({ type: 'dungeon', xp: x, gold: g, note: D.BOSS[Math.min(rankOf(S), 5)] });
      c.ev.push({ t: 'quest', m: `Chefe derrotado! +${x} XP, +${g} ouro, +1 extração` }); gain(S, x, c); break;
    }
    case 'extract': {
      if (S.extract < 1) bad('Sem tentativas de extração.'); if (S.shadows.length >= D.SH.length) bad('Exército completo.');
      S.extract--;
      if (rng() < 0.7) {
        const left = D.SH.map((_, i) => i).filter(i => !S.shadows.some(s => s.i === i));
        let x = rng() * left.reduce((n, i) => n + D.SH_W[D.SH[i].r], 0), pick = left[0];
        for (const i of left) { x -= D.SH_W[D.SH[i].r]; if (x < 0) { pick = i; break; } }
        S.shadows.push({ i: pick, l: 1 }); c.ev.push({ t: 'evolve', m: `"Levante-se." ${D.SH[pick].n} entrou para o seu exército.` });
      } else c.ev.push({ t: 'bad', m: 'A extração falhou. A sombra se dissipou.' });
      break;
    }
    case 'shUp': {
      const s = S.shadows.find(x => x.i === +r.i) || bad('Sombra não encontrada.'); if (s.l >= 5) bad('Nível máximo.');
      const cost = 100 * s.l; if (S.gold < cost) bad('Ouro insuficiente.');
      S.gold -= cost; s.l++; c.lg.push({ type: 'buy', xp: 0, gold: -cost, note: 'Evoluir ' + D.SH[s.i].n }); break;
    }
    case 'obj': {
      const o = (D.OBJ[r.p] || []).find(x => x.id === r.id) || bad('Objetivo inexistente.'), P = S[r.p], s = objScale(S, o);
      if (P.claimed.includes(o.id)) bad('Já resgatado.'); if ((P.c[o.cat] || 0) < s.need) bad('Meta ainda não concluída.');
      P.claimed.push(o.id); S.gold += s.gold; c.lg.push({ type: 'objective', xp: s.xp, gold: s.gold, note: o.name });
      c.ev.push({ t: 'quest', m: `Objetivo cumprido: +${s.xp} XP, +${s.gold} ouro` }); gain(S, s.xp, c); break;
    }
    case 'title': if (r.id && !S.titles[r.id]) bad('Título ainda não desbloqueado.'); S.title = r.id || ''; break;
    default: bad('Ação desconhecida.');
  }
}

function run(S, req, now, rng = Math.random) {
  const c = { ev: [], lg: [], fx: [] };
  sync(S, now, c);
  if (req && req.a) doAct(S, req, now, rng, c);
  post(S, c, br(now));
  return c;
}

function view(S, now) {
  // LEGADO 2026-12-06 (raças removidas do jogo): o campo antigo nunca
  // vaza para o cliente, mesmo que o estado ainda o tenha.
  if ('race' in S) delete S.race;
  if ('raceMigrated' in S) delete S.raceMigrated;
  ensureSkills(S); ensureArena(S, now); ensureShop(S, now); ensureEquip(S); ensureV22(S); ensureEvent(S, now); ensureV23(S);
  if (!S.season) S.season = { week: S.wk.key, quests: 0, claimed: [] };
  if (!S.dungeon) S.dungeon = { floor: 1, lastAttempt: { floor: 0, day: '' } };
  if (!S.customDay) S.customDay = { key: S.day, n: 0 };
  if (S.inv && !S.inv.equip) S.inv.equip = [];
  if (!S.equip) S.equip = { frame: '', aura: '', gear: {} };
  if (S.guildId == null) S.guildId = '';
  if (!S.boss) S.boss = { week: '', dmg: 0 };
  const t = br(now), r = S.rank, nx = D.RK[r + 1], quiz = {};
  for (const id in S.quiz) { const z = S.quiz[id]; quiz[id] = z.qs ? { qs: z.qs.map(x => ({ p: x.p, o: x.o })) } : { pending: true }; }
  const objs = k => D.OBJ[k].map(o => ({ id: o.id, name: o.name, cat: o.cat, ...objScale(S, o), prog: S[k].c[o.cat] || 0, claimed: S[k].claimed.includes(o.id) }));
  const pathOf = S.cls.map((k, i) => { const c = i ? D.EVO[k] : D.CLASSES[k]; return { k, n: c.n, d: D.bdesc(c.b) }; });
  return {
    ...S, quiz,
    skills: S.created ? {
      sp: S.skills.sp, energy: S.skills.energy, energyMax: CFG.energyMax,
      investedTotal: Object.values(S.skills.invested).reduce((a, v) => a + v, 0),
      respecGoldPerSp: CFG.skillRespecGoldPerSp, spPerLevel: CFG.skillSpPerLevel, maxLevel: CFG.skillMaxLevel,
      bonus: skillBonus(S), list: skillList(S, now)
    } : { sp: 0, energy: CFG.energyMax, energyMax: CFG.energyMax, investedTotal: 0, respecGoldPerSp: CFG.skillRespecGoldPerSp, spPerLevel: CFG.skillSpPerLevel, maxLevel: CFG.skillMaxLevel, bonus: { dmg: 0, xp: 0, gold: 0, pen: 0 }, list: [] },
    quests: S.quests.map(q => ({
      ...q, dropRarity: equipRarityName(equipRarityForMissionLevel(q.lv || S.level)), dropHint: `Pode dropar equipamento ${equipRarityName(equipRarityForMissionLevel(q.lv || S.level))}`, prev: Math.round((q.xpv || 0) * mult(S, q.cat) * (q.v === 'manual' ? CFG.declared : 1)), el: Math.floor(elapsed(S, q.id, now)),
      rq: q.v === 'timer' ? reqSec(q) : 0, km: +(S.gps[q.id] || 0).toFixed(2), run: !!(S.timers[q.id] && S.timers[q.id].start)
    })),
    calc: {
      need: need(S.level), pen: penalty(S), color: S.cls[0] ? D.CLASSES[S.cls[0]].color : '#a855f7',
      canChooseClass: S.created && !S.cls[0] && S.level >= 5,
      classLockedUntil: S.created && !S.cls[0] ? 5 : 0,
      rank: { i: r, k: D.RK[r].k, n: D.RK[r].n, next: nx ? { k: nx.k, n: nx.n, lv: nx.lv, cl: nx.cl } : null },
      path: pathOf, evo: nextEvo(S).map(k => ({ k, n: D.EVO[k].n, d: D.bdesc(D.EVO[k].b) })), evoLv: CFG.evoLv[S.cls.length] || 0,
      goal: CFG.dgGoal(S.dg.L), boss: D.BOSS[Math.min(r, 5)], wkLeft: 7 - (new Date(Date.UTC(t.y, t.m - 1, t.d)).getUTCDay() + 6) % 7,
      wo: objs('wk'), mo: objs('mo'), reclass: CFG.reclass, skillBonus: skillBonus(S),
      arenaCfg: D.ARENA_CFG, arenaWeeklyGold: D.ARENA_CFG.weeklyGold,
      strategies: D.ARENA_STRATEGIES, myStrategy: (S.arena && S.arena.strategy) || 'equilibrada',
      balance: D.BALANCE, classAdvantage: D.CLASS_ADVANTAGE,
      gearBonus: { dmg: gearBonus(S, 'dmg'), xp: gearBonus(S, 'xp'), gold: gearBonus(S, 'gold'), pen: gearBonus(S, 'pen'), def: gearBonus(S, 'def'), crit: gearBonus(S, 'crit'), heal: gearBonus(S, 'heal'), vit: gearBonus(S, 'vit') },
      gearSlots: gearSlots(S), gearList: gearList(S),
      shop: { items: (S.shop.items || []).map(o => ({ id: o.id, ...D.EQUIP[o.id], price: o.price })), rerolls: S.shop.rerolls || 0, maxRerolls: D.SHOP_CFG.maxRerolls, rerollCost: D.SHOP_CFG.rerollCost, nextRerollIn: shopNextIn(now) },
      guildCfg: D.GUILD_CFG, bossCfg: D.BOSS_CFG, streakCfg: D.STREAK_CFG,
      season: { quests: (S.season && S.season.quests) || 0, claimed: (S.season && S.season.claimed) || [], tiers: D.SEASON_TIERS },
      floors: D.FLOORS.map(f => ({ ...f, current: S.dungeon && S.dungeon.floor === f.floor, done: S.dungeon && S.dungeon.floor > f.floor, triedToday: S.dungeon && S.dungeon.lastAttempt.floor === f.floor && S.dungeon.lastAttempt.day === S.day })),
      // V2.2: poder, evolução visual, Despertar, equipamentos visíveis,
      // estatísticas, mundo, evento, missões específicas, lendárias,
      // conquistas secretas (nome oculto até desbloquear) e prestígio.
      power: combatPower(S),
      powerCfg: D.POWER_CFG,
      evo: { stage: evoStage(S.level), ...D.EVO_STAGES[evoStage(S.level)] },
      awaken: { stage: awakenBonus(S).stage, next: D.AWAKEN_STAGES[awakenBonus(S).stage] || null, xpPct: awakenBonus(S).xpPct, goldPct: awakenBonus(S).goldPct },
      gearVisual: gearVisual(S),
      arenaStats: arenaStats(S),
      regions: D.REGIONS.map(rg => { const st = (S.world.regions || {})[rg.id] || {}; return { ...rg, wins: st.wins || 0, bossWins: st.bossWins || 0, triesToday: (st.lastDay === S.day ? st.triesToday || 0 : 0) }; }),
      event: { ...currentEvent(now), joined: !!(S.events && S.events.joined), missions: (S.events && S.events.missions) || 0, claimed: !!(S.events && S.events.claimed) },
      specific: specificMissions(S),
      legendary: D.LEGENDARY_MISSIONS.map(l => ({ ...l, prog: legendaryProgress(S, l.id), done: !!(S.legendary && S.legendary[l.id]) })),
      story: D.STORY_CHAPTERS.map(ch => ({ ...ch, prog: storyProgress(S, ch.id), done: !!(S.story && S.story.done && S.story.done[ch.id]) })),
      secrets: D.SECRET_ACH.map(s => (S.secrets && S.secrets[s.id]) ? { ...s, got: S.secrets[s.id] } : { id: s.id, n: '???', d: 'Conquista secreta — descubra como desbloquear.', got: '' }),
      prestige: { points: (S.prestige && S.prestige.points) || 0, startLevel: D.PRESTIGE_CFG.startLevel, note: D.PRESTIGE_CFG.note }
    },
    titleList: D.TITLES.map(T => ({ id: T.id, n: T.n, cat: T.cat, d: T.d, tier: T.tier ?? 0, color: T.color || '', got: S.titles[T.id] || '' })),
    now: { key: t.key, sec: t.sec }
  };
}

module.exports = { GameError, newState, run, view, br, rankOf, nextEvo, penalty, reqSec, mult, goldMult, D, skillLevel, skillSum, skillBonus, skillList, ensureSkills, rankList, mainSkillId, ensureArena, botState, botRankLevel, arenaPower, arenaHp, arenaDmg, arenaBattle, autoBattle, autoChooseSkill, skillCdRounds, arenaList, arenaWeeklyWinners, settleWeeklyArena, guildWarRanking, settleGuildWar, classAdvantage, classDmgMult, arenaStartBattle, arenaTurnDmg, settleArenaPlayer, arenaBattleView, battleSnap, skillSumSnap, ARENA_TURN_EXPIRE_MS, cleanAvatar, AVATAR_OPTS, gearBonus, gearStats, effStats, gearList, gearSlots, ensureEquip, rollMissionEquip, equipRarityForMissionLevel, equipRarityName, shopCycleKey, shopNextIn, shopStockFor, ensureShop, bossDamage, guildWeeklyNeed, bossShares, combatPower, evoStage, awakenBonus, gearHash, powerCheck, checkChallenge, arenaStats, gearVisual, currentEvent, ensureEvent, specificMissions, legendaryProgress, storyProgress, checkSecrets, ensureV22, validateAvatarUrl, ensureV23 };
