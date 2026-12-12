"""Exercise a verified plugin archive through the real installed Gateway."""

import hashlib
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import re
import secrets
import shutil
import socket
import stat
import sys
import tarfile
import tempfile
from threading import Thread
import time
import urllib.request
import zipfile
from pathlib import Path
from xml.etree import ElementTree

from gateway_process import STOP_CODE, owned_process, run_command


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def invoke(url, token, name, arguments, *, expect_failure=False):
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
    if expect_failure:
        assert details.get("status") == "failed" and details.get("error"), (name, details)
    else:
        assert details.get("status") not in {"failed", "unknown", "partial"}, (name, details.get("diagnostic_summary"))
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


def write_two_page_pdf(path):
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Resources << >> >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 500 600] /Resources << >> >>",
    ]
    pdf = bytearray(b"%PDF-1.4\n")
    offsets = []
    for index, obj in enumerate(objects, 1):
        offsets.append(len(pdf))
        pdf.extend(f"{index} 0 obj\n{obj}\nendobj\n".encode("ascii"))
    xref = len(pdf)
    pdf.extend(b"xref\n0 5\n0000000000 65535 f \n")
    for offset in offsets:
        pdf.extend(f"{offset:010d} 00000 n \n".encode("ascii"))
    pdf.extend(f"trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode("ascii"))
    path.write_bytes(pdf)


def capability_index(result):
    assert "capability" not in result
    rows = result["capabilities"]
    assert all(set(row) == {"capability_id", "operation", "availability"} for row in rows)
    return {row["capability_id"]: row for row in rows}


def observe_round_trip(url, token, work, core_version, *, evidence_dir=None):
    # The full profile exposes this optional tool, but no plugin grant permits it.
    denied_output = work / "denied-merge"
    denied = invoke(url, token, "docwen_merge_pdfs", {
        "inputs": [{"file": str(work / name), "kind": "resource", "role": "source",
                    "logicalPath": name} for name in ("not-read-1.pdf", "not-read-2.pdf")],
        "outputDir": str(denied_output),
    }, expect_failure=True)
    assert denied["error"] == {"code": "docwen_write_not_authorized"}, denied
    assert denied["publication"]["state"] == "not_published" and not denied_output.exists()
    assert denied["diagnostic_summary"]["recovery_action"] == "review_write_permissions"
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
    without_extension = work / "word-without-extension"
    without_extension.write_bytes(docx.read_bytes())
    inspected = invoke(url, token, "docwen_inspect", {"file": str(without_extension)})
    assert inspected["detected_format"] == "docx"
    assert {"file_path", "content_sha256", "size_bytes"}.isdisjoint(inspected)
    formats = invoke(url, token, "docwen_resources", {"kind": "formats", "id": "docx"})
    assert formats["kind"] == "formats" and formats["resource"]["id"] == "docx"
    assert "routes" not in formats["resource"]
    assert "md" in info["conversion_targets"] and "jpg" not in info["conversion_targets"]
    markdown = convert(url, token, docx, work / "markdown", "md")
    assert marker in markdown.read_text(encoding="utf-8-sig")
    assert source.read_bytes() == original
    outputs = {}
    files = [("docx", docx), ("markdown", markdown)]
    capabilities = capability_index(info)
    assert capabilities.get("validate.docx", {}).get("availability") == "available"
    source_word = invoke(url, token, "docwen_info", {"capabilityId": "convert.markdown_source.to_docx"})
    assert "capabilities" not in source_word
    assert source_word["capability"]["capability_id"] == "convert.markdown_source.to_docx"
    source_word = source_word["capability"]
    assert "proofread" in source_word["options_schema"]["properties"]
    missing = invoke(url, token, "docwen_info", {"capabilityId": "validate.missing"}, expect_failure=True)
    assert missing["error"] == {"code": "docwen_capability_not_found"}
    assert missing["diagnostic_summary"]["recovery_action"] == "check_capabilities"
    rules = {
        "enableSymbolPairing": False, "enableSymbolCorrection": True,
        "enableTyposRule": False, "enableSensitiveWord": False,
    }
    markdown_check = invoke(url, token, "docwen_validate_markdown", {"file": str(source), **rules})
    assert markdown_check["issue_counts"] == {"typo": 0, "symbol_correct": 1, "symbol_pair": 0, "sensitive": 0}
    assert markdown_check["diagnostic_summary"]["diagnostic_count"] == 1
    assert markdown_check["checks_enabled"] == {
        "symbol_pairing": False, "symbol_correction": True, "typos_rule": False, "sensitive_word": False,
    }
    assert {"report", "issues", "output"}.isdisjoint(markdown_check)
    assert source.read_bytes() == original
    outputs["markdownCheck"] = markdown_check["issue_counts"]

    disabled_rules = dict.fromkeys(rules, False)
    skipped = invoke(url, token, "docwen_validate_markdown", {"file": str(source), **disabled_rules})
    assert skipped["status"] == "warning"
    assert skipped["checks_enabled"] == dict.fromkeys(markdown_check["checks_enabled"], False)
    assert skipped["issue_counts"] == dict.fromkeys(markdown_check["issue_counts"], 0)
    assert {"report", "issues", "output", "publication"}.isdisjoint(skipped)
    summary = skipped["diagnostic_summary"]
    assert summary["quality_warning_codes"] == ["markdown_proofread_skipped"]
    assert summary["quality_warning_count"] == 1 and summary["recovery_action"] == "enable_proofreading_rules"
    assert source.read_bytes() == original
    outputs["markdownCheckSkipped"] = summary["quality_warning_codes"]

    numbering_destination = work / "numbered-markdown"
    numbering_source = work / ("Meeting 十二月.md" if os.name == "nt" else "Meeting: December.md")
    numbering_source.write_text("## 1.2 Actions\n\n" + marker + "\n", encoding="utf-8")
    numbering_original = numbering_source.read_bytes()
    inspected_markdown = invoke(url, token, "docwen_inspect", {"file": str(numbering_source)})
    assert inspected_markdown["detected_format"] in {"md", "markdown"}, inspected_markdown
    outputs["filenameWithUnicode" if os.name == "nt" else "filenameWithColon"] = inspected_markdown["detected_format"]
    numbering_arguments = {
        "file": str(numbering_source), "operation": "remove", "outputDir": str(numbering_destination),
    }
    numbering = invoke(url, token, "docwen_number_markdown", numbering_arguments)
    numbered = Path(numbering["output"]["preferred_artifact"]).resolve(strict=True)
    assert numbered.is_relative_to(numbering_destination)
    numbered_bytes = numbered.read_bytes()
    numbered_text = numbered_bytes.decode("utf-8-sig")
    assert numbered_text.splitlines()[0] == "## Actions", numbered_text
    assert marker in numbered_text
    files.append(("numberedMarkdown", numbered))

    conflict = invoke(url, token, "docwen_number_markdown", numbering_arguments, expect_failure=True)
    assert conflict["error"]["code"] == "docwen_output_exists"
    assert conflict["publication"]["state"] == "not_published"
    assert not conflict.get("output")
    assert numbered.read_bytes() == numbered_bytes and numbering_source.read_bytes() == numbering_original
    outputs["numberingConflict"] = conflict["error"]["code"]

    pdf = work / "two-pages.pdf"
    write_two_page_pdf(pdf)
    rejected_split = work / "split-all-pages"
    split_failure = invoke(url, token, "docwen_split_pdf", {
        "file": str(pdf), "pages": "1-2", "outputDir": str(rejected_split),
    }, expect_failure=True)
    assert split_failure["error"]["code"] == "docwen_pdf_split_invalid_pages", split_failure
    assert split_failure["diagnostic_summary"]["recovery_action"] == "check_pdf_pages"
    assert split_failure["publication"]["state"] == "not_published" and not rejected_split.exists()
    outputs["pdfSplit"] = split_failure["error"]["code"]
    original_docx = docx.read_bytes()
    (work / "conversation-input.docx").write_bytes(original_docx)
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

        destination = work / "unchecked-word"
        rejected = invoke(url, token, "docwen_validate_docx", {
            "file": str(docx), "outputDir": str(destination), **disabled_rules,
        }, expect_failure=True)
        assert rejected["error"]["code"] == "docwen_proofread_no_rules_enabled"
        assert rejected["diagnostic_summary"]["recovery_action"] == "enable_proofreading_rules"
        assert rejected["publication"]["state"] == "not_published" and not destination.exists()
        assert "output" not in rejected and docx.read_bytes() == original_docx
        outputs["wordCheckRejected"] = rejected["error"]["code"]
    if "proofread" in source_word["options_schema"]["properties"]:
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

        destination = work / "unchecked-export"
        result = invoke(url, token, "docwen_convert", {
            "inputs": [{"file": str(source), "kind": "document", "role": "source", "logicalPath": source.name}],
            "to": "docx", "outputDir": str(destination), "proofread": disabled_rules,
        })
        assert result["status"] == "warning", result
        assert result["publication"] == {"state": "published", "retry": "do_not_retry"}
        summary = result["diagnostic_summary"]
        assert summary["quality_warning_codes"] == ["POSTPROCESS_PROOFREAD_SKIPPED"]
        assert summary["quality_warning_count"] == 1 and summary["warning_codes"] == []
        assert summary["recovery_action"] == "review_output_quality"
        unchecked_export = Path(result["output"]["preferred_artifact"]).resolve(strict=True)
        assert unchecked_export.is_relative_to(destination)
        with zipfile.ZipFile(unchecked_export) as package:
            body = ElementTree.fromstring(package.read("word/document.xml"))
            assert marker in "".join(body.itertext())
        assert source.read_bytes() == original
        files.append(("uncheckedExport", unchecked_export))
        outputs["uncheckedExportQuality"] = summary["quality_warning_codes"]
    for name, file in files:
        data = file.read_bytes()
        outputs[name] = {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}
        if evidence_dir is not None:
            saved = evidence_dir / f"{name}{file.suffix}"
            saved.write_bytes(data)
            assert hashlib.sha256(saved.read_bytes()).hexdigest() == outputs[name]["sha256"]
            outputs[name]["evidenceFile"] = saved.name
    return outputs


def assert_proofread_copy(file, *, existing_comment=False):
    namespace = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    with zipfile.ZipFile(file) as package:
        comments = ElementTree.fromstring(package.read("word/comments.xml"))
        if existing_comment:
            assert len(comments) == 2
            old = [item for item in comments if "".join(item.itertext()) == "EXISTING COMMENT WITNESS"]
            assert len(old) == 1
            [comment] = [item for item in comments if item is not old[0]]
        else:
            [comment] = list(comments)
        assert "１" in "".join(comment.itertext())
        document = ElementTree.fromstring(package.read("word/document.xml"))
    selected = []
    active = False
    for element in document.iter():
        if element.tag == namespace + "commentRangeStart" and element.get(namespace + "id") == comment.get(namespace + "id"):
            active = True
        elif element.tag == namespace + "commentRangeEnd" and element.get(namespace + "id") == comment.get(namespace + "id"):
            active = False
        elif active and element.tag == namespace + "t":
            selected.append(element.text or "")
    assert "".join(selected) == "１"


def observe_source_core_cases(url, token, work, source_core, record, evidence_dir):
    """Exercise the actual registered tool with source-only OPC compatibility inputs."""
    outputs = {}
    info = invoke(url, token, "docwen_info", {})
    capabilities = capability_index(info)
    assert capabilities.get("convert.docx.to_markdown", {}).get("availability") == "available"
    outputs["sourceCaseCatalog"] = {
        "docxConversion": capabilities["convert.docx.to_markdown"]["availability"],
        "pptxConversion": capabilities.get("convert.pptx.to_markdown", {}).get("availability", "not-advertised"),
        "scope": "DOCX uses the public Machine route; PPTX reader validation belongs to GUI/CLI when no Machine route is advertised",
    }
    for name in ("case.docx",):
        original = (source_core / name).read_bytes()
        assert hashlib.sha256(original).hexdigest() == record["fixtures"]["inputs"][name]["sha256"]
        source = work / name
        source.write_bytes(original)
        destination = work / (name + "-markdown")
        result = invoke(url, token, "docwen_convert", {
            "inputs": [{"file": str(source), "kind": "document", "role": "source", "logicalPath": source.name}],
            "to": "md", "outputDir": str(destination), "keepImages": True,
        })
        markdown = Path(result["output"]["preferred_artifact"]).resolve(strict=True)
        assert markdown.is_relative_to(destination)
        text = markdown.read_text(encoding="utf-8-sig")
        assert "OPC DOCX CASE WITNESS １" in text
        images = list(destination.rglob("*.png"))
        assert images, "registered conversion did not return the fixture image"
        for image in images:
            assert hashlib.sha256(image.read_bytes()).hexdigest() == record["fixtures"]["imageSha256"]
            assert image.name in text, "returned image has no Markdown reference"
        assert source.read_bytes() == original
        files = [("markdown", markdown), *[(f"image{index}", image) for index, image in enumerate(images)]]
        if source.suffix == ".docx":
            checked_directory = work / "case.docx-checked"
            checked_result = invoke(url, token, "docwen_validate_docx", {
                "file": str(source), "outputDir": str(checked_directory),
                "enableSymbolPairing": False, "enableSymbolCorrection": True,
                "enableTyposRule": False, "enableSensitiveWord": False,
            })
            checked = Path(checked_result["output"]["preferred_artifact"]).resolve(strict=True)
            assert checked.is_relative_to(checked_directory)
            assert_proofread_copy(checked, existing_comment=True)
            assert source.read_bytes() == original
            files.append(("proofread", checked))
        if evidence_dir is not None:
            saved_input = evidence_dir / ("input-" + name)
            saved_input.write_bytes(original)
            outputs["input-" + name] = {"evidenceFile": saved_input.name, "sha256": hashlib.sha256(original).hexdigest(), "sourceUnchanged": True}
        for label, file in files:
            data = file.read_bytes()
            key = name + "-" + label
            outputs[key] = {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}
            if evidence_dir is not None:
                saved = evidence_dir / (key + file.suffix)
                saved.write_bytes(data)
                assert saved.read_bytes() == data
                outputs[key]["evidenceFile"] = saved.name
    duplicate = work / "duplicate.docx"
    duplicate.write_bytes((source_core / duplicate.name).read_bytes())
    original_hash = hashlib.sha256(duplicate.read_bytes()).hexdigest()
    assert original_hash == record["fixtures"]["inputs"][duplicate.name]["sha256"]
    destination = work / "rejected-output"
    rejected = invoke(url, token, "docwen_convert", {
        "inputs": [{"file": str(duplicate), "kind": "document", "role": "source", "logicalPath": duplicate.name}],
        "to": "md", "outputDir": str(destination),
    }, expect_failure=True)
    assert rejected["error"] == {"code": "docwen_file_container_invalid"}, rejected
    assert rejected["publication"] == {"state": "not_published", "retry": "review_before_retry"}
    summary = rejected["diagnostic_summary"]
    assert summary["error_code"] == "docwen_file_container_invalid"
    assert summary["error_category"] == "invalid_request" and summary["recovery_action"] == "choose_valid_input"
    assert duplicate.name not in json.dumps(summary)
    assert not rejected.get("output") and not destination.exists(), "invalid source left an output"
    assert hashlib.sha256(duplicate.read_bytes()).hexdigest() == original_hash
    outputs["sourceCaseRejection"] = {
        "status": rejected["status"], "error": rejected["error"],
        "diagnostic_summary": summary,
        "sourceSha256": original_hash, "sourceUnchanged": True, "partialOutputCount": 0,
    }
    if evidence_dir is not None:
        (evidence_dir / "input-duplicate.docx").write_bytes(duplicate.read_bytes())
    return outputs


def tool_call(call_id, name, arguments):
    return [{
        "index": 0,
        "id": call_id,
        "type": "function",
        "function": {"name": name, "arguments": json.dumps(arguments)},
    }]


def conversation_tool_result(message):
    content = message["content"]
    if isinstance(content, list):
        content = "".join(part["text"] for part in content if part["type"] == "text")
    return json.loads(content)


def annotated_copy(output):
    copies = list(output.glob("*.docx"))
    assert len(copies) == 1 and copies[0].is_file() and not copies[0].is_symlink()
    return copies[0]


def check_tool_copy(message, copy):
    details = conversation_tool_result(message)
    assert details["output"]["preferred_artifact"] == str(copy), "Unexpected annotated copy"


def agent_texts(stdout):
    payloads = json.loads(stdout)["result"]["payloads"]
    return [part["text"] for part in payloads if isinstance(part.get("text"), str)]


@contextmanager
def conversation_provider(source, output, read_tools, write_tools):
    """A deterministic loopback provider exercises real agent tool policy and dispatch."""
    observed = set()

    class Provider(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def do_POST(self):
            request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            assert self.path == "/v1/chat/completions"
            messages = request["messages"]
            tools = {tool["function"]["name"] for tool in request.get("tools", [])}
            actor = next((line for line in ("Full profile check", "Read-only check", "Authorized check")
                          if any(m["role"] == "user" and line in str(m.get("content")) for m in messages)), None)
            pending = []
            if actor == "Full profile check" and read_tools | write_tools <= tools:
                observed.add("fullProfile")
                delta = {"content": "The full profile exposes the document write tools."}
            elif actor == "Read-only check" and read_tools <= tools and not tools & write_tools:
                replies = [m for m in messages if m["role"] == "tool"]
                if not replies:
                    pending = tool_call("call_docwen_index", "docwen_info", {})
                    delta = {"tool_calls": pending}
                elif len(replies) == 1:
                    index = conversation_tool_result(replies[0])
                    assert "md" in index["conversion_targets"] and isinstance(index["health"]["all_ok"], bool)
                    capabilities = capability_index(index)
                    assert capabilities["validate.docx"]["availability"] == "available"
                    assert capabilities["convert.xlsx.to_csv"]["operation"] == "convert"
                    assert capabilities["render.pdf.to_png"]["operation"] == "render"
                    observed.add("readOnlyIndex")
                    pending = tool_call("call_docwen_detail", "docwen_info", {"capabilityId": "validate.docx"})
                    delta = {"tool_calls": pending}
                else:
                    assert len(replies) == 2
                    detail = conversation_tool_result(replies[1])
                    assert "capabilities" not in detail
                    capability = detail["capability"]
                    assert capability["capability_id"] == "validate.docx" and capability["availability"] == "available"
                    assert capability["input_shape"]["slots"][0]["role"] == "source"
                    assert capability["options_schema"]["properties"]["enable_symbol_correction"]["type"] == "boolean"
                    observed.add("readOnlyCapabilityDetail")
                    delta = {"content": "Document writes are unavailable. DocWen advertises Word proofreading."}
            elif actor == "Authorized check" and read_tools <= tools and tools & write_tools == {"docwen_validate_docx"}:
                replies = [m for m in messages if m["role"] == "tool"]
                if replies:
                    copy = annotated_copy(output)
                    check_tool_copy(replies[-1], copy)
                    observed.add("annotatedCopy")
                    delta = {"content": str(copy)}
                else:
                    pending = tool_call("call_docwen_proofread", "docwen_validate_docx", {
                        "file": str(source), "outputDir": str(output), "enableSymbolCorrection": True,
                    })
                    delta = {"tool_calls": pending}
            else:
                error = json.dumps({"error": {"message": f"Unexpected agent policy: {actor}, {sorted(tools)}"}}).encode()
                self.send_response(400)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(error)))
                self.end_headers()
                self.wfile.write(error)
                return

            frames = [{"role": "assistant"}, delta, {}]
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            for index, frame in enumerate(frames):
                chunk = {"id": "chatcmpl-docwen-test", "object": "chat.completion.chunk",
                         "created": 1, "model": "docwen-smoke",
                         "choices": [{"index": 0, "delta": frame,
                                      "finish_reason": ("tool_calls" if pending else "stop") if index == 2 else None}]}
                self.wfile.write(("data: " + json.dumps(chunk) + "\n\n").encode())
            self.wfile.write(b"data: [DONE]\n\n")

    with ThreadingHTTPServer(("127.0.0.1", 0), Provider) as server:
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}/v1", observed
        finally:
            server.shutdown()
            worker.join(timeout=5)


def observe_conversations(node, cli, work, env, observed, source, output):
    original = source.read_bytes()
    for agent, prompt in (
        ("main", "Full profile check. Which tools are available?"),
        ("reader", "Read-only check. Please check whether DocWen supports proofreading the Word document."),
        ("writer", "Authorized check. Please proofread the Word document and return the annotated file."),
    ):
        reply = run_command(
            [node, cli, "agent", "--agent", agent, "--session-key", "docwen-proofread-smoke",
             "--thinking", "off", "--timeout", "45", "--message", prompt, "--json"],
            cwd=work, env=env, timeout=65,
        )
        assert reply.returncode == 0, reply.stderr[-1500:]
        assert "falling back to embedded" not in reply.stderr.lower(), reply.stderr[-1500:]
        texts = agent_texts(reply.stdout)
        if agent == "main":
            assert "The full profile exposes the document write tools." in texts
            assert not output.exists()
        elif agent == "reader":
            assert any("Document writes are unavailable." in text for text in texts)
            assert not output.exists(), "read-only agent produced a write"
        else:
            copy = annotated_copy(output)
            assert str(copy) in texts, "Agent did not return the annotated copy"
            assert_proofread_copy(copy)
    assert observed == {"fullProfile", "readOnlyIndex", "readOnlyCapabilityDetail", "annotatedCopy"}, observed
    assert source.read_bytes() == original
    return {"provider": "deterministic loopback", "profile": "full", "fullProfileExposesWrites": True,
            "readOnlyProfile": "minimal", "readOnly": True, "readOnlyIndex": True,
            "readOnlyCapabilityDetail": "validate.docx", "authorizedWriteTool": "docwen_validate_docx",
            "annotatedCopy": True, "sourceUnchanged": True}


def file_digest(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def private_environment(root, config, state):
    temporary = root / "temp"
    temporary.mkdir(mode=0o700)
    env = {
        "PATH": os.environ["PATH"], "HOME": str(root),
        "OPENCLAW_CONFIG_PATH": str(config), "OPENCLAW_STATE_DIR": str(state),
        "DOCWEN_DATA_DIR": str(root / "profile"), "DOCWEN_RUNTIME_ROOT": str(root / "runtime"),
        "TEMP": str(temporary), "TMP": str(temporary), "TMPDIR": str(temporary),
        "NPM_CONFIG_CACHE": str(root / "npm-cache"), "NPM_CONFIG_USERCONFIG": str(root / "npmrc"),
    }
    if os.name == "nt":
        for name in ("SystemRoot", "ComSpec", "PATHEXT", "WINDIR", "SystemDrive"):
            if name in os.environ:
                env[name] = os.environ[name]
        # Without a name, older packaged Core falls back to the Unix-only pwd module.
        env["USERNAME"] = "docwen-fixture"
        env["USERPROFILE"] = str(root)
        for name in ("APPDATA", "LOCALAPPDATA"):
            directory = root / name
            directory.mkdir()
            env[name] = str(directory)
    return env


def check_sdk_link(link, cli):
    # The pinned OpenClaw installer creates a junction on Windows and a symlink on Linux.
    junction = os.name == "nt" and getattr(link.lstat(), "st_reparse_tag", 0) == stat.IO_REPARSE_TAG_MOUNT_POINT
    assert link.is_symlink() or junction, "Installed SDK must link to the tested host"
    assert link.resolve(strict=True).samefile(cli.parent), "Installed SDK points at another host"


def verify(candidate, core, core_version, *, source_integration=False, evidence_dir=None, source_core=None):
    assert core.name == ("DocWenCLI.exe" if os.name == "nt" else "DocWenCLI") and core.is_file()
    core_hash = file_digest(core)
    if not source_integration:
        assert core_hash == os.environ["DOCWEN_TEST_SHA256"], "Core changed after Machine acceptance"
    record = read_json(candidate / ("SOURCE_PACKAGE.json" if source_integration else "CANDIDATE.json"))
    if source_integration:
        assert record["kind"] == "source-integration-package"
    core_source_record = None
    if source_core is not None:
        assert source_integration, "source Core is not a release-bundle approval input"
        core_source_record = read_json(source_core / "SOURCE_CORE.json")
        assert core_source_record["kind"] == "source-checkout-not-release-bundle"
        assert core_source_record["repository"] == "ZHYX91/docwen"
        assert re.fullmatch(r"[0-9a-f]{40}", core_source_record["commit"])
        assert core == (source_core / "DocWenCLI").resolve(strict=True)
        assert file_digest(core) == core_source_record["launcherSha256"]
        assert core_source_record["version"] == core_version
    archive = (candidate / record["package"]["name"]).resolve(strict=True)
    assert archive.parent == candidate
    assert file_digest(archive) == record["package"]["sha256"]
    with tarfile.open(archive, "r:gz") as tar:
        manifest = json.load(tar.extractfile("package/openclaw.plugin.json"))
    plugin_tools = manifest["toolMetadata"]
    write_tools = {name for name, metadata in plugin_tools.items() if metadata.get("optional") is True}
    read_tools = set(plugin_tools) - write_tools
    assert write_tools and "docwen_info" in read_tools
    if evidence_dir is not None:
        evidence_dir.mkdir(parents=True, exist_ok=False)
    package = read_json(Path("package.json"))
    cli = Path("node_modules/openclaw/openclaw.mjs").resolve(strict=True)
    node = shutil.which("node")
    assert node, "Node.js is required for the installed Gateway"
    with (
        tempfile.TemporaryDirectory(prefix="ocgw-") as temporary,
        conversation_provider(
            Path(temporary).resolve() / "work" / "conversation-input.docx",
            Path(temporary).resolve() / "work" / "conversation-proofread",
            read_tools, write_tools,
        ) as (provider_url, conversations),
    ):
        root = Path(temporary).resolve()
        conversation_input = root / "work" / "conversation-input.docx"
        conversation_output = root / "work" / "conversation-proofread"
        state, work = root / "state", root / "work"
        state.mkdir(mode=0o700)
        work.mkdir(mode=0o700)
        port, token = find_port(), secrets.token_hex(32)
        url = f"http://127.0.0.1:{port}"
        config = state / "openclaw.json"
        config.touch(mode=0o600)
        config.write_text(json.dumps({
            "gateway": {"mode": "local", "bind": "loopback", "port": port, "auth": {"mode": "token", "token": token}},
            "agents": {
                "ownership": "explicit",
                "defaults": {"workspace": str(work), "model": "docwen-smoke/docwen-smoke",
                             "skipBootstrap": True, "systemAgent": {"agentId": "main"}},
                "entries": {
                    "main": {"workspace": str(work)},
                    "reader": {"workspace": str(root / "reader"),
                               "tools": {"profile": "minimal", "allow": sorted(read_tools), "deny": sorted(write_tools)}},
                    "writer": {"workspace": str(root / "writer"),
                               "tools": {"deny": sorted(write_tools - {"docwen_validate_docx"})}},
                },
            },
            "models": {"providers": {"docwen-smoke": {
                "baseUrl": provider_url, "apiKey": "synthetic-fixture", "api": "openai-completions",
                "models": [{"id": "docwen-smoke", "name": "DocWen fixture", "input": ["text"],
                            "reasoning": False, "contextWindow": 131072, "maxTokens": 2048}],
            }}},
            "plugins": {"allow": ["docwen"], "entries": {"docwen": {"enabled": True, "config": {
                "binaryPath": str(core), "language": "en_US", "readTimeoutMs": 30000, "writeTimeoutMs": 120000,
                "writeTools": ["docwen_convert", "docwen_number_markdown", "docwen_split_pdf", "docwen_validate_docx"],
            }}}},
            "tools": {"profile": "full", "toolSearch": False, "alsoAllow": sorted(read_tools)},
        }), encoding="utf-8")
        env = private_environment(root, config, state)
        result = run_command([node, cli, "--version"], cwd=work, env=env, timeout=15)
        result.check_returncode()
        version = result.stdout.strip()
        assert package["devDependencies"]["openclaw"] in version, version
        # The exact digest-checked candidate is installed into empty fixture state.
        # OpenClaw requires explicit trust for a local archive in noninteractive CI.
        install = run_command(
            [node, cli, "plugins", "install", "--force", "--accept-capabilities", str(archive)],
            cwd=work, env=env, timeout=180,
        )
        if install.returncode:
            raise RuntimeError((install.stdout + install.stderr)[-5000:].replace(token, "[redacted]"))
        plugin = state / "extensions" / "docwen"
        manifest = read_json(plugin / "openclaw.plugin.json")
        assert (manifest["id"], manifest["version"]) == ("docwen", record["version"])
        dependencies = plugin / "node_modules"
        sdk = dependencies / "openclaw"
        check_sdk_link(sdk, cli)
        assert not (dependencies / "npm").exists()
        assert read_json(dependencies / "typebox" / "package.json")["version"] == package["dependencies"]["typebox"]

        log_path = root / "gateway.log"
        with log_path.open("w", encoding="utf-8") as log, owned_process(
            [node, cli, "gateway", "run"], cwd=work, env=env, stdout=log, stderr=log,
        ) as gateway:
            try:
                await_gateway(gateway, url)
                outputs = observe_round_trip(url, token, work, core_version, evidence_dir=evidence_dir)
                outputs["conversation"] = observe_conversations(
                    node, cli, work, env, conversations, conversation_input, conversation_output,
                )
                if core_source_record is not None:
                    outputs.update(observe_source_core_cases(url, token, work, source_core, core_source_record, evidence_dir))
            except BaseException:
                tail = log_path.read_text(encoding="utf-8", errors="replace")[-5000:]
                print(tail.replace(token, "[redacted]"), file=sys.stderr)
                raise
            assert gateway.poll() is None, "Gateway exited before controlled shutdown"
        status = gateway.returncode
        if os.name == "nt":
            assert status == STOP_CODE, status
        else:
            assert status in (0, -15), status
        check_sdk_link(sdk, cli)
        assert file_digest(archive) == record["package"]["sha256"]
        assert file_digest(core) == core_hash
    assert not root.exists()
    report = {
        "verification": "source-integration" if source_integration else "release-gate",
        "plugin": record["version"], "pluginSha256": record["package"]["sha256"],
        "platform": sys.platform, "coreSha256": core_hash, "sdkLinkVerified": True,
        "gatewayShutdown": "private-job-empty" if os.name == "nt" else "process-exited",
        "core": core_version, "gateway": version, "machine": "2.0", "bundle": "v3",
        "sourceUnchanged": True, "outputs": outputs, "gatewayExit": status, "privateStateRemoved": True,
    }
    if core_source_record is not None:
        report["coreSource"] = core_source_record
    if source_integration:
        report["pluginSource"] = {"commit": record["commit"], "tree": record["tree"]}
    if evidence_dir is not None:
        (evidence_dir / "acceptance.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report))


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Gateway acceptance requires Python assertions")
    if len(sys.argv) in (6, 7) and sys.argv[1] == "--source-integration":
        directory = Path(sys.argv[2]).resolve(strict=True)
        verify(directory, Path(sys.argv[3]).resolve(strict=True), sys.argv[4],
               source_integration=True, evidence_dir=Path(sys.argv[5]).resolve(),
               source_core=Path(sys.argv[6]).resolve(strict=True) if len(sys.argv) == 7 else None)
    else:
        assert len(sys.argv) == 4, "verify-gateway-roundtrip.py CANDIDATE_DIRECTORY DOCWEN_CLI CORE_VERSION"
        verify(Path(sys.argv[1]).resolve(strict=True), Path(sys.argv[2]).resolve(strict=True), sys.argv[3])
