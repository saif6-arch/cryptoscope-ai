def analyze(i,df,symbol,interval,market):
 p=i["price"];score=50.;why=[];a,b,c=i["ema20"],i["ema50"],i["ema200"]
 if a is not None and b is not None:
  if p>a>b:score+=15;why.append("Price > EMA20 > EMA50.")
  elif p<a<b:score-=15;why.append("Price < EMA20 < EMA50.")
  elif p>a:score+=6;why.append("Price is above EMA20.")
  else:score-=6;why.append("Price is below EMA20.")
 if c is not None:score+=8 if p>c else -8;why.append("Price is above EMA200." if p>c else "Price is below EMA200.")
 r=i["rsi14"]
 if r is not None:
  if 50<=r<=65:score+=8;why.append("RSI indicates positive, not extreme momentum.")
  elif r>=70:score-=4;why.append("RSI is overbought.")
  elif r<30:score+=3;why.append("RSI is oversold; bounce is unconfirmed.")
  elif r<50:score-=4;why.append("RSI is below its midpoint.")
 if i["macd"] is not None and i["macd_signal"] is not None:
  score+=10 if i["macd"]>i["macd_signal"] else -10;why.append("MACD is above signal." if i["macd"]>i["macd_signal"] else "MACD is below signal.")
 vr=i["volume_ratio"]
 if vr is not None:
  if vr>=1.5:score+=5;why.append("Volume is at least 1.5x its 20-candle average.")
  elif vr<.7:score-=3;why.append("Volume is below 70% of its 20-candle average.")
 score=int(round(max(0,min(100,score))));bias="Bullish" if score>=60 else "Bearish" if score<=40 else "Neutral"
 tail=df.tail(50);support=float(tail.low.min());resistance=float(tail.high.max());atr=i["atr14"] or p*.01
 risk="High" if atr/p>.04 else "Moderate" if atr/p>.02 else "Lower"
 if market=="futures":risk="Elevated Futures risk — leverage/liquidation not modeled"
 candles=[{"time":int(x.open_time//1000),"open":float(x.open),"high":float(x.high),"low":float(x.low),"close":float(x.close)} for x in df.tail(180).itertuples()]
 return {"symbol":symbol,"interval":interval,"market":market,"bias":bias,"score":score,"risk":risk,"indicators":i,"support":support,"resistance":resistance,"scenarios":{"upside_reference":round(p+1.5*atr,8),"downside_reference":round(p-1.5*atr,8)},"reasons":why,"explanation":f"{symbol} has a {bias.lower()} technical bias ({score}/100). This is not a probability of profit.","candles":candles,"disclaimer":"Educational analysis only, not investment advice. No outcome is guaranteed."}
