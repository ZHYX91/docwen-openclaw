import { Type, type Static } from "typebox";
import { Check } from "typebox/value";
import { WRITE_TOOL_NAMES } from "./tools/catalog.js";

export const SUPPORTED_LANGUAGES = [
  "auto",
  "zh_CN",
  "zh_TW",
  "en_US",
  "ar_SA",
  "ja_JP",
  "ko_KR",
  "fr_FR",
  "de_DE",
  "es_ES",
  "pt_BR",
  "ru_RU",
  "vi_VN",
] as const;

export const docwenConfigSchema = Type.Object(
  {
    writeTools: Type.Optional(
      Type.Array(Type.Enum(WRITE_TOOL_NAMES), {
        uniqueItems: true,
        default: [],
      }),
    ),
    binaryPath: Type.Optional(Type.String({ minLength: 1 })),
    language: Type.Optional(
      Type.Union(
        [
          Type.Literal("auto"),
          Type.Literal("zh_CN"),
          Type.Literal("zh_TW"),
          Type.Literal("en_US"),
          Type.Literal("ar_SA"),
          Type.Literal("ja_JP"),
          Type.Literal("ko_KR"),
          Type.Literal("fr_FR"),
          Type.Literal("de_DE"),
          Type.Literal("es_ES"),
          Type.Literal("pt_BR"),
          Type.Literal("ru_RU"),
          Type.Literal("vi_VN"),
        ],
        { default: "auto" },
      ),
    ),
    readTimeoutMs: Type.Optional(Type.Integer({ minimum: 1_000, maximum: 1_800_000, default: 30_000 })),
    writeTimeoutMs: Type.Optional(Type.Integer({ minimum: 1_000, maximum: 1_800_000, default: 600_000 })),
  },
  { additionalProperties: false },
);

export type DocWenPluginConfig = Static<typeof docwenConfigSchema>;

// Host policy may select every optional tool. Never infer plugin grants from a profile.
export function canWrite(config: DocWenPluginConfig, tool: string): boolean {
  return (
    Check(docwenConfigSchema, config) &&
    Object.hasOwn(config, "writeTools") &&
    config.writeTools?.some((name) => name === tool) === true
  );
}
