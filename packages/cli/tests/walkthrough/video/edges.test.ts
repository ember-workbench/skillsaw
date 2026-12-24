import { mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Engine } from '../../../src/walkthrough/video/engines'
import { makeAudio } from '../../../src/walkthrough/video/voice'
import { pcmToWav } from '../../../src/walkthrough/video/wav'

const folder = () => mkdtempSync(join(tmpdir(), 'skillsaw-video-'))
const WAV = pcmToWav(Buffer.alloc(1600), 8000)

const spoken = { kind: 'step' as const, index: 0, title: 'A', text: 'Select Save.' }

describe('the audio of a text', () => {
  it('does not keep an answer of the engine that is not a WAV file', async () => {
    const answers = [Buffer.from('{"error":"busy"}'), WAV]
    const engine = { name: 'openai', speak: async () => answers.shift()! } as unknown as Engine
    const cache = folder()
    const make = () =>
      makeAudio([spoken], { engine, voice: 'v', model: '', note: '' }, { cache, words: {} })
    await expect(make()).rejects.toThrow('the audio is not a WAV file')
    expect(readdirSync(cache)).toEqual([])
    expect(await make()).toMatchObject([{ made: true, seconds: 0.1 }])
  })
})
