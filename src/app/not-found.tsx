import Link from "next/link";
import { Page } from "@/components/page";

/** In place of Next.js's own, which has the system's colours whatever theme is chosen. */
export default function NotFound() {
  return (
    <Page title="Not found">
      <p className="p-6">
        There is no page at this address.{" "}
        <Link href="/" className="text-primary underline">
          See your projects
        </Link>
      </p>
    </Page>
  );
}
