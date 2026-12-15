# CryptoScope AI — Termux Live Diagnostics

أدوات تشخيص فقط؛ لا تعدّل محركات التحليل أو وظائف التطبيق. لا تحتاج مفاتيح API. التقارير لا تحفظ الأسرار.

## إعداد Android / Termux
```bash
pkg update && pkg upgrade
pkg install python git
termux-setup-storage
```
فك حزمة ZIP في مجلد المشروع، ثم ادخل إلى جذر المشروع.

## تشغيل الخادم والاختبار بأمر واحد
```bash
bash scripts/termux.sh
```
يثبت المتطلبات، يشغل FastAPI على `127.0.0.1:8000`، ينتظر `/api/health` ثم ينفذ الاختبارات. يبقى الخادم يعمل. السجل: `logs/termux-uvicorn.log`.

إعادة الاختبار بعد تشغيل الخادم:
```bash
bash scripts/termux.sh test-only
```
إيقاف الخادم:
```bash
kill "$(cat .termux-uvicorn.pid)"
```

## خيارات
```bash
python scripts/termux_live_test.py --base-url http://127.0.0.1:8000
python scripts/termux_live_test.py --skip-exchanges
python scripts/termux_live_test.py --skip-chart
python scripts/termux_live_test.py --include-scan
```
تنبيه: `--include-scan` ينفذ POST قد يضيف سجلات فرص فعلية إلى قاعدة البيانات؛ لا ينفذ افتراضيًا.

## التقرير
ملفات HTML وJSON مؤرخة في `test-reports/`:
- PASS: استجابة HTTP ناجحة حقيقية.
- FAIL: HTTP غير ناجح أو استجابة/حقول غير متوقعة.
- BLOCKED: DNS أو timeout أو TLS أو اتصال تعذّر قبل وصول HTTP response.
- يقاس زمن الطلب ويعرض Status Code. تُعرض حداثة البيانات فقط إذا أعاد endpoint timestamp.

يشمل فحص API والصفحات الاثنتي عشرة ومصادر Binance Spot/Futures وBybit وOKX وعنوان Lightweight Charts المستخدم في صفحات المشروع. فحص تنزيل المكتبة لا يثبت وحده ظهور الرسم داخل المتصفح؛ يلزم فتح الصفحات على Android وفحص Console/Network والتفاعل يدويًا. المحفظة افتراضية محلية، والفحص يختبر أسعارها الحية فقط.

لا تفتح Uvicorn على الإنترنت العام. إذا احتجت وصولًا من جهاز آخر، استخدم شبكة موثوقة واضبط عنوان الاستماع والجدار الناري بعناية.
