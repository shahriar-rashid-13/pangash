import type { ActionEvent, NavigationEvent, PangashEvent } from "@pangash/schema";

export interface Step {
  t: number;
  seq: number;
  text: string;
  actor: "user" | "agent" | "page";
}

export function describeSteps(events: PangashEvent[]): Step[] {
  return events.flatMap((event) => {
    if (event.type === "navigation") return [navigationStep(event)];
    if (event.type === "action") return [actionStep(event)];
    if (event.type === "marker") return [{ t: event.t, seq: event.seq, text: `Flag: ${event.label || "moment"}`, actor: event.actor }];
    return [];
  });
}

export function stepsMarkdown(steps: Step[]): string {
  return steps.map((step, index) => `${index + 1}. ${step.text}`).join("\n");
}

function navigationStep(event: NavigationEvent): Step {
  let path = event.url;
  try {
    const url = new URL(event.url);
    path = `${url.pathname}${url.search}`;
  } catch {
    path = event.url;
  }
  return { t: event.t, seq: event.seq, text: `Navigated to ${path}`, actor: event.initiator === "agent" ? "agent" : "user" };
}

function actionStep(event: ActionEvent): Step {
  const name = event.target?.label || event.target?.text || event.target?.selector || "element";
  let text = `Clicked '${name}'`;
  if (event.kind === "input" || event.kind === "change" || event.kind === "keypress") {
    text = event.value?.masked ? `Typed in '${name}' (hidden)` : `Typed in '${name}': ${event.value?.text ?? ""}`;
  } else if (event.kind === "submit") text = `Submitted '${name}'`;
  else if (event.kind === "scroll") text = "Scrolled the page";
  else if (event.kind === "resize") text = "Resized the window";
  else if (event.kind !== "click") text = `${event.kind} '${name}'`;
  return { t: event.t, seq: event.seq, text, actor: event.actor };
}
