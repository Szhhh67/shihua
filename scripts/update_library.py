# -*- coding: utf-8 -*-
"""
update_library.py —— 自动更新剧库：从 TMDB 拉 1000 部剧 + IMDb 评分，生成 shows.auto.js

在 GitHub Actions 里跑（也在本机跑得动）：
  1. 需要环境变量 TMDB_API_KEY（在仓库 Settings → Secrets → Actions 里配置）
  2. 结果写到仓库根目录的 shows.auto.js
  3. 手写的 data.js 完全不动
  4. 如果 api.themoviedb.org 的 DNS 被污染，会自动用 doh.pub 查真实 IP 再连
"""
import gzip
import io
import json
import os
import re
import socket
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

TMDB_KEY = os.environ.get("TMDB_API_KEY", "").strip()
if not TMDB_KEY:
    raise SystemExit("缺少环境变量 TMDB_API_KEY")
TARGET = 1000
HERE = os.path.dirname(os.path.abspath(__file__))
SITE_DIR = os.path.dirname(HERE)   # scripts/ 的上一级就是仓库根目录
DATA_JS = os.path.join(SITE_DIR, "data.js")
OUT_JS = os.path.join(SITE_DIR, "shows.auto.js")

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36"


# ---------------- DNS 绕路 ----------------
def doh_ip(host):
    req = urllib.request.Request(
        f"https://doh.pub/dns-query?name={host}&type=A",
        headers={"Accept": "application/dns-json", "User-Agent": UA},
    )
    with urllib.request.urlopen(req, timeout=10) as r:
        d = json.loads(r.read().decode())
    ips = [a["data"] for a in d.get("Answer", []) if a.get("type") == 1]
    if not ips:
        raise RuntimeError(f"DNS 没查到 {host}")
    return ips


_real_gai = socket.getaddrinfo
_cache = {}


def _patched_gai(host, port, *a, **k):
    if host in ("api.themoviedb.org", "image.tmdb.org"):
        if host not in _cache:
            _cache[host] = doh_ip(host)[0]
            print(f"  [DNS] {host} -> {_cache[host]}")
        return _real_gai(_cache[host], port, *a, **k)
    return _real_gai(host, port, *a, **k)


socket.getaddrinfo = _patched_gai


# ---------------- HTTP ----------------
def get_json(url, timeout=25, retries=4):
    last = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            last = e
            if e.code == 429:          # 被限速了，等一会儿
                time.sleep(3 + attempt * 3)
                continue
            if e.code in (500, 502, 503, 504):
                time.sleep(1 + attempt)
                continue
            raise
        except Exception as e:
            last = e
            time.sleep(1 + attempt)
    raise last


def tmdb(path, params=None):
    url = "https://api.themoviedb.org/3" + path
    q = {"api_key": TMDB_KEY}
    if params:
        q.update(params)
    url += "?" + urllib.parse.urlencode(q, safe=":|,")
    return get_json(url)


# ---------------- 读手写的 data.js ----------------
def parse_manual():
    """把 data.js 里手写的 45 部读出来（只要 id / en / cn / rating）"""
    text = open(DATA_JS, encoding="utf-8").read()
    blocks = re.split(r"\n  \{\n", text)
    out = []
    for b in blocks:
        m = re.search(r"id:\s*'([^']+)'", b)
        if not m:
            continue
        e = re.search(r"en:\s*'([^']*)'", b)
        c = re.search(r"cn:\s*'([^']*)'", b)
        r = re.search(r"rating:\s*([0-9.]+)", b)
        out.append({
            "id": m.group(1),
            "en": e.group(1) if e else "",
            "cn": c.group(1) if c else "",
            "rating": float(r.group(1)) if r else None,
        })
    return out


# ---------------- 下载 IMDb 评分表 ----------------
def load_imdb_ratings():
    url = "https://datasets.imdbws.com/title.ratings.tsv.gz"
    print("下载 IMDb 评分表 (约 9MB) ...")
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=120) as r:
        raw = r.read()
    print(f"  下载完成 {len(raw)/1024/1024:.1f} MB")
    ratings = {}
    with gzip.open(io.BytesIO(raw), "rt", encoding="utf-8") as f:
        first = f.readline()
        for line in f:
            parts = line.rstrip("\n").split("\t")
            if len(parts) >= 3:
                ratings[parts[0]] = float(parts[1])
    print(f"  IMDb 评分共 {len(ratings)} 条")
    return ratings


# ---------------- 抓取 ----------------
def main():
    manual = parse_manual()
    print(f"手写剧库 {len(manual)} 部")

    # 1) 用手写的剧名去 TMDB 搜一次，拿到它们的 TMDB id / imdb id / 两个分数
    print("匹配手写的剧 ...")
    manual_ids = {}     # 小写英文名 -> 手动 id
    manual_tmdb_ids = set()
    manual_extra = {}
    imdb_ids = []

    def match_one(m):
        if not m["en"]:
            return None
        try:
            d = tmdb("/search/tv", {"query": m["en"], "language": "zh-CN", "include_adult": "false"})
            rs = d.get("results", [])
            if not rs:
                return None
            best = None
            for r in rs:
                if (r.get("original_name") or "").lower() == m["en"].lower() or r.get("name") == m["cn"]:
                    best = r; break
            best = best or rs[0]
            det = tmdb(f"/tv/{best['id']}", {"language": "zh-CN", "append_to_response": "external_ids"})
            return m, det
        except Exception as e:
            print(f"   匹配失败 {m['en']}: {e}")
            return None

    with ThreadPoolExecutor(max_workers=6) as ex:
        for res in ex.map(match_one, manual):
            if not res:
                continue
            m, det = res
            manual_ids[m["en"].lower()] = m["id"]
            manual_ids[m["cn"]] = m["id"]
            manual_tmdb_ids.add(det["id"])
            imdb = (det.get("external_ids") or {}).get("imdb_id") or ""
            if imdb:
                imdb_ids.append(imdb)
            manual_extra[m["id"]] = {
                "tmdb": round(det.get("vote_average") or 0, 1),
                "imdb_id": imdb,
            }
    print(f"  匹配上 {len(manual_extra)} / {len(manual)}")

    # 2) 拉 1000 部候选
    print("拉取 TMDB 剧集列表 ...")
    base = {
        "language": "zh-CN",
        "with_original_language": "en",
        "with_origin_country": "US|GB|CA|AU|NZ|IE",
        "without_genres": "10767,10764,10763",   # 排除脱口秀/真人秀/新闻
        "sort_by": "popularity.desc",
        "vote_count.gte": "100",
        "include_adult": "false",
    }
    picked = []
    seen = set()
    page = 1
    while len(picked) < TARGET and page <= 136:
        try:
            d = tmdb("/discover/tv", dict(base, page=page))
        except Exception as e:
            print(f"  第 {page} 页失败: {e}")
            page += 1
            continue
        for r in d.get("results", []):
            if len(picked) >= TARGET:
                break
            if r["id"] in manual_tmdb_ids or r["id"] in seen:
                continue
            if not r.get("poster_path") or not r.get("overview") or not r.get("name"):
                continue
            if r["name"] == r.get("original_name"):      # 没有中文名，跳过
                continue
            if r["original_name"].lower() in manual_ids or r["name"] in manual_ids:
                continue
            seen.add(r["id"])
            picked.append(r)
        if page % 10 == 0:
            print(f"  第 {page} 页，已选 {len(picked)} 部")
        page += 1
    print(f"  候选 {len(picked)} 部")

    # 3) 逐部补详情（季集、出品方、类型、imdb id）
    print("补全详情（会慢一点）...")

    def detail_one(r):
        try:
            det = tmdb(f"/tv/{r['id']}", {"language": "zh-CN", "append_to_response": "external_ids"})
            return r, det
        except Exception as e:
            return r, None

    details = []
    fail = 0
    with ThreadPoolExecutor(max_workers=8) as ex:
        for i, (r, det) in enumerate(ex.map(detail_one, picked), 1):
            if det is None:
                fail += 1
                continue
            if det.get("external_ids", {}).get("imdb_id"):
                imdb_ids.append(det["external_ids"]["imdb_id"])
            details.append((r, det))
            if i % 100 == 0:
                print(f"  {i}/{len(picked)}，失败 {fail}")
    print(f"  详情完成 {len(details)}，失败 {fail}")

    # 4) IMDb 评分
    imdb_ratings = load_imdb_ratings()

    # 5) 组装
    shows = []
    for r, det in details:
        first = det.get("first_air_date") or r.get("first_air_date") or ""
        year = int(first[:4]) if first[:4].isdigit() else 0
        ns = det.get("number_of_seasons") or 0
        ne = det.get("number_of_episodes") or 0
        seasons = (f"{ns} 季 {ne} 集" if (ns and ne) else (f"{ns} 季" if ns else ""))
        nets = [n["name"] for n in (det.get("networks") or [])]
        # TMDB 有几个类型没翻译成中文，这里统一一下
        GENRE_ZH = {"Sci-Fi & Fantasy": "科幻奇幻", "War & Politics": "战争政治"}
        genres = [GENRE_ZH.get(g["name"], g["name"]) for g in (det.get("genres") or []) if g.get("name")]
        imdb_id = (det.get("external_ids") or {}).get("imdb_id") or ""
        entry = {
            "id": "tm" + str(det["id"]),
            "cn": r.get("name") or det.get("name") or "",
            "en": r.get("original_name") or det.get("original_name") or "",
            "year": year,
            "seasons": seasons,
            "rating": round(det.get("vote_average") or 0, 1),
            "ratingSrc": "tmdb",
            "net": nets[0] if nets else "",
            "genres": genres[:3],
            "synopsis": (r.get("overview") or det.get("overview") or "").strip(),
            "poster": "https://image.tmdb.org/t/p/w342" + r["poster_path"],
            "note": "",
        }
        if imdb_id and imdb_id in imdb_ratings:
            entry["imdb"] = round(imdb_ratings[imdb_id], 1)
        shows.append(entry)

    # 手写的 45 部补上 IMDb / TMDB 分数
    extra = {}
    for mid, info in manual_extra.items():
        o = {}
        if info["tmdb"]:
            o["tmdb"] = info["tmdb"]
        iid = info.get("imdb_id") or ""
        if iid and iid in imdb_ratings:
            o["imdb"] = round(imdb_ratings[iid], 1)
        if o:
            extra[mid] = o

    js = (
        "/* 自动生成的文件，别手改 —— 改数据请重新运行 更新剧库.py */\n"
        "window.SHOWS_AUTO = " + json.dumps(shows, ensure_ascii=False, separators=(",", ":")) + ";\n"
        "window.RATING_EXTRA = " + json.dumps(extra, ensure_ascii=False, separators=(",", ":")) + ";\n"
    )
    open(OUT_JS, "w", encoding="utf-8").write(js)
    kb = os.path.getsize(OUT_JS) / 1024
    print(f"\n写好 {OUT_JS}")
    print(f"  {len(shows)} 部剧，{kb:.0f} KB")
    print(f"  手写剧补评分 {len(extra)} 部")
    if shows:
        s = shows[0]
        print("  样例:", s["cn"], "|", s["rating"], "|", s.get("imdb"), "|", s["net"])


if __name__ == "__main__":
    main()
