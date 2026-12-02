# My TODO List — User guide

My TODO List keeps your TODO items in a browser tab, on your own computer. Nothing is sent anywhere and you need no account. This guide shows how to do everyday tasks, step by step. The same text is available inside the application: press `F1` or use the **Help** button in the header.

## What My TODO List is

- **Items.** A TODO item has a title, comments, a state (New, Opened or Done), a priority, a color and any number of web links.
- **Groups.** Every item lives in exactly one group. The first group is called **Inbox**. Four views, **All Items**, **Opened**, **New** and **Done**, show items from all groups at once.
- **Subitems and links.** An item can have subitems (up to 10 levels deep) and can be linked to other items, also in other groups.
- **Two ways to look.** Show the items as a table or as colored tiles.
- **Safe.** Every basic change can be undone, and you can save a backup file and load it again.
- **Private.** Your data stays in this browser. The extension works without a network connection and has no access to websites.

## Open the application

1. Click the My TODO List icon in the Edge toolbar. The application opens in its own tab.
2. If the application is already open, clicking the icon again brings that tab to the front instead of opening another one.
3. You can open the application in more than one tab. Changes made in one tab appear in the others within a second.

The first time you start, there is one group, **Inbox**, no items, and a hint strip with a **Got it** button. Press **Got it** and the hint does not come back.

## The screen

- **Header** (top): the search field, the **+ New TODO** button, **Undo** with a small arrow for the history, **Settings** (the gear) and **Help**.
- **Groups** (left): the four views and your groups. The **☰** button collapses the sidebar to a narrow strip.
- **Items** (middle): your items as a table or as tiles, with the sort and filter controls above them.
- **Editor** (right): the item you opened.
- **Related items** (far right): the subitems, the linked items and the other items of the group of the open item. This panel disappears when the window is narrower than 900 pixels.
- **Status bar** (bottom): how many items there are, the save status, and the date of your last backup.

You can drag the thin separators between the areas to make them wider or narrower. Focus a separator with `Tab` and use `←` and `→` to resize it with the keyboard.

## Create and edit items

### Create an item

1. Press **+ New TODO** in the header.
2. The new item is selected and its title "New TODO" is highlighted in the editor. Type the real title.
3. A message offers **Show in list**, which moves you to the item in the list.

The new item goes into the group you are looking at. In a view that has no group (All Items, Opened, New, Done) it goes into the default group, which you can choose in Settings.

### The editor

Click an item to open it in the editor. The editor has these fields:

- **Title**: 1 to 1,024 characters.
- **State**: New, Opened or Done. You can change it in any direction.
- **Priority**: None, Low, Normal, High or Critical.
- **Group**: the group the item lives in.
- **Color**: a color for the item, or the default color.
- **Comments**: free text. Line breaks are kept.
- **Links**: web links and file links of the item (see below).
- **Subitems**, **Parent** and **Linked items**: see "Subitems and links".

### Save your changes

Changes are saved automatically after a pause (5 minutes by default; you can change this in Settings → Editor). They are also saved at once when you:

- press **Save** or `Ctrl` + `S`,
- open another item,
- switch to another tab or window.

The status bar shows **Unsaved changes — saves automatically in …** while there is something to save, and **All changes saved** afterwards. If saving fails you see **Not saved** and a message with **Retry**; your text stays in the fields.

### States and priority

- **New**: not started. **Opened**: in progress. **Done**: finished. When you mark an item Done, it remembers the date.
- If an item has subitems, marking it Done marks all its subitems Done as well. Setting the parent back to New or Opened returns the subitems to the state they had before (a subitem that was Done by itself stays Done). While the parent is Done, a subitem that was closed by it cannot be reopened; the editor tells you to reopen the parent first and offers a link to it.
- The priority is only a label and a way to sort and filter; it does not change anything else.

### Color

1. In the editor choose a color from the swatches, type a color such as `#FFD700`, or press **Custom…** to choose any color.
2. The text on the item stays readable: the application picks black or white text automatically. The line under the picker shows the contrast.
3. Press **Use default color** to go back to the look of your theme.

### Links (web addresses and files)

1. In the **Links** section add an address and, if you like, a label.
2. Only `http`, `https` and `file` addresses are accepted. If you type `example.com`, the application adds `https://` for you. Other kinds, such as `javascript:`, are refused with a message.
3. A Windows path such as `C:\Folder\file.txt` is turned into a `file:` address. For these links the buttons are **Open** and **Copy path**. Edge blocks `file:` links from extensions unless you switch on **Allow access to file URLs** for this extension on the `edge://extensions` page; the application tells you this when you press **Open**.

### Duplicate an item

- **Duplicate** makes a copy right below the original. The copy is a new item in state **New** with the title "Copy of …". Your unsaved typing is saved first.
- **Duplicate…** lets you choose what to copy: the properties, the links (web addresses), the links to other items, and the subitems.

### Delete an item

1. Open the item and press **Delete**, or use the action menu (see below).
2. Confirm. The focus moves to the next item.
3. A message offers **Undo** for 8 seconds. Undo brings the item back, together with its links to other items.

If the item has subitems, a dialog asks what should happen to them: **Detach** (they become top-level items), **Move** (put them under another item of the group) or **Delete the subitems too** (you see how many items that deletes and confirm).

## Groups and views

### Work with groups

- Press **+ Add Group** at the bottom of the sidebar and type a name. `Enter` saves, `Esc` cancels.
- Right-click a group (or focus it and press `Shift` + `F10`, or the menu key) for **Rename Group**, **Change Color**, **Group properties…**, **Add Group**, **Move Up**, **Move Down** and **Delete Group**. `F2` renames the focused group.
- A group name can have up to 64 characters. Two groups cannot have the same name, even in different letter case or with and without accents.
- Deleting a group asks where its items should go. The last remaining group that holds items cannot be deleted.
- Every group can have a color, shown in the sidebar.

### Overview groups

An overview group collects marked pieces of text from the comments of your items and shows them in one place, for example everything you noted for "Yesterday".

**Make an overview**

1. Press **+ Add Group** and give the group a name. The name is also the **key** that is searched for.
2. Right-click the group, choose **Group properties…**, check **Is Overview** and press **OK**.

Only an empty group can become an overview, at least one normal group must remain, and the name cannot contain `=`. If it was your default group for new items, another group takes over that role. You can have as many overviews as you like.

**Mark text in a comment**

Open an item, press **Insert KEY block** under the comment field and choose the overview. A block of three lines is added at the end of the comment:

- `==KEY:Yesterday==` opens the block, with the name of the overview.
- `Overview text here.` is a placeholder: replace it with your own text, on one or more lines, or leave it empty.
- `==` closes the block. Without it the block runs to the end of the comment.

You can also type these lines yourself. Each marker stands on its own line. Upper and lower case matter: `==KEY:yesterday==` does not belong to the overview "Yesterday". One comment can hold blocks for several overviews.

**Read an overview**

- Click the overview in the sidebar. Each matching item appears with its title, state and priority, and the text of its block below.
- The oldest item comes first. A matching subitem is shown inside its matching parent.
- The view is read-only, and **+ New TODO** is off while it is shown. Click a title to open the item in its own group.
- Search and filters work inside an overview. A search in **All groups** shows the usual result list.

**Rename or delete an overview**

- Renaming changes the key. Blocks that already use the old name are not rewritten and are no longer collected; the dialog warns you about this.
- Deleting an overview removes only the group. No item is changed, and **Undo** brings it back.
- An overview holds no items of its own, so you cannot move or drag an item into it.

An older version of the application, without overview groups, cannot import a backup made by this one.

### The four views

**All Items**, **Opened**, **New** and **Done** show items from every group, filtered by state (All Items shows everything). They are not groups: you cannot add items "to" them and you cannot delete them. You can rename them and give them a color (right-click → **Rename view** or **Change Color**, or in Settings → Views); **Reset to default** brings back the original name and color of that view.

### Move an item to another group

1. Open the item and change the **Group** field, or choose **Move to group…** in the action menu.
2. The item goes to the end of the other group. Its subitems come with it.
3. The message offers **Show in group** and **Undo**.

A subitem cannot be moved to another group on its own: detach it from its parent first, or move the parent.

## Subitems and links between items

### Subitems

A subitem is an item that sits under a parent. A subitem always lives in the same group as its parent, and the hierarchy can be at most 10 levels deep.

1. Open the parent and press **+ Create Subitem** in the **Subitems** section, or **+ Attach Existing TODO** to attach an item that already exists.
2. To change or remove the parent of an item, use **Parent** in its editor (**+ Set Parent**, **Change parent**, **Detach**).
3. In the table, a parent has a small arrow: click it, or press `→` and `←`, to expand and collapse its subitems.

The application refuses changes that would make a loop (an item under its own subitem), put an item under a parent in another group, or go deeper than 10 levels. It tells you the reason and changes nothing.

### Links between items

1. Open an item and press **+ Add Link** in the **Linked items** section.
2. Choose the other item. A list shows up to 50 items; type to narrow it. Items that cannot be linked stay in the list with the reason, for example "Already linked".
3. The link appears in both items. Removing it from one item removes it from both. Items in different groups can be linked.

Do not confuse these with **Links** (web addresses). **Linked items** connect two TODO items to each other.

### The related-items panel

The panel on the right shows, for the open item, its **Subitems**, its **Linked items** and the **Items in** its group, each with a count. Click an item in the panel to open it; the group you are looking at does not change. Each section can be collapsed. The field **Find in** (the group name) searches only the items of that group.

## Find items

- **Search.** Type in the search field in the header. Results follow while you type. Capital letters and accents are ignored: `cafe` finds "Café".
- **Start of field.** With the **Start of field** box ticked, the text must match the beginning of the title, the comments or a link; unticked, it may match the beginning of any word.
- **Active view / All groups.** The list next to the search field chooses whether to search only the group or view you are looking at, or all groups. A message tells you when you are looking at results from all groups and lets you go back.
- **Filters.** Above the list, the buttons **State**, **Priority**, **Group** and **Color** open menus where you tick values; **Has links** and **Has subitems** are switches; **Clear filters** removes them all. Filters narrow the list first, then the search works on what is left.
- Press `Esc` in the search field to clear it. The number of results is announced to screen readers.

When a subitem matches but its parent does not, the parent is shown greyed above it. A collapsed parent can show how many matches it holds inside.

## Table and tiles

### Table

- Columns: color, title, priority, state, modified and links (how many items it is linked to). In the four views a **Group** column is added.
- Click a column heading to sort by it; click again to reverse the order. Or use the **Sort by** list, which also offers **Date created** and **Manual order**. Manual order is the default in a group and is the only order in which you can move items up and down.
- Press **Columns** (or right-click the heading) to hide and show columns, and **Reset this view's layout** to start over. Drag the edge of a column heading to change its width.
- Each view remembers its sort order, columns, expanded items and display mode.

### Tiles

Choose **Tiles** next to **View as** to see the items as cards. A card shows the title, priority, state, the first lines of the comments, the number of links and "3 subitems, 1 done", in the color of the item. Use the size setting (small, medium, large) to change the card size. Choose **List** to go back to the table.

### Peek at an item, and the action menu

- **Right-click** an item to see a read-only preview next to it, without changing what you are editing. It shows the location, the state, comments, links, linked items and subitems. `Esc` closes it. With the keyboard, press `Space` on an item.
- **Shift + right-click** an item, or press its **⋯** button, or the menu key or `Shift` + `F10`, to open the action menu: **Edit**, **Duplicate**, **Duplicate…**, **Change state…**, **Move to group…**, **Move up**, **Move down** and **Delete**.
- **Move up** and **Move down** change the order of an item among its siblings. They work in manual order only; in a sorted or filtered list they are greyed out, with a button **Use manual order**.

### Back and forward

The application remembers the items you opened. **Alt** + **←** and **Alt** + **→** go back and forward, and so do the **‹** and **›** buttons. Reloading the page or opening a bookmark shows the same view and item again.

## Drag and drop

You can drag with the mouse. Everything you can drag you can also do from the editor or the action menu.

- **Onto a group in the sidebar:** moves the item, with its subitems, to the end of that group.
- **Onto the middle of another item** (in the list or in the related-items panel): a small menu offers **Make … a subitem of …** and **Link … and …**.
- **Onto the Subitems or Linked items section of the editor:** makes the dragged item a subitem or links it to the open item at once.
- **Between two items** (a line shows where): changes the order, in manual order only. Dropping at the lower edge of an open parent makes the item its first subitem.
- **Onto a group between other groups:** changes the order of the groups. The four views cannot be moved.

While you drag, a hint names what will happen. If the drop is not allowed, the mouse pointer shows a "not allowed" sign and the hint gives the reason, for example "in another group". Press `Esc` to cancel a drag.

## Undo

- Press **Undo** in the header, or `Ctrl` + `Z` when the cursor is not in a text field, to take back the last change. The button says what it would undo.
- The small arrow next to **Undo** opens the history. Choose an older step to undo it and all newer steps.
- After deleting something, a message offers **Undo** for 8 seconds.
- The history keeps the last 50 steps by default (Settings → Undo: 1 to 200) and survives closing the browser.
- Not undoable: settings (they have **Reset to default**), exporting, and importing. Import has its own safety net: **Restore** (see "Backup").

## Backup: export, import and restore

### Export a backup

1. Open **Settings** → **Data** and press **Export a backup**.
2. Edge saves a file named like `my-todo-backup-2026-03-14-0930.json` in your downloads folder. The file holds your items, groups and settings, and nothing else.
3. The status bar shows the date of your last export. After 30 days or 50 changes without an export it turns amber and says **Backup due**; click it to export. You can switch this reminder off in Settings → Data.

Keep a backup somewhere safe. If you remove the extension, its data is deleted with it.

### Import a backup

1. Open **Settings** → **Data** and press **Import a backup…**, then choose the file.
2. The application checks the file. A file that is not valid is refused with the reason and nothing changes.
3. Choose **Merge** (add the items of the file to yours; items with the same id are overwritten, groups with the same name are joined) or **Replace** (your data is replaced by the file). A preview such as "12 new, 5 overwritten, 0 removed" shows what will happen. Tick **Import settings** if you also want the settings of the file.
4. Before anything changes, your current data is saved as a safety copy.
5. When it is done, a report tells you what was added or overwritten and lists everything that had to be repaired (for example a title that was too long, an invalid color, a link to an item that does not exist). You can **Copy report** or **Save as text file**.

### Restore the data from before an import

If the import was not what you wanted: **Settings** → **Data** → **Restore** (also in the import report). The data is put back in one step, and the data you had just before restoring is kept as the new safety copy, so pressing **Restore** again reverses it.

## Settings

Open the gear in the header. Every setting has **Reset to default**; **Reset all settings** (it asks first) leaves your items and groups alone.

- **General:** the default view of a group (List or Tiles), the group for new items in a view that has no group, and the priority, color and state of new items.
- **Editor:** the autosave time (5 seconds to 60 minutes; default 5 minutes).
- **Undo:** the number of undo steps to keep (1 to 200; default 50).
- **Views:** the name and color of the four views.
- **Appearance:** the theme (System, Light or Dark) and the size of tiles.
- **Data:** export, import, restore, and the backup reminder.
- **About:** the version, how many items and groups you have, how much space they use, the privacy statement, **Copy diagnostics** and the list of keyboard shortcuts.

## Example TODO lists

The Help page has ready-made example lists. Each example adds its own group, with a name that starts with **Example –**, so it is easy to find and delete.

| Example | What it shows |
|---|---|
| Getting started | The basics: states, priority, color, links, Done and Undo |
| Website project | A parent with subitems, and a link between two items |
| Weekly plan | Two groups and the use of priorities |
| Reading and shopping lists | Simple lists in two groups |
| Release checklist | A nested checklist and the Done cascade |

1. Open the Help page (`F1`) and go to **Example TODO lists**.
2. Read what the example contains (number of groups, items, subitems and links) and press **Add this example to my TODOs**.
3. The example is added next to your own data. Nothing of yours is changed or overwritten. Adding the same example again creates a second group named "… (2)".
4. If you do not like it, press **Undo** in the application, or delete the example group (items of the group go with it after you confirm).

## Keyboard shortcuts

The whole application can be used with the keyboard. Press `Tab` to move through the areas; inside a list, tree or grid the arrow keys move between entries. The same list is in Settings → About.

### Everywhere

| Keys | What it does |
|---|---|
| `F1` | Open the Help page |
| `Ctrl` + `S` | Save the open item at once (and no “Save page” dialog of the browser) |
| `Ctrl` + `Z` | Undo the last step (only outside text fields and dialogs) |
| `Esc` | Close a dialog, a menu or the preview |
| `Tab` | Move through the controls |
| `Alt` + `←` | Back to the previously opened item |
| `Alt` + `→` | Forward to the next opened item |

### Groups and views (sidebar)

| Keys | What it does |
|---|---|
| `↑` `↓` | Move to the previous or next entry |
| `Home` `End` | Move to the first or last entry |
| `Enter` `Space` | Open the focused group or view |
| `F2` | Rename the focused group or view |
| `Delete` | Delete the focused group (you are asked first) |
| `Shift` + `F10` or `Menu` | Open the menu of the focused entry |

### Items (list and tiles)

| Keys | What it does |
|---|---|
| `↑` `↓` | Move to the previous or next item |
| `Home` `End` | Move to the first or last entry |
| `←` `→` `↑` `↓` | Move between tiles in all four directions |
| `→` | Expand the item; again: go to its first subitem |
| `←` | Collapse the item; on a collapsed subitem: go to its parent |
| `Enter` | Open the item in the editor |
| `Space` | Open the preview of the item (`Esc` closes it) |
| `Shift` + `F10` or `Menu` | Open the menu of the focused entry |
| `Delete` | Delete the item (you are asked first) |

### Editor and layout

| Keys | What it does |
|---|---|
| `Ctrl` + `S` | Save the item you are editing |
| `←` `→` | Resize an area when its separator has the focus |

### Menus

| Keys | What it does |
|---|---|
| `↑` `↓` | Move through the entries |
| `Home` `End` | First or last entry |
| `Esc` | Close the menu |

## When something goes wrong

- **"Could not save — your change was not applied."** The change was not written and your data is unchanged. Press **Retry**. The editor keeps your text.
- **"This item was changed in another tab."** You edited an item that someone (you, in another tab) changed meanwhile. Choose **Keep my version**, **Load their version**, or **Compare** to choose field by field. Nothing is saved until you choose.
- **"This item was deleted in another tab."** Press **Restore with my text** to create the item again with your text.
- **Recovered unsaved text.** If you closed a tab with unsaved text that could not be saved, the application offers it at the next start: **Restore**, or (if the item changed or was deleted since) **Restore as a new item** and **Copy text**. Recovered texts are kept for 30 days, at most 20 of them.
- **"My TODO List was updated."** The extension was updated or reloaded while a tab was open. Press **Reload this tab**.
- **"Something went wrong. Your data is safe."** An unexpected error happened. **Reload** the tab; **Copy details** copies a short technical text (version, browser, error) that contains none of your titles, comments or links, in case you want to report the problem.
- **"Your data could not be opened."** The stored data is damaged. Nothing is deleted. You can **Export the raw data**, **Restore from the last backup** (if there is one), or **Start with empty data**, which asks first and keeps a copy of the damaged data.

## Privacy

- No data leaves your device. The extension never sends anything to any server.
- Nothing is collected: no analytics, no tracking, no accounts.
- Your items, groups and settings are stored only in this browser, on this device.
- Unsaved text is kept locally for up to 30 days so that it can be recovered after a conflict or a failed save.
- The extension asks only for local storage (and unlimited local storage). It has no access to websites.
- It loads no code from the internet; everything it runs ships inside the extension.
- If you remove the extension, its data is deleted. Export a backup first if you want to keep a copy.
