"use client";

import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ArrowLeft } from "lucide-react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { nextReview } from "../../convex/reviewDates";
import { Choice } from "@/components/choice";
import { ConceptMap, draftedHeading, goalFirst } from "@/components/concept-map";
import { DeletedConcepts } from "@/components/delete-concept";
import { EditConcept } from "@/components/edit-concept";
import { ConceptRecord, NextReview, StatusText } from "@/components/mastery";
import { WorkOnThis } from "@/components/next-step";
import { NotTheSameIn, TaughtIn } from "@/components/not-the-same";
import { ChapterHeading, chaptersToList, StartsOnClaude, whyNoChapters } from "@/components/start-chapter";
import { TaughtFrom } from "@/components/taught-from";
import { Button } from "@/components/ui/button";
import { useToday } from "@/lib/calendar";
import { useConceptsView } from "@/lib/concepts-view";
import { useNarrow } from "@/lib/phone";
import type { ChapterShown } from "@/lib/reader";
import { cn } from "@/lib/utils";

type Concept = FunctionReturnType<typeof api.concepts.list>[number];
type Source = FunctionReturnType<typeof api.sources.list>[number];

/** The Project's Concepts under their Chapters and its goal, listed or drawn, those of one Chapter, or the chosen one: its details, or where it is edited. */
export function Concepts(props: {
  project: Id<"projects">;
  sources: Source[];
  chapter?: ChapterShown;
  chosen?: Id<"concepts">;
  isEditing: boolean;
  /** Where the details lead back to, if that isn't the Chapter or all the Concepts. */
  backTo?: string;
  onChoose: (concept?: Id<"concepts">) => void;
  onEdit: (isEditing: boolean) => void;
  onShowAll: () => void;
}) {
  const { sources, chapter, chosen, isEditing, backTo, onChoose, onEdit, onShowAll } = props;
  const concepts = useQuery(api.concepts.list, { project: props.project });
  const [view, chooseView] = useConceptsView();
  // A phone has no room for the map.
  const narrow = useNarrow();
  if (!concepts) return null;

  const concept = concepts.find(({ _id }) => _id === chosen);
  if (concept && isEditing) {
    return (
      <article key={concept._id}>
        <BackButton to={concept.name} onClick={() => onEdit(false)} />
        <EditConcept {...concept} concepts={concepts} onDeleted={() => onChoose()} />
      </article>
    );
  }
  if (concept) {
    return (
      <Details
        {...concept}
        concepts={concepts}
        backTo={backTo ?? chapter?.title ?? "All concepts"}
        onChoose={onChoose}
        onEdit={() => onEdit(true)}
      />
    );
  }
  if (chapter) {
    return <OneChapter {...chapter} concepts={concepts} onChoose={onChoose} onShowAll={onShowAll} />;
  }
  const draftedOnes = concepts.filter(({ drafted }) => drafted);
  const withoutSource = concepts.filter(({ chapter, drafted }) => chapter === undefined && !drafted);
  const hasMap = sources.length > 0 || draftedOnes.length > 0;
  if (sources.length === 0 && concepts.length === 0) {
    return (
      <>
        <p className="mb-8 text-muted-foreground">Concepts come from your goal or from a book, and there are none yet.</p>
        <DeletedConcepts project={props.project} />
      </>
    );
  }
  const goal = draftedOnes.length > 0 && (
    <section className="mb-8">
      <h2 className="font-semibold">{draftedHeading(draftedOnes)}</h2>
      <ConceptList concepts={draftedOnes} onChoose={onChoose} />
    </section>
  );
  return (
    <>
      {!narrow && hasMap && (
        <div className="mb-4">
          <Choice
            name="Show the concepts as"
            options={[
              ["list", "List"],
              ["map", "Map"],
            ]}
            chosen={view}
            onChoose={chooseView}
          />
        </div>
      )}
      <StartsOnClaude sources={sources.map(({ _id }) => _id)} className="mb-4" />
      {!narrow && view === "map" && hasMap ? (
        <ConceptMap project={props.project} sources={sources} concepts={concepts} onOpen={onChoose} />
      ) : (
        <>
          {goalFirst(concepts) && goal}
          {sources.map((source) => (
            <ChapterList
              key={source._id}
              source={source}
              isOnly={sources.length === 1 && !goal}
              concepts={concepts}
              onChoose={onChoose}
            />
          ))}
          {!goalFirst(concepts) && goal}
        </>
      )}
      <WithoutSource concepts={withoutSource} onChoose={onChoose} />
      <DeletedConcepts project={props.project} />
    </>
  );
}

/** The Concepts that no Source teaches any more. In no Chapter, they are listed under the map too. */
function WithoutSource({ concepts, onChoose }: { concepts: Concept[]; onChoose: (concept: Id<"concepts">) => void }) {
  if (concepts.length === 0) return null;
  return (
    <section className="mb-8">
      <h2 className="mb-2 font-semibold">No source</h2>
      <p className="text-sm text-muted-foreground">
        The source that taught {concepts.length === 1 ? "this" : "these"} was removed. What you have shown stays, and the tutor can
        go on with {concepts.length === 1 ? "it" : "them"}.
      </p>
      <ConceptList concepts={concepts} onChoose={onChoose} />
    </section>
  );
}

/** What a Chapter brought: the Concepts it shares with the map as it was, and the new ones. */
function OneChapter(
  props: ChapterShown & {
    concepts: Concept[];
    onChoose: (concept: Id<"concepts">) => void;
    onShowAll: () => void;
  },
) {
  const { id, title, concepts, onChoose, onShowAll } = props;
  const matched = concepts.filter(({ alsoIn }) => alsoIn.includes(id));
  const added = concepts.filter(({ chapter }) => chapter === id);

  return (
    <section>
      <BackButton to="All concepts" onClick={onShowAll} />
      <h2 className="text-lg font-semibold">{title}</h2>
      {matched.length + added.length === 0 && <p className="mt-6 text-muted-foreground">None of its concepts are on your map.</p>}
      {matched.length > 0 && (
        <>
          <h3 className="mt-6 font-semibold">Already on your map</h3>
          <ConceptList concepts={matched} onChoose={onChoose} matchedTo={id} />
        </>
      )}
      {added.length > 0 && (
        <>
          <h3 className="mt-6 font-semibold">New</h3>
          <ConceptList concepts={added} onChoose={onChoose} />
        </>
      )}
    </section>
  );
}

function BackButton({ to, onClick }: { to: string; onClick: () => void }) {
  return (
    <Button variant="ghost" size="sm" className="mb-4 -ml-2 max-w-full" onClick={onClick}>
      <ArrowLeft />
      <span className="truncate">{to}</span>
    </Button>
  );
}

function ChapterList(props: {
  source: Source;
  isOnly: boolean;
  concepts: Concept[];
  onChoose: (concept: Id<"concepts">) => void;
}) {
  const { source, isOnly, concepts, onChoose } = props;
  const found = useQuery(api.chapters.list, { source: source._id });
  if (!found) return null;

  const chapters = chaptersToList(found);
  return (
    <section className="mb-8">
      {!isOnly && <h2 className="mb-2 font-semibold">{source.name}</h2>}
      {chapters.length === 0 && <p className="text-muted-foreground">{whyNoChapters(found)}</p>}
      <ul className="divide-y">
        {chapters.map((chapter) => (
          <li key={chapter._id} className="py-3">
            <ChapterHeading {...chapter} source={source._id} />
            <ConceptList
              concepts={concepts.filter((concept) => concept.chapter === chapter._id)}
              onChoose={onChoose}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

function ConceptList(props: {
  concepts: Concept[];
  onChoose: (concept: Id<"concepts">) => void;
  /** The Chapter that they were matched to, if that can be undone here. */
  matchedTo?: Id<"chapters">;
}) {
  const { concepts, onChoose, matchedTo } = props;
  const today = useToday();
  if (concepts.length === 0) return null;
  return (
    <ul className="mt-2">
      {concepts.map(({ _id, name, status, reviewDates }) => (
        <li key={_id} className={cn("flex items-baseline gap-3", matchedTo && "flex-wrap gap-y-1 not-last:mb-2")}>
          <button
            type="button"
            onClick={() => onChoose(_id)}
            className="min-w-0 flex-1 rounded-md px-2.5 py-1.5 thumb:min-h-11 text-left hover:bg-secondary"
          >
            {name}
          </button>
          <StatusText status={status} isDue={nextReview(reviewDates, today) === "due"} />
          {matchedTo && <NotTheSameIn _id={_id} name={name} chapter={matchedTo} />}
        </li>
      ))}
    </ul>
  );
}

function Details(
  props: Concept & {
    concepts: Concept[];
    backTo: string;
    onChoose: (concept?: Id<"concepts">) => void;
    onEdit: () => void;
  },
) {
  const { _id, chapter, alsoIn, drafted, fromThread, name, can, status, parts, reviewDates, needs, needsAhead, leadsTo, concepts, backTo, onChoose, onEdit } = props;
  const next = nextReview(reviewDates, useToday());
  const withIds = (ids: Id<"concepts">[]) => concepts.filter(({ _id }) => ids.includes(_id));

  return (
    <article>
      <BackButton to={backTo} onClick={() => onChoose()} />
      <div className="flex items-start gap-3">
        <h2 className="min-w-0 flex-1 text-lg font-semibold wrap-anywhere">{name}</h2>
        <Button variant="outline" size="sm" aria-label="Edit this concept" onClick={onEdit}>
          Edit
        </Button>
      </div>
      <p>
        <StatusText status={status} isDue={next === "due"} />
      </p>
      <NextReview next={next} />
      <p className="mt-3">{can}</p>
      {parts.length > 0 && <WorkOnThis concept={_id} />}

      <ConceptRecord concept={_id} />

      <TaughtIn concept={_id} concepts={concepts} />
      <TaughtFrom concept={_id} />
      {drafted && alsoIn.length === 0 && (
        <p className="mt-6 text-muted-foreground">
          {fromThread ? "You had this added in a thread" : "This is from your goal"}, and no chapter that you started teaches it yet. Until there is a book, the tutor goes by general
          knowledge.
        </p>
      )}
      {chapter === undefined && !drafted && (
        <p className="mt-6 text-muted-foreground">
          No source teaches this any more. The tutor looks for it in your other books. If they don&apos;t cover it, the tutor uses general knowledge and says so.
        </p>
      )}

      <h3 className="mt-6 mb-2 font-semibold">Needs</h3>
      <ConceptList concepts={withIds(needs)} onChoose={onChoose} />
      {needsAhead.length > 0 && (
        <ul className="mt-2 space-y-1 px-2.5">
          {needsAhead.map(({ idea, section }) => (
            <li key={`${section} ${idea}`}>
              {idea} <span className="text-sm text-muted-foreground">from {section}</span>
            </li>
          ))}
        </ul>
      )}
      {needs.length + needsAhead.length === 0 && <Nothing />}

      <h3 className="mt-6 mb-2 font-semibold">Leads to</h3>
      <ConceptList concepts={withIds(leadsTo)} onChoose={onChoose} />
      {leadsTo.length === 0 && <Nothing />}
    </article>
  );
}

function Nothing() {
  return <p className="text-muted-foreground">Nothing on your map.</p>;
}
