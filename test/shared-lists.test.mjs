import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const plain = (x) => JSON.parse(JSON.stringify(x));
function load(path, deps = {}) {
  const src = readFileSync(new URL(path, import.meta.url), 'utf8');
  const exports = {};
  const js = ts.transpileModule(src, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
  runInNewContext(js, {exports, require: (n) => deps[n] ?? assert.fail(`needs ${n}`)});
  return exports;
}
const shared = load('../src/core/shared-lists.ts');
const display = (s) => (s === 'WETH' ? 'ETH' : s);

/** The store, over a phone's storage and the wallets on it. `at`: the address of each entry; `account`: whose it is, else its own. */
function phone(saved, at, activeIndex = 0, account = {}) {
  const disk = new Map(Object.entries(saved));
  const make = (init) => {
    let state;
    const subs = [];
    const get = () => state;
    const set = (p) => {
      const prev = state;
      state = {...state, ...(typeof p === 'function' ? p(state) : p)};
      subs.forEach((f) => f(state, prev));
    };
    state = init(set, get);
    return Object.assign((pick) => pick(state), {getState: get, setState: set, subscribe: (f) => subs.push(f)});
  };
  const useVaults = make(() => ({activeIndex, vaults: Object.keys(at).map((i) => ({index: Number(i)}))}));
  const key = (i) => at[i] ?? `v${i}`;
  const assets = (...l) => l.map((symbol) => ({symbol}));
  const mod = load('../src/core/favorites-store.ts', {
    zustand: {create: make},
    'react-native-mmkv': {
      MMKV: class {
        getString = (k) => (typeof disk.get(k) === 'string' ? disk.get(k) : undefined);
        getBoolean = (k) => disk.get(k) === true;
        contains = (k) => disk.has(k);
        set = (k, v) => disk.set(k, v);
        delete = (k) => disk.delete(k);
        getAllKeys = () => [...disk.keys()];
      },
    },
    '@/core/assets': {ASSETS: {mainnet: assets('USDC', 'USDT', 'WETH', 'WBTC', 'NVDA'), base: assets('USDC', 'WETH', 'cbBTC', 'NVDA'), bsc: assets('USDC', 'ETH', 'BTCB')}},
    '@/core/vault-store': {useVaults, walletKeyOf: key, sameWalletAs: (i) => Object.keys(at).filter((x) => key(x) === key(i)).map((x) => ({index: Number(x)}))},
    '@/core/wallet-groups': {groupOf: (v) => account[v.index] ?? `one:${key(v.index)}`},
    '@/core/format': {displaySymbol: display},
    '@/core/shared-lists': shared,
  });
  return {disk, useVaults, mod, lists: () => plain(mod.useFavorites.getState().lists), store: () => mod.useFavorites.getState()};
}
const list = (id, name, symbols, o = {}) => ({id, name, symbols, ...o});

test('lists of one name become one, the Stocks lists too; the others all stay', () => {
  const p = phone(
    {
      'lists:mainnet:v0': JSON.stringify([list('default', '', ['USDC', 'USDT', 'WETH', 'WBTC']), list('a', 'Majors', ['WETH', 'WBTC']), list('s', '', ['NVDA'], {preset: 'stocks'}), list('x', '', ['UNI'])]),
      'lists:bsc:v0': JSON.stringify([list('default', '', ['USDC', 'BTCB']), list('b', 'majors ', ['ETH', 'BTCB']), list('t', '', ['NVDA', 'MU'], {preset: 'stocks'}), list('x', '', ['CAKE'])]),
    },
    {0: '0xaa'},
  );
  assert.deepEqual(
    p.lists().slice(1).map((l) => [l.id, l.name, l.symbols]),
    [['a', 'Majors', ['WETH', 'WBTC', 'BTCB']], ['s', '', ['NVDA', 'MU']], ['x', '', ['UNI']], ['x-2', '', ['CAKE']]],
  );
  assert.ok(p.disk.has('lists:mainnet:v0'), 'the old lists are left on the phone');
});

test('a default taken off on a network that has it stays off; one a network never had does not count', () => {
  const p = phone({'lists:mainnet:v0': JSON.stringify([list('default', '', ['USDC', 'WETH', 'WBTC', 'UNI'])])}, {0: '0xaa'});
  const on = p.lists()[0].symbols;
  assert.equal(on.includes('USDT'), false);
  assert.ok(on.includes('cbBTC') && on.includes('BTCB') && on.includes('UNI'));
});

test('one wallet has one set, whichever entry a network puts in front; another wallet has its own', () => {
  const p = phone(
    {
      'lists:mainnet:v0': JSON.stringify([list('default', '', ['USDC']), list('a', 'Mine', ['WETH'])]),
      'lists:base:v3': JSON.stringify([list('default', '', ['USDC']), list('b', 'Theirs', ['NVDA'])]),
    },
    {0: '0xaa', 3: '0xaa', 5: '0xbb'},
  );
  const names = () => p.lists().map((l) => l.name);
  assert.deepEqual(names(), ['', 'Mine', 'Theirs']);
  p.store().rename('a', 'Renamed');
  p.useVaults.setState({activeIndex: 3});
  assert.deepEqual(names(), ['', 'Renamed', 'Theirs']);
  p.useVaults.setState({activeIndex: 5});
  assert.deepEqual(names(), ['']);
  p.useVaults.setState({activeIndex: 0});
  assert.deepEqual(names(), ['', 'Renamed', 'Theirs']);
});

test('ETH is one asset whatever a network calls it: ticked as WETH, unticked as ETH', () => {
  const p = phone({}, {0: '0xaa'});
  p.store().add('Mine');
  p.store().toggle('WETH');
  assert.ok(p.mod.listHas(p.store().lists[1], 'ETH', false));
  p.store().toggle('ETH');
  assert.deepEqual(p.lists()[1].symbols, []);
});

test('Stocks: made once, added to only where none of it trades, never put back once deleted', () => {
  const p = phone({}, {0: '0xaa'});
  p.store().seedStocks('mainnet', ['NVDA', 'AAPL']);
  p.store().seedStocks('base', ['NVDA', 'TSLA']);
  assert.deepEqual(p.lists()[1].symbols, ['NVDA', 'AAPL']);
  p.store().seedStocks('bsc', ['MU']);
  assert.deepEqual(p.lists()[1].symbols, ['NVDA', 'AAPL', 'MU']);
  p.store().remove(p.lists()[1].id);

  const q = phone({'seeded:stocks2:mainnet:v0': true, 'lists:mainnet:v0': JSON.stringify([list('default', '', ['USDC'])])}, {0: '0xaa'});
  q.store().seedStocks('base', ['NVDA']);
  assert.equal(q.lists().length, 1);
});

test('watch lists moved: Assets stays first, and an unnamed list keeps the name it read as', () => {
  const p = phone({'lists:mainnet:v0': JSON.stringify([list('default', '', ['USDC']), list('a', '', ['WETH']), list('s', '', ['NVDA'], {preset: 'stocks'}), list('b', 'DeFi', ['WBTC'])])}, {0: '0xaa'});
  p.store().arrange(['b', 's', 'a'], {b: 'DeFi', s: 'Stocks', a: 'Watch list #1'});
  assert.deepEqual(p.lists().map((l) => [l.id, l.name]), [['default', ''], ['b', 'DeFi'], ['s', ''], ['a', 'Watch list #1']]);
});

test('a drag of the assets on show keeps the ones not on show behind the one they followed', () => {
  const p = phone({}, {0: '0xaa'});
  assert.deepEqual(plain(p.mod.withHidden(['WBTC', 'UNI', 'AAVE'], ['WBTC', 'UNI', 'AAVE'], ['AAVE', 'WBTC'])), ['AAVE', 'WBTC', 'UNI']);
});

test('an account has one set of lists: its wallets\u2019 from before put together, the same whichever is in front', () => {
  const at = {0: '0xaa', 1: '0xbb', 2: '0xcc'};
  const p = phone(
    {
      'all:0xaa': JSON.stringify({lists: [list('default', '', ['USDC']), list('a', 'DeFi', ['AAVE']), list('s', '', ['NVDA'], {preset: 'stocks'})], order: {}}),
      'all:0xbb': JSON.stringify({lists: [list('default', '', ['USDC']), list('a', 'defi', ['UNI']), list('b', 'Majors', ['WBTC'])], order: {}}),
      'all:0xcc': JSON.stringify({lists: [list('default', '', ['USDC']), list('c', 'Other', ['WETH'])], order: {}}),
      'all:seeded:mainnet:0xbb': true,
    },
    at,
    0,
    {0: 'main', 1: 'main', 2: 'second'},
  );
  const own = () => p.lists().slice(1).map((l) => [l.name, l.symbols]);
  const mine = [['DeFi', ['AAVE', 'UNI']], ['', ['NVDA']], ['Majors', ['WBTC']]];
  assert.deepEqual(own(), mine);
  p.useVaults.setState({activeIndex: 1});
  assert.deepEqual(own(), mine);
  // So Home shows the Watch list; for Stocks alone too, not for Assets or an empty one.
  assert.equal(p.mod.hasWatchList(p.store().lists), true);
  assert.equal(p.mod.hasWatchList([list('default', '', ['USDC']), list('s', '', ['NVDA'], {preset: 'stocks'})]), true);
  assert.equal(p.mod.hasWatchList([list('default', '', ['USDC']), list('e', 'Empty', [])]), false);
  p.store().rename('b', 'Big');
  p.useVaults.setState({activeIndex: 2});
  assert.deepEqual(own(), [['Other', ['WETH']]]);
  assert.deepEqual(plain(p.mod.storedLists('main').map((l) => l.name)), ['', 'DeFi', '', 'Big']);
  p.useVaults.setState({activeIndex: 0});
  assert.equal(own()[2][0], 'Big');
  // Offered to one of its wallets before: deleted since, it is not put back.
  p.store().remove('s');
  p.store().seedStocks('mainnet', ['NVDA']);
  assert.equal(own().length, 2);
  p.mod.keepListsOf(['main']);
  assert.deepEqual([p.disk.has('account:main'), p.disk.has('account:second'), p.disk.has('all:0xcc')], [true, false, true]);
});
