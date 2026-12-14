// All decoding stays local. Only the re-encoded picture interval is eligible
// for upload. Its zero timestamp maps to "start" on the original media clock.
import {
  ALL_FORMATS, BlobSource, BufferTarget, CanvasSink, EncodedPacketSink, Input, Mp4OutputFormat,
  Output, VideoSample, VideoSampleSource, canEncodeVideo,
} from '../vendor/mediabunny.min.mjs';
import { maxRepairBytes } from './repair-packet.js';

const fps = 30;
const invalid = () => Object.assign(new Error('This file did not load.'), { code: 'repair_media' });

// Read only packet timing around the H3 shot. Packets arrive in decode order,
// so allow reorder on either side and sort by presentation time before testing.
async function shotRate(track, start, signal) {
  const sink = new EncodedPacketSink(track);
  const opts = { metadataOnly: true };
  let packet = await sink.getPacket(Math.max(0, start - 0.5), opts) ?? await sink.getFirstPacket(opts);
  const times = [];
  for (let i = 0; packet && packet.timestamp < start + 2.7; i++) {
    signal?.throwIfAborted();
    if (i >= 1024) return 240;
    const t = packet.timestamp - start;
    if (t >= -1e-6 && t < 2.2 - 1e-6) times.push(t);
    packet = await sink.getNextPacket(packet, opts);
  }
  times.sort((a, b) => a - b);
  // Find the lowest 30 Hz multiple with unique ticks. Exact film and PAL
  // cadence fits 120 and 150 Hz even if the mark is between source frames.
  // Allow the 0.1% NTSC drift over 2.2 seconds, never a duplicated tick.
  for (let rate = fps; rate < 240; rate += fps) {
    let previous = -1, exact = true, close = true;
    for (const time of times) {
      const tick = Math.min(66 * rate / fps - 1, Math.round(time * rate));
      if (tick <= previous) { exact = close = false; break; }
      previous = tick;
      const delta = (time - times[0]) * rate;
      if (Math.abs(delta - Math.round(delta)) > rate * 1e-6) exact = false;
      if (Math.abs(time - tick / rate) > 0.0022) close = false;
    }
    if (close || (exact && rate >= 120)) return rate;
  }
  return 240;
}

export async function extractSegment(file, note, signal, fixed = false) {
  signal?.throwIfAborted();
  if (!Number.isFinite(note.timeSeconds) || note.timeSeconds < 0) throw invalid();
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  const stop = () => input.dispose();
  signal?.addEventListener('abort', stop, { once: true });
  let output;
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !await track.canDecode()) throw invalid();
    const [w, h, first, end] = await Promise.all([
      track.getDisplayWidth(), track.getDisplayHeight(), track.getFirstTimestamp(), track.computeDuration(),
    ]);
    signal?.throwIfAborted();
    const begin = Math.max(0, first);
    if (!(w > 0 && h > 0 && Number.isFinite(end) && end > begin)) throw invalid();
    // Keep the exact marked instant on the proxy grid, including for VFR and
    // high-rate sources. Clip context at the edges instead of sending more video.
    const time = Math.min(end, Math.max(begin, note.timeSeconds));
    const before = Math.min(45, Math.floor((time - begin) * fps + 1e-7));
    let start = fixed ? Math.max(begin, Math.min(time - 1.1, end - 2.2)) : Math.max(begin, time - before / fps);
    const frames = fixed ? 66 : Math.max(66, Math.ceil((Math.min(end, time + 2.2) - start) * fps - 1e-7));
    // A mark at the very end of a short removal clip belongs to its last visible frame.
    let mark = Math.max(0, Math.min(note.timeSeconds - start, (frames - 1) / fps));
    const shotStart = Math.max(0, Math.min(Math.floor((mark + 1e-6) * fps) - 8, frames - 66));
    const last = Math.max(begin, end - 1e-6);
    // The editor serializes times to six decimals. A rounded-down mark must
    // still pick the frame starting on that microsecond boundary.
    let times = Array.from({ length: frames }, (_, i) => Math.min(last, start + i / fps + 1e-6));

    // CanvasSink applies the source rotation, flip and pixel aspect ratio.
    const scale = Math.min(Math.max(1, 64 / Math.min(w, h)), 1280 / Math.max(w, h));
    const even = n => 2 * Math.max(1, Math.round(n * scale / 2));
    const width = even(w), height = even(h);
    let shot, guide, motion, placement, proxyMark, rate;
    if (fixed) {
      const { planShot } = await import('./repair-removal.js');
      ({ start, times, mark, shot, motion, placement, guide, proxyMark, rate } =
        await planShot(track,note,begin,end,time,start,width,height,signal));
    }
    const rifeRate = rate ?? await shotRate(track, start + shotStart / fps, signal);
    const sink = new CanvasSink(track, { width, height, fit: 'fill', poolSize: 2 });
    const config = { bitrate: 16_000_000, latencyMode: 'quality', keyFrameInterval: 1 };
    const options = { width, height, frameRate: fps, ...config };
    const codec = await canEncodeVideo('avc', options) ? 'avc' : 'vp9';
    if (codec === 'vp9' && !await canEncodeVideo(codec, options)) throw invalid();
    let packets = 0;
    const source = new VideoSampleSource({ codec, ...config, onEncodedPacket: () => { packets++; } });
    const target = new BufferTarget();
    output = new Output({ target, format: new Mp4OutputFormat() });
    output.setMetadataTags({ creationTime: null });
    // A declared track rate makes each MP4 decoding delta exactly one 30 Hz tick.
    output.addVideoTrack(source, { frameRate: fps });
    await output.start();
    let index = 0;
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      signal?.throwIfAborted();
      if (!frame) throw invalid();
      const sample = new VideoSample(guide ? guide(frame.canvas,index) : frame.canvas,
        { timestamp: index / fps, duration: 1 / fps });
      try { await source.add(sample); } finally { sample.close(); }
      index++;
    }
    signal?.throwIfAborted();
    await output.finalize();
    signal?.throwIfAborted();
    if (packets !== frames || !target.buffer?.byteLength || target.buffer.byteLength > maxRepairBytes) throw invalid();
    return { file: new Blob([target.buffer], { type: 'video/mp4' }), width, height, start, frames, mark, shotStart, rifeRate, shot, proxyMark, motion, placement };
  } catch (err) {
    signal?.throwIfAborted();
    if (err?.code==='repair_tracking' || err?.code==='repair_duration') throw err;
    throw invalid();
  } finally {
    signal?.removeEventListener('abort', stop);
    input.dispose();
    if (output?.state === 'started') await output.cancel().catch(() => {});
  }
}
