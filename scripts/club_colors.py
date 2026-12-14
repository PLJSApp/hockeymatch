#!/usr/bin/env python3
"""
Couleurs des clubs pour HockeyMatch.

Lit la liste des logos dans le fichier du robot Pronos Hockey (hockey-snapshot.json, champ logoUrls),
télécharge chaque logo et en extrait deux couleurs dominantes (le blanc, le noir et les gris sont ignorés).
Résultat : data/club-colors.json  ->  {"generated": "...", "clubs": {"Old Club": ["#c8382b", "#3a3f5c"], ...},
                                       "logos": {"Old Club": "data/logos/old-club.png", ...}}
Copie des logos (14/12/2026) : chaque logo est aussi enregistré dans data/logos/ (PNG, 256 px max). L'image du
rapport les lit là, car le site d'origine des logos interdit de les dessiner dans une image.

Lancé chaque semaine par .github/workflows/club-colors.yml. Dépendance : Pillow.
"""
import colorsys
import io
import re
import unicodedata
import json
import os
import sys
import time
import urllib.request
from datetime import datetime, timezone

from PIL import Image

SNAPSHOT_URL = "https://raw.githubusercontent.com/pierresmons/pronos-hockey/main/data/hockey-snapshot.json"
OUT = os.environ.get("CLUB_COLORS_OUT", "data/club-colors.json")
LOGO_DIR = os.path.join(os.path.dirname(OUT), "logos")
UA = "Mozilla/5.0 HockeyMatch-couleurs/1.0"


def get(url, timeout=30):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def to_hex(rgb):
    return "#%02x%02x%02x" % tuple(int(round(c)) for c in rgb)


def palette(img_bytes):
    """Deux couleurs dominantes : on privilégie les couleurs vives (nombre de pixels x saturation²)."""
    im = Image.open(io.BytesIO(img_bytes)).convert("RGBA")
    im.thumbnail((96, 96))
    pixels = []
    for r, g, b, a in (im.get_flattened_data() if hasattr(im, 'get_flattened_data') else im.getdata()):
        if a < 128:
            continue
        h, l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
        if l > 0.82 or l < 0.1 or s < 0.18:  # ni blanc, ni noir, ni gris, ni teintes délavées (bords flous)
            continue
        pixels.append((r, g, b))
    if len(pixels) < 12:
        return []

    # Regroupement par teinte (18 secteurs de 20°), puis par luminosité dans chaque teinte
    hues = {}
    for r, g, b in pixels:
        h, l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
        hk, lk = int(h * 18) % 18, int(l * 5)
        group = hues.setdefault(hk, {"score": 0.0, "levels": {}})
        group["score"] += s * s
        acc = group["levels"].setdefault(lk, [0, 0, 0, 0])
        acc[0] += r; acc[1] += g; acc[2] += b; acc[3] += 1

    def representative(levels):
        """Couleur de la teinte : le niveau de luminosité moyen le plus fréquent (évite les bords flous trop clairs)."""
        best = None
        for lk, (r, g, b, n) in levels.items():
            mean = (r / n, g / n, b / n)
            light = colorsys.rgb_to_hls(*(c / 255 for c in mean))[1]
            mid = 0.25 <= light <= 0.65
            key = (mid, n)
            if best is None or key > best[0]:
                best = (key, mean, light)
        return best[1], best[2]

    ranked = sorted(hues.items(), key=lambda kv: -kv[1]["score"])
    first_h, first = ranked[0]
    color1, light1 = representative(first["levels"])
    out = [color1]
    for hk, group in ranked[1:]:
        if min(abs(hk - first_h), 18 - abs(hk - first_h)) >= 2:  # teinte différente (au moins ~40°)
            out.append(representative(group["levels"])[0])
            break
    else:
        # Une seule teinte : on prend un autre niveau de luminosité comme couleur secondaire, s'il y en a un
        for lk, (r, g, b, n) in sorted(first["levels"].items(), key=lambda kv: -kv[1][3]):
            mean = (r / n, g / n, b / n)
            if abs(colorsys.rgb_to_hls(*(c / 255 for c in mean))[1] - light1) >= 0.25:
                out.append(mean)
                break
    return [to_hex(c) for c in out]


def original_url(url):
    """hockey.be donne une miniature 48 px (dossier « _48xAUTO_… ») ; l'original est le même fichier sans ce dossier."""
    return re.sub(r"/_\d+x[^/]*/", "/", url)


def get_logo(url):
    """Logo en grand si possible, sinon la miniature. Renvoie les octets d'une image lisible."""
    for u in dict.fromkeys([original_url(url), url]):
        try:
            raw = get(u)
            Image.open(io.BytesIO(raw)).verify()
            return raw
        except Exception:  # noqa
            continue
    raise RuntimeError("logo introuvable")


def slug(name):
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-") or "club"


def save_logo(img_bytes, name):
    """Copie du logo en PNG (256 px max) ; renvoie son chemin relatif pour l'appli."""
    im = Image.open(io.BytesIO(img_bytes)).convert("RGBA")
    im.thumbnail((256, 256))
    os.makedirs(LOGO_DIR, exist_ok=True)
    path = os.path.join(LOGO_DIR, slug(name) + ".png")
    buf = io.BytesIO()
    im.save(buf, "PNG")
    data = buf.getvalue()
    if not (os.path.exists(path) and open(path, "rb").read() == data):  # pas de changement inutile dans git
        with open(path, "wb") as f:
            f.write(data)
    return "data/logos/" + slug(name) + ".png"


def main():
    snap = json.loads(get(SNAPSHOT_URL, timeout=60))
    logos = snap.get("logoUrls") or {}
    old, old_logos = {}, {}
    if os.path.exists(OUT):
        try:
            prev = json.load(open(OUT, encoding="utf-8"))
            old, old_logos = prev.get("clubs", {}), prev.get("logos", {})
        except Exception:
            old, old_logos = {}, {}

    clubs, saved = {}, {}
    failed = 0
    for name, url in sorted(logos.items()):
        if "hockey.be" not in url:  # uniquement les clubs belges (pas les équipes nationales ni l'EHL)
            continue
        try:
            raw = get_logo(url)
            try:
                saved[name] = save_logo(raw, name)
            except Exception as e:  # noqa
                if name in old_logos:
                    saved[name] = old_logos[name]
                print(f"Logo non copié : {name} ({e})", file=sys.stderr)
            cols = palette(raw)
            if cols:
                clubs[name] = cols
            elif name in old:
                clubs[name] = old[name]
        except Exception as e:  # noqa
            failed += 1
            if name in old:
                clubs[name] = old[name]
            if name in old_logos:
                saved[name] = old_logos[name]
            print(f"Logo illisible : {name} ({e})", file=sys.stderr)
        time.sleep(0.4)  # ménager hockey.be

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    data = {"generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "clubs": clubs, "logos": saved}
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1, sort_keys=True)
    print(f"{len(clubs)} clubs, {len(saved)} logos copiés, {failed} logo(s) illisible(s)")


if __name__ == "__main__":
    main()
