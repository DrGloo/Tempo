import { type EnvironmentId } from "@drgloo/contracts/baseSchemas";
import { type PlaygroundCommand, type PlaygroundRoom } from "@drgloo/contracts/playground";
import { thrownErrorMessage } from "@drgloo/client-runtime/errors";
import { useGT } from "gt-react";
import { useState } from "react";

import { randomUUID } from "../../lib/utils";
import { toastManager } from "../ui/toast";
import {
  refreshPlaygroundRoom,
  sendPlaygroundCommand,
  usePlaygroundStore,
} from "./playgroundStore";

type RoomAction = Extract<PlaygroundCommand, { roomId: string; version: number }>["action"];

/**
 * Room controls. Each command names the version the user saw, so a device that is behind is
 * refused rather than acted on; the room is then refreshed and the user told.
 */
export function usePlaygroundCommands(environmentId: EnvironmentId, room: PlaygroundRoom) {
  const gt = useGT();
  const [pending, setPending] = useState<RoomAction | null>(null);

  const execute = async (action: RoomAction, text?: string): Promise<boolean> => {
    try {
      await sendPlaygroundCommand(environmentId, {
        action,
        requestId: randomUUID(),
        roomId: room.id,
        version: room.version,
        ...(text === undefined ? {} : { text }),
      });
      return true;
    } catch (error) {
      await refreshPlaygroundRoom(environmentId, room.id);
      const current = usePlaygroundStore
        .getState()
        .byEnvironment[environmentId]?.rooms.find((candidate) => candidate.id === room.id);
      if (current && current.version !== room.version) {
        toastManager.add({
          type: "warning",
          title: gt("This room changed on another device"),
          description: gt("It has been refreshed. Check its state and try again."),
        });
      } else {
        toastManager.add({
          type: "error",
          title: gt("Could not update the room"),
          description: thrownErrorMessage(error),
        });
      }
      return false;
    }
  };

  const run = async (action: RoomAction, text?: string): Promise<boolean> => {
    if (pending !== null) return false;
    setPending(action);
    return execute(action, text).finally(() => setPending(null));
  };

  return { pending, run };
}
