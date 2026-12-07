// src/modules/settings/imageUpload.js — checks for an image picked in Settings (2026-12-07, hunt: reports/settings).
// accept="image/*" is only a hint to the file picker ("All files" still lets a PDF or a
// .docx through), and that file was stored as the report signature / stamp and printed
// as a broken image on every report. Returns "" when the file is fine, else the message.
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|svg|heic|heif|avif)$/i;

export function imageFileProblem(file, maxBytes) {
  if (!file) return "Pick an image file.";
  const type = String(file.type || "");
  // Some phone pickers leave the type empty: then the file name decides.
  const isImage = type ? /^image\//i.test(type) : IMAGE_EXT.test(String(file.name || ""));
  if (!isImage) return "Please pick an image (PNG or JPG).";
  if (maxBytes && file.size > maxBytes) return `Please use an image under ${Math.round(maxBytes / 1024)} KB.`;
  return "";
}
