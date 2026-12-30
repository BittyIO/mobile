import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const plain = (x) => JSON.parse(JSON.stringify(x));
/** The store over what the phone kept. */
function phone(kept) {
  const disk = new Map(kept === undefined ? [] : [['wallets.order', kept]]);
  const create = (make) => {
    let state;
    const get = () => state;
    const set = (next) => (state = {...state, ...next});
    state = make(set, get);
    return {getState: get, setState: set};
  };
  const deps = {zustand: {create}, '@/core/prefs': {getPref: (k) => disk.get(k), setPref: (k, v) => disk.set(k, v)}};
  const js = ts.transpileModule(readFileSync(new URL('../src/core/wallet-order.ts', import.meta.url), 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
  const exports = {};
  runInNewContext(js, {exports, require: (n) => deps[n] ?? assert.fail(`needs ${n}`)});
  return {...exports, saved: () => JSON.parse(disk.get('wallets.order') ?? '[]'), order: () => plain(exports.useWalletOrder.getState().order)};
}

test('Wallets nobody moved stay as they come', () => {
  const p = phone();
  assert.deepEqual(plain(p.inOrder(['main', 'b', '0x1'], p.order())), ['main', 'b', '0x1']);
});

test('A moved order is kept, a new wallet comes last, and one gone leaves no gap', () => {
  const p = phone();
  p.useWalletOrder.getState().set(['0x1', 'main', 'b']);
  assert.deepEqual(p.saved(), ['0x1', 'main', 'b']);
  assert.deepEqual(plain(p.inOrder(['main', 'b', 'c', '0x1'], p.order())), ['0x1', 'main', 'b', 'c']);
  assert.deepEqual(plain(p.inOrder(['main', 'b'], p.order())), ['main', 'b']);
});

test('One not on show when others are moved is still known; a deleted one is forgotten', () => {
  const p = phone('["a","hidden","b"]');
  p.useWalletOrder.getState().set(['b', 'a']);
  assert.deepEqual(p.saved(), ['b', 'a', 'hidden']);
  p.keepOrderOf(['a', 'b']);
  assert.deepEqual(p.saved(), ['b', 'a']);
});

test('What cannot be read is no order, and an id twice is one wallet', () => {
  for (const bad of ['', 'null', '{', '{"a":1}', '[1,null]']) assert.deepEqual(phone(bad).order(), []);
  const p = phone('["b","b","a"]');
  assert.deepEqual(plain(p.inOrder(['a', 'b'], p.order())), ['b', 'a']);
});

test('Moving the others leaves the wallet in front where it was', () => {
  const {backIn} = phone();
  assert.deepEqual(plain(backIn(['d', 'a', 'c'], ['a', 'b', 'c', 'd'])), ['d', 'b', 'a', 'c']);
  assert.deepEqual(plain(backIn(['c', 'b'], ['a', 'b', 'c'])), ['a', 'c', 'b']);
  assert.deepEqual(plain(backIn(['b', 'a'], ['a', 'b', 'c'])), ['b', 'a', 'c']);
});
