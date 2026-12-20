// src/pages/EditEvent.js
import { coverImageProblem, coverUploadErrorMessage } from "../utils/coverImage";
import { toWebImage } from "../utils/heic";
import { eventHappened } from "../utils/eventWindow";
import React, { useEffect, useState, useRef } from "react";
import { useParams, useHistory } from "react-router-dom";
import {
  projectFirestore,
  projectStorage,
  timestamp,
} from "../firebase/config";
import {
  Flex,
  FormControl,
  FormLabel,
  Input,
  Stack,
  Heading,
  Text,
  Box,
  Button,
  SimpleGrid,
  Textarea,
  Alert,
  AlertIcon,
  Divider,
  Spinner,
  useToast,
} from "@chakra-ui/react";
import { FiImage } from "react-icons/fi";
import { Select, Switch } from "@chakra-ui/react";
import { useFirestore } from "../hooks/useFirestore";
import { useDocument } from "../hooks/useDocument";
import { useAuthContext } from "../hooks/useAuthContext";

// Same list as Create Event.
const EVENT_TYPES = [
  "Wedding",
  "Corporate",
  "Launch",
  "Birthday",
  "Private Party",
  "Other",
];

const EditEvent = () => {
  const { id } = useParams(); // Get event ID from URL
  const history = useHistory();
  const { updateDocument } = useFirestore("events");
  const { document: event, error } = useDocument("events", id);
  const { user } = useAuthContext(); // ensure we have the logged-in user
  const toast = useToast();

  const [thumbnail, setThumbnail] = useState(null);
  const [avatarImg, setAvatarImg] = useState(null);
  const [errorMessage, setErrorMessage] = useState(null);
  const [successMessage, setSuccessMessage] = useState(null);
  const [isPending, setIsPending] = useState(false);

  // Form fields
  const [eventName, setEventName] = useState("");
  const [eventPageHeader, setEventPageHeader] = useState("");
  const [welcomeMessage, setWelcomeMessage] = useState("");
  const [featureImage, setFeatureImage] = useState("");
  const [category, setCategory] = useState("");
  const [customCategory, setCustomCategory] = useState("");
  const [dateOfEvent, setDateOfEvent] = useState("");
  const [location, setLocation] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);

  useEffect(() => {
    if (event) {
      setEventName(event.eventName || "");
      setEventPageHeader(event.eventPageHeader || "");
      setWelcomeMessage(event.welcomeMessage || "");
      setFeatureImage(event.featureImage || "");
      // A type not in the list (typed in under "Other") shows as Other
      // with the text filled in, instead of looking like "Wedding".
      const saved = (event.category || "").trim();
      if (saved && !EVENT_TYPES.includes(saved)) {
        setCategory("Other");
        setCustomCategory(saved === "Other" || saved === "other" ? "" : saved);
      } else {
        setCategory(saved);
        setCustomCategory("");
      }
      setDateOfEvent(
        event.dateOfEvent
          ? event.dateOfEvent.toDate().toISOString().split("T")[0]
          : ""
      );
      setLocation(event.location || "");
      setIsPrivate(event.isPublic === false);
      setAvatarImg(event.featureImage || null);
    }
  }, [event]);


  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsPending(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      if (!user) {
        throw new Error("You must be logged in to update the event.");
      }

      let imageURL = featureImage; // default to existing URL

      // If a new thumbnail is selected, upload it with improved handling
      if (thumbnail) {
        try {
          // make filename unique to avoid overwrites
          const safeName = `${Date.now()}_${thumbnail.name.replace(
            /\s+/g,
            "_"
          )}`;

          // upload path uses user.uid so it matches your storage rules
          const uploadPath = `featureImages/${user.uid}/${safeName}`;

          // metadata: contentType + customMetadata.userId (optional but useful)
          const metadata = {
            contentType: thumbnail.type || "image/jpeg",
            customMetadata: { userId: user.uid },
          };

          const snapshot = await projectStorage
            .ref(uploadPath)
            .put(thumbnail, metadata);

          if (!snapshot || !snapshot.ref) {
            throw new Error("Upload failed: no snapshot returned.");
          }

          imageURL = await snapshot.ref.getDownloadURL();
        } catch (uploadErr) {
          console.error("Image upload failed:", uploadErr);
          throw new Error(coverUploadErrorMessage(uploadErr));
        }
      }

      const updates = {
        eventName,
        eventPageHeader,
        welcomeMessage,
        featureImage: imageURL,
        category:
          category === "Other" ? customCategory.trim() || "Other" : category,
        // The date is fixed once the event has taken place (firestore.rules).
        ...(eventHappened(event)
          ? {}
          : { dateOfEvent: timestamp.fromDate(new Date(dateOfEvent)) }),
        location,
        isPublic: !isPrivate,
      };

      // updateDocument returns null instead of throwing when it fails.
      const saved = await updateDocument(id, updates);
      if (!saved) throw new Error("Couldn't save your changes. Please try again.");

      setSuccessMessage(null);
      toast({ title: "Event updated", status: "success", duration: 3000 });
      history.push("/admin/dashboard");
    } catch (err) {
      console.error(err);
      setErrorMessage(err.message || "Failed to update event.");
    } finally {
      setIsPending(false);
    }
  };

  const hiddenFileInput = useRef(null);
  const handleFileChange = async (e) => {
    let selected = e.target.files[0];
    if (!selected) return;
    // iPhone HEIC photos become JPEGs, which every browser can show.
    try {
      selected = await toWebImage(selected);
    } catch (convErr) {
      setErrorMessage(convErr.message);
      e.target.value = "";
      return;
    }
    const problem = coverImageProblem(selected);
    if (problem) {
      setErrorMessage(problem);
      e.target.value = "";
      return;
    }
    setErrorMessage(null);
    setThumbnail(selected);
    setAvatarImg(URL.createObjectURL(selected));
  };

  if (!event) {
    return (
      <Flex minH="80vh" align="center" justify="center" direction="column" gap={3} px={6}>
        {error ? (
          <>
            <Text as="span" m={0} textAlign="center">
              We couldn't open this event. It may have been deleted.
            </Text>
            <Button onClick={() => history.push("/admin/dashboard")}>
              Go to dashboard
            </Button>
          </>
        ) : (
          <Spinner color="yellow.500" />
        )}
      </Flex>
    );
  }

  // Today, or the saved date if it's already past, so an event that has
  // happened can still be edited.
  const today = new Date().toISOString().split("T")[0];
  const minDate = dateOfEvent && dateOfEvent < today ? dateOfEvent : today;

  return (
    <Flex direction="column" align="center" minH="100vh" p={{ base: 3, md: 6 }} mt={{ base: 12, md: 20 }}>
      <Box rounded="lg" bg="white" boxShadow="lg" p={{ base: 5, md: 8 }} width="full">
        <Stack spacing={0}>
          <Heading fontSize={"xl"} mb={3} pb={0}>
            Edit Event
          </Heading>
          <Divider m={0} />

          <Stack spacing={4} mt={{ base: 4, md: 6 }}>
            {successMessage && (
              <Alert status="success">
                <AlertIcon />
                {successMessage}
              </Alert>
            )}
            {errorMessage && (
              <Alert status="error">
                <AlertIcon />
                {errorMessage}
              </Alert>
            )}
            <form onSubmit={handleSubmit}>
              <SimpleGrid columns={{ sm: 1, md: 2 }} spacing={{ base: 5, md: 10 }}>
                <Box>
                  <FormControl>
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
                  <FormControl>
                    <FormLabel>Page Header</FormLabel>
                    <Input
                      type="text"
                      required
                      onChange={(e) => setEventPageHeader(e.target.value)}
                      value={eventPageHeader}
                    />
                  </FormControl>
                </Box>
                <Box>
                  <FormControl>
                    <FormLabel>Welcome Message</FormLabel>
                    <Textarea
                      required
                      onChange={(e) => setWelcomeMessage(e.target.value)}
                      value={welcomeMessage}
                    />
                  </FormControl>
                </Box>
                <Box>
                  <FormControl>
                    <FormLabel>Cover Picture</FormLabel>
                    {/* Same picker as Create Event: the whole box opens it. */}
                    <Box
                      as="button"
                      type="button"
                      onClick={() => hiddenFileInput.current.click()}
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
                        </>
                      )}
                    </Box>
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
                  <FormControl>
                    <FormLabel>Event Type</FormLabel>
                    <Select
                      placeholder="Select Event Type"
                      onChange={(e) => setCategory(e.target.value)}
                      value={category}
                    >
                      {EVENT_TYPES.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </Select>
                    {category === "Other" && (
                      <Input
                        mt={2}
                        placeholder="Enter custom event type"
                        value={customCategory}
                        onChange={(e) => setCustomCategory(e.target.value)}
                      />
                    )}
                  </FormControl>
                </Box>
                <Box>
                  <FormControl>
                    <FormLabel>Date of Event</FormLabel>
                    <Input
                      type="date"
                      required
                      min={minDate}
                      isDisabled={eventHappened(event)}
                      onChange={(e) => setDateOfEvent(e.target.value)}
                      value={dateOfEvent}
                    />
                    {eventHappened(event) && (
                      <Text as="span" m={0} mt={1} display="block" fontSize="xs" color="gray.500">
                        This event has taken place, so its date can't be changed.
                      </Text>
                    )}
                  </FormControl>
                </Box>
                <Box>
                  <FormControl>
                    <FormLabel>Location</FormLabel>
                    <Input
                      type="text"
                      onChange={(e) => setLocation(e.target.value)}
                      value={location}
                    />
                  </FormControl>
                </Box>
              </SimpleGrid>
              {/* Private: guests can no longer open the photos, videos or
                  guestbook, or add to them (firestore.rules openToGuests). */}
              <FormControl
                display="flex"
                alignItems="flex-start"
                gap={3}
                mt={6}
                p={4}
                borderWidth="1px"
                borderColor="gray.200"
                rounded="lg"
              >
                <Switch
                  id="event-private"
                  colorScheme="yellow"
                  mt={1}
                  isChecked={isPrivate}
                  onChange={(e) => setIsPrivate(e.target.checked)}
                />
                <Box>
                  <FormLabel htmlFor="event-private" m={0} fontWeight="semibold">
                    Make this event private
                  </FormLabel>
                  <Text as="span" m={0} display="block" fontSize="sm" color="gray.500">
                    Guests won't be able to open or add photos, videos or guestbook
                    messages. You can still see and download everything, and you
                    can turn this off at any time.
                  </Text>
                </Box>
              </FormControl>
              {/* Repeat the problem next to Save: on phones the top of the
                  form is out of view. */}
              {errorMessage && (
                <Alert status="error" rounded="lg" mt={5}>
                  <AlertIcon />
                  {errorMessage}
                </Alert>
              )}
              <Stack
                direction={{ base: "column", md: "row" }}
                spacing={3}
                mt={5}
              >
                <Button
                  type="submit"
                  w={{ base: "full", md: "auto" }}
                  bg="yellow.400"
                  color="white"
                  _hover={{ bg: "yellow.500" }}
                  isLoading={isPending}
                  loadingText="Saving..."
                >
                  Save Changes
                </Button>
                <Button
                  variant="ghost"
                  w={{ base: "full", md: "auto" }}
                  isDisabled={isPending}
                  onClick={() => history.push("/admin/dashboard")}
                >
                  Cancel
                </Button>
              </Stack>
            </form>
          </Stack>
        </Stack>
      </Box>
    </Flex>
  );
};

export default EditEvent;
