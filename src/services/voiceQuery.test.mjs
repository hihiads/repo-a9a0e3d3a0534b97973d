import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('./voiceQuery.ts', import.meta.url), 'utf8');
const exports = {};
runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { exports, Set });
const { voiceQuery } = exports;

test('spoken questions become a stop or line search', () => {
  assert.equal(voiceQuery('Kad ide šestica s Trga bana Jelačića?'), 'trg ban jelačić');
  assert.equal(voiceQuery('Kad ide 14 do Glavnog kolodvora'), 'glavn kolodvor');
  assert.equal(voiceQuery('gdje je 109'), '109');
  assert.equal(voiceQuery('Kada dolazi tramvaj na Črnomerec'), 'črnomerec');
  assert.equal(voiceQuery('sedamnaestica'), '17');
  assert.equal(voiceQuery('Glavni kolodvor'), 'glavni kolodvor');
});
