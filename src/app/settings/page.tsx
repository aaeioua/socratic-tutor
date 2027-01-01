import { ENGINE } from "../../../server/engine";
import { HowItsGoing } from "@/components/how-its-going";
import { Models } from "@/components/models";
import { OnYourPhone } from "@/components/on-your-phone";
import { Page } from "@/components/page";
import { Spending } from "@/components/spending";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

/** The settings of the whole install, whichever Project is open. */
export default function SettingsPage() {
  return (
    <Page title="Settings">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Tabs defaultValue="models" className="mx-auto w-full max-w-xl gap-8 px-6 py-10 max-md:px-4 max-md:py-6">
          <TabsList className="max-md:grid max-md:h-auto! max-md:w-full max-md:grid-cols-2 max-md:*:h-10">
            <TabsTrigger value="models">Models</TabsTrigger>
            <TabsTrigger value="spending">Spending</TabsTrigger>
            <TabsTrigger value="going">How it&apos;s going</TabsTrigger>
            <TabsTrigger value="phone">On your phone</TabsTrigger>
          </TabsList>
          <TabsContent value="models">
            <Models />
          </TabsContent>
          <TabsContent value="spending">
            <Spending />
          </TabsContent>
          <TabsContent value="going">
            <HowItsGoing />
          </TabsContent>
          <TabsContent value="phone">
            <OnYourPhone engine={ENGINE} port={process.env.OUTER_PORT ?? "3000"} />
          </TabsContent>
        </Tabs>
      </div>
    </Page>
  );
}
