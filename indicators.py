import pandas as pd
def ema(s,p):return s.ewm(span=p,adjust=False,min_periods=p).mean()
def rsi(s,p=14):
 d=s.diff();g=d.clip(lower=0);l=-d.clip(upper=0)
 ag=g.ewm(alpha=1/p,adjust=False,min_periods=p).mean();al=l.ewm(alpha=1/p,adjust=False,min_periods=p).mean()
 out=100-100/(1+ag/al.replace(0,float('nan')))
 out=out.mask((al==0)&(ag>0),100);return out.mask((ag==0)&(al>0),0)
def calculate(df):
 c,h,l,v=df.close,df.high,df.low,df.volume;e20,e50,e200=ema(c,20),ema(c,50),ema(c,200)
 m=ema(c,12)-ema(c,26);sig=ema(m,9)
 tr=pd.concat([h-l,(h-c.shift()).abs(),(l-c.shift()).abs()],axis=1).max(axis=1)
 atr=tr.ewm(alpha=1/14,adjust=False,min_periods=14).mean();va=v.rolling(20,min_periods=20).mean()
 def last(x):return None if pd.isna(x.iloc[-1]) else float(x.iloc[-1])
 return {"price":float(c.iloc[-1]),"ema20":last(e20),"ema50":last(e50),"ema200":last(e200),"rsi14":last(rsi(c)),"macd":last(m),"macd_signal":last(sig),"atr14":last(atr),"volume":float(v.iloc[-1]),"volume_avg20":last(va),"volume_ratio":float(v.iloc[-1]/va.iloc[-1]) if pd.notna(va.iloc[-1]) and va.iloc[-1] else None}
