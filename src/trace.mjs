import CPU from '../node_modules/jsnes/src/cpu.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { crc32 } from 'node:zlib';
import assert from 'node:assert/strict';

const romPath = process.env.SOTN_ROM || 'local/roms/SotN-Enhanced-40351EB5.nes';
export const rom = readFileSync(romPath);
assert.equal(
  crc32(rom),
  0x40351eb5,
  'Expected the Enhanced v0.836 ROM (CRC32 40351EB5). Check SOTN_ROM.',
);
export const music = rom.subarray(0x400010, 0x7c0010);
export const tracks = Array.from(rom.subarray(0x88cc - 49, 0x88cc), (bank, i) => ({
  id: i + 1,
  title: rom.toString('ascii', 0x88cc + i * 23, 0x88cc + (i + 1) * 23).trim(),
  bank,
  standard: music[bank * 16384 + 112],
}));

export function machine(mmap) {
  const cpu = new CPU({ mmap, ppu: { advanceDots() {} }, papu: { advanceFrameCounter() {} } });
  cpu.mem.fill(0);
  function call(pc, acc = 0) {
    cpu.REG_PC = pc - 1;
    cpu.REG_ACC = acc;
    cpu.REG_X = cpu.REG_Y = 0;
    cpu.push(255);
    cpu.push(255);
    let cycles = 0;
    while (cpu.REG_PC !== 65535) {
      cycles += cpu.emulate() ?? 6;
      if (cycles > 250000) throw Error('Runaway driver at ' + cpu.REG_PC.toString(16));
    }
    assert.equal(cpu.REG_SP & 255, 255);
    return cycles;
  }
  return { cpu, call };
}

// Execute the cartridge driver's all-CPU fallback ($4180 reads zero).
export function driver(start, write) {
  let bank = start;
  const pages = new Set([bank]),
    samples = new Set();
  let dmc = music[start * 16384 + 38],
    high = music[start * 16384 + 39];
  const { cpu, call } = machine({
    load(a) {
      return a >= 0x8000 && a < 0xc000 ? music[bank * 16384 + a - 0x8000] : 0;
    },
    write(a, v) {
      if (a === 0x4118) {
        bank = v;
        pages.add(v);
        return;
      }
      if (a === 0x411e) dmc = v;
      if (a === 0x410e) high = v;
      if (a === 0x4015 && v & 16) samples.add(dmc + 256 * high);
      write(a, v);
    },
  });
  return {
    cpu,
    pages,
    samples,
    init() {
      bank = start;
      return call(0x8008);
    },
    play() {
      bank = start;
      return call(0x800b);
    },
  };
}

function scan(t, standard, limit) {
  const writes = {},
    extra = new Set(),
    start = standard ? t.standard : t.bank;
  const d = driver(start, (a, v) => {
    const key = a.toString(16);
    writes[key] = (writes[key] || 0) + 1;
    if (a === 0x41b6) extra.add(v);
  });
  d.init();
  let max = 0,
    loop = null;
  const seen = new Map(),
    state = Buffer.from(d.cpu.mem.buffer, 0x200, 0x40);
  for (let frame = 0; frame < limit; frame++) {
    const k = state.toString('latin1');
    if (seen.has(k)) {
      loop = [seen.get(k), frame];
      break;
    }
    seen.set(k, frame);
    max = Math.max(max, d.play());
  }
  return {
    ...t,
    start,
    standardMode: standard,
    loop,
    max,
    pages: [...d.pages],
    samples: [...d.samples],
    extra: [...extra],
    writes,
  };
}
if (import.meta.main) {
  const results = [];
  for (const standard of [false, true])
    for (const t of tracks.slice(0, Number(process.argv[2] || 49))) {
      const row = scan(t, standard, Number(process.argv[3] || 36000));
      if (!row.loop)
        throw Error('Loop not found for ' + t.title + ' within the requested frame limit.');
      console.log(row.id, row.start, row.loop, row.max, row.pages.length, row.samples);
      results.push(row);
    }
  writeFileSync('local/reports/tracks.json', JSON.stringify(results, null, 2));
}
