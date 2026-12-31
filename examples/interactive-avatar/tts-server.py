#!/usr/bin/env python3
"""
Tiny TTS server using edge-tts (Microsoft Edge neural voices).
Listens on port 5190, returns speech plus word timings for lip-sync.

Usage:
    pip install edge-tts
    python tts-server.py

Note: edge-tts sends the text to Microsoft's online voice service.

API:
    POST /tts  { "text": "Hello world" }
    Returns: { "audio": <base64 mp3>, "words": [{ "text", "start", "end" }] }  (seconds)
"""

import asyncio
import base64
import json
import re
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

VOICE = "en-US-AndrewNeural"  # default, matches Alex
VOICE_NAME = re.compile(r"^[a-z]{2,3}-[A-Za-z]+(-[A-Za-z]+)*Neural$")  # the page may ask for any edge-tts voice
PORT = 5190


class TTSHandler(BaseHTTPRequestHandler):
    def do_POST(self):
        if self.path == "/tts":
            length = int(self.headers.get("Content-Length", 0))
            body = self.rfile.read(length)
            data = json.loads(body)
            text = data.get("text", "")

            if not text:
                self.send_response(400)
                self.end_headers()
                self.wfile.write(b"Missing text")
                return

            # Generate audio
            try:
                body = json.dumps(asyncio.run(generate_speech(text, data.get("voice")))).encode()
            except Exception as err:  # offline, or the voice service refused
                print(f"[TTS] failed: {err}")
                self.send_response(502)
                self.end_headers()
                return

            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        else:
            self.send_response(404)
            self.end_headers()

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def log_message(self, format, *args):
        print(f"[TTS] {args[0]}")


async def generate_speech(text, voice=None):
    import edge_tts
    communicate = edge_tts.Communicate(text, voice if isinstance(voice, str) and VOICE_NAME.match(voice) else VOICE, boundary="WordBoundary")
    audio, words = b"", []
    async for chunk in communicate.stream():
        if chunk["type"] == "audio":
            audio += chunk["data"]
        elif chunk["type"] == "WordBoundary":
            start = chunk["offset"] / 1e7  # 100 ns ticks
            words.append({"text": chunk["text"], "start": start, "end": start + chunk["duration"] / 1e7})
    return {"audio": base64.b64encode(audio).decode(), "words": words}


if __name__ == "__main__":
    print(f"TTS server starting on http://localhost:{PORT}")
    print(f"Voice: {VOICE}")
    server = ThreadingHTTPServer(("127.0.0.1", PORT), TTSHandler)
    server.serve_forever()
