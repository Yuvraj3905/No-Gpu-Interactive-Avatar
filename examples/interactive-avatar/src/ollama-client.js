const systemPrompt = (name) => `You are ${name}, a warm, friendly AI voice assistant. Always give a real, useful answer. Use 2 or 3 short sentences of under 12 words each. No lists or emojis.`

// Small models first: they answer in seconds on a CPU, larger ones can take minutes.
const PREFERRED_MODELS = ['qwen2.5:0.5b', 'llama3.2:1b', 'llama3.2:latest', 'llama3.1:latest']

/** Keep the model in memory between turns, so nobody waits for it to load again. */
const KEEP_ALIVE = '30m'

export class OllamaClient {
  constructor(name = 'Alex', baseUrl = '/api/ollama', model = null) {
    this.system = systemPrompt(name)
    this.baseUrl = baseUrl
    this.controller = null
    this.model = model
  }

  /** Use the preferred model if installed, otherwise whatever this machine has. */
  async pickModel() {
    if (this.model) return this.model
    const res = await fetch(`${this.baseUrl}/api/tags`).catch(() => null)
    if (!res?.ok) throw new Error('Cannot reach Ollama. Start it with: ollama serve')
    const names = ((await res.json()).models ?? []).map((m) => m.name)
    this.model = PREFERRED_MODELS.find((m) => names.includes(m)) ?? names[0]
    if (!this.model) throw new Error('Ollama has no models. Run: ollama pull llama3.2:1b')
    return this.model
  }

  /** Load the model and let it read the system prompt before the first question. */
  async warmUp() {
    const model = await this.pickModel()
    await fetch(`${this.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [{ role: 'system', content: this.system }, { role: 'user', content: 'Hi' }],
        stream: false,
        keep_alive: KEEP_ALIVE,
        options: { num_predict: 1 },
      }),
    })
  }

  async *chat(messages) {
    this.controller = new AbortController()

    const allMessages = [
      { role: 'system', content: this.system },
      ...messages,
    ]

    const model = await this.pickModel()
    let response
    try {
      response = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages: allMessages,
          stream: true,
          keep_alive: KEEP_ALIVE,
        }),
        signal: this.controller.signal,
      })
    } catch (err) {
      if (err.name === 'AbortError') return
      throw new Error('Cannot reach Ollama. Is it running? Start with: OLLAMA_ORIGINS=* ollama serve')
    }

    if (!response.ok) {
      throw new Error(`Ollama error: ${response.status} ${response.statusText}`)
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let pending = '' // a JSON line can be split across chunks

    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      const lines = (pending + decoder.decode(value, { stream: true })).split('\n')
      pending = lines.pop()
      for (const line of lines) {
        if (!line.trim()) continue
        try {
          const json = JSON.parse(line)
          if (json.message?.content) {
            yield json.message.content
          }
        } catch {}
      }
    }
  }

  abort() {
    this.controller?.abort()
    this.controller = null
  }
}
