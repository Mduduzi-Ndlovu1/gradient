/**
 * DEM noise suppression. Ported verbatim from the prototype (`index.html`
 * smooth3). Suppresses noise but cannot add resolution (SPEC.md Limitation 2).
 */
export function smooth3(arr: number[]): number[] {
  if (arr.length < 3) return arr.slice();
  const out = arr.slice();
  for (let i = 1; i < arr.length - 1; i++) {
    out[i] = (arr[i - 1]! + arr[i]! + arr[i + 1]!) / 3;
  }
  return out;
}
