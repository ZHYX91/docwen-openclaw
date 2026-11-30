"""Exercise an actual loopback OpenClaw Gateway with a built DocWen plugin and CLI."""

import hashlib
import json
import os
import secrets
import shutil
import socket
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path
from xml.etree import ElementTree


def invoke(url, token, name, arguments):
    request = urllib.request.Request(
        url + "/tools/invoke",
        data=json.dumps({"tool": name, "args": arguments, "sessionKey": "main"}).encode(),
        headers={"Content-Type": "application/json", "Authorization": "Bearer " + token},
    )
    with urllib.request.urlopen(request, timeout=150) as response:
        envelope = json.load(response)
    if not envelope.get("ok"):
        raise RuntimeError(f"{name} failed at the Gateway: {envelope}")
    result = envelope["result"]
    document = result.get("details")
    if document is None:
        document = json.loads(result["content"][0]["text"])
    if document.get("status") in {"failed", "unknown", "partial"} or document.get("error"):
        raise RuntimeError(f"{name} did not complete: {document}")
    return document


def convert(url, token, source, target, target_format):
    result = invoke(url, token, "docwen_convert", {
        "inputs": [{"file": str(source), "kind": "document", "role": "source", "logicalPath": source.name}],
        "to": target_format, "outputDir": str(target),
    })
    output = Path(result["output"]["preferred_artifact"]).resolve(strict=True)
    if not output.is_relative_to(target):
        raise ValueError("The Gateway returned a file outside the requested folder")
    return output


def verify(repo, archive, core):
    node = shutil.which("node")
    with tempfile.TemporaryDirectory(prefix=".gateway-review-", dir=repo) as temporary:
        root = Path(temporary)
        extension = root / "package"
        with tarfile.open(archive) as package:
            package.extractall(root, filter="data")
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        url = f"http://127.0.0.1:{port}"
        token = secrets.token_hex(32)
        config = root / "openclaw.json"
        config.write_text(json.dumps({
            "gateway": {"mode": "local", "bind": "loopback", "auth": {"mode": "token", "token": token}},
            "agents": {"defaults": {"workspace": str(root / "workspace")}},
            "plugins": {"allow": ["docwen"], "load": {"paths": [str(extension)]},
                        "entries": {"docwen": {"enabled": True, "config": {"binaryPath": str(core)}}}},
            "tools": {"allow": ["docwen_info", "docwen_convert"]},
        }))
        env = {**os.environ, "OPENCLAW_CONFIG_PATH": str(config), "OPENCLAW_STATE_DIR": str(root / "state"),
               "DOCWEN_RUNTIME_ROOT": str(root / "core-runtime")}
        marker = "Gateway cross-version document verification"
        source = root / "input.md"
        source.write_text("# Round trip\n\n" + marker + "\n", encoding="utf-8")
        original = source.read_bytes()
        with (root / "gateway.log").open("w+") as log:
            gateway = subprocess.Popen([node, str(repo / "node_modules/openclaw/openclaw.mjs"), "gateway", "run",
                                        "--bind", "loopback", "--port", str(port)], env=env, stdout=log, stderr=log)
            try:
                deadline = time.monotonic() + 120
                while time.monotonic() < deadline:
                    if gateway.poll() is not None:
                        raise RuntimeError("Gateway exited before readiness")
                    try:
                        with urllib.request.urlopen(url + "/healthz", timeout=2) as health:
                            if health.status == 200:
                                break
                    except (OSError, urllib.error.URLError):
                        time.sleep(0.25)
                else:
                    raise TimeoutError("Gateway startup timed out")
                info = invoke(url, token, "docwen_info", {})
                protocol = info["machine_protocol"]
                assert (protocol["name"], protocol["major"], protocol["minor"]) == ("docwen.machine", 2, 0), protocol
                assert info["artifact_bundle_schema"] == "docwen.artifact_bundle.v3"
                print("Gateway registration and Core information:", info["server"], flush=True)
                docx = convert(url, token, source, root / "word", "docx")
                with zipfile.ZipFile(docx) as package:
                    body = ElementTree.fromstring(package.read("word/document.xml"))
                    assert marker in "".join(body.itertext())
                markdown = convert(url, token, docx, root / "markdown", "md")
                assert marker in markdown.read_text(encoding="utf-8-sig")
                assert source.read_bytes() == original
                for asset in (archive, source, docx, markdown):
                    print(asset.name, asset.stat().st_size, hashlib.sha256(asset.read_bytes()).hexdigest(), flush=True)
            except BaseException:
                log.flush()
                log.seek(0)
                print(log.read()[-16000:].replace(token, "[redacted]"), file=sys.stderr)
                raise
            finally:
                gateway.terminate()
                try:
                    gateway.wait(timeout=20)
                except subprocess.TimeoutExpired:
                    gateway.kill()
                    gateway.wait()


if __name__ == "__main__":
    verify(*(Path(value).resolve(strict=True) for value in sys.argv[1:]))
