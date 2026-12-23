"""The requests, over a fake voice: python3 -m unittest discover -s piper/tests. Needs nothing but Python."""

import json
import sys
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server import MAX_TEXT, handler_of, problem_of  # noqa: E402

CALL = {"text": "Hello.", "model": "a", "speaker": 3, "speed": 1.1, "sound": "plain"}


class ServerTest(unittest.TestCase):
    def setUp(self) -> None:
        self.spoken: list[dict] = []
        self.now = self.most = 0

        def speak(call: dict) -> list[bytes]:
            self.now += 1
            self.most = max(self.most, self.now)
            self.spoken.append(call)
            threading.Event().wait(0.02)
            self.now -= 1
            if call["text"] == "boom":
                raise RuntimeError("no")
            return [b"\x01", b"\x02" * 300]

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), handler_of(["a", "b"], ["plain"], speak))
        self.server.RequestHandlerClass.log_error = lambda *_: None
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def ask(self, path: str, body: bytes | None = None) -> tuple[int, bytes]:
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{self.server.server_port}{path}", body, timeout=5) as answer:
                return answer.status, answer.read()
        except urllib.error.HTTPError as error:
            with error:
                return error.code, error.read()

    def test_frames_stand_behind_their_length(self) -> None:
        status, body = self.ask("/speak", json.dumps(CALL).encode())
        self.assertEqual((status, body), (200, b"\x00\x01\x01\x01\x2c" + b"\x02" * 300))
        self.assertEqual(self.spoken, [CALL])

    def test_health_names_the_models(self) -> None:
        status, body = self.ask("/healthz")
        self.assertEqual((status, json.loads(body)), (200, {"models": ["a", "b"]}))

    def test_one_call_at_a_time(self) -> None:
        calls = [threading.Thread(target=self.ask, args=("/speak", json.dumps(CALL).encode())) for _ in range(4)]
        for call in calls:
            call.start()
        for call in calls:
            call.join()
        self.assertEqual((len(self.spoken), self.most), (4, 1))

    def test_what_cannot_be_spoken_is_refused(self) -> None:
        self.assertEqual(self.ask("/speak", b"{")[0], 400)
        self.assertEqual(self.ask("/speak", b" " * 9000)[0], 413)
        self.assertEqual(self.ask("/other", b"{}")[0], 404)
        self.assertEqual(self.ask("/speak", json.dumps({**CALL, "text": "boom"}).encode())[0], 500)
        self.assertEqual(self.ask("/speak", json.dumps(CALL).encode())[0], 200)

    def test_problems(self) -> None:
        self.assertIsNone(problem_of(CALL, ["a"], ["plain"]))
        bad = [None, {}, {**CALL, "more": 1}, {**CALL, "text": " "}, {**CALL, "text": "x" * (MAX_TEXT + 1)}, {**CALL, "model": "c"},
               {**CALL, "speaker": -1}, {**CALL, "speaker": True}, {**CALL, "speaker": 1.5}, {**CALL, "speed": 3}, {**CALL, "speed": "1"},
               {**CALL, "sound": "loud"}, {**CALL, "sound": ["plain"]}]
        for call in bad:
            self.assertIsNotNone(problem_of(call, ["a"], ["plain"]), call)


if __name__ == "__main__":
    unittest.main()
