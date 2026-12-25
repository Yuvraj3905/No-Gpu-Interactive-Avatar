const words = (s) => s.split(/\s+/).filter(Boolean).length

/**
 * Cuts the next speakable phrase off streamed text, or returns null to wait for
 * more. The first phrase of a reply is cut early, so the voice starts sooner;
 * later ones prefer whole sentences, which sound more natural.
 */
export function takePhrase(text, first) {
  const cut = (at) => ({ phrase: text.slice(0, at).trim(), rest: text.slice(at).trimStart() })
  const sentence = text.match(/^[\s\S]{2,}?[.!?]["')]?(?=\s)/)
  if (sentence && !/\b(Mr|Mrs|Ms|Dr|St|vs|e\.g|i\.e)\.$/.test(sentence[0])) return cut(sentence[0].length)
  for (const m of text.matchAll(/[,;:](?=\s)|\s[-\u2013\u2014](?=\s)/g)) {
    if (words(text.slice(0, m.index)) >= (first ? 2 : 8)) return cut(m.index + m[0].length)
  }
  if (first) {
    for (const m of text.matchAll(/\s(?=(?:and|but|because|which|that|where|when|while|so)\s)/gi)) {
      if (words(text.slice(0, m.index)) >= 3) return cut(m.index)
    }
  }
  return null
}
