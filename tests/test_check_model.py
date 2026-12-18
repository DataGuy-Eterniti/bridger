"""Offline tests for scripts/check_model.py. No network calls are made."""

from scripts import check_model


def _no_dotenv(monkeypatch):
    monkeypatch.setattr(check_model, "load_dotenv", lambda *a, **k: False)


def test_rejects_model_not_in_allowed_list(monkeypatch, capsys):
    _no_dotenv(monkeypatch)
    monkeypatch.setenv("OPENROUTER_API_KEY", "dummy-not-a-real-key")
    assert check_model.main(["--model", "google/gemini-2.5-flash"]) == 2
    out = capsys.readouterr().out
    assert "not in the allowed list" in out
    assert "dummy-not-a-real-key" not in out


def test_missing_key_is_reported_clearly(monkeypatch, capsys):
    _no_dotenv(monkeypatch)
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    assert check_model.main([]) == 2
    assert "OPENROUTER_API_KEY is missing" in capsys.readouterr().out


def test_placeholder_key_counts_as_missing(monkeypatch, capsys):
    _no_dotenv(monkeypatch)
    monkeypatch.setenv("OPENROUTER_API_KEY", "your-key-here")
    assert check_model.main([]) == 2
    assert "OPENROUTER_API_KEY is missing" in capsys.readouterr().out


def test_default_model_is_allowed():
    assert check_model.DEFAULT_MODEL in check_model.ALLOWED_MODELS
    assert "qwen/qwen3-coder" in check_model.ALLOWED_MODELS
