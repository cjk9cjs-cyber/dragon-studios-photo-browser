export const RAW_EXTS = new Set([
  '3fr', 'ari', 'arw', 'bay', 'cap', 'cr2', 'cr3', 'crw', 'dcr', 'dcs', 'dng',
  'drf', 'eip', 'erf', 'fff', 'iiq', 'k25', 'kdc', 'mef', 'mos', 'mrw', 'nef',
  'nrw', 'obm', 'orf', 'pef', 'raf', 'raw', 'rw2', 'rwl', 'rwz', 'sr2', 'srf',
  'srw', 'x3f',
]);

export const RASTER_EXTS = new Set([
  'jpg', 'jpeg', 'jpe', 'jfif', 'png', 'gif', 'bmp', 'dib', 'tif', 'tiff',
  'webp', 'avif', 'heic', 'heif', 'jxl', 'psd', 'psb', 'jp2', 'j2k', 'tga',
]);

export const LABELS = ['red', 'yellow', 'green', 'blue', 'purple', 'orange'];

export function extension(name) {
  const i = String(name).lastIndexOf('.');
  if (i <= 0) return '';
  return name.slice(i + 1).toLowerCase();
}

export function isRaw(ext) {
  return RAW_EXTS.has(ext);
}

export function isPhoto(ext) {
  return RAW_EXTS.has(ext) || RASTER_EXTS.has(ext);
}
