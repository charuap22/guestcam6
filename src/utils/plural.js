// "1 photo" / "2 photos": `plural` is the plural word or phrase
// ("photos", "guestbook messages"); its trailing "s" is dropped for 1.
export function countLabel(count, plural) {
  return Number(count) === 1 ? plural.replace(/s$/, "") : plural;
}
