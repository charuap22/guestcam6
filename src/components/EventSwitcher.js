import React from "react";
import {
  Badge,
  Box,
  Button,
  Flex,
  Menu,
  MenuButton,
  MenuItem,
  MenuList,
  Text,
} from "@chakra-ui/react";
import { ChevronDownIcon } from "@chakra-ui/icons";
import { useHistory, useLocation } from "react-router-dom";

import { useAuthContext } from "../hooks/useAuthContext";
import { useCollection } from "../hooks/useCollection";
import { useEvent } from "../hooks/useEvent";

const toMillis = (ts) =>
  ts && typeof ts.toMillis === "function" ? ts.toMillis() : 0;

// The host's events in a stable order: Main Gallery first, then albums by
// creation time. Older events have no isMainGallery flag: then the oldest one
// counts as the Main Gallery.
export function orderHostEvents(events) {
  const live = (events || []).filter((e) => e && e.deleted !== true);
  const sorted = [...live].sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
  const hasMain = sorted.some((e) => e.isMainGallery);
  return sorted
    .map((e, i) => ({ ...e, isMain: hasMain ? e.isMainGallery === true : i === 0 }))
    .sort((a, b) => Number(b.isMain) - Number(a.isMain));
}

function KindBadge({ isMain }) {
  return (
    <Badge
      colorScheme={isMain ? "yellow" : "gray"}
      variant="subtle"
      fontSize="0.7em"
      lineHeight="1.6"
      px={2}
      flexShrink={0}
      alignSelf="center"
    >
      {isMain ? "Main Gallery" : "Album"}
    </Badge>
  );
}

// "Showing: <event> [Main Gallery ▾]" — the full name is always visible and,
// when the host has more than one event, a menu lists them to switch.
export default function EventSwitcher({ events, currentId, onSelect, label = "Showing", ...boxProps }) {
  const ordered = orderHostEvents(events);
  const current = ordered.find((e) => e.id === currentId) || ordered[0];
  if (!current) return null;

  const currentContent = (
    <Flex align="center" gap={2} minW={0} wrap="wrap">
      <Text as="span" m={0} lineHeight="1.4" fontWeight="700" wordBreak="break-word" textAlign="left">
        {current.eventName || "Untitled event"}
      </Text>
      <KindBadge isMain={current.isMain} />
    </Flex>
  );

  return (
    <Flex align="center" gap={3} wrap="wrap" minW={0} {...boxProps}>
      <Text as="span" m={0} fontWeight="600" color="gray.600" flexShrink={0}>
        {label}
      </Text>
      {ordered.length <= 1 ? (
        <Box minW={0}>{currentContent}</Box>
      ) : (
        <Menu placement="bottom-start" isLazy>
          <MenuButton
            as={Button}
            rightIcon={<ChevronDownIcon />}
            bg="white"
            border="1px solid"
            borderColor="#D9C4A3"
            _hover={{ bg: "#FBF6EC" }}
            _active={{ bg: "#FBF6EC" }}
            h="auto"
            minH="40px"
            py={2}
            px={4}
            maxW="100%"
            whiteSpace="normal"
            fontWeight="normal"
            aria-label="Switch event or album"
          >
            {currentContent}
          </MenuButton>
          <MenuList maxH="60vh" overflowY="auto" zIndex={1500} minW="260px" maxW="90vw">
            {ordered.map((ev) => (
              <MenuItem
                key={ev.id}
                onClick={() => onSelect(ev.id)}
                bg={ev.id === current.id ? "#FBF6EC" : undefined}
              >
                <Flex justify="space-between" align="center" w="100%" gap={4}>
                  <Text
                    as="span"
                    m={0}
                    lineHeight="1.4"
                    fontWeight={ev.id === current.id ? "700" : "500"}
                    wordBreak="break-word"
                  >
                    {ev.eventName || "Untitled event"}
                  </Text>
                  <KindBadge isMain={ev.isMain} />
                </Flex>
              </MenuItem>
            ))}
          </MenuList>
        </Menu>
      )}
    </Flex>
  );
}

// For the Photos / Videos / Guestbook pages: shows the host which event or
// album they're looking at, and switches the page to another of their events
// (same page, other event id in the URL). Renders nothing for guests.
export function HostAlbumBar({ eventId, ...boxProps }) {
  const { user } = useAuthContext();
  const { changeEvent } = useEvent();
  const history = useHistory();
  const location = useLocation();
  const { documents: hostEvents } = useCollection(
    user && !user.isAnonymous ? "events" : null,
    user && !user.isAnonymous ? ["adminId", "==", user.uid] : null
  );

  const owned = (hostEvents || []).filter((e) => e.deleted !== true);
  if (!eventId || !owned.some((e) => e.id === eventId)) return null;

  const switchTo = (newId) => {
    if (newId === eventId) return;
    changeEvent(newId);
    const parts = location.pathname.split("/");
    const idx = parts.lastIndexOf(eventId);
    if (idx >= 0) {
      parts[idx] = newId;
      history.push(parts.join("/"));
    }
  };

  return (
    <EventSwitcher
      events={owned}
      currentId={eventId}
      onSelect={switchTo}
      {...boxProps}
    />
  );
}
