// Event cover images (featureImages/{uid}/...). storage.rules allows image
// files up to 50 MB; checking here first gives a clear message instead of a
// "storage/unauthorized" error from Firebase.

export const COVER_MAX_MB = 50;

// Returns an error message for the customer, or null if the file is fine.
export function coverImageProblem(file) {
  if (!file) return "Please choose an image.";
  // Some phones give HEIC photos an empty type; the upload sends them as JPEG.
  if (file.type && !file.type.startsWith("image/")) {
    return "Please choose an image file (JPG, PNG, HEIC or WebP).";
  }
  if (file.size > COVER_MAX_MB * 1024 * 1024) {
    const mb = Math.round(file.size / (1024 * 1024));
    return `This image is ${mb} MB. Please choose one under ${COVER_MAX_MB} MB.`;
  }
  return null;
}

// A friendlier message for a failed cover upload.
export function coverUploadErrorMessage(err) {
  if (err && err.code === "storage/unauthorized") {
    return `The image couldn't be uploaded. Please use an image file under ${COVER_MAX_MB} MB.`;
  }
  return (err && err.message) || "Image upload failed. Please try again.";
}
