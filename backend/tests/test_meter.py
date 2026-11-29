"""POST /meter: the mid-month meter check reads one number from a photo and stores nothing (decision 0015)."""

import pytest
from fastapi.testclient import TestClient

from app import db, vision
from app import main as app_main
from app.llm import EXTRACT_SYSTEM, METER_SYSTEM
from app.main import app, get_llm
from app.ratelimit import limiter
from app.schemas import BillFields, MeterReading
from tests.test_storage_off import png


class MeterLLM:
    """Returns a fixed meter reading; any bill call is a bug on this endpoint."""

    def __init__(self, reading: MeterReading):
        self.reading = reading
        self.calls = 0

    def read_meter(self, image_bytes, media_type):
        self.calls += 1
        assert media_type in ("image/png", "image/jpeg")
        return self.reading

    def __getattr__(self, name):
        raise AssertionError(f"LLM.{name} must not be called by /meter")


@pytest.fixture
def meter_client(monkeypatch):
    monkeypatch.setattr(app_main, "STORAGE", "off")
    monkeypatch.setenv("RATE_LIMITS", "off")

    def no_database(*args, **kwargs):
        raise AssertionError("/meter must never touch the database")

    for name in ("connect", "upsert_bill", "previous_bill", "get_bill", "bills_for_account", "delete_older_than"):
        monkeypatch.setattr(db, name, no_database)

    def use(reading: MeterReading) -> tuple[TestClient, MeterLLM]:
        llm = MeterLLM(reading)
        app.dependency_overrides[get_llm] = lambda: llm
        return TestClient(app), llm

    yield use
    app.dependency_overrides.clear()


def post_meter(http: TestClient, consent: bool = True, name: str = "meter.png", content: bytes | None = None):
    data = {"consent": "true"} if consent else {}
    return http.post("/meter", files={"image": (name, content or png(), "image/png")}, data=data)


def test_a_readable_meter_returns_only_the_units_total(meter_client):
    http, llm = meter_client(MeterReading(is_meter=True, reading=15940))
    response = post_meter(http)
    assert response.status_code == 200
    assert response.json() == {"reading": 15940}
    assert llm.calls == 1


def test_a_meter_photo_needs_consent_before_it_reaches_the_model(meter_client):
    http, llm = meter_client(MeterReading(is_meter=True, reading=1))
    response = post_meter(http, consent=False)
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "consent_required"
    assert llm.calls == 0


def test_a_pdf_is_refused_with_415_and_names_the_meter(meter_client):
    http, llm = meter_client(MeterReading(is_meter=True, reading=1))
    response = post_meter(http, name="meter.pdf", content=b"%PDF-1.7")
    assert response.status_code == 415
    assert "photo of the meter" in response.json()["error"]["message"]
    assert llm.calls == 0


def test_a_photo_that_is_not_a_meter_gets_422_not_a_meter(meter_client):
    http, _ = meter_client(MeterReading(is_meter=False, reading=None))
    response = post_meter(http)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "not_a_meter"


def test_a_meter_showing_another_screen_asks_the_visitor_to_type_the_number(meter_client):
    # A digital meter photographed while showing the time or voltage: the model reports no reading.
    http, _ = meter_client(MeterReading(is_meter=True, reading=None))
    response = post_meter(http)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "meter_not_read"


def test_meter_photos_share_the_bill_upload_limit(meter_client, monkeypatch):
    http, llm = meter_client(MeterReading(is_meter=True, reading=1))
    monkeypatch.setenv("RATE_LIMITS", "on")
    monkeypatch.setattr(app_main, "UPLOADS_PER_HOUR", 1)
    monkeypatch.setattr(limiter, "hits", type(limiter.hits)(limiter.hits.default_factory))
    assert post_meter(http).status_code == 200
    response = post_meter(http)
    assert response.status_code == 429
    assert llm.calls == 1


def test_an_undecodable_photo_gets_400_before_the_model(meter_client, monkeypatch):
    http, llm = meter_client(MeterReading(is_meter=True, reading=1))

    def broken(image_bytes, media_type):
        raise vision.ImageDecodeError("This file is not a photo we can open.")

    monkeypatch.setattr(vision, "shrink_for_llm", broken)
    response = post_meter(http)
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "unreadable_image"
    assert llm.calls == 0


def test_bills_are_read_with_their_meter_reading_date():
    assert "reading_date" in BillFields.model_fields
    assert "reading_date" in EXTRACT_SYSTEM and "Reading Date" in EXTRACT_SYSTEM


def test_the_meter_prompt_refuses_to_guess_and_drops_tenths():
    assert "Never guess" in METER_SYSTEM
    assert "tenths" in METER_SYSTEM


def test_openai_reads_the_meter_with_the_meter_prompt_and_the_photo():
    from types import SimpleNamespace

    from app.llm_openai import OpenAILLM

    sent = {}

    def parse(**kwargs):
        sent.update(kwargs)
        message = SimpleNamespace(refusal=None, parsed=MeterReading(is_meter=True, reading=2345))
        return SimpleNamespace(choices=[SimpleNamespace(message=message)], usage=None, model="m")

    client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(parse=parse)))
    reading = OpenAILLM(client=client, model="m").read_meter(b"\x89PNG", "image/png")
    assert reading.reading == 2345
    assert sent["response_format"] is MeterReading
    system, user = sent["messages"]
    assert system["content"] == METER_SYSTEM
    assert user["content"][0]["image_url"]["url"].startswith("data:image/png;base64,")
