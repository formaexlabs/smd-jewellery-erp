"""Install SMD-approved logo artwork and generate Windows branding assets.

The source artwork remains recognizable; transparent margins may be trimmed.
Download from the official site happens ONLY with an explicit --fetch flag.
"""
from __future__ import annotations
import argparse
from pathlib import Path
import io
import urllib.parse
import urllib.request
from PIL import Image, ImageOps, ImageDraw, UnidentifiedImageError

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
                raise ValueError('Use an approved PNG, JPEG or WebP company logo')
            if not (32<=source.width<=6000 and 20<=source.height<=6000):
                raise ValueError('Logo dimensions must be 32–6000 pixels wide and 20–6000 high')
            brand=ImageOps.exif_transpose(source).convert('RGBA')
    except UnidentifiedImageError as exc:
        raise ValueError('The logo file is not a supported image') from exc
    # Keep an opaque supplied logo intact. For a transparent mark, trim only
    # effectively invisible padding; never recolour or reconstruct lettering.
    alpha=brand.getchannel('A')
    if alpha.getextrema()[0] < 255:
        bbox=alpha.point(lambda a:255 if a>=12 else 0).getbbox()
        if bbox and bbox != (0,0,brand.width,brand.height):
            padding=min(9,brand.width//30,brand.height//30)
            brand=brand.crop((max(0,bbox[0]-padding),max(0,bbox[1]-padding),
                              min(brand.width,bbox[2]+padding),min(brand.height,bbox[3]+padding)))
            brand.putalpha(brand.getchannel('A').point(lambda a:0 if a<5 else a))
    dest=output/'static'/'branding'
    dest.mkdir(parents=True,exist_ok=True)
    brand.save(dest/'smd-logo.png',format='PNG',optimize=True)
    # Wide SMD wordmarks receive a compact icon cropped from the genuine
    # first letter. Other image shapes are fitted unmodified.
    if brand.width/brand.height > 1.8 and brand.width>=500:
        glyph=brand.crop((0,0,int(brand.width*0.227),int(brand.height*.8)))
        opaque=glyph.getchannel('A').point(lambda a:255 if a>=12 else 0).getbbox()
        if opaque:glyph=glyph.crop(opaque)
    else:
        glyph=brand.copy()
    glyph.thumbnail((192,207),Image.Resampling.LANCZOS)
    tile=Image.new('RGBA',(256,256),(0,0,0,0))
    ImageDraw.Draw(tile).rounded_rectangle((5,5,251,251),radius=40,
                          fill='#F5F3EE',outline='#C2A068',width=4)
    tile.alpha_composite(glyph,((256-glyph.width)//2,(256-glyph.height)//2))
    tile.save(dest/'smd-app-icon.png',format='PNG')
    tile.save(dest/'smd-icon.ico',format='ICO',
              sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])
    return dest/'smd-logo.png'


def main():
    parser=argparse.ArgumentParser(description='Install SMD-approved branding into the offline desktop release')
    source=parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--file',type=Path,help='Approved transparent PNG/JPG/WebP file')
    source.add_argument('--fetch',action='store_true',help='Download once from the SMD official website')
    args=parser.parse_args()
    raw=read_official() if args.fetch else args.file.read_bytes()
    installed=prepare_brand(raw,Path(__file__).resolve().parents[1])
    print(f'Official SMD image installed: {installed}')
    print('Rebuild the Windows EXE to use the icon on the taskbar.')

if __name__=='__main__':main()
