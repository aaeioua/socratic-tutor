"use client";

import { useAction, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useId } from "react";
import type { ReactNode } from "react";
import { api } from "../../convex/_generated/api";
import { dollars } from "../../convex/spendingLimit";
import { counted } from "@/lib/counted";
import { useLook } from "@/lib/use-look";
import { useNow } from "@/lib/use-now";

type Spent = FunctionReturnType<typeof api.spending.get>;
type Paid = NonNullable<Spent["paid"]>;
type Plan = NonNullable<NonNullable<Spent["claude"]>["plan"]>;

const JOBS: Record<Paid["jobs"][number]["job"], string> = {
  tutoring: "Tutoring",
  concept_map: "Building the concept map",
  reading: "Reading pages",
};

/** What this month cost, or what was used where nothing is charged for a request, and the months before. */
export function Spending() {
  const spent = useQuery(api.spending.get);
  if (!spent) {
    return (
      <p role="status" className="text-muted-foreground">
        Loading…
      </p>
    );
  }
  const { month, paid, free, ollama, claude, earlier } = spent;
  const isUnused = !paid && !claude && free === undefined && ollama === undefined;
  return (
    <>
      <p className="text-muted-foreground">
        {isUnused
          ? "Nothing has been used yet. Once a model has answered, this shows what it cost or how much of it you used."
          : "What you used over all your projects, also those that you deleted. Months are in UTC."}
      </p>
      {paid && <OnOpenRouter {...paid} month={month} />}
      {free !== undefined && (
        <Section title="Free models on OpenRouter">
          <Requests count={free} month={month} />
        </Section>
      )}
      {claude && <OnClaude plan={claude.plan} />}
      {ollama !== undefined && (
        <Section title="Ollama">
          <Requests count={ollama} month={month} />
        </Section>
      )}
      {earlier.length > 0 && (
        <Section title="Earlier months">
          <Rows rows={earlier.map((one) => ({ id: one.month, name: nameOf(one.month), value: inAll(one) }))} />
        </Section>
      )}
    </>
  );
}

function OnOpenRouter({ month, charge, projects, jobs, outside }: Paid & { month: string }) {
  const { problem } = useLook(useAction(api.openRouterKey.refresh), "The app couldn't look up what your key was used for outside it.");
  return (
    <Section title="OpenRouter">
      <p className="mt-1 text-4xl font-semibold tabular-nums">{amount(charge)}</p>
      <p className="mt-1 text-sm text-muted-foreground">charged in {nameOf(month)}</p>
      {projects.length > 0 && (
        <Part title="By project">
          <Rows
            rows={projects.map(({ project, name, isDeleted, charge }) => ({
              id: project ?? "none",
              name: (
                <>
                  {project ? (name ?? "A project") : "Tests of models"}
                  {isDeleted && <span className="text-muted-foreground"> (deleted)</span>}
                </>
              ),
              value: amount(charge),
            }))}
          />
        </Part>
      )}
      <Part title="By job">
        <Rows rows={jobs.map(({ job, charge }) => ({ id: job, name: JOBS[job], value: amount(charge) }))} />
      </Part>
      {outside !== undefined && (
        <Part title="Outside the app">
          <Rows rows={[{ id: "outside", name: "Other use of your key this month", value: amount(outside) }]} />
          <p className="mt-2 text-sm text-muted-foreground">This isn&apos;t part of the amounts above.</p>
        </Part>
      )}
      <Problem>{problem}</Problem>
    </Section>
  );
}

function OnClaude({ plan }: { plan?: Plan }) {
  const { problem, isLooking } = useLook(useAction(api.spending.lookAtClaude), "The app couldn't look up how much of your allowance is used.");
  return (
    <Section title="Claude Pro">
      {plan && (
        <>
          <Allowance name="Five-hour allowance" {...plan.fiveHours} />
          <Allowance name="Weekly allowance" {...plan.week} />
          <p className="mt-3 text-sm text-muted-foreground">
            As of {inWords(plan.seenAt)}. It includes what you use of your Claude plan outside the app.
          </p>
        </>
      )}
      {!plan && isLooking && (
        <p role="status" className="mt-2 text-sm text-muted-foreground">
          Asking Claude Code…
        </p>
      )}
      <Problem>{problem}</Problem>
    </Section>
  );
}

/** How much of an allowance was used. It isn't always known. */
function Allowance({ name, used, returnsAt }: { name: string; used?: number; returnsAt?: number }) {
  const id = useId();
  const now = useNow();
  if (used === undefined) return null;
  const hasReturned = returnsAt !== undefined && returnsAt <= now;
  return (
    <div className="mt-3 text-sm">
      <div className="flex justify-between gap-4">
        <span id={id}>{name}</span>
        <span className="tabular-nums">{Math.round(used)}% used</span>
      </div>
      <div
        role="meter"
        aria-labelledby={id}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, Math.round(used))}
        className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted"
      >
        <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, used)}%` }} />
      </div>
      {returnsAt !== undefined && (
        <p className="mt-1 text-muted-foreground">{hasReturned ? `It has returned since, on ${inWords(returnsAt)}.` : `It returns on ${inWords(returnsAt)}.`}</p>
      )}
    </div>
  );
}

function Requests({ count, month }: { count: number; month: string }) {
  return (
    <p className="mt-1 text-sm">
      {counted(count, "request")} in {nameOf(month)}
    </p>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="mt-8">
      <h2 id={id} className="font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <h3 className="mt-5 text-sm font-medium">{title}</h3>
      {children}
    </>
  );
}

function Rows({ rows }: { rows: { id: string; name: ReactNode; value: string }[] }) {
  return (
    <dl className="mt-1 divide-y border-y text-sm">
      {rows.map(({ id, name, value }) => (
        <div key={id} className="flex justify-between gap-4 py-2">
          <dt className="min-w-0 wrap-anywhere">{name}</dt>
          <dd className="text-right tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Problem({ children }: { children?: string }) {
  if (!children) return null;
  return (
    <p role="alert" className="mt-3 text-sm text-destructive">
      {children}
    </p>
  );
}

// A single request often costs less than a cent. Below the second, it is only what adding up leaves.
const CENT = 0.01;
const NOTHING = 1e-9;
const amount = (charge: number) => (charge > NOTHING && charge < CENT ? "under $0.01" : dollars(charge));

/** What was used in one month, of each kind that was. */
function inAll({ charge, free, ollama }: Spent["earlier"][number]) {
  const all = [
    charge !== undefined && amount(charge),
    free !== undefined && counted(free, "free request"),
    ollama !== undefined && `${counted(ollama, "request")} to Ollama`,
  ];
  return all.filter(Boolean).join(", ");
}

/** "January 2027" for 2027-01. */
const nameOf = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en", { month: "long", year: "numeric", timeZone: "UTC" });

const inWords = (time: number) => new Date(time).toLocaleString();
