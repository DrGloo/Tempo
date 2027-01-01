export const MIN_LABEL_MS = 1_000;
export const THINKING_DELAY_MS = 1_000;
const EMPTY = "empty";

interface ActivityLine<A> {
  readonly activityId: string;
  readonly content: A | null;
}

export interface DisplayedActivity<A> extends ActivityLine<A> {
  readonly threadKey: string;
  readonly groupId: string;
  readonly thinking: boolean;
  readonly since: number;
  readonly deadline: number;
  readonly previous: ActivityLine<A> | null;
}

export interface IncomingActivity<A> extends ActivityLine<A> {
  readonly threadKey: string;
  readonly groupId: string;
  readonly thinking: boolean;
  readonly turnStarted: boolean;
  readonly expired: boolean;
}

export function nextActivity<A>(
  displayed: DisplayedActivity<A> | null,
  incoming: IncomingActivity<A>,
  now: () => number,
): DisplayedActivity<A> {
  const { threadKey, groupId, activityId, content, thinking, turnStarted, expired } = incoming;
  const show = (previous: ActivityLine<A> | null): DisplayedActivity<A> => ({
    threadKey,
    groupId,
    activityId,
    content,
    thinking,
    since: now(),
    deadline: now() + MIN_LABEL_MS,
    previous,
  });
  const waitForThinking = (previous: ActivityLine<A> | null): DisplayedActivity<A> => ({
    threadKey,
    groupId,
    activityId: EMPTY,
    content: null,
    thinking: true,
    since: now(),
    deadline: now() + THINKING_DELAY_MS,
    previous,
  });

  if (displayed === null || displayed.threadKey !== threadKey) {
    return thinking && !turnStarted ? waitForThinking(null) : show(null);
  }
  const outgoing = { activityId: displayed.activityId, content: displayed.content };
  if (displayed.activityId === activityId && (thinking || displayed.groupId === groupId)) {
    const previous = expired ? null : displayed.previous;
    return displayed.content === content &&
      displayed.previous === previous &&
      displayed.groupId === groupId
      ? displayed
      : { ...displayed, groupId, content, previous };
  }
  if (displayed.activityId === EMPTY) return thinking && !expired ? displayed : show(outgoing);
  if (!displayed.thinking && displayed.groupId !== groupId) {
    return thinking ? waitForThinking(outgoing) : show(outgoing);
  }
  const minimumEnd = displayed.since + MIN_LABEL_MS;
  const extended = displayed.deadline > minimumEnd;
  if (thinking && !displayed.thinking && !extended) {
    return { ...displayed, deadline: Math.max(minimumEnd, now()) + THINKING_DELAY_MS };
  }
  if (!thinking && extended) return { ...displayed, deadline: minimumEnd };
  return expired ? show(outgoing) : displayed;
}
