/**
 * Browser file-download helpers for JSON backups, playtest exports, and PNG wallpapers.
 */

export function downloadJsonFile(filename, dataOrJson) {
  const json = typeof dataOrJson === 'string' ? dataOrJson : JSON.stringify(dataOrJson, null, 2);
  const file = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}

export function downloadDataUrl(filename, dataUrl) {
  let url = dataUrl;
  let objectUrl = null;
  try {
    const commaIdx = typeof dataUrl === 'string' ? dataUrl.indexOf(',') : -1;
    if (commaIdx > 0 && dataUrl.startsWith('data:')) {
      const header = dataUrl.slice(5, commaIdx);
      const mime = header.split(';')[0] || 'application/octet-stream';
      const isBase64 = header.includes(';base64');
      const raw = isBase64 ? atob(dataUrl.slice(commaIdx + 1)) : decodeURIComponent(dataUrl.slice(commaIdx + 1));
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      objectUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
      url = objectUrl;
    }
  } catch {
    url = dataUrl;
    objectUrl = null;
  }
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  if (objectUrl) setTimeout(() => URL.revokeObjectURL(objectUrl), 15000);
}
