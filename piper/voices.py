"""The Piper voices, loaded once at the start."""

import json
from pathlib import Path

import numpy as np
import onnxruntime
from piper_tts import PiperVoice, SynthesisConfig
from piper_tts.config import PiperConfig


class Voices:
    def __init__(self, directory: Path, threads: int) -> None:
        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads = threads
        options.inter_op_num_threads = 1
        # Calls differ in length; kept buffers for each would grow the process by hundreds of MB.
        options.enable_cpu_mem_arena = False
        options.enable_mem_pattern = False
        self._voices = {path.stem: self._load(path, options) for path in sorted(directory.glob("*.onnx"))}
        if not self._voices:
            raise SystemExit(f"no voice model in {directory}")

    @staticmethod
    def _load(path: Path, options: onnxruntime.SessionOptions) -> PiperVoice:
        config = PiperConfig.from_dict(json.loads(Path(f"{path}.json").read_text(encoding="utf-8")))
        session = onnxruntime.InferenceSession(str(path), sess_options=options, providers=["CPUExecutionProvider"])
        return PiperVoice(config=config, session=session)

    def names(self) -> list[str]:
        return list(self._voices)

    def speak(self, text: str, model: str, speaker: int, speed: float) -> tuple[np.ndarray, int]:
        """The speech as int16 samples and their rate. Any `speaker` number is one of the model's; `speed` 1 is as the model speaks."""
        voice = self._voices[model]
        config = SynthesisConfig(speaker_id=speaker % voice.config.num_speakers, length_scale=1 / speed)
        parts = [np.frombuffer(chunk.audio_int16_bytes, np.int16) for chunk in voice.synthesize(text, config)]
        return np.concatenate(parts), voice.config.sample_rate
