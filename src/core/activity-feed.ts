type Row = {timestamp: string | null; blockNum: number};

/**
 * When each row of ONE network's history happened, in ms. `rows` is newest first. A row the server
 * has no time for takes that of the row before it: its block number, which stood in for a time while
 * the list was of one network, says nothing beside another network's.
 */
export function timesOf(rows: Row[]): number[] {
  const known = rows.map((r) => (r.timestamp ? Date.parse(r.timestamp) : NaN));
  let last = known.find((x) => !Number.isNaN(x));
  return known.map((x, i) => {
    if (!Number.isNaN(x)) return (last = x);
    return last ?? rows[i].blockNum;
  });
}

const DAY_MS = 86_400_000;
/** Only the rows of the last `days` days. */
export const ofLastDays = <T extends {at: number}>(rows: T[], days: number, now = Date.now()): T[] => rows.filter((r) => r.at >= now - days * DAY_MS);

/** Rows of several networks as one list, newest first; rows of the same moment keep their order. */
export const newestFirst = <T extends {at: number}>(lists: T[][]): T[] => lists.flat().sort((a, b) => b.at - a.at);
