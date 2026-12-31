import { BakedPlayer } from './baked-player.js'

/** Emotions without their own pack borrow the closest one. */
const PACK_FOR = { fearful: 'surprised', disgusted: 'angry' }

const between = (lo, hi) => lo + Math.random() * (hi - lo)

/** The next glance: any but the last one, so two in a row never match. */
export function nextGlance(glances, last, random = Math.random) {
  const others = glances.filter((g) => g !== last)
  return others[Math.floor(random() * others.length)] ?? last
}

export class AvatarController {
  constructor(container, avatar, packs = avatar.packs) {
    this.avatar = avatar
    this.player = new BakedPlayer(container, packs, avatar.morph)
  }

  async init() {
    // Other moods load the first time they are shown: most visits never see them all.
    await this.player.init('neutral')
  }

  /** A mood name, or weights for a mix: { happy: 0.6 } is a mild smile, { happy: 0.5, surprised: 0.5 } is both at once. */
  setEmotion(mood) {
    clearTimeout(this.glanceTimer)
    if (mood === 'thinking' && this.avatar.glances) return this.think()
    this.player.setMix(this.packs(mood)).catch((err) => console.warn(err.message))
  }

  /** Mood name or weights -> weights over the packs this avatar has. Anything else counts as neutral. */
  packs(mood) {
    const out = {}
    for (const [name, w] of Object.entries(typeof mood === 'string' ? { [mood]: 1 } : mood)) {
      const pack = PACK_FOR[name] ?? name
      if (pack !== 'neutral' && this.avatar.emotions.includes(pack)) out[pack] = (out[pack] ?? 0) + w
    }
    return out
  }

  /** Look at the person, glance away for a moment, look back, and so on until the mood changes. */
  think() {
    // Eyes dart: a glance is far quicker than a change of mood.
    const show = (pack, seconds = 0.16) => this.player.setEmotion(pack, seconds).catch((err) => console.warn(err.message))
    const away = () => {
      this.glance = nextGlance(this.avatar.glances, this.glance)
      show(this.glance)
      this.glanceTimer = setTimeout(back, between(1100, 2400))
    }
    const back = () => { show('neutral'); this.glanceTimer = setTimeout(away, between(900, 2200)) }
    show('neutral', 0.45)
    this.glanceTimer = setTimeout(away, between(250, 800))
  }

  /** The mood of a spoken phrase, as a name or weights. Glances have no mouth shapes, so a thoughtful phrase is said looking at the person. */
  setSpeechEmotion(mood) { this.setEmotion(mood === 'thinking' && this.avatar.glances ? 'neutral' : mood) }

  clearEmotion() { this.setEmotion('neutral') }
  setMouth(target) { this.player.setMouth(target) }
  closeMouth() { this.player.closeMouth() }
  onFrame(callback) { this.player.onFrame = callback }
  playGesture(name) { if (name === 'nod') this.player.playNod() }
  destroy() { clearTimeout(this.glanceTimer); this.player.destroy() }
}
