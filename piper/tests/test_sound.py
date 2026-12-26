"""The pauses and the hard sound, on made-up tones: python3 piper/tests/test_sound.py. Needs numpy."""

import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from sound import PAUSE_S, SOUNDS, shorten_pauses  # noqa: E402

RATE = 22050


def tone(seconds: float, hz: float = 200, level: float = 0.3) -> np.ndarray:
    return level * np.sin(2 * np.pi * hz * np.arange(int(seconds * RATE)) / RATE)


def quiet(seconds: float) -> np.ndarray:
    return np.zeros(int(seconds * RATE))


def level_of(sound: np.ndarray) -> float:
    return float(np.sqrt((sound[len(sound) // 4 : -len(sound) // 4] ** 2).mean()))


def decibel(ratio: float) -> float:
    return 20 * np.log10(ratio)


class PausesTest(unittest.TestCase):
    def test_a_long_pause_is_cut_to_the_longest_allowed(self) -> None:
        out = shorten_pauses(np.concatenate([tone(0.5), quiet(0.3), tone(0.5), quiet(0.2), tone(0.5)]), RATE)
        self.assertAlmostEqual(len(out) / RATE, 1.5 + 2 * PAUSE_S, delta=0.03)
        self.assertAlmostEqual(np.count_nonzero(np.abs(out) > 1e-9) / RATE, 1.5, delta=0.01, msg="none of the speech is lost")

    def test_what_is_short_or_at_an_end_stays(self) -> None:
        for sound in (np.concatenate([tone(0.5), quiet(0.05), tone(0.5)]), np.concatenate([quiet(0.3), tone(0.5), quiet(0.3)]),
                      tone(0.004), quiet(0.5), quiet(0)):
            np.testing.assert_array_equal(shorten_pauses(sound, RATE), sound)

    def test_the_cut_does_not_click(self) -> None:
        hum = tone(0.3, 60, 0.02)  # quiet, not silent
        out = shorten_pauses(np.concatenate([tone(0.5), hum, tone(0.5)]), RATE)
        self.assertLess(len(out) / RATE, 1 + PAUSE_S + 0.03)
        steepest = np.abs(np.diff(tone(0.5))).max()
        self.assertLessEqual(np.abs(np.diff(out)).max(), steepest * 1.05)


class HardSoundTest(unittest.TestCase):
    def hard(self, sound: np.ndarray) -> np.ndarray:
        return SOUNDS["hard"](sound, RATE)

    def test_plain_changes_nothing(self) -> None:
        np.testing.assert_array_equal(SOUNDS["plain"](tone(0.2), RATE), tone(0.2))

    def test_consonants_come_forward_and_the_bass_goes(self) -> None:
        gain = {hz: decibel(level_of(self.hard(tone(1, hz, 0.002))) / level_of(tone(1, hz, 0.002))) for hz in (100, 250, 1000, 3000)}
        make_up = decibel(4)  # so quiet a tone is not compressed: what is left is the filters
        self.assertAlmostEqual(gain[3000] - make_up, 9, delta=0.3)
        self.assertAlmostEqual(gain[250] - make_up, -3 - 4, delta=0.3)
        self.assertLess(gain[100] - make_up, -14)
        self.assertLess(abs(gain[1000] - make_up), 2)

    def test_loud_and_quiet_syllables_come_closer(self) -> None:
        loud, soft = (level_of(self.hard(tone(1, 1000, level))) for level in (0.4, 0.15))
        self.assertAlmostEqual(decibel(loud / soft), decibel(0.4 / 0.15) / 5, delta=0.2)

    def test_nothing_clips(self) -> None:
        noise = np.random.default_rng(1).uniform(-1, 1, RATE)
        for sound in (noise, np.concatenate([quiet(0.2), tone(0.3, 3000, 1.0)]), tone(0.5, 1000, 1.0)):
            out = self.hard(sound)
            self.assertEqual(len(out), len(sound))
            self.assertLessEqual(np.abs(out).max(), 0.9 + 1e-9)

    def test_silence_stays_silent(self) -> None:
        np.testing.assert_allclose(self.hard(quiet(0.2)), 0)


if __name__ == "__main__":
    unittest.main()
