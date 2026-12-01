export const SHEET_SWIPE_DISTANCE_PX = 80;
export const SHEET_FLICK_VELOCITY_PX_PER_MS = 0.5;

export function shouldFinishSheetSwipe(
  offset: number,
  velocity: number,
  direction: "close" | "open",
): boolean {
  const sign = direction === "close" ? 1 : -1;
  const directedOffset = offset * sign;
  const directedVelocity = velocity * sign;

  return (
    directedOffset >= SHEET_SWIPE_DISTANCE_PX ||
    (directedOffset > 0 && directedVelocity >= SHEET_FLICK_VELOCITY_PX_PER_MS)
  );
}
