// The example TODO lists of the help page (feature FEAT-0001). Static data written for this project; nothing is loaded from the
// internet. Titles and descriptions of the sets are message keys; the items are sample data in the shape of the data model.
//
// A set: { id, title (message key), summary (message key), groups: [{ name, color, items: [item] }] }
// An item: { key, title, comments?, state?, priority?, color?, urls?: [{ label, url }], links?: [key], children?: [item] }
// `key` names an item inside the set so links can refer to it; the real ids are made when the set is added.
//
// Rules the sets follow (checked by tests/suites/help.test.js): every group name starts with "Example – " so the examples are easy to
// find and delete; hierarchy at most 10 levels; a parent is Done only when all of its subitems are Done; links are inside the set;
// the data passes the same checks as an import (no repairs) and the integrity check (no relationship problems).
import { LIMITS, PRIORITIES, STATES } from "./constants.js";
import { createGroup } from "../models/group-model.js";
import { createTodo, createUrlEntry } from "../models/todo-model.js";
import { nowIso } from "../utils/date-utils.js";
import { newId } from "../utils/id-utils.js";
import { normalizeText } from "../utils/text-utils.js";
import { sortOrderAtEnd } from "../utils/validation.js";

export const EXAMPLE_GROUP_PREFIX = "Example – ";

// Pastel colors of the palette (plan 5.6), valid #RRGGBB values.
const RED = "#F8D7DA";
const ORANGE = "#FDE7C8";
const YELLOW = "#FFF3B0";
const GREEN = "#D4EDDA";
const BLUE = "#CFEAF4";
const PURPLE = "#E8D5F2";

const { NEW, OPENED, DONE } = STATES;
const { NONE, LOW, NORMAL, HIGH, CRITICAL } = PRIORITIES;

export const HELP_EXAMPLES = Object.freeze([
    {
        id: "getting-started", title: "exampleGettingStartedTitle", summary: "exampleGettingStartedSummary",
        groups: [{ name: `${EXAMPLE_GROUP_PREFIX}Getting started`, color: BLUE, items: [
            { key: "read", title: "Read the items of this group", state: OPENED, priority: NORMAL,
                comments: "Click an item in the list to open it in the editor on the right. Right-click an item to peek at it without opening it." },
            { key: "state", title: "Change the state of an item", state: NEW,
                comments: "Every item is New, Opened or Done. Use the State field in the editor, or the action menu of the item (the ⋯ button)." },
            { key: "priority", title: "Give an item a priority", state: NEW, priority: HIGH,
                comments: "The priority runs from None to Critical. It is shown as a colored label in the list and on the tiles." },
            { key: "color", title: "Color an item", state: NEW, color: YELLOW,
                comments: "Pick a color in the editor. The text always stays readable. Use the default color to go back to the theme look." },
            { key: "link", title: "Add a link to a web page", state: NEW,
                urls: [{ label: "An example web page", url: "https://example.com/" }],
                comments: "An item can hold any number of links. Only http, https and file links are accepted." },
            { key: "done", title: "Mark an item as Done", state: DONE,
                comments: "Done items keep the date they were finished. Set the state back to Opened to work on it again." },
            { key: "undo", title: "Try Undo", state: NEW, priority: LOW,
                comments: "Change something, then press Undo in the header (or Ctrl+Z outside a text field). Every step can be taken back." },
            { key: "delete", title: "Delete this example when you are done", state: NEW,
                comments: "Delete the group “Example – Getting started” in the sidebar. Its items go to the group you choose or are deleted with it after you confirm." }
        ] }]
    },
    {
        id: "project", title: "exampleProjectTitle", summary: "exampleProjectSummary",
        groups: [{ name: `${EXAMPLE_GROUP_PREFIX}Website project`, color: GREEN, items: [
            { key: "launch", title: "Launch the new website", state: OPENED, priority: HIGH,
                comments: "A parent item with subitems. Open the Subitems section in the editor to add more.",
                links: ["announce"],
                children: [
                    { key: "design", title: "Choose a design", state: DONE, priority: NORMAL },
                    { key: "texts", title: "Write the texts", state: OPENED, priority: NORMAL,
                        children: [
                            { key: "proof", title: "Proofread the texts", state: NEW, priority: LOW,
                                comments: "A subitem of a subitem. The hierarchy can be 10 levels deep." }
                        ] },
                    { key: "phone", title: "Test on a phone", state: NEW }
                ] },
            { key: "announce", title: "Announce the launch", state: NEW, priority: NORMAL, color: ORANGE,
                comments: "This item is linked to “Launch the new website”. A link is shown in both items and is removed from both when you remove it." }
        ] }]
    },
    {
        id: "weekly", title: "exampleWeeklyTitle", summary: "exampleWeeklySummary",
        groups: [
            { name: `${EXAMPLE_GROUP_PREFIX}Work week`, color: PURPLE, items: [
                { key: "invoices", title: "Send the invoices", state: OPENED, priority: CRITICAL, comments: "Critical items stand out in the list." },
                { key: "meeting", title: "Prepare the Monday meeting", state: OPENED, priority: HIGH },
                { key: "report", title: "Write the weekly report", state: NEW, priority: NORMAL, links: ["meeting"] },
                { key: "mail", title: "Answer the mail", state: DONE, priority: LOW }
            ] },
            { name: `${EXAMPLE_GROUP_PREFIX}Home`, color: ORANGE, items: [
                { key: "dentist", title: "Call the dentist", state: NEW, priority: NORMAL },
                { key: "gym", title: "Go to the gym", state: NEW, priority: LOW },
                { key: "weekend", title: "Plan the weekend", state: NEW, priority: NONE,
                    comments: "Sort the list by priority (Sort by → Priority) or filter by priority to see what matters most." }
            ] }
        ]
    },
    {
        id: "lists", title: "exampleListsTitle", summary: "exampleListsSummary",
        groups: [
            { name: `${EXAMPLE_GROUP_PREFIX}Reading list`, color: BLUE, items: [
                { key: "book1", title: "A novel for the holidays", state: NEW },
                { key: "book2", title: "A book about gardening", state: OPENED, comments: "Use the comments field for notes, quotes or page numbers." },
                { key: "article", title: "An article to read later", state: NEW, urls: [{ label: "The article", url: "https://example.com/article" }] },
                { key: "book3", title: "The book from last year", state: DONE }
            ] },
            { name: `${EXAMPLE_GROUP_PREFIX}Shopping`, color: GREEN, items: [
                { key: "milk", title: "Milk", state: NEW },
                { key: "bread", title: "Bread", state: NEW },
                { key: "apples", title: "Apples", state: DONE },
                { key: "batteries", title: "Batteries", state: NEW, priority: HIGH }
            ] }
        ]
    },
    {
        id: "checklist", title: "exampleChecklistTitle", summary: "exampleChecklistSummary",
        groups: [{ name: `${EXAMPLE_GROUP_PREFIX}Release checklist`, color: RED, items: [
            { key: "release", title: "Release version 1.0", state: OPENED, priority: HIGH,
                comments: "Set this item to Done: all subitems become Done with it. Set it back to Opened: they return to the state they had before. A subitem that was already Done stays Done.",
                children: [
                    { key: "prepare", title: "Prepare", state: OPENED, children: [
                        { key: "version", title: "Update the version number", state: DONE },
                        { key: "notes", title: "Write the release notes", state: OPENED }
                    ] },
                    { key: "test", title: "Test", state: OPENED, children: [
                        { key: "auto", title: "Run the automated tests", state: DONE },
                        { key: "hand", title: "Try the main flows by hand", state: OPENED }
                    ] },
                    { key: "publish", title: "Publish", state: NEW, children: [
                        { key: "build", title: "Build the package", state: NEW },
                        { key: "submit", title: "Submit it to the store", state: NEW }
                    ] }
                ] }
        ] }]
    }
]);

// ---------------------------------------------------------------- numbers for the preview

// { groups, items, subitems, links, maxDepth } of a set, without making any data.
export function describeExample(example) {
    let items = 0;
    let subitems = 0;
    let maxDepth = 0;
    const links = new Set();
    for (const group of example.groups) {
        const walk = (list, depth, parentKey) => {
            for (const item of list) {
                items++;
                if (parentKey !== null) subitems++;
                maxDepth = Math.max(maxDepth, depth);
                for (const target of item.links ?? []) links.add([item.key, target].sort().join("|"));
                walk(item.children ?? [], depth + 1, item.key);
            }
        };
        walk(group.items, 1, null);
    }
    return { groups: example.groups.length, items, subitems, links: links.size, maxDepth };
}

// ---------------------------------------------------------------- making real data

// Turns a set into groups and TODOs with new ids, ready for a StorageManager transaction.
// existingGroups: the groups that exist now (names are kept unique: a taken name gets " (2)", " (3)", ...); the new groups go at the
// end of the sidebar. Returns { groups: [group], todos: [todo] }. Links are made on both sides; the sort order is 1024 apart.
export function instantiateExample(example, { existingGroups = [], now = nowIso(), makeId = newId } = {}) {
    const taken = new Set(existingGroups.map((g) => normalizeText(g.name)));
    const sortStart = sortOrderAtEnd(existingGroups);
    const groups = [];
    const todos = [];
    const byKey = new Map();
    const wantedLinks = [];

    example.groups.forEach((spec, groupIndex) => {
        let name = spec.name;
        for (let n = 2; taken.has(normalizeText(name)); n++) name = `${spec.name} (${n})`;
        taken.add(normalizeText(name));
        const group = createGroup({ name, color: spec.color ?? null, sortOrder: sortStart + groupIndex * LIMITS.SORT_STEP }, { id: makeId(), now });
        groups.push(group);
        const add = (list, parentId) => {
            list.forEach((item, index) => {
                const todo = createTodo({
                    groupId: group.id, title: item.title, state: item.state ?? NEW, priority: item.priority ?? NONE, color: item.color ?? null,
                    comments: item.comments ?? "", urls: (item.urls ?? []).map((u) => createUrlEntry(u, makeId())),
                    parentId, sortOrder: (index + 1) * LIMITS.SORT_STEP
                }, { id: makeId(), now });
                todos.push(todo);
                byKey.set(item.key, todo);
                for (const target of item.links ?? []) wantedLinks.push([item.key, target]);
                add(item.children ?? [], todo.id);
            });
        };
        add(spec.items, null);
    });

    for (const [a, b] of wantedLinks) {
        const from = byKey.get(a);
        const to = byKey.get(b);
        if (!from || !to || from === to) continue;
        if (!from.linkedItemIds.includes(to.id)) from.linkedItemIds.push(to.id);
        if (!to.linkedItemIds.includes(from.id)) to.linkedItemIds.push(from.id);
    }
    return { groups, todos };
}
