import * as NodeSqlite from "node:sqlite";

import type { ServerProviderUsageWindow } from "@drgloo/contracts/providerUsageLimits";
import * as Cause from "effect/Cause";
import * as Digest from "effect/crypto/Digest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Hex from "effect/encoding/Hex";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import {
  clampPercent,
  makeUnavailableUsageLimits,
  makeUsageLimits,
} from "@drgloo/provider-core/server/usageLimits";
import * as HostProcess from "@drgloo/shared/HostProcess";

const AuthFile = Schema.Struct({ "opencode-go": Schema.optionalKey(Schema.Unknown) });
const ApiAuth = Schema.Struct({ type: Schema.Literal("api"), key: Schema.String });
const decodeAuthFile = Schema.decodeEffect(Schema.fromJsonString(AuthFile));
const decodeApiAuth = Schema.decodeUnknownOption(ApiAuth);
const StoredMetadata = Schema.optionalKey(
  Schema.NullOr(
    Schema.Struct({
      server: Schema.optionalKey(Schema.Unknown),
      accountID: Schema.optionalKey(Schema.Unknown),
      orgID: Schema.optionalKey(Schema.Unknown),
    }),
  ),
);
// OpenCode 2's database tags a stored key "key"; auth.json tags it "api". A Console
// sign-in stores an OAuth access token, which users report the Go usage endpoint accepts.
const StoredCredential = Schema.Union([
  Schema.Struct({ type: Schema.Literal("key"), key: Schema.String, metadata: StoredMetadata }),
  Schema.Struct({
    type: Schema.Literal("oauth"),
    access: Schema.String,
    expires: Schema.optionalKey(Schema.Unknown),
    metadata: StoredMetadata,
  }),
]);
const decodeStoredCredential = Schema.decodeOption(Schema.fromJsonString(StoredCredential));

interface GoCredential {
  readonly token: string;
  readonly oauth: boolean;
  /** What the fingerprint hashes: each device login mints its own token, so OAuth uses the account. */
  readonly identity: string;
}
const UsageWindow = Schema.Struct({
  percent: Schema.Finite,
  resetsAt: Schema.DateTimeUtcFromString,
});
const UsageResponse = Schema.Struct({
  usage: Schema.Struct({ rolling: UsageWindow, weekly: UsageWindow, monthly: UsageWindow }),
});

// Select before decoding so a self-hosted connection cannot fall
// through to another stored account. NULL-active rows predate the selection flag.
class OpenCodeCredentialReadError extends Schema.TaggedError<OpenCodeCredentialReadError>()(
  "OpenCodeCredentialReadError",
  { databasePath: Schema.String, cause: Schema.Defect() },
) {
  override get message(): string {
    return `Could not read OpenCode credentials from ${this.databasePath}.`;
  }
}

// Returns "" for a row without a usable key, so callers can tell it from no row.
const readStoredCredential = (
  databasePath: string,
  integrationId: "opencode" | "opencode-go",
  now: number,
) =>
  Effect.try({
    try: (): GoCredential | "" | undefined => {
      const database = new NodeSqlite.DatabaseSync(databasePath, { readOnly: true });
      try {
        database.exec("PRAGMA busy_timeout = 100");
        const row = database
          .prepare(
            `SELECT value, active FROM credential
             WHERE integration_id = ?
             ORDER BY active IS NOT 0 DESC, active DESC, time_created DESC, id DESC LIMIT 1`,
          )
          .get(integrationId);
        if (!row) return undefined;
        const stored =
          row.active !== 0 && typeof row.value === "string"
            ? Option.getOrUndefined(decodeStoredCredential(row.value))
            : undefined;
        if (!stored) return "";
        const server = stored.metadata?.server;
        if (typeof server === "string") {
          const url = new URL(server);
          if (`${url.origin}${url.pathname.replace(/\/+$/, "")}` !== "https://opencode.ai/console")
            return "";
        }
        if (stored.type === "key") {
          const token = stored.key.trim();
          return token ? { token, oauth: false, identity: token } : "";
        }
        const token = stored.access.trim();
        const { accountID, orgID } = stored.metadata ?? {};
        // OpenCode stores the expiry in epoch milliseconds and refreshes the token on use.
        const expired = typeof stored.expires === "number" && stored.expires <= now;
        if (!token || expired) return "";
        return {
          token,
          oauth: true,
          identity:
            typeof accountID === "string" && accountID
              ? `account:${accountID}\0${typeof orgID === "string" ? orgID : ""}`
              : token,
        };
      } finally {
        database.close();
      }
    },
    catch: (cause) => new OpenCodeCredentialReadError({ databasePath, cause }),
  }).pipe(Effect.orElseSucceed((): "" => ""));

/** External OpenCode servers own their credentials; never read the host's account for them. */
export const readOpenCodeGoUsageLimits = Effect.fn("readOpenCodeGoUsageLimits")(function* (input: {
  readonly enabled: boolean;
  readonly serverUrl: string;
  readonly environment: NodeJS.ProcessEnv;
}) {
  const now = yield* DateTime.now;
  const checkedAt = DateTime.formatIso(now);
  const unsupported = makeUnavailableUsageLimits({ checkedAt, reason: "unsupported" });
  const failed = (message: string) =>
    makeUnavailableUsageLimits({ checkedAt, reason: "probeFailed", message });
  if (!input.enabled || input.serverUrl.trim()) return unsupported;

  return yield* Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const env = input.environment;
    const dataHome =
      env.XDG_DATA_HOME ||
      path.join(
        env.HOME || env.USERPROFILE || (yield* HostProcess.HomeDirectory),
        ".local",
        "share",
      );
    const authPath = path.join(dataHome, "opencode", "auth.json");
    const contents =
      env.OPENCODE_AUTH_CONTENT ||
      (yield* fs.readFileString(authPath).pipe(
        Effect.catchTags({
          PlatformError: (error) =>
            error.reason._tag === "NotFound" ? Effect.succeed("{}") : Effect.fail(error),
        }),
      ));
    const auth = yield* decodeAuthFile(contents);
    const apiAuth = decodeApiAuth(auth["opencode-go"]);
    // OpenCode overlays stored API credentials after environment credentials.
    const goKey = (Option.isSome(apiAuth) ? apiAuth.value.key : env.OPENCODE_API_KEY)?.trim();
    // Console supplies Go credentials in OpenCode 2. Inline auth explicitly
    // overrides local credentials, including the Console connection.
    const databaseFile = env.OPENCODE_DB ?? "opencode.db";
    const databasePath = path.resolve(dataHome, "opencode", databaseFile);
    const nowMillis = DateTime.toEpochMillis(now);
    const readsDatabase = !env.OPENCODE_AUTH_CONTENT && databaseFile !== ":memory:";
    const consoleCredential = readsDatabase
      ? yield* readStoredCredential(databasePath, "opencode", nowMillis)
      : "";
    // OpenCode 2 imports auth.json once, so a replaced Go key only exists here.
    const storedGo = readsDatabase
      ? yield* readStoredCredential(databasePath, "opencode-go", nowMillis)
      : "";
    // OpenCode 2 connects Go through Console when the environment key has Go, which
    // puts that key ahead of a stored Go key. Any Console row, even an inactive or
    // rejected one, stops OpenCode from using the environment key there.
    const environmentKey =
      storedGo && consoleCredential === undefined ? env.OPENCODE_API_KEY?.trim() : undefined;
    const apiCredential = (key: string | undefined): GoCredential | undefined =>
      key ? { token: key, oauth: false, identity: key } : undefined;
    const credentials = [
      ...new Map(
        [consoleCredential, apiCredential(environmentKey), storedGo, apiCredential(goKey)].flatMap(
          (entry) => (entry ? [[entry.token, entry] as const] : []),
        ),
      ).values(),
    ];
    let credential = credentials[0];
    if (!credential) return unsupported;

    const client = yield* HttpClient.HttpClient;
    const readUsage = (key: string) =>
      client.execute(
        HttpClientRequest.get("https://opencode.ai/zen/go/v1/usage").pipe(
          HttpClientRequest.bearerToken(key),
        ),
      );
    let response = yield* readUsage(credential.token);
    for (const next of credentials.slice(1)) {
      if (response.status !== 401 && response.status !== 403) break;
      credential = next;
      response = yield* readUsage(credential.token);
    }
    // A valid Zen key can exist without a Go subscription. A rejected Console sign-in is
    // no reading either, as before Tempo read sign-ins, not a failure to report.
    if (response.status === 403 || (credential.oauth && response.status === 401)) {
      return unsupported;
    }
    if (response.status < 200 || response.status >= 300)
      return failed(
        `OpenCode Go usage request failed (HTTP ${response.status}).${
          response.status === 401 ? " Check the OpenCode Go API key." : ""
        }`,
      );
    const decoded = yield* HttpClientResponse.schemaBodyJson(UsageResponse)(response).pipe(
      Effect.option,
    );
    if (Option.isNone(decoded))
      return failed("Tempo could not read the OpenCode Go usage response.");
    const body = decoded.value;
    const windows: ServerProviderUsageWindow[] = [
      {
        id: "go_rolling",
        kind: "session",
        label: "Go session",
        windowDurationMins: 5 * 60,
        usedPercent: clampPercent(body.usage.rolling.percent),
        resetsAt: DateTime.formatIso(body.usage.rolling.resetsAt),
      },
      {
        id: "go_weekly",
        kind: "weekly",
        label: "Go weekly",
        windowDurationMins: 7 * 24 * 60,
        usedPercent: clampPercent(body.usage.weekly.percent),
        resetsAt: DateTime.formatIso(body.usage.weekly.resetsAt),
      },
      {
        id: "go_monthly",
        kind: "monthly",
        label: "Go monthly",
        usedPercent: clampPercent(body.usage.monthly.percent),
        resetsAt: DateTime.formatIso(body.usage.monthly.resetsAt),
      },
    ];
    const digest = yield* Digest.Digest;
    // Unkeyed hashes match across environments; random Go keys resist offline guessing.
    const credentialFingerprint = yield* digest
      .digest(Digest.sha256, new TextEncoder().encode(`opencode-go\0${credential.identity}`))
      .pipe(Effect.map(Hex.encode), Effect.orDie);
    return {
      ...makeUsageLimits({ checkedAt, windows }),
      credentialFingerprint,
    };
  }).pipe(
    Effect.timeout("5 seconds"),
    Effect.catch((error) =>
      Effect.succeed(
        failed(
          Cause.isTimeoutError(error)
            ? "The OpenCode Go usage check timed out after 5 seconds."
            : error._tag === "HttpClientError"
              ? "Could not reach OpenCode Go to read usage."
              : `Could not read OpenCode credentials (${
                  input.environment.OPENCODE_AUTH_CONTENT ? "OPENCODE_AUTH_CONTENT" : "auth.json"
                }).`,
        ),
      ),
    ),
  );
});
