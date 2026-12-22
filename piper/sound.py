"""What becomes of the speech before it is sent, as chosen by ear (docs/adr/0196): shorter pauses for everybody, and the "hard"
sound of a cockpit radio for who asks for it. Samples are float, full scale 1."""

from collections.abc import Callable

import numpy as np

PAUSE_S = 0.07  # a longer quiet stretch inside a call sounds like hesitation: nobody pauses in an instruction they read back
_QUIET = 0.12  # of the loud parts' level
_WINDOW_S = 0.01
_FADE_S = 0.005


def _quiet_stretches(sound: np.ndarray, window: int) -> list[tuple[int, int]]:
    """The first sample of each quiet stretch and the one after it, those at the start and the end left out."""
    count = len(sound) // window
    if not count:
        return []
    level = np.sqrt((sound[: count * window].reshape(count, window) ** 2).mean(axis=1))
    is_quiet = level < _QUIET * np.percentile(level, 95)
    edges = np.flatnonzero(np.diff(is_quiet.astype(np.int8), prepend=0, append=0)).reshape(-1, 2)
    return [(start * window, end * window) for start, end in edges if start > 0 and end < count]


def shorten_pauses(sound: np.ndarray, rate: int) -> np.ndarray:
    """Every quiet stretch inside the call longer than PAUSE_S cut down to it, from its middle, with a short crossfade."""
    pause, fade = int(PAUSE_S * rate), int(_FADE_S * rate)
    fall = np.linspace(1, 0, fade)
    parts, at = [], 0
    for start, end in _quiet_stretches(sound, int(_WINDOW_S * rate)):
        if end - start <= pause:
            continue
        cut, resume = start + pause // 2, end - (pause - pause // 2)
        part = sound[at:cut].copy()
        part[-fade:] = part[-fade:] * fall + sound[resume - fade : resume] * (1 - fall)
        parts.append(part)
        at = resume
    return np.concatenate([*parts, sound[at:]])


# ── The hard sound: thin, forward consonants, every syllable equally loud ──

_HIGH_PASS_HZ = 250
_BELLS = ((3000, 9, 0.8), (250, -4, 1))  # Hz, dB, Q
_THRESHOLD, _RATIO, _KNEE = 0.06, 5, 8**0.5
_ATTACK_S, _RELEASE_S = 0.004, 0.06
_MAKE_UP = 4
_LIMIT, _LOOK_AHEAD_S = 0.9, 0.005


def _response(b: tuple, a: tuple, z: np.ndarray) -> np.ndarray:
    return (b[0] + b[1] * z + b[2] * z**2) / (a[0] + a[1] * z + a[2] * z**2)


def _equalise(sound: np.ndarray, rate: int) -> np.ndarray:
    """The high-pass and the bells (the usual second-order filters), all in one pass over the spectrum."""
    size = len(sound) + rate // 10  # the filters' tail falls into the silence behind, not onto the start
    z = np.exp(-2j * np.pi * np.arange(size // 2 + 1) / size)
    cos, alpha = np.cos(2 * np.pi * _HIGH_PASS_HZ / rate), np.sin(2 * np.pi * _HIGH_PASS_HZ / rate) / 2**0.5
    curve = _response(((1 + cos) / 2, -(1 + cos), (1 + cos) / 2), (1 + alpha, -2 * cos, 1 - alpha), z)
    for hz, gain, q in _BELLS:
        cos, alpha, amp = np.cos(2 * np.pi * hz / rate), np.sin(2 * np.pi * hz / rate) / (2 * q), 10 ** (gain / 40)
        curve = curve * _response((1 + alpha * amp, -2 * cos, 1 - alpha * amp), (1 + alpha / amp, -2 * cos, 1 - alpha / amp), z)
    return np.fft.irfft(np.fft.rfft(sound, size) * curve, size)[: len(sound)]


def _compress(sound: np.ndarray, rate: int) -> np.ndarray:
    """Above the threshold the level rises only a RATIO-th; a soft knee around it. The level is a mean square that follows the sound."""
    attack, release = (min(1.0, 4 / (s * rate)) for s in (_ATTACK_S, _RELEASE_S))
    level, levels = 0.0, []
    for power in (sound**2).tolist():  # each step needs the one before, so no array operation does it
        level += (power - level) * (attack if power > level else release)
        levels.append(level)
    over = np.log(np.maximum(levels, 1e-12)) / 2 - np.log(_THRESHOLD)
    half = np.log(_KNEE) / 2
    less = 1 - 1 / _RATIO
    in_knee = less * (np.clip(over, -half, half) + half) ** 2 / (4 * half)
    return sound * np.exp(-np.where(over > half, less * over, in_knee)) * _MAKE_UP


def _limit(sound: np.ndarray, rate: int) -> np.ndarray:
    """No peak above LIMIT: the gain is down before a peak comes and up again after it."""
    reach = int(_LOOK_AHEAD_S * rate)
    needed = np.minimum(1, _LIMIT / np.maximum(np.abs(sound), 1e-9))
    lowest = np.lib.stride_tricks.sliding_window_view(np.pad(needed, 2 * reach, constant_values=1), 2 * reach + 1).min(axis=1)
    return sound * np.convolve(lowest, np.full(2 * reach + 1, 1 / (2 * reach + 1)), "valid")


def _hard(sound: np.ndarray, rate: int) -> np.ndarray:
    return _limit(_compress(_equalise(sound, rate), rate), rate)


# The names a request can ask for.
SOUNDS: dict[str, Callable[[np.ndarray, int], np.ndarray]] = {"plain": lambda sound, rate: sound, "hard": _hard}
