// What a drop would do, and whether it is allowed (features 6.1 to 6.7, plan section 12). Pure: the dragged thing, the place it is over and the
// data go in; { ok, op, ... } or { ok: false, reason } come out. Nothing is changed here; the components ask while the pointer moves and
// call the managers (which check the rules again) when the item is dropped. The reasons are the codes of the relationship rules plus a few
// of the drop itself; reasonText() in components/drag-drop.js turns them into sentences.
import { isOverviewGroup } from "../models/group-model.js";
import { checkMoveToGroup, checkParent, buildChildIndex } from "./relationship-rules.js";

// Operations
export const OPS = Object.freeze({
    MOVE_GROUP: "move-group", MENU: "menu", SUBITEM: "subitem", LINK: "link", REORDER: "reorder", REORDER_PARENT: "reorder-parent", REORDER_GROUPS: "reorder-groups"
});

const refuse = (reason) => ({ ok: false, reason });
const get = (todos, id) => (typeof id === "string" && Object.hasOwn(todos, id) ? todos[id] : null);

// The two relationship choices of a drop on an item: can the source become a subitem of the target, can the two be linked?
export function relationChoices(todos, sourceId, targetId, index = buildChildIndex(todos)) {
    const source = get(todos, sourceId);
    const target = get(todos, targetId);
    if (!source || !target) return { subitem: refuse("notFound"), link: refuse("notFound") };
    if (sourceId === targetId) return { subitem: refuse("self"), link: refuse("selfLink") };
    const subitem = source.parentId === targetId ? refuse("alreadyChild") : (() => { const c = checkParent(todos, sourceId, targetId, index); return c.ok ? { ok: true } : refuse(c.reason); })();
    const link = source.linkedItemIds.includes(targetId) && target.linkedItemIds.includes(sourceId) ? refuse("duplicateLink") : { ok: true };
    return { subitem, link };
}

// ctx: { todos, groups, canReorder } - canReorder: the list shows ONE physical group in manual order without search or filter.
// source: { type: "item", id } | { type: "group", id }
// target: { kind: "group", groupId } | { kind: "virtual" } | { kind: "item", id, zone: "top" | "middle" | "bottom" } | { kind: "children", parentId, beforeId }
//       | { kind: "editor-subitems", itemId } | { kind: "editor-links", itemId } | { kind: "group-order", beforeId }
export function evaluateDrop(source, target, ctx) {
    const { todos, groups } = ctx;
    if (source.type === "group") return evaluateGroupDrop(source, target, ctx);
    const item = get(todos, source.id);
    if (!item) return refuse("notFound");
    const index = buildChildIndex(todos);

    switch (target.kind) {
        case "virtual": return refuse("virtualTarget");
        case "group": {
            if (!Object.hasOwn(groups, target.groupId)) return refuse("notFound");
            if (isOverviewGroup(groups[target.groupId])) return refuse("overviewTarget");
            if (item.groupId === target.groupId) return refuse("sameGroup");
            const check = checkMoveToGroup(todos, source.id);
            return check.ok ? { ok: true, op: OPS.MOVE_GROUP, groupId: target.groupId } : refuse(check.reason);
        }
        case "editor-subitems": {
            const choices = relationChoices(todos, source.id, target.itemId, index);
            return choices.subitem.ok ? { ok: true, op: OPS.SUBITEM, parentId: target.itemId } : refuse(choices.subitem.reason);
        }
        case "editor-links": {
            const choices = relationChoices(todos, source.id, target.itemId, index);
            return choices.link.ok ? { ok: true, op: OPS.LINK, otherId: target.itemId } : refuse(choices.link.reason);
        }
        case "item": {
            const over = get(todos, target.id);
            if (!over) return refuse("notFound");
            // An edge of an item reorders - but only where an order exists; elsewhere an edge acts like the middle.
            if (target.zone !== "middle" && ctx.canReorder) return evaluateReorder(item, over.parentId, target.zone === "top" ? over.id : nextSiblingId(todos, over), over.groupId, ctx, index, over.id, target.zone);
            if (over.id === item.id) return refuse("self");
            const choices = relationChoices(todos, source.id, over.id, index);
            if (!choices.subitem.ok && !choices.link.ok) return refuse(choices.subitem.reason === "alreadyChild" ? choices.link.reason : choices.subitem.reason);
            return { ok: true, op: OPS.MENU, targetId: over.id, choices };
        }
        case "children": {
            if (!ctx.canReorder) return refuse("reorderNotAllowed");
            const parent = get(todos, target.parentId);
            if (!parent) return refuse("notFound");
            return evaluateReorder(item, parent.id, target.beforeId ?? null, parent.groupId, ctx, index, null, null);
        }
        default: return refuse("notFound");
    }
}

// The sibling after `over` (for a drop on the bottom edge: "before the next one").
function nextSiblingId(todos, over) {
    const siblings = Object.values(todos).filter((x) => x.groupId === over.groupId && x.parentId === over.parentId).sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
    const at = siblings.findIndex((x) => x.id === over.id);
    return siblings[at + 1]?.id ?? null;
}

function evaluateReorder(item, newParentId, beforeId, groupId, ctx, index, overId, zone) {
    const { todos } = ctx;
    if (item.groupId !== groupId) return refuse("reorderOtherGroup");
    if (overId === item.id) return refuse("samePlace");
    if (beforeId === item.id) return refuse("samePlace");
    if (newParentId === item.id) return refuse("cycle");          // between its own subitems: inside itself
    const check = checkParent(todos, item.id, newParentId, index);
    if (!check.ok) return refuse(check.reason);
    const siblings = Object.values(todos).filter((x) => x.groupId === groupId && x.parentId === newParentId).sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
    if (item.parentId === newParentId) {
        // Dropping next to where it already is changes nothing.
        const order = siblings.map((x) => x.id);
        const without = order.filter((id) => id !== item.id);
        const at = beforeId === null ? without.length : without.indexOf(beforeId);
        if (without.slice(0, at).length === order.indexOf(item.id)) return refuse("samePlace");
    }
    return { ok: true, op: item.parentId === newParentId ? OPS.REORDER : OPS.REORDER_PARENT, parentId: newParentId, beforeId, zone };
}

function evaluateGroupDrop(source, target, ctx) {
    const { groups } = ctx;
    if (!Object.hasOwn(groups, source.id)) return refuse("notFound");
    if (target.kind === "virtual") return refuse("virtualTarget");
    if (target.kind !== "group-order") return refuse("groupOnly");
    if (target.beforeId === source.id) return refuse("samePlace");
    if (target.beforeId !== null && !Object.hasOwn(groups, target.beforeId)) return refuse("notFound");
    const order = Object.values(groups).sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id)).map((g) => g.id);
    const without = order.filter((id) => id !== source.id);
    const at = target.beforeId === null ? without.length : without.indexOf(target.beforeId);
    if (at === order.indexOf(source.id)) return refuse("samePlace");
    return { ok: true, op: OPS.REORDER_GROUPS, beforeId: target.beforeId };
}
