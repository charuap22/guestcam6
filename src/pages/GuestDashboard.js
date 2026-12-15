import React from "react";
import CoverImage from "../components/CoverImage";
import { eventWindow, formatDay, formatWindowDate } from "../utils/eventWindow";
import { useParams, useHistory } from "react-router-dom";
import { useDocument } from "../hooks/useDocument";
import {
  Box,
  Container,
  Stack,
  Text,
  VStack,
  Button,
  Heading,
  SimpleGrid,
  HStack,
  useColorModeValue,
  Icon,
  Divider,
  Skeleton,
  SkeletonText,
  SkeletonCircle,
  Center,
} from "@chakra-ui/react";
import {
  MdEvent,
  MdFileUpload,
  MdCloudDownload,
  MdPhotoLibrary,
  MdVideocam,
  MdMenuBook,
} from "react-icons/md";
import { useAuthContext } from "../hooks/useAuthContext";
import { useUserInfo } from "../hooks/useUserInfo";
import { useEffect } from "react";

import { useEvent } from "../hooks/useEvent";

const Guest_Dashboard = () => {
  const { id } = useParams();
  const { document, error } = useDocument("events", id);
  const { user } = useAuthContext();
  const { UserInfo } = useUserInfo();
  const history = useHistory();


  const { changeEvent } = useEvent();

  useEffect(() => {
    if (id) {
      changeEvent(id);
    }
  }, [id, changeEvent]);

  // Chakra UI colors
  const bgGradient = useColorModeValue(
    "linear(to-b, gray.50, white)",
    "linear(to-b, gray.800, gray.900)"
  );
  const cardBg = useColorModeValue("white", "gray.800");
  const accentColor = useColorModeValue("yellow.500", "yellow.300");
  const textColor = useColorModeValue("gray.700", "gray.200");
  const lineColor = useColorModeValue("gray.100", "whiteAlpha.100");

  // Loading state derived from absence of document
  const isLoaded = Boolean(document);
  // Status: the plan's windows win (same labels as the host dashboard),
  // otherwise the status the host / admin set.
  const win = eventWindow(document);
  const isPrivate = document?.isPublic === false;
  const status = !win.downloadsOpen
    ? { label: "Closed", color: "gray.600", dot: "gray.400" }
    : isPrivate
    ? { label: "Private", color: "gray.600", dot: "gray.400" }
    : !win.uploadsOpen
    ? { label: "Uploads closed", color: "orange.600", dot: "orange.400" }
    : document?.siteStatus && document.siteStatus !== "Live"
    ? { label: document.siteStatus, color: "red.400", dot: "red.400" }
    : { label: "Live", color: "green.600", dot: "green.400" };

  if (error)
    return (
      <Center minH="50vh">
        <Text color="red.500">Error: {error}</Text>
      </Center>
    );

  // polished top-level loader for super-fast feel
  if (!isLoaded)
    return (
      <Box bgGradient={bgGradient} minH="100vh" py={20} mt={10}>
        <Container maxW="7xl">
          <HStack justify="space-between" mb={8} flexWrap="wrap">
            <HStack spacing={3} align="center">
              <SkeletonCircle size="10" />
              <Skeleton height="28px" width="220px" />
            </HStack>

            <HStack spacing={4}>
              <Skeleton height="38px" width="100px" borderRadius="full" />
              <Skeleton height="38px" width="100px" borderRadius="full" />
              <Skeleton height="38px" width="120px" borderRadius="full" />
            </HStack>
          </HStack>

          <SimpleGrid
            columns={{ base: 1, md: 2 }}
            spacing={10}
            alignItems="center"
          >
            {/* left image skeleton */}
            <Skeleton
              height={{ base: "300px", md: "500px" }}
              borderRadius="xl"
            />

            {/* right skeleton content */}
            <VStack
              align="flex-start"
              spacing={4}
              p={6}
              bg={cardBg}
              rounded="2xl"
              shadow="sm"
            >
              <Skeleton height="40px" width="60%" />
              <HStack spacing={3} w="100%">
                <SkeletonCircle size="8" />
                <SkeletonText noOfLines={1} width="70%" />
              </HStack>

              <HStack spacing={3} w="100%">
                <SkeletonCircle size="8" />
                <SkeletonText noOfLines={1} width="70%" />
              </HStack>

              <Divider />

              <Skeleton height="20px" width="40%" />
              <SkeletonText noOfLines={3} spacing="4" width="100%" />

              {/* BUTTON SKELETONS: stacked on mobile, row on md+ */}
              <Stack
                direction={{ base: "column", md: "row" }}
                spacing={4}
                pt={4}
                w="100%"
              >
                <Skeleton
                  height="44px"
                  width={{ base: "100%", md: "140px" }}
                  borderRadius="full"
                />
                <Skeleton
                  height="44px"
                  width={{ base: "100%", md: "140px" }}
                  borderRadius="full"
                />
                <Skeleton
                  height="44px"
                  width={{ base: "100%", md: "160px" }}
                  borderRadius="full"
                />
              </Stack>
            </VStack>
          </SimpleGrid>
        </Container>
      </Box>
    );

  // actual content when loaded
  const actions = [
    {
      label: "Photos",
      hint: isPrivate ? "Private" : win.uploadsOpen ? "Add & view photos" : "View photos",
      icon: MdPhotoLibrary,
      color: "teal.400",
      to: `/admin/gallery/guest/${document.id}`,
    },
    {
      label: "Videos",
      hint: isPrivate ? "Private" : win.uploadsOpen ? "Add & view videos" : "View videos",
      icon: MdVideocam,
      color: "orange.400",
      to: `/admin/videos/guest/${document.id}`,
    },
    {
      label: "Guestbook",
      hint: isPrivate ? "Private" : win.uploadsOpen ? "Leave a message" : "Read messages",
      icon: MdMenuBook,
      color: "blue.400",
      to: `/admin/guestbook/guest/${document.id}`,
    },
  ];

  const details = [
    { icon: MdEvent, label: "Event date", value: formatDay(document.dateOfEvent) },
    { icon: MdFileUpload, label: "Uploads open until", value: formatWindowDate(win.uploadsCloseAt) },
    { icon: MdCloudDownload, label: "Available until", value: formatWindowDate(win.downloadsCloseAt) },
  ];

  return (
    <Box bgGradient={bgGradient} minH="100vh" pt={{ base: 10, md: 20 }} pb={16} mt={10}>
      <Container maxW="6xl">
        <SimpleGrid columns={{ base: 1, md: 2 }} spacing={{ base: 5, md: 8 }} alignItems="start">
          {/* Cover with the event name on it */}
          <Box
            position="relative"
            rounded="3xl"
            overflow="hidden"
            shadow="lg"
            bg="gray.800"
          >
            <CoverImage
              src={document.featureImage}
              alt={document.eventName}
              w="100%"
              naturalOnMobile
              h={{ base: "auto", md: "560px" }}
            />
            <Box
              position="absolute"
              inset={0}
              bgGradient="linear(to-t, blackAlpha.800 0%, blackAlpha.300 35%, transparent 60%)"
              pointerEvents="none"
            />
            <HStack
              position="absolute"
              top={4}
              left={4}
              spacing={2}
              bg="whiteAlpha.900"
              px={3}
              py={1.5}
              rounded="full"
              shadow="sm"
            >
              <Box w="8px" h="8px" bg={status.dot} rounded="full" flexShrink={0} />
              <Text as="span" m={0} lineHeight="1" fontSize="sm" fontWeight="semibold" color={status.color}>
                {status.label}
              </Text>
            </HStack>
            <Box position="absolute" left={0} right={0} bottom={0} p={{ base: 5, md: 7 }}>
              <Text as="span" m={0} display="block" color="whiteAlpha.800" fontSize="sm" letterSpacing="wide">
                {formatDay(document.dateOfEvent)}
              </Text>
              <Heading
                as="h1"
                m={0}
                mt={1}
                color="white"
                fontSize={{ base: "2xl", md: "4xl" }}
                lineHeight="1.15"
                textShadow="0 2px 12px rgba(0,0,0,.35)"
              >
                {document.eventName}
              </Heading>
            </Box>
          </Box>

          <VStack align="stretch" spacing={{ base: 5, md: 6 }}>
            {/* Welcome */}
            {(document.eventPageHeader || document.welcomeMessage) && (
              <Box bg={cardBg} rounded="2xl" shadow="sm" p={{ base: 5, md: 7 }}>
                {document.eventPageHeader && (
                  <Heading as="h2" m={0} fontSize={{ base: "lg", md: "xl" }} color={accentColor}>
                    {document.eventPageHeader}
                  </Heading>
                )}
                {document.welcomeMessage && (
                  <Text m={0} mt={document.eventPageHeader ? 2 : 0} color={textColor} whiteSpace="pre-line">
                    {document.welcomeMessage}
                  </Text>
                )}
              </Box>
            )}

            {/* What guests can do */}
            <SimpleGrid columns={3} spacing={{ base: 3, md: 4 }}>
              {actions.map((a) => (
                <Box
                  key={a.label}
                  as="button"
                  type="button"
                  onClick={() => history.push(a.to)}
                  bg={cardBg}
                  rounded="2xl"
                  shadow="sm"
                  px={2}
                  py={{ base: 4, md: 6 }}
                  textAlign="center"
                  transition="all .2s"
                  _hover={{ shadow: "md", transform: "translateY(-3px)" }}
                  _active={{ transform: "scale(.98)" }}
                >
                  <Center mx="auto" w={{ base: "44px", md: "56px" }} h={{ base: "44px", md: "56px" }} rounded="full" bg={a.color} color="white" mb={2}>
                    <Icon as={a.icon} boxSize={{ base: 5, md: 6 }} />
                  </Center>
                  <Text as="span" m={0} display="block" fontWeight="bold" color={textColor} fontSize={{ base: "sm", md: "md" }}>
                    {a.label}
                  </Text>
                  <Text as="span" m={0} mt={0.5} display={{ base: "none", sm: "block" }} fontSize="xs" color="gray.500">
                    {a.hint}
                  </Text>
                </Box>
              ))}
            </SimpleGrid>

            {/* Dates */}
            <Box bg={cardBg} rounded="2xl" shadow="sm" px={{ base: 5, md: 7 }} py={2}>
              {details.map((d, i) => (
                <HStack
                  key={d.label}
                  spacing={3}
                  py={3}
                  borderTopWidth={i ? "1px" : 0}
                  borderColor={lineColor}
                >
                  <Icon as={d.icon} color="gray.400" boxSize={5} flexShrink={0} />
                  <Text as="span" m={0} flex="1" color="gray.500" fontSize="sm">
                    {d.label}
                  </Text>
                  <Text as="span" m={0} fontWeight="semibold" color={textColor} fontSize="sm" textAlign="right">
                    {d.value}
                  </Text>
                </HStack>
              ))}
            </Box>

            {isPrivate && win.downloadsOpen && (
              <Text m={0} fontSize="sm" color="gray.500" textAlign="center">
                The host has made this event private, so its photos, videos and
                guestbook can't be opened.
              </Text>
            )}
            {!isPrivate && !win.uploadsOpen && win.downloadsOpen && (
              <Text m={0} fontSize="sm" color="gray.500" textAlign="center">
                Uploads for this event have closed. You can still view and
                download everything until {formatWindowDate(win.downloadsCloseAt)}.
              </Text>
            )}
          </VStack>
        </SimpleGrid>
      </Container>
    </Box>
  );
};

export default Guest_Dashboard;
