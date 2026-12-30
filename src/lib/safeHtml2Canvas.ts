import html2canvas, { type Options as Html2CanvasOptions } from 'html2canvas';

const UNSUPPORTED_COLOR_RE = /\b(?:oklch|oklab|lch|lab|color-mix|color)\s*\(/i;
const MULTI_VALUE_FONT_STYLE_RE = /\b(oblique)\s+[-+]?\d*\.?\d+(?:deg|grad|rad|turn)\b/gi;

const COLOR_PROPERTIES = [
  'color',
  'background-color',
  'border-top-color',
  'border-right-color',
  'border-bottom-color',
  'border-left-color',
  'outline-color',
  'text-decoration-color',
  'column-rule-color',
  'caret-color',
  'fill',
  'stroke',
  'stop-color',
  'flood-color',
  'lighting-color',
  'background-image',
  'box-shadow',
  'text-shadow',
  'border-image-source',
] as const;

let colorCtx: CanvasRenderingContext2D | null = null;
const colorCache = new Map<string, string>();

function getColorCtx(): CanvasRenderingContext2D | null {
  if (colorCtx) return colorCtx;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 1;
  c.height = 1;
  colorCtx = c.getContext('2d', { willReadFrequently: true });
  return colorCtx;
}

/**
 * Resolve any CSS color expression (including oklch, oklab, lab, lch, color-mix, color())
 * to an html2canvas-safe rgb()/rgba() string via a 1x1 2D canvas readback.
 */
function resolveColorExprToRgba(expr: string, fallback = 'rgba(0, 0, 0, 0)'): string {
  const key = expr.trim();
  const cached = colorCache.get(key);
  if (cached) return cached;

  const ctx = getColorCtx();
  if (!ctx) return fallback;

  try {
    // Paint transparent sentinel first so an unparseable expr leaves alpha=0
    // and we can distinguish real transparent from unsupported via a second probe.
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = '#010203';
    ctx.fillRect(0, 0, 1, 1);
    ctx.fillStyle = key;
    const afterSet = ctx.fillStyle;
    // If browser rejected key, fillStyle stayed '#010203' (exact lowercase hex).
    if (typeof afterSet === 'string' && afterSet.toLowerCase() === '#010203' && key.toLowerCase() !== '#010203') {
      colorCache.set(key, fallback);
      return fallback;
    }

    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = key;
    ctx.fillRect(0, 0, 1, 1);
    const data = ctx.getImageData(0, 0, 1, 1).data;
    const r = data[0];
    const g = data[1];
    const b = data[2];
    const a = Number((data[3] / 255).toFixed(3));
    const resolved = a >= 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${a})`;
    colorCache.set(key, resolved);
    return resolved;
  } catch {
    colorCache.set(key, fallback);
    return fallback;
  }
}

/**
 * Replace all occurrences of modern CSS color functions (supporting nested parentheses)
 * inside a CSS value string (e.g. gradients, shadows, borders, style blocks).
 */
function replaceModernColorFunctions(input: string, fallback = 'rgba(100, 116, 139, 0.25)'): string {
  if (!UNSUPPORTED_COLOR_RE.test(input)) return input;

  const fnNames = ['color-mix', 'oklch', 'oklab', 'lch', 'lab', 'color'];
  let out = '';
  let i = 0;

  while (i < input.length) {
    let matchedName = '';
    const lowerRest = input.slice(i, i + 12).toLowerCase();

    // Ensure we start on an identifier boundary (not inside e.g. 'background-color(')
    const prevCh = i > 0 ? input[i - 1] : '';
    const isBoundary = !/[a-z0-9_-]/i.test(prevCh);

    if (isBoundary) {
      for (const name of fnNames) {
        if (lowerRest.startsWith(name)) {
          let j = i + name.length;
          while (j < input.length && /\s/.test(input[j])) j++;
          if (input[j] === '(') {
            matchedName = input.slice(i, j);
            break;
          }
        }
      }
    }

    if (!matchedName) {
      out += input[i];
      i++;
      continue;
    }

    const openIdx = i + matchedName.length;
    let depth = 0;
    let closeIdx = -1;
    for (let k = openIdx; k < input.length; k++) {
      const ch = input[k];
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth === 0) {
          closeIdx = k;
          break;
        }
      }
    }

    if (closeIdx === -1) {
      out += input[i];
      i++;
      continue;
    }

    const expr = input.slice(i, closeIdx + 1);
    if (/var\s*\(/i.test(expr)) {
      out += fallback;
    } else {
      out += resolveColorExprToRgba(expr, fallback);
    }
    i = closeIdx + 1;
  }

  return out;
}

function sanitizeClonedTree(
  origRoot: HTMLElement,
  clonedDoc: Document,
  clonedRoot: HTMLElement
): void {
  const win = origRoot.ownerDocument.defaultView || window;

  // 1. Copy resolved rgb()/rgba() values for every element inside the captured root
  const origNodes: Element[] = [origRoot, ...Array.from(origRoot.querySelectorAll('*'))];
  const clonedNodes: Element[] = [clonedRoot, ...Array.from(clonedRoot.querySelectorAll('*'))];
  const count = Math.min(origNodes.length, clonedNodes.length);

  for (let idx = 0; idx < count; idx++) {
    const origEl = origNodes[idx];
    const clonedEl = clonedNodes[idx] as HTMLElement | SVGElement;
    if (!('style' in clonedEl) || !clonedEl.style) continue;

    let computed: CSSStyleDeclaration;
    try {
      computed = win.getComputedStyle(origEl);
    } catch {
      continue;
    }

    for (const prop of COLOR_PROPERTIES) {
      const raw = computed.getPropertyValue(prop);
      if (!raw || raw === 'none') continue;
      if (UNSUPPORTED_COLOR_RE.test(raw)) {
        const sanitized = replaceModernColorFunctions(raw, prop === 'background-color' ? 'rgba(0, 0, 0, 0)' : 'rgb(15, 23, 42)');
        // If a complex gradient/shadow still contains unsupported syntax, drop it cleanly
        if (UNSUPPORTED_COLOR_RE.test(sanitized)) {
          clonedEl.style.setProperty(prop, prop === 'background-image' || prop === 'box-shadow' || prop === 'text-shadow' ? 'none' : 'rgb(15, 23, 42)', 'important');
        } else {
          clonedEl.style.setProperty(prop, sanitized, 'important');
        }
      }
    }

    // html2canvas strictly requires a single IDENT token for font-style (rejects e.g. "oblique 14deg")
    const fontStyleRaw = computed.getPropertyValue('font-style');
    if (fontStyleRaw && MULTI_VALUE_FONT_STYLE_RE.test(fontStyleRaw)) {
      MULTI_VALUE_FONT_STYLE_RE.lastIndex = 0;
      clonedEl.style.setProperty('font-style', 'italic', 'important');
    }
    const inlineStyle = clonedEl.getAttribute('style');
    if (inlineStyle && MULTI_VALUE_FONT_STYLE_RE.test(inlineStyle)) {
      MULTI_VALUE_FONT_STYLE_RE.lastIndex = 0;
      clonedEl.setAttribute('style', inlineStyle.replace(MULTI_VALUE_FONT_STYLE_RE, 'italic'));
    }
  }

  // Also ensure cloned html/body backgrounds never throw on oklch()
  for (const host of [clonedDoc.documentElement, clonedDoc.body]) {
    if (!host) continue;
    const origHost = host === clonedDoc.documentElement ? origRoot.ownerDocument.documentElement : origRoot.ownerDocument.body;
    try {
      const c = win.getComputedStyle(origHost);
      for (const prop of ['color', 'background-color'] as const) {
        const raw = c.getPropertyValue(prop);
        if (raw && UNSUPPORTED_COLOR_RE.test(raw)) {
          host.style.setProperty(
            prop,
            replaceModernColorFunctions(raw, prop === 'background-color' ? 'rgb(255, 255, 255)' : 'rgb(15, 23, 42)'),
            'important'
          );
        }
      }
    } catch {
      // Ignore host style read errors
    }
  }

  // 2. Rewrite any modern color functions inside cloned <style> sheets so html2canvas's
  //    CSS parser never throws while reading Tailwind v4 rules or custom properties.
  const styleTags = clonedDoc.querySelectorAll('style');
  styleTags.forEach((styleTag) => {
    let css = styleTag.textContent;
    if (!css) return;
    let changed = false;
    if (UNSUPPORTED_COLOR_RE.test(css)) {
      css = replaceModernColorFunctions(css, 'rgba(100, 116, 139, 0.2)');
      changed = true;
    }
    if (MULTI_VALUE_FONT_STYLE_RE.test(css)) {
      MULTI_VALUE_FONT_STYLE_RE.lastIndex = 0;
      css = css.replace(MULTI_VALUE_FONT_STYLE_RE, 'italic');
      changed = true;
    }
    if (changed) {
      styleTag.textContent = css;
    }
  });
}

/**
 * Wrapper around html2canvas that is compatible with Tailwind CSS v4 (oklch, oklab, color-mix, etc.).
 */
export async function safeHtml2Canvas(
  element: HTMLElement,
  options: Partial<Html2CanvasOptions> = {}
): Promise<HTMLCanvasElement> {
  const userOnClone = options.onclone;
  return html2canvas(element, {
    ...options,
    onclone: (clonedDoc, clonedEl) => {
      sanitizeClonedTree(element, clonedDoc, clonedEl);
      // Guarantee the captured element is never blanked out by ancestor/self opacity:0 or offscreen clipping
      let cur: HTMLElement | null = clonedEl;
      let depth = 0;
      while (cur && depth < 6 && cur !== clonedDoc.documentElement) {
        const cs = clonedDoc.defaultView?.getComputedStyle(cur);
        if (cs) {
          if (cs.opacity === '0' || parseFloat(cs.opacity) < 0.05) {
            cur.style.opacity = '1';
          }
          if (cs.visibility === 'hidden') {
            cur.style.visibility = 'visible';
          }
          const leftVal = parseFloat(cs.left);
          if (Number.isFinite(leftVal) && leftVal < -1000) {
            cur.style.left = '0px';
            cur.style.top = '0px';
          }
        }
        cur = cur.parentElement;
        depth += 1;
      }
      if (userOnClone) {
        userOnClone(clonedDoc, clonedEl);
      }
    },
  });
}
