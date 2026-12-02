import { maxReportBytes, ProbeError } from "../probeContract.mjs";

const maxContainerDepth = 16;
const unsignedIntegerToken = /^(?:0|[1-9][0-9]{0,15})$/u;
const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function invalidReport() {
  throw new ProbeError("invalid_report");
}

// Check the two properties JSON.parse cannot recover from its finished tree:
// depth before allocation, and repeated member names before the last one wins.
function checkContainers(source) {
  const containers = [];
  const followedByColon = /[ \t\r\n]*:/y;
  let offset = 0;
  while (offset < source.length) {
    const start = offset;
    const char = source[offset++];
    if (char === "{" || char === "[") {
      if (containers.length === maxContainerDepth) invalidReport();
      containers.push(char === "{" ? new Set() : null);
    } else if (char === "}" || char === "]") {
      const frame = containers.pop();
      if (frame === undefined || (char === "]") !== (frame === null)) invalidReport();
    } else if (char === '"') {
      while (offset < source.length && source[offset] !== '"') {
        offset += source[offset] === "\\" ? 2 : 1;
      }
      if (offset >= source.length) invalidReport();
      offset++;
      followedByColon.lastIndex = offset;
      if (followedByColon.test(source)) {
        const keys = containers.at(-1);
        const name = JSON.parse(source.slice(start, offset));
        if (!keys || keys.has(name)) invalidReport();
        keys.add(name);
      }
    }
  }
  if (containers.length !== 0) invalidReport();
}

function checkScalar(key, value, context) {
  if (!key.isWellFormed() || (typeof value === "string" && !value.isWellFormed())) invalidReport();
  if (typeof value === "number" && (!unsignedIntegerToken.test(context.source) || !Number.isSafeInteger(value))) {
    invalidReport();
  }
  return value;
}

export function parseReportJson(rawBytes) {
  if (!(rawBytes instanceof Uint8Array)) invalidReport();
  if (rawBytes.byteLength > maxReportBytes) throw new ProbeError("payload_too_large");
  try {
    const source = utf8.decode(rawBytes);
    checkContainers(source);
    const report = JSON.parse(source, checkScalar);
    if (report === null || typeof report !== "object" || Array.isArray(report)) invalidReport();
    return report;
  } catch (error) {
    // Syntax and decoder messages may contain fragments of the user's report.
    if (error instanceof SyntaxError || error instanceof TypeError) invalidReport();
    throw error;
  }
}
