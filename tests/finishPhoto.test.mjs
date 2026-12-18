// 2026-12-18 (owner item 4, 11:13 IST) — optional photo at Finish & Transfer.
// Pins the link logic in src/modules/machine-tracker/finishPhoto.js and that the
// photo stays OPTIONAL and reuses the existing attachment store / audit type.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  FINISH_PHOTO_PREFIX, finishPhotoFileName, finishPhotoHandoverId, finishPhotoCaption,
  isFinishPhoto, finishPhotoFor, finishPhotosForMachine, finishPhotoUploadArgs,
} from "../src/modules/machine-tracker/finishPhoto.js";

const at = (min) => new Date(Date.UTC(2026, 11, 18, 6, 0) + min * 60000).toISOString();
const photo = (o) => ({ id: o.id, machineId: 1, department: "Mechanical", stage: "Mechanical", kind: "photo", mimeType: "image/jpeg", uploadedAt: at(0), uploadedBy: "u1", ...o });

test("file name carries the hand-over id and reads back", () => {
  assert.equal(finishPhotoFileName(42, "IMG_001.JPG"), "finish-photo-h42.jpg");
  assert.equal(finishPhotoFileName(42, "x.png"), "finish-photo-h42.png");
  assert.equal(finishPhotoFileName(null, "a"), "finish-photo-hx.jpg");
  assert.equal(finishPhotoHandoverId("finish-photo-h42.jpg"), "42");
  assert.equal(finishPhotoHandoverId("finish-photo-hx.jpg"), null);
  assert.equal(finishPhotoHandoverId("IMG_1.jpg"), null);
  assert.ok(finishPhotoFileName("a/b c", "z.jpg").startsWith(FINISH_PHOTO_PREFIX));
  assert.equal(finishPhotoHandoverId(finishPhotoFileName("a/b c", "z.jpg")), "a_b_c");
});

test("only finish photos count (not other machine attachments)", () => {
  assert.equal(isFinishPhoto(photo({ id: 1, fileName: "finish-photo-h1.jpg" })), true);
  assert.equal(isFinishPhoto(photo({ id: 2, fileName: "IMG_1.jpg" })), false);
  assert.equal(isFinishPhoto({ id: 3, fileName: "finish-photo-h1.pdf", kind: "document", mimeType: "application/pdf" }), false);
  assert.equal(isFinishPhoto(null), false);
});

test("next department finds the photo of THIS hand-over", () => {
  const list = [
    photo({ id: 1, fileName: "finish-photo-h21.jpg", department: "Assembly", uploadedAt: at(-600) }),
    photo({ id: 2, fileName: "finish-photo-h31.jpg" }),
    photo({ id: 3, fileName: "finish-photo-h31.jpg", machineId: 2 }),
    photo({ id: 4, fileName: "IMG_9.jpg" }),
  ];
  assert.equal(finishPhotoFor(list, { id: 31, machineId: 1, fromDepartment: "Mechanical", sentAt: at(0) }).id, 2);
  assert.equal(finishPhotoFor(list, { id: 31, machineId: 2, fromDepartment: "Mechanical", sentAt: at(0) }).id, 3);
  assert.equal(finishPhotoFor(list, { id: 21, machineId: 1, fromDepartment: "Assembly" }).id, 1);
  // No photo for this hand-over → nothing shown (photo is optional).
  assert.equal(finishPhotoFor(list, { id: 99, machineId: 1, fromDepartment: "Electrical", sentAt: at(0) }), null);
  assert.equal(finishPhotoFor([], { id: 31, machineId: 1 }), null);
  assert.equal(finishPhotoFor(list, null), null);
});

test("unknown hand-over id: same machine + sender department within 15 minutes", () => {
  const list = [photo({ id: 7, fileName: "finish-photo-hx.jpg", uploadedAt: at(2) })];
  assert.equal(finishPhotoFor(list, { id: 50, machineId: 1, fromDepartment: "Mechanical", sentAt: at(0) }).id, 7);
  assert.equal(finishPhotoFor(list, { id: 50, machineId: 1, fromDepartment: "Mechanical", sentAt: at(60) }), null);
  assert.equal(finishPhotoFor(list, { id: 50, machineId: 1, fromDepartment: "Electrical", sentAt: at(0) }), null);
});

test("history lists every finish photo of the machine, oldest first", () => {
  const list = [photo({ id: 2, fileName: "finish-photo-h2.jpg", uploadedAt: at(10) }), photo({ id: 1, fileName: "finish-photo-h1.jpg", uploadedAt: at(0) }), photo({ id: 3, fileName: "IMG.jpg" }), photo({ id: 4, fileName: "finish-photo-h4.jpg", machineId: 9 })];
  assert.deepEqual(finishPhotosForMachine(list, 1).map((a) => a.id), [1, 2]);
  assert.deepEqual(finishPhotosForMachine(list, "1").map((a) => a.id), [1, 2]);
  assert.deepEqual(finishPhotosForMachine(undefined, 1), []);
});

test("upload args link machine, department and stage; never customer-visible", () => {
  const file = { name: "finish-photo-h5.jpg" };
  assert.deepEqual(finishPhotoUploadArgs({ machineId: 1, fromDepartment: "Mechanical", toDepartment: "Electrical", file }),
    { machineId: 1, department: "Mechanical", stage: "Mechanical", file, caption: finishPhotoCaption("Mechanical", "Electrical"), isCustomerVisible: false });
  assert.equal(finishPhotoCaption("Mechanical", "Electrical"), "Finish photo · Mechanical → Electrical");
});

test("wiring: optional, existing store + audit type, no new table", () => {
  const page = fs.readFileSync(new URL("../src/modules/machine-tracker/MachinePage.jsx", import.meta.url), "utf8");
  const ui = fs.readFileSync(new URL("../src/modules/machine-tracker/FinishPhoto.jsx", import.meta.url), "utf8");
  const handlers = fs.readFileSync(new URL("../src/modules/machine-tracker/handlers.js", import.meta.url), "utf8");
  // The photo is saved only AFTER a successful send and never gates the Confirm button.
  assert.match(page, /if \(finishModal\.photo\) saveFinishPhoto\(\{ onUpload: onUploadAttachment/);
  assert.doesNotMatch(page, /disabled=\{[^}]*finishModal\.photo/);
  assert.match(ui, /Add photo \(optional\)/);
  assert.match(ui, /shrinkImageFile/);
  assert.doesNotMatch(ui, /from "\.\/(?!finishPhoto\.css)/, "FinishPhoto.jsx must not import tracker files (keeps the MT chunk whole)");
  assert.match(ui, /capture="environment"/);
  // Existing upload handler logs the existing audit type.
  assert.match(handlers, /type: "attachment_uploaded"/);
  assert.equal(fs.readdirSync(new URL("../supabase/migrations/", import.meta.url)).some((f) => /finish_photo/i.test(f)), false);
});
