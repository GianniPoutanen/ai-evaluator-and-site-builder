import type { ChangeTask } from "../../core/types.ts";

const base = "base-cafe.html";

/**
 * Change requests against fixtures/base-cafe.html, each with what must (not) be on the page afterwards.
 * Levels: easy = swap text; medium = add or reword content inside the existing structure;
 * hard = new structure, CSS or whole-page work. The base page has 4 <section> elements.
 */
export const CHANGES: ChangeTask[] = [
  { id: "c01-sat-hours", level: "easy", baseSite: base, request: "Change Saturday opening hours to 9:00-14:00.", expect: { contains: ["9:00", "14:00"], notContains: ["8:00-15:00"] } },
  { id: "c02-phone", level: "easy", baseSite: base, request: "Our new phone number is (555) 014-7731.", expect: { contains: ["(555) 014-7731"], notContains: ["014-2290"] } },
  { id: "c03-hero-image", level: "easy", baseSite: base, request: "Swap the hero image for images/hero-terrace.jpg.", expect: { contains: ["images/hero-terrace.jpg"], notContains: ["hero-latte.jpg"] } },
  { id: "c04-add-chai", level: "medium", baseSite: base, request: "Add 'Oat milk chai' to the menu at 4.50.", expect: { contains: ["Oat milk chai", "4.50"] } },
  { id: "c05-remove-toast", level: "easy", baseSite: base, request: "Remove avocado toast from the menu.", expect: { notContains: ["Avocado toast"] } },
  { id: "c06-bun-price", level: "easy", baseSite: base, request: "The cinnamon bun now costs 3.80.", expect: { contains: ["3.80"], notContains: ["3.50"] } },
  { id: "c07-sunday-open", level: "easy", baseSite: base, request: "We are now open on Sundays from 9:00 to 13:00.", expect: { contains: ["13:00"], notContains: ["Closed"] } },
  { id: "c08-email", level: "easy", baseSite: base, request: "Change our email address to orders@harbourlanecafe.example.", expect: { contains: ["orders@harbourlanecafe.example"], notContains: ["hello@harbourlanecafe.example"] } },
  { id: "c09-footer-year", level: "easy", baseSite: base, request: "Update the copyright year in the footer to 2026.", expect: { contains: ["2026"], notContains: ["2025"] } },
  { id: "c10-holiday-banner", level: "medium", baseSite: base, request: "Add a banner at the top saying we are closed 24-26 December for the holidays.", expect: { contains: ["holidays", "December"] } },
  { id: "c11-address", level: "easy", baseSite: base, request: "We moved two doors down: the address is now 14 Harbour Lane, Port Ellis.", expect: { contains: ["14 Harbour Lane"], notContains: ["12 Harbour Lane"] } },
  { id: "c12-rename-soup", level: "easy", baseSite: base, request: "Rename 'Soup of the day' to 'Seasonal soup'.", expect: { contains: ["Seasonal soup"], notContains: ["Soup of the day"] } },
  { id: "c13-instagram", level: "easy", baseSite: base, request: "Our Instagram is now https://instagram.com/harbourlane.cafe.", expect: { contains: ["instagram.com/harbourlane.cafe"], notContains: ["instagram.com/harbourlanecafe"] } },
  { id: "c14-hero-heading", level: "easy", baseSite: base, request: "Change the big heading on the photo to 'Coffee by the water'.", expect: { contains: ["Coffee by the water"], notContains: ["Fresh coffee on the harbour"] } },
  { id: "c15-hero-alt", level: "easy", baseSite: base, request: "Make the hero image alt text 'A latte on our harbour terrace'.", expect: { contains: ["A latte on our harbour terrace"], notContains: ['alt="Latte art"'] } },
  { id: "c16-wifi", level: "medium", baseSite: base, request: "Mention in the About section that we have free Wi-Fi.", expect: { contains: ["Wi-Fi"] } },
  { id: "c17-colour", level: "easy", baseSite: base, request: "Change the main brand colour from #2f5d50 to #8a3b12.", expect: { contains: ["#8a3b12"], notContains: ["#2f5d50"] } },
  { id: "c18-brownie", level: "medium", baseSite: base, request: "Add a gluten-free brownie to the menu for 3.90.", expect: { contains: ["brownie", "3.90"] } },
  { id: "c19-remove-instagram", level: "easy", baseSite: base, request: "Remove the Instagram link.", expect: { notContains: ["instagram.com"] } },
  { id: "c20-button-text", level: "easy", baseSite: base, request: "Change the 'Find us' button to say 'Get directions'.", expect: { contains: ["Get directions"], notContains: [">Find us<"] } },
  // ---- hard ----
  { id: "h01-catering-section", level: "hard", baseSite: base, request: "Add a new 'Catering' section after the menu, styled like the other sections, saying we cater office lunches for 10 to 50 people and to call us to book.", expect: { contains: ["Catering", "office"], countAtLeast: { "<section": 5 } } },
  { id: "h02-sticky-header", level: "hard", baseSite: base, request: "Make the header stay at the top of the screen while visitors scroll.", expect: { containsAny: ["position: sticky", "position:sticky", "position: fixed", "position:fixed"] } },
  { id: "h03-nav-menu", level: "hard", baseSite: base, request: "Add a navigation menu to the header with links to the About, Menu, Opening hours and Visit us sections.", expect: { contains: ['href="#about"', 'href="#menu"', 'href="#hours"', 'href="#contact"'] } },
  { id: "h04-split-menu", level: "hard", baseSite: base, request: "Split the menu into two groups, Drinks and Food, keeping every item and price.", expect: { contains: ["Drinks", "Food", "Flat white", "Cinnamon bun", "Avocado toast", "Soup of the day", "4.20", "3.50", "9.00", "7.50"] } },
  { id: "h05-contact-form", level: "hard", baseSite: base, request: "Add a simple contact form to the Visit us section with name, email and message fields.", expect: { contains: ["<form", "<textarea", 'type="email"'] } },
  { id: "h06-dark-mode", level: "hard", baseSite: base, request: "Add a dark colour scheme that switches on automatically when the visitor's device is in dark mode.", expect: { containsAny: ["prefers-color-scheme: dark", "prefers-color-scheme:dark"] } },
  { id: "h07-finnish", level: "hard", baseSite: base, request: "Translate the whole page into Finnish. Keep the business name, prices, address and contact details exactly as they are.", expect: { contains: ['lang="fi"', "Harbour Lane Café", "(555) 014-2290", "12 Harbour Lane", "4.20"], notContains: ["Opening hours", "About us", "Visit us"] } },
  { id: "h08-og-tags", level: "hard", baseSite: base, request: "Add Open Graph tags so link previews show the café name, a short description and the hero image.", expect: { contains: ["og:title", "og:description", "og:image"] } },
];
