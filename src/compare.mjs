import { readFileSync } from 'node:fs';
import { music, driver } from './trace.mjs';
import { M666Sequencer } from '../reference/m666_sequencer.js';
import assert from 'node:assert/strict';

const pages = Array.from({ length: 496 }, (_, i) =>
  i < 256 ? null : music.subarray((i - 256) * 16384, (i - 255) * 16384),
);
for (const t of JSON.parse(readFileSync('local/reports/tracks.json'))) {
  const writes = [];
  const seq = new M666Sequencer(pages, (a, v) => writes.push(a * 256 + v));
  const cpu = driver(t.start, (a, v) => writes.push(a * 256 + v));
  cpu.init();
  let compared = 0;
  const loop = [];
  for (let n = 0; n < t.loop[1]; n++) {
    writes.length = 0;
    if (!t.standardMode) {
      seq.tick(t.bank, n * 30000);
      seq.advance(n * 30000 + 29999);
      assert(!seq.fault);
    }
    const count = writes.length;
    cpu.play();
    for (let i = 0; i < count; i++)
      assert.equal(writes[i], writes[count + i], t.title + ' frame ' + n + ' index ' + i);
    compared += count;
    if (n >= t.loop[0]) loop.push(writes.slice(count));
  }
  for (const ref of loop) {
    writes.length = 0;
    cpu.play();
    assert.deepEqual(writes, ref, t.title + ' loop differs');
  }
  console.log(t.id, compared, loop.length);
}
