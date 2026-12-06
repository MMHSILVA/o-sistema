process.env.DB_FILE = ':memory:'; process.env.SECRET = 'x'; delete process.env.DATABASE_URL;
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('fs'), path = require('path');
const { createServer } = require('../server');

// Criação em 3 passos (decisão do usuário 2026-12-06: raça e
// personalização removidas do jogo inteiro). Antes eram 5 passos
// (Identidade, Raça, Classe, Personalização, Despertar); agora são 3:
// Identidade, Classe, Despertar. Só a classe manda no visual — a prévia
// segue a cor da classe pretendida e a estrutura do palco é a mesma para
// as 5 classes.
test('criação: assistente em 3 etapas — prévia detalhada, ao vivo, e um só estilo', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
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
  const r = await call('POST', '/api/auth/register', { email: 'criar@teste.com', pass: 'senha-forte-1' });
  store.st = r.token;
  const harness = `
  ;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms)); await wait(400);
    const out={};
    out.create=$('app').innerHTML;
    out.preview=avatar(previewState(),150);
    const click=async(a,data={})=>{const b={dataset:{a,...data},disabled:false};await document_handlers.click({target:{closest:()=>b},preventDefault(){}});await wait(60)};
    // nome digitado não pode se perder ao trocar de passo
    $('cn').value='Zed';
    await click('cnext'); out.step2=$('app').innerHTML;
    // as 5 classes estão liberadas — nenhuma bloqueada por raça
    out.classCards=(out.step2.match(/class="cls classcard"/g)||[]).length;
    out.blockedCards=(out.step2.match(/blocked/g)||[]).length;
    await click('ccls',{k:'mago'});
    out.afterClass=$('app').innerHTML;
    out.previewMago=avatar(previewState(),150);
    await click('cnext'); out.step3=$('app').innerHTML;
    out.previewMago2=avatar(previewState(),150);
    // UM SÓ ESTILO de tela (escuro, afiado, neon): trocar a classe só muda
    // a COR, nunca a estrutura/layout. Captura o palco para as 5 classes.
    out.structs={};
    for(const cl of ['guerreiro','mago','assassino','paladino','guardiao']){CRE.clsIntent=cl;render();out.structs[cl]=$('app').innerHTML;}
    out.noIntent=(()=>{CRE.clsIntent='';render();return $('app').innerHTML})();
    return out;
  })()`;
  sandbox.document_handlers = handlers;
  const out = await vm.runInContext(code + harness, sandbox);

  // etapa 1: terminal do Sistema + indicador de 3 etapas
  assert.match(out.create, /INICIALIZANDO PROTOCOLO DE CRIAÇÃO/);
  assert.match(out.create, /IDENTIDADE DO JOGADOR DETECTADA/);
  assert.match(out.create, /1\. Identidade/); assert.match(out.create, /2\. Classe/); assert.match(out.create, /3\. Despertar/);
  assert.doesNotMatch(out.create, /4\. |5\. Despertar/);
  assert.doesNotMatch(out.create, /Raça|Personalização/, 'sem passo de raça nem de personalização');
  // etapa 2 — intenção de classe: 5 cards, todos liberados, sem bloqueio
  assert.match(out.step2, /2 · Classe — intenção/);
  assert.equal(out.classCards, 5, '5 cards de classe');
  assert.equal(out.blockedCards, 0, 'nenhuma classe bloqueada');
  assert.match(out.step2, /Guerreiro/); assert.match(out.step2, /Mago/);
  assert.match(out.step2, /sua classe será despertada no nível 5/);
  // escolher a intenção marca o card e muda a prévia ao vivo
  assert.match(out.afterClass, /pretendida/);
  assert.match(out.previewMago, /#3b82f6/, 'prévia do Mago é azul');
  assert.match(out.afterClass, /Zed/, 'nome preservado ao escolher a classe');
  // etapa 3 — Despertar: revisão com nome + classe pretendida, sem raça/aparência
  assert.match(out.step3, /3 · Despertar/);
  assert.match(out.step3, /Zed/);
  assert.match(out.step3, /Mago/);
  assert.match(out.step3, /#3b82f6/, 'a cor do Despertar é a da classe pretendida');
  assert.doesNotMatch(out.step3, /Raça|Aparência|Personalização/);
  assert.match(out.step3, /Iniciar Despertar/);
  assert.match(out.previewMago2, /#3b82f6/);
  // palco: prévia do personagem sempre visível, com o avatar detalhado do Perfil
  assert.match(out.create, /Prévia do personagem/);
  assert.match(out.create, /id="stage3d"/);
  assert.match(out.preview, /<svg/); assert.match(out.preview, /class="au"/); assert.match(out.preview, /class="ring"/);
  assert.match(out.preview, /✦ ✦ ✦/);
  assert.match(out.preview, /#a855f7/, 'sem intenção, a prévia é o roxo do Sistema');
  // UM SÓ ESTILO: a estrutura do palco é idêntica nas 5 classes — só a cor muda.
  const struct = h => h.slice(h.indexOf('Prévia do personagem'), h.indexOf('Arraste para girar'))
    .replace(/#[0-9a-fA-F]{6}/g, '#C').replace(/aria-pressed="(true|false)"/g, 'aria-pressed')
    .replace(/>[^<]+</g, '><');
  const baseStruct = struct(out.structs.guerreiro);
  for (const cl of ['mago', 'assassino', 'paladino', 'guardiao']) assert.equal(struct(out.structs[cl]), baseStruct, `estrutura do palco difere para a classe ${cl}`);
  // ...e a cor aplicada é exatamente a da classe pretendida
  assert.match(out.structs.guerreiro, /#e5484d/); assert.match(out.structs.mago, /#3b82f6/);
  assert.match(out.structs.assassino, /#a855f7/); assert.match(out.structs.paladino, /#e6b422/);
  assert.match(out.structs.guardiao, /#2fbf71/);
  assert.match(out.noIntent, /#a855f7/, 'sem intenção, o palco é roxo');
  // não existe tema/layout específico por raça no código da página
  assert.doesNotMatch(html, /theme-(humano|elfo|demonio|celestial|sombra)|race-(humano|elfo|demonio|celestial|sombra)/);
  assert.doesNotMatch(out.create, /undefined|NaN|\[object/);
});

// Botão "Voltar para a conta" na criação + criação limpa (sem herdar o
// personagem antigo). Regressão do relato do usuário 2026-12-06: entrar na
// criação com outra conta mostrava o nome "Viper" pré-preenchido.
test('criação: botão "Voltar para a conta" volta para a escolha de conta e a criação começa limpa', async (t) => {
  const { server } = await createServer(); t.after(() => server.close()); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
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
  const r = await call('POST', '/api/auth/register', { email: 'voltar@teste.com', pass: 'senha-forte-1' });
  store.st = r.token;
  const harness = `
  ;(async()=>{
    const wait=ms=>new Promise(r=>setTimeout(r,ms)); await wait(400);
    const out={};
    out.create=$('app').innerHTML;
    out.cleanName=CRE.name;
    const click=async(a,data={})=>{const b={dataset:{a,...data},disabled:false};await document_handlers.click({target:{closest:()=>b},preventDefault(){}});await wait(60)};
    await click('out');
    out.afterOut=$('app').innerHTML;
    out.tokAfterOut=TOK;
    out.creAfterOut={name:CRE.name,step:CRE.step};
    return out;
  })()`;
  sandbox.document_handlers = handlers;
  const out = await vm.runInContext(code + harness, sandbox);
  // a criação começa limpa: nome vazio, sem herdar o personagem antigo
  assert.equal(out.cleanName, '', 'nome começa vazio na criação');
  assert.doesNotMatch(out.create, /Viper/, 'nada do personagem antigo na criação');
  // o botão existe no cabeçalho do assistente (visível nos 3 passos)
  assert.match(out.create, /Voltar para a conta/);
  assert.match(out.create, /data-a="out"/);
  // clicar volta para a tela de login/escolha de conta
  assert.match(out.afterOut, /Entrar/);
  assert.match(out.afterOut, /Criar conta/);
  assert.doesNotMatch(out.afterOut, /O Despertar/);
  assert.equal(out.tokAfterOut, '', 'token limpo ao voltar');
  assert.equal(out.creAfterOut.name, '', 'criação resetada ao voltar');
  assert.equal(out.creAfterOut.step, 1, 'criação volta ao passo 1');
});
