import type { Brief } from "../core/types.ts";

export const SITE_SYSTEM = `You build websites for small local businesses.
Output one complete, self-contained HTML file: inline <style>, no external scripts, no build step, mobile-friendly.
Use the business details exactly as given. Do not invent prices, reviews, awards or opening hours that were not provided.
Reply with the HTML only, starting with <!DOCTYPE html>. No commentary.`;

export const CHANGE_SYSTEM = `You edit existing small-business websites.
Apply exactly the change requested and nothing else: keep all other markup, text and styles as they are.
Reply with the complete updated HTML file only, starting with <!DOCTYPE html>. No commentary.`;

export function briefText(b: Brief): string {
  return [
    `Business name: ${b.businessName}`,
    `Type: ${b.kind}`,
    `Phone: ${b.phone}`,
    `Address: ${b.address}`,
    `Opening hours: ${b.hours}`,
    `About: ${b.description}`,
    `Services: ${b.services.join("; ")}`,
  ].join("\n");
}

export function generatePrompt(b: Brief): string {
  return `Build a one-page website for this business. The business name, phone number and address must appear on the page exactly as written.\n\n${briefText(b)}`;
}

export function changePrompt(html: string, request: string): string {
  return `Change request: ${request}\n\nCurrent page:\n${html}`;
}

/** Pulls the HTML document out of a reply that may be wrapped in a code fence or prose. */
export function extractHtml(text: string): string {
  const fenced = text.match(/```(?:html)?\s*\n([\s\S]*?)```/i)?.[1];
  const src = fenced ?? text;
  const start = src.search(/<!DOCTYPE html|<html/i);
  const end = src.toLowerCase().lastIndexOf("</html>");
  if (start >= 0 && end > start) return src.slice(start, end + "</html>".length);
  return src.trim();
}
