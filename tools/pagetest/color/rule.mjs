// The colour rule's hue check, for static.mjs: which colour literals of a
// file are a red or a green. A colour that carries meaning is blue against
// yellow or orange, never red against green; whether a mark carries meaning
// is a judgement no scan makes, so the page's files hold no red and no
// green at all, but the ones notState lists with why.
//
// The bands are a judgement too: red is a hue within 15 degrees of 0 and
// green one from 75 to 165, on a colour whose chroma (its largest channel
// less its smallest) is at least a fifth of full, so the page's warm greys
// and its orange (#d97b57, hue 17) are neither. The terminal's colour test
// (internal/ui/styles/colorrule_fork_test.go) reads the three lines below.
export const RED = [345, 15]; // from, through 0, to
export const GREEN = [75, 165];
export const CHROMA = 0.2;
// oklch's hue circle is its own (red sits near 29, green near 142), and so
// is its chroma.
export const OKLCH_RED = [350, 40];
export const OKLCH_GREEN = [125, 165];
export const OKLCH_CHROMA = 0.07;

// notState: a red or green literal that carries no state, as
// 'file:literal', each with why.
export const notState = [
  // T3 Code's built-in palettes (builtinthemes.go). The page draws state
  // in a palette's accent against its warning, and those are a blue and
  // an amber in each (TestBuiltinThemes_StateIsBlueAgainstAmber). These
  // five are not state:
  // T3 Chat's muted ink in light, a rose: timestamps and hints.
  'builtinthemes.go:oklch(0.422254 0.190937 354.544)',
  // T3 Chat's and Ember's main button (messageAction, --primary), in
  // light and dark: the fill of Send and of a panel's main button, and a
  // checked mark, which its shape tells from an unchecked one.
  'builtinthemes.go:oklch(0.591646 0.217985 0.584)',
  'builtinthemes.go:oklch(0.460685 0.185347 4.099)',
  'builtinthemes.go:oklch(0.516323 0.161628 24.82)',
  'builtinthemes.go:oklch(0.747955 0.135578 29.432)',
];

// hueOf is 'red', 'green' or null for a colour of channels 0..255.
export function hueOf(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if ((max - min) / 255 < CHROMA) return null;
  let h;
  if (max === r) h = ((g - b) / (max - min)) % 6;
  else if (max === g) h = (b - r) / (max - min) + 2;
  else h = (r - g) / (max - min) + 4;
  h = (h * 60 + 360) % 360;
  if (h >= RED[0] || h < RED[1]) return 'red';
  if (h >= GREEN[0] && h <= GREEN[1]) return 'green';
  return null;
}

function hslToRgb(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [f(0), f(8), f(4)];
}

// CSS's names for a red or a green, looked for in a stylesheet's values
// (after a colon, with no { later on the line: a selector is no value).
const NAMED = {
  red: ['red', 'darkred', 'firebrick', 'crimson', 'indianred', 'tomato', 'orangered', 'maroon'],
  green: ['green', 'darkgreen', 'forestgreen', 'seagreen', 'mediumseagreen', 'limegreen', 'lime', 'lawngreen', 'chartreuse', 'springgreen', 'olivedrab'],
};

// uncommented is text with its comments blanked, line for line: CSS's and
// JavaScript's /* */, HTML's <!-- -->, and a // that starts a line or
// follows a space (so the // of a URL stays).
function uncommented(text) {
  const blank = (m) => m.replace(/[^\n]/g, ' ');
  return text.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, blank).replace(/(^|\s)\/\/.*$/gm, blank);
}

// redOrGreenIn lists the red and green literals of a file's text as
// { line, literal, hue }, comments aside.
export function redOrGreenIn(name, text) {
  const out = [];
  uncommented(text).split('\n').forEach((line, i) => {
    const hit = (literal, hue) => hue && !notState.includes(`${name}:${literal}`) && out.push({ line: i + 1, literal, hue });
    for (const m of line.matchAll(/(?<![&\w])#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi)) {
      let hex = m[1];
      if (hex.length < 6) hex = [...hex.slice(0, 3)].map((c) => c + c).join('');
      hit(m[0], hueOf(parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)));
    }
    for (const m of line.matchAll(/\brgba?\(\s*([\d.]+)(%?)[\s,]+([\d.]+)%?[\s,]+([\d.]+)%?[^)]*\)/gi)) {
      const scale = m[2] ? 2.55 : 1;
      hit(m[0], hueOf(m[1] * scale, m[3] * scale, m[4] * scale));
    }
    // hsl(0 70 50) is hsl(0 70% 50%): CSS reads a plain number there as a
    // percentage.
    for (const m of line.matchAll(/\bhsla?\(\s*(-?[\d.]+)(?:deg)?[\s,]+([\d.]+)%?[\s,]+([\d.]+)%?[^)]*\)/gi)) {
      hit(m[0], hueOf(...hslToRgb(((+m[1] % 360) + 360) % 360, m[2] / 100, m[3] / 100)));
    }
    for (const m of line.matchAll(/\boklch\(\s*[\d.]+%?\s+([\d.]+)(%?)\s+(-?[\d.]+)[^)]*\)/gi)) {
      const chroma = m[2] ? m[1] * 0.004 : +m[1];
      const h = ((+m[3] % 360) + 360) % 360;
      hit(m[0], chroma < OKLCH_CHROMA ? null : h >= OKLCH_RED[0] || h < OKLCH_RED[1] ? 'red' : h >= OKLCH_GREEN[0] && h <= OKLCH_GREEN[1] ? 'green' : null);
    }
    if (name.endsWith('.css')) {
      // A form whose hue this file does not read.
      for (const m of line.matchAll(/(?<![\w-])(lab|lch|oklab|hwb|color)\(/gi)) {
        hit(m[0] + '…)', 'a form this rule cannot read: write it as hex, rgb(), hsl() or oklch()');
      }
      for (const [hue, names] of Object.entries(NAMED)) {
        for (const m of line.matchAll(new RegExp(`:[^;{}]*?(?<![\\w-])(${names.join('|')})(?![\\w-])(?=[^{]*$)`, 'gi'))) hit(m[1], hue);
      }
    }
  });
  return out;
}
