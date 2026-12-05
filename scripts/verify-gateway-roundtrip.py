"""Exercise a verified plugin archive through the real installed Gateway."""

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
import urllib.request
import zipfile
from pathlib import Path
from xml.etree import ElementTree


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def invoke(url, token, name, arguments):
    request = urllib.request.Request(
        url + "/tools/invoke",
        data=json.dumps({"tool": name, "args": arguments, "sessionKey": "main"}).encode(),
        headers={"Content-Type": "application/json", "Authorization": "Bearer " + token},
    )
    with urllib.request.urlopen(request, timeout=135) as response:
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
    result = invoke(url, token, "docwen_convert", {
        "inputs": [{"file": str(source), "kind": "document", "role": "source", "logicalPath": source.name}],
        "to": target_format,
        "outputDir": str(target),
    })
    output = Path(result["output"]["preferred_artifact"]).resolve(strict=True)
    assert output.is_relative_to(target), "Gateway returned a path outside the requested folder"
    return output


def find_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def await_gateway(gateway, url):
    deadline = time.monotonic() + 100
    while time.monotonic() < deadline:
        assert gateway.poll() is None, "Gateway exited before readiness"
        try:
            with urllib.request.urlopen(url + "/healthz", timeout=2) as health:
                if health.status == 200:
                    return
        except OSError:
            time.sleep(0.25)
    raise TimeoutError("Gateway startup timed out")


def observe_round_trip(url, token, work, core_version, *, evidence_dir=None, require_proofreading=False):
    info = invoke(url, token, "docwen_info", {})
    assert info["server"]["version"] == core_version
    protocol = info["machine_protocol"]
    assert (protocol["name"], protocol["major"], protocol["minor"]) == ("docwen.machine", 2, 0)
    assert info["artifact_bundle_schema"] == "docwen.artifact_bundle.v3"

    marker = "Gateway release candidate document round trip"
    source = work / "source.md"
    source.write_text("# Round trip\n\n" + marker + "\n\nA １ B\n", encoding="utf-8")
    original = source.read_bytes()
    docx = convert(url, token, source, work / "word", "docx")
    with zipfile.ZipFile(docx) as package:
        body = ElementTree.fromstring(package.read("word/document.xml"))
        assert marker in "".join(body.itertext())
    markdown = convert(url, token, docx, work / "markdown", "md")
    assert marker in markdown.read_text(encoding="utf-8-sig")
    assert source.read_bytes() == original
    outputs = {}
    files = [("docx", docx), ("markdown", markdown)]
    capabilities = {item["capability_id"]: item for item in info["capabilities"]}
    if require_proofreading:
        assert capabilities.get("validate.docx", {}).get("availability") == "available"
        assert "proofread" in capabilities["convert.markdown_source.to_docx"]["options_schema"]["properties"]
    rules = {
        "enableSymbolPairing": False, "enableSymbolCorrection": True,
        "enableTyposRule": False, "enableSensitiveWord": False,
    }
    original_docx = docx.read_bytes()
    if capabilities.get("validate.docx", {}).get("availability") == "available":
        destination = work / "checked-word"
        result = invoke(url, token, "docwen_validate_docx", {
            "file": str(docx), "outputDir": str(destination), **rules,
        })
        checked = Path(result["output"]["preferred_artifact"]).resolve(strict=True)
        assert checked.is_relative_to(destination)
        assert_proofread_copy(checked)
        assert docx.read_bytes() == original_docx
        files.append(("checkedDocx", checked))
    source_word = capabilities.get("convert.markdown_source.to_docx", {})
    if "proofread" in source_word.get("options_schema", {}).get("properties", {}):
        destination = work / "checked-export"
        result = invoke(url, token, "docwen_convert", {
            "inputs": [{"file": str(source), "kind": "document", "role": "source", "logicalPath": source.name}],
            "to": "docx", "outputDir": str(destination), "proofread": rules,
        })
        checked_export = Path(result["output"]["preferred_artifact"]).resolve(strict=True)
        assert checked_export.is_relative_to(destination)
        assert_proofread_copy(checked_export)
        assert source.read_bytes() == original
        files.append(("checkedExport", checked_export))
    for name, file in files:
        data = file.read_bytes()
        outputs[name] = {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}
        if evidence_dir is not None:
            saved = evidence_dir / f"{name}{file.suffix}"
            saved.write_bytes(data)
            assert hashlib.sha256(saved.read_bytes()).hexdigest() == outputs[name]["sha256"]
            outputs[name]["evidenceFile"] = saved.name
    return outputs


def assert_proofread_copy(file):
    namespace = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    with zipfile.ZipFile(file) as package:
        comments = ElementTree.fromstring(package.read("word/comments.xml"))
        [comment] = list(comments)
        assert "１" in "".join(comment.itertext())
        document = ElementTree.fromstring(package.read("word/document.xml"))
    selected = []
    active = False
    for element in document.iter():
        if element.tag == namespace + "commentRangeStart":
            active = True
        elif element.tag == namespace + "commentRangeEnd":
            active = False
        elif active and element.tag == namespace + "t":
            selected.append(element.text or "")
    assert "".join(selected) == "１"


def verify(candidate, core, core_version, *, source_integration=False, evidence_dir=None):
    record = read_json(candidate / ("SOURCE_PACKAGE.json" if source_integration else "CANDIDATE.json"))
    if source_integration:
        assert record["kind"] == "source-integration-package"
    archive = (candidate / record["package"]["name"]).resolve(strict=True)
    assert archive.parent == candidate
    assert hashlib.sha256(archive.read_bytes()).hexdigest() == record["package"]["sha256"]
    if evidence_dir is not None:
        evidence_dir.mkdir(parents=True, exist_ok=False)
    package = read_json(Path("package.json"))
    cli = Path("node_modules/openclaw/openclaw.mjs").resolve(strict=True)
    node = shutil.which("node")
    assert node, "Node.js is required for the installed Gateway"
    with tempfile.TemporaryDirectory(prefix="docwen-openclaw-gateway-") as temporary:
        root = Path(temporary).resolve()
        state, work = root / "state", root / "work"
        state.mkdir(mode=0o700)
        work.mkdir(mode=0o700)
        port, token = find_port(), secrets.token_hex(32)
        url = f"http://127.0.0.1:{port}"
        config = state / "openclaw.json"
        config.touch(mode=0o600)
        config.write_text(json.dumps({
            "gateway": {"mode": "local", "bind": "loopback", "port": port, "auth": {"mode": "token", "token": token}},
            "agents": {"defaults": {"workspace": str(work)}},
            "plugins": {"allow": ["docwen"], "entries": {"docwen": {"enabled": True, "config": {
                "binaryPath": str(core), "language": "en_US", "readTimeoutMs": 30000, "writeTimeoutMs": 120000,
            }}}},
            "tools": {"allow": ["docwen_info", "docwen_convert", "docwen_validate_docx"]},
        }), encoding="utf-8")
        env = {
            "PATH": os.environ["PATH"],
            "HOME": str(root),
            "OPENCLAW_CONFIG_PATH": str(config),
            "OPENCLAW_STATE_DIR": str(state),
            "DOCWEN_DATA_DIR": str(root / "profile"),
            "DOCWEN_RUNTIME_ROOT": str(root / "runtime"),
        }
        version = subprocess.check_output([node, cli, "--version"], env=env, text=True, timeout=15).strip()
        assert package["devDependencies"]["openclaw"] in version, version
        install = subprocess.run(
            [node, cli, "plugins", "install", "--force", "--accept-capabilities", str(archive)],
            cwd=work, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=180,
        )
        if install.returncode:
            raise RuntimeError(install.stdout[-5000:].replace(token, "[redacted]"))
        plugin = state / "extensions" / "docwen"
        manifest = read_json(plugin / "openclaw.plugin.json")
        assert (manifest["id"], manifest["version"]) == ("docwen", record["version"])
        dependencies = plugin / "node_modules"
        sdk = dependencies / "openclaw"
        assert sdk.is_symlink() and cli.is_relative_to(sdk.resolve())
        assert not (dependencies / "npm").exists()
        assert read_json(dependencies / "typebox" / "package.json")["version"] == package["dependencies"]["typebox"]

        log_path = root / "gateway.log"
        with log_path.open("w", encoding="utf-8") as log:
            gateway = subprocess.Popen(
                [node, cli, "gateway", "run"], cwd=work, env=env,
                stdin=subprocess.DEVNULL, stdout=log, stderr=log,
            )
            try:
                await_gateway(gateway, url)
                outputs = observe_round_trip(url, token, work, core_version, evidence_dir=evidence_dir, require_proofreading=source_integration)
            except BaseException:
                tail = log_path.read_text(encoding="utf-8", errors="replace")[-5000:]
                print(tail.replace(token, "[redacted]"), file=sys.stderr)
                raise
            finally:
                if gateway.poll() is None:
                    gateway.terminate()
                try:
                    status = gateway.wait(timeout=20)
                except subprocess.TimeoutExpired:
                    gateway.kill()
                    gateway.wait()
                    raise
            assert status in (0, -15), status
    assert not root.exists()
    report = {
        "verification": "source-integration" if source_integration else "release-gate",
        "plugin": record["version"], "pluginSha256": record["package"]["sha256"],
        "core": core_version, "gateway": version, "machine": "2.0", "bundle": "v3",
        "sourceUnchanged": True, "outputs": outputs, "gatewayExit": status, "privateStateRemoved": True,
    }
    if evidence_dir is not None:
        (evidence_dir / "acceptance.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report))


if __name__ == "__main__":
    assert __debug__
    if len(sys.argv) == 6 and sys.argv[1] == "--source-integration":
        directory = Path(sys.argv[2]).resolve(strict=True)
        verify(directory, Path(sys.argv[3]).resolve(strict=True), sys.argv[4],
               source_integration=True, evidence_dir=Path(sys.argv[5]).resolve())
    else:
        assert len(sys.argv) == 4, "verify-gateway-roundtrip.py CANDIDATE_DIRECTORY DOCWEN_CLI CORE_VERSION"
        verify(Path(sys.argv[1]).resolve(strict=True), Path(sys.argv[2]).resolve(strict=True), sys.argv[3])
