// Shown on the Photos / Videos pages while an event has nothing yet.
import React from "react";
import { Box, Button, Center, Icon, Text } from "@chakra-ui/react";
import { AddIcon } from "@chakra-ui/icons";
import { MdPhotoLibrary, MdVideocam } from "react-icons/md";

export default function EmptyMedia({ kind = "photos", canAdd, onAdd, isHost }) {
  const isVideo = kind === "videos";
  return (
    <Center py={{ base: 14, md: 20 }} px={4}>
      <Box textAlign="center" maxW="360px">
        <Center
          mx="auto"
          w="72px"
          h="72px"
          rounded="full"
          bg={isVideo ? "orange.50" : "teal.50"}
          color={isVideo ? "orange.400" : "teal.400"}
          mb={4}
        >
          <Icon as={isVideo ? MdVideocam : MdPhotoLibrary} boxSize="34px" />
        </Center>
        <Text as="span" m={0} display="block" fontWeight="bold" fontSize="lg" color="gray.700">
          No {kind} yet
        </Text>
        <Text as="span" m={0} mt={1} display="block" fontSize="sm" color="gray.500">
          {isHost
            ? `Share your QR code or guest link. ${isVideo ? "Videos" : "Photos"} your guests add will appear here.`
            : canAdd
            ? `Be the first to share ${isVideo ? "a video" : "a photo"} from the event.`
            : `${isVideo ? "Videos" : "Photos"} shared at this event will appear here.`}
        </Text>
        {canAdd && onAdd && (
          <Button
            mt={5}
            leftIcon={<AddIcon />}
            bg="#EBD9A6"
            color="#3A2F2A"
            _hover={{ bg: "#D1B7A1" }}
            rounded="full"
            px={6}
            onClick={onAdd}
          >
            Add {kind === "videos" ? "Videos" : "Photos"}
          </Button>
        )}
      </Box>
    </Center>
  );
}
