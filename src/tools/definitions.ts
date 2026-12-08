import { Type } from "typebox";
import type { DefineToolPluginOptions, ToolPluginExecutionContext } from "openclaw/plugin-sdk/tool-plugin";

import type { docwenConfigSchema, DocWenPluginConfig } from "../config.js";
import { executeDocWenTool, MAX_PDF_PAGE_EXPRESSION_LENGTH } from "../docwen/client.js";

type DefineTools = DefineToolPluginOptions<typeof docwenConfigSchema>["tools"];
type DefineTool = Parameters<DefineTools>[0];
type DefinedTool = ReturnType<DefineTool>;

const pathValue = () =>
  Type.String({ minLength: 1, description: "Absolute path on the OpenClaw Gateway host." });
const outputDirectoryValue = () =>
  Type.String({
    minLength: 1,
    description:
      "Full path to the output folder on the Gateway computer. Choose a new folder for this operation. All generated files are saved together here.",
  });
const proofreadingProperties = () => ({
  enableSymbolPairing: Type.Optional(Type.Boolean()),
  enableSymbolCorrection: Type.Optional(Type.Boolean()),
  enableTyposRule: Type.Optional(Type.Boolean()),
  enableSensitiveWord: Type.Optional(Type.Boolean()),
});
const logicalPathValue = () =>
  Type.String({
    minLength: 1,
    description:
      "Relative path used to resolve links between supplied files, such as documents/report.md. Use forward slashes, preserve letter case, and keep colons out of the first segment. Supply each linked file explicitly.",
  });
const templateIdValue = () =>
  Type.String({
    minLength: 1,
    description:
      "Template ID returned by docwen_resources. Copy the ID exactly; a filename or template title will not work.",
  });
const typedInputValue = () =>
  Type.Union([
    Type.Object(
      {
        file: pathValue(),
        kind: Type.Literal("document"),
        role: Type.Union([Type.Literal("source"), Type.Literal("neutral_document")]),
        logicalPath: logicalPathValue(),
      },
      { additionalProperties: false },
    ),
    Type.Object(
      {
        file: pathValue(),
        kind: Type.Literal("resource"),
        role: Type.Union([
          Type.Literal("source"),
          Type.Literal("linked_resource"),
          Type.Literal("bibliography"),
          Type.Literal("citation_style"),
          Type.Literal("numbering_export_plan"),
        ]),
        logicalPath: logicalPathValue(),
      },
      { additionalProperties: false },
    ),
  ]);

function execute(toolName: string) {
  return (params: object, config: DocWenPluginConfig, context: ToolPluginExecutionContext) =>
    executeDocWenTool(toolName, params as Record<string, unknown>, config, context.signal);
}

export function defineDocWenTools(tool: DefineTool): DefinedTool[] {
  return [
    tool({
      name: "docwen_info",
      label: "Check DocWen",
      description:
        "Check DocWen health, list installed Core capabilities, and see the output formats accepted by docwen_convert. Pass capabilityId for Core inputs and options. To act, use an available OpenClaw tool with that tool's own parameters.",
      parameters: Type.Object(
        {
          capabilityId: Type.Optional(
            Type.String({
              minLength: 1,
              description: "Exact capability_id from the DocWen capability index.",
            }),
          ),
        },
        { additionalProperties: false },
      ),
      execute: execute("docwen_info"),
    }),
    tool({
      name: "docwen_inspect",
      label: "Inspect a file",
      description:
        "Identify a file's format without changing it. Use docwen_info to check conversion availability.",
      parameters: Type.Object({ file: pathValue() }, { additionalProperties: false }),
      execute: execute("docwen_inspect"),
    }),
    tool({
      name: "docwen_resources",
      label: "Browse formats and templates",
      description:
        "List formats, templates, optimizations, and heading-numbering schemes. Use docwen_info to choose a callable conversion.",
      parameters: Type.Object(
        {
          kind: Type.Union([
            Type.Literal("formats"),
            Type.Literal("optimizations"),
            Type.Literal("templates"),
            Type.Literal("numbering-schemes"),
          ]),
          id: Type.Optional(Type.String({ minLength: 1 })),
          target: Type.Optional(Type.Union([Type.Literal("docx"), Type.Literal("xlsx")])),
        },
        { additionalProperties: false },
      ),
      execute: execute("docwen_resources"),
    }),
    tool({
      name: "docwen_validate_markdown",
      label: "Check Markdown",
      description:
        "Check a Markdown document without changing it. Return the rules that ran and their finding counts.",
      parameters: Type.Object(
        {
          file: pathValue(),
          ...proofreadingProperties(),
          skipCodeBlocks: Type.Optional(Type.Boolean()),
          skipQuoteBlocks: Type.Optional(Type.Boolean()),
        },
        { additionalProperties: false },
      ),
      execute: execute("docwen_validate_markdown"),
    }),
    tool({
      name: "docwen_convert",
      label: "Convert files",
      description:
        "Convert the supplied files and save all generated files together in the chosen output folder.",
      parameters: Type.Object(
        {
          inputs: Type.Array(typedInputValue(), {
            minItems: 1,
            description:
              "Use the kinds and roles in the selected capability's input_shape, including resource for PDF or Excel when required.",
          }),
          to: Type.String({ minLength: 1, description: "Choose a conversion target from docwen_info." }),
          outputDir: outputDirectoryValue(),
          template: Type.Optional(templateIdValue()),
          optimization: Type.Optional(
            Type.String({
              minLength: 1,
              maxLength: 128,
              description: "Exact optimization resource ID advertised by an available conversion capability.",
            }),
          ),
          keepImages: Type.Optional(Type.Boolean()),
          ocr: Type.Optional(Type.Boolean()),
          ocrLanguage: Type.Optional(Type.String({ minLength: 1 })),
          removeNumbering: Type.Optional(Type.Boolean()),
          addNumbering: Type.Optional(Type.Boolean()),
          numberingScheme: Type.Optional(Type.String({ minLength: 1 })),
          proofread: Type.Optional(
            Type.Object(proofreadingProperties(), {
              additionalProperties: false,
              description:
                "Proofread the generated Word document when the selected Markdown-to-DOCX capability advertises this option. Omitted rules use the installed DocWen defaults; this does not edit or separately proofread the Markdown input.",
            }),
          ),
        },
        { additionalProperties: false },
      ),
      optional: true,
      execute: execute("docwen_convert"),
    }),
    tool({
      name: "docwen_validate_docx",
      label: "Check a Word document",
      description:
        "Check an existing DOCX and save a separate copy with comments. Requires at least one enabled proofreading rule and the DocWen validate.docx capability.",
      parameters: Type.Object(
        {
          file: pathValue(),
          outputDir: outputDirectoryValue(),
          ...proofreadingProperties(),
        },
        { additionalProperties: false },
      ),
      optional: true,
      execute: execute("docwen_validate_docx"),
    }),
    tool({
      name: "docwen_number_markdown",
      label: "Number Markdown headings",
      description:
        "Add or remove heading numbers and save the Markdown file in a new folder. Relative links keep their original text; linked files stay in their original folders.",
      parameters: Type.Object(
        {
          file: pathValue(),
          operation: Type.Union([Type.Literal("add"), Type.Literal("remove")]),
          scheme: Type.Optional(Type.String({ minLength: 1 })),
          outputDir: outputDirectoryValue(),
        },
        { additionalProperties: false },
      ),
      optional: true,
      execute: execute("docwen_number_markdown"),
    }),
    tool({
      name: "docwen_merge_pdfs",
      label: "Combine PDF files",
      description: "Combine PDF files in the given order and save the result in the chosen folder.",
      parameters: Type.Object(
        {
          inputs: Type.Array(typedInputValue(), { minItems: 2 }),
          outputDir: outputDirectoryValue(),
        },
        { additionalProperties: false },
      ),
      optional: true,
      execute: execute("docwen_merge_pdfs"),
    }),
    tool({
      name: "docwen_split_pdf",
      label: "Split a PDF",
      description:
        "Split a PDF into two files, one with the selected pages and one with the remaining pages.",
      parameters: Type.Object(
        {
          file: pathValue(),
          pages: Type.String({
            minLength: 1,
            maxLength: MAX_PDF_PAGE_EXPRESSION_LENGTH,
            pattern: "^[0-9,\\-]+$",
            description: "One-based pages or ranges such as 1,3-5. Leave at least one page unselected.",
          }),
          outputDir: outputDirectoryValue(),
        },
        { additionalProperties: false },
      ),
      optional: true,
      execute: execute("docwen_split_pdf"),
    }),
    tool({
      name: "docwen_merge_tables",
      label: "Combine spreadsheets",
      description: "Combine Excel tables by rows, columns, or cells and save the result.",
      parameters: Type.Object(
        {
          inputs: Type.Array(typedInputValue(), { minItems: 2 }),
          mode: Type.Union([Type.Literal("row"), Type.Literal("col"), Type.Literal("cell")]),
          offsetRange: Type.Optional(Type.Integer({ minimum: 0, maximum: 50 })),
          outputDir: outputDirectoryValue(),
        },
        { additionalProperties: false },
      ),
      optional: true,
      execute: execute("docwen_merge_tables"),
    }),
    tool({
      name: "docwen_merge_images_to_tiff",
      label: "Combine images into TIFF",
      description: "Combine the selected images into a TIFF and save the result.",
      parameters: Type.Object(
        {
          inputs: Type.Array(typedInputValue(), { minItems: 2 }),
          outputDir: outputDirectoryValue(),
          keepAlpha: Type.Optional(Type.Boolean()),
          mode: Type.Optional(Type.Union([Type.Literal("smart"), Type.Literal("rgb"), Type.Literal("RGB")])),
        },
        { additionalProperties: false },
      ),
      optional: true,
      execute: execute("docwen_merge_images_to_tiff"),
    }),
  ];
}
