/**
 * Page script shared by the sandbox (IIFE + CDP binding) and the extension (ESM).
 * Keep SENSITIVE_SOURCE aligned with `@pangash/schema` SENSITIVE_FIELD_PATTERNS.
 */
export const SENSITIVE_SOURCE = [
  "pass(word)?",
  "pwd",
  "secret",
  "token",
  "otp|one[-_ ]?time|2fa|mfa|totp",
  "card|cc[-_ ]?(num|number|csc|cvc|exp)|cvv|cvc",
  "ssn|social[-_ ]?security",
  "iban|routing|account[-_ ]?number",
  "e-?mail",
  "phone|tel",
] as const;

const SENSITIVE = SENSITIVE_SOURCE.map((source) => new RegExp(source, "i"));

export interface ActionRecorderOptions {
  captureInputValues?: "safe" | "none";
}

type Emit = (payload: { epochMs: number; event: Record<string, unknown> }) => void;

const KEYS = new Set(["Enter", "Escape", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

export function installActionRecorder(emit: Emit, options: ActionRecorderOptions = {}): void {
  const mode = options.captureInputValues ?? "safe";
  const root = globalThis as typeof globalThis & { document?: Document };
  const document = root.document;
  if (!document) return;
  const pending = new Map<string, ReturnType<typeof setTimeout>>();
  let lastScroll = 0;
  let lastResize = 0;

  const send = (event: Record<string, unknown>) => emit({ epochMs: Date.now(), event });

  const targetOf = (node: EventTarget | null) => {
    const element = node instanceof Element ? node : document.body;
    if (!element) return undefined;
    const input = element as HTMLInputElement;
    const label = labelFor(element);
    return {
      selector: selectorFor(element),
      tag: element.tagName.toLowerCase(),
      id: element.id || undefined,
      text: clip(element.textContent ?? "", 80) || undefined,
      role: element.getAttribute("role") || undefined,
      label,
      name: input.name || undefined,
      href: element instanceof HTMLAnchorElement ? element.href : undefined,
      inputType: input.type || undefined,
      rect: rectOf(element),
      frameUrl: location.href,
    };
  };

  const pointerOf = (event: MouseEvent) => ({
    x: event.clientX,
    y: event.clientY,
    pageX: event.pageX,
    pageY: event.pageY,
    button: (event.button === 1 ? 1 : event.button === 2 ? 2 : 0) as 0 | 1 | 2,
  });

  const flushValue = (element: Element, kind: "input" | "change" | "select") => {
    const key = `${kind}:${selectorFor(element)}`;
    const existing = pending.get(key);
    if (existing) clearTimeout(existing);
    pending.set(
      key,
      setTimeout(() => {
        pending.delete(key);
        const input = element as HTMLInputElement;
        const masked = mustMask(input, mode);
        send({
          type: "action",
          kind,
          url: location.href,
          target: targetOf(element),
          value: {
            masked,
            text: masked ? undefined : input.value?.slice(0, 200),
            length: input.value?.length ?? 0,
            checked: input.type === "checkbox" || input.type === "radio" ? input.checked : undefined,
            selectedLabel: element instanceof HTMLSelectElement ? element.selectedOptions[0]?.label : undefined,
            inputType: input.type || undefined,
          },
        });
      }, 400),
    );
  };

  document.addEventListener(
    "click",
    (event) => {
      send({ type: "action", kind: "click", url: location.href, target: targetOf(event.target), pointer: pointerOf(event) });
    },
    true,
  );
  document.addEventListener(
    "dblclick",
    (event) => {
      send({ type: "action", kind: "dblclick", url: location.href, target: targetOf(event.target), pointer: pointerOf(event) });
    },
    true,
  );
  document.addEventListener(
    "contextmenu",
    (event) => {
      send({ type: "action", kind: "contextmenu", url: location.href, target: targetOf(event.target), pointer: pointerOf(event) });
    },
    true,
  );
  document.addEventListener("input", (event) => event.target instanceof Element && flushValue(event.target, "input"), true);
  document.addEventListener("change", (event) => event.target instanceof Element && flushValue(event.target, "change"), true);
  document.addEventListener(
    "change",
    (event) => event.target instanceof HTMLSelectElement && flushValue(event.target, "select"),
    true,
  );
  document.addEventListener(
    "keydown",
    (event) => {
      if (!recordedKey(event)) return;
      const modifiers: string[] = [];
      if (event.ctrlKey) modifiers.push("ctrl");
      if (event.altKey) modifiers.push("alt");
      if (event.shiftKey) modifiers.push("shift");
      if (event.metaKey) modifiers.push("meta");
      send({
        type: "action",
        kind: "keypress",
        url: location.href,
        target: targetOf(event.target),
        key: { key: event.key, code: event.code, modifiers },
      });
    },
    true,
  );
  document.addEventListener(
    "submit",
    (event) => {
      send({ type: "action", kind: "submit", url: location.href, target: targetOf(event.target) });
    },
    true,
  );
  window.addEventListener(
    "scroll",
    () => {
      const now = Date.now();
      if (now - lastScroll < 250) return;
      lastScroll = now;
      send({ type: "action", kind: "scroll", url: location.href, scroll: { x: window.scrollX, y: window.scrollY } });
    },
    true,
  );
  window.addEventListener("resize", () => {
    const now = Date.now();
    if (now - lastResize < 250) return;
    lastResize = now;
    send({
      type: "action",
      kind: "resize",
      url: location.href,
      viewport: { width: window.innerWidth, height: window.innerHeight },
    });
  });
  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason as { message?: string; name?: string } | undefined;
    send({
      type: "error",
      message: typeof event.reason === "string" ? event.reason : reason?.message || "Unhandled rejection",
      name: reason?.name,
      url: location.href,
    });
  });
  window.addEventListener("pagehide", () => {
    for (const timer of pending.values()) clearTimeout(timer);
    pending.clear();
  });
}

function recordedKey(event: KeyboardEvent): boolean {
  if (event.ctrlKey || event.metaKey) return true;
  if (KEYS.has(event.key)) return true;
  return /^F\d{1,2}$/.test(event.key);
}

function mustMask(input: HTMLInputElement, mode: "safe" | "none"): boolean {
  if (mode === "none") return true;
  const type = (input.type || "").toLowerCase();
  if (type === "password" || type === "email" || type === "tel") return true;
  const bits = [input.name, input.id, input.getAttribute("autocomplete") ?? "", input.getAttribute("aria-label") ?? "", input.getAttribute("placeholder") ?? "", labelFor(input) ?? ""];
  return bits.some((bit) => bit.length > 0 && SENSITIVE.some((pattern) => pattern.test(bit)));
}

function labelFor(element: Element): string | undefined {
  const aria = element.getAttribute("aria-label");
  if (aria) return clip(aria, 80);
  if (element.id) {
    const label = element.ownerDocument.querySelector(`label[for="${cssEscape(element.id)}"]`);
    if (label?.textContent) return clip(label.textContent.trim(), 80);
  }
  const parent = element.closest("label");
  if (parent?.textContent) return clip(parent.textContent.trim(), 80);
  return undefined;
}

function selectorFor(element: Element): string {
  const testId = element.getAttribute("data-testid");
  if (testId) return `[data-testid="${cssEscape(testId)}"]`;
  if (element.id && element.ownerDocument.querySelectorAll(`[id="${cssEscape(element.id)}"]`).length === 1) {
    return `#${cssEscape(element.id)}`;
  }
  const aria = element.getAttribute("aria-label");
  if (aria) return `${element.tagName.toLowerCase()}[aria-label="${cssEscape(aria)}"]`;
  const parts: string[] = [];
  let current: Element | null = element;
  for (let depth = 0; current && depth < 4; depth += 1) {
    const parent = parentOf(current);
    const tag = current.tagName.toLowerCase();
    let index = 1;
    if (parent) {
      const node: Element = current;
      const siblings = Array.from(parent.children).filter((child) => child.tagName === node.tagName);
      index = Math.max(1, siblings.indexOf(node) + 1);
    }
    parts.unshift(`${tag}:nth-of-type(${index})`);
    current = parent;
  }
  return parts.join(" > ");
}

function parentOf(element: Element): Element | null {
  if (element.parentElement) return element.parentElement;
  const root = element.getRootNode();
  if (root instanceof ShadowRoot) return root.host;
  return null;
}

function rectOf(element: Element) {
  const rect = element.getBoundingClientRect();
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
}

function cssEscape(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") return CSS.escape(value);
  return value.replace(/["\\]/g, "\\$&");
}

function clip(value: string, max: number): string {
  const trimmed = value.replace(/\s+/g, " ").trim();
  return trimmed.length <= max ? trimmed : trimmed.slice(0, max);
}
