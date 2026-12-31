type Day = {day: string; earned: bigint | null; balance: bigint};
type Days = {today: string; days: Day[]};

/**
 * Several accounts' days as one calendar, newest first as each came: what they earned together and had in it. A day one of
 * them cannot account for is not known for all of them either; one before an account had anything is of the others alone.
 */
export function sumDays(all: Days[]): Days {
  const by = new Map<string, Day>();
  for (const d of all.flatMap((a) => a.days)) {
    const had = by.get(d.day);
    by.set(d.day, !had ? d : {day: d.day, earned: had.earned == null || d.earned == null ? null : had.earned + d.earned, balance: had.balance + d.balance});
  }
  return {
    today: all.map((a) => a.today).sort().at(-1) ?? new Date().toISOString().slice(0, 10),
    days: [...by.values()].sort((a, b) => (a.day < b.day ? 1 : -1)),
  };
}
