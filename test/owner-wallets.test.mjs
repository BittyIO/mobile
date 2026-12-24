import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/vault/owner-wallets-rule.ts', import.meta.url), 'utf8');
const mod = {};
runInNewContext(ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, {exports: mod});
const run = (...a) => JSON.parse(JSON.stringify(mod.walletsToTuck(...a)));

const vaults = [
  {index: 0, owner: '0xPhrase'},
  {index: 1, owner: '0xKey', signer: '0xKey', imported: true},
  {index: 2, owner: '0xSafe', safe: '0xSafe', signer: '0xKey', imported: true},
  {index: 3, owner: '0xKey', signer: '0xKey', imported: true, vault: '0xReceived'},
  {index: 4, owner: '0xOther', signer: '0xOther', imported: true},
];

test('an owner key’s own wallet goes, and nothing else', () => {
  assert.deepEqual(run(vaults, '0xkey', [vaults[2]], []), {hide: [1], pairs: ['0xkey:0xsafe']});
});

test('a key that owns no multisig keeps its wallet', () => {
  assert.deepEqual(run(vaults, '0xOther', [], []), {hide: [], pairs: []});
});

test('a wallet restored by the user is left alone, until another multisig', () => {
  assert.deepEqual(run(vaults, '0xKey', [vaults[2]], ['0xkey:0xsafe']), {hide: [], pairs: []});
  assert.deepEqual(run(vaults, '0xKey', [vaults[2], {safe: '0xNew'}], ['0xkey:0xsafe']), {hide: [1], pairs: ['0xkey:0xnew']});
});
