import { AttachmentToolkit } from "./toolkits/attachment/tools.ts";
import { DeviceToolkit } from "./toolkits/device/tools.ts";
import { EnvironmentToolkit } from "./toolkits/environment/tools.ts";
import { HtmlToolkit } from "./toolkits/html/tools.ts";
import { IssuesToolkit } from "./toolkits/issues/tools.ts";
import { MessageToolkit } from "./toolkits/message/tools.ts";
import { OrchestratorToolkit } from "./toolkits/orchestrator/tools.ts";
import { PreviewToolkit } from "./toolkits/preview/tools.ts";
import { PreviewControlsToolkit } from "./toolkits/previewControls/tools.ts";
import { ProjectToolkit } from "./toolkits/project/tools.ts";
import { PullRequestsToolkit } from "./toolkits/pullRequests/tools.ts";
import { ThemeToolkit } from "./toolkits/theme/tools.ts";
import { ThreadToolkit } from "./toolkits/thread/tools.ts";
import { PlaygroundToolkit } from "./toolkits/playground/tools.ts";
import { WorkflowToolkit } from "./toolkits/workflow/tools.ts";
import { WorktreeToolkit } from "./toolkits/worktree/tools.ts";

/** The tools Tempo's MCP server serves, read from its toolkits rather than the timeline's label table. */
export const TEMPO_MCP_SERVER_TOOL_NAMES: ReadonlySet<string> = new Set(
  [
    AttachmentToolkit,
    DeviceToolkit,
    EnvironmentToolkit,
    HtmlToolkit,
    IssuesToolkit,
    MessageToolkit,
    OrchestratorToolkit,
    PreviewToolkit,
    PreviewControlsToolkit,
    ProjectToolkit,
    PullRequestsToolkit,
    ThemeToolkit,
    ThreadToolkit,
    PlaygroundToolkit,
    WorkflowToolkit,
    WorktreeToolkit,
  ].flatMap((toolkit) => Object.keys(toolkit.tools)),
);
