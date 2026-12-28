/**
 * Home's search: what was typed, against the wallets on the phone and the assets there are to trade. An address, or
 * the start or any part of one, matches by address only; anything else by name, what starts with it first.
 */
const ADDRESS = /^0x[0-9a-f]*$/i;
/** Fewer than this after the 0x is nearly every address there is. */
const LEAST = 4;

const clean = (typed: string) => typed.trim().toLowerCase();

/** `rows` in the order they match: by the place in their first text that has it, then in the next one's. */
function byText<T>(rows: T[], q: string, texts: ((r: T) => string)[]): T[] {
  const seen = new Set<T>();
  return texts.flatMap((text) => {
    const at = (r: T) => text(r).toLowerCase().indexOf(q);
    const hit = rows.filter((r) => !seen.has(r) && at(r) >= 0).sort((a, b) => at(a) - at(b));
    hit.forEach((r) => seen.add(r));
    return hit;
  });
}

export function findWallets<T extends {name: string; addresses: string[]}>(wallets: T[], typed: string): T[] {
  const q = clean(typed);
  if (!q) return [];
  if (ADDRESS.test(q)) return q.length < 2 + LEAST ? [] : wallets.filter((w) => w.addresses.some((a) => a.toLowerCase().includes(q.slice(2))));
  return byText(wallets, q, [(w) => w.name]);
}

/** `on`: where it is, its contract on each. Found by its contract, only where it is that one. */
export function findAssets<P extends {address: string}, T extends {symbol: string; name: string; on: P[]}>(assets: T[], typed: string): T[] {
  const q = clean(typed);
  if (!q) return [];
  if (!ADDRESS.test(q)) return byText(assets, q, [(a) => a.symbol, (a) => a.name]);
  if (q.length < 2 + LEAST) return [];
  return assets.flatMap((a) => {
    const on = a.on.filter((p) => p.address.toLowerCase().includes(q.slice(2)));
    return on.length ? [{...a, on}] : [];
  });
}

/** What else each page is looked for by, beside its name in the app's language. */
const PAGE_WORDS = {
  earn: ['earn', 'yield', 'apy', 'stake', 'staking', 'lend', 'lending', 'savings', 'defi'],
  trade: ['trade', 'swap', 'dex', 'buy', 'sell', 'limit order', 'twap', 'defi'],
  bridge: ['bridge', 'cross-chain', 'crosschain', 'defi'],
};
export type Page = keyof typeof PAGE_WORDS;
/** One letter is the start of nearly every word; one Chinese character is a word. */
const says = (q: string) => q.length > 1 || /[^\x00-\x7f]/.test(q);

/** The pages meant, `named` being what each is called on screen. */
export function findPages(named: Record<Page, string>, typed: string): Page[] {
  const q = clean(typed);
  if (!q || !says(q)) return [];
  return (Object.keys(PAGE_WORDS) as Page[]).filter((p) => named[p].toLowerCase().includes(q) || PAGE_WORDS[p].some((w) => w.startsWith(q)));
}

/** The protocols whose name, or name on screen, starts a word with what was typed, spaces or none ("cowswap"); all for "DeFi". */
export function findProtocols<T extends {name: string; shown: string}>(protocols: T[], typed: string): T[] {
  const q = clean(typed).replace(/\s+/g, '');
  if (!q || !says(q)) return [];
  if (q === 'defi') return protocols;
  const starts = (name: string) => {
    const words = name.toLowerCase().split(/\s+/);
    return words.some((_, i) => words.slice(i).join('').startsWith(q));
  };
  return protocols.filter((p) => starts(p.name) || starts(p.shown));
}

/** The most searches kept. */
const KEPT = 10;

/** `past` with `said` first, once whatever its capitals. */
export function withSearch(past: string[], said: string): string[] {
  const term = said.trim();
  if (!term) return past;
  return [term, ...past.filter((p) => p.toLowerCase() !== term.toLowerCase())].slice(0, KEPT);
}
