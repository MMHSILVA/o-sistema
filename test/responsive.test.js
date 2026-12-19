process.env.DB_FILE = ':memory:'; process.env.SECRET = 'segredo-teste-resp';
delete process.env.DATABASE_URL; delete process.env.ANTHROPIC_API_KEY; delete process.env.RESEND_API_KEY;
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm'), fs = require('fs'), path = require('path');
const { createServer } = require('../server');

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const css = /<style>([\s\S]*)<\/style>/.exec(html)[1];
// Extrai o conteúdo de um bloco @media (com chaves aninhadas).
function mediaBlock(query) {
  const i = css.indexOf(query);
  assert.ok(i >= 0, 'breakpoint ausente: ' + query);
  let d = 0, start = css.indexOf('{', i);
  for (let j = start; j < css.length; j++) {
    if (css[j] === '{') d++;
    if (css[j] === '}') { d--; if (d === 0) return css.slice(start + 1, j); }
  }
  throw new Error('bloco @media sem fechar: ' + query);
}

// ---------- breakpoints ----------
test('responsivo: 3 breakpoints — celular até 640px, tablet 641–1024px, desktop acima de 1024px', () => {
  assert.ok(css.includes('@media (max-width:640px)'), 'celular');
  assert.ok(css.includes('@media (min-width:641px) and (max-width:1024px)'), 'tablet');
  assert.ok(css.includes('@media (min-width:1025px)'), 'desktop');
  assert.ok(css.includes('@media (max-width:480px)'), 'celular pequeno');
});
test('responsivo: viewport configurado para celular (sem zoom, largura do aparelho)', () => {
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1/);
  assert.match(css, /body\{[^}]*font:16px\/1\.45/, 'texto base de 16px (legível sem zoom, sem zoom forçado no iOS)');
});
test('responsivo: celular — 1 coluna, botões e abas com 44px para tocar', () => {
  const m = mediaBlock('@media (max-width:640px)');
  assert.match(m, /main\{max-width:600px/, 'conteúdo estreito no celular');
  assert.match(m, /button,select\{min-height:44px\}/, 'alvo de toque de 44px');
  assert.match(m, /\.tabs button\{[^}]*min-height:44px/, 'abas com 44px no celular');
  assert.match(m, /\.slots\{grid-template-columns:repeat\(2,1fr\)\}/, 'grades em 2 colunas no celular');
  assert.match(css, /\.cols\{display:block\}/, 'base em 1 coluna (.cols em bloco)');
});
test('responsivo: tablet — intermediário, mais largo que o celular e com mais colunas', () => {
  const m = mediaBlock('@media (min-width:641px) and (max-width:1024px)');
  assert.match(m, /main\{max-width:860px/, 'tablet com 860px');
  assert.match(m, /\.optgrid\{grid-template-columns:repeat\(4,1fr\)\}/, '4 colunas de aparência no tablet');
});
test('responsivo: desktop — centralizado com largura máxima e 2 colunas de cards', () => {
  const m = mediaBlock('@media (min-width:1025px)');
  assert.match(m, /main\{max-width:1120px/, 'desktop centralizado em 1120px (não esticado)');
  assert.match(m, /\.cols\{display:grid;grid-template-columns:1fr 1fr/, 'cards em 2 colunas no desktop');
  assert.match(m, /\.tabs\{[^}]*flex-wrap:wrap;overflow-x:visible/, 'abas sem rolagem no desktop');
  assert.match(m, /\.cols>\.w:only-child\{grid-column:1\/-1\}/, 'tela de 1 card só ocupa a largura toda');
  const land = mediaBlock('@media (min-width:900px) and (max-width:1024px)');
  assert.match(land, /\.cols\{display:grid;grid-template-columns:1fr 1fr/, 'tablet em paisagem também usa 2 colunas');
});
test('responsivo: sem rolagem horizontal — nada com largura fixa maior que a tela', () => {
  assert.match(css, /html,body\{overflow-x:hidden\}/, 'rolagem horizontal bloqueada na página');
  assert.match(css, /img,svg,video,canvas\{max-width:100%/, 'mídia nunca passa da tela');
  assert.doesNotMatch(css, /100vw/, 'nada com 100vw (causa rolagem horizontal)');
  assert.match(css, /\.tabs\{[^}]*overflow-x:auto/, 'as abas rolam dentro delas, não a página');
  // Nenhuma largura fixa em px maior que 340px e nenhum min-width maior que 220px
  // (os valores dos cabeçalhos @media não são larguras de elementos — tira eles antes).
  const rules = css.replace(/@media[^{]+\{/g, '@media{');
  for (const [, n] of rules.matchAll(/(?<![\w-])width:(\d+)px/g)) assert.ok(+n <= 340, 'width fixo grande: ' + n + 'px');
  for (const [, n] of rules.matchAll(/min-width:(\d+)px/g)) assert.ok(+n <= 220, 'min-width grande: ' + n + 'px');
  // Grades usam frações (fr), não pixels fixos — adaptam-se a qualquer tela.
  for (const [, g] of css.matchAll(/grid-template-columns:\s*([^;{}]+);/g)) assert.doesNotMatch(g, /\d+px/, 'grade com coluna fixa em px: ' + g);
});
test('responsivo: mesmo estilo único — tema escuro, 1 estilo, só a cor muda por classe', () => {
  assert.equal((css.match(/:root\{/g) || []).length, 1, 'um único :root (um só tema)');
  assert.match(css, /--bg:#07080b/, 'fundo escuro mantido');
  assert.match(css, /--c:/, 'cor dinâmica por classe mantida');
  assert.doesNotMatch(css, /@media[^{]*\{[^}]*--bg:#fff/, 'nenhum tema claro alternativo');
});

// ---------- renderização nas 3 telas (via vm, mesma técnica do client.test.js) ----------
test('responsivo: todas as telas principais renderizam dentro do container de colunas', async () => {
  const { server } = await createServer(); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const code = /<script>([\s\S]*)<\/script>/.exec(html)[1];
  const els = {}, handlers = {}, store = {};
  const el = () => ({ innerHTML: '', textContent: '', className: '', value: '', style: { setProperty() {} }, dataset: {}, querySelector: () => el() });
  const sandbox = {
    document: { getElementById: id => els[id] || (els[id] = el()), addEventListener: (t, f) => { handlers[t] = f; }, querySelector: () => null, querySelectorAll: () => [], body: { dataset: {} }, documentElement: { style: { setProperty() {} } }, createElement: () => ({ getContext: () => ({}) }) },
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    location: { hash: '', pathname: '/' }, history: { replaceState() {} }, navigator: {}, confirm: () => true, console,
    fetch: (u, o) => fetch(base + u, o), setInterval: () => 0, setTimeout, clearTimeout, URL, Intl, Date, Math, JSON, Promise
  };
  vm.createContext(sandbox);
  const call = async (m, p, b) => { const x = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return x.json(); };
  const r = await call('POST', '/api/auth/register', { email: 'resp@teste.com', pass: 'senha-forte-1' });
  store.st = r.token;
  const harness = `
  ;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms)); await wait(400);
    const out={};
    out.auth=$('app').innerHTML;
    CRE.name='Jin';CRE.cls='mago';render();out.create=$('app').innerHTML;
    const click=async(a,data={})=>{const b={dataset:{a,...data},disabled:false};await document_handlers.click({target:{closest:()=>b},preventDefault(){}});await wait(80)};
    await click('awake');await wait(200);
    out.tabs={};
    for(const t of ['pf','hb','eq','ar','rk','mi','du','wd','gu','so','lo','ct']){TAB=t;render();if(t==='rk'||t==='ar'||t==='gu'||t==='du'||t==='lo')await wait(400);out.tabs[t]=$('app').innerHTML}
    return out;
  })()`;
  sandbox.document_handlers = handlers;
  let out;
  try { out = await vm.runInContext(code + harness, sandbox); }
  finally { server.close(); }
  // Login e criação usam o mesmo container de colunas.
  assert.match(out.auth, /class="cols"/);
  assert.match(out.create, /class="cols"/);
  assert.match(out.create, /O Despertar/);
  for (const [t, h] of Object.entries(out.tabs)) {
    assert.match(h, /class="cols"/, 'aba ' + t + ' sem container .cols');
    assert.doesNotMatch(h, /undefined|NaN|\[object/, 'aba ' + t + ' com valor quebrado');
  }
  assert.match(out.tabs.pf, /Atributos/);
  assert.match(out.tabs.eq, /Equipamentos/);
  assert.match(out.tabs.ar, /Arena PvP/);
  assert.match(out.tabs.rk, /Ranking online/);
  assert.match(out.tabs.mi, /Missões de hoje/);
  // Na janela do Natal (19–26/12) o cartão é o Evento de Natal; fora
  // dela, o evento global semanal. O teste roda na data real.
  assert.match(out.tabs.wd, /Evento global|Evento de Natal/);
  assert.match(out.tabs.wd, /Floresta Sombria/);
  assert.match(out.tabs.wd, /Missões lendárias/);
  assert.match(out.tabs.ct, /Excluir minha conta/);
  server.close();
});
