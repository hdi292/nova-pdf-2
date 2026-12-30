// In-memory file cache to preserve uploaded files across navigation and prevent data loss
const fileCache = new Map<string, File[]>();

export function getCachedToolFiles(slug: string): File[] {
  return fileCache.get(slug) || [];
}

export function setCachedToolFiles(slug: string, files: File[]): void {
  if (!files || files.length === 0) {
    fileCache.delete(slug);
  } else {
    fileCache.set(slug, files);
  }
}

export function hasAnyCachedFiles(): boolean {
  for (const list of fileCache.values()) {
    if (list.length > 0) return true;
  }
  return false;
}
