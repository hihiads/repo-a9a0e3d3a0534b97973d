import assert from 'node:assert/strict';
import test from 'node:test';
import { countNewDevice, dailyIpKey, isAutomatedAgent, networkFull, recentZagrebDays, visitorPlatform } from './activity.js';

test('deduplicates IP representations within a day and rotates the key across days', () => {
  const key = (ip, day = '2026-11-29') => dailyIpKey(day, ip, 'test-secret');
  assert.equal(key('192.0.2.1'), key('::ffff:c000:201'));
  assert.equal(key('2001:db8::1'), key('2001:0DB8:0:0:0:0:0:1'));
  assert.notEqual(key('192.0.2.1'), key('192.0.2.2'));
  assert.notEqual(key('192.0.2.1'), key('192.0.2.1', '2026-11-30'));
  assert.equal(key('192.0.2.1, 192.0.2.2'), null);
});

test('counts IPv6 addresses by /64 prefix so rotating addresses cannot create unlimited records', () => {
  const key = ip => dailyIpKey('2026-11-29', ip, 'test-secret');
  assert.equal(key('2001:db8:1:2::1'), key('2001:db8:1:2:aaaa:bbbb:cccc:dddd'));
  assert.equal(key('2001:db8:1:2:0:0:0:1'), key('2001:DB8:1:2::ffff'));
  assert.notEqual(key('2001:db8:1:2::1'), key('2001:db8:1:3::1'));
  assert.notEqual(key('2001:db8:1:2::1'), key('2001:db9:1:2::1'));
  assert.equal(key('2001:db8::1'), key('2001:db8::1:0:0:1'));
  assert.notEqual(key('192.0.2.1'), key('192.0.2.2'));
  assert.ok(key('::1'));
  assert.ok(key('fe80::1'));
});

test('uses Zagreb calendar days when daylight saving time changes', () => {
  assert.deepEqual(recentZagrebDays(new Date('2026-03-29T22:00:00Z'), 3), ['2026-03-30', '2026-03-29', '2026-03-28']);
  assert.deepEqual(recentZagrebDays(new Date('2026-10-25T22:59:59Z'), 2), ['2026-10-25', '2026-10-24']);
});

test('phones behind one carrier IP count separately, the same browser counts once', () => {
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1';
  const android = 'Mozilla/5.0 (Linux; Android 15; SM-S921B) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36';
  const key = agent => dailyIpKey('2026-12-20', '89.164.1.1', 'test-secret', agent);
  assert.notEqual(key(iphone), key(android));
  assert.equal(key(iphone), key(iphone));
  assert.equal(visitorPlatform(iphone, false), 'mobile');
  assert.equal(visitorPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0', false), 'desktop');
  assert.equal(visitorPlatform(android, true), 'app');
});

test('search engines, link previews and automation are not visitors', () => {
  for (const agent of ['', 'Mozilla/5.0 (compatible; Googlebot/2.1)', 'Mozilla/5.0 HeadlessChrome/131.0', 'facebookexternalhit/1.1', 'curl/8.5.0', 'python-requests/2.32', 'GPTBot/1.2']) {
    assert.equal(isAutomatedAgent(agent), true, agent);
  }
  assert.equal(isAutomatedAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Safari/604.1'), false);
});

test('one network can add only a limited number of devices a day, whatever browser names it invents', () => {
  for (let i = 0; i < 300; i++) { assert.equal(networkFull('2026-12-27', '192.0.2.9'), false); countNewDevice('2026-12-27', '192.0.2.9'); }
  assert.equal(networkFull('2026-12-27', '::ffff:192.0.2.9'), true);
  assert.equal(networkFull('2026-12-27', '192.0.2.10'), false);
  assert.equal(networkFull('2026-12-28', '192.0.2.9'), false);
});
