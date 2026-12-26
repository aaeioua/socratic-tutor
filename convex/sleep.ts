export function sleep(ms: number) {
  return new Promise<undefined>((resolve) => void setTimeout(() => resolve(undefined), ms));
}
