"use client";
// After a refused press, the guest is taken to the first field that is wrong.
import { type FocusEvent, useEffect, useRef, useState } from "react";

/** The box that scrolls `element`: the sheet's content. */
function scrollerOf(element: HTMLElement): HTMLElement | null {
  for (let box = element.parentElement; box; box = box.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(box).overflowY)) return box;
  }
  return null;
}

/**
 * Focuses `element` and centres it above the action bar. Only the sheet's content is scrolled: the browser's own
 * scrolling would also move the clipped boxes around it, and so the whole sheet on a phone.
 */
export function bringIntoView(element: HTMLElement) {
  const box = scrollerOf(element);
  element.focus({ preventScroll: box !== null });
  if (box === null) return;
  const area = box.getBoundingClientRect();
  const field = element.getBoundingClientRect();
  const bar = element.closest("form")?.querySelector<HTMLElement>(".sticky")?.offsetHeight ?? 0;
  box.scrollTop += field.top - area.top - Math.max(0, (area.height - bar - field.height) / 2);
}

/**
 * For a form's onFocus: a field that took the focus under the action bar is moved above it. A scroll margin would
 * do this too, but in a short sheet the browser then moves the clipped boxes around it as well.
 */
export function keepAboveBar(event: FocusEvent<HTMLFormElement>) {
  const field: HTMLElement = event.target;
  const bar = event.currentTarget.querySelector(".sticky");
  const box = scrollerOf(field);
  if (bar === null || box === null || bar.contains(field)) return;
  const at = field.getBoundingClientRect();
  const hidden = at.bottom - bar.getBoundingClientRect().top;
  // Never so far that the top of a tall field leaves the sheet.
  if (hidden > 0) box.scrollTop += Math.min(hidden + 8, at.top - box.getBoundingClientRect().top);
}

/** `form` goes on the form; `request` after a press that marked fields. */
export function useFocusInvalid() {
  const form = useRef<HTMLFormElement>(null);
  const [requests, setRequests] = useState(0);
  useEffect(() => {
    if (requests === 0) return;
    const first = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (first) bringIntoView(first);
  }, [requests]);
  return { form, request: () => setRequests((n) => n + 1) };
}
