import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('./croatianMinutes.ts', import.meta.url), 'utf8');
const exports = {};
runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { exports });
const { croatianMinutes } = exports;

test('Croatian minute forms for reading departures aloud', () => {
  assert.equal(croatianMinutes(1), '1 minutu');
  assert.equal(croatianMinutes(3), '3 minute');
  assert.equal(croatianMinutes(5), '5 minuta');
  assert.equal(croatianMinutes(11), '11 minuta');
  assert.equal(croatianMinutes(12), '12 minuta');
  assert.equal(croatianMinutes(21), '21 minutu');
  assert.equal(croatianMinutes(24), '24 minute');
});
