"""Extract local Python import dependencies without running project code."""

from __future__ import annotations

import ast
import sys
from dataclasses import dataclass
from pathlib import PurePosixPath

from references import index_tree


_ModuleName = tuple[str, ...]


@dataclass(frozen=True)
class _Module:
    path: str
    is_package: bool


_ModuleIndex = dict[_ModuleName, _Module]


def _index_modules(
    paths: dict[str, tuple[str, ...]], root: tuple[str, ...]
) -> _ModuleIndex:
    modules: _ModuleIndex = {}
    for path, parts in paths.items():
        if parts[: len(root)] != root or len(parts) <= len(root):
            continue

        relative = parts[len(root) :]
        is_package = relative[-1] == "__init__.py"
        name = relative[:-1]
        if not is_package:
            name += (relative[-1][:-3],)

        # Within one import root, an initialized package takes precedence
        # over a module file with the same name.
        if name not in modules or is_package:
            modules[name] = _Module(path, is_package)
    return modules


def _resolve_module(
    name: _ModuleName, indexes: tuple[_ModuleIndex, ...]
) -> tuple[_Module | None, tuple[str, ...]]:
    if not name:
        return indexes[0].get(name), ()

    for length in range(1, len(name) + 1):
        prefix = name[:length]
        matches = [index for index in indexes if prefix in index]
        candidates = {index[prefix] for index in matches}
        if len(candidates) > 1:
            return None, tuple(sorted(module.path for module in candidates))
        if not candidates:
            # A namespace package can supply an importable child without its
            # own __init__.py, so continue looking for a concrete module.
            continue

        module = candidates.pop()
        if length == len(name):
            return module, ()
        if not module.is_package:
            return None, ()

        # An initialized package supplies the search path for its children.
        indexes = tuple(matches)

    return None, ()


def analyze_files(
    files: dict[str, str], *, inspection: dict | None = None,
) -> tuple[list[str], list[dict], list[str]]:
    """Return Python file paths, directed local import edges, and warnings.

    Paths are relative to the repository and use ``/`` separators. Both the
    repository root and a conventional ``src/`` directory without an
    ``__init__.py`` are considered for absolute imports. Relative imports in
    such a ``src/`` directory use ``src/`` as their import root.

    Each edge targets the concrete module named by the import, or the base
    module for a ``from`` import of a symbol. Implicit execution of ancestor
    ``__init__.py`` files does not create edges. Self-imports and imports with
    no concrete local target are omitted. Each line number identifies the
    start of an import statement, including multiline statements.
    """
    nodes = sorted(path for path in files if path.endswith(".py"))
    path_parts = {path: PurePosixPath(path).parts for path in nodes}
    repo_index = _index_modules(path_parts, ())
    src_root = ("src",)
    src_index = (
        {}
        if ("src", "__init__.py") in path_parts.values()
        else _index_modules(path_parts, src_root)
    )
    absolute_indexes = (repo_index, src_index) if src_index else (repo_index,)

    edges: dict[tuple[str, str], set[int]] = {}
    warnings: set[tuple[str, int, str]] = set()

    for path, parts in path_parts.items():
        try:
            tree = ast.parse(files[path], filename=path)
        except SyntaxError as error:
            warnings.add((path, error.lineno or 0, f"无法解析 Python 源码（{error.msg}）"))
            continue
        except (ValueError, RecursionError) as error:
            warnings.add((path, 0, f"无法解析 Python 源码（{error}）"))
            continue

        relative_index = repo_index
        package = parts[:-1]
        if src_index and parts[:1] == src_root:
            relative_index = src_index
            package = parts[1:-1]

        resolved = {}
        for statement in ast.walk(tree):
            if isinstance(statement, ast.Import):
                names = [tuple(alias.name.split(".")) for alias in statement.names]
                indexes = absolute_indexes
                fallback = None
            elif isinstance(statement, ast.ImportFrom):
                base = tuple(statement.module.split(".")) if statement.module else ()
                indexes = absolute_indexes
                if statement.level:
                    package_depth = len(package) + int(() in relative_index)
                    if statement.level > package_depth:
                        warnings.add((path, statement.lineno, "相对导入超出可识别的包范围"))
                        continue
                    base = package[: len(package) - statement.level + 1] + base
                    indexes = (relative_index,)

                if not statement.level and base and base[0] in sys.builtin_module_names:
                    continue

                fallback, ambiguous = _resolve_module(base, indexes)
                if ambiguous:
                    warnings.add((path, statement.lineno, _ambiguous_import(base, ambiguous)))
                    continue
                if fallback is not None and not fallback.is_package:
                    names = [base] * len(statement.names)
                else:
                    names = [
                        base if alias.name == "*" else base + (alias.name,)
                        for alias in statement.names
                    ]
            else:
                continue

            for alias, name in zip(statement.names, names):
                if isinstance(statement, ast.Import) and name[0] in sys.builtin_module_names:
                    continue
                target, ambiguous = _resolve_module(name, indexes)
                if ambiguous:
                    warnings.add((path, statement.lineno, _ambiguous_import(name, ambiguous)))
                    continue
                is_module = isinstance(statement, ast.Import) or (target is not None and name != base)
                target = target or fallback
                if target is not None:
                    resolved[alias] = (target.path, is_module)
                if target is not None and target.path != path:
                    edges.setdefault((path, target.path), set()).add(statement.lineno)

        if inspection is not None:
            try:
                inspection[path] = index_tree(tree, resolved)
            except RecursionError:
                warnings.add((path, 0, "语法嵌套过深，仅提供原文和导入位置。"))

    edge_records = [
        {"source": source, "target": target, "lines": sorted(lines)}
        for (source, target), lines in sorted(edges.items())
    ]
    warning_records = [
        f"{path}:{line} · {message}" if line else f"{path} · {message}"
        for path, line, message in sorted(warnings)
    ]
    return nodes, edge_records, warning_records


def _ambiguous_import(name: _ModuleName, candidates: tuple[str, ...]) -> str:
    return f"导入 {'.'.join(name)} 对应多个本地模块（{'、'.join(candidates)}）"
