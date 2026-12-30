"use client";

import { useAction, useMutation } from "convex/react";
import type { Infer } from "convex/values";
import { X } from "lucide-react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import type { problem as problemOf } from "../../convex/schema";
import { CheckedLines } from "@/components/checked-lines";
import { Photo } from "@/components/photo";
import { ProblemText } from "@/components/problem";
import { Button } from "@/components/ui/button";
import type { AddedPhoto } from "@/lib/draft";
import { messageOf } from "@/lib/message-of";
import { bytesOf } from "@/lib/shrink-photo";

export type ChangePhotos = (change: (photos: AddedPhoto[]) => AddedPhoto[]) => void;

/** The photos in the message box, each with what was read in it, for the Learner to check. */
export function AddedPhotos(props: { project: Id<"projects">; photos: AddedPhoto[]; onChange: ChangePhotos; disabled: boolean }) {
  const { project, photos, onChange, disabled } = props;
  const readPhotos = useAction(api.photos.read);
  const remove = useMutation(api.photos.remove);
  // The photos of the last request, and why it failed. Once those are taken out, neither matters.
  const [asked, setAsked] = useState<{ keys: number[]; problem?: Infer<typeof problemOf> }>();
  const unread = photos.filter((one) => one.read === undefined);
  if (photos.length === 0) return null;
  const current = unread.some(({ key }) => asked?.keys.includes(key)) ? asked : undefined;
  const problem = current?.problem;
  const isReading = current !== undefined && !problem;

  async function readAll() {
    const keys = unread.map(({ key }) => key);
    setAsked({ keys });
    // Another request may have been made since.
    const fail = (problem: Infer<typeof problemOf>) => setAsked((now) => (now?.keys === keys ? { keys, problem } : now));
    try {
      const answer = await readPhotos({ project, photos: unread.map(({ picture }) => bytesOf(picture)) });
      if (answer.problem) return fail(answer.problem);
      const found = new Map(keys.map((key, i) => [key, answer.read[i]]));
      onChange((now) =>
        now.map((one) => {
          const its = found.get(one.key);
          if (its === undefined) return one;
          return { ...one, read: its && { photo: its.photo, lines: its.text.split("\n") } };
        }),
      );
    } catch (error) {
      fail({ message: messageOf(error, "The photos couldn't be read.") });
    }
  }

  function takeOut({ key, read }: AddedPhoto) {
    onChange((now) => now.filter((one) => one.key !== key));
    // If this fails, it goes by itself within a day.
    if (read) remove({ photo: read.photo }).catch(() => undefined);
  }

  const several = unread.length > 1;
  return (
    <div className="mb-3 space-y-3">
      <ul aria-label="Photos to send" className="max-h-[calc(var(--app-height,100dvh)*0.4)] space-y-4 overflow-y-auto">
        {photos.map((one, i) => (
          <li key={one.key} className="relative md:flex md:items-start md:gap-3">
            <div className="shrink-0 md:w-56">
              <Photo src={one.picture} n={i + 1} className="max-h-48 max-w-full" />
            </div>
            <div className="min-w-0 flex-1 max-md:mt-2 md:pr-10">
              {one.read === null && (
                <p role="alert" className="text-sm text-destructive">
                  Nothing in this photo could be read. Take it out and add another one, closer or in better light.
                </p>
              )}
              {one.read && (
                <CheckedLines
                  lines={one.read.lines}
                  disabled={disabled}
                  onChange={(lines) =>
                    onChange((now) => now.map((it) => (it.key === one.key && it.read ? { ...it, read: { ...it.read, lines } } : it)))
                  }
                />
              )}
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={`Take out photo ${i + 1}`}
              disabled={disabled}
              onClick={() => takeOut(one)}
              className="absolute top-0 right-0"
            >
              <X />
            </Button>
          </li>
        ))}
      </ul>
      {photos.some((one) => one.read) && (
        <p className="text-sm text-muted-foreground">Check what was read. Press a line to correct it. The tutor gets this text.</p>
      )}
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          <ProblemText {...problem} />
        </p>
      )}
      {unread.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" disabled={isReading || disabled} onClick={() => void readAll()}>
            {problem ? "Try again" : several ? "Read the photos" : "Read the photo"}
          </Button>
          <p role="status" className="text-sm text-muted-foreground">
            {isReading ? "Reading…" : "You check the text before you send it."}
          </p>
        </div>
      )}
    </div>
  );
}
