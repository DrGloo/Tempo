import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { nextActivity, type DisplayedActivity } from "./timelineActivityLabel.logic";

function useDeadlinePassed(deadlineMs: number | null): boolean {
  const subscribe = (onStoreChange: () => void) => {
    if (deadlineMs === null || deadlineMs <= Date.now()) return () => undefined;
    let timer: number;
    const checkDeadline = () => {
      const remaining = deadlineMs - Date.now();
      if (remaining > 0) timer = window.setTimeout(checkDeadline, remaining);
      else onStoreChange();
    };
    timer = window.setTimeout(checkDeadline, deadlineMs - Date.now());
    return () => window.clearTimeout(timer);
  };
  const getSnapshot = () => deadlineMs !== null && Date.now() >= deadlineMs;
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

const HANDOFF_MS = 100;
const TURN_START_MS = 1_500;

let lastActivity: { readonly state: DisplayedActivity<ReactNode>; readonly at: number } | null =
  null;

function resumeActivity(): DisplayedActivity<ReactNode> | null {
  return lastActivity && Date.now() - lastActivity.at < HANDOFF_MS ? lastActivity.state : null;
}

export function TimelineActivityLabel({
  threadKey,
  groupId,
  activityId,
  thinking = false,
  turnStartedAt = null,
  children,
}: {
  threadKey: string;
  groupId: string;
  activityId: string;
  thinking?: boolean;
  turnStartedAt?: string | null;
  children: ReactNode;
}) {
  const incoming = { threadKey, groupId, activityId, content: children, thinking };
  const [state, setState] = useState<DisplayedActivity<ReactNode>>(() => {
    const turnStarted =
      turnStartedAt !== null && Date.now() - Date.parse(turnStartedAt) < TURN_START_MS;
    const prior = resumeActivity();
    const expired = prior !== null && Date.now() >= prior.deadline;
    const next = nextActivity(prior, { ...incoming, turnStarted, expired }, Date.now);
    return { ...next, previous: null };
  });
  const expired = useDeadlinePassed(state.deadline);
  const displayed = nextActivity(state, { ...incoming, turnStarted: false, expired }, Date.now);
  if (displayed !== state) setState(displayed);

  const latest = useRef(displayed);
  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- share the last painted label with a replacement row
  useLayoutEffect(() => {
    latest.current = displayed;
    lastActivity = { state: displayed, at: Date.now() };
  }, [displayed]);

  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- release the unmounted row after the handoff window
  useLayoutEffect(() => {
    return () => {
      const handoff = { state: latest.current, at: Date.now() };
      lastActivity = handoff;
      window.setTimeout(() => {
        if (lastActivity === handoff) lastActivity = null;
      }, HANDOFF_MS);
    };
  }, []);

  const { previous } = displayed;
  return (
    <div className="relative min-h-7 w-full min-w-0 overflow-clip">
      {previous ? (
        <div
          key={`out:${previous.activityId}`}
          aria-hidden
          className="activity-label-out absolute inset-x-0 top-0 motion-reduce:hidden"
        >
          {previous.content}
        </div>
      ) : null}
      <div key={displayed.activityId} className={previous ? "activity-label-in" : undefined}>
        {displayed.content}
      </div>
    </div>
  );
}
