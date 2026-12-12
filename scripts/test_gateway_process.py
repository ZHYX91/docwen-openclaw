"""Synthetic platform checks. Never start the installed Gateway from this suite."""

import importlib.util
import json
import os
from pathlib import Path, PureWindowsPath
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

import gateway_process
from gateway_process import STOP_CODE, owned_process, run_command

spec = importlib.util.spec_from_file_location("roundtrip", Path(__file__).with_name("verify-gateway-roundtrip.py"))
roundtrip = importlib.util.module_from_spec(spec)
spec.loader.exec_module(roundtrip)


def command(code, *arguments):
    return [sys.executable, "-I", "-S", "-c", code, *arguments]


class GatewayIsolation(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory(prefix="gateway-check-")
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name).resolve()

    def test_windows_paths_are_compared_after_decoding_json(self):
        copy = PureWindowsPath(r"C:\temp\文档 副本\new\report.docx")
        encoded = json.dumps({"output": {"preferred_artifact": str(copy)}})
        for content in (encoded, [{"type": "text", "text": encoded}]):
            roundtrip.check_tool_copy({"content": content}, copy)
        payloads = [{"text": str(copy)}]
        stdout = json.dumps({"result": {"payloads": payloads}})
        self.assertNotIn(str(copy), stdout)
        self.assertEqual(roundtrip.agent_texts(stdout), [str(copy)])

    def test_unrelated_metadata_cannot_substitute_for_a_reply_or_preferred_file(self):
        copy = PureWindowsPath(r"C:\temp\proofread\report.docx")
        wrong = str(copy) + ".other"
        message = {"output": {"preferred_artifact": wrong, "artifacts": [str(copy)]}}
        with self.assertRaises(AssertionError):
            roundtrip.check_tool_copy({"content": json.dumps(message)}, copy)
        result = {"payloads": [{"text": wrong}], "meta": {"path": str(copy)}}
        self.assertNotIn(str(copy), roundtrip.agent_texts(json.dumps({"result": result})))

    def test_command_and_profile(self):
        with patch.dict(os.environ, {"OPENCLAW_GATEWAY_TOKEN": "synthetic", "DOCWEN_CONFIG_DIR": "ambient"}):
            env = roundtrip.private_environment(self.root, self.root / "config.json", self.root / "state")
        for name in ("OPENCLAW_GATEWAY_TOKEN", "DOCWEN_CONFIG_DIR"):
            self.assertNotIn(name, env)
        paths = ["TEMP", "HOME", "DOCWEN_DATA_DIR", "OPENCLAW_CONFIG_PATH", "NPM_CONFIG_CACHE"]
        if os.name == "nt":
            paths.extend(("USERPROFILE", "LOCALAPPDATA", "APPDATA"))
            self.assertEqual(env["SystemRoot"], os.environ["SystemRoot"])
            self.assertEqual(env["USERNAME"], "docwen-fixture")
        for key in paths:
            self.assertTrue(Path(env[key]).is_relative_to(self.root))
        result = run_command(command("import sys; print(sys.argv[1]); sys.exit(7)", "two words"),
                             env=env, cwd=self.root, timeout=10)
        self.assertEqual(result.returncode, 7)
        self.assertEqual(result.stdout.strip(), "two words")

    def test_exact_host_link(self):
        host, link = self.root / "host", self.root / "sdk"
        host.mkdir()
        if os.name == "nt":
            subprocess.run(["node", "-e", "require('node:fs').symlinkSync(process.argv[1],process.argv[2],'junction')",
                            str(host), str(link)], check=True)
        else:
            link.symlink_to(host, target_is_directory=True)
        roundtrip.check_sdk_link(link, host / "openclaw.mjs")
        with self.assertRaises(AssertionError):
            roundtrip.check_sdk_link(link, self.root / "openclaw.mjs")
        with self.assertRaises(AssertionError):
            roundtrip.check_sdk_link(host, host / "openclaw.mjs")

    @unittest.skipUnless(os.name == "nt", "Windows Job ownership")
    def test_descendant_cleanup_leaves_unrelated_child_alive(self):
        locked = self.root / "held"
        child = "import sys,time; f=open(sys.argv[1],'xb'); time.sleep(30)"
        parent = "import subprocess,sys,time; subprocess.Popen(sys.argv[1:]); time.sleep(30)"
        with subprocess.Popen(command("import time; time.sleep(30)")) as sentinel:
            try:
                with owned_process(command(parent, *command(child, str(locked)))) as owner:
                    deadline = time.monotonic() + 10
                    while not locked.exists() and time.monotonic() < deadline:
                        time.sleep(0.02)
                    self.assertTrue(locked.exists())
                    with self.assertRaises(PermissionError):
                        locked.unlink()
                self.assertEqual(owner.returncode, STOP_CODE)
                locked.unlink()
                self.assertIsNone(sentinel.poll())
            finally:
                sentinel.terminate()
                sentinel.wait(timeout=5)

    @unittest.skipUnless(os.name == "nt", "Windows Job ownership")
    def test_assignment_failure_prevents_target_launch(self):
        witness = self.root / "started"
        api = gateway_process._api

        def refuse(name, *args):
            if name == "AssignProcessToJobObject":
                return lambda *_: 0
            return api(name, *args)

        with patch("gateway_process._api", side_effect=refuse):
            with self.assertRaises(OSError):
                run_command(command("import sys; open(sys.argv[1], 'xb').close()", str(witness)), timeout=5)
        self.assertFalse(witness.exists())


if __name__ == "__main__":
    unittest.main()
