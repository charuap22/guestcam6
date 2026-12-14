import React, { useState, useEffect, useRef } from "react";

import TCT_DigitalGuestbook_10x15cm from "../assets/canva/TCT_DigitalGuestbook_10x15cm.jpg";
import TCT_ISpy_10x15 from "../assets/canva/TCT_ISpy_10x15.jpg";
import TCT_Sharethelove_10x15cm from "../assets/canva/TCT_Sharethelove_10x15cm.jpg";
import TCT_Capturethelove_10x15cm from "../assets/canva/TCT_Capturethelove_10x15cm.jpg";

import TCT_DigitalGuestbook_10x10cm from "../assets/canva/TCT_DigitalGuestbook_10x10cm.jpg";
import TCT_ISpy_10x10cm from "../assets/canva/TCT_ISpy_10x10cm.jpg";
import TCT_Sharethelove_10x10cm from "../assets/canva/TCT_Sharethelove_10x10cm.jpg";
import TCT_Capturethelove_10x10cm from "../assets/canva/TCT_Capturethelove_10x10cm.jpg";

import PS_DigitalGuestbook_20x20cm from "../assets/canva/PS_DigitalGuestbook_20x20cm.jpg";
import PS_ISpy_20x20cm from "../assets/canva/PS_ISpy_20x20cm.jpg";
import PS_Sharethelove_20x20cm from "../assets/canva/PS_Sharethelove_20x20cm.jpg";
import PS_Capturethelove_20x20cm from "../assets/canva/PS_Capturethelove_20x20cm.jpg";

import ST_DigitalGuestbook_50x65cm from "../assets/canva/ST_DigitalGuestbook_50x65cm.jpg";
import ST_ISpy_50x65cm from "../assets/canva/ST_ISpy_50x65cm.jpg";
import ST_Sharethelove_50x65cm from "../assets/canva/ST_Sharethelove_50x65cm.jpg";
import ST_Capturethelove_50x65cm from "../assets/canva/ST_Capturethelove_50x65cm.jpg";

import BusinessCard_Capturethelove from "../assets/canva/BusinessCard_Capturethelove.jpg";
import BusinessCard_ISpy from "../assets/canva/BusinessCard_ISpy.jpg";
import BusinessCard_Sharethelove from "../assets/canva/BusinessCard_Sharethelove.jpg";
import BusinessCard_vertical_Capturethelove from "../assets/canva/BusinessCard_vertical_Capturethelove.jpg";
import BusinessCard_vertical_DigitalGuestbook from "../assets/canva/BusinessCard_vertical_Capturethelove.jpg";

import {
  Box,
  Center,
  Flex,
  HStack,
  Image,
  SimpleGrid,
  Heading,
  Text,
} from "@chakra-ui/react";
import { useParams } from "react-router-dom";
import { Link } from "react-router-dom";
const CanvaTemplates = () => {
  const { type } = useParams();
  const [error, setError] = useState(false);
const templatesRef = useRef(null);

  const srces_10x15_1s = [
    {
      image: TCT_DigitalGuestbook_10x15cm,
      link: "https://www.canva.com/design/DAFwED47owY/D_EQAQPw4QFSJtSQHtmIwA/edit?utm_content=DAFwED47owY&utm_campaign=designshare&utm_medium=link2&utm_source=sharebutton",
    },
    {
      image: TCT_Sharethelove_10x15cm,
      link: "https://www.canva.com/design/DAFwDt0bFVY/3opbeQWz4WqjxSIx0p-ySA/edit?utm_content=DAFwDt0bFVY&utm_campaign=designshare&utm_medium=link2&utm_source=sharebutton",
    },
    {
      image: TCT_Capturethelove_10x15cm,
      link: "https://www.canva.com/design/DAFvx4LBJ0c/OiMroKQ39TE-UjL86ptFqw/edit?utm_content=DAFvx4LBJ0c&utm_campaign=designshare&utm_medium=link2&utm_source=sharebutton",
    },
  ];
  const srces_10x15_2s = [
    {
      image: TCT_ISpy_10x15,
      link: "https://www.canva.com/design/DAFv30FD7Zo/VI60mZSpg4OvBMwWq2YSTg/edit?utm_content=DAFv30FD7Zo&utm_campaign=designshare&utm_medium=link2&utm_source=sharebuttont",
    },
  ];
  const srces_10x10_1s = [
    {
      image: TCT_DigitalGuestbook_10x10cm,
      link: "https://www.canva.com/design/DAFwEO0263U/jtMmQPZGexsrqfBUbw-PQg/edit?utm_content=DAFwEO0263U&utm_campaign=designshare&utm_medium=link2&utm_source=sharebutton",
    },
    {
      image: TCT_Sharethelove_10x10cm,
      link: "https://www.canva.com/design/DAFwDqqZDhk/MI0kPyU3HsCP_27qhB8CrA/edit?utm_content=DAFwDqqZDhk&utm_campaign=designshare&utm_medium=link2&utm_source=sharebutton",
    },
    {
      image: TCT_Capturethelove_10x10cm,
      link: "https://www.canva.com/design/DAFvx3noxec/-2Ytgev1YFQsS324ZFlJ6A/edit?utm_content=DAFvx3noxec&utm_campaign=designshare&utm_medium=link2&utm_source=sharebutton",
    },
  ];
  const srces_10x10_2s = [
    {
      image: TCT_ISpy_10x10cm,
      link: "https://www.canva.com/design/DAFv-y1jQ-U/FKzmu9-bFkyAYQS4FFzOkg/edit?utm_content=DAFv-y1jQ-U&utm_campaign=designshare&utm_medium=link2&utm_source=sharebutton",
    },
  ];

  const srces_20x20_1s = [
    {
      image: PS_DigitalGuestbook_20x20cm,
      link: "https://www.canva.com/design/DAFwEG9_x5Y/Zwwsnso54enJidCMyutNlg/edit?utm_content=DAFwEG9_x5Y&utm_campaign=designshare&utm_medium=link2&utm_source=sharebutton",
    },
    {
      image: PS_Sharethelove_20x20cm,
      link: "https://www.canva.com/design/DAFwDwReJb8/WpLkcNgRlzH4K-SNnJjfSg/edit?utm_content=DAFwDwReJb8&utm_campaign=designshare&utm_medium=link2&utm_source=sharebutton",
    },
    {
      image: PS_Capturethelove_20x20cm,
      link: "https://www.canva.com/design/DAFvx1h2nUo/PWg-coPJ2qRQEpBXeLdM0A/edit?utm_content=DAFvx1h2nUo&utm_campaign=designshare&utm_medium=link2&utm_source=sharebutton",
    },
  ];
  const srces_20x20_2s = [
    {
      image: PS_ISpy_20x20cm,
      link: "https://www.canva.com/design/DAFv_EsMGbI/DwLhEi3SFAi5nywX3Mlf-w/edit?utm_content=DAFv_EsMGbI&utm_campaign=designshare&utm_medium=link2&utm_source=sharebutton",
    },
  ];
  const srces_50x65_1s = [
    {
      image: ST_DigitalGuestbook_50x65cm,
      link: "https://www.canva.com/design/DAFwEJNwKTo/BVpQXrFy19iqnJh9NTT9Jw/edit?utm_content=DAFwEJNwKTo&utm_campaign=designshare&utm_medium=link2&utm_source=sharebutton",
    },
    {
      image: ST_Sharethelove_50x65cm,
      link: "https://www.canva.com/design/DAFwDr7ODHI/S0oiNIVFJbvcO13w7hXOEg/edit?utm_content=DAFwDr7ODHI&utm_campaign=designshare&utm_medium=link2&utm_source=sharebutton",
    },
    {
      image: ST_Capturethelove_50x65cm,
      link: "https://www.canva.com/design/DAFvx_3DmbM/yn07R65qHUjKGpAr6tfr-A/edit?utm_content=DAFvx_3DmbM&utm_campaign=designshare&utm_medium=link2&utm_source=sharebutton",
    },
  ];
  const srces_50x65_2s = [
    {
      image: ST_ISpy_50x65cm,
      link: "https://www.canva.com/design/DAFv_J2O6D0/mOFLXlUaQmA2-XcBJwOMuQ/edit?utm_content=DAFv_J2O6D0&utm_campaign=designshare&utm_medium=link2&utm_source=sharebutton",
    },
  ];
  const srces_BusinessCard_1s = [
    {
      image: BusinessCard_vertical_Capturethelove,
      link: "https://www.canva.com/design/DAFvx3PP33k/ZVtjxYUh-4CPKnJO7skOOg/edit?utm_content=DAFvx3PP33k&utm_campaign=designshare&utm_medium=link2&utm_source=sharebutton",
    },
    {
      image: BusinessCard_Sharethelove,
      link: "https://www.canva.com/design/DAFwD0uZrOk/O1ec40SZ-t4YqxtGEhyiVw/edit?utm_content=DAFwD0uZrOk&utm_campaign=designshare&utm_medium=link2&utm_source=sharebutton",
    },
    {
      image: BusinessCard_Capturethelove,
      link: "https://www.canva.com/design/DAFvxzQShEg/UcLP39IhE-JIhiwGNWOeSg/edit?utm_content=DAFvxzQShEg&utm_campaign=designshare&utm_medium=link2&utm_source=sharebutton",
    },
    {
      image: BusinessCard_vertical_DigitalGuestbook,
      link: "https://www.canva.com/design/DAFwEDrCuag/1XuEc_n9Q6KBmVaksoqL6A/edit?utm_content=DAFwEDrCuag&utm_campaign=designshare&utm_medium=link2&utm_source=sharebutton",
    },
  ];
  const srces_BusinessCard_2s = [
    {
      image: BusinessCard_ISpy,
      link: "https://www.canva.com/design/DAFv-9wO304/3BgJUySccAuDVZ4Eda7ocQ/edit?utm_content=DAFv-9wO304&utm_campaign=designshare&utm_medium=link2&utm_source=sharebutton",
    },
  ];
  let srces_1sided = [];
  let srces_2sided = [];
  let title = "";

  if (type == "10x15") {
    srces_1sided = srces_10x15_1s;
    srces_2sided = srces_10x15_2s;
    title = "Table cards (10 × 15 cm)";
  } else if (type == "20x20") {
    srces_1sided = srces_20x20_1s;
    srces_2sided = srces_20x20_2s;
    title = "Photobooth signs (20 × 20 cm)";
  } else if (type == "10x10") {
    srces_1sided = srces_10x10_1s;
    srces_2sided = srces_10x10_2s;
    title = "Table cards (10 × 10 cm)";
  } else if (type == "50x65") {
    srces_1sided = srces_50x65_1s;
    srces_2sided = srces_50x65_2s;
    title = "Large signage (50 × 65 cm)";
  } else if (type == "BusinessCard") {
    srces_1sided = srces_BusinessCard_1s;
    srces_2sided = srces_BusinessCard_2s;
    title = "Take-home QR code cards (business card size)";
  } else {
    title = "";
  }

  useEffect(() => {
    if (type && templatesRef.current) {
      templatesRef.current.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  }, [type]);

  const sizes = [
    { type: "10x15", label: "Table cards", size: "10 × 15 cm", count: srces_10x15_1s.length + srces_10x15_2s.length },
    { type: "10x10", label: "Table cards", size: "10 × 10 cm", count: srces_10x10_1s.length + srces_10x10_2s.length },
    { type: "20x20", label: "Photobooth signs", size: "20 × 20 cm", count: srces_20x20_1s.length + srces_20x20_2s.length },
    { type: "50x65", label: "Large signage", size: "50 × 65 cm", count: srces_50x65_1s.length + srces_50x65_2s.length },
    { type: "BusinessCard", label: "Take-home cards", size: "Business card", count: srces_BusinessCard_1s.length + srces_BusinessCard_2s.length },
  ];
  const total = sizes.reduce((n, s) => n + s.count, 0);

  return (
    <>
      <Flex
        textAlign={"center"}
        mt={{ base: 16, md: 20 }}
        justifyContent={"center"}
        direction={"column"}
        width={"full"}
        overflow={"hidden"}
      >
        <Box width={"100%"} maxW="1100px" px={{ base: 4, md: 8 }} margin={"auto"}>
          <Heading as="h1" m={0} fontSize={{ base: "2xl", md: "4xl" }} color="gray.800">
            Print your QR code
          </Heading>
          <Text m={0} mt={3} mx="auto" maxW="640px" color="gray.600" fontSize={{ base: "md", md: "lg" }}>
            {total} ready-made Canva designs for table cards, signs and
            take-home cards. Add your QR code, your names and a message, then
            print them at home or at any print shop.
          </Text>

          <HStack justify="center" spacing={{ base: 2, md: 4 }} mt={5} flexWrap="wrap" rowGap={2}>
            {["Pick a design", "Open it in Canva", "Add your QR code & names", "Print"].map((step, i) => (
              <HStack key={step} spacing={2}>
                <Center w="24px" h="24px" rounded="full" bg="#b8962e" color="white" fontSize="xs" fontWeight="bold" flexShrink={0}>
                  {i + 1}
                </Center>
                <Text as="span" m={0} fontSize="sm" fontWeight="semibold" color="gray.700">
                  {step}
                </Text>
              </HStack>
            ))}
          </HStack>

          <Text m={0} mt={4} fontSize="sm" color="gray.500">
            You'll need a free Canva account. Download your QR code from the
            dashboard first.
          </Text>

          <SimpleGrid columns={{ base: 2, md: 5 }} spacing={{ base: 3, md: 4 }} mt={8}>
            {sizes.map((s, i) => {
              const active = type === s.type;
              // Odd one out on the 2-column phone grid: span the full row.
              const last = i === sizes.length - 1;
              return (
                <Box
                  key={s.type}
                  as={Link}
                  to={`/admin/canvatemplates/${s.type}`}
                  gridColumn={last ? { base: "1 / -1", md: "auto" } : undefined}
                  bg={active ? "#fbf5e4" : "white"}
                  borderWidth="2px"
                  borderColor={active ? "#b8962e" : "gray.100"}
                  rounded="2xl"
                  shadow="sm"
                  px={3}
                  py={4}
                  textAlign="center"
                  transition="all .2s"
                  _hover={{ shadow: "md", transform: "translateY(-2px)", textDecoration: "none" }}
                >
                  <Text as="span" m={0} display="block" fontWeight="bold" color="gray.800">
                    {s.label}
                  </Text>
                  <Text as="span" m={0} display="block" fontSize="sm" color="gray.500">
                    {s.size}
                  </Text>
                  <Text as="span" m={0} mt={2} display="inline-block" fontSize="xs" fontWeight="semibold" color="#8a6d1f" bg="#f3ead0" px={2} py={0.5} rounded="full">
                    {s.count} designs
                  </Text>
                </Box>
              );
            })}
          </SimpleGrid>

          {!type && (
            <Text m={0} mt={8} color="gray.500">
              Choose a size above to see its designs.
            </Text>
          )}

          {title && (
            <Box ref={templatesRef} scrollMarginTop="110px" pt={10} pb={4}>
              <Heading as="h2" m={0} size="lg" color="gray.800">
                {title}
              </Heading>
              <Text m={0} mt={2} fontSize="sm" color="gray.500">
                Choose a design to open it in Canva.
              </Text>
            </Box>
          )}
        </Box>
        {error && <p className="error">{error}</p>}
        <SimpleGrid
          columns={{ base: 2, md: 2, lg: 3, xl: 3 }}
          padding={"10px"}
          spacing={{ base: 3, md: 10 }}
          w="100%"
          maxW="1100px"
          mx="auto"
        >
          {srces_1sided.map((src) => (
            <a key={src.image} href={src.link} target="_blank" rel="noreferrer">
              <Image
                w="100%"
                borderRadius="xl"
                mb={2}
                d="inline-block"
                src={src.image}
                alt="Print design"
              />
            </a>
          ))}
        </SimpleGrid>
        <SimpleGrid
          columns={{ base: 1, md: 2, lg: 2, xl: 2 }}
          padding={"10px"}
          spacing={{ base: 4, md: 10 }}
          w="100%"
          maxW="1100px"
          mx="auto"
        >
          {srces_2sided.map((src) => (
            <a key={src.image} href={src.link} target="_blank" rel="noreferrer">
              <Image
                w="100%"
                borderRadius="xl"
                mb={2}
                d="inline-block"
                src={src.image}
                alt={src.image}
              />
            </a>
          ))}
        </SimpleGrid>
      </Flex>
    </>
  );
};

export default CanvaTemplates;
