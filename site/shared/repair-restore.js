import { exposedBackground } from './repair-background.js';
import { destination, unpackBox } from './repair-packet.js';
import { removalUnchanged } from './repair-compare.js';
import {
  ALL_FORMATS, BlobSource, CanvasSink, EncodedAudioPacketSource, EncodedPacketSink,
  Input, Mp4OutputFormat, Output, QUALITY_VERY_HIGH, StreamTarget,
  VideoSample, VideoSampleSink, VideoSampleSource, canEncodeVideo,
} from '../vendor/mediabunny.min.mjs';

const encoding = { quality: QUALITY_VERY_HIGH, latencyMode: 'quality' };

async function sourceInfo(input, signal) {
  const track = await input.getPrimaryVideoTrack();
  if (!track || !await track.canDecode()) throw new Error('repair_original_video');
  const [width, height, duration] = await Promise.all([
    track.getDisplayWidth(), track.getDisplayHeight(), track.computeDuration(),
  ]);
  signal?.throwIfAborted();
  if (!(width > 0 && height > 0 && Number.isFinite(duration) && duration > 0)) {
    throw new Error('repair_original_video');
  }
  // AVC needs even dimensions. Try native-size VP9 rather than resizing.
  const options = { width, height, ...encoding };
  const codec = await canEncodeVideo('avc', options) ? 'avc' : 'vp9';
  if (codec === 'vp9' && !await canEncodeVideo(codec, options)) throw new Error('repair_video_encoder');
  const format = new Mp4OutputFormat({ fastStart: false });
  const audio = [];
  for (const track of await input.getAudioTracks()) {
    const codec = await track.getCodec();
    const decoderConfig = await track.getDecoderConfig();
    if (!decoderConfig || !format.getSupportedAudioCodecs().includes(codec)) {
      throw new Error('repair_audio_passthrough');
    }
    audio.push({ track, codec, decoderConfig, languageCode: await track.getLanguageCode() });
  }
  signal?.throwIfAborted();
  return { track, width, height, duration, codec, format, audio };
}

// Run before reserving a repair. Proxy encoding can work even when this
// browser cannot encode the larger original or mux its audio into MP4.
export async function checkRestoration(file, signal) {
  signal?.throwIfAborted();
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    await sourceInfo(input, signal);
    return true;
  } finally {
    input.dispose();
  }
}

// Keep compressed output in Blob parts. A normal MP4 backfills its mdat
// header when the muxer finishes. Blob slices avoid recopying the movie.
function movieTarget() {
  const parts = [];
  let length = 0;
  const target = new StreamTarget(new WritableStream({
    write({ position, data }) {
      if (position > length) throw new Error('repair_output_gap');
      if (position === length) {
        parts.push(new Blob([data]));
      } else {
        const movie = new Blob(parts);
        parts.length = 0;
        parts.push(movie.slice(0, position), new Blob([data]), movie.slice(position + data.length));
      }
      length = Math.max(length, position + data.length);
    },
  }), { chunked: true, chunkSize: 2 ** 20 });
  return { target, finish: () => new Blob(parts, { type: 'video/mp4' }) };
}

// Copy encoded audio, including the encoder priming packet, on its original
// clock. Interleave with video so long files only need one packet of lookahead.
function copyAudio(audio, output, signal) {
  const tracks = [];
  for (const { track, codec, decoderConfig, languageCode } of audio) {
    const source = new EncodedAudioPacketSource(codec);
    output.addAudioTrack(source, { decoderConfig, languageCode });
    tracks.push({ source, packets: new EncodedPacketSink(track).packets(), decoderConfig });
  }
  return async until => {
    for (const track of tracks) {
      track.next ??= await track.packets.next();
      while (!track.next.done && track.next.value.timestamp <= until) {
        signal?.throwIfAborted();
        await track.source.add(track.next.value, { decoderConfig: track.decoderConfig });
        track.next = await track.packets.next();
      }
      if (until === Infinity) track.source.close();
    }
  };
}

function validate(segment, interval) {
  const { start, frames, box } = segment;
  if (!Number.isFinite(start) || !Number.isSafeInteger(frames) ||
      !Array.isArray(interval) || interval.length !== 2 || !interval.every(Number.isSafeInteger) ||
      interval[0] < 0 || interval[1] <= interval[0] || interval[1] > frames) {
    throw new RangeError('repair_interval');
  }
  const { rifeRate, shotStart } = segment;
  if (segment.shot !== undefined) {
    const s = segment.shot;
    if (!segment.fixed || !Array.isArray(s) || s.length !== 2 || !s.every(Number.isFinite) ||
        s[0] < 0 || (!segment.placement?.stretch && s[1] > 2.2+1e-6) || s[0] >= s[1] || !Number.isFinite(segment.mark) ||
        segment.mark < s[0]-1e-6 || segment.mark >= s[1]) throw new RangeError('repair_shot');
  }
  if (segment.placement) {
    const {times,boxes,kind,offset,stretch} = segment.placement;
    const valid = b => Array.isArray(b) && b.length===4 && b.every(x=>Number.isInteger(x) && x>=0 && x<=10000) &&
      b[2]>b[0] && b[3]>b[1];
    if (!segment.shot || !Number.isFinite(rifeRate) || !['remove','insert','move','replace','scene'].includes(kind) ||
        !Array.isArray(times) || !times.length || times.length>528 ||
        times.some((t,i)=>!Number.isFinite(t) || t<segment.shot[0]-1e-6 || t>=segment.shot[1] || (i && t<=times[i-1])) ||
        (stretch && times.length>66*rifeRate/30) ||
        (['remove','move','replace'].includes(kind) && (!Array.isArray(boxes) || boxes.length!==times.length || !boxes.every(valid))) ||
        (kind==='move' && (!Array.isArray(offset) || offset.length!==2 || !offset.every(d=>Number.isFinite(d) && Math.abs(d)<=1)))) {
      throw new RangeError('repair_tracking');
    }
  }
  if (rifeRate !== undefined && (!Number.isSafeInteger(rifeRate) || rifeRate < 30 ||
      rifeRate > 240 || rifeRate % 30 || !Number.isSafeInteger(shotStart) || shotStart < 0 ||
      shotStart + 66 > frames || interval[0] < shotStart || interval[1] > shotStart + 66)) {
    throw new RangeError('repair_interval');
  }
  if (!box || ![box.x, box.y, box.width, box.height].every(Number.isFinite) ||
      box.x < 0 || box.y < 0 || box.width <= 0 || box.height <= 0 ||
      box.x + box.width > 1.000001 || box.y + box.height > 1.000001) {
    throw new RangeError('repair_box');
  }
}

// Older jobs return the full proxy. New jobs return just the silent H3 shot
// at the selected RIFE rate, with its first timestamp reset to zero.
async function patchFrames(input, segment) {
  const { rifeRate: rate = 30, shotStart = 0 } = segment;
  const rife = segment.rifeRate !== undefined;
  let { width, height, frames } = segment;
  if (rife) {
    const scale = Math.min(1024 / Math.max(width, height), Math.sqrt(576 * 1024 / (width * height)));
    [width, height] = [width, height].map(n => 32 * Math.max(1, Math.floor(n * scale / 32)));
    frames = 66 * rate / 30;
  }
  const track = await input.getPrimaryVideoTrack();
  if (!track || await track.getDisplayWidth() !== width || await track.getDisplayHeight() !== height ||
      Math.abs((await track.computeDuration()) * rate - frames) > 0.1) {
    throw new Error('repair_patch_format');
  }
  if (rife) {
    if ((await input.getTracks()).length !== 1) throw new Error('repair_patch_format');
    const seen = new Set();
    const packets = new EncodedPacketSink(track).packets(undefined, undefined, { metadataOnly: true });
    for await (const { timestamp } of packets) {
      const i = Math.round(timestamp * rate);
      if (i < 0 || i >= frames || Math.abs(timestamp * rate - i) > 0.001 || seen.has(i)) {
        throw new Error('repair_patch_frame');
      }
      seen.add(i);
    }
    if (seen.size !== frames) throw new Error('repair_patch_frame');
  }
  const it = new CanvasSink(track, { poolSize: 1 }).canvases();
  let index = -1, frame;
  return {
    async get(proxyIndex, at) {
      const number = rife ? Math.max(0, Math.min(frames - 1, Math.round((at - shotStart) * rate / 30))) : proxyIndex;
      while (index < number) {
        frame = (await it.next()).value;
        if (!frame || Math.abs(frame.timestamp * rate - ++index) > 0.1) throw new Error('repair_patch_frame');
      }
      return frame.canvas;
    },
    close: () => it.return(),
  };
}

// The compositor uses the local trajectory and never the expanded render mask.
// Reuse a single scratch surface when the box translates across the picture.
function painter(context, width, height, box, feather, removal, scratch) {
  const x = box.x * width, y = box.y * height, w = box.width * width, h = box.height * height;
  const left = Math.floor(x), top = Math.floor(y);
  let layer, mask, edges;
  if (feather) {
    layer = scratch ?? document.createElement('canvas');
    const lw = Math.ceil(x + w) - left, lh = Math.ceil(y + h) - top;
    if (layer.width!==lw || layer.height!==lh) { layer.width=lw; layer.height=lh; }
    mask = layer.getContext('2d');
    if (!mask) throw new Error('repair_canvas');
    const inset = Math.min(6, Math.max(1, Math.min(width, height) * 0.003), Math.min(w, h) / 4);
    edges = [mask.createLinearGradient(x - left, 0, x - left + w, 0),
      mask.createLinearGradient(0, y - top, 0, y - top + h)];
    edges.forEach((edge, i) => {
      const gap = inset / (i ? h : w);
      // At a picture boundary there is no neighboring image to blend into.
      // Fading there restores a sliver of the very object being removed.
      const lo = i ? y : x, hi = i ? height - y - h : width - x - w;
      edge.addColorStop(0, removal && lo <= 1e-6 ? 'black' : 'transparent');
      edge.addColorStop(gap, 'black');
      edge.addColorStop(1 - gap, 'black');
      edge.addColorStop(1, removal && hi <= 1e-6 ? 'black' : 'transparent');
    });
  }
  return corrected => {
    context.save();
    context.beginPath();
    context.rect(x, y, w, h);
    context.clip();
    if (feather) {
      mask.globalCompositeOperation = 'copy';
      mask.drawImage(corrected, -left, -top, width, height);
      mask.globalCompositeOperation = 'destination-in';
      for (const edge of edges) {
        mask.fillStyle = edge;
        mask.fillRect(0, 0, layer.width, layer.height);
      }
      context.drawImage(layer, left, top);
    } else context.drawImage(corrected, 0, 0, width, height);
    context.restore();
  };
}

// Use the original display timeline, including phone rotation and variable
// frame durations. No fixed output fps.
export async function restoreSegment(originalFile, patchBlob, segment, interval, signal, onProgress) {
  signal?.throwIfAborted();
  validate(segment, interval);
  const [first, stop] = interval;
  const { start, box } = segment;
  const original = new Input({ formats: ALL_FORMATS, source: new BlobSource(originalFile) });
  const patch = new Input({ formats: ALL_FORMATS, source: new BlobSource(patchBlob) });
  let output, frames;
  try {
    frames = await patchFrames(patch, segment);
    const { track, width, height, duration, codec, format, audio } = await sourceInfo(original, signal);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('repair_canvas');
    const { placement } = segment;
    const background = await exposedBackground(track,segment,width,height,signal);
    const scratch = document.createElement('canvas');
    const paint = painter(context, width, height, box, segment.rifeRate !== undefined, segment.fixed, scratch);
    let pathIndex = 0;
    const movie = movieTarget();
    output = new Output({ format, target: movie.target });
    let encoded = 0, submitted = 0, repaired = false, compared = false;
    const [shotBegin,shotEnd] = segment.shot ?? [0,2.2];
    const video = new VideoSampleSource({
      codec, ...encoding,
      onEncodedPacket: () => { encoded++; },
    });
    // An NTSC frame spans 1001 source ticks. Preserve that clock instead
    // of rounding it to the muxer's default 57,600 Hz. VFR stays unforced.
    const clock = await track.getTimeResolution();
    const { frameRateIsConstant, underlyingFrameRate } = await track.computeFrameRateMetrics({ targetPacketCount: 64 });
    const ntsc = frameRateIsConstant && Math.abs(underlyingFrameRate * 1001 - clock) < 1e-6;
    output.addVideoTrack(video, ntsc ? { frameRate: clock / 1001 } : {});
    const audioUntil = copyAudio(audio, output, signal);
    signal?.throwIfAborted();
    await output.start();
    onProgress?.(0);
    for await (const sample of new VideoSampleSink(track).samples()) {
      let composite;
      try {
        signal?.throwIfAborted();
        const { timestamp, duration: span } = sample;
        const at = (timestamp - start) * 30;
        // The sampled tick belongs to the frame displayed *at* that tick.
        // A high-rate frame without a tick still belongs to its 30 Hz interval.
        const tick = Math.max(first, Math.ceil(at - 30e-6));
        const index = tick < at + span * 30 - 30e-6 ? tick : Math.floor(at + 30e-6);
        // Only frames actually decoded in this shot may be changed. Older
        // jobs retain their original 2.2s clock and interval semantics.
        const edit = placement
          ? timestamp >= start+shotBegin-1e-6 && timestamp < start+shotEnd-1e-6
          : segment.fixed && segment.rifeRate !== undefined
            ? (at >= shotBegin*30-30e-6 || at + span*30 >= shotEnd*30-30e-6) && at < shotEnd*30-30e-6
            : index >= first && index < stop;
        if (edit || sample.rotation || sample.flip || sample.codedWidth !== width || sample.codedHeight !== height) {
          sample.drawWithFit(context, { fit: 'fill' });
          if (edit) {
            if (placement && (pathIndex>=placement.times.length ||
                Math.abs(timestamp-start-placement.times[pathIndex]) > 2e-6)) throw new Error('repair_frame_clock');
            const region = placement?.boxes ? unpackBox(placement.boxes[pathIndex]) : box;
            const dest = placement?.offset ? destination(region,placement.offset) : null;
            // Retimed shots consume the interpolation grid exactly once in
            // display order. Frame durations and compressed audio stay original.
            const position = placement?.stretch ?
              pathIndex*(66-30/segment.rifeRate)/Math.max(1,placement.times.length-1) : at;
            const generated = await frames.get(index, position);
            const corrected = background ?? generated;
            // Check the actual marked picture before painting it. A playable
            // result and a valid checksum do not establish visual change.
            if (segment.fixed && !compared && timestamp + span > start + segment.mark + 1e-6) {
              compared = true;
              if (removalUnchanged(canvas,corrected,region) && (!dest || removalUnchanged(canvas,corrected,dest))) {
                throw Object.assign(new Error('repair_unchanged'),{code:'repair_unchanged'});
              }
            }
            if (placement?.boxes) {
              painter(context,width,height,region,true,true,scratch)(corrected);
              if (dest) painter(context,width,height,dest,true,true,scratch)(corrected);
            } else paint(corrected);
            pathIndex++;
            repaired = true;
          }
          composite = new VideoSample(canvas, { timestamp, duration: span });
        }
        await video.add(composite || sample);
        submitted++;
        await audioUntil(timestamp + span);
        onProgress?.(Math.min(0.98, Math.max(0, timestamp / duration)));
      } finally {
        composite?.close();
        sample.close();
      }
    }
    if ((placement && pathIndex!==placement.times.length) || !repaired || (segment.fixed && !compared)) throw new Error('repair_no_matching_frame');
    video.close();
    await audioUntil(Infinity);
    signal?.throwIfAborted();
    await output.finalize();
    signal?.throwIfAborted();
    if (encoded !== submitted) throw new Error('repair_dropped_frames');
    const result = movie.finish();
    onProgress?.(1);
    return result;
  } finally {
    if (output?.state === 'started') await output.cancel().catch(() => {});
    await frames?.close().catch(() => {});
    patch.dispose();
    original.dispose();
  }
}
