import React, { useState, useRef, useEffect } from "react";
import { useParams, useHistory } from "react-router-dom";
import { useAuthContext } from "../hooks/useAuthContext";
import { useLogout } from "../hooks/useLogout";
import { projectFirestore } from "../firebase/config";
import { useDocument } from "../hooks/useDocument";
import { useSignup_Guest } from "../hooks/useSignup_Guest";
import { useEvent } from "../hooks/useEvent";
import Resizer from "react-image-file-resizer";

import {
  Box,
  Flex,
  Stack,
  Heading,
  Text,
  Spinner,
  Input,
  Button,
  Avatar,
  AvatarBadge,
  IconButton,
  Alert,
  AlertIcon,
  VStack,
  FormControl,
  FormLabel,
  useColorModeValue,
} from "@chakra-ui/react";
import { AddIcon } from "@chakra-ui/icons";
import background from "../assets/party_slide2.jpeg";
import { formatDay } from "../utils/eventWindow";
import { confirmDialog } from "../components/ConfirmHost";
import { toWebImage } from "../utils/heic";

export default function Guest_Login() {
  const [displayName, setDisplayName] = useState("");
  const [thumbnail, setThumbnail] = useState(null);
  const [thumbnailError, setThumbnailError] = useState(null);
  const [avatarImg, setAvatarImg] = useState(null);

  const cardBg = useColorModeValue("white", "gray.800");
  const pageBg = useColorModeValue("gray.50", "gray.900");
  const borderColor = useColorModeValue("transparent", "rgba(212,175,55,0.08)");
  const avatarBorder = useColorModeValue("gray.50", "gray.700");
  const avatarBg = useColorModeValue("gray.100", "gray.700");
  const inputBg = useColorModeValue("gray.50", "gray.700");
  const placeholderColor = useColorModeValue("gray.400", "gray.400");
  const textGold = "#d4af37";

  const { signup, isPending, error } = useSignup_Guest();
  const { id } = useParams();
  const { document, error: fetchError } = useDocument("events", id);
  const { changeEvent } = useEvent();

  useEffect(() => {
    changeEvent(id);
  }, [id, changeEvent]);

  // Someone already signed in on this phone?
  //  - a guest of this event  -> "Welcome back" (keeps their guest account)
  //  - the host's own account -> don't let joining swap them out of it
  const { user } = useAuthContext();
  const { logout, isPending: leaving } = useLogout();
  const history = useHistory();
  const [returning, setReturning] = useState(undefined); // undefined = checking

  useEffect(() => {
    let alive = true;
    if (!user) {
      setReturning(null);
      return;
    }
    if (!user.isAnonymous) {
      // Host came from the dashboard's "Test guest link" and already agreed
      // to be signed out: do that and show the guest form.
      if (new URLSearchParams(window.location.search).get("asGuest") === "1") {
        setReturning(undefined);
        logout().then(() => {
          window.history.replaceState(null, "", window.location.pathname);
        });
        return;
      }
      setReturning({ host: true });
      return;
    }
    projectFirestore
      .collection("guests")
      .doc(user.uid)
      .get()
      .then((snap) => {
        if (!alive) return;
        const g = snap.exists ? snap.data() : null;
        setReturning(
          g && g.eventId === id
            ? {
                displayName: g.displayName || user.displayName || "Guest",
                photoURL: g.photoURL || user.photoURL || "",
              }
            : null
        );
      })
      .catch(() => alive && setReturning(null));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, id]);

  const hostJoinAsGuest = async () => {
    const ok = await confirmDialog({
      title: "Join as a guest?",
      message:
        "You'll be signed out of your host account on this browser. Sign in again with your email and password to get back to your dashboard.",
      confirmText: "Join as a guest",
    });
    if (!ok) return;
    await logout();
    setReturning(null);
  };

  const joinAsSomeoneElse = async () => {
    const ok = await confirmDialog({
      title: "Join as someone else?",
      message:
        "This phone will leave the current guest account. You won't be able to delete photos, videos or messages added from it.",
      confirmText: "Join as someone else",
      danger: true,
    });
    if (!ok) return;
    await logout();
    setReturning(null);
  };

  const resizeFile = (file) =>
    new Promise((resolve) => {
      Resizer.imageFileResizer(
        file,
        250,
        250,
        "JPEG",
        100,
        0,
        (uri) => resolve(uri),
        "file"
      );
    });

  const handleSubmit = (e) => {
    e.preventDefault();
    const name = displayName.trim();
    if (!name) {
      setDisplayName("");
      return;
    }
    signup(name, thumbnail, id);
  };

  const hiddenFileInput = useRef(null);
  const handleClick = () => hiddenFileInput.current?.click();

  const handleFileChange = async (e) => {
    setThumbnail(null);
    setThumbnailError(null);
    let selected = e.target.files?.[0];
    if (!selected) {
      setThumbnailError("Please select a file");
      return;
    }
    // iPhone HEIC photos become JPEGs, which every browser can show.
    try {
      selected = await toWebImage(selected);
    } catch (convErr) {
      setThumbnailError(convErr.message);
      return;
    }
    if (!selected.type.includes("image")) {
      setThumbnailError("Selected file must be an image");
      return;
    }
    // The photo is shrunk before upload, so phone-sized photos are fine.
    if (selected.size > 50 * 1024 * 1024) {
      setThumbnailError("Image file size must be less than 50 MB");
      return;
    }
    try {
      const resizedImage = await resizeFile(selected);
      setAvatarImg(URL.createObjectURL(resizedImage));
      setThumbnail(resizedImage);
    } catch (err) {
      setThumbnailError("Failed to process image");
    }
  };

  // Wrong, mistyped or deleted event link: explain it in plain words.
  if (fetchError) {
    return (
      <Flex minH="100vh" align="center" justify="center" bg={pageBg} p={6}>
        <Box
          w="full"
          maxW="sm"
          bg={cardBg}
          borderRadius="2xl"
          boxShadow="xl"
          p={8}
          textAlign="center"
        >
          <Heading as="h2" fontSize="xl" color={textGold} mb={3}>
            We couldn't find this event
          </Heading>
          <Text as="span" m={0} display="block" fontSize="sm" color="gray.600">
            The link may be mistyped, or the event may have ended. Scan the QR
            code again, or ask the host for the link.
          </Text>
          <Button as="a" href="/" mt={6} size="sm" variant="outline">
            Go to GuestPOV
          </Button>
        </Box>
      </Flex>
    );
  }

  if (!document || returning === undefined) {
    return (
      <Flex minH="100vh" align="center" justify="center" bg={pageBg}>
        <Spinner color={textGold} thickness="3px" size="lg" />
      </Flex>
    );
  }

  const eventDay = document.dateOfEvent ? formatDay(document.dateOfEvent) : null;

  if (returning) {
    return (
      <Flex
        minH="100vh"
        align="center"
        justify="center"
        p={5}
        bg="#1a1626"
        backgroundImage={`linear-gradient(to bottom, rgba(0,0,0,0.45), rgba(0,0,0,0.7)), url(${
          document.featureImage || background
        })`}
        backgroundSize="cover"
        backgroundPosition="center"
      >
        <Box
          w="full"
          maxW="sm"
          bg={cardBg}
          borderRadius="2xl"
          boxShadow="xl"
          p={8}
          textAlign="center"
        >
          <Text as="span" m={0} display="block" fontSize="sm" color="gray.500">
            {document.eventName}
          </Text>

          {returning.host ? (
            <>
              <Heading as="h2" fontSize="xl" color={textGold} mt={2} mb={3}>
                You're signed in as a host
              </Heading>
              <Text as="span" m={0} display="block" fontSize="sm" color="gray.600">
                This is the page your guests see when they scan the QR code.
                To try it as a guest, open the link in a private window or on
                another phone.
              </Text>
              <Button
                mt={6}
                w="full"
                bg="#EBD9A6"
                _hover={{ bg: "#e2cb8a" }}
                onClick={() => history.push("/admin/dashboard")}
              >
                Go to your dashboard
              </Button>
              <Button
                mt={3}
                size="sm"
                variant="link"
                color="gray.500"
                fontWeight="500"
                isLoading={leaving}
                onClick={hostJoinAsGuest}
              >
                Join as a guest anyway
              </Button>
            </>
          ) : (
            <>
              <Avatar
                size="xl"
                mt={5}
                name={returning.displayName}
                src={returning.photoURL || undefined}
                border="4px solid #D1B7A1"
                bg="#FAEDE7"
                color="#3A2F2A"
              />
              <Heading as="h2" fontSize="xl" color={textGold} mt={4}>
                Welcome back, {returning.displayName}
              </Heading>
              <Text as="span" m={0} mt={2} display="block" fontSize="sm" color="gray.600">
                You've already joined this event on this phone.
              </Text>
              <Button
                mt={6}
                w="full"
                py={5}
                color="white"
                borderRadius="xl"
                bgGradient="linear(to-r, #0b0b0b, #1f1f1f)"
                border="1px solid rgba(212,175,55,0.5)"
                _hover={{ boxShadow: "0 10px 30px rgba(212,175,55,0.16)" }}
                onClick={() => history.push(`/admin/guest-dashboard/${id}`)}
              >
                Continue to the event →
              </Button>
              <Button
                mt={3}
                size="sm"
                variant="link"
                color="gray.500"
                fontWeight="500"
                isLoading={leaving}
                onClick={joinAsSomeoneElse}
              >
                Not you? Join as someone else
              </Button>
            </>
          )}
        </Box>
      </Flex>
    );
  }

  return (
    <Stack
      minH="100vh"
      direction={{ base: "column-reverse", md: "row" }}
      spacing={0}
      bg={pageBg}
    >
      {/* LEFT SIDE: FORM (below the picture on phones, overlapping it) */}
      <Flex
        px={{ base: 4, md: 8 }}
        pt={{ base: 0, md: 8 }}
        pb={{ base: 10, md: 8 }}
        mt={{ base: -10, md: 0 }}
        position="relative"
        zIndex={1}
        flex={{ base: "1 0 auto", md: 1 }}
        align={{ base: "flex-start", md: "center" }}
        justify="center"
      >
        <Box
          w="full"
          maxW="md"
          bg={cardBg}
          borderRadius="2xl"
          p={{ base: 6, md: 10 }}
          boxShadow="xl"
          border="1px solid"
          borderColor={borderColor}
        >
          <VStack spacing={4} align="stretch" mb={4}>
            <Box textAlign="center">
              <Text fontSize="sm" color="gray.500">
                {document.eventPageHeader}
              </Text>
              <Heading
                as="h2"
                fontSize={{ base: "2xl", md: "3xl" }}
                mt={2}
                color={textGold}
              >
                {document.eventName}
              </Heading>
              <Text fontSize="sm" color="gray.500" mt={2}>
                {document.welcomeMessage}
              </Text>
            </Box>
          </VStack>

          <Box as="form" onSubmit={handleSubmit}>
            <VStack spacing={4} align="stretch">
              {thumbnailError && (
                <Alert status="error">
                  <AlertIcon />
                  {thumbnailError}
                </Alert>
              )}
              {error && (
                <Alert status="error" borderRadius="lg" fontSize="sm">
                  <AlertIcon />
                  Couldn't join just now. Check your connection and try again.
                </Alert>
              )}

              {/* Avatar + Display Name */}
              <Stack
                direction={{ base: "column", md: "row" }}
                spacing={{ base: 6, md: 6 }}
                align="center"
                justify="center"
                w="full"
                textAlign="center"
              >
                {/* Avatar Upload */}
                <Box>
                  <Avatar
                    size="xl"
                    cursor="pointer"
                    onClick={handleClick}
                    src={avatarImg || undefined}
                    name={displayName || "Guest"}
                    border="4px solid"
                    borderColor={avatarBorder}
                    bg={avatarBg}
                    mx="auto"
                  >
                    <AvatarBadge
                      as={IconButton}
                      aria-label="Upload photo"
                      icon={<AddIcon />}
                      size="sm"
                      rounded="full"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleClick();
                      }}
                      bg={textGold}
                      color="black"
                      _hover={{ transform: "translateY(-2px)" }}
                    />
                  </Avatar>

                  <input
                    type="file"
                    accept="image/*"
                    ref={hiddenFileInput}
                    onChange={handleFileChange}
                    style={{ display: "none" }}
                  />

                  <Text fontSize="xs" color="gray.500" mt={2}>
                    Add a profile photo (optional)
                  </Text>
                </Box>

                {/* Display Name Input */}
                <Box w="full" px={{ base: 0, md: 2 }}>
                  <FormControl id="displayName" isRequired>
                    <FormLabel
                      fontSize={{ base: "sm", md: "sm" }}
                      color="gray.600"
                      textAlign={{ base: "center", md: "left" }}
                    >
                      Your name
                    </FormLabel>
                    <Input
                      value={displayName}
                      maxLength={40}
                      autoComplete="name"
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Your name"
                      bg={inputBg}
                      border={0}
                      fontSize={{ base: "md", md: "md" }}
                      py={{ base: 4, md: 3 }}
                      textAlign="center"
                      borderRadius="lg"
                      boxShadow="sm"
                      _focus={{
                        boxShadow: "0 0 0 2px #d4af37",
                      }}
                      _placeholder={{ color: placeholderColor }}
                      w="full"
                    />
                  </FormControl>
                </Box>
              </Stack>

              <Button
                type="submit"
                w="full"
                py={5}
                mt={2}
                fontSize="md"
                fontWeight="bold"
                color="white"
                borderRadius="xl"
                bgGradient="linear(to-r, #0b0b0b, #1f1f1f)"
                border="1px solid rgba(212,175,55,0.5)"
                position="relative"
                overflow="hidden"
                transition="all 0.35s ease"
                _before={{
                  content: '""',
                  position: "absolute",
                  top: 0,
                  left: "-120%",
                  width: "220%",
                  height: "100%",
                  bgGradient:
                    "linear(to-r, rgba(212,175,55,0.04), rgba(255,215,0,0.14), rgba(212,175,55,0.04))",
                  transform: "skewX(-20deg)",
                  transition: "all 0.9s cubic-bezier(.2,.9,.2,1)",
                }}
                _hover={{
                  transform: "translateY(-3px)",
                  boxShadow: "0 10px 30px rgba(212,175,55,0.16)",
                  _before: { left: "0%" },
                }}
                _active={{ transform: "scale(0.99)" }}
                isLoading={isPending}
                loadingText="Joining…"
              >
                Join the event →
              </Button>

              <Box textAlign="center">
                <Text as="span" m={0} fontSize="xs" color="gray.400">
                  No account or password needed.
                </Text>
              </Box>
            </VStack>
          </Box>
        </Box>
      </Flex>

      {/* RIGHT SIDE: IMAGE */}
      <Flex
        flex={{ base: "0 0 auto", md: 1 }}
        position="relative"
        minH={{ base: "230px", md: "auto" }}
        pb={{ base: 8, md: 0 }}
        backgroundImage={`linear-gradient(to bottom, rgba(0,0,0,0.35), rgba(0,0,0,0.55)), url(${
          document.featureImage || background
        })`}
        backgroundSize="cover"
        backgroundPosition="center"
        backgroundRepeat="no-repeat"
        align="center"
        justify="center"
      >
        <Box textAlign="center" p={6} color="white">
          {eventDay && (
            <Text as="span" m={0} display="block" fontWeight="semibold" mb={2}>
              {eventDay}
            </Text>
          )}
          <Heading fontSize={{ base: "xl", md: "2xl" }} color={textGold}>
            You're invited
          </Heading>
          <Text as="span" display="block" m={0} mt={2} color="gray.200" maxW="lg" mx="auto">
            Join us for a celebration — share moments, photos and memories.
          </Text>
        </Box>
      </Flex>
    </Stack>
  );
}
