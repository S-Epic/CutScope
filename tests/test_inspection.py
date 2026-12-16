"""Run with python -B -m unittest discover -s tests. No network or installed demos needed."""
import base64
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "app"))
import app
from dependencies import analyze_files


def analyze(files, **options):
    return app.analyze_snapshot(files, "fixture", "", kind="local", **options)


class SourceReviewTests(unittest.TestCase):
    def test_offline_is_self_contained(self):
        with patch.object(app, "DEMO_ROOT", app.ROOT / "missing-demo"):
            report = app.example_report()
        self.assertEqual(report["kind"], "example")
        self.assertEqual(len(report["files"]), 8)
        self.assertEqual(len(report["edges"]), 8)
        self.assertEqual(report["result"]["score"], 1 / 8)
        self.assertEqual(list(map(len, report["result"]["groups"])), [4, 4])
        self.assertEqual(report["certificate"]["denominator"], 12)
        code = report["inspection"]
        self.assertEqual(set(code), set(report["files"]))
        imp = next(i for i in code["json5/tool.py"]["imports"] if i["target"] == "json5/lib.py")
        self.assertEqual(imp["line"], 32)
        self.assertEqual([(u["line"], u["symbol"], u["owner"]) for u in imp["uses"]],
                         [(137, "loads", "main"), (138, "dumps", "main")])
        symbols = {s["name"]: s["line"] for s in code["json5/lib.py"]["symbols"]}
        self.assertEqual((symbols["loads"], symbols["dumps"]), (74, 261))

    def test_alias_multiline_and_async(self):
        files = {
            "src/p/__init__.py": "",
            "src/p/api.py": "async def fetch(): pass\ndef parse(): pass",
            "src/p/main.py": (
                "from .api import (\n    fetch as get,\n    parse,\n)\n"
                "async def f():\n    await get()\n    return parse\n"
            ),
        }
        report = analyze(files)
        self.assertEqual(len(report["edges"]), 1)
        a, b = report["inspection"]["src/p/main.py"]["imports"]
        self.assertEqual((a["line"], a["end"], b["end"]), (1, 4, 4))
        self.assertEqual(a["target"], "src/p/api.py")
        self.assertEqual(a["uses"][0]["symbol"], "fetch")
        self.assertEqual(b["uses"][0]["kind"], "read")
        self.assertEqual(b["uses"][0]["ownerLine"], 5)

    def test_comments_strings_shadowing_and_aliases(self):
        code = ('import lib as service\n'
                's = "service.run()"  # service.run()\n'
                'def f(service): return service.run()\n'
                'def g():\n    service = 0\n    return service.run()\n'
                'values = [service.run() for service in xs]\n'
                'def valid(): return service.run()\n')
        r = analyze({"main.py": code, "lib.py": "def run(): pass"})
        uses = r["inspection"]["main.py"]["imports"][0]["uses"]
        self.assertEqual([(u["symbol"], u["owner"], u["line"]) for u in uses],
                         [("run", "valid", 8)])

    def test_external_and_repeated_imports_do_not_change_graph(self):
        files = {"main.py": "import sys, pkg.lib\nimport pkg.lib\n"
                            "sys.exit(pkg.lib.value())\n",
                 "pkg/lib.py": "def value(): return 0\n"}
        r = analyze(files)
        self.assertEqual(len(r["edges"]), 1)
        self.assertEqual(r["edges"][0]["lines"], [1, 2])
        imports = r["inspection"]["main.py"]["imports"]
        self.assertIsNone(imports[0]["target"])
        self.assertEqual(imports[0]["uses"][0]["expr"], "sys.exit")
        self.assertEqual(imports[-1]["uses"][0]["symbol"], "value")
        self.assertEqual(analyze_files(files), analyze_files(files, inspection={}))

    def test_byte_offsets_with_non_ascii_and_multiple_calls(self):
        code = "from util import hello as 问好\n'✨ 问好'; 问好(); 问好()"
        info = analyze({"main.py": code, "util.py": "def hello(): pass"})["inspection"]
        uses = info["main.py"]["imports"][0]["uses"]
        line = code.splitlines()[1].encode("utf8")
        self.assertEqual(len(uses), 2)
        self.assertNotEqual(uses[0]["startByte"], uses[1]["startByte"])
        for use in uses:
            self.assertEqual(line[use["startByte"]:use["endByte"]].decode("utf8"), "问好")

    def test_syntax_error_still_has_complete_source(self):
        r = analyze({"broken.py": "def broken(:\n    pass\n"})
        self.assertTrue(r["warnings"])
        self.assertEqual(r["inspection"]["broken.py"]["text"], "def broken(:\n    pass\n")
        self.assertEqual(r["inspection"]["broken.py"]["symbols"], [])

    def test_scope_and_component_filter_source(self):
        r = analyze({"pkg/a.py": "from . import b\nb.go()", "pkg/b.py": "def go(): pass",
                     "pkg/c.py": "# PRIVATE_C", "other.py": "# PRIVATE_X"},
                    scope="pkg", largest=True)
        self.assertEqual(set(r["inspection"]), {"pkg/a.py", "pkg/b.py"})
        self.assertNotIn("PRIVATE", json.dumps(r))
        self.assertEqual(r["inspection"]["pkg/a.py"]["imports"][0]["target"], "pkg/b.py")

    def test_import_outside_selected_scope_keeps_caller_only(self):
        result = analyze({"pkg/a.py": "import shared as lib\nlib.go()",
                          "shared.py": "# PRIVATE_SHARED\ndef go(): pass"}, scope="pkg")
        self.assertEqual(result["edges"], [])
        self.assertEqual(list(result["inspection"]), ["pkg/a.py"])
        self.assertNotIn("PRIVATE_SHARED", json.dumps(result))
        binding, = result["inspection"]["pkg/a.py"]["imports"]
        self.assertIsNone(binding["target"])
        self.assertEqual(binding["module"], "shared")
        self.assertEqual(binding["uses"][0]["expr"], "lib.go")

    def test_class_symbols_and_local_import(self):
        r = analyze({"a.py": "class C:\n    def run(self):\n        import b as x\n"
                             "        return x.work()\n", "b.py": "def work(): pass"})
        info = r["inspection"]["a.py"]
        self.assertEqual([s["name"] for s in info["symbols"]], ["C", "C.run"])
        self.assertEqual(info["imports"][0]["uses"][0]["ownerLine"], 2)

    def test_local_preserves_encoding_and_source_is_not_executed(self):
        src = "# coding: latin-1\r\nraise RuntimeError('café')\r\n"
        r = app.process_request(dict(kind="local", name="test", files=[
            dict(path="main.py", data=base64.b64encode(src.encode("latin-1")).decode())]))
        self.assertEqual(r["inspection"]["main.py"]["text"], src)

    def test_github_matches_commit_and_scope(self):
        files = {"src/lib/a.py": "from . import b", "src/lib/b.py": "Hi = 1", "extra.py": "# PRIVATE"}
        with patch.object(app, "load_github", return_value=(files, "a" * 40, "org/repo")):
            r = app.process_request({"url": "https://github.com/org/repo", "scope": "src/lib"})
        self.assertEqual(r["sha"], "a" * 40)
        self.assertEqual(set(r["inspection"]), {"src/lib/a.py", "src/lib/b.py"})

    def test_no_arbitrary_demo_paths(self):
        with self.assertRaises(ValueError):
            app.process_request({"kind": "demo", "name": "../app"})


if __name__ == "__main__":
    unittest.main()
