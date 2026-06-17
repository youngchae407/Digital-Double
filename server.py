#!/usr/bin/env python3
"""
Digital Double Dev Server
- Serves static files from current directory on port 8080
- Proxies /api/* requests to Ollama (localhost:11434) to avoid CORS issues
- Sanitizes Korean text artifacts in model responses
"""
import http.server
import urllib.request
import urllib.error
import json
import re
import os

PORT = 8080
OLLAMA_BASE = "http://localhost:11434"


def sanitize_korean(text: str) -> str:
    """
    Remove Korean text generation artifacts — but ONLY genuine errors.
    Valid Korean repeated syllables (스스로, 점점, 때때로, 서서히, 각각…) must NOT be touched.
    """
    if not isinstance(text, str):
        return text

    # 1. Only catch repetitions of 3+ char Korean sequences
    #    Single/double syllable repeats (스스, 점점) are valid Korean — leave them alone.
    text = re.sub(r'([\uAC00-\uD7A3]{3,})\1+', r'\1', text)

    # 2. Long words (5+ chars) repeated with a space — obvious LLM loop artifacts
    #    e.g. "시뮬레이션 시뮬레이션" → "시뮬레이션"
    text = re.sub(r'([\uAC00-\uD7A3]{5,})( +)\1(?=[ \.,\n\r]|$)', r'\1', text)

    # 3. Strip Unicode Private Use Area / control chars that show as garbage boxes
    text = re.sub(r'[\uE000-\uF8FF\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]', '', text)

    # 4. Collapse excessive punctuation (4+ dots, 3+ ! or ?)
    text = re.sub(r'\.{4,}', '…', text)
    text = re.sub(r'[!！]{3,}', '!!', text)
    text = re.sub(r'[?？]{3,}', '??', text)

    return text



def sanitize_response(data: bytes) -> bytes:
    """Parse Ollama JSON response, sanitize message.content, and re-serialize."""
    try:
        obj = json.loads(data)
        content = obj.get("message", {}).get("content", "")
        if content:
            obj["message"]["content"] = sanitize_korean(content)
        return json.dumps(obj, ensure_ascii=False).encode("utf-8")
    except Exception:
        # If JSON parsing fails for any reason, return original data unchanged
        return data


class ProxyHandler(http.server.SimpleHTTPRequestHandler):
    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_POST(self):
        if self.path.startswith("/api/"):
            target = OLLAMA_BASE + self.path
            length = int(self.headers.get("Content-Length", 0))
            body = self.rfile.read(length)
            try:
                req = urllib.request.Request(
                    target, data=body,
                    headers={"Content-Type": "application/json"},
                    method="POST"
                )
                with urllib.request.urlopen(req, timeout=120) as resp:
                    raw_data = resp.read()

                # Sanitize Korean text artifacts before forwarding to the browser
                clean_data = sanitize_response(raw_data)

                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Access-Control-Allow-Origin", "*")
                self.end_headers()
                self.wfile.write(clean_data)
            except Exception as e:
                self.send_response(502)
                self.send_header("Content-Type", "application/json")
                self.send_header("Access-Control-Allow-Origin", "*")
                self.end_headers()
                self.wfile.write(json.dumps({"error": str(e)}).encode())
        else:
            self.send_response(405)
            self.end_headers()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def log_message(self, fmt, *args):
        super().log_message(fmt, *args)


if __name__ == "__main__":
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    server = http.server.ThreadingHTTPServer(("", PORT), ProxyHandler)
    print(f"✓ Digital Double 서버 시작: http://localhost:{PORT}")
    print(f"✓ Ollama 프록시: /api/* → {OLLAMA_BASE}/api/*")
    print(f"✓ 한국어 텍스트 정제 활성화 (반복 음절·단어 제거)")
    print(f"  게임 주소: http://localhost:{PORT}/v1/index.html")
    print("  (종료: Ctrl+C)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n서버 종료")
