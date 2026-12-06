"""Normalise the fetched carruler.com datasets into one offline JS bundle for Carfitin."""
import json
import os
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "_research")
OUT = os.path.join(ROOT, "data", "database.js")


def load(name):
    with open(os.path.join(SRC, name), encoding="utf-8") as f:
        return json.load(f)


cars = load("compare-cars.json")
cost = load("cost-cars.json")
towing = load("towing.json")
states = load("states.json")

cost_by_gid = {c["gid"]: c["variants"] for c in cost}
tow_by_key = {t["k"]: t for t in towing}

BODY_GROUP = {
    "car": "Car", "small-suv": "SUV", "large-suv": "SUV",
    "hd-pickup": "Truck", "pickup": "Truck", "van": "Van",
    "minivan": "Van", "wagon": "Wagon", "sports": "Sports",
}


def to_local(src):
    if not src:
        return None
    return src.replace("/img/cars/", "assets/cars/", 1)


# The source dataset contains several body/configuration rows per generation
# (e.g. 7 different F-150 cab + bed combinations). They all share the same
# make/model/generation slug, so using that slug as the primary key collapses
# 767 vehicles into 517 reachable records and breaks favorites, saved
# comparisons and every key-based lookup. Keep the canonical (main) row on the
# original slug for backwards compatibility and suffix the rest with their id.
groups = defaultdict(list)
for c in cars:
    groups[c["mks"] + "/" + c["mds"] + "/" + c["gs"]].append(c)

key_of = {}
for base, group in groups.items():
    main = next((c for c in group if c.get("main")), group[0])
    for c in group:
        key_of[c["id"]] = base if c is main else "%s~%s" % (base, c["id"])


def gen_year(gs):
    try:
        return int(str(gs).replace("gen-", "").split("-")[0])
    except (TypeError, ValueError):
        return 0


def short_variant(text):
    """Compact label used next to a car name so body variants are tellable apart."""
    if not text:
        return None
    s = (text.replace("Regular Cab", "Reg").replace("Crew Cab", "Crew")
             .replace("Double Cab", "Double").replace("Extended Cab", "Ext")
             .replace("SuperCrew", "SCrew").replace("SuperCab", "SCab")
             .replace("Mega Cab", "Mega").replace("Long bed", "LB")
             .replace("Short bed", "SB").replace(" ft bed", "ft")
             .replace("Standard roof", "Std roof").replace("Medium roof", "Med roof")
             .replace("Extended", "Ext").replace(" · ", " "))
    return " ".join(s.split())


# Some newer generations have no artwork on the source site. Fall back to the
# closest generation of the same model so the UI can still show a real car.
art_by_slug = defaultdict(list)
for c in cars:
    img = c.get("img") or {}
    if img.get("src"):
        art_by_slug[c["mks"] + "/" + c["mds"]].append(c)

out_cars = []
for c in cars:
    base = c["mks"] + "/" + c["mds"] + "/" + c["gs"]
    group = groups[base]
    multi = len(group) > 1
    key = key_of[c["id"]]
    img = c.get("img") or {}
    front = c.get("front") or {}
    rear = c.get("rear") or {}
    tw = tow_by_key.get(c["mks"] + "/" + c["mds"])
    rec = {
        "id": c["id"],
        "gid": c["gid"],
        "key": key,
        "baseKey": base,
        "slug": c["mks"] + "/" + c["mds"],
        "variant": c.get("b") if multi else None,
        "variantShort": short_variant(c.get("b")) if multi else None,
        "main": bool(c.get("main")) or not multi,
        "make": c["mk"],
        "model": c["md"],
        "gen": c["gs"],
        "years": c["y"],
        "current": bool(c.get("cur")),
        "family": c.get("fam"),
        "group": BODY_GROUP.get(c.get("fam"), "Other"),
        "body": c.get("b"),
        "seats": c.get("seats"),
        "L": c.get("L"), "W": c.get("W"), "H": c.get("H"),
        "Lx": c.get("Lx"), "Wx": c.get("Wx"), "Hx": c.get("Hx"),
        "WB": c.get("WB"), "GC": c.get("GC"),
        "cargo": c.get("cargo"),
        "msrp": c.get("msrp"),
        "fromPrice": c.get("from"),
        "widthMirror": c.get("Wm"),
        "hp": c.get("hp"),
        "tow": c.get("tow"),
        "placeholder": bool(c.get("ph")),
        "sideImg": to_local(img.get("src")),
        "frontImg": to_local(front.get("src")),
        "rearImg": to_local(rear.get("src")),
        "sideW": img.get("w"), "sideH": img.get("h"),
        "frontW": front.get("w"), "frontH": front.get("h"),
        "rearW": rear.get("w"), "rearH": rear.get("h"),
        "variants": cost_by_gid.get(c["gid"], []),
        "towingTrims": [{"trim": r[0], "lbs": r[1]} for r in tw["r"]] if tw else [],
        "towingYear": tw["y"] if tw else None,
        "name": "%s %s" % (c["mk"], c["md"]),
        "artApprox": False,
        "artFrom": None,
        "rearApprox": False,
    }
    if not rec["sideImg"]:
        sibs = [s for s in art_by_slug.get(rec["slug"], [])
                if s["id"] != c["id"] and (s.get("img") or {}).get("src")]
        if sibs:
            sibs.sort(key=lambda s: (abs(gen_year(s["gs"]) - gen_year(c["gs"])), gen_year(s["gs"])))
            s = sibs[0]
            si = s.get("img") or {}
            rec["sideImg"] = to_local(si.get("src"))
            rec["sideW"], rec["sideH"] = si.get("w"), si.get("h")
            rec["artApprox"] = True
            rec["artFrom"] = s["gs"].replace("gen-", "")
    if not rec["rearImg"]:
        # Rear artwork is missing on some older generations; borrow the closest
        # generation of the same model so the rear tab is never empty.
        sibs = [s for s in art_by_slug.get(rec["slug"], [])
                if (s.get("rear") or {}).get("src")]
        if sibs:
            sibs.sort(key=lambda s: (abs(gen_year(s["gs"]) - gen_year(c["gs"])), gen_year(s["gs"])))
            ri = sibs[0]["rear"]
            rec["rearImg"] = to_local(ri.get("src"))
            rec["rearW"], rec["rearH"] = ri.get("w"), ri.get("h")
            rec["rearApprox"] = True
    out_cars.append(rec)

assert len({r["key"] for r in out_cars}) == len(out_cars), "car keys must be unique"

# Presets and rules recovered from the original GarageTool bundle
garage_presets = [
    {"id": "one-car", "name": "1-car garage", "depthIn": 240, "widthIn": 144, "doorWidthIn": 108, "doorHeightIn": 84},
    {"id": "two-car", "name": "Standard 2-car", "depthIn": 240, "widthIn": 240, "doorWidthIn": 192, "doorHeightIn": 84},
    {"id": "two-car-large", "name": "Large 2-car", "depthIn": 288, "widthIn": 288, "doorWidthIn": 192, "doorHeightIn": 96},
    {"id": "three-car", "name": "3-car garage", "depthIn": 264, "widthIn": 384, "doorWidthIn": 192, "doorHeightIn": 84},
    {"id": "compact-space", "name": "Compact parking space", "depthIn": 192, "widthIn": 102, "doorWidthIn": 102, "doorHeightIn": 84},
    {"id": "parking-garage", "name": "Parking garage (6 ft 8 in)", "depthIn": 216, "widthIn": 108, "doorWidthIn": 108, "doorHeightIn": 80},
]

meta = {
    "product": "Carfitin",
    "version": "3.0.0",
    "sources": ["https://carruler.com/"],
    "fetched": "2026-12-06",
    "gasWeek": "2026-11-30",
    "elecMonth": "2026-09",
    "counts": {
        "cars": len(out_cars),
        "uniqueKeys": len({c["key"] for c in out_cars}),
        "variants": sum(1 for c in out_cars if c["variant"]),
        "artApprox": sum(1 for c in out_cars if c["artApprox"]),
        "makes": len({c["make"] for c in out_cars}),
        "powertrains": len({(c["gid"], i) for c in out_cars for i, _ in enumerate(c["variants"])}),
        "towingModels": len(towing),
        "towingTrims": sum(len(t["r"]) for t in towing),
        "states": len(states),
        "rearArt": sum(1 for c in out_cars if c["rearImg"]),
        "images": sum(
            1
            for _dp, _dn, fs in os.walk(os.path.join(ROOT, "assets", "cars"))
            for f in fs
            if f.lower().endswith(".webp")
        ),
    },
    "usAverage": {"gas": 3.4680588235294123, "premium": 4.387843137254902,
                  "diesel": 5.567529411764708, "elecCents": 19.500392156862745},
    "defaults": {
        "milesPerYear": 13500,
        "mirrorAllowanceIn": 9,
        "roofBoxIn": 16,
        "doorSwingIn": 24,
        "walkPastIn": 36,
        "thresholds": {"depth": [36, 12], "width": [24, 12],
                       "doorWidth": [12, 4], "doorHeight": [6, 2]},
    },
}

bundle = {
    "meta": meta,
    "cars": out_cars,
    "states": states,
    "garagePresets": garage_presets,
}

with open(OUT, "w", encoding="utf-8") as f:
    f.write("/* Carfitin - offline data bundle. Source: carruler.com, fetched %s */\n" % meta["fetched"])
    f.write("window.CR_DATA = ")
    json.dump(bundle, f, ensure_ascii=False, separators=(",", ":"))
    f.write(";\n")

os.makedirs(os.path.join(ROOT, "data", "source"), exist_ok=True)
for n in ("compare-cars.json", "cost-cars.json", "towing.json", "states.json",
          "sitemap-index.xml", "sitemap-pages.xml"):
    p = os.path.join(SRC, n)
    if os.path.exists(p):
        with open(p, "rb") as a, open(os.path.join(ROOT, "data", "source", n), "wb") as b:
            b.write(a.read())

print("wrote", OUT, os.path.getsize(OUT), "bytes")
print(json.dumps(meta["counts"], indent=2))
