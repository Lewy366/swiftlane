# Home: group tiles that open into tool tiles

**Why:** the owner wants to press a group on Home and then choose a tool from tiles inside it, instead of seeing every tool at once.

**Approved design**
- Top level: one tile per sidebar group (Pinned first when anything is pinned). Each tile shows the group's first four tool icons, its name and how many tools it has.
- Clicking a group shows a "Home › Group" trail with a "← Home" back button, and the group's tools as tiles (icon, name, one-line description). Esc goes back. Right-click a tool still pins it.
- Typing in the filter box skips the groups and shows every matching tool once.
- Recent tools and files only show at the top level. Opening Home always starts at the group tiles.
- Sidebar unchanged.

**Approaches:** only one fits. It reuses the sidebar's group list, so custom folders appear too. Expanding groups in place was ruled out because it is the old "everything at once" view with an extra click.

**Builder's calls:** groups have no icons of their own, so a folder-style preview of four tool icons is used. Following Microsoft's navigation guidance, a deeper level always shows where you are and gives one quick way back.

**Not included:** remembering the open group, animations, translating tool descriptions (never translated before).
