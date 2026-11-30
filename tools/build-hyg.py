"""Build the offline V <= 9 sky from the pinned AstroNexus HYG v4.0 release."""
import base64
import csv
import gzip
import hashlib
import io
import math
import struct
import sys
from pathlib import Path
from urllib.request import urlopen

SOURCE = "https://raw.githubusercontent.com/astronexus/HYG-Database/main/hyg/CURRENT/hygdata_v40.csv.gz"
SHA256 = "8e3ff9e67445e558a759b117910850cff1b1d4d492f45f715c2ee2db3d869bac"
CREDIT = """/* HYG v4.0, David Nash / AstroNexus (Hipparcos, Yale Bright Star and Gliese).
   https://github.com/astronexus/HYG-Database/tree/main/hyg/CURRENT
   Adapted catalogue: J2000 positions, apparent V <= 9, quantized V and B-V.
   Catalogue data licensed under CC BY-SA 4.0: https://creativecommons.org/licenses/by-sa/4.0/ */
"""
raw = Path(sys.argv[1]).read_bytes() if len(sys.argv) > 1 else urlopen(SOURCE, timeout=60).read()
if hashlib.sha256(raw).hexdigest() != SHA256:
    raise ValueError("Unexpected HYG catalogue checksum")
data = bytearray()
with gzip.open(io.BytesIO(raw), "rt", encoding="utf-8") as source:
    for row in csv.DictReader(source):
        if row["id"] == "0" or not row["mag"]:
            continue
        ra, dec, mag = map(float, (row["ra"], row["dec"], row["mag"]))
        if mag > 9:
            continue
        bv = float(row["ci"] or 0.5)
        if not all(map(math.isfinite, (ra, dec, mag, bv))) or not -90 <= dec <= 90:
            raise ValueError(f"Invalid HYG record {row['id']}")
        data.extend(struct.pack(">HHBB", round(ra / 24 * 65536) % 65536,
                                min(65535, round((dec / 180 + 0.5) * 65536)),
                                round((max(-2, mag) + 2) * 255 / 11),
                                round((min(2, max(-0.5, bv)) + 0.5) * 255 / 2.5)))
count = len(data) // 6
encoded = base64.b64encode(data).decode("ascii")
output = Path(__file__).resolve().parents[1] / "stars-hyg.js"
output.write_text(f'{CREDIT}window.STAR_COUNT={count};\nwindow.STARS_B64="{encoded}";\n', encoding="ascii")
print(f"{count} stars, {output.stat().st_size} bytes")
