"""Regression contracts for the zero-cost conversational Local Copilot."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ENGINE = (ROOT / "static/js/copilot/engine.js").read_text(encoding="utf-8")
CONTROLLER = (ROOT / "static/js/copilot/controller.js").read_text(encoding="utf-8")
HTML = (ROOT / "static/market-tools.html").read_text(encoding="utf-8")


def test_first_party_snapshot_only_and_no_paid_llm():
    assert "/api/market-tools/universe?kind=major" in ENGINE
    assert "/api/market-tools/universe?kind=altcoin" in ENGINE
    assert "/api/news?limit=12" in ENGINE
    assert "api.openai.com" not in ENGINE + CONTROLLER
    assert "fetch(" in ENGINE


def test_conversation_memory_and_reset_are_session_scoped():
    assert "cryptoscope-local-copilot-chat-v1" in ENGINE
    assert "sessionStorage.setItem(CHAT" in ENGINE
    assert "readChat" in ENGINE and "persistChat" in ENGINE
    assert "resetChat" in ENGINE and "engine.resetChat()" in CONTROLLER
    assert "memory.ticker" in ENGINE + CONTROLLER


def test_nlu_supports_tickers_comparisons_scans_news_and_trade_math():
    for token in ('"compare"', '"scan"', '"news"', '"trade"', '"ticker_price"', '"freshness"'):
        assert token in ENGINE
    for token in ("bitcoin", "ethereum", "solana", "بيتكوين", "إيثريوم", "سولانا"):
        assert token in ENGINE
    for token in ("Position size", "Risk amount", "Reward / risk", "Capital risk"):
        assert token in ENGINE
    assert "no price is guessed." in ENGINE
    assert "لا توجد بيانات محفوظة لهذا الرمز" in ENGINE
    assert "Advancers" in ENGINE and "Decliners" in ENGINE
    assert "r.name" in ENGINE


def test_chat_thread_cards_followups_and_accessible_ltr_values():
    for token in ("local-copilot-thread", "local-copilot-message", "local-copilot-metrics",
                  "local-copilot-chips", "local-copilot-typing", "local-copilot-reset"):
        assert token in CONTROLLER + HTML
    assert 'setAttribute("dir", "ltr")' in CONTROLLER
    assert 'unicodeBidi="isolate"' in CONTROLLER
    assert 'role","log"' in CONTROLLER
    assert ".local-copilot-thread{display:flex" in HTML
    assert "@media(max-width:640px)" in HTML


def test_snapshot_timestamps_are_guarded_and_source_badges_present():
    assert "dateLabel" in CONTROLLER
    assert "Invalid timestamp" in CONTROLLER
    assert "local-copilot-meta" in CONTROLLER + HTML
    assert "local-copilot-news-links" in CONTROLLER + HTML


def test_hashed_assets_pipeline_remains_the_only_versioning_mechanism():
    assert 'src="/static/js/copilot/engine.js"' in HTML
    assert 'src="/static/js/copilot/controller.js"' in HTML
    assert "?v=" not in HTML
