"""Sound as SRS sends it: Opus, 48 kHz mono, 40 ms a frame, 32 kbit/s (libopus through ctypes)."""

import ctypes
import ctypes.util

import numpy as np

RATE = 48_000
FRAME = RATE * 40 // 1000
BITRATE = 32_000
MAX_BYTES = 1275  # the most one Opus frame can be

_OK = 0
_APPLICATION_VOIP = 2048
_SET_BITRATE = 4002

_lib = ctypes.CDLL(ctypes.util.find_library("opus") or "libopus.so.0")
_lib.opus_encoder_create.restype = ctypes.c_void_p
_lib.opus_encoder_create.argtypes = [ctypes.c_int32, ctypes.c_int, ctypes.c_int, ctypes.POINTER(ctypes.c_int)]
_lib.opus_encoder_destroy.argtypes = [ctypes.c_void_p]
_lib.opus_encode.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_int32]


def resample(pcm: np.ndarray, rate: int) -> np.ndarray:
    """`pcm` (int16) at `rate`, brought to 48 kHz through its spectrum; a little silence behind it keeps the end off the start."""
    padded = np.concatenate([pcm.astype(np.float32), np.zeros(rate // 20, np.float32)])
    size = round(len(padded) * RATE / rate)
    sound = np.fft.irfft(np.fft.rfft(padded), size) * (size / len(padded))
    return np.clip(np.round(sound), -32768, 32767).astype(np.int16)


def encode(pcm: np.ndarray, rate: int) -> list[bytes]:
    """The Opus frames of `pcm` (int16, mono) at `rate`; the last one is filled up with silence."""
    sound = pcm if rate == RATE else resample(pcm, rate)
    sound = np.pad(sound, (0, -len(sound) % FRAME)).astype(np.int16)
    error = ctypes.c_int()
    encoder = _lib.opus_encoder_create(RATE, 1, _APPLICATION_VOIP, ctypes.byref(error))
    if error.value != _OK:
        raise RuntimeError(f"opus_encoder_create: {error.value}")
    try:
        _lib.opus_encoder_ctl(ctypes.c_void_p(encoder), _SET_BITRATE, ctypes.c_int(BITRATE))
        out = ctypes.create_string_buffer(MAX_BYTES)
        frames = []
        for at in range(0, len(sound), FRAME):
            size = _lib.opus_encode(encoder, sound[at : at + FRAME].tobytes(), FRAME, out, MAX_BYTES)
            if size < 0:
                raise RuntimeError(f"opus_encode: {size}")
            frames.append(out.raw[:size])
        return frames
    finally:
        _lib.opus_encoder_destroy(encoder)
