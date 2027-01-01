import * as Layer from "effect/Layer";
import * as Socket from "effect/socket/Socket";
import { requireOptionalNativeModule } from "expo";

import { holdMessagesForLaunch } from "../lib/launchPaintGate";
import {
  layerFromModule,
  type EarlyBufferedMessage,
  type EarlyConnectionStatus,
  type NativeModule,
  type WebSocketWithUpgradeStatus,
} from "./nativeWebSocketClient";

export type { EarlyBufferedMessage, EarlyConnectionStatus, WebSocketWithUpgradeStatus };

// OkHttp names the status of a refused upgrade only in the failure message,
// which React Native passes on as the close reason.
const REFUSED_UPGRADE = /^Expected HTTP 101 response but was '(\d{3})/;

type SocketListener = Parameters<Socket.WebSocketLike["addEventListener"]>[1];

/** Android builds before the full module: it only cancels a socket of React Native's that is still connecting. */
interface LegacyAndroidModule {
  readonly connect?: undefined;
  cancelConnecting(socketId: number): void;
}

const native = requireOptionalNativeModule<NativeModule | LegacyAndroidModule>("TempoWebSocket");
const fullNative: NativeModule | null =
  native !== null && native.connect !== undefined ? native : null;
const legacyNative: LegacyAndroidModule | null =
  native !== null && native.connect === undefined ? native : null;

export const supportsUpgradeHeaders =
  fullNative === null || fullNative.connectWithHeaders !== undefined;
export const supportsHeaders = supportsUpgradeHeaders;

function cancelIfConnecting(socket: WebSocket) {
  if (legacyNative !== null && socket.readyState === 0) {
    legacyNative.cancelConnecting((socket as WebSocket & { readonly _socketId: number })._socketId);
  }
}

export function hasMatchingEarlySocket(
  url: string,
  protocols: ReadonlyArray<string>,
  authorization: string,
): boolean {
  return fullNative?.hasMatchingEarlySocket?.(url, protocols, authorization) === true;
}

export function setLaunchHint(hint: string): void {
  fullNative?.setLaunchHint?.(hint);
}

export function forgetLaunchHint(environmentId: string): void {
  fullNative?.forgetLaunchHint?.(environmentId);
}

export function forgetRelayLaunchHint(): void {
  fullNative?.forgetRelayLaunchHint?.();
}

export function earlyConnectionStatus(): EarlyConnectionStatus | undefined {
  return fullNative?.earlyConnectionStatus?.();
}

export function openWithHeaders(
  url: string,
  options: Socket.WebSocketClientOptions,
): WebSocketWithUpgradeStatus {
  const ReactNativeWebSocket = globalThis.WebSocket as unknown as new (
    url: string,
    protocols: string | Array<string> | undefined,
    options: { readonly headers: Record<string, string> },
  ) => WebSocket;
  const socket = new ReactNativeWebSocket(url, options.protocols, {
    headers: { ...options.headers },
  });
  let hasOpened = false;
  let upgradeStatus: number | undefined;
  let failure: Socket.WebSocketEvent | undefined;
  const errorListeners = new Map<SocketListener, boolean>();
  const messageListeners = new Map<SocketListener, boolean>();

  const emitTo = (listeners: Map<SocketListener, boolean>, event: Socket.WebSocketEvent) => {
    const snapshot = [...listeners.entries()];
    for (const [listener, once] of snapshot) {
      if (once) listeners.delete(listener);
    }
    for (const [listener] of snapshot) {
      try {
        listener(event);
      } catch {
        // Isolate failing listeners so remaining handlers still run.
      }
    }
  };

  const heldMessages = holdMessagesForLaunch((event: Socket.WebSocketEvent) =>
    emitTo(messageListeners, event),
  );

  socket.addEventListener("open", () => {
    hasOpened = true;
  });
  socket.addEventListener("message", (event) => {
    heldMessages.receive(event);
  });
  socket.addEventListener("error", (event) => {
    if (hasOpened) {
      heldMessages.flush();
      emitTo(errorListeners, event);
    } else {
      failure = event;
    }
  });
  socket.addEventListener("close", (event) => {
    heldMessages.flush();
    if (!hasOpened) {
      const status = REFUSED_UPGRADE.exec(event.reason ?? "")?.[1];
      if (status !== undefined) upgradeStatus = Number(status);
    }
    if (failure !== undefined) {
      const pendingFailure = failure;
      failure = undefined;
      emitTo(errorListeners, pendingFailure);
    }
  });

  return {
    get readyState() {
      return socket.readyState;
    },
    get upgradeStatus() {
      return upgradeStatus;
    },
    addEventListener: (type, listener, listenerOptions) => {
      if (type === "error") {
        if (!errorListeners.has(listener)) {
          errorListeners.set(listener, listenerOptions?.once === true);
        }
      } else if (type === "message") {
        if (!messageListeners.has(listener)) {
          messageListeners.set(listener, listenerOptions?.once === true);
        }
      } else {
        socket.addEventListener(type, listener, listenerOptions);
      }
    },
    removeEventListener: (type, listener) => {
      if (type === "error") errorListeners.delete(listener);
      else if (type === "message") messageListeners.delete(listener);
      else socket.removeEventListener(type, listener);
    },
    close: (code, reason) => {
      heldMessages.flush();
      cancelIfConnecting(socket);
      socket.close(code, reason);
    },
    send: (data) => socket.send(data),
  };
}

const layerFallback: Layer.Layer<Socket.WebSocketConstructor> = Layer.succeed(
  Socket.WebSocketConstructor,
  (url, options) => {
    if (options !== undefined && typeof options !== "string" && !Array.isArray(options)) {
      return openWithHeaders(url, options);
    }
    const socket = new WebSocket(url, options);
    if (legacyNative !== null) {
      const close = socket.close.bind(socket);
      socket.close = (code, reason) => {
        cancelIfConnecting(socket);
        close(code, reason);
      };
    }
    return socket;
  },
);

export const layer: Layer.Layer<Socket.WebSocketConstructor> =
  fullNative !== null ? layerFromModule(fullNative) : layerFallback;
