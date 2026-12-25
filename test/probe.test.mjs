import test from 'node:test';
import assert from 'node:assert/strict';
import { inspect } from '../src/probe.mjs';

function fixture(trainer = false) {
  const base = 16 + (trainer ? 512 : 0);
  const data = Buffer.alloc(base + 496 * 16384);
  data.set([78, 69, 83, 26, 240, 0, trainer ? 0xa4 : 0xa0, 0x98, 2, 1]);
  const p = base + 257 * 16384;
  data.write('MSTREAM1', p);
  for (let i = 0; i < 3; i++) {
    data[p + 0x15 - i] = 0x80 + 8 * i;
    data[p + 0x1d - i] = 0x80;
    data[p + 0x25 - i] = 1;
    // One mute write, delay, then a self-loop to the delay.
    data.set([0x80, 0, 0x40, 0x7f, 0x82 + 8 * i, 0, 1], p + 0x80 + 8 * i);
  }
  return { data, p };
}

test('NES 2.0 trainer, bank 1, and three silent writes', () => {
  const { data, p } = fixture(true);
  const r = inspect(data);
  assert.equal(r.mapper, 666);
  assert.equal(r.prgOffset, '0x210');
  assert.deepEqual(r.mstreamMarkers, ['0x' + p.toString(16).toUpperCase()]);
  assert.equal(r.sequencerProbes[0].bank, 1);
  assert.equal(r.sequencerProbes[0].status, 'no fault');
  assert.deepEqual(r.sequencerProbes[0].writes, { VRC6: 3 });
});

test('out-of-range pointer and invalid opcode', () => {
  const { data, p } = fixture();
  data[p + 0x25] = 255;
  assert.equal(inspect(data).sequencerProbes[0].status, 'pointer out of PRG');
  data[p + 0x25] = 1;
  data[p + 0x80] = 0x7e;
  assert.equal(inspect(data).sequencerProbes[0].status, 'fault');
});

test('manual bank without signature and missing ROM bytes', () => {
  const { data, p } = fixture();
  data[p] = 0;
  assert.equal(inspect(data, 1, 1).sequencerProbes[0].status, 'no fault');
  assert.throws(() => inspect(data.subarray(0, 100)), /Truncated PRG/);
});

test('recognize a header without guessing its payload length', () => {
  const data = Buffer.alloc(130);
  data.write('NESM\x1a\x02\x01\x01', 2);
  data[2 + 123] = 0x3f;
  assert.equal(inspect(data).nsfCandidates[0].chips.length, 6);
  assert.throws(() => inspect(data.subarray(0, 100)), /No NES/);
});

test('NSFe requires complete INFO, DATA and NEND', () => {
  const data = Buffer.from(
    'NSFE\x08\0\0\0INFO\0\0\0\0\0\0\0\x01\x01\0\0\0DATA\x60\0\0\0\0NEND',
    'latin1',
  );
  assert.equal(inspect(data).nsfeCandidates[0].length, data.length);
  assert.throws(() => inspect(data.subarray(0, -1)), /No NES/);
});
