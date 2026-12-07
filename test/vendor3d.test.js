process.env.DB_FILE = ':memory:'; process.env.SECRET = 'x'; delete process.env.DATABASE_URL;
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('fs'), path = require('path'), http = require('http');
const { createServer } = require('../server');

// HOTFIX 2 V2.3 — Three.js EMBUTIDO no app (public/vendor/).
// Evidência de campo: no celular do usuário (Chrome/Android, 5G) os 3 CDNs
// falharam — o hotfix 1 só trocou um CDN por três e continuava dependendo de
// download externo. Agora o Three.js mora dentro do projeto e é servido pelo
// próprio servidor (mesma origem); os CDNs ficam só como fallback.

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const code = /<script>([\s\S]*)<\/script>/.exec(html)[1];
const vendor = (...p) => path.join(__dirname, '..', 'public', 'vendor', ...p);

// ---------- 1. arquivos vendados existem e são o Three.js de verdade ----------
test('vendor 3D: arquivos locais existem, têm tamanho real e são o Three.js 0.160.0', () => {
  const umd = fs.readFileSync(vendor('three.min.js'), 'utf8');
  const mod = fs.readFileSync(vendor('three.module.js'), 'utf8');
  const loader = fs.readFileSync(vendor('loaders', 'GLTFLoader.js'), 'utf8');
  const utils = fs.readFileSync(vendor('utils', 'BufferGeometryUtils.js'), 'utf8');
  assert.ok(fs.statSync(vendor('three.min.js')).size > 500000, 'three.min.js > 500KB, não é página de erro');
  assert.ok(fs.statSync(vendor('three.module.js')).size > 1000000, 'three.module.js > 1MB');
  assert.match(umd, /Three\.js Authors/, 'UMD é o Three.js de verdade');
  assert.match(mod, /REVISION = '160'/, 'módulo é o Three.js r160');
  assert.match(loader, /class GLTFLoader/, 'GLTFLoader presente');
  assert.match(loader, /from '\.\.\/utils\/BufferGeometryUtils\.js'/, 'GLTFLoader importa o BufferGeometryUtils relativo (layout examples/jsm preservado)');
  assert.ok(utils.length > 10000, 'BufferGeometryUtils presente');
  const total = ['three.min.js', 'three.module.js'].reduce((a, f) => a + fs.statSync(vendor(f)).size, 0)
    + fs.statSync(vendor('loaders', 'GLTFLoader.js')).size + fs.statSync(vendor('utils', 'BufferGeometryUtils.js')).size;
  assert.ok(total < 3 * 1024 * 1024, 'vendor total < 3MB (atual: ' + total + ' bytes), cabe no zip e no GitHub');
});

// ---------- 2. importmap e cadeia de fontes apontam para o local primeiro ----------
test('vendor 3D: importmap local e loadThree tenta o arquivo local primeiro', () => {
  assert.match(html, /"three":"\/vendor\/three\.module\.js"/, 'importmap aponta three para o arquivo local');
  assert.match(html, /"three\/addons\/":"\/vendor\/"/, 'importmap aponta addons para /vendor/ (GLTFLoader local)');
  assert.doesNotMatch(html, /cdn\.jsdelivr\.net\/npm\/three@0\.160\.0\/build\/three\.module\.js/, 'nenhum importmap de CDN restante');
  assert.match(html, /THREE_CDNS=\['\/vendor\/three\.min\.js'/, 'a primeira fonte do 3D é o arquivo local');
  assert.match(html, /cdn\.jsdelivr\.net/, 'CDNs continuam como fallback depois do local');
  assert.match(html, /cdnjs\.cloudflare\.com/, 'cdnjs continua como fallback');
  assert.match(html, /unpkg\.com\/three@0\.160\.0/, 'unpkg continua como fallback');
});

// ---------- 3. servidor serve /vendor/ com o content-type certo ----------
test('vendor 3D: servidor serve os arquivos locais com 200 e application/javascript', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  for (const f of ['three.min.js', 'three.module.js', 'loaders/GLTFLoader.js', 'utils/BufferGeometryUtils.js']) {
    const x = await fetch(base + '/vendor/' + f);
    assert.equal(x.status, 200, f + ' responde 200');
    assert.match(x.headers.get('content-type') || '', /application\/javascript/, f + ' com content-type JavaScript');
    const body = await x.text();
    assert.ok(body.length > 1000, f + ' com conteúdo real');
  }
  const umd = await (await fetch(base + '/vendor/three.min.js')).text();
  assert.match(umd, /Three\.js Authors/);
  // index.html continua sendo servido normalmente
  const idx = await fetch(base + '/');
  assert.equal(idx.status, 200);
  assert.match(await idx.text(), /O Sistema/);
});

test('vendor 3D: traversal fora de vendor/ é bloqueado e arquivo inexistente dá 404', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const port = server.address().port;
  const raw = (p) => new Promise((res, rej) => {
    http.get({ host: '127.0.0.1', port, path: p }, (r) => {
      let b = ''; r.on('data', (c) => { b += c; }); r.on('end', () => res({ status: r.statusCode, body: b }));
    }).on('error', rej);
  });
  const miss = await raw('/vendor/nao-existe.js');
  assert.equal(miss.status, 404);
  for (const p of ['/vendor/%2e%2e%2fserver.js', '/vendor/..%2f..%2fserver.js', '/vendor/%2e%2e/server.js']) {
    const x = await raw(p);
    // o parser de URL normaliza os ".." antes do handler (vira /server.js e
    // cai no catch-all do index.html) ou o handler bloqueia com 403/404 —
    // nos dois casos o server.js NUNCA é devolvido.
    assert.doesNotMatch(x.body, /createServer|DATABASE_URL/, p + ' nunca devolve o server.js');
    assert.ok(x.status === 403 || x.status === 404 || x.body.includes('<!DOCTYPE html'), p + ' não vaza arquivo fora de vendor/ (' + x.status + ')');
  }
  const exe = await raw('/vendor/three.min.js.exe');
  assert.ok(exe.status === 403 || exe.status === 404, 'só .js é servido de vendor/');
});

// ---------- 3b. piloto premium: /vendor/characters/ serve .glb ----------
test('vendor 3D: piloto premium serve .glb de vendor/characters/ (e só .glb)', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  // GLB vendado em 2026-12-06 (ver README de vendor/characters/): a
  // rota devolve 200 com model/gltf-binary. Sem o arquivo, a rota
  // aceita a pasta e devolve 404 — não 403.
  const glbPath = vendor('characters', 'rogue_hooded.glb');
  const res = await fetch(base + '/vendor/characters/rogue_hooded.glb');
  if (fs.existsSync(glbPath)) {
    assert.equal(res.status, 200, 'GLB vendado é servido');
    assert.match(res.headers.get('content-type') || '', /model\/gltf-binary/, 'content-type do GLB');
    assert.ok(fs.statSync(glbPath).size < 1024 * 1024, 'GLB limpo < 1MB');
  } else {
    assert.equal(res.status, 404, 'personagem ausente dá 404, não 403');
  }
  const png = await fetch(base + '/vendor/characters/x.png');
  assert.equal(png.status, 403, 'só .glb é servido de characters/');
  const js = await fetch(base + '/vendor/characters/x.js');
  assert.equal(js.status, 404, '.js é permitido em qualquer lugar de vendor/ (regra pré-existente) — arquivo inexistente dá 404');
  const readme = fs.readFileSync(vendor('characters', 'README.md'), 'utf8');
  assert.match(readme, /CC0/, 'README de origem CC0 do piloto premium');
});

// ---------- 4. loadThree() anexa o script LOCAL primeiro (vm, celular) ----------
test('vendor 3D: loadThree tenta /vendor/three.min.js antes de qualquer CDN', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const reg = await (await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'vd1@teste.com', pass: 'senha-forte-1' }) })).json();
  const store = { st: reg.token };
  const els = {}, scripts = [];
  const el = () => ({ innerHTML: '', textContent: '', className: '', value: '', style: { setProperty() {} }, dataset: {}, querySelector: () => el(), querySelectorAll: () => [], appendChild() {}, clientWidth: 320, clientHeight: 400, addEventListener() {} });
  const sandbox = {
    document: {
      getElementById: (id) => els[id] || (els[id] = el()),
      addEventListener() {}, querySelector: () => null, querySelectorAll: () => [],
      body: { dataset: {} }, documentElement: { style: { setProperty() {} } },
      head: { appendChild: (s) => { scripts.push(s); } },
      getElementsByTagName: () => [{ appendChild: (s) => { scripts.push(s); } }],
      hidden: false,
      createElement: (tag) => tag === 'script'
        ? { _h: {}, async: true, src: '', addEventListener(tt, f) { this._h[tt] = f; } }
        : tag === 'canvas' ? { getContext: () => ({}), addEventListener() {}, style: {}, setPointerCapture() {} }
        : { getContext: () => ({}), style: {}, addEventListener() {}, appendChild() {} },
    },
    window: { innerWidth: 390, devicePixelRatio: 2, addEventListener() {} },
    localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    location: { hash: '', pathname: '/' }, history: { replaceState() {} }, navigator: {}, confirm: () => true, console,
    fetch: (u, o) => fetch(base + u, o), setInterval: () => 0, setTimeout, clearTimeout,
    requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false }),
    URL, Intl, Date, Math, JSON, Promise, scripts,
  };
  vm.createContext(sandbox);
  const out = await vm.runInContext(code + `;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms)); await wait(400);
    const o={firstSrc:scripts[0]?scripts[0].src:'',n:scripts.length,loading:C3D.loading};
    // o local falha (simula o servidor sem o arquivo) -> cai para o jsdelivr
    scripts[0]._h.error();
    o.secondSrc=scripts[1]?scripts[1].src:''; o.failedAfterLocal=C3D.failed;
    return o;
  })()`, sandbox);
  assert.equal(out.n, 1, 'um único script é anexado no boot');
  assert.equal(out.firstSrc, '/vendor/three.min.js', 'loadThree anexa o arquivo LOCAL primeiro');
  assert.equal(out.loading, true);
  assert.match(out.secondSrc, /cdn\.jsdelivr\.net/, 'se o local falhar, o próximo é o CDN jsdelivr');
  assert.equal(out.failedAfterLocal, false, 'falha do local não é definitiva — há fallback');
});
