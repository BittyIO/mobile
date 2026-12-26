import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, realpathSync} from 'node:fs';
import {createRequire} from 'node:module';
import {erc20Abi, erc4626Abi, multicall3Abi, toFunctionHash, toFunctionSelector, toFunctionSignature} from 'viem';
import {hashSignature} from '../src/core/hash-signature.ts';

test('a kept signature hash is viem’s own, asked once or again', () => {
  for (const item of [...erc20Abi, ...erc4626Abi, ...multicall3Abi].filter((x) => x.type === 'function')) {
    const signature = toFunctionSignature(item);
    const hash = toFunctionHash(item);
    assert.equal(hashSignature(signature), hash);
    assert.equal(hashSignature(signature), hash);
  }
  assert.equal(hashSignature('balanceOf(address)').slice(0, 10), toFunctionSelector('balanceOf(address)'));
});

test('Metro puts ours in place of viem’s, and nothing else', () => {
  const require = createRequire(import.meta.url);
  const {resolver} = require('../metro.config.js');
  const at = (filePath) => resolver.resolveRequest({resolveRequest: () => ({type: 'sourceFile', filePath})}, '', 'ios').filePath;
  for (const kind of ['_esm', '_cjs']) {
    // Still where viem keeps it: an upgrade that moves it fails here rather than turning slow again.
    const own = realpathSync(new URL(`../node_modules/viem/${kind}/utils/hash/hashSignature.js`, import.meta.url));
    assert.match(readFileSync(own, 'utf8'), /hashSignature/);
    assert.match(at(own), /src[\\/]core[\\/]hash-signature\.ts$/);
  }
  assert.equal(at('/x/node_modules/viem/_esm/utils/hash/keccak256.js'), '/x/node_modules/viem/_esm/utils/hash/keccak256.js');
});
