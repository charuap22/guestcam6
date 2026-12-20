// src/pages/GuestPovPricing.js
import { planFeatureLines } from "../utils/planFeatures";
import React, { useEffect, useState, useCallback } from "react";
import {
  Box,
  Flex,
  VStack,
  HStack,
  Heading,
  Text,
  Button,
  Badge,
  Icon,
  Stack,
  useColorModeValue,
  Skeleton,
  SkeletonText,
  Tooltip,
  Input,
  useToast,
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
  ModalCloseButton,
  Divider,
  SimpleGrid,
} from "@chakra-ui/react";
import {
  projectFirestore,
  projectAuth,
  projectFunctions,
} from "../firebase/config";
import { CheckIcon } from "@chakra-ui/icons";
import { usePlan } from "../context/PlanContext";
import { useHistory } from "react-router-dom";
import { getReferralCode, setReferralCode } from "../utils/referral";

import { useLocation } from "react-router-dom";

// Shown until the Free Demo's products/demo record exists (same text as
// functions/demo.js DEMO_PRODUCT).
const DEFAULT_DEMO_PLAN = {
  id: "demo",
  name: "Free Demo",
  description: "Try GuestPov free",
  isDemo: true,
  prices: [],
  metadata: {
    albums: "0",
    feature_1: "1 event (Main Gallery)",
    feature_2: "Up to 10 photos, 2 videos and 2 guestbook messages",
    feature_3: "Free, never expires",
    feature_4: "Upgrade to any package any time",
  },
};

export default function GuestPovPricing() {
  const location = useLocation();
  const allowUpgrade = location.state?.allowUpgrade === true;

  // Light/dark support
  const bg = useColorModeValue("gray.50", "gray.900");
  const cardBg = useColorModeValue("white", "gray.800");
  const headingColor = useColorModeValue("gray.800", "gray.100");
  const accentGold = "#C5A572"; // warm gold tone
  const borderGold = "rgba(197, 165, 114, 0.4)";
  const textGold = "#B89152";

  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingPlan, setLoadingPlan] = useState(null);
  const [currentSubscription, setCurrentSubscription] = useState(null);

  const [couponCode, setCouponCode] = useState("");
  const [coupon, setCoupon] = useState(null);
  const [couponLoading, setCouponLoading] = useState(false);

  const [referralCode, setReferralCodeInput] = useState("");
  const [referral, setReferral] = useState(null);
  const [referralLoading, setReferralLoading] = useState(false);

  // Checkout box: opens when a plan is chosen; codes are entered there.
  const [checkoutPlan, setCheckoutPlan] = useState(null);
  const [couponError, setCouponError] = useState("");
  const [referralError, setReferralError] = useState("");

  const toast = useToast();
  const history = useHistory();

  const { currentPlan, loading: planLoading } = usePlan();

  // Plan context (optional) — used to update client state immediately after demo activation
  let updatePlan = null;
  try {
    const planCtx = usePlan();
    updatePlan = planCtx?.updatePlan || null;
  } catch (err) {
    updatePlan = null;
  }

  // fetchData: loads plans and (if signed in) latest purchase for current user
  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const user = projectAuth.currentUser;

      // fetch products from Firestore (products collection)
      const plansSnapshot = await projectFirestore.collection("products").get();

      // fetch latest purchase for current user (if logged in)
      let purchaseSnapshot = null;
      if (user) {
        purchaseSnapshot = await projectFirestore
          .collection("customers")
          .doc(user.uid)
          .collection("purchases")
          .orderBy("purchasedAt", "desc")
          .limit(1)
          .get();
      }

      const plansData = await Promise.all(
        plansSnapshot.docs.map(async (doc) => {
          const data = doc.data();
          if (!data.active) return null;

          const pricesSnap = await doc.ref.collection("prices").get();
          const prices = pricesSnap.docs.map((p) => ({
            id: p.id,
            ...p.data(),
          }));

          return {
            id: doc.id,
            name: data.name,
            description: data.description,
            metadata: data.metadata || {},
            prices,
            // Free Demo (products/demo, not a Stripe product; see functions/demo.js)
            isDemo: doc.id === "demo" || data.isDemo === true,
          };
        }),
      );

      // The Free Demo card shows even before its products/demo record exists
      // (the server creates it on the first "Try free demo"). A record that
      // exists but is switched off (active: false) hides the card.
      const list = plansData.filter(Boolean);
      const demoDoc = plansSnapshot.docs.find((d) => d.id === "demo");
      if (!demoDoc) list.push(DEFAULT_DEMO_PLAN);

      // Free Demo first, then the packages.
      setPlans(list.sort((a, b) => Number(b.isDemo) - Number(a.isDemo)));

      setCurrentSubscription(
        purchaseSnapshot && !purchaseSnapshot.empty
          ? purchaseSnapshot.docs[0].data()
          : null,
      );
    } catch (err) {
      console.error("Error fetching plans:", err);
      toast({
        title: "Error",
        description: "Failed to load plans.",
        status: "error",
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  console.log("💰 Pricing page rendered");

  // initial load
  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    if (planLoading) return;

    // User already has a plan AND did NOT come for upgrade
    if (currentPlan && !allowUpgrade) {
      history.replace("/admin/dashboard");
    }
  }, [currentPlan, planLoading, allowUpgrade, history]);

  // keep currentSubscription in sync with auth state.
  // clear subscription on sign-out and re-fetch data on sign-in
  useEffect(() => {
    const unsubscribe = projectAuth.onAuthStateChanged((u) => {
      if (!u) {
        setCurrentSubscription(null);
      } else {
        // user signed in -> refresh plans + purchases for this user
        fetchData();
      }
    });
    return () => unsubscribe();
  }, [fetchData]);

  // prefill the referral code input if the visitor arrived via a ?ref= link
  // or applied one on a previous visit. The code still travels with checkout
  // (see getReferralCode() fallback in handleCheckout's metadata), but the
  // "Referral Applied" banner only shows after an explicit Apply click.
  useEffect(() => {
    const stored = getReferralCode();
    if (stored) {
      setReferralCodeInput(stored);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Checks a referral code. Shows a message in the checkout box and returns
  // the affiliate, or null if the code can't be used.
  const applyReferral = async (codeOverride) => {
    const code = (codeOverride || referralCode).trim().toUpperCase();
    setReferralError("");

    if (!code) {
      setReferral(null);
      return null;
    }

    try {
      setReferralLoading(true);

      const snapshot = await projectFirestore
        .collection("affiliates")
        .where("code", "==", code)
        .limit(1)
        .get();

      if (snapshot.empty) {
        setReferral(null);
        setReferralError("We couldn't find this referral code.");
        return null;
      }

      const affiliateData = { id: snapshot.docs[0].id, ...snapshot.docs[0].data() };

      if (!affiliateData.active) {
        setReferral(null);
        setReferralError("This referral code is no longer active.");
        return null;
      }

      setReferral(affiliateData);
      setReferralCodeInput(affiliateData.code);
      setReferralCode(affiliateData.code);
      return affiliateData;
    } catch (err) {
      console.error(err);
      setReferral(null);
      setReferralError("Couldn't check the referral code. Please try again.");
      return null;
    } finally {
      setReferralLoading(false);
    }
  };

  // Checks a discount code. Shows a message in the checkout box and returns
  // the coupon, or null if the code can't be used. The server checks it
  // again when the checkout starts.
  const applyCoupon = async (codeOverride) => {
    const code = (codeOverride || couponCode).trim().toUpperCase();
    setCouponError("");

    if (!code) {
      setCoupon(null);
      return null;
    }

    try {
      setCouponLoading(true);

      const snapshot = await projectFirestore
        .collection("coupons")
        .where("code", "==", code)
        .limit(1)
        .get();

      if (snapshot.empty) {
        setCoupon(null);
        setCouponError("This discount code isn't valid.");
        return null;
      }

      const couponData = snapshot.docs[0].data();

      if (!couponData.active) {
        setCoupon(null);
        setCouponError("This discount code is disabled.");
        return null;
      }

      if (couponData.expiresAt && couponData.expiresAt.toDate() < new Date()) {
        setCoupon(null);
        setCouponError("This discount code has expired.");
        return null;
      }

      setCoupon(couponData);
      return couponData;
    } catch (err) {
      console.error(err);
      setCoupon(null);
      setCouponError("Couldn't check the discount code. Please try again.");
      return null;
    } finally {
      setCouponLoading(false);
    }
  };

  const removeCoupon = () => {
    setCoupon(null);
    setCouponCode("");
    setCouponError("");
  };

  const activateGiftPlan = async (plan, giftCoupon, affiliateCode) => {
    const user = projectAuth.currentUser;

    if (!user) return;

    if (!giftCoupon?.code) return;

    try {
      setLoadingPlan(plan.id);

      // The coupon is validated, the plan activated and the coupon's use
      // counted server-side (functions/activation.js redeemGiftCoupon).
      const redeem = projectFunctions.httpsCallable("redeemGiftCoupon");
      const { data } = await redeem({
        code: giftCoupon.code,
        planId: plan.id,
        affiliateCode: affiliateCode || "",
      });

      // Update local state immediately
      setCurrentSubscription({
        planId: data.planId,
        planName: data.planName,
        price: 0,
        status: "gift",
      });

      if (updatePlan) {
        updatePlan({
          planId: data.planId,
          planName: data.planName,
          price: 0,
        });
      }

      toast({
        title: "Gift Package Activated",
        description: `${data.planName} has been activated successfully`,
        status: "success",
        duration: 3000,
      });

      setTimeout(() => {
        history.replace("/admin/dashboard");
      }, 500);
    } catch (err) {
      console.error("Gift activation error:", err);

      toast({
        title: "Failed to activate package",
        // HttpsError messages from the function are meant for the customer
        // (e.g. "Coupon expired", "You have already redeemed this coupon").
        description: err?.message,
        status: "error",
      });
    } finally {
      setLoadingPlan(null);
    }
  };

  // What the checkout box shows for a plan with the current discount code and
  // referral. Same arithmetic the server uses (functions/activation.js
  // priceCheckout): the bigger of the coupon and the referral's customer
  // discount applies, they don't add up. The server's price is the one that
  // counts.
  const priceSummary = (plan, couponData = coupon, affiliate = referral) => {
    const original = Number(plan?.prices?.[0]?.unit_amount || 0) / 100;
    const couponPercent =
      couponData?.type === "percentage" ? Number(couponData.value) || 0 : 0;
    const referralRaw = Number(affiliate?.customerDiscount);
    const referralPercent =
      referralRaw > 0 && referralRaw <= 100 ? referralRaw : 0;
    const useCoupon = couponPercent > 0 && couponPercent >= referralPercent;
    const percent = useCoupon ? couponPercent : referralPercent;
    const source = percent > 0 ? (useCoupon ? "coupon" : "referral") : null;
    const discount = Math.round(original * percent) / 100;
    const afterDiscount = original - discount;
    const credit = currentSubscription?.planId
      ? parseFloat(currentSubscription.price || 0) || 0
      : 0;
    return {
      original,
      percent,
      source,
      bothOffered: couponPercent > 0 && referralPercent > 0,
      discount,
      credit,
      total: Math.max(0, afterDiscount - credit),
      isDowngrade: !!currentSubscription?.planId && afterDiscount < credit,
    };
  };

  const formatCad = (n) => `$${Number(n || 0).toFixed(2)}`;

  const openCheckout = (plan) => {
    setCouponError("");
    setReferralError("");
    setCheckoutPlan(plan);
    // A referral code from a ?ref= link: check it now so its discount shows.
    const typed = referralCode.trim().toUpperCase();
    if (typed && typed !== referral?.code) applyReferral(typed);
  };

  const closeCheckout = () => {
    if (loadingPlan) return; // don't close while redirecting
    setCheckoutPlan(null);
  };

  // "Continue" in the checkout box: checks any code typed but not applied,
  // then either activates a gift package or goes to Stripe.
  const confirmCheckout = async () => {
    const plan = checkoutPlan;
    if (!plan) return;

    const typedCoupon = couponCode.trim().toUpperCase();
    let couponData = coupon;
    if (typedCoupon && typedCoupon !== coupon?.code) {
      couponData = await applyCoupon(typedCoupon);
      if (!couponData) return;
    } else if (!typedCoupon) {
      couponData = null;
    }

    const typedReferral = referralCode.trim().toUpperCase();
    let affiliateCode = "";
    if (typedReferral) {
      if (typedReferral === referral?.code) {
        affiliateCode = referral.code;
      } else {
        const affiliate = await applyReferral(typedReferral);
        if (!affiliate) return;
        affiliateCode = affiliate.code;
      }
    }

    if (couponData?.type === "free_plan") {
      await activateGiftPlan(plan, couponData, affiliateCode);
    } else {
      await handleCheckout(
        projectAuth.currentUser,
        plan.id,
        couponData,
        affiliateCode,
      );
    }
  };

  // "Try free demo": the server starts the Free Demo plan (once per account).
  const tryDemo = async (plan) => {
    setLoadingPlan(plan.id);
    try {
      const { data } = await projectFunctions.httpsCallable(
        "activateDemoPlan"
      )();
      if (updatePlan) {
        updatePlan({ planId: data.planId, planName: data.planName, price: 0 });
      }
      toast({
        title: "Free demo started",
        description: "Create your event and try it out. Upgrade any time.",
        status: "success",
      });
      history.replace("/admin/dashboard");
    } catch (err) {
      console.error(err);
      toast({
        title: "Couldn't start the free demo",
        description: err?.message,
        status: "error",
      });
    } finally {
      setLoadingPlan(null);
    }
  };

  const handleCheckout = async (
    user,
    productKey,
    couponData = null,
    affiliateCode = "",
  ) => {
    if (!user || !user.uid) {
      toast({
        title: "Sign in required",
        description: "Please sign in to purchase.",
        status: "info",
        duration: 3000,
      });
      return;
    }

    const newPlan = plans.find((p) => p.id === productKey);
    const summary = priceSummary(newPlan, couponData);

    if (currentSubscription?.planId === productKey) {
      toast({
        title: "Already subscribed",
        description: "You are already subscribed to this plan.",
        status: "info",
      });
      return;
    }

    if (summary.isDowngrade) {
      toast({
        title: "Downgrade not allowed",
        description: "Downgrades are not supported.",
        status: "warning",
      });
      return;
    }

    setLoadingPlan(productKey);
    try {
      // The server prices the plan, creates the Stripe Checkout and saves the
      // price as a quote the payment is later checked against
      // (functions/activation.js createCheckout). The checks above are only
      // for a quick answer in the UI; the server repeats them.
      const startCheckout = projectFunctions.httpsCallable("createCheckout");
      const { data } = await startCheckout({
        planId: productKey,
        couponCode: couponData?.code || "",
        affiliateCode: affiliateCode || "",
      });

      if (data?.url) {
        window.location.assign(data.url);
        return;
      }

      // Fallback: read the url from the session doc createCheckout wrote.
      const sessionRef = projectFirestore
        .collection("customers")
        .doc(user.uid)
        .collection("checkout_sessions")
        .doc(data.sessionId);

      for (let tries = 0; tries < 40; tries++) {
        const sessionData = (await sessionRef.get()).data();
        if (sessionData?.url) {
          window.location.assign(sessionData.url);
          return;
        }
        if (sessionData?.error) {
          throw new Error(
            sessionData.error.message || "Stripe could not start checkout.",
          );
        }
        await new Promise((r) => setTimeout(r, 500));
      }
      throw new Error("Checkout is taking too long to start. Please retry.");
    } catch (err) {
      console.error(err);
      toast({
        title: "Failed to start checkout",
        // HttpsError messages from createCheckout are meant for the customer
        // (e.g. "Coupon expired", "Downgrades are not supported.").
        description: err?.message,
        status: "error",
      });
    } finally {
      setLoadingPlan(null);
    }
  };

  // Show skeleton while loading
  if (loading) {
    return (
      <Flex wrap="wrap" justify="center" width="100%" p={6}>
        {[...Array(3)].map((_, i) => (
          <Box
            key={i}
            borderWidth="1px"
            borderRadius="lg"
            p={6}
            m={4}
            width={{ base: "100%", md: "320px" }}
            boxShadow="lg"
            textAlign="left"
            bg={cardBg}
          >
            <Skeleton height="20px" width="60%" mb={4} />
            <SkeletonText mt="4" noOfLines={4} spacing="4" />
            <Skeleton height="40px" width="100%" mt={4} borderRadius="md" />
          </Box>
        ))}
      </Flex>
    );
  }

  return (
    <>
      {" "}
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
        onClick={() => history.push("/")}
        _hover={{ bg: "white" }}
      >
        ← Back
      </Button>
      <Box
        as="section"
        bg={bg}
        py={{ base: 10, md: 16 }}
        px={{ base: 4, md: 8 }}
      >
        <Flex
          maxW="1200px"
          mx="auto"
          direction="column"
          gap={6}
          align="stretch"
        >
          {/* Header */}
          <VStack spacing={3} align="center" mb={6}>
            <Badge
              color={textGold}
              border={`1px solid ${borderGold}`}
              px={3}
              py={1}
              borderRadius="full"
            >
              GuestPov
            </Badge>
            <Heading as="h2" size="xl" lineHeight={1.05} color={headingColor}>
              Pricing Plans
            </Heading>
            <Text color="gray.600" maxW="720px" textAlign="center">
              Simple, transparent pricing for events of any size. Create
              galleries, add albums for separate occasions, and download each
              album separately.
            </Text>
          </VStack>

          <Text color="gray.500" fontSize="sm" textAlign="center" mt={-6} mb={4}>
            Have a discount, gift or referral code? You can enter it at
            checkout after choosing a plan.
          </Text>

          {/* Plans: Free Demo banner + a grid of paid packages */}
          {(() => {
            const visible = plans.filter(
              (plan) =>
                !plan.isDemo ||
                !currentSubscription?.planId ||
                currentSubscription.planId === plan.id,
            );
            const demoPlan = visible.find((plan) => plan.isDemo);
            const paidPlans = visible.filter((plan) => !plan.isDemo);
            // Guests who joined an event through its link are signed in
            // anonymously; for buying they count as signed out.
            const signedIn =
              !!projectAuth.currentUser && !projectAuth.currentUser.isAnonymous;
            const currentPlanDoc = plans.find(
              (p) => p.id === currentSubscription?.planId,
            );
            const currentPlanPrice =
              Number(currentPlanDoc?.prices?.[0]?.unit_amount || 0) / 100;

            const signInButton = (label) => (
              <Button
                size="md"
                width="full"
                borderRadius="full"
                bg="gray.900"
                color="white"
                _hover={{ bg: "black" }}
                onClick={() => history.push("/login?redirect=/pricing")}
              >
                {label}
              </Button>
            );

            const demoIsCurrent = currentSubscription?.planId === "demo";

            return (
              <>
                {demoPlan && (
                  <Flex
                    direction={{ base: "column", md: "row" }}
                    align={{ base: "stretch", md: "center" }}
                    justify="space-between"
                    gap={{ base: 4, md: 8 }}
                    bg="#FFFBF2"
                    border={`1px dashed ${accentGold}`}
                    borderRadius="16px"
                    px={{ base: 5, md: 7 }}
                    py={5}
                  >
                    <Box minW={0}>
                      <HStack spacing={2} mb={1} wrap="wrap">
                        <Text m={0} fontWeight="800" fontSize="lg" color="gray.800">
                          {demoPlan.name}
                        </Text>
                        <Badge bg={accentGold} color="white" borderRadius="full" px={2}>
                          Free
                        </Badge>
                        {demoIsCurrent && (
                          <Badge bg="#38A169" color="white" borderRadius="full" px={2}>
                            Current Plan
                          </Badge>
                        )}
                      </HStack>
                      <Text m={0} fontSize="sm" color="gray.600">
                        Not ready to buy? Try GuestPov free:{" "}
                        {planFeatureLines(demoPlan.metadata).join(" · ")}
                      </Text>
                    </Box>
                    <Box flexShrink={0} w={{ base: "100%", md: "220px" }}>
                      {!signedIn ? (
                        signInButton("Sign in to try free")
                      ) : (
                        <Button
                          size="md"
                          width="full"
                          borderRadius="full"
                          bg="transparent"
                          color={textGold}
                          border={`2px solid ${accentGold}`}
                          _hover={{ bg: accentGold, color: "white" }}
                          isDisabled={demoIsCurrent}
                          isLoading={loadingPlan === demoPlan.id}
                          loadingText="Starting..."
                          onClick={() => tryDemo(demoPlan)}
                        >
                          {demoIsCurrent ? "You're on the free demo" : "Try free demo"}
                        </Button>
                      )}
                    </Box>
                  </Flex>
                )}

                <SimpleGrid
                  columns={{
                    base: 1,
                    md: 2,
                    lg: Math.min(3, Math.max(paidPlans.length, 1)),
                    xl: Math.min(4, Math.max(paidPlans.length, 1)),
                  }}
                  spacing={6}
                  alignItems="stretch"
                >
                  {paidPlans.map((plan) => {
                    const priceObj = plan.prices?.[0];
                    const originalPrice = priceObj
                      ? priceObj.unit_amount / 100
                      : 0;
                    // Cards show the list price; discounts appear in the checkout box.
                    const amount = Number.isInteger(originalPrice)
                      ? originalPrice.toFixed(0)
                      : originalPrice.toFixed(2);
                    const isCurrentPlan =
                      !!currentSubscription?.planId &&
                      currentSubscription.planId === plan.id;
                    const isDowngrade =
                      !!currentSubscription?.planId &&
                      originalPrice < currentPlanPrice;
                    const recommended = !!plan.metadata?.recommended;
                    const features = planFeatureLines(plan.metadata);

                    return (
                      <Flex
                        key={plan.id}
                        direction="column"
                        bg={cardBg}
                        borderRadius="20px"
                        border={
                          recommended
                            ? `2px solid ${accentGold}`
                            : `1px solid ${borderGold}`
                        }
                        boxShadow={
                          recommended
                            ? "0 18px 36px rgba(0,0,0,0.08)"
                            : "0 8px 20px rgba(0,0,0,0.04)"
                        }
                        p={{ base: 6, md: 7 }}
                        transition="transform 0.2s ease, box-shadow 0.2s ease"
                        _hover={{
                          transform: "translateY(-4px)",
                          boxShadow: "0 22px 40px rgba(0,0,0,0.10)",
                        }}
                      >
                        {/* Badges (one row, never overlapping) */}
                        <Flex
                          gap={2}
                          wrap="wrap"
                          minH={{ base: 0, md: "22px" }}
                          mb={{ base: recommended || isCurrentPlan ? 3 : 0, md: 3 }}
                        >
                          {recommended && (
                            <Badge bg={accentGold} color="white" borderRadius="full" px={3} py={0.5}>
                              Recommended
                            </Badge>
                          )}
                          {isCurrentPlan && (
                            <Badge bg="#38A169" color="white" borderRadius="full" px={3} py={0.5}>
                              Current Plan
                            </Badge>
                          )}
                        </Flex>

                        <Heading
                          as="h3"
                          fontSize="2xl"
                          fontWeight="800"
                          color={recommended ? textGold : "gray.800"}
                          noOfLines={1}
                          title={plan.name}
                        >
                          {plan.name}
                        </Heading>

                        <HStack align="baseline" spacing={1} mt={2}>
                          <Text m={0} fontSize="4xl" fontWeight={900} color={accentGold} lineHeight="1.1">
                            ${amount}
                          </Text>
                          <Text m={0} color="gray.500" fontSize="sm">
                            CAD
                          </Text>
                        </HStack>

                        <Text m={0} mt={2} fontSize="sm" color="gray.600" minH="20px" noOfLines={2}>
                          {plan.description || ""}
                        </Text>

                        <Divider my={5} borderColor="rgba(197,165,114,0.25)" />

                        {/* What's included (Stripe metadata feature_1, …) */}
                        <Stack spacing={3} flex="1">
                          {features.map((line) => (
                            <HStack key={line} spacing={3} align="flex-start">
                              <Flex
                                bg={accentGold}
                                w="18px"
                                h="18px"
                                borderRadius="full"
                                align="center"
                                justify="center"
                                flexShrink={0}
                                mt="2px"
                              >
                                <Icon as={CheckIcon} color="white" boxSize="10px" />
                              </Flex>
                              <Text m={0} fontSize="sm" color="gray.700" lineHeight="1.45">
                                {line}
                              </Text>
                            </HStack>
                          ))}
                        </Stack>

                        {/* Action, always at the bottom of the card */}
                        <Box mt={7}>
                          {!signedIn ? (
                            signInButton("Sign in to continue")
                          ) : (
                            <Tooltip
                              label={isDowngrade ? "Downgrades are not supported" : ""}
                              isDisabled={!isDowngrade}
                            >
                              <Button
                                size="md"
                                width="full"
                                borderRadius="full"
                                bg={recommended ? accentGold : "transparent"}
                                color={recommended ? "white" : textGold}
                                border={`2px solid ${accentGold}`}
                                _hover={{
                                  bg: recommended ? "#b89350" : accentGold,
                                  color: "white",
                                }}
                                isDisabled={isCurrentPlan || isDowngrade}
                                onClick={() => openCheckout(plan)}
                                isLoading={loadingPlan === plan.id}
                                loadingText="Redirecting..."
                              >
                                {isCurrentPlan
                                  ? "Current Plan"
                                  : isDowngrade
                                    ? "Not Available"
                                    : currentSubscription
                                      ? "Upgrade"
                                      : plan.metadata?.cta_text || "Choose"}
                              </Button>
                            </Tooltip>
                          )}
                        </Box>
                      </Flex>
                    );
                  })}
                </SimpleGrid>
              </>
            );
          })()}

          <Text fontSize="sm" color="gray.500" mt={6} textAlign="center">
            Prices shown in CAD. All plans include secure storage and
            downloadable albums for every event.
          </Text>
        </Flex>
      </Box>

      {/* Checkout box: discount / gift and referral codes are entered here */}
      <Modal
        isOpen={!!checkoutPlan}
        onClose={closeCheckout}
        isCentered
        size="md"
        closeOnOverlayClick={!loadingPlan}
      >
        <ModalOverlay />
        <ModalContent mx={4} borderRadius="20px">
          <ModalHeader pb={1}>
            {currentSubscription?.planId ? "Upgrade to " : "Checkout: "}
            {checkoutPlan?.name}
          </ModalHeader>
          <ModalCloseButton isDisabled={!!loadingPlan} />
          {checkoutPlan &&
            (() => {
              const summary = priceSummary(checkoutPlan);
              const isGift = coupon?.type === "free_plan";
              return (
                <>
                  <ModalBody>
                    <VStack align="stretch" spacing={5}>
                      {/* Price summary */}
                      <VStack
                        align="stretch"
                        spacing={2}
                        bg="gray.50"
                        borderRadius="md"
                        p={4}
                        fontSize="sm"
                      >
                        <Flex justify="space-between">
                          <Text color="gray.600">{checkoutPlan.name} plan</Text>
                          <Text>{formatCad(summary.original)}</Text>
                        </Flex>
                        {isGift ? (
                          <Flex justify="space-between" color="green.600">
                            <Text>Gift package ({coupon.code})</Text>
                            <Text>−{formatCad(summary.original)}</Text>
                          </Flex>
                        ) : (
                          summary.discount > 0 && (
                            <Flex justify="space-between" color="green.600">
                              <Text>
                                {summary.source === "referral"
                                  ? `Referral discount (${referral.code}, ${summary.percent}% off)`
                                  : `Discount (${coupon.code}, ${summary.percent}% off)`}
                              </Text>
                              <Text>−{formatCad(summary.discount)}</Text>
                            </Flex>
                          )
                        )}
                        {!isGift && summary.credit > 0 && (
                          <Flex justify="space-between" color="gray.600">
                            <Text>Credit for your current plan</Text>
                            <Text>−{formatCad(summary.credit)}</Text>
                          </Flex>
                        )}
                        <Divider />
                        <Flex justify="space-between" fontWeight="700" fontSize="md">
                          <Text>Total</Text>
                          <Text>
                            {isGift ? "Free" : `${formatCad(summary.total)} CAD`}
                          </Text>
                        </Flex>
                        {!isGift && summary.bothOffered && (
                          <Text color="gray.500" fontSize="xs">
                            Discounts don't combine; the bigger one is used.
                          </Text>
                        )}
                        {!isGift && (
                          <Text color="gray.500" fontSize="xs">
                            Tax, if any, is added on the payment page.
                          </Text>
                        )}
                      </VStack>

                      {/* Discount / gift code */}
                      <Box>
                        <Text fontWeight="600" fontSize="sm" mb={2}>
                          Discount or gift code
                        </Text>
                        {coupon ? (
                          <Flex
                            justify="space-between"
                            align="center"
                            bg="green.50"
                            border="1px solid"
                            borderColor="green.200"
                            borderRadius="md"
                            px={3}
                            py={2}
                            fontSize="sm"
                          >
                            <Text>
                              {coupon.code} applied
                              {isGift
                                ? ": this package is free"
                                : `: ${coupon.value}% off`}
                            </Text>
                            <Button
                              size="xs"
                              variant="link"
                              onClick={removeCoupon}
                              isDisabled={!!loadingPlan}
                            >
                              Remove
                            </Button>
                          </Flex>
                        ) : (
                          <HStack>
                            <Input
                              id="checkout-coupon"
                              placeholder="Enter code"
                              value={couponCode}
                              onChange={(e) => {
                                setCouponCode(e.target.value.toUpperCase());
                                setCouponError("");
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") applyCoupon();
                              }}
                            />
                            <Button
                              onClick={() => applyCoupon()}
                              isLoading={couponLoading}
                              isDisabled={!couponCode.trim()}
                              variant="outline"
                            >
                              Apply
                            </Button>
                          </HStack>
                        )}
                        {couponError && (
                          <Text color="red.500" fontSize="sm" mt={1}>
                            {couponError}
                          </Text>
                        )}
                      </Box>

                      {/* Referral code */}
                      <Box>
                        <Text fontWeight="600" fontSize="sm" mb={2}>
                          Referral code (optional)
                        </Text>
                        <HStack>
                          <Input
                            id="checkout-referral"
                            placeholder="Who referred you?"
                            value={referralCode}
                            onChange={(e) => {
                              setReferralCodeInput(e.target.value.toUpperCase());
                              setReferral(null);
                              setReferralError("");
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") applyReferral();
                            }}
                          />
                          <Button
                            onClick={() => applyReferral()}
                            isLoading={referralLoading}
                            isDisabled={!referralCode.trim()}
                            variant="outline"
                          >
                            Apply
                          </Button>
                        </HStack>
                        {referral && !referralError && (
                          <Text color="green.600" fontSize="sm" mt={1}>
                            Referred by {referral.name}
                            {Number(referral.customerDiscount) > 0 &&
                              ` · ${Number(referral.customerDiscount)}% off for you`}
                          </Text>
                        )}
                        {referralError && (
                          <Text color="red.500" fontSize="sm" mt={1}>
                            {referralError}
                          </Text>
                        )}
                      </Box>

                      {!isGift && summary.isDowngrade && (
                        <Text color="red.500" fontSize="sm">
                          Downgrades are not supported.
                        </Text>
                      )}
                    </VStack>
                  </ModalBody>

                  <ModalFooter gap={3}>
                    <Button
                      variant="ghost"
                      onClick={closeCheckout}
                      isDisabled={!!loadingPlan}
                    >
                      Cancel
                    </Button>
                    <Button
                      bg={accentGold}
                      color="white"
                      _hover={{ bg: "#b89350" }}
                      borderRadius="full"
                      px={6}
                      onClick={confirmCheckout}
                      isLoading={
                        loadingPlan === checkoutPlan.id ||
                        couponLoading ||
                        referralLoading
                      }
                      loadingText={
                        loadingPlan === checkoutPlan.id
                          ? isGift
                            ? "Activating…"
                            : "Opening payment…"
                          : "Checking…"
                      }
                      isDisabled={!isGift && summary.isDowngrade}
                    >
                      {isGift ? "Activate free package" : "Continue to payment"}
                    </Button>
                  </ModalFooter>
                </>
              );
            })()}
        </ModalContent>
      </Modal>
    </>
  );
}
