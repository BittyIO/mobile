import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const nodeRequire = createRequire(import.meta.url);
const SRC = new URL('../src/', import.meta.url);
const A = '0x1111111111111111111111111111111111111111';
const B = '0x2222222222222222222222222222222222222222';
const SAFE = '0x3333333333333333333333333333333333333333';

/** The app's own stores, on a phone whose saved data is `disk`; starting again with the same one is a relaunch. */
function start(disk = {}) {
  class MMKV {
    constructor({id} = {id: 'default'}) {
      this.d = disk[id] ??= {};
    }
    getString(k) { return typeof this.d[k] === 'string' ? this.d[k] : undefined; }
    getBoolean(k) { return typeof this.d[k] === 'boolean' ? this.d[k] : undefined; }
    getNumber(k) { return typeof this.d[k] === 'number' ? this.d[k] : undefined; }
    set(k, v) { this.d[k] = v; }
    delete(k) { delete this.d[k]; }
    getAllKeys() { return Object.keys(this.d); }
    clearAll() { for (const k of Object.keys(this.d)) delete this.d[k]; }
  }
  const loaded = {
    'react-native-mmkv': {MMKV},
    'react-native': {Platform: {OS: 'ios', select: (o) => o.ios ?? o.default}, Appearance: {}, StyleSheet: {create: (x) => x}},
    '@/core/chain': {isTronNetwork: (n) => n.startsWith('tron'), API_BASE: ''},
    '@/core/assets': {},
    '@/i18n': {translate: (_l, k) => k},
    '@/core/predict-vault': {predictVaultAddressOn: (_n, o) => `0xaa${o.slice(4)}`},
    '@/vault/read': {ownerVaultAddress: (o) => `0xaa${o.slice(4)}`},
  };
  const load = (name, from = SRC) => {
    if (loaded[name]) return loaded[name];
    if (!name.startsWith('@/') && !name.startsWith('.')) return nodeRequire(name);
    const base = name.startsWith('@/') ? new URL(name.slice(2), SRC) : new URL(name, from);
    if (loaded[base.href]) return loaded[base.href];
    const url = ['.ts', '.tsx'].map((e) => new URL(base.href + e)).find((u) => existsSync(u));
    const exports = (loaded[base.href] = {});
    const js = ts.transpileModule(readFileSync(url, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true}}).outputText;
    runInNewContext(js, {exports, require: (n) => load(n, url), Intl, console, setTimeout, clearTimeout, fetch: async () => ({ok: false})});
    return exports;
  };
  const get = (m, s) => load(m)[s].getState();
  loaded['@/wallet/store'] = {useWallet: {getState: () => ({selectVault: (i) => get('@/core/vault-store', 'useVaults').select(i)})}};
  load('@/core/wallet-settings-follow');
  return {
    disk,
    groups: load('@/core/wallet-groups'),
    names: () => load('@/core/user-names'),
    widgets: () => load('@/core/home-widgets'),
    find: () => load('@/core/find-account'),
    home: () => load('@/core/home-view'),
    store: () => load('@/core/vault-store'),
    vaults: () => get('@/core/vault-store', 'useVaults'),
    language: () => get('@/core/language-store', 'useLanguage'),
    currency: () => get('@/core/currency-store', 'useCurrency'),
    theme: () => get('@/theme', 'useAppearance'),
    net: () => get('@/core/network-store', 'useNetwork'),
    nodes: () => get('@/core/rpc-store', 'useRpcNodes'),
    general: () => get('@/core/account-mode', 'useGeneralWallet'),
    setTestnets: (on) => load('@/core/network-view').setTestnets(on),
    actOn: (n) => load('@/core/network-view').actOn(n),
    listed: (n) => load('@/core/network-store').isShown(get('@/core/network-store', 'useNetwork').shown, n),
  };
}
/** A phone from before: two wallets, everything set for the whole app. */
const before = () => ({
  'bitty.vaults': {vaults: JSON.stringify([{index: 0, name: '', owner: A}, {index: 1, name: '', owner: B}]), active: 0},
  'bitty.language': {language: 'zh'},
  'bitty.currency': {currency: 'EUR'},
  'bitty.appearance': {appearance: 'light'},
  'bitty.default-account': {kind: 'vault', generalWallet: true},
  'bitty.network': {network: 'mainnet', testnets_off_v1: true, shown: '{"bsc":false}'},
  'bitty.rpc': {nodes: '{"off":{},"custom":{"base":["https://mine.example"]}}'},
});
const all = (p) => [p.language().language, p.currency().chosen, p.theme().appearance, p.listed('bsc'), p.nodes().custom.base?.length ?? 0];
const WAS = ['zh', 'EUR', 'light', false, 1];

test('the home page’s Settings are the whole app’s: the same on every wallet, and after a relaunch', () => {
  const p = start(before());
  assert.deepEqual(all(p), WAS);
  p.language().setLanguage('fr');
  p.currency().setCurrency('JPY');
  p.theme().setAppearance('dark');
  p.net().setShown('bsc', true);
  p.nodes().reset('base');
  const set = ['fr', 'JPY', 'dark', true, 0];
  assert.deepEqual(all(p), set);
  p.vaults().select(1);
  assert.deepEqual(all(p), set);
  assert.deepEqual(all(start(p.disk)), set);
});

test('a wallet added starts on the network of the one in front, then goes its own way', () => {
  const p = start(before());
  p.net().setNetwork('base');
  p.vaults().add('0x4444444444444444444444444444444444444444', {phrase: 'main', account: 2});
  assert.equal(p.net().network, 'base');
  p.net().setNetwork('arbitrum');
  p.vaults().select(0);
  assert.equal(p.net().network, 'base');
});

test('a new phone: the network picked before the wallet has an address goes with it', () => {
  const p = start();
  p.net().setNetwork('base');
  p.vaults().setOwner(0, A);
  assert.equal(p.net().network, 'base');
  assert.equal(start(p.disk).net().network, 'base');
  assert.deepEqual(Object.keys(p.disk['bitty.wallet-settings']).filter((k) => k === 'of:v0' || k === 'of:'), []);
});

test('the network picked is the wallet’s own', () => {
  const p = start(before());
  p.net().setNetwork('base');
  p.vaults().select(1);
  assert.equal(p.net().network, 'mainnet');
  p.net().setNetwork('arbitrum');
  p.vaults().select(0);
  assert.equal(p.net().network, 'base');
  const again = start(p.disk);
  assert.equal(again.net().network, 'base');
  again.vaults().select(1);
  assert.equal(again.net().network, 'arbitrum');
  // Put back on the network a page is about.
  again.actOn('base');
  assert.equal(again.net().network, 'base');
});

test('All testnets moves the whole app there and back, each wallet to the network it had', () => {
  const p = start(before());
  p.net().setNetwork('base');
  p.setTestnets(true);
  assert.deepEqual([p.net().network, p.listed('sepolia'), p.listed('base-sepolia')], ['sepolia', true, true]);
  p.net().setNetwork('base-sepolia');
  // The other wallet, never on a testnet, is on one too; and after a relaunch.
  p.vaults().select(1);
  assert.equal(p.net().network, 'sepolia');
  p.vaults().select(0);
  const again = start(p.disk);
  assert.equal(again.net().network, 'base-sepolia');
  again.setTestnets(false);
  assert.equal(again.net().network, 'base');
  again.vaults().select(1);
  assert.equal(again.net().network, 'mainnet');
  assert.equal(start(p.disk).net().network, 'mainnet');
  // From before the switch: a phone left on a testnet opens on Ethereum, and stays there.
  const old = before();
  Object.assign(old['bitty.network'], {network: 'sepolia', shown: '{"sepolia":true}'});
  const q = start(old);
  assert.equal(q.net().network, 'mainnet');
  q.vaults().select(1);
  q.vaults().select(0);
  assert.equal(q.net().network, 'mainnet');
  assert.equal(start(old).net().network, 'mainnet');
});

test('a wallet last on a network no longer shown opens on one that is', () => {
  const p = start(before());
  p.net().setNetwork('base');
  p.vaults().select(1);
  p.net().setShown('base', false);
  p.vaults().select(0);
  assert.equal(p.net().network, 'mainnet');
  assert.equal(p.listed('base'), false);
});

test('one address with an owner on each network is one wallet', () => {
  const p = start(before());
  p.net().setNetwork('base');
  p.vaults().addSafe(SAFE, {address: A, index: 0}, {vault: `0xaa${A.slice(4)}`, network: 'sepolia'});
  assert.equal(p.net().network, 'base');
  p.net().setNetwork('arbitrum');
  p.vaults().select(0);
  assert.equal(p.net().network, 'arbitrum');
});

test('each seed phrase, imported key, multisig and watched address is a user with its own wallets', () => {
  const C = '0x5555555555555555555555555555555555555555';
  const p = start(before());
  const {walletsOf, pickGroup, groupOf, otherUsers} = p.groups;
  const front = () => p.vaults().activeIndex;
  p.vaults().add(C, {phrase: 'two', account: 0});
  p.vaults().addImported('0x6666666666666666666666666666666666666666');
  p.vaults().addSafe(SAFE, {address: A, index: 0});
  p.vaults().addWatch('0x7777777777777777777777777777777777777777', true, '');
  // Wallet 0 is a multisig's on Sepolia: still the phrase's, and once.
  p.vaults().addSafe('0x8888888888888888888888888888888888888888', {address: A, index: 0}, {vault: `0xaa${A.slice(4)}`, network: 'sepolia'});
  const of = (g) => Array.from(walletsOf(g), (v) => v.index);
  assert.deepEqual(of('main'), [0, 1]);
  assert.deepEqual(of('two'), [2]);
  const KEY = 'key:0x6666666666666666666666666666666666666666', MULTI = `safe:${SAFE}`, WATCH = 'watch:0x7777777777777777777777777777777777777777';
  const others = () => Array.from(otherUsers(p.vaults().vaults));
  assert.deepEqual(others(), [KEY, MULTI, WATCH]);
  assert.deepEqual([of(KEY), of(MULTI), of(WATCH)], [[3], [4], [5]]);
  p.vaults().hide(1);
  assert.deepEqual(of('main'), [0]);
  p.vaults().restore(1);

  // Each phrase comes back on the wallet it was left on, on that wallet's network.
  p.vaults().select(1);
  p.net().setNetwork('base');
  pickGroup('two');
  assert.equal(front(), 2);
  assert.equal(p.net().network, 'mainnet');
  pickGroup('main');
  assert.equal(front(), 1);
  assert.equal(p.net().network, 'base');
  pickGroup('no such phrase');
  assert.equal(front(), 1);
  assert.equal(groupOf(p.vaults().vaults.find((v) => v.index === 1)), 'main');
});

test('a wallet added to an account that is no seed phrase stays in it, and stands alone once that account is gone', () => {
  const K = '0x6666666666666666666666666666666666666666', W = '0x7777777777777777777777777777777777777777', K2 = '0x9999999999999999999999999999999999999999';
  const disk = before();
  let p = start(disk);
  const add = (into, how) => {
    const was = p.vaults().vaults;
    const r = how();
    if (typeof r === 'object') p.vaults().select(r.index);
    p.groups.joinAccount(into, was);
  };
  const of = (g) => Array.from(p.groups.walletsOf(g), (v) => v.index);
  const others = () => Array.from(p.groups.otherUsers(p.vaults().vaults));
  const KEY = `key:${K}`, WATCH = `watch:${W}`, KEY2 = `key:${K2}`;
  add(undefined, () => p.vaults().addImported(K));
  const [k] = of(KEY);
  add(KEY, () => p.vaults().addWatch(W, true, ''));
  add(KEY, () => p.vaults().addSafe(SAFE, {address: K}));
  assert.deepEqual(others(), [KEY]);
  assert.equal(of(KEY).length, 3);
  // Kept over a relaunch.
  p = start(disk);
  assert.equal(of(KEY).length, 3);
  // One already listed stays where it is.
  add(undefined, () => p.vaults().addImported(K2));
  add(KEY, () => p.vaults().addImported(K2));
  assert.deepEqual(others(), [KEY, KEY2]);
  // The account is gone from the phone: what was added to it stands alone.
  p.vaults().remove(k);
  assert.deepEqual(others(), [WATCH, `safe:${SAFE}`, KEY2]);
  // Added to one another both ways round, over a removal: still listed, once, with what was in it.
  p.vaults().select(p.vaults().vaults.find((v) => v.watch).index);
  add(WATCH, () => p.vaults().addImported(K));
  assert.deepEqual(others().sort(), [KEY2, WATCH].sort());
  assert.equal(of(WATCH).length, 3);
});

test('an imported key, a multisig or a watched address already on the phone moves to another wallet, and stays there', () => {
  const K = '0x6666666666666666666666666666666666666666', W = '0x7777777777777777777777777777777777777777';
  const disk = before();
  let p = start(disk);
  p.vaults().addImported(K);
  p.vaults().addSafe(SAFE, {address: A, index: 0});
  p.vaults().addWatch(W, true, '');
  const KEY = `key:${K}`, WATCH = `watch:${W}`, MULTI = `safe:${SAFE}`;
  const can = (into) => Array.from(p.groups.importedElsewhere(into, p.vaults().vaults), (x) => x.own);
  const others = () => Array.from(p.groups.otherUsers(p.vaults().vaults));
  const count = (g) => p.groups.walletsOf(g).length;
  // Never a seed phrase's own, nor what is there already.
  assert.deepEqual(can('main'), [KEY, MULTI, WATCH]);
  assert.deepEqual(can(KEY), [MULTI, WATCH]);
  for (const own of [KEY, MULTI, WATCH]) p.groups.moveToAccount(own, 'main');
  assert.deepEqual([others(), count('main'), can('main')], [[], 5, []]);
  p = start(disk);
  assert.equal(count('main'), 5);
  // On from one wallet to another, taking along what had been added to it.
  p.vaults().add('0x5555555555555555555555555555555555555555', {phrase: 'two', account: 0});
  assert.deepEqual(can('two'), [KEY, MULTI, WATCH]);
  // Any of them, inside a wallet, can be one of its own: from the plus of Choose wallet.
  const inside = () => Array.from(p.groups.importedInside(p.vaults().vaults), (x) => x.own);
  assert.deepEqual(inside(), [KEY, MULTI, WATCH]);
  p.groups.moveOut(MULTI);
  assert.deepEqual([inside(), others(), count('main')], [[KEY, WATCH], [MULTI], 4]);
  p.groups.moveToAccount(MULTI, 'main');
  p.groups.moveToAccount(WATCH, KEY);
  p.groups.moveToAccount(KEY, 'two');
  assert.deepEqual(inside(), [KEY, MULTI, WATCH]);
  assert.deepEqual([count('main'), count('two'), others()], [3, 3, []]);
  // And out again, by itself with what was added to it; the same after a relaunch.
  p.groups.moveOut(KEY);
  p = start(disk);
  assert.deepEqual([count('two'), count(KEY), others()], [1, 2, [KEY]]);
});

test('an account and its wallets are named apart; one from before starts with its wallet’s name', () => {
  const K = '0x6666666666666666666666666666666666666666', KEY = `key:${K}`;
  const disk = before();
  let p = start(disk);
  const i = p.vaults().addImported(K);
  p.vaults().rename(i, 'Mine');
  p.vaults().rename(0, 'Wallet A');
  const names = () => p.names().useUserNames.getState();
  assert.deepEqual({...names().of}, {[KEY]: 'Mine'});
  names().set(KEY, ' Work ');
  p.vaults().rename(i, 'Daily');
  p = start(disk);
  assert.equal(names().of[KEY], 'Work');
  assert.equal(p.vaults().vaults.find((v) => v.index === i).name, 'Daily');
  // Cleared, it stays cleared: the wallet's name is taken only the first time.
  names().set(KEY, '');
  p = start(disk);
  assert.deepEqual({...names().of}, {});
  names().set(KEY, 'Work');
  p.names().keepNamesOf([]);
  assert.deepEqual({...names().of}, {});
});

test('each account has its own Home widgets, in its own order, until the account is gone', () => {
  const p = start(before());
  const of = (x) => JSON.parse(JSON.stringify(x.widgets().useHomeWidgets.getState().of));
  const {withWidget} = p.widgets();
  assert.deepEqual(of(p), {});
  // Until edited.
  assert.deepEqual([...p.widgets().HOME_AS_MADE], ['actions', 'assets']);
  // Added: at the end. Each once.
  assert.deepEqual([...withWidget(['assets'], 'activity')], ['assets', 'activity']);
  assert.deepEqual([...withWidget(['assets', 'activity'], 'assets')], ['activity', 'assets']);
  const set = (id, list) => p.widgets().useHomeWidgets.getState().set(id, list);
  set('main', ['activity', 'watchlist', 'assets']);
  set('key:0x1', []);
  const again = start(p.disk);
  assert.deepEqual(of(again), {main: ['actions', 'activity', 'watchlist', 'assets'], 'key:0x1': ['actions']});
  // Taken off, the wallets stay off; a bare list is from when they were always there, on top, whatever it says of them.
  // One a later version had, one twice, and one that cannot be read: as if never edited.
  p.disk['bitty.home-widgets'].main = '["wallets","later","watchlist","assets","watchlist"]';
  p.disk['bitty.home-widgets']['key:0x1'] = 'x';
  assert.deepEqual(of(start(p.disk)), {main: ['actions', 'wallets', 'watchlist', 'assets'], 'key:0x1': ['actions', 'assets']});
  p.disk['bitty.home-widgets'].main = '{"on":["later","assets","wallets","assets"]}';
  // Quick actions are always there: added to one from before them, and to one they were taken off.
  assert.deepEqual(of(start(p.disk)).main, ['actions', 'assets', 'wallets']);
  p.disk['bitty.home-widgets'].main = '{"on":["assets","wallets"],"v":2}';
  assert.deepEqual(of(start(p.disk)).main, ['actions', 'assets', 'wallets']);
  // Each widget's own options, by account; what was not chosen is as made.
  const options = (x, id, w) => ({...x.widgets().widgetOptions(x.widgets().useWidgetOptions.getState().of[id], w)});
  again.widgets().useWidgetOptions.getState().set('main', 'assets', {rows: 5});
  again.widgets().useWidgetOptions.getState().set('main', 'assets', {hideSmall: false});
  assert.deepEqual(options(start(p.disk), 'main', 'assets'), {rows: 5, hideSmall: false, days: 7});
  again.widgets().useWidgetOptions.getState().set('main', 'activity', {days: 30});
  assert.deepEqual(options(again, 'main', 'activity'), {rows: 3, hideSmall: true, days: 30});
  assert.deepEqual(options(again, 'key:0x1', 'assets'), {rows: 0, hideSmall: true, days: 7});
  const {firstRows} = again.widgets();
  assert.deepEqual([...firstRows([1, 2, 3], 2)], [1, 2]);
  assert.deepEqual([...firstRows([1, 2, 3], 0)], [1, 2, 3]);
  // The wallets card's own choice, three at most, in the order chosen; without one, the account's first.
  const [w1, w2, w3, w4] = ['a', 'b', 'c', 'd'].map((x) => ({address: `0x${x.toUpperCase().repeat(40)}`}));
  const chosen = (x) => x.widgets().useWidgetWallets.getState().of.main;
  const shown = (x, list = [w1, w2, w3, w4]) => [...x.widgets().shownWallets(list, chosen(x))];
  assert.deepEqual(shown(again), [w1, w2, w3]);
  again.widgets().useWidgetWallets.getState().set('main', [w4.address, w2.address]);
  assert.deepEqual(shown(start(p.disk)), [w4, w2]);
  // One of them gone from the phone, then both.
  assert.deepEqual(shown(again, [w1, w2, w3]), [w2]);
  assert.deepEqual(shown(again, [w1, w3]), [w1, w3]);
  again.widgets().keepWidgetsOf(['key:0x1']);
  assert.equal(chosen(again), undefined);
  assert.deepEqual(options(again, 'main', 'assets'), {rows: 0, hideSmall: true, days: 7});
  assert.deepEqual(Object.keys(of(again)), ['key:0x1']);
});

test('Quick actions are first wherever they were put, and from before that', () => {
  const p = start(before());
  const main = (x) => [...x.widgets().useHomeWidgets.getState().of.main];
  p.widgets().useHomeWidgets.getState().set('main', p.widgets().withWidget(['wallets', 'assets'], 'actions'));
  assert.deepEqual(main(p), ['actions', 'wallets', 'assets']);
  p.disk['bitty.home-widgets'].main = '{"on":["wallets","actions","activity"]}';
  assert.deepEqual(main(start(p.disk)), ['actions', 'wallets', 'activity']);
});

test('the smart wallet alone, on a phone that had the normal one on too', () => {
  const p = start(before());
  assert.equal(p.disk['bitty.default-account'].generalWallet, true);
  assert.equal(p.general().enabled, false);
});

test('Assets and the Watch list share a section, Assets first, wherever the first of them is', () => {
  const {widgetSections} = start(before()).widgets();
  const of = (...on) => JSON.parse(JSON.stringify(widgetSections(on)));
  assert.deepEqual(of('watchlist', 'activity', 'assets'), [['assets', 'watchlist'], ['activity']]);
  assert.deepEqual(of('activity', 'assets', 'watchlist'), [['activity'], ['assets', 'watchlist']]);
  assert.deepEqual(of('watchlist', 'activity'), [['watchlist'], ['activity']]);
  assert.deepEqual(of('activity', 'assets'), [['activity'], ['assets']]);
});

test('the Assets widget leaves off dust, not what has no price', () => {
  const rows = [{usd: 5}, {usd: 0.11}, {usd: 0.1}, {usd: 0}, {usd: null}];
  assert.deepEqual([...start(before()).widgets().worthShowing(rows)].map((r) => r.usd), [5, 0.11, null]);
});

test('Quick actions: four until chosen, each account its own, none this version does not have, never empty', () => {
  const p = start(before());
  const w = (x) => x.widgets();
  const all = ['send', 'receive', 'earn', 'trade', 'bridge', 'security'];
  const four = ['send', 'receive', 'earn', 'trade'];
  const shown = (x, id, offered = all) => [...w(x).shownActions(w(x).useQuickActions.getState().of[id], offered)];
  assert.deepEqual([...w(p).QUICK_ACTIONS], all);
  assert.deepEqual(shown(p, 'main'), four);
  w(p).useQuickActions.getState().set('main', ['security', 'send']);
  const again = start(p.disk);
  // Any can be left out, Send and Receive too.
  assert.deepEqual(shown(again, 'main'), ['security', 'send']);
  w(again).useQuickActions.getState().set('main', ['trade']);
  assert.deepEqual(shown(again, 'main'), ['trade']);
  w(again).useQuickActions.getState().set('main', ['trade', 'receive', 'send']);
  assert.deepEqual(shown(again, 'main'), ['trade', 'receive', 'send']);
  w(again).useQuickActions.getState().set('main', ['security', 'send']);
  assert.deepEqual(shown(again, 'key:0x1'), four);
  // A normal wallet has no security: left out, and with nothing left, the ones there are.
  const normal = all.slice(0, 5);
  assert.deepEqual(shown(again, 'main', normal), ['send']);
  w(again).useQuickActions.getState().set('main', ['security']);
  assert.deepEqual(shown(again, 'main', normal), four);
  assert.deepEqual(shown(again, 'key:0x1', ['send', 'receive', 'bridge']), ['send', 'receive']);
  // Chosen before Earn and Trade were among them: let go for them, once.
  for (const old of ['later,send,send', '2|trade,send', '3|send,activity']) {
    p.disk['bitty.home-actions'].main = old;
    assert.deepEqual(shown(start(p.disk), 'main'), four);
  }
  p.disk['bitty.home-actions'].main = '4|later,send,send';
  assert.deepEqual(shown(start(p.disk), 'main'), ['send']);
  // Activity was one of them: gone, the others stay.
  p.disk['bitty.home-actions'].main = '4|send,activity,receive,security';
  assert.deepEqual(shown(start(p.disk), 'main'), ['send', 'receive', 'security']);
  w(again).keepWidgetsOf([]);
  assert.deepEqual(shown(again, 'main'), four);
});

test('USDC and USDT are always among the assets, once, after what is held', () => {
  const {withDollars} = start(before()).widgets();
  const row = (symbol, usd) => ({symbol, usd});
  const empty = [row('USDC', 0), row('USDT', 0)];
  const said = (shown, all) => [...withDollars(shown, all, empty)].map((r) => `${r.symbol}:${r.usd}`);
  assert.deepEqual(said([], []), ['USDC:0', 'USDT:0']);
  assert.deepEqual(said([row('USDT', 5), row('WETH', 3)], [row('USDT', 5), row('WETH', 3)]), ['USDT:5', 'WETH:3', 'USDC:0']);
  // Held, but too little or too far down to be shown: its own row, not an empty one.
  assert.deepEqual(said([row('WETH', 3)], [row('WETH', 3), row('USDC', 0.05)]), ['WETH:3', 'USDC:0.05', 'USDT:0']);
  // A network without one has no such row.
  assert.equal([...withDollars([], [], [row('USDC', 0)])].length, 1);
});

test('a multisig is found though the key that created its wallet is here too, and speaks for it in the lists', () => {
  const p = start(before());
  const {walletKeyOf, eachWallet, multisigEntryOf} = p.store();
  const safe = '0x3333333333333333333333333333333333333333';
  p.vaults().addSafe(safe, {index: 0, address: A}, {vault: walletKeyOf(0), network: 'mainnet'});
  const its = eachWallet(p.vaults().vaults).find((v) => walletKeyOf(v.index) === walletKeyOf(0));
  assert.equal(its.safe, undefined);
  assert.equal(multisigEntryOf(its.index)?.safe, safe);
  assert.equal(multisigEntryOf(1), undefined);
});

test('Home on one account: only where the wallet has others, kept over a relaunch, each with widgets of its own', () => {
  const p = start(before());
  const {groupOf} = p.groups;
  const all = () => p.vaults().vaults;
  const ones = (x) => [...x.widgets().useHomeOne.getState().of];
  const wallet = groupOf(all()[0], all());
  assert.equal(groupOf(all()[1], all()), wallet);
  p.home().homeOnFront();
  assert.deepEqual(ones(p), [wallet]);
  assert.deepEqual(ones(start(p.disk)), [wallet]);
  // All accounts chosen again.
  p.widgets().useHomeOne.getState().set(wallet, false);
  assert.deepEqual(ones(start(p.disk)), []);
  // Changed for one account: not for the other, nor for All accounts.
  const {accountWidgets, useHomeWidgets, keepWidgetsOf} = p.widgets();
  const {walletKeyOf} = p.store();
  const [a, b] = [0, 1].map((i) => accountWidgets(walletKeyOf(i, all())));
  assert.notEqual(a, b);
  useHomeWidgets.getState().set(a, ['activity']);
  assert.deepEqual({...useHomeWidgets.getState().of, [a]: [...useHomeWidgets.getState().of[a]]}, {[a]: ['actions', 'activity']});
  // Its wallet gone, so is the choice; the accounts still on the phone keep theirs.
  p.widgets().useHomeOne.getState().set(wallet, true);
  keepWidgetsOf([a]);
  assert.deepEqual(ones(p), []);
  assert.deepEqual(Object.keys(useHomeWidgets.getState().of), [a]);
});

test('A wallet with one account has no choice to make', () => {
  const p = start({'bitty.vaults': {vaults: JSON.stringify([{index: 0, name: '', owner: A}]), active: 0}});
  p.home().homeOnFront();
  assert.deepEqual([...p.widgets().useHomeOne.getState().of], []);
});

test('An account is found by its name or its address, and a long list opens on the one chosen', () => {
  const {isAccount, rowInView} = start({}).find();
  const one = (q) => isAccount(q, 'Savings 2', [A, SAFE]);
  for (const q of ['', '  ', 'sav', 'SAVINGS', '2', A, A.toUpperCase().replace('0X', '0x'), '3333']) assert.equal(one(q), true, q);
  // Two letters of an address are in nearly every one.
  for (const q of ['0x', '11', 'trading', B]) assert.equal(one(q), false, q);
  // 20 rows of 50 in a window of 400.
  assert.equal(rowInView(-1, 20, 1000, 400), 0);
  assert.equal(rowInView(1, 20, 1000, 400), 0);
  assert.equal(rowInView(10, 20, 1000, 400), 325);
  assert.equal(rowInView(19, 20, 1000, 400), 600);
  // All in sight.
  assert.equal(rowInView(5, 6, 300, 400), 0);
});

test('Hiding the account in front goes to another of its own wallet', () => {
  const other = {index: 0, name: '', owner: SAFE, imported: true};
  const p = start({'bitty.vaults': {vaults: JSON.stringify([other, {index: 1, name: '', owner: A}, {index: 2, name: '', owner: B}]), active: 1}});
  p.home().hideAccount(1);
  assert.equal(p.vaults().activeIndex, 2);
  assert.equal(p.vaults().vaults.find((v) => v.index === 1).hidden, true);
  // The last of its wallet: to the next wallet there is.
  p.home().hideAccount(2);
  assert.equal(p.vaults().activeIndex, 0);
  // The last on the phone stays.
  p.home().hideAccount(0);
  assert.ok(!p.vaults().vaults.find((v) => v.index === 0).hidden);
});

test('Accounts by what they hold: the most first, not known yet after, given away last', () => {
  const {byWorth} = start({}).find();
  const holds = {a: 5, b: null, c: 90, d: 0, e: 200, f: 5};
  assert.deepEqual([...byWorth(['a', 'b', 'c', 'd', 'e', 'f'], (x) => holds[x], (x) => x === 'e')], ['c', 'a', 'f', 'd', 'b', 'e']);
});
