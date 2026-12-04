// A fake camera for Chromium (--use-file-for-fake-video-capture): one Y4M frame showing an EAN-13 barcode, drawn
// here so the test needs no image tools. The app reads it exactly as it would a real camera.
import { writeFileSync } from 'node:fs';

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const R = L.map((c) => [...c].map((b) => (b === '1' ? '0' : '1')).join(''));   // L inverted
const G = R.map((c) => [...c].reverse().join(''));                                // R reversed
// Which of the first six digits use the G code, by the barcode's first digit.
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

/** EAN-13 as bars: '1' black, '0' white, one character per module. */
export function ean13Modules(code: string): string {
  if (!/^\d{13}$/.test(code)) throw new Error(`not 13 digits: ${code}`);
  const d = [...code].map(Number);
  const parity = PARITY[d[0]!]!;
  let bars = '101';
  for (let i = 1; i <= 6; i++) bars += (parity[i - 1] === 'L' ? L : G)[d[i]!]!;
  bars += '01010';
  for (let i = 7; i <= 12; i++) bars += R[d[i]!]!;
  return bars + '101';
}

/** Write a 640×480 Y4M file (4:2:0) of the barcode, black on white, centred. */
export function writeBarcodeVideo(path: string, code: string, width = 640, height = 480): void {
  const bars = ean13Modules(code);
  const scale = Math.floor((width * 0.8) / bars.length);
  const left = Math.floor((width - bars.length * scale) / 2);
  const top = Math.floor(height * 0.3), bottom = Math.floor(height * 0.7);
  const y = Buffer.alloc(width * height, 235);
  for (let row = top; row < bottom; row++) {
    for (let m = 0; m < bars.length; m++) {
      if (bars[m] === '1') y.fill(16, row * width + left + m * scale, row * width + left + (m + 1) * scale);
    }
  }
  const chroma = Buffer.alloc((width / 2) * (height / 2) * 2, 128);
  const header = Buffer.from(`YUV4MPEG2 W${width} H${height} F10:1 Ip A1:1 C420jpeg\nFRAME\n`);
  writeFileSync(path, Buffer.concat([header, y, chroma]));
}
