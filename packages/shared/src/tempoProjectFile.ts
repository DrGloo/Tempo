import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";

import { TempoProjectFile, TEMPO_PROJECT_FILE_SCHEMA_URL } from "@drgloo/contracts";

import { fromLenientJson } from "./schemaJson.ts";

export const TempoProjectFileFromJson = fromLenientJson(TempoProjectFile);

const decodeT3ProjectFile = Schema.decodeExit(TempoProjectFileFromJson);

export function parseT3ProjectFile(contents: string): TempoProjectFile | null {
  const decoded = decodeT3ProjectFile(contents);
  return Exit.isSuccess(decoded) ? decoded.value : null;
}

export function buildT3ProjectFileJsonSchema(): Record<string, unknown> {
  const document = Schema.toJsonSchemaDocument(TempoProjectFile, { onExcessProperty: "error" });
  const jsonSchema: Record<string, unknown> = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: TEMPO_PROJECT_FILE_SCHEMA_URL,
    ...document.schema,
  };
  if (document.definitions && Object.keys(document.definitions).length > 0) {
    jsonSchema.$defs = document.definitions;
  }
  return jsonSchema;
}
