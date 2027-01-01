import type { SourceFile } from "../sampler/classic/openFiles.ts";

/** Files that hold an original. An SFZ needs its whole folder. */
export const ORIGINAL_FILES = ".sf2,.sf3,.dls,.wav";
export const SOUND_FILES = `${ORIGINAL_FILES},.hexsound`;

export const chosenFiles = (files: FileList | null): SourceFile[] =>
  [...(files ?? [])].map((file) => ({ path: file.webkitRelativePath || file.name, file }));

const read = <Result>(ask: (resolve: (result: Result) => void, reject: (error: unknown) => void) => void) => new Promise<Result>(ask);
async function filesIn(entry: FileSystemEntry): Promise<SourceFile[]> {
  if (entry.isFile) return [{ path: entry.fullPath.replace(/^\//, ""), file: await read<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject)) }];
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const found: SourceFile[] = [];
  for (;;) { // It hands out a folder in parts.
    const part = await read<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (!part.length) return found;
    for (const inner of part) found.push(...await filesIn(inner));
  }
}
/** The files of a drop, and those in dropped folders with their place there. Call it from the event itself. */
export async function droppedFiles(data: DataTransfer): Promise<SourceFile[]> {
  const files = chosenFiles(data.files);
  const entries = [...data.items].flatMap((item) => (item.kind === "file" && item.webkitGetAsEntry()) || []);
  if (!entries.some((entry) => entry.isDirectory)) return files;
  return (await Promise.all(entries.map(filesIn))).flat();
}
