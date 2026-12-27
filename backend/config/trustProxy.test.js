import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { test } from 'node:test';
import express from 'express';
import { createTrustProxy, isCloudflareAddress } from './trustProxy.js';

test('recognises Cloudflare edge addresses and nothing else', () => {
  for (const address of ['172.70.1.1', '162.159.200.5', '104.16.0.1', '104.27.1.1', '173.245.48.1', '::ffff:172.71.3.4', '2606:4700::1', '2a06:98c0::1']) {
    assert.equal(isCloudflareAddress(address), true, address);
  }
  for (const address of ['198.51.100.7', '203.0.113.9', '8.8.8.8', '104.32.0.1', '172.63.255.255', '10.0.0.1', '2001:db8::1', '2a06:98c0:3600::103', 'not-an-ip', '', undefined]) {
    assert.equal(isCloudflareAddress(address), false, String(address));
  }
});

async function clientIp(trustProxy, forwardedFor) {
  const app = express();
  app.set('trust proxy', trustProxy);
  app.get('/ip', (req, res) => res.send(req.ip));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    return await new Promise((resolve, reject) => {
      request({ hostname: '127.0.0.1', port: server.address().port, path: '/ip', headers: forwardedFor ? { 'X-Forwarded-For': forwardedFor } : {} }, res => {
        let body = '';
        res.on('data', chunk => { body += chunk; });
        res.on('end', () => resolve(body));
      }).on('error', reject).end();
    });
  } finally { server.close(); }
}

test('behind Render and Cloudflare the client address is used, not the Cloudflare edge address', async () => {
  const trust = createTrustProxy(1);
  assert.equal(await clientIp(trust, '198.51.100.7, 172.70.1.1'), '198.51.100.7');
  assert.equal(await clientIp(trust, '198.51.100.7, 162.158.9.9'), '198.51.100.7');
  assert.equal(await clientIp(trust, '2001:db8::5, 2606:4700::7'), '2001:db8::5');
});

test('different edge addresses do not split one client into several rate-limit buckets', async () => {
  const trust = createTrustProxy(1);
  const ips = await Promise.all(['172.70.1.1', '172.71.2.2', '162.158.3.3'].map(edge => clientIp(trust, `198.51.100.7, ${edge}`)));
  assert.deepEqual(new Set(ips), new Set(['198.51.100.7']));
});

test('a request that bypasses Cloudflare cannot choose its own address with X-Forwarded-For', async () => {
  const trust = createTrustProxy(1);
  // Render dodaje stvarnu adresu pošiljatelja zdesna; lažni zapis slijeva se ignorira
  assert.equal(await clientIp(trust, '6.6.6.6, 203.0.113.50'), '203.0.113.50');
  assert.equal(await clientIp(trust, '1.1.1.1, 2.2.2.2, 203.0.113.50'), '203.0.113.50');
});

test('without a proxy the header is ignored, and Cloudflare handling can be turned off', async () => {
  assert.match(await clientIp(createTrustProxy(0), '198.51.100.7, 172.70.1.1'), /127\.0\.0\.1$/);
  assert.equal(await clientIp(createTrustProxy(1, { cloudflare: false }), '198.51.100.7, 172.70.1.1'), '172.70.1.1');
});
