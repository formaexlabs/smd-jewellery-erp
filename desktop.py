"""Launch SMD Jewellery ERP as a native desktop window backed by local-only services.

This is a desktop application: all records/photos are kept in the user's application
support directory, and the HTTP service is bound to a random loopback port. No hosting
or Supabase account is required. An operating-system WebView2 runtime is needed on Windows.
"""
from __future__ import annotations
import os
import socket
import sys
import threading
import time
from pathlib import Path


# Re-export stable names for legacy code and tests; implementation is GUI-free.
from smd_core.storage import data_directory, configure_local_data


def setup_initial_password(base:Path) -> None:
    if (base/'smd.sqlite3').exists() or os.getenv('SMD_ADMIN_PASSWORD'):
        return
    import tkinter as tk
    from tkinter import simpledialog, messagebox
    root=tk.Tk();root.withdraw()
    try:
        pwd=simpledialog.askstring('SMD ERP local preview — first launch',
            'This is NOT an installer or subscription password.\n'
            'Local account: owner (not your jewellery shop name).\n'
            'Create a local vault password (12+ characters):',show='*',parent=root)
        if pwd is None:raise SystemExit('First-run setup cancelled')
        again=simpledialog.askstring('SMD ERP — Confirm',
            'Confirm the local vault password for this computer:',show='*',parent=root)
        if pwd!=again or len(pwd)<12:
            messagebox.showerror('Invalid password','Passwords must match and contain at least 12 characters.',parent=root)
            raise SystemExit('Password setup not completed')
        os.environ['SMD_ADMIN_PASSWORD']=pwd
    finally:root.destroy()


def run():
    # Only need local loopback access, with app auth and CSRF on every state change.
    base=configure_local_data()
    setup_initial_password(base)
    from app import app,bootstrap
    bootstrap()   # Surface initialization errors BEFORE opening the desktop window.
    os.environ.pop('SMD_ADMIN_PASSWORD',None)
    try:
        import webview
    except ImportError as exc:
        raise SystemExit('Desktop shell requires pywebview; run start_desktop_windows.ps1 first') from exc
    import uvicorn
    sock=socket.socket(socket.AF_INET,socket.SOCK_STREAM)
    sock.bind(('127.0.0.1',0));sock.listen(128)
    port=sock.getsockname()[1]
    server=uvicorn.Server(uvicorn.Config(app,host='127.0.0.1',port=port,
              log_level='warning',access_log=False))
    thread=threading.Thread(target=server.run,kwargs={'sockets':[sock]},daemon=True)
    thread.start()
    for _ in range(100):
        if server.started:break
        if not thread.is_alive():raise RuntimeError('ERP local service could not start')
        time.sleep(0.05)
    if not server.started:
        server.should_exit=True
        raise RuntimeError('ERP local service did not become ready')
    try:
        webview.create_window('SMD Jewellery ERP',f'http://127.0.0.1:{port}',
                              width=1450,height=900,min_size=(900,600),
                              confirm_close=True)
        if sys.platform=='win32':webview.start(gui='edgechromium',debug=False)
        else:webview.start(debug=False)
    finally:
        server.should_exit=True
        thread.join(timeout=8)
        sock.close()


if __name__=='__main__':
    run()
