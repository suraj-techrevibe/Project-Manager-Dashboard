import { useEffect, useState } from 'react';

/**
 * An <img> that says so when the file can't be loaded, instead of leaving the browser's
 * broken-image placeholder. A missing file usually means it was deleted from storage or the
 * link points at the wrong host, so the tile keeps the link clickable but explains itself.
 */
export function SafeImage({ src, alt, className = '' }: { src: string; alt: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);

  if (failed) {
    return (
      <div
        className={`flex items-center justify-center bg-slate-100 px-1 text-center text-[11px] leading-tight text-slate-500 ${className}`}
        title="This image could not be loaded. It may have been deleted, so upload it again."
      >
        Image unavailable
      </div>
    );
  }

  return <img src={src} alt={alt} loading="lazy" className={className} onError={() => setFailed(true)} />;
}
