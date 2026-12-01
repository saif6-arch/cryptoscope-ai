import numpy as np,pandas as pd
from app.indicators import ema,rsi,calculate
from app.analysis_engine import analyze
def test_ema_constant():assert abs(ema(pd.Series([10.]*60),20).iloc[-1]-10)<1e-8
def test_rsi_rising():assert rsi(pd.Series(np.arange(1.,80.))).iloc[-1]>95
def test_analysis_payload():
 c=pd.Series(np.linspace(100,160,260));d=pd.DataFrame({"open_time":np.arange(260)*3600000,"open":c,"high":c+1,"low":c-1,"close":c,"volume":1000.});i=calculate(d);x=analyze(i,d,"TESTUSDT","1h","spot");assert 0<=x["score"]<=100 and x["bias"]=="Bullish" and len(x["candles"])==180
