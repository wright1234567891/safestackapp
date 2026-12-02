import { emptySafeMethod, normaliseSafeMethod } from "./sfbbSafeMethods.js";

// Firestore maps can arrive in a different key order. Object order is not a revision.
export function stableStringify(value) {
  return JSON.stringify(value, (_key, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((key) => [key, item[key]]),
        )
      : item,
  );
}

export function controlPayload(source = {}) {
  const method = normaliseSafeMethod(source);
  return Object.fromEntries(
    Object.keys(emptySafeMethod()).map((key) => [key, method[key]]),
  );
}

export function controlSignature(source = {}) {
  return stableStringify({
    ...controlPayload(source),
    archived: !!source.archived,
    revision: source.revision || 0,
  });
}
