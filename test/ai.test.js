process.env.DB_FILE = ':memory:';
process.env.SECRET = 'segredo-teste-ia';
delete process.env.DATABASE_URL; delete process.env.ANTHROPIC_API_KEY; delete process.env.GEMINI_API_KEY; delete process.env.RESEND_API_KEY;
const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer, aiProvider, geminiText } = require('../server');

let base, srv, tok;
test.before(async () => {
  const s = await createServer(); srv = s.server; await new Promise(r => srv.listen(0, r)); base = 'http://127.0.0.1:' + srv.address().port;
  tok = (await call('POST', '/api/auth/register', { email: 'ia@teste.com', pass: 'senha-forte-1' })).j.token;
  const r = await call('POST', '/api/act', { a: 'create', name: 'Jin', cls: 'guerreiro', avatar: {} }, tok);
  assert.equal(r.s, 200);
});
test.after(() => { srv.close(); });

const call = async (m, p, body, tok) => {
  const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json().catch(() => null) };
};


// ---------- IA desligada (sem ANTHROPIC_API_KEY) ----------
test('ia: /api/meta devolve ai:false sem a chave', async () => {
  const meta = await call('GET', '/api/meta');
  assert.equal(meta.s, 200); assert.equal(meta.j.ai, false);
});

test('ia: análise de missão sem chave usa o fallback por palavras-chave', async () => {
  const fisico = await call('POST', '/api/mission/analyze', { name: 'Correr 5 km no parque' }, tok);
  assert.equal(fisico.s, 200); assert.equal(fisico.j.source, 'fallback');
  assert.equal(fisico.j.cat, 'fisico'); assert.equal(fisico.j.xp, 15); assert.equal(fisico.j.v, 'manual');
  const mente = await call('POST', '/api/mission/analyze', { name: 'Ler livro de história' }, tok);
  assert.equal(mente.j.source, 'fallback'); assert.equal(mente.j.cat, 'mente'); assert.equal(mente.j.xp, 20);
  const casa = await call('POST', '/api/mission/analyze', { name: 'Lavar a louça' }, tok);
  assert.equal(casa.j.source, 'fallback'); assert.equal(casa.j.cat, 'outro'); assert.equal(casa.j.xp, 5);
  const geral = await call('POST', '/api/mission/analyze', { name: 'Meditar em silêncio' }, tok);
  assert.equal(geral.j.source, 'fallback'); assert.equal(geral.j.cat, 'outro'); assert.equal(geral.j.xp, 10);
  assert.ok(fisico.j.sig, 'a sugestão do fallback também é assinada pelo servidor');
});

test('ia: sugestões sem chave devolvem 503', async () => {
  const r = await call('POST', '/api/suggest', {}, tok);
  assert.equal(r.s, 503);
});

test('ia: análise com nome curto é recusada antes de qualquer chamada', async () => {
  assert.equal((await call('POST', '/api/mission/analyze', { name: 'ab' }, tok)).s, 400);
});


// ---------- seleção do provedor (pura, sem rede) ----------
test('ia: aiProvider escolhe Gemini quando há chave do Gemini', () => {
  const save = { g: process.env.GEMINI_API_KEY, a: process.env.ANTHROPIC_API_KEY };
  try {
    process.env.GEMINI_API_KEY = 'fake-gemini'; delete process.env.ANTHROPIC_API_KEY;
    assert.equal(aiProvider(), 'gemini');
  } finally { restoreEnv(save); }
});

test('ia: aiProvider escolhe Anthropic quando só há chave da Anthropic', () => {
  const save = { g: process.env.GEMINI_API_KEY, a: process.env.ANTHROPIC_API_KEY };
  try {
    delete process.env.GEMINI_API_KEY; process.env.ANTHROPIC_API_KEY = 'fake-anthropic';
    assert.equal(aiProvider(), 'anthropic');
  } finally { restoreEnv(save); }
});

test('ia: aiProvider dá prioridade ao Gemini quando há as duas chaves', () => {
  const save = { g: process.env.GEMINI_API_KEY, a: process.env.ANTHROPIC_API_KEY };
  try {
    process.env.GEMINI_API_KEY = 'fake-gemini'; process.env.ANTHROPIC_API_KEY = 'fake-anthropic';
    assert.equal(aiProvider(), 'gemini');
  } finally { restoreEnv(save); }
});

test('ia: aiProvider devolve null sem nenhuma chave', () => {
  const save = { g: process.env.GEMINI_API_KEY, a: process.env.ANTHROPIC_API_KEY };
  try {
    delete process.env.GEMINI_API_KEY; delete process.env.ANTHROPIC_API_KEY;
    assert.equal(aiProvider(), null);
  } finally { restoreEnv(save); }
});

function restoreEnv(save) {
  if (save.g === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = save.g;
  if (save.a === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = save.a;
}


// ---------- parse da resposta do Gemini (puro, sem rede) ----------
test('ia: geminiText extrai o texto de uma resposta normal', () => {
  assert.equal(geminiText({ candidates: [{ content: { parts: [{ text: 'olá ' }, { text: 'mundo' }] } }] }), 'olá mundo');
});

test('ia: geminiText junta vários candidatos e ignora partes sem texto', () => {
  assert.equal(geminiText({ candidates: [{ content: { parts: [{ text: 'a' }] } }, { content: { parts: [{}, { text: 'b' }] } }] }), 'ab');
});

test('ia: geminiText devolve string vazia quando não há candidatos', () => {
  assert.equal(geminiText({}), '');
  assert.equal(geminiText({ candidates: [] }), '');
  assert.equal(geminiText({ candidates: [{ content: { parts: [] } }] }), '');
  assert.equal(geminiText(null), '');
});


// ---------- /api/meta expõe o provedor ativo ----------
test('ia: /api/meta devolve aiProvider null sem nenhuma chave', async () => {
  const meta = await call('GET', '/api/meta');
  assert.equal(meta.j.ai, false); assert.equal(meta.j.aiProvider, null);
});

test('ia: /api/meta devolve ai:true e aiProvider gemini com GEMINI_API_KEY', async () => {
  const save = { g: process.env.GEMINI_API_KEY, a: process.env.ANTHROPIC_API_KEY };
  try {
    process.env.GEMINI_API_KEY = 'fake-gemini'; delete process.env.ANTHROPIC_API_KEY;
    const meta = await call('GET', '/api/meta');
    assert.equal(meta.j.ai, true); assert.equal(meta.j.aiProvider, 'gemini');
  } finally { restoreEnv(save); }
});

test('ia: /api/meta devolve aiProvider anthropic com só ANTHROPIC_API_KEY', async () => {
  const save = { g: process.env.GEMINI_API_KEY, a: process.env.ANTHROPIC_API_KEY };
  try {
    delete process.env.GEMINI_API_KEY; process.env.ANTHROPIC_API_KEY = 'fake-anthropic';
    const meta = await call('GET', '/api/meta');
    assert.equal(meta.j.ai, true); assert.equal(meta.j.aiProvider, 'anthropic');
  } finally { restoreEnv(save); }
});

test('ia: /api/meta dá prioridade ao Gemini com as duas chaves', async () => {
  const save = { g: process.env.GEMINI_API_KEY, a: process.env.ANTHROPIC_API_KEY };
  try {
    process.env.GEMINI_API_KEY = 'fake-gemini'; process.env.ANTHROPIC_API_KEY = 'fake-anthropic';
    const meta = await call('GET', '/api/meta');
    assert.equal(meta.j.ai, true); assert.equal(meta.j.aiProvider, 'gemini');
  } finally { restoreEnv(save); }
});
