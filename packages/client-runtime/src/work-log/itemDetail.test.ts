import { describe, expect, it } from "vite-plus/test";
import { ThreadId, TurnItemId } from "@drgloo/contracts/baseSchemas";
import type { OrchestrationV2TurnItem } from "@drgloo/contracts/orchestrationV2";
import { ProviderDriverKind } from "@drgloo/contracts/providerInstance";
import * as DateTime from "effect/DateTime";

import {
  fileReadExcerpt,
  isJsonToolText,
  turnItemOutputImages,
  turnItemOutputText,
} from "./itemDetail.ts";

describe("isJsonToolText", () => {
  it.each([
    ['{"screenshot":{"mimeType":"image/png"}}', true],
    ['[{"threadId":"thread-1"}]', true],
    ['{\n\n  "status": "completed"\n}', true],
    ['{\n  "count": 1\n}\n\n{\n  "count": 2\n}', true],
    ["false", true],
    ["null", true],
    ["42", true],
    ['"completed"', true],
    ['{"partial":', false],
    ['{"count":1}\n\nFinished.', false],
    ["No output.", false],
    ["", false],
    ['\n{"a":1}\n{"b":2}', true],
    ['-1\n\n"done"', true],
    ["src/a.ts(1,2): error TS2304\n\nFound 1 error.", false],
  ] as const)("classifies %j as JSON: %s", (text, expected) => {
    expect(isJsonToolText(text)).toBe(expected);
  });
});

function toolItem(output: unknown): Extract<OrchestrationV2TurnItem, { type: "dynamic_tool" }> {
  return {
    id: TurnItemId.make("images"),
    threadId: ThreadId.make("thread"),
    runId: null,
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: 1,
    status: "completed",
    title: null,
    startedAt: null,
    completedAt: null,
    updatedAt: DateTime.makeUnsafe("2026-10-01T00:00:00Z"),
    type: "dynamic_tool",
    toolName: "screenshots",
    input: {},
    output,
  };
}

describe("fileReadExcerpt", () => {
  const path = "/repo/src/main.ts";
  const excerpt = { path, startLine: 21, lines: ["  const rows = [", "", "\t];"] };

  it.each([
    {
      output: {
        type: "text",
        file: { filePath: path, startLine: 21, numLines: 3, content: "  const rows = [\n\n\t];\n" },
      },
    },
    { output: "   21\t  const rows = [\n   22\t\n   23\t\t];" },
    {
      output: [
        {
          type: "text",
          text: `Read file ${path}, lines 21-23\r\n21:   const rows = [\r\n22:\r\n23: \t];`,
        },
      ],
    },
  ])("keeps the original indentation, blank lines, and offset in %j", ({ output }) => {
    const item = { ...toolItem(output), toolName: "Read", input: { file_path: path } };
    expect(fileReadExcerpt(item)).toEqual(excerpt);
  });

  const body = "  const rows = [\n\n\t];";
  it.each([
    { name: "Cursor SDK", output: { content: body + "\n", totalLines: 4, fileSize: 22 } },
    {
      name: "Claude structured",
      output: {
        type: "text",
        file: { filePath: path, content: body, startLine: 1, numLines: 3, totalLines: 3 },
      },
    },
    {
      name: "Antigravity's child projection",
      output: "1:   const rows = [\n2:\n3: \t];",
      input: { Path: path, path },
    },
    { name: "Pi plain text", output: body },
    {
      name: "Kiro's ACP file envelope",
      output: {
        message:
          '<file name="' +
          path +
          '" language="typescript" >\n<content>\n' +
          body +
          "\n</content>\n</file>",
      },
    },
    { name: "Muse tool output", output: body, toolName: "read_file" },
    {
      name: "fx numbered ACP text",
      output: [
        {
          type: "content",
          content: {
            type: "text",
            text:
              "<path>" + path + "</path>\n<content>\n1\t  const rows = [\n2\t\n3\t\t];\n</content>",
          },
        },
      ],
    },
    { name: "generic ACP raw output", output: { content: body } },
    {
      name: "OpenCode 2",
      output: [
        {
          type: "text",
          text: "Read file " + path + ", lines 1-3\n1:   const rows = [\n2:\n3: \t];",
        },
      ],
    },
  ])("shows a whole $name read without line numbers", ({ output, input, toolName }) => {
    expect(
      fileReadExcerpt({
        ...toolItem(output),
        toolName: toolName ?? "Read",
        input: input ?? { path },
      }),
    ).toEqual({ path, startLine: null, lines: excerpt.lines });
  });

  const openCodeRef = {
    driver: ProviderDriverKind.make("opencode"),
    nativeId: "read",
    strength: "strong",
  } as const;
  it.each([
    {
      text: body,
      note: "[Showing lines 21-23 of 100. Use offset=24 to continue.]",
      input: { path, offset: 21 },
      nativeItemRef: null,
      startLine: 21,
    },
    {
      text: "1:   const rows = [\n2:\n3: \t];",
      note: "(Output capped at 50 KB. Showing lines 1-3. Use offset=4 to continue.)",
      input: { filePath: path },
      nativeItemRef: null,
      startLine: 1,
    },
    {
      text: "21:   const rows = [\n22:\n23: \t];",
      note: "(Showing lines 21-23 of 100. Use offset=24 to continue.)\n\n<system-reminder>\nProject instructions\n</system-reminder>",
      input: { filePath: path, offset: 21 },
      nativeItemRef: openCodeRef,
      startLine: 21,
    },
  ])(
    "keeps the continuation note $note separate from the file content",
    ({ text, note, input, nativeItemRef, startLine }) => {
      const item = { ...toolItem(text + "\n\n" + note), toolName: "read", input, nativeItemRef };
      expect(fileReadExcerpt(item)).toEqual({ ...excerpt, startLine, note });
    },
  );

  it("shows the available lines from an fx preview clipped before the closing tag", () => {
    const item = {
      ...toolItem("<path>" + path + "</path>\n<content>\n21\t  const rows = [\n22\t"),
      toolName: "Read",
      input: { path, start_line: 21, line_count: 3 },
    };
    expect(fileReadExcerpt(item)).toEqual({
      path,
      startLine: 21,
      lines: excerpt.lines.slice(0, 2),
    });
  });

  it("leaves tab-separated values in the source of an unnumbered read", () => {
    const item = {
      ...toolItem("1\tred\n2\tblue\n"),
      toolName: "Read",
      input: { path: "colors.tsv" },
    };
    expect(fileReadExcerpt(item)).toEqual({
      path: "colors.tsv",
      startLine: null,
      lines: ["1\tred", "2\tblue"],
    });
  });

  it("keeps an EOF marker that belongs to an unnumbered file read", () => {
    const item = {
      ...toolItem("intro\n\n(End of file - total 50 lines)\n\nmore markdown text after example"),
      toolName: "read",
      input: { path: "/repo/docs.md" },
    };
    expect(fileReadExcerpt(item)).toEqual({
      path: "/repo/docs.md",
      startLine: null,
      lines: [
        "intro",
        "",
        "(End of file - total 50 lines)",
        "",
        "more markdown text after example",
      ],
    });
  });

  it("keeps a system reminder after the EOF footer as a note", () => {
    const note = "<system-reminder>\nProject instructions\n</system-reminder>";
    const item = {
      ...toolItem("1:   const rows = [\n2:\n3: \t];\n\n(End of file - total 3 lines)\n\n" + note),
      toolName: "read",
      input: { filePath: path },
    };
    expect(fileReadExcerpt(item)).toEqual({ ...excerpt, startLine: null, note });
  });

  it("removes line prefixes from OpenCode reads without an EOF footer", () => {
    const item = {
      ...toolItem("1: hello\n2: </content> literal\n3: world"),
      toolName: "read",
      input: { filePath: path },
    };
    expect(fileReadExcerpt({ ...item, nativeItemRef: openCodeRef })).toEqual({
      path,
      startLine: null,
      lines: ["hello", "</content> literal", "world"],
    });
    expect(fileReadExcerpt(item)?.lines).toEqual(["1: hello", "2: </content> literal", "3: world"]);
  });

  it("omits startLine for an empty file read", () => {
    const output = {
      type: "text",
      file: { filePath: path, content: "", startLine: 1, numLines: 0, totalLines: 10 },
    };
    expect(
      fileReadExcerpt({ ...toolItem(output), toolName: "Read", input: { file_path: path } }),
    ).toEqual({ path, startLine: null, lines: [] });
  });

  it.each([
    `Read file ${path}, lines 21-23\n21: first\n23: third`,
    `Read file ${path}, lines 21-22\n21: first\n22: second\nOutput truncated`,
    "The file could not be read.",
  ])("keeps unrecognized output available as text: %j", (output) => {
    const item = toolItem(output);
    expect(fileReadExcerpt(item)).toBeNull();
  });
});

describe("tool image output parsing", () => {
  it.each(["image-only", "summary", "json"] as const)(
    "keeps structured fields beside %s content",
    (shape) => {
      const content = [
        { type: "image", mimeType: "image/png" },
        ...(shape === "image-only"
          ? []
          : [{ type: "text", text: shape === "summary" ? "Sunny" : '{"temp":21}' }]),
      ];
      for (const structuredContent of [
        { temp: 21 },
        { type: "text", text: "Sunny", temp: 21 },
        { content: [{ type: "text", text: "Sunny" }], temp: 21 },
      ]) {
        const item = toolItem({ structuredContent, content });
        expect(turnItemOutputText(item)).toBe(JSON.stringify(structuredContent, null, 2));
        expect(turnItemOutputImages(item)).toHaveLength(1);
      }
      for (const structuredContent of [null, {}, [], ""]) {
        const item = toolItem({ structuredContent, content: [{ type: "text", text: "Sunny" }] });
        expect(turnItemOutputText(item)).toBe("Sunny");
      }
      expect(
        turnItemOutputText(
          toolItem({
            content: [{ type: "text", text: "File contents" }],
            structuredContent: { path: "read.ts", ready: true },
          }),
        ),
      ).toBe("File contents");
    },
  );
  it.each(["array", "content", "structured"] as const)(
    "keeps markers for images beyond the served positions in %s output",
    (shape) => {
      // Detail responses retain image metadata after the server strips image bytes.
      const image = { type: "image", mimeType: "image/png" };
      const blocks = Array.from({ length: 8 }, () => ({ ...image }));
      const wrap = (content: unknown[]) =>
        shape === "array"
          ? content
          : shape === "structured"
            ? { content, structuredContent: { temp: 21 } }
            : { content };
      const withinLimit = toolItem(wrap(blocks));
      expect(turnItemOutputText(withinLimit)).toBe(
        shape === "structured" ? '{\n  "temp": 21\n}' : null,
      );
      expect(turnItemOutputImages(withinLimit)).toHaveLength(8);

      const overflow = toolItem(
        wrap([
          ...blocks,
          { type: "text", text: "Two additional screenshots:" },
          { ...image, sizeBytes: 100 },
          { type: "image", source: { type: "base64", media_type: "image/jpeg" } },
        ]),
      );
      expect(turnItemOutputImages(overflow)).toHaveLength(8);
      expect(turnItemOutputText(overflow)).toBe(
        (shape === "structured" ? '{\n  "temp": 21\n}' : "Two additional screenshots:") +
          "\n[image]\n[image]",
      );
    },
  );
});

describe("tool text output formatting", () => {
  it.each([
    ['{"a":1}\n\n{"b":2}', '{\n  "a": 1\n}\n\n{\n  "b": 2\n}'],
    ['{"a":1}\nnot json\n{"b":2}', '{"a":1}\nnot json\n{"b":2}'],
  ])("formats %j line by line only when every line is JSON", (text, expected) => {
    expect(turnItemOutputText(toolItem({ content: [{ type: "text", text }] }))).toBe(expected);
  });

  it("shows the lines of a structured file read past the excerpt cap, not its JSON", () => {
    const filePath = "/repo/src/main.ts";
    const content = Array.from({ length: 2_001 }, (_, index) => `line ${index + 1}`).join("\n");
    const item = {
      ...toolItem({ type: "text", file: { filePath, content, startLine: 1, numLines: 2_001 } }),
      toolName: "Read",
      input: { file_path: filePath },
    };
    expect(turnItemOutputText(item)).toBe(content);
  });

  it.each([
    '{"id":1234567890123456789,"name":"x"}',
    '{"id":1}\n{"id":-9007199254740993}',
    '{"id":9.007199254740993e15}',
    '{"id":1e309}',
  ])("keeps %j as returned when parsing would change a number", (text) => {
    expect(turnItemOutputText(toolItem({ content: [{ type: "text", text }] }))).toBe(text);
  });

  it.each(['{"id":42,"note":"12345678901234567890"}', '{"ratio":0.1234567890123456789}'])(
    "still pretty-prints %j",
    (text) => {
      expect(turnItemOutputText(toolItem({ content: [{ type: "text", text }] }))).toBe(
        JSON.stringify(JSON.parse(text), null, 2),
      );
    },
  );
});

describe("MCP app tool output", () => {
  it("shows the tool result, not the app wrapper", () => {
    const text = "Notice\nview\tcount\n/home\t42";
    const item = toolItem({
      tempoMcpApp: {
        attachmentId: "app-html",
        server: "repro",
        tool: "aggregate_rum_events",
        resourceUri: "ui://repro/dataviz",
      },
      result: { content: [{ type: "text", text }] },
    });
    expect(turnItemOutputText(item)).toBe(text);
  });

  it("reads a result with metadata and marks images it cannot preview", () => {
    const item = toolItem({
      tempoMcpApp: {
        attachmentId: "app-html",
        server: "repro",
        tool: "chart",
        resourceUri: "ui://repro/chart",
      },
      result: {
        content: [
          { type: "text", text: "chart" },
          { type: "image", mimeType: "image/png", data: "iVBORw0KGgo=" },
        ],
        _meta: { "ui/resourceUri": "ui://repro/chart" },
      },
    });
    expect(turnItemOutputText(item)).toBe("chart\n[image]");

    const bounded = toolItem({
      tempoMcpApp: {
        attachmentId: "app-html",
        server: "repro",
        tool: "chart",
        resourceUri: "ui://repro/chart",
      },
      result: [
        { type: "text", text: "chart" },
        { type: "image", mimeType: "image/png" },
      ],
    });
    expect(turnItemOutputText(bounded)).toBe("chart\n[image]");
  });
});

describe("file search output text", () => {
  function searchItem(
    results: Extract<OrchestrationV2TurnItem, { type: "file_search" }>["results"],
  ): OrchestrationV2TurnItem {
    const {
      toolName: _toolName,
      input: _input,
      output: _output,
      ...base
    } = toolItem(null) as Extract<OrchestrationV2TurnItem, { type: "dynamic_tool" }>;
    return { ...base, type: "file_search", pattern: "needle", results };
  }

  it("prints matches under one heading per file", () => {
    expect(
      turnItemOutputText(
        searchItem([
          { fileName: "src/one.ts", line: 2, preview: "  const needle = 1;" },
          { fileName: "src/two.ts", line: 7, column: 3, preview: "needle()" },
          { fileName: "src/one.ts", line: 9, preview: "return needle;" },
        ]),
      ),
    ).toBe("src/one.ts\n2:   const needle = 1;\n9: return needle;\n\nsrc/two.ts\n7:3: needle()");
  });

  it("keeps a plain file list one path per line", () => {
    expect(turnItemOutputText(searchItem([{ fileName: "a.ts" }, { fileName: "b.ts" }]))).toBe(
      "a.ts\nb.ts",
    );
  });
});
