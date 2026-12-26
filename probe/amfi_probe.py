"""Temporary probe: does AMFI (and SEBI/NSDL/NSE) answer GitHub's runner, and what shape are the files?
Prints structure only (labels, headers, counts), not the data itself."""
import io, re, sys, json, urllib.request, http.cookiejar

UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36"
jar = http.cookiejar.CookieJar()
op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))

def get(url, **h):
    req = urllib.request.Request(url, headers={"User-Agent": UA, **h})
    try:
        with op.open(req, timeout=90) as r:
            b = r.read()
            print(f"## {r.status} {len(b)} bytes {r.headers.get('content-type')} {url}")
            return b
    except Exception as e:
        print(f"## FAIL {type(e).__name__} {e} {url}")
        return b""

def mask(v):
    if isinstance(v, float):
        return "#"
    s = str(v).strip()
    return "#" if re.fullmatch(r"[-\d,.()]+", s or "x") else s[:60]

def xls(url, rows=400):
    import xlrd
    b = get(url)
    if not b:
        return
    try:
        bk = xlrd.open_workbook(file_contents=b)
    except Exception as e:
        print("not xls:", e, b[:200]); return
    for sh in bk.sheets():
        print(f"--- sheet {sh.name!r} {sh.nrows}x{sh.ncols}")
        for i in range(min(sh.nrows, rows)):
            cells = [mask(c) for c in sh.row_values(i)]
            if any(c and c != "#" for c in cells):
                print(i, "|".join(cells))
            elif any(cells):
                print(i, "nums:", sum(c == "#" for c in cells))

def text_head(url, n=12):
    b = get(url)
    for line in b.decode("utf-8", "replace").splitlines()[:n]:
        print("   ", re.sub(r"\d+\.\d+", "#", line)[:200])
    return b

print("=== NAVAll")
b = text_head("https://portal.amfiindia.com/spages/NAVAll.txt", 15)
print("lines:", b.count(b"\n"))
print("=== NAV history (2 days, all schemes)")
for u in ["https://portal.amfiindia.com/DownloadNAVHistoryReport_Po.aspx?frmdt=01-Dec-2026&todt=02-Dec-2026",
          "https://portal.amfiindia.com/DownloadNAVHistoryReport_Po.aspx?tp=1&frmdt=01-Dec-2026&todt=02-Dec-2026"]:
    b = text_head(u, 10); print("lines:", b.count(b"\n"))
print("=== NAV history one fund, 1 year (mf=53 is an AMC code guess)")
b = text_head("https://portal.amfiindia.com/DownloadNAVHistoryReport_Po.aspx?mf=53&tp=1&frmdt=01-Jan-2025&todt=31-Dec-2025", 4)
print("lines:", b.count(b"\n"))
print("=== Monthly report xls")
xls("https://portal.amfiindia.com/spages/amnov2026repo.xls")
print("=== Older monthly xls (format check)")
xls("https://portal.amfiindia.com/spages/amapr2019repo.xls", 30)
xls("https://portal.amfiindia.com/spages/amapr2015repo.xls", 30)
print("=== Quarterly xls")
xls("https://portal.amfiindia.com/spages/aqu-vol26-issueII.xls", 120)

print("=== Site JS: find the data API behind the age-wise folio and monthly note pages")
for page in ["https://www.amfiindia.com/aum-data/age-wise-folio-data", "https://www.amfiindia.com/otherdata/industry-data-analysis/industry-trends"]:
    html = get(page).decode("utf-8", "replace")
    srcs = sorted(set(re.findall(r'src="([^"]+\.js[^"]*)"', html)))
    print("scripts:", len(srcs))
    found = set(re.findall(r'https?://[a-zA-Z0-9.-]+(?:/[a-zA-Z0-9_./-]*)?(?:api|strapi|cms)[a-zA-Z0-9_./?=&-]*', html))
    for s in srcs[:60]:
        u = s if s.startswith("http") else "https://www.amfiindia.com" + s
        js = get(u).decode("utf-8", "replace")
        found |= set(re.findall(r'https?://[a-zA-Z0-9.-]+(?:/[a-zA-Z0-9_./-]*)?(?:api|strapi|cms)[a-zA-Z0-9_./?=&-]*', js))
        found |= set(m for m in re.findall(r'["\'`](/api/[a-zA-Z0-9_./?=&-]+)', js))
        for m in re.findall(r'.{80}(?:age.?wise|agewise|investor.?classification|monthly.?note|industry.?trend).{120}', js, re.I)[:6]:
            print("   ctx:", m.replace("\n", " ")[:220])
    print("api-like strings:", json.dumps(sorted(found)[:80], indent=0))

print("=== SEBI MF daily equity trades")
b = get("https://www.sebi.gov.in/sebiweb/other/OtherAction.do?doMfd=yes&type=2").decode("utf-8", "replace")
print("Equity rows:", b.count(">Equity<"), "tables:", b.count("<table"))
print("=== NSDL FPI daily")
for u in ["https://www.fpi.nsdl.co.in/web/Reports/Latest.aspx", "https://www.fpi.nsdl.co.in/web/Reports/Monthly.aspx"]:
    b = get(u).decode("utf-8", "replace"); print("tables:", b.count("<table"), "Equity:", b.count("Equity"))
print("=== NSE FII/DII provisional")
get("https://www.nseindia.com/reports/fii-dii")
b = get("https://www.nseindia.com/api/fiidiiTradeReact", Referer="https://www.nseindia.com/reports/fii-dii", Accept="application/json")
print("keys:", re.sub(r"\d+\.\d+", "#", b.decode("utf-8", "replace"))[:300])
