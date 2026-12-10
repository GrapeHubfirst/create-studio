"""Local job worker for the Google (Gemini/Flow) provider: runs gaia's image and video
scripts one job at a time on the signed-in Camoufox profile, and serves the results.

  POST /jobs {kind: image|video, prompt, refs: [paths], image: path}  -> {id}
  GET  /jobs/<id>  -> {state: queued|running|success|failed, files: [urls], error}
  GET  /files/<name>, GET /health
"""
import asyncio
import json
import os
import queue
import sys
import threading
import time
import traceback
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

GAIA = Path(__file__).resolve().parents[2] / "vendor" / "gaia"
PORT = int(os.environ.get("FLOW_WORKER_PORT", "8797"))
HEADLESS = os.environ.get("FLOW_HEADLESS") == "1"
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.stderr.reconfigure(encoding="utf-8", errors="replace")
sys.path.insert(0, str(GAIA))
os.chdir(GAIA)

import gemini_image_gen  # noqa: E402
import gemini_video_gen  # noqa: E402

OUTPUT = GAIA / "output"
# The session lives in gaia's persistent Camoufox profile; never read another browser's cookies.
for mod in (gemini_image_gen, gemini_video_gen):
    mod.load_cookies = lambda _profile: (Path("camoufox-session"), [])

jobs = {}
todo = queue.Queue()


def signed_in():
    return (GAIA / ".camoufox_profile").is_dir()


def run_job(job):
    if not signed_in():
        raise RuntimeError("Google is not signed in: run vendor/gaia login_camoufox.py first")
    OUTPUT.mkdir(exist_ok=True)
    before = {p.name for p in OUTPUT.iterdir()}
    argv = ["--prompt", job["prompt"]]
    if HEADLESS:
        argv.append("--headless")
    if job["kind"] == "image":
        for r in job.get("refs") or []:
            argv += ["--ref", r]
        mod = gemini_image_gen
    else:
        if job.get("image"):
            argv += ["--image", job["image"]]
        argv.append("--video-tool")
        mod = gemini_video_gen
    code = asyncio.run(mod.run(mod.parse_args(argv)))
    new = sorted(p.name for p in OUTPUT.iterdir() if p.name not in before)
    if code != 0 or not new:
        raise RuntimeError(f"Google returned no {job['kind']} (gaia exit {code})")
    return new


def loop():
    while True:
        jid = todo.get()
        job = jobs[jid]
        job["state"] = "running"
        try:
            job["files"] = run_job(job)
            job["state"] = "success"
        except Exception as e:  # noqa: BLE001
            traceback.print_exc()
            job["state"], job["error"] = "failed", str(e)[:400]
        job["finished_at"] = time.time()


class Handler(BaseHTTPRequestHandler):
    def send(self, code, body, ctype="application/json"):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/health":
            return self.send(200, {"ok": True, "signed_in": signed_in(), "queued": todo.qsize()})
        if self.path.startswith("/jobs/"):
            job = jobs.get(self.path[6:])
            if not job:
                return self.send(404, {"error": "no such job"})
            out = {k: job.get(k) for k in ("state", "error", "kind")}
            out["files"] = [f"http://127.0.0.1:{PORT}/files/{n}" for n in job.get("files") or []]
            return self.send(200, out)
        if self.path.startswith("/files/"):
            p = (OUTPUT / Path(self.path[7:]).name)
            if not p.is_file():
                return self.send(404, {"error": "no such file"})
            ctype = "video/mp4" if p.suffix == ".mp4" else "image/png"
            return self.send(200, p.read_bytes(), ctype)
        self.send(404, {"error": "not found"})

    def do_POST(self):
        if self.path != "/jobs":
            return self.send(404, {"error": "not found"})
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
        if body.get("kind") not in ("image", "video") or not str(body.get("prompt") or "").strip():
            return self.send(400, {"error": "kind and prompt are required"})
        jid = uuid.uuid4().hex
        jobs[jid] = {"kind": body["kind"], "prompt": body["prompt"], "refs": body.get("refs") or [],
                     "image": body.get("image"), "state": "queued", "created_at": time.time()}
        todo.put(jid)
        self.send(200, {"id": jid})

    def log_message(self, *_):
        pass


if __name__ == "__main__":
    threading.Thread(target=loop, daemon=True).start()
    print(f"flow worker on 127.0.0.1:{PORT} (signed in: {signed_in()})", flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
