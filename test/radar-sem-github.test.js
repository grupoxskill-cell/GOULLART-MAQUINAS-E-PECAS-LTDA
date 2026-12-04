// O Radar atual (lib/whatsapp.js) não depende de links públicos do GitHub, e o fluxo antigo de fotos em branch público foi removido.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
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

test('nenhum workflow baixa foto de anúncio nem grava nas branches antigas do Radar (regra 3)', () => {
  assert.ok(!existsSync('.github/workflows/radar-arte.yml'), 'o workflow antigo do Radar foi removido');
  const achados = readdirSync('.github/workflows')
    .filter((n) => /\.ya?ml$/.test(n))
    .filter((n) => /radar-fila|radar-artes/.test(readFileSync(join('.github/workflows', n), 'utf8')));
  assert.deepEqual(achados, []);
});
