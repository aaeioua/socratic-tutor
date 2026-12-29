"use client";

import { useMutation } from "convex/react";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { useId, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { messageOf } from "@/lib/message-of";

type Settings = FunctionReturnType<typeof api.teachingSettings.get>;
type Change = FunctionArgs<typeof api.teachingSettings.change>;
type Name = keyof Settings["everyProject"];
type Setting<N extends Name = Name> = {
  [K in N]: { name: K; title: string; about: string; options: [value: Settings["everyProject"][K], text: string][] };
}[N];

const SETTINGS: Setting[] = [
  {
    name: "explainAfter",
    title: "Explain in full",
    about: "Until then, the tutor gives hints. “Just tell me” gets you the answer at any time.",
    options: [
      [1, "After 1 failed reply"],
      [2, "After 2 failed replies"],
      [3, "After 3 failed replies"],
      [4, "After 4 failed replies"],
      [5, "After 5 failed replies"],
      ["asked", "Only when I ask"],
    ],
  },
  {
    name: "asksReasons",
    title: "Ask for the reason after a right answer",
    about:
      "If off, the tutor gives the reason itself and goes on. An answer without its reason still isn't counted, so you only pass a part with an answer that has it.",
    options: [
      [true, "On"],
      [false, "Off"],
    ],
  },
  {
    name: "leadsNewThread",
    title: "Who leads a new thread",
    about: "Threads you have already keep theirs, and you can switch in any of them. In a review, the tutor always leads.",
    options: [
      ["learner", "You"],
      ["tutor", "The tutor"],
    ],
  },
];

const FOLLOWS = "same";

/** The settings for the steps, for this Project or for every one. Each is saved when it is changed. */
export function TeachingSettings({ project, settings }: { project?: Id<"projects">; settings: Settings }) {
  const id = useId();

  return (
    <section aria-labelledby={id} className="mt-10 border-t pt-6">
      <h2 id={id} className="font-semibold">
        What the tutor does
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        The first two hold from your next message, in every thread{project && " of this project"}. The last is for threads you begin from
        now on.
      </p>
      {SETTINGS.map((setting) => (
        <OneSetting key={setting.name} project={project} settings={settings} setting={setting} />
      ))}
    </section>
  );
}

function OneSetting(props: { project?: Id<"projects">; settings: Settings; setting: Setting }) {
  const { project, settings, setting } = props;
  const { name, title, about, options } = setting;
  const id = useId();
  const [problem, setProblem] = useState<string>();
  const save = useMutation(api.teachingSettings.change).withOptimisticUpdate((store, change) => {
    for (const { args, value } of store.getAllQueries(api.teachingSettings.get)) {
      if (value && (!change.project || change.project === args.project)) {
        store.setQuery(api.teachingSettings.get, args, changed(value, change));
      }
    }
  });
  const everywhere = settings.everyProject[name];
  const chosen = project ? settings.project[name] : everywhere;

  async function choose(text: string) {
    setProblem(undefined);
    const value = options.find(([value]) => String(value) === text)?.[0] ?? null;
    try {
      await save({ project, [name]: value });
    } catch (error) {
      setProblem(messageOf(error, "That couldn't be changed. Try again."));
    }
  }

  return (
    <div className="mt-6">
      <label htmlFor={id} className="block text-sm font-medium">
        {title}
      </label>
      <select
        id={id}
        aria-describedby={`${id}-about`}
        value={chosen === undefined ? FOLLOWS : String(chosen)}
        onChange={(event) => void choose(event.target.value)}
        className="mt-2 h-9 w-full rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        {project && <option value={FOLLOWS}>Same as every project: {textOf(setting, everywhere)}</option>}
        {options.map(([value, text]) => (
          <option key={text} value={String(value)}>
            {text}
          </option>
        ))}
      </select>
      <p id={`${id}-about`} className="mt-2 text-sm text-muted-foreground">
        {about}
      </p>
      {problem && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}

/** The value beside "Same as every Project". */
function textOf({ options }: Setting, chosen: Settings["everyProject"][Name]) {
  const text = options.find(([value]) => value === chosen)?.[1] ?? "";
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/** The settings as they will be, until the server has answered. */
function changed({ everyProject, project }: Settings, { project: forOne, ...change }: Change): Settings {
  if (!forOne) return { everyProject: { ...everyProject, ...withoutNull(change) }, project };
  const kept = Object.fromEntries(Object.entries(project).filter(([name]) => !(name in change)));
  return { everyProject, project: { ...kept, ...withoutNull(change) } };
}

function withoutNull(change: Omit<Change, "project">): Settings["project"] {
  return Object.fromEntries(Object.entries(change).filter(([, value]) => value !== null));
}
