#!/usr/bin/env python3
"""Gera as capas das mesas e máquinas usadas no lobby e no cabeçalho dos jogos.

Lê os mestres 1600x1200 em design-system/xcyber-matrix-casino/tables/<jogo>-<variante>.webp
e grava, em frontend/public/matrix/tables/, duas versões de cada um:
  <nome>.webp     1200x900  cabeçalho do jogo e telas de alta densidade
  <nome>-sm.webp   600x450  cartões do lobby e miniaturas

Requer Pillow com suporte a WebP:  python3 scripts/build_table_art.py
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'design-system' / 'xcyber-matrix-casino' / 'tables'
TARGET = ROOT / 'frontend' / 'public' / 'matrix' / 'tables'

# Recorte (esquerda, topo, direita, base) em pixels do mestre, para imagens geradas com moldura ou barras.
CROPS = {
    'roulette-speed': (64, 48, 1536, 1152),
    'slots-neon_vault': (138, 160, 1511, 1190),
}
SIZES = {'': (1200, 900, 80), '-sm': (600, 450, 78)}


def main() -> None:
    TARGET.mkdir(parents=True, exist_ok=True)
    total = 0
    for master in sorted(SOURCE.glob('*.webp')):
        image = Image.open(master).convert('RGB')
        if master.stem in CROPS:
            image = image.crop(CROPS[master.stem])
        for suffix, (width, height, quality) in SIZES.items():
            output = TARGET / f'{master.stem}{suffix}.webp'
            image.resize((width, height), Image.LANCZOS).save(output, 'WEBP', quality=quality, method=6)
            total += output.stat().st_size
    print(f'{len(list(SOURCE.glob("*.webp")))} mestres -> {TARGET.relative_to(ROOT)} ({total / 1024:.0f} KB)')


if __name__ == '__main__':
    main()
