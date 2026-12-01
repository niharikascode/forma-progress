// Generates the dark theme from the light stylesheets.
//
// Every rule that sets a color is copied under :root[data-theme="dark"] with
// its colors remapped in OKLCH: hue is kept, lightness is flipped onto a dark
// scale, and chroma is softened on dark surfaces. Hand-tuned overrides live in
// DARK_OVERRIDES at the bottom (they win because they come last).
//
// Run after editing globals.css or site.css:  npm run build:dark
import { readFileSync, writeFileSync } from "node:fs";
import postcss from "postcss";

const SCOPE = ':root[data-theme="dark"]';
const FILES = [
  ["src/app/globals.css", "src/app/dark.css"],
  ["src/app/site.css", "src/app/site-dark.css"],
];

// ---- color math (sRGB <-> OKLab) -----------------------------------------
const toLinear = (c) =>
  c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
const fromLinear = (c) =>
  c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
function rgbToOklab([r, g, b]) {
  [r, g, b] = [r, g, b].map((v) => toLinear(v / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
function oklabToRgb([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((v) => Math.round(Math.min(1, Math.max(0, fromLinear(v))) * 255));
}
const hex = (rgb) =>
  "#" + rgb.map((v) => v.toString(16).padStart(2, "0")).join("");
function parseHex(h) {
  h = h.slice(1);
  if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
  const rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  const alpha = h.length === 8 ? h.slice(6, 8) : "";
  return { rgb, alpha };
}

/** Light-theme color -> dark-theme color. */
export function darken(input) {
  const { rgb, alpha } = parseHex(input);
  const [L, a, b] = rgbToOklab(rgb);
  const C = Math.hypot(a, b);
  const h = Math.atan2(b, a);
  // Flip lightness. Light colors (surfaces) land on a dark scale 0.19-0.64;
  // dark colors (text, accents) land on a bright scale 0.62-0.92.
  const L2 =
    L >= 0.6
      ? 0.19 + ((1 - L) / 0.4) * 0.45
      : 0.92 - 0.3 * Math.pow(L / 0.6, 2);
  // Surfaces get calmer color; accents keep theirs.
  const C2 = L2 < 0.32 ? C * 0.55 : L2 > 0.8 ? C * 0.85 : C * 1.05;
  return hex(oklabToRgb([L2, C2 * Math.cos(h), C2 * Math.sin(h)])) + alpha;
}

const KEYWORDS = { white: "#ffffff", black: "#000000" };
const COLOR_SRC = String.raw`#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b|\b(?:white|black)\b`;
const COLOR = new RegExp(COLOR_SRC, "g"); // for replacing
const HAS_COLOR = new RegExp(COLOR_SRC); // for testing (no lastIndex state)
// Color-bearing properties are copied even without a literal color (e.g.
// var(--green), transparent) so the dark rules keep the light cascade order.
const COLOR_PROPS =
  /^(color|background|background-color|background-image|border|border-(top|right|bottom|left)|border(-(top|right|bottom|left))?-color|outline|outline-color|box-shadow|text-shadow|fill|stroke|caret-color|accent-color|text-decoration-color|--.*)$/;
const SKIP_PROPS =
  /^(white-space|font|font-family|content|grid-template-areas)$/;

function convertValue(value) {
  return value.replace(COLOR, (m) => darken(KEYWORDS[m] ?? m));
}
function scopeSelector(sel) {
  return sel
    .split(",")
    .map((s) => {
      s = s.trim();
      if (s === ":root" || s === "html") return SCOPE;
      if (s.startsWith(":root")) return SCOPE + s.slice(5);
      if (s.startsWith("html")) return SCOPE + s.slice(4);
      return `${SCOPE} ${s}`;
    })
    .join(",\n");
}

function build(source) {
  const root = postcss.parse(source);
  const out = postcss.root();
  const parentsOf = new Map(); // at-rule in source -> clone in output
  root.walkRules((rule) => {
    if (rule.parent.type === "atrule" && /keyframes/.test(rule.parent.name))
      return;
    const decls = rule.nodes.filter(
      (n) =>
        n.type === "decl" &&
        !SKIP_PROPS.test(n.prop) &&
        (HAS_COLOR.test(n.value) || COLOR_PROPS.test(n.prop)),
    );
    if (!decls.length) return;
    const copy = postcss.rule({ selector: scopeSelector(rule.selector) });
    for (const d of decls) {
      copy.append(d.clone({ value: convertValue(d.value) }));
    }
    // Keep @media/@supports wrappers.
    let target = out;
    const chain = [];
    for (let p = rule.parent; p && p.type === "atrule"; p = p.parent)
      chain.unshift(p);
    for (const at of chain) {
      if (!parentsOf.has(at)) {
        const clone = postcss.atRule({ name: at.name, params: at.params });
        target.append(clone);
        parentsOf.set(at, clone);
      }
      target = parentsOf.get(at);
    }
    target.append(copy);
  });
  return out.toString();
}

const HEADER = `/* GENERATED by scripts/build-dark-css.mjs from the light stylesheet. Do not edit;
   change the light CSS or DARK_OVERRIDES in the script, then run npm run build:dark. */\n`;

// Hand-tuned values that read better than the automatic mapping.
const DARK_OVERRIDES = {
  "src/app/dark.css": `
${SCOPE} {
  color-scheme: dark;
  --background: #111210;
  --sidebar: #151614;
}
${SCOPE} img,
${SCOPE} video {
  filter: brightness(0.92);
}
`,
  "src/app/site-dark.css": `
${SCOPE} {
  color-scheme: dark;
}
`,
};

for (const [from, to] of FILES) {
  const css = build(readFileSync(from, "utf8"));
  writeFileSync(to, HEADER + css + "\n" + (DARK_OVERRIDES[to] ?? ""));
  console.log(`${from} -> ${to}`);
}
