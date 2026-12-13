import React, { useEffect, useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogOverlay,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogBody,
  AlertDialogFooter,
  Button,
  Text,
} from "@chakra-ui/react";

// In-page replacements for window.confirm / window.alert.
//
// The browser's own pop-ups are blocked or auto-answered by some in-app
// browsers (Instagram, Facebook, ...), where many guests open the event
// link; there "Delete" and "Leave event" would silently do nothing.
//
//   if (!(await confirmDialog({ title, message, confirmText, danger }))) return;
//   await alertDialog({ title, message });
//
// <ConfirmHost /> is mounted once, in src/index.js.

let show = null;

function open(kind, opts) {
  const o = typeof opts === "string" ? { message: opts } : opts || {};
  return new Promise((resolve) => {
    if (!show) {
      // Host not mounted (should not happen): fall back to the browser.
      if (kind === "alert") {
        window.alert(o.message || o.title || "");
        resolve(true);
      } else {
        resolve(window.confirm(o.message || o.title || ""));
      }
      return;
    }
    show({ kind, ...o, resolve });
  });
}

export const confirmDialog = (opts) => open("confirm", opts);
export const alertDialog = (opts) => open("alert", opts);

export default function ConfirmHost() {
  const [req, setReq] = useState(null);
  const cancelRef = useRef(null);

  useEffect(() => {
    show = (next) =>
      setReq((prev) => {
        if (prev) prev.resolve(false); // a newer question replaces an open one
        return next;
      });
    return () => {
      show = null;
    };
  }, []);

  const finish = (answer) => {
    if (!req) return;
    req.resolve(answer);
    setReq(null);
  };

  const isAlert = req?.kind === "alert";

  return (
    <AlertDialog
      isOpen={!!req}
      leastDestructiveRef={cancelRef}
      onClose={() => finish(false)}
      isCentered
    >
      <AlertDialogOverlay bg="blackAlpha.600">
        <AlertDialogContent bg="white" mx={4} borderRadius="2xl" maxW="sm">
          {req?.title && (
            <AlertDialogHeader fontSize="lg" fontWeight="700" pb={req.message ? 1 : 3}>
              {req.title}
            </AlertDialogHeader>
          )}
          {req?.message && (
            <AlertDialogBody pt={req.title ? 1 : 6}>
              <Text as="span" m={0} display="block" fontSize="sm" color="gray.600" whiteSpace="pre-line">
                {req.message}
              </Text>
            </AlertDialogBody>
          )}
          <AlertDialogFooter gap={3}>
            {!isAlert && (
              <Button ref={cancelRef} variant="ghost" onClick={() => finish(false)}>
                {req?.cancelText || "Cancel"}
              </Button>
            )}
            <Button
              ref={isAlert ? cancelRef : undefined}
              colorScheme={req?.danger ? "red" : undefined}
              bg={req?.danger ? undefined : "#EBD9A6"}
              _hover={req?.danger ? undefined : { bg: "#e2cb8a" }}
              color={req?.danger ? undefined : "gray.800"}
              onClick={() => finish(true)}
            >
              {req?.confirmText || "OK"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialogOverlay>
    </AlertDialog>
  );
}
