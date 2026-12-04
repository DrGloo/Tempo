export interface CloudPublicConfig {
  readonly clerk: {
    readonly publishableKey: string | null;
    readonly jwtTemplate: string | null;
  };
  readonly relay: {
    readonly url: string | null;
  };
  readonly observability: {
    readonly tracesUrl: string | null;
    readonly tracesDataset: string | null;
    readonly tracesToken: string | null;
  };
}

const EMPTY_CONFIG: CloudPublicConfig = {
  clerk: { publishableKey: null, jwtTemplate: null },
  relay: { url: null },
  observability: { tracesUrl: null, tracesDataset: null, tracesToken: null },
};

/** Tempo mobile has no hosted Connect relay; config is always empty. */
export function resolveCloudPublicConfig(): CloudPublicConfig {
  return EMPTY_CONFIG;
}

export function hasCloudPublicConfig(): boolean {
  return false;
}
