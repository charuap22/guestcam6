// The lines a plan shows customers, from its Stripe metadata.
//
// Preferred format: feature_1, feature_2, … (shown in number order). When a
// plan has any numbered lines, only those are used, so leftover keys from the
// old format (feature_Main Gallery, flag values like "1") are ignored even if
// they are still in Stripe. Plans without numbered lines fall back to every
// non-flag feature_* value.
const isFlag = (value) =>
  ["1", "true", "yes", ""].includes(String(value).trim().toLowerCase());

export function planFeatureLines(metadata) {
  const meta = metadata || {};
  const keys = Object.keys(meta).filter((k) => k.startsWith("feature_"));
  const numbered = keys.filter((k) => /^feature_\d+$/.test(k));
  const chosen = numbered.length ? numbered : keys;
  const seen = new Set();
  return chosen
    .filter((k) => !isFlag(meta[k]))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map((k) => String(meta[k]).trim())
    .filter((line) => {
      const key = line.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}
