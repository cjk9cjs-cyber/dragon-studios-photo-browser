import { useEffect, useState } from 'react';
import { api, formatBytes, formatWhen, LABELS } from './api.js';
import { FolderGlyph } from './glyphs.jsx';

function Field({ label, value }) {
  if (!value) return null;
  return (
    <div className="field">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function showExif(value) {
  if (/^\d{4}-\d{2}-\d{2}T/.test(value)) return formatWhen(value);
  return value;
}

function storedExif(asset) {
  if (!asset) return [];
  const exposure = [asset.focalLength, asset.aperture, asset.shutter, asset.iso ? `ISO ${asset.iso}` : ''].filter(Boolean).join('  ·  ');
  const dimensions = asset.width && asset.height ? `${asset.width} × ${asset.height}` : '';
  return [
    ['Taken', formatWhen(asset.takenAt)],
    ['Camera', asset.camera],
    ['Lens', asset.lens],
    ['Exposure', exposure],
    ['Dimensions', dimensions],
  ].filter(([, value]) => value).map(([label, value]) => ({ label, value }));
}

export default function Inspector({ asset, folder, onOpenFolder, selectedCount, editors, editorId, onEditorId, onPreview, onOpenEditor, onChooseEditor, onRate, onLabel, onSaveDetails, cacheEpoch = 0 }) {
  const [caption, setCaption] = useState('');
  const [keywords, setKeywords] = useState('');
  const [exif, setExif] = useState(null);
  const savedCaption = asset?.caption || '';
  const savedKeywords = (asset?.keywords || []).join(', ');
  const detailsDirty = caption !== savedCaption || keywords !== savedKeywords;

  useEffect(() => {
    setCaption(savedCaption);
    setKeywords(savedKeywords);
  }, [asset?.id, savedCaption, savedKeywords]);

  useEffect(() => {
    if (!asset?.id) {
      setExif(null);
      return undefined;
    }
    let stop = false;
    setExif(null);
    api.exif(asset.id)
      .then((data) => { if (!stop) setExif(data.tags || []); })
      .catch(() => { if (!stop) setExif([]); });
    return () => { stop = true; };
  }, [asset?.id, asset?.mtimeMs]);

  if (folder && !asset) {
    return (
      <aside className="inspector">
        <div className="folder-hero"><FolderGlyph up={folder.up} /></div>
        <h3>{folder.up ? 'Up one folder' : folder.name}</h3>
        <Field label="Type" value="Folder" />
        <Field label="Path" value={folder.path} />
        <button className="gold open-folder" onClick={() => onOpenFolder(folder.path)}>Open</button>
        <p className="fine">{folder.up ? 'Click once to open the parent folder.' : 'Double-click a folder in the grid to open it. Photos in this folder are listed beside its subfolders.'}</p>
      </aside>
    );
  }

  if (!asset) {
    return (
      <aside className="inspector">
        <div className="empty slim">
          <p>Select a photo to see its details.</p>
          <p>Right-click a photo and choose the editor you want. The original file opens in that program.</p>
        </div>
      </aside>
    );
  }

  const exifRows = exif?.length ? exif : storedExif(asset);

  function saveDetails() {
    onSaveDetails({
      caption,
      keywords: keywords.split(',').map((word) => word.trim()).filter(Boolean),
    });
  }

  return (
    <aside className="inspector">
      <button className="preview-hit" onClick={onPreview} title="Open larger view">
        <img src={`/api/assets/${asset.id}/preview?v=${asset.mtimeMs}&c=${cacheEpoch}`} alt="" />
      </button>
      <div className="edit-block">
        <div className="edit-head">
          <h2>Edit in</h2>
          {selectedCount > 1 && <span>{selectedCount} selected</span>}
        </div>
        <div className="edit-row">
          <select value={editorId || ''} onChange={(event) => onEditorId(Number(event.target.value))} disabled={!editors.length}>
            {!editors.length && <option value="">No editors found</option>}
            {editors.map((editor) => (
              <option key={editor.id} value={editor.id}>{editor.name}</option>
            ))}
          </select>
          <button className="gold" disabled={!editorId} onClick={() => onOpenEditor(editorId)}>Open</button>
        </div>
        <button className="linkish" onClick={onChooseEditor}>Choose another editor…</button>
      </div>

      <div className="rate-row" aria-label="Rating">
        {[1, 2, 3, 4, 5].map((star) => (
          <button key={star} className={asset.rating >= star ? 'star on' : 'star'} onClick={() => onRate(asset.rating === star ? 0 : star)}>{asset.rating >= star ? '★' : '☆'}</button>
        ))}
      </div>
      <div className="label-row">
        {LABELS.map((label) => (
          <button
            key={label.id}
            className={asset.colorLabel === label.id ? 'dot active' : 'dot'}
            style={{ background: label.color }}
            title={label.name}
            onClick={() => onLabel(asset.colorLabel === label.id ? null : label.id)}
          />
        ))}
      </div>

      <h3>{asset.name}</h3>
      {exifRows.length > 0 && (
        <>
          <h2 className="exif-head">EXIF</h2>
          {exifRows.map((row) => <Field key={row.label} label={row.label} value={showExif(row.value)} />)}
        </>
      )}
      {exifRows.length === 0 && exif === null && <p className="fine">Reading EXIF…</p>}
      <Field label="File" value={`${asset.ext.toUpperCase()}  ·  ${formatBytes(asset.size)}`} />
      <Field label="Folder" value={asset.folderPath} />

      <label className="stack">
        Caption
        <textarea
          value={caption}
          rows={3}
          onChange={(event) => setCaption(event.target.value)}
        />
      </label>
      <label className="stack">
        Keywords
        <textarea
          value={keywords}
          rows={2}
          onChange={(event) => setKeywords(event.target.value)}
          placeholder="portrait, studio, client"
        />
      </label>
      <div className="detail-save">
        <button className="gold" type="button" onClick={saveDetails} disabled={!detailsDirty}>Save</button>
      </div>
      <p className="fine">Separate keywords with commas. Save stores the caption and keywords in the catalog. The photo file is only changed if you edit it in another program.</p>
    </aside>
  );
}
