from fastapi import FastAPI,HTTPException,Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
import pandas as pd
from .market_data import klines,ticker,MarketDataError
from .indicators import calculate
from .analysis_engine import analyze
app=FastAPI(title="CryptoScope AI",version="0.1.0")
app.mount("/static",StaticFiles(directory="static"),name="static")
INTERVALS={"1m","3m","5m","15m","30m","1h","2h","4h","6h","8h","12h","1d","3d","1w","1M"}
def valid(s,it,m):
 s=s.upper().strip()
 if not s.isalnum() or len(s)>20:raise HTTPException(400,"Invalid symbol")
 if it not in INTERVALS:raise HTTPException(400,"Unsupported interval")
 if m not in {"spot","futures"}:raise HTTPException(400,"Market must be spot or futures")
 return s
def frame(raw):
 if not isinstance(raw,list) or len(raw)<50:raise HTTPException(502,"Insufficient candle data")
 cols=["open_time","open","high","low","close","volume","close_time","qv","trades","tb","tq","ignore"];d=pd.DataFrame(raw,columns=cols)
 for k in ["open_time","open","high","low","close","volume"]:d[k]=pd.to_numeric(d[k],errors="coerce")
 return d.dropna(subset=["open_time","open","high","low","close","volume"])
@app.get("/")
async def home():return FileResponse("static/index.html")
@app.get("/api/health")
async def health():return {"status":"ok","version":"0.1.0"}
@app.get("/api/analyze")
async def api_analyze(symbol:str="BTCUSDT",interval:str="1h",market:str="spot",limit:int=Query(300,ge=100,le=1000)):
 s=valid(symbol,interval,market)
 try:
  d=frame(await klines(s,interval,limit,market));return analyze(calculate(d),d,s,interval,market)
 except MarketDataError as e:raise HTTPException(502,f"Market data error: {e}")
@app.get("/api/markets")
async def markets(symbols:str="BTCUSDT,ETHUSDT,SOLUSDT",market:str="spot"):
 if market not in {"spot","futures"}:raise HTTPException(400,"Invalid market")
 out=[]
 try:
  for s in [x.strip().upper() for x in symbols.split(",")[:20] if x.strip()]:
   valid(s,"1h",market);x=await ticker(s,market);out.append({"symbol":s,"price":float(x["lastPrice"]),"change24h":float(x["priceChangePercent"]),"volume":float(x["quoteVolume"])})
  return {"market":market,"items":out}
 except MarketDataError as e:raise HTTPException(502,str(e))
@app.get("/api/scan")
async def scan(interval:str="1h",market:str="spot",limit:int=Query(10,ge=1,le=20)):
 symbols=["BTCUSDT","ETHUSDT","BNBUSDT","SOLUSDT","XRPUSDT","ADAUSDT","DOGEUSDT","LINKUSDT","AVAXUSDT","LTCUSDT","TRXUSDT","DOTUSDT","BCHUSDT","ATOMUSDT","NEARUSDT","APTUSDT","ARBUSDT","OPUSDT","SUIUSDT","ETCUSDT"];valid("BTCUSDT",interval,market);out=[]
 for s in symbols[:limit]:
  try:
   d=frame(await klines(s,interval,250,market));a=analyze(calculate(d),d,s,interval,market);out.append({k:a[k] for k in ("symbol","bias","score","risk")})
  except Exception:continue
 return {"market":market,"interval":interval,"items":sorted(out,key=lambda x:x["score"],reverse=True)}
