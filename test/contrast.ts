/** Colours and WCAG's contrast, for the tests that read the tokens themselves. */
export type Rgb = readonly [number, number, number]
export const hex = (value: string): Rgb => [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16)) as unknown as Rgb
const luminance = (rgb: Rgb) => {
  const [r, g, b] = rgb.map(c => (c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}
/** color-mix(in srgb, a share%, b): a straight mix of the sRGB channels. */
export const mix = (a: Rgb, b: Rgb, share: number) => a.map((c, i) => c * share + b[i]! * (1 - share)) as unknown as Rgb

/** OKLCH lightness, chroma and hue (radians) of an sRGB colour, and back: for the accent fill's lightness cap (desk#391). */
const toLinear = (c: number) => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
const fromLinear = (c: number) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)
export const oklch = (rgb: Rgb): [number, number, number] => {
  const [r, g, b] = rgb.map(toLinear) as [number, number, number]
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return [L, Math.hypot(A, B), Math.atan2(B, A)]
}
/** Back to sRGB, clipping each channel, as Chrome draws a colour out of gamut. Clipped, a bright green or cyan comes out
 *  lighter than CSS Color 4's chroma reduction makes it, so white's contrast is checked at its lower value. */
export const fromOklch = (L: number, C: number, H: number): Rgb => {
  const A = C * Math.cos(H), B = C * Math.sin(H)
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
  return rgb.map(v => fromLinear(Math.min(1, Math.max(0, v)))) as unknown as Rgb
}

/** color-mix(in oklab, a share%, b). */
export function mixOklab(a: Rgb, b: Rgb, share: number): Rgb {
  const lab = (rgb: Rgb) => { const [L, C, H] = oklch(rgb); return [L, C * Math.cos(H), C * Math.sin(H)] }
  const [x, y] = [lab(a), lab(b)]
  const [L, A, B] = x.map((v, i) => v * share + y[i]! * (1 - share)) as [number, number, number]
  return fromOklch(L, Math.hypot(A, B), Math.atan2(B, A))
}
