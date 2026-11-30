import type { JsonObject } from "./machine-framing.js";

export class DocWenMachineError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details: JsonObject = {},
  ) {
    super(message);
    this.name = "DocWenMachineError";
  }
}
