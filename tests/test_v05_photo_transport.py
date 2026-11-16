"""Mock the optional private Supabase Storage transport; no live credentials used."""
import httpx
import pytest
from fastapi import HTTPException
import inventory_media as photos


def test_cloud_storage_uses_private_server_side_headers(monkeypatch):
    monkeypatch.setenv('SMD_PHOTO_STORE','supabase')
    monkeypatch.setenv('SMD_SUPABASE_URL','https://example-ref.supabase.co')
    monkeypatch.setenv('SMD_SUPABASE_SECRET_KEY','only-on-server-test-secret')
    monkeypatch.setenv('SMD_SUPABASE_PHOTO_BUCKET','smd-item-photos')
    calls=[]
    def handle(request):
        calls.append((request.method,str(request.url),dict(request.headers)))
        assert request.headers['apikey']=='only-on-server-test-secret'
        assert request.headers['authorization']=='Bearer only-on-server-test-secret'
        if request.method=='GET':return httpx.Response(200,content=b'opaque jpeg bytes')
        assert request.content==b'decoded and sanitized'
        return httpx.Response(200,json={'Key':'random.jpg'})
    RealClient=httpx.Client
    class Client:
        def __init__(self,**kwargs):self.client=RealClient(transport=httpx.MockTransport(handle))
        def __enter__(self):return self.client.__enter__()
        def __exit__(self,*args):return self.client.__exit__(*args)
    monkeypatch.setattr(httpx,'Client',Client)
    key='a'*32+'.jpg'
    photos.store_photo(key,b'decoded and sanitized')
    assert photos.read_photo(key)==b'opaque jpeg bytes'
    assert '/storage/v1/object/smd-item-photos/' in calls[0][1]
    assert '/storage/v1/object/authenticated/smd-item-photos/' in calls[1][1]
    with pytest.raises(HTTPException):photos.read_photo('../secret.txt')
