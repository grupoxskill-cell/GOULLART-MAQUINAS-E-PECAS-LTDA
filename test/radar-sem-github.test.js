// O Radar atual (lib/whatsapp.js) não depende de links públicos do GitHub, e o fluxo antigo não roda sozinho.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

function arquivos(pasta) {
  return readdirSync(pasta).flatMap((n) => {
    const p = join(pasta, n);
    return statSync(p).isDirectory() ? arquivos(p) : [p];
  });
}

test('código do servidor e do ADM não usa raw.githubusercontent.com', () => {
  const usados = ['server.js', ...arquivos('lib'), ...arquivos('adm'), ...arquivos('scripts')]
    .filter((f) => /\.(m?js|sh|html|css)$/.test(f))
    .filter((f) => readFileSync(f, 'utf8').includes('raw.githubusercontent.com'));
  assert.deepEqual(usados, []);
});

test('workflow antigo do Radar só roda à mão, nunca por push', () => {
  const wf = readFileSync('.github/workflows/radar-arte.yml', 'utf8');
  const on = wf.slice(wf.search(/^on:/m), wf.search(/^permissions:/m));
  assert.match(on, /workflow_dispatch/);
  assert.doesNotMatch(on, /push:|schedule:/);
});
