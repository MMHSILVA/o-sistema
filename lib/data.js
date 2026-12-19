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
  shopElixirWeek: 2,
  spPerLevel: 1,                   // SP ganho por nível de personagem
  skillSpPerLevel: 10,             // SP para subir 1 nível de habilidade
  skillMaxLevel: 10,               // nível máximo de habilidade
  skillInitialSp: 10,              // SP iniciais investidos na habilidade principal
  skillRespecGoldPerSp: 50,        // ouro por SP retirado na redistribuição
  energyMax: 100,                  // energia máxima
  energyPerQuest: 10               // energia recuperada ao concluir uma missão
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
// Habilidades. fx = bônus por nível (base, sempre dano e/ou penalidade);
// fx5 = bônus por nível a partir do nível 5; fx10 = bônus fixo no nível 10.
// kind: dmg=% dano na dungeon, xp=% XP, gold=% ouro, pen=XP a menos na penalidade.
// use: dano | cura (dano reduzido + recupera XP) | defesa (dano reduzido + recupera um pouco de XP).
// cost = energia, cd = recarga em segundos, pot = potência base (% de dano por nível).
const SKILLS = {
  // ---- Assassino (assassino) ----
  atk_sombrio: { cls: 'assassino', n: 'Ataque Sombrio', d: 'Golpe rápido nas sombras. +5% de dano na dungeon por nível.', cat: 'ativa', req: 1, cost: 20, cd: 3600, pot: 5, use: 'dano', fx: { dmg: 5 }, fx5: { gold: 2 }, fx10: { dmg: 15 } },
  passo_sombras: { cls: 'assassino', n: 'Passo das Sombras', d: 'Esquiva nas sombras. −2 de penalidade e +2% de dano por nível.', cat: 'ativa', req: 5, cost: 15, cd: 1800, pot: 2, use: 'defesa', fx: { pen: 2, dmg: 2 }, fx5: { xp: 1 }, fx10: { pen: 10 } },
  lamina_mortal: { cls: 'assassino', n: 'Lâmina Mortal', d: 'Lâmina precisa e letal. +6% de dano na dungeon por nível.', cat: 'ativa', req: 10, cost: 25, cd: 3600, pot: 6, use: 'dano', fx: { dmg: 6 }, fx5: { gold: 3 }, fx10: { dmg: 20 } },
  execucao_suprema: { cls: 'assassino', n: 'Execução Suprema', d: 'Execução final. +8% de dano na dungeon por nível.', cat: 'ativa', req: 20, cost: 40, cd: 7200, pot: 8, use: 'dano', fx: { dmg: 8 }, fx5: { xp: 2 }, fx10: { dmg: 30 } },
  instinto_mortal: { cls: 'assassino', n: 'Instinto Mortal', d: 'Passiva: instinto assassino. +2% de dano na dungeon por nível.', cat: 'passiva', req: 1, cost: 0, cd: 0, pot: 2, use: 'passiva', fx: { dmg: 2 }, fx5: { gold: 2 }, fx10: { dmg: 10 } },
  // ---- Guerreiro (guerreiro) ----
  golpe_devastador: { cls: 'guerreiro', n: 'Golpe Devastador', d: 'Golpe pesado e devastador. +5% de dano na dungeon por nível.', cat: 'ativa', req: 1, cost: 20, cd: 3600, pot: 5, use: 'dano', fx: { dmg: 5 }, fx5: { pen: 1 }, fx10: { dmg: 15 } },
  investida: { cls: 'guerreiro', n: 'Investida', d: 'Avanço com o corpo. +4% de dano e −1 de penalidade por nível.', cat: 'ativa', req: 5, cost: 15, cd: 1800, pot: 4, use: 'dano', fx: { dmg: 4, pen: 1 }, fx5: { dmg: 2 }, fx10: { xp: 5 } },
  furia_batalha: { cls: 'guerreiro', n: 'Fúria de Batalha', d: 'Fúria em combate. +3% de dano e −1 de penalidade por nível.', cat: 'ativa', req: 10, cost: 25, cd: 3600, pot: 3, use: 'dano', fx: { dmg: 3, pen: 1 }, fx5: { gold: 2 }, fx10: { dmg: 20 } },
  ruptura_suprema: { cls: 'guerreiro', n: 'Ruptura Suprema', d: 'Ruptura final. +8% de dano na dungeon por nível.', cat: 'ativa', req: 20, cost: 40, cd: 7200, pot: 8, use: 'dano', fx: { dmg: 8 }, fx5: { pen: 2 }, fx10: { dmg: 30 } },
  furia_combate: { cls: 'guerreiro', n: 'Fúria de Combate', d: 'Passiva: fúria constante. +3% de dano na dungeon por nível.', cat: 'passiva', req: 1, cost: 0, cd: 0, pot: 3, use: 'passiva', fx: { dmg: 3 }, fx5: { gold: 1 }, fx10: { dmg: 10 } },
  // ---- Mago (mago) ----
  projetil_arcano: { cls: 'mago', n: 'Projétil Arcano', d: 'Projétil de energia arcana. +5% de dano na dungeon por nível.', cat: 'ativa', req: 1, cost: 20, cd: 3600, pot: 5, use: 'dano', fx: { dmg: 5 }, fx5: { dmg: 2 }, fx10: { dmg: 15 } },
  explosao_elemental: { cls: 'mago', n: 'Explosão Elemental', d: 'Explosão de elementos. +6% de dano na dungeon por nível.', cat: 'ativa', req: 5, cost: 25, cd: 3600, pot: 6, use: 'dano', fx: { dmg: 6 }, fx5: { xp: 2 }, fx10: { dmg: 20 } },
  barreira_magica: { cls: 'mago', n: 'Barreira Mágica', d: 'Barreira de proteção. −3 de penalidade e +1% de dano por nível.', cat: 'ativa', req: 10, cost: 20, cd: 3600, pot: 1, use: 'defesa', fx: { pen: 3, dmg: 1 }, fx5: { xp: 1 }, fx10: { pen: 10 } },
  cataclismo_supremo: { cls: 'mago', n: 'Cataclismo Supremo', d: 'Cataclismo final. +8% de dano na dungeon por nível.', cat: 'ativa', req: 20, cost: 40, cd: 7200, pot: 8, use: 'dano', fx: { dmg: 8 }, fx5: { gold: 2 }, fx10: { dmg: 30 } },
  afinidade_arcana: { cls: 'mago', n: 'Afinidade Arcana', d: 'Passiva: afinidade com magia. +2% de dano na dungeon por nível.', cat: 'passiva', req: 1, cost: 0, cd: 0, pot: 2, use: 'passiva', fx: { dmg: 2 }, fx5: { gold: 1 }, fx10: { xp: 10 } },
  // ---- Paladino (paladino) ----
  golpe_sagrado: { cls: 'paladino', n: 'Golpe Sagrado', d: 'Golpe abençoado. +4% de dano e −1 de penalidade por nível.', cat: 'ativa', req: 1, cost: 20, cd: 3600, pot: 4, use: 'dano', fx: { dmg: 4, pen: 1 }, fx5: { xp: 1 }, fx10: { dmg: 15 } },
  cura_divina: { cls: 'paladino', n: 'Cura Divina', d: 'Cura sagrada. −4 de penalidade por nível e recupera XP ao usar.', cat: 'ativa', req: 5, cost: 25, cd: 3600, pot: 4, use: 'cura', fx: { pen: 4 }, fx5: { gold: 1 }, fx10: { pen: 10 } },
  escudo_celestial: { cls: 'paladino', n: 'Escudo Celestial', d: 'Escudo de luz. −3 de penalidade e +2% de dano por nível.', cat: 'ativa', req: 10, cost: 20, cd: 3600, pot: 2, use: 'defesa', fx: { pen: 3, dmg: 2 }, fx5: { xp: 1 }, fx10: { pen: 10 } },
  julgamento_supremo: { cls: 'paladino', n: 'Julgamento Supremo', d: 'Julgamento final. +8% de dano e −2 de penalidade por nível.', cat: 'ativa', req: 20, cost: 40, cd: 7200, pot: 8, use: 'dano', fx: { dmg: 8, pen: 2 }, fx5: { xp: 2 }, fx10: { dmg: 30 } },
  bencao_divina: { cls: 'paladino', n: 'Bênção Divina', d: 'Passiva: bênção sagrada. −1 de penalidade e +2% de dano por nível.', cat: 'passiva', req: 1, cost: 0, cd: 0, pot: 2, use: 'passiva', fx: { pen: 1, dmg: 2 }, fx5: { gold: 2 }, fx10: { xp: 10 } },
  // ---- Guardião (guardiao) ----
  muralha_pedra: { cls: 'guardiao', n: 'Muralha de Pedra', d: 'Muralha impenetrável. −3 de penalidade e +2% de dano por nível.', cat: 'ativa', req: 1, cost: 20, cd: 3600, pot: 2, use: 'defesa', fx: { pen: 3, dmg: 2 }, fx5: { xp: 1 }, fx10: { pen: 10 } },
  provocacao: { cls: 'guardiao', n: 'Provocação', d: 'Provoca o inimigo. +4% de dano e −1 de penalidade por nível.', cat: 'ativa', req: 5, cost: 15, cd: 1800, pot: 4, use: 'dano', fx: { dmg: 4, pen: 1 }, fx5: { dmg: 2 }, fx10: { dmg: 10 } },
  prisao_natural: { cls: 'guardiao', n: 'Prisão Natural', d: 'Prisão da natureza. +5% de dano e −2 de penalidade por nível.', cat: 'ativa', req: 10, cost: 25, cd: 3600, pot: 5, use: 'dano', fx: { dmg: 5, pen: 2 }, fx5: { xp: 1 }, fx10: { dmg: 20 } },
  fortaleza_suprema: { cls: 'guardiao', n: 'Fortaleza Suprema', d: 'Fortaleza final. +6% de dano e −3 de penalidade por nível.', cat: 'ativa', req: 20, cost: 40, cd: 7200, pot: 6, use: 'dano', fx: { dmg: 6, pen: 3 }, fx5: { gold: 2 }, fx10: { dmg: 30 } },
  fortificacao: { cls: 'guardiao', n: 'Fortificação', d: 'Passiva: corpo fortificado. −2 de penalidade e +1% de dano por nível.', cat: 'passiva', req: 1, cost: 0, cd: 0, pot: 1, use: 'passiva', fx: { pen: 2, dmg: 1 }, fx5: { dmg: 2 }, fx10: { pen: 10 } }
};
const SKILL_MAIN = { assassino: 'atk_sombrio', guerreiro: 'golpe_devastador', mago: 'projetil_arcano', paladino: 'golpe_sagrado', guardiao: 'muralha_pedra' };
// Batalha assíncrona 1v1, simulada no servidor. Valores em ouro/pontos de arena.
const ARENA_CFG = {
  energyCost: 20,            // energia por batalha
  maxBattlesDay: 5,          // batalhas por dia por jogador
  cooldownMs: 3600e3,        // espera para desafiar o mesmo adversário
  maxDefensesDay: 3,         // vezes que um jogador pode ser desafiado por dia
  winGold: 100, winPoints: 50,   // vencedor (atacante)
  loseGold: 50, losePoints: 25,  // perdedor (atacante)
  // Quem perde como defensor está offline: metade da penalidade/recompensa.
  defWinGold: 50, defWinPoints: 25,
  defLoseGold: 25, defLosePoints: 12,
  weeklyGold: [500, 300, 150]    // ouro do top 3 semanal da arena
};
// Bots: adversários simulados, sem conta/login. level = nível base; na batalha o
// nível efetivo escala com o desafiante (ver botState em engine.js).
const BOTS = [
  { id: 'bot:vulto', name: 'Vulto', cls: 'assassino', level: 3 },
  { id: 'bot:lamina', name: 'Lâmina Silenciosa', cls: 'assassino', level: 12 },
  { id: 'bot:fantasma', name: 'Fantasma Noturno', cls: 'assassino', level: 24 },
  { id: 'bot:brutus', name: 'Brutus', cls: 'guerreiro', level: 5 },
  { id: 'bot:tita', name: 'Titã Rubro', cls: 'guerreiro', level: 28 },
  { id: 'bot:faisca', name: 'Faísca', cls: 'mago', level: 4 },
  { id: 'bot:oraculo', name: 'Oráculo Arcano', cls: 'mago', level: 14 },
  { id: 'bot:tempestade', name: 'Tempestade Azul', cls: 'mago', level: 26 },
  { id: 'bot:aurora', name: 'Aurora', cls: 'paladino', level: 6 },
  { id: 'bot:juiz', name: 'Juiz Celeste', cls: 'paladino', level: 30 },
  { id: 'bot:rocha', name: 'Rocha', cls: 'guardiao', level: 2 },
  { id: 'bot:colosso', name: 'Colosso Verde', cls: 'guardiao', level: 22 }
];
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
  { id: 'despertado', n: 'O Despertado', cat: 'Progressão', d: 'Criar o personagem', k: 'level', n_: 1, tier: 0, color: '#9aa3b2' },
  { id: 'nivel10', n: 'Em Ascensão', cat: 'Progressão', d: 'Chegar ao nível 10', k: 'level', n_: 10, tier: 1, color: '#4ade80' },
  { id: 'nivel30', n: 'Veterano', cat: 'Progressão', d: 'Chegar ao nível 30', k: 'level', n_: 30, tier: 2, color: '#3b9eff' },
  { id: 'rankS', n: 'Lenda Viva', cat: 'Progressão', d: 'Alcançar o rank S', k: 'rank', n_: 5, tier: 4, color: '#f59e0b' },
  { id: 'incansavel', n: 'Incansável', cat: 'Disciplina', d: 'Sequência de 7 dias', k: 'best', n_: 7, tier: 1, color: '#4ade80' },
  { id: 'disciplina', n: 'Disciplina Absoluta', cat: 'Disciplina', d: 'Sequência de 30 dias', k: 'best', n_: 30, tier: 3, color: '#a855f7' },
  { id: 'missoes50', n: 'Cumpridor', cat: 'Missões', d: 'Concluir 50 missões', k: 'quests', n_: 50, tier: 1, color: '#4ade80' },
  { id: 'missoes300', n: 'Máquina de Missões', cat: 'Missões', d: 'Concluir 300 missões', k: 'quests', n_: 300, tier: 3, color: '#a855f7' },
  { id: 'dg1', n: 'Caçador de Dungeons', cat: 'Dungeons', d: 'Derrotar 1 chefe semanal', k: 'dg', n_: 1, tier: 1, color: '#4ade80' },
  { id: 'dg10', n: 'Mestre das Dungeons', cat: 'Dungeons', d: 'Derrotar 10 chefes', k: 'dg', n_: 10, tier: 3, color: '#a855f7' },
  { id: 'evo', n: 'Evoluído', cat: 'Classes', d: 'Evoluir a classe', k: 'tier', n_: 2, tier: 2, color: '#3b9eff' },
  { id: 'asc', n: 'Ascendido', cat: 'Classes', d: 'Ascender a classe', k: 'tier', n_: 3, tier: 3, color: '#a855f7' },
  { id: 'senhor', n: 'Senhor das Sombras', cat: 'Conquistas especiais', d: 'Reunir as 7 sombras', k: 'shadows', n_: 7, tier: 3, color: '#a855f7' },
  { id: 'maratona', n: 'Maratonista', cat: 'Conquistas especiais', d: 'Correr 42 km no total', k: 'km', n_: 42, tier: 3, color: '#a855f7' },
  { id: 'mente', n: 'Mente Afiada', cat: 'Conquistas especiais', d: 'Passar em 10 quizzes', k: 'quizzes', n_: 10, tier: 2, color: '#3b9eff' },
  // Arena: k usa contadores de S.arena (ver post() em engine.js)
  { id: 'arena_primeira', n: 'Primeira Vitória', cat: 'Arena', d: 'Vencer 1 batalha na arena', k: 'arenaWins', n_: 1, tier: 0, color: '#9aa3b2' },
  { id: 'arena_gladiador', n: 'Gladiador', cat: 'Arena', d: 'Vencer 10 batalhas na arena', k: 'arenaWins', n_: 10, tier: 2, color: '#3b9eff' },
  { id: 'arena_invicto', n: 'Invicto', cat: 'Arena', d: 'Vencer 5 batalhas seguidas na arena', k: 'arenaStreak', n_: 5, tier: 2, color: '#3b9eff' },
  { id: 'arena_top3', n: 'Top 3 da Arena', cat: 'Arena', d: 'Ficar entre os 3 melhores da arena na semana', k: 'arenaTop3', n_: 1, tier: 3, color: '#a855f7' },
  { id: 'seq30', n: 'Lenda da Disciplina', cat: 'Conquistas especiais', d: 'Sequência de 30 dias', k: 'best', n_: 30, gold: 500, tier: 3, color: '#a855f7' },
  { id: 'missoes100', n: 'Centena Cumprida', cat: 'Missões', d: 'Concluir 100 missões', k: 'quests', n_: 100, gold: 300, tier: 2, color: '#3b9eff' },
  { id: 'arena50', n: 'Campeão da Arena', cat: 'Arena', d: 'Vencer 50 batalhas na arena', k: 'arenaWins', n_: 50, gold: 500, tier: 4, color: '#f59e0b' },
  { id: 'pass30', n: 'Lenda da Temporada', cat: 'Passe de Temporada', d: 'Concluir 30 missões em uma semana (passe de temporada)', k: 'season30', n_: 1, gold: 200, tier: 2, color: '#3b9eff' },
  { id: 'arena_cacador_bots', n: 'Caçador da Arena', cat: 'Arena', d: 'Vencer 10 batalhas na arena', k: 'arenaBotWins', n_: 10, tier: 1, color: '#4ade80' },
  // V2.2: títulos de Despertar, missões lendárias e conquistas secretas
  { id: 'despertar1', n: 'Despertado da Chama', cat: 'Despertar', d: 'Primeiro Despertar (nível 10)', k: 'awaken', n_: 1, tier: 2, color: '#3b9eff' },
  { id: 'despertar2', n: 'Chama Viva', cat: 'Despertar', d: 'Segundo Despertar (nível 20)', k: 'awaken', n_: 2, tier: 3, color: '#a855f7' },
  { id: 'despertar3', n: 'Sombra Desperta', cat: 'Despertar', d: 'Terceiro Despertar (nível 35)', k: 'awaken', n_: 3, tier: 4, color: '#f59e0b' },
  { id: 'despertar4', n: 'Monarca Desperto', cat: 'Despertar', d: 'Quarto Despertar (nível 50)', k: 'awaken', n_: 4, tier: 5, color: '#ff4d6d' },
  { id: 'lendario1', n: 'Primeiro Monarca', cat: 'Lendário', d: 'Missão lendária: vencer 5 batalhas na arena em uma semana', k: 'legendary', n_: 1, tier: 3, color: '#a855f7' },
  { id: 'lendario2', n: 'Caçador de Chefes', cat: 'Lendário', d: 'Missão lendária: derrotar 10 chefes', k: 'legendary', n_: 2, tier: 4, color: '#f59e0b' },
  { id: 'lendario3', n: 'Lenda Viva', cat: 'Lendário', d: 'Missão lendária: concluir 100 missões', k: 'legendary', n_: 3, tier: 5, color: '#ff4d6d' },
  // História (modo história): k 'story' NÃO está em `g` de post() em
  // engine.js — estes títulos SÓ saem pelo resgate do capítulo, nunca por
  // desbloqueio automático. Sem gold no título (o ouro vem do capítulo).
  { id: 'historia1', n: 'Uivo da Floresta', cat: 'História', d: 'Capítulo 1: O Primeiro Uivo', k: 'story', n_: 1, tier: 1, color: '#4ade80' },
  { id: 'historia2', n: 'Eco das Ruínas', cat: 'História', d: 'Capítulo 2: Eco das Ruínas', k: 'story', n_: 2, tier: 2, color: '#3b9eff' },
  { id: 'historia3', n: 'Voz do Vazio', cat: 'História', d: 'Capítulo 3: Voz do Vazio', k: 'story', n_: 3, tier: 3, color: '#a855f7' },
  { id: 'historia4', n: 'Coroa do Inferno', cat: 'História', d: 'Capítulo 4: Coroa do Inferno', k: 'story', n_: 4, tier: 4, color: '#f59e0b' },
  { id: 'secreto1', n: 'Imparável', cat: 'Secreto', d: 'Conquista secreta: 10 vitórias seguidas na arena', k: 'secret', n_: 1, tier: 4, color: '#f59e0b' },
  { id: 'secreto2', n: 'Madrugador', cat: 'Secreto', d: 'Conquista secreta: missão antes das 6h', k: 'secret', n_: 2, tier: 2, color: '#3b9eff' },
  { id: 'secreto3', n: 'Sobrevivente', cat: 'Secreto', d: 'Conquista secreta: nível 50', k: 'secret', n_: 3, tier: 4, color: '#f59e0b' },
  { id: 'secreto4', n: 'Colecionador de Sombras', cat: 'Secreto', d: 'Conquista secreta: 5 sombras extraídas', k: 'secret', n_: 4, tier: 3, color: '#a855f7' },
  // Evento de Natal 2026: k 'event' NÃO está em `g` de post() em engine.js
  // — só sai pelo resgate do evento (eventClaim), nunca por desbloqueio
  // automático. Mesmo padrão dos títulos de História/Secreto.
  { id: 'natal2026', n: 'Guardião do Natal', cat: 'Evento', d: 'Evento de Natal 2026: conclua 5 missões e resgate a recompensa', k: 'event', n_: 1, tier: 3, color: '#22d3ee' }
];


// ---------- Balanceamento centralizado (V2.1) ----------
// Todos os modificadores de combate ficam aqui — ajuste só estes números.
const BALANCE = {
  classAdv: 0.15,        // vantagem de classe: +15% de dano; desvantagem: −15%
  critMult: 1.5,         // dano de crítico
  gearCap: { dmg: 10, xp: 25, gold: 25, pen: 20, def: 20, crit: 15, heal: 10 },
  statCap: 20            // teto de bônus de atributo somado dos equipamentos
};
// Ciclo de vantagens entre classes: guerreiro > guardião > paladino >
// assassino > mago > guerreiro.
const CLASS_ADVANTAGE = { guerreiro: 'guardiao', guardiao: 'paladino', paladino: 'assassino', assassino: 'mago', mago: 'guerreiro' };
const ARENA_STRATEGIES = {
  ofensiva: { n: 'Ofensiva', d: 'Prioriza dano e finaliza rápido, aceitando mais risco.' },
  defensiva: { n: 'Defensiva', d: 'Prioriza sobrevivência, proteção e recuperação.' },
  equilibrada: { n: 'Equilibrada', d: 'Combina dano, defesa e recuperação conforme a batalha.' },
  tatica: { n: 'Tática', d: 'Analisa HP, habilidades e classe do adversário e escolhe por situação.' }
};
// Espaços de equipamento (V2.1): 6 espaços, um item por espaço.
const EQUIP_SLOTS = ['arma', 'armadura', 'elmo', 'luvas', 'botas', 'acessorio'];
const SLOT_NAMES = { arma: 'Arma', armadura: 'Armadura', elmo: 'Elmo', luvas: 'Luvas', botas: 'Botas', acessorio: 'Acessório' };
// Nível mínimo por raridade: comum 1, incomum 5, raro 10, épico 20, lendário 30.
const EQUIP_REQ_LV = [1, 5, 10, 20, 30];
// O equipamento vem como recompensa de missão, conforme o NÍVEL DA MISSÃO
// (não do personagem): missão nv 1-4 dá comum, 5-9 incomum, 10-19 raro,
// 20+ épico/lendário. Só 1 equipamento equipado por vez (bônus com teto).
// price = preço na Loja da Sorte. rar = raridade (0 comum .. 4 lendário).
const EQUIP = {
  // Comum (missão nv 1-4)
  arm_couro: { cls: 'guerreiro', rar: 0, n: 'Armadura de Couro', d: 'Proteção leve de couro.', b: { dmg: 2 }, price: 100 },
  caj_iniciante: { cls: 'mago', rar: 0, n: 'Cajado Iniciante', d: 'Canaliza a primeira magia.', b: { dmg: 2 }, price: 100 },
  adg_couro: { cls: 'assassino', rar: 0, n: 'Adaga de Couro', d: 'Lâmina leve e silenciosa.', b: { dmg: 2 }, price: 100 },
  esc_couro: { cls: 'paladino', rar: 0, n: 'Escudo de Couro', d: 'Escudo leve e abençoado.', b: { dmg: 2, pen: 1 }, price: 100 },
  mur_couro: { cls: 'guardiao', rar: 0, n: 'Muralha de Couro', d: 'Barreira leve de couro.', b: { pen: 2, dmg: 1 }, price: 100 },
  // Incomum (missão nv 5-9)
  arm_ferro: { cls: 'guerreiro', rar: 1, n: 'Armadura de Ferro', d: 'Ferro forjado para a batalha.', b: { dmg: 4 }, price: 250 },
  caj_aco: { cls: 'mago', rar: 1, n: 'Cajado de Aço', d: 'Aço com núcleo arcano.', b: { dmg: 4 }, price: 250 },
  lam_aco: { cls: 'assassino', rar: 1, n: 'Lâmina de Aço', d: 'Aço afiado nas sombras.', b: { dmg: 4 }, price: 250 },
  esc_aco: { cls: 'paladino', rar: 1, n: 'Escudo de Aço', d: 'Aço sagrado.', b: { dmg: 4, pen: 2 }, price: 250 },
  mur_ferro: { cls: 'guardiao', rar: 1, n: 'Muralha de Ferro', d: 'Ferro impenetrável.', b: { pen: 4, dmg: 2 }, price: 250 },
  // Raro (missão nv 10-19)
  arm_runica: { cls: 'guerreiro', rar: 2, n: 'Armadura Rúnica', d: 'Runas gravadas em aço.', b: { dmg: 6, pen: 2 }, price: 600 },
  caj_runico: { cls: 'mago', rar: 2, n: 'Cajado Rúnico', d: 'Runas que amplificam a magia.', b: { dmg: 6, xp: 3 }, price: 600 },
  lam_arcana: { cls: 'assassino', rar: 2, n: 'Lâmina Arcana', d: 'Lâmina imbuída de magia.', b: { dmg: 6, gold: 3 }, price: 600 },
  esc_runico: { cls: 'paladino', rar: 2, n: 'Escudo Rúnico', d: 'Runas de proteção divina.', b: { dmg: 6, pen: 3 }, price: 600 },
  mur_runica: { cls: 'guardiao', rar: 2, n: 'Muralha Rúnica', d: 'Runas de pedra eterna.', b: { pen: 6, dmg: 4 }, price: 600 },
  // Épico (missão nv 20+)
  arm_lendaria: { cls: 'guerreiro', rar: 3, n: 'Armadura Lendária', d: 'A armadura dos campeões do Sistema.', b: { dmg: 8, pen: 3 }, price: 1200 },
  caj_sistema: { cls: 'mago', rar: 3, n: 'Cajado do Sistema', d: 'O cajado do próprio Sistema.', b: { dmg: 8, xp: 5 }, price: 1200 },
  lam_sistema: { cls: 'assassino', rar: 3, n: 'Lâmina do Sistema', d: 'A lâmina que corta o destino.', b: { dmg: 8, gold: 5 }, price: 1200 },
  esc_lendario: { cls: 'paladino', rar: 3, n: 'Escudo Lendário', d: 'O escudo dos justos.', b: { dmg: 8, pen: 5 }, price: 1200 },
  mur_lendaria: { cls: 'guardiao', rar: 3, n: 'Muralha Lendária', d: 'A muralha que nunca cai.', b: { pen: 8, dmg: 6 }, price: 1200 },
  // Lendário (missão nv 20+, sorte rara)
  esp_monarca: { cls: 'guerreiro', rar: 4, n: 'Espada do Monarca', d: 'A espada do Monarca das Sombras.', b: { dmg: 10, pen: 5 }, price: 2500 },
  caj_monarca: { cls: 'mago', rar: 4, n: 'Cajado do Monarca', d: 'O cajado do Monarca das Sombras.', b: { dmg: 10, xp: 5 }, price: 2500 },
  adg_monarca: { cls: 'assassino', rar: 4, n: 'Adaga do Monarca', d: 'A adaga do Monarca das Sombras.', b: { dmg: 10, gold: 5 }, price: 2500 },
  esc_monarca: { cls: 'paladino', rar: 4, n: 'Escudo do Monarca', d: 'O escudo do Monarca das Sombras.', b: { dmg: 10, pen: 5 }, price: 2500 },
  mur_monarca: { cls: 'guardiao', rar: 4, n: 'Muralha do Monarca', d: 'A muralha do Monarca das Sombras.', b: { pen: 10, dmg: 6 }, price: 2500 }
};
// Espaço e requisito de cada equipamento existente (por prefixo do id).
// arm_*/mur_* = armadura, esc_* = armadura, demais armas = arma.
for (const [id, g] of Object.entries(EQUIP)) {
  g.slot = /^(arm_|mur_|esc_)/.test(id) ? 'armadura' : 'arma';
  g.req = EQUIP_REQ_LV[g.rar];
}
// Peças para os outros 4 espaços (qualquer classe): elmo, luvas, botas e
// acessório, uma por raridade. b usa: def (% defesa), crit (% crítico),
// vit (vitalidade), heal (% cura), dmg/xp/gold/pen como os demais.
const EQUIP_EXTRA = {
  elmo_couro: { rar: 0, n: 'Elmo de Couro', d: 'Proteção leve para a cabeça.', b: { def: 2 } },
  elmo_ferro: { rar: 1, n: 'Elmo de Ferro', d: 'Ferro forjado para a cabeça.', b: { def: 4 } },
  elmo_runico: { rar: 2, n: 'Elmo Rúnico', d: 'Runas gravadas no aço.', b: { def: 6, dmg: 2 } },
  elmo_lendario: { rar: 3, n: 'Elmo Lendário', d: 'O elmo dos campeões do Sistema.', b: { def: 8, dmg: 3 } },
  elmo_monarca: { rar: 4, n: 'Elmo do Monarca', d: 'O elmo do Monarca das Sombras.', b: { def: 10, dmg: 5 } },
  luvas_couro: { rar: 0, n: 'Luvas de Couro', d: 'Luvas leves e firmes.', b: { crit: 2 } },
  luvas_ferro: { rar: 1, n: 'Luvas de Ferro', d: 'Ferro nas mãos.', b: { crit: 4 } },
  luvas_runicas: { rar: 2, n: 'Luvas Rúnicas', d: 'Runas que guiam o golpe.', b: { crit: 6, dmg: 2 } },
  luvas_lendarias: { rar: 3, n: 'Luvas Lendárias', d: 'As luvas dos campeões.', b: { crit: 8, dmg: 3 } },
  luvas_monarca: { rar: 4, n: 'Luvas do Monarca', d: 'As luvas do Monarca das Sombras.', b: { crit: 10, dmg: 5 } },
  botas_couro: { rar: 0, n: 'Botas de Couro', d: 'Passos firmes.', b: { vit: 2 } },
  botas_ferro: { rar: 1, n: 'Botas de Ferro', d: 'Ferro nos pés.', b: { vit: 4 } },
  botas_runicas: { rar: 2, n: 'Botas Rúnicas', d: 'Runas de velocidade.', b: { vit: 6, dmg: 2 } },
  botas_lendarias: { rar: 3, n: 'Botas Lendárias', d: 'As botas dos campeões.', b: { vit: 8, dmg: 3 } },
  botas_monarca: { rar: 4, n: 'Botas do Monarca', d: 'As botas do Monarca das Sombras.', b: { vit: 10, dmg: 5 } },
  anel_couro: { rar: 0, n: 'Anel de Couro', d: 'Um anel simples.', b: { heal: 2 } },
  amuleto_ferro: { rar: 1, n: 'Amuleto de Ferro', d: 'Um amuleto resistente.', b: { heal: 4 } },
  anel_runico: { rar: 2, n: 'Anel Rúnico', d: 'Runas de recuperação.', b: { heal: 6, xp: 2 } },
  amuleto_lendario: { rar: 3, n: 'Amuleto Lendário', d: 'O amuleto dos campeões.', b: { heal: 8, xp: 3 } },
  anel_monarca: { rar: 4, n: 'Anel do Monarca', d: 'O anel do Monarca das Sombras.', b: { heal: 10, gold: 5 } }
};
for (const [id, g] of Object.entries(EQUIP_EXTRA)) {
  g.cls = null; // qualquer classe
  g.slot = id.startsWith('elmo') ? 'elmo' : id.startsWith('luvas') ? 'luvas' : id.startsWith('botas') ? 'botas' : 'acessorio';
  g.req = EQUIP_REQ_LV[g.rar];
  g.price = [100, 250, 600, 1200, 2500][g.rar];
  EQUIP[id] = g;
}
// Faixas de raridade por nível da missão: [máx. nível da missão, raridade máx.]
const EQUIP_RARITY = [[4, 0], [9, 1], [19, 2], [Infinity, 3]];
const SHOP_CFG = { rerollCost: 50, maxRerolls: 3, itemsPerStock: 3, cycleMs: 12 * 3600e3 };
const GUILD_CFG = { createCost: 500, maxMembers: 20, weeklyNeedBase: 10, weeklyNeedPerMember: 5, weeklyRewardGold: 100, weeklyRewardXp: 100 };
// Guerra de guildas (semanal): pontos por membro na semana — missão 1,
// vitória na arena 3, dia em que atacou o chefe 2. O placar é a MÉDIA por
// membro ativo (≥1 missão na semana); desempate por total de missões,
// depois nome. Recompensa do Top 3 só para ativos com ≥ minQuests missões.
const GUILD_WAR_CFG = { questPts: 1, arenaWinPts: 3, bossDayPts: 2, rewardTop: [{ gold: 300, xp: 300 }, { gold: 200, xp: 200 }, { gold: 100, xp: 100 }], minQuests: 5 };
// Bots no ranking: o nível de combate NÃO muda (botState usa a base como
// piso); só o nível exibido no ranking progride, de forma determinística
// pela semana — 1 nível a cada weeksPerLevel semanas desde epochWeek, com
// XP = fração do ciclo dentro do nível. Teto maxLevel.
const BOT_CFG = { epochWeek: '2026-12-07', weeksPerLevel: 2, maxLevel: 50 };
const BOSS_CFG = { hpPerPlayer: 2000, rewardGold: 5000, rewardXp: 5000, floorGold: 100, floorXp: 100 };
const STREAK_CFG = { protectCost: 200 };
// Passe de temporada semanal (gratuito): faixas por missões concluídas na semana.
const SEASON_TIERS = [
  { quests: 5, gold: 100, label: '100 ouro' },
  { quests: 10, equipRar: 1, label: 'Equipamento incomum' },
  { quests: 20, gold: 300, label: '300 ouro' },
  { quests: 30, title: 'pass30', label: 'Título Lenda da Temporada' }
];
// Dungeon com andares: 10 andares, recompensa por andar.
const FLOORS = Array.from({ length: 10 }, (_, i) => {
  const f = i + 1;
  return { floor: f, hp: 200 + f * 300, gold: 50 * f, xp: 50 * f, rar: f <= 3 ? 0 : f <= 6 ? 1 : f <= 8 ? 2 : 3 };
});

// ---------- V2.2: comparação de poder e proteção PvP ----------
// Diferença % calculada sobre o poder do MAIS FRACO. Faixas centralizadas:
// até normal% = desafio normal; até alert% = alerta de perigo (só com
// confirmação); acima de alert% = o mais forte NÃO pode atacar o mais fraco.
// block% é o teto absoluto documentado no spec (mesma regra: acima de
// alert% já bloqueia; block% existe para o bloqueio total explícito).
const POWER_CFG = {
  normalPct: 15, alertPct: 35, blockPct: 70,
  disconnectToleranceMs: 120000, // tolerância antes de a IA assumir um turno manual
  challengeConfirmMs: 5 * 60 * 1000, // validade da confirmação de perigo
  beginnerMaxLevel: 5,   // defensor até este nível é iniciante
  beginnerMaxPower: 300, // ou com poder até este valor (~nível 9 base)
  beginnerLevelGap: 10,  // veterano 10+ níveis acima não ataca iniciante
  beginnerMinLevel: 20   // veterano a partir deste nível não ataca iniciante
};
// ---------- V2.2: evolução visual ----------
// Marcos de nível com mudança visual perceptível. Não muda a identidade
// básica: só moldura, brilho, aura e detalhes (chifres/coroa) no avatar.
const EVO_STAGES = [
  { lv: 1, n: 'Desperto', frame: '#4b4f57', glow: 0 },
  { lv: 10, n: 'Aspirante', frame: '#8a909b', glow: 1 },
  { lv: 20, n: 'Caçador', frame: '#3b9eff', glow: 2 },
  { lv: 30, n: 'Elite', frame: '#a855f7', glow: 3 },
  { lv: 50, n: 'Mestre', frame: '#e6b422', glow: 4 },
  { lv: 75, n: 'Lendário', frame: '#ff4d6d', glow: 5 },
  { lv: 100, n: 'Monarca', frame: '#ffd36b', glow: 6 }
];
// ---------- V2.2: Despertar ----------
// Bônus limitados e equilibrados: +2% XP e +2% ouro por estágio (máx. 8%).
// Nada de dano direto em PvP — o Despertar é visual + título + moldura.
const AWAKEN_STAGES = [
  { stage: 1, n: 'Primeiro Despertar', lv: 10, wins: 0, clears: 0, title: 'despertar1', frame: 'f_chamas', aura: 'a_faiscas', xpPct: 2, goldPct: 2, d: 'Nível 10' },
  { stage: 2, n: 'Despertar da Chama', lv: 20, wins: 10, clears: 2, title: 'despertar2', frame: 'f_chamas', aura: 'a_tempestade', xpPct: 4, goldPct: 4, d: 'Nível 20, 10 vitórias na arena e 2 chefes' },
  { stage: 3, n: 'Despertar da Sombra', lv: 35, wins: 25, clears: 5, title: 'despertar3', frame: 'f_abissal', aura: 'a_nevoa', xpPct: 6, goldPct: 6, d: 'Nível 35, 25 vitórias na arena e 5 chefes' },
  { stage: 4, n: 'Despertar do Monarca', lv: 50, wins: 50, clears: 10, title: 'despertar4', frame: 'f_eterna', aura: 'a_monarca', xpPct: 8, goldPct: 8, d: 'Nível 50, 50 vitórias na arena e 10 chefes' }
];
// ---------- V2.2: mundo e regiões ----------
// req = nível mínimo; diff = dificuldade base (escala com o nível do jogador);
// xpMult/goldMult = recompensa; color = identidade visual da região.
const REGIONS = [
  { id: 'floresta', n: 'Floresta Sombria', d: 'Lobos sombrios e aranhas entre as árvores mortas.', req: 1, diff: 100, xpMult: 1, goldMult: 1, color: '#2fbf71', boss: 'Lobo Alfa', enemies: ['Lobo Sombrio', 'Aranha Venenosa', 'Corvo da Névoa'] },
  { id: 'ruinas', n: 'Ruínas Antigas', d: 'Golems de pedra guardam tesouros esquecidos.', req: 10, diff: 300, xpMult: 2, goldMult: 2, color: '#8a909b', boss: 'Golem Ancião', enemies: ['Golem de Pedra', 'Esqueleto Guerreiro', 'Múmia Real'] },
  { id: 'abismo', n: 'Abismo', d: 'O vazio sussurra. Criaturas do fundo atacam sem aviso.', req: 20, diff: 600, xpMult: 3, goldMult: 3, color: '#7c3aed', boss: 'Devorador do Vazio', enemies: ['Aberração', 'Tentáculo Vivo', 'Sombra do Vazio'] },
  { id: 'infernal', n: 'Território Infernal', d: 'Fogo, demônios e o calor do inferno. Só para os fortes.', req: 35, diff: 1000, xpMult: 5, goldMult: 5, color: '#e5484d', boss: 'Rei Demônio', enemies: ['Demônio Menor', 'Cão Infernal', 'Cavaleiro do Fogo'] }
];
// ---------- V2.2: eventos globais ----------
// Rotação semanal determinística (pela semana do ano): um evento por semana,
// dura 7 dias. Recompensa só 1x por semana e só com participação (5 missões).
const EVENTS = [
  { id: 'invasao', n: 'Invasão de Monstros', d: 'Monstros invadem o mundo! Conclua 5 missões na semana e ganhe a recompensa.', kind: 'invasao', gold: 200, xp: 200 },
  { id: 'cacada', n: 'Caçada ao Chefe', d: 'O chefe semanal está mais forte — e a recompensa maior. Conclua 5 missões na semana.', kind: 'cacada', gold: 250, xp: 250 },
  { id: 'exploracao', n: 'Evento de Exploração', d: 'Explore as regiões do mundo! Conclua 5 missões na semana e ganhe a recompensa.', kind: 'exploracao', gold: 200, xp: 200 },
  { id: 'coletivo', n: 'Desafio Coletivo', d: 'Toda a guilda e o servidor juntos: conclua 5 missões na semana e ganhe a recompensa.', kind: 'coletivo', gold: 300, xp: 200 },
  { id: 'xp', n: 'Evento de XP', d: 'Semana de XP em dobro nas missões! Conclua 5 missões na semana e ganhe a recompensa extra.', kind: 'xp', gold: 150, xp: 400 }
];
const EVENT_NEED = 5; // missões na semana para resgatar a recompensa do evento
// Evento de Natal 2026 (19/12 a 26/12, horário de Brasília): substitui a
// rotação semanal na janela, com chave de estado própria ('natal-2026') —
// o resgate é 1x no evento inteiro. Recompensa rara + título exclusivo.
const CHRISTMAS_EVENT = { id: 'natal', n: 'Evento de Natal', d: 'O portal roxo se abriu para o Natal! Conclua 5 missões durante o evento e resgate a recompensa rara.', kind: 'natal', gold: 500, xp: 500, title: 'natal2026' };
// ---------- V2.2: missões específicas e lendárias ----------
// Sugestões geradas pelo servidor a partir de classe, nível e rank.
const SPECIFIC_MISSIONS = {
  byClass: {
    guerreiro: [{ name: 'Treinar força por 30 min', cat: 'fisico', xp: 30 }, { name: 'Fazer 50 flexões', cat: 'fisico', xp: 25 }],
    mago: [{ name: 'Estudar magia (ler) por 30 min', cat: 'mente', xp: 30 }, { name: 'Resolver 5 problemas difíceis', cat: 'mente', xp: 25 }],
    assassino: [{ name: 'Correr 3 km em silêncio e foco', cat: 'fisico', xp: 30 }, { name: 'Treinar agilidade por 20 min', cat: 'fisico', xp: 25 }],
    paladino: [{ name: 'Ajudar alguém hoje', cat: 'trabalho', xp: 30 }, { name: 'Meditar 15 min', cat: 'mente', xp: 20 }],
    guardiao: [{ name: 'Organizar seu espaço de treino', cat: 'outro', xp: 20 }, { name: 'Caminhar 5 km', cat: 'fisico', xp: 25 }]
  }
};
// Missões lendárias: nível 30+, recompensa alta, 1x cada (nunca repetem).
const LEGENDARY_MISSIONS = [
  { id: 'leg1', n: 'O Primeiro Monarca', d: 'Vença 5 batalhas na arena em uma semana.', lv: 30, need: 5, kind: 'arenaWins', xp: 1000, gold: 1000, title: 'lendario1' },
  { id: 'leg2', n: 'Caçador de Chefes', d: 'Derrote 10 chefes de dungeon.', lv: 30, need: 10, kind: 'clears', xp: 1000, gold: 1000, title: 'lendario2' },
  { id: 'leg3', n: 'Lenda Viva', d: 'Complete 100 missões no total.', lv: 40, need: 100, kind: 'quests', xp: 2000, gold: 2000, title: 'lendario3' }
];
// Modo história: 1 capítulo por região, em ordem. reg = região do mundo
// (REGIONS[].id — o requisito de nível é o da região); wins/bossWins =
// vitórias e chefes naquela região (S.world.regions[reg]); clears = chefes
// de dungeon derrotados no total (S.clears, o mesmo de rankOf). equipRar
// (só no cap4) = raridade do equipamento épico sorteado do pool da classe
// do jogador (equipDropPool, sem duplicar o que ele já tem). 1x cada.
const STORY_CHAPTERS = [
  { id: 'cap1', n: 'O Primeiro Uivo', reg: 'floresta', wins: 3, bossWins: 1, clears: 0, xp: 300, gold: 200, title: 'historia1', d: 'O uivo do Lobo Alfa corta a névoa da Floresta Sombria. Prove que você não é presa: cace nas sombras e enfrente o alfa.' },
  { id: 'cap2', n: 'Eco das Ruínas', reg: 'ruinas', wins: 5, bossWins: 1, clears: 1, xp: 600, gold: 400, title: 'historia2', d: 'Entre pedras caídas, o Golem Ancião guarda um segredo esquecido. Suas vitórias ecoam nas ruínas — faça o guardião ouvir.' },
  { id: 'cap3', n: 'Voz do Vazio', reg: 'abismo', wins: 5, bossWins: 2, clears: 5, xp: 1000, gold: 800, title: 'historia3', d: 'O vazio sussurra o seu nome. Sobreviva ao Abismo, derrote o Devorador e cale a voz que chama do fundo.' },
  { id: 'cap4', n: 'Coroa do Inferno', reg: 'infernal', wins: 5, bossWins: 2, clears: 10, xp: 2000, gold: 1500, title: 'historia4', equipRar: 3, d: 'O Rei Demônio aguarda no trono de brasas. Tome a Coroa do Inferno e torne-se a lenda que até os demônios temem.' }
];
// Conquistas secretas: o nome só aparece depois de desbloqueada.
const SECRET_ACH = [
  { id: 'sec1', n: 'Imparável', d: 'Vença 10 batalhas seguidas na arena.', kind: 'arenaStreak', need: 10, title: 'secreto1' },
  { id: 'sec2', n: 'Madrugador', d: 'Complete uma missão antes das 6h da manhã.', kind: 'early', need: 1, title: 'secreto2' },
  { id: 'sec3', n: 'Sobrevivente', d: 'Chegue ao nível 50.', kind: 'level', need: 50, title: 'secreto3' },
  { id: 'sec4', n: 'Colecionador de Sombras', d: 'Extraia 5 sombras.', kind: 'shadows', need: 5, title: 'secreto4' }
];
// ---------- V2.2: prestígio (estrutura pronta, SEM reset) ----------
// Pontos de prestígio acumulam a partir do nível 100. Nenhuma versão
// implementa reset de personagem ou perda de progressão.
const PRESTIGE_CFG = { startLevel: 100, pointsPerLevel: 1, note: 'Estrutura de prestígio: pontos acumulam, sem reset nesta versão.' };
// Mapeamento visual dos 6 espaços de equipamento para o avatar.
const GEAR_VISUAL_SLOTS = { elmo: 'Cabeça', armadura: 'Peitoral', botas: 'Pernas', arma: 'Arma', luvas: 'Acessório 1', acessorio: 'Acessório 2' };

// V2.3 — Personagem 3D realista (Ready Player Me).
// As roupas do RPM são modernas (não medievais): o app compensa com arma,
// aura, portal e iluminação por classe. As 2 URLs de exemplo são
// avatares públicos citados em tutoriais do Ready Player Me.
// EVIDÊNCIA DE CAMPO (2026-12-05, celular do usuário): o GLB remoto NÃO
// carregou no aparelho dele — mesmo padrão dos CDNs do Three.js no hotfix 2
// (a rede/aparelho bloqueia downloads externos). Por isso cada exemplo tem
// um `localFile`: o .glb passa a morar DENTRO do app, em
// public/vendor/avatars/, servido pelo próprio servidor (mesma origem), e o
// palco tenta o arquivo LOCAL primeiro, usando a URL remota só como
// fallback. O caminho local NUNCA é salvo no banco: o que vai para o
// servidor é sempre a URL remota (validada em validateAvatarUrl).
// PENDENTE: os arquivos .glb ainda não estão no repositório — o host
// models.readyplayer.me é inalcançável neste ambiente (proxy bloqueia).
// Para completar: baixar cada URL abaixo e salvar com o nome de `localFile`
// em public/vendor/avatars/ (ver public/vendor/avatars/README.md). Nenhuma
// mudança de código é necessária depois disso.
// ATUALIZAÇÃO (2026-12-05): ARQUIVOS VENDADOS — o host original morreu
// (a Ready Player Me foi comprada e está encerrando; models.readyplayer.me
// não resolve DNS em lugar nenhum que tentamos). Os GLBs vieram por rotas
// alternativas que RESOLVEM daqui, verificados com o GLTFLoader local:
// - aventureiro.glb: o ARQUIVO EXATO da URL acima (1.343.152 bytes,
//   md5 d88a42e4ffe057b735787fb07933f35c), espelhado no tutorial público
//   da Wawa Sensei (repo wass08/r3f-lipsync-tutorial, public/models/),
//   baixado de raw.githubusercontent.com e cdn.jsdelivr.net (idênticos).
// - heroina.glb: o arquivo EXATO da URL acima NÃO está espelhado em lugar
//   nenhum (só citado como modelPath no repo BlazeWild). No lugar dele,
//   uma avatar feminina EQUIVALENTE, também gerada pelo Ready Player Me
//   (generator/copyright "Ready Player Me" no GLB, 4.246.852 bytes,
//   md5 27a6706152d48f3be9a6acd4706d068c): female-avatar1.glb do repo
//   público ecruhue/DialogLab (client/public/assets/), cujos avatares
//   são documentados como Ready Player Me. Mesma estrutura do original
//   (9 meshes skinned, 1 skin, 77 nodes, altura ~1,82 m).
// A URL remota da Heroína foi mantida como está (o servidor só aceita
// models.readyplayer.me em validateAvatarUrl; o que o palco usa é o
// arquivo local). Avatares do Ready Player Me são CC BY-NC-SA 4.0
// (uso não comercial, com crédito ao Ready Player Me).
const RPM_CFG = {
  host: 'models.readyplayer.me',
  maxUrlLen: 300,
  examples: [
    { id: 'exemplo-aventureiro', n: 'Exemplo — Aventureiro', url: 'https://models.readyplayer.me/646d9dcdc8a5f5bddbfac913.glb', localFile: 'aventureiro.glb' },
    { id: 'exemplo-heroina', n: 'Exemplo — Heroína', url: 'https://models.readyplayer.me/67be034c9fab1c21c486eb14.glb', localFile: 'heroina.glb' }
  ]
};

// Piloto premium (Viper/Assassino): KayKit Rogue_Hooded, pack Character
// Pack: Adventurers (Kay Lousberg), licença CC0 1.0 (domínio público) —
// vendável localmente, sem download externo no celular, mesmo padrão dos
// ícones game-icons e dos GLBs RPM. Fonte:
// https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0
// O GLB ainda NÃO está no repo (a vendagem foi bloqueada pelo controle de
// segurança do ambiente em 2026-12-06 — só volta com aprovação do Marcelo).
// Até o arquivo chegar em public/vendor/characters/, o palco cai para o
// RPM como antes; nada quebra. clips é a lista a manter na limpeza do
// GLB (bruto ~3,6 MB → ~150 KB + ~370 KB de animações compartilhadas).
// gear mapeia item equipado → modelo 3D da arma no palco premium.
// V2.3.2 — Modelos premium (KayKit Character Pack: Adventurers, CC0,
// vendados em public/vendor/characters/): um modelo por classe-base.
// As evoluções (EVO) usam o modelo da sua classe-base (campo `p`).
// Texturas recoloridas para escuro+roxo (tools/recolor-kaykit.mjs) —
// o atlas original é verde-claro e, sem a textura aplicada, o modelo
// fica todo branco no palco. Clips limpos por modelo (Idle + ataque da
// classe + Dodge + Hit + Death). `gear` mapeia o EQUIP id do item
// equipado para o GLB vendado em characters/gear/; `defaultGear` é a
// arma padrão da classe quando nada está equipado no slot arma
// (paladino e guardião não têm arma no EQUIP — só escudo/muralha no
// slot armadura — então o padrão deles é espada + escudo). Escudo e
// muralha (esc_*/mur_*) são slot ARMADURA e vão para a mão esquerda —
// o cliente os soma à arma (ou ao padrão) em premiumGearPieces.
const PREMIUM_CFG = {
  models: {
    assassino: { file: 'rogue_hooded.glb', clips: ['Idle', 'Dualwield_Melee_Attack_Chop', 'Dualwield_Melee_Attack_Slice', 'Dualwield_Melee_Attack_Stab', 'Dodge_Left', 'Dodge_Right', 'Hit_A', 'Hit_B', 'Death_A', 'Death_B'] },
    guerreiro: { file: 'barbarian.glb', clips: ['Idle', '2H_Melee_Attack_Chop', '2H_Melee_Attack_Slice', '2H_Melee_Attack_Stab', 'Dodge_Left', 'Dodge_Right', 'Hit_A', 'Hit_B', 'Death_A', 'Death_B'] },
    mago: { file: 'mage.glb', clips: ['Idle', 'Spellcast_Long', 'Spellcast_Shoot', 'Spellcasting', 'Dodge_Left', 'Dodge_Right', 'Hit_A', 'Hit_B', 'Death_A', 'Death_B'] },
    paladino: { file: 'knight.glb', clips: ['Idle', '1H_Melee_Attack_Chop', 'Block', 'Dodge_Left', 'Dodge_Right', 'Hit_A', 'Hit_B', 'Death_A', 'Death_B'] },
    guardiao: { file: 'guardian.glb', clips: ['Idle', '1H_Melee_Attack_Chop', 'Block', 'Dodge_Left', 'Dodge_Right', 'Hit_A', 'Hit_B', 'Death_A', 'Death_B'] }
    // guardião tem arquivo próprio (guardian.glb): mesma geometria do
    // cavaleiro (knight.glb), mas textura verde — antes compartilhava o
    // arquivo do paladino e as duas classes ficavam idênticas.
  },
  defaultGear: {
    assassino: [{ file: 'gear/dagger.glb', attach: 'hand', side: 'both', scale: 1 }],
    guerreiro: [{ file: 'gear/axe_2handed.glb', attach: 'handR', side: 'right', scale: 0.9 }],
    mago: [{ file: 'gear/staff.glb', attach: 'handR', side: 'right', scale: 0.8 }],
    paladino: [{ file: 'gear/sword_1handed.glb', attach: 'handR', side: 'right', scale: 0.9 }, { file: 'gear/shield_round.glb', attach: 'handL', side: 'left', scale: 1 }],
    guardiao: [{ file: 'gear/sword_1handed.glb', attach: 'handR', side: 'right', scale: 0.9 }, { file: 'gear/shield_square.glb', attach: 'handL', side: 'left', scale: 1 }]
  },
  gear: {
    adg_couro: { file: 'gear/dagger.glb', attach: 'hand', side: 'both', scale: 1 },
    lam_aco: { file: 'gear/dagger.glb', attach: 'hand', side: 'both', scale: 1 },
    lam_arcana: { file: 'gear/dagger.glb', attach: 'hand', side: 'both', scale: 1 },
    lam_sistema: { file: 'gear/dagger.glb', attach: 'hand', side: 'both', scale: 1 },
    adg_monarca: { file: 'gear/dagger.glb', attach: 'hand', side: 'both', scale: 1 },
    esp_monarca: { file: 'gear/sword_2handed.glb', attach: 'handR', side: 'right', scale: 0.75 },
    caj_iniciante: { file: 'gear/staff.glb', attach: 'handR', side: 'right', scale: 0.8 },
    caj_aco: { file: 'gear/staff.glb', attach: 'handR', side: 'right', scale: 0.8 },
    caj_runico: { file: 'gear/staff.glb', attach: 'handR', side: 'right', scale: 0.8 },
    caj_sistema: { file: 'gear/staff.glb', attach: 'handR', side: 'right', scale: 0.8 },
    caj_monarca: { file: 'gear/staff.glb', attach: 'handR', side: 'right', scale: 0.8 },
    // Escudo (paladino) e muralha (guardião): slot ARMADURA, mão esquerda.
    esc_couro: { file: 'gear/shield_round.glb', attach: 'handL', side: 'left', scale: 1 },
    esc_aco: { file: 'gear/shield_round.glb', attach: 'handL', side: 'left', scale: 1 },
    esc_runico: { file: 'gear/shield_round.glb', attach: 'handL', side: 'left', scale: 1 },
    esc_lendario: { file: 'gear/shield_round.glb', attach: 'handL', side: 'left', scale: 1 },
    esc_monarca: { file: 'gear/shield_round.glb', attach: 'handL', side: 'left', scale: 1 },
    mur_couro: { file: 'gear/shield_square.glb', attach: 'handL', side: 'left', scale: 1 },
    mur_ferro: { file: 'gear/shield_square.glb', attach: 'handL', side: 'left', scale: 1 },
    mur_runica: { file: 'gear/shield_square.glb', attach: 'handL', side: 'left', scale: 1 },
    mur_lendaria: { file: 'gear/shield_square.glb', attach: 'handL', side: 'left', scale: 1 },
    mur_monarca: { file: 'gear/shield_square.glb', attach: 'handL', side: 'left', scale: 1 }
  }
};

module.exports = { CFG, RK, BOSS, RAR, CLASSES, EVO, bdesc, QUESTS, OBJ, SH, SH_W, SHOP, TITLES, SKILLS, SKILL_MAIN, ARENA_CFG, BOTS, BOT_CFG, EQUIP, EQUIP_RARITY, SHOP_CFG, GUILD_CFG, GUILD_WAR_CFG, BOSS_CFG, STREAK_CFG, SEASON_TIERS, FLOORS, BALANCE, CLASS_ADVANTAGE, ARENA_STRATEGIES, EQUIP_SLOTS, SLOT_NAMES, EQUIP_REQ_LV, POWER_CFG, EVO_STAGES, AWAKEN_STAGES, REGIONS, EVENTS, EVENT_NEED, CHRISTMAS_EVENT, SPECIFIC_MISSIONS, LEGENDARY_MISSIONS, STORY_CHAPTERS, SECRET_ACH, PRESTIGE_CFG, GEAR_VISUAL_SLOTS, RPM_CFG, PREMIUM_CFG };
