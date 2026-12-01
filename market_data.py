import time,httpx
from .config import BASE_URL,TIMEOUT,TTL,MAX_CANDLES
_cache={}
class MarketDataError(RuntimeError): pass
async def _get(path,params):
 key=(path,tuple(sorted(params.items()))); now=time.time()
 if key in _cache and now-_cache[key][0]<TTL:return _cache[key][1]
 try:
  async with httpx.AsyncClient(timeout=TIMEOUT) as c:
   r=await c.get(BASE_URL+path,params=params);r.raise_for_status();data=r.json()
 except (httpx.HTTPError,ValueError) as e:raise MarketDataError(str(e)) from e
 _cache[key]=(now,data);return data
async def klines(symbol,interval,limit,market):
 path="/fapi/v1/klines" if market=="futures" else "/api/v3/klines"
 return await _get(path,{"symbol":symbol,"interval":interval,"limit":min(MAX_CANDLES,max(100,limit))})
async def ticker(symbol,market):
 path="/fapi/v1/ticker/24hr" if market=="futures" else "/api/v3/ticker/24hr"
 return await _get(path,{"symbol":symbol})
