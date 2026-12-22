import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('./replayPosition.ts', import.meta.url), 'utf8');
const exports = {};
runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { exports });
const { positionAt } = exports;

test('replay position interpolates between points and hides vehicles off the road', () => {
  const points = [[100, 45.0, 16.0], [160, 45.6, 16.6], [2000, 46, 17]];
  assert.equal(positionAt(points, 50), null, 'before the first point');
  assert.deepEqual(Array.from(positionAt(points, 130), value => Math.round(value * 10) / 10), [45.3, 16.3]);
  assert.deepEqual(Array.from(positionAt(points, 1000)), [45.6, 16.6], 'long gap: stays at the last point');
  assert.equal(positionAt(points, 2700), null, 'more than 10 minutes after the last point');
});
