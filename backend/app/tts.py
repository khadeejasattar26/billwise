"""Read the explanation aloud on the server, so it works on any phone or browser.

Browsers only speak Urdu when the device has an Urdu voice installed, and many don't. This uses
Microsoft's neural voices through the `edge-tts` package (free, no key; it calls the same
service as Microsoft Edge's "Read aloud", which is not an official public API and could change).
The text sent is the explanation only: amounts and dates, no name or account number.
"""

import re
import time

import edge_tts

# Voices are tried in order. On 2026-11-29 the service still listed both Pakistani Urdu voices
# (ur-PK-UzmaNeural, ur-PK-AsadNeural) but returned no audio for them, while the Indian Urdu voice
# ur-IN-GulNeural read the same Urdu text. Uzma stays first so it is used again if it comes back.
VOICES = {
    "ur": ["ur-PK-UzmaNeural", "ur-IN-GulNeural"],
    "en": ["en-GB-SoniaNeural"],
}
MAX_CHARS = 1500
# A voice that failed is skipped for an hour, so each tap doesn't wait ~3 s for it to fail again.
SKIP_FAILED_VOICE_SECONDS = 3600

_failed_until: dict[str, float] = {}


# کل is both "kul" (total) and "kal" (tomorrow), and the voices read it as "kal". Adding the pesh
# (کُل) did not help: ur-IN-GulNeural still said "kal" (checked by ear on 2026-11-29). Before a
# money/amount word or a number it means total, so the voice hears ٹوٹل ("total", the everyday word on
# Pakistani bills) instead. "کل دوبارہ کوشش کریں" (try again tomorrow) is left as "kal".
_KUL = re.compile(r"(?<![؀-ۿ])کُ?ل(?=\s+(?:رقم|بل|ادائیگی|یونٹ|خرچ|قیمت|ٹیکس|روپے|[0-9۰-۹]))")


def fix_pronunciation(text: str) -> str:
    """Swap words the voices mispronounce for ones they say right; the text on screen is unchanged."""
    return _KUL.sub("ٹوٹل", text)


class SpeechError(RuntimeError):
    """The speech service could not produce audio."""


async def _speak(text: str, voice: str) -> bytes:
    """MP3 audio of `text` in one voice, spoken a little slower than normal for older listeners."""
    communicate = edge_tts.Communicate(text, voice, rate="-10%")
    audio = bytearray()
    try:
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                audio.extend(chunk["data"])
    except Exception as exc:  # network failure or a service change
        raise SpeechError(f"{voice}: {exc}") from exc
    if not audio:
        raise SpeechError(f"{voice}: no audio returned.")
    return bytes(audio)


async def synthesize(text: str, lang: str) -> bytes:
    """MP3 audio of `text` from the first voice for `lang` that works.

    Raises SpeechError when every voice fails; the frontend then falls back to the browser voice.
    """
    voices = VOICES.get(lang, VOICES["ur"])
    now = time.monotonic()
    # Voices that failed recently go last instead of being dropped, so one is always tried.
    ordered = sorted(voices, key=lambda v: _failed_until.get(v, 0) > now)
    errors = []
    for voice in ordered:
        try:
            audio = await _speak(fix_pronunciation(text[:MAX_CHARS]), voice)
        except SpeechError as exc:
            _failed_until[voice] = time.monotonic() + SKIP_FAILED_VOICE_SECONDS
            errors.append(str(exc))
            continue
        _failed_until.pop(voice, None)
        return audio
    raise SpeechError("Speech service failed: " + "; ".join(errors))
