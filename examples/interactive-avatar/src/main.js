import { AvatarController } from './avatar-controller.js'
import { SpeechRecognizer } from './speech-recognizer.js'
import { OllamaClient } from './ollama-client.js'
import { SpeechSpeaker } from './speech-speaker.js'
import { detectEmotion } from './emotion-detector.js'
import { takePhrase } from './phrases.js'
import { ChatStore } from './chat-store.js'
import { UI } from './ui.js'
import { pickAvatar } from './avatars.js'

async function main() {
  const ui = new UI()
  const chatStore = new ChatStore()
  const avatar = pickAvatar(location.search)
  document.title = document.querySelector('h1').textContent = `${avatar.name} - ${avatar.generated ? 'AI-generated person' : 'Interactive Avatar'}`
  const avatarController = new AvatarController(document.getElementById('avatar-container'), avatar)
  window.avatarController = avatarController // handy in the console
  const recognizer = new SpeechRecognizer()
  const ollama = new OllamaClient(avatar.name)
  const speaker = new SpeechSpeaker(avatarController, avatar.voice)

  let processing = false
  let micMuted = false

  // Load avatar
  ui.setStatus('Loading avatar...', 'loading')
  try {
    await avatarController.init()
    ui.setStatus('Ready - start talking!', 'idle')
  } catch (err) {
    ui.setStatus('Failed to load avatar: ' + err.message, 'error')
    return
  }

  ollama.warmUp().catch((err) => console.warn('Model not ready:', err.message))

  // Welcome message
  setTimeout(async () => {
    avatarController.setEmotion('happy', 0.7)
    avatarController.playGesture('nod')
    ui.addChatBubble('assistant', `Hi! I'm ${avatar.name}. Just start talking to me!`)
    await speaker.speakSentence(`Hi! I'm ${avatar.name}. Just start talking to me!`)
    if (!processing) avatarController.clearEmotion()
  }, 1000)

  // Mic toggle
  ui.onMicClick(() => {
    micMuted = !micMuted
    ui.setMicMuted(micMuted)
    if (micMuted) {
      recognizer.mute()
      ui.setStatus('Microphone muted', 'idle')
    } else {
      recognizer.unmute()
      ui.setStatus('Listening...', 'listening')
    }
  })

  // Speech recognition
  recognizer.onInterimResult((text) => {
    ui.setTranscript(text)
  })

  /** Speaks phrases in order, fetching each voice clip as soon as its text is known. */
  function createSpeechQueue() {
    let chain = Promise.resolve()
    let count = 0
    return {
      get empty() { return count === 0 },
      add(sentence) {
        const opening = count++ === 0
        const clip = speaker.prepare(sentence)
        clip.catch(() => {}) // speakSentence reports it
        chain = chain.then(() => {
          ui.setStatus('Speaking...', 'speaking')
          // A plain phrase keeps the mood of the one before it.
          const emotion = detectEmotion(sentence)
          if (opening || emotion !== 'neutral') avatarController.setSpeechEmotion(emotion)
          return speaker.speakSentence(sentence, clip)
        })
      },
      done: () => chain,
    }
  }

  async function respond(transcript) {
    if (processing) return
    processing = true
    ui.setTranscript('')
    speaker.stop() // cut off the greeting if it is still playing
    recognizer.mute() // avoid hearing our own voice

    chatStore.addUserMessage(transcript)
    ui.addChatBubble('user', transcript)
    ui.setStatus('Thinking...', 'thinking')
    avatarController.setEmotion('thinking')

    try {
      let full = ''
      let current = ''
      const queue = createSpeechQueue()
      const messages = chatStore.getOllamaMessages()
      chatStore.addAssistantMessage('')
      ui.addChatBubble('assistant', '')

      for await (const chunk of ollama.chat(messages)) {
        full += chunk
        current += chunk
        chatStore.updateLastAssistant(full)
        ui.updateLastBubble(full)
        for (let cut; (cut = takePhrase(current, queue.empty)); current = cut.rest) queue.add(cut.phrase)
      }
      if (current.trim()) queue.add(current.trim())
      if (/\b(hello|hi|hey)\b/i.test(transcript)) avatarController.playGesture('nod')
      await queue.done()
    } catch (err) {
      console.error('Error:', err)
      ui.updateLastBubble('Sorry, I had trouble answering: ' + err.message)
    } finally {
      avatarController.clearEmotion()
      processing = false
      if (micMuted) {
        ui.setStatus('Microphone muted', 'idle')
      } else {
        recognizer.unmute()
        if (recognizer.isListening()) ui.setStatus('Listening...', 'listening')
        else ui.setStatus('Ready - type a message', 'idle')
      }
    }
  }

  recognizer.onFinalResult(respond)
  recognizer.onDenied(() => ui.setStatus('Microphone blocked - type a message instead', 'idle'))
  ui.onTextSubmit(respond)

  // Start always-listening
  if (recognizer.isSupported()) {
    recognizer.start()
    ui.setStatus('Listening...', 'listening')
  } else {
    ui.setStatus('Ready - type a message (this browser has no speech recognition)', 'idle')
  }
}

main().catch(console.error)
