// src/pages/Signup.jsx
import { backTarget } from "../utils/backTarget";
import React, { useState, useRef, useEffect } from "react";
import {
  Box,
  Flex,
  Stack,
  Heading,
  Text,
  Avatar,
  AvatarBadge,
  VStack,
  Spacer,
  FormControl,
  FormLabel,
  Input,
  Button,
  Alert,
  AlertIcon,
  AvatarGroup,
  useBreakpointValue,
} from "@chakra-ui/react";
import background from "../assets/party_slide2.jpeg";
import { IoAddCircleOutline } from "react-icons/io5";
import { useLocation, useHistory, NavLink } from "react-router-dom";
import { useSignup } from "../hooks/useSignup";

import { ToastContainer, toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import Resizer from "react-image-file-resizer";
import { toWebImage } from "../utils/heic";

// Guests' faces from the site's own event photos (public/images/avatars),
// so they always load.
const avatars = [1, 2, 3, 4, 5].map((n) => ({
  name: `Guest ${n}`,
  url: `/images/avatars/person-${n}.jpg`,
}));

export default function Signup() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [thumbnail, setThumbnail] = useState(null);
  const [thumbnailError, setThumbnailError] = useState(null);
  const [avatarImg, setAvatarImg] = useState(null);

  const { signup, isPending} = useSignup();

  const resizeFile = (file) =>
    new Promise((resolve) => {
      Resizer.imageFileResizer(
        file,
        250,
        250,
        "JPEG",
        100,
        0,
        (uri) => {
          resolve(uri);
        },
        "file"
      );
    });

  const hiddenFileInput = useRef(null);
  const handleClick = () => hiddenFileInput.current?.click();

  const location = useLocation();
  const history = useHistory();
  const params = new URLSearchParams(location.search);
  // default redirect after signup -> /pricing
  const redirectTo = params.get("redirect") || "/pricing";

  const handleFileChange = async (e) => {
    let selected = e.target.files && e.target.files[0];

    if (!selected) {
      toast.error("Please select an image");
      return;
    }

    // iPhone HEIC photos become JPEGs, which every browser can show.
    try {
      selected = await toWebImage(selected);
    } catch (convErr) {
      toast.error(convErr.message);
      return;
    }

    if (!selected.type.includes("image")) {
      toast.error("Selected file must be an image");
      return;
    }

    // The photo is shrunk before upload, so phone-sized photos are fine.
    if (selected.size > 50 * 1024 * 1024) {
      toast.error("Image size must be less than 50 MB");
      return;
    }

    try {
      const resizedImage = await resizeFile(selected);
      setAvatarImg(URL.createObjectURL(resizedImage));
      setThumbnail(resizedImage);
    } catch {
      toast.error("Failed to process image");
    }
  };


  const handleSubmit = async (e) => {
    e.preventDefault();

    try {
      // signup should throw on error or return a resolved promise on success
      await signup(email, password, displayName, thumbnail);
      // redirect after successful signup
      history.replace(redirectTo);
    } catch (err) {
      toast.error(getSignupErrorMessage(err), {
        position: "top-center",
        autoClose: 4000,
      });
    }
  };

  const getSignupErrorMessage = (err) => {
    const code = err?.code || err?.message || "";

    if (code.includes("auth/email-already-in-use")) {
      return "An account with this email already exists.";
    }

    if (code.includes("auth/weak-password")) {
      return "Password should be at least 6 characters.";
    }

    if (code.includes("auth/invalid-email")) {
      return "Please enter a valid email address.";
    }

    return "Signup failed. Please try again.";
  };

  return (
    <>
      <Button
        position="absolute"
        top="20px"
        left="20px"
        zIndex={10}
        size="sm"
        bg="whiteAlpha.800"
        backdropFilter="blur(6px)"
        color="black"
        borderRadius="full"
        px={4}
        onClick={() => history.push(backTarget(params.get("redirect")))}
        _hover={{ bg: "white" }}
      >
        ← Back
      </Button>
      <Stack minH={"100vh"} direction={{ base: "column", md: "row" }}>
        <Flex
          p={8}
          pt={{ base: "80px", md: "88px" }} // clear the Back button
          flex={1}
          align="center"
          justify="center"
        >
          <Stack spacing={4} w={"full"} maxW={"md"}>
            {/* Logo: centred on phones, left above the heading on desktop */}
            <Box
              as="a"
              href="/"
              display="block"
              alignSelf={{ base: "center", md: "flex-start" }}
              mt={{ base: -4, md: 0 }}
              ml={{ base: 0, md: -3 }}
              aria-label="GuestPOV home"
              sx={{ "& img": { height: { base: "96px", md: "84px" } } }}
            >
              <img src="/images/GuestPOV.svg" alt="GuestPOV" style={{ width: "auto", display: "block" }} />
            </Box>
            <Heading fontSize={"2xl"} textAlign={{ base: "center", md: "left" }}>
              Create your account
            </Heading>
            <Text paddingBottom="20px" color="gray.600" textAlign={{ base: "center", md: "left" }}>
              Already have an account?{" "}
              <Box as={NavLink} to={`/login?redirect=${encodeURIComponent(redirectTo)}`} color="#b8962e" fontWeight="semibold" _hover={{ textDecoration: "underline" }}>
                Sign in
              </Box>
            </Text>

            <form onSubmit={handleSubmit}>
              <Stack spacing={4}>
                <FormControl id="email">
                  <FormLabel>Email address</FormLabel>
                  <Input
                    required
                    type="email"
                    bg="gray.50"
                    border="1px solid"
                    borderColor="gray.200"
                    sx={{ borderRadius: "10px !important" }}
                    h="48px"
                    _focus={{ borderColor: "#b8962e", boxShadow: "0 0 0 1px #b8962e", bg: "white" }}
                    color="gray.800"
                    _placeholder={{ color: "gray.400" }}
                    onChange={(e) => setEmail(e.target.value)}
                    value={email}
                  />
                </FormControl>

                <FormControl id="password">
                  <FormLabel>Password</FormLabel>
                  <Input
                    required
                    type="password"
                    onChange={(e) => setPassword(e.target.value)}
                    value={password}
                    bg="gray.50"
                    border="1px solid"
                    borderColor="gray.200"
                    sx={{ borderRadius: "10px !important" }}
                    h="48px"
                    _focus={{ borderColor: "#b8962e", boxShadow: "0 0 0 1px #b8962e", bg: "white" }}
                    color="gray.800"
                    _placeholder={{ color: "gray.400" }}
                  />
                </FormControl>

                <FormControl id="displayName">
                  <FormLabel>Display Name</FormLabel>
                  <Input
                    required
                    type="text"
                    onChange={(e) => setDisplayName(e.target.value)}
                    value={displayName}
                    bg="gray.50"
                    border="1px solid"
                    borderColor="gray.200"
                    sx={{ borderRadius: "10px !important" }}
                    h="48px"
                    _focus={{ borderColor: "#b8962e", boxShadow: "0 0 0 1px #b8962e", bg: "white" }}
                    color="gray.800"
                    _placeholder={{ color: "gray.400" }}
                  />
                </FormControl>

                <Flex direction="column" align={{ base: "center", md: "flex-start" }} pt={2}>
                  <Avatar
                    width="96px"
                    height="96px"
                    size="xl"
                    border="4px solid #F3EBD3"
                    bg="gray.400"
                    src={avatarImg}
                    cursor="pointer"
                    onClick={handleClick}
                  >
                    <AvatarBadge
                      boxSize="32px"
                      borderColor="white"
                      bgColor="#b8962e"
                      color="white"
                    >
                      <IoAddCircleOutline size={20} />
                    </AvatarBadge>
                  </Avatar>
                  <Text as="span" m={0} mt={2} fontSize="sm" color="gray.500">
                    Profile photo (optional)
                  </Text>
                </Flex>

                <Input
                  type="file"
                  ref={hiddenFileInput}
                  onChange={handleFileChange}
                  style={{ display: "none" }}
                />

                <Button
                  type="submit"
                  fontFamily={"heading"}
                  mt={8}
                  w={"full"}
                  bgGradient="linear(to-r, #000, yellow.500)"
                  color={"white"}
                  _hover={{
                    bgGradient: "linear(to-r, #000, yellow.500)",
                    boxShadow: "xl",
                  }}
                  isLoading={isPending}
                >
                  {!isPending && "Continue >"}
                  {isPending && "Loading..."}
                </Button>
              </Stack>
            </form>
          </Stack>
        </Flex>

        <Flex
          flex={1}
          backgroundImage={`url(${background})`}
          backgroundSize="cover"
          backgroundPosition="center"
          p={8}
        >
          <Flex flexDirection="column">
            <Heading
              color="white"
              lineHeight={1.1}
              fontSize={{ base: "xl", lg: "2xl" }}
            >
              GUESTPOV
            </Heading>
            <Spacer />
            <VStack align="stretch" spacing={8}>
              <Heading
                color="white"
                lineHeight={1.1}
                fontSize={{
                  base: "xl",
                  sm: "2xl",
                  md: "3xl",
                  lg: "3xl",
                  "2xl": "4xl",
                }}
              >
                Share all the photos & videos taken by you and your guests on a
                LIVE Photo Wall.
              </Heading>
              <Text
                fontSize={{ base: "s", sm: "m", md: "l", lg: "xl", xl: "xl" }}
                color="white"
              >
                Create an account and discover the worlds' best photo sharing
                experience.
              </Text>

              <Stack direction={"row"} spacing={4} align={"center"}>
                <AvatarGroup>
                  {avatars.map((a) => (
                    <Avatar
                      key={a.name}
                      name={a.name}
                      src={a.url}
                      position={"relative"}
                      zIndex={2}
                      _before={{
                        content: '""',
                        width: "full",
                        height: "full",
                        rounded: "full",
                        transform: "scale(1.125)",
                        bgGradient: "linear(to-bl, #000, yellow.500)",
                        position: "absolute",
                        zIndex: -1,
                        top: 0,
                        left: 0,
                      }}
                    />
                  ))}
                </AvatarGroup>

                <Text
                  fontFamily={"heading"}
                  color="white"
                  fontSize={{ base: "4xl", md: "6xl" }}
                >
                  +
                </Text>

                <Flex
                  align={"center"}
                  justify={"center"}
                  fontFamily={"heading"}
                  fontSize={{ base: "sm", md: "lg" }}
                  bg={"gray.800"}
                  color={"white"}
                  rounded={"full"}
                  minWidth={useBreakpointValue({ base: "44px", md: "60px" })}
                  minHeight={useBreakpointValue({ base: "44px", md: "60px" })}
                  position={"relative"}
                  _before={{
                    content: '""',
                    width: "full",
                    height: "full",
                    rounded: "full",
                    transform: "scale(1.125)",
                    bgGradient: "linear(to-bl, orange.400,yellow.400)",
                    position: "absolute",
                    zIndex: -1,
                    top: 0,
                    left: 0,
                  }}
                >
                  YOU
                </Flex>
              </Stack>
            </VStack>
            <Spacer />
            <Box>
              <Text color="white">© {new Date().getFullYear()} GuestPOV. All rights reserved.</Text>
            </Box>
          </Flex>
        </Flex>
      </Stack>

      <ToastContainer />
    </>
  );
}
