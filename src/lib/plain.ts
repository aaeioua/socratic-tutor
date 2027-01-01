/** Without case and accents, which many leave out when they search. */
function plain(text: string) {
  return text.normalize("NFKD").replaceAll(/\p{M}/gu, "").toLowerCase();
}

/** Says of any text whether it has each of the words that were typed. Nothing typed is in every text. */
export function finder(typed: string) {
  const wanted = plain(typed).split(/\s+/).filter(Boolean);
  return (text: string) => wanted.every((word) => plain(text).includes(word));
}
