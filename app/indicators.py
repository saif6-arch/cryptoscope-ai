"""Technical indicator calculations based on OHLCV candles."""

import pandas as pd


def ema(series: pd.Series, period: int) -> pd.Series:
    return series.ewm(span=period, adjust=False, min_periods=period).mean()


def rsi(series: pd.Series, period: int = 14) -> pd.Series:
    delta = series.diff()
    gains = delta.clip(lower=0)
    losses = -delta.clip(upper=0)
    average_gain = gains.ewm(alpha=1 / period, adjust=False, min_periods=period).mean()
    average_loss = losses.ewm(alpha=1 / period, adjust=False, min_periods=period).mean()
    result = 100 - 100 / (1 + average_gain / average_loss.replace(0, float("nan")))
    result = result.mask((average_loss == 0) & (average_gain > 0), 100)
    return result.mask((average_gain == 0) & (average_loss > 0), 0)


def calculate(frame: pd.DataFrame) -> dict:
    close, high, low, volume = frame.close, frame.high, frame.low, frame.volume
    ema20, ema50, ema200 = (ema(close, period) for period in (20, 50, 200))
    macd_line = ema(close, 12) - ema(close, 26)
    macd_signal = ema(macd_line, 9)
    true_range = pd.concat(
        [high - low, (high - close.shift()).abs(), (low - close.shift()).abs()], axis=1
    ).max(axis=1)
    atr = true_range.ewm(alpha=1 / 14, adjust=False, min_periods=14).mean()
    volume_average = volume.rolling(20, min_periods=20).mean()

    # Wilder-style directional movement and ADX.
    up_move = high.diff()
    down_move = -low.diff()
    plus_dm = up_move.where((up_move > down_move) & (up_move > 0), 0.0)
    minus_dm = down_move.where((down_move > up_move) & (down_move > 0), 0.0)
    atr_wilder = true_range.ewm(alpha=1 / 14, adjust=False, min_periods=14).mean()
    plus_di = 100 * plus_dm.ewm(alpha=1 / 14, adjust=False, min_periods=14).mean() / atr_wilder.replace(0, float("nan"))
    minus_di = 100 * minus_dm.ewm(alpha=1 / 14, adjust=False, min_periods=14).mean() / atr_wilder.replace(0, float("nan"))
    dx = 100 * (plus_di - minus_di).abs() / (plus_di + minus_di).replace(0, float("nan"))
    adx = dx.ewm(alpha=1 / 14, adjust=False, min_periods=14).mean()
    bb_mid = close.rolling(20, min_periods=20).mean()
    bb_std = close.rolling(20, min_periods=20).std()
    stochastic_low = low.rolling(14, min_periods=14).min()
    stochastic_high = high.rolling(14, min_periods=14).max()
    stochastic_k = 100 * (close - stochastic_low) / (stochastic_high - stochastic_low).replace(0, float("nan"))

    def last_value(values: pd.Series):
        value = values.iloc[-1]
        return None if pd.isna(value) else float(value)

    average_volume = last_value(volume_average)
    current_volume = float(volume.iloc[-1])
    return {
        "price": float(close.iloc[-1]),
        "ema20": last_value(ema20),
        "ema50": last_value(ema50),
        "ema200": last_value(ema200),
        "rsi14": last_value(rsi(close)),
        "macd": last_value(macd_line),
        "macd_signal": last_value(macd_signal),
        "atr14": last_value(atr),
        "volume": current_volume,
        "volume_avg20": average_volume,
        "volume_ratio": current_volume / average_volume if average_volume else None,
        "adx14": last_value(adx),
        "plus_di14": last_value(plus_di),
        "minus_di14": last_value(minus_di),
        "bb_upper": last_value(bb_mid + 2 * bb_std),
        "bb_middle": last_value(bb_mid),
        "bb_lower": last_value(bb_mid - 2 * bb_std),
        "stochastic_k": last_value(stochastic_k),
    }
