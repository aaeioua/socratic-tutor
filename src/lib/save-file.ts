/** Has the browser save this as a file. */
export function saveFile(name: string, content: Blob) {
  const address = URL.createObjectURL(content);
  const link = document.createElement("a");
  link.href = address;
  link.download = name;
  link.click();
  // Not at once, because the browser may not have begun to read it.
  setTimeout(() => URL.revokeObjectURL(address), 60_000);
}
