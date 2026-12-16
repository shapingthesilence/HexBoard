export interface FolderChoice {
  path: string;
  label: string;
  /** Not a stored folder yet: choosing it names a new one. */
  isNew?: boolean;
  /** The first folder that does not match what is typed. */
  startsRest?: boolean;
}

// Some libraries write a folder as "/Pads"; a slash at either end names nothing.
const plain = (value: string) => value.trim().replace(/^\/+|\/+$/g, "").toLowerCase();

/** The stored folder a typed name means, ignoring case, so "pads" never makes a second "Pads". */
export function folderNamed(folders: readonly string[], typed: string, label: (path: string) => string): string | undefined {
  const name = plain(typed);
  return folders.find((path) => plain(path) === name || plain(label(path)) === name);
}

/** What the folder menu lists: the current folder, then the others. Typing
 * brings the folders that match to the top, those that start with it first,
 * and offers the typed name as a new folder unless it is one already. */
export function folderChoices(folders: readonly string[], current: string, typed: string, label: (path: string) => string): FolderChoice[] {
  // The current folder is listed even before anything is saved in it.
  const all: FolderChoice[] = [...new Set([current, ...folders])].map((path) => ({ path, label: label(path) }));
  const name = plain(typed);
  if (!name) return all;
  const rank = (text: string) => {
    const at = text.toLowerCase().indexOf(name);
    return at <= 0 ? at : /[\s/_-]/.test(text[at - 1]) ? 1 : 2;
  };
  const ranked = all.map((choice) => ({ choice, order: rank(choice.label) }));
  const found = ranked.filter(({ order }) => order >= 0).sort((a, b) => a.order - b.order).map(({ choice }) => choice);
  const rest = ranked.filter(({ order }) => order < 0).map(({ choice }, index) => (index ? choice : { ...choice, startsRest: true }));
  const isNew = folderNamed([current, ...folders], typed, label) === undefined;
  return [...found, ...(isNew ? [{ path: typed.trim(), label: typed.trim(), isNew }] : []), ...rest];
}
