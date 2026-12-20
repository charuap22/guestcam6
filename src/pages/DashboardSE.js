  // src/pages/DashboardSE.js
import { useEventAllowance } from "../hooks/useEventAllowance";
import EventSwitcher from "../components/EventSwitcher";
import CoverImage from "../components/CoverImage";
import {
  eventHappened,
  eventWindow,
  formatDay,
  formatWindowDate,
  HAPPENED_NOTE,
} from "../utils/eventWindow";
import { countLabel } from "../utils/plural";
  import React, { useEffect, useState, useRef } from "react";
  import { useHistory } from "react-router-dom";
  import QRCode from "qrcode.react";

  import {
    Grid,Flex,
    Divider,
    Box,
    Container,
    Heading,
    Text,
    VStack,
    HStack,
    SimpleGrid,
    Button,
    Center,
    Spinner,
    Stack,
    useToast,
    Switch,
    useBreakpointValue,
    useColorModeValue,
    AlertDialog,
    AlertDialogOverlay,
    AlertDialogContent,
    AlertDialogHeader,
    AlertDialogBody,
    AlertDialogFooter,
  } from "@chakra-ui/react";

  import {
    FaImages,
    FaVideo,
    FaBook,
    FaEdit,
    FaTrash,
    FaArrowRight,
  } from "react-icons/fa";

  import firebase from "firebase/app";
  import "firebase/auth";
  import "firebase/firestore";

  import { useAuthContext } from "../hooks/useAuthContext";
  import { useCollection } from "../hooks/useCollection";
  import { useUserInfo } from "../hooks/useUserInfo";
  import { useEvent } from "../hooks/useEvent";
  import { useFirestore } from "../hooks/useFirestore";
  import { pickOwnerEvent } from "../context/EventContext";

  export default function DashboardSE() {
    const history = useHistory();
    const toast = useToast();

    const primaryBg = "#EBD9A6";
    const primaryHover = "#D1B7A1";
    const primaryText = "#3A2F2A";
    const softBorder = "#a57256";

    // -------------------------
    // 🔹 ALL HOOKS MUST COME FIRST
    // -------------------------
    const { user } = useAuthContext();
    const { UserInfo } = useUserInfo();

    useEffect(() => {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }, []);

    // Required state/hooks
    const { deleteDocument, updateDocument } = useFirestore("events");
    const [savingPrivate, setSavingPrivate] = useState(false);

    // Private: guests can't open or add photos, videos or messages
    // (firestore.rules / storage.rules openToGuests). Same as Edit Event.
    const togglePrivate = async (makePrivate) => {
      setSavingPrivate(true);
      const saved = await updateDocument(firstEvent.id, { isPublic: !makePrivate });
      setSavingPrivate(false);
      toast({
        title: !saved
          ? "Couldn't change it. Please try again."
          : makePrivate
          ? "Event is now private"
          : "Event is open to guests again",
        status: saved ? "success" : "error",
        duration: 3000,
        isClosable: true,
        position: "top-right",
      });
    };
    const { changeEvent, eventId: selectedEventId } = useEvent();

    const [firstEvent, setFirstEvent] = useState(null);
    // How many events the host's package allows / has used (createEvent limits),
    // read straight from Firestore so the switcher shows right away.
    const allowance = useEventAllowance(user && !user.isAnonymous ? user.uid : null);
    const [overlayAlpha, setOverlayAlpha] = useState(0.3);

    const [loadingDelete, setLoadingDelete] = useState(false);
    const [isDeleteOpen, setIsDeleteOpen] = useState(false);
    // The event being deleted, kept from when the box opened: the screen
    // switches to the next event as soon as the delete is sent, and the box
    // must keep showing (and deleting) the one the host chose.
    const [deleteTarget, setDeleteTarget] = useState(null);
    const deleteCancelRef = useRef();

    const [isTestConfirmOpen, setIsTestConfirmOpen] = useState(false);
    const testConfirmRef = useRef();

    const [isGuestRedirecting, setIsGuestRedirecting] = useState(false);

    const heroHeight = useBreakpointValue({
      base: "auto",
      md: "620px",
      lg: "780px",
    });

    const qrSize = useBreakpointValue({ base: 110, sm: 130, md: 160 });

    const cardBg = useColorModeValue("white", "gray.800");
    const outerBg = useColorModeValue("#F3EDE4", "gray.900");
    const textColor = useColorModeValue("#111827", "white");
    const muted = useColorModeValue("gray.600", "gray.300");
    const GRADIENT = "linear(to-r, #d4b483, #e5989b)";

    // -------------------------
    // 🔹 HOOK AFTER user IS READY
    // -------------------------
    const { documents: userEvents, isPending: eventsLoading } = useCollection(
      user ? "events" : null, // <--- THIS AVOIDS CONDITIONAL HOOK CALL
      user ? ["adminId", "==", user.uid] : null
    );

    // -------------------------
    // 🔹 EARLY GUEST REDIRECT
    // -------------------------
    useEffect(() => {
      if (!user || !UserInfo) return;

      const runRedirect = async () => {
        if (user.isAnonymous || UserInfo.role === "guest") {
          setIsGuestRedirecting(true);

          try {
            const db = firebase.firestore();
            const snap = await db.collection("guests").doc(user.uid).get();

            if (snap.exists && snap.data().eventId) {
              history.replace(`/admin/guest-dashboard/${snap.data().eventId}`);
            } else {
              history.replace(`/admin/guest-dashboard`);
            }
          } catch (e) {
            console.error(e);
          }
        }
      };

      runRedirect();
    }, [user, UserInfo, history]);

    // -------------------------
    // 🔹 The event to show: the host's pick, else the Main Gallery
    // -------------------------
    useEffect(() => {
      const chosen = pickOwnerEvent(userEvents, selectedEventId);
      if (chosen) {
        setFirstEvent(chosen);
        if (chosen.id !== selectedEventId) changeEvent(chosen.id);
      }
    }, [userEvents, selectedEventId, changeEvent]);

    const ownedEvents = (userEvents || []).filter((e) => e.deleted !== true);

    const showEventSwitcher =
      ownedEvents.length > 1 || (allowance && allowance.allowed > 1);

    // -------------------------
    // 🔹 Background brightness → overlay
    // -------------------------
    useEffect(() => {
      if (!firstEvent?.featureImage) return;

      const img = new Image();
      img.crossOrigin = "Anonymous";
      img.src = firstEvent.featureImage;

      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = 100;
        canvas.height = 100;

        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, 100, 100);

        const data = ctx.getImageData(0, 0, 100, 100).data;
        let total = 0;

        for (let i = 0; i < data.length; i += 4) {
          total += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
        }

        const avg = total / (data.length / 4);
        const MIN = 0.18;
        const MAX = 0.55;
        const LUM_FLOOR = 60;

        const ratio = Math.max(
          0,
          Math.min(1, (avg - LUM_FLOOR) / (255 - LUM_FLOOR))
        );

        setOverlayAlpha(Number((MIN + (MAX - MIN) * ratio).toFixed(3)));
      };
    }, [firstEvent]);

    // -------------------------
    // 🔹 Combined Loading State
    // -------------------------
    const isLoadingInitial = !user || UserInfo === undefined;
    const isLoading = isGuestRedirecting || eventsLoading;

    if (isLoadingInitial) {
      return (
        <Center minH="100vh">
          <Spinner size="xl" />
        </Center>
      );
    }

    if (isLoading) {
      return (
        <Box
          as="main"
          minH="100vh"
          bg="#F7F8FA"
          w="100vw" // 🔒 lock width
          maxW="100vw" // 🔒 prevent expansion
          overflowX="hidden" // 🔒 kill horizontal pan
          px={{ base: 4, md: 6, xl: 10 }}
          py={{ base: 6, md: 8 }}
        >
          <Center minH="50vh">
            <Spinner size="xl" />
          </Center>
        </Box>
      );
    }

    // -------------------------
    // 🔹 No Events
    // -------------------------
if (!firstEvent) {
  return (
    <Box w="100%" maxW="100vw" overflowX="hidden">
      <Center minH="calc(100vh - 120px)" w="100%" px={4}>
        <VStack
          spacing={6}
          textAlign="center"
          w="100%"
          maxW="360px" // ✅ keeps it visually centered
        >
          <Heading size="lg">No events yet</Heading>

          <Text color="gray.500" fontSize="sm">
            Create your first event and start collecting memories.
          </Text>

          <Button
            size="lg"
            borderRadius="full"
            w="100%"
            bg="#EBD9A6"
            color="#3A2F2A"
            _hover={{ bg: "#D1B7A1" }}
            onClick={() => history.push("/admin/create-event")}
          >
            + Create Event
          </Button>
        </VStack>
      </Center>
    </Box>
  );
}


    // -------------------------
    // 🔹 Helpers
    // -------------------------
    const mapRole = (role) => {
      const r = String(role).toLowerCase();
      if (r === "owner") return "owner";
      return r || "guest";
    };

    const downloadQR = () => {
      const canvas = document.getElementById("qr-canvas");
      if (!canvas) return;

      const pngUrl = canvas
        .toDataURL("image/png")
        .replace("image/png", "image/octet-stream");

      const link = document.createElement("a");
      link.href = pngUrl;
      link.download = "event-qr.png";
      link.click();
    };

    const confirmDelete = async () => {
      setLoadingDelete(true);
      try {
        const res = await deleteDocument(deleteTarget.id);
        // useFirestore reports failures as {error}, it doesn't throw.
        if (res && res.error) throw new Error(res.error);
        setFirstEvent(null);
        changeEvent(null);

        toast({
          title: "Event deleted",
          status: "success",
        });
      } catch (e) {
        toast({
          title: "Couldn't delete the event",
          description: "Please try again.",
          status: "error",
        });
      } finally {
        setLoadingDelete(false);
        setIsDeleteOpen(false);
      }
    };
 
    const featureImage = firstEvent?.featureImage;
    // Upload / download windows (plain values, not hooks: computed after the
    // early returns above).
    const eventWin = eventWindow(firstEvent);
    const eventStatus = !eventWin.downloadsOpen
      ? { label: "Closed", color: "gray.600", dot: "gray.400" }
      : firstEvent.isPublic === false
      ? { label: "Private", color: "gray.600", dot: "gray.400" }
      : !eventWin.uploadsOpen
      ? { label: "Uploads closed", color: "orange.600", dot: "orange.400" }
      : { label: "Live", color: "green.600", dot: "green.400" };

    console.log("featureImage =", featureImage);
    console.log("event =", firstEvent);
console.log(
  "backgroundImage string =",
  featureImage ? `url("${featureImage}")` : "none",
);

    // -------------------------
    // 🔹 UI
    // -------------------------
return (
  <Box
    as="main"
    minH="100vh"
    bg="#F7F8FA"
    px={{ base: 0, md: 6, xl: 10 }}
    py={{ base: 6, md: 8 }}
    overflowX="hidden" // ✅ FIX
  >
    {/* EVENT / ALBUM SWITCHER (packages with albums) */}
    {showEventSwitcher && (
      <Flex
        mt={{ base: 20, md: 0 }}
        mb={{ base: 4, md: 6 }}
        px={{ base: 4, md: 0 }}
        gap={3}
        align="center"
        wrap="wrap"
      >
        <EventSwitcher
          events={ownedEvents}
          currentId={firstEvent?.id}
          onSelect={changeEvent}
          minW={0}
          maxW="100%"
        />
        {allowance && allowance.allowed > 0 && (
          <Button
            size="sm"
            bg={primaryBg}
            color={primaryText}
            _hover={{ bg: primaryHover }}
            isDisabled={!allowance.canCreate}
            onClick={() => history.push("/admin/create-event")}
          >
            + Create album ({allowance.used} of {allowance.allowed} used)
          </Button>
        )}
        {allowance && allowance.allowed > 0 && !allowance.canCreate && (
          <Button
            size="sm"
            variant="link"
            color={softBorder}
            onClick={() => history.push("/pricing", { allowUpgrade: true })}
          >
            Upgrade for more albums
          </Button>
        )}
      </Flex>
    )}

    <Grid
      templateColumns={{ base: "1fr", lg: "2fr 1fr" }}
      gap={{ base: 6, lg: 8 }}
      alignItems="stretch"
      overflowX="hidden"
    >
      {/* IMAGE + QR (JOINED) */}
      <Grid
        templateColumns={{ base: "1fr", md: "1.2fr 1fr" }}
        mt={{ base: showEventSwitcher ? 0 : 20, md: 0 }} // ✅ adds space ONLY on mobile
        bg="white"
        rounded="2xl"
        overflow="hidden"
        shadow="sm"
      >
        {/* IMAGE */}
        {/* <Box
          bgImage={`url(${firstEvent.featureImage})`}
          bgSize="cover"
          bgPosition="center"
          minH={{ base: "200px", md: "420px" }}
        /> */}
        <CoverImage
          src={firstEvent.featureImage}
          alt={firstEvent.eventName}
          naturalOnMobile
          h={{ base: "auto", md: "100%" }}
          minH={{ base: 0, md: "420px" }}
        />

        {/* QR SECTION */}
        <Box
          bg="#FFF9E8"
          px={{ base: 5, md: 8 }}
          py={{ base: 6, md: 8 }}
          display="flex"
          alignItems={{ base: "flex-start", md: "center" }} // ✅ FIX
        >
          <Stack
            spacing={4}
            w="100%"
            align="center"
            pb={{ base: 4, md: 0 }} // extra breathing room
          >
            <Heading size="md" textAlign="center" wordBreak="break-word">
              Scan to add your memories
            </Heading>

            <Text fontSize="sm" color="gray.700" textAlign="center">
              Your guests can easily add their photos and videos to your digital
              guestbook by scanning this QR code or opening the guest link —
              before, during, or even after the event.
            </Text>

            <Text fontSize="sm" fontWeight="500">
              Scan. Tap. Upload.
            </Text>

            <Box
              bg="white"
              p={4}
              rounded="xl"
              border="1px solid"
              borderColor="gray.200"
            >
              <QRCode
                id="qr-canvas"
                value={`https://guestpov.ca/guest_login/${firstEvent.id}`}
                size={qrSize} // ✅ responsive
                mt={2}
              />
            </Box>

            {/* BUTTONS — CONSISTENT */}
            {/* PRIMARY QR ACTIONS */}
            <HStack w="100%" spacing={3}>
              <Button
                flex="1"
                bg="gray.900"
                color="white"
                _hover={{ bg: "gray.800" }}
                onClick={downloadQR}
              >
                Download QR
              </Button>

              <Button
                flex="1"
                variant="outline"
                borderColor="gray.300"
                color="gray.700"
                _hover={{ bg: "gray.50", borderColor: "gray.400" }}
                onClick={() => {
                  navigator.clipboard.writeText(
                    `https://guestpov.ca/guest_login/${firstEvent.id}`,
                  );

                  toast({
                    title: "Link copied",
                    description: "Guest upload link copied to clipboard.",
                    status: "success",
                    duration: 2000,
                    isClosable: true,
                    position: "bottom",
                  });
                }}
              >
                Copy Guest Link
              </Button>
            </HStack>

            <Button
              w="100%"
              variant="outline"
              onClick={() => history.push("/admin/canvatemplates")}
              borderColor="gray.400"
            >
              Print cards & signs (Canva)
            </Button>

            <Button
              w="100%"
              variant="outline"
              onClick={() => setIsTestConfirmOpen(true)}
              borderColor="gray.400"
            >
              Test Guest Link
            </Button>

            {/* TRUST POINTS */}
            <Stack spacing={1.5} pt={2} fontSize="sm" color="gray.600" align="center">
              {[
                "Share the link by email, SMS or chat apps",
                "Put the QR code on printed cards and signs",
                "No app to download, no sign-up for guests",
              ].map((t) => (
                <HStack key={t} spacing={2} align="flex-start">
                  <Text as="span" m={0} color="#b8962e" fontWeight="bold">✓</Text>
                  <Text as="span" m={0}>{t}</Text>
                </HStack>
              ))}
            </Stack>
          </Stack>
        </Box>
      </Grid>

      {/* EVENT DETAILS — EDITORIAL STYLE */}
      <Box
        bg="white"
        rounded="2xl"
        shadow="sm"
        px={{ base: 6, md: 7 }}
        py={{ base: 6, md: 7 }}
      >
        <Stack spacing={5}>
          {/* EYEBROW */}

          <Text
            fontSize="xs"
            fontWeight="600"
            letterSpacing="wide"
            color="gray.500"
            mb={2}
          >
            EVENT DETAILS
          </Text>
          <Heading size="md" mb={1}>
            {firstEvent.eventPageHeader || firstEvent.eventName}
          </Heading>

          <Text fontSize="sm" color="gray.600">
            {firstEvent.welcomeMessage}
          </Text>

          {/* META — CLEAN & PROFESSIONAL */}
          <Stack spacing={4} fontSize="sm">
            {/* Spans with m={0}: the old template CSS puts margins on <p>,
                which pushed the values and the status dot out of line. */}
            <Flex justify="space-between" align="center">
              <Text as="span" m={0} color="gray.500">Date</Text>
              <Text as="span" m={0} fontWeight="500">
                {formatDay(firstEvent.dateOfEvent)}
              </Text>
            </Flex>

            {/* Upload / download windows from the plan (utils/eventWindow) */}
            <Flex justify="space-between" align="center">
              <Text as="span" m={0} color="gray.500">Uploads open until</Text>
              <Text as="span" m={0} fontWeight="500">
                {formatWindowDate(eventWin.uploadsCloseAt)}
              </Text>
            </Flex>

            <Flex justify="space-between" align="center">
              <Text as="span" m={0} color="gray.500">Downloads until</Text>
              <Text as="span" m={0} fontWeight="500">
                {formatWindowDate(eventWin.downloadsCloseAt)}
              </Text>
            </Flex>

            <Flex justify="space-between" align="center">
              <Text as="span" m={0} color="gray.500">Status</Text>
              <HStack spacing={2} align="center">
                <Box w="8px" h="8px" bg={eventStatus.dot} rounded="full" flexShrink={0} />
                <Text as="span" m={0} lineHeight="1" fontWeight="500" color={eventStatus.color}>
                  {eventStatus.label}
                </Text>
              </HStack>
            </Flex>
          </Stack>

          {/* NAV ACTIONS: same tiles and colours as the guest dashboard */}
          <SimpleGrid columns={3} spacing={3} pt={2}>
            {[
              { label: "Photos", icon: FaImages, bg: "teal.400", to: `/admin/gallery/owner/${firstEvent.id}` },
              { label: "Videos", icon: FaVideo, bg: "orange.400", to: `/admin/videos/owner/${firstEvent.id}` },
              { label: "Guestbook", icon: FaBook, bg: "blue.400", to: `/admin/guestbook/owner/${firstEvent.id}` },
            ].map((t) => (
              <Box
                key={t.label}
                as="button"
                type="button"
                onClick={() => history.push(t.to)}
                bg="gray.50"
                borderWidth="1px"
                borderColor="gray.100"
                rounded="xl"
                py={4}
                px={2}
                transition="all .2s"
                _hover={{ bg: "white", shadow: "md", transform: "translateY(-2px)" }}
              >
                <Center w="40px" h="40px" mx="auto" rounded="full" bg={t.bg} color="white">
                  <t.icon size={16} />
                </Center>
                <Text as="span" m={0} mt={2} display="block" fontSize="sm" fontWeight="semibold" color="gray.700">
                  {t.label}
                </Text>
              </Box>
            ))}
          </SimpleGrid>
        </Stack>

        <Flex
          align="center"
          justify="space-between"
          gap={4}
          mt={6}
          p={4}
          borderWidth="1px"
          borderColor="gray.200"
          rounded="lg"
        >
          <Box>
            <Text as="label" htmlFor="dashboard-private" m={0} display="block" fontWeight="semibold" color="gray.700">
              Private event
            </Text>
            <Text as="span" m={0} display="block" fontSize="sm" color="gray.500">
              Guests can't open or add photos, videos or guestbook messages. You
              still can.
            </Text>
          </Box>
          <Switch
            id="dashboard-private"
            colorScheme="yellow"
            isChecked={firstEvent.isPublic === false}
            isDisabled={savingPrivate}
            onChange={(e) => togglePrivate(e.target.checked)}
          />
        </Flex>

        <HStack justifyContent="flex-end" mt={4}>
          <Button
            leftIcon={<FaEdit />}
            onClick={() => history.push(`/admin/edit-event/${firstEvent.id}`)}
          >
            Edit
          </Button>

          <Button
            leftIcon={<FaTrash />}
            variant="outline"
            borderColor="red.400"
            color="red.500"
            isDisabled={eventHappened(firstEvent)}
            onClick={() => {
              setDeleteTarget({ id: firstEvent.id, name: firstEvent.eventName });
              setIsDeleteOpen(true);
            }}
          >
            Delete
          </Button>
        </HStack>
        {eventHappened(firstEvent) && (
          <Text as="span" m={0} mt={2} display="block" fontSize="sm" color="gray.500" textAlign="right">
            {HAPPENED_NOTE}
          </Text>
        )}

        {/* PLAN DETAILS */}
        <Divider my={4} />

        <Stack spacing={4} pt={2}>
          {/* Eyebrow */}
          <Text
            fontSize="xs"
            fontWeight="600"
            letterSpacing="wide"
            color="gray.500"
          >
            PLAN DETAILS
          </Text>

          {/* Plan Name */}
          <Heading size="sm" lineHeight="1.3">
            {allowance?.planName || UserInfo?.planName || "Free"}
            {allowance?.isDemo ? "" : " Plan"}
          </Heading>

          {/* What the plan includes (Stripe metadata feature_1, feature_2, …) */}
          {allowance?.features?.length > 0 && (
            <Stack spacing={1}>
              {allowance.features.map((feature) => (
                <HStack key={feature} spacing={2} align="flex-start">
                  <Text as="span" m={0} color="#C5A572" fontWeight="700" lineHeight="1.4">
                    ✓
                  </Text>
                  <Text as="span" m={0} fontSize="sm" color="gray.700" lineHeight="1.4">
                    {feature}
                  </Text>
                </HStack>
              ))}
            </Stack>
          )}

          {/* Usage */}
          {allowance && allowance.allowed > 0 && (
            <Box bg="#FBF6EC" borderRadius="md" px={3} py={2}>
              <Text m={0} fontSize="sm" color="gray.700">
                <b>Events:</b> {allowance.used} of {allowance.allowed} used
                {allowance.subscribedOn?.toDate && (
                  <Text as="span" color="gray.500">
                    {" · "}
                    {allowance.isDemo ? "since " : "purchased "}
                    {allowance.subscribedOn.toDate().toLocaleDateString(undefined, {
                      year: "numeric",
                      month: "short",
                      day: "numeric",
                    })}
                  </Text>
                )}
              </Text>
              {allowance.isDemo && allowance.demoLimits && (
                <Text m={0} mt={1} fontSize="sm" color="gray.700">
                  <b>Free demo limits:</b> {allowance.demoLimits.photos}{" "}
                  {countLabel(allowance.demoLimits.photos, "photos")},{" "}
                  {allowance.demoLimits.videos}{" "}
                  {countLabel(allowance.demoLimits.videos, "videos")},{" "}
                  {allowance.demoLimits.messages}{" "}
                  {countLabel(allowance.demoLimits.messages, "guestbook messages")}
                </Text>
              )}
            </Box>
          )}

          {allowance?.isDemo && (
            <Text fontSize="sm" color="gray.600" m={0}>
              Upgrade for more albums, photos and videos.
            </Text>
          )}

          {/* CTA */}
          <Button
            size="sm"
            borderRadius="full"
            px={6}
            fontWeight="600"
            onClick={() => history.push("/pricing", { allowUpgrade: true })}
          >
            {allowance?.isDemo ? "Upgrade" : "Change Plan"}
          </Button>
        </Stack>
      </Box>
    </Grid>
    {/* DELETE DIALOG */}
    <AlertDialog
      isCentered
      isOpen={isDeleteOpen}
      leastDestructiveRef={deleteCancelRef}
      onClose={() => !loadingDelete && setIsDeleteOpen(false)}
    >
      <AlertDialogOverlay bg="blackAlpha.600" />
      <AlertDialogContent bg="white" mx={4} borderRadius="2xl">
        <AlertDialogHeader pb={1}>
          Delete "{deleteTarget?.name || "this event"}"?
        </AlertDialogHeader>
        <AlertDialogBody fontSize="sm" color="gray.600">
          Its QR code and guest link will stop working, and you won't be able
          to open its photos, videos or guestbook any more. Download anything
          you want to keep first. This can't be undone.
          <br />
          <br />
          Deleting frees up its place in your package, so you can create
          another event.
        </AlertDialogBody>
        <AlertDialogFooter>
          <Button
            ref={deleteCancelRef}
            isDisabled={loadingDelete}
            onClick={() => setIsDeleteOpen(false)}
          >
            Cancel
          </Button>
          <Button
            colorScheme="red"
            ml={3}
            isLoading={loadingDelete}
            onClick={confirmDelete}
          >
            Yes, delete
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    {/* TEST LINK */}
    <AlertDialog
      isCentered
      isOpen={isTestConfirmOpen}
      leastDestructiveRef={testConfirmRef}
      onClose={() => setIsTestConfirmOpen(false)}
    >
      <AlertDialogOverlay bg="blackAlpha.600" />
      <AlertDialogContent bg="white" mx={4} borderRadius="2xl">
        <AlertDialogHeader>Open Guest Link?</AlertDialogHeader>
        <AlertDialogBody>
          You'll see the page your guests see, and you'll be signed out of
          your host account on this browser. Sign in again with your email
          and password to come back to your dashboard.
        </AlertDialogBody>
        <AlertDialogFooter>
          <Button onClick={() => setIsTestConfirmOpen(false)}>Cancel</Button>
          <Button
            colorScheme="yellow"
            ml={3}
            onClick={() => {
              setIsTestConfirmOpen(false);
              // ?asGuest=1: the host already agreed to be signed out here,
              // so the join page goes straight to the guest form.
              window.location.href = `/guest_login/${firstEvent.id}?asGuest=1`;
            }}
          >
            Continue
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </Box>
);






  }
