"""Temporary check: run VakraX's new MF fetch scripts on GitHub's runner and test what they read against figures
AMFI published in its November 2026 note. Prints counts and pass/fail only, no data."""
import subprocess, sys
from pathlib import Path
import pandas as pd

D = Path("data")
ok = True
def check(name, cond):
    global ok
    print(("PASS " if cond else "FAIL ") + name)
    ok &= bool(cond)

for s in ["amfi_monthly.py", "amfi_folio.py", "amfi_sip.py", "amfi_nav.py --backfill=1", "inst_flows.py"]:
    r = subprocess.run([sys.executable, *s.split()], cwd="pipeline/fetch", capture_output=True, text=True)
    print(f"--- {s}: exit {r.returncode}")
    print("\n".join(l for l in (r.stdout + r.stderr).splitlines() if not l.startswith("  "))[-1500:])

m = pd.read_csv(D / "mf_monthly.csv")
print("monthly rows", len(m), "months", m.month.nunique(), m.month.min(), m.month.max(), "categories", m.category.nunique())
nov = m[m.month == "2026-11-01"]
check("Nov-26 open-ended equity net inflow = 6,929 (note)", abs(nov[(nov.kind == "open") & (nov.group == "Equity")].net_inflow.sum() - 6929) < 2)
check("Nov-26 small cap net inflow = 5,258 (note)", abs(nov[nov.category == "Small Cap Fund"].net_inflow.sum() - 5258) < 2)
check("Nov-26 liquid net inflow = 23,945 (note)", abs(nov[nov.category == "Liquid Fund"].net_inflow.sum() - 23945) < 2)
check("Nov-26 total AUM = 88,88,835 (note)", abs(nov.aum.sum() - 8888835) < 50)
per = m.groupby("month").category.nunique()
check("every month since Apr-19 present", len(per) >= 90)
print("categories per month min/max", per.min(), per.max())
n = pd.read_csv(D / "mf_nfo.csv"); print("nfo rows", len(n), "months", n.month.nunique())
check("Nov-26 equity NFO amount = 847 (note)", abs(n[(n.month == "2026-11-01") & (n.group == "Equity")].amount.sum() - 847) < 2)
i = pd.read_csv(D / "mf_investor.csv"); a = pd.read_csv(D / "mf_age.csv")
print("investor rows", len(i), "quarters", i.quarter.nunique(), i.quarter.min(), i.quarter.max(), "investors", sorted(i.investor.unique()))
print("age rows", len(a), "assets", sorted(a.asset.fillna("(blank)").astype(str).unique()))
check("Sep-26 overnight retail folios = 728,575 (page)", int(i[(i.quarter == "2026-09-01") & (i.category == "Overnight Fund") & (i.investor == "Retail")].folios.sum()) == 728575)
s = pd.read_csv(D / "mf_sip.csv"); print("sip months", len(s), s.month.min(), s.month.max(), list(s.columns))
check("Nov-26 SIP contribution = 31,965 (note)", abs(s[s.month == "2026-11-01"].contribution.sum() - 31965) < 1)
check("Nov-26 SIP accounts = 9.99 cr (note)", abs(s[s.month == "2026-11-01"].accounts_cr.sum() - 9.99) < 0.01)
sc = pd.read_csv(D / "mf_schemes.csv"); nv = pd.read_csv(D / "mf_nav.csv.gz")
print("schemes", len(sc), "nav rows", len(nv), nv.date.min(), nv.date.max(), "categories", sc.category.nunique())
print("NAV file MB", round((D / "mf_nav.csv.gz").stat().st_size / 1e6, 2))
check("1,000+ direct growth schemes", len(sc) > 1000)
f = pd.read_csv(D / "inst_flows_daily.csv"); fm = pd.read_csv(D / "fpi_monthly.csv")
print("inst daily rows", len(f), "non-empty per column", f.notna().sum().to_dict())
print("fpi months", len(fm), fm.month.min(), fm.month.max())
check("FPI monthly since 2019", fm.month.min() <= "2019-03-01" and len(fm) >= 80)
import re, requests
print("--- NSDL year form")
UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36"}
se = requests.Session(); se.headers.update(UA)
u = "https://www.fpi.nsdl.co.in/web/Reports/Yearwise.aspx?RptType=6"
pg = se.get(u, timeout=60).text
print("select tag:", re.findall(r"<select[^>]*>", pg)[:2])
print("button tags:", [re.sub(r'value="[^"]{40,}"', 'value=...', t) for t in re.findall(r"<input[^>]*(?:submit|button|Button1)[^>]*>", pg)][:4])
print("hidden names:", re.findall(r'<input[^>]*type="hidden"[^>]*name="([^"]+)"', pg))
print("hidden (any order):", re.findall(r'<input[^>]*name="(__[A-Z]+)"', pg))
print("form action:", re.findall(r'<form[^>]*>', pg)[:1])
def hidden(p):
    out = {}
    for tag in re.findall(r"<input[^>]*>", p):
        n = re.search(r'name="([^"]+)"', tag); v = re.search(r'value="([^"]*)"', tag)
        if n and 'type="hidden"' in tag:
            out[n[1]] = v[1] if v else ""
    return out
for variant in ("button", "eventtarget"):
    f = hidden(pg) | {"ddl": "2021"}
    if variant == "button":
        b = re.search(r'name="Button1"[^>]*value="([^"]*)"', pg) or re.search(r'value="([^"]*)"[^>]*name="Button1"', pg)
        f["Button1"] = b[1] if b else "Go"
    else:
        f["__EVENTTARGET"] = "ddl"
    r = se.post(u, data=f, timeout=60)
    t = re.findall(r"Calendar Year - (\d{4})", r.text)
    print(variant, r.status_code, len(r.text), "year shown:", t[:1])
sys.exit(0 if ok else 1)
