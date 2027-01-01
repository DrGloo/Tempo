import { assert, it } from "@effect/vitest";

import {
  repositoryPathFromRemoteUrl,
  transportSafeSourceControlErrorValue,
} from "./SourceControlProvider.ts";

it("removes URL credentials, query parameters, and fragments from error transport values", () => {
  assert.strictEqual(
    transportSafeSourceControlErrorValue(
      "https://user:secret@example.test/org/repo/pull/42?token=secret#discussion",
    ),
    "https://example.test/org/repo/pull/42",
  );
});

it.each([
  ["git@github.com:DrGloo/tempo.git", "DrGloo/tempo"],
  ["git@github.com:/DrGloo/tempo.git", "DrGloo/tempo"],
  ["github.com:DrGloo/tempo.git", "DrGloo/tempo"],
  ["github.com:/DrGloo/tempo.git", "DrGloo/tempo"],
  ["gitlab.com:DrGloo/platform/tempo", "DrGloo/platform/tempo"],
  ["hg::user@host:Owner/Repo.git", null],
  ["ssh://git@git.example.test/team#1/spec#2026.git", "team#1/spec#2026"],
  ["git://git.example.test/team#1/spec#2026.git", "team#1/spec#2026"],
  ["git://git.example.test/Team%2fDocs%2F/Repo.git", "Team/Docs/Repo"],
  ["git@git.example.test:Team%2FDocs/Repo.git", "Team%2FDocs/Repo"],
  ["https://github.com/DrGloo/tempo.git", "DrGloo/tempo"],
  ["https://github.com/DrGloo/tempo.git?view=compact", "DrGloo/tempo"],
  ["https://github.com/DrGloo/tempo.git#section", "DrGloo/tempo"],
  ["C:/repos/tempo", null],
  ["file:///tmp/TempoTools/tempo.git", null],
])("reads the repository path of %s", (remoteUrl, expected) => {
  assert.strictEqual(repositoryPathFromRemoteUrl(remoteUrl), expected);
});
