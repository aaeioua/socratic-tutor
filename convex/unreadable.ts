/** A reason that trying the same file again won't change, in words for the Learner. */
export class Unreadable extends Error {}

export const DAMAGED = "This file is damaged. Download or export it again, then add the new copy.";

export const TOO_LARGE = "This book unpacks to more than the app can read, which is 300 MB, with 60 MB of text. Its file may be made wrongly.";
