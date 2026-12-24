import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const {HDKey, hdKeyToAccount, mnemonicToAccount, privateKeyToAddress} = require('viem/accounts');
const {bytesToHex} = require('viem');
const {mnemonicToSeedSync} = require('@scure/bip39');
const source = readFileSync(new URL('../src/wallet/hd-path.ts', import.meta.url), 'utf8');
const mod = {};
runInNewContext(ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, {exports: mod});

// The public test phrase: nothing of anyone's.
const PHRASE = 'test test test test test test test test test test test junk';
const root = HDKey.fromMasterSeed(mnemonicToSeedSync(PHRASE));
const at = (path) => privateKeyToAddress(bytesToHex(root.derive(path).privateKey));

test('the path shown is where the wallet’s address is', () => {
  for (const i of [0, 1, 7]) assert.equal(at(mod.hdPathOf(i).path), mnemonicToAccount(PHRASE, {accountIndex: i}).address);
  // A one-time key, as wallet/keyring derives it: branch m/44'/60'/i'/1, child k.
  const child = root.derive("m/44'/60'/2'/1").deriveChild(3);
  assert.equal(at(mod.hdPathOf(2, 3).path), privateKeyToAddress(bytesToHex(child.privateKey)));
  assert.notEqual(at(mod.hdPathOf(2, 3).path), hdKeyToAccount(root, {accountIndex: 2}).address);
});

test('named Ledger Live, whose path it is: BIP44 #2 elsewhere is another address', () => {
  const t = (k, v) => `${k} ${v.n}`;
  const bip44 = (n) => mnemonicToAccount(PHRASE, {addressIndex: n - 1}).address;
  assert.equal(mod.hdPathName(mod.hdPathOf(0), t), 'Ledger Live #1');
  assert.equal(mod.hdPathName(mod.hdPathOf(1), t), 'Ledger Live #2');
  assert.notEqual(at(mod.hdPathOf(1).path), bip44(2));
  assert.equal(mod.hdPathName(mod.hdPathOf(0, 4), t), 'mobile.walletdetail.one_time 5');
});
