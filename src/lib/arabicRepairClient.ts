export interface RepairArabicProgress {
  done: number;
  total: number;
}

const CHUNK_SIZE = 25;
const MAX_BLOCKS_TOTAL = 150;

/**
 * Calls same-origin /api/repair-arabic to reconstruct corrupted Arabic text
 * (e.g. broken CMap substitutions, swapped lam-alef, duplicated words inside lines).
 * Only extracted text strings are sent; the original file never leaves the browser.
 */
export async function repairArabicBlocksViaApi(
  blocks: string[],
  onProgress?: (p: RepairArabicProgress) => void
): Promise<string[]> {
  const limited = blocks.slice(0, MAX_BLOCKS_TOTAL);
  const out = [...blocks];
  const totalChunks = Math.max(1, Math.ceil(limited.length / CHUNK_SIZE));

  for (let c = 0; c < totalChunks; c++) {
    const start = c * CHUNK_SIZE;
    const end = Math.min(limited.length, start + CHUNK_SIZE);
    const slice = limited.slice(start, end);

    const res = await fetch('/api/repair-arabic', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ blocks: slice }),
    });

    if (!res.ok) {
      let msg = 'تعذر الاتصال بخدمة إصلاح النص العربي.';
      try {
        const data = (await res.json()) as { error?: string };
        if (data?.error) msg = data.error;
      } catch {
        // ignore JSON parse error
      }
      throw new Error(msg);
    }

    const data = (await res.json()) as { blocks?: unknown };
    if (!Array.isArray(data.blocks)) {
      throw new Error('استجابة غير صالحة من خدمة إصلاح النص العربي.');
    }

    for (let i = 0; i < slice.length; i++) {
      const candidate = data.blocks[i];
      if (typeof candidate === 'string' && candidate.trim().length > 0) {
        out[start + i] = candidate.trim();
      }
    }

    if (onProgress) {
      onProgress({ done: end, total: limited.length });
    }
  }

  return out;
}
