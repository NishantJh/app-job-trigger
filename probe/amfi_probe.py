"""Temporary probe, round 3: folio API JSON shape, where the monthly note list lives, NSDL calendar-year table.
Prints structure only."""
import re, json, urllib.request, http.cookiejar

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
    return re.sub(r"\d[\d,]*\.?\d*", "#", str(s))[:200]

def tree(o, pre="", depth=0):
    if depth > 7:
        return
    if isinstance(o, dict):
        for k, v in list(o.items())[:14]:
            print(f"{pre}{k}: {type(v).__name__}" + ("" if isinstance(v, (dict, list)) else f" = {mask(v)}"))
            tree(v, pre + "  ", depth + 1)
    elif isinstance(o, list) and o:
        print(f"{pre}[{len(o)} items]")
        tree(o[0], pre + "  ", depth + 1)

print("=== Folio API JSON tree")
d = json.loads(get("https://www.amfiindia.com/api/aum-agewise-folio-report?Month=September-2026"))
tree(d)
d2 = json.loads(get("https://www.amfiindia.com/api/aum-agewise-folio-report?Month=June-2019") or b"{}")
print("June-2019 groups:", [g.get("groupName") for g in (d2.get("data", {}).get("investorClassification") or [])])
print("Mar-2019:", get("https://www.amfiindia.com/api/aum-agewise-folio-report?Month=March-2019")[:120])
for u in ["https://www.amfiindia.com/api/aum-agewise-folio-report", "https://www.amfiindia.com/api/aum-agewise-folio-report/months",
          "https://www.amfiindia.com/api/aum-agewise-folio-report?months=true"]:
    print("  ", mask(get(u)[:300]))

print("=== Where the monthly note list lives")
h = get("https://www.amfiindia.com/otherdata").decode("utf-8", "replace")
for m in sorted(set(re.findall(r'.{0,100}(?:Monthly Note|monthly-note|MonthlyNote|monthly_note).{0,160}', h, re.I)))[:8]:
    print("  ctx:", m.replace("\n", " "))
print("  slugs:", sorted(set(re.findall(r'\\?"(?:slug|href|url)\\?":\\?"([^"\\]+)', h)))[:60])
for page in ["https://www.amfiindia.com/otherdata/amfi-monthly-note", "https://www.amfiindia.com/otherdata/monthly-note",
             "https://www.amfiindia.com/research-information/amfi-monthly-note"]:
    h = get(page).decode("utf-8", "replace")
    print("  pdfs:", [l.split("/")[-1] for l in sorted(set(re.findall(r'/uploads/[A-Za-z0-9_\-]+\.pdf', h)))][:5])

print("=== NSDL calendar-year monthly FPI table")
h = get("https://www.fpi.nsdl.co.in/web/Reports/Yearwise.aspx?RptType=6").decode("utf-8", "replace")
print("  inputs:", re.findall(r'<(?:select|input)[^>]*name="([^"]+)"', h)[:12])
print("  options:", re.findall(r'<option[^>]*value="([^"]+)"', h)[:20])
for tr in re.findall(r"<tr.*?</tr>", h, re.S)[:20]:
    cells = [re.sub(r"<[^>]+>|&nbsp;", " ", c).strip() for c in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", tr, re.S)]
    print("  ", mask(" | ".join(c for c in cells if c)))
