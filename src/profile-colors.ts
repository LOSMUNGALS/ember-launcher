const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex = (parts: number[]) => "#" + parts.map((n) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, "0")).join("");
const luminance = (color: string) => {
  const [r, g, b] = rgb(color).map((n) => { const v = n / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const mix = (a: string, b: string, amount: number) => { const x = rgb(a), y = rgb(b); return hex(x.map((n, i) => n + (y[i] - n) * amount)); };
export const validAccent = (value: string) => /^#[0-9a-f]{6}$/i.test(value);
/** Any color a player picks stays readable: dark ones are lifted until text passes. */
export function accentVars(value: string): Record<string, string> {
  if (!validAccent(value)) return {};
  let accent = value.toLowerCase();
  for (let i = 0; i < 20 && contrast(accent, "#1c1a18") < 4.5; i++) accent = mix(accent, "#ffffff", 0.1);
  const dark = mix(accent, "#000000", 0.88);
  return { "--accent": accent, "--accent-hover": mix(accent, "#ffffff", 0.18), "--accent-ink": contrast(accent, dark) >= 4.5 ? dark : "#ffffff", "--accent-soft": accent + "1f" };
}
/** The whole window takes on a profile's color while that profile is open. */
export function profileTheme(value: string): Record<string, string> {
  if (!validAccent(value)) return {};
  const vars = accentVars(value), tint = (base: string, amount: number) => mix(base, vars["--accent"], amount);
  return { ...vars, "--bg": tint("#100f0e", 0.035), "--surface-1": tint("#161413", 0.05), "--surface-2": tint("#1c1a18", 0.06), "--surface-3": tint("#252220", 0.075), "--surface-4": tint("#2f2b28", 0.09) };
}
