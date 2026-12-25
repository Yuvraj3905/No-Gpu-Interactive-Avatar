import { BakedPlayer } from './baked-player.js'

/** Emotions without their own pack borrow the closest one. */
const PACK_FOR = { fearful: 'surprised', disgusted: 'angry' }

export class AvatarController {
  constructor(container) {
    this.player = new BakedPlayer(container)
  }

  async init() {
    await this.player.init('neutral')
    // Load the rest quietly, one at a time, so later changes are instant.
    ;(async () => { for (const e of ['happy', 'thinking', 'surprised', 'sad', 'angry']) await this.player.loadPack(e) })()
      .catch((err) => console.warn(err.message))
  }

  setEmotion(name) {
    this.player.setEmotion(PACK_FOR[name] ?? name).catch((err) => console.warn(err.message))
  }

  clearEmotion() { this.setEmotion('neutral') }
  setMouth(target) { this.player.setMouth(target) }
  closeMouth() { this.player.closeMouth() }
  onFrame(callback) { this.player.onFrame = callback }
  playGesture(name) { if (name === 'nod') this.player.playNod() }
  destroy() { this.player.destroy() }
}
