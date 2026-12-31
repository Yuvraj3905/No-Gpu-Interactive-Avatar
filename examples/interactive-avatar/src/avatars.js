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
    /** Smaller copies of the packs (bake/maya/resize.py), by frame size. The 1024 originals are 5 times the download. */
    sizes: { 512: './baked/maya/512/', 384: './baked/maya/384/' },
    voice: 'en-US-AvaNeural', generated: true,
  },
}
export const pickAvatar = (search) => AVATARS[new URLSearchParams(search).get('avatar')] ?? AVATARS.maya

/**
 * The frame size to load. 512 for everyone: it is a quarter of the drawing work and a fifth of the download of 1024,
 * and the picture is shown at about that size anyway. 384 where data or the device is tight. ?size=1024 asks for the originals.
 * device: { saveData, net, memory (GB), cores }, each missing on browsers that do not tell.
 */
export function pickSize(avatar, search, device = {}) {
  if (!avatar.sizes) return 1024
  const asked = +new URLSearchParams(search).get('size')
  if (asked === 1024 || avatar.sizes[asked]) return asked
  const tight = device.saveData || ['slow-2g', '2g', '3g'].includes(device.net) || device.memory <= 2 || device.cores <= 2
  return tight ? 384 : 512
}
/** Where the packs of that size are. */
export const packsFor = (avatar, size) => avatar.sizes?.[size] ?? avatar.packs
