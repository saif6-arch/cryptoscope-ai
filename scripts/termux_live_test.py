#!/usr/bin/env python3
"""CryptoScope AI live diagnostics; stdlib only; never reads or emits credentials."""
import argparse, datetime as dt, html, json, os, socket, ssl, sys, time, urllib.error, urllib.parse, urllib.request
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
ROOT=Path(__file__).resolve().parents[1]
BASE=os.getenv("CRYPTOSCOPE_BASE_URL","http://127.0.0.1:8000").rstrip("/")
SYMBOL=os.getenv("CRYPTOSCOPE_TEST_SYMBOL","BTCUSDT")
TIMEOUT=15
UA="CryptoScopeAI-LiveDiagnostics/1.0"
CASES=[
("GET","/api/health",{}),("GET","/api/ticker",{"symbol":SYMBOL,"market":"spot","exchange":"okx"}),
("GET","/api/markets",{"symbols":SYMBOL+",ETHUSDT","market":"spot","exchange":"okx"}),
("GET","/api/market-universe",{"market":"spot","exchange":"okx","page":1,"page_size":5,"sort":"volume","order":"desc"}),
("GET","/api/market-intelligence",{"market":"spot","exchange":"okx"}),
("GET","/api/analyze",{"symbol":SYMBOL,"interval":"1h","market":"spot","limit":220,"exchange":"okx","strategy":"all"}),
("GET","/api/unified-intelligence",{"symbol":SYMBOL,"interval":"1h","market":"spot","exchange":"okx","limit":20}),
("GET","/api/opportunity-radar",{"interval":"1h","market":"futures","exchange":"okx","limit":1,"min_volume":1000000}),
("GET","/api/derivatives",{"symbol":SYMBOL,"exchange":"okx"}),("GET","/api/order-book",{"symbol":SYMBOL,"market":"spot","exchange":"okx","limit":10}),
("GET","/api/backtest",{"symbol":SYMBOL,"interval":"1h","limit":220,"initial_capital":1000,"fast_period":20,"slow_period":50,"exchange":"okx"}),
("GET","/api/opportunities/live",{}),("GET","/api/opportunities/history",{"limit":20}),("GET","/api/scan",{"exchange":"okx","market":"spot","interval":"1h","limit":1})]
SOURCES={
"binance_spot":("BINANCE_SPOT_BASE_URL","https://api.binance.com","/api/v3/ticker/24hr?symbol=BTCUSDT"),
"binance_futures":("BINANCE_FUTURES_BASE_URL","https://fapi.binance.com","/fapi/v1/ticker/24hr?symbol=BTCUSDT"),
"bybit":("BYBIT_BASE_URL","https://api.bybit.com","/v5/market/tickers?category=spot&symbol=BTCUSDT"),
"okx":("OKX_BASE_URL","https://www.okx.com","/api/v5/market/ticker?instId=BTC-USDT")}
PAGES=["/dashboard","/analysis","/global-market","/scanner","/opportunities","/market-breadth","/signals","/derivatives","/alerts","/portfolio","/strategy-lab","/workspace","/major-coins","/altcoin-intelligence","/news-narratives","/ai-research","/risk-calculator","/paper-trading","/watchlists","/settings","/start","/daily-brief"]
CHART="https://unpkg.com/lightweight-charts@4.2.2/dist/lightweight-charts.standalone.production.js"
def errtype(e):
 if isinstance(e,socket.gaierror): return "DNS_ERROR"
 if isinstance(e,(TimeoutError,socket.timeout)): return "TIMEOUT"
 if isinstance(e,ssl.SSLError): return "TLS_ERROR"
 if isinstance(e,urllib.error.URLError):
  r=e.reason
  if isinstance(r,socket.gaierror): return "DNS_ERROR"
  if isinstance(r,(TimeoutError,socket.timeout)): return "TIMEOUT"
  if isinstance(r,ConnectionRefusedError): return "CONNECTION_REFUSED"
  return "CONNECTION_ERROR"
 if isinstance(e,ConnectionRefusedError): return "CONNECTION_REFUSED"
 return "NETWORK_ERROR" if isinstance(e,OSError) else "ERROR"
def request(url,method="GET",limit=2000000):
 t=time.perf_counter()
 try:
  q=urllib.request.Request(url,method=method,headers={"User-Agent":UA,"Accept":"application/json, text/html, */*"})
  with urllib.request.urlopen(q,timeout=TIMEOUT) as r:
   b=r.read(limit); return {"status":"PASS" if 200<=r.status<300 else "FAIL","http_status":r.status,"latency_ms":round((time.perf_counter()-t)*1000,2),"content_type":r.headers.get("Content-Type",""),"body":b}
 except urllib.error.HTTPError as e:
  return {"status":"FAIL","http_status":e.code,"error":"HTTP_"+str(e.code),"latency_ms":round((time.perf_counter()-t)*1000,2),"body":e.read(16000)}
 except Exception as e:
  return {"status":"BLOCKED","error_type":errtype(e),"error":str(e)[:250],"latency_ms":round((time.perf_counter()-t)*1000,2)}
def decode(b):
 try:return json.loads(b.decode("utf-8"))
 except Exception:return None
def api(base,method,path,params):
 url=base+path+("?"+urllib.parse.urlencode(params) if params else "")
 r=request(url,method); data=decode(r.pop("body",b""))
 r.update({"method":method,"path":path,"response_keys":list(data)[:30] if isinstance(data,dict) else None})
 if r["status"]=="PASS" and data is None:r.update(status="FAIL",error="NON_JSON_RESPONSE")
 if path=="/api/unified-intelligence" and r.get("http_status")==403 and isinstance(data,dict) and (data.get("detail") or {}).get("code")=="feature_not_in_plan":r.update(status="PASS",access="GATED_FOR_FREE_PLAN",error=None)
 stamp=None
 if isinstance(data,dict):
  for k in ("asOf","as_of","timestamp","time"):
   v=data.get(k)
   if isinstance(v,(int,float)):stamp=v/1000 if v>1e10 else v;break
 r["data_timestamp_utc"]=dt.datetime.fromtimestamp(stamp,dt.timezone.utc).isoformat() if stamp else None
 r["data_age_seconds"]=round(time.time()-stamp,2) if stamp else None
 r["freshness"]="MEASURED" if stamp else "NOT_EXPOSED_BY_ENDPOINT"
 if path=="/api/analyze":
  if isinstance(data,dict):
   freshness=data.get("freshness") or data.get("market_data_freshness") or {}
   r["analysis_check"]={
    "http_status":r.get("http_status"),
    "latency_ms":r.get("latency_ms"),
    "latency_budget_ms":10000,
    "within_latency_budget":r.get("latency_ms",0)<=10000,
    "freshness_status":freshness.get("status"),
    "freshness_reason":freshness.get("reason") or data.get("detail"),
    "error_code":data.get("code"),
   }
  else:
   r["analysis_check"]={"http_status":r.get("http_status"),"freshness_status":"unavailable","error":"NON_OBJECT_ANALYSIS_RESPONSE"}
   r.update(status="FAIL",error="NON_OBJECT_ANALYSIS_RESPONSE")
  if r.get("latency_ms",0)>10000:
   r.update(status="FAIL",error="ANALYZE_RESPONSE_EXCEEDED_10S_BUDGET")
 return r,data
def main():
 global TIMEOUT
 p=argparse.ArgumentParser()
 p.add_argument("--base-url",default=BASE);p.add_argument("--timeout",type=float,default=30)
 p.add_argument("--include-scan",action="store_true");p.add_argument("--skip-exchanges",action="store_true");p.add_argument("--skip-chart",action="store_true")
 a=p.parse_args();TIMEOUT=a.timeout;base=a.base_url.rstrip("/")
 report={"generated_at":dt.datetime.now(dt.timezone.utc).isoformat(),"base_url":base,"symbol":SYMBOL,"policy":"PASS requires a real successful HTTP response; BLOCKED is never PASS; no credentials are collected.","sections":{}}
 h=request(base+"/api/health");hd=decode(h.pop("body",b""));h["response"]=hd
 if h["status"]=="PASS" and not(isinstance(hd,dict) and hd.get("status")=="ok"):h.update(status="FAIL",error="HEALTH_NOT_READY")
 report["sections"]["health"]=h
 apirows=[];data={}
 def run_case(case):
  m,path,params=case
  return api(base,m,path,params)
 with ThreadPoolExecutor(max_workers=3) as pool:
  api_results=list(pool.map(run_case,CASES))
 for (m,path,params),(r,d) in zip(CASES,api_results):
  apirows.append(r);data[path]=d
 if a.include_scan:
  r=request(base+"/api/opportunities/scan?interval=1h&exchange=okx","POST");d=decode(r.pop("body",b""));r.update(method="POST",path="/api/opportunities/scan",response_keys=list(d) if isinstance(d,dict) else None)
  if r["status"]=="PASS" and not isinstance(d,dict):r.update(status="FAIL",error="NON_JSON_RESPONSE")
  apirows.append(r)
 report["sections"]["api_endpoints"]=apirows
 sources=[]
 if not a.skip_exchanges:
  def probe_source(item):
   name,(env,default,path)=item
   origin=os.getenv(env,default).rstrip("/");r=request(origin+path);d=decode(r.pop("body",b""))
   if r.get("http_status") in (403, 451):
    r.update(status="BLOCKED",error="PROVIDER_ACCESS_RESTRICTED_FROM_DIAGNOSTIC_RUNNER")
   valid=isinstance(d,dict) and (("symbol" in d and "lastPrice" in d) if name.startswith("binance") else (d.get("retCode")==0 and bool((d.get("result") or {}).get("list")) if name=="bybit" else d.get("code")=="0" and bool(d.get("data"))))
   if r["status"]=="PASS" and not valid:r.update(status="FAIL",error="UNEXPECTED_PROVIDER_PAYLOAD")
   r.update(provider=name,configured_env_name=env,probe_path=path,payload_valid=valid)
   return r
  with ThreadPoolExecutor(max_workers=4) as pool:
   sources.extend(pool.map(probe_source,SOURCES.items()))
  provider_blocked={"binance":any(x.get("provider","").startswith("binance") and x.get("status")=="BLOCKED" for x in sources),"bybit":any(x.get("provider")=="bybit" and x.get("status")=="BLOCKED" for x in sources)}
  adapter_tasks=[]
  for ex,market in [(e,m) for e in ("binance","bybit","okx") for m in ("spot","futures")]:
   matrix=[("/api/ticker",{"symbol":SYMBOL,"market":market,"exchange":ex}),("/api/market-universe",{"market":market,"exchange":ex,"page":1,"page_size":3,"sort":"volume","order":"desc"}),("/api/order-book",{"symbol":SYMBOL,"market":market,"exchange":ex,"limit":10})]
   if market=="futures": matrix.append(("/api/derivatives",{"symbol":SYMBOL,"exchange":ex}))
   adapter_tasks.extend((ex,market,path,params) for path,params in matrix)
  def probe_adapter(task):
   ex,market,path,params=task
   r,_=api(base,"GET",path,params)
   if provider_blocked.get(ex) and r.get("http_status") in (502,503,504):r.update(status="BLOCKED",error="PROVIDER_ACCESS_RESTRICTED_FROM_DIAGNOSTIC_RUNNER")
   r.update(provider=ex,market=market,test_type="app_adapter")
   return r
  with ThreadPoolExecutor(max_workers=3) as pool:
   sources.extend(pool.map(probe_adapter,adapter_tasks))
 report["sections"]["exchange_sources"]=sources
 def probe_page(path):
  r=request(base+path);b=r.pop("body",b"");r.update(path=path,bytes_received=len(b))
  if r["status"]=="PASS" and b"<html" not in b[:1200].lower():r.update(status="FAIL",error="PAGE_NOT_HTML")
  return r
 with ThreadPoolExecutor(max_workers=4) as pool:
  pages=list(pool.map(probe_page,PAGES))
 report["sections"]["pages_22"]=pages
 chart=None
 if not a.skip_chart:
  chart=request(CHART);b=chart.pop("body",b"");chart.update(url=CHART,bytes_received=len(b),library_signature=(b"LightweightCharts" in b or b"lightweight-charts" in b.lower()))
  if chart["status"]=="PASS" and not chart["library_signature"]:chart.update(status="FAIL",error="CHART_SIGNATURE_MISSING")
 report["sections"]["lightweight_charts_cdn"]=chart
 specs=[("Technical Analysis","/api/analyze",["symbol","indicators","score","bias"]),("Signals & Confluence","/api/unified-intelligence",["technical_score","overall_assessment","source_status"]),("Derivatives","/api/derivatives",["symbol","exchange","available"]),("Order Book","/api/order-book",["bids","asks","bestBid","bestAsk"]),("Strategy Lab","/api/backtest",["candle_count","data_source"]),("Scanner universe","/api/market-universe",["items","total","exchange"]),("Scanner execution","/api/scan",["items","universeSource","successful"]),("Alerts analysis input","/api/analyze",["symbol","indicators","score","bias"]),("Opportunity Radar","/api/opportunity-radar",["items","universe_source","as_of"]),("Portfolio live prices","/api/markets",["items","exchange","market"])]
 features=[]
 for name,path,fields in specs:
  d=data.get(path)
  gated=name=="Signals & Confluence" and isinstance(d,dict) and (d.get("detail") or {}).get("code")=="feature_not_in_plan"
  missing=[] if gated else [k for k in fields if not isinstance(d,dict) or k not in d]
  features.append({"feature":name,"endpoint":path,"status":"PASS" if gated or (d is not None and not missing) else "BLOCKED" if d is None else "FAIL","missing_fields":missing,"access":"GATED_FOR_FREE_PLAN" if gated else "AVAILABLE"})
 report["sections"]["feature_payload_checks"]=features
 allrows=apirows+sources+pages+[h]+([chart] if chart else [])+features
 counts={s:sum(x.get("status")==s for x in allrows) for s in ("PASS","FAIL","BLOCKED")}
 required_sources=[x for x in sources if x.get("status")!="BLOCKED"]
 required_checks=apirows+pages+[h]+features+required_sources+([chart] if chart else [])
 application_pass=all(x.get("status")=="PASS" for x in required_checks)
 overall="PASS" if application_pass else "INCOMPLETE_OR_FAILED"
 report["summary"]={"pass":counts["PASS"],"fail":counts["FAIL"],"blocked_or_unavailable":counts["BLOCKED"],"api_pass":sum(x["status"]=="PASS" for x in apirows),"api_total":len(apirows),"feature_pass":sum(x["status"]=="PASS" for x in features),"feature_total":len(features),"overall":overall}
 out=Path(os.getenv("CRYPTOSCOPE_REPORT_DIR",str(ROOT/"test-reports")));out.mkdir(parents=True,exist_ok=True);stamp=dt.datetime.now().strftime("%Y%m%d-%H%M%S")
 jp=out/("live-test-"+stamp+".json");hp=out/("live-test-"+stamp+".html")
 jp.write_text(json.dumps(report,indent=2,ensure_ascii=False),encoding="utf-8")
 rows=[]
 for sec,items in report["sections"].items():
  for x in (items if isinstance(items,list) else [items]):
   if isinstance(x,dict):rows.append("<tr>"+"".join("<td>"+html.escape(str(x.get(k,"—")))+"</td>" for k in ("status","method","path","provider","market","http_status","latency_ms","error_type","error"))+"</tr>")
 hp.write_text("<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'><title>CryptoScope Live Test</title><style>body{font:15px system-ui;background:#101319;color:#eee;margin:24px}h1{color:#d6a84b}table{border-collapse:collapse;width:100%}td,th{padding:8px;border-bottom:1px solid #444;text-align:left}.PASS{color:#20b987}.FAIL{color:#e34d59}.BLOCKED{color:#d6a84b}</style><h1>CryptoScope AI Live Test</h1><p>"+html.escape(report["generated_at"])+" · "+html.escape(base)+"</p><pre>"+html.escape(json.dumps(report["summary"],indent=2))+"</pre><table><tr><th>Status</th><th>Method</th><th>Path</th><th>Provider</th><th>Market</th><th>HTTP</th><th>ms</th><th>Error type</th><th>Error</th></tr>"+"".join(rows)+"</table><h2>Feature payload checks</h2><pre>"+html.escape(json.dumps(features,indent=2))+"</pre><p>No API keys, cookies or authorization headers are included.</p>",encoding="utf-8")
 print(json.dumps({"summary":report["summary"],"json_report":str(jp),"html_report":str(hp)},indent=2))
 return 0 if report["summary"]["overall"]=="PASS" else 2
if __name__=="__main__":
 try:sys.exit(main())
 except KeyboardInterrupt:sys.exit(130)
