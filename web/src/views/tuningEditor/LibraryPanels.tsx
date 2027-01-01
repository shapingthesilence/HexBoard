// The library columns beside the tuning editor.
import { useState } from "react";
import type { TuningBundle } from "../../catalogs/index.ts";
import {
  LibraryChip,
  LibraryChips,
  LibraryColumn,
  LibraryEmpty,
  LibraryList,
  LibraryRow,
  LibrarySearch
} from "../../components/Library.tsx";
import { LibraryBulkActions } from "../../components/LibraryBulkActions.tsx";
import { type GeometryLibrarySpace, geometryOrderDragMime, type HexBoardGeometryBundleEntry } from "./library.ts";
import { folderLabel, normalizeDisplayFolderPath } from "./folders.ts";

interface GeometryLibrarySpacePanelProps {
  connected: boolean;
  draftIds: string[];
  title: string;
  subtitle: string;
  space: GeometryLibrarySpace;
  bundles: TuningBundle[];
  folders: string[];
  selectedFolder: string | null;
  selectedIds: string[];
  bulkBusy: boolean;
  activeBundleId: string;
  onFolderSelect: (space: GeometryLibrarySpace, folderPath: string | null) => void;
  onOpen: (bundle: TuningBundle) => void;
  onOrganize: (bundle: TuningBundle) => void;
  onSelectionChange: (space: GeometryLibrarySpace, objectIdHex: string, selected: boolean) => void;
  onSelectVisible: (space: GeometryLibrarySpace, objectIds: string[], selected: boolean) => void;
  onClearSelection: (space: GeometryLibrarySpace) => void;
  onBulkTransfer: (space: GeometryLibrarySpace) => void;
  onBulkExport: (space: GeometryLibrarySpace) => void;
  onBulkDelete: (space: GeometryLibrarySpace) => void;
  onUpload: (bundle: TuningBundle) => void;
  onExport: (bundle: TuningBundle) => void;
  onErase: (bundle: TuningBundle) => void;
  onReorder: (draggedId: string, targetId: string) => void;
}

export function GeometryLibrarySpacePanel({
  connected,
  draftIds,
  title,
  subtitle,
  space,
  bundles,
  folders,
  selectedFolder,
  selectedIds,
  bulkBusy,
  activeBundleId,
  onFolderSelect,
  onOpen,
  onOrganize,
  onSelectionChange,
  onSelectVisible,
  onClearSelection,
  onBulkTransfer,
  onBulkExport,
  onBulkDelete,
  onUpload,
  onExport,
  onErase,
  onReorder
}: GeometryLibrarySpacePanelProps) {
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const visibleBundles = bundles.filter(bundle => (!selectedFolder || normalizeDisplayFolderPath(bundle.folderPath) === selectedFolder) && bundle.tuning.name.toLowerCase().includes(search.trim().toLowerCase()));
  const bundleIdSet = new Set(bundles.map((bundle) => bundle.objectIdHex));
  const validSelectedIds = selectedIds.filter((objectIdHex) => bundleIdSet.has(objectIdHex));
  const selectedIdSet = new Set(validSelectedIds);
  const visibleIds = visibleBundles.map((bundle) => bundle.objectIdHex);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((objectIdHex) => selectedIdSet.has(objectIdHex));

  return (
    <LibraryColumn title={title} subtitle={subtitle} count={visibleBundles.length}>
      <LibrarySearch label={`Search ${title}`} placeholder="Search tunings" value={search} onChange={setSearch} />
      <LibraryChips label={`${title} folders`}>
        <LibraryChip label="All" count={bundles.length} active={selectedFolder === null} onClick={() => onFolderSelect(space, null)} />
        {folders.map((folder) => (
          <LibraryChip
            key={`${space}-${folder}`}
            label={folderLabel(folder)}
            count={bundles.filter((bundle) => normalizeDisplayFolderPath(bundle.folderPath) === folder).length}
            active={folder === selectedFolder}
            onClick={() => onFolderSelect(space, folder)}
          />
        ))}
      </LibraryChips>

      <LibraryBulkActions
        selectedCount={validSelectedIds.length}
        visibleCount={visibleIds.length}
        allVisibleSelected={allVisibleSelected}
        transferLabel="Copy to HexBoard"
        transferDisabled={!connected}
        busy={bulkBusy}
        onSelectVisible={(selected) => onSelectVisible(space, visibleIds, selected)}
        onClear={() => onClearSelection(space)}
        onTransfer={() => onBulkTransfer(space)}
        onExport={() => onBulkExport(space)}
        deletion={{
          noun: "tuning",
          plural: "tunings",
          library: title,
          from: "this browser",
          names: bundles.filter((bundle) => selectedIdSet.has(bundle.objectIdHex)).map((bundle) => bundle.tuning.name),
          blocked: validSelectedIds.length < bundles.length ? undefined : bundles.length === 1 ? "The library keeps at least one tuning." : "The library keeps at least one tuning. Leave one unselected to delete the rest.",
          onDelete: () => onBulkDelete(space)
        }}
      />

      <LibraryList>
        {visibleBundles.length === 0 ? (
          <LibraryEmpty>{search.trim() ? `No tunings match “${search.trim()}”` : selectedFolder ? `No tunings in ${folderLabel(selectedFolder)}` : "No tunings"}</LibraryEmpty>
        ) : (
          visibleBundles.map((bundle) => (
            <LibraryRow
              key={bundle.objectIdHex}
              name={bundle.tuning.name}
              meta={`${folderLabel(bundle.folderPath)} · ${bundle.layouts.length} layout${bundle.layouts.length === 1 ? "" : "s"} · ${bundle.scales.length} scale${bundle.scales.length === 1 ? "" : "s"}${draftIds.includes(bundle.objectIdHex) ? " · Draft" : ""}`}
              active={bundle.objectIdHex === activeBundleId}
              dropTarget={dropTargetId === bundle.objectIdHex}
              draggable
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData(geometryOrderDragMime, `${space}:${bundle.objectIdHex}`);
              }}
              onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                setDropTargetId(bundle.objectIdHex);
              }}
              onDragLeave={() => setDropTargetId(null)}
              onDrop={(event) => {
                event.preventDefault();
                setDropTargetId(null);
                const [sourceSpace, draggedId] = event.dataTransfer.getData(geometryOrderDragMime).split(":");
                if (sourceSpace === space && draggedId) onReorder(draggedId, bundle.objectIdHex);
              }}
              onOpen={() => onOpen(bundle)}
              selection={{ checked: selectedIdSet.has(bundle.objectIdHex), onChange: (checked) => onSelectionChange(space, bundle.objectIdHex, checked) }}
              transfer={{ label: "→ HexBoard", title: connected ? "Copy to HexBoard" : "Connect a HexBoard to copy", disabled: !connected, onClick: () => onUpload(bundle) }}
              menu={<>
                <button type="button" onClick={() => onOrganize(bundle)}>Rename / Move</button>
                <button type="button" onClick={() => onExport(bundle)}>Export file</button>
                <button className="warning" type="button" onClick={() => onErase(bundle)}>Delete</button>
              </>}
            />
          ))
        )}
      </LibraryList>
    </LibraryColumn>
  );
}

interface HexBoardGeometryLibraryPanelProps {
  connected: boolean;
  entries: HexBoardGeometryBundleEntry[];
  rescueActive: boolean;
  folders: string[];
  selectedFolder: string | null;
  selectedIds: string[];
  onFolderSelect: (space: GeometryLibrarySpace, folderPath: string | null) => void;
  onOpen: (entry: HexBoardGeometryBundleEntry) => void;
  onOrganize: (entry: HexBoardGeometryBundleEntry) => void;
  onSelectionChange: (space: GeometryLibrarySpace, objectIdHex: string, selected: boolean) => void;
  onSelectVisible: (space: GeometryLibrarySpace, objectIds: string[], selected: boolean) => void;
  onClearSelection: (space: GeometryLibrarySpace) => void;
  onBulkTransfer: (space: GeometryLibrarySpace) => void;
  onBulkExport: (space: GeometryLibrarySpace) => void;
  onBulkDelete: (space: GeometryLibrarySpace) => void;
  onDownload: (entry: HexBoardGeometryBundleEntry) => void;
  onExport: (entry: HexBoardGeometryBundleEntry) => void;
  onErase: (entry: HexBoardGeometryBundleEntry) => void;
  onReorder: (draggedId: string, targetId: string) => void;
  onRefresh: () => void;
  reorderDisabled: boolean;
}

export function HexBoardGeometryLibraryPanel({
  connected,
  entries,
  rescueActive,
  folders,
  selectedFolder,
  selectedIds,
  onFolderSelect,
  onOpen,
  onOrganize,
  onSelectionChange,
  onSelectVisible,
  onClearSelection,
  onBulkTransfer,
  onBulkExport,
  onBulkDelete,
  onDownload,
  onExport,
  onErase,
  onReorder,
  onRefresh,
  reorderDisabled
}: HexBoardGeometryLibraryPanelProps) {
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const visibleEntries = entries.filter((entry) => (!selectedFolder || normalizeDisplayFolderPath(entry.folderPath) === selectedFolder) && entry.name.toLowerCase().includes(search.trim().toLowerCase()));
  const entryIdSet = new Set(entries.map((entry) => entry.objectIdHex));
  const validSelectedIds = selectedIds.filter((objectIdHex) => entryIdSet.has(objectIdHex));
  const selectedIdSet = new Set(validSelectedIds);
  const visibleIds = visibleEntries.map((entry) => entry.objectIdHex);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((objectIdHex) => selectedIdSet.has(objectIdHex));

  if (!connected) {
    return (
      <LibraryColumn title="HexBoard Library" subtitle="Saved on your HexBoard">
        <p className="libraryEmpty">Connect to see your saved tunings</p>
      </LibraryColumn>
    );
  }

  return (
    <LibraryColumn
      title="HexBoard Library"
      subtitle="Saved on your HexBoard"
      count={visibleEntries.length}
      actions={<button disabled={reorderDisabled} type="button" title="Read the library from the HexBoard again" onClick={onRefresh}>Refresh</button>}
    >
      {rescueActive ? (
        <p className="libraryNotice" role="status">
          HexBoard is using its built-in rescue tuning because no stored tuning bundles are available.
        </p>
      ) : null}
      <LibrarySearch label="Search HexBoard Library" placeholder="Search tunings" value={search} onChange={setSearch} />
      <LibraryChips label="HexBoard Library folders">
        <LibraryChip label="All" count={entries.length} active={selectedFolder === null} onClick={() => onFolderSelect("hexboard", null)} />
        {folders.map((folder) => (
          <LibraryChip
            key={`hexboard-${folder}`}
            label={folderLabel(folder)}
            count={entries.filter((entry) => normalizeDisplayFolderPath(entry.folderPath) === folder).length}
            active={folder === selectedFolder}
            onClick={() => onFolderSelect("hexboard", folder)}
          />
        ))}
      </LibraryChips>

      <LibraryBulkActions
        selectedCount={validSelectedIds.length}
        visibleCount={visibleIds.length}
        allVisibleSelected={allVisibleSelected}
        transferLabel="Copy to Browser"
        busy={reorderDisabled}
        onSelectVisible={(selected) => onSelectVisible("hexboard", visibleIds, selected)}
        onClear={() => onClearSelection("hexboard")}
        onTransfer={() => onBulkTransfer("hexboard")}
        onExport={() => onBulkExport("hexboard")}
        deletion={{
          noun: "tuning",
          plural: "tunings",
          library: "HexBoard Library",
          from: "your HexBoard",
          names: entries.filter((entry) => selectedIdSet.has(entry.objectIdHex)).map((entry) => entry.name),
          onDelete: () => onBulkDelete("hexboard")
        }}
      />

      <LibraryList>
        {visibleEntries.length === 0 ? (
          <LibraryEmpty>{search.trim() ? `No tunings match “${search.trim()}”` : selectedFolder ? `No saved tunings in ${folderLabel(selectedFolder)}` : "No saved tunings on HexBoard"}</LibraryEmpty>
        ) : (
          visibleEntries.map((entry) => (
            <LibraryRow
              key={`${entry.deviceHandle}-${entry.objectIdHex}`}
              name={entry.name}
              meta={folderLabel(entry.folderPath)}
              dropTarget={dropTargetId === entry.objectIdHex}
              draggable={!reorderDisabled}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData(geometryOrderDragMime, `hexboard:${entry.objectIdHex}`);
              }}
              onDragOver={(event) => {
                if (reorderDisabled) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                setDropTargetId(entry.objectIdHex);
              }}
              onDragLeave={() => setDropTargetId(null)}
              onDrop={(event) => {
                event.preventDefault();
                setDropTargetId(null);
                if (reorderDisabled) return;
                const [sourceSpace, draggedId] = event.dataTransfer.getData(geometryOrderDragMime).split(":");
                if (sourceSpace === "hexboard" && draggedId) onReorder(draggedId, entry.objectIdHex);
              }}
              onOpen={() => onOpen(entry)}
              selection={{ checked: selectedIdSet.has(entry.objectIdHex), onChange: (checked) => onSelectionChange("hexboard", entry.objectIdHex, checked) }}
              transfer={{ label: "→ Browser", title: "Copy to Browser", onClick: () => onDownload(entry) }}
              menu={<>
                <button type="button" onClick={() => onOrganize(entry)}>Rename / Move</button>
                <button type="button" onClick={() => onExport(entry)}>Export file</button>
                <button className="warning" type="button" onClick={() => onErase(entry)}>Delete</button>
              </>}
            />
          ))
        )}
      </LibraryList>
    </LibraryColumn>
  );
}
