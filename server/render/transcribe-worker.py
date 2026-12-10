# Speech-to-text worker for the clone's Video Editing (what live does on its own servers).
# Loads faster-whisper once, then reads one JSON job per line on stdin: {"id": "...", "path": "..."}
# and writes one JSON line per job on stdout: {"id", "ok", "duration", "words": [[start, end, word], ...]} or an error.
# Runs on the CPU (int8); set CS_WHISPER_MODEL / CS_WHISPER_DEVICE to change the model or try CUDA.
import json, os, sys, traceback

# The GPU is tried first (medium.en: ~3 s for 20 s of speech on an RTX 3050, and it hears the short pauses and the first
# word the CPU model missed); the CPU small.en takes over if CUDA or its libraries are missing.
import glob

for _d in glob.glob(os.path.join(os.path.dirname(sys.executable), '..', 'Lib', 'site-packages', 'nvidia', '*', 'bin')):
    try:
        os.add_dll_directory(os.path.abspath(_d))
    except OSError:
        pass
    os.environ['PATH'] = os.path.abspath(_d) + os.pathsep + os.environ.get('PATH', '')

WANT_MODEL = os.environ.get("CS_WHISPER_MODEL")
WANT_DEVICE = os.environ.get("CS_WHISPER_DEVICE")


def out(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()


try:
    from faster_whisper import WhisperModel
    attempts = [(WANT_MODEL or "medium.en", WANT_DEVICE, "int8_float16")] if WANT_DEVICE == "cuda" else []
    if not WANT_DEVICE:
        attempts = [(WANT_MODEL or "medium.en", "cuda", "int8_float16")]
    attempts.append((WANT_MODEL or "small.en", "cpu", "int8"))
    model, MODEL, DEVICE, last = None, None, None, None
    for m_name, dev, ct in attempts:
        try:
            model = WhisperModel(m_name, device=dev, compute_type=ct)
            # a model that loads on CUDA can still fail on its first real use (missing cuDNN): prove it on a second of silence
            import numpy as np
            list(model.transcribe(np.zeros(16000, dtype="float32"))[0])
            MODEL, DEVICE = m_name, dev
            break
        except Exception as e:
            last, model = e, None
    if model is None:
        raise last
    out({"ready": True, "model": MODEL, "device": DEVICE})
except Exception as e:  # the Node side reports this as "transcripts unavailable"
    out({"ready": False, "error": repr(e)[:400]})
    sys.exit(1)

for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    job = {}
    try:
        job = json.loads(line)
        segments, info = model.transcribe(job["path"], word_timestamps=True, vad_filter=False, beam_size=5)
        words = []
        for s in segments:
            for w in s.words or []:
                words.append([round(float(w.start), 3), round(float(w.end), 3), w.word])
        out({"id": job.get("id"), "ok": True, "duration": round(float(info.duration), 3), "words": words})
    except Exception as e:
        out({"id": job.get("id"), "ok": False, "error": repr(e)[:400], "trace": traceback.format_exc()[-600:]})
