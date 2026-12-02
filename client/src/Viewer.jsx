import { useEffect, useState } from 'react';
import { formatWhen } from './api.js';

const MODES = [
  { id: 'fit', label: 'Fit' },
  { id: 'width', label: 'Fit width' },
  { id: 'actual', label: '100%' },
];

export default function Viewer({ asset, index, total, onClose, onPrev, onNext, onContext, onRate, cacheEpoch = 0 }) {
  const [mode, setMode] = useState(() => {
    try {
      return localStorage.getItem('ds.fit') || 'fit';
    } catch {
      return 'fit';
    }
  });
  const [zoom, setZoom] = useState(100);
  const [natural, setNatural] = useState({ width: 0, height: 0 });

  useEffect(() => {
    setNatural({ width: 0, height: 0 });
  }, [asset.id]);

  useEffect(() => {
    try {
      localStorage.setItem('ds.fit', mode);
    } catch {
      // The window can still resize the photo if storage is blocked.
    }
  }, [mode]);

  function setZoomMode(next) {
    const clamped = Math.max(10, Math.min(400, next));
    setZoom(clamped);
    setMode('zoom');
  }

  useEffect(() => {
    function onKey(event) {
      const tag = event.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (event.key === 'Escape') onClose();
      else if (event.key === 'ArrowLeft') onPrev();
      else if (event.key === 'ArrowRight') onNext();
      else if (event.key === 'f' || event.key === 'F') setMode('fit');
      else if (event.key === '=' || event.key === '+') setZoomMode((mode === 'zoom' ? zoom : 100) + 25);
      else if (event.key === '-' || event.key === '_') setZoomMode((mode === 'zoom' ? zoom : 100) - 25);
      else if (/^[1-5]$/.test(event.key)) onRate(Number(event.key));
      else if (event.key === '0') onRate(0);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, onClose, onNext, onPrev, onRate, zoom]);

  const scale = mode === 'actual' ? 1 : zoom / 100;
  const sized = mode === 'zoom' || mode === 'actual';
  const imageStyle = sized && natural.width
    ? { width: Math.round(natural.width * scale), height: Math.round(natural.height * scale) }
    : undefined;

  return (
    <div className={`viewer mode-${mode}`} onContextMenu={(event) => onContext(event, asset)}>
      <header>
        <div>
          <strong>{asset.name}</strong>
          <span>{formatWhen(asset.takenAt)} · {index + 1} of {total}</span>
        </div>
        <div className="viewer-actions">
          <div className="segment" role="group" aria-label="Image size">
            {MODES.map((item) => (
              <button key={item.id} className={mode === item.id ? 'on' : ''} onClick={() => setMode(item.id)}>{item.label}</button>
            ))}
          </div>
          <button onClick={() => setZoomMode((mode === 'zoom' ? zoom : 100) - 25)} title="Smaller">−</button>
          <span className="zoom-readout">{mode === 'fit' ? 'Fit' : mode === 'width' ? 'Width' : `${Math.round(scale * 100)}%`}</span>
          <button onClick={() => setZoomMode((mode === 'zoom' ? zoom : 100) + 25)} title="Larger">+</button>
          <button onClick={onPrev} disabled={index <= 0}>Previous</button>
          <button onClick={onNext} disabled={index >= total - 1}>Next</button>
          <button className="viewer-close" onClick={onClose} title="Close this photo">✕ Close</button>
        </div>
      </header>
      <figure>
        <img
          key={asset.id}
          src={`/api/assets/${asset.id}/preview?v=${asset.mtimeMs}&c=${cacheEpoch}`}
          alt={asset.name}
          style={imageStyle}
          onLoad={(event) => setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
        />
      </figure>
    </div>
  );
}
