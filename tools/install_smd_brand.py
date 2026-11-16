"""Install the unmodified SMD logo into the desktop package and create an EXE icon.

Never draws or synthesizes an "SMD logo"; the source must be a genuine asset.
The requested download is ONLY run when --fetch is explicitly provided.
"""
from __future__ import annotations
import argparse
from pathlib import Path
import io
import urllib.parse
import urllib.request
from PIL import Image, ImageOps, UnidentifiedImageError

OFFICIAL_URL = "https://smdbullion.com/img/amsbullion2.png"
MAX_BYTES = 5 * 1024 * 1024


def read_official(url: str = OFFICIAL_URL) -> bytes:
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme != 'https' or parsed.hostname not in ('smdbullion.com', 'www.smdbullion.com'):
        raise ValueError('Brand downloads must come from the SMD official site')
    req = urllib.request.Request(url, headers={'User-Agent':'SMD-Jewellery-ERP-logo-installer/1.0'})
    with urllib.request.urlopen(req, timeout=15) as response:
        final = urllib.parse.urlsplit(response.geturl())
        if final.scheme!='https' or final.hostname not in ('smdbullion.com', 'www.smdbullion.com'):
            raise ValueError('Logo download redirected away from the SMD official site')
        raw = response.read(MAX_BYTES+1)
    if len(raw) > MAX_BYTES:
        raise ValueError('Logo file exceeds the 5 MB limit')
    return raw


def prepare_brand(raw:bytes, output:Path):
    if not raw or len(raw)>MAX_BYTES:
        raise ValueError('Logo file is empty or too large')
    try:
        with Image.open(io.BytesIO(raw)) as source:
            source.verify()
        with Image.open(io.BytesIO(raw)) as source:
            if source.format not in ('PNG','JPEG','WEBP'):
                raise ValueError('Use the original PNG, JPEG or WebP company logo')
            if not (32<=source.width<=6000 and 20<=source.height<=6000):
                raise ValueError('Logo dimensions must be 32–6000 pixels wide and 20–6000 high')
            brand=ImageOps.exif_transpose(source).convert('RGBA')
    except UnidentifiedImageError as exc:
        raise ValueError('The logo file is not a supported image') from exc
    dest=output/'static'/'branding'
    dest.mkdir(parents=True,exist_ok=True)
    brand.save(dest/'smd-logo.png',format='PNG')
    # Windows EXE/taskbar icon: original mark is fitted without redrawing or changing typography.
    tile=Image.new('RGBA',(256,256),'#FBFAF6')
    thumb=brand.copy()
    thumb.thumbnail((234,220),Image.Resampling.LANCZOS)
    tile.alpha_composite(thumb,((256-thumb.width)//2,(256-thumb.height)//2))
    tile.save(dest/'smd-icon.ico',format='ICO',sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])
    return dest/'smd-logo.png'


def main():
    parser=argparse.ArgumentParser(description='Install SMD official branding into the offline desktop release')
    source=parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--file',type=Path,help='PNG, JPG or WebP file supplied by SMD')
    source.add_argument('--fetch',action='store_true',help='Download once from the SMD official website')
    args=parser.parse_args()
    raw=read_official() if args.fetch else args.file.read_bytes()
    installed=prepare_brand(raw,Path(__file__).resolve().parents[1])
    print(f'Official SMD image installed: {installed}')
    print('Rebuild the Windows EXE to use the icon on the taskbar.')

if __name__=='__main__':main()
