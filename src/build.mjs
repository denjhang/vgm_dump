import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { driver, rom, machine } from './trace.mjs';

// Bank 0 contains the 6502 replay engine and the register dispatch tables.
// $D000 is a 4K event window. $E000-$FFFF remains available for the DMC.
function engine(addresses, loop, flags) {
  const code = Buffer.alloc(4096);
  const labels = {},
    rel = [];
  let pos = 0;
  const emit = (...bytes) => {
    for (const v of bytes) code[pos++] = v;
  };
  const label = (name) => {
    labels[name] = pos;
  };
  const branch = (op, name) => {
    emit(op, 0);
    rel.push([pos - 1, name]);
  };
  const set = (z, v) => emit(0xa9, v, 0x85, z);
  function seek(offset) {
    set(0, offset & 255);
    set(1, 0xd0 + ((offset >> 8) & 15));
    set(2, 1 + (offset >> 12));
    emit(0x8d, 0xfd, 0x5f);
  }
  label('init');
  emit(0xd8); // CLD
  if (flags & 4) emit(0xa9, 0x83, 0x8d, 0x23, 0x40);
  emit(0xa9, 0x8d, 0x8d, 0, 2, 0xa9, 0x60, 0x8d, 3, 2); // STA abs / RTS in RAM
  seek(0);
  label('play');
  emit(0xa0, 0); // LDY #0
  label('next');
  emit(0xb1, 0, 0xaa); // LDA ($00),Y / TAX
  branch(0xf0, 'advance'); // opcode 0 ends the frame
  emit(0xe0, 255);
  branch(0xf0, 'loop');
  emit(0xbd, 0, 0x81, 0x8d, 1, 2, 0xbd, 0, 0x82, 0x8d, 2, 2);
  emit(0xc8, 0xb1, 0, 0x88, 0x20, 0, 2); // read value and perform one absolute write
  label('advance');
  emit(0x18, 0xa5, 0, 0x69, 2, 0x85, 0);
  branch(0x90, 'test');
  emit(0xe6, 1, 0xa5, 1, 0xc9, 0xe0);
  branch(0xd0, 'test');
  set(1, 0xd0);
  emit(0xe6, 2, 0xa5, 2, 0x8d, 0xfd, 0x5f);
  label('test');
  emit(0x8a);
  branch(0xd0, 'next');
  emit(0x60);
  label('loop');
  seek(loop);
  emit(0x4c, labels.next, 0x80);
  for (const [idx, name] of rel) {
    const delta = labels[name] - idx - 1;
    assert(Math.abs(delta) < 128);
    code[idx] = delta & 255;
  }
  assert(pos < 256 && addresses.size < 255);
  for (const [a, i] of addresses) {
    code[256 + i] = a & 255;
    code[512 + i] = a >> 8;
  }
  return { code, play: 0x8000 + labels.play };
}

function make(t) {
  const map = new Map(),
    events = [],
    banks = new Map(),
    patches = [],
    frames = [];
  let flags = 0,
    bankLo = 0,
    bankHi = 0,
    dmcStart = 0,
    dmcLen = 0,
    npage = 0,
    naddr = 0,
    loop;
  function put(a, v) {
    if (!map.has(a)) map.set(a, map.size + 1);
    events.push(map.get(a), v);
  }
  function write(a, v) {
    if (a === 0x411e) bankLo = v;
    if (a === 0x410e) bankHi = v;
    if (a === 0x4012) dmcStart = v;
    if (a === 0x4013) dmcLen = v;
    if (a === 0x4015 && v & 16) {
      const bank = bankLo + 256 * bankHi;
      assert(
        dmcStart >= 128 && dmcStart * 64 + 16 * dmcLen + 1 <= 16384,
        'DMC crosses the mapped window',
      );
      if (!banks.has(bank)) banks.set(bank, Buffer.alloc(8192));
      // Only copy sample bytes referenced by an actual start command.
      const p = (dmcStart - 128) * 64;
      const src = 16 + bank * 8192 + p;
      assert(src + 16 * dmcLen + 1 <= 0x7c0010);
      rom.copy(banks.get(bank), p, src, src + 16 * dmcLen + 1);
      patches.push([events.length, bank]);
      put(0x5ffe, 0);
      put(0x5fff, 0);
    }
    if (a >= 0x4000 && a <= 0x4017) {
      put(a, v);
      return;
    }
    if (t.standardMode) return;
    if (a >= 0x4040 && a <= 0x408a) {
      flags |= 4;
      put(a, v);
    }
    if (a >= 0x41a0 && a <= 0x41a8) {
      const i = a - 0x41a0;
      flags |= 1;
      put(0x9000 + Math.floor(i / 3) * 4096 + (i % 3), v);
    }
    if (a === 0x41b6) npage = v & 128 ? v & 7 : 0;
    if (a === 0x41b0) {
      naddr = v;
      flags |= 16;
      put(0xf800, v);
    }
    if (a === 0x41b1) {
      // ExtWave page 1 in this build holds only the low half of wave RAM.
      if (npage) assert(npage === 1 && (naddr & 127) < 64, 'N163 wave RAM overlap');
      put(0x4800, v);
      if (naddr & 128) naddr = 128 | ((naddr + 1) & 127);
    }
    if (a === 0x41b3 || a === 0x41b4) {
      flags |= 32;
      put(a === 0x41b3 ? 0xc000 : 0xe000, v);
    }
    if (a >= 0x41b8 && a <= 0x41bf) {
      flags |= 8;
      put(a - 0x41b8 + 0x5000, v);
    }
    if (a === 0x41c1) {
      flags |= 8;
      put(0x5015, v);
    }
  }
  const original = driver(t.start, write);
  function end() {
    events.push(0, 0);
    frames.push(events.length);
  }
  original.init();
  end();
  for (let i = 0; i < t.loop[1]; i++) {
    if (i === t.loop[0]) loop = events.length;
    original.play();
    end();
  }
  events.push(255, 0);
  const count = Math.ceil(events.length / 4096);
  assert(1 + count + banks.size * 2 <= 256);
  const index = [...banks.keys()];
  for (const [i, b] of patches) {
    events[i + 1] = 1 + count + index.indexOf(b) * 2;
    events[i + 3] = events[i + 1] + 1;
  }
  const { code, play } = engine(map, loop, flags);
  const data = Buffer.alloc(count * 4096);
  data.set(events);
  const h = Buffer.alloc(128);
  h.write('NESM\x1a');
  h[5] = h[6] = h[7] = 1;
  h.writeUInt16LE(0x8000, 8);
  h.writeUInt16LE(0x8000, 10);
  h.writeUInt16LE(play, 12);
  h.write('SotN - ' + t.title, 14, 31, 'ascii');
  h.write('SotN NES v0.836', 0x4e);
  h.writeUInt16LE(16639, 0x6e);
  h.writeUInt16LE(19997, 0x78);
  h[0x75] = 1;
  h[0x7b] = flags;
  const file = Buffer.concat([h, code, data, ...banks.values()]);
  return { file, map, frames, data, loop };
}

// Independently execute the generated NSF, including every bank transition
// and the jump back to the loop point. Compare the complete register stream.
function verify({ file, map, frames, data, loop }) {
  const regs = [0, ...map.keys()];
  const banks = Buffer.from(file.subarray(112, 120));
  let p = 0;
  const { call, cpu } = machine({
    load(a) {
      return a < 8192
        ? cpu.mem[a & 2047]
        : a >= 32768
          ? file[128 + banks[(a >> 12) - 8] * 4096 + (a & 4095)]
          : 0;
    },
    write(a, v) {
      if (a >= 0x5ff8 && a <= 0x5fff) banks[a - 0x5ff8] = v;
      if (a === 0x5ffd || a === 0x4023) return;
      if (a !== regs[data[p]] || v !== data[p + 1])
        throw Error('Write mismatch at ' + p + ' addr ' + a.toString(16));
      p += 2;
    },
  });
  let peak = 0;
  for (let i = 0; i <= frames.length; i++) {
    if (i === frames.length) p = loop;
    const cycles = call(file.readUInt16LE(i === 0 ? 10 : 12));
    if (i) peak = Math.max(peak, cycles);
    assert.equal(data[p], 0);
    p += 2;
    if (i < frames.length) assert.equal(p, frames[i]);
  }
  return peak;
}

export { engine, make, verify };
if (import.meta.main) {
  const rows = JSON.parse(readFileSync('local/reports/tracks.json'));
  const report = [];
  const playlists = { Expansion: [], '2A03': [] };
  for (const t of rows) {
    const kind = t.standardMode ? '2A03' : 'Expansion';
    const path = 'NSF/' + kind;
    mkdirSync(path, { recursive: true });
    const n = String(t.id).padStart(2, '0');
    const name = n + ' - ' + t.title + '.nsf';
    assert(!/[\\/]/.test(name), 'Invalid track name');
    const out = make(t);
    const peak = verify(out);
    writeFileSync(path + '/' + name, out.file);
    playlists[kind].push(kind + '/' + name);
    report.push([kind, t.id, t.title, t.start, ...t.loop, peak, out.file.length]);
    console.log(kind, n, peak, out.file.length);
  }
  for (const [kind, files] of Object.entries(playlists)) {
    if (files.length) writeFileSync('NSF/' + kind + '.m3u', ['#EXTM3U', ...files, ''].join('\r\n'));
  }
  writeFileSync(
    'NSF/tracks.csv',
    [
      'Edition,ID,Title,SourceBank,LoopStartFrame,LoopEndFrame,PeakPlayCycles,Bytes',
      ...report.map((r) => r.join(',')),
    ].join('\r\n'),
  );
}
