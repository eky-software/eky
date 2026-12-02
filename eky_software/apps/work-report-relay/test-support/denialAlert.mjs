// Local acceptance model for the single operator notification. In the pilot
// its input comes from the project-wide log metric across all instances.
// Events are supplied in chronological order, with trusted ingestion times.
export function denialAlert(notify) {
  const windowMs = 10 * 60_000;
  let latestDenials = [];
  let active = false;
  return (nowMs, event) => {
    latestDenials = latestDenials.filter(time => time > nowMs - windowMs);
    if (latestDenials.length < 5) active = false;
    if (event.message !== "work_report_request" || event.securityDenial !== true) return;
    latestDenials.push(nowMs);
    if (latestDenials.length > 5) latestDenials.shift();
    if (latestDenials.length === 5 && !active) {
      active = true;
      notify();
    }
  };
}
