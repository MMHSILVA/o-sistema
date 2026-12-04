// Dados estáticos e balanceamento. Tudo que é "número do jogo" fica aqui, configurável.
const CFG = {
  need: l => 80 + l * 40,          // XP para subir do nível l
  scaleT: 0.10,                    // aumento da meta por nível
  scaleXp: 0.05,                   // aumento do XP base por nível
  penBase: 30, penLv: 5,           // penalidade diária = base + nível * penLv
  declared: 0.5,                   // fator de recompensa de missão declarada (sem prova)
  maxQuests: 12,
  dgGoal: l => 25 + l,             // "missões" necessárias para derrotar o chefe semanal
  hpPer: 30,                       // HP do chefe por missão da meta
  xpCap: l => 600 + l * 30,        // teto diário de XP cheio; acima disso rende 25%
  reclass: 300,                    // custo para reiniciar evoluções
  quizTries: 3,
  evoLv: [1, 10, 30],              // nível de cada etapa de classe (1 = despertar)
  shopElixirWeek: 2
};

const RK = [
  { k: 'E', n: 'Ferro', lv: 1, cl: 0 }, { k: 'D', n: 'Bronze', lv: 5, cl: 0 },
  { k: 'C', n: 'Prata', lv: 10, cl: 1 }, { k: 'B', n: 'Ouro', lv: 20, cl: 4 },
  { k: 'A', n: 'Platina', lv: 35, cl: 10 }, { k: 'S', n: 'Lendário', lv: 50, cl: 20 }
]; // lv = nível mínimo; cl = dungeons derrotadas

const BOSS = ['Rei Goblin', 'Chefe Orc', 'Cavaleiro Sombrio', 'Gigante de Gelo', 'Dragão Ancião', 'Rei Demônio'];
const RAR = ['Comum', 'Incomum', 'Raro', 'Épico', 'Lendário', 'Mítico'];

// bônus: f/m/t = % XP físico/mente/trabalho, a = % XP em tudo, g = % ouro, p = XP a menos na penalidade
const CLASSES = {
  guerreiro: { n: 'Guerreiro', color: '#e5484d', d: 'Força, resistência e combate físico', stats: { FOR: 14, RES: 12 }, b: { f: 15 } },
  mago: { n: 'Mago', color: '#3b82f6', d: 'Inteligência, energia e magia', stats: { INT: 14, DIS: 12 }, b: { m: 15 } },
  assassino: { n: 'Assassino', color: '#a855f7', d: 'Agilidade, precisão e velocidade', stats: { AGI: 14, FOR: 12 }, b: { g: 15, f: 5 } },
  paladino: { n: 'Paladino', color: '#e6b422', d: 'Defesa, disciplina e recuperação', stats: { DIS: 14, VIT: 12 }, b: { t: 15 } },
  guardiao: { n: 'Guardião', color: '#2fbf71', d: 'Resistência, proteção e estabilidade', stats: { RES: 14, VIT: 12 }, b: { p: 6, a: 3 } }
};
const EVO = { // t = etapa (1 = evolução, 2 = ascensão)
  berserker: { n: 'Berserker', p: 'guerreiro', t: 1, b: { f: 10, a: 2 } }, cavaleiro: { n: 'Cavaleiro', p: 'guerreiro', t: 1, b: { f: 8, p: 5 } },
  feiticeiro: { n: 'Feiticeiro', p: 'mago', t: 1, b: { m: 10, a: 3 } }, alquimista: { n: 'Alquimista', p: 'mago', t: 1, b: { m: 8, g: 10 } },
  ladino: { n: 'Ladino', p: 'assassino', t: 1, b: { g: 10, f: 6 } }, sombra: { n: 'Sombra Noturna', p: 'assassino', t: 1, b: { f: 8, g: 6, a: 2 } },
  templario: { n: 'Templário', p: 'paladino', t: 1, b: { t: 10, a: 3 } }, clerigo: { n: 'Clérigo', p: 'paladino', t: 1, b: { t: 8, p: 5 } },
  sentinela: { n: 'Sentinela', p: 'guardiao', t: 1, b: { p: 8, a: 3 } }, protetor: { n: 'Protetor', p: 'guardiao', t: 1, b: { p: 6, t: 6 } },
  titan: { n: 'Titã', p: 'berserker', t: 2, b: { f: 15, a: 3 } }, marechal: { n: 'Marechal', p: 'cavaleiro', t: 2, b: { f: 10, p: 8 } },
  arquimago: { n: 'Arquimago', p: 'feiticeiro', t: 2, b: { m: 15, a: 4 } }, sabio: { n: 'Sábio', p: 'alquimista', t: 2, b: { m: 10, g: 15 } },
  rei: { n: 'Rei dos Ladrões', p: 'ladino', t: 2, b: { g: 20, f: 6 } }, fantasma: { n: 'Fantasma', p: 'sombra', t: 2, b: { f: 12, g: 10, a: 3 } },
  inquisidor: { n: 'Inquisidor', p: 'templario', t: 2, b: { t: 15, a: 4 } }, santo: { n: 'Santo', p: 'clerigo', t: 2, b: { t: 10, p: 8 } },
  colosso: { n: 'Colosso', p: 'sentinela', t: 2, b: { p: 12, a: 4 } }, bastiao: { n: 'Bastião', p: 'protetor', t: 2, b: { p: 10, t: 8 } }
};
const bdesc = b => [b.f && '+' + b.f + '% XP físico', b.m && '+' + b.m + '% XP mente', b.t && '+' + b.t + '% XP trabalho',
  b.a && '+' + b.a + '% XP em tudo', b.g && '+' + b.g + '% ouro', b.p && '−' + b.p + ' XP na penalidade'].filter(Boolean).join(', ');

// v = validação: timer | gps | foto | quiz | manual
const QUESTS = [
  { id: 1, name: 'Flexões', cat: 'fisico', base: 30, unit: 'rep', round: 5, cap: 300, xpBase: 25, v: 'timer' },
  { id: 2, name: 'Abdominais', cat: 'fisico', base: 30, unit: 'rep', round: 5, cap: 300, xpBase: 25, v: 'timer' },
  { id: 3, name: 'Agachamentos', cat: 'fisico', base: 30, unit: 'rep', round: 5, cap: 300, xpBase: 25, v: 'timer' },
  { id: 4, name: 'Correr', cat: 'fisico', base: 2, unit: 'km', round: 0.5, cap: 15, xpBase: 40, v: 'gps' },
  { id: 5, name: 'Ir à academia', cat: 'fisico', base: 45, unit: 'min', round: 5, cap: 120, xpBase: 40, v: 'foto' },
  { id: 6, name: 'Estudar', cat: 'mente', base: 30, unit: 'min', round: 5, cap: 240, xpBase: 35, v: 'quiz' },
  { id: 7, name: 'Ler livro', cat: 'mente', base: 10, unit: 'páginas', round: 5, cap: 100, xpBase: 25, v: 'quiz' },
  { id: 8, name: 'Trabalhar', cat: 'trabalho', base: 4, unit: 'h', round: 0.5, cap: 10, xpBase: 50, v: 'timer' }
];

// need = meta base; escala com o nível. cat 'any' = qualquer missão.
const OBJ = {
  wk: [
    { id: 'w_fis', name: 'Treinar 5 vezes', cat: 'fisico', need: 5, xp: 60, gold: 30 },
    { id: 'w_men', name: 'Estudar ou ler 4 vezes', cat: 'mente', need: 4, xp: 50, gold: 25 },
    { id: 'w_tra', name: 'Trabalhar 4 vezes', cat: 'trabalho', need: 4, xp: 50, gold: 25 },
    { id: 'w_all', name: 'Concluir 20 missões', cat: 'any', need: 20, xp: 120, gold: 60 }],
  mo: [
    { id: 'm_fis', name: 'Treinar 20 vezes', cat: 'fisico', need: 20, xp: 250, gold: 120 },
    { id: 'm_men', name: 'Estudar ou ler 15 vezes', cat: 'mente', need: 15, xp: 200, gold: 100 },
    { id: 'm_all', name: 'Concluir 80 missões', cat: 'any', need: 80, xp: 500, gold: 250 }]
};

// kind: xp (% XP) | gold (% ouro) | pen (XP a menos na penalidade). Evolui até o nível 5 com ouro.
const SH = [
  { n: 'Iron', d: 'Guerreiro de ferro', r: 0, kind: 'gold', val: 5 }, { n: 'Tusk', d: 'Mago orc', r: 1, kind: 'xp', val: 3 },
  { n: 'Tank', d: 'Defensor imbatível', r: 1, kind: 'pen', val: 8 }, { n: 'Igris', d: 'Cavaleiro leal', r: 2, kind: 'xp', val: 3 },
  { n: 'Beru', d: 'Rei das formigas', r: 3, kind: 'xp', val: 5 }, { n: 'Kaisel', d: 'Dragão alado', r: 4, kind: 'gold', val: 8 },
  { n: 'Bellion', d: 'Marechal das sombras', r: 5, kind: 'xp', val: 8 }
];
const SH_W = [40, 30, 20, 12, 6, 2]; // peso de sorteio por raridade

// Itens. Cosméticos não dão vantagem de jogo; consumíveis têm limites.
const SHOP = {
  scroll: { n: 'Pergaminho de XP em dobro', d: 'Dobra o XP da próxima missão.', r: 1, p: 120, type: 'cons' },
  shield: { n: 'Escudo da penalidade', d: 'Anula a próxima penalidade diária (máx. 3).', r: 2, p: 200, type: 'cons' },
  respec: { n: 'Redistribuição de atributos', d: 'Devolve todos os pontos gastos.', r: 0, p: 250, type: 'cons' },
  elixir: { n: 'Elixir de ponto', d: '+1 ponto de atributo (máx. 2 por semana).', r: 3, p: 400, type: 'cons' },
  f_obsidiana: { n: 'Moldura Obsidiana', d: 'Moldura alternativa. Só visual.', r: 1, p: 150, type: 'frame' },
  f_chamas: { n: 'Moldura de Chamas', d: 'Moldura alternativa. Só visual.', r: 2, p: 400, type: 'frame' },
  f_celestial: { n: 'Moldura Celestial', d: 'Moldura alternativa. Só visual.', r: 3, p: 900, type: 'frame' },
  f_abissal: { n: 'Moldura Abissal', d: 'Moldura alternativa. Só visual.', r: 4, p: 2000, type: 'frame' },
  f_eterna: { n: 'Moldura Eterna', d: 'Moldura alternativa. Só visual.', r: 5, p: 5000, type: 'frame' },
  a_brisa: { n: 'Aura Brisa', d: 'Aura visual.', r: 0, p: 80, type: 'aura' },
  a_faiscas: { n: 'Aura de Faíscas', d: 'Aura visual.', r: 1, p: 200, type: 'aura' },
  a_nevoa: { n: 'Aura de Névoa', d: 'Aura visual.', r: 2, p: 500, type: 'aura' },
  a_tempestade: { n: 'Aura de Tempestade', d: 'Aura visual.', r: 3, p: 1200, type: 'aura' },
  a_monarca: { n: 'Aura do Monarca', d: 'Aura visual.', r: 4, p: 3000, type: 'aura' }
};

// k = contador verificado no servidor; n = valor mínimo
const TITLES = [
  { id: 'despertado', n: 'O Despertado', cat: 'Progressão', d: 'Criar o personagem', k: 'level', n_: 1 },
  { id: 'nivel10', n: 'Em Ascensão', cat: 'Progressão', d: 'Chegar ao nível 10', k: 'level', n_: 10 },
  { id: 'nivel30', n: 'Veterano', cat: 'Progressão', d: 'Chegar ao nível 30', k: 'level', n_: 30 },
  { id: 'rankS', n: 'Lenda Viva', cat: 'Progressão', d: 'Alcançar o rank S', k: 'rank', n_: 5 },
  { id: 'incansavel', n: 'Incansável', cat: 'Disciplina', d: 'Sequência de 7 dias', k: 'best', n_: 7 },
  { id: 'disciplina', n: 'Disciplina Absoluta', cat: 'Disciplina', d: 'Sequência de 30 dias', k: 'best', n_: 30 },
  { id: 'missoes50', n: 'Cumpridor', cat: 'Missões', d: 'Concluir 50 missões', k: 'quests', n_: 50 },
  { id: 'missoes300', n: 'Máquina de Missões', cat: 'Missões', d: 'Concluir 300 missões', k: 'quests', n_: 300 },
  { id: 'dg1', n: 'Caçador de Dungeons', cat: 'Dungeons', d: 'Derrotar 1 chefe semanal', k: 'dg', n_: 1 },
  { id: 'dg10', n: 'Mestre das Dungeons', cat: 'Dungeons', d: 'Derrotar 10 chefes', k: 'dg', n_: 10 },
  { id: 'evo', n: 'Evoluído', cat: 'Classes', d: 'Evoluir a classe', k: 'tier', n_: 2 },
  { id: 'asc', n: 'Ascendido', cat: 'Classes', d: 'Ascender a classe', k: 'tier', n_: 3 },
  { id: 'senhor', n: 'Senhor das Sombras', cat: 'Conquistas especiais', d: 'Reunir as 7 sombras', k: 'shadows', n_: 7 },
  { id: 'maratona', n: 'Maratonista', cat: 'Conquistas especiais', d: 'Correr 42 km no total', k: 'km', n_: 42 },
  { id: 'mente', n: 'Mente Afiada', cat: 'Conquistas especiais', d: 'Passar em 10 quizzes', k: 'quizzes', n_: 10 }
];

module.exports = { CFG, RK, BOSS, RAR, CLASSES, EVO, bdesc, QUESTS, OBJ, SH, SH_W, SHOP, TITLES };
