"""Contract tests for the local-first v1.1 operator interface.

The UI markup does not change stock bookkeeping rules or expose anonymous data.
"""
from pathlib import Path
from html.parser import HTMLParser
import shutil
import subprocess
import re

import pytest
from fastapi.testclient import TestClient
from app import app
import db

ROOT=Path(__file__).resolve().parents[1]

class Navigation(HTMLParser):
    def __init__(self):
        super().__init__()
        self.views=[]
        self.summary=0
        self.scripts=[]
    def handle_starttag(self,tag,attrs):
        attrs=dict(attrs)
        if 'data-view' in attrs:self.views.append(attrs['data-view'])
        if tag=='summary':self.summary+=1
        if tag=='script':self.scripts.append(attrs.get('src',''))


def test_only_two_primary_destinations_with_all_specialists_inside_workspaces():
    html=(ROOT/'static/index.html').read_text(encoding='utf-8')
    p=Navigation();p.feed(html)
    assert len(p.views)==2
    assert set(p.views)=={'inventory-home','accounting-home'}
    assert p.summary==0  # All inventory and accounting pages stay visible.
    assert 'id="nav-inventory-heading">Inventory Management' in html
    assert 'id="nav-accounting-heading">Accounting' in html
    assert p.views.count('inventory-home')==1 and p.views.count('accounting-home')==1
    assert 'id="global-find"' in html
    assert 'class="workspace-switcher"' in html
    assert 'data-view="issue"' not in html  # Specialist tools are inside their workspace
    assert 'aria-current="page"' in html
    assert all(x.startswith('/static/') for x in p.scripts)


def test_new_user_steps_have_no_new_public_dependencies():
    js=(ROOT/'static/app.js').read_text(encoding='utf-8')
    css=(ROOT/'static/ux.css').read_text(encoding='utf-8')
    assert '<h1>Stock desk</h1>' in js
    assert 'inventory({embedded:true,forRender:true})' in js  # dashboard renders page tags only with accepted HTML
    assert 'class="desk-register"' in js
    assert 'class="welcome-banner"' not in js
    assert 'One piece = one tag.' in js
    assert 'id="inventory-advanced"' in js
    assert 'Detailed stock filters' in js
    assert '<section class="wide form-expander"' in js
    assert 'Every specialist tool is available here' in js
    assert 'data-action="inventory-reset"' not in js  # generated through action builder
    assert 'inventory-reset' in js and 'form-error' in js
    assert "ticket!==renderSerial" in js  # don't render stale asynchronous results
    assert 'setSelectionRange(cursor.start,cursor.end)' in js  # operator typing stays active
    assert '#global-find' in js
    assert 'prefers-reduced-motion' in css
    assert 'focus-visible' in css
    assert not re.search(r'<script[^>]+https?://', (ROOT/'static/index.html').read_text(encoding='utf-8'))


def test_assets_and_auth_served_locally_and_privately(tmp_path,monkeypatch):
    monkeypatch.setattr(db,'DB_PATH',str(tmp_path/'ux_db.sqlite3'))
    monkeypatch.setenv('SMD_ADMIN_PASSWORD','strong-ui-test-password-only')
    with TestClient(app) as c:
        assert c.get('/').status_code==200
        assert c.get('/static/ux.css').status_code==200
        assert c.get('/static/app.js').status_code==200
        assert c.get('/api/health').json()['version']=='1.4.0'
        assert c.get('/api/items').status_code==401


@pytest.mark.skipif(shutil.which('node') is None,reason='Node.js only needed for optional UI contract test')
def test_generated_dashboard_inventory_and_new_piece_form():
    result=subprocess.run(['node',str(ROOT/'tests/v11_ux_contract.js')],
                          cwd=ROOT,capture_output=True,text=True,timeout=20)
    assert result.returncode==0,result.stdout+'\n'+result.stderr
    assert 'UI contract' in result.stdout
