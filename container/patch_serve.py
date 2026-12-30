#!/usr/bin/env python3
"""Patch MiniCPM-o-Demo/app/scripts/serve.sh for container use.

Changes:
  * local mode uses $SERVE_HOST if set (default 127.0.0.1), so the page can
    listen on 0.0.0.0 inside a container while still serving plain HTTP.
  * HTTPS mode appends $PUBLIC_SAN to the self-signed certificate SAN list.
"""

from pathlib import Path

path = Path("/app/app/scripts/serve.sh")
text = path.read_text()

old_https = """https_on() {
  local ip; ip=$(hostname -I | awk '{print $1}')
  mkdir -p .certs
  [ -f .certs/cert.pem ] || openssl req -x509 -newkey rsa:2048 -nodes -days 3650 \\
    -keyout .certs/key.pem -out .certs/cert.pem -subj "/CN=minicpmo-web" \\
    -addext "subjectAltName=IP:$ip,IP:127.0.0.1,DNS:localhost" 2>/dev/null
  export PLAYGROUND_HTTPS_CERT=$PWD/.certs/cert.pem PLAYGROUND_HTTPS_KEY=$PWD/.certs/key.pem
}"""

new_https = """https_on() {
  local ip; ip=$(hostname -I | awk '{print $1}')
  local san="IP:$ip,IP:127.0.0.1,DNS:localhost"
  if [ -n "${PUBLIC_SAN:-}" ]; then san="$san,${PUBLIC_SAN}"; fi
  mkdir -p .certs
  [ -f .certs/cert.pem ] || openssl req -x509 -newkey rsa:2048 -nodes -days 3650 \\
    -keyout .certs/key.pem -out .certs/cert.pem -subj "/CN=minicpmo-web" \\
    -addext "subjectAltName=$san" 2>/dev/null
  export PLAYGROUND_HTTPS_CERT=$PWD/.certs/cert.pem PLAYGROUND_HTTPS_KEY=$PWD/.certs/key.pem
}"""

if old_https not in text:
    raise SystemExit("serve.sh: https_on() block not found")
text = text.replace(old_https, new_https, 1)

old_local = '  local) HOST=127.0.0.1; echo "本机访问: http://127.0.0.1:$PORT" ;;'
new_local = '  local) HOST=${SERVE_HOST:-127.0.0.1}; echo "本机访问: http://127.0.0.1:$PORT" ;;'

if old_local not in text:
    raise SystemExit("serve.sh: local mode block not found")
text = text.replace(old_local, new_local, 1)

path.write_text(text)
print("patched", path)
