/** WCAG contrast for badges whose colour comes from data. Colours are `#rrggbb`. */

const AA_TEXT = 4.5;
/** Page behind the alert drawer, and the alpha of the type pill's tint over it. */
const DRAWER_BACKGROUND = { light: '#ffffff', dark: '#020617' };
const TINT_ALPHA = 0x18 / 255;

function channels(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** `from` moved `amount` (0 to 1) of the way to `to`. */
function mix(from: string, to: string, amount: number): string {
  const end = channels(to);
  return `#${channels(from)
    .map((v, i) => Math.round(v + (end[i] - v) * amount).toString(16).padStart(2, '0'))
    .join('')}`;
}

/** `color`, moved toward `toward` only as far as it takes to read on `background`. */
function shadeForContrast(color: string, background: string, toward: string): string {
  for (let step = 0; step <= 20; step += 1) {
    const shade = mix(color, toward, step / 20);
    if (contrastRatio(shade, background) >= AA_TEXT) return shade;
  }
  return toward;
}

/** Solid badge: white text on the severity colour, darkened where white would be faint. */
export function severityBadgeStyle(color: string): { color: string; backgroundColor: string } {
  return { color: '#ffffff', backgroundColor: shadeForContrast(color, '#ffffff', '#000000') };
}

/** Tinted pill: the category colour as text, shaded for the light or dark drawer. */
export function alertPillStyle(
  color: string,
  isDark: boolean
): { color: string; backgroundColor: string } {
  const page = isDark ? DRAWER_BACKGROUND.dark : DRAWER_BACKGROUND.light;
  const background = mix(page, color, TINT_ALPHA);
  return {
    color: shadeForContrast(color, background, isDark ? '#ffffff' : '#000000'),
    backgroundColor: background,
  };
}
