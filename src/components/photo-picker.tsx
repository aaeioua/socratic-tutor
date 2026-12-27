"use client";

import { ImagePlus } from "lucide-react";
import { useRef } from "react";
import type { ComponentProps } from "react";
import { MAX_PHOTOS } from "../../convex/photoReading";
import type { ChangePhotos } from "@/components/added-photos";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { AddedPhoto } from "@/lib/draft";
import { useTouch } from "@/lib/phone";
import { PhotoRefused, shrinkPhoto } from "@/lib/shrink-photo";

type PhotoPickerProps = {
  photos: AddedPhoto[];
  onChange: ChangePhotos;
  /** Just before the phone's camera or the window with the files opens. */
  onOpen: () => void;
  onDone: () => void;
  onProblem: (problem?: string) => void;
  /** Whether photos are still being made smaller. */
  isAdding: boolean;
  onAdding: (isAdding: boolean) => void;
  disabled: boolean;
};

/** The button that adds photos. On a phone it offers the camera too. */
export function PhotoPicker(props: PhotoPickerProps) {
  const { photos, onChange, onOpen, onDone, onProblem, isAdding, onAdding, disabled } = props;
  const isTouch = useTouch();
  const files = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const isOff = disabled || isAdding || photos.length >= MAX_PHOTOS;

  async function add(chosen: File[]) {
    onProblem();
    onAdding(true);
    const problems: string[] = [];
    const room = MAX_PHOTOS - photos.length;
    if (chosen.length > room) problems.push(`A message can have ${MAX_PHOTOS} photos at most.`);
    // One after the other, because a phone may not have the memory for three large ones.
    for (const file of chosen.slice(0, room)) {
      try {
        const picture = await shrinkPhoto(file);
        onChange((now) => [...now, { key: Math.random(), picture }]);
      } catch (error) {
        problems.push(error instanceof PhotoRefused ? error.message : `“${file.name}” couldn't be added. Try again.`);
      }
    }
    if (problems.length > 0) onProblem(problems.join(" "));
    onAdding(false);
    onDone();
  }

  function open(input: HTMLInputElement | null) {
    onOpen();
    input?.click();
  }

  return (
    <>
      {isTouch ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <AddButton disabled={isOff} />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start">
            <DropdownMenuItem onSelect={() => open(camera.current)}>Take a photo</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => open(files.current)}>Choose photos</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <AddButton disabled={isOff} onClick={() => open(files.current)} />
      )}
      <PhotoInput ref={files} multiple onChosen={(chosen) => void add(chosen)} />
      <PhotoInput ref={camera} capture="environment" onChosen={(chosen) => void add(chosen)} />
    </>
  );
}

function AddButton(props: ComponentProps<typeof Button>) {
  return (
    <Button type="button" variant="outline" size="icon" aria-label="Add photos" title="Add photos of your work" {...props}>
      <ImagePlus />
    </Button>
  );
}

function PhotoInput({ onChosen, ...input }: { onChosen: (files: File[]) => void } & ComponentProps<"input">) {
  return (
    <input
      type="file"
      accept="image/*"
      hidden
      {...input}
      onChange={({ target }) => {
        const chosen = [...(target.files ?? [])];
        // So that choosing the same file again counts as a change.
        target.value = "";
        onChosen(chosen);
      }}
    />
  );
}
