import type { EditPredictRequest } from "@pierre/diffs/edit";
import { EnvironmentId } from "@drgloo/contracts/baseSchemas";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  computeEditPredictionResponse,
  createInlineSuggestionProvider,
  matchCachedPrediction,
  WorkspaceEditHistoryRing,
} from "./inlineSuggestions";

function makeRequest(
  excerptText: string,
  cursorOffsetInExcerpt: number,
  overrides: Partial<EditPredictRequest> = {},
): EditPredictRequest {
  return {
    path: "src/app.ts",
    version: 1,
    eol: "\n",
    excerptText,
    excerptStartLine: 10,
    cursorOffsetInExcerpt,
    editableRange: { start: 0, end: excerptText.length },
    editHistory: [],
    ...overrides,
  };
}

describe("computeEditPredictionResponse", () => {
  it("produces an insertion edit at the caret and places newCursor at its end", () => {
    const req = makeRequest("const x = f", 11);
    const res = computeEditPredictionResponse(req, "const x = foo()");
    expect(res.edits).toEqual([
      {
        range: { start: { line: 10, character: 11 }, end: { line: 10, character: 11 } },
        newText: "oo()",
      },
    ]);
    expect(res.newCursor).toEqual({ line: 10, character: 15 });
  });

  it("handles mid-line insertions cleanly", () => {
    const req = makeRequest("call()", 5);
    const res = computeEditPredictionResponse(req, "call(arg1, arg2)");
    expect(res.edits).toEqual([
      {
        range: { start: { line: 10, character: 5 }, end: { line: 10, character: 5 } },
        newText: "arg1, arg2",
      },
    ]);
    expect(res.newCursor).toEqual({ line: 10, character: 15 });
  });

  it("handles multi-line replacements and deletions", () => {
    const excerpt = "const a = oldName;\nconst b = 2;\nconst c = oldName;";
    const req = makeRequest(excerpt, 17);
    const res = computeEditPredictionResponse(
      req,
      "const a = newName;\nconst b = 2;\nconst c = newName;",
    );
    expect(res.edits).toEqual([
      {
        range: { start: { line: 10, character: 10 }, end: { line: 10, character: 13 } },
        newText: "new",
      },
      {
        range: { start: { line: 12, character: 10 }, end: { line: 12, character: 13 } },
        newText: "new",
      },
    ]);
    expect(res.newCursor).toEqual({ line: 12, character: 13 });

    const delReq = makeRequest("const unused = 1;\nreturn 2;", 0);
    const delRes = computeEditPredictionResponse(delReq, "return 2;");
    expect(delRes.edits).toEqual([
      {
        range: { start: { line: 10, character: 0 }, end: { line: 11, character: 0 } },
        newText: "",
      },
    ]);
    expect(delRes.newCursor).toEqual({ line: 10, character: 0 });
  });

  it("normalizes CRLF line endings to match the document", () => {
    const req = makeRequest("line1\r\nline2", 5, { eol: "\r\n" });
    const res = computeEditPredictionResponse(req, "line1\nadded\nline2");
    expect(res.edits).toEqual([
      {
        range: { start: { line: 11, character: 0 }, end: { line: 11, character: 0 } },
        newText: "added\r\n",
      },
    ]);
    expect(res.newCursor).toEqual({ line: 12, character: 0 });
  });
});

describe("matchCachedPrediction (typing-through)", () => {
  const cached = {
    path: "src/app.ts",
    baseEditableText: "const x = f",
    replacement: "const x = foo()",
    baseCursorOffsetInEditable: 11,
  };

  it("reuses the cached replacement when typing matching prefix characters", () => {
    const req = makeRequest("const x = fo", 12);
    expect(matchCachedPrediction(cached, req)).toBe("const x = foo()");
    const res = computeEditPredictionResponse(req, "const x = foo()");
    expect(res.edits[0]!.newText).toBe("o()");
  });

  it("absorbs auto-closed pairs typed by the editor", () => {
    const pairCached = {
      path: "src/app.ts",
      baseEditableText: "foo",
      replacement: "foo(bar)",
      baseCursorOffsetInEditable: 3,
    };
    const req = makeRequest("foo()", 4);
    expect(matchCachedPrediction(pairCached, req)).toBe("foo(bar)");
  });

  it("invalidates on diverging keystrokes or caret movement", () => {
    expect(matchCachedPrediction(cached, makeRequest("const x = fb", 12))).toBeNull();
    expect(matchCachedPrediction(cached, makeRequest("const x = f", 5))).toBeNull();
  });
});

describe("WorkspaceEditHistoryRing", () => {
  it("merges recent edits from other files, enforces bounds, and skips sensitive files", () => {
    const ring = new WorkspaceEditHistoryRing(3);
    ring.record("ws", "src/a.ts", [{ diff: "diff-a1", source: "user" }]);
    ring.record("ws", ".env.local", [{ diff: "SECRET=1", source: "user" }]);
    ring.record("ws", "src/b.ts", [{ diff: "diff-b1", source: "user" }]);
    ring.record("ws", "src/c.ts", [{ diff: "diff-c1", source: "user" }]);
    ring.record("ws", "src/d.ts", [{ diff: "diff-d1", source: "user" }]);

    const merged = ring.mergeForRequest("ws", "src/e.ts", [{ diff: "diff-e1", source: "user" }]);
    expect(merged.map((entry) => entry.diff)).toEqual(["diff-b1", "diff-c1", "diff-d1", "diff-e1"]);
    expect(merged.some((entry) => entry.diff.includes("SECRET"))).toBe(false);
  });
});

describe("createInlineSuggestionProvider", () => {
  it("serves typing-through from cache without a second RPC and stays quiet on errors", async () => {
    const predictRpc = vi
      .fn()
      .mockResolvedValueOnce({ replacement: "const x = foo()" })
      .mockRejectedValueOnce(new Error("network down"));

    const provider = createInlineSuggestionProvider({
      environmentId: EnvironmentId.make("env-1"),
      cwd: "/repo",
      historyRing: new WorkspaceEditHistoryRing(),
      predictRpc,
    });

    const signal = new AbortController().signal;
    const first = await provider.predict(makeRequest("const x = f", 11), { signal });
    expect(first.edits[0]!.newText).toBe("oo()");
    expect(predictRpc).toHaveBeenCalledTimes(1);

    const typedThrough = await provider.predict(makeRequest("const x = fo", 12), { signal });
    expect(typedThrough.edits[0]!.newText).toBe("o()");
    expect(predictRpc).toHaveBeenCalledTimes(1);

    const diverged = await provider.predict(makeRequest("const x = z", 11), { signal });
    expect(diverged.edits).toEqual([]);
    expect(predictRpc).toHaveBeenCalledTimes(2);

    const sensitive = await provider.predict(makeRequest("API_KEY=", 8, { path: ".env.local" }), {
      signal,
    });
    expect(sensitive.edits).toEqual([]);
    expect(predictRpc).toHaveBeenCalledTimes(2);
  });
});
