import sys, os, tempfile, subprocess, threading
from pathlib import Path
sys.path.insert(0, 'app')
from server import Handler, Root, ReadOnlyFiles, ThreadingHTTPServer
with tempfile.TemporaryDirectory() as temp:
    root = Path(temp).resolve()
    for path in ['Empty','Hidden/@eaDir','Files','Nested/Child']:
        (root/path).mkdir(parents=True)
    (root/'Files/a.txt').touch()
    Handler.files = ReadOnlyFiles([Root('sample',root)])
    with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        os.environ['TEST_URL']='http://127.0.0.1:'+str(server.server_port)
        subprocess.run(['node','work/check-empty.cjs'],check=True)
