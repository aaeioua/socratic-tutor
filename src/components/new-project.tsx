"use client";

import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { useRouter } from "next/navigation";
import { type SyntheticEvent, useState } from "react";
import { api } from "../../convex/_generated/api";
import { Page } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function NewProject() {
  const router = useRouter();
  const create = useMutation(api.projects.create);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function submit(event: SyntheticEvent) {
    event.preventDefault();
    setCreating(true);
    setProblem(undefined);
    try {
      router.push(`/projects/${await create({ name })}`);
    } catch (error) {
      setProblem(messageOf(error));
      setCreating(false);
    }
  }

  return (
    <Page title="New Project">
      <form
        onSubmit={(event) => void submit(event)}
        className="mx-auto w-full max-w-xl px-6 pt-[12vh]"
      >
        <label htmlFor="name" className="text-2xl font-semibold tracking-tight">
          What do you want to learn?
        </label>
        <div className="mt-4 flex gap-2">
          <Input
            id="name"
            autoFocus
            autoComplete="off"
            placeholder="For example: abstract algebra"
            value={name}
            onChange={(event) => setName(event.target.value)}
            aria-invalid={problem !== undefined}
            aria-describedby="name-note"
          />
          <Button type="submit" disabled={creating}>
            Create Project
          </Button>
        </div>
        <p
          id="name-note"
          role={problem && "alert"}
          className={
            problem ? "mt-2 text-sm text-destructive" : "mt-2 text-sm text-muted-foreground"
          }
        >
          {problem ?? "This becomes the Project's name."}
        </p>
      </form>
    </Page>
  );
}

function messageOf(error: unknown) {
  if (error instanceof ConvexError) return (error.data as { message: string }).message;
  return "The Project couldn't be created. Try again.";
}
