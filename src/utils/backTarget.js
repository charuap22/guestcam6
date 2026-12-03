// Where the Back button on Sign in / Sign up goes: back to the public page
// the visitor came from (passed as ?redirect=, e.g. /pricing), otherwise the
// homepage. Never browser-history "back", which bounced between Sign in and
// Sign up or left the site.
const PUBLIC_PAGES = ["/", "/pricing", "/about", "/howitworks", "/usecases"];

export function backTarget(redirectTo) {
  const path = typeof redirectTo === "string" ? redirectTo.split("?")[0] : "";
  return PUBLIC_PAGES.includes(path) ? path : "/";
}
