"""Smart Turn v3.2: does this recording sound finished, or like a pause in the middle?

The model is from https://huggingface.co/pipecat-ai/smart-turn-v3 (BSD 2-Clause, see LICENSE).
It hears tone and rhythm, not meaning. `features` does what transformers.WhisperFeatureExtractor
does for it, so that we do not need that package.
"""
import logging
from functools import cache
from pathlib import Path

import numpy as np

log = logging.getLogger(__name__)

RATE = 16000
SAMPLES = 8 * RATE  # the model always takes 8 seconds, with the end of the speech at the end
FFT, HOP, MELS = 400, 160, 80


def _mel_filters() -> np.ndarray:
    """Triangular filters on the Slaney mel scale: linear up to 1 kHz, logarithmic above."""
    top = 15 + np.log(8) * 27 / np.log(6.4)  # 8 kHz in mels
    mels = np.linspace(0, top, MELS + 2)
    edges = np.where(mels < 15, mels * 200 / 3, 1000 * np.exp((mels - 15) * np.log(6.4) / 27))
    slopes = edges[None, :] - np.linspace(0, RATE / 2, FFT // 2 + 1)[:, None]
    widths = np.diff(edges)
    filters = np.maximum(0, np.minimum(-slopes[:, :-2] / widths[:-1], slopes[:, 2:] / widths[1:]))
    return filters * (2 / (edges[2:] - edges[:-2]))


FILTERS = _mel_filters()
WINDOW = np.hanning(FFT + 1)[:-1]


def features(audio: np.ndarray) -> np.ndarray:
    """Log-mel features, shape (80, 800), of exactly 8 seconds of audio."""
    audio = (audio - audio.mean()) / np.sqrt(audio.var() + 1e-7)
    padded = np.pad(audio.astype(np.float64), FFT // 2, mode="reflect")
    frames = np.lib.stride_tricks.sliding_window_view(padded, FFT)[::HOP][:-1]
    power = np.abs(np.fft.rfft(frames * WINDOW)) ** 2
    mel = np.log10(np.maximum(1e-10, power @ FILTERS)).T
    return ((np.maximum(mel, mel.max() - 8) + 4) / 4).astype(np.float32)


@cache
def _model():
    try:
        import onnxruntime
    except ImportError:
        log.warning("onnxruntime is not installed, so nothing listens for how an answer sounds")
        return None
    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads = options.inter_op_num_threads = 1
    return onnxruntime.InferenceSession(Path(__file__).with_name("smart-turn-v3.2-cpu.onnx"), options)


def finished(pcm: bytes) -> float | None:
    """The chance, from 0 to 1, that the speaker is done. Takes 16 kHz PCM. None if the model cannot run."""
    model = _model()
    if model is None or not pcm:
        return None
    audio = np.frombuffer(pcm[-SAMPLES * 2:], np.int16).astype(np.float32) / 32768
    audio = np.pad(audio, (SAMPLES - len(audio), 0))
    return float(model.run(None, {"input_features": features(audio)[None]})[0].item())
