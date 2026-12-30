/** Where rows of a list are while one is dragged ({DragList}). Run on the screen's own thread, so each says 'worklet'. */
type Heights = Record<string, number>;

/** How far down `id` is with the rows in `order`. */
export function topIn(order: string[], heights: Heights, id: string): number {
  'worklet';
  let top = 0;
  for (const x of order) {
    if (x === id) break;
    top += heights[x] ?? 0;
  }
  return top;
}

/** `order` with `id` where it is once its top is dragged to `top`: past each other row by half of that row. The same array when nothing moved. */
export function droppedAt(order: string[], heights: Heights, id: string, top: number): string[] {
  'worklet';
  const rest = order.filter((x) => x !== id);
  let at = 0;
  let above = 0;
  for (const x of rest) {
    const h = heights[x] ?? 0;
    if (above + h / 2 >= top) break;
    above += h;
    at += 1;
  }
  if (order[at] === id) return order;
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}
