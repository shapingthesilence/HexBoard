// The library columns beside the sound editor.
import { type DragEvent, useState } from "react";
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
import {
  type DraggedPreset,
  type EditableSynthPreset,
  type EditableSynthWavetable,
  favoritesFilter,
  filterLibraryPresets,
  folderLabel,
  type LibrarySpace
} from "./library.ts";

interface LibrarySpacePanelProps {
  connected: boolean;
  draftIds: string[];
  title: string;
  subtitle: string;
  space: LibrarySpace;
  presets: EditableSynthPreset[];
  folders: string[];
  selectedFolder: string | null;
  selectedIds: string[];
  bulkBusy: boolean;
  draggedPreset: DraggedPreset | null;
  onAllowDrop: (event: DragEvent<HTMLElement>) => void;
  onDrop: (space: LibrarySpace, folderPath?: string) => void;
  onFolderSelect: (space: LibrarySpace, folderPath: string | null) => void;
  onDragStart: (space: LibrarySpace, objectIdHex: string, event: DragEvent<HTMLLIElement>) => void;
  onDragEnd: () => void;
  onOpen: (space: LibrarySpace, preset: EditableSynthPreset) => void;
  onOrganize: (space: LibrarySpace, preset: EditableSynthPreset) => void;
  onSelectionChange: (space: LibrarySpace, objectIdHex: string, selected: boolean) => void;
  onSelectVisible: (space: LibrarySpace, objectIds: string[], selected: boolean) => void;
  onClearSelection: (space: LibrarySpace) => void;
  onBulkTransfer: (space: LibrarySpace) => void;
  onBulkExport: (space: LibrarySpace) => void;
  onBulkDelete: (space: LibrarySpace) => void;
  onUpload: (preset: EditableSynthPreset) => void;
  onDownload: (preset: EditableSynthPreset) => void;
  onExport: (preset: EditableSynthPreset) => void;
  onErase: (space: LibrarySpace, preset: EditableSynthPreset) => void;
  onFavorite: (space: LibrarySpace, preset: EditableSynthPreset) => void;
  /** The sound open in the editor, when it came from this library. */
  activeId?: string;
  /** Re-reads this library; offered for the HexBoard. */
  onRefresh?: () => void;
}

export function LibrarySpacePanel({
  connected,
  draftIds,
  title,
  subtitle,
  space,
  presets,
  folders,
  selectedFolder,
  selectedIds,
  bulkBusy,
  draggedPreset,
  onAllowDrop,
  onDrop,
  onFolderSelect,
  onDragStart,
  onDragEnd,
  onOpen,
  onOrganize,
  onSelectionChange,
  onSelectVisible,
  onClearSelection,
  onBulkTransfer,
  onBulkExport,
  onBulkDelete,
  onUpload,
  onDownload,
  onExport,
  onErase,
  onFavorite,
  activeId,
  onRefresh
}: LibrarySpacePanelProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const isDropTarget = draggedPreset !== null;
  const visiblePresets = filterLibraryPresets(presets, selectedFolder, searchQuery);
  const presetIdSet = new Set(presets.map((preset) => preset.objectIdHex));
  const validSelectedIds = selectedIds.filter((objectIdHex) => presetIdSet.has(objectIdHex));
  const selectedIdSet = new Set(validSelectedIds);
  const visibleIds = visiblePresets.map((preset) => preset.objectIdHex);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((objectIdHex) => selectedIdSet.has(objectIdHex));

  if (space === "hexboard" && !connected) {
    return (
      <LibraryColumn title={title} subtitle={subtitle}>
        <p className="libraryEmpty">Connect to see your saved sounds</p>
      </LibraryColumn>
    );
  }

  return (
    <LibraryColumn
      title={title}
      subtitle={subtitle}
      count={visiblePresets.length}
      dropReady={isDropTarget}
      actions={onRefresh ? <button type="button" title="Read the library from the HexBoard again" onClick={onRefresh}>Refresh</button> : undefined}
      onDragOver={onAllowDrop}
      onDrop={(event) => {
        event.preventDefault();
        onDrop(space);
      }}
    >
      <LibrarySearch label={`Search ${title}`} placeholder="Search sounds" value={searchQuery} onChange={setSearchQuery} />
      <LibraryChips label={`${title} folders`}>
        <LibraryChip label="All" count={presets.length} active={selectedFolder === null} onClick={() => onFolderSelect(space, null)} />
        {presets.some((preset) => preset.favorite) ? (
          <LibraryChip label="★ Favorites" count={presets.filter((preset) => preset.favorite).length} active={selectedFolder === favoritesFilter} onClick={() => onFolderSelect(space, favoritesFilter)} />
        ) : null}
        {folders.map((folder) => (
          <LibraryChip
            key={`${space}-${folder}`}
            label={folderLabel(folder)}
            count={presets.filter((preset) => preset.folderPath === folder).length}
            active={folder === selectedFolder}
            onClick={() => onFolderSelect(space, folder)}
            onDragOver={onAllowDrop}
            onDrop={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onDrop(space, folder);
            }}
          />
        ))}
      </LibraryChips>

      <LibraryBulkActions
        selectedCount={validSelectedIds.length}
        visibleCount={visibleIds.length}
        allVisibleSelected={allVisibleSelected}
        transferLabel={space === "computer" ? "Copy to HexBoard" : "Copy to Browser"}
        transferDisabled={space === "computer" && !connected}
        busy={bulkBusy}
        onSelectVisible={(selected) => onSelectVisible(space, visibleIds, selected)}
        onClear={() => onClearSelection(space)}
        onTransfer={() => onBulkTransfer(space)}
        onExport={() => onBulkExport(space)}
        deletion={{
          noun: "sound",
          plural: "sounds",
          library: title,
          from: space === "computer" ? "this browser" : "your HexBoard",
          names: presets.filter((preset) => selectedIdSet.has(preset.objectIdHex)).map((preset) => preset.name),
          onDelete: () => onBulkDelete(space)
        }}
      />

      <LibraryList>
        {visiblePresets.length === 0 ? (
          <LibraryEmpty>
            {searchQuery.trim()
              ? `No sounds match “${searchQuery.trim()}”`
              : selectedFolder === favoritesFilter ? "No favorites yet · star a sound to add it" : selectedFolder ? `No sounds in ${folderLabel(selectedFolder)}` : "No sounds"}
          </LibraryEmpty>
        ) : (
          visiblePresets.map((item) => (
            <LibraryRow
              key={`${space}-${item.objectIdHex}`}
              name={item.name}
              meta={`${folderLabel(item.folderPath)}${draftIds.includes(`${space}:${item.objectIdHex}`) ? " · Draft" : ""}`}
              active={item.objectIdHex === activeId}
              openVerb="Load"
              draggable
              onDragStart={(event) => onDragStart(space, item.objectIdHex, event)}
              onDragEnd={onDragEnd}
              onOpen={() => onOpen(space, item)}
              selection={{ checked: selectedIdSet.has(item.objectIdHex), onChange: (checked) => onSelectionChange(space, item.objectIdHex, checked) }}
              favorite={{ on: item.favorite, onToggle: () => onFavorite(space, item) }}
              transfer={space === "computer"
                ? { label: "→ HexBoard", title: connected ? "Copy to HexBoard" : "Connect a HexBoard to copy", disabled: !connected, onClick: () => onUpload(item) }
                : { label: "→ Browser", title: "Copy to Browser", onClick: () => onDownload(item) }}
              menu={<>
                <button type="button" onClick={() => onOrganize(space, item)}>Rename / Move</button>
                <button type="button" onClick={() => onExport(item)}>Export file</button>
                <button className="warning" type="button" onClick={() => onErase(space, item)}>Delete</button>
              </>}
            />
          ))
        )}
      </LibraryList>
    </LibraryColumn>
  );
}

interface WavetableLibraryPanelProps {
  connected: boolean;
  title: string;
  subtitle: string;
  space: LibrarySpace;
  wavetables: EditableSynthWavetable[];
  folders: string[];
  selectedFolder: string | null;
  onFolderSelect: (space: LibrarySpace, folderPath: string | null) => void;
  onUse: (wavetable: EditableSynthWavetable) => void;
  onUpload: (wavetable: EditableSynthWavetable) => void;
  onDownload: (wavetable: EditableSynthWavetable) => void;
  onExport: (wavetable: EditableSynthWavetable) => void;
  onEdit: (wavetable: EditableSynthWavetable) => void;
  onErase: (space: LibrarySpace, wavetable: EditableSynthWavetable) => void;
  onRefresh?: () => void;
}

export function WavetableLibraryPanel({
  connected,
  title,
  subtitle,
  space,
  wavetables,
  folders,
  selectedFolder,
  onFolderSelect,
  onUse,
  onUpload,
  onDownload,
  onExport,
  onEdit,
  onErase,
  onRefresh
}: WavetableLibraryPanelProps) {
  const visibleWavetables = selectedFolder
    ? wavetables.filter((wavetable) => wavetable.folderPath === selectedFolder)
    : wavetables;

  if (space === "hexboard" && !connected) {
    return (
      <LibraryColumn title={title} subtitle={subtitle}>
        <p className="libraryEmpty">Connect to see your wavetables</p>
      </LibraryColumn>
    );
  }

  return (
    <LibraryColumn
      title={title}
      subtitle={subtitle}
      count={visibleWavetables.length}
      actions={onRefresh ? <button type="button" title="Read the wavetables from the HexBoard again" onClick={onRefresh}>Refresh</button> : undefined}
    >
      <LibraryChips label={`${title} folders`}>
        <LibraryChip label="All" count={wavetables.length} active={selectedFolder === null} onClick={() => onFolderSelect(space, null)} />
        {folders.map((folder) => (
          <LibraryChip
            key={`${space}-wavetable-${folder}`}
            label={folderLabel(folder)}
            count={wavetables.filter((wavetable) => wavetable.folderPath === folder).length}
            active={folder === selectedFolder}
            onClick={() => onFolderSelect(space, folder)}
          />
        ))}
      </LibraryChips>

      <LibraryList>
        {visibleWavetables.length === 0 ? (
          <LibraryEmpty>{selectedFolder ? `No wavetables in ${folderLabel(selectedFolder)}` : "No wavetables"}</LibraryEmpty>
        ) : (
          visibleWavetables.map((item) => (
            <LibraryRow
              key={`${space}-wavetable-${item.objectIdHex}`}
              name={item.name}
              meta={`${folderLabel(item.folderPath)} · ${item.sampleCrc === undefined ? item.objectIdHex.slice(0, 8).toUpperCase() : `CRC ${item.sampleCrc.toString(16).toUpperCase()}`}`}
              openVerb="Use"
              onOpen={() => onUse(item)}
              transfer={space === "computer"
                ? { label: "→ HexBoard", title: connected ? "Copy wavetable to HexBoard" : "Connect a HexBoard to copy", disabled: !connected, onClick: () => onUpload(item) }
                : { label: "→ Browser", title: "Copy wavetable to Browser", onClick: () => onDownload(item) }}
              menu={<>
                <button type="button" onClick={() => onUse(item)}>Use in this sound</button>
                <button type="button" onClick={() => onEdit(item)}>Edit</button>
                <button type="button" onClick={() => onExport(item)}>Export file</button>
                <button className="warning" type="button" onClick={() => onErase(space, item)}>Delete</button>
              </>}
            />
          ))
        )}
      </LibraryList>
    </LibraryColumn>
  );
}
