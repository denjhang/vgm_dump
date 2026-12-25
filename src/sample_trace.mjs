import { driver } from './trace.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
const results = [];
for (const t of JSON.parse(readFileSync('local/reports/tracks.json')).slice(0, 49)) {
  const regs = new Uint8Array(256);
  let frame = -1;
  const d = driver(t.bank, (a, v) => {
    if (a >> 8 !== 0x41) return;
    regs[a & 255] = v;
    if (a !== 0x41cc && a !== 0x41ec) return;
    const bass = a === 0x41cc;
    const r = regs[(a & 255) - 2];
    results.push([
      t.id,
      frame,
      bass ? 'bass' : 'drum',
      regs[(a & 255) - 1],
      v,
      r & 15,
      r >> 4,
      bass ? regs[0xe2] + 256 * regs[0xe3] : 0,
      bass ? regs[0xcd] : 0,
    ]);
  });
  d.init();
  for (frame = 0; frame < t.loop[1]; frame++) d.play();
}
writeFileSync('local/reports/extra.json', JSON.stringify(results));
console.log(results.length);
