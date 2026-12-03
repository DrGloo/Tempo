/**
 * CSS filter that follows the local clock: full brightness around 14:00, dimmest around 02:00,
 * with a warm cast near dawn and dusk.
 */
export function backgroundToneFilter(date: Date): string {
  const hour = date.getHours() + date.getMinutes() / 60;
  const daylight = 0.5 - 0.5 * Math.cos(((hour - 2) / 24) * 2 * Math.PI);
  const warmth = Math.max(0, 1 - Math.abs(daylight - 0.5) * 4);
  const brightness = 0.6 + 0.4 * daylight;
  return `brightness(${brightness.toFixed(3)}) sepia(${(0.3 * warmth).toFixed(3)})`;
}
