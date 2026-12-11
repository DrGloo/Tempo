import { createThreadHandoffEnvironmentAtoms } from "@drgloo/client-runtime/state/peerLinks";

import { connectionAtomRuntime } from "../connection/runtime";

export const threadHandoffEnvironment = createThreadHandoffEnvironmentAtoms(connectionAtomRuntime);
