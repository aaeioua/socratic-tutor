import { useQuery } from "convex/react";
import { useParams } from "next/navigation";
import { api } from "../../convex/_generated/api";

/** The Project in the page's address: undefined while loading, null if there is none. */
export function useOpenProject() {
  const { id } = useParams<{ id?: string }>();
  const projects = useQuery(api.projects.list);
  return projects && (projects.find(({ _id }) => _id === id) ?? null);
}
