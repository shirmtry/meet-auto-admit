'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
function crc32(buf) {
  let crc = -1;
  for (const byte of buf) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ -1) >>> 0;
}
function chunk(type, data) {
  const name = Buffer.from(type);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([size, name, data, crc]);
}
const dir = path.join(__dirname, '..', 'icons');
fs.mkdirSync(dir, {recursive: true});
for (const size of [16, 32, 48, 128]) {
  const data = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rgba = [0, 0, 0, 0];
      const a = (x + 0.5) / size, b = (y + 0.5) / size;
      const radius = 0.18;
      const dx = Math.max(radius - a, 0, a - (1 - radius));
      const dy = Math.max(radius - b, 0, b - (1 - radius));
      if (dx * dx + dy * dy <= radius * radius) {
        rgba = [12, 117, 91, 255];
        const body = a > 0.18 && a < 0.62 && b > 0.3 && b < 0.7;
        const lens = a >= 0.65 && a < 0.85 && Math.abs(b - 0.5) < (a - 0.58) * 0.85;
        if (body || lens) rgba = [255, 255, 255, 255];
      }
      const index = y * (size * 4 + 1) + 1 + x * 4;
      data.set(rgba, index);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0); header.writeUInt32BE(size, 4);
  header[8] = 8; header[9] = 6;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(data)), chunk('IEND', Buffer.alloc(0))]);
  fs.writeFileSync(path.join(dir, 'icon' + size + '.png'), png);
}
console.log('Generated extension icons.');
