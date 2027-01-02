"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

/** Opens the tab that the address names, such as /settings/backups, or else the first. */
export function SettingsTabs({ tabs }: { tabs: { value: string; name: string; content: ReactNode }[] }) {
  const named = usePathname().split("/")[2];
  const first = tabs[0]?.value;
  const open = tabs.some(({ value }) => value === named) ? named : first;
  // In place of the last address, so that Back leaves the settings.
  const show = (tab: string) => window.history.replaceState(null, "", tab === first ? "/settings" : `/settings/${tab}`);

  return (
    <Tabs value={open} onValueChange={show} className="mx-auto w-full max-w-xl gap-8 px-6 py-10 max-md:px-4 max-md:py-6">
      <TabsList className="max-md:grid max-md:h-auto! max-md:w-full max-md:grid-cols-2 max-md:*:h-10">
        {tabs.map(({ value, name }) => (
          <TabsTrigger key={value} value={value}>
            {name}
          </TabsTrigger>
        ))}
      </TabsList>
      {tabs.map(({ value, content }) => (
        <TabsContent key={value} value={value}>
          {content}
        </TabsContent>
      ))}
    </Tabs>
  );
}
