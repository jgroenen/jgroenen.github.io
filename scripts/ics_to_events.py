#!/usr/bin/env python3
"""Zet de publieke Public Tech Google-agenda (ICS) om naar _data/events.json.

Draait dagelijks in .github/workflows/events.yml; alleen standaardbibliotheek.
Bewaart komende events en die van de afgelopen 90 dagen, gesorteerd op start.
Herhalende events (RRULE) worden niet uitgevouwen: alleen de eerste keer telt.

Gebruik: python3 scripts/ics_to_events.py [uitvoerbestand]
"""
import json
import re
import sys
import urllib.request
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

ICS_URL = (
    "https://calendar.google.com/calendar/ical/"
    "nvj180m0tgimudci661idpsb80%40group.calendar.google.com/public/basic.ics"
)
TZ = ZoneInfo("Europe/Amsterdam")
KEEP_PAST_DAYS = 90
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


def to_event(raw):
    if "DTSTART" not in raw or raw.get("STATUS", ("", ""))[1] == "CANCELLED":
        return None
    start, all_day = parse_dt(*raw["DTSTART"])
    end = parse_dt(*raw["DTEND"])[0] if "DTEND" in raw else start
    if all_day:
        # DTEND van een hele-dag-event is exclusief: de laatste dag is een dag eerder
        end = max(start, end - timedelta(days=1))
    description = unescape(raw.get("DESCRIPTION", ("", ""))[1]).strip()
    url = unescape(raw.get("URL", ("", ""))[1]).strip()
    if not url:
        m = URL_RE.search(description)
        url = m.group(0).rstrip(".,)") if m else ""
    return {
        "titel": unescape(raw.get("SUMMARY", ("", ""))[1]).strip(),
        "start": start.isoformat(),
        "eind": end.isoformat(),
        "hele_dag": all_day,
        "locatie": unescape(raw.get("LOCATION", ("", ""))[1]).strip(),
        "url": url,
        "uid": raw.get("UID", ("", ""))[1],
    }


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else "_data/events.json"
    req = urllib.request.Request(ICS_URL, headers={"User-Agent": "events-sync"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        text = resp.read().decode("utf-8")
    cutoff = date.today() - timedelta(days=KEEP_PAST_DAYS)
    events = [e for e in map(to_event, parse(text)) if e]
    events = [e for e in events if datetime.fromisoformat(e["eind"]).date() >= cutoff]
    events.sort(key=lambda e: e["start"])
    with open(out, "w", encoding="utf-8") as f:
        json.dump(events, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(f"{len(events)} events geschreven naar {out}")


if __name__ == "__main__":
    main()
