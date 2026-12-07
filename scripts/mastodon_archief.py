#!/usr/bin/env python3
"""Houdt een archief bij van alle publieke posts van @johan@social.codefor.nl.

Draait elke dag in .github/workflows/mastodon-archief.yml; alleen standaardbibliotheek.

- Leeg archief: haalt eenmalig de hele geschiedenis op (40 posts per verzoek).
- Daarna: haalt alleen posts op die nieuwer zijn dan de nieuwste in het archief
  (min_id), meestal één verzoek.
- Met --controle N: haalt de laatste N posts opnieuw op, zodat bewerkingen,
  nieuwe tellingen en verwijderingen in dat stuk worden bijgewerkt.

Schrijft:
- mastodon/archief.json      alle publieke posts, nieuwste eerst (ook op de site te zien)
- _data/mastodon_links.json  per pagina van deze site de posts die ernaar linken;
                             _includes/mastodon-reacties.html haalt daarvan live de replies op

Alleen posts met zichtbaarheid "public" komen in het archief; "unlisted" niet.

Gebruik: python3 scripts/mastodon_archief.py [--controle N]
"""
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

INSTANCE = "https://social.codefor.nl"
ACCT = "johan"
SITE_HOSTS = {"jgroenen.nl", "www.jgroenen.nl", "jgroenen.github.io"}

ROOT = Path(__file__).resolve().parent.parent
ARCHIEF = ROOT / "mastodon" / "archief.json"
LINKS = ROOT / "_data" / "mastodon_links.json"

HREF_RE = re.compile(r'href="([^"]+)"')


def get(path, params=None):
    url = INSTANCE + path
    if params:
        url += "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": "jgroenen.nl mastodon-archief"})
    for poging in range(5):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                data = json.loads(r.read().decode("utf-8"))
            time.sleep(0.5)  # netjes blijven tegenover de server
            return data
        except urllib.error.HTTPError as e:
            if e.code == 429 and poging < 4:
                time.sleep(60)
                continue
            raise


def slank(s):
    """Bewaar wat ertoe doet; het accountobject (bij elke post hetzelfde) niet."""
    out = {
        "id": s["id"],
        "created_at": s["created_at"],
        "edited_at": s.get("edited_at"),
        "url": s.get("url") or s.get("uri"),
        "visibility": s["visibility"],
        "language": s.get("language"),
        "in_reply_to_id": s.get("in_reply_to_id"),
        "in_reply_to_account_id": s.get("in_reply_to_account_id"),
        "spoiler_text": s.get("spoiler_text") or "",
        "content": s.get("content") or "",
        "tags": [t["name"] for t in s.get("tags", [])],
        "mentions": [m["acct"] for m in s.get("mentions", [])],
        "media": [
            {k: m.get(k) for k in ("type", "url", "preview_url", "description")}
            for m in s.get("media_attachments", [])
        ],
        "replies_count": s.get("replies_count", 0),
        "reblogs_count": s.get("reblogs_count", 0),
        "favourites_count": s.get("favourites_count", 0),
    }
    if s.get("card"):
        c = s["card"]
        out["card"] = {k: c.get(k) for k in ("url", "title", "description", "image")}
    if s.get("poll"):
        p = s["poll"]
        out["poll"] = {
            "expires_at": p.get("expires_at"),
            "options": [{"title": o["title"], "votes_count": o.get("votes_count")} for o in p["options"]],
        }
    if s.get("reblog"):
        r = s["reblog"]
        out["reblog"] = {
            "id": r["id"],
            "url": r.get("url") or r.get("uri"),
            "account": r["account"]["acct"],
            "created_at": r["created_at"],
        }
        out["content"] = ""
    return out


def pagina(account_id, **params):
    return get(f"/api/v1/accounts/{account_id}/statuses", {"limit": 40, **params})


def alles_ophalen(account_id, max_aantal=None):
    """Van nieuw naar oud, tot het einde of tot max_aantal."""
    posts, max_id = [], None
    while True:
        batch = pagina(account_id, **({"max_id": max_id} if max_id else {}))
        if not batch:
            break
        posts += batch
        max_id = batch[-1]["id"]
        print(f"  {len(posts)} posts opgehaald (t/m {batch[-1]['created_at'][:10]})")
        if max_aantal and len(posts) >= max_aantal:
            break
    return posts


def nieuwe_ophalen(account_id, nieuwste_id):
    """Alles na nieuwste_id. min_id geeft de 40 posts direct daarna."""
    posts, min_id = [], nieuwste_id
    while True:
        batch = pagina(account_id, min_id=min_id)
        if not batch:
            break
        posts += batch
        min_id = max((p["id"] for p in batch), key=int)
    return posts


def naar_pad(url):
    """Geeft het pad op deze site waar een URL naar wijst, of None."""
    try:
        u = urllib.parse.urlsplit(url)
    except ValueError:
        return None
    if u.scheme not in ("http", "https") or u.hostname not in SITE_HOSTS:
        return None
    pad = u.path or "/"
    if not pad.endswith("/") and "." not in pad.rsplit("/", 1)[-1]:
        pad += "/"
    return pad


def links_index(archief):
    index = {}
    for p in sorted(archief, key=lambda p: int(p["id"])):
        if p.get("reblog"):
            continue
        urls = HREF_RE.findall(p["content"])
        if p.get("card", {}).get("url"):
            urls.append(p["card"]["url"])
        for pad in {naar_pad(u) for u in urls} - {None}:
            index.setdefault(pad, []).append({"id": p["id"], "url": p["url"], "created_at": p["created_at"]})
    return dict(sorted(index.items()))


def main():
    controle = None
    if "--controle" in sys.argv:
        controle = int(sys.argv[sys.argv.index("--controle") + 1])

    account = get("/api/v1/accounts/lookup", {"acct": ACCT})
    account_id = account["id"]

    archief = {}
    if ARCHIEF.exists():
        archief = {p["id"]: p for p in json.loads(ARCHIEF.read_text(encoding="utf-8"))}

    if not archief:
        print("Leeg archief: hele geschiedenis ophalen")
        opgehaald = alles_ophalen(account_id)
    elif controle:
        print(f"Controle: laatste {controle} posts opnieuw ophalen")
        opgehaald = alles_ophalen(account_id, controle)
        if opgehaald:
            oudste = min(int(p["id"]) for p in opgehaald)
            gezien = {p["id"] for p in opgehaald}
            weg = [i for i in archief if int(i) >= oudste and i not in gezien]
            for i in weg:
                del archief[i]
            print(f"  {len(weg)} verwijderde of niet meer publieke posts uit het archief gehaald")
    else:
        nieuwste = max(archief, key=int)
        opgehaald = nieuwe_ophalen(account_id, nieuwste)
        print(f"{len(opgehaald)} nieuwe posts")

    for s in opgehaald:
        if s["visibility"] == "public":
            archief[s["id"]] = slank(s)
        else:
            archief.pop(s["id"], None)

    posts = sorted(archief.values(), key=lambda p: int(p["id"]), reverse=True)
    ARCHIEF.parent.mkdir(exist_ok=True)
    ARCHIEF.write_text(json.dumps(posts, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    LINKS.write_text(json.dumps(links_index(posts), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Archief: {len(posts)} posts")


if __name__ == "__main__":
    main()
