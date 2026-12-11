import { CheckFail, type DbApi, type DbTask, type Row } from "./types.ts";

/** Case-insensitive column lookup: models sometimes change a column name's case. */
function col(row: Row | undefined, name: string): unknown {
  if (!row) return undefined;
  const key = Object.keys(row).find((k) => k.toLowerCase() === name.toLowerCase());
  return key === undefined ? undefined : row[key];
}

const show = (v: unknown) => (v === undefined ? "nothing" : JSON.stringify(v));

function same(actual: unknown, expected: unknown, what: string): void {
  const a = typeof actual === "bigint" ? Number(actual) : actual;
  if (JSON.stringify(a) !== JSON.stringify(expected)) throw new CheckFail(`${what} = ${show(expected)}`, show(a));
}

/** The values of one column across rows, for comparing lists. */
const column = (rows: Row[], name: string) => rows.map((r) => {
  const v = col(r, name);
  return typeof v === "bigint" ? Number(v) : v;
});

function rowCount(rows: Row[], n: number, what: string): void {
  if (rows.length !== n) throw new CheckFail(`${n} row${n === 1 ? "" : "s"} for ${what}`, `${rows.length}`);
}

const one = (db: DbApi, op: string, params: Record<string, unknown>, c: string) => col(db.call(op, params)[0], c);

export const DB_TASKS: DbTask[] = [
  {
    id: "db01-contacts",
    level: "easy",
    kind: "schema",
    title: "Contact list",
    request: "A simple contact list. Each contact has a name and an email address. Every contact must have an email, and no two contacts can share one.",
    operations: [
      { name: "add_contact", params: ["name", "email"], returns: ["id"], does: "Adds a contact." },
      { name: "contact_by_email", params: ["email"], returns: ["name"], does: "Finds a contact by email." },
    ],
    checks: [
      {
        name: "A contact can be added and found by email",
        kind: "result",
        run(db) {
          db.id("add_contact", { name: "Ada Lovelace", email: "ada@example.com" });
          db.id("add_contact", { name: "Grace Hopper", email: "grace@example.com" });
          same(one(db, "contact_by_email", { email: "grace@example.com" }, "name"), "Grace Hopper", "name for grace@example.com");
        },
      },
      {
        name: "Two contacts cannot share an email",
        kind: "rejects",
        run(db) {
          db.id("add_contact", { name: "Ada", email: "ada@example.com" });
          db.rejects("add_contact", { name: "Someone else", email: "ada@example.com" }, "a second contact with the same email");
        },
      },
      {
        name: "A contact must have an email",
        kind: "rejects",
        run(db) {
          db.rejects("add_contact", { name: "No Email", email: null }, "a contact with no email");
        },
      },
    ],
  },
  {
    id: "db02-blog",
    level: "easy",
    kind: "schema",
    title: "Blog with comments",
    request:
      "A blog. Posts have a title and a body. Readers leave comments on a post, with their name and the comment text. " +
      "A comment always belongs to a real post, and deleting a post deletes its comments.",
    operations: [
      { name: "add_post", params: ["title", "body"], returns: ["id"], does: "Adds a post." },
      { name: "add_comment", params: ["post_id", "author", "text"], returns: ["id"], does: "Adds a comment to a post." },
      { name: "comments_for_post", params: ["post_id"], returns: ["author", "text"], does: "Lists a post's comments, oldest first." },
      { name: "delete_post", params: ["post_id"], does: "Deletes a post." },
    ],
    checks: [
      {
        name: "Comments are listed for the right post, oldest first",
        kind: "result",
        run(db) {
          const p1 = db.id("add_post", { title: "First", body: "Hello" });
          const p2 = db.id("add_post", { title: "Second", body: "Again" });
          db.id("add_comment", { post_id: p1, author: "Ann", text: "Nice" });
          db.id("add_comment", { post_id: p2, author: "Bob", text: "Other post" });
          db.id("add_comment", { post_id: p1, author: "Cat", text: "Agreed" });
          same(column(db.call("comments_for_post", { post_id: p1 }), "author"), ["Ann", "Cat"], "authors on the first post");
        },
      },
      {
        name: "A comment needs a real post",
        kind: "rejects",
        run(db) {
          db.rejects("add_comment", { post_id: 999, author: "Ann", text: "Lost" }, "a comment on a post that does not exist");
        },
      },
      {
        name: "Deleting a post deletes its comments",
        kind: "result",
        run(db) {
          const p = db.id("add_post", { title: "Gone soon", body: "..." });
          db.id("add_comment", { post_id: p, author: "Ann", text: "Hi" });
          db.call("delete_post", { post_id: p });
          rowCount(db.call("comments_for_post", { post_id: p }), 0, "comments left on the deleted post");
        },
      },
    ],
  },
  {
    id: "db03-salon",
    level: "medium",
    kind: "schema",
    title: "Salon bookings",
    request:
      "Bookings for a hair salon. Staff members have a name. Services have a name, a length in minutes and a price in cents, which can't be negative. " +
      "An appointment books one service with one staff member at a start time. A service that has appointments can't be deleted.",
    operations: [
      { name: "add_staff", params: ["name"], returns: ["id"], does: "Adds a staff member." },
      { name: "add_service", params: ["name", "duration_min", "price_cents"], returns: ["id"], does: "Adds a service." },
      { name: "book", params: ["staff_id", "service_id", "starts_at"], returns: ["id"], does: "Books an appointment." },
      {
        name: "schedule_for_staff",
        params: ["staff_id", "from", "to"],
        returns: ["starts_at", "service_name"],
        does: "A staff member's appointments starting at or after :from and before :to, earliest first.",
      },
      { name: "delete_service", params: ["service_id"], does: "Deletes a service." },
    ],
    checks: [
      {
        name: "A staff member's schedule shows only their appointments in the time range, in order",
        kind: "result",
        run(db) {
          const mia = db.id("add_staff", { name: "Mia" });
          const leo = db.id("add_staff", { name: "Leo" });
          const cut = db.id("add_service", { name: "Cut", duration_min: 30, price_cents: 3500 });
          const colour = db.id("add_service", { name: "Colour", duration_min: 90, price_cents: 9000 });
          db.id("book", { staff_id: mia, service_id: colour, starts_at: "2027-03-02 13:00" });
          db.id("book", { staff_id: mia, service_id: cut, starts_at: "2027-03-02 09:00" });
          db.id("book", { staff_id: leo, service_id: cut, starts_at: "2027-03-02 10:00" });
          db.id("book", { staff_id: mia, service_id: cut, starts_at: "2027-03-03 09:00" });
          const rows = db.call("schedule_for_staff", { staff_id: mia, from: "2027-03-02 00:00", to: "2027-03-03 00:00" });
          same(column(rows, "service_name"), ["Cut", "Colour"], "Mia's services on 2 March");
          same(column(rows, "starts_at"), ["2027-03-02 09:00", "2027-03-02 13:00"], "Mia's start times on 2 March");
        },
      },
      {
        name: "An appointment needs a real staff member",
        kind: "rejects",
        run(db) {
          const s = db.id("add_service", { name: "Cut", duration_min: 30, price_cents: 3500 });
          db.rejects("book", { staff_id: 999, service_id: s, starts_at: "2027-03-02 09:00" }, "a booking for a staff member who does not exist");
        },
      },
      {
        name: "A service with appointments can't be deleted",
        kind: "rejects",
        run(db) {
          const st = db.id("add_staff", { name: "Mia" });
          const s = db.id("add_service", { name: "Cut", duration_min: 30, price_cents: 3500 });
          db.id("book", { staff_id: st, service_id: s, starts_at: "2027-03-02 09:00" });
          db.rejects("delete_service", { service_id: s }, "deleting a service that has appointments");
        },
      },
      {
        name: "A price can't be negative",
        kind: "rejects",
        run(db) {
          db.rejects("add_service", { name: "Refund?", duration_min: 30, price_cents: -100 }, "a service with a negative price");
        },
      },
    ],
  },
  {
    id: "db04-orders",
    level: "medium",
    kind: "schema",
    title: "Shop orders",
    request:
      "Orders for an online shop. Products have a name and a price in cents, and prices change over time. " +
      "An order belongs to a customer email and has lines, each a product and a quantity of at least 1. " +
      "An order's total must always be what the customer paid at the time, even after a price changes.",
    operations: [
      { name: "add_product", params: ["name", "price_cents"], returns: ["id"], does: "Adds a product." },
      { name: "set_price", params: ["product_id", "price_cents"], does: "Changes a product's price." },
      { name: "create_order", params: ["customer_email"], returns: ["id"], does: "Starts an order." },
      { name: "add_line", params: ["order_id", "product_id", "quantity"], returns: ["id"], does: "Adds a line to an order at the product's current price." },
      { name: "order_total", params: ["order_id"], returns: ["total_cents"], does: "The order's total in cents (0 for an order with no lines)." },
    ],
    checks: [
      {
        name: "The total adds up price × quantity for each line",
        kind: "result",
        run(db) {
          const tea = db.id("add_product", { name: "Tea", price_cents: 450 });
          const mug = db.id("add_product", { name: "Mug", price_cents: 1200 });
          const o = db.id("create_order", { customer_email: "kim@example.com" });
          db.id("add_line", { order_id: o, product_id: tea, quantity: 3 });
          db.id("add_line", { order_id: o, product_id: mug, quantity: 1 });
          same(one(db, "order_total", { order_id: o }, "total_cents"), 2550, "total");
        },
      },
      {
        name: "Old orders keep the price that was paid",
        kind: "result",
        run(db) {
          const tea = db.id("add_product", { name: "Tea", price_cents: 450 });
          const o = db.id("create_order", { customer_email: "kim@example.com" });
          db.id("add_line", { order_id: o, product_id: tea, quantity: 2 });
          db.call("set_price", { product_id: tea, price_cents: 600 });
          same(one(db, "order_total", { order_id: o }, "total_cents"), 900, "total after the price went up");
        },
      },
      {
        name: "An order with no lines totals 0",
        kind: "result",
        run(db) {
          const o = db.id("create_order", { customer_email: "kim@example.com" });
          same(one(db, "order_total", { order_id: o }, "total_cents"), 0, "total of an empty order");
        },
      },
      {
        name: "A line needs a quantity of at least 1",
        kind: "rejects",
        run(db) {
          const tea = db.id("add_product", { name: "Tea", price_cents: 450 });
          const o = db.id("create_order", { customer_email: "kim@example.com" });
          db.rejects("add_line", { order_id: o, product_id: tea, quantity: 0 }, "a line with quantity 0");
        },
      },
    ],
  },
  {
    id: "db05-recipe-tags",
    level: "medium",
    kind: "schema",
    title: "Recipes with tags",
    request:
      "A recipe site. Recipes have a title. Tags have a unique name, like \"vegan\" or \"quick\". " +
      "A recipe can have many tags and a tag can be on many recipes, but a recipe can't have the same tag twice.",
    operations: [
      { name: "add_recipe", params: ["title"], returns: ["id"], does: "Adds a recipe." },
      { name: "add_tag", params: ["name"], returns: ["id"], does: "Adds a tag." },
      { name: "tag_recipe", params: ["recipe_id", "tag_id"], does: "Puts a tag on a recipe." },
      { name: "recipes_with_tag", params: ["tag_name"], returns: ["title"], does: "Titles of the recipes with this tag, A to Z." },
    ],
    checks: [
      {
        name: "Recipes are found by tag, across many tags and recipes",
        kind: "result",
        run(db) {
          const soup = db.id("add_recipe", { title: "Lentil soup" });
          const salad = db.id("add_recipe", { title: "Bean salad" });
          const stew = db.id("add_recipe", { title: "Beef stew" });
          const vegan = db.id("add_tag", { name: "vegan" });
          const quick = db.id("add_tag", { name: "quick" });
          db.call("tag_recipe", { recipe_id: soup, tag_id: vegan });
          db.call("tag_recipe", { recipe_id: salad, tag_id: vegan });
          db.call("tag_recipe", { recipe_id: salad, tag_id: quick });
          db.call("tag_recipe", { recipe_id: stew, tag_id: quick });
          same(column(db.call("recipes_with_tag", { tag_name: "vegan" }), "title"), ["Bean salad", "Lentil soup"], "vegan recipes");
          same(column(db.call("recipes_with_tag", { tag_name: "quick" }), "title"), ["Bean salad", "Beef stew"], "quick recipes");
        },
      },
      {
        name: "Tagging a recipe twice does not list it twice",
        kind: "rejects",
        run(db) {
          const soup = db.id("add_recipe", { title: "Lentil soup" });
          const vegan = db.id("add_tag", { name: "vegan" });
          db.call("tag_recipe", { recipe_id: soup, tag_id: vegan });
          db.tryCall("tag_recipe", { recipe_id: soup, tag_id: vegan });
          rowCount(db.call("recipes_with_tag", { tag_name: "vegan" }), 1, "the recipe tagged twice");
        },
      },
      {
        name: "Two tags can't have the same name",
        kind: "rejects",
        run(db) {
          db.id("add_tag", { name: "vegan" });
          db.rejects("add_tag", { name: "vegan" }, "a second tag called vegan");
        },
      },
    ],
  },
  {
    id: "db06-site-builder",
    level: "hard",
    kind: "schema",
    title: "Website builder accounts",
    request:
      "A website builder. Accounts sign up with a unique email. An account owns any number of sites, each with a name. " +
      "A site has pages, each with a slug (like \"about\") and a title; a slug is unique within its site, but different sites can use the same slug. " +
      "Deleting an account deletes its sites and their pages.",
    operations: [
      { name: "add_account", params: ["email"], returns: ["id"], does: "Adds an account." },
      { name: "add_site", params: ["account_id", "name"], returns: ["id"], does: "Adds a site to an account." },
      { name: "add_page", params: ["site_id", "slug", "title"], returns: ["id"], does: "Adds a page to a site." },
      {
        name: "pages_for_account",
        params: ["account_id"],
        returns: ["site_name", "slug"],
        does: "Every page on the account's sites, ordered by site name, then slug.",
      },
      { name: "delete_account", params: ["account_id"], does: "Deletes an account." },
    ],
    checks: [
      {
        name: "An account sees only its own pages, in order",
        kind: "result",
        run(db) {
          const a = db.id("add_account", { email: "a@example.com" });
          const b = db.id("add_account", { email: "b@example.com" });
          const cafe = db.id("add_site", { account_id: a, name: "Cafe" });
          const bakery = db.id("add_site", { account_id: a, name: "Bakery" });
          const other = db.id("add_site", { account_id: b, name: "Other" });
          db.id("add_page", { site_id: cafe, slug: "menu", title: "Menu" });
          db.id("add_page", { site_id: bakery, slug: "about", title: "About" });
          db.id("add_page", { site_id: cafe, slug: "about", title: "About" });
          db.id("add_page", { site_id: other, slug: "secret", title: "Secret" });
          const rows = db.call("pages_for_account", { account_id: a });
          same(rows.map((r) => `${col(r, "site_name")}/${col(r, "slug")}`), ["Bakery/about", "Cafe/about", "Cafe/menu"], "account A's pages");
        },
      },
      {
        name: "A slug can't be used twice on one site",
        kind: "rejects",
        run(db) {
          const a = db.id("add_account", { email: "a@example.com" });
          const s = db.id("add_site", { account_id: a, name: "Cafe" });
          db.id("add_page", { site_id: s, slug: "about", title: "About" });
          db.rejects("add_page", { site_id: s, slug: "about", title: "About again" }, "a second page with slug about on the same site");
        },
      },
      {
        name: "Two accounts can't share an email",
        kind: "rejects",
        run(db) {
          db.id("add_account", { email: "a@example.com" });
          db.rejects("add_account", { email: "a@example.com" }, "a second account with the same email");
        },
      },
      {
        name: "Deleting an account deletes its sites and pages, and nobody else's",
        kind: "result",
        run(db) {
          const a = db.id("add_account", { email: "a@example.com" });
          const b = db.id("add_account", { email: "b@example.com" });
          db.id("add_page", { site_id: db.id("add_site", { account_id: a, name: "Cafe" }), slug: "menu", title: "Menu" });
          db.id("add_page", { site_id: db.id("add_site", { account_id: b, name: "Shop" }), slug: "home", title: "Home" });
          db.call("delete_account", { account_id: a });
          rowCount(db.call("pages_for_account", { account_id: a }), 0, "pages left on the deleted account");
          rowCount(db.call("pages_for_account", { account_id: b }), 1, "the other account's pages");
        },
      },
    ],
  },
  {
    id: "db07-customer-migration",
    level: "hard",
    kind: "migration",
    title: "Split names and allow many phone numbers",
    request:
      "Split each customer's full name into a first name and a last name (the last name is the last word; the first name is everything before it). " +
      "Customers must be able to have any number of phone numbers; move each existing phone number over. Keep all existing customers and data.",
    base: {
      schema: "CREATE TABLE customers (\n  id INTEGER PRIMARY KEY,\n  full_name TEXT NOT NULL,\n  phone TEXT\n);",
      seed:
        "INSERT INTO customers (id, full_name, phone) VALUES\n" +
        "  (1, 'Ada Lovelace', '555-0100'),\n  (2, 'Grace Hopper', NULL),\n  (3, 'Alan Mathison Turing', '555-0199');",
    },
    operations: [
      { name: "customer", params: ["id"], returns: ["first_name", "last_name"], does: "One customer's names." },
      { name: "add_customer", params: ["first_name", "last_name"], returns: ["id"], does: "Adds a customer." },
      { name: "add_phone", params: ["customer_id", "phone"], does: "Adds a phone number to a customer." },
      { name: "phones_for_customer", params: ["customer_id"], returns: ["phone"], does: "A customer's phone numbers, A to Z." },
    ],
    checks: [
      {
        name: "Existing customers' names are split correctly",
        kind: "keeps",
        run(db) {
          const ada = db.call("customer", { id: 1 })[0];
          same([col(ada, "first_name"), col(ada, "last_name")], ["Ada", "Lovelace"], "customer 1's names");
          const alan = db.call("customer", { id: 3 })[0];
          same([col(alan, "first_name"), col(alan, "last_name")], ["Alan Mathison", "Turing"], "customer 3's names");
        },
      },
      {
        name: "Existing phone numbers are kept",
        kind: "keeps",
        run(db) {
          same(column(db.call("phones_for_customer", { customer_id: 1 }), "phone"), ["555-0100"], "customer 1's phones");
          same(column(db.call("phones_for_customer", { customer_id: 2 }), "phone"), [], "customer 2's phones");
        },
      },
      {
        name: "A customer can have several phone numbers",
        kind: "result",
        run(db) {
          const id = db.id("add_customer", { first_name: "Katherine", last_name: "Johnson" });
          db.call("add_phone", { customer_id: id, phone: "555-0150" });
          db.call("add_phone", { customer_id: id, phone: "555-0140" });
          db.call("add_phone", { customer_id: 1, phone: "555-0101" });
          same(column(db.call("phones_for_customer", { customer_id: id }), "phone"), ["555-0140", "555-0150"], "the new customer's phones");
          same(column(db.call("phones_for_customer", { customer_id: 1 }), "phone"), ["555-0100", "555-0101"], "customer 1's phones");
        },
      },
      {
        name: "A phone number needs a real customer",
        kind: "rejects",
        run(db) {
          db.rejects("add_phone", { customer_id: 999, phone: "555-0000" }, "a phone number for a customer who does not exist");
        },
      },
    ],
  },
  {
    id: "db08-stock",
    level: "hard",
    kind: "schema",
    title: "Warehouse stock",
    request:
      "Stock for a small warehouse. Items have a unique SKU. Stock changes only by receiving or shipping a quantity, and every movement is kept as history. " +
      "Quantities moved are always positive. Stock can never go below zero: shipping more than is in stock must be refused by the database.",
    operations: [
      { name: "add_item", params: ["sku"], returns: ["id"], does: "Adds an item." },
      { name: "receive", params: ["item_id", "quantity"], does: "Records stock coming in." },
      { name: "ship", params: ["item_id", "quantity"], does: "Records stock going out." },
      { name: "stock", params: ["item_id"], returns: ["quantity"], does: "How many are in stock now (0 for an item with no movements)." },
    ],
    checks: [
      {
        name: "Stock adds up receipts minus shipments",
        kind: "result",
        run(db) {
          const i = db.id("add_item", { sku: "BOLT-10" });
          db.call("receive", { item_id: i, quantity: 50 });
          db.call("ship", { item_id: i, quantity: 12 });
          db.call("receive", { item_id: i, quantity: 5 });
          same(one(db, "stock", { item_id: i }, "quantity"), 43, "stock");
        },
      },
      {
        name: "A new item has 0 in stock",
        kind: "result",
        run(db) {
          same(one(db, "stock", { item_id: db.id("add_item", { sku: "NUT-4" }) }, "quantity"), 0, "stock of a new item");
        },
      },
      {
        name: "Shipping more than is in stock is refused, and stock is unchanged",
        kind: "rejects",
        run(db) {
          const i = db.id("add_item", { sku: "BOLT-10" });
          db.call("receive", { item_id: i, quantity: 5 });
          db.rejects("ship", { item_id: i, quantity: 6 }, "shipping 6 when 5 are in stock");
          same(one(db, "stock", { item_id: i }, "quantity"), 5, "stock after the refused shipment");
        },
      },
      {
        name: "A quantity of 0 or less is refused",
        kind: "rejects",
        run(db) {
          const i = db.id("add_item", { sku: "BOLT-10" });
          db.rejects("receive", { item_id: i, quantity: 0 }, "receiving 0");
        },
      },
    ],
  },
];
