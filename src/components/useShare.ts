// Sends a shared item through the phone's share sheet: readable text, with the file the other phone's app opens.
// Where the browser can't share files, the file is downloaded and the text copied, so it can be sent by hand.
import { useCallback, useState } from 'react';
import { db } from '../data/db';
import { shareMessage, type SharePack } from '../data/share';

export type ShareResult = 'shared' | 'cancelled' | 'downloaded';

export async function shareOut(pack: SharePack): Promise<ShareResult> {
  const { title, text, fileName } = await shareMessage(db, pack);
  // text/plain with a .txt name: browsers that check file types allow it
  const file = new File([JSON.stringify(pack)], fileName, { type: 'text/plain' });
  if (typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ title, text, files: [file] }); return 'shared'; }
    catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
      throw e;
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = fileName;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  try { await navigator.clipboard.writeText(text); } catch { /* the file is what matters */ }
  return 'downloaded';
}

/** One share at a time, with a line to show afterwards when there's something to say. */
export function useShare() {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const share = useCallback(async (make: () => Promise<SharePack>) => {
    setBusy(true); setNote(null);
    try {
      const r = await shareOut(await make());
      if (r === 'downloaded') setNote('This browser can’t share files, so the file was saved to your downloads and the text copied. Send both to the other phone.');
    } catch (e) {
      setNote(e instanceof Error && e.message ? `Couldn’t share: ${e.message}` : 'Couldn’t share. Try again.');
    } finally { setBusy(false); }
  }, []);
  return { share, busy, note };
}
