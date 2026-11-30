"""Install an exact 3.1.6 candidate and perform a real Gateway round trip."""
import hashlib
import json
import os
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path
from xml.etree import ElementTree

EXPECTED_SOURCE = "f4165b8b49bfccbf23b5ce0c240c3ed1e20d0162"
EXPECTED_TREE = "5bea535ab48f3265973d3271d1e15f3fffa0dbb3"


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def tool(url, token, name, arguments):
    req = urllib.request.Request(
        url + "/tools/invoke",
        data=json.dumps({"tool": name, "args": arguments, "sessionKey": "main"}).encode(),
        headers={"Content-Type": "application/json", "Authorization": "Bearer " + token},
    )
    with urllib.request.urlopen(req, timeout=135) as response:
        envelope = json.load(response)
    assert envelope["ok"] is True, name
    result = envelope["result"]
    details = result.get("details")
    if details is None:
        details = json.loads(result["content"][0]["text"])
    assert details.get("status") not in {"failed", "unknown", "partial"}, name
    assert not details.get("error"), (name, details.get("diagnostic_summary"))
    return details


def convert(url, token, source, target, target_format):
    result = tool(url, token, "docwen_convert", {
        "inputs": [{"file": str(source), "kind": "document", "role": "source", "logicalPath": source.name}],
        "to": target_format, "outputDir": str(target),
    })
    output = Path(result["output"]["preferred_artifact"]).resolve(strict=True)
    assert output.is_relative_to(target), "returned path escaped output folder"
    return output


def verify(cli, archive, candidate, core, expected_archive, expected_core, core_version):
    record = json.loads(candidate.read_text(encoding="utf-8"))
    assert record["source"]["commit"] == EXPECTED_SOURCE
    assert record["source"]["tree"] == EXPECTED_TREE
    assert digest(archive) == record["package"]["sha256"] == expected_archive
    assert digest(core) == expected_core
    node = shutil.which("node")
    assert node
    gateway_version = subprocess.check_output([node, cli, "--version"], text=True, timeout=15).strip()
    assert "2026.10.5" in gateway_version, gateway_version
    with tempfile.TemporaryDirectory(prefix="docwen-openclaw-gateway-") as temporary:
        root = Path(temporary).resolve()
        state = root / "state"
        state.mkdir(mode=0o700)
        work = root / "work"
        work.mkdir(mode=0o700)
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        url = f"http://127.0.0.1:{port}"
        token = secrets.token_hex(32)
        config = state / "openclaw.json"
        config.touch(mode=0o600)
        config.write_text(json.dumps({
            "gateway": {"mode": "local", "bind": "loopback", "port": port, "auth": {"mode": "token", "token": token}},
            "agents": {"defaults": {"workspace": str(work)}},
            "plugins": {"allow": ["docwen"], "entries": {"docwen": {"enabled": True, "config": {
                "binaryPath": str(core), "language": "en_US", "readTimeoutMs": 30000, "writeTimeoutMs": 120000
            }}}},
            "tools": {"allow": ["docwen_info", "docwen_convert"]},
        }), encoding="utf-8")
        env = {**os.environ, "OPENCLAW_CONFIG_PATH": str(config), "OPENCLAW_STATE_DIR": str(state),
               "DOCWEN_DATA_DIR": str(root / "profile"), "DOCWEN_RUNTIME_ROOT": str(root / "runtime")}
        installed = subprocess.run(
            [node, cli, "plugins", "install", "--force", "--accept-capabilities", str(archive)],
            cwd=work, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=180,
        )
        if installed.returncode:
            raise RuntimeError(installed.stdout[-5000:].replace(token, "[redacted]"))
        plugin = state / "extensions" / "docwen"
        manifest = json.loads((plugin / "openclaw.plugin.json").read_text(encoding="utf-8"))
        assert (manifest["id"], manifest["version"]) == ("docwen", "3.1.6")
        assert (plugin / "dist" / "docwen" / "machine-error.js").is_file()
        linked_sdk = plugin / "node_modules" / "openclaw"
        assert linked_sdk.is_symlink() and cli.is_relative_to(linked_sdk.resolve())
        assert not (plugin / "node_modules" / "npm").exists()
        dependency = json.loads((plugin / "node_modules" / "typebox" / "package.json").read_text(encoding="utf-8"))
        assert dependency["version"] == "1.3.8"
        marker = "Gateway release candidate document round trip"
        source = work / "source.md"
        source.write_text("# Round trip\n\n" + marker + "\n", encoding="utf-8")
        original = source.read_bytes()
        with (root / "gateway.log").open("w+", encoding="utf-8") as log:
            gateway = subprocess.Popen(
                [node, cli, "gateway", "run"], cwd=work, env=env,
                stdin=subprocess.DEVNULL, stdout=log, stderr=log,
            )
            try:
                deadline = time.monotonic() + 100
                while time.monotonic() < deadline:
                    assert gateway.poll() is None, "Gateway exited before readiness"
                    try:
                        with urllib.request.urlopen(url + "/healthz", timeout=2) as health:
                            if health.status == 200:
                                break
                    except (OSError, urllib.error.URLError):
                        time.sleep(0.25)
                else:
                    raise TimeoutError("Gateway startup timed out")
                info = tool(url, token, "docwen_info", {})
                assert info["server"]["version"] == core_version
                protocol = info["machine_protocol"]
                assert (protocol["name"], protocol["major"], protocol["minor"]) == ("docwen.machine", 2, 0)
                assert info["artifact_bundle_schema"] == "docwen.artifact_bundle.v3"
                docx = convert(url, token, source, work / "word", "docx")
                with zipfile.ZipFile(docx) as package:
                    body = ElementTree.fromstring(package.read("word/document.xml"))
                    assert marker in "".join(body.itertext())
                markdown = convert(url, token, docx, work / "markdown", "md")
                assert marker in markdown.read_text(encoding="utf-8-sig")
                assert source.read_bytes() == original
                outcomes = {
                    "plugin": {"version": manifest["version"], "sha256": digest(archive), "source": EXPECTED_SOURCE},
                    "core": {"version": core_version, "sha256": digest(core)},
                    "gateway": gateway_version, "machine": "2.0", "bundle": "v3",
                    "sourceUnchanged": True,
                    "docx": {"size": docx.stat().st_size, "sha256": digest(docx), "markerReadBack": True},
                    "markdown": {"size": markdown.stat().st_size, "sha256": digest(markdown), "markerReadBack": True},
                }
            except BaseException:
                log.seek(0)
                print(log.read()[-5000:].replace(token, "[redacted]"), file=sys.stderr)
                raise
            finally:
                if gateway.poll() is None:
                    gateway.terminate()
                try:
                    gate_exit = gateway.wait(timeout=20)
                except subprocess.TimeoutExpired:
                    gateway.kill()
                    gateway.wait()
                    raise
            outcomes["gatewayExit"] = gate_exit
            assert gate_exit in (0, -15), outcomes
    outcomes["privateStateRemoved"] = not root.exists()
    assert outcomes["privateStateRemoved"], outcomes
    print(json.dumps(outcomes))


if __name__ == "__main__":
    assert __debug__ and len(sys.argv) == 8, (
        "gateway-roundtrip.py GATEWAY_MJS PLUGIN_TGZ CANDIDATE_JSON CORE_EXE PLUGIN_SHA CORE_SHA CORE_VERSION"
    )
    verify(*(Path(value).resolve(strict=True) for value in sys.argv[1:5]), *sys.argv[5:])
