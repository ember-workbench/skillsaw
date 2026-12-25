/** The sample rate and the length of a WAV file. */
export interface WavInfo {
  rate: number
  seconds: number
}

/**
 * Reads the header of a WAV file. It reads each chunk, because `say` writes a chunk before `fmt`.
 * A data size that is not known (a stream) reads as the rest of the file.
 *
 * @throws Error when the bytes are not a WAV file with a `fmt` chunk and a `data` chunk.
 */
export function wavInfo(buf: Buffer): WavInfo {
  const bad = new Error('the audio is not a WAV file')
  if (buf.length < 12 || buf.toString('latin1', 0, 4) !== 'RIFF') throw bad
  let format = { rate: 0, byteRate: 0 }
  for (const { id, size, at } of chunksOf(buf)) {
    if (id === 'fmt ' && size >= 16)
      format = { rate: buf.readUInt32LE(at + 4), byteRate: buf.readUInt32LE(at + 8) }
    if (id !== 'data') continue
    if (!format.byteRate) throw bad
    return { rate: format.rate, seconds: Math.min(size, buf.length - at) / format.byteRate }
  }
  throw bad
}

/** The chunks of a WAV file, with the place of the data of each one. */
function* chunksOf(buf: Buffer): Generator<{ id: string; size: number; at: number }> {
  let head = 12
  while (head + 8 <= buf.length) {
    const size = buf.readUInt32LE(head + 4)
    yield { id: buf.toString('latin1', head, head + 4), size, at: head + 8 }
    head += 8 + size + (size % 2)
  }
}

/** Puts a WAV header before raw PCM: 16 bits, little-endian, one channel. */
export function pcmToWav(pcm: Buffer, rate: number): Buffer {
  const head = Buffer.alloc(44)
  head.write('RIFF', 0, 'latin1')
  head.writeUInt32LE(36 + pcm.length, 4)
  head.write('WAVEfmt ', 8, 'latin1')
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20) // PCM
  head.writeUInt16LE(1, 22) // one channel
  head.writeUInt32LE(rate, 24)
  head.writeUInt32LE(rate * 2, 28)
  head.writeUInt16LE(2, 32)
  head.writeUInt16LE(16, 34)
  head.write('data', 36, 'latin1')
  head.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([head, pcm])
}
