// The quick editor's preview of render/edit.py's music ducking (FFmpeg sidechaincompress threshold 0.02, ratio 6,
// attack 15 ms, release 350 ms, RMS detection): input 0 is the music, input 1 the main sound it ducks under. Only for
// hearing a change before saving; the saved ad is mixed on the render box (render/adjust.py), not here.
const THRESHOLD = 0.02;
const RATIO = 6;
const ATTACK_S = 0.015;
const RELEASE_S = 0.35;

class Duck extends AudioWorkletProcessor {
  constructor() {
    super();
    this.slope = 0;
    this.att = 1 - Math.exp(-1 / (sampleRate * ATTACK_S));
    this.rel = 1 - Math.exp(-1 / (sampleRate * RELEASE_S));
  }

  process(inputs, outputs) {
    const music = inputs[0];
    const key = inputs[1];
    const out = outputs[0];
    const n = out[0].length;
    for (let i = 0; i < n; i++) {
      let x2 = 0;
      if (key.length) {
        for (const ch of key) x2 += ch[i] * ch[i];
        x2 /= key.length;
      }
      this.slope += (x2 - this.slope) * (x2 > this.slope ? this.att : this.rel);
      const level = Math.sqrt(this.slope);
      const gain = level > THRESHOLD ? (level / THRESHOLD) ** (1 / RATIO - 1) : 1;
      for (let c = 0; c < out.length; c++) {
        const src = music[c] || music[0];
        out[c][i] = src ? src[i] * gain : 0;
      }
    }
    return true;
  }
}

registerProcessor('duck', Duck);
