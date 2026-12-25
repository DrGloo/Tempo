import * as AzureDevOps from "@drgloo/source-control-azure-devops/shared/definition";
import * as Bitbucket from "@drgloo/source-control-bitbucket/shared/definition";
import * as BitbucketDataCenter from "@drgloo/source-control-bitbucket-data-center/shared/definition";
import { makeSourceControlDefinitionRegistry } from "@drgloo/source-control-core/shared/definition";
import * as CursorOrigin from "@drgloo/source-control-cursor-origin/shared/definition";
import * as Forgejo from "@drgloo/source-control-forgejo/shared/definition";
import * as GitCafe from "@drgloo/source-control-gitcafe/shared/definition";
import * as GitHub from "@drgloo/source-control-github/shared/definition";
import * as GitLab from "@drgloo/source-control-gitlab/shared/definition";
import * as TanStackSource from "@drgloo/source-control-tanstack-source/shared/definition";

export { canonicalizePullRequestUrl as canonicalizeGitCafePullRequestUrl } from "@drgloo/source-control-gitcafe/shared/definition";

/**
 * GitHub comes first as the client default for unknown hosts. GitCafe, TanStack Source and Origin
 * claim URLs first: GitHub and Forgejo accept the same routes on any hostname. GitLab's `/-/` routes
 * claim before GitHub's, which a nested project path can also match. TanStack Source is a
 * private beta: every reader knows its URLs, and only a server with its flag on offers the forge.
 */
export const builtInSourceControlDefinitions = makeSourceControlDefinitionRegistry(
  [
    GitHub.definition,
    CursorOrigin.definition,
    GitLab.definition,
    GitCafe.definition,
    TanStackSource.definition,
    Forgejo.definition,
    Bitbucket.definition,
    BitbucketDataCenter.definition,
    AzureDevOps.definition,
  ],
  {
    claimChangeRequestUrlsFirst: [
      GitCafe.definition.kind,
      TanStackSource.definition.kind,
      CursorOrigin.definition.kind,
      AzureDevOps.definition.kind,
      GitLab.definition.kind,
    ],
    recognizeRemotesIn: [
      GitCafe.definition.kind,
      TanStackSource.definition.kind,
      CursorOrigin.definition.kind,
      Forgejo.definition.kind,
      GitHub.definition.kind,
      GitLab.definition.kind,
      AzureDevOps.definition.kind,
      // Bitbucket Cloud also claims self-hosted names, for a server too old to tell them apart.
      BitbucketDataCenter.definition.kind,
      Bitbucket.definition.kind,
    ],
  },
);
