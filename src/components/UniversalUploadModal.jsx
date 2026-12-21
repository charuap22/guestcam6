import React, { useState, useRef } from "react";
import {
  Box,
  Text,
  Button,
  Progress,
  Image,
  SimpleGrid,
  AspectRatio,
  IconButton,
  Modal,
  ModalOverlay,
  ModalContent,
  ModalBody,
  ModalCloseButton,
  useToast,
} from "@chakra-ui/react";
import { AddIcon, CloseIcon } from "@chakra-ui/icons";
import firebase from "firebase/app";
import "firebase/storage";
import { toWebImage } from "../utils/heic";
import { countLabel } from "../utils/plural";

// Same limits as storage.rules (isEventPhoto / isEventVideo), checked when
// files are picked so people get a clear message instead of a failed upload.
const MB = 1024 * 1024;
const PHOTO_MAX = 50 * MB;
const VIDEO_MAX = 1024 * MB;
// How many files upload at the same time. Sending everything at once on a
// weak phone connection makes uploads compete and fail.
const PARALLEL_UPLOADS = 3;

const VIDEO_EXT = /\.(mov|mp4|m4v|3gp|webm|avi|mkv)$/i;
const PHOTO_EXT = /\.(jpe?g|png|gif|webp|heic|heif|bmp|tiff?)$/i;

function fileKind(file) {
  const type = (file.type || "").toLowerCase();
  if (type.startsWith("video/") || (!type && VIDEO_EXT.test(file.name))) return "video";
  if (type.startsWith("image/") || PHOTO_EXT.test(file.name)) return "photo";
  return null;
}

function sizeText(bytes) {
  return bytes >= 1024 * MB
    ? `${(bytes / (1024 * MB)).toFixed(1)} GB`
    : `${Math.round(bytes / MB)} MB`;
}

// Why a picked file can't be uploaded, or null if it's fine.
function fileProblem(file) {
  const kind = fileKind(file);
  if (!kind) return `"${file.name}" isn't a photo or video`;
  if (kind === "photo" && file.size > PHOTO_MAX) {
    return `"${file.name}" is ${sizeText(file.size)}; photos must be under 50 MB`;
  }
  if (kind === "video" && file.size > VIDEO_MAX) {
    return `"${file.name}" is ${sizeText(file.size)}; videos must be under 1 GB (try a shorter clip)`;
  }
  return null;
}

// Runs fn over items, at most `limit` at a time; results keep their order.
async function runLimited(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export default function UniversalUploadModal({
  isOpen,
  onClose,
  onUploadComplete,
  eventId,
  user,
  accept = "image/*,video/*",
  // Free Demo events: how many more files may be added (null = no limit).
  maxFiles = null,
  limitLabel = "files",
}) {
  const inputRef = useRef();
  const uploadTasks = useRef({});
  // Files removed while others upload: skipped if they haven't started yet.
  const cancelledIds = useRef(new Set());
  const [rejectNote, setRejectNote] = useState("");

  const [files, setFiles] = useState([]);
  const [progressMap, setProgressMap] = useState({});
  const [uploading, setUploading] = useState(false); // ✅ ADDED
  const [limitNote, setLimitNote] = useState("");
  const toast = useToast();

  // "photos" / "videos" / "photos or videos", from what this window accepts.
  const kindLabel =
    accept === "image/*" ? "photos" : accept === "video/*" ? "videos" : "photos or videos";

  /* ---------- FILE SELECT ---------- */
  const handleSelect = (e) => {
    const picked = Array.from(e.target.files);
    const problems = picked.map(fileProblem).filter(Boolean);
    setRejectNote(
      problems.length === 0
        ? ""
        : `Left out: ${problems.slice(0, 3).join("; ")}` +
            (problems.length > 3 ? `; and ${problems.length - 3} more` : "") +
            "."
    );
    const stamp = Date.now();
    const selected = picked
      .filter((file) => !fileProblem(file))
      .map((file, i) => ({
        file,
        preview: URL.createObjectURL(file),
        id: `${file.name}-${stamp}-${i}`,
      }));

    setFiles((prev) => {
      const all = [...prev, ...selected];
      if (maxFiles === null || all.length <= maxFiles) {
        setLimitNote("");
        return all;
      }
      setLimitNote(
        maxFiles > 0
          ? `The free demo allows ${maxFiles} more ${countLabel(maxFiles, limitLabel)} here, so only the first ${maxFiles} will be uploaded.`
          : `The free demo limit for ${limitLabel} has been reached.`
      );
      return all.slice(0, Math.max(0, maxFiles));
    });
    e.target.value = "";
  };

  /* ---------- UPLOAD ---------- */
  // Uploads every file, then reports once: closes with "4 photos uploaded",
  // or keeps the failed files in the list (with a message) to try again.
  const uploadOne = async ({ file: picked, id }) => {
    if (cancelledIds.current.has(id)) return "cancelled";
    // iPhone HEIC photos become JPEGs, which every browser can show.
    let file;
    try {
      file = await toWebImage(picked);
    } catch (convErr) {
      return "failed";
    }
    return new Promise((resolve) => {
      const type = file.type.startsWith("video") ? "video" : "image";
      const path = `guestbook/${eventId}/${type}s/${Date.now()}-${file.name}`;
      const ref = firebase.storage().ref(path);

      const task = ref.put(file);
      uploadTasks.current[id] = task;

      task.on(
        "state_changed",
        (snap) => {
          const percent = Math.round(
            (snap.bytesTransferred / snap.totalBytes) * 100,
          );
          setProgressMap((p) => ({ ...p, [id]: percent }));
        },
        (err) => {
          console.error("Upload failed:", err);
          setProgressMap((p) => {
            const next = { ...p };
            delete next[id];
            return next;
          });
          // Cancelled by the user: not a failure worth reporting.
          resolve(err?.code === "storage/canceled" ? "cancelled" : "failed");
        },
        async () => {
          try {
            const url = await ref.getDownloadURL();
            await onUploadComplete({
              type,
              mediaUrl: url,
              file,
              storagePath: path, // 🔥 PASS EXACT PATH
            });
            setFiles((prev) => prev.filter((f) => f.id !== id));
            resolve("ok");
          } catch (err) {
            console.error("Saving upload failed:", err);
            resolve("failed");
          }
        },
      );
    });
  };

  const startUpload = async () => {
    if (!files.length) return;
    setUploading(true);

    // Every file shows an empty bar while it waits its turn.
    setProgressMap(Object.fromEntries(files.map((f) => [f.id, 0])));
    const results = await runLimited(files, PARALLEL_UPLOADS, uploadOne);
    const ok = results.filter((r) => r === "ok").length;
    const failed = results.filter((r) => r === "failed").length;
    const one = kindLabel === "photos" ? "photo" : kindLabel === "videos" ? "video" : "file";
    const many = kindLabel === "photos or videos" ? "files" : kindLabel;

    setUploading(false);
    uploadTasks.current = {};

    if (failed === 0) {
      if (ok > 0) {
        toast({
          title: `${ok} ${ok === 1 ? one : many} uploaded`,
          status: "success",
          duration: 2500,
          position: "top",
        });
      }
      setProgressMap({});
      setRejectNote("");
      onClose();
    } else {
      toast({
        title: `${failed} ${failed === 1 ? one : many} couldn't be uploaded`,
        description:
          (ok ? `${ok} uploaded. ` : "") +
          "Check your connection and press Upload again to retry them.",
        status: "error",
        duration: 6000,
        isClosable: true,
        position: "top",
      });
    }
  };

  /* ---------- CANCEL ---------- */
  const cancelUpload = (id) => {
    cancelledIds.current.add(id);
    uploadTasks.current[id]?.cancel();
    setFiles((prev) => prev.filter((f) => f.id !== id));
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} isCentered size="lg">
      <ModalOverlay bg="blackAlpha.600" />
      <ModalContent borderRadius="xl" p={4}>
        <ModalCloseButton
          zIndex={10}
          color="gray.700"
          bg="white"
          borderRadius="full"
          _hover={{ bg: "gray.100" }}
          top={3}
          right={3}
        />
        <ModalBody>
          <Text fontWeight="600" mb={3}>
            Add {kindLabel}
          </Text>

          <Box
            border="2px dashed #EBD9A6"
            borderRadius="xl"
            p={6}
            textAlign="center"
            cursor="pointer"
            onClick={() => inputRef.current.click()}
          >
            <AddIcon mb={2} />
            <Text fontSize="sm">Drag & drop or click to browse</Text>
            <input
              ref={inputRef}
              type="file"
              accept={accept}
              multiple
              hidden
              onChange={handleSelect}
            />
          </Box>

          {rejectNote && (
            <Text fontSize="sm" color="red.600" mt={3}>
              {rejectNote}
            </Text>
          )}

          {limitNote && (
            <Text fontSize="sm" color="orange.600" mt={3}>
              {limitNote}
            </Text>
          )}

          {/* PREVIEWS */}
          <SimpleGrid columns={3} spacing={3} mt={4}>
            {files.map((f) => (
              <Box key={f.id} position="relative">
                {f.file.type.startsWith("video") ? (
                  <AspectRatio ratio={1}>
                    <video src={f.preview} />
                  </AspectRatio>
                ) : (
                  // Square, like the album grid, whatever the photo's shape.
                  <AspectRatio ratio={1}>
                    <Image src={f.preview} borderRadius="md" objectFit="cover" />
                  </AspectRatio>
                )}

                <IconButton
                  icon={<CloseIcon />}
                  size="xs"
                  position="absolute"
                  top="4px"
                  right="4px"
                  onClick={() => cancelUpload(f.id)}
                />

                {progressMap[f.id] != null && (
                  <Progress
                    value={progressMap[f.id]}
                    size="xs"
                    mt={1}
                    colorScheme="yellow"
                  />
                )}
              </Box>
            ))}
          </SimpleGrid>

          {/* UPLOAD BUTTON */}
          <Button
            mt={5}
            w="100%"
            bg="#EBD9A6"
            _hover={{ bg: "#D1B7A1" }}
            onClick={startUpload}
            isDisabled={!files.length || uploading} // ✅ DISABLED
            isLoading={uploading} // ✅ SPINNER
            loadingText="Uploading..."
          >
            {files.length ? `Upload ${files.length}` : "Upload"}
          </Button>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}
