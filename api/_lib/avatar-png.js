import { AVATAR_PNG } from './avatar-art.js';

// /avatar/<picture>-<colour>.png — a teacher's avatar in their colour.

const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

const mix = (a, b, k) => a.map((x, i) => Math.round(x * (1 - k) + b[i] * k));

// null for a name or a colour that is not one of ours.
export function avatarPng(file) {
  const [, key, hex] = /^([a-z]+)-([0-9a-f]{6})\.png$/i.exec(String(file || '')) || [];
  if (!key || !Object.hasOwn(AVATAR_PNG, key)) return null;
  const color = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
  // The same two shades the pages use (avatarHtml in js/ui.js).
  const patch = mix(color, [255, 255, 255], 0.5);
  const line = mix(color, [27, 18, 64], 0.45);

  const png = Buffer.from(AVATAR_PNG[key], 'base64');
  for (let at = 8; at < png.length;) {
    const size = png.readUInt32BE(at);
    const type = png.toString('latin1', at + 4, at + 8);
    if (type === 'PLTE' || type === 'tRNS') {
      for (let i = 0; i < 256; i++) {
        const a = (i >> 4) / 15, b = (i & 15) / 15;
        const alpha = b + a * (1 - b);
        if (type === 'tRNS') png[at + 8 + i] = Math.round(alpha * 255);
        else for (let c = 0; c < 3; c++) png[at + 8 + i * 3 + c] = alpha ? Math.round((line[c] * b + patch[c] * a * (1 - b)) / alpha) : 255;
      }
      png.writeUInt32BE(crc32(png.subarray(at + 4, at + 8 + size)), at + 8 + size);
    }
    at += 12 + size;
  }
  return png;
}
