// An image's pixel size from the first bytes of the file (PNG, JPEG, GIF, WebP), no dependencies.
// Also says whether it can be transparent (PNG with an alpha channel or tRNS, WebP with alpha):
// a transparent picture is usually a logo, not an event photo.

/** @returns {{format:string,width:number,height:number,alpha:boolean}|null} null when the header can't be read (yet). */
export function imageSize(buf) {
  if (!buf || buf.length < 10) return null;
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  if (b[0] === 0x89 && b.toString("ascii", 1, 4) === "PNG") return pngSize(b);
  if (b[0] === 0xff && b[1] === 0xd8) return jpegSize(b);
  if (b.toString("ascii", 0, 3) === "GIF" && b.length >= 10) return { format: "gif", width: b.readUInt16LE(6), height: b.readUInt16LE(8), alpha: false };
  if (b.length >= 30 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return webpSize(b);
  return null;
}

function pngSize(b) {
  if (b.length < 26 || b.toString("ascii", 12, 16) !== "IHDR") return null;
  const width = b.readUInt32BE(16);
  const height = b.readUInt32BE(20);
  const colorType = b[25];
  let alpha = colorType === 4 || colorType === 6;
  // A tRNS chunk (transparency for palette or RGB images) comes before the first IDAT.
  for (let i = 33; !alpha && i + 8 <= b.length;) {
    const len = b.readUInt32BE(i);
    const type = b.toString("ascii", i + 4, i + 8);
    if (type === "tRNS") alpha = true;
    if (type === "IDAT" || type === "IEND") break;
    i += 12 + len;
  }
  return { format: "png", width, height, alpha };
}

function jpegSize(b) {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const marker = b[i + 1];
    if (marker === 0xff) { i++; continue; }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    const len = b.readUInt16BE(i + 2);
    // SOF0..SOF15 hold the frame size; C4 (DHT), C8 (JPG) and CC (DAC) are not frames.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { format: "jpeg", width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5), alpha: false };
    }
    if (marker === 0xda || marker === 0xd9) return null; // image data reached without a frame header
    i += 2 + len;
  }
  return null;
}

function webpSize(b) {
  const kind = b.toString("ascii", 12, 16);
  if (kind === "VP8X") return { format: "webp", width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3), alpha: (b[20] & 0x10) !== 0 };
  if (kind === "VP8 " && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
    return { format: "webp", width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff, alpha: false };
  }
  if (kind === "VP8L" && b[20] === 0x2f) {
    const bits = b.readUInt32LE(21);
    return { format: "webp", width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff), alpha: ((bits >> 28) & 1) === 1 };
  }
  return null;
}
