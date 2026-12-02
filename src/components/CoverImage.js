import React from "react";
import { Box, Image } from "@chakra-ui/react";

// Shows an event's cover picture whole (never cropped, whatever its shape),
// with a blurred copy of the same picture filling the spare space.
export default function CoverImage({ src, alt = "", ...boxProps }) {
  if (!src) return <Box bg="gray.100" {...boxProps} />;
  return (
    <Box position="relative" overflow="hidden" bg="gray.800" {...boxProps}>
      <Box
        position="absolute"
        top="-30px"
        right="-30px"
        bottom="-30px"
        left="-30px"
        backgroundImage={`url("${src}")`}
        backgroundSize="cover"
        backgroundPosition="center"
        filter="blur(24px)"
        opacity={0.7}
        aria-hidden="true"
      />
      <Image
        src={src}
        alt={alt}
        position="relative"
        w="100%"
        h="100%"
        objectFit="contain"
      />
    </Box>
  );
}
