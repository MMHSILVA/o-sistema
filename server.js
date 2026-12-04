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
async function ai(prompt, max = 1200) {
  if (!ENV.ANTHROPIC_API_KEY) fail(503, 'IA indisponível: servidor sem ANTHROPIC_API_KEY.');
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': ENV.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: ENV.ANTHROPIC_MODEL || 'claude-sonnet-5-5', max_tokens: max, messages: [{ role: 'user', content: prompt }] })
  });
  if (!r.ok) fail(502, 'Falha ao consultar a IA.');
  const j = await r.json(); return (j.content || []).map(c => c.text || '').join('');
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

const CLIENT_ACTIONS = new Set(['create', 'avatar', 'rename', 'add', 'drop', 'tstart', 'gps', 'quizAnswer', 'done', 'alloc', 'evolve', 'reclass', 'buy', 'use', 'equip', 'claim', 'extract', 'shUp', 'obj', 'title']);
const IMG = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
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

  async function apply(uid, req, rng) {
    for (let i = 0; i < 3; i++) {
      const row = await db.getChar(uid), S = row ? row.state : E.newState(Date.now()), ver = row ? row.version : 0;
      const before = JSON.stringify(S);
      const c = E.run(S, req, Date.now(), rng);
      if (!row || c.lg.length || JSON.stringify(S) !== before) {
        try { await db.saveChar(uid, S, ver, c.lg); } catch (e) { if (e.conflict) continue; throw e; }
      }
      for (const f of c.fx) if (f.blobDel) await db.delBlobs(uid, f.blobDel);
      return { state: E.view(S, Date.now()), ev: c.ev };
    }
    fail(409, 'Conflito ao salvar. Tente de novo.');
  }
  const act = (uid, req, rng) => withUser(uid, () => apply(uid, req, rng));

  async function newUser(email, pass, google) {
    const id = crypto.randomUUID(), salt = crypto.randomBytes(16).toString('hex');
    const u = { id, email, google, salt: pass ? salt : null, hash: pass ? await scrypt(pass, salt) : null };
    try { await db.addUser(u); } catch (e) { fail(409, 'Este e-mail já está cadastrado.'); }
    return { ...u, sv: 0 };
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x'), p = url.pathname, m = req.method, ip = ipOf(req);

    if (m === 'GET' && !p.startsWith('/api/')) {
      return fs.readFile(path.join(__dirname, 'public', 'index.html'), (e, d) => {
        res.writeHead(e ? 404 : 200, { 'Content-Type': 'text/html; charset=utf-8', ...HEAD }); res.end(e ? 'index.html não encontrado' : d);
      });
    }
    if (p === '/api/health') return send(res, 200, { ok: true });
    if (p === '/api/meta') {
      return send(res, 200, {
        google: !!(ENV.GOOGLE_CLIENT_ID && ENV.GOOGLE_CLIENT_SECRET && PUBLIC_URL), ai: !!ENV.ANTHROPIC_API_KEY, mail: !!ENV.RESEND_API_KEY,
        classes: D.CLASSES, evo: D.EVO, rk: D.RK, rar: D.RAR, shop: D.SHOP, sh: D.SH, tries: D.CFG.quizTries, reclass: D.CFG.reclass
      });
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
    if (p === '/api/state' && m === 'GET') return send(res, 200, await act(uid, null));
    if (p === '/api/act' && m === 'POST') {
      const r = await readBody(req); if (!CLIENT_ACTIONS.has(r.a)) fail(400, 'Ação inválida.');
      return send(res, 200, await act(uid, r));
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
        if (typeof data !== 'string' || !IMG.test(data) || data.length > 220000) fail(400, 'Imagem inválida ou grande demais.');
        await db.setBlob(uid, 'photo', data); return send(res, 200, { ok: true });
      }
    }
    if (p === '/api/proof' && m === 'POST') {
      const { id, data } = await readBody(req);
      if (typeof data !== 'string' || !IMG.test(data) || data.length > 150000) fail(400, 'Imagem inválida ou grande demais.');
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
  return { server, db };
}

if (require.main === module) {
  createServer().then(({ server, db }) => server.listen(ENV.PORT || 3000, () => console.log(`O Sistema rodando na porta ${ENV.PORT || 3000} (banco: ${db.kind})`)));
}
module.exports = { createServer };
