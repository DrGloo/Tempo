import {
  commandHighlightLanguage,
  withVisibleControlCharacters,
} from "@drgloo/client-runtime/work-log/command-label";
import { useGT } from "gt-react";
import { CheckIcon, CopyIcon, PlayIcon } from "lucide-react";
import { Suspense, use, useRef } from "react";

import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { useRenderedAppearance } from "../../hooks/useTheme";
import { showAnchoredCopyErrorToast } from "../ui/anchoredCopyToast";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { RenderErrorBoundary } from "../RenderErrorBoundary";
import { HighlightedTokens } from "./HighlightedTokens";

const WORD_CLASS_NAME = "[overflow-wrap:anywhere]";

let embeddedScriptsModule:
  | Promise<typeof import("@drgloo/client-runtime/work-log/embedded-scripts")>
  | undefined;
function loadEmbeddedScripts() {
  embeddedScriptsModule ??= import("@drgloo/client-runtime/work-log/embedded-scripts");
  return embeddedScriptsModule;
}

// Match highlighted layout to prevent reflow when the grammar arrives.
function PlainWords({ code }: { code: string }) {
  return code.split(/(\s+)/u).map((part, index) =>
    index % 2 === 1 || part === "" ? (
      part
    ) : (
      // oxlint-disable-next-line react/no-array-index-key -- positions are stable for one string
      <span key={index} className={WORD_CLASS_NAME}>
        {part}
      </span>
    ),
  );
}

function HighlightedCommand({ code, theme }: { code: string; theme: "light" | "dark" }) {
  const { embeddedScripts } = use(loadEmbeddedScripts());
  const language = commandHighlightLanguage(code);
  const embedded = language === "shellscript" ? embeddedScripts(code) : [];
  return (
    <HighlightedTokens
      code={code}
      language={language}
      embedded={embedded}
      theme={theme}
      wordClassName={WORD_CLASS_NAME}
    />
  );
}

export function ShellCommandBlock({
  command,
  onRunInTerminal,
}: {
  command: string;
  /** Opens or reuses the thread terminal and writes the command. */
  onRunInTerminal?: ((command: string) => void) | undefined;
}) {
  const gt = useGT();
  const resolvedTheme = useRenderedAppearance();
  const code = withVisibleControlCharacters(command.trim());
  const copyRef = useRef<HTMLButtonElement>(null);
  const { copyToClipboard, isCopied: copied } = useCopyToClipboard({
    onError: (error: Error) => showAnchoredCopyErrorToast(copyRef, error),
  });
  if (!code) return null;
  const plain = <PlainWords code={code} />;
  return (
    <div className="group/command relative text-foreground/85">
      <div className="absolute top-0 right-0 z-10 flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover/command:opacity-100 sm:group-focus-within/command:opacity-100">
        {onRunInTerminal ? (
          <SharedTooltipTrigger
            label={gt("Run in terminal")}
            render={
              <Button
                type="button"
                variant="ghost-muted"
                size="icon-xs"
                onClick={() => onRunInTerminal(command.trim())}
                aria-label={gt("Run in terminal")}
              />
            }
          >
            <PlayIcon className="size-3" />
          </SharedTooltipTrigger>
        ) : null}
        <SharedTooltipTrigger
          label={copied ? gt("Copied") : gt("Copy command")}
          render={
            <Button
              ref={copyRef}
              type="button"
              variant="ghost-muted"
              size="icon-xs"
              onClick={() => copyToClipboard(code, undefined)}
              aria-label={copied ? gt("Copied") : gt("Copy command")}
            />
          }
        >
          {copied ? <CheckIcon className="size-3" /> : <CopyIcon className="size-3" />}
        </SharedTooltipTrigger>
      </div>
      <div className="pr-14">
        <RenderErrorBoundary fallback={plain} resetKeys={[code]}>
          <Suspense fallback={plain}>
            <HighlightedCommand code={code} theme={resolvedTheme} />
          </Suspense>
        </RenderErrorBoundary>
      </div>
    </div>
  );
}
