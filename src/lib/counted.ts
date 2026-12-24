export function counted(count: number, thing: string) {
  return `${count} ${thing}${count === 1 ? "" : "s"}`;
}
