/** The people the app can show. Maya is the default; ?avatar=alex in the address shows Alex. */
export const AVATARS = {
  alex: { name: 'Alex', packs: './baked/', emotions: ['neutral', 'happy', 'thinking', 'surprised', 'sad', 'angry'] },
  /** An AI-generated person who does not exist. */
  maya: {
    name: 'Maya', packs: './baked/maya/', emotions: ['neutral', 'happy', 'surprised', 'sad', 'angry'],
    /** Thinking is a run of short glances instead of one fixed look. No mouth shapes in these packs. */
    glances: ['glance_down', 'glance_side', 'glance_up'],
    /** Each mood has a .flow file (bake/maya/flows.py), so moods morph into each other. */
    morph: true,
    voice: 'en-US-AvaNeural', generated: true,
  },
}
export const pickAvatar = (search) => AVATARS[new URLSearchParams(search).get('avatar')] ?? AVATARS.maya
