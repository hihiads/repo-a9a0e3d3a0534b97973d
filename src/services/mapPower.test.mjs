import test from 'node:test';
import assert from 'node:assert/strict';
import { prefers3d } from './mapPower.ts';

const strong = { gpu: 'ANGLE (Qualcomm, Adreno (TM) 740, OpenGL ES 3.2)', memory: 8, cores: 8 };

test('3D opens by itself only on devices that can draw it', () => {
  assert.equal(prefers3d(strong), true);
  assert.equal(prefers3d({ gpu: 'Apple GPU', cores: 4 }), true);
  assert.equal(prefers3d({ ...strong, gpu: 'ANGLE (NVIDIA GeForce RTX 3060)' }), true);
  assert.equal(prefers3d({ ...strong, gpu: 'Mali-G715' }), true);
  for (const gpu of [null, 'Adreno (TM) 610', 'Adreno (TM) 506', 'Mali-G52 MC2', 'Mali-T830', 'PowerVR Rogue GE8320', 'Google SwiftShader', 'ANGLE (Intel, Intel(R) HD Graphics 4000)'])
    assert.equal(prefers3d({ ...strong, gpu }), false, String(gpu));
  for (const limit of [{ memory: 4 }, { cores: 4 }, { saveData: true }, { slowNetwork: true }, { reducedMotion: true }]) assert.equal(prefers3d({ ...strong, ...limit }), false, JSON.stringify(limit));
});
