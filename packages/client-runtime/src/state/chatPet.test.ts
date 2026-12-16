import { normalizeChatPet } from "@drgloo/contracts/settings";
import { describe, expect, it } from "vite-plus/test";

import {
  chatPetMove,
  createChatPetController,
  type ChatPetPose,
  type ChatPetThread,
} from "./chatPet.ts";

function harness() {
  let now = 0;
  let timer: { at: number; run: () => void } | null = null;
  const poses: ChatPetPose[] = [];
  let successes = 0;
  const controller = createChatPetController(
    {
      now: () => now,
      after: (delay, run) => {
        const next = { at: now + delay, run };
        timer = next;
        return () => {
          if (timer === next) timer = null;
        };
      },
    },
    (pose) => poses.push(pose),
    () => successes++,
  );
  return {
    controller,
    successes: () => successes,
    advance(ms: number) {
      const end = now + ms;
      while (timer !== null && (timer as { at: number }).at <= end) {
        const due: { at: number; run: () => void } = timer;
        timer = null;
        now = due.at;
        due.run();
      }
      now = end;
    },
  };
}

const running: ChatPetThread = {
  connected: true,
  activity: "working",
  runId: "run-1",
  runActive: true,
  runOutcome: null,
};
const finished: ChatPetThread = {
  ...running,
  activity: null,
  runActive: false,
  runOutcome: "success",
};

describe("chat pet controller", () => {
  it("types, rests, then sleeps", () => {
    const pet = harness();
    pet.controller.edit();
    expect(pet.controller.pose()).toBe("typing");
    pet.advance(900);
    expect(pet.controller.pose()).toBe("rest");
    pet.advance(20_000);
    expect(pet.controller.pose()).toBe("sleep");
    pet.controller.interact();
    expect(pet.controller.pose()).toBe("rest");
  });

  it("celebrates only a finish it watched", () => {
    const pet = harness();
    pet.controller.setThread(finished);
    expect(pet.controller.pose()).toBe("rest");
    pet.controller.setThread(running);
    pet.controller.setThread({ ...running, connected: false });
    pet.controller.setThread(finished);
    expect(pet.controller.pose()).toBe("rest");
    // Right after reconnecting, a finish may be a cached run catching up.
    pet.controller.setThread(running);
    pet.controller.setThread(finished);
    expect(pet.successes()).toBe(0);
    pet.controller.setThread(running);
    pet.advance(3_000);
    pet.controller.setThread(finished);
    expect([pet.controller.pose(), pet.successes()]).toEqual(["success", 1]);
    pet.advance(4_000);
    expect(pet.controller.pose()).toBe("rest");
  });

  it("puts a request above typing", () => {
    const pet = harness();
    pet.controller.setThread({ ...running, activity: "attention" });
    pet.controller.edit();
    expect(pet.controller.pose()).toBe("attention");
  });
});

describe("chat pet preferences and movement", () => {
  it("keeps valid fields beside invalid ones", () => {
    const pet = normalizeChatPet({ kind: "dragon", color: "sky", accessory: "star" });
    expect([pet.kind, pet.color, pet.accessory]).toEqual(["scout", "sky", null]);
  });

  it("bounces once off an edge", () => {
    expect(chatPetMove(0.9, 0.3)).toEqual({ to: expect.closeTo(0.9, 5), bounce: 1 });
  });
});
