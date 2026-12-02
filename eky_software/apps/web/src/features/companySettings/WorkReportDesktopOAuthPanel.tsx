import { useRef, useState } from 'react';

import type { ConfigureWorkReportDesktopOAuth, OpenWorkReportOwnerSetup } from '../../app/desktopBridge.js';
import { uiText } from '../../i18n/fi.js';

const text = uiText.companySettings;

export function WorkReportDesktopOAuthPanel({ choose }: { choose: ConfigureWorkReportDesktopOAuth }): React.JSX.Element {
  return <SetupPanel title={text.workReportOAuthTitle} button={text.workReportOAuthChoose} pendingLabel={text.workReportOAuthPending}
    run={choose} messages={text.workReportOAuthResult} unavailable="setupUnavailable" />;
}

export function WorkReportOwnerSetupPanel({ open }: { open: OpenWorkReportOwnerSetup }): React.JSX.Element {
  return <SetupPanel title={text.workReportOwnerTitle} button={text.workReportOwnerOpen} pendingLabel={text.workReportOwnerPending}
    run={open} messages={text.workReportOwnerResult} unavailable="unavailable" />;
}

function SetupPanel<Result extends string>({ title, button, pendingLabel, run, messages, unavailable }: {
  title: string;
  button: string;
  pendingLabel: string;
  run(): Promise<Result>;
  messages: Record<Result, string>;
  unavailable: Result;
}): React.JSX.Element {
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<Result>();

  async function configure() {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setResult(undefined);
    try {
      setResult(await run());
    } catch {
      setResult(unavailable);
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return (
    <section className="panel">
      <h3>{title}</h3>
      <button className="ghost-button" type="button" disabled={pending} onClick={() => void configure()}>
        {pending ? pendingLabel : button}
      </button>
      {result && <p role="status">{messages[result]}</p>}
    </section>
  );
}
