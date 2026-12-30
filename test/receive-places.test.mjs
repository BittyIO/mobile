import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/core/receive-places.ts', import.meta.url), 'utf8');
const mod = {};
runInNewContext(ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, {exports: mod});
const NETS = ['mainnet', 'base', 'bsc'];
const places = (entry, addressOf, given = () => false) => [...mod.receivePlaces(entry, NETS, addressOf, given)].map((p) => `${p.network}:${p.address}`);

test('a wallet of its own key is offered on every network', () => {
  assert.deepEqual(places({}, () => '0xa'), ['mainnet:0xa', 'base:0xa', 'bsc:0xa']);
});

test('a received one only where it was received, also when that network is not listed', () => {
  assert.deepEqual(places({vault: '0xb', network: 'base'}, (e, n) => (n === e.network ? e.vault : null)), ['base:0xb']);
  assert.deepEqual(places({vault: '0xb', network: 'arbitrum'}, () => null), ['arbitrum:0xb']);
});

test('not where it was handed to someone else; one only looked at stays', () => {
  const given = (n) => n === 'base';
  assert.deepEqual(places({}, () => '0xa', given), ['mainnet:0xa', 'bsc:0xa']);
  assert.equal(places({watch: true}, () => '0xa', given).length, 3);
  assert.equal(places({}, () => '0xa', () => true).length, 3);
});

test('the address copied is the one Receive starts on; on Tron, its own', () => {
  const at = (e, n) => (n === 'tron' ? '0xt' : '0xa');
  assert.equal(mod.copyPlace({}, NETS, 'base', at, () => false), '0xa');
  assert.equal(mod.copyPlace({}, ['mainnet', 'tron'], 'tron', at, () => false), '0xt');
  assert.equal(mod.copyPlace({}, ['mainnet', 'tron'], 'mainnet', at, () => false), '0xa');
  // Received on one network only: its own address, whichever network is in front.
  assert.equal(mod.copyPlace({vault: '0xb', network: 'base'}, NETS, 'mainnet', (e, n) => (n === e.network ? e.vault : null), () => false), '0xb');
  assert.equal(mod.copyPlace({}, NETS, 'mainnet', () => null, () => false), null);
});
