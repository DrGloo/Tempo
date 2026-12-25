import { EnvironmentId, ThreadId } from "@drgloo/contracts/baseSchemas";
import { threadChipCopyTarget } from "@drgloo/client-runtime/thread-reference";
import { parseThreadLinkHref } from "@drgloo/shared/threadLinks";
import { promptLinkAppPath } from "@drgloo/shared/promptLinks";
import { describe, expect, it } from "vite-plus/test";

import { formatLocalThreadLink, localPromptLink, withLocalThreadLink } from "./localLinks";

const ref = {
  environmentId: EnvironmentId.make("env-1"),
  threadId: ThreadId.make("thread-1"),
};

describe("local links", () => {
  it("copies a thread as a tempo-thread link that parses back to the thread", () => {
    const target = withLocalThreadLink(threadChipCopyTarget(ref, "Fix the build"), ref);
    expect(target.value).toBe("tempo-thread://v2/env-1/thread-1");
    expect(parseThreadLinkHref(target.value)).toEqual({
      environmentId: "env-1",
      threadId: "thread-1",
    });
    expect(target.value).not.toContain("https://");
  });

  it("leaves a pull request target alone", () => {
    const pullRequest = {
      kind: "pull-request" as const,
      value: "https://github.com/o/r/pull/1",
      description: "https://github.com/o/r/pull/1",
      clipboardTarget: "pull request link",
      successTitle: "",
      failureTitle: "",
    };
    expect(withLocalThreadLink(pullRequest, ref)).toBe(pullRequest);
  });

  it("formats a Markdown thread link without a web origin", () => {
    expect(formatLocalThreadLink(ref, "Fix the build")).toBe(
      "[Fix the build](tempo-thread://v2/env-1/thread-1)",
    );
  });

  it("builds a prompt link the desktop app opens as a new draft", () => {
    const link = localPromptLink({
      prompt: "hello world",
      repository: {
        host: "github.com",
        path: "o/r",
        url: "https://github.com/o/r",
      },
      provider: "codex",
      model: "gpt",
    });
    expect(link.startsWith("tempo://new?")).toBe(true);
    expect(link).not.toContain("app.invalid");
    expect(promptLinkAppPath(link)).toBe(
      "/new?prompt=hello+world&repo=o%2Fr&provider=codex&model=gpt",
    );
  });
});
