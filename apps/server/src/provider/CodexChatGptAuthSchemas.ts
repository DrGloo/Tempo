import * as Schema from "effect/Schema";
import * as Jwks from "effect/jose/Jwks";

export class TransientExchangeError extends Schema.TaggedError<TransientExchangeError>()(
  "CodexChatGptTransientExchangeError",
  { detail: Schema.String },
) {}

const TokenResponse = Schema.Struct({
  access_token: Schema.NonEmptyString,
  refresh_token: Schema.optionalKey(Schema.NonEmptyString),
  id_token: Schema.optionalKey(Schema.String),
  token_type: Schema.String,
  expires_in: Schema.Int.check(Schema.isGreaterThan(0)),
  scope: Schema.String,
  earliest_refresh_at: Schema.optionalKey(Schema.Union([Schema.Finite, Schema.String])),
});

const ChatGptCredentialRecord = Schema.Struct({
  clientId: Schema.String,
  accessToken: Schema.String,
  refreshToken: Schema.NullOr(Schema.String),
  expiresAt: Schema.Finite,
  earliestRefreshAt: Schema.NullOr(Schema.Finite),
  scopes: Schema.Array(Schema.String),
  subject: Schema.String,
  email: Schema.NullOr(Schema.String),
  idToken: Schema.optionalKey(Schema.String),
  issuer: Schema.optionalKey(Schema.String),
});

export type CodexChatGptCredentials = typeof ChatGptCredentialRecord.Type;

export const Sessions = Schema.Struct({
  activeClientId: Schema.NullOr(Schema.String),
  sessions: Schema.Array(ChatGptCredentialRecord),
});

export const Registration = Schema.Struct({
  clientId: Schema.String.check(Schema.isPattern(/^oaiapp_/u)),
  subject: Schema.optionalKey(Schema.String),
  connectionLabel: Schema.optionalKey(Schema.String),
  sharingEnabled: Schema.optionalKey(Schema.Boolean),
  email: Schema.optionalKey(Schema.NullOr(Schema.String)),
  redirectUri: Schema.optionalKey(
    Schema.String.check(
      Schema.isPattern(/^http:\/\/(?:127\.0\.0\.1|localhost):[1-9]\d{0,4}\/auth\/callback$/u),
    ),
  ),
});

export const RegistrationProfiles = Schema.Struct({
  profiles: Schema.Array(Registration),
  lastClientId: Schema.NullOr(Schema.String),
});

export const decodeRegistration = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Union([RegistrationProfiles, Registration])),
);
export const encodeRegistration = Schema.encodeEffect(Schema.fromJsonString(RegistrationProfiles));
export const profileMethodId = (clientId: string) => `chatgpt-profile:${clientId}`;

const Discovery = Schema.Struct({
  issuer: Schema.String,
  authorization_endpoint: Schema.String,
  token_endpoint: Schema.String,
  jwks_uri: Schema.String,
  revocation_endpoint: Schema.optionalKey(Schema.String),
});

const OAuthError = Schema.Struct({ error: Schema.String });

export const JWKS_CACHE_TTL_MS = 10 * 60 * 1000;

export const IdTokenClaims = Schema.Struct({
  sub: Schema.String,
  nonce: Schema.optionalKey(Schema.Unknown),
  email: Schema.optionalKey(Schema.Unknown),
});

export const decodeKeySet = Schema.decodeUnknownEffect(Jwks.KeySet);
export const decodeSessions = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Union([Sessions, ChatGptCredentialRecord])),
);
export const encodeSessions = Schema.encodeEffect(Schema.fromJsonString(Sessions));
export const decodeTokens = Schema.decodeUnknownSync(TokenResponse);
export const decodeDiscoveryEffect = Schema.decodeUnknownEffect(Discovery);
export const decodeOAuthError = Schema.decodeUnknownSync(OAuthError);

export type TokenResponse = typeof TokenResponse.Type;
export type Discovery = typeof Discovery.Type;
