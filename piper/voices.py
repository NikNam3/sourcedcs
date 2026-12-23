"""The Piper voices, loaded once at the start."""

import json
from pathlib import Path

import numpy as np
import onnxruntime
from piper_tts import PiperVoice, SynthesisConfig
from piper_tts.config import PiperConfig

# Piper draws two things at random. The length of each sound: off, or a pilot hesitates inside an instruction. The melody: more
# than Piper's own third, or it is flat. Both chosen by ear for every voice (docs/adr/0196), so they are no setting.
_LENGTH_NOISE = 0.0
_MELODY_NOISE = 0.9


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
        """The speech as samples (float, full scale 1) and their rate. Any `speaker` number is one of the model's; `speed` 1 is as the
        model speaks."""
        voice = self._voices[model]
        config = SynthesisConfig(speaker_id=speaker % voice.config.num_speakers, length_scale=1 / speed,
                                 noise_w_scale=_LENGTH_NOISE, noise_scale=_MELODY_NOISE)
        parts = [np.frombuffer(chunk.audio_int16_bytes, np.int16) for chunk in voice.synthesize(text, config)]
        return np.concatenate(parts) / 32768, voice.config.sample_rate
