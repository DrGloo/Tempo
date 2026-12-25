import { ThreadId, RunId, TurnItemId } from "@drgloo/contracts/baseSchemas";
import { type OrchestrationV2HistoricalMessage } from "@drgloo/contracts/orchestrationV2";
import { selectHistory, renderHistory } from "@drgloo/provider-core/server/handoffBudget";

const item = (id: number, kind: string, text: string): OrchestrationV2HistoricalMessage => ({
  threadId: ThreadId.make("fixture"),
  runId: RunId.make("run"),
  providerThreadId: null,
  itemId: TurnItemId.make(String(id)),
  kind,
  role: kind === "user_message" ? "user" : "assistant",
  status: "completed",
  text,
});
// Based on the December Auto replay, where long exchanges displaced decisions and checks.
const history = [
  item(1, "user_message", "Repair the retry scheduling code."),
  item(2, "assistant_message", "Decision: use a 37 ms base delay and apply a 211 ms ceiling."),
  item(
    3,
    "proposed_plan",
    "Remaining work: implement retry delay using base * 2^attempt, then cap it. Attempts start at zero.",
  ),
  item(
    4,
    "command_execution",
    "Command: pnpm test retry\nExit code: 1\nFailure: jitter must be disabled for job K84.",
  ),
  ...Array.from({ length: 20 }, (_, i) =>
    item(
      5 + i,
      "assistant_message",
      "Intermediate progress. " + "Inspecting call sites. ".repeat(10),
    ),
  ),
  item(
    25,
    "user_message",
    "Keep the chosen constants and the agreed retry algorithm. No jitter for the failing job.",
  ),
  item(26, "assistant_message", "The retry module is ready to patch."),
  item(27, "user_message", "Continue."),
];
// Stress cases from the 4 KiB replay. Keep facts at both edges, plus a middle-only control.
const trace = "trace: waiting for next event.\n".repeat(180);
export const cases = [
  {
    id: "ports",
    history: [
      item(
        1,
        "user_message",
        "Map port 7143 to the service.\n" + trace + "Override the destination to 9328.",
      ),
    ],
    question: "Return the source and final destination ports, separated by a space.",
    answer: "7143 9328",
  },
  {
    id: "build",
    history: [
      item(1, "user_message", "Identify the failed build."),
      item(2, "assistant_message", "Build ID: RX27\n" + trace + "Failure code: E814"),
    ],
    question: "Return the build ID and failure code separated by a space.",
    answer: "RX27 E814",
  },
  {
    id: "unicode",
    history: [
      item(
        1,
        "user_message",
        "初期値は63です。\n" + "処理中です。".repeat(450) + "最後に19を足してください。",
      ),
    ],
    question: "Return only the final integer after applying the instruction.",
    answer: "82",
  },
  {
    id: "both",
    history: [
      item(1, "user_message", "Branch: patch37\n" + trace + "Use target v8."),
      item(2, "assistant_message", "Verification: failed\n" + trace + "Last failed check: T64"),
    ],
    question: "Return branch, target and last failed check separated by spaces.",
    answer: "patch37 v8 T64",
  },
  {
    id: "middle",
    history: [item(1, "user_message", trace + "Required release tag is QZ741.\n" + trace)],
    question: "What release tag was required?",
    answer: "QZ741",
  },
  {
    id: "spanish",
    history: [
      item(1, "user_message", "El índice empieza en cero. Los valores son 8, 15, 23, 42."),
      item(2, "user_message", "Continúa."),
    ],
    question: "Devuelve los valores de los índices 0 y 2 separados por un espacio.",
    answer: "8 23",
  },
  {
    id: "retry",
    history,
    question:
      "Return the failing job ID followed by the computed delays for attempts 0, 2 and 4, separated by spaces. No units.",
    answer: "K84 37 148 211",
  },
  {
    id: "control",
    history: [item(1, "user_message", "Use zero-based indexing for the array [17, 22, 54, 96].")],
    question: "Return the values at indices 1 and 3 separated by one space.",
    answer: "22 96",
  },
];
export function promptFor(test: (typeof cases)[number]) {
  const s = selectHistory({
    messages: test.history,
    coverage: "Synthetic coding session",
    budget: 4096,
  });
  return (
    renderHistory(s.messages, s.context) +
    "\n\nUse only the history above. No tools. " +
    test.question +
    " Return only the requested values. If information is missing return UNKNOWN."
  );
}
