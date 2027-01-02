import { version } from "../../../../package.json";
import { ENGINE, isPrivate, START_COMMAND } from "../../../../server/engine";
import { Backups } from "@/components/backups";
import { HowItsGoing } from "@/components/how-its-going";
import { Models } from "@/components/models";
import { OnYourPhone } from "@/components/on-your-phone";
import { Page } from "@/components/page";
import { SettingsTabs } from "@/components/settings-tabs";
import { Spending } from "@/components/spending";
import { Version } from "@/components/version";

/** The settings of the whole install, whichever Project is open. Each tab has an address of its own. */
export default function SettingsPage() {
  return (
    <Page title="Settings">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <SettingsTabs
          tabs={[
            { value: "models", name: "Models", content: <Models engine={ENGINE} /> },
            { value: "spending", name: "Spending", content: <Spending /> },
            { value: "backups", name: "Backups", content: <Backups /> },
            { value: "going", name: "How it's going", content: <HowItsGoing /> },
            { value: "phone", name: "On your phone", content: <OnYourPhone engine={ENGINE} port={process.env.OUTER_PORT ?? "3000"} /> },
            { value: "version", name: "Version", content: <Version version={version} isPrivate={isPrivate} command={START_COMMAND} /> },
          ]}
        />
      </div>
    </Page>
  );
}
