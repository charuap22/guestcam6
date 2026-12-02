import React from "react";
import { Alert, AlertIcon, Box, Button, Text } from "@chakra-ui/react";
import { useHistory } from "react-router-dom";

// Free Demo notice for an event page. `demo` comes from useDemoLimit.
// Hosts see their usage and an Upgrade button; guests only see it once the
// limit is reached.
export default function DemoLimitNotice({ demo, label, isHost, ...boxProps }) {
  const history = useHistory();
  if (!demo || !demo.isDemo) return null;
  if (!isHost && !demo.reached) return null;

  return (
    <Box {...boxProps}>
      <Alert status={demo.reached ? "warning" : "info"} rounded="md" flexWrap="wrap" gap={2}>
        <AlertIcon />
        <Text flex="1" minW="200px" fontSize="sm">
          {isHost
            ? `Free demo: ${Math.min(demo.count, demo.limit)} of ${demo.limit} ${label} used.${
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

// The message shown when an upload is blocked by the demo limit.
export function demoLimitToast(toast, demo, label, isHost) {
  toast({
    title: `The free demo allows ${demo.limit} ${label}`,
    description: isHost
      ? "Upgrade your plan to add more."
      : "The host can upgrade their plan to allow more.",
    status: "warning",
    duration: 5000,
    isClosable: true,
  });
}
