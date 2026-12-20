// Full-screen height that fits iPhone Safari: 100vh there includes the area
// behind the address/tool bars, which hides bottom controls. 100dvh is the
// visible height; browsers without dvh keep 100vh. Use as sx={FULL_HEIGHT}.
export const FULL_HEIGHT = {
  height: "100vh",
  "@supports (height: 100dvh)": { height: "100dvh" },
};
