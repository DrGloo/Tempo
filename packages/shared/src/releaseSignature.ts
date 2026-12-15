// @effect-diagnostics nodeBuiltinImport:off -- Node exposes Ed25519 and SSH public key material.
import * as NodeCrypto from "node:crypto";

export const releasePublicKey = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAjAk7mQ7QBT7cqv/MTsMMR6YlodsIlZshqSihlS16SX8=
-----END PUBLIC KEY-----`;

export const checksumNamespace = "tempo-cli-checksums-v1";

// OpenSSH PROTOCOL.sshsig lets the POSIX bootstrap verify the same bytes without Node.
function field(value: string | Buffer) {
  const bytes = Buffer.from(value);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(bytes.length);
  return Buffer.concat([length, bytes]);
}

const magic = Buffer.from("SSHSIG");
const algorithm = field("ssh-ed25519");
const parameters = Buffer.concat([field(checksumNamespace), field(""), field("sha512")]);

export function sshReleaseKey(publicKey: string) {
  const { x, crv } = NodeCrypto.createPublicKey(publicKey).export({ format: "jwk" });
  if (crv !== "Ed25519" || !x) throw new Error("Expected an Ed25519 release key.");
  return Buffer.concat([algorithm, field(Buffer.from(x, "base64url"))]);
}

function payload(body: string) {
  return Buffer.concat([
    magic,
    parameters,
    field(NodeCrypto.createHash("sha512").update(body).digest()),
  ]);
}

function envelope(publicKey: string, signature: Buffer) {
  return Buffer.concat([
    magic,
    Buffer.from([0, 0, 0, 1]),
    field(sshReleaseKey(publicKey)),
    parameters,
    field(Buffer.concat([algorithm, field(signature)])),
  ]).toString("base64");
}

export function signChecksums(body: string, key: NodeCrypto.KeyObject) {
  const publicKey = NodeCrypto.createPublicKey(key)
    .export({ format: "pem", type: "spki" })
    .toString();
  const signature = NodeCrypto.sign(null, payload(body), key);
  return `# SSHSIG ${envelope(publicKey, signature)}\n${body}`;
}

export function verifiedChecksums(text: string, publicKey: string) {
  const header = /^# SSHSIG ([A-Za-z0-9+/]+={0,2})\n/u.exec(text);
  if (!header?.[1]) return undefined;
  const body = text.slice(header[0].length);
  const signature = Buffer.from(header[1], "base64").subarray(-64);
  // Require exactly the pinned Ed25519 key, namespace, version and hash algorithm.
  if (signature.length !== 64 || header[1] !== envelope(publicKey, signature)) return undefined;
  return NodeCrypto.verify(null, payload(body), publicKey, signature) ? body : undefined;
}
