// Host account: name, profile photo, email (read-only) and change password.
import React, { useEffect, useRef, useState } from "react";
import { useHistory } from "react-router-dom";
import firebase from "firebase/app";
import {
  Avatar,
  Box,
  Button,
  Divider,
  Flex,
  FormControl,
  FormHelperText,
  FormLabel,
  Heading,
  Input,
  InputGroup,
  InputRightElement,
  Stack,
  Text,
  useToast,
} from "@chakra-ui/react";
import { FiCamera } from "react-icons/fi";
import { projectAuth, projectFirestore, projectStorage } from "../firebase/config";
import { useAuthContext } from "../hooks/useAuthContext";
import { coverImageProblem } from "../utils/coverImage";
import { toWebImage } from "../utils/heic";

const card = {
  rounded: "lg",
  bg: "white",
  boxShadow: "lg",
  p: { base: 5, md: 8 },
  w: "full",
};

// Friendly text for the Firebase Auth errors this page can hit.
function authMessage(err) {
  const code = err?.code || "";
  if (code === "auth/wrong-password" || code === "auth/invalid-credential" ||
      code === "auth/invalid-login-credentials") {
    return "Your current password isn't right.";
  }
  if (code === "auth/weak-password") return "Choose a password of at least 6 characters.";
  if (code === "auth/too-many-requests") return "Too many attempts. Please wait a few minutes and try again.";
  if (code === "auth/network-request-failed") return "Couldn't connect. Check your connection and try again.";
  return "Something went wrong. Please try again.";
}

function PasswordInput({ value, onChange, autoComplete }) {
  const [show, setShow] = useState(false);
  return (
    <InputGroup>
      <Input
        type={show ? "text" : "password"}
        value={value}
        onChange={onChange}
        autoComplete={autoComplete}
        pr="64px"
      />
      <InputRightElement w="64px">
        <Button size="xs" variant="ghost" onClick={() => setShow(!show)}>
          {show ? "Hide" : "Show"}
        </Button>
      </InputRightElement>
    </InputGroup>
  );
}

export default function Profile() {
  const { user, dispatch } = useAuthContext();
  const history = useHistory();
  const toast = useToast();
  const fileInput = useRef(null);

  // Profile
  const [name, setName] = useState("");
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  // Email change: confirmed by a link sent to the new address.
  const [editingEmail, setEditingEmail] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [emailPassword, setEmailPassword] = useState("");
  const [emailError, setEmailError] = useState(null);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailSentTo, setEmailSentTo] = useState(null);

  // Password
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [passwordError, setPasswordError] = useState(null);
  const [savingPassword, setSavingPassword] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);

  useEffect(() => {
    if (user) setName(user.displayName || "");
  }, [user]);

  // Email/password accounts can change their password here.
  const hasPassword = !!user?.providerData?.some((p) => p.providerId === "password");

  // Refresh the signed-in user everywhere (navbar name and photo).
  const refreshUser = async () => {
    await projectAuth.currentUser.reload();
    dispatch({ type: "LOGIN", payload: projectAuth.currentUser });
  };

  const pickPhoto = async (e) => {
    let file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      file = await toWebImage(file); // iPhone HEIC -> JPEG
    } catch (convErr) {
      toast({ title: convErr.message, status: "error" });
      return;
    }
    const problem = coverImageProblem(file);
    if (problem) {
      toast({ title: problem, status: "error" });
      return;
    }
    setPhotoFile(file);
    setPhotoPreview(URL.createObjectURL(file));
    setRemovePhoto(false);
  };

  const saveProfile = async (e) => {
    e.preventDefault();
    const displayName = name.trim();
    if (!displayName) {
      toast({ title: "Please enter your name.", status: "warning" });
      return;
    }
    setSavingProfile(true);
    try {
      let photoURL = removePhoto ? null : user.photoURL || null;
      if (photoFile) {
        const safeName = `${Date.now()}_${photoFile.name.replace(/\s+/g, "_")}`;
        const snap = await projectStorage
          .ref(`thumbnails/${user.uid}/${safeName}`)
          .put(photoFile, { contentType: photoFile.type || "image/jpeg" });
        photoURL = await snap.ref.getDownloadURL();
      }
      await projectAuth.currentUser.updateProfile({ displayName, photoURL });
      await projectFirestore
        .collection("users")
        .doc(user.uid)
        .set({ displayName, photoURL }, { merge: true });
      await refreshUser();
      setPhotoFile(null);
      setPhotoPreview(null);
      setRemovePhoto(false);
      toast({ title: "Profile saved", status: "success", duration: 3000 });
    } catch (err) {
      console.error(err);
      toast({
        title: "Couldn't save your profile",
        description: "Please try again.",
        status: "error",
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const changePassword = async (e) => {
    e.preventDefault();
    setPasswordError(null);
    if (next.length < 6) {
      setPasswordError("Choose a new password of at least 6 characters.");
      return;
    }
    if (next !== confirm) {
      setPasswordError("The new passwords don't match.");
      return;
    }
    if (next === current) {
      setPasswordError("Your new password is the same as the current one.");
      return;
    }
    setSavingPassword(true);
    try {
      const credential = firebase.auth.EmailAuthProvider.credential(user.email, current);
      await projectAuth.currentUser.reauthenticateWithCredential(credential);
      await projectAuth.currentUser.updatePassword(next);
      setCurrent("");
      setNext("");
      setConfirm("");
      toast({
        title: "Password changed",
        description: "Use your new password next time you sign in.",
        status: "success",
        duration: 4000,
      });
    } catch (err) {
      setPasswordError(authMessage(err));
    } finally {
      setSavingPassword(false);
    }
  };

  const changeEmail = async () => {
    setEmailError(null);
    const email = newEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setEmailError("Enter a valid email address.");
      return;
    }
    if (email === (user.email || "").toLowerCase()) {
      setEmailError("That's already your email.");
      return;
    }
    setSendingEmail(true);
    try {
      const credential = firebase.auth.EmailAuthProvider.credential(user.email, emailPassword);
      await projectAuth.currentUser.reauthenticateWithCredential(credential);
      // The sign-in email only changes once the link in this email is opened.
      await projectAuth.currentUser.verifyBeforeUpdateEmail(email);
      setEmailSentTo(email);
      setEditingEmail(false);
      setNewEmail("");
      setEmailPassword("");
    } catch (err) {
      const code = err?.code || "";
      setEmailError(
        code === "auth/email-already-in-use"
          ? "Another account already uses that email."
          : code === "auth/invalid-email"
          ? "Enter a valid email address."
          : authMessage(err),
      );
    } finally {
      setSendingEmail(false);
    }
  };

  const sendReset = async () => {
    setSendingReset(true);
    try {
      await projectAuth.sendPasswordResetEmail(user.email);
      toast({
        title: "Reset email sent",
        description: `Check ${user.email} for a link to choose a new password.`,
        status: "success",
        duration: 6000,
      });
    } catch (err) {
      toast({ title: "Couldn't send the email", description: authMessage(err), status: "error" });
    } finally {
      setSendingReset(false);
    }
  };

  if (!user) return null;

  const profileChanged =
    !!photoFile || removePhoto || name.trim() !== (user.displayName || "");

  return (
    <Flex
      direction="column"
      align="center"
      minH="100vh"
      p={{ base: 3, md: 6 }}
      mt={{ base: 12, md: 20 }}
      gap={{ base: 4, md: 6 }}
    >
      {/* Profile */}
      <Box {...card} as="form" onSubmit={saveProfile}>
        <Heading fontSize="xl" mb={3}>
          Your profile
        </Heading>
        <Divider m={0} />
        <Stack spacing={5} mt={{ base: 4, md: 6 }}>
          <Flex align="center" gap={4}>
            <Box
              as="button"
              type="button"
              position="relative"
              onClick={() => fileInput.current.click()}
              aria-label="Change profile photo"
              rounded="full"
            >
              <Avatar
                size="xl"
                name={name || user.email}
                src={photoPreview || (removePhoto ? undefined : user.photoURL) || undefined}
                bg="#2a1433"
                color="white"
              />
              <Flex
                position="absolute"
                bottom={0}
                right={0}
                w="32px"
                h="32px"
                rounded="full"
                bg="yellow.400"
                color="white"
                align="center"
                justify="center"
                border="3px solid white"
              >
                <FiCamera size={14} />
              </Flex>
            </Box>
            <Box minW={0}>
              <Text as="span" m={0} display="block" fontWeight="600">
                Profile photo
              </Text>
              <Text as="span" m={0} display="block" fontSize="sm" color="gray.500">
                Tap the photo to change it.
              </Text>
              {(photoPreview || (user.photoURL && !removePhoto)) && (
                <Button
                  variant="link"
                  size="sm"
                  color="red.500"
                  fontWeight="500"
                  mt={1}
                  onClick={() => {
                    setPhotoFile(null);
                    setPhotoPreview(null);
                    setRemovePhoto(!!user.photoURL);
                  }}
                >
                  Remove photo
                </Button>
              )}
            </Box>
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              onChange={pickPhoto}
              style={{ display: "none" }}
            />
          </Flex>

          <FormControl>
            <FormLabel>Name</FormLabel>
            <Input
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              color="gray.800"
            />
          </FormControl>

          <FormControl>
            <FormLabel>Email</FormLabel>
            <Input value={user.email || ""} isReadOnly bg="gray.50" color="gray.600" />
            {emailSentTo && (
              <FormHelperText color="green.600">
                We've sent a link to {emailSentTo}. Your sign-in email changes
                once you open it (check spam too).
              </FormHelperText>
            )}
            {hasPassword && !editingEmail && (
              <Button
                variant="link"
                size="sm"
                color="blue.500"
                fontWeight="500"
                mt={2}
                onClick={() => {
                  setEditingEmail(true);
                  setEmailError(null);
                }}
              >
                Change email
              </Button>
            )}
          </FormControl>

          {editingEmail && (
            <Stack spacing={3} p={4} bg="gray.50" rounded="lg">
              <FormControl>
                <FormLabel fontSize="sm">New email</FormLabel>
                <Input
                  type="email"
                  bg="white"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  autoComplete="email"
                />
              </FormControl>
              <FormControl>
                <FormLabel fontSize="sm">Your password</FormLabel>
                <PasswordInput
                  value={emailPassword}
                  onChange={(e) => setEmailPassword(e.target.value)}
                  autoComplete="current-password"
                />
                <FormHelperText>
                  We'll email a link to the new address. Your sign-in email
                  changes once you open it.
                </FormHelperText>
              </FormControl>
              {emailError && (
                <Text as="span" m={0} color="red.500" fontSize="sm">
                  {emailError}
                </Text>
              )}
              <Stack direction={{ base: "column", md: "row" }} spacing={2}>
                <Button
                  colorScheme="yellow"
                  onClick={changeEmail}
                  isLoading={sendingEmail}
                  loadingText="Sending..."
                  isDisabled={!newEmail.trim() || !emailPassword}
                >
                  Send confirmation link
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => setEditingEmail(false)}
                  isDisabled={sendingEmail}
                >
                  Cancel
                </Button>
              </Stack>
            </Stack>
          )}

          <Button
            type="submit"
            w={{ base: "full", md: "auto" }}
            alignSelf={{ md: "flex-start" }}
            bg="yellow.400"
            color="white"
            _hover={{ bg: "yellow.500" }}
            isLoading={savingProfile}
            loadingText="Saving..."
            isDisabled={!profileChanged}
          >
            Save profile
          </Button>
        </Stack>
      </Box>

      {/* Password */}
      <Box {...card} as="form" onSubmit={changePassword}>
        <Heading fontSize="xl" mb={3}>
          Change password
        </Heading>
        <Divider m={0} />
        {hasPassword ? (
          <Stack spacing={5} mt={{ base: 4, md: 6 }}>
            <FormControl>
              <FormLabel>Current password</FormLabel>
              <PasswordInput
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
                autoComplete="current-password"
              />
            </FormControl>
            <FormControl>
              <FormLabel>New password</FormLabel>
              <PasswordInput
                value={next}
                onChange={(e) => setNext(e.target.value)}
                autoComplete="new-password"
              />
              <FormHelperText>At least 6 characters.</FormHelperText>
            </FormControl>
            <FormControl>
              <FormLabel>Confirm new password</FormLabel>
              <PasswordInput
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
              />
            </FormControl>
            {passwordError && (
              <Text as="span" m={0} color="red.500" fontSize="sm">
                {passwordError}
              </Text>
            )}
            <Stack direction={{ base: "column", md: "row" }} spacing={3} align={{ md: "center" }}>
              <Button
                type="submit"
                w={{ base: "full", md: "auto" }}
                bg="yellow.400"
                color="white"
                _hover={{ bg: "yellow.500" }}
                isLoading={savingPassword}
                loadingText="Changing..."
                isDisabled={!current || !next || !confirm}
              >
                Change password
              </Button>
              <Button
                variant="link"
                color="blue.500"
                fontWeight="500"
                fontSize="sm"
                py={2}
                onClick={sendReset}
                isLoading={sendingReset}
                whiteSpace="normal"
                textAlign={{ base: "center", md: "left" }}
              >
                Forgot your current password? Email me a reset link
              </Button>
            </Stack>
          </Stack>
        ) : (
          <Text as="span" m={0} mt={4} display="block" color="gray.600">
            You sign in with Google or Facebook, so there's no GuestPOV password
            to change.
          </Text>
        )}
      </Box>

      <Button variant="ghost" onClick={() => history.push("/admin/dashboard")}>
        Back to dashboard
      </Button>
    </Flex>
  );
}
