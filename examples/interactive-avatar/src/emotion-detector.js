const EMOTION_KEYWORDS = {
  happy:     ['happy', 'great', 'wonderful', 'amazing', 'love', 'glad', 'fantastic', 'excellent', 'joy', 'enjoy', 'excited', 'awesome', 'beautiful', 'perfect', 'thank'],
  sad:       ['sad', 'sadness', 'sorry', 'unfortunately', 'regret', 'miss', 'disappointing', 'terrible', 'awful', 'tragic', 'grief', 'griev', 'grieve', 'mourn', 'heartbreaking', 'condolence', 'loss of', 'losing a', 'passed away'],
  angry:     ['angry', 'furious', 'annoyed', 'frustrat', 'frustration', 'outrage', 'unacceptable', 'hate'],
  surprised: ['wow', 'surprising', 'unexpected', 'incredible', 'unbelievable', 'shocked', 'amazing'],
  thinking:  ['hmm', 'let me think', 'consider', 'perhaps', 'maybe', 'interesting', 'well'],
  fearful:   ['afraid', 'scary', 'terrifying', 'fear', 'worried', 'anxious', 'dangerous'],
}

// Whole words only, so "whatever" is not "hate". Common endings still count: loved, sadly, thanks.
const ENDINGS = '(?:s|es|d|ed|ted|ing|ly|est|ful|fully)?'
const PATTERNS = Object.entries(EMOTION_KEYWORDS).map(([emotion, words]) =>
  [emotion, words.map((w) => new RegExp(`\\b${w}${ENDINGS}\\b`))])

/** The moods of a phrase as weights that sum to 1, the two strongest only: "wow, wonderful" is { happy: 0.5, surprised: 0.5 }. {} is neutral. */
export function detectMix(text) {
  const lower = text.toLowerCase()
  const top = PATTERNS.map(([emotion, patterns]) => [emotion, patterns.filter((p) => p.test(lower)).length])
    .filter(([, n]) => n).sort((a, b) => b[1] - a[1]).slice(0, 2)
  const total = top.reduce((s, [, n]) => s + n, 0)
  return Object.fromEntries(top.map(([emotion, n]) => [emotion, n / total]))
}

export function detectEmotion(text) {
  const lower = text.toLowerCase()
  let bestEmotion = 'neutral'
  let bestScore = 0

  for (const [emotion, patterns] of PATTERNS) {
    let score = 0
    for (const pattern of patterns) {
      if (pattern.test(lower)) score++
    }
    if (score > bestScore) {
      bestScore = score
      bestEmotion = emotion
    }
  }
  return bestEmotion
}
