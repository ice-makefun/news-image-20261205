import { copyFileSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const EXPECTED_WIDTH = 1024;
const EXPECTED_HEIGHT = 1024;
const MAX_BYTES = 1048576;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// CRC32 (IEEE 802.3) lookup table, built once at module load.
const CRC_TABLE: number[] = [];
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) {
    c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function fail(message: string): never {
  console.error(`error: ${message}`);
  process.exit(1);
}

function validatePng(buf: Buffer, label: string): void {
  if (buf.length < 8 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
    fail(`${label} is not a PNG (bad 8-byte signature)`);
  }
  if (buf.length < 33) {
    fail(`${label} is too short to hold an IHDR chunk`);
  }
  const ihdrLength = buf.readUInt32BE(8);
  const ihdrType = buf.toString("ascii", 12, 16);
  if (ihdrType !== "IHDR" || ihdrLength !== 13) {
    fail(`${label} has no valid IHDR chunk`);
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width !== EXPECTED_WIDTH || height !== EXPECTED_HEIGHT) {
    fail(`${label} is ${width}x${height}, expected ${EXPECTED_WIDTH}x${EXPECTED_HEIGHT}`);
  }
  let offset = 8;
  let sawIend = false;
  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString("ascii", offset + 4, offset + 8);
    if (offset + 12 + length > buf.length) {
      fail(`${label} has truncated ${type} chunk`);
    }
    const stored = buf.readUInt32BE(offset + 8 + length);
    const computed = crc32(buf.subarray(offset + 4, offset + 8 + length));
    if (stored !== computed) {
      fail(`${label} has a bad CRC32 in its ${type} chunk`);
    }
    offset += 12 + length;
    if (type === "IEND") {
      sawIend = true;
      break;
    }
  }
  if (!sawIend) {
    fail(`${label} has no IEND chunk`);
  }
}

const outDir = process.env.MAKEFUN_OUTPUT_DIR;
if (!outDir) {
  fail("MAKEFUN_OUTPUT_DIR is not set");
}

const sourcePath = join(import.meta.dirname, "frontpage.png");
const source = readFileSync(sourcePath);
if (source.length > MAX_BYTES) {
  fail(`frontpage.png is ${source.length} bytes, over the 1 MiB limit`);
}
validatePng(source, "frontpage.png");

const destPath = join(outDir, "entry.png");
copyFileSync(sourcePath, destPath);

const written = readFileSync(destPath);
if (written.length > MAX_BYTES) {
  fail(`entry.png is ${written.length} bytes, over the 1 MiB limit`);
}
validatePng(written, "entry.png");
if (!written.equals(source)) {
  fail("entry.png differs from frontpage.png after copying");
}
console.log(`wrote ${destPath} (${written.length} bytes, 1024x1024 PNG)`);
