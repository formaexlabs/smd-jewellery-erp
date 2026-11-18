"""SMD desktop-brand integration tests (no external network)."""
from io import BytesIO
from pathlib import Path
import pytest
from PIL import Image
from tools.install_smd_brand import prepare_brand, read_official

ROOT=Path(__file__).resolve().parents[1]


def test_brand_html_uses_only_local_assets_and_no_fake_emblem():
    html=(ROOT/'static/index.html').read_text(encoding='utf-8')
    assert html.count('data-smd-brand')==2
    assert 'SMD — S. Mahendrakumar Devichand' in html
    assert html.count('/static/branding/smd-logo.png')==2
    assert '<div class="brandmark large">◆</div>' not in html
    assert '<span class="brandmark">◆</span>' not in html
    assert '<meta name="theme-color" content="#172735">' in html
    assert '/static/brand.js' in html and '/static/brand.css' in html
    css=(ROOT/'static/brand.css').read_text(encoding='utf-8')
    assert '#172735' in css and '#c2a068' in css.lower()
    assert 'http://' not in (ROOT/'static/brand.js').read_text(encoding='utf-8')
    assert 'https://' not in (ROOT/'static/brand.js').read_text(encoding='utf-8')


def test_logo_installation_preserves_source_pixels_and_adds_windows_icon(tmp_path):
    original=Image.new('RGBA',(300,100),(12,33,54,255))
    original.putpixel((12,14),(255,200,45,255))
    output=BytesIO();original.save(output,format='PNG')
    png=prepare_brand(output.getvalue(),tmp_path)
    assert png.is_file()
    with Image.open(png) as saved:
        assert saved.size==(300,100)
        assert saved.getpixel((12,14))==(255,200,45,255)
    ico=tmp_path/'static'/'branding'/'smd-icon.ico'
    with Image.open(ico) as icon:
        assert icon.format=='ICO' and icon.size==(256,256)


def test_bad_image_rejected_and_no_brand_asset_created(tmp_path):
    with pytest.raises(ValueError):prepare_brand(b'not-a-logo',tmp_path)
    assert not (tmp_path/'static'/'branding'/'smd-logo.png').exists()
    with pytest.raises(ValueError):prepare_brand(b'X'*(5*1024*1024+1),tmp_path)


def test_logo_download_must_use_official_domain():
    with pytest.raises(ValueError):read_official('https://images.randomdomain.test/logo.png')
    with pytest.raises(ValueError):read_official('http://smdbullion.com/img/amsbullion2.png')


def test_brand_packaging_is_windows_exe_and_does_not_use_web_hosting():
    pack=(ROOT/'build_windows_desktop.ps1').read_text(encoding='utf-8')
    launcher=(ROOT/'desktop.py').read_text(encoding='utf-8')
    assert 'smd-icon.ico' in pack and '--icon' in pack
    # The approved logo and icon are already bundled. The optional logo installer
    # is only for a separately approved replacement and is NOT a build dependency.
    assert "Test-Path 'static\\branding\\smd-logo.png' -PathType Leaf" in pack
    assert "Test-Path 'static\\branding\\smd-icon.ico' -PathType Leaf" in pack
    assert "--add-data 'static:static'" in pack
    assert (ROOT/'install_smd_brand_windows.ps1').is_file()
    assert '& (Join-Path $PSScriptRoot \'install_smd_brand_windows.ps1\')' not in pack
    assert "webview.create_window('SMD Jewellery ERP'" in launcher
    assert "sock.bind(('127.0.0.1',0))" in launcher
    storage = (ROOT/'smd_core/storage.py').read_text(encoding='utf-8')
    assert "os.environ.pop('SMD_DATABASE_URL', None)" in storage
    assert "from smd_core.storage import data_directory, configure_local_data" in launcher
