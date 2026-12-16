"""Local GitHub dependency and uniform sparsest-cut explorer."""

import argparse
import base64
import errno
import io
import json
import os
import tokenize
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Timer
from urllib.parse import urlsplit

from dependencies import analyze_files
from github_source import MAX_FILE, MAX_PYTHON_FILES, MAX_SOURCE, load_github
from partition import balanced_groups, connected_components, path_certificate, recommend

ROOT = Path(__file__).resolve().parent
GUIDE = ROOT.parent / "math-guide.html"
DEMO_ROOT = ROOT.parent.parent / "演示仓库"
DEFAULT_DEMO = "pyjson5"
LOCAL_DEMOS = {
    DEFAULT_DEMO: {"repo": "dpranke/pyjson5", "scope": "json5", "largest": False,
                   "focus": "命令行与解析库", "default": True, "compare_file": "__main__.py"},
    "pyyaml": {"repo": "yaml/pyyaml", "scope": "lib/yaml", "largest": False,
               "focus": "穷举与均衡方案对比"},
    "smart_open": {"repo": "piskvorky/smart_open", "scope": "smart_open", "largest": False,
                   "focus": "最小割、最稀疏割与均衡划分", "compare_file": "ftp.py"},
}
ASSETS = {
    "/": ("index.html", "text/html"),
    "/style.css": ("style.css", "text/css"),
    "/app.js": ("app.js", "text/javascript"),
    "/matrix.js": ("matrix.js", "text/javascript"),
    "/reader.js": ("reader.js", "text/javascript"),
    "/workspace.css": ("workspace.css", "text/css"),
    "/vendor/editor.js": ("vendor/editor.js", "text/javascript"),
    "/graph.js": ("graph.js", "text/javascript"),
    "/icons.svg": ("icons.svg", "image/svg+xml"),
    "/guide": (GUIDE, "text/html"),
}


def make_report(nodes, edges, warnings, repo, sha, scope, largest, kind, excerpts):
    prefix = scope.strip().strip("/")
    if prefix:
        if any(part in ("", ".", "..") for part in prefix.split("/")):
            raise ValueError("请填写仓库内的目录，例如 json5。")
        nodes = [node for node in nodes if node.startswith(prefix + "/")]
    if not nodes:
        raise ValueError("所选范围内没有 Python 文件。请核对目录，或留空分析整个项目。")
    in_scope = set(nodes)
    edges = [edge for edge in edges if edge["source"] in in_scope and edge["target"] in in_scope]
    components = connected_components(nodes, edges)
    if largest:
        chosen = components[0]
        nodes = sorted(chosen)
        edges = [edge for edge in edges if edge["source"] in chosen and edge["target"] in chosen]
    result = recommend(nodes, edges)
    group_a = set(result["groups"][0])
    for edge in edges:
        edge["cross"] = (edge["source"] in group_a) != (edge["target"] in group_a)
    edges.sort(key=lambda edge: (not edge["cross"], edge["source"], edge["target"]))
    return {
        "repo": repo, "sha": sha, "scope": prefix, "largest": largest, "kind": kind,
        "scope_count": len(in_scope), "component_count": len(components),
        "files": nodes, "edges": edges, "warnings": warnings, "result": result,
        "balanced": balanced_groups(nodes, edges), "certificate": path_certificate(nodes, edges),
        "excerpts": {path: excerpts[path] for path in nodes if path in excerpts},
    }


def analyze_snapshot(files, repo, sha, scope="", largest=False, kind="github"):
    index = {}
    nodes, edges, warnings = analyze_files(files, inspection=index)
    lines_by_file = {}
    for edge in edges:
        lines_by_file.setdefault(edge["source"], set()).update(edge["lines"])
    excerpts = {}
    for path, numbers in lines_by_file.items():
        lines = files[path].replace("\r\n", "\n").replace("\r", "\n").split("\n")
        excerpts[path] = {i: lines[i-1].strip()[:320] for i in sorted(numbers)}
    report = make_report(nodes, edges, warnings, repo, sha, scope, largest, kind, excerpts)
    # Only the selected files enter this response. No file-reading API or server cache.
    report["inspection"] = {
        path: {"text": files[path], **index.get(path, {"imports": [], "symbols": []})}
        for path in report["files"]
    }
    # A local module outside the selected scope still has uses in the caller.
    # Treat it as external here, without returning its source or creating an edge.
    for source in report["inspection"].values():
        for binding in source["imports"]:
            if binding["target"] not in report["inspection"]:
                binding["target"] = None
    return report


def example_report():
    return demo_report(DEFAULT_DEMO)


def demo_report(name):
    """Analyze a configured local package, never a client-supplied path."""
    if not isinstance(name, str) or name not in LOCAL_DEMOS:
        raise ValueError("请选择列表中的本地演示项目。")
    demo = LOCAL_DEMOS[name]
    scope = demo["scope"]
    root = DEMO_ROOT / name
    package = root / scope
    # Keep the default demo usable if only the CutScope directory is copied.
    if name == DEFAULT_DEMO and not package.is_dir():
        snapshot = json.loads((ROOT / "example.json").read_text(encoding="utf-8"))
        return analyze_snapshot(**snapshot, kind="example")
    if not package.is_dir() or package.resolve() != package:
        raise ValueError(f"找不到本地源码目录 演示仓库/{name}/{scope}。可切换到“本地文件夹”手动导入。")
    files = {}
    total = 0
    for folder, dirs, filenames in os.walk(package, onerror=raise_demo_error):
        base = Path(folder)
        # Skip linked folders, including Windows junctions.
        dirs[:] = [d for d in dirs if d != "__pycache__" and (base / d).resolve() == base / d]
        for filename in sorted(filenames):
            source = base / filename
            if not filename.endswith(".py") or source.resolve() != source or not source.is_file():
                continue
            if len(files) >= MAX_PYTHON_FILES:
                raise ValueError("演示目录下的 Python 文件过多。")
            with source.open("rb") as handle:
                raw = handle.read(MAX_FILE + 1)
            total += len(raw)
            path = source.relative_to(root).as_posix()
            files[path] = decode_source(path, raw, total)
    if not files:
        raise ValueError("演示目录中没有 Python 文件，请检查本地仓库。")
    return analyze_snapshot(files, name, "", scope, demo["largest"], "local")


def raise_demo_error(error):
    raise ValueError("无法读取本地演示目录，请检查文件夹权限。") from error


def decode_source(path, raw, total):
    if len(raw) > MAX_FILE or total > MAX_SOURCE:
        raise ValueError("单个源码文件须在 2 MiB 以内，源码合计须在 8 MiB 以内。")
    try:
        encoding, _ = tokenize.detect_encoding(io.BytesIO(raw).readline)
        return raw.decode(encoding)
    except (UnicodeError, SyntaxError, LookupError) as exc:
        raise ValueError(f"无法识别 {path} 的源文件编码。") from exc


def local_sources(items):
    if not isinstance(items, list) or not 0 < len(items) <= MAX_PYTHON_FILES:
        raise ValueError("请选择含 1 至 2,000 个 Python 文件的项目。")
    files = {}
    total = 0
    for item in items:
        if not isinstance(item, dict):
            raise ValueError("项目文件格式无效。")
        path, encoded = item.get("path"), item.get("data")
        if (not isinstance(path, str) or not path.endswith(".py") or path in files
                or any(part in ("", ".", "..") for part in path.split("/"))
                or not isinstance(encoded, str)):
            raise ValueError("文件路径无效或重复，请重新选择项目。")
        raw = base64.b64decode(encoded, validate=True)
        total += len(raw)
        files[path] = decode_source(path, raw, total)
    return files


def process_request(data):
    if not isinstance(data, dict):
        raise ValueError("请求格式错误。")
    scope = data.get("scope", "")
    largest = data.get("largest") is True
    if not isinstance(scope, str):
        raise ValueError("目录应为文本。")
    kind = data.get("kind", "github")
    if kind == "demo":
        return demo_report(data.get("name"))
    if kind == "local":
        name = data.get("name")
        if not isinstance(name, str) or not name.strip():
            raise ValueError("请选择本地项目文件夹。")
        return analyze_snapshot(local_sources(data.get("files")), name, "", scope, largest, "local")
    url, revision = data.get("url"), data.get("revision", "")
    if kind != "github" or not isinstance(url, str) or not isinstance(revision, str):
        raise ValueError("请填写公开仓库地址。")
    files, sha, repo = load_github(url.strip(), revision.strip().lower())
    return analyze_snapshot(files, repo, sha, scope, largest)


class Handler(BaseHTTPRequestHandler):
    def reply(self, status, body, content_type="application/json"):
        if not isinstance(body, bytes):
            body = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", content_type + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/demos":
            return self.reply(200, LOCAL_DEMOS)
        if path == "/example":
            try:
                return self.reply(200, example_report())
            except (ValueError, OSError, RuntimeError) as exc:
                return self.reply(400, {"error": str(exc)})
        if path in ASSETS:
            filename, mime = ASSETS[path]
            asset = ROOT / filename
            if asset.is_file():
                return self.reply(200, asset.read_bytes(), mime)
        self.reply(404, {"error": "页面不存在。"})

    def do_POST(self):
        if self.path != "/analyze":
            return self.reply(404, {"error": "接口不存在。"})
        if self.headers.get_content_type() != "application/json":
            return self.reply(415, {"error": "请求应为 JSON。"})
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 12 * 1024 * 1024:
                raise ValueError("请求大小超限，请缩小项目范围。")
            result = process_request(json.loads(self.rfile.read(length)))
        except (ValueError, OSError, RuntimeError) as exc:
            return self.reply(400, {"error": str(exc)})
        self.reply(200, result)


def main():
    parser = argparse.ArgumentParser(description="本地 GitHub 模块划分分析器")
    parser.add_argument("--port", type=int, help="本机端口，默认优先使用 8765")
    parser.add_argument("--open", action="store_true", help="启动后打开浏览器")
    args = parser.parse_args()
    # Prefer a stable origin so that browser-local history survives restarts.
    try:
        server = ThreadingHTTPServer(("127.0.0.1", 8765 if args.port is None else args.port), Handler)
    except OSError as exc:
        if args.port is not None or exc.errno != errno.EADDRINUSE:
            raise
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    with server:
        address = f"http://127.0.0.1:{server.server_port}"
        print(f"CutScope 已启动：{address} （Ctrl+C 退出）", flush=True)
        if args.open:
            Timer(0.3, webbrowser.open, args=(address,)).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
