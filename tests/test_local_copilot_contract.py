"""Regression contracts for the structured Smart Market Analyst workspace."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONTROLLER = (ROOT / "static/js/copilot/controller.js").read_text(encoding="utf-8")
HTML = (ROOT / "static/market-tools.html").read_text(encoding="utf-8")
ANALYSIS_HTML = (ROOT / "static/pages/analysis.html").read_text(encoding="utf-8")


def test_analyst_has_four_structured_interactive_modules():
    for token in ("Market Pulse", "Coin Analyzer", "Compare Assets", "Trade Evaluator",
                  "نظرة السوق", "فاحص العملة", "مقارنة الأصول", "مقيّم الصفقة"):
        assert token in CONTROLLER
    assert 'role","tablist"' in CONTROLLER
    assert 'role","tabpanel"' in CONTROLLER
    assert "analyst-tabs" in CONTROLLER + HTML


def test_analyst_uses_verified_market_and_publisher_sources():
    assert "/api/market-tools/universe?kind=major" in CONTROLLER
    assert "/api/market-tools/universe?kind=altcoin" in CONTROLLER
    assert "/api/news?limit=30" in CONTROLLER
    assert "market data" in CONTROLLER.lower()
    assert "meta.partial" in CONTROLLER
    assert "as_of" not in CONTROLLER


def test_coin_compare_and_trade_controls_are_real_interactions():
    for token in ("analyst-coin", "analyst-a", "analyst-b", 'i.id="trade-"+id',
                  '"capital","number",1000', '"entry","number",""', '"stop","number",""', '"target","number",""', "riskAmount",
                  "quantity", "riskPercent", "Reward / Risk"):
        assert token in CONTROLLER
    assert "addEventListener(\"change\"" in CONTROLLER
    assert "addEventListener(\"submit\"" in CONTROLLER
    assert "position size" in CONTROLLER.lower()
    assert 'const valueAt=index=>fields[index]?.value??""' in CONTROLLER
    assert "Number(valueAt(0))" in CONTROLLER
    assert 'Number($("trade-capital").value)' not in CONTROLLER
    assert "panel.append(form,output);calculate(false);" in CONTROLLER
    assert "تحقق من إدخال سعر الدخول ووقف الخسارة" in CONTROLLER
    assert "Enter positive entry and stop prices to calculate position size." in CONTROLLER


def test_no_open_ended_chat_or_generic_prompt_dead_ends():
    for token in ('id="local-copilot-input"', 'id="local-copilot-thread"', 'id="local-copilot-send"',
                  "placeholder:\"Ask about a coin", "اسأل عن عملة أو قارن"):
        assert token not in CONTROLLER + HTML
    assert "analyst-workspace" in HTML
    assert "analyst-trade-form" in HTML


def test_rtl_ltr_formatting_and_single_risk_disclaimer():
    assert 'e.dir="ltr"' in CONTROLLER
    assert "unicodeBidi=\"isolate\"" in CONTROLLER
    assert "لأغراض معلوماتية فقط وليست توصية استثمارية." in CONTROLLER
    assert "For informational purposes only; not investment advice." in CONTROLLER


def test_hashed_assets_pipeline_remains_the_only_versioning_mechanism():
    assert 'src="/static/js/copilot/controller.js"' in HTML
    assert 'src="/static/js/copilot/engine.js"' not in HTML
    assert "?v=" not in HTML


def test_arabic_translation_and_null_leaks_are_blocked_on_both_target_pages():
    sources = CONTROLLER + HTML + ANALYSIS_HTML + (ROOT / "static/js/pages/analysis.js").read_text(encoding="utf-8") + (ROOT / "static/js/shared/language-state.js").read_text(encoding="utf-8") + (ROOT / "static/js/shared/language-ui.js").read_text(encoding="utf-8")
    for phrase in ("الجمهورية الصناعية", "فاحص الكوخ", "التجويف", "موسع بريد", "درع الموسكو فقط", "ات سيد المبنى", "وصفة استثمارية"):
        assert phrase not in sources
    assert 'translate="no"' in HTML and 'translate="no"' in ANALYSIS_HTML
    assert "txt!==undefined&&txt!==null" in CONTROLLER
    assert "m.hidden=true" in CONTROLLER
