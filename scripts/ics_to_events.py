#!/usr/bin/env python3
"""Zet de publieke Public Tech Google-agenda (ICS) om naar _data/events.json.

Draait dagelijks in .github/workflows/events.yml; alleen standaardbibliotheek.
Bewaart komende events en die van de afgelopen 90 dagen, gesorteerd op start.
Herhalende events (RRULE) worden niet uitgevouwen: alleen de eerste keer telt.

Elk event krijgt ook een pagina in _events (layout: event). Pagina's van voorbije
events blijven staan; die van afgelaste komende events verdwijnen weer.

De omschrijving (ongeveer twee regels) komt uit de agenda of anders, bij komende events,
uit de meta-description van de eventpagina. Een gevonden omschrijving blijft bewaard.

Gebruik: python3 scripts/ics_to_events.py [uitvoerbestand]
"""
import html
import json
import re
import sys
import unicodedata
import urllib.request
from html.parser import HTMLParser
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ICS_URL = (
    "https://calendar.google.com/calendar/ical/"
    "nvj180m0tgimudci661idpsb80%40group.calendar.google.com/public/basic.ics"
)
TZ = ZoneInfo("Europe/Amsterdam")
KEEP_PAST_DAYS = 90
MIN_SUMMARY, MAX_SUMMARY = 60, 220
PAGES = Path(__file__).resolve().parent.parent / "_events"
MAANDEN = ("januari februari maart april mei juni juli augustus "
           "september oktober november december").split()
URL_RE = re.compile(r"https?://[^\s<>\"]+")


def unfold(text):
    """RFC 5545: regels die met een spatie of tab beginnen horen bij de vorige."""
    return re.sub(r"\r?\n[ \t]", "", text).splitlines()


def unescape(value):
    return (
        value.replace("\\n", "\n").replace("\\N", "\n")
        .replace("\\,", ",").replace("\\;", ";").replace("\\\\", "\\")
    )


def parse_dt(params, value):
    """Geeft (datetime in Amsterdam-tijd, hele_dag)."""
    if "VALUE=DATE" in params or re.fullmatch(r"\d{8}", value):
        d = datetime.strptime(value, "%Y%m%d").replace(tzinfo=TZ)
        return d, True
    if value.endswith("Z"):
        d = datetime.strptime(value, "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc)
        return d.astimezone(TZ), False
    m = re.search(r"TZID=([^;:]+)", params)
    tz = ZoneInfo(m.group(1)) if m else TZ
    d = datetime.strptime(value, "%Y%m%dT%H%M%S").replace(tzinfo=tz)
    return d.astimezone(TZ), False


def parse(text):
    events, cur = [], None
    for line in unfold(text):
        if line == "BEGIN:VEVENT":
            cur = {}
        elif line == "END:VEVENT":
            if cur is not None:
                events.append(cur)
            cur = None
        elif cur is not None and ":" in line:
            key, value = line.split(":", 1)
            name, _, params = key.partition(";")
            cur[name] = (params, value)
    return events


def shorten(text, limit=MAX_SUMMARY):
    text = re.sub(r"\s+", " ", text).strip()
    text = re.sub(r"([.!?])…$", r"\1", text)
    if len(text) <= limit:
        return text
    return text[:limit].rsplit(" ", 1)[0].rstrip(" ,.;:-–…") + "…"


def summary_from_agenda(description, title):
    """Eerste echte alinea: geen links, kopjes of praktische regels."""
    text = re.sub(r"<(br|/?p|/?div|/?li|/?td|/?tr|/?h\d)\b[^>]*>", "\n", description, flags=re.I)
    text = html.unescape(re.sub(r"<[^>]+>", "", text))
    for line in text.splitlines():
        line = re.sub(r"\s+", " ", line).strip()
        if len(line) < MIN_SUMMARY or "://" in line or line == title:
            continue
        if re.match(r"(datum|locatie|tijd|waar|wanneer|adres|meer informatie|voor vragen|aanmelden)\b", line, re.I):
            continue
        return shorten(line)
    return ""


class MetaParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.found = {}

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        name = (a.get("property") or a.get("name") or "").lower()
        if tag == "meta" and name in ("og:description", "description") and a.get("content"):
            self.found.setdefault(name, a["content"])


def summary_from_page(url):
    if not url.startswith(("http://", "https://")):
        return ""
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "events-sync"})
        with urllib.request.urlopen(req, timeout=15) as resp:
            text = resp.read(1_000_000).decode("utf-8", "replace")
        parser = MetaParser()
        parser.feed(text)
    except Exception as err:  # een kapotte eventsite mag de sync niet stoppen
        print(f"Geen omschrijving van {url}: {err}")
        return ""
    found = parser.found.get("og:description") or parser.found.get("description") or ""
    return shorten(found) if len(found) >= MIN_SUMMARY else ""


def add_summaries(events, old_events):
    old = {e["uid"]: e.get("omschrijving", "") for e in old_events}
    today = date.today().isoformat()
    for e in events:
        if not e["omschrijving"]:
            e["omschrijving"] = old.get(e["uid"], "")
        # Na afloop staat er vaak een terugblik of de volgende editie: dan niet meer ophalen
        if not e["omschrijving"] and e["eind"][:10] >= today:
            e["omschrijving"] = summary_from_page(e["url"])


def to_event(raw):
    if "DTSTART" not in raw or raw.get("STATUS", ("", ""))[1] == "CANCELLED":
        return None
    start, all_day = parse_dt(*raw["DTSTART"])
    end = parse_dt(*raw["DTEND"])[0] if "DTEND" in raw else start
    if all_day:
        # DTEND van een hele-dag-event is exclusief: de laatste dag is een dag eerder
        end = max(start, end - timedelta(days=1))
    title = unescape(raw.get("SUMMARY", ("", ""))[1]).strip()
    description = unescape(raw.get("DESCRIPTION", ("", ""))[1]).strip()
    url = unescape(raw.get("URL", ("", ""))[1]).strip()
    if not url:
        m = URL_RE.search(description)
        url = m.group(0).rstrip(".,)") if m else ""
    return {
        "titel": title,
        "start": start.isoformat(),
        "eind": end.isoformat(),
        "hele_dag": all_day,
        "locatie": unescape(raw.get("LOCATION", ("", ""))[1]).strip(),
        "url": url,
        "omschrijving": summary_from_agenda(description, title),
        "uid": raw.get("UID", ("", ""))[1],
    }


def slugify(text):
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-")[:60].strip("-")


def add_slugs(events, old_events):
    """Een event houdt zijn slug als titel of datum wijzigt, zodat links blijven werken."""
    old = {e["uid"]: e["slug"] for e in old_events if e.get("slug")}
    used = set()
    for e in events:
        # Datum achteraan: een datum vooraan ziet Jekyll als publicatiedatum
        base = old.get(e["uid"]) or f"{slugify(e['titel']) or 'event'}-{e['start'][:10]}"
        slug, n = base, 2
        while slug in used:
            slug, n = f"{base}-{n}", n + 1
        used.add(slug)
        e["slug"] = slug


def wanneer(e):
    start, end = datetime.fromisoformat(e["start"]), datetime.fromisoformat(e["eind"])

    def dag(d):
        return f"{d.day} {MAANDEN[d.month - 1]} {d.year}"

    if e["hele_dag"]:
        return dag(start) if start.date() == end.date() else f"{dag(start)} – {dag(end)}"
    if start.date() != end.date():
        return f"{dag(start)} {start:%H:%M} – {dag(end)} {end:%H:%M}"
    return f"{dag(start)}, {start:%H:%M}" + (f" – {end:%H:%M}" if end != start else "")


def write_pages(events, pages=PAGES):
    pages.mkdir(exist_ok=True)
    today = date.today().isoformat()
    slugs = {e["slug"] for e in events}
    for path in pages.glob("*.md"):
        m = re.search(r'^eind: "(.{10})', path.read_text(encoding="utf-8"), re.M)
        if path.stem not in slugs and m and m.group(1) >= today:
            path.unlink()
    for e in events:
        when = wanneer(e)
        fields = {
            "title": e["titel"],
            "teaser": ". ".join(filter(None, [
                " · ".join(filter(None, [when, e["locatie"]])), e["omschrijving"]])),
            "omschrijving": e["omschrijving"],
            "wanneer": when,
            "eind": e["eind"],
            "locatie": e["locatie"],
            "extern": e["url"],
            "event_slug": e["slug"],
        }
        # Een JSON-string is ook een geldige YAML-string
        lines = [f"{k}: {json.dumps(v, ensure_ascii=False)}" for k, v in fields.items()]
        (pages / f"{e['slug']}.md").write_text(
            "\n".join(["---", *lines, "---", ""]), encoding="utf-8")


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else "_data/events.json"
    req = urllib.request.Request(ICS_URL, headers={"User-Agent": "events-sync"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        text = resp.read().decode("utf-8")
    cutoff = date.today() - timedelta(days=KEEP_PAST_DAYS)
    events = [e for e in map(to_event, parse(text)) if e]
    events = [e for e in events if datetime.fromisoformat(e["eind"]).date() >= cutoff]
    events.sort(key=lambda e: e["start"])
    old = json.loads(Path(out).read_text(encoding="utf-8")) if Path(out).exists() else []
    add_slugs(events, old)
    add_summaries(events, old)
    write_pages(events)
    with open(out, "w", encoding="utf-8") as f:
        json.dump(events, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(f"{len(events)} events geschreven naar {out}")


if __name__ == "__main__":
    main()
