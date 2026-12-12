import { describe, expect, it } from "vitest";
import { diagnosticSummary } from "./diagnostics.js";
import { DocWenMachineError } from "./machine-client.js";
import { newPublication, publicationFailure } from "./publication.js";

describe("shareable diagnostic snapshot", () => {
  it("ignores untrusted process-cleanup details and preserves the primary category", () => {
    const error = new DocWenMachineError("docwen_machine_timeout", "private", {
      timeoutMs: 20,
      process_cleanup: {
        code: "docwen_machine_cleanup_unconfirmed",
        reason: "private path",
        message: "private",
        nested: { token: "private" },
      },
    });
    const summary = diagnosticSummary({ error });
    expect(summary).toMatchObject({
      error_category: "timeout",
      timeout_ms: 20,
    });
    expect(summary).not.toHaveProperty("process_cleanup");
    expect(JSON.stringify(summary)).not.toContain("private");
    error.details.process_cleanup = { code: "unknown" };
    expect(diagnosticSummary({ error })).not.toHaveProperty("process_cleanup");
  });

  it("excludes arbitrary codes, nested data, paths and messages while retaining reported facts", () => {
    const secret = "PRIVATE-TOKEN-CONTENT-C:/Users/person/document.md";
    const error = new DocWenMachineError(`docwen_machine_remote:${secret}`, secret, {
      category: "internal",
      retryable: true,
      system_code: "EPERM",
      details: { content: secret, command: secret, token: secret, publication: { state: "published" } },
    });
    const publication = newPublication();
    const summary = diagnosticSummary({ error, publication });
    expect(summary).toMatchObject({
      outcome: "failed",
      publication_state: "not_published",
      retry: "review_before_retry",
      error_code: "remote_error",
      error_category: "internal",
      reported_retryable: true,
      recovery_action: "review_failure",
    });
    expect(summary).not.toHaveProperty("system_code");
    expect(JSON.stringify(summary)).not.toContain(secret);
    error.details.category = secret;
    publication.state = "published";
    expect(summary.error_category).toBe("internal");
    expect(summary.publication_state).toBe("not_published");
  });

  it("uses unknown for unsupported labels and rejects malformed values instead of serializing them", () => {
    const summary = diagnosticSummary({
      error: new DocWenMachineError("docwen_machine_remote:secret", "secret", {
        category: ["secret"],
        retryable: "yes",
        timeoutMs: "secret",
      }),
      outputCount: Number.POSITIVE_INFINITY,
      diagnosticCount: -1,
    });
    expect(summary).toMatchObject({ error_category: "unknown", output_count: 0, diagnostic_count: 0 });
    expect(summary).not.toHaveProperty("reported_retryable");
    expect(JSON.stringify(summary)).not.toContain("secret");
    expect(diagnosticSummary({ error: new DocWenMachineError("__proto__", "secret") }).error_code).toBe(
      "unknown",
    );
    expect(diagnosticSummary({ outputCount: 2_000_000 }).output_count).toBe(1_000_000);
  });

  it.each([
    ["PDF-SPLIT-INVALID-INPUT", "docwen_pdf_split_invalid_pages", "invalid_request", "check_pdf_pages"],
    [
      "PDF-SPLIT-UNSUPPORTED-SHARED-FIELDS",
      "docwen_pdf_split_shared_form_fields",
      "unsupported",
      "choose_pdf_without_shared_fields",
    ],
  ])("maps the known %s failure to an actionable public result", (code, publicCode, category, action) => {
    const summary = diagnosticSummary({
      error: new DocWenMachineError(`docwen_machine_remote:${code}`, "private PDF path", {
        retryable: false,
      }),
      publication: newPublication(),
    });
    expect(summary).toMatchObject({
      error_code: publicCode,
      error_category: category,
      recovery_action: action,
      publication_state: "not_published",
    });
    expect(JSON.stringify(summary)).not.toContain("private PDF path");
  });

  it.each([
    ["capability_unavailable", "docwen_capability_unavailable", "unavailable", "check_dependencies"],
    ["resource_unavailable", "docwen_resource_unavailable", "unavailable", "check_dependencies"],
    ["input_integrity_mismatch", "docwen_input_integrity_mismatch", "integrity", "prepare_current_source"],
  ])(
    "maps Machine query failure %s without requiring category or retry data",
    (code, publicCode, category, action) => {
      const summary = diagnosticSummary({
        error: new DocWenMachineError(`docwen_machine_remote:${code}`, "private file path"),
      });
      expect(summary).toMatchObject({
        outcome: "failed",
        error_code: publicCode,
        error_category: category,
        recovery_action: action,
      });
      expect(summary).not.toHaveProperty("reported_retryable");
      expect(JSON.stringify(summary)).not.toContain("private file path");
    },
  );

  it.each([
    ["file_empty", "invalid_request", "choose_nonempty_input"],
    ["file_container_invalid", "invalid_request", "choose_valid_input"],
    ["file_container_unsupported", "unsupported", "choose_supported_input_format"],
    ["file_container_unrecognized", "invalid_request", "inspect_input_format"],
    ["file_content_unrecognized", "invalid_request", "inspect_input_format"],
    ["file_format_confirmation_required", "invalid_request", "check_file_extension"],
    ["unsupported_format", "unsupported", "choose_supported_input_format"],
  ])("explains the file admission failure %s using fixed public fields", (code, category, action) => {
    const secret = "/private/original.docx";
    const summary = diagnosticSummary({
      error: new DocWenMachineError(`docwen_machine_remote:${code}`, `Private input: ${secret}`, {
        category: "invalid_request",
        details: { file: secret, admission: { reason_message: secret } },
      }),
      publication: newPublication(),
    });
    expect(summary).toMatchObject({
      outcome: "failed",
      publication_state: "not_published",
      error_code: `docwen_${code}`,
      error_category: category,
      recovery_action: action,
    });
    expect(JSON.stringify(summary)).not.toContain(secret);
  });

  it("keeps other Core admission details out of the failure result", () => {
    const summary = diagnosticSummary({
      error: new DocWenMachineError("docwen_machine_remote:invalid_input", "private content", {
        category: "invalid_request",
      }),
    });
    expect(summary).toMatchObject({ error_code: "remote_error", recovery_action: "check_inputs" });
    expect(JSON.stringify(summary)).not.toContain("private content");
  });

  it("allows fixed delivery notices and counts repeated occurrences without leaking evidence", () => {
    const publication = newPublication();
    publication.state = "published";
    const codes = [
      "MD2DOCX-NOTE-FIELD-UPDATE-REQUIRED",
      "MD2DOCX-EMBED-SOURCE-MISSING",
      "DOCX2MD-NOTE-DEFINITION-LOSS",
      "DOCX2MD-TABLE-ROLES-STALE",
      "POSTPROCESS_PROOFREAD_SKIPPED",
    ];
    const completedDiagnostics = [
      ...codes
        .slice(0, -1)
        .map((code) => ({ severity: "warning", code, message: "private document contents" })),
      { severity: "info", code: codes.at(-1) },
      { severity: "warning", code: codes[2], source: { path: "private file path" } },
      { severity: "error", code: codes[0] },
      { severity: "warning", code: "private arbitrary code" },
      { code: "private without severity" },
    ];

    const summary = diagnosticSummary({ publication, completedDiagnostics, outputCount: 1 });
    expect(summary).toMatchObject({
      outcome: "warning",
      publication_state: "published",
      retry: "do_not_retry",
      recovery_action: "review_output_quality",
      output_count: 1,
      diagnostic_count: completedDiagnostics.length,
      warning_codes: [],
      warning_count: 0,
      quality_warning_codes: [...codes, "other_quality_warning"],
      quality_warning_count: 8,
    });
    expect(JSON.stringify(summary)).not.toContain("private");
    expect(
      diagnosticSummary({
        publication,
        completedDiagnostics: [{ severity: "warning", code: "private arbitrary code" }],
      }),
    ).toMatchObject({
      outcome: "warning",
      quality_warning_codes: ["other_quality_warning"],
      quality_warning_count: 1,
      recovery_action: "review_output_quality",
    });

    publication.state = "unconfirmed";
    const uncertain = diagnosticSummary({ publication, completedDiagnostics });
    expect(uncertain).not.toHaveProperty("quality_warning_codes");
    expect(uncertain.recovery_action).toBe("review_recovery_paths");
  });

  it("preserves system failure facts through nested output wrappers without exporting the raw error", () => {
    const publication = newPublication();
    const error = Object.assign(new Error("secret filename and body"), { code: "ENOSPC", path: "secret" });
    const wrapped = publicationFailure(publicationFailure(error, publication), publication);
    const summary = diagnosticSummary({ error: wrapped, publication });
    expect(summary).toMatchObject({
      system_code: "ENOSPC",
      error_category: "resource_exhausted",
      recovery_action: "check_storage_space",
    });
    expect(JSON.stringify(summary)).not.toContain("secret");
  });

  it("gives publication facts precedence over error and retry claims, and snapshots cleanup codes", () => {
    const publication = newPublication();
    publication.state = "published";
    publication.warnings.push({ code: "lock_cleanup_failed", message: "secret", path: "secret" });
    const summary = diagnosticSummary({
      error: new DocWenMachineError("docwen_machine_timeout", "secret", { timeoutMs: 1200 }),
      publication,
      outputCount: 2,
    });
    expect(summary).toMatchObject({
      outcome: "warning",
      retry: "do_not_retry",
      output_count: 2,
      recovery_action: "review_cleanup_keep_outputs",
      warning_codes: ["lock_cleanup_failed"],
      timeout_ms: 1200,
    });
    publication.warnings[0]!.code = "staging_cleanup_failed";
    expect(summary.warning_codes).toEqual(["lock_cleanup_failed"]);
    publication.state = "unconfirmed";
    publication.recovery = { destination: "secret", staging: "secret" };
    const uncertain = diagnosticSummary({ publication });
    expect(uncertain).toMatchObject({
      outcome: "unconfirmed",
      retry: "do_not_retry",
      recovery_action: "review_recovery_paths",
    });
    expect(JSON.stringify([summary, uncertain])).not.toContain("secret");
  });

  it.each([
    ["docwen_source_changed", "prepare_current_source"],
    ["docwen_output_changed", "review_current_destination"],
    ["docwen_output_exists", "choose_new_output_directory"],
    ["docwen_output_busy", "wait_for_active_writer"],
    ["docwen_binary_path_required", "check_binary_configuration"],
    ["docwen_machine_incompatible_version", "check_compatibility"],
  ])("provides a cause-specific recovery action for %s", (code, action) => {
    const error = new DocWenMachineError(code, "secret");
    expect(diagnosticSummary({ error }).recovery_action).toBe(action);
  });

  it("does not infer a local failure code from arbitrary error text", () => {
    expect(diagnosticSummary({ error: new Error("docwen_binary_path_required") })).toMatchObject({
      error_code: "unknown",
      error_category: "unknown",
    });
  });

  it("preserves cancellation classification through publication failure", () => {
    const publication = newPublication();
    const error = publicationFailure(new DOMException("secret", "AbortError"), publication);
    expect(diagnosticSummary({ error, publication })).toMatchObject({
      error_category: "cancelled",
      publication_state: "not_published",
    });
  });
});
