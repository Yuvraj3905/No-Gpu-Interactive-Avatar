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
