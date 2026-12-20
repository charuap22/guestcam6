import React from "react";
import { Alert, AlertIcon, Box, Button, Flex, Heading, Text } from "@chakra-ui/react";
import { useHistory } from "react-router-dom";
import { formatWindowDate } from "../utils/eventWindow";
import { countLabel } from "../utils/plural";

const DAY = 86400000;

// Notice for an event page. `demo` comes from useDemoLimit.
// - Uploads closed (the plan's upload window ended): everyone sees it.
// - Upload window ends within 30 days: the host sees a reminder.
// - Free Demo: hosts see their usage and an Upgrade button; guests only see
//   it once the limit is reached.
export default function DemoLimitNotice({ demo, label, isHost, ...boxProps }) {
  const history = useHistory();
  if (!demo) return null;

  const closesAt = demo.window && demo.window.uploadsCloseAt;
  if (demo.uploadsClosed) {
    return (
      <Box {...boxProps}>
        <Alert status="info" rounded="md" flexWrap="wrap" gap={2}>
          <AlertIcon />
          <Text as="span" m={0} flex="1" minW="200px" fontSize="sm">
            {`Uploads for this event closed on ${formatWindowDate(closesAt)}.`}
            {isHost && demo.window.downloadsCloseAt
              ? ` You can still view and download everything until ${formatWindowDate(
                  demo.window.downloadsCloseAt
                )}.`
              : ""}
          </Text>
        </Alert>
      </Box>
    );
  }

  const endingSoon =
    isHost && closesAt && closesAt.getTime() - Date.now() < 30 * DAY;
  if (endingSoon && !(demo.isDemo && demo.reached)) {
    return (
      <Box {...boxProps}>
        <Alert status="warning" rounded="md" flexWrap="wrap" gap={2}>
          <AlertIcon />
          <Text as="span" m={0} flex="1" minW="200px" fontSize="sm">
            {`Uploads for this event close on ${formatWindowDate(closesAt)}.`}
          </Text>
        </Alert>
      </Box>
    );
  }

  if (!demo.isDemo) return null;
  if (!isHost && !demo.reached) return null;

  return (
    <Box {...boxProps}>
      <Alert status={demo.reached ? "warning" : "info"} rounded="md" flexWrap="wrap" gap={2}>
        <AlertIcon />
        <Text flex="1" minW="200px" fontSize="sm">
          {isHost
            ? `Free demo: ${Math.min(demo.count, demo.limit)} of ${demo.limit} ${countLabel(demo.limit, label)} used.${
                demo.reached ? " Upgrade to add more." : ""
              }`
            : `This event is on a free demo and has reached its ${label} limit.`}
        </Text>
        {isHost && (
          <Button
            size="sm"
            bg="#EBD9A6"
            color="#3A2F2A"
            _hover={{ bg: "#D1B7A1" }}
            onClick={() => history.push("/pricing", { allowUpgrade: true })}
          >
            Upgrade
          </Button>
        )}
      </Alert>
    </Box>
  );
}

// The message shown when an upload is refused: the event's upload window has
// closed, or the Free Demo limit is reached.
export function demoLimitToast(toast, demo, label, isHost) {
  if (demo.uploadsClosed) {
    toast({
      title: "Uploads for this event have closed",
      description: `The upload window ended on ${formatWindowDate(
        demo.window.uploadsCloseAt
      )}.`,
      status: "info",
      duration: 5000,
      isClosable: true,
    });
    return;
  }
  toast({
    title: `The free demo allows ${demo.limit} ${countLabel(demo.limit, label)}`,
    description: isHost
      ? "Upgrade your plan to add more."
      : "The host can upgrade their plan to allow more.",
    status: "warning",
    duration: 5000,
    isClosable: true,
  });
}

// Shown instead of an event's photos, videos or guestbook once its download
// window has closed (the rules no longer serve them).
export function EventClosedScreen({ demo }) {
  const closedOn = demo && demo.window && demo.window.downloadsCloseAt;
  if (demo && demo.privateEvent) {
    return (
      <Flex minH="70vh" align="center" justify="center" px={6}>
        <Box textAlign="center" maxW="460px">
          <Heading size="md" mb={3} color="#3A2F2A">
            This event is private
          </Heading>
          <Text as="span" m={0} display="block" color="gray.600">
            The host has made this event's photos, videos and guestbook private.
            Please contact the host if you'd like to see them.
          </Text>
        </Box>
      </Flex>
    );
  }
  return (
    <Flex minH="70vh" align="center" justify="center" px={6}>
      <Box textAlign="center" maxW="460px">
        <Heading size="md" mb={3} color="#3A2F2A">
          This event has closed
        </Heading>
        <Text as="span" m={0} display="block" color="gray.600">
          {`Its photos, videos and guestbook were available until ${formatWindowDate(
            closedOn
          )}. Contact GuestPov support if you need help.`}
        </Text>
      </Box>
    </Flex>
  );
}
