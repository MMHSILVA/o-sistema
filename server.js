// O Sistema: servidor. Uso: node server.js  (Node 22.5+). Veja README.md para as variáveis.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const E = require('./lib/engine'), D = require('./lib/data'), store = require('./lib/db');
const ENV = process.env;
const PUBLIC_URL = (ENV.PUBLIC_URL || '').replace(/\/$/, '');

// ---------- segredo de sessão ----------
function loadSecret() {
  if (ENV.SECRET) return ENV.SECRET;
  if (ENV.DATABASE_URL) console.warn('AVISO: defina SECRET, senão as sessões caem a cada reinício.');
  const f = path.join(ENV.DATA_DIR || path.join(__dirname, 'data'), 'secret.txt');
  try { return fs.readFileSync(f, 'utf8'); }
  catch (e) { const s = crypto.randomBytes(32).toString('hex'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s, { mode: 0o600 }); return s; }
}
const secret = loadSecret();
const sign = s => crypto.createHmac('sha256', secret).update(s).digest('base64url');
const ADMIN_EMAIL = (ENV.ADMIN_EMAIL || 'marcelohm214@gmail.com').toLowerCase();
const isAdmin = u => !!u && String(u.email || '').toLowerCase() === ADMIN_EMAIL;
const scrypt = (p, s) => new Promise((ok, no) => crypto.scrypt(p, s, 64, (e, k) => e ? no(e) : ok(k.toString('hex'))));
const issue = u => { const p = Buffer.from(JSON.stringify({ u: u.id, s: u.sv, e: Date.now() + 30 * 864e5 })).toString('base64url'); return p + '.' + sign(p); };
const safeEq = (a, b) => { a = Buffer.from(a); b = Buffer.from(b); return a.length === b.length && crypto.timingSafeEqual(a, b); };

// ---------- utilidades ----------
const hits = new Map();
function limited(key, max, ms) {
  const n = Date.now(), h = (hits.get(key) || []).filter(t => n - t < ms);
  if (h.length >= max) { hits.set(key, h); return true; }
  h.push(n); hits.set(key, h); return false;
}
setInterval(() => { const n = Date.now(); for (const [k, v] of hits) if (!v.some(t => n - t < 864e5)) hits.delete(k); }, 36e5).unref();

const HEAD = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'geolocation=(self), camera=(self)',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'"
};
if (PUBLIC_URL.startsWith('https')) HEAD['Strict-Transport-Security'] = 'max-age=31536000';
const send = (res, code, obj, h = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...HEAD, ...h }); res.end(JSON.stringify(obj)); };
const readBody = req => new Promise((ok, no) => {
  let d = '', n = 0;
  req.on('data', c => { n += c.length; if (n > 1e6) { no(Object.assign(new Error('Pedido grande demais.'), { status: 413 })); req.destroy(); } else d += c; });
  req.on('end', () => { try { ok(d ? JSON.parse(d) : {}); } catch (e) { no(Object.assign(new Error('JSON inválido.'), { status: 400 })); } });
});
const ipOf = req => (ENV.TRUST_PROXY ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '') || req.socket.remoteAddress;
const fail = (status, error) => { throw Object.assign(new Error(error), { status }); };

const locks = new Map();
async function withUser(uid, fn) {
  const prev = locks.get(uid) || Promise.resolve();
  let rel; const cur = new Promise(r => rel = r), next = prev.then(() => cur);
  locks.set(uid, next); await prev;
  try { return await fn(); } finally { rel(); if (locks.get(uid) === next) locks.delete(uid); }
}

// ---------- serviços externos opcionais ----------
// Provedor de IA: Gemini (grátis, Google AI Studio) tem prioridade; Anthropic fica
// como alternativa paga. Sem nenhuma das duas chaves, ai() falha com 503.
function aiProvider() {
  if (ENV.GEMINI_API_KEY) return 'gemini';
  if (ENV.ANTHROPIC_API_KEY) return 'anthropic';
  return null;
}
function geminiModel() { return ENV.GEMINI_MODEL || 'gemini-2.5-flash'; }
function anthropicModel() { return ENV.ANTHROPIC_MODEL || 'claude-sonnet-5-5'; }
function geminiText(j) { // extrai o texto da resposta do Gemini (pura, sem rede)
  return ((j && j.candidates) || []).flatMap(c => ((c.content && c.content.parts) || []).map(p => p.text || '')).join('');
}
async function ai(prompt, max = 1200) {
  const prov = aiProvider();
  if (!prov) fail(503, 'IA indisponível: servidor sem chave de IA (GEMINI_API_KEY ou ANTHROPIC_API_KEY).');
  let r;
  try {
    if (prov === 'gemini') {
      r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(geminiModel()) + ':generateContent', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': ENV.GEMINI_API_KEY },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: max } }),
        signal: AbortSignal.timeout(30000) // IA lenta não pendura a requisição; o timeout vira 502 como as outras falhas
      });
    } else {
      r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': ENV.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: anthropicModel(), max_tokens: max, messages: [{ role: 'user', content: prompt }] }),
        signal: AbortSignal.timeout(30000)
      });
    }
  } catch (e) { fail(502, 'Falha ao consultar a IA.'); }
  if (!r.ok) fail(502, 'Falha ao consultar a IA.');
  const j = await r.json();
  return prov === 'gemini' ? geminiText(j) : (j.content || []).map(c => c.text || '').join('');
}
const parseJson = t => JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
function shuffleQ(x) { // embaralha as alternativas para a posição da correta não ser previsível
  const idx = x.o.slice(0, 4).map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  return { p: x.p, o: idx.map(i => x.o[i]), c: idx.indexOf(x.c) };
}
async function mail(to, subject, text) {
  if (!ENV.RESEND_API_KEY) { console.log('[e-mail não configurado] para:', to, '|', subject, '|', text); return false; }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: 'Bearer ' + ENV.RESEND_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: ENV.MAIL_FROM || 'O Sistema <onboarding@resend.dev>', to, subject, text })
  });
  return r.ok;
}

const CLIENT_ACTIONS = new Set(['create', 'avatar', 'rpmAvatar', 'rename', 'add', 'drop', 'tstart', 'gps', 'quizAnswer', 'done', 'alloc', 'evolve', 'reclass', 'buy', 'use', 'equip', 'claim', 'extract', 'shUp', 'obj', 'title', 'skillUp', 'skillRespec', 'skillUse', 'arenaFight', 'arenaStrategy', 'chooseClass', 'arenaStart', 'arenaTurn', 'shopBuy', 'shopReroll', 'addAi', 'guildCreate', 'guildJoin', 'guildLeave', 'guildKick', 'bossHit', 'seasonClaim', 'floorFight', 'streakProtect', 'awakenClaim', 'regionFight', 'eventJoin', 'eventClaim', 'legendaryClaim']);
const IMG = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const HEIC_MSG = 'Essa foto está em formato HEIC, que o navegador não lê. Tire outra foto ou escolha uma JPG/PNG da galeria.';
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

async function createServer() {
  const db = await store.open();

  async function auth(req) {
    const h = (req.headers.authorization || '').slice(7), i = h.indexOf('.');
    if (i < 1) return null;
    const p = h.slice(0, i);
    if (!safeEq(sign(p), h.slice(i + 1))) return null;
    let d; try { d = JSON.parse(Buffer.from(p, 'base64url')); } catch (e) { return null; }
    if (!(d.e > Date.now())) return null;
    const u = await db.userById(d.u);
    return u && u.sv === d.s ? u : null;
  }

  // Nomes únicos (V2.1): normalização = minúsculas + sem espaços nas
  // pontas. "Viper", "viper" e " Viper " são o mesmo nome.
  const normName = s => String(s || '').trim().toLowerCase();
  const nameTakenErr = () => fail(400, 'Esse nome já está em uso, escolha outro.');

  async function apply(uid, req, rng) {
    for (let i = 0; i < 3; i++) {
      const row = await db.getChar(uid), S = row ? row.state : E.newState(Date.now()), ver = row ? row.version : 0;
      const before = JSON.stringify(S);
      const oldName = S.name || '';
      const c = E.run(S, req, Date.now(), rng);
      await settleIfNeeded(uid, S, c);
      if (c.lg.some(l => l.type === 'quest')) await guildWeeklyProgress(uid, S, c);
      // Unicidade de nomes (V2.1): checagem no servidor, com a tabela
      // names (restrição única) como garantia atômica contra 2 criações
      // simultâneas — só 1 consegue registrar o nome.
      if (req && req.a === 'create' && S.created) {
        try { await db.claimName(normName(S.name), uid, 'char'); }
        catch (e) { if (e.nameTaken) nameTakenErr(); throw e; }
      }
      if (req && req.a === 'rename' && S.name !== oldName) {
        try { await db.renameName(normName(oldName), normName(S.name), uid, 'char'); }
        catch (e) { if (e.nameTaken) nameTakenErr(); throw e; }
      }
      S.lastSeen = Date.now(); // última atividade: define quem está online na arena
      if (!row || c.lg.length || JSON.stringify(S) !== before) {
        try { await db.saveChar(uid, S, ver, c.lg); } catch (e) { if (e.conflict) continue; throw e; }
      }
      for (const f of c.fx) if (f.blobDel) await db.delBlobs(uid, f.blobDel);
      return { state: E.view(S, Date.now()), ev: c.ev };
    }
    fail(409, 'Conflito ao salvar. Tente de novo.');
  }
  const act = (uid, req, rng) => withUser(uid, () => apply(uid, req, rng));

  // Semanas da arena já premiadas neste processo (evita premiar 2x a mesma semana).
  const settledWeeks = new Set();
  // Acerto semanal da arena: se o jogador virou a semana, premia o top 3 da
  // semana anterior (só jogadores reais) e zera os pontos semanais de todos.
  async function settleIfNeeded(uid, S, c) {
    if (!S.arena || !S.arena.weeklyPending) return;
    const wk = S.arena.weekly.key, oldKey = S.arena.weeklyPending.key;
    const others = (await db.allChars()).filter(r => r.uid !== uid);
    const entries = [{ uid, state: S }, ...others];
    const res = E.settleWeeklyArena(entries, wk, settledWeeks.has(oldKey));
    settledWeeks.add(oldKey);
    for (const ouid of res.changed) {
      if (ouid === uid) continue;
      const row = others.find(r => r.uid === ouid); if (!row) continue;
      const aw = res.awards.find(a => a.uid === ouid);
      const lg = aw ? [{ type: 'arena_weekly', xp: 0, gold: aw.gold, ref: 'weekly', note: `Top ${aw.pos} da arena na semana: +${aw.gold} ouro` }] : [];
      try { await db.saveChar(ouid, row.state, row.version, lg); } catch (e) { /* outro jogador salva na próxima ação dele */ }
    }
    for (const aw of res.awards) {
      if (aw.uid !== uid) continue;
      c.lg.push({ type: 'arena_weekly', xp: 0, gold: aw.gold, ref: 'weekly', note: `Top ${aw.pos} da arena na semana: +${aw.gold} ouro` });
      c.ev.push({ t: 'quest', m: `Top ${aw.pos} da arena na semana! +${aw.gold} ouro e título Top 3 da Arena.` });
    }
  }

  // Batalha da arena: precisa carregar e salvar também o defensor (jogador
  // real), por isso não passa pelo apply() comum. Travas em ordem de uid
  // para não travar duas batalhas cruzadas. O estado do defensor é injetado
  // pelo servidor — nada do que vem do navegador sobre o defensor é confiado.
  async function arenaAct(uid, req) {
    const vs = String(req.vs || '');
    if (!vs) fail(400, 'Escolha um adversário.');
    const defUid = vs.startsWith('bot:') ? null : vs;
    const lockOrder = defUid ? [uid, defUid].sort() : [uid];
    const runLocked = async (i) => {
      if (i >= lockOrder.length) return doArena();
      return withUser(lockOrder[i], () => runLocked(i + 1));
    };
    async function doArena() {
      for (let i = 0; i < 3; i++) {
        const aRow = await db.getChar(uid);
        const aS = aRow ? aRow.state : E.newState(Date.now());
        const aVer = aRow ? aRow.version : 0;
        let dRow = null, dS = null;
        if (defUid) {
          dRow = await db.getChar(defUid);
          if (!dRow || !dRow.state.created) fail(400, 'Adversário não encontrado.');
          dS = dRow.state;
        }
        // V2.2: se o desafio foi bloqueado (poder/proteção), o registro da
        // tentativa fica em aS.arena.blockedLog — salva antes de devolver o erro.
        const blockedBefore = (aS.arena && aS.arena.blockedLog || []).length;
        let c;
        try { c = E.run(aS, { ...req, a: 'arenaFight', defender: dS, selfUid: uid }, Date.now(), Math.random); }
        catch (e) {
          if ((aS.arena && aS.arena.blockedLog || []).length > blockedBefore) { try { await db.saveChar(uid, aS, aVer, []); } catch (_) { /* tenta de novo na próxima ação */ } }
          throw e;
        }
        await settleIfNeeded(uid, aS, c);
        // Guerra de guildas: vitória na arena vale 3 pontos para a guilda.
        if (c.warArenaWin || c.defenderWarWin) {
          const flight = [{ uid, S: aS, c, key: 'lg' }];
          if (defUid && dS) flight.push({ uid: defUid, S: dS, c, key: 'defenderLg' });
          if (c.warArenaWin) await guildWarArenaProgress(uid, aS, c, flight);
          if (c.defenderWarWin && defUid) await guildWarArenaProgress(defUid, dS, c, flight);
        }
        aS.lastSeen = Date.now();
        try { await db.saveChar(uid, aS, aVer, c.lg); } catch (e) { if (e.conflict) continue; throw e; }
        if (c.defender && dRow) {
          try { await db.saveChar(defUid, dS, dRow.version, c.defenderLg || []); } catch (e) { console.error('arena: falha ao salvar defensor', e.message); }
        }
        return { state: E.view(aS, Date.now()), ev: c.ev, danger: c.danger || null };
      }
      fail(409, 'Conflito ao salvar. Tente de novo.');
    }
    return runLocked(0);
  }


  // Arena por turnos: arenaStart/arenaTurn. Carrega também o adversário real
  // (quando há), com travas em ordem de uid. O estado do adversário é
  // injetado pelo servidor — nada do navegador sobre ele é confiado.
  async function arenaTurnAct(uid, req) {
    const peek = await db.getChar(uid);
    const peekS = peek ? peek.state : E.newState(Date.now());
    let defUid = null;
    if (req.a === 'arenaStart') {
      const vs = String(req.vs || '');
      defUid = vs && !vs.startsWith('bot:') ? vs : null;
    } else {
      const b = peekS.arena && peekS.arena.battle;
      if (b && b.status === 'active') {
        const other = b.aUid === uid ? b.bUid : b.aUid;
        defUid = other && !other.startsWith('bot:') ? other : null;
      }
    }
    const lockOrder = defUid ? [uid, defUid].sort() : [uid];
    const runLocked = async (i) => {
      if (i >= lockOrder.length) return doTurn();
      return withUser(lockOrder[i], () => runLocked(i + 1));
    };
    async function doTurn() {
      for (let i = 0; i < 3; i++) {
        const aRow = await db.getChar(uid);
        const aS = aRow ? aRow.state : E.newState(Date.now());
        const aVer = aRow ? aRow.version : 0;
        let dRow = null, dS = null;
        if (defUid) {
          dRow = await db.getChar(defUid);
          if (!dRow || !dRow.state.created) fail(400, 'Adversário não encontrado.');
          dS = dRow.state;
        }
        // Online = atividade nos últimos 5 min. Adversário offline: a IA
        // joga o turno dele na hora (engine, arenaTurn). Online: ele joga
        // quando entrar (batalha assíncrona por turnos).
        const defenderOnline = dS ? (Date.now() - (dS.lastSeen || 0) < 5 * 60 * 1000) : false;
        // V2.2: bloqueio de desafio (poder/proteção) registra a tentativa
        // antes de devolver o erro, para monitoramento no ADM.
        const blockedBefore = (aS.arena && aS.arena.blockedLog || []).length;
        let c;
        try { c = E.run(aS, { ...req, defender: dS, defenderOnline, selfUid: uid }, Date.now(), Math.random); }
        catch (e) {
          if ((aS.arena && aS.arena.blockedLog || []).length > blockedBefore) { try { await db.saveChar(uid, aS, aVer, []); } catch (_) { /* tenta de novo na próxima ação */ } }
          throw e;
        }
        await settleIfNeeded(uid, aS, c);
        // Guerra de guildas: vitória na arena vale 3 pontos para a guilda.
        if (c.warArenaWin || c.defenderWarWin) {
          const flight = [{ uid, S: aS, c, key: 'lg' }];
          if (defUid && dS) flight.push({ uid: defUid, S: dS, c, key: 'defenderLg' });
          if (c.warArenaWin) await guildWarArenaProgress(uid, aS, c, flight);
          if (c.defenderWarWin && defUid) await guildWarArenaProgress(defUid, dS, c, flight);
        }
        aS.lastSeen = Date.now();
        try { await db.saveChar(uid, aS, aVer, c.lg); } catch (e) { if (e.conflict) continue; throw e; }
        if ((c.defenderBattle || c.defenderLg) && dRow) {
          try { await db.saveChar(defUid, dS, dRow.version, c.defenderLg || []); } catch (e) { console.error('arena: falha ao salvar adversário', e.message); }
        }
        return { state: E.view(aS, Date.now()), ev: c.ev, danger: c.danger || null };
      }
      fail(409, 'Conflito ao salvar. Tente de novo.');
    }
    return runLocked(0);
  }


  // Missão com IA: analisa só o nome/descrição e sugere categoria, XP e
  // validação. A sugestão é assinada com o SECRET do servidor; o XP final
  // salvo é o que o servidor validou (5-60), nunca o que o navegador inventar.
  const CATS = ['fisico', 'mente', 'trabalho', 'outro'];
  function missionFallback(name) {
    const t = String(name || '').toLowerCase();
    if (/bola|futebol|correr|corrida|academia|treino|nadar|caminhar|pedalar|andar de bike|exerc/.test(t)) return { cat: 'fisico', xp: 15, v: 'manual', motivo: 'Exercício físico' };
    if (/ler|estudar|curso|livro|aprender|aula/.test(t)) return { cat: 'mente', xp: 20, v: 'manual', motivo: 'Estudo e leitura' };
    if (/limpar|lavar|organizar|arrumar|faxina|cozinhar|louça|louca/.test(t)) return { cat: 'outro', xp: 5, v: 'manual', motivo: 'Obrigação da casa' };
    if (/trabalhar|trabalho|reunião|reuniao|projeto|relat/.test(t)) return { cat: 'trabalho', xp: 20, v: 'manual', motivo: 'Trabalho' };
    return { cat: 'outro', xp: 10, v: 'manual', motivo: 'Atividade geral' };
  }
  function signSugg(o) { return sign(JSON.stringify([o.name, o.cat, o.v])); }
  async function analyzeMission(name) {
    const clean = String(name || '').trim().slice(0, 120);
    if (clean.length < 3) fail(400, 'Descreva a missão com pelo menos 3 letras.');
    let sug = null, source = 'fallback';
    if (aiProvider()) {
      try {
        const txt = await ai(`Analise esta missão de produtividade gamificada e classifique. Missão: "${clean.replace(/["\\n\\r]/g, ' ')}". Responda APENAS com JSON: {"cat":"fisico|mente|trabalho|outro","xp":5,"v":"manual|foto","motivo":"frase curta"}. Regras: cat fisico para exercício/esporte, mente para estudo/leitura, trabalho para trabalho, outro para obrigações da casa e o resto; xp de 5 a 60 — tarefas leves e obrigações da casa valem pouco (5-10), exercício e estudo valem mais (15-25), tarefas difíceis valem até 60; v é "foto" só se a missão pedir prova visual, senão "manual".`, 400);
        const j = parseJson(txt);
        if (CATS.includes(j.cat) && Number.isFinite(+j.xp) && ['manual', 'foto'].includes(j.v)) {
          sug = { cat: j.cat, xp: Math.max(5, Math.min(60, Math.round(+j.xp))), v: j.v, motivo: String(j.motivo || '').slice(0, 120) || 'Sugestão da IA' };
          source = 'ia';
        }
      } catch (e) { /* cai para o fallback */ }
    }
    if (!sug) sug = missionFallback(clean);
    return { name: clean, ...sug, source, sig: signSugg({ name: clean, cat: sug.cat, v: sug.v }) };
  }


  // Missão semanal da guilda: soma as missões concluídas dos membros; ao
  // bater a meta, todos ganham 100 ouro e 100 XP (uma vez por semana).
  async function guildWeeklyProgress(uid, S, c) {
    if (!S.guildId) return;
    const guilds = await sysGet('guilds', []);
    const g = guilds.find(x => x.id === S.guildId);
    if (!g) return;
    const wk = S.wk.key;
    // Guerra de guildas: acerta a semana anterior antes de somar (o
    // marcador fica em g.warLast, persistido no blob) e soma 1 ponto por
    // missão desta semana — mesma contagem da missão semanal.
    await settleGuildWarIfNeeded(guilds, wk, [{ uid, S, c, key: 'lg' }]);
    const nq = c.lg.filter(l => l.type === 'quest').length;
    if (!g.war || g.war.key !== wk) g.war = { key: wk, byUid: {} };
    if (!g.war.byUid) g.war.byUid = {};
    const wp = g.war.byUid[uid] || (g.war.byUid[uid] = { q: 0, a: 0, b: 0 });
    wp.q = (wp.q || 0) + nq;
    if (!g.weekly || g.weekly.key !== wk) g.weekly = { key: wk, quests: 0, rewarded: false };
    g.weekly.quests = (g.weekly.quests || 0) + nq;
    // Histórico de contribuição individual da semana (para o ranking da guilda).
    if (!g.weekly.byUid) g.weekly.byUid = {};
    g.weekly.byUid[uid] = (g.weekly.byUid[uid] || 0) + nq;
    const need = E.guildWeeklyNeed((g.members || []).length);
    if (g.weekly.quests >= need && !g.weekly.rewarded) {
      g.weekly.rewarded = true;
      for (const mUid of g.members || []) {
        if (mUid === uid) {
          const c2 = E.run(S, { a: 'guildReward', gold: D.GUILD_CFG.weeklyRewardGold, xp: D.GUILD_CFG.weeklyRewardXp, server: true }, Date.now(), Math.random);
          c.lg.push(...c2.lg); c.ev.push(...c2.ev);
        } else {
          const row = await db.getChar(mUid); if (!row) continue;
          const c2 = E.run(row.state, { a: 'guildReward', gold: D.GUILD_CFG.weeklyRewardGold, xp: D.GUILD_CFG.weeklyRewardXp, server: true }, Date.now(), Math.random);
          try { await db.saveChar(mUid, row.state, row.version, c2.lg); } catch (e) { /* salva na próxima ação dele */ }
        }
      }
      c.ev.push({ t: 'quest', m: `Missão semanal da guilda concluída! Todos ganharam ${D.GUILD_CFG.weeklyRewardGold} ouro e ${D.GUILD_CFG.weeklyRewardXp} XP.` });
    }
    await sysSet('guilds', guilds);
  }

  // Guerra de guildas: acerto semanal preguiçoso. Congela o placar da
  // semana anterior em g.warLast — PERSISTIDO no blob 'guilds' (nunca só
  // em memória, para sobreviver a reinício) — e premia o Top 3. flight =
  // estados em voo nesta requisição ({uid, S, c, key}): quem ganhar a
  // recompensa recebe no próprio estado (salvo logo depois), em vez de
  // um saveChar separado que conflitaria com o salvamento em voo.
  async function settleGuildWarIfNeeded(guilds, wk, flight) {
    const oldWeek = guilds.map(g => g.war && g.war.key).find(k => k && k !== wk);
    if (!oldWeek) return;
    const already = guilds.some(g => g.warLast && g.warLast.key === oldWeek && g.warLast.settled);
    const res = E.settleGuildWar(guilds, wk, already);
    for (const g of guilds) {
      if (g.war && g.war.key === oldWeek) {
        const own = res.ranking.find(r => r.id === g.id);
        g.warLast = { key: oldWeek, ranking: res.ranking, pos: own ? own.pos : null, score: own ? own.score : 0, settled: true };
        g.war = { key: wk, byUid: {} };
      }
    }
    if (already) return;
    for (const aw of res.awards) {
      const f = (flight || []).find(x => x.uid === aw.uid);
      if (f) {
        const c2 = E.run(f.S, { a: 'guildWarReward', gold: aw.gold, xp: aw.xp, pos: aw.pos, server: true }, Date.now(), Math.random);
        if (!Array.isArray(f.c[f.key])) f.c[f.key] = [];
        f.c[f.key].push(...c2.lg); f.c.ev.push(...c2.ev);
      } else {
        const row = await db.getChar(aw.uid); if (!row) continue;
        try {
          const c2 = E.run(row.state, { a: 'guildWarReward', gold: aw.gold, xp: aw.xp, pos: aw.pos, server: true }, Date.now(), Math.random);
          await db.saveChar(aw.uid, row.state, row.version, c2.lg);
        } catch (e) { /* conflito: perde a recompensa desta semana, como na missão semanal */ }
      }
    }
  }
  // Soma pontos de guerra (a = vitória na arena) para o membro. A semana
  // é a do relógio do servidor — o estado do defensor pode estar com a
  // semana antiga. O acerto da semana anterior roda antes, para os pontos
  // caírem na semana certa.
  async function guildWarArenaProgress(uid, S, c, flight) {
    if (!S.guildId) return;
    const wk = weekKeyNow();
    const guilds = await sysGet('guilds', []);
    const g = guilds.find(x => x.id === S.guildId); if (!g) return;
    await settleGuildWarIfNeeded(guilds, wk, flight);
    if (!g.war || g.war.key !== wk) g.war = { key: wk, byUid: {} };
    if (!g.war.byUid) g.war.byUid = {};
    const p = g.war.byUid[uid] || (g.war.byUid[uid] = { q: 0, a: 0, b: 0 });
    p.a = (p.a || 0) + 1;
    await sysSet('guilds', guilds);
  }
  // Soma pontos de guerra (b = dia de ataque ao chefe). bossHit só permite
  // 1 ataque por dia, então 1 chamada = 1 dia distinto na semana.
  async function guildWarBossProgress(uid, S, c) {
    if (!S.guildId) return;
    const wk = weekKeyNow();
    const guilds = await sysGet('guilds', []);
    const g = guilds.find(x => x.id === S.guildId); if (!g) return;
    await settleGuildWarIfNeeded(guilds, wk, [{ uid, S, c, key: 'lg' }]);
    if (!g.war || g.war.key !== wk) g.war = { key: wk, byUid: {} };
    if (!g.war.byUid) g.war.byUid = {};
    const p = g.war.byUid[uid] || (g.war.byUid[uid] = { q: 0, a: 0, b: 0 });
    p.b = (p.b || 0) + 1;
    await sysSet('guilds', guilds);
  }

  // Ações de guilda: precisam da lista de guildas (blob do sistema).
  async function guildAct(uid, req) {
    return withUser(uid, async () => {
      for (let i = 0; i < 3; i++) {
        const row = await db.getChar(uid);
        const S = row ? row.state : E.newState(Date.now());
        const ver = row ? row.version : 0;
        const guilds = await sysGet('guilds', []);
        const myGuild = guilds.find(x => x.id === S.guildId);
        const r2 = { ...req, selfUid: uid, guild: myGuild };
        if (req.a === 'guildCreate') r2.guildId = 'g-' + crypto.randomUUID().slice(0, 8);
        if (req.a === 'guildJoin') {
          const g = guilds.find(x => x.id === req.id);
          if (!g) fail(400, 'Guilda não encontrada.');
          r2.guild = g;
        }
        if (req.a === 'guildKick') r2.guild = myGuild;
        const c = E.run(S, r2, Date.now(), Math.random);
        if (c.guildOp) {
          const op = c.guildOp;
          if (op.op === 'create') {
            // Nome de guilda único (V2.1): mesma regra dos personagens —
            // checagem no servidor com a tabela names (restrição única).
            try { await db.claimName(normName(op.name), uid, 'guild'); }
            catch (e) { if (e.nameTaken) nameTakenErr(); throw e; }
            guilds.push({ id: op.id, name: op.name, leaderUid: uid, members: [uid], createdAt: new Date().toISOString(), weekly: { key: S.wk.key, quests: 0, rewarded: false } });
          } else if (op.op === 'join') {
            const g = guilds.find(x => x.id === op.id); if (g && !g.members.includes(uid)) g.members.push(uid);
          } else if (op.op === 'leave') {
            const g = guilds.find(x => x.id === op.id);
            if (g) {
              g.members = (g.members || []).filter(m => m !== uid);
              if (!g.members.length) { guilds.splice(guilds.indexOf(g), 1); await db.releaseName(normName(g.name), 'guild'); }
              else if (g.leaderUid === uid) g.leaderUid = g.members[0]; // líder sai: o membro mais antigo assume
            }
          } else if (op.op === 'kick') {
            const g = guilds.find(x => x.id === op.id);
            if (g) g.members = (g.members || []).filter(m => m !== op.uid);
          }
          await sysSet('guilds', guilds);
        }
        try { await db.saveChar(uid, S, ver, c.lg); } catch (e) { if (e.conflict) continue; throw e; }
        return { state: E.view(S, Date.now()), ev: c.ev };
      }
      fail(409, 'Conflito ao salvar. Tente de novo.');
    });
  }

  // Chefe semanal em grupo: estado no blob do sistema, dano somado.
  async function bossAct(uid, req) {
    return withUser(uid, async () => {
      const wk = weekKeyNow();
      let boss = await sysGet('boss', null);
      if (!boss || boss.week !== wk) {
        const players = (await db.allChars()).filter(r => r.state && r.state.created).length;
        boss = { week: wk, hp: D.BOSS_CFG.hpPerPlayer * Math.max(1, players), maxHp: D.BOSS_CFG.hpPerPlayer * Math.max(1, players), damage: {}, attacked: {}, defeated: false };
      }
      const row = await db.getChar(uid);
      const S = row ? row.state : E.newState(Date.now());
      const ver = row ? row.version : 0;
      const c = E.run(S, { ...req, boss, selfUid: uid }, Date.now(), Math.random);
      await sysSet('boss', boss);
      // Guerra de guildas: 2 pontos pelo dia de ataque ao chefe.
      if (c.boss) await guildWarBossProgress(uid, S, c);
      // Recompensa paga uma única vez por semana (boss.rewarded): se o chefe
      // já foi derrotado e premiado, ninguém recebe de novo.
      if (c.boss && c.boss.defeated && !boss.rewarded) {
        boss.rewarded = true;
        await sysSet('boss', boss);
        const shares = E.bossShares(boss.damage);
        for (const sh of shares) {
          if (sh.uid === uid) {
            const c2 = E.run(S, { a: 'bossReward', gold: sh.gold, xp: sh.xp, week: wk, server: true }, Date.now(), Math.random);
            c.lg.push(...c2.lg); c.ev.push({ t: 'quest', m: `Chefe semanal derrotado! Sua parte: +${sh.gold} ouro, +${sh.xp} XP (${sh.dmg} de dano).` });
          } else {
            const mRow = await db.getChar(sh.uid); if (!mRow) continue;
            try {
              const c2 = E.run(mRow.state, { a: 'bossReward', gold: sh.gold, xp: sh.xp, week: wk, server: true }, Date.now(), Math.random);
              await db.saveChar(sh.uid, mRow.state, mRow.version, c2.lg);
            } catch (e) { /* já premiado nesta semana ou conflito: não paga 2x */ }
          }
        }
      }
      // Salva o desafiante com retry (conflito de versão): re-salva o mesmo
      // estado com a versão atual, para a recompensa do chefe não se perder
      // junto com o chefe já marcado como premiado.
      let saved = false;
      for (let i = 0; i < 3 && !saved; i++) {
        const curVer = i === 0 ? ver : (await db.getChar(uid) || {}).version;
        if (curVer == null) throw new Error('Jogador não encontrado.');
        try { await db.saveChar(uid, S, curVer, c.lg); saved = true; } catch (e) { if (!e.conflict) throw e; if (i === 2) throw e; }
      }
      return { state: E.view(S, Date.now()), ev: c.ev };
    });
  }

  // Troca entre jogadores: oferta, confirmação dos dois lados, cancelamento.
  // Item lendário (rar 4) não pode ser trocado.
  async function tradeAct(uid, req) {
    const trades = await sysGet('trades', []);
    if (req.a === 'offer') {
      let toUid = String(req.to || '');
      if (!toUid && req.toName) {
        const rows = await db.allChars();
        const found = rows.find(r => r.state && r.state.created && r.state.name.toLowerCase() === String(req.toName).toLowerCase());
        if (found) toUid = found.uid;
      }
      if (!toUid || toUid === uid) fail(400, 'Escolha outro jogador para trocar.');
      const item = D.EQUIP[req.item] || fail(400, 'Equipamento inexistente.');
      if (item.rar === 4) fail(400, 'Item lendário não pode ser trocado.');
      const wantItem = req.wantItem ? (D.EQUIP[req.wantItem] || fail(400, 'Equipamento pedido inexistente.')) : null;
      if (wantItem && wantItem.rar === 4) fail(400, 'Item lendário não pode ser trocado.');
      const wantGold = Math.max(0, Math.min(10000, +req.wantGold || 0));
      return withUser(uid, async () => {
        const row = await db.getChar(uid);
        if (!row || !row.state.created) fail(400, 'Crie o personagem primeiro.');
        if (!((row.state.inv.equip || []).includes(req.item))) fail(400, 'Você não possui este equipamento.');
        if (row.state.tradeLocks && row.state.tradeLocks[req.item]) fail(400, 'Este equipamento já está em uma troca pendente.');
        const toRow = await db.getChar(toUid);
        if (!toRow || !toRow.state.created) fail(400, 'Jogador não encontrado.');
        // Sem duplicar: se o outro jogador já tem o item ofertado (ou você
        // já tem o item pedido), a troca não daria nada a ninguém.
        if ((toRow.state.inv.equip || []).includes(req.item)) fail(400, 'O outro jogador já possui este equipamento.');
        if (req.wantItem && (row.state.inv.equip || []).includes(req.wantItem)) fail(400, 'Você já possui o equipamento pedido.');
        if (trades.some(t => t.status === 'pending' && ((t.fromUid === uid && t.toUid === toUid) || (t.fromUid === toUid && t.toUid === uid)))) fail(400, 'Já existe uma troca pendente entre vocês.');
        if (trades.some(t => t.status === 'pending' && (t.item === req.item || t.wantItem === req.item || t.item === req.wantItem || t.wantItem === req.wantItem))) fail(400, 'Este equipamento já está em uma troca pendente.');
        const tr = { id: 'tr-' + crypto.randomUUID().slice(0, 8), fromUid: uid, toUid, item: req.item, wantItem: req.wantItem || null, wantGold, fromConfirmed: true, toConfirmed: false, status: 'pending', createdAt: new Date().toISOString() };
        trades.push(tr); await sysSet('trades', trades);
        // Bloqueia o item ofertado enquanto a troca estiver pendente
        // (o motor impede equipar item bloqueado).
        if (!row.state.tradeLocks) row.state.tradeLocks = {};
        row.state.tradeLocks[req.item] = tr.id;
        try { await db.saveChar(uid, row.state, row.version, []); } catch (e) { /* o bloqueio é reforçado na confirmação */ }
        return { trade: tr };
      });
    }
    const tr = trades.find(t => t.id === req.id) || fail(400, 'Troca não encontrada.');
    if (tr.status !== 'pending') fail(400, 'Esta troca já foi resolvida.');
    if (uid !== tr.fromUid && uid !== tr.toUid) fail(403, 'Esta troca não é sua.');
    if (req.a === 'cancel') {
      tr.status = 'cancelled'; await sysSet('trades', trades);
      // Desbloqueia os itens da troca nos dois jogadores.
      for (const u of [tr.fromUid, tr.toUid]) {
        try {
          const r = await db.getChar(u); if (!r) continue;
          if (r.state.tradeLocks) { delete r.state.tradeLocks[tr.item]; if (tr.wantItem) delete r.state.tradeLocks[tr.wantItem]; }
          await db.saveChar(u, r.state, r.version, []);
        } catch (e) { /* desbloqueio é reforçado na próxima ação */ }
      }
      return { trade: tr };
    }
    if (req.a === 'confirm') {
      if (uid === tr.fromUid) tr.fromConfirmed = true;
      if (uid === tr.toUid) tr.toConfirmed = true;
      if (!(tr.fromConfirmed && tr.toConfirmed)) { await sysSet('trades', trades); return { trade: tr }; }
      // Executa a troca: trava os dois em ordem de uid.
      const [a, b] = [tr.fromUid, tr.toUid].sort();
      const runLocked = async (i) => {
        if (i >= 2) return doTrade();
        return withUser(i === 0 ? a : b, () => runLocked(i + 1));
      };
      async function doTrade() {
        const rA = await db.getChar(tr.fromUid), rB = await db.getChar(tr.toUid);
        if (!rA || !rB) fail(400, 'Jogador não encontrado.');
        const SA = rA.state, SB = rB.state;
        if (!((SA.inv.equip || []).includes(tr.item))) fail(400, 'O ofertante não tem mais o item.');
        if (tr.wantItem && !((SB.inv.equip || []).includes(tr.wantItem))) fail(400, 'O outro jogador não tem mais o item pedido.');
        if (tr.wantGold && (SB.gold || 0) < tr.wantGold) fail(400, 'O outro jogador não tem o ouro pedido.');
        // Transferência atômica: guarda os estados originais; se o 2º save
        // falhar, restaura o 1º — a troca nunca perde nem duplica item/ouro.
        const snapA = JSON.stringify(SA);
        const unequip = (St, itemId) => {
          if (St.equip && St.equip.gear && typeof St.equip.gear === 'object') {
            const slot = D.EQUIP[itemId] && D.EQUIP[itemId].slot;
            if (slot && St.equip.gear[slot] === itemId) delete St.equip.gear[slot];
          }
        };
        SA.inv.equip = SA.inv.equip.filter(x => x !== tr.item);
        unequip(SA, tr.item);
        // Sem duplicar: se o recebedor já ganhou o item por outro caminho
        // entre a oferta e a confirmação, não empilha outra cópia.
        SB.inv.equip = (SB.inv.equip || []);
        if (!SB.inv.equip.includes(tr.item)) SB.inv.equip.push(tr.item);
        if (tr.wantItem) {
          SB.inv.equip = SB.inv.equip.filter(x => x !== tr.wantItem);
          unequip(SB, tr.wantItem);
          if (!SA.inv.equip.includes(tr.wantItem)) SA.inv.equip.push(tr.wantItem);
        }
        if (tr.wantGold) { SB.gold -= tr.wantGold; SA.gold += tr.wantGold; }
        if (SA.tradeLocks) delete SA.tradeLocks[tr.item];
        if (SB.tradeLocks && tr.wantItem) delete SB.tradeLocks[tr.wantItem];
        tr.status = 'confirmed';
        const lgA = [{ type: 'trade', xp: 0, gold: tr.wantGold || 0, ref: tr.id, note: `Troca: enviou ${D.EQUIP[tr.item].n}${tr.wantItem ? `, recebeu ${D.EQUIP[tr.wantItem].n}` : ''}${tr.wantGold ? `, recebeu ${tr.wantGold} ouro` : ''}` }];
        const lgB = [{ type: 'trade', xp: 0, gold: -(tr.wantGold || 0), ref: tr.id, note: `Troca: recebeu ${D.EQUIP[tr.item].n}${tr.wantItem ? `, enviou ${D.EQUIP[tr.wantItem].n}` : ''}${tr.wantGold ? `, enviou ${tr.wantGold} ouro` : ''}` }];
        try {
          await db.saveChar(tr.fromUid, SA, rA.version, lgA);
          await db.saveChar(tr.toUid, SB, rB.version, lgB);
        } catch (e) {
          // Falha no meio da transferência: restaura o ofertante e marca
          // a troca como falha, para não haver perda nem duplicação.
          try {
            const fresh = await db.getChar(tr.fromUid);
            if (fresh) await db.saveChar(tr.fromUid, JSON.parse(snapA), fresh.version, []);
          } catch (e2) { console.error('trade: falha ao restaurar ofertante', e2.message); }
          tr.status = 'failed'; await sysSet('trades', trades);
          fail(409, 'A troca falhou no meio da transferência e foi desfeita. Tente de novo.');
        }
        await sysSet('trades', trades);
        return { trade: tr };
      }
      return runLocked(0);
    }
    fail(400, 'Ação de troca inválida.');
  }

  async function newUser(email, pass, google) {
    const id = crypto.randomUUID(), salt = crypto.randomBytes(16).toString('hex');
    const u = { id, email, google, salt: pass ? salt : null, hash: pass ? await scrypt(pass, salt) : null };
    try { await db.addUser(u); } catch (e) { fail(409, 'Este e-mail já está cadastrado.'); }
    return { ...u, sv: 0 };
  }


  // Dados do sistema (guildas, chefe semanal, trocas): guardados como blobs
  // com uid '__system__', sem tabela nova.
  async function sysGet(k, fallback) {
    const v = await db.getBlob('__system__', k);
    if (!v) return fallback;
    try { return JSON.parse(v); } catch (e) { return fallback; }
  }
  async function sysSet(k, obj) { await db.setBlob('__system__', k, JSON.stringify(obj)); }
  function weekKeyNow() { const t = E.br(Date.now()); const dt = new Date(Date.UTC(t.y, t.m - 1, t.d)); dt.setUTCDate(dt.getUTCDate() - (dt.getUTCDay() + 6) % 7); return dt.toISOString().slice(0, 10); }

  // Migração de nomes duplicados (V2.1): ninguém é apagado. O primeiro
  // criado (ordem de inserção) mantém o nome; os demais ganham sufixo
  // automático (Nome_2, Nome_3...) e 1 renomeação gratuita (freeRename).
  // O mesmo vale para nomes de guilda. Roda 1x a cada inicialização e é
  // idempotente (nomes já únicos não mudam).
  async function dedupeNames() {
    const rows = await db.allChars();
    const seen = new Map();
    for (const r of rows) {
      if (!r.state || !r.state.created || !r.state.name) continue;
      const base = String(r.state.name).trim();
      const norm = normName(base);
      let owned = false;
      try { await db.claimName(norm, r.uid, 'char'); owned = true; } catch (e) { if (!e.nameTaken) throw e; }
      if (owned && !seen.has(norm)) { seen.set(norm, r.uid); continue; }
      // Duplicado (ou nome já registrado por outro uid): sufixo automático.
      let n = 2, newName = base + '_' + n;
      while (seen.has(normName(newName))) { n++; newName = base + '_' + n; }
      r.state.name = newName;
      r.state.freeRename = (r.state.freeRename || 0) + 1;
      r.state.renamedByMigration = true;
      seen.set(normName(newName), r.uid);
      try { await db.claimName(normName(newName), r.uid, 'char'); } catch (e) { if (!e.nameTaken) throw e; }
      try { await db.saveChar(r.uid, r.state, r.version, [{ type: 'rename', xp: 0, gold: 0, ref: 'migration', note: `Nome duplicado migrado para ${newName} (renomeação gratuita disponível)` }]); } catch (e) { /* tenta de novo na próxima inicialização */ }
    }
    const guilds = await sysGet('guilds', []);
    const gseen = new Map();
    let guildsChanged = false;
    for (const g of guilds) {
      if (!g.name) continue;
      const norm = normName(g.name);
      let owned = false;
      try { await db.claimName(norm, g.id, 'guild'); owned = true; } catch (e) { if (!e.nameTaken) throw e; }
      if (owned && !gseen.has(norm)) { gseen.set(norm, g.id); continue; }
      let n = 2, newName = String(g.name).trim() + '_' + n;
      while (gseen.has(normName(newName))) { n++; newName = String(g.name).trim() + '_' + n; }
      g.name = newName;
      gseen.set(normName(newName), g.id);
      guildsChanged = true;
      try { await db.claimName(normName(newName), g.id, 'guild'); } catch (e) { if (!e.nameTaken) throw e; }
    }
    if (guildsChanged) await sysSet('guilds', guilds);
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x'), p = url.pathname, m = req.method, ip = ipOf(req);

    // V2.3 hotfix 2 — arquivos vendados do Three.js (public/vendor/): o 3D
    // não pode depender de CDN externo. Só serve .js de dentro de vendor/,
    // com content-type application/javascript e proteção contra traversal.
    // V2.3 — GLBs de exemplo do Ready Player Me vendados em
    // public/vendor/avatars/: o celular do usuário não conseguiu baixar o
    // GLB remoto (mesmo padrão dos CDNs do Three.js), então o avatar de
    // exemplo também mora dentro do app. Só serve .glb de dentro de
    // vendor/avatars/, com content-type model/gltf-binary. V2.3.1 — ícones
    // de imagem vendados em public/vendor/icons/ (PNG/WebP, mesmo padrão:
    // o celular não pode depender de download externo): só .png/.webp de
    // dentro de vendor/icons/, com content-type de imagem. V2.3.2 —
    // piloto premium: GLB do modelo KayKit Rogue_Hooded vendado em
    // public/vendor/characters/ (e acessórios em characters/gear/),
    // mesmo padrão: só .glb de dentro de vendor/characters/, com
    // content-type model/gltf-binary. Natal 2026 — banner do evento
    // vendado na raiz de vendor/ (natal-2026.webp): só imagem
    // (.webp/.png/.jpg) direto na raiz, com content-type de imagem.
    // Qualquer outro arquivo que não seja .js (vendor/), .glb
    // (vendor/avatars/ ou vendor/characters/), .png/.webp
    // (vendor/icons/) nem imagem na raiz de vendor/ é 403.
    if (m === 'GET' && p.startsWith('/vendor/')) {
      const safe = path.normalize(p.slice('/vendor/'.length)).replace(/^(\.\.(\/|\\|$))+/, '');
      const file = path.join(__dirname, 'public', 'vendor', safe);
      const root = path.join(__dirname, 'public', 'vendor') + path.sep;
      const isJs = /\.js$/.test(file);
      const isAvGlb = /\.glb$/i.test(file) && file.startsWith(path.join(root, 'avatars') + path.sep);
      const isCharGlb = /\.glb$/i.test(file) && file.startsWith(path.join(root, 'characters') + path.sep);
      const isIcon = /\.(png|webp)$/i.test(file) && file.startsWith(path.join(root, 'icons') + path.sep);
      const isRootImg = /\.(webp|png|jpg)$/i.test(file) && path.dirname(file) + path.sep === root;
      if (!file.startsWith(root) || (!isJs && !isAvGlb && !isCharGlb && !isIcon && !isRootImg)) { res.writeHead(403, { 'Content-Type': 'text/plain', ...HEAD }); return res.end('proibido'); }
      return fs.readFile(file, (e, d) => {
        if (e) { res.writeHead(404, { 'Content-Type': 'text/plain', ...HEAD }); return res.end('não encontrado'); }
        const ct = isJs ? 'application/javascript; charset=utf-8' : (isIcon || isRootImg) ? (/\.webp$/i.test(file) ? 'image/webp' : /\.png$/i.test(file) ? 'image/png' : 'image/jpeg') : 'model/gltf-binary';
        res.writeHead(200, { 'Content-Type': ct, 'Cache-Control': 'public, max-age=86400', ...HEAD }); res.end(d);
      });
    }
    if (m === 'GET' && !p.startsWith('/api/')) {
      return fs.readFile(path.join(__dirname, 'public', 'index.html'), (e, d) => {
        res.writeHead(e ? 404 : 200, { 'Content-Type': 'text/html; charset=utf-8', ...HEAD }); res.end(e ? 'index.html não encontrado' : d);
      });
    }
    if (p === '/api/health') return send(res, 200, { ok: true });
    if (p === '/api/meta') {
      return send(res, 200, {
        google: !!(ENV.GOOGLE_CLIENT_ID && ENV.GOOGLE_CLIENT_SECRET && PUBLIC_URL), ai: !!aiProvider(), aiProvider: aiProvider(), mail: !!ENV.RESEND_API_KEY,
        classes: D.CLASSES, evo: D.EVO, rk: D.RK, rar: D.RAR, shop: D.SHOP, sh: D.SH, tries: D.CFG.quizTries, reclass: D.CFG.reclass,
        skills: D.SKILLS, skillMain: D.SKILL_MAIN, skillCfg: { spPerLevel: D.CFG.spPerLevel, skillSpPerLevel: D.CFG.skillSpPerLevel, skillMaxLevel: D.CFG.skillMaxLevel, skillRespecGoldPerSp: D.CFG.skillRespecGoldPerSp, energyMax: D.CFG.energyMax, energyPerQuest: D.CFG.energyPerQuest },
        arenaCfg: D.ARENA_CFG, strategies: D.ARENA_STRATEGIES, classAdvantage: D.CLASS_ADVANTAGE, balance: D.BALANCE,
        equipSlots: D.EQUIP_SLOTS, slotNames: D.SLOT_NAMES, gear: D.EQUIP, shopCfg: D.SHOP_CFG,
        // V2.2: faixas de poder, evolução visual, Despertar, mundo, eventos
        powerCfg: D.POWER_CFG, evoStages: D.EVO_STAGES, awakenStages: D.AWAKEN_STAGES, regions: D.REGIONS, events: D.EVENTS, eventNeed: D.EVENT_NEED,
        legendaryMissions: D.LEGENDARY_MISSIONS, storyChapters: D.STORY_CHAPTERS, secretAch: D.SECRET_ACH.map(s => ({ id: s.id })), prestigeCfg: D.PRESTIGE_CFG, gearVisualSlots: D.GEAR_VISUAL_SLOTS,
        // V2.3: personagem 3D realista (Ready Player Me)
        rpm: { host: D.RPM_CFG.host, maxUrlLen: D.RPM_CFG.maxUrlLen, examples: D.RPM_CFG.examples },
        // V2.3.2: modelos premium (KayKit, CC0) — um por classe-base
        premium: D.PREMIUM_CFG
      });
    }
    // Ranking online: público, sem expor e-mail ou dados privados. Ordena por
    // nível, XP e chefes derrotados. Com login, inclui também a posição do jogador.
    if (p === '/api/ranking' && m === 'GET') {
      if (limited('rk' + ip, 60, 6e4)) fail(429, 'Muitas consultas. Aguarde.');
      const rows = await db.allChars();
      const entries = rows.filter(r => r.state && r.state.created).map(r => {
        const S = r.state;
        return { uid: r.uid, name: S.name, cls: S.cls[0] || '', clsName: (D.CLASSES[S.cls[0]] || {}).n || '', level: S.level, xp: S.xp, clears: S.clears, streak: S.streak, rank: D.RK[S.rank] ? D.RK[S.rank].k : 'E', rankName: D.RK[S.rank] ? D.RK[S.rank].n : '' };
      });
      // Adversários simulados entram no ranking de nível como jogadores
      // normais: nada na resposta pública os identifica (a flag fica só
      // no servidor, para as regras internas).
      for (const b of D.BOTS) {
        // Nível exibido progride com as semanas (botRankLevel); o nível de
        // combate continua sendo a base (botState). Sem campo 'bot' na
        // resposta pública: simulados seguem anônimos no ranking.
        const rl = E.botRankLevel(b, Date.now());
        const rr = E.rankOf({ level: rl.level, clears: 0 });
        entries.push({ uid: b.id, name: b.name, cls: b.cls, clsName: D.CLASSES[b.cls].n, level: rl.level, xp: rl.xp, clears: 0, streak: 0, rank: D.RK[rr] ? D.RK[rr].k : 'E', rankName: D.RK[rr] ? D.RK[rr].n : '' });
      }
      const page = Math.max(1, +url.searchParams.get('page') || 1);
      const limit = Math.max(1, Math.min(50, +url.searchParams.get('limit') || 50));
      const full = E.rankList(entries).map(({ uid, ...rest }) => rest);
      const items = full.slice((page - 1) * limit, page * limit);
      let myPos = null;
      const me = await auth(req).catch(() => null);
      if (me) { const all = E.rankList(entries); const i = all.findIndex(e => e.uid === me.id); if (i >= 0) myPos = i + 1; }
      return send(res, 200, { items, total: entries.length, myPos, page, limit, pages: Math.max(1, Math.ceil(entries.length / limit)) });
    }
    // Ranking da arena: público, por pontos de arena. Adversários simulados
    // entram com 0 pontos, como jogadores normais; a recompensa semanal em
    // ouro só vai para jogadores reais.
    if (p === '/api/arena/ranking' && m === 'GET') {
      if (limited('ark' + ip, 60, 6e4)) fail(429, 'Muitas consultas. Aguarde.');
      const rows = await db.allChars();
      const entries = rows.filter(r => r.state && r.state.created).map(r => {
        const S = r.state; E.ensureArena(S);
        return { uid: r.uid, name: S.name, cls: S.cls[0] || '', clsName: (D.CLASSES[S.cls[0]] || {}).n || '', level: S.level, points: S.arena.points || 0, wins: S.arena.wins || 0, losses: S.arena.losses || 0, streak: S.arena.streak || 0 };
      });
      for (const b of D.BOTS) entries.push({ uid: b.id, name: b.name, cls: b.cls, clsName: D.CLASSES[b.cls].n, level: b.level, points: 0, wins: 0, losses: 0, streak: 0 });
      const page = Math.max(1, +url.searchParams.get('page') || 1);
      const limit = Math.max(1, Math.min(50, +url.searchParams.get('limit') || 50));
      const full = E.arenaList(entries).map(({ uid, ...rest }) => rest);
      const items = full.slice((page - 1) * limit, page * limit);
      let myPos = null, myPoints = 0;
      const me = await auth(req).catch(() => null);
      if (me) { const all = E.arenaList(entries); const i = all.findIndex(e => e.uid === me.id); if (i >= 0) { myPos = i + 1; myPoints = all[i].points; } }
      return send(res, 200, { items, total: entries.length, myPos, myPoints, weeklyGold: D.ARENA_CFG.weeklyGold, page, limit, pages: Math.max(1, Math.ceil(entries.length / limit)) });
    }

    // --- autenticação ---
    if (p === '/api/auth/register' || p === '/api/auth/login') {
      if (m !== 'POST') fail(405, 'Método inválido.');
      if (limited('auth' + ip, 15, 6e5)) fail(429, 'Muitas tentativas. Aguarde alguns minutos.');
      const { email, pass } = await readBody(req), em = String(email || '').trim().toLowerCase();
      if (!EMAIL.test(em) || typeof pass !== 'string') fail(400, 'Informe um e-mail válido e a senha.');
      if (p.endsWith('register')) {
        if (pass.length < 8 || pass.length > 100) fail(400, 'A senha precisa ter de 8 a 100 caracteres.');
        return send(res, 200, { token: issue(await newUser(em, pass)) });
      }
      const u = await db.userByEmail(em);
      const ok = u && u.hash && safeEq(await scrypt(pass, u.salt), u.hash);
      if (!ok) fail(401, 'E-mail ou senha incorretos.');
      return send(res, 200, { token: issue(u) });
    }
    if (p === '/api/auth/forgot' && m === 'POST') {
      if (limited('forgot' + ip, 5, 36e5)) fail(429, 'Muitas tentativas. Aguarde.');
      const em = String((await readBody(req)).email || '').trim().toLowerCase(), u = EMAIL.test(em) && await db.userByEmail(em);
      if (u) {
        const tk = crypto.randomBytes(32).toString('hex');
        await db.addReset(crypto.createHash('sha256').update(tk).digest('hex'), u.id, new Date(Date.now() + 36e5).toISOString());
        await mail(em, 'Recuperar senha - O Sistema', `Abra o link para criar uma nova senha (vale por 1 hora):\n${PUBLIC_URL || ''}/#reset=${tk}`);
      }
      return send(res, 200, { ok: true }); // resposta igual para não revelar quais e-mails existem
    }
    if (p === '/api/auth/reset' && m === 'POST') {
      if (limited('reset' + ip, 10, 36e5)) fail(429, 'Muitas tentativas. Aguarde.');
      const { token, pass } = await readBody(req);
      if (typeof pass !== 'string' || pass.length < 8 || pass.length > 100) fail(400, 'A senha precisa ter de 8 a 100 caracteres.');
      const uid = await db.takeReset(crypto.createHash('sha256').update(String(token || '')).digest('hex'));
      if (!uid) fail(400, 'Link inválido ou expirado.');
      const salt = crypto.randomBytes(16).toString('hex'); await db.setPass(uid, salt, await scrypt(pass, salt));
      return send(res, 200, { ok: true });
    }
    if (p === '/api/auth/google' && m === 'GET') {
      if (!(ENV.GOOGLE_CLIENT_ID && ENV.GOOGLE_CLIENT_SECRET && PUBLIC_URL)) fail(503, 'Login com Google não configurado.');
      const st = Date.now() + '.' + crypto.randomBytes(8).toString('hex'), q = new URLSearchParams({
        client_id: ENV.GOOGLE_CLIENT_ID, redirect_uri: PUBLIC_URL + '/api/auth/google/cb', response_type: 'code', scope: 'openid email', state: st + '.' + sign(st), prompt: 'select_account'
      });
      res.writeHead(302, { Location: 'https://accounts.google.com/o/oauth2/v2/auth?' + q, ...HEAD }); return res.end();
    }
    if (p === '/api/auth/google/cb' && m === 'GET') {
      const st = String(url.searchParams.get('state') || ''), k = st.lastIndexOf('.'), body = st.slice(0, k);
      if (k < 0 || !safeEq(sign(body), st.slice(k + 1)) || Date.now() - +body.split('.')[0] > 6e5) fail(400, 'Estado inválido.');
      const r = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code: String(url.searchParams.get('code') || ''), client_id: ENV.GOOGLE_CLIENT_ID, client_secret: ENV.GOOGLE_CLIENT_SECRET, redirect_uri: PUBLIC_URL + '/api/auth/google/cb', grant_type: 'authorization_code' })
      });
      const j = await r.json(); if (!r.ok || !j.id_token) fail(400, 'Falha no login com Google.');
      const c = JSON.parse(Buffer.from(j.id_token.split('.')[1], 'base64url')); // veio direto do endpoint TLS do Google
      if (c.aud !== ENV.GOOGLE_CLIENT_ID || !['accounts.google.com', 'https://accounts.google.com'].includes(c.iss) || c.exp * 1000 < Date.now() || !c.email_verified) fail(400, 'Token do Google inválido.');
      const em = String(c.email).toLowerCase();
      let u = await db.userByGoogle(c.sub) || await db.userByEmail(em);
      if (!u) u = await newUser(em, null, c.sub); else if (!u.google) await db.setGoogle(u.id, c.sub);
      res.writeHead(302, { Location: '/#token=' + issue(u), ...HEAD }); return res.end();
    }

    // --- tudo abaixo exige login ---
    const user = await auth(req); if (!user) fail(401, 'Faça login.');
    const uid = user.id;
    if (limited('u' + uid, 240, 6e4)) fail(429, 'Calma! Muitas ações em pouco tempo.');

    if (p === '/api/auth/logout-all' && m === 'POST') { await db.bumpSv(uid); return send(res, 200, { ok: true }); }
    if (p === '/api/state' && m === 'GET') { const out = await act(uid, null); out.state.isAdmin = isAdmin(user); return send(res, 200, out); }
    // Adversários da arena: jogadores reais (menos você) + adversários
    // simulados, com o tempo de espera para desafiar cada um de novo e as
    // batalhas que restam hoje. Nada na resposta identifica os simulados.
    if (p === '/api/arena/opponents' && m === 'GET') {
      const now = Date.now();
      const row = await db.getChar(uid), S = row ? row.state : E.newState(now);
      E.ensureArena(S, now);
      const rows = await db.allChars();
      const opps = rows.filter(r => r.state && r.state.created && r.uid !== uid).map(r => {
        const o = r.state; E.ensureArena(o, now);
        const last = (S.arena.lastVs && S.arena.lastVs[r.uid]) || 0;
        return { uid: r.uid, name: o.name, cls: o.cls[0] || '', clsName: (D.CLASSES[o.cls[0]] || {}).n || '', level: o.level, rank: D.RK[o.rank] ? D.RK[o.rank].k : 'E', points: o.arena.points || 0, wins: o.arena.wins || 0, cdLeft: Math.max(0, Math.ceil((last + D.ARENA_CFG.cooldownMs - now) / 1000)), defendedToday: o.arena.defendedToday || 0, inBattle: !!(o.arena.battle && o.arena.battle.status === 'active') };
      });
      for (const b of D.BOTS) {
        const last = (S.arena.lastVs && S.arena.lastVs[b.id]) || 0;
        opps.push({ uid: b.id, name: b.name, cls: b.cls, clsName: D.CLASSES[b.cls].n, level: b.level, rank: 'E', points: 0, wins: 0, cdLeft: Math.max(0, Math.ceil((last + D.ARENA_CFG.cooldownMs - now) / 1000)), defendedToday: 0, inBattle: false });
      }
      opps.sort((a, b) => (b.level - a.level) || String(a.name).localeCompare(String(b.name), 'pt-BR'));
      return send(res, 200, { opponents: opps, battlesLeft: Math.max(0, D.ARENA_CFG.maxBattlesDay - (S.arena.battlesToday || 0)), energy: S.skills ? S.skills.energy : 100, points: S.arena.points || 0 });
    }
    if (p === '/api/arena/battle' && m === 'GET') {
      const row = await db.getChar(uid), S = row ? row.state : E.newState(Date.now());
      E.ensureArena(S, Date.now());
      const b = S.arena.battle;
      return send(res, 200, { battle: b && b.status === 'active' ? E.arenaBattleView(b, uid) : null });
    }
    // V2.2: estatísticas da arena (vitórias, derrotas, taxa, sequência,
    // total, histórico, pontos e posição) — calculadas no servidor.
    if (p === '/api/arena/stats' && m === 'GET') {
      const row = await db.getChar(uid), S = row ? row.state : E.newState(Date.now());
      E.ensureArena(S, Date.now());
      const stats = E.arenaStats(S);
      const rows = await db.allChars();
      const entries = rows.filter(r => r.state && r.state.created).map(r => { const o = r.state; E.ensureArena(o); return { uid: r.uid, points: o.arena.points || 0, wins: o.arena.wins || 0, name: o.name }; });
      entries.sort((a, b) => (b.points - a.points) || (b.wins - a.wins) || String(a.name).localeCompare(String(b.name), 'pt-BR'));
      const myPos = entries.findIndex(e => e.uid === uid) + 1;
      return send(res, 200, { ...stats, myPos: myPos || null, blocked: (S.arena.blockedLog || []).slice(0, 20) });
    }
    // V2.2: mundo (regiões + progresso) e evento global da semana.
    if (p === '/api/world' && m === 'GET') {
      const row = await db.getChar(uid), S = row ? row.state : E.newState(Date.now());
      const v = E.view(S, Date.now());
      return send(res, 200, { regions: v.calc.regions, event: v.calc.event, power: v.calc.power });
    }
    if (p === '/api/events' && m === 'GET') {
      const row = await db.getChar(uid), S = row ? row.state : E.newState(Date.now());
      const ev = E.ensureEvent(S, Date.now());
      return send(res, 200, { event: ev, joined: !!(S.events && S.events.joined), missions: (S.events && S.events.missions) || 0, claimed: !!(S.events && S.events.claimed) });
    }
    // V2.2: comparação de poder com um adversário, sem iniciar batalha.
    // Usada pela tela de perigo antes do desafio.
    if (p === '/api/power' && m === 'POST') {
      const { vs } = await readBody(req);
      const row = await db.getChar(uid), S = row ? row.state : E.newState(Date.now());
      let def;
      if (String(vs || '').startsWith('bot:')) {
        const bot = D.BOTS.find(b => b.id === vs); if (!bot) fail(400, 'Adversário não encontrado.');
        def = E.botState(bot, S.level, Date.now());
      } else {
        const dRow = await db.getChar(String(vs || ''));
        if (!dRow || !dRow.state.created) fail(400, 'Adversário não encontrado.');
        def = dRow.state;
      }
      return send(res, 200, { ...E.powerCheck(S, def), name: def.name });
    }
    if (p === '/api/mission/analyze' && m === 'POST') {
      if (limited('madd' + uid, 20, 864e5)) fail(429, 'Limite de 20 análises de missão por dia atingido.');
      const { name } = await readBody(req);
      return send(res, 200, await analyzeMission(name));
    }
    if (p === '/api/act' && m === 'POST') {
      const r = await readBody(req); if (!CLIENT_ACTIONS.has(r.a)) fail(400, 'Ação inválida.');
      delete r.admin; delete r.server; // o navegador nunca decide quem é admin nem ações internas
      if (r.a === 'guildCreate' || r.a === 'guildJoin' || r.a === 'guildLeave' || r.a === 'guildKick') { const out = await guildAct(uid, r); out.state.isAdmin = isAdmin(user); return send(res, 200, out); }
      if (r.a === 'bossHit') { const out = await bossAct(uid, r); out.state.isAdmin = isAdmin(user); return send(res, 200, out); }
      if (r.a === 'addAi') {
        const expect = signSugg({ name: String(r.name || '').trim().slice(0, 60), cat: r.cat, v: r.v === 'foto' ? 'foto' : 'manual' });
        if (typeof r.sig !== 'string' || !safeEq(expect, r.sig)) fail(400, 'Sugestão da IA inválida. Analise a missão de novo.');
      }
      if (r.a === 'arenaFight') return send(res, 200, await arenaAct(uid, r));
      if (r.a === 'arenaStart' || r.a === 'arenaTurn') return send(res, 200, await arenaTurnAct(uid, r));
      return send(res, 200, await act(uid, r));
    }
    if (p === '/api/guilds' && m === 'GET') {
      const guilds = await sysGet('guilds', []);
      const rows = await db.allChars();
      const byUid = {}; for (const r of rows) if (r.state && r.state.created) byUid[r.uid] = r.state;
      // Guerra desta semana: placar ao vivo (média por membro ativo).
      const wk = weekKeyNow();
      const warRank = E.guildWarRanking(guilds.filter(g => g.war && g.war.key === wk));
      const warById = {}; for (const r of warRank) warById[r.id] = r;
      const items = guilds.map(g => {
        const members = (g.members || []).map(u => byUid[u] ? { uid: u, name: byUid[u].name, level: byUid[u].level, cls: byUid[u].cls[0] || '' } : null).filter(Boolean);
        const score = members.reduce((a, mm) => a + ((byUid[mm.uid].wk.c.any) || 0), 0);
        return { id: g.id, name: g.name, leaderUid: g.leaderUid, leaderName: byUid[g.leaderUid] ? byUid[g.leaderUid].name : '', members, count: members.length, maxMembers: D.GUILD_CFG.maxMembers, weeklyQuests: (g.weekly && g.weekly.quests) || 0, weeklyNeed: E.guildWeeklyNeed(members.length), weeklyRewarded: !!(g.weekly && g.weekly.rewarded), score,
          warScore: warById[g.id] ? warById[g.id].score : 0, warPos: warById[g.id] ? warById[g.id].pos : null, warActive: warById[g.id] ? warById[g.id].active : 0,
          warPending: !!(g.war && g.war.key && g.war.key !== wk), warLast: g.warLast || null };
      }).sort((a, b) => b.score - a.score);
      return send(res, 200, { items, createCost: D.GUILD_CFG.createCost, maxMembers: D.GUILD_CFG.maxMembers, warCfg: D.GUILD_WAR_CFG });
    }
    // --- chat global e da guilda (2026-12-06) ---
    // GET /api/chat?channel=global|guild:<id> — lê as últimas 100 mensagens.
    // POST /api/chat {channel, text} — envia (1 a 200 caracteres, 1 msg/3s).
    // O nome exibido é o do personagem no servidor, nunca o do navegador.
    async function chatChannel(uid, channel) {
      if (channel === 'global') return channel;
      const id = String(channel || '').startsWith('guild:') ? String(channel).slice(6) : '';
      if (!/^[A-Za-z0-9_-]+$/.test(id)) fail(400, 'Canal inválido.');
      const guilds = await sysGet('guilds', []);
      const g = guilds.find(x => x.id === id);
      if (!g || !(g.members || []).includes(uid)) fail(403, 'Só membros desta guilda podem ver este chat.');
      return 'guild:' + id;
    }
    if (p === '/api/chat' && m === 'GET') {
      const channel = await chatChannel(uid, url.searchParams.get('channel') || 'global');
      return send(res, 200, { channel, items: await db.chatList(channel, 100) });
    }
    if (p === '/api/chat' && m === 'POST') {
      const r = await readBody(req);
      const channel = await chatChannel(uid, r.channel || 'global');
      const row = await db.getChar(uid);
      if (!row || !row.state.created) fail(400, 'Crie o personagem primeiro.');
      const text = String(r.text || '').trim();
      if (!text || text.length > 200) fail(400, 'A mensagem tem de 1 a 200 caracteres.');
      if (limited('chat' + uid, 1, 3000)) fail(429, 'Calma! Espere 3 segundos entre mensagens.');
      const item = await db.chatAdd(channel, uid, row.state.name, text);
      return send(res, 200, { ok: true, item });
    }
    if (p === '/api/boss' && m === 'GET') {
      const wk = weekKeyNow();
      let boss = await sysGet('boss', null);
      if (!boss || boss.week !== wk) {
        const players = (await db.allChars()).filter(r => r.state && r.state.created).length;
        boss = { week: wk, hp: D.BOSS_CFG.hpPerPlayer * Math.max(1, players), maxHp: D.BOSS_CFG.hpPerPlayer * Math.max(1, players), damage: {}, attacked: {}, defeated: false };
      }
      const rows = await db.allChars();
      const byUid = {}; for (const r of rows) if (r.state && r.state.created) byUid[r.uid] = r.state;
      const ranking = Object.entries(boss.damage || {}).map(([u, d]) => ({ uid: u, name: byUid[u] ? byUid[u].name : '?', dmg: d })).sort((a, b) => b.dmg - a.dmg).slice(0, 10).map(({ uid, ...rest }) => rest);
      const row = await db.getChar(uid), S = row ? row.state : E.newState(Date.now());
      const now = Date.now();
      const nextMonday = new Date(now); nextMonday.setUTCHours(0, 0, 0, 0); nextMonday.setUTCDate(nextMonday.getUTCDate() + ((8 - nextMonday.getUTCDay()) % 7 || 7));
      return send(res, 200, { week: boss.week, hp: boss.hp, maxHp: boss.maxHp, defeated: !!boss.defeated, ranking, myDamage: (boss.damage || {})[uid] || 0, attackedToday: (boss.attacked || {})[uid] === S.day, myHitDamage: E.bossDamage(S), nextBossIn: Math.max(0, nextMonday.getTime() - now), rewardGold: D.BOSS_CFG.rewardGold, rewardXp: D.BOSS_CFG.rewardXp });
    }
    if (p === '/api/diary' && m === 'GET') {
      const row = await db.getChar(uid), S = row ? row.state : E.newState(Date.now());
      const ledger = await db.ledger(uid, 200);
      const byDay = {};
      for (const l of ledger) { const d = String(l.ts || '').slice(0, 10); if (!byDay[d]) byDay[d] = { xp: 0, gold: 0 }; byDay[d].xp += l.xp || 0; byDay[d].gold += l.gold || 0; }
      return send(res, 200, { days: S.hist || [], byDay, level: S.level, streak: S.streak, best: S.best });
    }
    if (p === '/api/trades' && m === 'GET') {
      const trades = await sysGet('trades', []);
      const rows = await db.allChars();
      const byUid = {}; for (const r of rows) if (r.state && r.state.created) byUid[r.uid] = r.state;
      const mine = trades.filter(t => t.fromUid === uid || t.toUid === uid).map(t => ({
        ...t, fromName: byUid[t.fromUid] ? byUid[t.fromUid].name : '?', toName: byUid[t.toUid] ? byUid[t.toUid].name : '?',
        itemName: D.EQUIP[t.item] ? D.EQUIP[t.item].n : '', wantItemName: t.wantItem && D.EQUIP[t.wantItem] ? D.EQUIP[t.wantItem].n : ''
      }));
      return send(res, 200, { items: mine });
    }
    if (p === '/api/trade' && m === 'POST') {
      const r = await readBody(req);
      if (!['offer', 'confirm', 'cancel'].includes(r.a)) fail(400, 'Ação de troca inválida.');
      return send(res, 200, await tradeAct(uid, r));
    }
    // --- admin: só o dono (ADMIN_EMAIL). Checagem em CADA rota. ---
    if (p.startsWith('/api/admin/')) {
      if (!isAdmin(user)) fail(403, 'Acesso negado: só o administrador.');
      if (p === '/api/admin/players' && m === 'GET') {
        const rows = await db.allChars();
        const items = rows.filter(r => r.state && r.state.created).map(r => ({ uid: r.uid, name: r.state.name, cls: r.state.cls[0] || '', clsName: (D.CLASSES[r.state.cls[0]] || {}).n || '', level: r.state.level, gold: r.state.gold, xp: r.state.xp, guildId: r.state.guildId || '', bot: false }));
        // Só o ADM vê quem é adversário simulado (marcado aqui, na rota admin).
        for (const b of D.BOTS) items.push({ uid: b.id, name: b.name, cls: b.cls, clsName: D.CLASSES[b.cls].n, level: b.level, gold: 0, xp: 0, guildId: '', bot: true });
        return send(res, 200, { items });
      }
      if (p === '/api/admin/ledger' && m === 'GET') {
        const t = String(url.searchParams.get('uid') || '');
        return send(res, 200, { items: await db.ledger(t, 50) });
      }
      // V2.2: tentativas de ataque bloqueadas (poder/proteção), para
      // monitoramento de abuso. Só o ADM vê.
      if (p === '/api/admin/blocked' && m === 'GET') {
        const rows = await db.allChars();
        const items = [];
        for (const r of rows) {
          if (!r.state || !r.state.created) continue;
          for (const b of (r.state.arena && r.state.arena.blockedLog) || []) items.push({ uid: r.uid, name: r.state.name, ...b });
        }
        items.sort((a, b) => String(b.ts || '').localeCompare(String(a.ts || '')));
        return send(res, 200, { items: items.slice(0, 100), total: items.length });
      }
      if (p === '/api/admin/grant' && m === 'POST') {
        const r = await readBody(req), t = String(r.uid || '');
        if (!t) fail(400, 'Informe o jogador.');
        return send(res, 200, await withUser(t, async () => {
          const row = await db.getChar(t); if (!row || !row.state.created) fail(400, 'Jogador não encontrado.');
          const S = row.state;
          const c = E.run(S, { a: 'adminGrant', admin: true, gold: +r.gold || 0, xp: +r.xp || 0, item: r.item || '', level: r.level || 0, clears: +r.clears || 0, title: r.title || '' }, Date.now(), Math.random);
          await db.saveChar(t, S, row.version, c.lg);
          return { ok: true, ev: c.ev };
        }));
      }
      if (p === '/api/admin/reset-arena' && m === 'POST') {
        const r = await readBody(req), t = String(r.uid || '');
        if (!t) fail(400, 'Informe o jogador.');
        return send(res, 200, await withUser(t, async () => {
          const row = await db.getChar(t); if (!row || !row.state.created) fail(400, 'Jogador não encontrado.');
          const S = row.state;
          const c = E.run(S, { a: 'adminResetArena', admin: true }, Date.now(), Math.random);
          await db.saveChar(t, S, row.version, c.lg);
          return { ok: true };
        }));
      }
      fail(404, 'Não encontrado.');
    }
    if (p === '/api/ledger' && m === 'GET') return send(res, 200, { items: await db.ledger(uid, url.searchParams.get('n')) });
    if (p === '/api/export' && m === 'GET') {
      const row = await db.getChar(uid);
      return send(res, 200, { email: user.email, state: row && row.state, ledger: await db.ledger(uid, 200) }, { 'Content-Disposition': 'attachment; filename="meus-dados.json"' });
    }
    if (p === '/api/account' && m === 'DELETE') { await withUser(uid, () => db.deleteAccount(uid)); return send(res, 200, { ok: true }); }

    if (p === '/api/photo') {
      if (m === 'GET') return send(res, 200, { data: await db.getBlob(uid, 'photo') });
      if (m === 'DELETE') { await db.delBlobs(uid, 'photo'); return send(res, 200, { ok: true }); }
      if (m === 'POST') {
        const row = await db.getChar(uid), { data } = await readBody(req);
        if (!row || !row.state.avatar.consent) fail(403, 'Dê o consentimento antes de enviar a foto.');
        if (typeof data === 'string' && /heic|heif/i.test(data)) fail(400, HEIC_MSG);
        if (typeof data !== 'string' || !IMG.test(data) || data.length > 220000) fail(400, 'Imagem inválida ou grande demais. Use uma foto JPG, PNG ou WebP.');
        await db.setBlob(uid, 'photo', data); return send(res, 200, { ok: true });
      }
    }
    if (p === '/api/proof' && m === 'POST') {
      const { id, data } = await readBody(req);
      if (typeof data === 'string' && /heic|heif/i.test(data)) fail(400, HEIC_MSG);
      if (typeof data !== 'string' || !IMG.test(data) || data.length > 150000) fail(400, 'Imagem inválida ou grande demais. Use uma foto JPG, PNG ou WebP.');
      const out = await act(uid, { a: 'proof', id }); await db.setBlob(uid, 'proof:' + (id | 0), data);
      return send(res, 200, out);
    }

    if (p === '/api/quiz/gen' && m === 'POST') {
      const { id, topic } = await readBody(req), t = String(topic || '').replace(/["\n\r\\]/g, ' ').trim().slice(0, 120);
      if (t.length < 3) fail(400, 'Informe o assunto.');
      if (limited('quiz' + uid, 20, 864e5)) fail(429, 'Limite diário de quizzes atingido.');
      const first = await act(uid, { a: 'quizStart', id });
      const q = first.state.quests.find(x => x.id === +id), lv = first.state.level < 10 ? 'fácil' : first.state.level < 25 ? 'médio' : 'difícil';
      try {
        const txt = await ai(`Crie 3 perguntas de múltipla escolha (4 alternativas, só uma correta), em português, nível ${lv}, para checar se a pessoa realmente ${q.name === 'Ler livro' ? 'leu este trecho de livro' : 'estudou este assunto'}: "${t}". Responda APENAS com JSON: {"q":[{"p":"pergunta","o":["a","b","c","d"],"c":0}]} onde c é o índice da correta.`);
        const j = parseJson(txt), qs = (j.q || []).slice(0, 3).map(x => ({ p: String(x.p), o: x.o.map(String), c: x.c | 0 })).map(shuffleQ);
        return send(res, 200, await act(uid, { a: 'quizSet', id, qs }));
      } catch (e) { await act(uid, { a: 'quizFail', id }); fail(e.status || 502, e.status ? e.message : 'Não foi possível gerar o quiz agora. Tente de novo.'); }
    }
    if (p === '/api/suggest' && m === 'POST') {
      if (limited('sug' + uid, 10, 864e5)) fail(429, 'Limite diário de sugestões atingido.');
      const row = await db.getChar(uid); if (!row || !row.state.created) fail(400, 'Crie o personagem primeiro.');
      const S = row.state, h = S.hist.slice(-7), rate = h.length ? Math.round(100 * h.reduce((a, x) => a + x.done, 0) / Math.max(1, h.reduce((a, x) => a + x.total, 0))) : null;
      const txt = await ai(`Sugira 3 missões diárias curtas e realistas para um jogador de produtividade gamificada. Nível ${S.level}, classe ${S.cls.join('>')}, sequência ${S.streak} dias, taxa de conclusão recente ${rate === null ? 'desconhecida' : rate + '%'}, missões atuais: ${S.quests.map(q => q.name).join(', ')}. Não repita as atuais. Responda APENAS com JSON: {"s":[{"name":"...","cat":"fisico|mente|trabalho|outro","xp":20,"v":"manual|foto"}]}`, 600);
      const j = parseJson(txt), cats = ['fisico', 'mente', 'trabalho', 'outro'];
      return send(res, 200, { items: (j.s || []).slice(0, 3).map(x => ({ name: String(x.name).slice(0, 60), cat: cats.includes(x.cat) ? x.cat : 'outro', xp: Math.max(10, Math.min(60, x.xp | 0 || 20)), v: x.v === 'foto' ? 'foto' : 'manual' })) });
    }
    fail(404, 'Não encontrado.');
  }

  const server = http.createServer(async (req, res) => {
    try { await handle(req, res); }
    catch (e) {
      if (res.headersSent) return res.end();
      if (e instanceof E.GameError) return send(res, 400, { error: e.message });
      if (e.status) return send(res, e.status, { error: e.message });
      console.error(e); send(res, 500, { error: 'Erro no servidor.' });
    }
  });
  await dedupeNames(); // migração de nomes duplicados (1x por inicialização)
  return { server, db, dedupeNames };
}

if (require.main === module) {
  createServer().then(({ server, db }) => server.listen(ENV.PORT || 3000, () => console.log(`O Sistema rodando na porta ${ENV.PORT || 3000} (banco: ${db.kind})`)));
}
module.exports = { createServer, aiProvider, geminiText };
