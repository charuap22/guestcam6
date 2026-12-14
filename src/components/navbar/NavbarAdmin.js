import React, { useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import { Box, Flex, Link, Text, useColorModeValue } from "@chakra-ui/react";
import { useLocation } from "react-router-dom";

import AdminNavbarLinks from "./NavbarLinksAdmin";

export default function AdminNavbar(props) {
  const { secondary, message, brandText: propBrandText } = props;

  const [scrolled, setScrolled] = useState(false);
  const location = useLocation();

  /* ---------------- Scroll handling ---------------- */
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 1);
    window.addEventListener("scroll", onScroll);
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  /* ---------------- Theme ---------------- */
  const mainText = useColorModeValue("navy.700", "white");
  // Once the page scrolls under the floating header, make it frosted so
  // the content behind doesn't show through the title and icons.
  const restingBg = useColorModeValue(
    "rgba(244,247,254,0.2)",
    "rgba(11,20,55,0.5)"
  );
  const scrolledBg = useColorModeValue(
    "rgba(244,247,254,0.88)",
    "rgba(11,20,55,0.88)"
  );
  const solidBg = useColorModeValue(
    "rgba(244,247,254,0.97)",
    "rgba(11,20,55,0.97)"
  );

  /* ---------------- Brand text (route-based only) ---------------- */
  const brandText = useMemo(() => {
    if (!location?.pathname) return propBrandText || "Pages";

    const path = location.pathname.toLowerCase();

    if (path === "/admin" || path === "/admin/") return "Dashboard";
    if (path.includes("/dashboard")) return "Dashboard";
    if (path.includes("/guest-dashboard")) return "Dashboard";
    if (path.includes("/gallery")) return "Photos";
    if (path.includes("/videos")) return "Videos";
    if (path.includes("/guestbook")) return "Guestbook";
    if (path.includes("/canvatemplates")) return "Print Materials";
    if (path.includes("/profile")) return "Profile";
    if (
      path.includes("/edit-event") ||
      path.includes("/create-event") ||
      path.includes("/events/")
    ) {
      return "Event";
    }

    return propBrandText || "Pages";
  }, [location.pathname, propBrandText]);

  /* ---------------- Render ---------------- */
  return (
    <Box
      position="fixed"
      // Phones/small tablets: a full-width bar with a solid background, so
      // headings scroll cleanly underneath instead of looking cut off
      // around a narrow floating box. Wider screens keep the floating bar.
      top={{ base: 0, md: "16px", lg: "20px" }}
      left={{ base: 0, md: "30px" }}
      right={{ base: 0, md: "30px" }}
      w={{ base: "100%", md: "calc(100% - 60px)" }}
      minH="75px"
      display="flex"
      alignItems="center"
      justifyContent="center"
      bg={{ base: solidBg, md: scrolled ? scrolledBg : restingBg }}
      backdropFilter={scrolled ? "blur(14px)" : "none"}
      boxShadow={scrolled ? "0 6px 24px rgba(15,23,42,0.08)" : "none"}
      transition="background-color 0.2s, box-shadow 0.2s"
      borderRadius={{ base: "0 0 20px 20px", md: "16px" }}
      borderWidth={{ base: 0, md: "1.5px" }}
      borderColor="transparent"
      // Phones: less on top, since the title's line height already adds
      // space above the text, so it looks even with the menu below.
      p={{ base: "8px 14px 14px", md: "8px" }}
      zIndex="overlay"
    >
      <Flex
        w="100%"
        flexDirection={{ base: "column", md: "row" }}
        alignItems="center"
        justify={{ base: "center", md: "space-between" }}
        gap={{ base: "8px", md: 0 }}
      >
        {/* ---------- Brand ---------- */}
        <Box
          w={{ base: "100%", md: "auto" }}
          textAlign={{ base: "center", md: "left" }}
        >
          <Link
            color={mainText}
            fontWeight="bold"
            fontSize={{ base: "26px", md: "28px", lg: "34px" }}
            lineHeight="1.2"
            whiteSpace="nowrap"
            _hover={{ color: mainText, textDecoration: "none" }}
          >
            {brandText}
          </Link>
        </Box>

        {/* ---------- Actions ---------- */}
        <Box
          ml={{ base: 0, md: "auto" }}
          display="flex"
          alignItems="center"
          justifyContent={{ base: "center", md: "flex-end" }}
        >
          <AdminNavbarLinks
            onOpen={props.onOpen}
            logoText={props.logoText}
            secondary={secondary}
            fixed={props.fixed}
            scrolled={scrolled}
          />
        </Box>
      </Flex>

      {secondary && message ? (
        <Text color="white" mt={2}>
          {message}
        </Text>
      ) : null}
    </Box>
  );
}

AdminNavbar.propTypes = {
  brandText: PropTypes.string,
  secondary: PropTypes.bool,
  fixed: PropTypes.bool,
  onOpen: PropTypes.func,
  logoText: PropTypes.string,
  message: PropTypes.string,
};
