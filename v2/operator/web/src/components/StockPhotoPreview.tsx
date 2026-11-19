import { useEffect, useState } from 'react';
import type { StockPhoto } from '../types';

type Props = { photo: StockPhoto; tag: string; large?: boolean };
export function StockPhotoPreview({ photo, tag, large = false }: Props) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [photo.status, photo.status === 'AVAILABLE' ? photo.preview_url : '']);
  const previewUrl = photo.status === 'AVAILABLE' ? photo.preview_url : null;
  const hasImage = previewUrl !== null && !broken;
  return <span className={'stock-photo ' + (large ? 'stock-photo-large ' : '') + (hasImage ? 'has-image' : 'missing')}
    role={!hasImage ? 'img' : undefined}
    aria-label={!hasImage ? 'No photograph recorded for ' + tag : undefined}>
    {hasImage
      ? <img src={previewUrl ?? ''} alt={'Recorded article photo for ' + tag}
          loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)}/>
      : <span className="photo-placeholder"><span aria-hidden="true">▧</span><small>No photo</small></span>}
  </span>;
}
