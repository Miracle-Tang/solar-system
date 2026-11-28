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
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadDataUrl(filename, dataUrl) {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
}
