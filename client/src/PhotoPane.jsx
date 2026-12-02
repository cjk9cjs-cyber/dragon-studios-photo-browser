import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { formatBytes, formatWhen, LABELS } from './api.js';
import { FolderGlyph } from './glyphs.jsx';

function labelColor(id) {
  return LABELS.find((label) => label.id === id)?.color;
}

function Thumb({ asset, cacheEpoch }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <div className="thumb-fallback">{asset.raw ? 'RAW' : asset.ext.toUpperCase()}</div>;
  }
  return (
    <img
      src={`/api/assets/${asset.id}/thumb?v=${asset.mtimeMs}&c=${cacheEpoch}`}
      alt=""
      draggable="false"
      onError={() => setFailed(true)}
    />
  );
}

const PhotoPane = forwardRef(function PhotoPane({
  entries,
  view,
  cell,
  selected,
  focusId,
  sort,
  dir,
  hotkeys,
  empty,
  cacheEpoch = 0,
  onSelect,
  onOpen,
  onContext,
  onSort,
  showPlace = false,
}, ref) {
  const scrollerRef = useRef(null);
  const [box, setBox] = useState({ width: 800, height: 600, scrollTop: 0 });

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return undefined;
    const measure = () => setBox((current) => ({ ...current, width: el.clientWidth, height: el.clientHeight }));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    const onScroll = () => setBox((current) => ({ ...current, scrollTop: el.scrollTop }));
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', onScroll);
    };
  }, []);

  const gap = 10;
  const columns = view === 'list' ? 1 : Math.max(1, Math.floor((box.width - 20) / (cell + gap)));
  const rowHeight = view === 'list' ? 40 : cell + 46;
  const rowCount = view === 'list' ? entries.length : Math.ceil(entries.length / columns);

  function reveal(index) {
    const el = scrollerRef.current;
    if (!el || index < 0) return;
    const row = view === 'list' ? index : Math.floor(index / columns);
    const top = row * rowHeight + (view === 'list' ? 34 : 0);
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + rowHeight > el.scrollTop + el.clientHeight) el.scrollTop = top - el.clientHeight + rowHeight + 8;
  }

  useImperativeHandle(ref, () => ({ reveal }), [columns, rowHeight, view]);

  useEffect(() => {
    if (!hotkeys) return undefined;
    function onKey(event) {
      const tag = event.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const current = Math.max(0, entries.findIndex((entry) => entry.id === focusId));
      let next = current;
      if (event.key === 'ArrowRight') next = Math.min(entries.length - 1, current + 1);
      else if (event.key === 'ArrowLeft') next = Math.max(0, current - 1);
      else if (event.key === 'ArrowDown') next = Math.min(entries.length - 1, current + columns);
      else if (event.key === 'ArrowUp') next = Math.max(0, current - columns);
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = entries.length - 1;
      else if (event.key === 'Enter' && entries[current]) {
        event.preventDefault();
        onOpen(entries[current]);
        return;
      } else return;
      event.preventDefault();
      if (!entries[next]) return;
      onSelect(entries[next], next, { only: true });
      reveal(next);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [columns, entries, focusId, hotkeys, onOpen, onSelect, rowHeight, view]);

  const start = Math.max(0, Math.floor(box.scrollTop / rowHeight) - 3);
  const end = Math.min(rowCount, Math.ceil((box.scrollTop + box.height) / rowHeight) + 4);

  function rowBody(entry) {
    if (entry.type === 'folder') {
      return (
        <>
          <span className="list-name">
            <i className="swatch" />
            <FolderGlyph up={entry.up} />
            <em title={entry.path}>{entry.up ? 'Up one folder' : entry.name}</em>
            <b>Folder</b>
          </span>
          <span />
          <span>Folder</span>
          <span />
          <span />
          <span />
        </>
      );
    }
    const asset = entry.asset;
    return (
      <>
        <span className="list-name">
          <i className="swatch" style={{ background: labelColor(asset.colorLabel) || 'transparent' }} />
          <Thumb asset={asset} cacheEpoch={cacheEpoch} />
          <em title={asset.name}>{asset.name}</em>
          {asset.raw && <b>RAW</b>}
        </span>
        <span>{formatWhen(asset.takenAt)}</span>
        <span className="mono">{asset.ext.toUpperCase()}</span>
        <span>{formatBytes(asset.size)}</span>
        <span title={asset.lens || ''}>{asset.camera || ''}</span>
        <span>{asset.rating ? '★'.repeat(asset.rating) : ''}</span>
      </>
    );
  }

  let body;
  if (!entries.length) {
    body = <div className="empty">{empty}</div>;
  } else if (view === 'list') {
    const slice = entries.slice(start, end);
    body = (
      <div className="list" style={{ height: rowCount * rowHeight + 34 }}>
        <div className="list-head">
          {['name', 'taken', 'type', 'size', 'camera', 'rating'].map((column) => (
            <button key={column} className={sort === column ? 'sorted' : ''} onClick={() => onSort(column)}>
              {column === 'taken' ? 'Taken' : column[0].toUpperCase() + column.slice(1)}
              {sort === column ? (dir === 'asc' ? ' ↑' : ' ↓') : ''}
            </button>
          ))}
        </div>
        <div style={{ transform: `translateY(${start * rowHeight}px)` }}>
          {slice.map((entry, offset) => {
            const index = start + offset;
            return (
              <div
                key={entry.id}
                data-id={entry.id}
                className={selected.has(entry.id) ? 'list-row selected' : 'list-row'}
                onClick={(event) => {
                  if (entry.up) onOpen(entry);
                  else onSelect(entry, index, event);
                }}
                onDoubleClick={() => onOpen(entry)}
                onContextMenu={(event) => onContext(event, entry)}
              >
                {rowBody(entry)}
              </div>
            );
          })}
        </div>
      </div>
    );
  } else {
    const items = [];
    for (let row = start; row < end; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const index = row * columns + column;
        if (index >= entries.length) break;
        items.push({ entry: entries[index], index, row, column });
      }
    }
    body = (
      <div className="grid-canvas" style={{ height: rowCount * rowHeight }}>
        {items.map(({ entry, index, row, column }) => (
          <button
            key={entry.id}
            data-id={entry.id}
            type="button"
            className={`${selected.has(entry.id) ? 'cell selected' : 'cell'}${entry.type === 'folder' ? ' folder-cell' : ''}`}
            style={{
              width: cell,
              height: cell + 36,
              transform: `translate(${10 + column * (cell + gap)}px, ${row * rowHeight}px)`,
              boxShadow: entry.asset?.colorLabel ? `inset 3px 0 0 ${labelColor(entry.asset.colorLabel)}` : undefined,
            }}
            onClick={(event) => {
              if (entry.up) onOpen(entry);
              else onSelect(entry, index, event);
            }}
            onDoubleClick={() => onOpen(entry)}
            onContextMenu={(event) => onContext(event, entry)}
          >
            <span className={entry.type === 'folder' ? 'frame folder-frame' : 'frame'} style={{ height: cell - 8 }}>
              {entry.type === 'folder' ? <FolderGlyph up={entry.up} /> : <Thumb asset={entry.asset} cacheEpoch={cacheEpoch} />}
              {entry.asset?.raw && <em className="badge">RAW</em>}
              {entry.asset?.rating > 0 && <em className="stars">{'★'.repeat(entry.asset.rating)}</em>}
            </span>
            <span className="caption" title={entry.path}>{entry.up ? 'Up one folder' : entry.name}</span>
            <span className="sub">
              {entry.type === 'folder'
                ? 'Folder'
                : (showPlace && entry.asset.folderPath
                  ? entry.asset.folderPath.split('\\').filter(Boolean).at(-1)
                  : (formatWhen(entry.asset.takenAt) || entry.asset.ext.toUpperCase()))}
            </span>
          </button>
        ))}
      </div>
    );
  }

  return (
    <div className="photos" ref={scrollerRef} onContextMenu={(event) => event.preventDefault()}>
      {body}
    </div>
  );
});

export default PhotoPane;
