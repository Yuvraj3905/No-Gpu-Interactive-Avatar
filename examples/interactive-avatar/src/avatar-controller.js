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
  constructor(container, avatar) {
    this.avatar = avatar
    this.player = new BakedPlayer(container, avatar.packs, avatar.morph)
  }

  async init() {
    await this.player.init('neutral')
    // Load the rest quietly, one at a time, so later changes are instant.
    ;(async () => { for (const e of [...(this.avatar.glances ?? []), ...this.avatar.emotions.slice(1)]) await this.player.loadPack(e) })()
      .catch((err) => console.warn(err.message))
  }

  setEmotion(name) {
    clearTimeout(this.glanceTimer)
    if (name === 'thinking' && this.avatar.glances) return this.think()
    const pack = PACK_FOR[name] ?? name
    this.player.setEmotion(this.avatar.emotions.includes(pack) ? pack : 'neutral').catch((err) => console.warn(err.message))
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

  /** The mood of a spoken phrase. Glances have no mouth shapes, so a thoughtful phrase is said looking at the person. */
  setSpeechEmotion(name) { this.setEmotion(name === 'thinking' && this.avatar.glances ? 'neutral' : name) }

  clearEmotion() { this.setEmotion('neutral') }
  setMouth(target) { this.player.setMouth(target) }
  closeMouth() { this.player.closeMouth() }
  onFrame(callback) { this.player.onFrame = callback }
  playGesture(name) { if (name === 'nod') this.player.playNod() }
  destroy() { clearTimeout(this.glanceTimer); this.player.destroy() }
}
