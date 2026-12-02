import { assertLocalEmulatorProject, demoProject, ProbeError } from "./probeContract.mjs";
import { createReadCursorCodec } from "./readCursor.mjs";

function decodeLocalCursorKey(encoded) {
  if (typeof encoded !== "string" || !/^[A-Za-z0-9_-]{43}$/u.test(encoded)) {
    throw new ProbeError("service_unavailable");
  }
  const key = Buffer.from(encoded, "base64url");
  if (key.toString("base64url") !== encoded) throw new ProbeError("service_unavailable");
  return key;
}

function localCursorCodec() {
  assertLocalEmulatorProject(process.env);
  const {
    EKY_EMULATOR_CURSOR_KEY: originalKey,
    EKY_EMULATOR_CURSOR_NEXT_KEY: nextKey,
    EKY_EMULATOR_CURSOR_ACTIVE_KID: activeKid = "local"
  } = process.env;
  if (originalKey !== undefined && originalKey === nextKey) throw new ProbeError("service_unavailable");
  const keys = new Map();
  if (originalKey !== undefined) keys.set("local", decodeLocalCursorKey(originalKey));
  if (nextKey !== undefined) keys.set("local-next", decodeLocalCursorKey(nextKey));
  return createReadCursorCodec({ activeKid, keys });
}

export const emulatorPageSettings = Object.freeze({ environmentId: demoProject, getCursorCodec: localCursorCodec });
