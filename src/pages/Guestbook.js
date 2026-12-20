import React, { useState, useEffect } from "react";
import { HostAlbumBar } from "../components/EventSwitcher";
import { useDemoLimit } from "../hooks/useDemoLimit";
import DemoLimitNotice, {
  demoLimitToast,
  EventClosedScreen,
} from "../components/DemoLimitNotice";
import {
  Box,
  Flex,
  Text,
  Avatar,
  SimpleGrid,
  Spinner,
  Textarea,
  Button,
  Divider,
  useDisclosure,
} from "@chakra-ui/react";
import { AddIcon } from "@chakra-ui/icons";
import firebase from "firebase/app";
import "firebase/firestore";
import "firebase/storage";
import { useParams } from "react-router-dom";
import { useAuthContext } from "../hooks/useAuthContext";
import HeaderSpacer from "../components/HeaderSpacer";
import { FiTrash2, FiDownload } from "react-icons/fi";
import UniversalUploadModal from "../components/UniversalUploadModal";
import { downloadGuestbookCsv } from "../utils/guestbookCsv";

import { useToast } from "@chakra-ui/react";
import { useRef } from "react";

/* ---------- utils ---------- */
const timeAgo = (ts) => {
  if (!ts) return "";
  const diff = Math.floor((Date.now() - ts.toMillis()) / 1000);
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
};

export default function Guestbook() {
  const { id: eventId } = useParams();
  const { user } = useAuthContext();
  const db = firebase.firestore();

  const [messages, setMessages] = useState([]);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [adminId, setAdminId] = useState(null);
  const [eventName, setEventName] = useState("");

  const toast = useToast();
  const inputRef = useRef(null);
  // Free Demo events: 2 guestbook messages (see useDemoLimit / functions/demo.js)
  const demo = useDemoLimit(eventId, "guestbook");
  const isDemoHost = !!user && demo.adminId === user.uid;
  const openUploadChecked = () =>
    demo.blocked
      ? demoLimitToast(toast, demo, "guestbook messages", isDemoHost)
      : openUpload();

  const bottomRef = React.useRef(null);

  /* ---------- Upload modal ---------- */
  const {
    isOpen: uploadOpen,
    onOpen: openUpload,
    onClose: closeUpload,
  } = useDisclosure();

const scrollToLastMessage = () => {
  if (!bottomRef.current) return;

  const NAVBAR_OFFSET = 200; // header + breathing space
  const rect = bottomRef.current.getBoundingClientRect();
  const scrollTop = window.pageYOffset || document.documentElement.scrollTop;

  window.scrollTo({
    top: rect.top + scrollTop - NAVBAR_OFFSET,
    behavior: "smooth",
  });
};


useEffect(() => {
  scrollToLastMessage();
}, [messages]);


  /* ---------- LOAD EVENT (HOST) ---------- */
  useEffect(() => {
    if (!eventId) return;

    db.collection("events")
      .doc(eventId)
      .get()
      .then((doc) => {
        if (doc.exists) {
          setAdminId(doc.data().adminId);
          setEventName(doc.data().eventName || doc.data().name || "");
        }
      });
  }, [eventId, db]);

  /* ---------- LOAD MESSAGES ---------- */
  useEffect(() => {
    if (!eventId) return;

    const unsub = db
      .collection("guestbook")
      .where("eventId", "==", eventId)
      .orderBy("createdAt", "asc")
      .onSnapshot(
        (snap) => {
          setMessages(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
          setLoading(false);
        },
        // e.g. the event's download window has closed
        () => setLoading(false)
      );

    return () => unsub();
  }, [eventId, db]);



  /* ---------- SEND TEXT ---------- */
  const sendText = async () => {
    const message = text.trim();
    if (!message) return;
    if (demo.blocked) {
      demoLimitToast(toast, demo, "guestbook messages", isDemoHost);
      return;
    }

    // 👇 FIX MOBILE: blur keyboard first
    inputRef.current?.blur();

    // Optimistic UI
    setText("");
 

    toast({
      title: "Message sent",
      status: "success",
      duration: 1500,
      position: "bottom",
      isClosable: false,
    });

    try {
      await db.collection("guestbook").add({
        eventId,
        type: "text",
        content: message,
        userId: user.uid,
        displayName: user.displayName || "Guest",
        photoURL: user.photoURL || "",
        createdAt: firebase.firestore.FieldValue.serverTimestamp(),
        deleted: false,
      });
    } catch (err) {
      toast({
        title: "Failed to send message",
        status: "error",
        duration: 2000,
        position: "bottom",
      });
    }
  };
  const handleKeyDown = (e) => {
    // Desktop Enter → send
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault(); // stop newline
      sendText();
    }
  };

  /* ---------- MEDIA UPLOAD (IMAGE / VIDEO) ---------- */
  const handleMediaUpload = async ({ type, mediaUrl, content = "" }) => {
    await db.collection("guestbook").add({
      eventId,
      type,
      mediaUrl,
      content,
      userId: user.uid,
      displayName: user.displayName || "Guest",
      photoURL: user.photoURL || "",
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
      deleted: false,
    });
  };

  /* ---------- SOFT DELETE ---------- */
  const softDelete = (id) =>
    db.collection("guestbook").doc(id).update({
      deleted: true,
      deletedAt: firebase.firestore.FieldValue.serverTimestamp(),
    });

  // Download window over: the rules no longer serve this guestbook.
  if (demo.downloadsClosed) {
    return <EventClosedScreen demo={demo} />;
  }

  if (loading) {
    return (
      <Flex minH="60vh" justify="center" align="center">
        <Spinner />
      </Flex>
    );
  }

  return (
    <Box minH="100vh" bg="gray.50" pb="140px">
      <HeaderSpacer />

      {/* Which event / album this guestbook belongs to (hosts) */}
      <HostAlbumBar eventId={eventId} px={{ base: 3, md: 8 }} mb={6} />

      <Box px={{ base: 3, md: 8 }}>
        <Flex direction={{ base: "column", md: "row" }} gap={10}>
          {/* ================= YOUR MESSAGES ================= */}
          <Box w={{ base: "100%", md: "30%" }}>
            <Text fontWeight="600" mb={4} pb={10}>
              Your Messages
            </Text>

            {!messages.some((m) => m.userId === user.uid && !m.deleted) && (
              <Text as="span" m={0} display="block" mt={-6} fontSize="sm" color="gray.500">
                You haven't left a message yet. Type one below or add a photo
                or video with +.
              </Text>
            )}

            <Flex direction="column" gap={6}>
              {messages
                .filter((m) => m.userId === user.uid && !m.deleted)
                .map((m, index, arr) => {
                  const isLast = index === arr.length - 1;

                  return (
                    <Box key={m.id} ref={isLast ? bottomRef : null}>
                      <MessageCard
                        m={m}
                        role="self"
                        canDelete
                        onDelete={softDelete}
                      />
                    </Box>
                  );
                })}
            </Flex>
          </Box>

          {/* ================= GUEST MESSAGES ================= */}
          <Box w={{ base: "100%", md: "70%" }}>
            <Flex align="center" justify="space-between" gap={3} mb={4} pb={10}>
              <Text as="span" m={0} fontWeight="600">
                {user && user.uid === adminId ? "Guest Messages" : "Messages from others"}
              </Text>
              {user && user.uid === adminId && (
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<FiDownload />}
                  isDisabled={!messages.some((m) => !m.deleted)}
                  onClick={() => downloadGuestbookCsv(messages, eventName)}
                >
                  Download CSV
                </Button>
              )}
            </Flex>

            {!messages.some((m) => m.userId !== user.uid && !m.deleted) && (
              <Text as="span" m={0} display="block" fontSize="sm" color="gray.500" mt={-6}>
                {user.uid === adminId
                  ? "No messages from guests yet. They'll appear here as guests write them."
                  : "No messages from other guests yet."}
              </Text>
            )}

            <SimpleGrid columns={{ base: 1, sm: 2, xl: 3 }} spacing={6}>
              {messages
                .filter((m) => m.userId !== user.uid && !m.deleted)
                .map((m) => (
                  <MessageCard
                    key={m.id}
                    m={m}
                    role={m.userId === adminId ? "host" : "guest"}
                    canDelete={user.uid === adminId}
                    onDelete={softDelete}
                  />
                ))}
            </SimpleGrid>
          </Box>
        </Flex>
      </Box>

      <DemoLimitNotice
        demo={demo}
        label="guestbook messages"
        isHost={isDemoHost}
        position="fixed"
        bottom="76px"
        left={4}
        right={4}
        maxW="900px"
        mx="auto"
        zIndex={10}
      />

      {/* ================= INPUT BAR ================= */}
      <Box
        position="fixed"
        bottom="0"
        left="0"
        right="0"
        bg="white"
        borderTop="1px solid #a57256"
        px={4}
        py={3}
      >
        <Flex maxW="900px" mx="auto" gap={2}>
          <Button variant="ghost" onClick={openUploadChecked}>
            <AddIcon />
          </Button>

          <Textarea
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type a message…"
            resize="none"
            rows={1}
            sx={{
              overflow: "hidden",
            }}
          />

          <Button
            bg="#EBD9A6"
            color="#3A2F2A"
            _hover={{ bg: "#D1B7A1" }}
            isDisabled={!text.trim()}
            onPointerDown={(e) => {
              e.preventDefault(); // 🚨 stops blur-first behavior
              sendText();
            }}
          >
            Send
          </Button>
        </Flex>
      </Box>

      {/* ================= UPLOAD MODAL ================= */}
      <UniversalUploadModal
        maxFiles={demo.isDemo ? Math.max(0, demo.limit - demo.count) : null}
          limitLabel="guestbook messages"
          isOpen={uploadOpen}
        onClose={closeUpload}
        eventId={eventId}
        user={user}
        onUploadComplete={handleMediaUpload}
      />
    </Box>
  );
}

/* ======================================================
   MESSAGE CARD
====================================================== */
function MessageCard({ m, role, canDelete, onDelete }) {
  // Two-step delete: a tap asks first, so a stray tap can't remove a message.
  const [confirming, setConfirming] = useState(false);
  const bgMap = {
    host: "#e5e6eb",
    self: "#f9f7eeff",
    guest: "#FFFFFF",
  };

  return (
    <Box position="relative">
      <Box
        bg={bgMap[role]}
        px={6}
        pt={8}
        pb={4}
        borderRadius="36px"
        boxShadow="sm"
        minH="120px"
      >
        <Avatar
          src={m.photoURL || undefined}
          icon={<></>}
          size="lg"
          position="absolute"
          top="-20px"
          left="16px"
          border="4px solid #D1B7A1"
          bg="#FAEDE7"
          color="#3A2F2A"
          fontWeight="600"
          name=""
        >
          {!m.photoURL && m.displayName?.charAt(0).toUpperCase()}
        </Avatar>

        <Text fontSize="lg" fontWeight="600" textAlign="center">
          {m.displayName}
        </Text>
        {/* Guests see the host's messages among theirs: say who it is. */}
        {role === "host" && (
          <Text
            as="span"
            m={0}
            display="table"
            mx="auto"
            mt={1}
            px={2}
            py={0.5}
            fontSize="xs"
            fontWeight="700"
            color="#8a6d1f"
            bg="#f3ead0"
            borderRadius="full"
          >
            Host
          </Text>
        )}

        {m.type === "text" && (
          <Text fontSize="sm" textAlign="center" mt={2}>
            {m.content}
          </Text>
        )}

        {/* Photos and videos keep their shape but never take more than
            about half a phone screen. */}
        {m.type === "image" && (
          <Box
            as="img"
            src={m.mediaUrl}
            alt=""
            display="block"
            mx="auto"
            mt={2}
            maxW="100%"
            maxH={{ base: "55vh", md: "420px" }}
            objectFit="contain"
            borderRadius="16px"
          />
        )}

        {m.type === "video" && (
          <Box
            as="video"
            src={m.mediaUrl}
            controls
            playsInline
            preload="metadata"
            display="block"
            w="100%"
            maxH={{ base: "55vh", md: "420px" }}
            mt={2}
            bg="black"
            borderRadius="16px"
          />
        )}

        <Divider my={3} opacity={0.3} />

        {confirming ? (
          <Flex align="center" justify="space-between" gap={2} flexWrap="wrap">
            <Text as="span" m={0} fontSize="sm" fontWeight="600" color="gray.700">
              Delete this message?
            </Text>
            <Flex gap={2}>
              <Button size="xs" variant="ghost" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button
                size="xs"
                colorScheme="red"
                onClick={() => {
                  setConfirming(false);
                  onDelete(m.id);
                }}
              >
                Delete
              </Button>
            </Flex>
          </Flex>
        ) : (
          <Flex align="center" justify="space-between" minH="24px">
            {canDelete ? (
              <Button
                size="xs"
                variant="ghost"
                color="gray.500"
                leftIcon={<FiTrash2 />}
                _hover={{ color: "red.500", bg: "red.50" }}
                onClick={() => setConfirming(true)}
                aria-label="Delete message"
              >
                Delete
              </Button>
            ) : (
              <Box />
            )}
            <Text as="span" m={0} fontSize="xs" color="gray.400">
              {timeAgo(m.createdAt)}
            </Text>
          </Flex>
        )}
      </Box>
    </Box>
  );
}
