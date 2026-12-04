const FORBIDDEN_KEY_CHARS = /[.#$\[\]\u0000-\u001f\u007f]/u;
const MAX_PATH_BYTES = 768;

export function normalizeFirebasePath(input) {
  if (typeof input !== "string") {
    throw new TypeError("Firebase path must be a string.");
  }

  const normalized = input.replace(/^\/+|\/+$/gu, "");
  if (Buffer.byteLength(normalized, "utf8") > MAX_PATH_BYTES) {
    throw new RangeError("Firebase path is too long.");
  }

  if (normalized === "") return "";

  const segments = normalized.split("/");
  for (const segment of segments) {
    if (!segment || segment === "." || segment === ".." || FORBIDDEN_KEY_CHARS.test(segment)) {
      throw new TypeError("Firebase path contains an invalid key segment.");
    }
    if (segment === "__proto__" || segment === "prototype" || segment === "constructor") {
      throw new TypeError("Firebase path contains a reserved object key.");
    }
  }

  return segments.join("/");
}

export function splitFirebasePath(input) {
  const path = normalizeFirebasePath(input);
  if (!path) {
    throw new TypeError("A root name is required.");
  }

  const [root, ...segments] = path.split("/");
  if (!/^[A-Za-z0-9_-]{1,128}$/u.test(root)) {
    throw new TypeError("Firebase root name is invalid.");
  }

  return {
    root,
    childPath: segments.join("/"),
    segments
  };
}
