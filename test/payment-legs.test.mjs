import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const js = ts.transpileModule(readFileSync(new URL('../src/vault/tx-actions.ts', import.meta.url), 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
const m = {};
runInNewContext(js, {exports: m, BigInt, require: () => ({})});

const USDT = '0xdac17f958d2ee523a2206206994597c13d831ec7';
const AUSDT = '0x23878914efe38d27c4d67ab83ed1b93a74d4086a';
const PAYEE = '0xff95a763e59b7a6a689c395e67c0319b495a22ab';
const AAVE = '0x6d1fad2eb6050cab45b425c338e50ca0b499a8f4';
const leg = (direction, assetAddress, counterparty, amount = '1990') => ({direction, assetAddress, counterparty, amount});
// A payment of USDT that sat in Aave, as the feed gives it.
const legs = [leg('out', USDT, PAYEE), leg('in', USDT, AUSDT), leg('out', AUSDT, '0xe1d3483ff05f06cd6d6d0ac2b31e9471a0456d36')];

test('A payment taken out of Earn is only the money sent', () => {
  const send = {name: 'send', args: {recipient: PAYEE, asset: USDT, amount: '1990000000', withdrawProtocols: [AAVE], withdrawAmounts: ['1990000000']}};
  assert.deepEqual([...m.paymentLegs([send], legs)], [legs[0]]);
  assert.deepEqual([...m.paymentLegs([{name: 'updateProtocols', args: {}}, send], legs)], [legs[0]]);
});

test('A batch paid partly out of Earn keeps every asset sent', () => {
  const other = leg('out', '0xA0b8', PAYEE, '5');
  const batch = {name: 'batchSend', args: {recipient: PAYEE, assets: [USDT, '0xa0b8'], amounts: ['1', '2'], withdrawProtocols: [AAVE, ''], withdrawAmounts: ['1', '']}};
  assert.deepEqual([...m.paymentLegs([batch], [...legs, other])], [legs[0], other]);
});

test('Nothing withdrawn, or no payment: the legs stay as they are', () => {
  const plain = {name: 'send', args: {recipient: PAYEE, asset: AUSDT, amount: '1', withdrawProtocols: [], withdrawAmounts: []}};
  assert.equal(m.paymentLegs([plain], legs), legs);
  assert.equal(m.paymentLegs(undefined, legs), legs);
  assert.equal(m.isPayment([plain]), true);
  assert.equal(m.isPayment([{name: 'withdraw', args: {}}]), false);
});
