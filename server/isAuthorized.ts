import type http from "node:http";
import { isSame } from "./lock.ts";

/** Whether a request to one of the app's inner addresses comes from someone who knows their secret, which only Convex does. */
export const isAuthorized = (req: http.IncomingMessage, secret: string) => isSame(req.headers.authorization ?? "", `Bearer ${secret}`);
