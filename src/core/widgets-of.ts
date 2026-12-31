import {hasWatchList, useFavorites} from '@/core/favorites-store';
import {HOME_AS_MADE, useHomeWidgets, withWidget, type HomeWidget} from '@/core/home-widgets';

const WITH_LISTS = withWidget(HOME_AS_MADE, 'watchlist');

/**
 * What Home shows of what it is of, `group` (core/home-view `id`): as its owner left it, else as made, with
 * the Watch list where it has any, Stocks too: from before Home had widgets, when they were always on it. A new one
 * has none until the widget is added.
 */
export function useWidgetsOf(group: string): HomeWidget[] {
  const its = useHomeWidgets((s) => s.of[group]);
  const lists = useFavorites((s) => hasWatchList(s.lists));
  if (its) return its;
  return lists ? WITH_LISTS : HOME_AS_MADE;
}
