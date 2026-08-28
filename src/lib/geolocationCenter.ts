/**
 * First-result-wins helper for getCurrentPosition. Some browsers fire the
 * 5s timeout error even after a success (or a late success after timeout).
 */
export type LngLat = [number, number];

export interface CenterResolver {
  fromSuccess(coords: { longitude: number; latitude: number }): LngLat | null;
  fromError(): LngLat | null;
  isSettled(): boolean;
}

/**
 * Create a resolver that accepts only the first geolocation callback.

 * Args:
 *   fallback (LngLat): Center used when the first result is an error.

 * Returns:
 *   CenterResolver: Success/error handlers that ignore later callbacks.
 */
export function createCenterResolver(fallback: LngLat): CenterResolver {
  let settled = false;
  return {
    fromSuccess(coords: { longitude: number; latitude: number }): LngLat | null {
      if (settled) return null;
      settled = true;
      return [coords.longitude, coords.latitude];
    },
    fromError(): LngLat | null {
      if (settled) return null;
      settled = true;
      return fallback;
    },
    isSettled(): boolean {
      return settled;
    },
  };
}

/**
 * Whether two centers are the same map location.

 * Args:
 *   a (LngLat): First center.
 *   b (LngLat): Second center.

 * Returns:
 *   boolean: True when both values match.
 */
export function sameCenter(a: LngLat, b: LngLat): boolean {
  return a[0] === b[0] && a[1] === b[1];
}
