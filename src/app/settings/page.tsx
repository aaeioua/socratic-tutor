"use client";

import { HowItsGoing } from "@/components/how-its-going";
import { Page } from "@/components/page";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

/** The settings of the whole install, whichever Project is open. */
export default function SettingsPage() {
  return (
    <Page title="Settings">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Tabs defaultValue="going" className="mx-auto w-full max-w-xl gap-8 px-6 py-10 max-md:px-4 max-md:py-6">
          <TabsList>
            <TabsTrigger value="going">How it&apos;s going</TabsTrigger>
          </TabsList>
          <TabsContent value="going">
            <HowItsGoing />
          </TabsContent>
        </Tabs>
      </div>
    </Page>
  );
}
