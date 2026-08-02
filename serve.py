#!/usr/bin/env python3
"""Serve AI Space Dashboard locally without any dependency."""

from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import argparse
import os


class NoCacheHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()


def main():
    parser = argparse.ArgumentParser(description="Run AI Space Dashboard locally")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8787)
    args = parser.parse_args()
    os.chdir(Path(__file__).resolve().parent)
    print(f"AI Space Dashboard: http://{args.host}:{args.port}")
    ThreadingHTTPServer((args.host, args.port), NoCacheHandler).serve_forever()


if __name__ == "__main__":
    main()
