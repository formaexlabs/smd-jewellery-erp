"""Verify approved SMD branding ships with the local Windows desktop source."""
from io import BytesIO
from pathlib import Path
import pytest
from PIL import Image

ROOT=Path(__file__).resolve().parents[1]
BRAND=ROOT/'static'/'branding'


def test_approved_full_logo_is_bundled_and_transparent():
    png=BRAND/'smd-logo.png'
    assert png.is_file()
    with Image.open(png) as logo:
        assert logo.mode=='RGBA'
        assert logo.width>=600 and logo.height>=250
        assert logo.getpixel((0,0))[3]==0
        assert logo.getchannel('A').getextrema()[1]>=250


def test_real_icon_ships_at_multiple_windows_sizes():
    assert (BRAND/'smd-app-icon.png').is_file()
    with Image.open(BRAND/'smd-icon.ico') as icon:
        assert icon.format=='ICO'
        assert icon.size==(256,256)
        assert (32,32) in icon.info['sizes']


def test_login_and_sidebar_use_same_offline_brand_asset():
    html=(ROOT/'static/index.html').read_text(encoding='utf-8')
    assert html.count('/static/branding/smd-logo.png?v=13')==2
    assert 'SMD — S. Mahendrakumar Devichand' in html
    css=(ROOT/'static/brand.css').read_text(encoding='utf-8')
    assert 'background:#f5f3ee' in css.lower()
    assert 'width:min(312px,100%)' in css
    assert 'LOCAL DESKTOP · v1.4' in html


def test_brand_is_bundled_not_downloaded_on_first_launch():
    wrapper=(ROOT/'install_smd_brand_windows.ps1').read_text(encoding='utf-8')
    assert 'already bundled' in wrapper
    assert 'install_smd_brand.py --file' in wrapper
    assert '--fetch' not in wrapper
    build=(ROOT/'build_windows_desktop.ps1').read_text(encoding='utf-8')
    assert "--icon 'static\\branding\\smd-icon.ico'" in build
    assert "--add-data 'static:static'" in build


def test_private_receipt_can_show_approved_logo():
    app=(ROOT/'app.py').read_text(encoding='utf-8')
    assert "'smd-logo.png'" in app
    assert '/static/branding/smd-logo.png' in app
