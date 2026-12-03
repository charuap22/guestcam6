import React from "react";
import { Box, Image } from "@chakra-ui/react";

// Shows an event's cover picture filling its box edge to edge.
// naturalOnMobile: on phones the picture keeps its own shape (full width,
// height follows the picture, capped at 70% of the screen) so there are no
// empty bands above or below it; from md up it fills the box.
export default function CoverImage({
  src,
  alt = "",
  naturalOnMobile = false,
  ...boxProps
}) {
  if (!src) return <Box bg="gray.100" {...boxProps} />;
  return (
    <Box position="relative" overflow="hidden" bg="gray.100" {...boxProps}>
      <Image
        src={src}
        alt={alt}
        display="block"
        w="100%"
        h={naturalOnMobile ? { base: "auto", md: "100%" } : "100%"}
        maxH={naturalOnMobile ? { base: "70vh", md: "none" } : undefined}
        objectFit="cover"
      />
    </Box>
  );
}
