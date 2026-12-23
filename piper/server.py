"""Text in, Opus frames out (docs/adr/0196), over HTTP on the stack's inner network.

POST /speak {"text", "model", "speaker", "speed", "sound"}: the frames of SRS (opus.py), each behind its length
(16 bits, big endian).
GET /healthz: 200 with the model names.
One call is spoken at a time; the health check is answered meanwhile. Nothing said is kept or logged.
"""

import json
import os
import struct
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

MAX_TEXT = 1000
MAX_BODY = 8000


def _is_number(value: object, kind: type | tuple[type, ...]) -> bool:
    return isinstance(value, kind) and not isinstance(value, bool)


def problem_of(call: object, models: list[str], sounds: list[str]) -> str | None:
    """Why `call` cannot be spoken, or None."""
    if not isinstance(call, dict) or set(call) != {"text", "model", "speaker", "speed", "sound"}:
        return "wants text, model, speaker, speed and sound"
    if not isinstance(call["text"], str) or not call["text"].strip() or len(call["text"]) > MAX_TEXT:
        return f"text is 1 to {MAX_TEXT} characters"
    if call["model"] not in models:
        return f"model is one of {', '.join(models)}"
    if not _is_number(call["speaker"], int) or call["speaker"] < 0:
        return "speaker is a whole number from 0"
    if not _is_number(call["speed"], (int, float)) or not 0.5 <= call["speed"] <= 2:
        return "speed is from 0.5 to 2"
    if call["sound"] not in sounds:
        return f"sound is one of {', '.join(sounds)}"
    return None


def body_of(frames: list[bytes]) -> bytes:
    return b"".join(struct.pack(">H", len(frame)) + frame for frame in frames)


def handler_of(models: list[str], sounds: list[str], speak) -> type[BaseHTTPRequestHandler]:
    """The requests over `speak(call) -> frames`."""
    one_at_a_time = threading.Lock()

    class Handler(BaseHTTPRequestHandler):
        timeout = 30

        def _answer(self, status: int, body: bytes, kind: str = "text/plain; charset=utf-8") -> None:
            self.send_response(status)
            self.send_header("content-type", kind)
            self.send_header("content-length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self) -> None:
            if self.path == "/healthz":
                self._answer(200, json.dumps({"models": models}).encode(), "application/json")
            else:
                self._answer(404, b"not found")

        def do_POST(self) -> None:
            if self.path != "/speak":
                return self._answer(404, b"not found")
            length = self.headers.get("content-length", "")
            if not length.isdigit() or int(length) > MAX_BODY:
                return self._answer(413, b"no length, or too long")
            try:
                call = json.loads(self.rfile.read(int(length)))
            except ValueError:
                return self._answer(400, b"not JSON")
            problem = problem_of(call, models, sounds)
            if problem:
                return self._answer(400, problem.encode())
            try:
                with one_at_a_time:
                    frames = speak(call)
            except Exception as error:  # one bad call must not end the service
                self.log_error("speak failed: %r", error)
                return self._answer(500, b"could not speak")
            return self._answer(200, body_of(frames), "application/octet-stream")

        def log_request(self, code: object = "-", size: object = "-") -> None:
            pass

    return Handler


def main() -> None:
    from opus import encode
    from sound import SOUNDS, shorten_pauses
    from voices import Voices

    voices = Voices(Path(os.environ.get("PIPER_MODELS", "/models")), int(os.environ.get("PIPER_THREADS", "1")))

    def speak(call: dict) -> list[bytes]:
        speech, rate = voices.speak(call["text"], call["model"], call["speaker"], call["speed"])
        return encode(SOUNDS[call["sound"]](shorten_pauses(speech, rate), rate), rate)

    server = ThreadingHTTPServer(("", int(os.environ.get("PORT", "5000"))), handler_of(voices.names(), list(SOUNDS), speak))
    server.daemon_threads = True
    print(f"speaks with {', '.join(voices.names())}")
    server.serve_forever()


if __name__ == "__main__":
    main()
