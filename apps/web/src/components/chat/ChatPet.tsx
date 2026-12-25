import {
  CHAT_PET_HOP,
  chatPetMove,
  chatPetRelease,
  chatPetThread,
  chatPetThrow,
  createChatPetController,
  createChatPetDizzyDetector,
  nextChatPetReaction,
  unlockChatPetAccessory,
  type ChatPetController,
  type ChatPetMove,
  type ChatPetPose,
  type ChatPetReaction,
} from "@drgloo/client-runtime/state/chat-pet";
import { type ScopedThreadRef } from "@drgloo/contracts/environment";
import {
  ChatPetAccessory,
  ChatPetKind,
  ChatPetSize,
  ScoutColor,
  type ChatPetPreferences,
} from "@drgloo/contracts/settings";
import { chatPetAccessories, chatPetKinds } from "@drgloo/shared/chatPet";
import { scoutColors } from "@drgloo/shared/scout";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent,
} from "react";

import {
  setChatPetHidden,
  subscribeChatPetEdits,
  updateChatPet,
  useChatPetHidden,
} from "../../chatPetStore";
import { useClientSettings } from "../../hooks/useSettings";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useQuietThreadShell } from "../../state/entities";
import { useEnvironmentShellStatus } from "../../state/shell";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuGroup,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
} from "../ui/menu";
import { ChatPetArt } from "./ChatPetArt";

const BASE_SIZE = 64;
const DRAG_THRESHOLD = 4;
const LONG_PRESS_MS = 500;
const REACTION_MARKS: Record<ChatPetReaction, string> = { hearts: "♥♥", wave: "≋", note: "♪" };

interface ChatPetProps {
  /** Identifies the conversation; a change starts the pet over. */
  readonly scopeKey: string;
  readonly draftKey: string;
  readonly threadRef: ScopedThreadRef | null;
  readonly connected: boolean;
  readonly onReturnFocus: () => void;
}

const subscribeVisibility = (listener: () => void) => {
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
};

export function ChatPet(props: ChatPetProps) {
  const pet = useClientSettings((settings) => settings.chatPet);
  const hidden = useChatPetHidden();
  const visible = useSyncExternalStore(
    subscribeVisibility,
    () => document.visibilityState === "visible",
  );
  const short = useMediaQuery("(max-height:34rem)");
  if (!pet.enabled || hidden || !visible || short) return null;
  return <ChatPetPerch key={`${props.scopeKey}:${props.draftKey}`} pet={pet} {...props} />;
}

function ChatPetPerch({
  pet,
  draftKey,
  threadRef,
  connected,
  onReturnFocus,
}: ChatPetProps & { pet: ChatPetPreferences }) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const shell = useQuietThreadShell(threadRef);
  const shellStatus = useEnvironmentShellStatus(threadRef?.environmentId ?? null);
  const live = connected && (threadRef === null || shellStatus === "live");
  const systemReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const still = pet.reducedMotion || systemReducedMotion;

  const [pose, setPose] = useState<ChatPetPose>("rest");
  const [reaction, setReaction] = useState<ChatPetReaction | null>(null);
  const [dizzy, setDizzy] = useState(false);
  const [unlocked, setUnlocked] = useState<ChatPetAccessory | null>(null);
  const [look, setLook] = useState<-1 | 0 | 1>(0);
  const [dragPosition, setDragPosition] = useState<number | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const controllerRef = useRef<ChatPetController | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const lastReaction = useRef<ChatPetReaction | null>(null);
  const timers = useRef(new Map<string, number>());
  const animation = useRef<Animation | null>(null);
  const drag = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    offset: number;
    samples: { x: number; at: number }[];
    moved: boolean;
    direction: number;
    landed: number | null;
  } | null>(null);
  const [isDizzy] = useState(() => createChatPetDizzyDetector(() => performance.now()));

  // One timer per effect, so an earlier one never cuts a later one short.
  const cancelLater = (key: string) => window.clearTimeout(timers.current.get(key));
  const later = (key: string, delay: number, run: () => void) => {
    cancelLater(key);
    timers.current.set(key, window.setTimeout(run, delay));
  };

  // Saved preferences are the only record of rewards, so earning one twice is a no-op.
  const earn = (accessory: ChatPetAccessory) => {
    const next = unlockChatPetAccessory(pet, accessory);
    if (!next) return;
    void updateChatPet({ unlocked: next.unlocked });
    setUnlocked(accessory);
  };
  const earnRef = useRef(earn);
  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- the controller's timer callback needs the latest preferences
  useEffect(() => {
    earnRef.current = earn;
  });

  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- the controller's wall-clock timers and edit subscription live as long as this perch
  useEffect(() => {
    const controller = createChatPetController(
      {
        now: () => performance.now(),
        after: (delay, run) => {
          const id = window.setTimeout(run, delay);
          return () => window.clearTimeout(id);
        },
      },
      setPose,
      () => earnRef.current("star"),
    );
    controllerRef.current = controller;
    const pending = timers.current;
    const unsubscribe = subscribeChatPetEdits((key) => {
      if (key === draftKey) controller.edit();
    });
    return () => {
      unsubscribe();
      controller.dispose();
      controllerRef.current = null;
      for (const id of pending.values()) window.clearTimeout(id);
      pending.clear();
      animation.current?.cancel();
    };
  }, [draftKey]);

  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- feeds runtime thread state into the timer-owning controller
  useEffect(() => {
    controllerRef.current?.setAutomatic(pet.reactions);
    controllerRef.current?.setThread(
      shell ? chatPetThread(shell, live) : { ...EMPTY_THREAD, connected: live },
    );
  }, [shell, live, pet.reactions]);

  const attention = pose === "attention";
  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- times the reward cue, which waits while a request is showing
  useEffect(() => {
    if (!unlocked || attention) return;
    const id = window.setTimeout(() => setUnlocked(null), 2_000);
    return () => window.clearTimeout(id);
  }, [unlocked, attention]);

  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- window pointer listener, at most once per frame and only while resting
  useEffect(() => {
    if (still || pose !== "rest") return;
    let frame = 0;
    let x = 0;
    let y = 0;
    const track = () => {
      frame = 0;
      const box = buttonRef.current?.getBoundingClientRect();
      if (!box) return;
      const dx = x - (box.left + box.width / 2);
      const near = Math.abs(dx) < 240 && Math.abs(y - (box.top + box.height / 2)) < 240;
      setLook(!near || Math.abs(dx) < box.width / 2 ? 0 : dx < 0 ? -1 : 1);
    };
    const onMove = (event: globalThis.PointerEvent) => {
      x = event.clientX;
      y = event.clientY;
      if (frame === 0) frame = requestAnimationFrame(track);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(frame);
      setLook(0);
    };
  }, [still, pose]);

  const size = Math.round((BASE_SIZE * pet.size) / 100);
  const position = dragPosition ?? pet.position;
  const trackWidth = () => Math.max(0, (trackRef.current?.clientWidth ?? 0) - size);

  const play = () => {
    const next = nextChatPetReaction(lastReaction.current);
    lastReaction.current = next;
    controllerRef.current?.interact();
    setReaction(next);
    later("reaction", 1_200, () => setReaction(null));
    if (next === "wave" && !still && !attention) {
      animation.current?.cancel();
      animation.current =
        buttonRef.current?.animate(
          [{ rotate: "0deg" }, { rotate: "-12deg" }, { rotate: "12deg" }, { rotate: "0deg" }],
          { duration: 600 },
        ) ?? null;
    }
    earn("heart");
  };

  const shake = (direction: -1 | 1) => {
    if (!isDizzy(direction)) return;
    setDizzy(true);
    later("dizzy", 900, () => setDizzy(false));
  };

  const hop = (from: number, move: ChatPetMove) => {
    controllerRef.current?.interact();
    void updateChatPet({ position: move.to });
    earn("scarf");
    if (still) return;
    const width = trackWidth();
    const offset = (value: number) => (value - move.to) * width;
    animation.current?.cancel();
    animation.current =
      buttonRef.current?.animate(
        [
          { transform: `translate(${offset(from)}px, 0)` },
          ...(move.bounce === null
            ? [{ transform: `translate(${offset((from + move.to) / 2)}px, -16px)` }]
            : [{ transform: `translate(${offset(move.bounce)}px, -20px)` }]),
          { transform: "translate(0, 0)" },
        ],
        { duration: 450, easing: "ease-out" },
      ) ?? null;
  };

  const step = (direction: -1 | 1, thrown: boolean) => {
    shake(direction);
    hop(
      pet.position,
      thrown
        ? chatPetThrow(pet.position, direction)
        : chatPetMove(pet.position, direction * CHAT_PET_HOP),
    );
  };

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    // Ctrl+click is a context menu on macOS.
    if (event.button !== 0 || event.ctrlKey) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    animation.current?.cancel();
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      offset: event.clientX - event.currentTarget.getBoundingClientRect().left,
      samples: [{ x: event.clientX, at: event.timeStamp }],
      moved: false,
      direction: 0,
      landed: null,
    };
    // Not every touch browser raises `contextmenu` on a long press.
    if (event.pointerType !== "mouse") later("press", LONG_PRESS_MS, openMenu);
  };

  const openMenu = () => {
    cancelLater("press");
    drag.current = null;
    setDragPosition(null);
    setMenuOpen(true);
  };

  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const current = drag.current;
    const track = trackRef.current?.getBoundingClientRect();
    if (!current || current.pointerId !== event.pointerId || !track) return;
    if (
      !current.moved &&
      Math.hypot(event.clientX - current.startX, event.clientY - current.startY) < DRAG_THRESHOLD
    )
      return;
    current.moved = true;
    cancelLater("press");
    const last = current.samples.at(-1)!;
    const direction = Math.sign(event.clientX - last.x);
    if (direction !== 0 && direction !== current.direction) {
      current.direction = direction;
      shake(direction < 0 ? -1 : 1);
    }
    current.samples = [...current.samples.slice(-4), { x: event.clientX, at: event.timeStamp }];
    const width = trackWidth();
    if (width > 0) {
      current.landed = Math.min(
        1,
        Math.max(0, (event.clientX - current.offset - track.left) / width),
      );
      setDragPosition(current.landed);
    }
  };

  const endDrag = (event: PointerEvent<HTMLButtonElement>, cancelled: boolean) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    drag.current = null;
    cancelLater("press");
    const landed = current.landed;
    setDragPosition(null);
    if (!current.moved) return;
    const track = trackRef.current?.getBoundingClientRect();
    // Dropped well away from the perch: go back to where it was.
    const outside =
      !track ||
      Math.abs(event.clientY - current.startY) > 120 ||
      event.clientX < track.left - 80 ||
      event.clientX > track.right + 80;
    if (cancelled || outside || landed === null) return;
    const first = current.samples[0]!;
    const elapsed = event.timeStamp - first.at;
    const velocity = elapsed > 0 ? (event.clientX - first.x) / elapsed : 0;
    hop(landed, chatPetRelease(landed, velocity, trackWidth()));
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      step(event.key === "ArrowLeft" ? -1 : 1, event.shiftKey);
    } else if (event.key === "Escape" && !menuOpen) {
      event.preventDefault();
      event.stopPropagation();
      onReturnFocus();
    }
  };

  const poseLabel = {
    rest: gt("Resting"),
    sleep: gt("Sleeping"),
    typing: gt("Typing along"),
    working: gt("Working"),
    waiting: gt("Waiting"),
    attention: gt("Needs your input"),
    success: gt("Run succeeded"),
    failure: gt("Run failed"),
  }[pose];

  return (
    <div
      ref={trackRef}
      data-chat-pet-perch="true"
      className="pointer-events-none relative mx-3"
      style={{ height: size }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-label={gt("Chat pet {name}: {state}", {
          name: m(chatPetKinds[pet.kind].label),
          state: poseLabel,
        })}
        aria-haspopup="menu"
        className="pointer-events-auto absolute bottom-0 touch-none cursor-grab rounded-lg text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        style={{ width: size, height: size, left: `calc(${position} * (100% - ${size}px))` }}
        onClick={(event) => {
          // Keyboard activation has no pointer; a drag already handled its own release.
          if (event.detail === 0) play();
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(event) => {
          if (drag.current && !drag.current.moved) play();
          endDrag(event, false);
        }}
        onPointerCancel={(event) => endDrag(event, true)}
        onKeyDown={onKeyDown}
        onContextMenu={(event) => {
          event.preventDefault();
          openMenu();
        }}
      >
        <ChatPetArt
          className="size-full"
          aria-hidden
          kind={pet.kind}
          color={pet.color}
          pose={dizzy && !attention ? "dizzy" : pose}
          accessory={pet.accessory}
          look={look}
        />
        {!attention && (reaction || unlocked) ? (
          <span aria-hidden className="absolute -top-1 left-0 text-xs font-bold text-primary">
            {reaction ? REACTION_MARKS[reaction] : "★"}
          </span>
        ) : null}
      </button>
      <span role="status" className="sr-only">
        {unlocked
          ? gt("Unlocked {accessory}", { accessory: m(chatPetAccessories[unlocked].label) })
          : ""}
      </span>
      <Menu open={menuOpen} onOpenChange={setMenuOpen}>
        <MenuPopup anchor={buttonRef} side="top" align="center">
          <MenuItem onClick={play}>{gt("Play")}</MenuItem>
          <MenuSub>
            <MenuSubTrigger>{gt("Move")}</MenuSubTrigger>
            <MenuSubPopup>
              <MenuItem onClick={() => step(-1, false)}>{gt("Hop left")}</MenuItem>
              <MenuItem onClick={() => step(1, false)}>{gt("Hop right")}</MenuItem>
              <MenuItem onClick={() => step(-1, true)}>{gt("Throw left")}</MenuItem>
              <MenuItem onClick={() => step(1, true)}>{gt("Throw right")}</MenuItem>
              <MenuItem onClick={() => void updateChatPet({ position: 1 })}>
                {gt("Reset position")}
              </MenuItem>
            </MenuSubPopup>
          </MenuSub>
          <MenuSeparator />
          <MenuSub>
            <MenuSubTrigger>{gt("Pet")}</MenuSubTrigger>
            <MenuSubPopup>
              <MenuRadioGroup
                value={pet.kind}
                onValueChange={(kind) => void updateChatPet({ kind: kind as ChatPetKind })}
              >
                {ChatPetKind.literals.map((kind) => (
                  <MenuRadioItem key={kind} value={kind}>
                    {m(chatPetKinds[kind].label)}
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuSubPopup>
          </MenuSub>
          <MenuSub>
            <MenuSubTrigger>{gt("Color")}</MenuSubTrigger>
            <MenuSubPopup>
              <MenuRadioGroup
                value={pet.color}
                onValueChange={(color) => void updateChatPet({ color: color as ScoutColor })}
              >
                {ScoutColor.literals.map((color) => (
                  <MenuRadioItem key={color} value={color}>
                    {m(scoutColors[color].label)}
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuSubPopup>
          </MenuSub>
          <MenuSub>
            <MenuSubTrigger>{gt("Size")}</MenuSubTrigger>
            <MenuSubPopup>
              <ChatPetSizeItems size={pet.size} />
            </MenuSubPopup>
          </MenuSub>
          {pet.unlocked.length > 0 ? (
            <MenuSub>
              <MenuSubTrigger>{gt("Accessory")}</MenuSubTrigger>
              <MenuSubPopup>
                <MenuRadioGroup
                  value={pet.accessory ?? "none"}
                  onValueChange={(value) =>
                    void updateChatPet({
                      accessory: value === "none" ? null : (value as ChatPetAccessory),
                    })
                  }
                >
                  <MenuRadioItem value="none">{gt("None")}</MenuRadioItem>
                  {ChatPetAccessory.literals
                    .filter((item) => pet.unlocked.includes(item))
                    .map((item) => (
                      <MenuRadioItem key={item} value={item}>
                        {m(chatPetAccessories[item].label)}
                      </MenuRadioItem>
                    ))}
                </MenuRadioGroup>
              </MenuSubPopup>
            </MenuSub>
          ) : null}
          <MenuSeparator />
          <MenuItem onClick={() => void navigate({ to: "/settings/appearance", hash: "chat-pet" })}>
            {gt("Customize…")}
          </MenuItem>
          <MenuItem onClick={() => setChatPetHidden(true)}>{gt("Hide for now")}</MenuItem>
          <MenuItem onClick={() => void updateChatPet({ enabled: false })}>
            {gt("Disable pet")}
          </MenuItem>
        </MenuPopup>
      </Menu>
    </div>
  );
}

const EMPTY_THREAD = {
  activity: null,
  runId: null,
  runActive: false,
  runOutcome: null,
} as const;

function ChatPetSizeItems({ size }: { size: ChatPetSize }) {
  const gt = useGT();
  const index = ChatPetSize.literals.indexOf(size);
  const set = (next: number) => void updateChatPet({ size: ChatPetSize.literals[next]! });
  return (
    <MenuGroup>
      <MenuItem disabled={index === ChatPetSize.literals.length - 1} onClick={() => set(index + 1)}>
        {gt("Grow")}
      </MenuItem>
      <MenuItem disabled={index === 0} onClick={() => set(index - 1)}>
        {gt("Shrink")}
      </MenuItem>
      <MenuItem disabled={size === 100} onClick={() => void updateChatPet({ size: 100 })}>
        {gt("Reset size")}
      </MenuItem>
    </MenuGroup>
  );
}
