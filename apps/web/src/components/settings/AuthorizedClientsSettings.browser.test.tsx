import {
  type AdvertisedEndpoint,
  AuthStandardClientScopes,
  EnvironmentId,
  managedCapabilityDenial,
  type ManagedPolicySummary,
} from "@drgloo/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import {
  AdvertisedEndpointListRow,
  AuthorizedClientsHeaderAction,
} from "./AuthorizedClientsSettings";

const localId = EnvironmentId.make("local");
const serviceId = EnvironmentId.make("service");

const state = vi.hoisted(() => ({
  primaryEnvironmentId: null as string | null,
  policies: new Map<string, unknown>(),
  createPairingCredential: vi.fn(),
}));

vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  usePrimaryEnvironmentId: (() => state.primaryEnvironmentId) as never,
}));
vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useServerConfigs: (() =>
    new Map(
      [...state.policies].map(([environmentId, managedPolicy]) => [
        environmentId,
        { managedPolicy },
      ]),
    )) as never,
}));
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: (() => state.createPairingCredential) as never,
}));
vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  readEnvironmentScope: (() => true) as never,
}));

const remoteClientsOff: ManagedPolicySummary = {
  organization: "Example Corp",
  lockedSettings: [],
  limits: { clients: ["desktop"] },
};

function setup(policies: ReadonlyArray<readonly [EnvironmentId, ManagedPolicySummary]>) {
  state.primaryEnvironmentId = localId;
  state.policies = new Map(policies);
}

const renderHeader = (environmentId: EnvironmentId) =>
  render(
    <AuthorizedClientsHeaderAction
      environmentId={environmentId}
      onPairingLinkCreated={() => {}}
      clientSessions={null}
      isRevokingOtherClients={false}
      onRevokeOtherClients={() => {}}
      delegatableScopes={[]}
    />,
  );

describe("AuthorizedClientsHeaderAction", () => {
  const denial = managedCapabilityDenial(remoteClientsOff, "remoteClients")!;

  it("follows the selected service's policy, not the primary's", async () => {
    setup([[serviceId, remoteClientsOff]]);
    await using screen = await renderHeader(serviceId);

    await expect.element(screen.getByRole("group", { name: denial })).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Create link" })).toBeDisabled();
  });

  it("leaves pairing open on an unmanaged service when the primary is managed", async () => {
    setup([[localId, remoteClientsOff]]);
    await using screen = await renderHeader(serviceId);

    await expect.element(screen.getByRole("button", { name: "Create link" })).toBeEnabled();
    expect(screen.getByRole("group", { name: denial }).query()).toBeNull();
  });

  it("creates the link when Enter is pressed in the client label field", async () => {
    setup([]);
    state.createPairingCredential.mockReset();
    state.createPairingCredential.mockReturnValue(new Promise(() => {}));
    await using screen = await render(
      <AuthorizedClientsHeaderAction
        environmentId={localId}
        onPairingLinkCreated={() => {}}
        clientSessions={null}
        isRevokingOtherClients={false}
        onRevokeOtherClients={() => {}}
        delegatableScopes={[...AuthStandardClientScopes]}
      />,
    );
    await screen.getByRole("button", { name: "Create link" }).click();
    const label = screen.getByPlaceholder("e.g. Living room iPad");
    await expect.element(label).toHaveFocus();
    await userEvent.keyboard("iPad{Enter}");

    await vi.waitFor(() => expect(state.createPairingCredential).toHaveBeenCalledTimes(1));
    expect(state.createPairingCredential).toHaveBeenCalledWith(
      expect.objectContaining({ input: expect.objectContaining({ label: "iPad" }) }),
    );
  });
});

describe("AdvertisedEndpointListRow", () => {
  const unreachableServe: AdvertisedEndpoint = {
    id: "tailscale-magicdns:https://host.example.ts.net",
    label: "Tailscale HTTPS",
    provider: { id: "tailscale", label: "Tailscale", kind: "private-network", isAddon: false },
    httpBaseUrl: "https://host.example.ts.net/",
    wsBaseUrl: "wss://host.example.ts.net/",
    reachability: "private-network",
    compatibility: { hostedHttpsApp: "compatible", desktopApp: "compatible" },
    source: "desktop-core",
    status: "unavailable",
  };

  it("offers Disable, not Setup, while Serve is saved on but its probe fails", async () => {
    setup([]);
    const onDisable = vi.fn();
    await using screen = await render(
      <AdvertisedEndpointListRow
        endpoint={unreachableServe}
        isDefault={false}
        onSetDefault={() => {}}
        onSetupTailscaleServe={() => {}}
        onDisableTailscaleServe={onDisable}
        isUpdatingTailscaleServe={false}
        tailscaleServeEnabled
      />,
    );

    await screen.getByRole("button", { name: "Disable" }).click();
    expect(onDisable).toHaveBeenCalledWith(unreachableServe);
    expect(screen.getByRole("button", { name: "Setup" }).query()).toBeNull();
    expect(screen.getByText("Setup required").query()).toBeNull();
  });
});
