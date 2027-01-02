import os, sys, time, shutil, tarfile, urllib.request, subprocess, http.server, http.client, threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CACHE = Path('/tmp/material-atlas-runtime')
NODE_VERSION = 'v22.14.0'
BACKEND = '127.0.0.1'
BACKEND_PORT = 4180
FRONTEND_PORT = int(os.environ.get('PORT', '7860'))


def log(msg):
    print(msg, flush=True)


def node_arch():
    m = __import__('platform').machine().lower()
    return 'arm64' if m in ('aarch64', 'arm64') else 'x64'


def ensure_node():
    local = CACHE / ('node-' + NODE_VERSION + '-linux-' + node_arch()) / 'bin' / 'node'
    if local.exists():
        return local.parent
    existing = shutil.which('node')
    if existing:
        return Path(existing).parent
    CACHE.mkdir(parents=True, exist_ok=True)
    arch = node_arch()
    name = 'node-' + NODE_VERSION + '-linux-' + arch
    archive = CACHE / (name + '.tar.xz')
    url = 'https://nodejs.org/dist/' + NODE_VERSION + '/' + name + '.tar.xz'
    log('[atlas] downloading Node.js: ' + url)
    urllib.request.urlretrieve(url, archive)
    with tarfile.open(archive, 'r:xz') as tf:
        tf.extractall(CACHE)
    return CACHE / name / 'bin'


def ensure_dependencies(node_bin, env):
    marker = ROOT / 'node_modules' / 'sharp'
    if marker.exists():
        return
    npm_cli = node_bin.parent.parent / 'lib' / 'node_modules' / 'npm' / 'bin' / 'npm-cli.js'
    if not npm_cli.exists():
        npm_cli = node_bin / 'npm'
    log('[atlas] installing Node dependencies...')
    subprocess.run([str(node_bin / 'node'), str(npm_cli), 'ci', '--omit=dev', '--no-audit', '--no-fund'], cwd=str(ROOT), env=env, check=True)


def start_backend():
    node_bin = ensure_node()
    env = os.environ.copy()
    env['PATH'] = str(node_bin) + os.pathsep + env.get('PATH', '')
    env['NODE_ENV'] = 'production'
    env['PORT'] = str(BACKEND_PORT)
    env['HOST'] = BACKEND
    env['MATERIAL_ATLAS_SAAS_MODE'] = '0'
    ensure_dependencies(node_bin, env)
    log('[atlas] starting backend on port ' + str(BACKEND_PORT))
    proc = subprocess.Popen([str(node_bin / 'node'), 'server.mjs', '--image-auth=manual', '--host=' + BACKEND, '--port=' + str(BACKEND_PORT)], cwd=str(ROOT), env=env)
    return proc


def wait_backend(proc):
    for _ in range(150):
        if proc.poll() is not None:
            raise RuntimeError('backend exited with code ' + str(proc.returncode))
        try:
            with urllib.request.urlopen('http://' + BACKEND + ':' + str(BACKEND_PORT) + '/api/status', timeout=2) as r:
                if r.status < 500:
                    return
        except Exception:
            pass
        time.sleep(1)
    raise RuntimeError('backend startup timeout')


class ProxyHandler(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, fmt, *args):
        pass

    def proxy(self):
        length = int(self.headers.get('Content-Length', '0') or '0')
        body = self.rfile.read(length) if length > 0 else None
        headers = {}
        for key, value in self.headers.items():
            lk = key.lower()
            if lk in ('host', 'connection', 'proxy-connection', 'keep-alive', 'transfer-encoding', 'upgrade'):
                continue
            headers[key] = value
        headers['Host'] = BACKEND + ':' + str(BACKEND_PORT)
        headers['X-Forwarded-Host'] = self.headers.get('Host', '')
        headers['X-Forwarded-Proto'] = self.headers.get('X-Forwarded-Proto', 'https')
        headers['Accept-Encoding'] = 'identity'
        conn = http.client.HTTPConnection(BACKEND, BACKEND_PORT, timeout=300)
        try:
            conn.request(self.command, self.path, body=body, headers=headers)
            resp = conn.getresponse()
            self.send_response(resp.status, resp.reason)
            for key, value in resp.getheaders():
                lk = key.lower()
                if lk in ('connection', 'transfer-encoding', 'content-length', 'keep-alive', 'upgrade'):
                    continue
                if lk == 'location' and value.startswith('http://' + BACKEND):
                    value = value.replace('http://' + BACKEND + ':' + str(BACKEND_PORT), '', 1)
                self.send_header(key, value)
            self.send_header('Connection', 'close')
            self.end_headers()
            while True:
                chunk = resp.read(65536)
                if not chunk:
                    break
                self.wfile.write(chunk)
                self.wfile.flush()
        except Exception as e:
            try:
                self.send_error(502, 'Bad gateway: ' + str(e))
            except Exception:
                pass
        finally:
            conn.close()

    do_GET = proxy
    do_POST = proxy
    do_PUT = proxy
    do_PATCH = proxy
    do_DELETE = proxy
    do_HEAD = proxy
    do_OPTIONS = proxy


class ReusableServer(http.server.ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def main():
    proc = start_backend()
    wait_backend(proc)
    log('[atlas] proxy listening on 0.0.0.0:' + str(FRONTEND_PORT))
    server = ReusableServer(('0.0.0.0', FRONTEND_PORT), ProxyHandler)
    try:
        server.serve_forever()
    finally:
        proc.terminate()


if __name__ == '__main__':
    main()
