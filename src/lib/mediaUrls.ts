export function extractGoogleDriveFileId(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  try {
    const parsed = new URL(trimmed);
    if (!parsed.hostname.includes('drive.google.com')) {
      return null;
    }
    const fileMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (fileMatch?.[1]) {
      return fileMatch[1];
    }
    const idParam = parsed.searchParams.get('id');
    if (idParam && /^[a-zA-Z0-9_-]+$/.test(idParam)) {
      return idParam;
    }
    return null;
  } catch {
    return null;
  }
}

export function resolvePdfPreviewUrl(rawUrl: string): string {
  const fileId = extractGoogleDriveFileId(rawUrl);
  if (fileId) {
    return `https://drive.google.com/file/d/${fileId}/preview`;
  }
  return rawUrl.trim();
}

export function resolveImageDisplayUrl(rawUrl: string): string {
  const fileId = extractGoogleDriveFileId(rawUrl);
  if (fileId) {
    return `https://drive.google.com/thumbnail?id=${fileId}&sz=w1600`;
  }
  return rawUrl.trim();
}

export function resolveFileDownloadUrl(rawUrl: string): string {
  const fileId = extractGoogleDriveFileId(rawUrl);
  if (fileId) {
    return `https://drive.google.com/uc?export=download&id=${fileId}`;
  }
  return rawUrl.trim();
}
