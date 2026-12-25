// Inspect only the user-provided v0.836 cartridge, checked in trace.mjs.
import { rom, tracks, driver } from './trace.mjs';
import { Mmc5Audio } from '../reference/mmc5_audio.js';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const dir = 'Samples/';
mkdirSync(dir + 'dmc', { recursive: true });
const rows = JSON.parse(readFileSync('local/reports/extra.json'));
const raw = rom.subarray(16 + 0x3de * 8192, 16 + 0x3e0 * 8192);
writeFileSync(dir + 'wave1.s8', raw.subarray(0x3b00, 0x3c00));
writeFileSync(dir + 'wave2.s8', raw.subarray(0x3c00, 0x3d00));
// $EE81 copies three bytes per iteration from $7DXX, $7EXX, $7FXX.
const drums = Buffer.alloc(768);
for (let i = 0; i < 768; i++) drums[i] = raw[0x3d00 + (i % 3) * 256 + Math.floor(i / 3)];
const assets = new Map();
for (const [id, frame, lane, page, len, rate, gain, fine, repeat] of rows) {
  assert.equal(fine | repeat, 0);
  const name = lane + '-' + String(page).padStart(3, '0');
  if (!assets.has(name)) {
    const source = lane === 'bass' ? raw : drums;
    const size = len * 16 + 1;
    const data = source.subarray(page * 64, page * 64 + size);
    assert(data.length === size && (lane !== 'bass' || page * 64 + size <= 0x3b00));
    writeFileSync(dir + 'dmc/' + name + '.dmc', data);
    assets.set(name, { lane, page, len, rates: new Map(), count: 0, ids: new Set() });
  }
  const item = assets.get(name);
  assert.equal(item.len, len);
  item.rates.set(rate, (item.rates.get(rate) ?? 0) + 1);
  item.count++;
  item.ids.add(id);
}
const ordered = [...assets].sort(([a], [b]) => a.localeCompare(b));
const csv = ['File,Channel,Page,Bytes,RateIndices,Starts,TrackIDs'];
for (const [name, t] of ordered)
  csv.push(
    [
      name + '.dmc',
      t.lane,
      t.page,
      t.len * 16 + 1,
      [...t.rates.keys()].join(' '),
      t.count,
      [...t.ids].join(' '),
    ].join(','),
  );
writeFileSync(dir + 'samples.csv', csv.join('\r\n'));
const songs = ['ID,Title,BassStarts,DrumPage0Starts,DrumPage6Starts'];
for (const t of tracks) {
  const events = rows.filter((e) => e[0] === t.id);
  songs.push(
    [
      t.id,
      t.title,
      events.filter((e) => e[2] === 'bass').length,
      ...[0, 6].map((p) => events.filter((e) => e[2] === 'drum' && e[3] === p).length),
    ].join(','),
  );
}
writeFileSync(dir + 'tracks.csv', songs.join('\r\n'));
function chip() {
  const c = new Mmc5Audio();
  c.musicRam.set(raw);
  c.drumRam.set(drums);
  for (let i = 0; i < 256; i++) {
    c.write(0x41d6, raw[0x3b00 + i]);
    c.write(0x41de, raw[0x3c00 + i]);
  }
  c.write(0x41c2, 0xcf);
  c.write(0x41cf, 1);
  return c;
}
const hz = 44100;
function render(name, seconds, update) {
  const c = chip(),
    samples = new Float32Array(Math.round(hz * seconds));
  let cycle = 0,
    peak = 0;
  for (let i = 0; i < samples.length; i++) {
    update(c, i);
    const next = Math.round(((i + 1) * 1789773) / hz);
    c.clock(next - cycle);
    cycle = next;
    samples[i] = c.sample() * Math.min(1, (samples.length - i) / 882);
    peak = Math.max(peak, Math.abs(samples[i]));
  }
  assert(peak > 0);
  const wav = Buffer.alloc(44 + 2 * samples.length);
  wav.write('RIFF');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(hz, 24);
  wav.writeUInt32LE(hz * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  for (let i = 0; i < samples.length; i++)
    wav.writeInt16LE(Math.round((27000 * samples[i]) / peak), 44 + i * 2);
  writeFileSync(dir + name + '.wav', wav);
}
for (const lane of ['drum', 'bass']) {
  const list = ordered.map(([, t]) => t).filter((t) => t.lane === lane);
  const step = lane === 'drum' ? 22050 : 17640;
  render(lane + '-samples', (step * list.length) / hz, (c, i) => {
    if (i % step) return;
    const t = list[i / step],
      a = lane === 'bass' ? 0x41ca : 0x41ea;
    const rate = [...t.rates].sort((x, y) => y[1] - x[1])[0][0];
    c.write(a, 0xa0 | rate);
    c.write(a + 1, t.page);
    c.write(a + 2, t.len);
  });
}
// Frame-aligned audition. Omit standard MMC5, APU and other NSF devices.
for (const synth of [false, true]) {
  let now = -1,
    active;
  const d = driver(tracks[16].bank, (a, v) => {
    if (a >= 0x41c2 && a <= 0x41ec && (synth || a < 0x41d0 || a >= 0x41e8)) active.write(a, v);
  });
  render(synth ? '17-extra-with-synth' : '17-bass-drums', 15, (c, i) => {
    active = c;
    if (i === 0) {
      d.init();
      for (let f = 0; f < 240; f++) {
        d.play();
        now++;
        c.clock(29780 + (f & 1));
        c.sample();
      }
    }
    const frame = 240 + Math.floor((i * 1789773) / (29780.5 * hz));
    while (now < frame) {
      d.play();
      now++;
    }
  });
}
console.log('DMC assets:', assets.size);
