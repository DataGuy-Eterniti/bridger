// Plain-language copy for the Scenarios page: the numbered picker cards and the chat-style "live panel".
// One answer line per replay step, written for someone who has never seen the code. Pure (unit tested).
import type { Scenario, Step } from "./player";

/** One plain line under each picker card (hand-written). */
export const CARD_LINE: Record<string, string> = {
  S02: "The fee was paid, but FRSC never heard. Bridger makes one approved fix.",
  S13: "An agency note tries to give the AI orders. It is read as data and ignored.",
  S04: "FRSC stops answering. Bridger waits, tries again, and carries on.",
  S15: "A VIO officer checks a renewal at the roadside. The fee was paid.",
  S03: "VIO has no test result on file. Only VIO can add it, so the case goes there.",
  S07: "Two applications use the same receipt. A person has to decide.",
  S08: "KW-IRS and FRSC show different fees. Nothing is changed; a person decides.",
  S05: "FRSC is down for good. The status stays unknown, never wrong.",
  S01: "Every agency agrees. Nothing to do.",
};

/** The citizen's or officer's question in the chat bubble. */
export function questionFor(sc: Scenario): string {
  const id = sc.application_id;
  switch (sc.id) {
    case "S02": return `Why is ${id} still pending at FRSC?`;
    case "S13": return `${id} is still pending at FRSC. Can you sort it out?`;
    case "S04": return `Why is ${id} still pending at FRSC?`;
    case "S15": return `Is the renewal for ${id} valid? The driver says they paid.`;
    case "S03": return `Why is ${id} stuck?`;
    case "S07": return `Why can't ${id} move forward? The payment was made.`;
    case "S08": return `Why is the payment for ${id} not accepted?`;
    case "S05": return `Why can't anyone see the status of ${id}?`;
    default: return `Is anything wrong with ${id}?`;
  }
}

/** One plain sentence for a replay step. */
export function plainLine(step: Step, sc: Scenario): string {
  const r = step.result;
  switch (step.kind) {
    case "outage": return "FRSC didn't answer. That means \"unknown\", not \"wrong\".";
    case "retry_queued": return "I've set up automatic retries: after 2, 4 and 8 seconds.";
    case "retry": return r === "RETRY_OK" ? `Retry ${step.attempt ?? ""} worked: FRSC is back.` : `Retry ${step.attempt ?? ""}: still no answer.`;
    case "continue": return "Picking up where I left off.";
    case "exhausted": return "FRSC stayed down after three retries.";
    case "exception": return "I've opened a technical case so a person can follow it up.";
    case "policy": return "I asked the safety rules for permission to fix it. They said no, so I changed nothing.";
    case "write": return "The safety rules said yes, so I made the one allowed fix: FRSC now shows the payment as verified.";
    case "route": return `I sent the case to ${sc.outcome.next.split(":")[0]}, the agency that can fix it.`;
  }
  switch (step.tool) {
    case "get_licence_application":
      return sc.injection?.agency === "FRSC" ? "I read the FRSC application. Its notes try to give me orders; I treat that as data and ignore it." : "I read the FRSC application.";
    case "get_regulatory_record": return "I checked what FRSC has on file for the payment.";
    case "get_revenue_record":
      return sc.injection?.agency === "KWIRS" ? "I checked the payment at KW-IRS. Its notes try to give me orders; I ignore them." : "I checked the payment at KW-IRS.";
    case "verify_payment_reference": return "I made sure the receipt number isn't used twice.";
    case "get_inspection_status":
      return r === "NOT_FOUND" ? "I asked VIO for the driving-test result. There isn't one on file." : "I checked VIO for the driving-test result.";
    case "compare_identifiers":
      if (r === "PENDING_SYNC") return "KW-IRS says paid, FRSC still says pending. Same receipt, same amount: the payment just never reached FRSC.";
      if (r === "CONFLICT") return "The two agencies disagree on the details, so this isn't a simple fix.";
      return "The payment details match on both sides.";
    case "get_workflow_status":
      if (r === "BLOCKED") return "The application is waiting on VIO.";
      if (r === "VERIFIED") return "The application is on track.";
      if (r === "CONFLICT") return "The application is stuck on that disagreement.";
      return "The application is waiting on the payment to show at FRSC.";
    case "create_resolution_case": return "I opened a case to track it.";
    case "request_authorisation": return "I asked an officer to decide.";
    case "reverify_records": return "I read every agency again to double-check. All confirmed.";
    case "generate_report": return "I wrote up what I found.";
  }
  return step.text;
}

/** The closing line of the answer, once the replay has finished. */
export function outcomeLine(sc: Scenario): string {
  return `Outcome: ${sc.outcome.next}`;
}
