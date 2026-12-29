/**
 * Turns text plus word timings into a mouth track. Pure functions: no audio
 * or DOM, so the same input always gives the same animation.
 */

/** Spelling pattern -> mouth. open 0..1, shape -1 round .. 1 wide, press = lips closed, d = relative length. */
const V = (open, shape, d = 1.5) => ({ open, shape, press: 0, d })
const K = (open, shape, d = 0.8, press = 0) => ({ open, shape, press, d })
/** Consonants made with the tongue. The lips barely take part, so they keep the shape of the vowels around them. */
const T = (open, shape, d = 0.7) => ({ open, shape, press: 0, d, tongue: true })
const RULES = [
  [/^(igh|eigh)/, [V(0.6, 0.2), V(0.2, 0.7, 0.8)]],
  [/^(ough)/, [V(0.5, -0.8)]],
  [/^(tion|sion)/, [K(0.12, -0.5), V(0.2, 0, 0.8), K(0.12, 0.1)]],
  [/^(oo|ew|ue|ou(?=[rlp]))/, [V(0.2, -1, 1.8)]],
  [/^(ow|ou)/, [V(0.7, -0.1), V(0.2, -0.9, 0.8)]],
  [/^(oh)/, [V(0.5, -0.6), V(0.2, -0.9, 0.7)]],
  [/^(oa|aw|au|or)/, [V(0.55, -0.7, 1.7)]],
  [/^(oi|oy)/, [V(0.5, -0.8), V(0.2, 0.6, 0.7)]],
  [/^(ee|ea|ie|ey)/, [V(0.2, 0.9, 1.7)]],
  [/^(ai|ay|ei)/, [V(0.45, 0.6), V(0.18, 0.8, 0.7)]],
  [/^(ar|ah)/, [V(0.85, 0, 1.8)]],
  [/^(er|ir|ur)/, [V(0.25, -0.35, 1.5)]],
  [/^(sh|ch|tch|j|dge)/, [K(0.14, -0.6)]],
  [/^(th)/, [T(0.16, 0.15)]],
  [/^(ph|f|v)/, [K(0.05, 0.25, 0.9, 0.45)]],
  [/^(wh|w|qu)/, [K(0.1, -1, 0.9)]],
  [/^(m+|b+|p+)/, [K(0, 0, 1, 1)]],
  [/^(kn|n+|ng|t+|d+|l+)/, [T(0.16, 0.2)]],
  [/^(ck|k|g+|c|x|h)/, [T(0.22, 0.05)]],
  [/^(s+|z+)/, [T(0.07, 0.55, 0.9)]],
  [/^r+/, [K(0.18, -0.45)]],
  [/^a/, [V(0.75, 0.2)]], [/^e/, [V(0.4, 0.45, 1.2)]], [/^i/, [V(0.3, 0.55, 1.2)]],
  [/^o/, [V(0.6, -0.55)]], [/^u/, [V(0.45, -0.15, 1.2)]], [/^y/, [V(0.2, 0.7, 1)]],
]
/** Common words whose spelling misleads, written the way they sound. */
const SOUNDS = Object.fromEntries(`
the thu|a u|an un|of uv|to tu|do doo|you yoo|your yor|youre yor|who hoo|two too|too too|through throo|one wun|once wuns|none nun|done dun|some sum|come cum
love luv|loved luvd|above ubuv|give giv|live liv|have hav|havent havnt|was wuz|what wut|were wer|where wair|there thair|their thair|theyre thair|they thay|are ar|said sed|says sez
people peepul|would wood|could kood|should shood|wouldnt woodnt|couldnt koodnt|enough inuf|though thoh|although olthoh|thought thawt|bought bawt|because bicuz
know noh|known nohn|show shoh|slow sloh|low loh|grow groh|own ohn|go goh|so soh|no noh|dont dohnt|wont wohnt|only ohnly|both bohth|most mohst|old ohld|over ohver|open ohpen|hello heloh|ocean ohshun
be bee|me mee|he hee|she shee|we wee|been bin|being beeing|great grayt|friend frend|any eny|many meny|ready redy|head hed|heard herd|heart hart|learn lern|early erly|year yeer
i igh|im ighm|ill ighl|ive ighv|my migh|by bigh|why wigh|try trigh|time tighm|like lighk|life lighf|kind kighnd|find fighnd|mind mighnd|hi high|eye igh
talk tawk|walk wawk|all awl|call cawl|small smawl|water wawter|want wawnt|always awlwayz|also awlsoh|world werld|word werd|work werk|beautiful byootiful|blue bloo|move moov|new noo|use yooz|music myoozik
make mayk|take tayk|place plays|name naym|same saym|amazing umayzing|maya mighu|today tuday|put poot|good gud|look luk|book buk|could kud|sure shoor|women wimin|woman wuman|listen lisen|often awfen|answer anser|sorry sary
`.trim().split(/[|\n]/).map((p) => p.split(' ')))
const DIGITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']

export function wordToMouths(word) {
  let w = word.toLowerCase().replace(/\d/g, (d) => DIGITS[d]).replace(/[^a-z]/g, '')
  if (SOUNDS[w]) w = SOUNDS[w]
  else {
    w = w.replace(/([^aeioutd])ed$/, '$1d').replace(/^wr/, 'r').replace(/mb$/, 'm').replace(/c(?=[eiy])/g, 's') // walked, write, climb, nice
    if (w.length > 3 && /[^aeiou]e$/.test(w)) w = w.slice(0, -1) // silent e
  }
  const out = []
  while (w) {
    const rule = RULES.find(([re]) => re.test(w))
    if (rule) { out.push(...rule[1]); w = w.slice(w.match(rule[0])[0].length) } else w = w.slice(1)
  }
  return out.map(({ tongue, ...m }, i) => {
    if (!tongue) return m
    const near = [out.slice(0, i).reverse(), out.slice(i + 1)].map((side) => side.find((x) => !x.tongue)).filter((x) => x && !x.press)
    if (!near.length) return m
    const mean = (k) => near.reduce((s, x) => s + x[k], 0) / near.length
    return { ...m, shape: m.shape * 0.3 + mean('shape') * 0.7, open: m.open * 0.7 + mean('open') * 0.3 }
  })
}

/** words: [{ text, start, end }] in seconds -> [{ t, open, shape, press }] sorted by time. */
export function buildTrack(words) {
  const track = [{ t: 0, open: 0, shape: 0, press: 0 }]
  words.forEach((word, i) => {
    const mouths = wordToMouths(word.text)
    if (!mouths.length) return
    const total = mouths.reduce((s, m) => s + m.d, 0)
    let t = word.start
    for (const { d, ...m } of mouths) { track.push({ t, ...m }); t += (d / total) * (word.end - word.start) }
    const next = words[i + 1]
    if (!next || next.start - word.end > 0.09) track.push({ t: word.end, open: 0, shape: 0, press: 0 })
  })
  return track
}

/** Mouth at time t. Lips lead the sound slightly, as in real speech. */
export function sampleTrack(track, t, lead = 0.05) {
  t += lead
  let lo = 0, hi = track.length - 1
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (track[mid].t <= t) lo = mid; else hi = mid - 1 }
  return track[lo]
}

/** Loudness envelope at 100 Hz, normalised to 0..1. */
export function envelope(samples, sampleRate) {
  const hop = Math.round(sampleRate / 100), n = Math.ceil(samples.length / hop), e = new Float32Array(n)
  let peak = 1e-6
  for (let i = 0; i < n; i++) {
    let s = 0
    const end = Math.min(samples.length, (i + 1) * hop)
    for (let k = i * hop; k < end; k++) s += samples[k] * samples[k]
    e[i] = Math.sqrt(s / hop); if (e[i] > peak) peak = e[i]
  }
  // Averaged over 70 ms: raw loudness flutters faster than a jaw can move.
  return e.map((_, i) => { let s = 0; for (let k = i - 3; k <= i + 3; k++) s += e[Math.max(0, Math.min(n - 1, k))]; return Math.min(1, s / 7 / (peak * 0.6)) })
}

/** Fallback timings when the voice gives none: spread words over the voiced part of the audio. */
export function estimateWords(text, duration, env) {
  const words = text.split(/\s+/).filter((w) => /[a-z0-9]/i.test(w))
  const len = (w) => w.length + 1.5 + (/[.,!?;:]$/.test(w) ? 3 : 0), total = words.reduce((s, w) => s + len(w), 0)
  const voiced = env ? [...env.keys()].filter((i) => env[i] > 0.08) : []
  const at = (f) => voiced.length ? voiced[Math.min(voiced.length - 1, Math.floor(f * voiced.length))] / 100 : f * duration
  let c = 0
  return words.map((w) => { const start = at(c / total); c += len(w); return { text: w, start, end: Math.max(start + 0.06, at((c - 1) / total)) } })
}
