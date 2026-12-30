import fontkit from '@pdf-lib/fontkit';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFString,
  decodePDFRawStream,
} from 'pdf-lib';
import { sanitizeDownloadFilename } from '@/src/lib/sanitizeHtml';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1000)));
  const value = bytes / Math.pow(1000, i);
  const decimals = i === 0 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(decimals)} ${units[i]}`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = sanitizeDownloadFilename(filename);
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function downloadBytes(bytes: Uint8Array, filename: string, mime = 'application/pdf'): void {
  const isWholeArrayBuffer =
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength;
  const payload = isWholeArrayBuffer
    ? (bytes.buffer as ArrayBuffer)
    : bytes.slice().buffer;
  downloadBlob(new Blob([payload], { type: mime }), filename);
}

export function downloadText(text: string, filename: string, mime = 'text/plain;charset=utf-8'): void {
  downloadBlob(new Blob(['\uFEFF' + text], { type: mime }), filename);
}

export function baseName(filename: string): string {
  return filename.replace(/\.[^.]+$/, '') || 'document';
}

export function isPngFile(file: File): boolean {
  return file.type.toLowerCase().includes('png') || /\.png$/i.test(file.name);
}

export function isJpegFile(file: File): boolean {
  const t = file.type.toLowerCase();
  return t.includes('jpeg') || t.includes('jpg') || /\.(jpe?g)$/i.test(file.name);
}

export function getAdaptiveRenderScale(pageCount: number, maxScale = 2.6): number {
  if (pageCount > 100) return Math.min(maxScale, 1.3);
  if (pageCount > 60) return Math.min(maxScale, 1.5);
  if (pageCount > 30) return Math.min(maxScale, 1.85);
  if (pageCount > 15) return Math.min(maxScale, 2.2);
  return maxScale;
}

export function parsePageSelection(
  totalPages: number,
  fromPage: number,
  toPage: number,
  specific: string
): number[] {
  const trimmed = specific.trim();
  const result = new Set<number>();

  if (trimmed) {
    const parts = trimmed.split(/[,،\s]+/).filter(Boolean);
    for (const part of parts) {
      if (part.includes('-')) {
        const [aRaw, bRaw] = part.split('-');
        const a = parseInt(aRaw, 10);
        const b = parseInt(bRaw, 10);
        if (!Number.isNaN(a) && !Number.isNaN(b)) {
          const start = Math.max(1, Math.min(a, b));
          const end = Math.min(totalPages, Math.max(a, b));
          for (let p = start; p <= end; p++) result.add(p);
        }
      } else {
        const p = parseInt(part, 10);
        if (!Number.isNaN(p) && p >= 1 && p <= totalPages) {
          result.add(p);
        }
      }
    }
  } else {
    const start = Math.max(1, Math.min(fromPage, toPage));
    const end = Math.min(totalPages, Math.max(fromPage, toPage));
    for (let p = start; p <= end; p++) result.add(p);
  }

  return Array.from(result).sort((a, b) => a - b);
}

let cachedAmiriBytes: ArrayBuffer | null = null;

export async function embedAmiriFont(pdfDoc: PDFDocument) {
  pdfDoc.registerFontkit(fontkit);
  if (!cachedAmiriBytes) {
    const urls = [
      'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/amiri/Amiri-Regular.ttf',
      'https://fonts.gstatic.com/s/amiri/v27/J7aRnpd8CGxBHqUpvrIw74NL.ttf',
    ];
    for (const url of urls) {
      try {
        const res = await fetch(url);
        if (res.ok) {
          cachedAmiriBytes = await res.arrayBuffer();
          break;
        }
      } catch {
        // try next source
      }
    }
  }
  if (!cachedAmiriBytes) {
    throw new Error('تعذر تحميل خط Amiri من الشبكة، سيتم استخدام التصيير العربي المحلي.');
  }
  return pdfDoc.embedFont(cachedAmiriBytes, { subset: true });
}

export async function ensureArabicFontLoaded(fontName?: string): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  try {
    const primary = fontName ? fontName.split(',')[0].replace(/['"]/g, '').trim() : '';
    const tasks: Promise<unknown>[] = [
      document.fonts.load('400 24px Amiri'),
      document.fonts.load('700 24px Amiri'),
      document.fonts.load('600 24px Cairo'),
    ];
    if (primary && !['Amiri', 'Cairo'].includes(primary)) {
      tasks.push(
        document.fonts.load(`400 24px "${primary}"`),
        document.fonts.load(`700 24px "${primary}"`)
      );
    }
    await Promise.allSettled(tasks);
  } catch {
    // ignore font load errors offline
  }
}

export function yieldToMain(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export function releaseCanvas(canvas: HTMLCanvasElement | null | undefined): void {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}

export function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime = 'image/png',
  quality?: number
): Promise<Blob> {
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
          return;
        }
        const bytes = dataUrlToUint8Array(canvas.toDataURL(mime, quality));
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        resolve(new Blob([copy], { type: mime }));
      },
      mime,
      quality
    );
  });
}

export async function canvasToBytes(
  canvas: HTMLCanvasElement,
  mime = 'image/png',
  quality?: number
): Promise<Uint8Array> {
  const blob = await canvasToBlob(canvas, mime, quality);
  return new Uint8Array(await blob.arrayBuffer());
}

export function downscaleCanvas(
  source: HTMLCanvasElement,
  factor: number
): HTMLCanvasElement {
  const w = Math.max(1, Math.round(source.width * factor));
  const h = Math.max(1, Math.round(source.height * factor));
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, w, h);
  return out;
}

export interface PdfCompressionInspectInfo {
  totalPages: number;
  totalImageStreams: number;
  totalImageBytes: number;
  compressibleJpegRefs: PDFRef[];
  compressibleJpegBytes: number;
}

function isSimpleDctFilter(dict: PDFDict): boolean {
  const filter = dict.get(PDFName.of('Filter'));
  if (!filter) return false;
  if (filter === PDFName.of('DCTDecode')) return true;
  if (filter instanceof PDFArray && filter.size() === 1) {
    return filter.get(0) === PDFName.of('DCTDecode');
  }
  return false;
}

function isSafeJpegColorSpace(doc: PDFDocument, dict: PDFDict): boolean {
  const cs = dict.lookup(PDFName.of('ColorSpace'));
  if (!cs) return true;
  if (cs === PDFName.of('DeviceRGB') || cs === PDFName.of('DeviceGray')) return true;
  if (cs instanceof PDFArray && cs.size() >= 2) {
    const csName = cs.get(0);
    if (csName === PDFName.of('ICCBased')) {
      const profileRef = cs.get(1);
      const profileObj = doc.context.lookup(profileRef);
      if (profileObj instanceof PDFRawStream) {
        const nObj = profileObj.dict.lookupMaybe(PDFName.of('N'), PDFNumber);
        if (nObj && (nObj.asNumber() === 3 || nObj.asNumber() === 1)) {
          return true;
        }
      }
    }
  }
  return false;
}

export function inspectPdfCompressionInfo(doc: PDFDocument): PdfCompressionInspectInfo {
  const totalPages = doc.getPageCount();
  let totalImageStreams = 0;
  let totalImageBytes = 0;
  const compressibleJpegRefs: PDFRef[] = [];
  let compressibleJpegBytes = 0;

  const subtypeName = PDFName.of('Subtype');
  const imageName = PDFName.of('Image');
  const widthName = PDFName.of('Width');
  const heightName = PDFName.of('Height');

  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const subtype = obj.dict.lookupMaybe(subtypeName, PDFName);
    if (subtype !== imageName) continue;

    const rawLen = obj.getContentsSize();
    totalImageStreams += 1;
    totalImageBytes += rawLen;

    if (rawLen < 8_000) continue;
    if (
      obj.dict.has(PDFName.of('SMask')) ||
      obj.dict.has(PDFName.of('ImageMask')) ||
      obj.dict.has(PDFName.of('Mask')) ||
      obj.dict.has(PDFName.of('Decode'))
    ) {
      continue;
    }
    if (!isSimpleDctFilter(obj.dict) || !isSafeJpegColorSpace(doc, obj.dict)) {
      continue;
    }
    const wNum = obj.dict.lookupMaybe(widthName, PDFNumber)?.asNumber() ?? 0;
    const hNum = obj.dict.lookupMaybe(heightName, PDFNumber)?.asNumber() ?? 0;
    if (wNum < 80 || hNum < 80 || wNum * hNum < 25_000) continue;

    compressibleJpegRefs.push(ref);
    compressibleJpegBytes += rawLen;
  }

  return {
    totalPages,
    totalImageStreams,
    totalImageBytes,
    compressibleJpegRefs,
    compressibleJpegBytes,
  };
}

async function decodeJpegBitmap(bytes: Uint8Array): Promise<ImageBitmap | null> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: 'image/jpeg' });
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob);
    } catch {
      return null;
    }
  }
  return null;
}

export async function recompressPdfEmbeddedImages(
  doc: PDFDocument,
  refs: PDFRef[],
  opts?: {
    maxDim?: number;
    quality?: number;
    grayscale?: boolean;
    minRatio?: number;
    onProgress?: (pct: number) => void;
  }
): Promise<{ replacedCount: number; savedBytes: number }> {
  const maxDim = opts?.maxDim ?? 1450;
  const quality = opts?.quality ?? 0.72;
  const grayscale = opts?.grayscale ?? false;
  const minRatio = opts?.minRatio ?? 0.92;
  let replacedCount = 0;
  let savedBytes = 0;

  for (let i = 0; i < refs.length; i++) {
    const ref = refs[i];
    const obj = doc.context.lookup(ref);
    if (!(obj instanceof PDFRawStream)) continue;

    const origBytes = obj.getContents();
    if (origBytes.byteLength < 8_000) continue;

    let bitmap: ImageBitmap | null = null;
    let canvas: HTMLCanvasElement | null = null;
    try {
      bitmap = await decodeJpegBitmap(origBytes);
      if (!bitmap || bitmap.width < 80 || bitmap.height < 80) continue;

      const scaleFactor = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      const targetW = Math.max(1, Math.round(bitmap.width * scaleFactor));
      const targetH = Math.max(1, Math.round(bitmap.height * scaleFactor));

      canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      if (grayscale && typeof ctx.filter === 'string') {
        ctx.filter = 'grayscale(100%) contrast(120%)';
      }
      ctx.drawImage(bitmap, 0, 0, targetW, targetH);
      if (grayscale && typeof ctx.filter === 'string') {
        ctx.filter = 'none';
      }

      const newJpg = await canvasToBytes(canvas, 'image/jpeg', quality);
      if (newJpg.byteLength > 0 && newJpg.byteLength < origBytes.byteLength * minRatio) {
        const nextDict = obj.dict.clone(doc.context);
        nextDict.set(PDFName.of('Width'), PDFNumber.of(targetW));
        nextDict.set(PDFName.of('Height'), PDFNumber.of(targetH));
        nextDict.set(PDFName.of('Filter'), PDFName.of('DCTDecode'));
        nextDict.set(PDFName.of('ColorSpace'), PDFName.of('DeviceRGB'));
        nextDict.set(PDFName.of('BitsPerComponent'), PDFNumber.of(8));
        nextDict.set(PDFName.of('Length'), PDFNumber.of(newJpg.byteLength));
        nextDict.delete(PDFName.of('DecodeParms'));

        doc.context.assign(ref, PDFRawStream.of(nextDict, newJpg));
        replacedCount += 1;
        savedBytes += origBytes.byteLength - newJpg.byteLength;
      }
    } catch {
      // Skip any non-standard image stream without breaking the document
    } finally {
      if (bitmap) {
        try {
          bitmap.close();
        } catch {
          // ignore
        }
      }
      releaseCanvas(canvas);
    }

    if (opts?.onProgress) {
      opts.onProgress(Math.round(((i + 1) / Math.max(1, refs.length)) * 100));
    }
    if ((i + 1) % 4 === 0) {
      await yieldToMain();
    }
  }

  return { replacedCount, savedBytes };
}

export async function renderArabicTextToPngBytes(options: {
  text: string;
  fontSize?: number;
  color?: string;
  fontFamily?: string;
  backgroundColor?: string;
  borderColor?: string;
  paddingX?: number;
  paddingY?: number;
  bold?: boolean;
  italic?: boolean;
  strokeColor?: string;
  strokeWidth?: number;
  textAlign?: 'auto' | 'center';
  maxWidth?: number;
  scale?: number;
}): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const {
    text,
    fontSize = 28,
    color = '#0f172a',
    fontFamily,
    backgroundColor,
    borderColor,
    paddingX = 16,
    paddingY = 10,
    bold = false,
    italic = false,
    strokeColor,
    strokeWidth = 3,
    textAlign = 'auto',
    maxWidth = 900,
    scale = 2.4,
  } = options;

  await ensureArabicFontLoaded(fontFamily);

  const isRtlScript = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(text);
  const resolvedFont =
    fontFamily ??
    (isRtlScript
      ? 'Amiri, Cairo, "Noto Sans Arabic", system-ui, sans-serif'
      : 'system-ui, -apple-system, "Noto Sans", Cairo, sans-serif');

  const probe = document.createElement('canvas');
  const pCtx = probe.getContext('2d')!;
  const fontDecl = `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${fontSize}px ${resolvedFont}`;
  pCtx.font = fontDecl;

  const rawLines = text.split('\n');
  const lines: string[] = [];
  for (const rawLine of rawLines) {
    const words = rawLine.split(/\s+/);
    let current = '';
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (pCtx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = word;
      } else {
        current = test;
      }
    }
    lines.push(current);
  }

  const maxLineWidth = Math.max(
    40,
    ...lines.map((l) => pCtx.measureText(l).width)
  );
  const lineHeight = fontSize * 1.48;
  const width = Math.ceil(maxLineWidth + paddingX * 2);
  const height = Math.ceil(lines.length * lineHeight + paddingY * 2);

  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.scale(scale, scale);

  if (backgroundColor) {
    ctx.fillStyle = backgroundColor;
    ctx.beginPath();
    ctx.roundRect(1, 1, width - 2, height - 2, 12);
    ctx.fill();
  }
  if (borderColor) {
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(1.5, 1.5, width - 3, height - 3, 12);
    ctx.stroke();
  }

  ctx.font = fontDecl;
  ctx.fillStyle = color;
  ctx.textBaseline = 'top';
  ctx.direction = isRtlScript ? 'rtl' : 'ltr';
  const useCenter = textAlign === 'center';
  ctx.textAlign = useCenter ? 'center' : isRtlScript ? 'right' : 'left';

  lines.forEach((line, idx) => {
    const x = useCenter ? width / 2 : isRtlScript ? width - paddingX : paddingX;
    const y = paddingY + idx * lineHeight;
    if (strokeColor) {
      ctx.lineJoin = 'round';
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = Math.max(1.5, strokeWidth);
      ctx.strokeText(line, x, y);
    }
    ctx.fillText(line, x, y);
  });

  const bytes = await canvasToBytes(canvas, 'image/png');
  releaseCanvas(canvas);
  releaseCanvas(probe);
  return { bytes, width, height };
}

export async function renderArabicTextToPng(options: {
  text: string;
  fontSize?: number;
  color?: string;
  fontFamily?: string;
  backgroundColor?: string;
  borderColor?: string;
  paddingX?: number;
  paddingY?: number;
  bold?: boolean;
  italic?: boolean;
  maxWidth?: number;
  scale?: number;
}): Promise<{ dataUrl: string; width: number; height: number }> {
  const { bytes, width, height } = await renderArabicTextToPngBytes(options);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const dataUrl = await new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(new Blob([copy], { type: 'image/png' }));
  });
  return { dataUrl, width, height };
}

export function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export async function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('تعذرت قراءة الملف.'));
    reader.readAsDataURL(file);
  });
}

// Local AES-256-GCM encryption for Nova PDF locked containers
const NOVA_LOCK_MARKER = 'NOVA_PDF_AES256_V1:';
export const NOVA_LOCK_V2_MARKER = 'NOVA_PDF_AES256_V2';
const NOVA_VAULT_MAGIC = [0x4e, 0x4f, 0x56, 0x41, 0x56, 0x32]; // "NOVAV2"

function safeDecodePdfTextObj(obj: unknown): string {
  if (!obj) return '';
  if (obj instanceof PDFHexString || obj instanceof PDFString) {
    const bytes = obj.asBytes();
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      let out = '';
      for (let i = 2; i + 1 < bytes.length; i += 2) {
        out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
      }
      return out;
    }
    let out = '';
    for (let i = 0; i < bytes.length; i++) {
      out += String.fromCharCode(bytes[i]);
    }
    return out;
  }
  return '';
}

export function safeGetPdfSubject(doc: PDFDocument): string {
  try {
    const infoRef = doc.context.trailerInfo.Info;
    if (!infoRef) return '';
    const infoDict = doc.context.lookupMaybe(infoRef, PDFDict);
    if (!infoDict) return '';
    const subjObj = infoDict.get(PDFName.of('Subject'));
    return safeDecodePdfTextObj(subjObj);
  } catch {
    return '';
  }
}

function extractNovaVaultV2Attachment(doc: PDFDocument): Uint8Array | null {
  try {
    const names = doc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
    const ef = names?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict);
    const efNames = ef?.lookupMaybe(PDFName.of('Names'), PDFArray);
    if (!efNames) return null;
    for (let i = 0; i + 1 < efNames.size(); i += 2) {
      const nameStr = safeDecodePdfTextObj(efNames.get(i));
      const fileSpec = doc.context.lookupMaybe(efNames.get(i + 1), PDFDict);
      const efDict = fileSpec?.lookupMaybe(PDFName.of('EF'), PDFDict);
      const rawStreamObj = efDict?.lookup(PDFName.of('F'));
      const stream = rawStreamObj instanceof PDFRawStream ? rawStreamObj : null;
      if (!stream) continue;
      const decoded = decodePDFRawStream(stream).decode();
      const hasMagic =
        decoded.length > NOVA_VAULT_MAGIC.length + 28 &&
        NOVA_VAULT_MAGIC.every((b, idx) => decoded[idx] === b);
      if (hasMagic || nameStr === 'nova-vault.bin') {
        return decoded;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function hasRawPdfEncryptMarker(bytes: Uint8Array): boolean {
  const headSlice = bytes.subarray(0, Math.min(bytes.length, 4096));
  const tailSlice = bytes.subarray(Math.max(0, bytes.length - 65536));
  const decoder = new TextDecoder('latin1');
  return /\/Encrypt\b/.test(decoder.decode(tailSlice)) || /\/Encrypt\b/.test(decoder.decode(headSlice));
}

export async function encryptBytesToVaultBinary(
  data: Uint8Array,
  password: string
): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 120000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );
  const plain = new Uint8Array(data.byteLength);
  plain.set(data);
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
  const combined = new Uint8Array(
    NOVA_VAULT_MAGIC.length + salt.length + iv.length + cipher.byteLength
  );
  combined.set(NOVA_VAULT_MAGIC, 0);
  combined.set(salt, NOVA_VAULT_MAGIC.length);
  combined.set(iv, NOVA_VAULT_MAGIC.length + salt.length);
  combined.set(new Uint8Array(cipher), NOVA_VAULT_MAGIC.length + salt.length + iv.length);
  return combined;
}

async function decryptSaltIvCipher(
  salt: Uint8Array,
  iv: Uint8Array,
  cipher: Uint8Array,
  password: string
): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt.slice(), iterations: 120000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv.slice() },
    key,
    cipher.slice()
  );
  return new Uint8Array(decrypted);
}

export async function encryptBytesWithPassword(
  data: Uint8Array,
  password: string
): Promise<string> {
  const bin = await encryptBytesToVaultBinary(data, password);
  const combined = bin.subarray(NOVA_VAULT_MAGIC.length);

  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < combined.length; i += chunk) {
    binary += String.fromCharCode(...combined.subarray(i, i + chunk));
  }
  return NOVA_LOCK_MARKER + btoa(binary);
}

export async function decryptBytesFromLockedPdf(
  pdfBytes: Uint8Array,
  password: string
): Promise<Uint8Array | null> {
  const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  const v2Bin = extractNovaVaultV2Attachment(doc);
  if (v2Bin) {
    try {
      const offset = NOVA_VAULT_MAGIC.every((b, idx) => v2Bin[idx] === b)
        ? NOVA_VAULT_MAGIC.length
        : 0;
      const salt = v2Bin.subarray(offset, offset + 16);
      const iv = v2Bin.subarray(offset + 16, offset + 28);
      const cipher = v2Bin.subarray(offset + 28);
      return await decryptSaltIvCipher(salt, iv, cipher, password);
    } catch {
      throw new Error('كلمة المرور غير صحيحة أو الملف تالف.');
    }
  }

  const subject = safeGetPdfSubject(doc);
  if (!subject.startsWith(NOVA_LOCK_MARKER)) {
    return null;
  }

  try {
    const b64 = subject.slice(NOVA_LOCK_MARKER.length);
    const bin = atob(b64);
    const combined = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) combined[i] = bin.charCodeAt(i);

    const salt = combined.subarray(0, 16);
    const iv = combined.subarray(16, 28);
    const cipher = combined.subarray(28);
    return await decryptSaltIvCipher(salt, iv, cipher, password);
  } catch {
    throw new Error('كلمة المرور غير صحيحة أو الملف تالف.');
  }
}

export function isNovaLockedMarker(subject: string | undefined): boolean {
  return Boolean(
    subject &&
      (subject.startsWith(NOVA_LOCK_MARKER) || subject === NOVA_LOCK_V2_MARKER)
  );
}

export function isNovaVaultPdf(doc: PDFDocument): boolean {
  return isNovaLockedMarker(safeGetPdfSubject(doc)) || extractNovaVaultV2Attachment(doc) !== null;
}

// Detect PDFs whose embedded font CMap / ToUnicode table produces corrupted Arabic characters
export function detectGarbledPdfText(rawText: string): {
  isGarbled: boolean;
  isEmpty: boolean;
  reason: string;
} {
  const stripped = rawText
    .replace(/---\s*صفحة\s*\d+\s*---/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (stripped.length < 20) {
    return {
      isGarbled: true,
      isEmpty: true,
      reason: 'هذا الملف ممسوح ضوئياً (صور) أو لا يحتوي على طبقة نصية قابلة للنسخ.',
    };
  }

  // Dammatan / Kasratan / Fathatan appearing in the middle of words or after spaces (broken font CMap)
  const midWordTanween = (stripped.match(/[\u0621-\u064A][\u064B\u064C\u064D][\u0621-\u064A]/g) || []).length;
  const standaloneDiacritics = (stripped.match(/(?:^|[\s(\[«"'])[\u064B-\u0655]/g) || []).length;
  // Combining Hamza Above/Below (U+0653-0655) preceded by space or non-carrier letters (e.g. ف ٔ / زٔ / بٔ / ـٔ)
  const badCombiningHamza = (stripped.match(/[^\u0627\u0648\u064A\u0649][\u0653-\u0655]/g) || []).length;
  // Ta Marbuta (ة) can NEVER precede another Arabic letter inside the same word (e.g. عجبةةا / مةةن / بةالمجلس)
  const medialTaMarbuta = (stripped.match(/ة[\u0621-\u064A]/g) || []).length;
  // Doubled Ta Marbuta (ةة) is strictly impossible in Arabic and signals broken CMap glyph substitution
  const doubleTaMarbuta = (stripped.match(/ةة/g) || []).length;
  // Shadda on Alef or Ta Marbuta (impossible in valid Arabic)
  const badShadda = (stripped.match(/[اأإآىة]\u0651/g) || []).length;
  // Corrupted CMap repeated glyph substitution (e.g. كززز / مززن / المززؤثرات / المرحلةةة)
  const tripleArabic = (stripped.match(/([\u0621-\u064A])\1\1/g) || []).length;
  const doubleZay = (stripped.match(/[\u0621-\u064A]زز|زز[\u0621-\u064A]/g) || []).length;
  // Reversed Lam-Alef artifacts (e.g. االحتالل / األجاب / األثبد)
  const flippedLamAlef = (stripped.match(/(?:^|\s)اال[\u0621-\u064A]|ا[أإآ]ل/g) || []).length;
  // Broken CMap substituting Lam (ل) with Alef (ا), e.g. جااس / وجااس / معااها / ااقص / معاأة
  const brokenDoubleAlef = (
    stripped.match(/(?:^|\s)اا[\u0621-\u064A]|[\u0621-\u064A]اا[\u0621-\u064A]/g) || []
  ).length;
  const midWordAlefHamza = (stripped.match(/[\u0621-\u064A]ا[أإ][\u0621-\u064A]/g) || []).length;
  // Visually reversed Arabic tokens (leading ة/ى or reversed short particles like يف/نم/ىلإ/ىلع)
  const reversedArabicTokens = (
    stripped.match(/(?:^|\s)(?:[ةى][\u0621-\u064A]{2,}|يف|نم|ىلإ|ىلع|ىتح|دعب|لبق)(?=\s|$)/g) || []
  ).length;
  // Excessive isolated 1-letter Arabic fragments produced by broken CMap spacing (e.g. ا كر / ف ق)
  const isolatedArabicLetters = (stripped.match(/(?:^|\s)[ابتثجحخدذرزسشصضطظعغفقكلمنهيءأإآىة](?=\s|$)/g) || []).length;
  const replacementChars = (stripped.match(/[\uFFFD\uE000-\uF8FF]/g) || []).length;

  if (
    midWordTanween >= 2 ||
    standaloneDiacritics >= 2 ||
    badCombiningHamza >= 2 ||
    medialTaMarbuta >= 2 ||
    doubleTaMarbuta >= 1 ||
    badShadda >= 2 ||
    tripleArabic >= 1 ||
    doubleZay >= 2 ||
    flippedLamAlef >= 2 ||
    brokenDoubleAlef >= 2 ||
    midWordAlefHamza >= 2 ||
    reversedArabicTokens >= 3 ||
    isolatedArabicLetters >= 5 ||
    replacementChars >= 3
  ) {
    return {
      isGarbled: true,
      isEmpty: false,
      reason:
        'تم اكتشاف تلف أو عكس في ترميز خط ملف PDF الأصلي، وتم تفعيل القراءة البصرية الدقيقة (OCR) تلقائياً لاستخراج الحروف الصحيحة كما تظهر في الصفحات.',
    };
  }

  return { isGarbled: false, isEmpty: false, reason: '' };
}

// Arabic Text Fixer utility
export function fixArabicText(
  input: string,
  opts: {
    reverseLines?: boolean;
    reverseWords?: boolean;
    fixSpaces?: boolean;
    fixPunctuation?: boolean;
    normalizeAlif?: boolean;
    removeTatweel?: boolean;
    removeDiacritics?: boolean;
    mergeLines?: boolean;
    prettifyBullets?: boolean;
    normalizeDigits?: 'keep' | 'arabic' | 'western';
  }
): string {
  let text = input
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/[\uFB50-\uFDFF\uFE70-\uFEFF]/g, (ch) => ch.normalize('NFKC'))
    .replace(/األ/g, 'الأ')
    .replace(/اإل/g, 'الإ')
    .replace(/اآل/g, 'الآ');

  if (opts.removeTatweel) {
    text = text.replace(/\u0640+/g, '');
  }

  if (opts.removeDiacritics) {
    text = text.replace(/[\u064B-\u065F\u0670]/g, '');
  }

  if (opts.normalizeAlif) {
    text = text.replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي');
  }

  if (opts.reverseLines) {
    text = text
      .split('\n')
      .map((line) => Array.from(line).reverse().join(''))
      .join('\n');
  }

  if (opts.reverseWords) {
    text = text
      .split('\n')
      .map((line) => line.split(/\s+/).reverse().join(' '))
      .join('\n');
  }

  if (opts.prettifyBullets) {
    text = text
      .split('\n')
      .map((line) => line.replace(/^\s*(?:\*\s*)+/, '• '))
      .join('\n');
  }

  if (opts.mergeLines) {
    const rawLines = text.split('\n');
    const merged: string[] = [];
    for (let i = 0; i < rawLines.length; i++) {
      const cur = rawLines[i].trim();
      if (!cur) {
        if (merged[merged.length - 1] !== '') merged.push('');
        continue;
      }
      const isHeader = /^---+\s*صفحة\s*\d+\s*---+$/.test(cur);
      const isBullet = /^(?:•|\*|-|\d+[.)-])\s+/.test(cur);
      const prev = merged[merged.length - 1];
      const prevWasHeaderOrEmpty =
        !prev || /^---+\s*صفحة\s*\d+\s*---+$/.test(prev);
      const prevEndedSentence = /[.!؟:؛»)"']\s*$/.test(prev || '');

      if (isHeader || isBullet || prevWasHeaderOrEmpty || prevEndedSentence) {
        merged.push(cur);
      } else {
        merged[merged.length - 1] = `${prev} ${cur}`;
      }
    }
    text = merged.join('\n');
  }

  if (opts.fixSpaces) {
    text = text
      .replace(/[ \t]+/g, ' ')
      .replace(/\s+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  if (opts.fixPunctuation) {
    text = text
      .replace(/\s+([،؛:.!؟,])/g, '$1')
      .replace(/,(\s*[\u0600-\u06FF])/g, '،$1')
      .replace(/\?(\s*[\u0600-\u06FF])/g, '؟$1')
      .replace(/;(\s*[\u0600-\u06FF])/g, '؛$1')
      .replace(/([،؛:.!؟])([^\s\d\n])/g, '$1 $2');
  }

  if (opts.normalizeDigits === 'arabic') {
    const map = '٠١٢٣٤٥٦٧٨٩';
    text = text.replace(/[0-9]/g, (d) => map[Number(d)]);
  } else if (opts.normalizeDigits === 'western') {
    text = text.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  }

  return text;
}

// Local extractive AI helpers (100% browser-side, zero upload)
const STOP_WORDS = new Set([
  // Arabic
  'في', 'من', 'إلى', 'على', 'عن', 'مع', 'هذا', 'هذه', 'ذلك', 'تلك', 'التي', 'الذي',
  'الذين', 'اللذين', 'كما', 'أو', 'ثم', 'لكن', 'بل', 'قد', 'لقد', 'كان', 'كانت',
  'يكون', 'تكون', 'أن', 'إن', 'ما', 'لا', 'لم', 'لن', 'هو', 'هي', 'هم', 'هن',
  'نحن', 'أنت', 'أنا', 'بعد', 'قبل', 'بين', 'عند', 'كل', 'بعض', 'غير', 'خلال',
  // English
  'the', 'and', 'for', 'that', 'this', 'with', 'are', 'was', 'were', 'have', 'has',
  'from', 'not', 'but', 'into', 'about', 'can', 'will', 'your', 'their', 'they',
  // Spanish / French / Portuguese
  'que', 'los', 'las', 'por', 'para', 'con', 'una', 'uno', 'del', 'les', 'des', 'une',
  'est', 'dans', 'pour', 'pas', 'sur', 'com', 'uma', 'dos', 'das', 'mais',
  // Russian
  'что', 'как', 'это', 'для', 'или', 'при', 'все', 'его', 'она', 'они', 'был', 'была',
  // Hindi / Urdu / Bengali
  'और', 'है', 'हैं', 'के', 'की', 'को', 'में', 'से', 'पर', 'इस', 'यह', 'वह',
  'اور', 'ہے', 'ہیں', 'کے', 'کی', 'کو', 'میں', 'سے', 'پر', 'یہ', 'وہ',
  'এবং', 'এই', 'তার', 'জন্য', 'হয়', 'করা', 'করে', 'থেকে',
]);

export function localSummarizeText(
  text: string,
  ratio = 0.3
): { summary: string; keySentences: string[]; keywords: string[]; wordCount: number } {
  const cleaned = text.replace(/[ \t\r]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
  if (!cleaned) {
    return { summary: '', keySentences: [], keywords: [], wordCount: 0 };
  }
  const hasCjk = /[\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/.test(cleaned);
  const words = hasCjk
    ? cleaned.match(/[\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]{2,4}|[\p{L}\p{N}]+/gu) || []
    : cleaned.split(/\s+/).filter(Boolean);
  const wordCount = words.length;

  const freq = new Map<string, number>();
  for (const w of words) {
    const norm = w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const minLen = hasCjk ? 2 : 3;
    if (norm.length < minLen || STOP_WORDS.has(norm)) continue;
    freq.set(norm, (freq.get(norm) || 0) + 1);
  }

  const keywords = Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([w]) => w);

  const sentences = cleaned
    .split(/(?:(?<=[.!?؟。！？])\s*|\n+)/)
    .map((s) => s.trim())
    .filter((s) => s.length > (hasCjk ? 8 : 18));

  if (sentences.length <= 2) {
    return {
      summary: cleaned.replace(/\n+/g, ' '),
      keySentences: sentences,
      keywords,
      wordCount,
    };
  }

  const scored = sentences.map((sentence, index) => {
    const tokens = hasCjk
      ? sentence.match(/[\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]{2,4}|[\p{L}\p{N}]+/gu) || []
      : sentence.split(/\s+/);
    let score = 0;
    for (const t of tokens) {
      const norm = t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
      score += freq.get(norm) || 0;
    }
    const normalizedScore = score / Math.max(4, Math.sqrt(tokens.length));
    const positionBoost = index === 0 ? 1.25 : index < 3 ? 1.1 : 1;
    return { sentence, index, score: normalizedScore * positionBoost };
  });

  const keep = Math.max(2, Math.min(sentences.length, Math.ceil(sentences.length * ratio)));
  const top = scored
    .sort((a, b) => b.score - a.score)
    .slice(0, keep)
    .sort((a, b) => a.index - b.index);

  const keySentences = top.map((t) => t.sentence);
  return {
    summary: keySentences.join(' '),
    keySentences,
    keywords,
    wordCount,
  };
}

export interface ReviewQuestion {
  type: 'mcq' | 'tf' | 'essay';
  question: string;
  options?: string[];
  answer: string;
  source: string;
}

const QUIZ_I18N: Record<
  string,
  {
    fillBlank: string;
    tfPrefix: string;
    trueLabel: string;
    falseLabel: string;
    essay: (term: string) => string;
    optPrefix: string;
    fallbackPool: string[];
  }
> = {
  ar: {
    fillBlank: 'أكمل العبارة التالية:',
    tfPrefix: 'صح أم خطأ:',
    trueLabel: 'صحيح',
    falseLabel: 'خطأ',
    essay: (t) => `اشرح باختصار المقصود بعبارة "${t}" كما وردت في المستند.`,
    optPrefix: 'خيار',
    fallbackPool: ['المفهوم', 'النظام', 'العملية', 'التحليل', 'النتيجة'],
  },
  en: {
    fillBlank: 'Fill in the blank:',
    tfPrefix: 'True or False:',
    trueLabel: 'True',
    falseLabel: 'False',
    essay: (t) => `Briefly explain the meaning of "${t}" as used in the document.`,
    optPrefix: 'Option',
    fallbackPool: ['concept', 'system', 'process', 'analysis', 'result'],
  },
  zh: {
    fillBlank: '填空：',
    tfPrefix: '判断正误：',
    trueLabel: '正确',
    falseLabel: '错误',
    essay: (t) => `简要说明文档中“${t}”的含义。`,
    optPrefix: '选项',
    fallbackPool: ['概念', '系统', '流程', '分析', '结果'],
  },
  hi: {
    fillBlank: 'रिक्त स्थान भरें:',
    tfPrefix: 'सही या गलत:',
    trueLabel: 'सही',
    falseLabel: 'गलत',
    essay: (t) => `दस्तावेज़ में "${t}" का अर्थ संक्षेप में समझाइए।`,
    optPrefix: 'विकल्प',
    fallbackPool: ['अवधारणा', 'प्रणाली', 'प्रक्रिया', 'विश्लेषण', 'परिणाम'],
  },
  es: {
    fillBlank: 'Completa el espacio en blanco:',
    tfPrefix: 'Verdadero o Falso:',
    trueLabel: 'Verdadero',
    falseLabel: 'Falso',
    essay: (t) => `Explica brevemente el significado de "${t}" según el documento.`,
    optPrefix: 'Opción',
    fallbackPool: ['concepto', 'sistema', 'proceso', 'análisis', 'resultado'],
  },
  fr: {
    fillBlank: 'Complétez la phrase :',
    tfPrefix: 'Vrai ou Faux :',
    trueLabel: 'Vrai',
    falseLabel: 'Faux',
    essay: (t) => `Expliquez brièvement le sens de « ${t} » dans le document.`,
    optPrefix: 'Option',
    fallbackPool: ['concept', 'système', 'processus', 'analyse', 'résultat'],
  },
  bn: {
    fillBlank: 'শূন্যস্থান পূরণ করুন:',
    tfPrefix: 'সত্য না মিথ্যা:',
    trueLabel: 'সত্য',
    falseLabel: 'মিথ্যা',
    essay: (t) => `নথিতে ব্যবহৃত "${t}" শব্দটির অর্থ সংক্ষেপে ব্যাখ্যা করুন।`,
    optPrefix: 'বিকল্প',
    fallbackPool: ['ধারণা', 'ব্যবস্থা', 'প্রক্রিয়া', 'বিশ্লেষণ', 'ফলাফল'],
  },
  pt: {
    fillBlank: 'Preencha a lacuna:',
    tfPrefix: 'Verdadeiro ou Falso:',
    trueLabel: 'Verdadeiro',
    falseLabel: 'Falso',
    essay: (t) => `Explique brevemente o significado de "${t}" conforme o documento.`,
    optPrefix: 'Opção',
    fallbackPool: ['conceito', 'sistema', 'processo', 'análise', 'resultado'],
  },
  ru: {
    fillBlank: 'Заполните пропуск:',
    tfPrefix: 'Верно или неверно:',
    trueLabel: 'Верно',
    falseLabel: 'Неверно',
    essay: (t) => `Кратко объясните значение «${t}» в контексте документа.`,
    optPrefix: 'Вариант',
    fallbackPool: ['концепция', 'система', 'процесс', 'анализ', 'результат'],
  },
  ur: {
    fillBlank: 'خالی جگہ پُر کریں:',
    tfPrefix: 'درست یا غلط:',
    trueLabel: 'درست',
    falseLabel: 'غلط',
    essay: (t) => `دستاویز میں "${t}" کا مطلب مختصراً بیان کریں۔`,
    optPrefix: 'آپشن',
    fallbackPool: ['تصور', 'نظام', 'عمل', 'تجزیہ', 'نتیجہ'],
  },
};

export function localGenerateQuestions(
  text: string,
  count = 6,
  lang = 'ar'
): ReviewQuestion[] {
  const { keySentences, keywords } = localSummarizeText(text, 0.7);
  const questions: ReviewQuestion[] = [];
  const hasCjk = /[\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/.test(text);
  const qStrings = QUIZ_I18N[lang] ?? QUIZ_I18N.en;
  const pool = keywords.length >= 4 ? keywords : qStrings.fallbackPool;

  for (let i = 0; i < keySentences.length && questions.length < count; i++) {
    const sentence = keySentences[i];
    const words = (
      hasCjk
        ? sentence.match(/[\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]{2,4}|[\p{L}\p{N}]+/gu) || []
        : sentence.split(/\s+/)
    )
      .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ''))
      .filter((w) => w.length >= (hasCjk ? 2 : 4) && !STOP_WORDS.has(w.toLowerCase()));

    const target = words.find((w) => keywords.includes(w.toLowerCase())) || words[0];
    if (!target) continue;

    const kind = i % 3;
    if (kind === 0) {
      const blanked = sentence.replace(target, '________');
      const distractors = pool.filter((k) => k !== target.toLowerCase()).slice(0, 3);
      while (distractors.length < 3) distractors.push(`${qStrings.optPrefix} ${distractors.length + 1}`);
      const options = [...distractors];
      options.splice((i + target.length) % 4, 0, target);
      questions.push({
        type: 'mcq',
        question: `${qStrings.fillBlank} ${blanked}`,
        options,
        answer: target,
        source: sentence,
      });
    } else if (kind === 1) {
      questions.push({
        type: 'tf',
        question: `${qStrings.tfPrefix} ${sentence}`,
        options: [qStrings.trueLabel, qStrings.falseLabel],
        answer: qStrings.trueLabel,
        source: sentence,
      });
    } else {
      questions.push({
        type: 'essay',
        question: qStrings.essay(target),
        answer: sentence,
        source: sentence,
      });
    }
  }

  return questions.slice(0, count);
}

// Build 500+ ready-to-use signature names (Arabic & international combinations)
const FIRST_NAMES_AR = [
  'محمد', 'أحمد', 'علي', 'عمر', 'خالد', 'يوسف', 'إبراهيم', 'عبدالله', 'سعد', 'فهد',
  'ناصر', 'سلطان', 'فيصل', 'ماجد', 'طارق', 'زياد', 'كريم', 'حسن', 'حسين', 'مصطفى',
  'ياسر', 'سامي', 'رامي', 'بلال', 'هشام', 'سارة', 'نورة', 'مريم', 'فاطمة', 'عائشة',
  'ليلى', 'ريم', 'هند', 'منى', 'دانة', 'شهد', 'جود', 'لمى', 'أمل', 'رنا',
];

const LAST_NAMES_AR = [
  'العلي', 'الأحمد', 'المنصور', 'الحسن', 'الخطيب', 'السعيد', 'الشريف', 'الخالدي',
  'العتيبي', 'القحطاني', 'الشمري', 'الزهراني', 'الغامدي', 'المالكي', 'الدوسري',
];

export const SIGNATURE_PRESET_NAMES: string[] = (() => {
  const list: string[] = [];
  for (const first of FIRST_NAMES_AR) {
    for (const last of LAST_NAMES_AR) {
      list.push(`${first} ${last}`);
    }
  }
  return list; // 40 * 15 = 600 ready Arabic signature names
})();
