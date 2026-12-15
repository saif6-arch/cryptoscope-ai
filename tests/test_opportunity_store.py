import pytest

from app import database as database_module


def test_signal_ledger_is_idempotent_and_keeps_closed_outcomes(tmp_path, monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setenv("CRYPTOSCOPE_DB_PATH", str(tmp_path / "signals.sqlite3"))
    database_module._initialized.clear()
    database_module.initialize_database()
    values = (
        "binance:spot:TESTUSDT:1h:ema20_50_atr_spot_v1:123",
        "TESTUSDT", "binance", "spot", "1h", "ema20_50_atr_spot_v1",
        "2026-01-01T00:00:00+00:00", 123, 100.0, 95.0, 110.0, 2.0,
        "open", 100.0, None, None, None, None,
    )
    sql = """INSERT INTO opportunity_signals
        (signal_key, symbol, exchange, market, interval, strategy, created_at,
         signal_candle_close_time, entry_price, stop_price, target_price, risk_reward,
         status, last_price, outcome, closed_at, exit_price, exit_reason)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(signal_key) DO NOTHING"""
    with database_module.database() as connection:
        first = connection.execute(sql, values)
        second = connection.execute(sql, values)
        assert first.rowcount == 1
        assert second.rowcount == 0
        connection.execute(
            """UPDATE opportunity_signals
               SET status = ?, outcome = ?, closed_at = ?, exit_price = ?, exit_reason = ?
               WHERE signal_key = ?""",
            ("stopped", "loss", 456, 94.0, "stop_loss", values[0]),
        )
    with database_module.database() as connection:
        rows = connection.execute("SELECT * FROM opportunity_signals").fetchall()
    assert len(rows) == 1
    row = dict(rows[0])
    assert row["status"] == "stopped"
    assert row["outcome"] == "loss"
    assert row["entry_price"] == 100.0
    assert row["stop_price"] == 95.0
    assert row["exit_price"] == 94.0
    database_module._initialized.clear()
