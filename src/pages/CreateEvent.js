import React from "react";
import { useEventAllowance } from "../hooks/useEventAllowance";
import { coverImageProblem, coverUploadErrorMessage } from "../utils/coverImage";
import { toWebImage } from "../utils/heic";
import { useState, useRef } from "react";

import { useHistory } from "react-router-dom";
import { projectStorage, projectFunctions } from "../firebase/config";
import { useEvent } from "../hooks/useEvent";
import { useAuthContext } from "../hooks/useAuthContext";
import {
  Flex,
  FormControl,
  FormLabel,
  Input,
  Stack,
  Heading,
  Text,
  Link,
  Box,
  Checkbox,
  Button,
  SimpleGrid,
  HStack,
  Textarea,
  Switch,
  Alert,
  AlertIcon,
  Divider,
  useToast,
} from "@chakra-ui/react";
import { FiImage } from "react-icons/fi";

import GetPackageInfo from "../components/GetPackageInfo";
//import { v4 as uuidv4 } from "uuid";
import { FaArrowUp, FaEdit } from "react-icons/fa";
import { Select } from "@chakra-ui/react";

const CreateEvent = () => {
  const { user } = useAuthContext();
  const { changeEvent } = useEvent();
  const history = useHistory();
  const toast = useToast();

  // 🔹 How many events the package allows / has used (read from Firestore;
  // the createEvent function enforces it on submit)
  const allowance = useEventAllowance(user?.uid);
  const loadingCheck = !!user?.uid && allowance === null;
  const [error, setError] = useState(null);
  const [isPending, setIsPending] = useState(false);
  // 🔹 Form fields
  const [eventName, setEventName] = useState("");
  const [category, setCategory] = useState("");
  const [customCategory, setCustomCategory] = useState("");
  const [dateOfEvent, setDateOfEvent] = useState("");
  const [eventPageHeader, setEventPageHeader] = useState("");
  const [featureImage, setFeatureImage] = useState("");
  const [location, setLocation] = useState("");
  const [noOfGuests, setNoOfGuests] = useState("");
  const [shareGuestbook, setShareGuestbook] = useState(true);
  const [sharePictures, setSharePictures] = useState(true);
  const [welcomeMessage, setWelcomeMessage] = useState("");
  const [thumbnail, setThumbnail] = useState(null);
  const [thumbnailError, setThumbnailError] = useState(null);
  const [avatarImg, setAvatarImg] = useState(null);

  const [siteCloses, setSiteCloses] = useState("");
  const [status, setStatus] = useState("Live");

  const [successMessage, setSuccessMessage] = useState(null);

  let start = new Date();
  let end = new Date(start);
  end.setMonth(end.getMonth() + 12);

  // Event options (flat list as requested)
  const EVENT_TYPE_OPTIONS = [
    "Wedding",
    "Corporate",
    "Launch",
    "Birthday",
    "Private Party",
    "Other",
  ];

  const limitReached = allowance && !allowance.canCreate;
  const creatingAlbum = allowance && allowance.used > 0;

  // ✅ Handle Event Creation
  const handleSubmit = async (e) => {
    if (!user) {
      setError("User not logged in.");
      return;
    }
    e.preventDefault();
    setIsPending(true);
    setError(null);

    // Use the selected category; if "Other", require customCategory
    const finalCategory =
      category === "Other" ? customCategory.trim() : category;

    if (!eventName || !eventPageHeader || !welcomeMessage || !dateOfEvent) {
      setError("Please fill in all required fields.");
      setIsPending(false);
      return;
    }
    if (category === "Other" && !customCategory.trim()) {
      setError("Please enter a custom event type.");
      setIsPending(false);
      return;
    }
    if (!thumbnail) {
      setError("Please select an event image.");
      setIsPending(false);
      return;
    }

    try {
      if (thumbnail) {
        // keep using user.uid folder (matches rules)
        const safeName = `${Date.now()}_${thumbnail.name.replace(/\s+/g, "_")}`;
        const uploadPath = `featureImages/${user.uid}/${safeName}`;
        const metadata = {
          contentType: thumbnail.type || "image/jpeg",
          customMetadata: { userId: user.uid },
        };

        const img = await projectStorage
          .ref(uploadPath)
          .put(thumbnail, metadata);
        const imageURL = await img.ref.getDownloadURL();

        // ✅ The server checks the package's event limit and creates the
        // event (functions/events.js createEvent); owner, plan and dates are
        // set there.
        const { data: created } = await projectFunctions.httpsCallable(
          "createEvent"
        )({
          category: finalCategory,
          dateOfEvent,
          eventName,
          eventPageHeader,
          featureImage: imageURL,
          location,
          shareGuestbook,
          sharePictures,
          welcomeMessage,
        });
        changeEvent(created.eventId); // open the new event on the dashboard
        setIsPending(false);
        // setEventExists(true);
        // setEventData({ id: response.id, ...event });

        setError(null);
        // 🔹 Show success toast
        toast({
          title: created.isMainGallery ? "Event Created" : "Album Created",
          description: created.isMainGallery
            ? "Your event has been successfully created."
            : `Album created (${created.used} of ${created.allowed} events used).`,
          status: "success",
          duration: 3000,
          isClosable: true,
        });
          
          history.push("/admin/dashboard");
        
      } else {
        setError("Please select an event image.");
        setIsPending(false);
      }
    } catch (err) {
      setIsPending(false);
      setError(
        err?.code?.startsWith("storage/") ? coverUploadErrorMessage(err) : err.message,
      );
    }
  };

  // Create a reference to the hidden file input element
  const hiddenFileInput = useRef(null);

  // Programatically click the hidden file input element
  // when the Button component is clicked
  const handleClick = (event) => {
    hiddenFileInput.current.click();
  };

  // Call a function (passed as a prop from the parent component)
  // to handle the user-selected file
  const handleFileChange = async (e) => {
    setThumbnail(null);
    let selected = e.target.files[0];
    console.log(selected);

    if (!selected) {
      setThumbnailError("Please select a file");
      return;
    }
    // iPhone HEIC photos become JPEGs, which every browser can show.
    try {
      selected = await toWebImage(selected);
    } catch (convErr) {
      setThumbnailError(convErr.message);
      e.target.value = "";
      return;
    }
    const problem = coverImageProblem(selected);
    if (problem) {
      setThumbnailError(problem);
      e.target.value = "";
      return;
    }

    try {
      console.log("selected", selected);

      setAvatarImg(URL.createObjectURL(selected));
      setThumbnailError(null);
      setThumbnail(selected);
      setFeatureImage(selected);
      console.log("thumbnail updated");
    } catch (err) {
      setThumbnailError(err);
      return;
    }
  };

  return (
    <Flex direction="column" align="center" minH="100vh" p={{ base: 3, md: 6 }} mt={{ base: 12, md: 20 }}>
      <Box rounded="lg" bg="white" boxShadow="lg" p={{ base: 5, md: 8 }} width="full">
        <Stack spacing={0}>
          <Heading fontSize={"xl"} mb={3} pb={0}>
            Create Event
          </Heading>
          <Divider m={0} />

          <Stack spacing={4} mt={{ base: 4, md: 6 }}>
            {successMessage && (
              <Alert status="success" mt={4}>
                <AlertIcon />
                {successMessage}
              </Alert>
            )}
            {thumbnailError && (
              <Alert status="error">
                <AlertIcon />
                {thumbnailError}
              </Alert>
            )}
            {error && (
              <Alert status="error">
                <AlertIcon />
                {error}
              </Alert>
            )}
            {loadingCheck ? (
              <Alert status="info" rounded="lg" boxShadow="md">
                <AlertIcon />
                Checking your plan...
              </Alert>
            ) : limitReached ? (
              <Box
                p={{ base: 4, md: 6 }}
                bg="yellow.50"
                border="1px solid"
                borderColor="yellow.300"
                rounded="lg"
                boxShadow="md"
                textAlign="center"
              >
                <Heading size="md" color="yellow.800">
                  {allowance.allowed === 0
                    ? "Choose a plan to create your event"
                    : "You've used all the events in your plan"}
                </Heading>
                <Text fontSize="md" mt={2}>
                  {allowance.allowed === 0
                    ? "Pick a package (or the free demo) on the pricing page first."
                    : `Your ${allowance.planName || "current"} plan includes ${allowance.allowed} event${
                        allowance.allowed === 1 ? "" : "s"
                      } (Main Gallery${
                        allowance.allowed > 1 ? ` + ${allowance.allowed - 1} albums` : ""
                      }), and you have ${allowance.used}. Delete an upcoming one you no longer need to free up a place (events that have already taken place can't be deleted).`}
                </Text>
                {allowance.events?.length > 0 && (
                  <Stack mt={4} spacing={2} align="center">
                    {allowance.events.map((ev) => (
                      <HStack
                        key={ev.id}
                        spacing={3}
                        w="full"
                        maxW="340px"
                        justify="space-between"
                      >
                        <Text as="span" m={0} fontWeight="600" textAlign="left">
                          {ev.eventName || "Untitled"}
                          {ev.isMainGallery ? " (Main Gallery)" : ""}
                        </Text>
                        <Button
                          size="sm"
                          colorScheme="blue"
                          leftIcon={<FaEdit />}
                          onClick={() => history.push(`/admin/edit-event/${ev.id}`)}
                        >
                          Edit
                        </Button>
                      </HStack>
                    ))}
                  </Stack>
                )}
                <Stack
                  mt={5}
                  direction={{ base: "column", sm: "row" }}
                  justify="center"
                  align="center"
                  spacing={{ base: 2, sm: 4 }}
                >
                  <Button
                    colorScheme="yellow"
                    onClick={() =>
                      history.push("/pricing", { allowUpgrade: true })
                    }
                  >
                    {allowance.allowed === 0 ? "See plans" : "Upgrade for more albums"}
                  </Button>
                  <Button variant="ghost" onClick={() => history.push("/admin/dashboard")}>
                    Go to dashboard
                  </Button>
                </Stack>
              </Box>
            ) : (
              <form onSubmit={handleSubmit}>
                {allowance && (
                  <Alert status="info" rounded="md" mb={{ base: 4, md: 6 }}>
                    <AlertIcon />
                    {creatingAlbum
                      ? `You're creating an album: event ${allowance.used + 1} of ${allowance.allowed} on your ${allowance.planName || ""} plan.`
                      : allowance.allowed > 1
                        ? `This will be your Main Gallery. Your ${allowance.planName || ""} plan also includes ${allowance.allowed - 1} album${allowance.allowed - 1 === 1 ? "" : "s"}.`
                        : "This will be your event's Main Gallery."}
                  </Alert>
                )}
                <SimpleGrid columns={{ sm: 1, md: 2 }} spacing={{ base: 5, md: 10 }}>
                  <Box>
                    <FormControl id="Name">
                      <FormLabel>Event Name</FormLabel>
                      <Input
                        type="text"
                        required
                        onChange={(e) => setEventName(e.target.value)}
                        value={eventName}
                      />
                    </FormControl>
                  </Box>
                  <Box>
                    <FormControl id="Header">
                      <FormLabel> Page Header</FormLabel>
                      <Input
                        type="text"
                        required
                        onChange={(e) => setEventPageHeader(e.target.value)}
                        value={eventPageHeader}
                      />
                    </FormControl>
                  </Box>

                  <Box>
                    <FormControl id="Welcome-Message">
                      <FormLabel>Welcome Message</FormLabel>
                      <Textarea
                        required
                        onChange={(e) => setWelcomeMessage(e.target.value)}
                        value={welcomeMessage}
                      />
                    </FormControl>
                  </Box>
                  <Box>
                    <FormControl id="Feature-Image">
                      <FormLabel>Cover Picture</FormLabel>
                      {/* The whole box opens the picker and shows the
                          chosen picture. */}
                      <Box
                        as="button"
                        type="button"
                        onClick={handleClick}
                        w="full"
                        maxW="360px"
                        h="160px"
                        rounded="lg"
                        border="2px dashed"
                        borderColor={avatarImg ? "transparent" : "gray.300"}
                        bg="gray.50"
                        backgroundImage={avatarImg ? `url(${avatarImg})` : undefined}
                        backgroundSize="cover"
                        backgroundPosition="center"
                        display="flex"
                        flexDirection="column"
                        alignItems="center"
                        justifyContent={avatarImg ? "flex-end" : "center"}
                        p={3}
                        color="gray.500"
                        _hover={{ borderColor: "yellow.400" }}
                      >
                        {avatarImg ? (
                          <Text
                            as="span"
                            m={0}
                            alignSelf="flex-end"
                            bg="blackAlpha.700"
                            color="white"
                            fontSize="sm"
                            fontWeight="600"
                            px={3}
                            py={1}
                            rounded="full"
                          >
                            Change picture
                          </Text>
                        ) : (
                          <>
                            <FiImage size={30} />
                            <Text as="span" m={0} mt={2} fontSize="sm" fontWeight="600" color="gray.600">
                              Choose a cover picture
                            </Text>
                            <Text as="span" m={0} fontSize="xs">
                              Shown at the top of your event page
                            </Text>
                          </>
                        )}
                      </Box>
                      {thumbnailError && (
                        <Text as="span" m={0} mt={2} display="block" fontSize="sm" color="red.500">
                          {thumbnailError}
                        </Text>
                      )}
                      <Input
                        type="file"
                        accept="image/*"
                        ref={hiddenFileInput}
                        onChange={handleFileChange}
                        style={{ display: "none" }}
                      />
                    </FormControl>
                  </Box>
                  <Box>
                    <FormControl id="Category">
                      <FormLabel>Event Type</FormLabel>
                      <Select
                        size="md"
                        sx={{
                          textAlign: "left",
                          display: "flex",
                          alignItems: "center",
                          height: "40px",
                          padding: "8px",
                        }}
                        placeholder="Select Event Type"
                        onChange={(e) => {
                          const value = e.target.value;
                          setCategory(value);
                          if (value !== "Other") setCustomCategory("");
                        }}
                        value={category}
                        required
                      >
                        {EVENT_TYPE_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </Select>

                      {/* Show input field if "Other" is selected */}
                      {category === "Other" && (
                        <Input
                          mt={2}
                          color={"black"}
                          placeholder="Enter custom event type"
                          value={customCategory}
                          onChange={(e) => setCustomCategory(e.target.value)}
                        />
                      )}
                    </FormControl>
                  </Box>
                  <Box>
                    <FormControl id="Date-of-Event">
                      <FormLabel>Date of Event</FormLabel>
                      <Input
                        type="date"
                        required
                        min={new Date().toISOString().split("T")[0]}
                        onChange={(e) => setDateOfEvent(e.target.value)}
                        value={dateOfEvent}
                      />
                    </FormControl>
                  </Box>

                  <Box>
                    <FormControl id="Location">
                      <FormLabel>Location</FormLabel>
                      <Input
                        type="text"
                        onChange={(e) => setLocation(e.target.value)}
                        value={location}
                      />
                    </FormControl>
                  </Box>
                </SimpleGrid>
                <br></br>
                {/* Repeat the problem next to Save: on phones the top of the
                    form is out of view when Save is pressed. */}
                {error && (
                  <Alert status="error" rounded="lg" mb={3}>
                    <AlertIcon />
                    {error}
                  </Alert>
                )}
                <Button
                  type="submit"
                  w={{ base: "full", md: "auto" }}
                  bg={"yellow.400"}
                  color={"white"}
                  _hover={{
                    bg: "yellow.500",
                  }}
                >
                  {!isPending && "Save Event"}
                  {isPending && "Creating Event..."}
                </Button>
              </form>
            )}
          </Stack>
        </Stack>
      </Box>
    </Flex>
  );
};
export default CreateEvent;
