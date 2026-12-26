"""Build identity endpoint tests."""
from fastapi.testclient import TestClient
from app import main

client = TestClient(main.app)


def test_build_version_reports_commit_and_static_page_readiness(monkeypatch):
    monkeypatch.setenv("CRYPTOSCOPE_BUILD_COMMIT", "a" * 40)
    response = client.get("/api/build/version")
    assert response.status_code == 200
    payload = response.json()
    assert payload["commit"] == "a" * 40
    assert payload["version"] == main.app.version
    assert payload["static_root_present"] is True
    assert payload["pages_directory_present"] is True
    assert payload["pages_available"] == payload["pages_expected"] == 22


def test_build_version_falls_back_safely_when_git_metadata_is_unavailable(monkeypatch):
    for name in (
        "CRYPTOSCOPE_BUILD_COMMIT",
        "GIT_COMMIT",
        "SOURCE_COMMIT",
        "SOURCE_VERSION",
        "COMMIT_SHA",
        "GITHUB_SHA",
    ):
        monkeypatch.delenv(name, raising=False)

    def unavailable_git(*args, **kwargs):
        raise FileNotFoundError("git metadata is unavailable")

    monkeypatch.setattr(main.subprocess, "run", unavailable_git)
    response = client.get("/api/build/version")
    assert response.status_code == 200
    payload = response.json()
    assert payload["commit"] is None
    assert "DATABASE_URL" not in payload
    assert "CRYPTOSCOPE_SESSION_SECRET" not in payload
