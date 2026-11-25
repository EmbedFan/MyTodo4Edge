// The keyboard shortcuts that exist, for the cheat sheet in Settings (feature 3.12; plan section 5). Groups of { keys, action }
// where `action` is a message key. Later features (table and tile views, action menu, navigation) add their rows here.
export const SHORTCUT_GROUPS = Object.freeze([
    { title: "shortcutsGroupGeneral", rows: [
        { keys: ["F1"], action: "shortcutHelp" },
        { keys: ["Ctrl", "S"], action: "shortcutSave" },
        { keys: ["Ctrl", "Z"], action: "shortcutUndo" },
        { keys: ["Esc"], action: "shortcutEscape" },
        { keys: ["Tab"], action: "shortcutTab" },
        { keys: ["Alt", "←"], action: "shortcutBack" },
        { keys: ["Alt", "→"], action: "shortcutForward" }
    ] },
    { title: "shortcutsGroupSidebar", rows: [
        { keys: ["↑", "↓"], action: "shortcutTreeMove" },
        { keys: ["Home", "End"], action: "shortcutTreeEnds" },
        { keys: ["Enter", "Space"], action: "shortcutTreeOpen" },
        { keys: ["F2"], action: "shortcutRename" },
        { keys: ["Delete"], action: "shortcutDeleteGroup" },
        { keys: ["Shift", "F10"], action: "shortcutMenu" },
        { keys: ["Menu"], action: "shortcutMenu" }
    ] },
    { title: "shortcutsGroupWorkspace", rows: [
        { keys: ["↑", "↓"], action: "shortcutListMove" },
        { keys: ["Home", "End"], action: "shortcutTreeEnds" },
        { keys: ["←", "→", "↑", "↓"], action: "shortcutTilesMove" },
        { keys: ["→"], action: "shortcutExpand" },
        { keys: ["←"], action: "shortcutCollapse" },
        { keys: ["Enter"], action: "shortcutOpenItem" },
        { keys: ["Space"], action: "shortcutPreview" },
        { keys: ["Shift", "F10"], action: "shortcutMenu" },
        { keys: ["Menu"], action: "shortcutMenu" },
        { keys: ["Delete"], action: "shortcutDelete" }
    ] },
    { title: "shortcutsGroupEditor", rows: [
        { keys: ["Ctrl", "S"], action: "shortcutSaveNow" },
        { keys: ["←", "→"], action: "shortcutSeparator" }
    ] },
    { title: "shortcutsGroupMenus", rows: [
        { keys: ["↑", "↓"], action: "shortcutMenuMove" },
        { keys: ["Home", "End"], action: "shortcutMenuEnds" },
        { keys: ["Esc"], action: "shortcutMenuClose" }
    ] }
]);
