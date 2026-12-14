// Compare the marked region on a common pixel grid. Read from a scratch
// canvas only, leaving both the source frame and the patch unmodified.
function crop(ctx, frame, box, width, height) {
  ctx.drawImage(frame, box.x * frame.width, box.y * frame.height,
    box.width * frame.width, box.height * frame.height, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height).data;
}

// A small low-pass filter suppresses ringing and codec noise. Preserve the
// high-frequency residual separately so a texture replacement still counts.
function smooth(pixels, channel, width, height) {
  const plane = new Float32Array(width * height);
  const line = new Float32Array(plane.length);
  for (let i = 0; i < plane.length; i++) {
    const x = i % width, p = 4 * i + channel;
    line[i] = (pixels[x ? p - 4 : p] + 2 * pixels[p] + pixels[x + 1 < width ? p + 4 : p]) / 4;
  }
  for (let i = 0; i < plane.length; i++) {
    plane[i] = ((line[i - width] ?? line[i]) + 2 * line[i] + (line[i + width] ?? line[i])) / 4;
  }
  return plane;
}

function sameRegion(before, after, width, height) {
  // A lost or cleared canvas can return transparent pixels without throwing.
  for (let p = 3; p < before.length; p += 4) {
    if (!before[p] || !after[p]) return false;
  }
  let edge = 0, energy = 0, edges = 0;
  function compareEdge(a, b, i, j) {
    const u = a[i] - a[j], v = b[i] - b[j];
    edge += (u - v) ** 2;
    energy += u * u + v * v;
    edges++;
  }
  // Test color independently per channel, since different colors can have
  // equal luma. Pool the edges to tolerate chroma subsampling at boundaries.
  for (let channel = 0; channel < 3; channel++) {
    const a = smooth(before, channel, width, height);
    const b = smooth(after, channel, width, height);
    let shift = 0, error = 0, detail = 0, changed = 0;
    for (let i = 0; i < a.length; i++) shift += a[i] - b[i];
    shift /= a.length;
    if (Math.abs(shift) > 8) return false;
    for (let i = 0; i < a.length; i++) {
      const d = a[i] - b[i] - shift;
      error += d * d;
      // A small removed object can occupy very little of a large annotation.
      if (Math.abs(d) > 40 && ++changed >= 4) return false;
      const p = 4 * i + channel;
      detail += (before[p] - after[p] - (a[i] - b[i])) ** 2;
      if (i % width) compareEdge(a, b, i, i - 1);
      if (i >= width) compareEdge(a, b, i, i - width);
    }
    if (error > 7 ** 2 * a.length || detail > 12 ** 2 * a.length) return false;
  }
  // RMS tolerances in 8-bit channel levels. Allow a small change in edge
  // contrast after scaling, but require edges in the same place and direction.
  return edge <= 1.4 ** 2 * edges + 0.06 * energy;
}

// True only for a strong visual match. An unavailable pixel read cannot
// establish that the model left the object in place.
export function removalUnchanged(originalCanvas, correctedCanvas, box) {
  const width = Math.min(96, Math.round(Math.min(originalCanvas.width, correctedCanvas.width) * box.width));
  const height = Math.min(96, Math.round(Math.min(originalCanvas.height, correctedCanvas.height) * box.height));
  if (!(width > 0 && height > 0)) return false;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return false;
    ctx.globalCompositeOperation = 'copy';
    ctx.imageSmoothingQuality = 'high';
    const before = crop(ctx, originalCanvas, box, width, height);
    const after = crop(ctx, correctedCanvas, box, width, height);
    return sameRegion(before, after, width, height);
  } catch {
    return false;
  }
}
