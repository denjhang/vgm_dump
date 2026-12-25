// Node.js 24+. Only read local files. Never execute code from an input ROM.
import { readFileSync } from 'node:fs';
import { crc32 } from 'node:zlib';
import { M666Sequencer } from '../reference/m666_sequencer.js';

const PAGE = 0x4000;
const builds = {
  '40351EB5': 'Enhanced v0.836',
  '47425E0E': 'Standard v0.836',
  '33D5E5B9': 'EverDrive compact',
};
const hex = (n) => '0x' + n.toString(16).toUpperCase();
const chips = ['VRC6', 'VRC7', 'FDS', 'MMC5', 'N163', '5B', 'VT02+', 'bit7'];
const expansions = (flags) => chips.filter((_, i) => flags & (1 << i));

function findAll(buf, signature) {
  const offsets = [];
  for (let p = buf.indexOf(signature); p >= 0; p = buf.indexOf(signature, p + 1)) {
    offsets.push(p);
    if (offsets.length === 512) break;
  }
  return offsets;
}

function examineNSF(data, p) {
  if (p + 128 > data.length || ![1, 2].includes(data[p + 5]) || !data[p + 6]) return null;
  const ptr = (i) => data.readUInt16LE(p + i);
  return {
    offset: hex(p),
    version: data[p + 5],
    songs: data[p + 6],
    start: data[p + 7],
    load: hex(ptr(8)),
    init: hex(ptr(10)),
    play: hex(ptr(12)),
    chips: expansions(data[p + 123]),
  };
}

function examineNSFe(data, p) {
  let info, payloadBytes;
  for (let pos = p + 4; pos + 8 <= data.length; ) {
    const len = data.readUInt32LE(pos);
    const name = data.toString('latin1', pos + 4, pos + 8);
    pos += 8;
    if (len > data.length - pos) break;
    if (name === 'INFO' && len >= 8) {
      info = { chips: expansions(data[pos + 7]), songs: len >= 9 ? data[pos + 8] : 1 };
    }
    if (name === 'DATA') payloadBytes = len;
    if (name === 'NEND' && !len && info && payloadBytes) {
      return { offset: hex(p), length: pos - p, ...info };
    }
    pos += len;
  }
  return null;
}

function device(a) {
  if (a >= 0x4040 && a <= 0x408a) return 'FDS';
  if (a >= 0x41a0 && a <= 0x41aa) return 'VRC6';
  if (a === 0x41ab) return 'FDS';
  if (a >= 0x41ac && a <= 0x41ae) return 'VRC7';
  if ([0x41b0, 0x41b1, 0x41b2, 0x41b6].includes(a)) return 'N163';
  if (a >= 0x41b3 && a <= 0x41b5) return '5B';
  if (a >= 0x41b8 && a <= 0x41c1) return 'MMC5';
  return 'other_' + hex(a);
}

function checkBank(pages, bank, base, ticks) {
  const writes = {};
  const seq = new M666Sequencer(pages, (a) => {
    const name = device(a);
    writes[name] = (writes[name] ?? 0) + 1;
  });
  const entries = [0x15, 0x14, 0x13].map((i) => seq.target(bank * PAGE + i, 8));
  const fileOffset = (p) => hex(base + 256 * PAGE + p);
  const result = {
    bank,
    header: fileOffset(bank * PAGE),
    lanes765: entries.map(fileOffset),
    writes,
  };
  if (seq.fault || entries.some((p) => !pages[256 + (p >>> 14)])) {
    return { ...result, status: 'pointer out of PRG' };
  }
  for (let i = 0; i < ticks; ++i) {
    const now = i * 30000;
    seq.tick(bank, now);
    seq.advance(now + 29999);
    if (seq.fault) return { ...result, status: 'fault', tick: i };
  }
  return { ...result, status: 'no fault', ticks };
}

export function inspect(data, ticks = 300, extraBank) {
  const crc = crc32(data).toString(16).toUpperCase().padStart(8, '0');
  const report = {
    bytes: data.length,
    crc32: crc,
    releaseByFileCRC: builds[crc] ?? null,
    nsfCandidates: findAll(data, 'NESM\x1a')
      .map((p) => examineNSF(data, p))
      .filter(Boolean),
    nsfeCandidates: findAll(data, 'NSFE')
      .map((p) => examineNSFe(data, p))
      .filter(Boolean),
  };
  if (!data.subarray(0, 4).equals(Buffer.from('NES\x1a'))) {
    if (!report.nsfCandidates.length && !report.nsfeCandidates.length)
      throw Error('No NES, NSF or NSFe header');
    return report;
  }
  if (data.length < 16) throw Error('Truncated NES header');
  const nes2 = (data[7] & 12) === 8;
  const mapper = (data[6] >> 4) | (data[7] & 240) | (nes2 ? (data[8] & 15) << 8 : 0);
  const base = 16 + (data[6] & 4 ? 512 : 0);
  const msb = nes2 ? data[9] & 15 : 0;
  const size =
    msb === 15 ? 2 ** (data[4] >> 2) * (2 * (data[4] & 3) + 1) : ((msb << 8) + data[4]) * PAGE;
  if (base + size > data.length) throw Error('Truncated PRG ROM');
  const prg = data.subarray(base, base + size);
  const markers = findAll(prg, 'MSTREAM1');
  Object.assign(report, {
    nes2,
    mapper,
    prgOffset: hex(base),
    prgBytes: size,
    voicePack: data[14] === 1 && data.toString('latin1', 0x1000000, 0x1000008) === 'RC12IMA1',
    mstreamMarkers: markers.map((p) => hex(base + p)),
  });
  if (mapper !== 666 || size < 496 * PAGE) return report;
  // 6502 absolute accesses. These are disassembly leads, possibly just data.
  const sites = (signature) => findAll(prg, Buffer.from(signature)).map((p) => hex(base + p));
  report.codeCandidates = {
    lda5E_sta4180: sites([0xa9, 0x5e, 0x8d, 0x80, 0x41]),
    sta4180: sites([0x8d, 0x80, 0x41]),
    sta4181: sites([0x8d, 0x81, 0x41]),
    lda4181: sites([0xad, 0x81, 0x41]),
    bit4181: sites([0x2c, 0x81, 0x41]),
  };
  const pages = Array.from({ length: Math.floor(size / PAGE) }, (_, i) =>
    prg.subarray(i * PAGE, (i + 1) * PAGE),
  );
  const banks = new Set(
    markers.filter((p) => p >= 256 * PAGE && p % PAGE === 0).map((p) => p / PAGE - 256),
  );
  if (extraBank !== undefined) banks.add(extraBank);
  report.sequencerProbes = [...banks]
    .filter((b) => b < 256)
    .map((b) => checkBank(pages, b, base, ticks));
  return report;
}

if (import.meta.main) {
  const [path, ticks = '300', bank] = process.argv.slice(2);
  try {
    if (
      !path ||
      !Number.isInteger(+ticks) ||
      +ticks < 1 ||
      +ticks > 3600 ||
      (bank !== undefined && (!Number.isInteger(+bank) || +bank < 0 || +bank > 255))
    ) {
      throw Error(
        'Usage: node probe.mjs <local.nes|local.nsf|local.nsfe> [ticks 1..3600] [bank 0..255]',
      );
    }
    console.log(
      JSON.stringify(
        inspect(readFileSync(path), +ticks, bank === undefined ? undefined : +bank),
        null,
        2,
      ),
    );
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
