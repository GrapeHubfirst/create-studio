"""Local HTTP bridge for MakeShot.ai image generation using Luxury Tools' session.

  GET  /health
  POST /jobs    { endpoint, payload, refFiles } -> { id, batch_uid }
  GET  /jobs/<id> -> { state: running|success|failed, files: [urls], uids: [str], error }
  POST /cleanup { id, uids } -> { deleted: [uids], failed: [...] }
"""
import importlib.util
import json
import mimetypes
import os
import sys
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import requests
from camoufox.sync_api import Camoufox

PORT = int(os.environ.get("MAKESHOT_WORKER_PORT", "8798"))
PROXY_URL = os.environ.get("MAKESHOT_PROXY", "http://127.0.0.1:3458")
PROXIES = {"http": PROXY_URL, "https": PROXY_URL} if PROXY_URL else None
LUX_MCP_PATH = Path(r"C:\Users\YOUR_USER\dev\mcp-data\mcp-hub\luxary-tools-mcp.py")
COOKIE_JAR_PATH = Path(r"C:\Users\YOUR_USER\Downloads\luxary-cookies\cookie-jar\makeshot.ai.json")
BASE_URL = "https://makeshot.ai"
TURNSTILE_SITEKEY = "0x4AAAAAAA0cPwIqbglbe1xm"
UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36"
)
TURNSTILE_HTML = (
    "<!doctype html><html><head>"
    "<script src=\"https://challenges.cloudflare.com/turnstile/v0/api.js\" async defer></script>"
    "</head><body>"
    f"<div class=\"cf-turnstile\" data-sitekey=\"{TURNSTILE_SITEKEY}\" data-callback=\"onTs\"></div>"
    "<script>window._tok=\"\";window.onTs=function(t){window._tok=t;};</script>"
    "</body></html>"
)

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.stderr.reconfigure(encoding="utf-8", errors="replace")

_lock = threading.Lock()
_ts_lock = threading.Lock()
_lux_mod = None
_session_cache = {
    "cookie_hdr": "",
    "user_id": "",
    "fingerprint": uuid.uuid4().hex,
    "is_unlimited": False,
    "credits": None,
    "at": 0.0,
}
_ts_cache = {"token": "", "at": 0.0}
jobs = {}


def _load_lux():
    global _lux_mod
    if _lux_mod is None and LUX_MCP_PATH.is_file():
        spec = importlib.util.spec_from_file_location("luxary_tools_mcp", str(LUX_MCP_PATH))
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        _lux_mod = mod
    return _lux_mod


def _read_cookie_header():
    mod = _load_lux()
    if mod is not None:
        found = mod._find_record("makeshot.ai")
        if found and found[1]:
            cks = mod.parse_cookies(found[1].get("cookies"))
            if cks:
                return "; ".join(f"{c['name']}={c['value']}" for c in cks if c.get("name"))
    if COOKIE_JAR_PATH.is_file():
        data = json.loads(COOKIE_JAR_PATH.read_text(encoding="utf-8"))
        raw = data.get("cookies") if isinstance(data, dict) else data
        if isinstance(raw, list):
            return "; ".join(f"{c['name']}={c['value']}" for c in raw if isinstance(c, dict) and c.get("name"))
    return ""


def _pull_fresh_cookies():
    mod = _load_lux()
    if mod is not None:
        try:
            mod.luxary_pull_and_save("https://makeshot.ai")
        except Exception as exc:
            print(f"[makeshot] pull_and_save failed: {exc}", flush=True)
    return _read_cookie_header()


def _solve_turnstile(force=False):
    with _ts_lock:
        now = time.time()
        if not force and _ts_cache["token"] and now - _ts_cache["at"] < 1500:
            return _ts_cache["token"]
        tok = ""
        with Camoufox(headless=True) as browser:
            page = browser.new_page()
            page.route(
                f"{BASE_URL}/_turnstile_helper",
                lambda route: route.fulfill(status=200, content_type="text/html", body=TURNSTILE_HTML),
            )
            page.goto(f"{BASE_URL}/_turnstile_helper", wait_until="domcontentloaded")
            for _ in range(35):
                time.sleep(0.4)
                tok = page.evaluate(
                    "window._tok || (document.querySelector('[name=cf-turnstile-response]')?.value || '')"
                )
                if tok:
                    break
            if not tok:
                for fr in page.frames:
                    if "challenges.cloudflare.com" in fr.url:
                        box = fr.locator("body").bounding_box()
                        if box:
                            page.mouse.click(box["x"] + 28, box["y"] + box["height"] / 2)
                for _ in range(20):
                    time.sleep(0.4)
                    tok = page.evaluate(
                        "window._tok || (document.querySelector('[name=cf-turnstile-response]')?.value || '')"
                    )
                    if tok:
                        break
        if not tok:
            raise RuntimeError("Could not solve MakeShot Cloudflare Turnstile challenge")
        _ts_cache.update({"token": tok, "at": time.time()})
        return tok


def _headers(sess, extra=None, cf_token=""):
    h = {
        "Cookie": sess["cookie_hdr"],
        "User-Agent": UA,
        "Origin": BASE_URL,
        "Referer": f"{BASE_URL}/image/",
        "Accept": "application/json",
        "Client-Fingerprint": sess["fingerprint"],
    }
    if sess.get("user_id"):
        h["Client-User-Id"] = sess["user_id"]
    if cf_token:
        h["CF-Client-Token"] = cf_token
    if extra:
        h.update(extra)
    return h


def _ensure_session(force=False):
    with _lock:
        now = time.time()
        if (
            not force
            and _session_cache["cookie_hdr"]
            and _session_cache["user_id"]
            and now - _session_cache["at"] < 600
        ):
            return dict(_session_cache)

        cookie_hdr = _pull_fresh_cookies() if force else _read_cookie_header()
        if not cookie_hdr:
            cookie_hdr = _pull_fresh_cookies()
        if not cookie_hdr:
            raise RuntimeError("No makeshot.ai cookies in Luxury Tools")

        tmp_sess = {"cookie_hdr": cookie_hdr, "fingerprint": _session_cache["fingerprint"], "user_id": ""}
        r = requests.get(
            f"{BASE_URL}/api/auth/session/",
            headers=_headers(tmp_sess),
            proxies=PROXIES,
            timeout=25,
        )
        if r.status_code == 401 or not (r.json() or {}).get("user"):
            cookie_hdr = _pull_fresh_cookies()
            tmp_sess["cookie_hdr"] = cookie_hdr
            r = requests.get(
                f"{BASE_URL}/api/auth/session/",
                headers=_headers(tmp_sess),
                proxies=PROXIES,
                timeout=25,
            )
        sess = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
        user = sess.get("user") or {}
        uid = user.get("user_id") or ""
        if not uid:
            raise RuntimeError(f"makeshot.ai session not signed in (status {r.status_code})")

        tmp_sess["user_id"] = uid
        sub_r = requests.get(
            f"{BASE_URL}/api/pay/check-subscribe/",
            headers=_headers(tmp_sess),
            proxies=PROXIES,
            timeout=25,
        )
        sub = sub_r.json() if sub_r.ok else {}
        _session_cache.update({
            "cookie_hdr": cookie_hdr,
            "user_id": uid,
            "is_unlimited": bool(sub.get("is_unlimited")),
            "credits": user.get("credits"),
            "at": now,
        })
        return dict(_session_cache)


def _api_post(path, body, with_turnstile=False):
    if not path.startswith("/"):
        path = "/" + path
    if not path.endswith("/"):
        path = path + "/"
    sess = _ensure_session(force=False)
    cf_tok = _solve_turnstile(force=False) if with_turnstile else ""

    def _do():
        return requests.post(
            f"{BASE_URL}{path}",
            headers=_headers(sess, {"Content-Type": "application/json"}, cf_token=cf_tok),
            json=body,
            proxies=PROXIES,
            timeout=45,
        )

    r = _do()
    if r.status_code == 401:
        sess = _ensure_session(force=True)
        r = _do()
    if r.status_code == 461 and with_turnstile:
        cf_tok = _solve_turnstile(force=True)
        r = _do()

    try:
        j = r.json()
    except Exception:
        j = {"raw": r.text[:400]}
    return r.status_code, j, sess


def _upload_ref_image(file_path):
    p = Path(file_path)
    if not p.is_file():
        raise RuntimeError(f"Reference image missing: {file_path}")
    ext = p.suffix.lstrip(".").lower() or "png"
    if ext == "jpeg":
        ext = "jpg"
    mime = mimetypes.guess_type(str(p))[0] or ("image/jpeg" if ext == "jpg" else f"image/{ext}")
    sess = _ensure_session(force=False)
    pre = requests.get(
        f"{BASE_URL}/api/upload/generatePresignedUrl/?fileExtension={ext}",
        headers=_headers(sess),
        proxies=PROXIES,
        timeout=25,
    )
    if pre.status_code == 401:
        sess = _ensure_session(force=True)
        pre = requests.get(
            f"{BASE_URL}/api/upload/generatePresignedUrl/?fileExtension={ext}",
            headers=_headers(sess),
            proxies=PROXIES,
            timeout=25,
        )
    pj = pre.json()
    presigned = pj.get("presignedUrl")
    obj_url = pj.get("objectUrl")
    if not presigned or not obj_url:
        raise RuntimeError(f"MakeShot presigned URL failed: {pj}")
    raw = p.read_bytes()
    put_r = requests.put(presigned, data=raw, headers={"Content-Type": mime}, timeout=45)
    if not put_r.ok:
        put_r = requests.put(presigned, data=raw, headers={"Content-Type": mime}, proxies=PROXIES, timeout=45)
    if not put_r.ok:
        raise RuntimeError(f"MakeShot R2 upload failed ({put_r.status_code})")
    code, saved, _ = _api_post("/api/materials/image/saveUploadByUser/", {"image_url": obj_url})
    if code >= 400 or not saved.get("uid"):
        raise RuntimeError(f"MakeShot saveUploadByUser failed ({code}): {saved}")
    return obj_url, saved["uid"]


def _create_job(body):
    endpoint = str(body.get("endpoint") or "").strip()
    if not endpoint.startswith("/api/generate/v1/"):
        raise RuntimeError(f"Invalid MakeShot endpoint: {endpoint}")
    sess = _ensure_session(force=False)
    payload = dict(body.get("payload") or {})
    ref_files = body.get("refFiles") or []
    ref_uids = []
    if ref_files:
        urls = []
        for rf in ref_files:
            u, uid = _upload_ref_image(rf)
            urls.append(u)
            ref_uids.append(uid)
        payload["filesUrl"] = urls
        payload["imageUids"] = ref_uids

    payload["inputType"] = "image" if ref_files else "text"
    payload["user_id"] = sess["user_id"]
    payload["fingerprint"] = sess["fingerprint"]
    payload["is_public"] = False

    code, resp, sess = _api_post(endpoint, payload, with_turnstile=True)
    # Respect MakeShot's 20s per-account task cooldown automatically once.
    if code == 200 and resp.get("code") == 604:
        wait_s = min(int(((resp.get("data") or {}).get("waitSeconds")) or 20) + 1, 30)
        time.sleep(wait_s)
        code, resp, sess = _api_post(endpoint, payload, with_turnstile=True)

    if code >= 400:
        msg = resp.get("message") or resp.get("error") or resp.get("raw") or f"HTTP {code}"
        raise RuntimeError(f"MakeShot submit refused ({code}): {msg}")
    st = resp.get("status")
    rcode = resp.get("code")
    if (st not in (None, 0, 200)) or (rcode not in (None, 0, 200)):
        raise RuntimeError(f"MakeShot submit error ({rcode or st}): {resp.get('message') or resp}")

    data = resp.get("data")
    entries = data if isinstance(data, list) else [data] if isinstance(data, dict) else []
    batch_uid = resp.get("batch_uid") or ""
    init_uids = []
    for item in entries:
        if not isinstance(item, dict):
            continue
        if item.get("code") not in (None, 0, 200):
            raise RuntimeError(f"MakeShot task item error ({item.get('code')}): {item.get('message') or item}")
        inner = item.get("data") if isinstance(item.get("data"), dict) else item
        if not batch_uid and isinstance(inner, dict):
            batch_uid = inner.get("batch_uid") or ""
        if isinstance(inner, dict) and inner.get("uid"):
            init_uids.append(inner["uid"])
    if not batch_uid:
        batch_uid = resp.get("uid") or ""
    if not batch_uid:
        raise RuntimeError(f"MakeShot returned no batch_uid: {resp}")

    jid = uuid.uuid4().hex
    jobs[jid] = {
        "id": jid,
        "batch_uid": batch_uid,
        "user_id": sess["user_id"],
        "uids": init_uids,
        "ref_uids": ref_uids,
        "state": "running",
        "created_at": time.time(),
    }
    return {"id": jid, "batch_uid": batch_uid}


def _extract_batch_from_resp(resp, batch_uid):
    rows = resp.get("data") if isinstance(resp, dict) else None
    if not isinstance(rows, list):
        return None
    for row in rows:
        if isinstance(row, dict) and row.get("batch_uid") == batch_uid:
            return row
    return rows[0] if len(rows) == 1 and isinstance(rows[0], dict) else None


def _poll_job(jid):
    job = jobs.get(jid)
    if not job:
        return 404, {"error": "no such job"}
    batch_uid = job["batch_uid"]

    code, resp, _ = _api_post("/api/materials/image/getBatchImagesByUids/", {"batch_uids": [batch_uid]})
    row = _extract_batch_from_resp(resp, batch_uid) if code == 200 else None
    if not row:
        code2, resp2, _ = _api_post("/api/materials/image/getBatchImagesByUser/", {"current_page": 1, "page_size": 25})
        if code2 == 200:
            row = _extract_batch_from_resp(resp2, batch_uid)
    if not row:
        return 200, {"state": "running", "files": [], "uids": []}

    imgs = row.get("images") or []
    uids = [im.get("uid") for im in imgs if isinstance(im, dict) and im.get("uid")]
    if uids:
        job["uids"] = uids

    if not imgs or any(im.get("status") == 0 for im in imgs if isinstance(im, dict)):
        return 200, {"state": "running", "files": [], "uids": uids}

    urls = []
    for im in imgs:
        if not isinstance(im, dict):
            continue
        if im.get("status") == 9:
            continue
        rd = im.get("result_data") if isinstance(im.get("result_data"), dict) else {}
        u = (
            rd.get("image_url")
            or ((rd.get("image_urls") or [None])[0] if isinstance(rd.get("image_urls"), list) else None)
            or im.get("image_url")
            or im.get("url")
        )
        if u:
            urls.append(u)

    if not urls:
        job["state"] = "failed"
        return 200, {"state": "failed", "error": "MakeShot generation failed", "uids": uids}

    job["state"] = "success"
    job["files"] = urls
    return 200, {"state": "success", "files": urls, "uids": uids}


def _cleanup_job(body):
    jid = body.get("id")
    job = jobs.get(jid) if jid else None
    target_uids = list(dict.fromkeys([
        *(body.get("uids") or []),
        *((job or {}).get("uids") or []),
        *((job or {}).get("ref_uids") or []),
    ]))
    if not target_uids:
        return {"deleted": [], "failed": []}
    sess = _ensure_session(force=False)
    user_id = (job or {}).get("user_id") or sess["user_id"]
    deleted = []
    failed = []
    for uid in target_uids:
        try:
            code, resp, _ = _api_post("/api/materials/image/deleteImageByUid/", {"uid": uid, "user_id": user_id})
            if code == 200 and resp.get("status") in (None, 0, 200):
                deleted.append(uid)
            else:
                failed.append({"uid": uid, "code": code, "resp": resp})
        except Exception as exc:
            failed.append({"uid": uid, "error": str(exc)})
    return {"deleted": deleted, "failed": failed}


class Handler(BaseHTTPRequestHandler):
    def send(self, code, body):
        data = json.dumps(body).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/health":
            try:
                sess = _ensure_session(force=False)
                return self.send(200, {
                    "ok": True,
                    "signed_in": True,
                    "is_unlimited": sess["is_unlimited"],
                    "user_id": sess["user_id"],
                    "credits": sess["credits"],
                })
            except Exception as exc:
                return self.send(200, {"ok": True, "signed_in": False, "error": str(exc)})
        if self.path.startswith("/jobs/"):
            code, out = _poll_job(self.path[6:])
            return self.send(code, out)
        return self.send(404, {"error": "not found"})

    def do_POST(self):
        raw = self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}"
        try:
            body = json.loads(raw)
        except Exception:
            return self.send(400, {"error": "invalid json"})
        if self.path == "/jobs":
            try:
                return self.send(200, _create_job(body))
            except Exception as exc:
                return self.send(502, {"error": str(exc)})
        if self.path == "/cleanup":
            try:
                return self.send(200, _cleanup_job(body))
            except Exception as exc:
                return self.send(502, {"error": str(exc)})
        return self.send(404, {"error": "not found"})

    def log_message(self, *_):
        pass


if __name__ == "__main__":
    def _warm():
        try:
            _ensure_session(force=False)
            _solve_turnstile(force=False)
            print("makeshot turnstile prewarmed", flush=True)
        except Exception as exc:
            print(f"makeshot prewarm note: {exc}", flush=True)

    threading.Thread(target=_warm, daemon=True).start()
    print(f"makeshot worker on 127.0.0.1:{PORT}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
