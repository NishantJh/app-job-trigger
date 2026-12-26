"""Temporary probe, round 2: AMFI's folio API base, monthly note links and SIP table, NSDL and SEBI table shapes.
Prints structure only (labels, headers, counts), not the data itself."""
import io, re, json, urllib.request, http.cookiejar

UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36"
op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

def get(url, **h):
    req = urllib.request.Request(url, headers={"User-Agent": UA, **h})
    try:
        with op.open(req, timeout=120) as r:
            b = r.read()
            print(f"## {r.status} {len(b)} bytes {r.headers.get('content-type')} {url}")
            return b
    except Exception as e:
        print(f"## FAIL {type(e).__name__} {e} {url}")
        return b""

def mask(s):
    return re.sub(r"\d[\d,]*\.?\d*", "#", str(s))[:160]

print("=== Folio API base: look for QU in the page's JS chunks")
html = get("https://www.amfiindia.com/aum-data/age-wise-folio-data").decode("utf-8", "replace")
bases = set()
for s in sorted(set(re.findall(r'src="([^"]+\.js[^"]*)"', html))):
    js = get("https://www.amfiindia.com" + s if s.startswith("/") else s).decode("utf-8", "replace")
    for m in re.findall(r'QU:\(\)=>(\w+)', js):
        print("  QU getter ->", m)
    for m in re.findall(r'.{0,60}\bQU\b.{0,120}', js)[:4]:
        print("  ctx:", m.replace("\n", " "))
    bases |= set(re.findall(r'https://[a-z0-9.-]*amfi[a-z0-9.-]*\.[a-z]+(?::\d+)?', js))
    for m in re.findall(r'.{0,40}NEXT_PUBLIC_[A-Z_]+.{0,80}', js)[:5]:
        print("  env:", m.replace("\n", " "))
print("amfi hosts in JS:", sorted(bases))
for b in sorted(bases | {"https://www.amfiindia.com"}):
    for month in ["September-2026", "Sep-2026", "30-Sep-2026", "2026-09"]:
        d = get(f"{b}/api/aum-agewise-folio-report?Month={month}", Accept="application/json")
        if d[:1] in (b"{", b"["):
            j = json.loads(d)
            print("  JSON keys:", list(j)[:10] if isinstance(j, dict) else f"list of {len(j)}")
            print("  sample:", mask(json.dumps(j)[:700]))
            break

print("=== Monthly note and investor trends links in page HTML")
for page in ["https://www.amfiindia.com/otherdata", "https://www.amfiindia.com/otherdata/amfi-monthly-note",
             "https://www.amfiindia.com/otherdata/industry-data-analysis/industry-trends"]:
    h = get(page).decode("utf-8", "replace")
    links = sorted(set(re.findall(r'(?:https://www\.amfiindia\.com)?/uploads/[A-Za-z0-9_\-]+\.pdf', h)))
    print("  pdf links:", len(links), [l.split("/")[-1] for l in links[:6]])
    print("  hrefs:", sorted(set(re.findall(r'href="(/otherdata/[^"]+)"', h)))[:30])

print("=== SIP table in the November note")
import pdfplumber
b = get("https://www.amfiindia.com/uploads/AMFI_Monthly_Note_Nov2026_de9a67eb76.pdf")
with pdfplumber.open(io.BytesIO(b)) as pdf:
    print("pages:", len(pdf.pages))
    for i, p in enumerate(pdf.pages):
        t = p.extract_text() or ""
        if "SIP" in t:
            for line in t.splitlines():
                if re.search(r"SIP|Folio|Contributing|Month|-2\d\b|NFO", line):
                    print(f"  p{i+1}:", mask(line))
            for tb in p.extract_tables():
                for r in tb[:12]:
                    print(f"  p{i+1} row:", mask(" | ".join(str(c) for c in r)))

print("=== Older monthly report (xlsx) layout")
import openpyxl
for u in ["https://portal.amfiindia.com/spages/amapr2019repo.xls", "https://portal.amfiindia.com/spages/ammar2019repo.xls"]:
    b = get(u)
    if b[:2] == b"PK":
        wb = openpyxl.load_workbook(io.BytesIO(b), read_only=True, data_only=True)
        for ws in wb.worksheets[:2]:
            print("--- sheet", ws.title)
            for i, row in enumerate(ws.iter_rows(values_only=True)):
                if i > 12: break
                print(i, mask("|".join("" if c is None else str(c)[:40] for c in row)))

print("=== NSDL monthly table header and first rows")
h = get("https://www.fpi.nsdl.co.in/web/Reports/Monthly.aspx").decode("utf-8", "replace")
for tr in re.findall(r"<tr.*?</tr>", h, re.S)[:14]:
    cells = [re.sub(r"<[^>]+>|&nbsp;", " ", c).strip() for c in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", tr, re.S)]
    print("  ", mask(" | ".join(cells)))
print("=== NSDL daily (Latest) rows")
h = get("https://www.fpi.nsdl.co.in/web/Reports/Latest.aspx").decode("utf-8", "replace")
for tr in re.findall(r"<tr.*?</tr>", h, re.S)[:14]:
    cells = [re.sub(r"<[^>]+>|&nbsp;", " ", c).strip() for c in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", tr, re.S)]
    print("  ", mask(" | ".join(cells)))
print("=== SEBI MF daily rows")
h = get("https://www.sebi.gov.in/sebiweb/other/OtherAction.do?doMfd=yes&type=2").decode("utf-8", "replace")
for tr in re.findall(r"<tr.*?</tr>", h, re.S)[:8]:
    cells = [re.sub(r"<[^>]+>|&nbsp;", " ", c).strip() for c in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", tr, re.S)]
    print("  ", mask(" | ".join(cells)))
print("forms:", re.findall(r'<form[^>]*action="([^"]+)"', h)[:5], "selects:", re.findall(r'<select[^>]*name="([^"]+)"', h)[:8])
