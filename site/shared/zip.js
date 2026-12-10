// A whole Dashboard project as one zip (Christian, 2026-11-09). The files are already compressed (MP4, PNG, JPG, MP3),
// so they are stored as they are: no library, nothing loaded from another website, and each file's bytes are only in
// memory while its checksum is taken. Plain zip (no Zip64), so one zip holds at most 4 GB and 65,535 files.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export const ZIP_MAX_BYTES = 0xffffffff;

// The file name a clip's Download already uses (its label, like "H1 r2.mp4"), read from its signed link.
export function zipFileName(tile) {
  try { return new URL(tile.download_url, 'https://x.invalid').searchParams.get('n') || `${tile.id}.bin`; } catch { return `${tile.id}.bin`; }
}

// Two clips can share a label (a batch run again with --again): the second becomes "H1 (2).mp4".
export function uniqueNames(names) {
  const seen = new Set();
  return names.map((n) => {
    let name = n; let i = 2;
    const dot = n.lastIndexOf('.');
    const [stem, ext] = dot > 0 ? [n.slice(0, dot), n.slice(dot)] : [n, ''];
    while (seen.has(name.toLowerCase())) name = `${stem} (${i++})${ext}`;
    seen.add(name.toLowerCase());
    return name;
  });
}

// The zip's own name: the project's name with the characters Windows and macOS refuse taken out.
export function zipName(projectName) {
  const n = String(projectName || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return `${n || 'project'}.zip`;
}

function dosTime(d) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((Math.max(d.getFullYear(), 1980) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

// files: [{ name, blob }]. Returns a Blob of the zip; it throws a plain sentence when the zip would pass 4 GB.
export async function makeZip(files, now = new Date()) {
  if (files.length > 0xffff) throw new Error('A zip holds at most 65,535 files');
  const enc = new TextEncoder();
  const { time, date } = dosTime(now);
  const parts = []; const central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const size = f.blob.size;
    const crc = crc32(new Uint8Array(await f.blob.arrayBuffer()));
    if (offset + 30 + name.length + size > ZIP_MAX_BYTES) throw new Error('This project is over 4 GB, too big for one zip. Download the clips one at a time');
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true); local.setUint16(10, time, true); local.setUint16(12, date, true);
    local.setUint32(14, crc, true); local.setUint32(18, size, true); local.setUint32(22, size, true);
    local.setUint16(26, name.length, true); local.setUint16(28, 0, true);
    parts.push(local.buffer, name, f.blob);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true); cd.setUint16(12, time, true); cd.setUint16(14, date, true);
    cd.setUint32(16, crc, true); cd.setUint32(20, size, true); cd.setUint32(24, size, true);
    cd.setUint16(28, name.length, true); cd.setUint32(42, offset, true);
    central.push(cd.buffer, name);
    offset += 30 + name.length + size;
  }
  const cdSize = central.reduce((s, p) => s + p.byteLength, 0);
  if (offset + cdSize + 22 > ZIP_MAX_BYTES) throw new Error('This project is over 4 GB, too big for one zip. Download the clips one at a time');
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}
