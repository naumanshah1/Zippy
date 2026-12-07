#!/usr/bin/env python3
"""Zippy Delivery — one-command launcher.

Production-style (default):
    python run.py
Builds the React bundle if needed, then serves the API + SPA from FastAPI on
http://127.0.0.1:8000.

Development (Vite HMR + FastAPI reload):
    python run.py --dev
"""
from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import time
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BACKEND = ROOT / "backend"
FRONTEND = ROOT / "frontend"
DIST_INDEX = FRONTEND / "dist" / "index.html"


def _npm() -> str:
    return shutil.which("npm") or ("npm.cmd" if os.name == "nt" else "npm")


def _run(command: list[str], cwd: Path) -> None:
    print(f"› {' '.join(command)}")
    subprocess.run(command, cwd=cwd, check=True)


def ensure_frontend(force: bool = False) -> None:
    if DIST_INDEX.exists() and not force:
        return
    if not (FRONTEND / "node_modules").exists():
        print("Installing frontend dependencies (first run)…")
        _run([_npm(), "install"], FRONTEND)
    print("Building the Zippy frontend bundle…")
    _run([_npm(), "run", "build"], FRONTEND)


def check_python_dependencies() -> None:
    missing = []
    for module, package in [
        ("fastapi", "fastapi"),
        ("uvicorn", "uvicorn[standard]"),
        ("sqlalchemy", "sqlalchemy"),
        ("pandas", "pandas"),
        ("sklearn", "scikit-learn"),
        ("xgboost", "xgboost"),
        ("joblib", "joblib"),
        ("qrcode", "qrcode[pil]"),
        ("PIL", "pillow"),
    ]:
        try:
            __import__(module)
        except Exception:
            missing.append(package)
    if missing:
        print("Missing Python packages:", ", ".join(missing))
        print("Install them with:\n  pip install -r backend/requirements.txt")
        sys.exit(1)


def main() -> None:
    parser = argparse.ArgumentParser(description="Run the Zippy Delivery platform")
    parser.add_argument("--dev", action="store_true", help="Run Vite dev server + FastAPI with reload")
    parser.add_argument("--build", action="store_true", help="Force a fresh frontend build")
    parser.add_argument("--host", default="127.0.0.1", help="Bind host (default 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8000, help="FastAPI port (default 8000)")
    parser.add_argument("--open", action="store_true", help="Open the app in the default browser")
    args = parser.parse_args()

    check_python_dependencies()
    sys.path.insert(0, str(BACKEND))
    os.chdir(BACKEND)

    if args.dev:
        if not (FRONTEND / "node_modules").exists():
            print("Installing frontend dependencies (first run)…")
            _run([_npm(), "install"], FRONTEND)
        if args.port != 8000:
            print("Note: the Vite proxy targets http://127.0.0.1:8000 — dev mode uses port 8000.")
        vite = subprocess.Popen([_npm(), "run", "dev"], cwd=FRONTEND)
        print("\nZippy dev servers:\n  UI  → http://127.0.0.1:5173\n  API → http://127.0.0.1:8000/docs\n")
        try:
            import uvicorn

            if args.open:
                webbrowser.open("http://127.0.0.1:5173")
            uvicorn.run("app.main:app", host="127.0.0.1", port=8000, reload=True, log_level="info")
        finally:
            vite.terminate()
            try:
                vite.wait(timeout=5)
            except subprocess.TimeoutExpired:
                vite.kill()
        return

    ensure_frontend(force=args.build)
    import uvicorn

    url = f"http://{args.host}:{args.port}"
    print(f"\nZippy Delivery is starting:\n  App → {url}\n  API → {url}/docs\n")
    if args.open:
        time.sleep(1.2)
        webbrowser.open(url)
    uvicorn.run("app.main:app", host=args.host, port=args.port, log_level="info")


if __name__ == "__main__":
    main()
