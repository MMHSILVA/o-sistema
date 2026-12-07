process.env.DB_FILE = ':memory:'; process.env.SECRET = 'x'; delete process.env.DATABASE_URL;
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('fs'), path = require('path');
const { createServer } = require('../server');
const D = require('../lib/data');

// V2.3 — GLB do Ready Player Me VENDADO no app (public/vendor/avatars/).
// Evidência de campo (2026-12-05, Chrome/Android do usuário): o toast era
// "Não foi possível carregar o avatar 3D realista — usando o modelo do
// Sistema." O procedural melhorado APARECEU (rosto visível), então o
// Three.js local e o palco funcionam — o problema é só o download do GLB
// remoto. Mesmo padrão dos CDNs do Three.js no hotfix 2: a rede/aparelho
// dele bloqueia downloads externos. A correção é a mesma: embutir.
// Investigação neste ambiente: as 2 URLs de exemplo são avatares RPM reais
// (a da Heroína é citada em tutoriais públicos), mas models.readyplayer.me
// é inalcançável daqui por TODAS as rotas tentadas (proxy CONNECT e depois
// falha, direto SSL rc=35, allorigins 520, codetabs 522, corsproxy 401).
// Por isso o código fica local-primeiro COM fallback remoto, e os arquivos
// .glb são a única pendência (ver public/vendor/avatars/README.md).
// RESOLVIDO (2026-12-05): os .glb foram vendados por rotas alternativas que
// resolvem daqui — Aventureiro é o arquivo exato (espelho no tutorial da
// Wawa Sensei, GitHub/jsdelivr); Heroína é uma avatar feminina RPM
// equivalente do repo DialogLab (o arquivo exato não está espelhado em
// lugar nenhum). Ambos verificados com o GLTFLoader local.

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const code = /<script>([\s\S]*)<\/script>/.exec(html)[1];
const GOOD = 'https://models.readyplayer.me/646d9dcdc8a5f5bddbfac913.glb';
const GOOD2 = 'https://models.readyplayer.me/67be034c9fab1c21c486eb14.glb';
const LOCAL1 = '/vendor/avatars/aventureiro.glb';
const LOCAL2 = '/vendor/avatars/heroina.glb';
const avatarsDir = path.join(__dirname, '..', 'public', 'vendor', 'avatars');

// Extrai o texto de uma função do código real (não uma cópia) para rodá-la
// isolada num sandbox com stubs — testa o código que vai para produção.
function fnSrc(name) {
  const re = new RegExp('(?:async function|function) ' + name + '\\([^)]*\\)\\s*\\{');
  const m = re.exec(code);
  assert.ok(m, name + ' existe no código do cliente');
  let i = m.index + m[0].length - 1, depth = 0;
  for (; i < code.length; i++) {
    if (code[i] === '{') depth++;
    else if (code[i] === '}') { depth--; if (depth === 0) return code.slice(m.index, i + 1); }
  }
  throw new Error('não achei o fim de ' + name);
}
const FUNCS = ['rpmLocalPath', 'rpmStageUrls', 'rpmStageUrl', 'rpmSaveUrl', 'rpmProbe', 'rpmFailReasonMsg']
  .map(fnSrc).join('\n');
async function runWith(stubs, expr) {
  const ctx = vm.createContext(Object.assign({ DataView, Uint8Array, ArrayBuffer, Promise, JSON }, stubs));
  const v = vm.runInContext(FUNCS + ';(' + expr + ')', ctx);
  const r = (v && typeof v.then === 'function') ? await v : v;
  // Normaliza via JSON: objetos criados no realm do vm falham no
  // deepStrictEqual contra literais do host (mesma estrutura, outra origem).
  return JSON.parse(JSON.stringify(r));
}
function meta() { return { rpm: { examples: D.RPM_CFG.examples } }; }
function glbBytes(valid) {
  const json = Buffer.from(JSON.stringify({ asset: { version: '2.0' } }));
  const pad = (4 - (json.length % 4)) % 4;
  const total = 12 + 8 + json.length + pad;
  const b = Buffer.alloc(total);
  if (valid) b.write('glTF', 0, 'ascii'); else b.write('XXXX', 0, 'ascii');
  b.writeUInt32LE(2, 4); b.writeUInt32LE(total, 8);
  b.writeUInt32LE(json.length + pad, 12); b.write('JSON', 16, 'ascii');
  json.copy(b, 20); b.fill(0x20, 20 + json.length, 20 + json.length + pad);
  return b;
}

// ---------- 1. configuração: exemplos mapeiam para o arquivo local ----------
test('rpm local: lib/data mapeia cada exemplo para o seu .glb vendado', () => {
  assert.equal(D.RPM_CFG.host, 'models.readyplayer.me', 'host remoto inalterado (fallback e validação)');
  assert.deepEqual(D.RPM_CFG.examples.map(e => e.id), ['exemplo-aventureiro', 'exemplo-heroina']);
  assert.deepEqual(D.RPM_CFG.examples.map(e => e.localFile), ['aventureiro.glb', 'heroina.glb']);
  assert.deepEqual(D.RPM_CFG.examples.map(e => e.url), [GOOD, GOOD2], 'URLs remotas continuam como fallback');
});

// ---------- 2. código-fonte: as peças da correção existem ----------
test('rpm local: cliente tem local-primeiro, sonda classificada e retry do avatar', () => {
  assert.match(html, /function rpmStageUrls\(\)/, 'rpmStageUrls existe');
  assert.match(html, /function rpmSaveUrl\(\)/, 'rpmSaveUrl existe (o que vai para o servidor)');
  assert.match(html, /async function rpmProbe\(url\)/, 'rpmProbe existe');
  assert.match(html, /function rpmFailReasonMsg\(\)/, 'motivo específico do RPM existe');
  assert.match(html, /loader\.parse\(probe\.buf/, 'loadRPM interpreta o buffer sondado (sem baixar 2 vezes)');
  assert.doesNotMatch(fnSrc('loadRPM'), /loadAsync/, 'loadRPM não usa mais loadAsync direto na URL remota (o loadGLB de PART_SLOTS continua usando)');
  assert.match(html, /for\(const url of urls\)/, 'refreshStage tenta cada fonte na ordem');
  assert.match(html, /rpmUrl:rpmSaveUrl\(\)/, 'o Despertar salva a URL remota, nunca o caminho local');
  assert.match(html, /data-a="c3drpmretry"/, 'botão "Tentar o avatar novamente" existe no palco');
  assert.match(html, /else if\(a==='c3drpmretry'\)\{retryRPM\(\)\}/, 'retry do avatar tem ação no dispatch');
  assert.doesNotMatch(html, /C3D\.rpmFailedUrl\s*=/, 'não resta referência ao rpmFailedUrl antigo (agora é lista)');
});

// ---------- 3. rpmStageUrls / rpmSaveUrl: ordem local → remoto ----------
test('rpm local: palco tenta o GLB local primeiro e a URL remota depois', async () => {
  const base = { CRE: { rpmOff: false, rpmUrl: '' }, META: meta(), C3D: { rpmFailReason: '' } };
  assert.deepEqual(await runWith(base, 'rpmStageUrls()'), [LOCAL1, GOOD], 'padrão: local do Aventureiro, depois remoto');
  assert.equal(await runWith(base, 'rpmStageUrl()'), LOCAL1, 'rpmStageUrl é a primeira fonte (local)');
  assert.equal(await runWith(base, 'rpmSaveUrl()'), GOOD, 'o que vai para o servidor continua sendo a URL remota');
  const hero = { CRE: { rpmOff: false, rpmUrl: GOOD2 }, META: meta(), C3D: { rpmFailReason: '' } };
  assert.deepEqual(await runWith(hero, 'rpmStageUrls()'), [LOCAL2, GOOD2], 'exemplo Heroína: local dela, depois remoto');
  assert.equal(await runWith(hero, 'rpmSaveUrl()'), GOOD2);
  const custom = { CRE: { rpmOff: false, rpmUrl: 'https://models.readyplayer.me/abc123.glb' }, META: meta(), C3D: { rpmFailReason: '' } };
  assert.deepEqual(await runWith(custom, 'rpmStageUrls()'), ['https://models.readyplayer.me/abc123.glb'], 'URL própria do jogador não tem versão local: só remota');
  const off = { CRE: { rpmOff: true, rpmUrl: '' }, META: meta(), C3D: { rpmFailReason: '' } };
  assert.deepEqual(await runWith(off, 'rpmStageUrls()'), [], 'rpmOff: nenhuma fonte, vai direto ao procedural');
});

// ---------- 4. rpmProbe: classifica a falha com motivo específico ----------
test('rpm local: sonda classifica offline, 404, erro do servidor e arquivo inválido', async () => {
  const offlineNav = { navigator: { onLine: false }, fetch: async () => { throw new Error('não deve ser chamado offline'); } };
  assert.deepEqual(await runWith(offlineNav, 'rpmProbe("https://x/y.glb")'), { ok: false, reason: 'offline' });
  const netFail = { navigator: {}, fetch: async () => { throw new TypeError('Failed to fetch'); } };
  assert.deepEqual(await runWith(netFail, 'rpmProbe("https://x/y.glb")'), { ok: false, reason: 'offline' });
  const notFound = { navigator: {}, fetch: async () => ({ ok: false, status: 404 }) };
  assert.deepEqual(await runWith(notFound, 'rpmProbe("https://x/y.glb")'), { ok: false, reason: 'notfound', status: 404 });
  const serverErr = { navigator: {}, fetch: async () => ({ ok: false, status: 500 }) };
  assert.deepEqual(await runWith(serverErr, 'rpmProbe("https://x/y.glb")'), { ok: false, reason: 'http', status: 500 });
  const invalid = { navigator: {}, fetch: async () => { const b = glbBytes(false); return { ok: true, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; } };
  assert.equal((await runWith(invalid, 'rpmProbe("https://x/y.glb")')).reason, 'invalid', 'bytes sem cabeçalho glTF são inválidos');
  const good = { navigator: {}, fetch: async () => ({ ok: true, arrayBuffer: async () => { const b = glbBytes(true); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } }) };
  const len = await runWith(good, 'rpmProbe("https://x/y.glb").then(r=>r.ok?r.buf.byteLength:-1)');
  assert.ok(len >= 12, 'GLB de verdade passa na sonda e devolve os bytes para o parser');
});

// ---------- 5. mensagens específicas por motivo ----------
test('rpm local: cada motivo tem sua mensagem no toast (nunca mais genérica)', async () => {
  for (const [reason, frag] of [['offline', 'Sem internet'], ['notfound', 'não foi encontrado'], ['invalid', 'inválido'], ['http', 'erro do servidor'], ['', 'Não foi possível carregar']]) {
    const msg = await runWith({ C3D: { rpmFailReason: reason } }, 'rpmFailReasonMsg()');
    assert.match(msg, new RegExp(frag), 'motivo ' + (reason || '(padrão)') + ' tem mensagem própria');
  }
});

// ---------- 6. servidor: serve o .glb vendado com o content-type certo ----------
test('rpm local: servidor serve /vendor/avatars/*.glb com 200 e model/gltf-binary', async (t) => {
  fs.mkdirSync(avatarsDir, { recursive: true });
  const fixture = path.join(avatarsDir, '_test.glb');
  fs.writeFileSync(fixture, glbBytes(true));
  t.after(() => { try { fs.unlinkSync(fixture); } catch (_) {} });
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const x = await fetch(base + '/vendor/avatars/_test.glb');
  assert.equal(x.status, 200);
  assert.match(x.headers.get('content-type') || '', /model\/gltf-binary/);
  const body = Buffer.from(await x.arrayBuffer());
  assert.equal(body.slice(0, 4).toString('ascii'), 'glTF', 'o corpo é um GLB de verdade');
  // fora de avatars/, .glb não é servido (403); .js continua normal
  const outside = await fetch(base + '/vendor/loaders/GLTFLoader.js.glb');
  assert.equal(outside.status, 403, '.glb fora de avatars/ é bloqueado');
  const js = await fetch(base + '/vendor/three.min.js');
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type') || '', /application\/javascript/);
  // traversal não devolve o server.js
  const trav = await fetch(base + '/vendor/avatars/%2e%2e%2f..%2fserver.js');
  const travBody = await trav.text();
  assert.doesNotMatch(travBody, /createServer|DATABASE_URL/, 'traversal nunca devolve o server.js');
  // os GLBs reais agora ESTÃO vendados (2026-12-05): o host original morreu
  // (RPM comprada/encerrando; DNS não resolve em lugar nenhum) e os arquivos
  // vieram por rotas alternativas — Aventureiro é o arquivo exato espelhado
  // no tutorial da Wawa Sensei; Heroína é uma avatar feminina RPM
  // equivalente do repo DialogLab (ver public/vendor/avatars/README.md).
  const real1 = await fetch(base + '/vendor/avatars/aventureiro.glb');
  assert.equal(real1.status, 200, 'aventureiro.glb vendado serve 200');
  assert.match(real1.headers.get('content-type') || '', /model\/gltf-binary/);
  const real1Body = Buffer.from(await real1.arrayBuffer());
  assert.equal(real1Body.slice(0, 4).toString('ascii'), 'glTF', 'aventureiro.glb é um GLB de verdade');
  assert.ok(real1Body.length > 500 * 1024, 'aventureiro.glb tem tamanho real (>500 KB)');
  const real2 = await fetch(base + '/vendor/avatars/heroina.glb');
  assert.equal(real2.status, 200, 'heroina.glb vendada serve 200');
  assert.match(real2.headers.get('content-type') || '', /model\/gltf-binary/);
  const real2Body = Buffer.from(await real2.arrayBuffer());
  assert.equal(real2Body.slice(0, 4).toString('ascii'), 'glTF', 'heroina.glb é um GLB de verdade');
  assert.ok(real2Body.length > 500 * 1024, 'heroina.glb tem tamanho real (>500 KB)');
});
