// Live camera barcode reading (INV-3, M8). Uses the browser's own BarcodeDetector where it has one (Android Chrome);
// elsewhere (iPhone) a WebAssembly build of ZXing, loaded only when the scanner opens and cached for offline use.
import { useEffect, useRef, useState } from 'react';
import { normalizeBarcode } from '../domain/barcode';

/** A barcode read off the camera: its digits in stored form, and as scanned (they differ for UPC-E). */
export interface ScannedCode { barcode: string; raw: string }

// BarcodeDetector isn't in TypeScript's DOM types yet.
interface NativeDetector { detect(source: CanvasImageSource): Promise<{ rawValue: string; format: string }[]> }
interface NativeDetectorClass {
  new (o: { formats: string[] }): NativeDetector;
  getSupportedFormats(): Promise<string[]>;
}

type Read = (video: HTMLVideoElement) => Promise<{ text: string; upcE: boolean } | undefined>;

const EVERY_MS = 200;

async function nativeReader(): Promise<Read | undefined> {
  const Detector = (globalThis as { BarcodeDetector?: NativeDetectorClass }).BarcodeDetector;
  if (!Detector) return undefined;
  const supported: string[] = await Detector.getSupportedFormats().catch(() => []);
  if (!supported.includes('ean_13')) return undefined;
  const d = new Detector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'].filter((f) => supported.includes(f)) });
  return async (video) => {
    const [hit] = await d.detect(video);
    return hit ? { text: hit.rawValue, upcE: hit.format === 'upc_e' } : undefined;
  };
}

async function zxingReader(): Promise<Read> {
  const [{ prepareZXingModule, readBarcodes }, { default: wasmUrl }] = await Promise.all([
    import('zxing-wasm/reader'), import('zxing-wasm/reader/zxing_reader.wasm?url')
  ]);
  // the app's own copy of the decoder, not a CDN's
  await prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) }, fireImmediately: true });
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  return async (video) => {
    const scale = Math.min(1, 960 / (video.videoWidth || 960));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    if (!canvas.width || !canvas.height) return undefined;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const [hit] = await readBarcodes(ctx.getImageData(0, 0, canvas.width, canvas.height),
      { formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE'], tryHarder: true, maxNumberOfSymbols: 1 });
    return hit?.isValid ? { text: hit.text, upcE: hit.format === 'UPCE' } : undefined;
  };
}

function cameraProblem(e: unknown): string {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'The camera is turned off for this app. Allow it in your browser’s settings, or type the numbers below.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera was found. Type the numbers under the barcode instead.';
  return 'The camera couldn’t start. Type the numbers under the barcode instead.';
}

/** The camera view. Calls `onCode` once, with the first valid barcode it reads. */
export function BarcodeScanner({ onCode }: { onCode: (c: ScannedCode) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const report = useRef(onCode);
  report.current = onCode;

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setProblem('This browser can’t use the camera. Type the numbers under the barcode instead.'); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
      } catch (e) { if (!stopped) setProblem(cameraProblem(e)); return; }
      if (stopped || !video.current) { stream.getTracks().forEach((t) => t.stop()); return; }
      video.current.srcObject = stream;
      await video.current.play().catch(() => undefined);
      const read = (await nativeReader()) ?? (await zxingReader());
      if (stopped) return;
      setReady(true);
      const tick = async () => {
        if (stopped || !video.current) return;
        const hit = await read(video.current).catch(() => undefined);
        const barcode = hit && normalizeBarcode(hit.text, hit.upcE);
        if (barcode && !stopped) { stopped = true; report.current({ barcode, raw: hit.text }); return; }
        timer = setTimeout(() => void tick(), EVERY_MS);
      };
      void tick();
    })().catch(() => { if (!stopped) setProblem('The scanner couldn’t start. Type the numbers under the barcode instead.'); });
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  if (problem) return <p role="alert" className="m-0 rounded-[14px] bg-orange-tint px-4 py-3 text-[14px] text-orange-ink">{problem}</p>;
  return (
    <div className="relative overflow-hidden rounded-[14px] bg-black">
      <video ref={video} muted playsInline aria-label="Camera" className="block aspect-[4/3] w-full object-cover" />
      <span aria-hidden className="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 -translate-y-1/2 bg-orange/80" />
      <p role="status" className="absolute inset-x-0 bottom-0 m-0 bg-black/55 px-3 py-2 text-center text-[13px] text-white">
        {ready ? 'Point the camera at the barcode' : 'Starting the camera…'}
      </p>
    </div>
  );
}
