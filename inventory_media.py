"""Authenticated local photo storage for SMD development server.

Never exposes raw upload directories via StaticFiles; re-encodes JPEG to strip EXIF.
Cloud deployments must configure persistent private storage and backups before use.
"""
from __future__ import annotations
import io
import os
import warnings
from pathlib import Path
from PIL import Image, ImageOps, UnidentifiedImageError
from fastapi import HTTPException

MAX_UPLOAD_BYTES = 5 * 1024 * 1024
MAX_IMAGES_PER_ITEM = 8
Image.MAX_IMAGE_PIXELS = 24_000_000

def storage_dir() -> Path:
    root = Path(os.getenv('SMD_UPLOAD_DIR') or Path(__file__).with_name('uploads')).resolve()
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    return root

def clean_image(raw: bytes) -> bytes:
    if not raw or len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, 'Photos must be between 1 byte and 5 MB')
    try:
        with warnings.catch_warnings():
            warnings.simplefilter('error', Image.DecompressionBombWarning)
            return _decode_and_reencode(raw)
    except (Image.DecompressionBombError, Image.DecompressionBombWarning, UnidentifiedImageError, OSError, ValueError) as exc:
        raise HTTPException(415,'Invalid or unsafe image') from exc

def _decode_and_reencode(raw:bytes) -> bytes:
    with Image.open(io.BytesIO(raw)) as im:
        if im.format not in ('JPEG','PNG','WEBP'):
            raise HTTPException(415, 'Only JPEG, PNG and WebP images are supported')
        im.load()  # Fully decode to reject malformed images.
        im = ImageOps.exif_transpose(im)
        # Create fresh pixel data so untrusted metadata/ICC/EXIF is not copied.
        rgb = Image.new('RGB', im.size, 'white')
        if im.mode in ('RGBA','LA') or ('transparency' in im.info):
            rgb.paste(im.convert('RGBA'), mask=im.convert('RGBA').getchannel('A'))
        else:
            rgb.paste(im.convert('RGB'))
        rgb.thumbnail((1800,1800), Image.Resampling.LANCZOS)
        out=io.BytesIO()
        rgb.save(out, format='JPEG', quality=84, optimize=True)
        return out.getvalue()

# Optional production-ready transport interface, still requires managed secrets,
# a PRIVATE Supabase Storage bucket, and working backup/recovery before launch.
def cloud_enabled() -> bool:
    provider=os.getenv('SMD_PHOTO_STORE','local').lower()
    if provider not in ('local','supabase'):
        raise RuntimeError('SMD_PHOTO_STORE must be local or supabase')
    return provider=='supabase'

def cloud_config():
    import re
    base=os.getenv('SMD_SUPABASE_URL','').strip().rstrip('/')
    secret=os.getenv('SMD_SUPABASE_SECRET_KEY','').strip()
    bucket=os.getenv('SMD_SUPABASE_PHOTO_BUCKET','smd-item-photos').strip()
    if not base.startswith('https://') or not secret or not re.fullmatch('[a-z0-9_-]{3,60}',bucket):
        raise RuntimeError('Supabase photo storage needs a valid HTTPS URL, server secret, and private bucket')
    return base,secret,bucket

def _cloud_request(method:str, key:str, data:bytes|None=None) -> bytes:
    import re
    import httpx
    if not re.fullmatch(r'[0-9a-f]{32}\.jpg',key):
        raise HTTPException(400,'Invalid image storage key')
    base,secret,bucket=cloud_config()
    # No user-controlled URLs. The API credential is server-side only.
    segment='object' if method=='POST' else 'object/authenticated'
    url=f'{base}/storage/v1/{segment}/{bucket}/{key}'
    headers={'Authorization':'Bearer '+secret,'apikey':secret,'Cache-Control':'no-store'}
    if method=='POST':
        headers['Content-Type']='image/jpeg'; headers['x-upsert']='false'
    try:
        with httpx.Client(timeout=18,follow_redirects=False) as http:
            response=http.request(method,url,headers=headers,content=data)
        if not 200<=response.status_code<300:
            raise HTTPException(502,'Private cloud photo storage operation failed')
        return response.content
    except httpx.RequestError as exc:
        raise HTTPException(502,'Private cloud photo storage is unavailable') from exc

def store_photo(key:str,data:bytes) -> None:
    if cloud_enabled():
        _cloud_request('POST',key,data)
        return
    folder=storage_dir()
    target=folder/key
    temp=folder/(key+'.tmp')
    try:
        temp.write_bytes(data);os.chmod(temp,0o600);os.replace(temp,target)
    finally:
        temp.unlink(missing_ok=True)

def read_photo(key:str) -> bytes:
    if cloud_enabled():
        return _cloud_request('GET',key)
    path=storage_dir()/key
    if not path.is_file():
        raise HTTPException(404,'Photo file missing from local storage')
    return path.read_bytes()

def discard_photo(key:str) -> None:
    # Only local uploads are safe to compensate synchronously here.
    # Cloud write failures leave a non-public orphan that requires admin cleanup.
    if not cloud_enabled():
        (storage_dir()/key).unlink(missing_ok=True)
