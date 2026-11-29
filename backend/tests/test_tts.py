"""Voice fallback, with the Microsoft service replaced by a fake (no network)."""

import asyncio

import pytest

from app import tts


@pytest.fixture(autouse=True)
def fake_service(monkeypatch):
    """Uzma returns no audio, as the real service did on 2026-11-29; every other voice works."""
    calls = []

    async def fake_speak(text, voice):
        calls.append(voice)
        if voice == "ur-PK-UzmaNeural":
            raise tts.SpeechError(f"{voice}: no audio returned.")
        return f"mp3:{voice}".encode()

    monkeypatch.setattr(tts, "_speak", fake_speak)
    monkeypatch.setattr(tts, "_failed_until", {})
    return calls


def test_urdu_falls_back_to_the_next_voice_when_the_pakistani_voice_returns_nothing(fake_service):
    assert asyncio.run(tts.synthesize("سلام", "ur")) == b"mp3:ur-IN-GulNeural"
    assert fake_service == ["ur-PK-UzmaNeural", "ur-IN-GulNeural"]


def test_a_failed_voice_is_tried_last_for_the_next_hour(fake_service):
    asyncio.run(tts.synthesize("سلام", "ur"))
    fake_service.clear()
    asyncio.run(tts.synthesize("سلام", "ur"))
    assert fake_service == ["ur-IN-GulNeural"]  # no ~3 s wait for Uzma to fail again


def test_the_failed_voice_is_tried_first_again_after_an_hour(fake_service, monkeypatch):
    asyncio.run(tts.synthesize("سلام", "ur"))
    tts._failed_until["ur-PK-UzmaNeural"] -= tts.SKIP_FAILED_VOICE_SECONDS + 1
    fake_service.clear()
    asyncio.run(tts.synthesize("سلام", "ur"))
    assert fake_service[0] == "ur-PK-UzmaNeural"


def test_speech_error_lists_every_voice_when_all_fail(monkeypatch):
    async def always_fail(text, voice):
        raise tts.SpeechError(f"{voice}: no audio returned.")

    monkeypatch.setattr(tts, "_speak", always_fail)
    with pytest.raises(tts.SpeechError, match="ur-PK-UzmaNeural.*ur-IN-GulNeural"):
        asyncio.run(tts.synthesize("سلام", "ur"))


@pytest.mark.parametrize("text, spoken", [
    ("آپ کا کل بل 9,600 روپے ہے۔", "آپ کا ٹوٹل بل 9,600 روپے ہے۔"),
    ("مگر کل رقم 9,600 روپے لکھی ہے۔", "مگر ٹوٹل رقم 9,600 روپے لکھی ہے۔"),
    ("اضافی لگیں گے (کل 10,940 روپے)۔", "اضافی لگیں گے (ٹوٹل 10,940 روپے)۔"),
    ("کل رقم", "ٹوٹل رقم"),
    ("کُل رقم", "ٹوٹل رقم"),  # GPT sometimes writes the pesh; the voice still says "kal"
    # "tomorrow" stays "kal"; longer words that contain کل are untouched
    ("آج کی حد پوری ہو گئی ہے۔ کل دوبارہ کوشش کریں۔", "آج کی حد پوری ہو گئی ہے۔ کل دوبارہ کوشش کریں۔"),
    ("بجلی کا بل مشکل رقم", "بجلی کا بل مشکل رقم"),
])
def test_total_kul_is_spoken_as_total_not_kal(text, spoken):
    assert tts.fix_pronunciation(text) == spoken


def test_the_voice_service_receives_the_fixed_text(fake_service, monkeypatch):
    sent = []

    async def capture(text, voice):
        sent.append(text)
        return b"mp3"

    monkeypatch.setattr(tts, "_speak", capture)
    asyncio.run(tts.synthesize("آپ کا کل بل 9,600 روپے ہے۔", "ur"))
    assert sent == ["آپ کا ٹوٹل بل 9,600 روپے ہے۔"]
