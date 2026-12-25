import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeNet from "node:net";
import * as NodePath from "node:path";
const { entry, bound, valueFlags, staleRuntime, node, platform, claim } = __options__;
const refused = new Map([
  ["cdp", ["--platform", "--udid", "--config", "--session"]],
  ["connection", ["--platform", "--udid"]],
]);
const managed = ["connect", "disconnect", "auth", "daemon"];
const args = process.argv.slice(2);
const end = args.indexOf("--");
const options = end < 0 ? args : args.slice(0, end);
const valued = new Set(valueFlags);
let name = "";
for (let index = 0; index < args.length; index++) {
  const arg = args[index];
  if (arg === "--") {
    name = args[index + 1] ?? "";
    break;
  }
  if (!arg.startsWith("-")) {
    name = arg;
    break;
  }
  if (!arg.includes("=") && valued.has(arg)) index++;
}
const informational =
  args.length === 0 ||
  ["help", "--help", "-h", "--version", "version"].includes(args[0]) ||
  options.includes("--help") ||
  options.includes("-h");
if (!informational && managed.includes(name)) {
  console.error(
    "Tempo manages this command's connection to the device, so `" +
      name +
      "` is not available through it.",
  );
  process.exit(1);
}
if (!informational && name === "device") {
  console.error(
    "`device status` reads this machine's device claims, not those on the device's host, so it is not available through this command. Quote the DEVICE_IN_USE error instead.",
  );
  process.exit(1);
}
const skip = refused.get(name) ?? [];
if (!informational)
  for (let index = 0; index + 1 < bound.length; index += 2)
    if (
      !skip.includes(bound[index]) &&
      !options.some((arg) => arg === bound[index] || arg.startsWith(bound[index] + "="))
    )
      options.push(bound[index], bound[index + 1]);
const command = end < 0 ? options : [...options, ...args.slice(end)];
const hasValue = (flag) => {
  const index = options.indexOf(flag);
  return (
    options.some((arg) => arg.startsWith(flag + "=") && arg.length > flag.length + 1) ||
    (index >= 0 && !!options[index + 1] && !options[index + 1].startsWith("--"))
  );
};
if (
  !informational &&
  !skip.includes("--session") &&
  !(hasValue("--config") && hasValue("--session"))
) {
  console.error("Call device_open first and run the agent-device command it returns.");
  process.exit(1);
}
if (!NodeFS.existsSync(entry)) {
  console.error(staleRuntime);
  process.exit(1);
}
const valueOf = (flag) => {
  const inline = options.find((arg) => arg.startsWith(flag + "="));
  if (inline) return inline.slice(flag.length + 1);
  const index = options.indexOf(flag);
  return index >= 0 ? options[index + 1] : undefined;
};
const endpoint = () => {
  try {
    const url = new URL(
      valueOf("--daemon-base-url") ??
        JSON.parse(NodeFS.readFileSync(valueOf("--config"), "utf8")).daemonBaseUrl,
    );
    return ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) && url.port ? url : undefined;
  } catch {
    return undefined;
  }
};
const local = informational || refused.has(name) ? undefined : endpoint();
if (local) {
  const failure = await new Promise((resolve) => {
    const socket = NodeNet.connect({
      host: local.hostname.replace(/^\[|\]$/g, ""),
      port: Number(local.port),
    });
    socket.setTimeout(3000, () => {
      socket.destroy();
      resolve("ETIMEDOUT");
    });
    socket.once("connect", () => {
      socket.destroy();
      resolve(undefined);
    });
    socket.once("error", (error) => resolve(error.code ?? "ERROR"));
  });
  if (failure === "EPERM" || failure === "EACCES") {
    console.error(
      "This shell cannot reach Tempo's device connection at " +
        local.host +
        " (connect " +
        failure +
        "): a network sandbox is blocking localhost. Run this command again with network access, outside the sandbox.",
    );
    process.exit(1);
  }
  if (failure) {
    console.error(
      "Tempo's device connection at " +
        local.host +
        " is not reachable from this shell (connect " +
        failure +
        "). Call device_open again to reconnect; if that succeeds and this repeats, this shell runs in a network sandbox, so run the command with network access, outside the sandbox.",
    );
    process.exit(1);
  }
}
// The shared launcher uses the directory of the session's bound launcher, so both hold one claim.
const claimSession = claim.targetsDir ? (valueOf("--session") ?? "") : "";
const recordedClaimDirectory = () => {
  if (!/^[\w-][\w.-]*$/.test(claimSession)) return null;
  try {
    return NodeFS.readFileSync(NodePath.join(claim.targetsDir, claimSession, claim.file), "utf8");
  } catch {
    return null;
  }
};
const claimDirectory = claim.targetsDir ? recordedClaimDirectory() : claim.directory;
const cwd =
  !informational &&
  claimDirectory &&
  claim.commands.includes(name) &&
  NodeFS.existsSync(claimDirectory)
    ? claimDirectory
    : undefined;
if (cwd) {
  const pathFlags = new Set(claim.pathFlags);
  const url = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
  const absolute = (value) =>
    !value || NodePath.isAbsolute(value) || value.startsWith("~") || url.test(value)
      ? value
      : NodePath.resolve(value);
  const operands = [];
  for (let index = 0; index < command.length; index++) {
    const arg = command[index];
    if (arg === "--") {
      for (let rest = index + 1; rest < command.length; rest++) operands.push(rest);
      break;
    }
    if (!arg.startsWith("-")) {
      operands.push(index);
      continue;
    }
    const equals = arg.indexOf("=");
    const flag = equals < 0 ? arg : arg.slice(0, equals);
    if (equals >= 0) {
      if (pathFlags.has(flag)) command[index] = flag + "=" + absolute(arg.slice(equals + 1));
    } else if (valued.has(flag)) {
      if (++index < command.length && pathFlags.has(flag))
        command[index] = absolute(command[index]);
    } else if (flag === "--save-script" && /[\\/]/.test(command[index + 1] ?? "")) {
      // agent-device reads the word after --save-script as its path only when it looks like one.
      index++;
      command[index] = absolute(command[index]);
    }
  }
  const file =
    name === "push" || name === "reinstall"
      ? operands[2]
      : name === "install" && operands.length > 1
        ? operands.at(-1)
        : undefined;
  // A push payload is a file or inline JSON.
  if (file !== undefined && (name !== "push" || NodeFS.existsSync(NodePath.resolve(command[file]))))
    command[file] = absolute(command[file]);
}
const env = { ...process.env, ELECTRON_RUN_AS_NODE: "1" };
delete env.AGENT_DEVICE_DAEMON_BASE_URL;
delete env.AGENT_DEVICE_DAEMON_AUTH_TOKEN;
delete env.AGENT_DEVICE_CONFIG;
const child = NodeChildProcess.spawn(node, [entry, ...command], {
  stdio: "inherit",
  env,
  ...(cwd ? { cwd } : {}),
});
// Stopping the launcher must stop agent-device too, or the child outlives it and keeps the device.
const forwardedSignals = ["SIGTERM", "SIGINT"];
const forwardSignal = (signal) => {
  if (child.exitCode === null && child.signalCode === null) child.kill(signal);
};
const clearSignalListeners = () => {
  for (const signal of forwardedSignals) process.off(signal, forwardSignal);
};
for (const signal of forwardedSignals) process.on(signal, forwardSignal);
child.on("error", (error) => {
  clearSignalListeners();
  console.error(error.message);
  process.exitCode = 1;
});
child.on("exit", (code, signal) => {
  clearSignalListeners();
  if (signal && platform !== "win32") {
    process.kill(process.pid, signal);
    return;
  }
  process.exitCode = code ?? 1;
});
