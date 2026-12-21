import { useEffect, useState } from 'preact/hooks';
import { getAttachment } from '../db/trips';

/** Object URL for a stored attachment; revoked when no longer shown. */
export function useAttachmentUrl(id: string | null | undefined): string {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!id) {
      setUrl('');
      return;
    }
    let u = '';
    let live = true;
    getAttachment(id).then((a) => {
      if (!live || !a) return;
      u = URL.createObjectURL(a.blob);
      setUrl(u);
    });
    return () => {
      live = false;
      if (u) URL.revokeObjectURL(u);
    };
  }, [id]);
  return url;
}
