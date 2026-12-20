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
    const selected = Array.from(e.target.files).map((file) => ({
      file,
      preview: URL.createObjectURL(file),
      id: `${file.name}-${Date.now()}`,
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

    const results = await Promise.all(files.map(uploadOne));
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
      onClose();
    } else {
      toast({
        title: `${failed} ${failed === 1 ? one : many} couldn't be uploaded`,
        description:
          (ok ? `${ok} uploaded. ` : "") +
          "Check your connection and try again. Very large files may be over the size limit.",
        status: "error",
        duration: 6000,
        isClosable: true,
        position: "top",
      });
    }
  };

  /* ---------- CANCEL ---------- */
  const cancelUpload = (id) => {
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
