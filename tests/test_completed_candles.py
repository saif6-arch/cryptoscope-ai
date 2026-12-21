import time

from app import main


def _raw_candles(count=60):
    rows = []
    for index in range(count):
        opened = index * 60_000
        close_time = 1_000_001 if index == count - 1 else 999_000
        price = 100.0 + index
        rows.append([
            opened, price, price + 1, price - 1, price + 0.5, 1000.0,
            close_time, 0.0, 0, 0.0, 0.0, 0,
        ])
    return rows


def test_completed_candles_frame_excludes_still_forming_candle(monkeypatch):
    monkeypatch.setattr(main.time, "time", lambda: 1000.0)

    frame = main.completed_candles_frame(_raw_candles(), "1m", "binance")

    assert len(frame) == 59
    assert frame["close_time"].max() == 999_000


def test_completed_candles_frame_requires_enough_closed_history(monkeypatch):
    monkeypatch.setattr(main.time, "time", lambda: 1000.0)

    try:
        main.completed_candles_frame(_raw_candles(50), "1m", "binance")
    except Exception as exc:
        assert "completed candles" in str(exc).lower()
    else:
        raise AssertionError("Expected an insufficient completed-candle error")
