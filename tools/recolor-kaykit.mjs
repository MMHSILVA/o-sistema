// tools/recolor-kaykit.mjs — Recolore o atlas de textura embutido em um GLB
// KayKit (Character Pack: Adventurers e packs irmãos) para a paleta do jogo
// (escuro + roxo), sem tocar em geometria, esqueleto, animações ou materiais.
//
// Por que assar na textura (e não tint por material em código):
//   - O KayKit usa UM atlas por personagem e UM material (`*_texture`)
//     compartilhado por todas as meshes. Um tint em `material.color`
//     multiplica o atlas inteiro: não dá para escurecer a armadura sem
//     escurecer a pele junto, nem pintar detalhes de roxo.
//   - A textura assada vale em qualquer motor/versão, não depende de
//     código do palco e sobrevive a troca de raça (o tint de raça continua
//     multiplicando por cima, como antes).
//   - O GLB original do pack é verde (capuz/túnica verdes, cinto marrom).
//     Assar escuro+roxo deixa o modelo legível no palco escuro e impede
//     que qualquer estouro de luz o "lave" para branco: um albedo escuro
//     não clipa para branco com a iluminação atual (~2x + ACES).
//
// Como funciona:
//   1. Lê o GLB, localiza as imagens `image/png` embutidas (bufferView).
//   2. Decodifica o PNG (codec próprio, sem dependências: só node:zlib),
//      reclassifica cada pixel por HSL e remapeia para a paleta.
//   3. Re-embute o PNG novo NO FIM do chunk BIN (4-byte aligned) e
//      atualiza só o `byteOffset`/`byteLength` do bufferView da imagem no
//      JSON. Todo o resto do GLB (geometria, skin, animações, demais
//      bufferViews) fica byte a byte idêntico.
//   4. Reconstrói o GLB (JSON com padding de espaços até múltiplo de 4).
//
// Uso:
//   node tools/recolor-kaykit.mjs <entrada.glb> <saida.glb> [--palette dark-purple] [--dry-run]
//   node tools/recolor-kaykit.mjs --list <entrada.glb>            # só mostra as imagens embutidas
//   node tools/recolor-kaykit.mjs --png <in.png> <out.png>        # só recolor a textura solta
//
// Exemplos (a partir da raiz do projeto):
//   node tools/recolor-kaykit.mjs public/vendor/characters/rogue_hooded.glb /tmp/rogue-roxo.glb
//   # depois de conferir, mover para o lugar vendado:
//   cp /tmp/rogue-roxo.glb public/vendor/characters/rogue_hooded.glb
//
// Para os demais modelos do pack (outro trabalho venda Knight/Mage/
// Barbarian/Rogue): o mesmo comando funciona — cada GLB carrega o seu
// próprio atlas (`knight_texture.png`, `mage_texture.png`, ...). O atlas
// é compartilhado por personagem, então um GLB = uma textura = um comando.
//
// Requisitos: Node 18+ (nada a instalar). Não faz rede, não faz deploy.

import { readFileSync, writeFileSync } from 'node:fs';
import { inflateSync, deflateSync } from 'node:zlib';

// ---------------------------------------------------------------- PNG ---
// Codec mínimo: 8-bit, não entrelaçado, tipos de cor 0 (cinza), 2 (RGB),
// 3 (paleta), 4 (cinza+alfa) e 6 (RGBA). É o que o Blender/KayKit exporta.

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'ascii'), data])), 8 + data.length);
  return out;
}
function paeth(a, b, c) {
  const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

export function decodePNG(buf) {
  if (buf.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error('não é PNG');
  let off = 8, w = 0, h = 0, bitDepth = 0, colorType = 0, interlace = 0;
  let palette = null, trns = null;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      bitDepth = data[8]; colorType = data[9]; interlace = data[12];
    } else if (type === 'PLTE') palette = data;
    else if (type === 'tRNS') trns = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (bitDepth !== 8) throw new Error(`PNG bitDepth ${bitDepth} não suportado (só 8)`);
  if (interlace !== 0) throw new Error('PNG entrelaçado não suportado');
  if (![0, 2, 3, 4, 6].includes(colorType)) throw new Error(`PNG colorType ${colorType} não suportado`);
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  const stride = w * channels;
  const raw = inflateSync(Buffer.concat(idat));
  const rgba = Buffer.alloc(w * h * 4);
  let p = 0;
  const prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[p++];
    const row = raw.subarray(p, p + stride); p += stride;
    const cur = Buffer.alloc(stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? cur[i - channels] : 0;
      const b = prev[i], c = i >= channels ? prev[i - channels] : 0;
      const v = row[i];
      cur[i] = filter === 0 ? v
        : filter === 1 ? (v + a) & 0xff
        : filter === 2 ? (v + b) & 0xff
        : filter === 3 ? (v + ((a + b) >> 1)) & 0xff
        : filter === 4 ? (v + paeth(a, b, c)) & 0xff
        : (() => { throw new Error(`filtro PNG ${filter} inválido`); })();
    }
    for (let x = 0; x < w; x++) {
      const si = x * channels, di = (y * w + x) * 4;
      if (colorType === 6) { rgba[di] = cur[si]; rgba[di + 1] = cur[si + 1]; rgba[di + 2] = cur[si + 2]; rgba[di + 3] = cur[si + 3]; }
      else if (colorType === 2) { rgba[di] = cur[si]; rgba[di + 1] = cur[si + 1]; rgba[di + 2] = cur[si + 2]; rgba[di + 3] = 255; }
      else if (colorType === 0) { rgba[di] = rgba[di + 1] = rgba[di + 2] = cur[si]; rgba[di + 3] = 255; }
      else if (colorType === 4) { rgba[di] = rgba[di + 1] = rgba[di + 2] = cur[si]; rgba[di + 3] = cur[si + 1]; }
      else { const pi = cur[si] * 3; rgba[di] = palette[pi]; rgba[di + 1] = palette[pi + 1]; rgba[di + 2] = palette[pi + 2]; rgba[di + 3] = trns && cur[si] < trns.length ? trns[cur[si]] : 255; }
    }
    prev.set(cur);
  }
  return { width: w, height: h, data: rgba };
}

export function encodePNG({ width: w, height: h, data: rgba }) {
  const stride = w * 4;
  const raw = Buffer.alloc(h * (stride + 1));
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0; // filtro 0 (nenhum) por linha
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ------------------------------------------------------------- cor HSL ---
function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360 / 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h * 6) % 2) - 1));
  const m = l - c / 2;
  let r, g, b;
  if (h < 1 / 6) [r, g, b] = [c, x, 0];
  else if (h < 2 / 6) [r, g, b] = [x, c, 0];
  else if (h < 3 / 6) [r, g, b] = [0, c, x];
  else if (h < 4 / 6) [r, g, b] = [0, x, c];
  else if (h < 5 / 6) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

// ------------------------------------------------------------ paletas -----
// "dark-purple": armadura/roupa verde do pack -> roxo bem escuro; couro
// marrom -> ameixa escuro; cinzas -> ardósia com tom roxo; cores vivas
// (amarelo/magenta/ciano/vermelho, usadas por outros personagens do pack)
// -> roxo profundo; pele/rosto é PRESERVADA (só levemente aprofundada) e
// preto continua preto. Nada vira branco: o pixel mais claro do atlas
// recolorido é um lavanda claro (L 0.72), nunca #fff.
const PALETTES = {
  'dark-purple': {
    green: { hue: 272, satMul: 0.55, satMin: 0.25, satMax: 0.5, lMul: 0.5 },
    skin: { lMul: 0.95 },
    leather: { hue: 275, sat: 0.3, lMul: 0.5 },
    gray: { hue: 265, sat: 0.12, lMul: 0.55 },
    bright: { hue: 275, sat: 0.55, lMul: 0.5 },
    nearWhite: { hue: 270, sat: 0.15, l: 0.72 },
    fallback: { hue: 270, satMul: 0.4, lMul: 0.6 },
  },
};

export function recolorPixel(r, g, b, pal) {
  const [h, s, l] = rgbToHsl(r, g, b);
  if (l < 0.07) return [r, g, b]; // preto continua preto
  if (l > 0.88 && s < 0.25) { // quase-branco -> lavanda claro, nunca branco
    const p = pal.nearWhite; return hslToRgb(p.hue, p.sat, p.l);
  }
  if (s < 0.15) { // cinzas/metal -> ardósia roxa escura
    const p = pal.gray; return hslToRgb(p.hue, p.sat, l * p.lMul);
  }
  if (h >= 70 && h <= 175) { // verde (capuz/túnica/capa do ladino) -> roxo escuro
    const p = pal.green;
    return hslToRgb(p.hue, Math.min(p.satMax, Math.max(p.satMin, s * p.satMul)), l * p.lMul);
  }
  // Pele: matiz quente 8–50°, L 0.42–0.92 e saturação até 0.85 — ou até 0.9
  // quando bem clara (L >= 0.65). Medido: a pele clara do rosto tem
  // sat ~0.82–0.85 (ex.: (242,168,126), (248,204,171)); o laranja
  // saturado do atlas (ex.: (241,90,36), sat 0.88, L 0.54) tem sat
  // parecida mas L médio — sem o corte por L ele passava por pele e
  // ficava laranja. Vermelho/laranja vivo (sat ~1.0) continua fora e
  // vai para roxo profundo.
  if (h >= 8 && h <= 50 && l >= 0.42 && l <= 0.92 && (s <= 0.85 || (s <= 0.9 && l >= 0.65))) {
    return hslToRgb(h, s, l * pal.skin.lMul); // pele/rosto: preserva, só aprofunda
  }
  if (h >= 8 && h <= 50 && l < 0.55) { // couro marrom -> ameixa escuro
    const p = pal.leather; return hslToRgb(p.hue, p.sat, l * p.lMul);
  }
  if (s > 0.55) { // cores vivas de outros personagens -> roxo profundo
    const p = pal.bright; return hslToRgb(p.hue, p.sat, l * p.lMul);
  }
  const p = pal.fallback; // resto: roxo dessaturado, escurecido
  return hslToRgb(p.hue, s * p.satMul, l * p.lMul);
}

export function recolorImage(img, paletteName = 'dark-purple') {
  const pal = PALETTES[paletteName];
  if (!pal) throw new Error(`paleta desconhecida: ${paletteName} (disponível: ${Object.keys(PALETTES).join(', ')})`);
  const { width: w, height: h, data } = img;
  const out = Buffer.from(data);
  let sumBefore = [0, 0, 0], sumAfter = [0, 0, 0];
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    sumBefore[0] += data[o]; sumBefore[1] += data[o + 1]; sumBefore[2] += data[o + 2];
    const [r, g, b] = recolorPixel(data[o], data[o + 1], data[o + 2], pal);
    out[o] = r; out[o + 1] = g; out[o + 2] = b; // alfa intacto
    sumAfter[0] += r; sumAfter[1] += g; sumAfter[2] += b;
  }
  const n = w * h;
  const mean = (s) => s.map((v) => Math.round(v / n));
  return { image: { width: w, height: h, data: out }, meanBefore: mean(sumBefore), meanAfter: mean(sumAfter) };
}

// ---------------------------------------------------------------- GLB ---
// Cirurgia mínima: o PNG novo vai para o FIM do BIN (alinhado a 4 bytes);
// só o bufferView da imagem muda (byteOffset/byteLength). Todo o resto do
// GLB fica idêntico — geometria, skin, animações e demais bufferViews não
// se movem, então nenhum accessor/offset precisa ser recalculado.
export function recolorGLB(buf, paletteName = 'dark-purple') {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('não é GLB (magic inválido)');
  const version = buf.readUInt32LE(4);
  if (version !== 2) throw new Error(`versão GLB ${version} não suportada (só 2)`);
  const totalLen = buf.readUInt32LE(8);
  if (totalLen !== buf.length) throw new Error(`tamanho GLB inconsistente: header ${totalLen} vs arquivo ${buf.length}`);
  const jsonLen = buf.readUInt32LE(12);
  const jsonType = buf.readUInt32LE(16);
  if (jsonType !== 0x4e4f534a) throw new Error('primeiro chunk não é JSON');
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf-8'));
  let off = 20 + jsonLen;
  const binLen = buf.readUInt32LE(off);
  const binType = buf.readUInt32LE(off + 4);
  if (binType !== 0x004e4942) throw new Error('segundo chunk não é BIN');
  const binStart = off + 8;
  const bin = buf.subarray(binStart, binStart + binLen);

  const report = [];
  let newBin = Buffer.from(bin);
  const images = json.images || [];
  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    if (img.bufferView === undefined) { report.push({ index: i, name: img.name, skipped: 'uri externa (sem bufferView)' }); continue; }
    if (img.mimeType && img.mimeType !== 'image/png') { report.push({ index: i, name: img.name, skipped: `mimeType ${img.mimeType} (só PNG)` }); continue; }
    const bv = json.bufferViews[img.bufferView];
    const start = bv.byteOffset || 0;
    const pngBytes = bin.subarray(start, start + bv.byteLength);
    if (pngBytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') { report.push({ index: i, name: img.name, skipped: 'bufferView não é PNG' }); continue; }
    const decoded = decodePNG(pngBytes);
    const { image, meanBefore, meanAfter } = recolorImage(decoded, paletteName);
    const newPng = encodePNG(image);
    // Anexa no fim do BIN, alinhado a 4 bytes.
    const pad = (4 - (newBin.length % 4)) % 4;
    const newOffset = newBin.length + pad;
    newBin = Buffer.concat([newBin, Buffer.alloc(pad), newPng]);
    bv.byteOffset = newOffset;
    bv.byteLength = newPng.length;
    report.push({
      index: i, name: img.name, width: decoded.width, height: decoded.height,
      bytesBefore: pngBytes.length, bytesAfter: newPng.length,
      meanBefore, meanAfter,
    });
  }
  const jsonStr = JSON.stringify(json);
  const jsonPadded = Buffer.from(jsonStr + ' '.repeat((4 - (jsonStr.length % 4)) % 4), 'utf-8');
  const newBinLen = newBin.length;
  const total = 12 + 8 + jsonPadded.length + 8 + newBinLen;
  const out = Buffer.alloc(total);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(total, 8);
  out.writeUInt32LE(jsonPadded.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  jsonPadded.copy(out, 20);
  let p = 20 + jsonPadded.length;
  out.writeUInt32LE(newBinLen, p);
  out.writeUInt32LE(0x004e4942, p + 4);
  newBin.copy(out, p + 8);
  return { glb: out, report };
}

// ---------------------------------------------------------------- CLI ---
function usage() {
  console.log([
    'Uso:',
    '  node tools/recolor-kaykit.mjs <entrada.glb> <saida.glb> [--palette dark-purple] [--dry-run]',
    '  node tools/recolor-kaykit.mjs --list <entrada.glb>',
    '  node tools/recolor-kaykit.mjs --png <entrada.png> <saida.png> [--palette dark-purple]',
  ].join('\n'));
}

const args = process.argv.slice(2);
if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    if (args.includes('--png')) {
      const i = args.indexOf('--png');
      const [inp, outp] = args.slice(i + 1);
      if (!inp || !outp) { usage(); process.exit(2); }
      const pi = args.indexOf('--palette');
      const pal = pi >= 0 ? (args[pi + 1] || 'dark-purple') : 'dark-purple';
      const { image, meanBefore, meanAfter } = recolorImage(decodePNG(readFileSync(inp)), pal);
      writeFileSync(outp, encodePNG(image));
      console.log(`PNG: ${inp} -> ${outp}`);
      console.log(`  cor média antes: rgb(${meanBefore.join(', ')})  depois: rgb(${meanAfter.join(', ')})`);
    } else if (args.includes('--list')) {
      const inp = args[args.indexOf('--list') + 1];
      if (!inp) { usage(); process.exit(2); }
      const buf = readFileSync(inp);
      const jsonLen = buf.readUInt32LE(12);
      const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf-8'));
      for (const [i, img] of (json.images || []).entries()) {
        const bv = img.bufferView !== undefined ? json.bufferViews[img.bufferView] : null;
        console.log(`imagem ${i}: ${img.name || '(sem nome)'} mime=${img.mimeType || '?'} bufferView=${img.bufferView ?? '-'} offset=${bv ? bv.byteOffset || 0 : '-'} bytes=${bv ? bv.byteLength : '-'}`);
      }
      console.log(`materiais: ${(json.materials || []).map((m) => m.name).join(', ')}`);
      console.log(`meshes: ${(json.meshes || []).map((m) => m.name).join(', ')}`);
      console.log(`animações: ${(json.animations || []).length}`);
    } else {
      const [inp, outp] = args;
      if (!inp || !outp || inp.startsWith('--')) { usage(); process.exit(2); }
      const pi = args.indexOf('--palette');
      const pal = pi >= 0 ? (args[pi + 1] || 'dark-purple') : 'dark-purple';
      const dry = args.includes('--dry-run');
      const buf = readFileSync(inp);
      const { glb, report } = recolorGLB(buf, pal);
      for (const r of report) {
        if (r.skipped) console.log(`imagem ${r.index} (${r.name}): ignorada — ${r.skipped}`);
        else console.log(`imagem ${r.index} (${r.name}): ${r.width}x${r.height} PNG ${r.bytesBefore} -> ${r.bytesAfter} bytes | cor média rgb(${r.meanBefore.join(', ')}) -> rgb(${r.meanAfter.join(', ')})`);
      }
      if (dry) console.log(`dry-run: nada escrito (${inp} ${buf.length} bytes -> ${glb.length} bytes se aplicado)`);
      else {
        writeFileSync(outp, glb);
        console.log(`GLB: ${inp} (${buf.length} bytes) -> ${outp} (${glb.length} bytes)`);
      }
    }
  } catch (e) {
    console.error(`ERRO: ${e.message}`);
    process.exit(1);
  }
}
