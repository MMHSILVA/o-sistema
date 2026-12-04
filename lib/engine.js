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
    v: 1, created: false, name: '', cls: [], avatar: { mode: 'manual', skin: 0, hair: 0, consent: false },
    xp: 0, level: 1, points: 0, gold: 0, rank: 0, stats: { FOR: 10, INT: 10, AGI: 10, RES: 10, VIT: 10, DIS: 10 },
    day: t.key, streak: 0, best: 0, xpToday: 0,
    quests: D.QUESTS.map(q => ({ ...q, done: false })), timers: {}, gps: {}, gpsAt: {}, qa: {}, quiz: {}, quizOk: {}, proofs: {},
    inv: { scroll: 0, shield: 0 }, boost: false, own: [], equip: { frame: '', aura: '' }, title: '', titles: {},
    dg: { L: 1, hp: 0, dmg: 0, claimed: false }, clears: 0, extract: 0, shadows: [],
    wk: { key: weekKey(t), c: {}, claimed: [], elx: 0 }, mo: { key: monthKey(t), c: {}, claimed: [] },
    ctr: { quests: 0, declared: 0, gpsKm: 0, quizzes: 0, photos: 0 }, hist: [], acts: [], seq: 100
  };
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
  return 1 + shSum(S, 'xp') / 100 + (S.stats[sk] - 10) * 0.01 + (bsum(S, { fisico: 'f', mente: 'm', trabalho: 't' }[cat] || 'z') + bsum(S, 'a')) / 100;
}
const goldMult = S => 1 + (S.stats.AGI - 10) * 0.01 + shSum(S, 'gold') / 100 + bsum(S, 'g') / 100;
const penalty = S => Math.max(10, CFG.penBase + S.level * CFG.penLv - (S.stats.RES - 10) - shSum(S, 'pen') - bsum(S, 'p'));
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
  while (S.xp >= need(S.level)) { S.xp -= need(S.level); S.level++; S.points += 3; up++; }
  if (up) {
    c.ev.push({ t: 'level', m: `Nível ${S.level}! +${3 * up} pontos de atributo` });
    if (nextEvo(S).length) c.ev.push({ t: 'info', m: 'Evolução de classe disponível!' });
  }
}
function post(S, c, t) {
  const r = rankOf(S);
  if (r > S.rank) { S.rank = r; c.ev.push({ t: 'rank', m: `Rank ${D.RK[r].k} (${D.RK[r].n})!` }); }
  const g = { level: S.level, rank: S.rank, best: S.best, quests: S.ctr.quests, dg: S.clears, shadows: S.shadows.length, tier: S.cls.length, km: S.ctr.gpsKm, quizzes: S.ctr.quizzes };
  if (S.created) for (const T of D.TITLES) if (!S.titles[T.id] && g[T.k] >= T.n_) { S.titles[T.id] = t.key; c.ev.push({ t: 'title', m: `Título desbloqueado: ${T.n}` }); }
}

// ---------- rollover de dia, semana e mês ----------
function sync(S, now, c) {
  const t = br(now);
  if (S.day !== t.key) {
    if (S.created) {
      const total = S.quests.length, done = S.quests.filter(q => q.done).length, gap = dayNum(t.key) - dayNum(S.day);
      const miss = done < total;
      S.hist = [...S.hist, { d: S.day, done, total }].slice(-14);
      if (total && !miss && gap === 1) { S.streak++; S.best = Math.max(S.best, S.streak); } else S.streak = 0;
      if (miss || gap > 1) {
        if (S.inv.shield > 0) { S.inv.shield--; c.ev.push({ t: 'info', m: 'Escudo da penalidade ativado. Nenhum XP perdido.' }); }
        else {
          const p = Math.min(S.xp, penalty(S));
          S.xp -= p;
          if (p) { c.lg.push({ type: 'penalty', xp: -p, gold: 0, note: 'Missões incompletas' }); c.ev.push({ t: 'bad', m: `Penalidade: −${p} XP` }); }
        }
      }
    }
    for (const q of S.quests) { q.done = false; q.earned = 0; q.gold = 0; q.how = ''; }
    S.timers = {}; S.gps = {}; S.gpsAt = {}; S.qa = {}; S.quiz = {}; S.quizOk = {}; S.proofs = {}; S.xpToday = 0; S.day = t.key;
    dayTargets(S); c.fx.push({ blobDel: 'proof:' });
  }
  const wk = weekKey(t); if (S.wk.key !== wk) { S.wk = { key: wk, c: {}, claimed: [], elx: 0 }; setDungeon(S); }
  const mk = monthKey(t); if (S.mo.key !== mk) S.mo = { key: mk, c: {}, claimed: [] };
}

// ---------- recompensas ----------
function finish(S, q, factor, c) {
  let x = Math.round(q.xpv * mult(S, q.cat) * factor);
  if (S.boost) { x *= 2; S.boost = false; c.ev.push({ t: 'info', m: 'Pergaminho consumido: XP em dobro' }); }
  x = capXp(S, x);
  const g = Math.round(q.xpv / 3 * goldMult(S) * factor);
  q.done = true; q.earned = x; q.gold = g; q.how = factor < 1 ? 'declarada' : q.v;
  S.gold += g; S.ctr.quests++; if (factor < 1) S.ctr.declared++;
  S.dg.dmg = Math.min(S.dg.hp, S.dg.dmg + Math.round(q.xpv * (1 + (S.stats.VIT - 10) * 0.02)));
  for (const P of [S.wk, S.mo]) { P.c[q.cat] = (P.c[q.cat] || 0) + 1; P.c.any = (P.c.any || 0) + 1; }
  c.lg.push({ type: 'quest', ref: String(q.id), xp: x, gold: g, note: q.name });
  c.ev.push({ t: 'quest', m: `+${x} XP, +${g} ouro` });
  gain(S, x, c);
}

const qOf = (S, id) => S.quests.find(q => q.id === +id) || bad('Missão não encontrada.');
const cleanAvatar = a => { a = a || {}; const n = v => Math.max(0, Math.min(5, v | 0)); const m = a.mode === 'photo' ? 'photo' : 'manual'; return { mode: m, skin: n(a.skin), hair: n(a.hair), consent: m === 'photo' && a.consent === true }; };

function doAct(S, r, now, rng, c) {
  const a = r.a;
  if (!S.created && a !== 'create') bad('Crie seu personagem primeiro.');
  switch (a) {
    case 'create': {
      if (S.created) bad('Personagem já criado.');
      const nm = String(r.name || '').trim().slice(0, 24); if (nm.length < 2) bad('Escolha um nome com pelo menos 2 letras.');
      const cl = D.CLASSES[r.cls] || bad('Classe inválida.');
      S.created = true; S.name = nm; S.cls = [r.cls]; Object.assign(S.stats, cl.stats); S.avatar = cleanAvatar(r.avatar);
      dayTargets(S); setDungeon(S);
      c.ev.push({ t: 'awaken', m: `${nm} despertou como ${cl.n}.` }); break;
    }
    case 'avatar': S.avatar = cleanAvatar(r); if (!S.avatar.consent) c.fx.push({ blobDel: 'photo' }); break;
    case 'rename': { const nm = String(r.name || '').trim().slice(0, 24); if (nm.length < 2) bad('Nome muito curto.'); S.name = nm; break; }
    case 'add': {
      const nm = String(r.name || '').trim().slice(0, 60); if (nm.length < 3) bad('Nome muito curto.');
      if (S.quests.length >= CFG.maxQuests) bad('Limite de missões atingido.');
      const cat = ['fisico', 'mente', 'trabalho', 'outro'].includes(r.cat) ? r.cat : 'outro';
      const xp = Math.max(10, Math.min(60, Math.round(+r.xp || 20)));
      S.quests.push({ id: S.seq++, name: nm, cat, custom: true, xp, xpv: xp, v: r.v === 'foto' ? 'foto' : 'manual', done: false });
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
      finish(S, q, declared || q.v === 'manual' ? CFG.declared : 1, c); break;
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
  const t = br(now), r = S.rank, nx = D.RK[r + 1], quiz = {};
  for (const id in S.quiz) { const z = S.quiz[id]; quiz[id] = z.qs ? { qs: z.qs.map(x => ({ p: x.p, o: x.o })) } : { pending: true }; }
  const objs = k => D.OBJ[k].map(o => ({ id: o.id, name: o.name, cat: o.cat, ...objScale(S, o), prog: S[k].c[o.cat] || 0, claimed: S[k].claimed.includes(o.id) }));
  const pathOf = S.cls.map((k, i) => { const c = i ? D.EVO[k] : D.CLASSES[k]; return { k, n: c.n, d: D.bdesc(c.b) }; });
  return {
    ...S, quiz,
    quests: S.quests.map(q => ({
      ...q, prev: Math.round((q.xpv || 0) * mult(S, q.cat) * (q.v === 'manual' ? CFG.declared : 1)), el: Math.floor(elapsed(S, q.id, now)),
      rq: q.v === 'timer' ? reqSec(q) : 0, km: +(S.gps[q.id] || 0).toFixed(2), run: !!(S.timers[q.id] && S.timers[q.id].start)
    })),
    calc: {
      need: need(S.level), pen: penalty(S), color: S.cls[0] ? D.CLASSES[S.cls[0]].color : '#3aa0ff',
      rank: { i: r, k: D.RK[r].k, n: D.RK[r].n, next: nx ? { k: nx.k, n: nx.n, lv: nx.lv, cl: nx.cl } : null },
      path: pathOf, evo: nextEvo(S).map(k => ({ k, n: D.EVO[k].n, d: D.bdesc(D.EVO[k].b) })), evoLv: CFG.evoLv[S.cls.length] || 0,
      goal: CFG.dgGoal(S.dg.L), boss: D.BOSS[Math.min(r, 5)], wkLeft: 7 - (new Date(Date.UTC(t.y, t.m - 1, t.d)).getUTCDay() + 6) % 7,
      wo: objs('wk'), mo: objs('mo'), reclass: CFG.reclass
    },
    titleList: D.TITLES.map(T => ({ id: T.id, n: T.n, cat: T.cat, d: T.d, got: S.titles[T.id] || '' })),
    now: { key: t.key, sec: t.sec }
  };
}

module.exports = { GameError, newState, run, view, br, rankOf, nextEvo, penalty, reqSec, mult, goldMult, D };
