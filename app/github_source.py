"""Read Python source files from a public GitHub repository at one immutable revision."""

import gzip
import io
import json
import re
import tarfile
import time
import tokenize
import zlib
from http.client import HTTPException
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


MIB = 1024 * 1024
MAX_DOWNLOAD = 16 * MIB
MAX_INFLATED = 64 * MIB
MAX_ENTRIES = 20_000
MAX_PYTHON_FILES = 2_000
MAX_FILE = 2 * MIB
MAX_SOURCE = 8 * MIB
REPO_PATH = r"[A-Za-z0-9_-]{1,100}/[A-Za-z0-9_.-]{1,100}"
SHA = r"[0-9a-f]{40}"


class _GitHubRedirect(HTTPRedirectHandler):
    """Allow GitHub repository renames while staying on the original HTTPS host."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        target = urlsplit(newurl)
        if target.scheme != "https" or target.netloc != urlsplit(req.full_url).netloc:
            raise ValueError("GitHub 返回了跨站重定向，无法读取仓库。")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _download(url: str, limit: int, accept: str, limit_message: str) -> bytes:
    request = Request(url, headers={"User-Agent": "course-module-analyzer", "Accept": accept})
    deadline = time.monotonic() + 40
    try:
        with build_opener(_GitHubRedirect()).open(request, timeout=12) as response:
            length = response.headers.get("Content-Length", "")
            if length.isdecimal() and int(length) > limit:
                raise ValueError(limit_message)
            buffer = io.BytesIO()
            while time.monotonic() < deadline:
                block = response.read1(min(64 * 1024, limit + 1 - buffer.tell()))
                if not block:
                    return buffer.getvalue()
                buffer.write(block)
                if buffer.tell() > limit:
                    raise ValueError(limit_message)
            raise ValueError("GitHub 下载超时，请稍后重试。")
    except HTTPError as exc:
        exc.close()
        messages = {
            403: "GitHub 拒绝访问或已达到匿名请求限额，请稍后重试。",
            404: "无法找到公开仓库或对应提交，请检查仓库网址。",
            409: "GitHub 仓库为空或默认分支暂无可读取的提交。",
            429: "GitHub 请求过于频繁，请稍后重试。",
        }
        raise ValueError(messages.get(exc.code, f"GitHub 返回 HTTP {exc.code}，请稍后重试。")) from exc
    except (URLError, OSError, HTTPException) as exc:
        raise ValueError("无法连接 GitHub，请检查网络、代理设置或稍后重试。") from exc


def _read_sources(compressed: bytes) -> dict[str, str]:
    with gzip.GzipFile(fileobj=io.BytesIO(compressed)) as zipped:
        unpacked = zipped.read(MAX_INFLATED + 1)
    if len(unpacked) > MAX_INFLATED:
        raise ValueError(f"仓库解压后超过 {MAX_INFLATED // MIB} MiB，请选择较小的仓库。")

    files = {}
    total = 0
    archive_root = None
    with tarfile.open(fileobj=io.BytesIO(unpacked), mode="r:") as archive:
        for entry_count, entry in enumerate(archive, 1):
            if entry_count > MAX_ENTRIES:
                raise ValueError(f"仓库条目数超过 {MAX_ENTRIES}，请选择较小的仓库。")
            parts = entry.name.split("/")
            if any(part in {"", ".", ".."} for part in parts):
                raise ValueError("仓库压缩包包含无效路径。")
            if archive_root is None:
                archive_root = parts[0]
            if parts[0] != archive_root:
                raise ValueError("仓库压缩包包含多个根目录。")
            if not entry.name.endswith(".py") or not entry.isfile() or entry.issparse():
                continue
            path = "/".join(parts[1:])
            if not path or path in files:
                raise ValueError("仓库压缩包包含重复或无效的源码路径。")
            if entry.size > MAX_FILE or entry.size < 0:
                raise ValueError(f"Python 文件 {path} 大小超出单文件 {MAX_FILE // MIB} MiB 的限制。")
            if len(files) >= MAX_PYTHON_FILES or total + entry.size > MAX_SOURCE:
                raise ValueError(
                    f"仓库超过 {MAX_PYTHON_FILES} 个 Python 文件或 {MAX_SOURCE // MIB} MiB 源码限制。"
                )
            with archive.extractfile(entry) as source:
                raw = source.read()
            try:
                encoding, _ = tokenize.detect_encoding(io.BytesIO(raw).readline)
                files[path] = raw.decode(encoding)
            except (UnicodeError, SyntaxError, LookupError) as exc:
                raise ValueError(f"无法按 Python 源文件声明的编码读取 {path}。") from exc
            total += entry.size
    if not files:
        raise ValueError("该提交中没有可分析的常规 .py 源文件。")
    return files


def load_github(url: str, revision: str = "") -> tuple[dict[str, str], str, str]:
    """Read the latest default-branch snapshot, or verify a pinned commit first."""
    if not isinstance(url, str):
        raise ValueError("请输入 GitHub 仓库网址，例如 https://github.com/pallets/click。")
    match = re.fullmatch(rf"(?:https://)?github\.com/({REPO_PATH})/?", url.strip(), re.ASCII)
    if not match:
        raise ValueError("请输入 GitHub 公开仓库的首页网址，例如 https://github.com/pallets/click。")
    repo = match[1].removesuffix(".git")
    if repo.split("/")[1] in {"", ".", ".."}:
        raise ValueError("GitHub 仓库名称无效。")

    if revision and not re.fullmatch(SHA, revision):
        raise ValueError("请使用 40 位完整提交 SHA，或留空读取默认分支。")
    endpoint = f"commits/{revision}" if revision else "commits?per_page=1"
    metadata = _download(
        f"https://api.github.com/repos/{repo}/{endpoint}",
        MIB, "application/vnd.github+json", "GitHub 的提交信息超过 1 MiB。",
    )
    try:
        response = json.loads(metadata)
        commit = response if revision else response[0]
        sha = commit["sha"]
        canonical = re.fullmatch(rf"https://github\.com/({REPO_PATH})/commit/({SHA})", commit["html_url"])
        if not canonical or canonical[2] != sha or (revision and sha != revision):
            raise ValueError
    except (ValueError, IndexError, KeyError, TypeError) as exc:
        raise ValueError("无法从 GitHub 获取默认分支的提交编号。") from exc

    repo = canonical[1]
    compressed = _download(
        f"https://codeload.github.com/{repo}/tar.gz/{sha}",
        MAX_DOWNLOAD, "application/octet-stream", f"仓库下载超过 {MAX_DOWNLOAD // MIB} MiB，请选择较小的仓库。",
    )
    try:
        return _read_sources(compressed), sha, repo
    except (tarfile.TarError, EOFError, OSError, zlib.error) as exc:
        raise ValueError("GitHub 返回的仓库压缩包损坏或不完整。") from exc
