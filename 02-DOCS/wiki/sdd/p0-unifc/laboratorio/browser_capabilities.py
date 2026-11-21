"""Feature detection only in headless Chromium. Does not test native user permission."""
import contextlib, http.server, json, socketserver, threading
from playwright.sync_api import sync_playwright

class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header('content-type','text/html')
        self.end_headers()
        self.wfile.write(b'<html><body><button id="picker">Pick</button></body></html>')
    def log_message(self,*args): pass

class Server(socketserver.TCPServer): allow_reuse_address=True

with Server(('127.0.0.1',0),Handler) as server:
    thread=threading.Thread(target=server.serve_forever,daemon=True); thread.start()
    url=f'http://127.0.0.1:{server.server_address[1]}'
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
        page=browser.new_page()
        page.goto(url)
        result=page.evaluate('''() => ({
            isSecureContext: window.isSecureContext,
            showDirectoryPicker: typeof window.showDirectoryPicker === 'function',
            showOpenFilePicker: typeof window.showOpenFilePicker === 'function',
            showSaveFilePicker: typeof window.showSaveFilePicker === 'function',
            indexedDB: typeof indexedDB !== 'undefined',
            navigatorStoragePersist: typeof navigator.storage?.persist === 'function',
            userAgent: navigator.userAgent
        })''')
        browser.close()
    server.shutdown()
print(json.dumps(result,ensure_ascii=False,indent=2))
