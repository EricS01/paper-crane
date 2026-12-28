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

test('a custom color travels too, and a broken one falls back', () => {
  const theme = (t) => unpack(pack({ message: 'hi', from: '', theme: t })).theme;
  assert.equal(theme('160.45.90'), '160.45.90');
  for (const bad of ['999.45.90', '1.2', '1.2.300', 'red', '1.2.3;x', null, 5]) assert.equal(theme(bad), 'ice');
});

test('odd values are tidied', () => {
  const got = unpack(pack({ message: 'x'.repeat(500), from: 7, theme: 'constructor' }));
  assert.deepEqual([got.message.length, got.from, got.theme], [180, '', 'ice']);
});
