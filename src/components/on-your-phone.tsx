import type { ReactNode } from "react";

/** How to use the app from another device. `engine` is what the Learner runs Compose with, and `port` the one that the app has on this computer. */
export function OnYourPhone({ engine, port }: { engine: string; port: string }) {
  return (
    <>
      <p className="text-muted-foreground">
        The app runs on your computer, and your phone opens it in its browser. The computer has to be on, with the app
        running.
      </p>

      <Section id="phone-at-home" title="At home">
        <Steps>
          <li>
            In the app&apos;s folder, beside <Code>compose.yaml</Code>, put these two lines in the file <Code>.env</Code>.
            Make the file if there is none, and choose a password of your own:
            <Block>{"LISTEN=0.0.0.0\nPASSWORD='correct horse battery staple'"}</Block>
            The first opens the app to your home network. Without a password, it then won&apos;t open at all.
          </li>
          <li>
            Run this in the app&apos;s folder:
            <Block>{`${engine} compose up -d --force-recreate`}</Block>
          </li>
          <li>
            Find the computer&apos;s address on your network. It often starts with <Code>192.168.</Code>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>
                Linux: run <Code>hostname -I</Code> and take the first one.
              </li>
              <li>
                Mac: run <Code>ipconfig getifaddr en0</Code>, or look under Wi-Fi in System Settings.
              </li>
              <li>
                Windows: run <Code>ipconfig</Code> and take the “IPv4 Address”.
              </li>
            </ul>
          </li>
          <li>
            With the phone on the same Wi-Fi, open that address in its browser, with <Code>http://</Code> before it and{" "}
            <Code>:{port}</Code> after it. For example:
            <Block>{`http://192.168.1.20:${port}`}</Block>
          </li>
        </Steps>
        <p className="mt-4">
          <strong>If nothing opens</strong>, a firewall on the computer may be in the way. Let it accept TCP port {port} from
          your home network. A guest Wi-Fi often keeps devices apart, so use the main one. The computer&apos;s address can
          also have changed since the last time.
        </p>
        <p className="mt-4">
          <strong>This isn&apos;t encrypted.</strong> Over plain <Code>http</Code>, someone on your home network could read
          the traffic, with your password in it. Use it only on a network you trust, or use Tailscale instead.
        </p>
      </Section>

      <Section id="phone-away" title="Away from home, or encrypted">
        <p className="mt-2">
          Tailscale is a service that joins your own devices into a private network, wherever they are. It gives the app an
          encrypted <Code>https</Code> address. It isn&apos;t part of this app: you install it yourself and need an account
          with it.
        </p>
        <Steps>
          <li>
            Install Tailscale on this computer and on your phone, and sign in to the same account on both:{" "}
            <a
              href="https://tailscale.com/download"
              target="_blank"
              rel="noopener noreferrer"
              className="wrap-anywhere underline"
            >
              https://tailscale.com/download
            </a>
          </li>
          <li>
            Set a <Code>PASSWORD</Code> as above, and run the command there. The app still needs one: without it, it answers
            only on this computer. You don&apos;t need <Code>LISTEN</Code> for this.
          </li>
          <li>
            Run this on the computer. On Linux, put <Code>sudo</Code> before it:
            <Block>{`tailscale serve --bg ${port}`}</Block>
            On a Mac, the command may first have to be installed from Tailscale&apos;s own settings. With the App Store&apos;s
            version, write <Code>/Applications/Tailscale.app/Contents/MacOS/Tailscale</Code> in place of{" "}
            <Code>tailscale</Code>. The first time, it may give you a page to open, where you allow <Code>https</Code>.
          </li>
          <li>
            It prints an address that ends in <Code>.ts.net</Code>. Open that on your phone, with Tailscale switched on
            there.
          </li>
        </Steps>
        <p className="mt-4">
          <strong>The computer&apos;s name becomes public.</strong> Each <Code>https</Code> address is entered in a public
          list, with the name the computer has in Tailscale. If that name says something private, change it in Tailscale
          before step 3. The app itself isn&apos;t public: only devices in your Tailscale network can reach it.
        </p>
        <p className="mt-4">
          It stays on after a restart. To end it, run <Code>tailscale serve --https=443 off</Code>, on Linux again with{" "}
          <Code>sudo</Code>.
        </p>
      </Section>
    </>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-8">
      <h2 id={id} className="font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

const Steps = ({ children }: { children: ReactNode }) => (
  <ol className="mt-2 list-decimal space-y-4 pl-5">{children}</ol>
);

const Code = ({ children }: { children: ReactNode }) => (
  <code className="rounded bg-muted px-1 py-0.5 font-mono text-sm wrap-anywhere">{children}</code>
);

/** Something to copy whole. A long line breaks, so that nothing scrolls sideways. */
const Block = ({ children }: { children: string }) => (
  <pre className="my-2 rounded-md border bg-muted p-3 font-mono text-sm wrap-anywhere whitespace-pre-wrap select-all">
    {children}
  </pre>
);
