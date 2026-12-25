import type { EnvironmentProject } from "@drgloo/client-runtime/state/shell";
import { EnvironmentId, ProjectId } from "@drgloo/contracts/baseSchemas";
import { type ServerSettings } from "@drgloo/contracts/settings";
import { resolveProjectScripts } from "@drgloo/shared/projectScripts";
import { AsyncResult, Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";

const mocks = vi.hoisted(() => ({
  run: (_command: unknown, _value: unknown): Promise<unknown> => Promise.resolve(undefined),
}));

vi.mock(import("../../state/use-atom-command"), () => ({
  useAtomCommand: ((command: unknown) => (value: unknown) => mocks.run(command, value)) as never,
}));

vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: () => [],
  readProjects: () => [],
}));

import { render } from "../../../test/render";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { serverEnvironment } from "../../state/server";
import type { NewProjectScriptInput } from "../ProjectScriptsControl";
import { useProjectScriptEditing } from "./useProjectScriptEditing";

const environmentId = EnvironmentId.make("environment-local");
const project = {
  environmentId,
  id: ProjectId.make("project-actions"),
  workspaceRoot: "/repo",
  scripts: [],
} as unknown as EnvironmentProject;

const importInput = (name: string, command: string): NewProjectScriptInput => ({
  name,
  command,
  icon: "play",
  runOnWorktreeCreate: false,
  waitForSetup: false,
  runOnSettle: false,
  previewUrl: null,
  autoOpenPreview: false,
});

/** A host that holds the first settings write until the test releases it. */
function fakeHost() {
  let settings = {
    defaultProjectScripts: [],
    projectScriptOverrides: {},
    projectSettingsOverrides: {},
    projectSettingsFolded: false,
  } as unknown as ServerSettings;
  // Derived from the config stream in production, so tests stand in a writable atom.
  const settingsAtom = Atom.keepAlive(Atom.make<ServerSettings | null>(settings));
  vi.spyOn(serverEnvironment, "settingsValueAtom").mockReturnValue(settingsAtom);
  const firstWrite = Promise.withResolvers<void>();
  let writes = 0;
  mocks.run = async (command, value) => {
    if (command === serverEnvironment.updateSettings) {
      const { patch } = (value as { input: { patch: Partial<ServerSettings> } }).input;
      writes += 1;
      if (writes === 1) await firstWrite.promise;
      settings = {
        ...settings,
        projectScriptOverrides: {
          ...settings.projectScriptOverrides,
          ...patch.projectScriptOverrides,
        },
      };
      appAtomRegistry.set(settingsAtom, settings);
      return AsyncResult.success(settings);
    }
    return AsyncResult.success(undefined);
  };
  return {
    releaseFirstWrite: () => firstWrite.resolve(),
    savedScriptNames: () => resolveProjectScripts(settings, project).map((script) => script.name),
  };
}

type Editing = ReturnType<typeof useProjectScriptEditing>;

function Harness(props: { onEditing: (editing: Editing) => void }) {
  props.onEditing(useProjectScriptEditing({ environmentId, project }));
  return null;
}

it("keeps an imported action that was still saving when the next import started", async () => {
  const host = fakeHost();
  let editing: Editing | undefined;
  await using _screen = await render(<Harness onEditing={(next) => (editing = next)} />);

  const first = editing!.importProjectScript(importInput("Shared build", "echo build"));
  const second = editing!.importProjectScript(importInput("Shared checks", "echo check"));
  host.releaseFirstWrite();
  await Promise.all([first, second]);

  expect(host.savedScriptNames()).toEqual(["Shared build", "Shared checks"]);
});

it("imports an action once when it is picked again while its first import saves", async () => {
  const host = fakeHost();
  let editing: Editing | undefined;
  await using _screen = await render(<Harness onEditing={(next) => (editing = next)} />);

  const first = editing!.importProjectScript(importInput("Shared build", "echo build"));
  const again = editing!.importProjectScript(importInput("Shared build", "echo build"));
  host.releaseFirstWrite();
  await Promise.all([first, again]);

  expect(host.savedScriptNames()).toEqual(["Shared build"]);
});
