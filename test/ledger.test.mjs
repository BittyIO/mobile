import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
require('reflect-metadata');
const viem = require('viem');
const {privateKeyToAccount, sign} = require('viem/accounts');
const source = readFileSync(new URL('../src/wallet/ledger.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
const mod = {};
const load = (id) => (id === 'react-native' ? {Platform: {OS: 'ios'}} : require(id));
runInNewContext(compiled, {exports: mod, require: load, Error, Promise, Uint8Array});

const KEY = `0x${'11'.repeat(32)}`;
const OTHER = `0x${'22'.repeat(32)}`;
const me = privateKeyToAccount(KEY);
const action = (...states) => ({observable: {subscribe: (o) => { states.forEach((s) => o.next(s)); o.complete(); }}});
// Signs as the Ethereum app does, but gives a `v` that must not be relied on.
const device = (key, seen = {}) => {
  const done = async (hash) => { const {r, s} = await sign({hash, privateKey: key}); return {r, s, v: 99}; };
  const later = (p) => ({observable: {subscribe: (o) => { o.next({status: 'pending', intermediateValue: {step: 'x', requiredUserInteraction: 'sign-transaction'}}); p.then((output) => o.next({status: 'completed', output})); }}});
  return {
    signTransaction: (path, bytes) => { seen.path = path; return later(done(viem.keccak256(bytes))); },
    signTypedData: (path, td) => {
      seen.td = td;
      const {EIP712Domain, ...types} = td.types;
      return later(done(viem.hashTypedData({...td, types})));
    },
  };
};
const tx = {type: 'eip1559', chainId: 11155111, nonce: 3, to: me.address, value: 5n, gas: 21000n, maxFeePerGas: 10n, maxPriorityFeePerGas: 1n, data: '0x'};
const order = {
  domain: {name: 'Gnosis Protocol', version: 'v2', chainId: 1, verifyingContract: '0x9008D19f58AAbD9eD0D60971565AA8510560ab41'},
  types: {Order: [{name: 'sellAmount', type: 'uint256'}, {name: 'kind', type: 'string'}]},
  primaryType: 'Order',
  message: {sellAmount: 10n ** 24n, kind: 'sell'},
};

test('a transaction signed on the device is the one the key itself would sign', async () => {
  for (let nonce = 0; nonce < 6; nonce++) {
    const a = mod.ledgerAccount({sessionId: 's', address: me.address, path: mod.ledgerPath(0), signer: device(KEY)});
    assert.equal(await a.signTransaction({...tx, nonce}), await me.signTransaction({...tx, nonce}));
  }
});

test('typed data signed on the device matches, and the caller’s types are left alone', async () => {
  const seen = {};
  const a = mod.ledgerAccount({sessionId: 's', address: me.address, path: mod.ledgerPath(0), signer: device(KEY, seen)});
  assert.equal(await a.signTypedData(order), await me.signTypedData(order));
  assert.equal('EIP712Domain' in order.types, false);
  assert.equal(seen.td.types.EIP712Domain.length, 4);
});

test('another Ledger’s signature is refused', async () => {
  const a = mod.ledgerAccount({sessionId: 's', address: me.address, path: mod.ledgerPath(0), signer: device(OTHER)});
  await assert.rejects(a.signTransaction(tx), (e) => e.tag === 'WrongDevice');
  await assert.rejects(a.signTypedData(order), (e) => e.tag === 'WrongDevice');
});

test('a refusal on the device keeps its code, and an action that just ends is an error', async () => {
  await assert.rejects(mod.runAction(action({status: 'error', error: {_tag: 'EthAppCommandError', errorCode: '6985', message: 'Refused'}})), (e) => e.code === '6985' && e.tag === 'EthAppCommandError');
  await assert.rejects(mod.runAction(action({status: 'pending'})), (e) => e.tag === 'NoAnswer');
});

test('Ledger’s own parser reads the CoW order as it is handed over', async () => {
  const seen = {};
  await mod.ledgerAccount({sessionId: 's', address: me.address, path: mod.ledgerPath(0), signer: device(KEY, seen)}).signTypedData(order);
  const {DefaultTypedDataParserService} = require('../node_modules/@ledgerhq/device-signer-kit-ethereum/lib/cjs/internal/typed-data/service/DefaultTypedDataParserService.js');
  assert.equal(new DefaultTypedDataParserService().parse(seen.td).isRight(), true);
});
