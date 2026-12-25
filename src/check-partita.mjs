import { engine, make, verify } from './build.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const t = JSON.parse(readFileSync('local/reports/tracks.json'))[11];
const src = make(t);
assert(src.file.equals(readFileSync('NSF/Expansion/12 - WOOD CARVING PARTITA.nsf')));
const { map } = src,
  regs = [0, ...map.keys()];
function group(a) {
  if (a <= 0x4017) return 0;
  if (a >= 0x9000 && a <= 0xb002) return 1;
  if (a >= 0x4040 && a <= 0x408a) return 2;
  if (a === 0xf800 || a === 0x4800) return 3;
  if (a === 0xc000 || a === 0xe000) return 4;
  if (a >= 0x5000 && a <= 0x5015) return 5;
  throw Error('Unexpected address ' + a.toString(16));
}
const events = [],
  frames = [];
function copy(i, g) {
  for (let p = i ? src.frames[i - 1] : 0; p < src.frames[i] - 2; p += 2) {
    const op = src.data[p];
    if (g === undefined || group(regs[op]) === g) events.push(op, src.data[p + 1]);
  }
}
function end() {
  events.push(0, 0);
  frames.push(events.length);
}
copy(0);
end();
const loop = events.length;
const starts = [0, 75, 75, 0, 0, 1594];
for (let g = 0; g < 6; g++) {
  // Each voice group starts at its first active frame. Do not synthesize notes.
  const start = starts[g];
  for (let f = 0; f < 481; f++) {
    if (f === 0) {
      copy(0);
      for (let i = 0; i < start; i++) copy(i + 1, g);
    }
    if (f < 458) copy(start + f + 1, g);
    if (f === 458) copy(0);
    end();
  }
}
events.push(255, 0);
const h = Buffer.from(src.file.subarray(0, 128));
h.fill(0, 14, 46);
h.write('Partita - 6 chip check', 14);
const { code, play } = engine(map, loop, h[123]);
h.writeUInt16LE(play, 12);
const data = Buffer.alloc(Math.ceil(events.length / 4096) * 4096);
data.set(events);
const file = Buffer.concat([h, code, data]);
console.log('Peak cycles', verify({ file, map, frames, data, loop }));
writeFileSync('Partita/12-chip-check.nsf', file);

// All stems are mono 16-bit PCM WAV files produced by partita.mjs.
const hz = 44100,
  segment = 8 * hz,
  names = ['2A03', 'VRC6', 'FDS', 'N163', '5B', 'MMC5'];
const wav = Buffer.alloc(44 + 2 * names.length * segment);
for (const [index, name] of names.entries()) {
  const src = readFileSync('Partita/solo-' + name + '.wav');
  if (!index) src.copy(wav, 0, 0, 44);
  const start = Math.round((starts[index] * hz * 29780.5) / 1789773);
  const block = new Float64Array(segment);
  let peak = 0;
  for (let i = 0; i < segment; i++) {
    const fade = Math.min(1, Math.max(0, (7.62 * hz - i) / (0.07 * hz)));
    block[i] = src.readInt16LE(44 + 2 * (start + i)) * fade;
    peak = Math.max(peak, Math.abs(block[i]));
  }
  assert(peak > 0);
  const gain = 24000 / peak;
  for (let i = 0; i < segment; i++)
    wav.writeInt16LE(Math.trunc(block[i] * gain), 44 + 2 * (segment * index + i));
}
wav.writeUInt32LE(wav.length - 8, 4);
wav.writeUInt32LE(wav.length - 44, 40);
writeFileSync('Partita/12-chip-check-reference.wav', wav);
