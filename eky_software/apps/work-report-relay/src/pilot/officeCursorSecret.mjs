import { ProbeError } from "../probeContract.mjs";
import { createReadCursorCodec } from "../readCursor.mjs";

// One versioned secret makes the active key and both verification keys an atomic configuration.
export function officeCursorCodec(secret, projectId) {
  const unavailable = () => new ProbeError("service_unavailable");
  if (typeof secret !== "string" || Buffer.byteLength(secret) > 1024) throw unavailable();
  let config;
  try {
    config = JSON.parse(secret);
  } catch {
    throw unavailable();
  }
  if (!Array.isArray(config) || config.length !== 3 || config[0] !== projectId) throw unavailable();
  const [, activeKid, entries] = config;
  if (!Array.isArray(entries) || entries.length < 1 || entries.length > 2) throw unavailable();
  const keys = new Map();
  const materials = new Set();
  for (const entry of entries) {
    if (!Array.isArray(entry) || entry.length !== 2) throw unavailable();
    const [kid, encoded] = entry;
    if (keys.has(kid) || materials.has(encoded) || typeof encoded !== "string" ||
        !/^[A-Za-z0-9_-]{43}$/u.test(encoded)) throw unavailable();
    const bytes = Buffer.from(encoded, "base64url");
    if (bytes.toString("base64url") !== encoded) throw unavailable();
    keys.set(kid, bytes);
    materials.add(encoded);
  }
  return createReadCursorCodec({ activeKid, keys });
}
