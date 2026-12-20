// iPhones save photos as HEIC. Safari can show them, but Chrome, Firefox and
// Edge can't, so an uploaded HEIC picture appears blank for most people.
// Every photo upload goes through toWebImage(), which turns HEIC/HEIF into a
// JPEG in the browser first. The converter (heic2any) is only loaded when a
// HEIC file is actually picked.

export function isHeic(file) {
  if (!file) return false;
  const type = (file.type || "").toLowerCase();
  const name = (file.name || "").toLowerCase();
  return /^image\/hei[cf]/.test(type) || /\.(heic|heif)$/.test(name);
}

// Returns the file unchanged, or a JPEG File made from a HEIC/HEIF photo.
// Throws an Error with a customer-friendly message if conversion fails.
export async function toWebImage(file) {
  if (!isHeic(file)) return file;
  try {
    const { default: heic2any } = await import("heic2any");
    const out = await heic2any({ blob: file, toType: "image/jpeg", quality: 0.9 });
    const blob = Array.isArray(out) ? out[0] : out;
    const base = (file.name || "photo").replace(/\.(heic|heif)$/i, "");
    return new File([blob], `${base}.jpg`, {
      type: "image/jpeg",
      lastModified: file.lastModified || Date.now(),
    });
  } catch (err) {
    console.error("HEIC conversion failed:", err);
    throw new Error(
      "This iPhone photo (HEIC) couldn't be converted. Please choose a JPG or PNG, or set your iPhone camera to 'Most Compatible'."
    );
  }
}
