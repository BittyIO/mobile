import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {createPublicClient, encodeAbiParameters, http, parseAbi} from 'viem';
import {base} from 'viem/chains';

const mod = {};
const source = readFileSync(new URL('../src/core/rates.ts', import.meta.url), 'utf8');
runInNewContext(ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, {exports: mod});
const {contractSaidNo, saveRates, savedRates} = mod;

const abi = parseAbi(['function rate(address) view returns (uint256)']);
const A = '0x1111111111111111111111111111111111111111';
/** Asks a node that answers `reply` for two rates. */
async function ask(reply) {
  const server = createServer((q, r) => {
    let body = '';
    q.on('data', (d) => (body += d)).on('end', () => r.setHeader('content-type', 'application/json').end(JSON.stringify({jsonrpc: '2.0', id: JSON.parse(body).id, ...reply})));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const client = createPublicClient({chain: base, transport: http(`http://127.0.0.1:${server.address().port}`, {retryCount: 0})});
  const read = {address: A, abi, functionName: 'rate', args: [A]};
  try {
    return await client.multicall({contracts: [read, read], allowFailure: true});
  } finally {
    server.close();
  }
}

test('a node that turns a read away says nothing about the asset; the market that reverts does', async () => {
  const busy = await ask({error: {code: -32603, message: 'busy'}});
  assert.deepEqual(busy.map((r) => [r.status, contractSaidNo(r.error)]), [['failure', false], ['failure', false]]);
  const five = encodeAbiParameters([{type: 'uint256'}], [5n]);
  const result = encodeAbiParameters([{type: 'tuple[]', components: [{type: 'bool'}, {type: 'bytes'}]}], [[[true, five], [false, '0x']]]);
  const [good, reverted] = await ask({result});
  assert.equal(good.result, 5n);
  assert.deepEqual([reverted.status, contractSaidNo(reverted.error)], ['failure', true]);
});

test('rates are kept for a day', () => {
  const raw = saveRates({base: {assetApy: new Map([['0xusdc', 3.6]]), protocolApy: new Map([['0xsky', 3.8]])}}, 1000);
  const back = savedRates(raw, 1000 + 3600_000);
  assert.deepEqual([back.base.assetApy.get('0xusdc'), back.base.protocolApy.get('0xsky')], [3.6, 3.8]);
  for (const none of [savedRates(raw, 1000 + 25 * 3600_000), savedRates(undefined, 0), savedRates('{', 0)]) assert.equal(Object.keys(none).length, 0);
});
