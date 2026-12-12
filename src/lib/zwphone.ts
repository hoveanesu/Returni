// Turns what a person types (0771234567, +263 77 123 4567, 263771234567)
// into +263771234567. Returns null if it is not a Zimbabwe number.
export function toE164(input: string): string | null {
  let d = (input ?? "").replace(/[^0-9]/g, "");
  if (d.startsWith("00263")) d = d.slice(2);
  if (d.startsWith("263") && d.length === 12) return "+" + d;
  if (d.startsWith("0") && d.length === 10) return "+263" + d.slice(1);
  if (d.length === 9) return "+263" + d;
  return null;
}
