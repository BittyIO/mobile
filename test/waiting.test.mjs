import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const mod = {};
const source = readFileSync(new URL('../src/vault/waiting.ts', import.meta.url), 'utf8');
runInNewContext(ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, {exports: mod});
const plain = (x) => JSON.parse(JSON.stringify(x));
const noSafe = Object.assign(new Error('safe-not-found'), {reason: 'safe-not-found'});

/** `all`: the server's answer, or null; `one`: what each network says when asked alone. */
async function read(networks, all, one = {}) {
  const put = {};
  const asked = [];
  const failed = await mod.readWaiting(
    networks,
    {
      all: async () => {
        if (all instanceof Error) throw all;
        return all;
      },
      one: async (n) => {
        asked.push(n);
        if (one[n] instanceof Error) throw one[n];
        return one[n];
      },
    },
    (n, rows) => (put[n] = rows),
  );
  return {put, asked, failed: plain(failed)};
}

test('one answer from the server covers every network', async () => {
  const r = await read(['mainnet', 'base'], {networks: [{network: 'mainnet', messages: []}, {network: 'base', messages: ['a']}]});
  assert.deepEqual(r, {put: {mainnet: [], base: ['a']}, asked: [], failed: []});
});

test('a server without it, or down: each network is asked', async () => {
  for (const all of [null, new Error('offline')]) {
    const r = await read(['mainnet', 'base'], all, {mainnet: [], base: ['a', 'b']});
    assert.deepEqual(r.put, {mainnet: [], base: ['a', 'b']});
    assert.deepEqual(r.asked, ['mainnet', 'base']);
  }
});

test('only the network the server could not read is asked again', async () => {
  const r = await read(['mainnet', 'bsc'], {networks: [{network: 'mainnet', messages: ['a']}], missing: ['bsc']}, {bsc: ['b']});
  assert.deepEqual(r.asked, ['bsc']);
  assert.deepEqual(r.put, {mainnet: ['a'], bsc: ['b']});
});

test('no multisig there is nothing waiting; a failed read says nothing at all', async () => {
  const r = await read(['mainnet', 'bsc'], null, {mainnet: noSafe, bsc: new Error('HTTP 502')});
  assert.deepEqual(plain(r.put), {mainnet: []});
  assert.deepEqual(r.failed, [{network: 'bsc', error: 'HTTP 502'}]);
});

test('the dot is for what this phone has to do, not for what waits on another owner', () => {
  const [me, other] = ['0xAa', '0xBb'];
  const row = {ready: false, signers: [], refusers: []};
  assert.equal(mod.needsThisPhone({...row, signers: [other]}, [me]), true);
  assert.equal(mod.needsThisPhone({...row, signers: ['0xaa']}, [me]), false);
  assert.equal(mod.needsThisPhone({...row, refusers: [me]}, [me]), false);
  // Both keys here, one still to sign.
  assert.equal(mod.needsThisPhone({...row, signers: [me]}, [me, other]), true);
  // Signed by enough: it only needs sending, whoever does.
  assert.equal(mod.needsThisPhone({...row, signers: [me, other], ready: true}, [me]), true);
  // No owner's key here.
  assert.equal(mod.needsThisPhone(row, []), false);
});
