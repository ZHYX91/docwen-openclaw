import { DocWenMachineError, machineCleanupDetails, type JsonObject } from "./machine-client.js";
import type { Publication, PublicationWarning } from "./publication.js";

const LOCAL_FAILURES: Record<string, { category: string; action: string }> = {};
function register(category: string, action: string, codes: readonly string[]): void {
  for (const code of codes) LOCAL_FAILURES[code] = { category, action };
}

register("permission", "review_write_permissions", ["docwen_write_not_authorized"]);
register("invalid_request", "check_inputs", [
  "docwen_invalid_parameter",
  "docwen_invalid_input_role",
  "docwen_invalid_logical_path",
  "docwen_duplicate_input",
  "docwen_duplicate_logical_path",
  "docwen_path_not_absolute",
  "docwen_input_not_regular_file",
  "docwen_number_remove_rejects_scheme",
]);
register("invalid_request", "check_pdf_pages", ["docwen_invalid_pages"]);
register("invalid_request", "enable_proofreading_rules", ["docwen_proofread_no_rules_enabled"]);
register("unsupported", "check_capabilities", [
  "docwen_capability_ambiguous",
  "docwen_capability_input_unsupported",
  "docwen_capability_not_found",
  "docwen_capability_unsupported",
  "docwen_option_unsupported",
  "docwen_target_unsupported",
  "docwen_tool_unsupported",
  "docwen_resource_not_found",
]);
register("unsupported", "check_file_extension", ["docwen_media_type_unknown"]);
register("unsupported", "choose_supported_host", ["docwen_machine_host_unsupported"]);
register("unsupported", "choose_supported_filesystem", ["docwen_output_filesystem_unsupported"]);
register("output_failed", "check_output_directory", ["docwen_output_preflight_failed"]);
register("unavailable", "check_dependencies", ["docwen_capability_unavailable"]);
register("configuration", "check_binary_configuration", [
  "docwen_binary_name_invalid",
  "docwen_binary_not_executable",
  "docwen_binary_not_file",
  "docwen_binary_not_found",
  "docwen_binary_path_must_be_absolute",
  "docwen_binary_path_required",
  "docwen_machine_spawn_failed",
]);
register("protocol", "check_compatibility", [
  "docwen_machine_incompatible_version",
  "docwen_machine_protocol_error",
  "docwen_validation_report_invalid",
  "docwen_bundle_shape_invalid",
]);
register("resource_exhausted", "review_limits", [
  "docwen_machine_output_limit",
  "docwen_machine_frame_too_large",
]);
register("integrity", "review_failure", ["docwen_machine_integrity_error"]);
register("timeout", "review_timeout", ["docwen_machine_timeout"]);
register("cleanup", "review_process_cleanup", ["docwen_machine_recovery_pending"]);
register("cleanup", "review_failure", ["docwen_machine_cleanup_unconfirmed"]);
register("cancelled", "review_before_retry", ["docwen_machine_cancelled"]);
register("conflict", "prepare_current_source", ["docwen_source_changed"]);
register("conflict", "review_current_destination", ["docwen_output_changed"]);
register("conflict", "choose_new_output_directory", ["docwen_output_exists"]);
register("conflict", "wait_for_active_writer", ["docwen_output_busy"]);
register("invalid_request", "choose_new_output_directory", [
  "docwen_output_not_directory",
  "docwen_output_too_broad",
]);
register("output_failed", "review_failure", ["docwen_output_failed", "docwen_output_lock_failed"]);

const SYSTEM_FAILURES: Record<string, { category: string; action: string }> = {
  EACCES: { category: "permission", action: "check_path_permissions" },
  EPERM: { category: "permission", action: "check_path_permissions" },
  EROFS: { category: "permission", action: "choose_writable_destination" },
  ENOENT: { category: "invalid_request", action: "check_input_and_output_paths" },
  ENOSPC: { category: "resource_exhausted", action: "check_storage_space" },
  EDQUOT: { category: "resource_exhausted", action: "check_storage_space" },
  ENOTSUP: { category: "unsupported", action: "choose_supported_filesystem" },
  ENOSYS: { category: "unsupported", action: "choose_supported_filesystem" },
  EXDEV: { category: "unsupported", action: "choose_supported_filesystem" },
  ELOCKLOST: { category: "conflict", action: "review_current_destination" },
  EBUSY: { category: "conflict", action: "review_busy_paths" },
};

const REMOTE_CATEGORIES = new Set([
  "invalid_request",
  "unsupported",
  "unavailable",
  "dependency",
  "security",
  "conflict",
  "timeout",
  "resource_exhausted",
  "conversion_failed",
  "internal",
]);
const REMOTE_ACTIONS: Record<string, string> = {
  invalid_request: "check_inputs",
  unsupported: "check_capabilities",
  unavailable: "check_dependencies",
  dependency: "check_dependencies",
  conflict: "prepare_current_source",
  timeout: "review_timeout",
  resource_exhausted: "review_limits",
};
const REMOTE_FAILURES = new Map([
  [
    "docwen_machine_remote:proofread_no_rules_enabled",
    {
      code: "docwen_proofread_no_rules_enabled",
      category: "invalid_request",
      action: "enable_proofreading_rules",
    },
  ],
  [
    "docwen_machine_remote:capability_unavailable",
    { code: "docwen_capability_unavailable", category: "unavailable", action: "check_dependencies" },
  ],
  [
    "docwen_machine_remote:resource_unavailable",
    { code: "docwen_resource_unavailable", category: "unavailable", action: "check_dependencies" },
  ],
  [
    "docwen_machine_remote:input_integrity_mismatch",
    { code: "docwen_input_integrity_mismatch", category: "integrity", action: "prepare_current_source" },
  ],
  [
    "docwen_machine_remote:file_empty",
    { code: "docwen_file_empty", category: "invalid_request", action: "choose_nonempty_input" },
  ],
  [
    "docwen_machine_remote:file_container_invalid",
    { code: "docwen_file_container_invalid", category: "invalid_request", action: "choose_valid_input" },
  ],
  [
    "docwen_machine_remote:file_container_unsupported",
    {
      code: "docwen_file_container_unsupported",
      category: "unsupported",
      action: "choose_supported_input_format",
    },
  ],
  [
    "docwen_machine_remote:file_container_unrecognized",
    {
      code: "docwen_file_container_unrecognized",
      category: "invalid_request",
      action: "inspect_input_format",
    },
  ],
  [
    "docwen_machine_remote:file_content_unrecognized",
    { code: "docwen_file_content_unrecognized", category: "invalid_request", action: "inspect_input_format" },
  ],
  [
    "docwen_machine_remote:file_format_confirmation_required",
    {
      code: "docwen_file_format_confirmation_required",
      category: "invalid_request",
      action: "check_file_extension",
    },
  ],
  [
    "docwen_machine_remote:unsupported_format",
    { code: "docwen_unsupported_format", category: "unsupported", action: "choose_supported_input_format" },
  ],
  [
    "docwen_machine_remote:PDF-SPLIT-INVALID-INPUT",
    { code: "docwen_pdf_split_invalid_pages", category: "invalid_request", action: "check_pdf_pages" },
  ],
  [
    "docwen_machine_remote:PDF-SPLIT-UNSUPPORTED-SHARED-FIELDS",
    {
      code: "docwen_pdf_split_shared_form_fields",
      category: "unsupported",
      action: "choose_pdf_without_shared_fields",
    },
  ],
]);
const WARNING_CODES = new Set([
  "staging_cleanup_failed",
  "lock_cleanup_failed",
  "staging_cleanup_deferred",
  "staging_changed",
]);
const QUALITY_WARNING_SEVERITIES = new Map([
  ["MD2DOCX-NOTE-FIELD-UPDATE-REQUIRED", "warning"],
  ["MD2DOCX-EMBED-SOURCE-MISSING", "warning"],
  ["DOCX2MD-NOTE-DEFINITION-LOSS", "warning"],
  ["DOCX2MD-TABLE-ROLES-STALE", "warning"],
  // Core emits an informational diagnostic when all requested checks are disabled.
  ["POSTPROCESS_PROOFREAD_SKIPPED", "info"],
]);
const PROCESS_CLEANUP_REASONS = new Set([
  "windows_wrapper_kill_failed",
  "linux_owner_unconfirmed",
  "child_close_timeout",
  "unknown",
]);

function member(value: unknown, values: Set<string>): string | undefined {
  return typeof value === "string" && values.has(value) ? value : undefined;
}

function boundedCount(value: number): number {
  return Number.isSafeInteger(value) && value >= 0 ? Math.min(value, 1_000_000) : 0;
}

/** Shareable snapshot. Never serialize errors, result payloads or arbitrary fields here. */
export function diagnosticSummary({
  error,
  publication,
  warnings = publication?.warnings ?? [],
  outputCount = 0,
  completedDiagnostics = [],
  diagnosticCount = completedDiagnostics.length,
  markdownChecksSkipped = false,
}: {
  error?: unknown;
  publication?: Publication;
  warnings?: PublicationWarning[];
  outputCount?: number;
  diagnosticCount?: number;
  completedDiagnostics?: readonly JsonObject[];
  markdownChecksSkipped?: boolean;
} = {}): JsonObject {
  const machineError = error instanceof DocWenMachineError ? error : undefined;
  const candidate = machineError?.code;
  const local =
    typeof candidate === "string" && Object.hasOwn(LOCAL_FAILURES, candidate)
      ? LOCAL_FAILURES[candidate]
      : undefined;
  const remote = typeof candidate === "string" && candidate.startsWith("docwen_machine_remote:");
  const remoteFailure = candidate === undefined ? undefined : REMOTE_FAILURES.get(candidate);
  const reportedCategory = remote ? member(machineError?.details.category, REMOTE_CATEGORIES) : undefined;
  const systemCandidate =
    machineError?.details.system_code ??
    (error && typeof error === "object" && "code" in error ? error.code : undefined);
  const system =
    !remote && typeof systemCandidate === "string" && Object.hasOwn(SYSTEM_FAILURES, systemCandidate)
      ? SYSTEM_FAILURES[systemCandidate]
      : undefined;
  const cancelled = error instanceof Error && error.name === "AbortError";
  const category =
    remoteFailure?.category ??
    reportedCategory ??
    system?.category ??
    local?.category ??
    (cancelled ? "cancelled" : "unknown");
  const summary: JsonObject = {
    schema: "docwen.openclaw-diagnostic.v1",
    outcome: error !== undefined ? "failed" : warnings.length ? "warning" : "success",
    publication_state: publication?.state ?? "not_applicable",
    retry: publication?.retry ?? "review_before_retry",
    output_count: boundedCount(outputCount),
    diagnostic_count: boundedCount(diagnosticCount),
    warning_count: boundedCount(warnings.length),
    warning_codes: [...new Set(warnings.flatMap(({ code }) => member(code, WARNING_CODES) ?? []))],
    recovery_action:
      error !== undefined
        ? (system?.action ??
          local?.action ??
          remoteFailure?.action ??
          (reportedCategory ? REMOTE_ACTIONS[reportedCategory] : undefined) ??
          "review_failure")
        : warnings.length
          ? "review_cleanup"
          : "none",
  };
  if (error !== undefined) {
    const cleanup = machineCleanupDetails(error);
    if (cleanup?.code === "docwen_machine_cleanup_unconfirmed") {
      summary.process_cleanup = {
        code: "docwen_machine_cleanup_unconfirmed",
        reason: member(cleanup.reason, PROCESS_CLEANUP_REASONS) ?? "unknown",
      };
    }
    summary.error_code =
      remoteFailure?.code ??
      (local ? candidate : remote ? "remote_error" : cancelled ? "cancelled" : "unknown");
    summary.error_category = category;
    if (system) summary.system_code = systemCandidate;
    if (remote && typeof machineError?.details.retryable === "boolean") {
      // A producer's claim cannot authorize another local write.
      summary.reported_retryable = machineError.details.retryable;
    }
    const timeout = machineError?.details.timeoutMs;
    if (
      candidate === "docwen_machine_timeout" &&
      typeof timeout === "number" &&
      Number.isSafeInteger(timeout) &&
      timeout >= 0 &&
      timeout <= 86_400_000
    ) {
      summary.timeout_ms = timeout;
    }
  }
  if (publication?.state === "published") {
    const qualityWarningCodes = new Set<string>();
    let qualityWarningCount = 0;
    for (const { code, severity } of completedDiagnostics) {
      const known =
        typeof code === "string" &&
        typeof severity === "string" &&
        QUALITY_WARNING_SEVERITIES.get(code) === severity;
      if (!known && severity !== "warning" && severity !== "error") continue;
      qualityWarningCodes.add(known ? code : "other_quality_warning");
      qualityWarningCount++;
    }
    summary.quality_warning_count = boundedCount(qualityWarningCount);
    summary.quality_warning_codes = [...qualityWarningCodes];
    summary.outcome = publication.warnings.length || qualityWarningCount ? "warning" : "success";
    summary.retry = "do_not_retry";
    summary.recovery_action = publication.warnings.length
      ? "review_cleanup_keep_outputs"
      : qualityWarningCount
        ? "review_output_quality"
        : "open_result";
  } else if (publication?.state === "unconfirmed") {
    summary.outcome = "unconfirmed";
    summary.retry = "do_not_retry";
    summary.recovery_action = "review_recovery_paths";
  } else if (!publication && error === undefined && markdownChecksSkipped) {
    summary.outcome = "warning";
    summary.quality_warning_count = 1;
    summary.quality_warning_codes = ["markdown_proofread_skipped"];
    if (!warnings.length) summary.recovery_action = "enable_proofreading_rules";
  }
  if (warnings.some((w) => w.code === "staging_cleanup_deferred" || w.code === "staging_changed")) {
    summary.retry = "do_not_retry";
    summary.recovery_action = warnings.some((w) => w.code === "staging_cleanup_deferred")
      ? "review_process_cleanup"
      : "review_recovery_paths";
  }
  return summary;
}
