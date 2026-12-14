// src/pages/Login.jsx
import { backTarget } from "../utils/backTarget";
import React, { useEffect, useState } from "react";
import {
  Box,
  Flex,
  Stack,
  Heading,
  Text,
  Input,
  Button,
  Avatar,
  AvatarGroup,
  useBreakpointValue,
  VStack,
  Spacer,
  Link,
  FormControl,
  FormLabel,
  Checkbox,
  Alert,
  AlertIcon,
  useToast,
  Spinner,
} from "@chakra-ui/react";


import firebase from "firebase/app"; // ✅ ADD
import "firebase/firestore";  

import { useLocation, useHistory, NavLink } from "react-router-dom";
import background from "../assets/party_slide2.jpeg";
import { useLogin } from "../hooks/useLogin";

import { ToastContainer } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const {
    login,
    Googlelogin,
    Facebooklogin,
    resetPassword,
    isPending,
    resetPending,
    error,
    remember,
    setRemember,
    rememberedEmail,
    updateRemember,
  } = useLogin();

  const toast = useToast();
  const location = useLocation();
  const history = useHistory();

  // Extract redirect path if exists: /login?redirect=/pricing
  const params = new URLSearchParams(location.search);
const rawRedirect = params.get("redirect");

const redirectTo = rawRedirect?.startsWith("/admin") ? rawRedirect : "/pricing";

  useEffect(() => {
    if (rememberedEmail) setEmail(rememberedEmail);
  }, [rememberedEmail]);

// const handleSubmit = async (e) => {
//   e.preventDefault();

//   updateRemember(email);

//   try {
//     const userCredential = await login(email, password);
//     const uid = userCredential?.user?.uid;

//     // 🔹 Fetch user doc
//     const userSnap = await firebase
//       .firestore()
//       .collection("users")
//       .doc(uid)
//       .get();

//     const userData = userSnap.exists ? userSnap.data() : null;

//     // 🔹 Determine plan status
//     const hasPlan =
//       userData?.subscriptionStatus === "active" ||
//       userData?.packageActive === true ||
//       userData?.planId;

//     // 🔹 Redirect logic
//     if (!hasPlan) {
//       history.replace("/pricing");
//     } else {
//       history.replace(redirectTo);
//     }
//   } catch (err) {
//     toast({
//       title: "Login failed",
//       description: getAuthErrorMessage(err),
//       status: "error",
//       duration: 4000,
//       isClosable: true,
//       position: "top-center",
//     });
//   }

// };
const handleSubmit = async (e) => {
  e.preventDefault();
  updateRemember(email);

  try {
    await login(email, password);

    // ✅ ALWAYS redirect to intended page
    // Guards will handle plan / role / access
    history.replace(redirectTo);
  } catch (err) {
    toast({
      title: "Login failed",
      description: getAuthErrorMessage(err),
      status: "error",
      duration: 4000,
      isClosable: true,
      position: "top-center",
    });
  }
};

  const handleForgotPassword = async () => {
    if (!email) {
      toast({
        title: "Enter your email",
        description: "Type your email address above, then tap Forgot password again.",
        status: "warning",
        duration: 4000,
        isClosable: true,
      });
      return;
    }

    try {
      await resetPassword(email);
      toast({
        title: "Check your email",
        description: `If there's an account for ${email}, we've sent it a link to choose a new password. It can take a few minutes, and may land in spam.`,
        status: "success",
        duration: 8000,
        isClosable: true,
      });
    } catch (err) {
      const code = err?.code || "";
      toast({
        title: "Couldn't send the reset email",
        description:
          code === "auth/invalid-email"
            ? "That email address doesn't look right."
            : code === "auth/user-not-found"
            ? "No account found with this email."
            : code === "auth/too-many-requests"
            ? "Too many attempts. Please wait a few minutes and try again."
            : "Please check the email address and try again.",
        status: "error",
        duration: 6000,
        isClosable: true,
      });
    }
  };

  const avatars = [
    { name: "Ryan Florence", url: "https://bit.ly/ryan-florence" },
    { name: "Segun Adebayo", url: "https://bit.ly/sage-adebayo" },
    { name: "Kent Dodds", url: "https://bit.ly/kent-c-dodds" },
    { name: "Prosper Otemuyiwa", url: "https://bit.ly/prosper-baba" },
    { name: "Christian Nwamba", url: "https://bit.ly/code-beast" },
  ];
const getAuthErrorMessage = (err) => {
  const code = err?.code || err?.message || "";

  if (code.includes("auth/user-not-found")) {
    return "No account found with this email.";
  }

  if (code.includes("auth/wrong-password")) {
    return "Incorrect password. Please try again.";
  }

  if (code.includes("auth/invalid-credential")) {
    return "Invalid email or password.";
  }

  if (code.includes("auth/too-many-requests")) {
    return "Too many attempts. Please try again later.";
  }

  return "Unable to login. Please try again.";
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
        onClick={() => history.push(backTarget(rawRedirect))}
        _hover={{ bg: "white" }}
      >
        ← Back
      </Button>

      <Stack minH="100vh" direction={{ base: "column", md: "row" }}>
        {/* LEFT SIDE: FORM */}
        <Flex
          p={8}
          pt={{ base: "80px", md: "88px" }} // clear the Back button
          flex={1}
          align="center"
          justify="center"
        >
          <Stack spacing={4} w="full" maxW="md">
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
            <Heading fontSize="2xl" textAlign={{ base: "center", md: "left" }}>
              Sign in to your account
            </Heading>
            <Text pb="20px" color="gray.600" textAlign={{ base: "center", md: "left" }}>
              Don't have an account?{" "}
              <Box as={NavLink} to={`/signup?redirect=${redirectTo}`} color="#b8962e" fontWeight="semibold" _hover={{ textDecoration: "underline" }}>
                Sign up
              </Box>
            </Text>

            <form onSubmit={handleSubmit}>
              <Stack spacing={4}>
                <FormControl>
                  <FormLabel>Email address</FormLabel>
                  <Input
                    required
                    type="email"
                    placeholder="Email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    bg="gray.50"
                    border="1px solid"
                    borderColor="gray.200"
                    sx={{ borderRadius: "10px !important" }}
                    h="48px"
                    _focus={{ borderColor: "#b8962e", boxShadow: "0 0 0 1px #b8962e", bg: "white" }}
                  />
                </FormControl>

                <FormControl>
                  <FormLabel>Password</FormLabel>
                  <Input
                    required
                    type="password"
                    placeholder="Password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    bg="gray.50"
                    border="1px solid"
                    borderColor="gray.200"
                    sx={{ borderRadius: "10px !important" }}
                    h="48px"
                    _focus={{ borderColor: "#b8962e", boxShadow: "0 0 0 1px #b8962e", bg: "white" }}
                  />
                </FormControl>

                <Stack
                  direction={{ base: "column", sm: "row" }}
                  align="start"
                  justify="space-between"
                >
                  <Checkbox
                    isChecked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                  >
                    Remember me
                  </Checkbox>

                  <Link
                    color="blue.500"
                    onClick={handleForgotPassword}
                    cursor={resetPending ? "not-allowed" : "pointer"}
                  >
                    {resetPending ? (
                      <span>
                        <Spinner size="xs" mr={2} /> Sending...
                      </span>
                    ) : (
                      "Forgot password?"
                    )}
                  </Link>
                </Stack>

                {/* LOGIN BUTTON */}
                <Button
                  type="submit"
                  mt={6}
                  w="full"
                  bg="black"
                  color="white"
                  borderRadius="full"
                  isLoading={isPending}
                  _hover={{
                    bg: "black",
                    color: "white",
                    boxShadow: "lg",
                  }}
                >
                  Continue &gt;
                </Button>

                {/* GOOGLE LOGIN */}
                {/* <Button
                  w="full"
                  variant="outline"
                  onClick={async () => {
                    await Googlelogin();
                    history.replace(redirectTo);
                  }}
                >
                  Continue with Google
                </Button> */}

                {/* FACEBOOK LOGIN */}
                {/* <Button
                  w="full"
                  variant="outline"
                  onClick={async () => {
                    await Facebooklogin();
                    history.replace(redirectTo);
                  }}
                >
                  Continue with Facebook
                </Button> */}
              </Stack>
            </form>
          </Stack>
        </Flex>

        {/* RIGHT SIDE: IMAGE + TEXT */}
        <Flex
          flex={1}
          backgroundImage={`url(${background})`}
          backgroundSize="cover"
          backgroundPosition="center"
          p={8}
        >
          <Flex direction="column">
            <Heading color="white">GUESTPOV</Heading>
            <Spacer />
            <VStack align="stretch" spacing={8}>
              <Heading color="white" fontSize={{ base: "2xl", md: "3xl" }}>
                Share all the photos & videos taken by you and your guests on a
                LIVE Photo Wall.
              </Heading>
              <Text color="white">
                Create an account and discover the world’s best event photo
                sharing experience.
              </Text>

              <Stack direction="row" spacing={4} align="center">
                <AvatarGroup>
                  {avatars.map((a) => (
                    <Avatar
                      key={a.name}
                      name={a.name}
                      src={a.url}
                      position="relative"
                      zIndex={2}
                    />
                  ))}
                </AvatarGroup>
                <Text fontSize="4xl" color="white">
                  +
                </Text>
                <Flex
                  align="center"
                  justify="center"
                  bg="gray.800"
                  color="white"
                  rounded="full"
                  w="60px"
                  h="60px"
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
