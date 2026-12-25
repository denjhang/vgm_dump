// Obtain only the web emulator modules needed by the analysis tools.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const base = 'https://sotn.thefirstboss.com/2026-12-24_16-20-40/js/';
const modules = [
  ['m666_sequencer.js', '', '69994fa2b6dc28fa307850db39593bdd76476e301a23d72846e577bcbd76aa91'],
  [
    'mmc5_audio.js',
    'm666-voice12b',
    '223fc4280a5f407526bd077ea82f89eddd87a6bad82d5f91757fc89e1f80a5a3',
  ],
  ['fds_audio.js', 'm666-1', '913dd663afe40db6bbccf0b861203f58e7cd700fe7ada065e20f5de291ac5c34'],
  ['n163_audio.js', 'm666-v2', '6afc9ad47eb11b71c43976e7a67230a5bb84b6a90ef9088e32c070754d41b411'],
  ['s5b_audio.js', 'm666-v2', '0e862390db555b170ebae010049b7600d51bab7ebbe1611a00dcf18bddcbdb11'],
  ['vrc6_audio.js', 'smooth1', 'dfc36c5d27e390a61e543bedadf3992fad93fe0741bcc8a3b5ceb3147374e6cc'],
];
for (const dir of ['reference', 'local/roms', 'local/reports']) mkdirSync(dir, { recursive: true });
const sha = (data) => createHash('sha256').update(data).digest('hex');
for (const [name, version, digest] of modules) {
  const path = join('reference', name);
  const cached = existsSync(path);
  const data = cached
    ? readFileSync(path)
    : execFileSync(
        process.platform === 'win32' ? 'curl.exe' : 'curl',
        [
          '--fail',
          '--silent',
          '--show-error',
          '--location',
          '--proto',
          '=https',
          '--max-time',
          '45',
          '--retry',
          '2',
          base + name + (version ? '?v=' + version : ''),
        ],
        { windowsHide: true },
      );
  if (sha(data) !== digest)
    throw Error(
      'SHA-256 mismatch for ' + path + '. Check the v0.836 source. Existing files were kept.',
    );
  if (!cached) writeFileSync(path, data, { flag: 'wx' });
  console.log('Verified', name);
}
