@app.get("/api/market-tools/universe", tags=["market intelligence"])
async def live_market_tools_universe(
    kind: str=Query("major",pattern="^(major|altcoin)$"),
    market: str=Query("spot",pattern="^(spot|futures)$"),
    exchange: str=Query("binance",pattern="^(binance|bybit|okx)$"),
):
    now_ms=int(time.time()*1000)
    try:
        raw_items=await market_instruments(market,exchange,force_refresh=True)
    except MarketDataError as exc:
        return JSONResponse(status_code=503,content={"symbol":None,"timeframe":"24h-ticker","candle_close_time":None,
            "as_of":None,"source":f"{exchange.upper()} public 24h ticker","stale":True,"items":[],"reason":str(exc)[:180]})
    fresh=[]; stale_count=0
    for item in raw_items:
        try:
            ts=int(item.get("tickerAsOf") or 0); age=(now_ms-ts)/1000.0
            price=float(item.get("price")); volume=float(item.get("volume")); change=float(item.get("change24h"))
            if ts<=0 or age < -60 or age>90 or not all(math.isfinite(v) for v in (price,volume,change)) or price<=0 or volume<0:
                raise ValueError("unverified ticker")
        except (TypeError,ValueError,OverflowError):
            stale_count+=1
            continue
        fresh.append({**item,"as_of":ts,"source":f"{exchange.upper()} public {market} 24h ticker",
            "timeframe":"24h-ticker","candle_close_time":None,"stale":False,"age_seconds":round(max(0.0,age),3)})
    fresh.sort(key=lambda row:row["volume"],reverse=True)
    # Use one venue/market snapshot to create mutually exclusive universes.
    # "Major" means the top 20 verified instruments by the venue-reported
    # 24h volume. "Altcoin" means the remaining verified instruments,
    # excluding BTC and ETH explicitly; this prevents cross-page duplication.
    major_symbols={row.get("symbol") for row in fresh[:20]}
    if kind=="major":
        fresh=fresh[:20]
        definition="Top 20 verified venue instruments ranked by reported 24h volume."
    else:
        fresh=[row for row in fresh if row.get("symbol") not in major_symbols
            and row.get("symbol") not in {"BTCUSDT","ETHUSDT"}]
        definition="Verified venue instruments outside the top 20 by reported 24h volume, excluding BTC and ETH."
    if not fresh:
        return JSONResponse(status_code=503,content={"symbol":None,"timeframe":"24h-ticker","candle_close_time":None,
            "as_of":None,"source":f"{exchange.upper()} public {market} 24h ticker","stale":True,
            "items":[],"unavailable_count":stale_count,"kind":kind,"universe_definition":definition,
            "reason":"No venue tickers passed provider timestamp and freshness checks for this universe."})
    return {"symbol":None,"timeframe":"24h-ticker","candle_close_time":None,
        "as_of":min(row["as_of"] for row in fresh),"source":f"{exchange.upper()} public {market} 24h ticker",
        "received_at":now_ms,"ttl_seconds":90,"stale":stale_count>0,"partial":stale_count>0,"unavailable_count":stale_count,
        "kind":kind,"universe_definition":definition,"exchange":exchange,"market":market,"items":fresh}


@app.get("/api/market-tools/watchlist-quotes", tags=["market intelligence"])
async def live_watchlist_quotes(
    symbols: str = Query(..., min_length=2, max_length=420),