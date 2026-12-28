// Run with: node --test tests/links.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { pack, unpack } from '../src/app.js';

test('a message survives the trip through a link', () => {
  const gift = { message: 'Te quiero, 愛してる 🎉 "yes" & <b>no</b>', from: 'Zoë', theme: 'rose' };
  const link = pack(gift);
  assert.match(link, /^[\w-]+$/);
  assert.deepEqual(unpack('#' + link), gift);
});

test('broken or empty links open the editor instead', () => {
  for (const bad of ['', '#', '#hello', '#%%%', '#' + pack({ message: '  ', from: '', theme: 'ice' }), '#' + btoa('{"a":1}'), '#' + btoa('[5]')]) assert.equal(unpack(bad), null);
});

test('odd values are tidied', () => {
  const got = unpack(pack({ message: 'x'.repeat(500), from: 7, theme: 'constructor' }));
  assert.deepEqual([got.message.length, got.from, got.theme], [180, '', 'ice']);
});
