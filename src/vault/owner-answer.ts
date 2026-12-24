/**
 * Whether `key` is an owner of a multisig, from what each network said its owners are: null where the
 * multisig is not deployed, 'failed' where the network did not answer. "Not an owner" takes every
 * network answering and at least one having it; anything less is 'unknown', since a key is deleted on
 * the strength of this.
 */
export function ownerAnswer(reads: (readonly string[] | null | 'failed')[], key: string): 'owner' | 'not' | 'unknown' {
  const at = key.toLowerCase();
  const lists = reads.filter((r): r is readonly string[] => Array.isArray(r));
  if (lists.some((l) => l.some((o) => o.toLowerCase() === at))) return 'owner';
  return reads.includes('failed') || !lists.length ? 'unknown' : 'not';
}
