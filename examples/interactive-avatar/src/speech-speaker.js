import { buildTrack, envelope, estimateWords, sampleTrack } from './lip-sync.js'

/** Speaks a sentence through the local TTS server and lip-syncs to the audio clock. */
export class SpeechSpeaker {
  constructor(avatarController, voice) {
    this.ac = avatarController
    this.voice = voice
    this.audioContext = null
    this.source = null
    this.finish = null
    this.run = 0
  }

  /** Fetch and decode ahead of time so sentences follow each other without a gap. */
  async prepare(text) {
    this.audioContext ??= new AudioContext()
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, voice: this.voice }),
    })
    if (!res.ok) throw new Error(`Voice server error ${res.status}`)
    const { audio, words } = await res.json()
    const buffer = await this.audioContext.decodeAudioData(Uint8Array.from(atob(audio), (c) => c.charCodeAt(0)).buffer)
    const env = envelope(buffer.getChannelData(0), buffer.sampleRate)
    // Voice clips end in up to a second of silence. Keep only a natural pause.
    const pause = /[.!?]["')]?$/.test(text.trim()) ? 0.3 : /[,;:]$/.test(text.trim()) ? 0.12 : 0.03
    const end = words.length ? Math.min(buffer.duration, words.at(-1).end + pause) : buffer.duration
    return { buffer, env, duration: end, track: buildTrack(words.length ? words : estimateWords(text, buffer.duration, env)) }
  }

  async speakSentence(text, prepared = this.prepare(text)) {
    if (!text.trim()) return
    const run = this.run
    let speech
    try {
      speech = await prepared
    } catch (err) {
      console.warn('No voice, moving the mouth silently:', err.message)
      const duration = text.length * 0.065
      speech = { track: buildTrack(estimateWords(text, duration)), duration }
    }
    if (run !== this.run) return // stopped while loading

    const ctx = this.audioContext
    let clock
    if (speech.buffer && await this.unlocked()) {
      if (run !== this.run) return
      this.source = ctx.createBufferSource()
      this.source.buffer = speech.buffer
      this.source.connect(ctx.destination)
      const begin = ctx.currentTime + 0.03
      this.source.start(begin)
      clock = () => ctx.currentTime - begin - (ctx.outputLatency || 0)
    } else {
      const begin = performance.now()
      clock = () => (performance.now() - begin) / 1000
    }

    await new Promise((resolve) => {
      this.finish = resolve
      const end = speech.duration
      this.ac.onFrame(() => {
        const t = clock()
        if (t >= end) return resolve()
        const m = sampleTrack(speech.track, t, 0.07)
        const loud = speech.env ? speech.env[Math.max(0, Math.min(speech.env.length - 1, Math.round((t + 0.03) * 100)))] : 0.8
        const shape = sampleTrack(speech.track, t, 0.11).shape // lips round or spread before the sound starts
        this.ac.setMouth({ ...m, shape, open: Math.min(1, m.open * (0.45 + 0.95 * loud)) })
      })
    })
    this.finish = null
    this.ac.onFrame(null)
    this.ac.closeMouth()
  }

  /** Browsers hold audio until the first click or key press. Don't wait for it forever. */
  async unlocked() {
    if (this.audioContext.state !== 'running') {
      await Promise.race([this.audioContext.resume(), new Promise((r) => setTimeout(r, 300))])
    }
    return this.audioContext.state === 'running'
  }

  stop() {
    this.run++
    try { this.source?.stop() } catch { /* already ended */ }
    this.source = null
    this.finish?.()
  }

  isSpeaking() { return this.finish !== null }
}
