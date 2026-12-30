import { environmentRenameLock } from "@drgloo/client-runtime/environment-identity";
import type { EnvironmentId } from "@drgloo/contracts/baseSchemas";
import { ENVIRONMENT_NAME_MAX_LENGTH } from "@drgloo/contracts/environment";
import type { ServerConfig } from "@drgloo/contracts/server";
import { AuthSettingsWriteScope } from "@drgloo/contracts/auth";
import { useState } from "react";
import { T, useGT } from "gt-react";

import { useMessages } from "../../i18n/messages";
import { useUpdateEnvironmentSettings } from "../../hooks/useSettings";
import { useEnvironmentScope } from "../../state/session";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";

interface RenameEnvironmentTarget {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  /** Null while the environment is not connected, when its name cannot be saved. */
  readonly serverConfig: Pick<ServerConfig, "environment"> | null;
}

/** Renames a server for every client that connects to it. */
export function RenameEnvironmentDialog({
  open,
  onOpenChange,
  target,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly target: RenameEnvironmentTarget;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-md">
        <RenameEnvironmentForm target={target} onClose={() => onOpenChange(false)} />
      </DialogPopup>
    </Dialog>
  );
}

function RenameEnvironmentForm({
  target,
  onClose,
}: {
  readonly target: RenameEnvironmentTarget;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { environmentId, serverConfig } = target;
  const [name, setName] = useState(target.label);
  const canWrite = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const updateSettings = useUpdateEnvironmentSettings(environmentId);
  const lock = environmentRenameLock(
    { environment: serverConfig?.environment ?? null, canWriteSettings: canWrite },
    m,
  );
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (lock !== null) return;
        updateSettings({ environmentName: name.trim() });
        onClose();
      }}
    >
      <DialogHeader>
        <DialogTitle>
          <T>Rename environment</T>
        </DialogTitle>
        <DialogDescription>
          {lock ?? gt("Every device sees this name. Leave it empty to use the machine name.")}
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <Input
          autoFocus
          dir="auto"
          aria-label={gt("Environment name")}
          maxLength={ENVIRONMENT_NAME_MAX_LENGTH}
          value={name}
          disabled={lock !== null}
          onChange={(event) => setName(event.target.value)}
        />
      </DialogPanel>
      <DialogFooter variant="bare">
        <Button type="button" variant="outline" onClick={onClose}>
          <T>Cancel</T>
        </Button>
        <Button type="submit" disabled={lock !== null}>
          <T>Rename</T>
        </Button>
      </DialogFooter>
    </form>
  );
}
