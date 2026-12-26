/** The people the app can show. Pick one with ?avatar=maya in the address. */
export const AVATARS = {
  alex: { name: 'Alex', packs: './baked/', emotions: ['neutral', 'happy', 'thinking', 'surprised', 'sad', 'angry'] },
  /** An AI-generated person who does not exist. */
  maya: {
    name: 'Maya', packs: './baked/maya/', emotions: ['neutral', 'happy', 'surprised', 'sad', 'angry'],
    /** Thinking is a run of short glances instead of one fixed look. No mouth shapes in these packs. */
    glances: ['glance_down', 'glance_side', 'glance_up'],
    voice: 'en-US-AvaNeural', generated: true,
  },
}
export const pickAvatar = (search) => AVATARS[new URLSearchParams(search).get('avatar')] ?? AVATARS.alex
