import test from 'node:test';
import assert from 'node:assert/strict';
import {heldPair, quoteFor, tradePlace} from '../src/vault/quote-for.ts';

const catalog = [{symbol: 'USDC', kind: 'stable'}, {symbol: 'USDT', kind: 'stable'}, {symbol: 'USDG', kind: 'stable'}, {symbol: 'WETH', kind: 'crypto'}];
const q = (symbol, ...free) => quoteFor(symbol, catalog, (s) => free.includes(s));

test('an asset trades against a stablecoin there is some of', () => {
  assert.equal(q('WETH', 'USDC', 'USDT'), 'USDT');
  assert.equal(q('WETH', 'USDC', 'USDG'), 'USDC');
  assert.equal(q('WETH', 'USDG'), 'USDG');
  assert.equal(q('WETH'), 'USDC');
  assert.equal(q('USDC'), 'USDT');
  assert.equal(quoteFor('USDC', [catalog[0]], () => true), null);
});

test('a watched asset opens where it is held, else where there is money for it, else in front', () => {
  const on = ['mainnet', 'base'].map((network) => ({network, asset: {symbol: 'WETH'}}));
  const place = (held, more = {}) => {
    const p = tradePlace(on, {wallets: [1, 2], held, catalogOf: () => catalog, front: 'base', ...more});
    return p && [p.wallet, p.part.network, p.quote];
  };
  const row = (wallet, network, symbol, usd, more) => ({wallet, network, symbol, usd, free: usd, ...more});
  assert.deepEqual(place([]), [1, 'base', 'USDC']);
  assert.deepEqual(place([row(1, 'base', 'USDC', 900), row(2, 'mainnet', 'WETH', 5)]), [2, 'mainnet', 'USDC']);
  assert.deepEqual(place([row(2, 'mainnet', 'USDT', 5)]), [2, 'mainnet', 'USDT']);
  // Only looked at: not a place to trade it from.
  assert.deepEqual(place([row(2, 'mainnet', 'WETH', 5, {viewOnly: true})]), [1, 'base', 'USDC']);
  assert.deepEqual(place([row(2, 'mainnet', 'WETH', 5)], {chosen: 'base'}), [1, 'base', 'USDC']);
  // The most of it on all networks together; on the one chosen, only what is there.
  const spread = [row(1, 'base', 'WETH', 10), row(2, 'base', 'WETH', 6), row(2, 'mainnet', 'WETH', 7)];
  assert.deepEqual(place(spread), [2, 'mainnet', 'USDC']);
  assert.deepEqual(place(spread, {chosen: 'base'}), [1, 'base', 'USDC']);
  assert.equal(place([], {catalogOf: () => []}), null);
  assert.equal(place([], {wallets: []}), null);
});

test('the first pair is what is held the most of, by value, over all the accounts', () => {
  const list = [{symbol: 'WETH', kind: 'crypto'}, {symbol: 'WBTC', kind: 'crypto'}, {symbol: 'USDC', kind: 'stable'}, {symbol: 'USDT', kind: 'stable'}];
  const h = (symbol, usd) => ({symbol, usd});
  assert.deepEqual(heldPair([h('WETH', 50), h('WBTC', 80), h('USDC', 5), h('USDT', 9)], list), {base: 'WBTC', quote: 'USDT'});
  // Two accounts' WETH together are more than the one WBTC.
  assert.deepEqual(heldPair([h('WETH', 50), h('WBTC', 80), h('WETH', 40)], list), {base: 'WETH', quote: null});
  // Unpriced, worth nothing, or not on the network's list: not picked.
  assert.deepEqual(heldPair([h('WETH', null), h('WBTC', 0), h('PEPE', 900), h('USDC', 1)], list), {base: null, quote: 'USDC'});
  assert.deepEqual(heldPair([], list), {base: null, quote: null});
});
