import {create} from 'zustand';
import {withSearch} from '@/core/find';
import {getPref, setPref} from '@/core/prefs';

/** What was looked for on Home's search and found, latest first. On this phone only, the whole app's. */
const KEY = 'search.history';
const load = (): string[] => {
  try {
    const saved = JSON.parse(getPref(KEY) ?? '[]') as unknown;
    return Array.isArray(saved) ? saved.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};
const save = (past: string[]) => {
  setPref(KEY, JSON.stringify(past));
  return {past};
};

export const useSearchHistory = create<{past: string[]; add: (said: string) => void; clear: () => void}>((set, get) => ({
  past: load(),
  add: (said) => set(save(withSearch(get().past, said))),
  clear: () => set(save([])),
}));
