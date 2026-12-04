"""Stitch Cesium's bundled NaturalEarthII zoom-level 2 TMS tiles into an equirectangular 2048x1024 Earth texture."""
from __future__ import annotations

from pathlib import Path

from PIL import Image

REPO_ROOT = Path(__file__).resolve().parents[1]
TILES_DIR = REPO_ROOT / "apps" / "web" / "public" / "cesium" / "Assets" / "Textures" / "NaturalEarthII" / "2"
OUT_PATH = REPO_ROOT / "apps" / "web" / "public" / "textures" / "earth_natural_earth_2k.jpg"


def main() -> None:
    if not TILES_DIR.exists():
        raise FileNotFoundError(f"NaturalEarthII tiles not found at {TILES_DIR}. Run prepare_cesium_assets.mjs first.")

    # TMS zoom 2 has x in 0..7, y in 0..3 (y=0 is South Pole, y=3 is North Pole)
    width = 8 * 256
    height = 4 * 256
    canvas = Image.new("RGB", (width, height))

    for x in range(8):
        for y in range(4):
            tile_path = TILES_DIR / str(x) / f"{y}.jpg"
            with Image.open(tile_path) as tile:
                px = x * 256
                py = (3 - y) * 256
                canvas.paste(tile, (px, py))

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(OUT_PATH, format="JPEG", quality=92, optimize=True)
    print(f"Wrote equirectangular Natural Earth II texture: {OUT_PATH} ({width}x{height})")


if __name__ == "__main__":
    main()
