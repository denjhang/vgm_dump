import PAPU from '../node_modules/jsnes/src/papu/index.js';
import { driver, rom } from './trace.mjs';
import { Vrc6Audio } from '../reference/vrc6_audio.js';
import { FdsAudio } from '../reference/fds_audio.js';
import { Mmc5Audio } from '../reference/mmc5_audio.js';
import { N163Audio } from '../reference/n163_audio.js';
import { S5bAudio } from '../reference/s5b_audio.js';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const t = JSON.parse(readFileSync('local/reports/tracks.json'))[11];
assert(t.title === 'WOOD CARVING PARTITA' && !t.standardMode);
const dir = 'Partita/';
mkdirSync(dir, { recursive: true });
const clock = 1789773,
  Hz = 44100,
  frameCycles = 29780.5,
  fps = clock / frameCycles;
const count = Number(process.argv[2] || t.loop[1]),
  size = Math.ceil((count / fps) * Hz) + 2000;
const vrc = new Vrc6Audio(),
  fds = new FdsAudio(),
  n = new N163Audio(),
  s5 = new S5bAudio();
const mm = new Mmc5Audio(),
  rc = new Mmc5Audio();
for (let i = 0; i < 256; i++) {
  rc.write(0x41d6, rom[0x7bfb10 + i]);
  rc.write(0x41de, rom[0x7bfc10 + i]);
}
const devices = [vrc, fds, n, s5, mm, rc];
const names = ['2A03', 'VRC6', 'FDS', 'N163', '5B', 'MMC5', 'RC666'];
const streams = names.map(() => new Float32Array(size));
let ptr = 0,
  frame = -1;
let dc = 0;
const apu = new PAPU({
  opts: {
    sampleRate: Hz,
    onAudioSample(l, r) {
      const mono = (l + r) * 0.5;
      dc += 0.00114 * (mono - dc);
      streams[0][ptr] = mono - dc;
      for (let i = 0; i < devices.length; i++) streams[i + 1][ptr] = devices[i].sample();
      ptr++;
    },
  },
  cpu: { instrBusCycles: 3, apuCatchupCycles: 0, requestIrq() {} },
});
// Initialize the APU DC blocker at its silent level to avoid a startup pop.
apu.prevSampleL = apu.prevSampleR = -apu.dcValue;
const regs = new Uint8Array(512),
  gates = [0, 0];
const d = driver(t.bank, (a, v) => {
  regs[a & 511] = v;
  if (a <= 0x4017) apu.writeReg(a, v);
  if ((a >= 0x4040 && a <= 0x408a) || a === 0x41ab) fds.write(a, v);
  if (a >= 0x41a0 && a <= 0x41aa) vrc.write(a, v);
  if ([0x41b0, 0x41b1, 0x41b2, 0x41b6].includes(a)) n.write(a, v);
  if (a >= 0x41b3 && a <= 0x41b5) s5.write(a, v);
  if (a >= 0x41b8 && a <= 0x41c2) mm.write(a, v);
  if (a >= 0x41c2 && a <= 0x41ec) rc.write(a, v);
  if ((a === 0x41d2 || a === 0x41da) && v & 0x80) gates[a === 0x41da ? 1 : 0]++;
});
const voices = new Map(),
  activity = [];
let total = 0;
function use(name, on) {
  if (!voices.has(name)) voices.set(name, { frames: 0, first: null, last: null });
  if (!on) return;
  const a = voices.get(name);
  a.frames++;
  a.first ??= frame;
  a.last = frame;
  total++;
}
function inspect() {
  total = 0;
  for (let i = 0; i < 2; i++) use('2A03 pulse ' + (i + 1), regs[21] & (1 << i) && regs[4 * i] & 15);
  use('2A03 triangle', regs[21] & 4 && regs[8] & 127);
  use('2A03 noise', regs[21] & 8 && regs[12] & 15);
  use('DMC', regs[21] & 16);
  for (const [i, c] of vrc.p.entries()) use('VRC6 pulse ' + (i + 1), c.enabled && c.volume);
  use('VRC6 saw', vrc.saw.enabled && vrc.saw.rate);
  use('FDS', !fds.waveHalt && fds.waveFreq && fds.volGain);
  for (let i = 0; i < 8; i++) {
    const a = 120 - i * 8,
      r = n.ram;
    use(
      'N163 ' + (i + 1),
      i <= ((r[127] >> 4) & 7) && r[a + 7] & 15 && r[a] | r[a + 2] | (r[a + 4] & 3),
    );
  }
  for (let i = 0; i < 3; i++)
    use('5B ' + 'ABC'[i], !(s5.regs[7] & (1 << i)) && s5.regs[8 + i] & 31);
  for (const [i, c] of mm.p.entries()) use('MMC5 pulse ' + (i + 1), c.en && c.len && c.volParam);
  for (const [i, c] of rc.voices.entries())
    use('RC666 synth ' + (i + 1), rc.v3 && rc.pcmEn && c.ctrl & 128 && c.ctrl & 15);
  activity.push(total);
}
d.init();
for (frame = 0; frame < count; frame++) {
  d.play();
  inspect();
  let remain = 29780 + (frame & 1);
  while (remain) {
    const step = Math.min(remain, 8);
    vrc.clock(step);
    fds.clock(step);
    n.clock(step);
    s5.clock(step);
    mm.clock(step);
    rc.clock(step);
    apu.clockFrameCounter(step);
    remain -= step;
  }
}
assert(ptr <= size);
const info = ['Channel,FirstGateSeconds,LastGateSeconds,GateFrames'];
for (const [name, x] of voices)
  info.push(
    [
      name,
      ...[x.first, x.last].map((f) => (f === null ? '' : (f / fps).toFixed(3))),
      x.frames,
    ].join(','),
  );
writeFileSync(dir + 'channels.csv', info.join('\r\n'));
console.log(
  info.join('\n'),
  gates,
  'peak gated',
  Math.max(...activity),
  activity.indexOf(Math.max(...activity)) / fps,
);
const all = new Float32Array(ptr),
  common = new Float32Array(ptr);
let peak = 0;
for (let i = 0; i < ptr; i++) {
  for (let j = 0; j < 6; j++) common[i] += streams[j][i];
  all[i] = common[i] + streams[6][i];
  peak = Math.max(peak, Math.abs(common[i]), Math.abs(all[i]));
}
function save(label, data, level) {
  const w = Buffer.alloc(ptr * 2 + 44);
  w.write('RIFF');
  w.writeUInt32LE(w.length - 8, 4);
  w.write('WAVEfmt ', 8);
  w.writeUInt32LE(16, 16);
  w.writeUInt16LE(1, 20);
  w.writeUInt16LE(1, 22);
  w.writeUInt32LE(Hz, 24);
  w.writeUInt32LE(Hz * 2, 28);
  w.writeUInt16LE(2, 32);
  w.writeUInt16LE(16, 34);
  w.write('data', 36);
  w.writeUInt32LE(ptr * 2, 40);
  let sum = 0,
    max = 0;
  for (let i = 0; i < ptr; i++) {
    sum += data[i] ** 2;
    max = Math.max(max, Math.abs(data[i]));
  }
  assert(max > 0);
  const gain = 28000 / (level || max);
  for (let i = 0; i < ptr; i++)
    w.writeInt16LE(Math.round(data[i] * gain * Math.min(1, (ptr - i) / 2205)), 44 + 2 * i);
  writeFileSync(dir + label + '.wav', w);
  console.log(label, 'RMS', Math.sqrt(sum / ptr).toFixed(6), 'peak', max.toFixed(5));
}
save('12-full', all, peak);
save('12-without-RC666', common, peak);
names.forEach((name, j) => save('solo-' + name, streams[j]));
