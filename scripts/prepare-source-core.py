"""Prepare a real frozen Core checkout for source-only Gateway integration."""

import hashlib
import importlib
import importlib.metadata
import io
import json
import platform
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def create_fixtures(root):
    from docx import Document
    from PIL import Image

    image = io.BytesIO()
    Image.new("RGB", (23, 17), (16, 96, 224)).save(image, format="PNG")
    image_bytes = image.getvalue()
    document = Document()
    paragraph = document.add_paragraph("OPC DOCX CASE WITNESS １")
    document.add_comment(paragraph.runs, text="EXISTING COMMENT WITNESS", author="Before")
    document.add_picture(io.BytesIO(image_bytes))
    document.save(str(root / "case.docx"))
    swap = str.maketrans("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz", "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ")
    fixtures = {}
    for name in ("case.docx",):
        path = root / name
        with zipfile.ZipFile(path) as package:
            parts = {info.filename: package.read(info) for info in package.infolist()}
        for member, payload in tuple(parts.items()):
            if member.endswith(".rels"):
                relationships = ElementTree.fromstring(payload)
                for relationship in relationships:
                    if relationship.get("TargetMode", "Internal") == "Internal":
                        relationship.set("Target", relationship.get("Target", "").translate(swap))
                parts[member] = ElementTree.tostring(relationships, encoding="utf-8", xml_declaration=True)
        with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as package:
            for member, payload in parts.items():
                package.writestr(member, payload)
        fixtures[name] = {"sha256": sha256(path), "bytes": path.stat().st_size}
    duplicate = root / "duplicate.docx"
    shutil.copyfile(root / "case.docx", duplicate)
    with zipfile.ZipFile(duplicate, "a") as package:
        image_name = next(name for name in package.namelist() if name.endswith(".png"))
        package.writestr(image_name.swapcase(), package.read(image_name))
    fixtures[duplicate.name] = {"sha256": sha256(duplicate), "bytes": duplicate.stat().st_size}
    return {"inputs": fixtures, "imageSha256": hashlib.sha256(image_bytes).hexdigest()}


def prepare(checkout, commit, output):
    if not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise ValueError("source Core must be an exact lowercase 40-hex commit")
    actual = subprocess.check_output(["git", "-C", str(checkout), "rev-parse", "HEAD"], text=True).strip()
    if actual != commit:
        raise ValueError("source Core checkout differs from the requested commit")
    modules = {}
    for name in ("docwen_core", "docwen_bundle", "docwen_plugin_document", "docwen_plugin_presentation", "docwen_plugin_proofread"):
        path = Path(importlib.import_module(name).__file__).resolve(strict=True)
        if not path.is_relative_to(checkout):
            raise ValueError("Core import escaped the exact source checkout")
        modules[name] = str(path.relative_to(checkout))
    output.mkdir(parents=True, exist_ok=False, mode=0o700)
    source_launcher = checkout / ".venv/bin/docwen"
    launcher = output / "DocWenCLI"
    # The plugin resolves symlinks and validates the real basename; copy the
    # installed console script, retaining its absolute venv Python shebang.
    shutil.copyfile(source_launcher, launcher)
    launcher.chmod(0o700)
    version = importlib.metadata.version("docwen-core")
    cli_version = subprocess.check_output([str(launcher), "--version"], text=True, timeout=30).strip()
    if version not in cli_version:
        raise ValueError("source CLI version differs from installed source metadata")
    record = {
        "kind": "source-checkout-not-release-bundle", "repository": "ZHYX91/docwen",
        "commit": actual, "tree": subprocess.check_output(["git", "-C", str(checkout), "rev-parse", "HEAD^{tree}"], text=True).strip(),
        "uvLockSha256": sha256(checkout / "uv.lock"), "launcherSha256": sha256(launcher),
        "pythonVersion": platform.python_version(),
        "uvVersion": subprocess.check_output(["uv", "--version"], text=True, timeout=15).strip(),
        "lockMode": "frozen",
        "dependencies": {name: importlib.metadata.version(name) for name in ("python-docx", "python-pptx", "lxml")},
        "version": version, "cliVersion": cli_version, "importSources": modules,
        "fixtures": create_fixtures(output),
    }
    (output / "SOURCE_CORE.json").write_text(json.dumps(record, indent=2), encoding="utf-8")
    print(json.dumps(record))


if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit("prepare-source-core.py CHECKOUT COMMIT OUTPUT")
    prepare(Path(sys.argv[1]).resolve(strict=True), sys.argv[2], Path(sys.argv[3]).resolve())
