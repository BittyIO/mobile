/** Faster than this, in points a second, the finger's way decides. */
const FLICK = 300;

/** Whether the drawer stays out once a drag of it is let go: `dx` how far it went, `vx` how fast it was going. `out`: it was being pulled out, else pushed back. */
export function staysOut(out: boolean, dx: number, vx: number, width: number): boolean {
  'worklet';
  if (vx > FLICK) return true;
  if (vx < -FLICK) return false;
  return out ? dx > width / 3 : -dx <= width / 3;
}
