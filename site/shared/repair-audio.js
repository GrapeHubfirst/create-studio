// Keep video bytes untouched. Normalize standalone audio to one bounded
// PCM format so the Worker can validate the duration before reserving a repair.
export function pcmFile(buffer) {
  const n = buffer.length;
  if (!n || n > 300 * 32000 || buffer.sampleRate !== 32000) throw new RangeError('audio_length');
  const bytes = new Uint8Array(44 + n * 4), data = new DataView(bytes.buffer);
  const tag = (at, text) => bytes.set(new TextEncoder().encode(text), at);
  tag(0,'RIFF'); tag(8,'WAVEfmt '); tag(36,'data');
  for (const [at, value] of [[4,bytes.length-8],[16,16],[24,32000],[28,128000],[40,n*4]]) data.setUint32(at,value,true);
  for (const [at, value] of [[20,1],[22,2],[32,4],[34,16]]) data.setUint16(at,value,true);
  for (let channel=0; channel<2; ++channel) {
    const samples = buffer.getChannelData(Math.min(channel,buffer.numberOfChannels-1));
    for (let i=0, p=44+channel*2; i<n; ++i,p+=4) {
      data.setInt16(p, Math.min(32767,Math.max(-32768,Math.round(samples[i]*32768))), true);
    }
  }
  return new Blob([bytes], {type:'audio/wav'});
}

export function suggestedWord(text) {
  const value = text.trim();
  return value.match(/^([a-z][a-z'-]{0,63})[.!?]?$/i)?.[1] ||
    value.match(/["“]([a-z][a-z'-]{0,63})["”]/i)?.[1] ||
    value.match(/(?:say|pronounce|pronunciation of)\s+([a-z][a-z'-]{0,63})\b/i)?.[1] || '';
}
