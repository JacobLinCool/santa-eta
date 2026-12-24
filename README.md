# When will Santa arrive?

Enter a place to see when Santa arrives and how long is left. A plain static site with no build step.

Run it locally:

```bash
python3 -m http.server 8000
```

## How it works

- Stop times come from Google Santa Tracker's 2026 route file, trimmed down to `data/route.json` (420 stops). On load the page checks that file's version and downloads the full route only if Google has changed it.
- Takeoff is always December 24, 10:00 UTC, and the trip lasts 25 hours, as on the official site. The official site also shifts the time by up to 10 seconds at random for each visitor.
- A place that is not a stop uses the time of the nearest stop, by straight-line distance.
- Places that are not stops are looked up with OpenStreetMap Nominatim, only after you press Enter or pick that option.

## Languages

English is the default. The menu at the bottom switches language, and the browser remembers the choice.

To add a language:

1. Add an entry to `LANGS` in `i18n.js`.
2. Add `data/names/<code>.json`, which maps each stop's id to `[city, region]`. Any missing name falls back to English.

## Sources

- Route, times and translated city names: [Google Santa Tracker](https://santatracker.google.com/). This site is unofficial and is not affiliated with Google.
- Place search: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors
- Map: [Natural Earth](https://www.naturalearthdata.com/), simplified from [world-atlas](https://github.com/topojson/world-atlas)
