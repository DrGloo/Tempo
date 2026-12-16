import { useAtomSet, useAtomValue } from "@effect/atom-react";
import {
  CHAT_PET_HOP,
  chatPetMove,
  chatPetRelease,
  chatPetThread,
  chatPetThrow,
  createChatPetController,
  unlockChatPetAccessory,
  type ChatPetMove,
  type ChatPetPose,
  type ChatPetReaction,
} from "@drgloo/client-runtime/state/chat-pet";
import type { EnvironmentThreadShell } from "@drgloo/client-runtime/state/shell";
import {
  ChatPetAccessory,
  ChatPetKind,
  ChatPetSize,
  ScoutColor,
  type ChatPetPreferences,
} from "@drgloo/contracts/settings";
import { chatPetAccessories, chatPetKinds } from "@drgloo/shared/chatPet";
import { scoutColors } from "@drgloo/shared/scout";
import { useIsFocused, useNavigation } from "@react-navigation/native";
import { useGT, useMessages } from "gt-react-native";
import { useEffect, useEffectEvent, useState } from "react";
import {
  AccessibilityInfo,
  Pressable,
  useWindowDimensions,
  View,
  type AccessibilityActionEvent,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";

import { AppText as Text } from "../../components/ui/AppText";
import { Menu } from "../../components/ui/Menu";
import { useAppForeground, useReduceMotionEnabled } from "../../lib/appState";
import {
  chatPetAtom,
  chatPetHiddenAtom,
  chatPetUpdate,
  subscribeChatPetEdits,
} from "../../state/chat-pet";
import { saveMobilePreferences } from "../../state/preferences";
import { useAtomCommand } from "../../state/use-atom-command";
import { threadOutboxShellStatusesAtom } from "../../state/use-thread-outbox";
import { openSettings } from "../settings/settings-navigation";
import { ChatPetArt } from "./ChatPetArt";
import { createChatPetSession } from "./chatPetSession";

const BASE_SIZE = 64;
const DRAG_THRESHOLD = 8;
/** Matches web: a short window has no room to spare above the composer. */
const MIN_WINDOW_HEIGHT = 544;
const REACTION_MARKS: Record<ChatPetReaction, string> = { hearts: "♥♥", wave: "≋", note: "♪" };
const EMPTY_THREAD = { activity: null, runId: null, runActive: false, runOutcome: null } as const;

interface ChatPetProps {
  /** Identifies the conversation; a change starts the pet over. */
  readonly scopeKey: string;
  readonly draftKey: string;
  /** `null` for drafts. */
  readonly thread: EnvironmentThreadShell | null;
  readonly connected: boolean;
}

export function ChatPet(props: ChatPetProps) {
  const pet = useAtomValue(chatPetAtom);
  const hidden = useAtomValue(chatPetHiddenAtom);
  if (!pet.enabled || hidden) return null;
  return <ForegroundChatPet pet={pet} {...props} />;
}

function ForegroundChatPet(props: ChatPetProps & { pet: ChatPetPreferences }) {
  const focused = useIsFocused();
  const foreground = useAppForeground();
  const { height } = useWindowDimensions();
  if (!focused || !foreground || height < MIN_WINDOW_HEIGHT) return null;
  return <ChatPetPerch key={props.scopeKey} {...props} />;
}

function ChatPetPerch({
  pet,
  draftKey,
  thread,
  connected,
}: ChatPetProps & { pet: ChatPetPreferences }) {
  const gt = useGT();
  const m = useMessages();
  const navigation = useNavigation();
  const save = useAtomCommand(saveMobilePreferences);
  const setHidden = useAtomSet(chatPetHiddenAtom);
  const systemReducedMotion = useReduceMotionEnabled();
  const still = pet.reducedMotion || systemReducedMotion;

  const [pose, setPose] = useState<ChatPetPose>("rest");
  const [reaction, setReaction] = useState<ChatPetReaction | null>(null);
  const [dizzy, setDizzy] = useState(false);
  const [unlocked, setUnlocked] = useState<ChatPetAccessory | null>(null);
  const [trackWidth, setTrackWidth] = useState(0);

  const size = Math.round((BASE_SIZE * pet.size) / 100);
  const travel = Math.max(0, trackWidth - size);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const tilt = useSharedValue(0);
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }, { translateY: y.get() }, { rotate: `${tilt.get()}deg` }],
  }));

  const [session] = useState(createChatPetSession);
  const shellStatuses = useAtomValue(threadOutboxShellStatusesAtom);
  const live = connected && (!thread || shellStatuses.get(thread.environmentId) === "live");

  const earn = (accessory: ChatPetAccessory) => {
    if (!unlockChatPetAccessory(pet, accessory)) return;
    void save(chatPetUpdate((current) => unlockChatPetAccessory(current, accessory) ?? current));
    setUnlocked(accessory);
    AccessibilityInfo.announceForAccessibility(
      gt("Unlocked {accessory}", { accessory: m(chatPetAccessories[accessory].label) }),
    );
  };
  const earnStar = useEffectEvent(() => earn("star"));

  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- owns the controller's wall-clock timers while this pet is mounted
  useEffect(() => {
    const controller = createChatPetController(
      {
        now: () => performance.now(),
        after: (delay, run) => {
          const id = setTimeout(run, delay);
          return () => clearTimeout(id);
        },
      },
      setPose,
      () => earnStar(),
    );
    session.attach(controller);
    const unsubscribe = subscribeChatPetEdits((key) => {
      if (key === draftKey) controller.edit();
    });
    return () => {
      unsubscribe();
      session.dispose();
      cancelAnimation(x);
      cancelAnimation(y);
      cancelAnimation(tilt);
    };
  }, [draftKey, session, x, y, tilt]);

  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- feeds client runtime thread state into the controller
  useEffect(() => {
    session.controller()?.setAutomatic(pet.reactions);
    session
      .controller()
      ?.setThread(thread ? chatPetThread(thread, live) : { ...EMPTY_THREAD, connected: live });
  }, [session, thread, live, pet.reactions]);

  const attention = pose === "attention";
  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- times the reward cue, which waits while a request is showing
  useEffect(() => {
    if (!unlocked || attention) return;
    const id = setTimeout(() => setUnlocked(null), 2_000);
    return () => clearTimeout(id);
  }, [unlocked, attention]);

  // oxlint-disable-next-line tempo/no-unreasoned-state-sync -- moves the native animated view after a resize or a saved position change
  useEffect(() => {
    const target = pet.position * travel;
    if (session.dragging() || !session.sendTo(target)) return;
    x.set(target);
    y.set(0);
  }, [session, pet.position, travel, x, y]);

  const play = () => {
    const next = session.nextReaction();
    session.controller()?.interact();
    setReaction(next);
    session.later("reaction", 1_200, () => setReaction(null));
    if (next === "wave" && !still && !attention) {
      tilt.set(
        withSequence(
          withTiming(-12, { duration: 150 }),
          withTiming(12, { duration: 300 }),
          withTiming(0, { duration: 150 }),
        ),
      );
    }
    earn("heart");
  };

  const shake = (direction: -1 | 1) => {
    if (!session.isDizzy(direction)) return;
    setDizzy(true);
    session.later("dizzy", 900, () => setDizzy(false));
  };

  const hop = (from: number, move: ChatPetMove) => {
    session.controller()?.interact();
    const target = move.to * travel;
    session.sendTo(target);
    if (still) {
      x.set(target);
      y.set(0);
    } else {
      const via = move.bounce ?? (from + move.to) / 2;
      x.set(
        withSequence(
          withTiming(via * travel, { duration: 225 }),
          withTiming(target, { duration: 225 }),
        ),
      );
      y.set(
        withSequence(
          withTiming(move.bounce === null ? -16 : -20, { duration: 225 }),
          withTiming(0, { duration: 225 }),
        ),
      );
    }
    void save(chatPetUpdate({ position: move.to }));
    earn("scarf");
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

  const startDrag = () => {
    cancelAnimation(x);
    cancelAnimation(y);
    session.startDrag(pet.position * travel);
  };

  const moveDrag = (translationX: number, translationY: number) => {
    const moved = session.moveDrag(translationX);
    if (!moved) return;
    if (moved.turned !== 0) shake(moved.turned);
    x.set(Math.min(travel, Math.max(0, moved.from + translationX)));
    y.set(translationY);
  };

  const endDrag = (
    event: { translationX: number; translationY: number; velocityX: number },
    cancelled: boolean,
  ) => {
    const current = session.endDrag();
    if (!current) return;
    const raw = current.from + event.translationX;
    // Dropped well away from the perch: go back to where it was.
    const outside = Math.abs(event.translationY) > 120 || raw < -80 || raw > travel + 80;
    if (cancelled || outside || travel === 0) {
      session.sendTo(current.from);
      x.set(still ? current.from : withTiming(current.from, { duration: 225 }));
      y.set(still ? 0 : withTiming(0, { duration: 225 }));
      return;
    }
    const landed = Math.min(1, Math.max(0, raw / travel));
    hop(landed, chatPetRelease(landed, event.velocityX / 1_000, travel));
  };

  // oxlint-disable-next-line react/capitalized-calls -- Gesture.Pan is a gesture factory, not a React component.
  const pan = Gesture.Pan()
    .minDistance(DRAG_THRESHOLD)
    .shouldCancelWhenOutside(false)
    .runOnJS(true)
    .onStart(startDrag)
    .onUpdate((event) => moveDrag(event.translationX, event.translationY))
    .onEnd((event, success) => endDrag(event, !success))
    .onFinalize((event) => endDrag(event, true));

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

  const moves = [
    { id: "play", title: gt("Play") },
    { id: "hop-left", title: gt("Hop left") },
    { id: "hop-right", title: gt("Hop right") },
    { id: "throw-left", title: gt("Throw left") },
    { id: "throw-right", title: gt("Throw right") },
    { id: "reset-position", title: gt("Reset position") },
  ];
  const actions = [
    { id: "customize", title: gt("Customize…") },
    { id: "hide", title: gt("Hide for now") },
    { id: "disable", title: gt("Disable pet") },
  ];

  const choice = (title: string, selected: boolean, patch: Partial<ChatPetPreferences>) => ({
    id: JSON.stringify(patch),
    title,
    state: selected ? ("on" as const) : ("off" as const),
    patch,
  });
  const sizeIndex = ChatPetSize.literals.indexOf(pet.size);
  const resize = (title: string, next: number) => {
    const value = ChatPetSize.literals[next];
    return value === undefined || value === pet.size ? [] : [choice(title, false, { size: value })];
  };
  const groups = [
    {
      id: "pet",
      title: gt("Pet"),
      items: ChatPetKind.literals.map((kind) =>
        choice(m(chatPetKinds[kind].label), pet.kind === kind, { kind }),
      ),
    },
    {
      id: "color",
      title: gt("Color"),
      items: ScoutColor.literals.map((color) =>
        choice(m(scoutColors[color].label), pet.color === color, { color }),
      ),
    },
    {
      id: "size",
      title: gt("Size"),
      items: [
        ...resize(gt("Grow"), sizeIndex + 1),
        ...resize(gt("Shrink"), sizeIndex - 1),
        ...resize(gt("Reset size"), ChatPetSize.literals.indexOf(100)),
      ],
    },
    ...(pet.unlocked.length > 0
      ? [
          {
            id: "accessory",
            title: gt("Accessory"),
            items: [
              choice(gt("None"), pet.accessory === null, { accessory: null }),
              ...ChatPetAccessory.literals
                .filter((item) => pet.unlocked.includes(item))
                .map((item) =>
                  choice(m(chatPetAccessories[item].label), pet.accessory === item, {
                    accessory: item,
                  }),
                ),
            ],
          },
        ]
      : []),
  ];

  const runCommand = (id: string) => {
    switch (id) {
      case "play":
        return play();
      case "hop-left":
        return step(-1, false);
      case "hop-right":
        return step(1, false);
      case "throw-left":
        return step(-1, true);
      case "throw-right":
        return step(1, true);
      case "reset-position":
        return void save(chatPetUpdate({ position: 1 }));
      case "customize":
        return openSettings(navigation, "SettingsAppearance");
      case "hide":
        return setHidden(true);
      case "disable":
        return void save(chatPetUpdate({ enabled: false }));
      default: {
        const picked = groups.flatMap((group) => group.items).find((item) => item.id === id);
        if (picked) void save(chatPetUpdate(picked.patch));
      }
    }
  };

  return (
    <View
      className="mx-3 mb-1"
      pointerEvents="box-none"
      style={{ height: size }}
      onLayout={(event) => setTrackWidth(event.nativeEvent.layout.width)}
    >
      <GestureDetector gesture={pan}>
        <Animated.View style={[{ width: size, height: size }, animatedStyle]}>
          <Menu
            shouldOpenOnLongPress
            actions={[
              ...moves,
              ...groups.map((group) => ({
                id: group.id,
                title: group.title,
                subactions: group.items.map(({ id, title, state }) => ({ id, title, state })),
              })),
              ...actions,
            ]}
            onPressAction={({ nativeEvent }) => runCommand(nativeEvent.event)}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt("Chat pet {name}: {state}", {
                name: m(chatPetKinds[pet.kind].label),
                state: poseLabel,
              })}
              accessibilityActions={[...moves, ...actions].map(({ id, title }) => ({
                name: id === "play" ? "activate" : id,
                label: title,
              }))}
              onAccessibilityAction={(event: AccessibilityActionEvent) => {
                const name = event.nativeEvent.actionName;
                runCommand(name === "activate" ? "play" : name);
              }}
              hitSlop={Math.max(0, (44 - size) / 2)}
              onPress={play}
            >
              <ChatPetArt
                size={size}
                kind={pet.kind}
                color={pet.color}
                pose={dizzy && !attention ? "dizzy" : pose}
                accessory={pet.accessory}
              />
              {!attention && (reaction || unlocked) ? (
                <Text
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                  className="absolute -top-1 left-0 text-xs font-tempo-bold text-primary-text"
                >
                  {reaction ? REACTION_MARKS[reaction] : "★"}
                </Text>
              ) : null}
            </Pressable>
          </Menu>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}
