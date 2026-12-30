import type JSZip from 'jszip';

const DANGEROUS_ELEMENTS = new Set([
  'script',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'base',
  'basefont',
  'bgsound',
  'link',
  'meta',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'option',
  'svg',
  'math',
  'template',
  'noscript',
  'title',
  'plaintext',
  'xmp',
  'listing',
  'isindex',
  'marquee',
  'portal',
  'slot',
]);

const URL_ATTRS = new Set([
  'href',
  'src',
  'action',
  'formaction',
  'poster',
  'background',
  'cite',
  'xlink:href',
  'data',
]);

const CLOBBER_PROPS = new Set([
  'window',
  'document',
  'location',
  'self',
  'top',
  'parent',
  'frames',
  'globalThis',
  'cookie',
  'localStorage',
  'sessionStorage',
  'fetch',
  'XMLHttpRequest',
  'eval',
  'Function',
]);

const SAFE_RASTER_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=\s]+$/i;
const DANGEROUS_CSS_RE =
  /(expression\s*\(|javascript:|vbscript:|behavior\s*:|-moz-binding|@import|@namespace|@charset)/i;

export function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function escapeCsvCell(raw: string): string {
  let val = String(raw ?? '');
  // Neutralize spreadsheet formula triggers (=, +, -, @, tab, CR) even after leading whitespace
  if (/^[\s]*[=+\-@\t\r]/.test(val)) {
    val = `'${val}`;
  }
  return `"${val.replace(/"/g, '""')}"`;
}

export function sanitizeDownloadFilename(rawName: string, fallback = 'document.pdf'): string {
  const cleaned = String(rawName ?? '')
    // Strip path separators, ASCII control chars, and Unicode bidi override chars (e.g. U+202E)
    .replace(/[\\/\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069<>:"|?*]+/g, '-')
    .replace(/^\.+/, '')
    .trim();
  return (cleaned || fallback).slice(0, 180);
}

/**
 * Normalizes CSS by stripping comments and decoding CSS hex/backslash escapes
 * so obfuscated constructs like "u\72l(...)" or "/*x*\/@import" cannot bypass filters.
 */
function normalizeCssForInspection(rawCss: string): string {
  const withoutComments = rawCss.replace(/\/\*[\s\S]*?\*\//g, '');
  return withoutComments
    .replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_, hex: string) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/\\([^\n\r\f0-9a-fA-F])/g, '$1');
}

function sanitizeCssUrlReferences(cssText: string): string {
  // Block CSS image-set() and rewrite url(...) to allow ONLY inline raster data:image/* URIs
  return cssText
    .replace(/-webkit-image-set\s*\([^)]*\)|image-set\s*\([^)]*\)/gi, 'none')
    .replace(/url\s*\(\s*(['"]?)(.*?)\1\s*\)/gi, (_, __, inner: string) => {
      const compact = inner.replace(/[\u0000-\u0020]+/g, '').trim();
      return SAFE_RASTER_DATA_IMAGE_RE.test(compact) ? `url("${compact}")` : 'none';
    });
}

function sanitizeStyleBlock(cssText: string): string {
  if (!cssText) return '';
  const normalized = normalizeCssForInspection(cssText)
    .replace(/<\s*\/?\s*style[^>]*>/gi, '')
    .replace(/@import[^;\n}]*[;\n}]?/gi, '')
    .replace(/@namespace[^;\n}]*[;\n}]?/gi, '')
    .replace(/@charset[^;\n}]*[;\n}]?/gi, '')
    .replace(/expression\s*\([^)]*\)/gi, 'none')
    .replace(/-moz-binding\s*:[^;\n}]*;?/gi, '')
    .replace(/behavior\s*:[^;\n}]*;?/gi, '')
    .replace(/(javascript|vbscript)\s*:/gi, 'invalid:');
  return sanitizeCssUrlReferences(normalized);
}

export function isSafeUrl(
  rawUrl: string,
  options: { allowBlob?: boolean; allowDataImage?: boolean } = {}
): boolean {
  const { allowBlob = false, allowDataImage = true } = options;
  // Strip ASCII control characters and whitespace so obfuscated schemes like "java\tscript:" cannot pass
  const normalized = rawUrl.replace(/[\u0000-\u0020]+/g, '').trim();
  if (!normalized) return false;

  if (normalized.startsWith('#') || (normalized.startsWith('/') && !normalized.startsWith('//'))) {
    return true;
  }

  const lower = normalized.toLowerCase();
  if (lower.startsWith('http://') || lower.startsWith('https://')) {
    return true;
  }
  if (allowBlob && lower.startsWith('blob:')) {
    return true;
  }
  if (allowDataImage && SAFE_RASTER_DATA_IMAGE_RE.test(normalized)) {
    return true;
  }
  return false;
}

function sanitizeInlineStyle(styleValue: string): string {
  if (!styleValue) return '';
  const normalized = normalizeCssForInspection(styleValue);
  if (DANGEROUS_CSS_RE.test(normalized)) return '';
  const cleaned = sanitizeCssUrlReferences(normalized);
  return DANGEROUS_CSS_RE.test(cleaned) ? '' : cleaned;
}

export function sanitizeHtmlFragment(
  rawHtml: string,
  options: { allowStyle?: boolean; allowBlobImages?: boolean } = {}
): string {
  const { allowStyle = false, allowBlobImages = false } = options;
  if (!rawHtml || typeof rawHtml !== 'string') return '';

  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');

  // Remove HTML comment nodes as defense-in-depth
  const commentWalker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_COMMENT);
  const comments: Node[] = [];
  let cNode = commentWalker.nextNode();
  while (cNode) {
    comments.push(cNode);
    cNode = commentWalker.nextNode();
  }
  for (const comment of comments) {
    comment.parentNode?.removeChild(comment);
  }

  const allNodes = Array.from(doc.body.querySelectorAll('*'));
  for (const el of allNodes) {
    const tag = el.tagName.toLowerCase();
    if (DANGEROUS_ELEMENTS.has(tag) || (tag === 'style' && !allowStyle)) {
      el.remove();
      continue;
    }

    if (tag === 'style' && allowStyle) {
      el.textContent = sanitizeStyleBlock(el.textContent || '');
      continue;
    }

    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (
        name.startsWith('on') ||
        name === 'srcdoc' ||
        name === 'xmlns' ||
        name === 'srcset' ||
        name === 'ping'
      ) {
        el.removeAttribute(attr.name);
        continue;
      }

      if ((name === 'id' || name === 'name') && CLOBBER_PROPS.has(attr.value.trim())) {
        el.removeAttribute(attr.name);
        continue;
      }

      if (name === 'style') {
        const cleanStyle = sanitizeInlineStyle(attr.value);
        if (cleanStyle) {
          el.setAttribute('style', cleanStyle);
        } else {
          el.removeAttribute(attr.name);
        }
        continue;
      }

      if (URL_ATTRS.has(name)) {
        const safe = isSafeUrl(attr.value, {
          allowBlob: allowBlobImages && name === 'src',
          allowDataImage: name === 'src',
        });
        if (!safe) {
          el.removeAttribute(attr.name);
        }
      }
    }

    if (tag === 'a' && el.hasAttribute('target')) {
      el.setAttribute('rel', 'noopener noreferrer');
    }
  }

  return doc.body.innerHTML;
}

export function resolveSafeZipEntryPath(baseDir: string, rawTarget: string): string | null {
  const cleanTarget = rawTarget.replace(/\\/g, '/').trim();
  if (!cleanTarget || cleanTarget.includes('\0')) return null;

  const combined = cleanTarget.startsWith('/')
    ? cleanTarget.slice(1)
    : `${baseDir.replace(/\/+$/, '')}/${cleanTarget}`;

  const stack: string[] = [];
  for (const seg of combined.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (stack.length === 0) return null;
      stack.pop();
    } else {
      stack.push(seg);
    }
  }
  if (stack.length === 0) return null;
  const resolved = stack.join('/');
  if (baseDir && !resolved.startsWith(`${baseDir.split('/')[0]}/`)) {
    return null;
  }
  return resolved;
}

export function assertSafeZipArchive(
  zip: JSZip,
  options: { maxEntries?: number; maxUncompressedBytes?: number } = {}
): void {
  const { maxEntries = 2000, maxUncompressedBytes = 160 * 1024 * 1024 } = options;
  const entries = Object.values(zip.files);
  if (entries.length > maxEntries) {
    throw new Error('Archive exceeds maximum safe entry count.');
  }
  let declaredBytes = 0;
  for (const entry of entries) {
    const internal = entry as unknown as { _data?: { uncompressedSize?: number } };
    const size = internal?._data?.uncompressedSize;
    if (typeof size === 'number' && Number.isFinite(size) && size > 0) {
      declaredBytes += size;
      if (declaredBytes > maxUncompressedBytes) {
        throw new Error('Archive exceeds maximum safe uncompressed size.');
      }
    }
  }
}

export function isSafeRasterMediaBytes(entryPath: string, bytes: Uint8Array): string | null {
  const lower = entryPath.toLowerCase();
  if (lower.endsWith('.svg') || lower.endsWith('.svgz')) return null;

  // PNG magic
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'image/png';
  }
  // JPEG magic
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // GIF magic
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46
  ) {
    return 'image/gif';
  }
  // WEBP magic ("RIFF....WEBP")
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  // BMP magic
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return 'image/bmp';
  }
  return null;
}

