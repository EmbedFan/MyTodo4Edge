// Connects the drag-and-drop base (components/drag-drop.js) to the rules (core/drop-rules.js) and to the managers (features 6.2 to 6.6).
// Every target asks evaluateDrop() while the pointer moves and, on a drop, calls exactly one manager operation (one transaction, one undo
// step). No data is changed here.
import { OPS, evaluateDrop } from "../core/drop-rules.js";
import { parseViewKey } from "../core/views.js";
import { t } from "../utils/i18n.js";
import { openContextMenu } from "./context-menu.js";
import { reasonText, zoneOf } from "./drag-drop.js";

// dnd: createDragDrop(); storage: cached state; viewLayout, find: whether an order exists; flows: { move } (the move flow of 3.3);
// rel: RelationshipManager (the menu of 6.3 and the zones of 6.4); notifier + undo + events: the Undo toast after a relationship change;
// reorder: the edges of items reorder (feature 6.5).
export function createDropActions({ dnd, storage, viewLayout, find, flows, groups = null, rel = null, notifier = null, undo = null, events = null, reorder = true, announce = () => {} }) {
    // The data and the one fact the rules need besides it: is there a manual order in the list that is shown?
    const ctx = () => {
        const layout = viewLayout.get();
        return { todos: storage.getAllTodos(), groups: storage.getGroups(), canReorder: reorder && !layout.virtual && layout.sort === "manual" && !find.active() };
    };
    const titleOf = (id) => storage.getTodo(id)?.title ?? "";
    const groupName = (id) => storage.getGroup(id)?.name ?? "";
    const evaluate = (payload, target) => evaluateDrop(payload, target, ctx());

    // Rows, tiles and panel rows are drag sources for their item.
    const source = (element, id) => dnd.draggable(element, () => ({ type: "item", id }));

    // ---- feature 6.2: groups in the sidebar
    // ---- feature 6.6: the groups of the sidebar can be dragged to change their order
    const groupList = () => Object.values(storage.getGroups()).sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
    function groupSource(element, key) {
        const parsed = parseViewKey(key);
        dnd.draggable(element, () => (parsed?.type === "group" ? { type: "group", id: parsed.id } : null));     // the virtual views cannot be dragged
    }

    function sidebarTarget(element, key) {
        const parsed = parseViewKey(key);
        if (parsed === null) return;
        dnd.target(element, {
            describe: (payload, event) => {
                if (payload.type === "group") {
                    if (parsed.type !== "group") return { ok: false, reason: "virtualTarget" };
                    // The upper half puts the group in front of this one, the lower half behind it.
                    const rect = element.getBoundingClientRect();
                    const upper = event.clientY - rect.top < rect.height / 2;
                    const list = groupList();
                    const at = list.findIndex((g) => g.id === parsed.id);
                    const beforeId = upper ? parsed.id : list[at + 1]?.id ?? null;
                    const verdict = evaluate(payload, { kind: "group-order", beforeId });
                    if (!verdict.ok) return { ok: false, reason: verdict.reason };
                    return { ok: true, label: t("dropLabelGroup", [groupName(payload.id)]), zone: upper ? "top" : "bottom", verdict };
                }
                if (payload.type !== "item") return null;
                const target = parsed.type === "group" ? { kind: "group", groupId: parsed.id } : { kind: "virtual" };
                const verdict = evaluate(payload, target);
                if (!verdict.ok) return { ok: false, reason: verdict.reason };
                return { ok: true, label: t("dropLabelMoveGroup", [titleOf(payload.id), groupName(parsed.id)]), verdict };
            },
            drop: async (payload, event, verdict) => {
                if (payload.type === "group") {
                    const outcome = await groups.reorder(payload.id, verdict.verdict.beforeId);
                    if (outcome.ok && outcome.moved) { announce(t("dropAnnGroupMoved", [groupName(payload.id)])); if (notifier && undo && events) notifier.undoToast({ message: t("dropAnnGroupMoved", [groupName(payload.id)]), undo, storage, events, key: "drop-group-order" }); }
                    return;
                }
                flows.move.run(payload.id, verdict.verdict.groupId);
            }
        });
    }

    // The narrow strip (collapsed sidebar) is not a target: the pointer shows the prohibited cursor and why.
    function stripTarget(element, isCollapsed) {
        dnd.target(element, {
            describe: (payload) => (payload.type === "item" && isCollapsed() ? { ok: false, reason: "virtualTarget" } : null),
            drop: () => {}
        });
    }

    // ---- feature 6.3: a drop on an item (and on a row of the right-hand panel)
    // The middle of the item opens a small menu at the drop point: Make subitem / Link item / Cancel. A choice that is not allowed stays
    // in the menu, disabled, with the reason as its tooltip. Each choice is one manager call (one transaction, one undo step).
    async function runRelation(promise, message, key) {
        const outcome = await promise;
        if (!outcome.ok) { announce(outcome.message ?? reasonText(outcome.reason), { assertive: true }); return outcome; }
        announce(message);
        if (notifier && undo && events) notifier.undoToast({ message, undo, storage, events, key: `drop-${key}` });
        return outcome;
    }

    function openRelationMenu(sourceId, targetId, at, opener, choices) {
        const sourceTitle = titleOf(sourceId);
        const targetTitle = titleOf(targetId);
        const reasonOf = (choice) => (choice.ok ? undefined : reasonText(choice.reason));
        const items = [
            { label: t("dropMenuSubitem", [sourceTitle, targetTitle]), disabled: !choices.subitem.ok, title: reasonOf(choices.subitem),
                onSelect: () => runRelation(storage.getTodo(sourceId)?.parentId ? rel.reparent(sourceId, targetId) : rel.attach(sourceId, targetId), t("relAnnAttached", [sourceTitle]), "subitem") },
            { label: t("dropMenuLink", [sourceTitle, targetTitle]), disabled: !choices.link.ok, title: reasonOf(choices.link),
                onSelect: () => runRelation(rel.addLink(sourceId, targetId), t("relAnnLinked", [targetTitle]), "link") },
            { separator: true },
            { label: t("dropMenuCancel"), onSelect: () => {} }
        ];
        return openContextMenu({ items, at, opener, label: t("dropMenuLabel") });
    }

    // panel: a row of the related-items panel: always the middle, never an edge.
    function itemTarget(element, id, { panel = false } = {}) {
        dnd.target(element, {
            describe: (payload, event) => {
                if (payload.type !== "item") return null;
                const zone = panel ? "middle" : zoneOf(event, element);
                let target = { kind: "item", id, zone };
                // The bottom edge of an expanded parent is the start of its children area: the item becomes its first child.
                if (zone === "bottom" && ctx().canReorder && viewLayout.get().expanded.has(id)) {
                    const first = Object.values(storage.getAllTodos()).filter((x) => x.parentId === id).sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt))[0];
                    if (first) target = { kind: "children", parentId: id, beforeId: first.id };
                }
                const verdict = evaluate(payload, target);
                if (!verdict.ok) return { ok: false, reason: verdict.reason };
                if (verdict.op === OPS.MENU) return { ok: true, label: t("dropLabelItem", [titleOf(payload.id), titleOf(id)]), zone: "middle", verdict };
                return { ok: true, label: verdict.op === OPS.REORDER_PARENT && verdict.parentId ? t("dropLabelReorderUnder", [titleOf(payload.id), titleOf(verdict.parentId)]) : t("dropLabelReorder", [titleOf(payload.id)]), zone: target.kind === "children" ? "children" : verdict.zone, verdict };
            },
            drop: (payload, event, verdict) => {
                const rules = verdict.verdict;
                if (rules.op === OPS.MENU) openRelationMenu(payload.id, id, { x: event.clientX, y: event.clientY }, element, rules.choices);
                else runRelation(rel.reorder(payload.id, { parentId: rules.parentId, beforeId: rules.beforeId }), t("dropAnnMoved", [titleOf(payload.id)]), "reorder");
            }
        });
    }

    // ---- feature 6.4: the Subitems and Linked items sections of the editor are drop zones that act at once (no menu).
    function editorZone(element, itemId, kind) {
        const isSubitems = kind === "subitems";
        dnd.target(element, {
            describe: (payload) => {
                if (payload.type !== "item") return null;
                const verdict = evaluate(payload, { kind: isSubitems ? "editor-subitems" : "editor-links", itemId });
                if (!verdict.ok) return { ok: false, reason: verdict.reason };
                return { ok: true, label: t(isSubitems ? "dropMenuSubitem" : "dropMenuLink", [titleOf(payload.id), titleOf(itemId)]), verdict };
            },
            drop: (payload, event, verdict) => {
                const sourceId = payload.id;
                if (isSubitems) runRelation(storage.getTodo(sourceId)?.parentId ? rel.reparent(sourceId, itemId) : rel.attach(sourceId, itemId), t("relAnnAttached", [titleOf(sourceId)]), "zone-subitem");
                else runRelation(rel.addLink(itemId, sourceId), t("relAnnLinked", [titleOf(sourceId)]), "zone-link");
            }
        });
    }

    return { ctx, evaluate, source, groupSource, sidebarTarget, stripTarget, itemTarget, editorZone, openRelationMenu, runRelation, OPS, titleOf, groupName, announce };
}
