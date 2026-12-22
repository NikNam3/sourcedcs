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


def resample(sound: np.ndarray, rate: int) -> np.ndarray:
    """`sound` at `rate`, brought to 48 kHz through its spectrum; a little silence behind it keeps the end off the start."""
    padded = np.concatenate([sound, np.zeros(rate // 20)])
    size = round(len(padded) * RATE / rate)
    return np.fft.irfft(np.fft.rfft(padded), size) * (size / len(padded))


def encode(sound: np.ndarray, rate: int) -> list[bytes]:
    """The Opus frames of `sound` (float, mono, full scale 1) at `rate`; the last one is filled up with silence."""
    sound = sound if rate == RATE else resample(sound, rate)
    sound = np.pad(sound, (0, -len(sound) % FRAME))
    # Between two samples of the old rate the sound can be higher than either: made quieter as a whole, not clipped.
    pcm = np.round(sound * 32767 / max(1, np.abs(sound).max())).astype(np.int16)
    error = ctypes.c_int()
    encoder = _lib.opus_encoder_create(RATE, 1, _APPLICATION_VOIP, ctypes.byref(error))
    if error.value != _OK:
        raise RuntimeError(f"opus_encoder_create: {error.value}")
    try:
        _lib.opus_encoder_ctl(ctypes.c_void_p(encoder), _SET_BITRATE, ctypes.c_int(BITRATE))
        out = ctypes.create_string_buffer(MAX_BYTES)
        frames = []
        for at in range(0, len(pcm), FRAME):
            size = _lib.opus_encode(encoder, pcm[at : at + FRAME].tobytes(), FRAME, out, MAX_BYTES)
            if size < 0:
                raise RuntimeError(f"opus_encode: {size}")
            frames.append(out.raw[:size])
        return frames
    finally:
        _lib.opus_encoder_destroy(encoder)
