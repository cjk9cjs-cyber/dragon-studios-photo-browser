export function FolderGlyph({ up = false }) {
  return (
    <svg className="folder-glyph" viewBox="0 0 64 48" aria-hidden="true">
      <path d="M2 12.5A4.5 4.5 0 0 1 6.5 8h16.2a4 4 0 0 1 3.1 1.5L29 14h28.5A4.5 4.5 0 0 1 62 18.5v21A4.5 4.5 0 0 1 57.5 44h-51A4.5 4.5 0 0 1 2 39.5v-27Z" />
      {up && <path className="up" d="M32 36V22m0 0-6 6m6-6 6 6" />}
    </svg>
  );
}
