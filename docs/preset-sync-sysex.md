# HexBoard Preset Sync SysEx Reference

This reference describes the implemented protocol for synth presets, named wavetables,
Classic compact sampler instruments,
atomic geometry bundles, and live EDO/equal-step/cents-list geometry
preview. Factory libraries are ordinary editable catalog records. Messages that only
HexBoard Advanced answers are in [Advanced Extensions](#advanced-extensions).

Profile, active-snapshot, backup-bundle, folder-record, and ratio-list tuning
extensions are **not implemented**. Their reserved identifiers do not imply
support; negotiate `HELLO_RESP` capabilities. Unimplemented object designs live
in [Proposed preset-sync extensions](preset-sync-proposals.md).

Source owners are `storage/PresetSync*.cpp` and `storage/PresetSync.h` under
`src/firmware/`, with host codecs in `web/src/protocol/` and `web/src/catalogs/`.
See the [developer guide](developer-guide.md) for runtime and storage ownership.

## Storage Mapping

This protocol maps to independently replaceable persistent objects:

- `/settings.dat` remains the main profile/settings file.
- `/geometry/<tuning-object-id>.hgb` stores one complete editable musical-
  geometry bundle: its tuning root plus all layouts, scales, scale color map,
  and explicit button maps that reference that tuning.
- `/presets/<first-id-hex-digit>/<object-id>.hsp` stores one named synth preset with its folder path
  and a wavetable name dependency. The wavetable folder is retained as metadata
  for compatibility but is not part of dependency matching.
- `/preset_index/` lists the synth presets by folder so listing does not open
  preset files. It is derived data: firmware rebuilds it from the preset files
  when it is missing, invalid or was interrupted.
- `/synth_wavetables.dat` stores the named user wavetable catalog. Each catalog
  entry points to a sample file generated from the wavetable object id.

Keeping a tuning and all of its linked records in one `.hgb` file avoids
partial-bundle saves and cross-file geometry references. Firmware still exposes
the contained records as separate object types for list, read, and runtime
preview. Complete stored files are read and written with the `GeometryBundle`
transfer type; persistent writes remain bundle-only.

File headers:

| File | Magic | Version owner | Payload |
| --- | --- | --- | --- |
| `/settings.dat` | `STG` | Main settings schema | Non-synth profile settings, tuning/layout/scale IDs, and synth preset-or-draft references |
| `/.synth_profile_<0..8>.hsp` | `HSP` | Synth preset file schema `13` | Hidden full synth patch for a modified profile |
| `/geometry/*.hgb` | `HGB` | Geometry bundle file schema `3`; object schema `2` | One tuning root and all linked layout/scale/color/map records |
| `/geometry_order.dat` | `HGO` | Geometry order file schema `1` | Ordered tuning object IDs used by device and web library menus |
| `/presets/<0-F>/*.hsp` | `HSP` | Synth preset file schema `13` | One named preset, folder, values, wavetable reference, and optional sampler instrument |
| `/preset_index/folders.hpf` | `HPF` | Folder table schema `1` | 32 folder slots |
| `/preset_index/<slot>.hpi` | `HPI` | Folder index schema `2` | Object id, name and flags of each preset in one folder slot |
| `/synth_wavetables.dat` | `SYW` | Synth wavetable catalog schema | Named user wavetable objects and sample-file paths |

The current firmware has `/settings.dat`, independent named/foldered synth
preset files, `/synth_wavetables.dat`, and independent geometry bundle files.
Geometry object metadata is streamed from LittleFS for preset-sync listing.
Menus retain compact tuning ID/name/folder/range metadata for every bundle and
layout/scale names only for the active tuning, rather than a RAM index of every
geometry record. Synth preset bodies are also read from their files on
demand, while their small name/folder/object-id metadata stays indexed for the
device menu. Firmware can apply generated EDO/equal-step and Scala/cents-list
`UserTuning` objects, isomorphic vector `UserLayout` objects, `UserScale`
membership, `ScaleColorMap` degree colors, and format-1/format-2
`ExplicitButtonMap` pitch, color, direct-MIDI, and chord overrides to the live
pitch, MIDI, synth, and LED runtime. The on-device `Tuning`,
`Layout`, and `Scales` browsers are backed by the same editable catalog.
Supplied entries use the order defined in factory-library configuration. If no usable bundle tuning exists, the
firmware exposes its compiled 12 EDO rescue geometry instead.
It applies on-device profile tuning/layout/scale references after catalog load.
Bundle manifests and ratio-list tunings remain unsupported.

An `HGB` transfer is the exact staged file bytes. Its 12-byte header is `HGB`,
file version `3`, record count (`u16-le`), catalog order (`u16-le`), and CRC32
(`u32-le`) of all following record bytes. Factory bundles use explicit order
values; new host-created bundles use `0xFFFF` and sort after factory entries.
The web app retains a downloaded bundle's device order when saving it back. Each record contains object type,
schema major, schema minor, one reserved zero byte, the raw 16-byte object ID,
length-prefixed name and folder strings, body length (`u32-le`), and the normal
`HBS1` TLV object body. The tuning root must be the first and only
`UserTuning`; IDs must be unique and every child tuning reference must point to
that root. A bundle must contain from 1 through 32 `UserLayout` records and from
1 through 32 `UserScale` records.

An `HGO` transfer contains a 12-byte header (`HGO`, version `1`, object count,
three reserved zero bytes, and body CRC32) followed by `count` raw 16-byte
tuning object IDs. Object type `0x0D` (`GeometryOrder`) is write-only, uses the
normal confirmed chunked write flow, and requires `SaveToFlash` without Apply or
DryRun. Firmware validates that the submitted list contains every installed
bundle exactly once, atomically replaces only `/geometry_order.dat`, skips an
identical write, and rebuilds compact handles in the submitted order.

## Relationship To Current SysEx

The current firmware already implements:

- MIDI universal device identity inquiry and response.
- Delegated-control SysEx under the development manufacturer ID `0x7D` with
  command bytes `0x01` through `0x06`.

Preset sync coexists with delegated control using command family byte:

```text
F0 7D 10 <protocol...> F7
```

`0x10` means "HexBoard preset sync". The existing delegated-control commands
remain:

```text
F0 7D 01 F7
F0 7D 02 F7
F0 7D 03 <led-records...> F7
```

`0x7D` is the MIDI development/educational manufacturer ID. Replace it with an
assigned manufacturer ID if the project gets one.

## Device Inquiry

Hosts should start with the standard MIDI device identity request:

```text
F0 7E <device-id> 06 01 F7
```

The current firmware response payload is:

```text
7E 00 06 02 7D 01 00 01 00 <hardware-version> 00 00 00
```

Example all-call request:

```text
F0 7E 7F 06 01 F7
```

Example response from hardware version `2`:

```text
F0 7E 00 06 02 7D 01 00 01 00 02 00 00 00 F7
```

After identity, the host sends a preset-sync hello request to negotiate protocol
version, capabilities, and chunk size.

## SysEx Frame

All preset-sync messages use this frame:

```text
F0 7D 10 <major> <minor> <message> <transaction-ms7> <transaction-ls7> <payload...> F7
```

| Field | Meaning |
| --- | --- |
| `F0` | SysEx start |
| `7D` | Development/educational manufacturer ID |
| `10` | HexBoard preset-sync family |
| `<major>` | Protocol major version |
| `<minor>` | Protocol minor version |
| `<message>` | Message type |
| `<transaction-ms7> <transaction-ls7>` | Host-chosen `u14` transaction id |
| `<payload...>` | Message-specific 7-bit-safe payload |
| `F7` | SysEx end |

The implemented wire protocol version is `1.0`.

Major versions are incompatible. If a device receives an unsupported major
version, it should respond with `NACK` error `UnsupportedProtocol`.

Minor versions are additive. A device may accept a lower host minor version and
must ignore unknown optional flags. Required features must be negotiated through
the hello capability flags before use.

## 7-Bit Data Types

All bytes inside a SysEx frame must be `0x00..0x7F`.

| Type | Encoding |
| --- | --- |
| `u7` | One byte, `0..127` |
| `u14` | Two 7-bit bytes, most-significant group first |
| `u21` | Three 7-bit bytes, most-significant group first |
| `u28` | Four 7-bit bytes, most-significant group first |
| `u35` | Five 7-bit bytes, most-significant group first; top three bits zero for `u32` values |
| `s14` | `u14` biased by `8192` |
| `s21` | `u21` biased by `1048576` |
| `bool` | `0x00` false, `0x01` true |

Binary object data is carried inside chunks using 8-to-7 packing:

1. Split raw bytes into groups of up to `7`.
2. Emit one prefix byte. Bit `0` contains raw byte `0` bit `7`, bit `1`
   contains raw byte `1` bit `7`, and so on.
3. Emit the low `7` bits of each raw byte.
4. The final group may contain fewer than `7` raw bytes.

Example raw bytes:

```text
48 42 53 31
```

Packed SysEx data:

```text
00 48 42 53 31
```

Example raw bytes containing high bits:

```text
80 4F 12 00
```

Packed SysEx data:

```text
01 00 4F 12 00
```

## Checksums And CRC

Each data chunk carries a lightweight checksum:

```text
chunkChecksum = sum(unpackedChunkBytes) mod 128
```

The complete transferred object also carries a CRC32:

- Polynomial: `0xEDB88320`
- Initial value: `0xFFFFFFFF`
- Final XOR: `0xFFFFFFFF`
- Byte order for the numeric CRC field: `u35`

This matches the existing firmware `crc32()` implementation used for settings
and synth preset files.

Receivers should use chunk checksums to catch immediate chunk damage and the
whole-object CRC32 to decide whether the object can be committed. Partial writes
must not be applied.

## Message Types

| Type | Name | Direction | Meaning |
| --- | --- | --- | --- |
| `0x01` | `HELLO_REQ` | Host to device | Negotiate protocol and host limits |
| `0x02` | `HELLO_RESP` | Device to host | Return device capabilities and limits |
| `0x06` | `ACK` | Either | Acknowledge a message or chunk |
| `0x07` | `NACK` | Either | Reject a message or chunk |
| `0x20` | `OBJECT_LIST_REQ` | Host to device | List objects by type |
| `0x21` | `OBJECT_LIST_RESP` | Device to host | Return one object-list page |
| `0x22` | `READ_REQ` | Host to device | Request one object |
| `0x23` | `READ_BEGIN` | Device to host | Start a device-to-host transfer |
| `0x24` | `WRITE_BEGIN` | Host to device | Start a host-to-device transfer |
| `0x25` | `DATA_CHUNK` | Either | Send one object chunk |
| `0x26` | `TRANSFER_END` | Sender to receiver | Mark all chunks sent |
| `0x27` | `WRITE_COMMIT` | Host to device | Validate and persist a received object |
| `0x28` | `TRANSFER_ABORT` | Either | Cancel the active transfer |
| `0x29` | `DELETE_REQ` | Host to device | Delete a user object |
| `0x36` | `COMPACT_SAMPLER_REQ` | Host to device | [Sampler](#classic-compact-sampler) status, or save the startup settings |
| `0x37` | `COMPACT_SAMPLER_RESP` | Device to host | The answer |
| `0x2A` | `SYNTH_PARAM_SET` | Host to device | Apply live synth setting bytes without an object transfer |
| `0x2B` | `SYNTH_WAVETABLE_SELECT` | Host to device | Select an existing synth wavetable at runtime |
| `0x5A` | `MENU_WHERE_REQ` | Host to device | Ask where the on-device menu is; empty payload |
| `0x5B` | `MENU_WHERE_RESP` | Device to host | The menu's page, highlighted row and value |
| `0x60` | `FIRMWARE_VERSION_REQ` | Host to device | Ask for the firmware version; empty payload |
| `0x61` | `FIRMWARE_VERSION_RESP` | Device to host | The version as ASCII, such as `1.0.6`. Earlier firmware for the original HexBoard with the Sequencer adds `+sequencer`. Advanced firmware up to 1.0.5 and original firmware up to 2.0.0 answer `NACK UnknownMessage`; Sync then tells original releases apart by the settings version in `HELLO_RESP` |
| `0x62` | `FACTORY_SOUNDS_REQ` | Host to device | Advanced: read the newest set of factory sounds the board was offered (empty payload), or set it (one byte) |
| `0x63` | `FACTORY_SOUNDS_RESP` | Device to host | That set as one byte; 0 before the board was asked. Advanced firmware up to 1.0.6 answers `NACK UnknownMessage` |

Only one write transfer should be active at a time. A device may also allow only
one total transfer at a time. If busy, it should send `NACK Busy`.

## Menu Position

`MENU_WHERE_REQ` has an empty payload and changes nothing on the device; the
device answers at once with `MENU_WHERE_RESP` and shows no transfer screen.
HexBoard Sync's Manual polls it a few times a second to follow a lesson on the
connected board. The response payload (`menu/MenuWhere.h`) is at most 85 bytes:

```text
<flags> <row-u14> <rows-u14> <title> 00 <label> 00 <value> 00
```

| Field | Meaning |
| --- | --- |
| `<flags>` | `0x01` a value is being edited, `0x02` a library list is open, `0x04` the Back row is highlighted, `0x08` the screen is asleep, `0x10` a save, transfer, notice or delegated control has the screen |
| `<row-u14>` | Highlighted row, low seven bits first, counting a Back row |
| `<rows-u14>` | Rows on the page or in the list |
| `<title>` | Page or list title, up to 23 characters |
| `<label>` | Highlighted row's label, up to 31 characters; a launcher row such as `Tuning:12 EDO` reports `Tuning` |
| `<value>` | Its value as shown, up to 23 characters; while editing, the value being tried |

Texts are ASCII; any other byte is sent as `?`.

## ACK And NACK

`ACK` payload:

```text
<acked-message> <status> <next-chunk-index-u21> <detail>
```

| Field | Meaning |
| --- | --- |
| `<acked-message>` | Message type being acknowledged |
| `<status>` | `0x00` OK, other values message-specific |
| `<next-chunk-index-u21>` | Next expected chunk, or `0` when not chunk-related |
| `<detail>` | Optional detail, normally `0` |

`NACK` payload:

```text
<failed-message> <error-code> <expected-chunk-index-u21> <detail>
```

Common error codes:

| Code | Name | Meaning |
| --- | --- | --- |
| `0x01` | `UnsupportedProtocol` | Major version or required feature unsupported |
| `0x02` | `UnknownMessage` | Message type is unknown |
| `0x03` | `BadLength` | Payload length is invalid |
| `0x04` | `BadObjectType` | Object type is unknown or unsupported |
| `0x05` | `BadChecksum` | Chunk checksum mismatch |
| `0x06` | `BadCRC` | Whole-object CRC mismatch |
| `0x07` | `UnexpectedChunk` | Chunk index or offset is not the next expected value |
| `0x08` | `Busy` | Another transfer or flash write is active, or an app is running (`HELLO_REQ` is still answered) |
| `0x09` | `StorageFull` | Not enough device storage |
| `0x0A` | `WriteProtected` | Factory or read-only object cannot be changed |
| `0x0B` | `ObjectMissing` | Requested object does not exist |
| `0x0C` | `SchemaMismatch` | Object schema cannot be read by this firmware |
| `0x0D` | `ValidationFailed` | Object parsed but contains invalid values |
| `0x0E` | `Timeout` | Transfer expired |

## Hello

`HELLO_REQ` payload:

```text
<host-max-packed-chunk-u14> <required-cap-flags-u28>
```

`host-max-packed-chunk` is the largest packed chunk payload the host wants to
receive in one `DATA_CHUNK`. A web app over USB MIDI can ask for larger chunks.
A serial MIDI host should ask for smaller chunks.

`required-cap-flags` lets a host fail early if a required operation is missing.
Send `0` for discovery.

The web app uses this exchange for connection discovery: it probes candidate Web
MIDI input/output pairs, requires protocol major `1`, requires the synth preset
capability bit, and checks the synth preset schema before treating a responder as
a compatible HexBoard.

`HELLO_RESP` payload:

```text
<negotiated-major> <negotiated-minor>
<device-max-packed-chunk-u14>
<cap-flags-u28>
<max-raw-object-bytes-u28>
<settings-schema-version>
<synth-preset-schema-version>
<profile-count>
<synth-preset-count-u14>
<user-tuning-slots>
<user-layout-slots>
<scale-color-map-slots>
<explicit-button-map-slots>
<hardware-version>
```

Protocol `1.0` does not carry a separate `UserScale` slot byte. Hosts should
use the user-scale capability bit and `OBJECT_LIST_REQ` for `UserScale`. The
four geometry count bytes all advertise the same 64-bundle capacity;
they are not separate per-record quotas. One `UserTuning` root plus its linked
layouts, scales, color map, and button maps counts as one bundle.

Capability flags:

| Bit | Meaning |
| --- | --- |
| `0` | Reserved: profile read/write; not advertised |
| `1` | Synth preset read/write |
| `2` | User tuning read/write |
| `3` | User layout read/write |
| `4` | User scale read/write |
| `5` | Scale color map read/write |
| `6` | Explicit button map read/write |
| `7` | Reserved: active snapshot read; not advertised |
| `8` | Dry-run validation |
| `9` | Delete user object |
| `10` | Factory object listing |
| `11` | Synth wavetable write |
| `12` | Live synth parameter set |
| `13` | Cents-table runtime tuning |
| `14` | Atomic geometry-bundle file writes |
| `15` | Live synth wavetable selection |
| `16` | Scoped geometry object lists |
| `24` | Classic sampler sounds |

Example hello request, transaction `1`, host max packed chunk `128`, no required
flags:

```text
F0 7D 10 01 00 01 00 01 01 00 00 00 00 00 F7
```

Example response, transaction `1`, max packed chunk `128`, capabilities
`0xFF7E` (synth preset, user tuning/layout/scale/color/map, dry-run validation,
delete user object, factory geometry listing, synth wavetable objects, live
synth parameter and wavetable selection, cents-table runtime tuning, and atomic
geometry bundles),
max raw object bytes `262144`, settings schema `29`, synth
preset schema `9`, `9` profiles, `512` synth preset entries, `64` slots for
each advertised user geometry count, hardware version `2`:

Hosts should decode these fields rather than compare a fixed response frame;
settings schema and hardware version change independently of protocol `1.0`.

## Object Addressing

Many messages use a field named `<slot-u14>` for compactness. Treat it as an
object handle:

- Proposed profile objects reserve fixed slot indices `0..8`; profile transfer
  is not implemented.
- For geometry records streamed from `/geometry/*.hgb` and synth presets listed
  from `/preset_index/`, it is a compact handle returned by `OBJECT_LIST_RESP`.
  The handle may change after create/delete/reorder operations.
- Rescue geometry handles start at `0x2000`, are generated on demand, and are
  listed only when `/geometry` has no usable tuning root.
- Persistent identity comes from the object's `ObjectId` TLV, not from the
  handle.
- `0x3FFF` is reserved as `NEW_OBJECT` in write requests that create a new
  catalog entry.

Hosts should list a catalog before reading, updating, or deleting entries in
that catalog. Profiles should store object references by `ObjectId`, not by
handle.

## Object Types

| Type | Name | Handle meaning |
| --- | --- | --- |
| `0x01` | `DeviceProfile` | Reserved; not implemented |
| `0x02` | `ActiveSnapshot` | Reserved; not implemented |
| `0x03` | `UserTuning` | Geometry-bundle tuning handle or read-only rescue handle |
| `0x04` | `UserLayout` | Geometry-bundle layout handle or read-only rescue handle |
| `0x05` | `ScaleColorMap` | Geometry-bundle color-map handle |
| `0x06` | `ExplicitButtonMap` | Geometry-bundle button-map handle |
| `0x07` | `SynthPreset` | Synth preset catalog handle: folder slot × 256 + position in that folder |
| `0x08` | `Bundle` | Reserved; not implemented |
| `0x09` | `Folder` | Reserved; folders use object metadata |
| `0x0A` | `UserScale` | Geometry-bundle scale handle or read-only rescue handle |
| `0x0B` | `SynthWavetable` | Editable wavetable catalog handle, `0..31` |
| `0x0C` | `GeometryBundle` | Complete `.hgb` file transfer; writes use `NEW_OBJECT`, reads use the tuning-root handle |
| `0x0D` | `GeometryOrder` | Write-only complete `/geometry_order.dat` transfer; always uses `NEW_OBJECT` |
| `0x0E` | `CompactSampler` | Sampler sound; see [Classic Compact Sampler](#classic-compact-sampler) |
| `0x0F` | `App` | Installed or built-in app; see [Apps](#apps) |

Factory tunings, layouts, scales, and color maps live in `/geometry/*.hgb`, use
stable object IDs, and are editable or erasable like other catalog records.
The factory-geometry capability also covers the compiled rescue objects; only
those generated fallback handles set the read-only record flag.

## Object List

`OBJECT_LIST_REQ` payload:

```text
<object-type> <page-index-u14> <page-size> <folder-filter-len> <folder-filter-ascii...>
```

`object-type` may be `0` to list all supported object classes. `page-size`
allows small responses on serial MIDI. `folder-filter` is optional; omit it by
sending length `0`.

With capability bit `16`, a geometry list request may append a tuning handle
after the folder filter, or a tuning handle and layout handle:

```text
<object-type> <page-index-u14> <page-size> <folder-filter-len> <folder-filter-ascii...> <tuning-handle-u14>
<object-type> <page-index-u14> <page-size> <folder-filter-len> <folder-filter-ascii...> <tuning-handle-u14> <layout-handle-u14>
```

The tuning scope lists metadata only from that stored bundle (or the generated
rescue tuning). It is valid only for geometry object types, not `All` or synth
objects. The optional layout scope is valid only for `ExplicitButtonMap` and
returns maps referencing that layout; the layout must reference the scoped
tuning. Invalid lengths or scopes are rejected. Pagination and folder filtering
apply within the scope; response encoding is unchanged. Ordinary requests
retain their existing behavior. Hosts must check capability bit `16` before
sending the extension. Reading a selected definition still uses its ordinary
object type and handle; no bundle transfer is needed.

`OBJECT_LIST_RESP` payload:

```text
<object-type> <page-index-u14> <page-count-u14> <record-count>
<record>...
```

Each record:

```text
<object-type> <handle-u14> <flags> <schema-major> <schema-minor>
<object-id-packed-len> <object-id-packed...>
<folder-len> <folder-ascii...>
<name-len> <name-ascii...>
```

Record flags:

| Bit | Meaning |
| --- | --- |
| `0` | Valid object exists |
| `1` | Read-only generated rescue object |
| `2` | Active object |
| `3` | Object references another object |
| `4` | Folder/container record |

Names in list responses should be ASCII and short enough for menu display. Full
UTF-8 names and folder paths can live inside the object body. For synth
presets, hosts should treat folder plus name as display organization only and
use object ids for stable references.

`object-id-packed` is the common `ObjectId` TLV value encoded with the same
8-to-7 packing used for chunk data.

## Read Transfer

Read request payload:

```text
<object-type> <handle-u14> <read-flags>
```

Read flags:

| Bit | Meaning |
| --- | --- |
| `0` | Include dependencies if object type is `Bundle` |
| `1` | Return compact device representation when available |
| `2` | Return expanded web-app representation when available |

Device response starts with `READ_BEGIN`.

`READ_BEGIN` payload:

```text
<object-type> <handle-u14>
<transfer-id-u14>
<object-schema-major> <object-schema-minor>
<raw-byte-length-u28>
<object-crc32-u35>
<raw-chunk-size-u14>
<transfer-flags>
```

Then the device sends one or more `DATA_CHUNK` messages. The host ACKs each
chunk. The device finishes with `TRANSFER_END`, and the host ACKs it.
For `SynthWavetable` reads, current firmware sends the same object bytes but
stages only the metadata prefix in RAM; the `WavetableSamples` TLV data is read
from the per-table LittleFS sample file as each outgoing chunk is requested.
New sample files are six-level `49,152`-byte fixed mip tables; `8,192`-byte
base-only files are still streamed and reported as schema `1.0`.
Host-to-device `SynthWavetable` writes are received through temporary LittleFS
files for the raw object and concatenated sample TLVs, so fixed mip uploads do
not require a contiguous object-sized heap buffer. Firmware keeps the raw-object
temp file open across incoming data chunks and closes it before validating the
commit, avoiding repeated append opens during large fixed-mip uploads.

Example read profile slot `0`, transaction `2`:

```text
F0 7D 10 01 00 22 00 02 01 00 00 00 F7
```

Example ACK for that request:

```text
F0 7D 10 01 00 06 00 02 22 00 00 00 00 00 F7
```

## Write Transfer

Write begin payload:

```text
<object-type> <handle-u14>
<transfer-id-u14>
<object-schema-major> <object-schema-minor>
<raw-byte-length-u28>
<object-crc32-u35>
<raw-chunk-size-u14>
<write-flags>
```

Write flags:

| Bit | Meaning |
| --- | --- |
| `0` | Apply to active runtime after commit |
| `1` | Save to flash after commit |
| `2` | Overwrite existing object at handle |
| `3` | Dry-run validation only; do not apply or save |

Individual geometry object writes are apply-only and are never persistent.
Generated EDO/equal-step tunings and cents-list Scala imports are runtime-compatible when
their cycle length fits the firmware table limit and all required schema-2
fields are present. Unsupported runtime objects, such as ratio-list tunings,
are rejected for Apply. Persistent geometry uses a complete
`GeometryBundle` write with `SaveToFlash`; that type does not accept
`ApplyToRuntime` or dry-run flags.

The device ACKs `WRITE_BEGIN` if it can accept the transfer. The host then sends
`DATA_CHUNK` messages in order. The device ACKs every accepted chunk with the
next expected chunk index. After all chunks, the host sends `TRANSFER_END`.
The web app uses this ACKed write path for real-device synth preset saves and
named Serum/Vital or HexBoard wavetable imports, then waits for the `WRITE_COMMIT` ACK before
treating the flash write as complete. Live preview sends remain apply-only and
are not used as the persistence confirmation path.

Live editor changes to individual synth parameters should use `SYNTH_PARAM_SET`,
and existing wavetable choices should use `SYNTH_WAVETABLE_SELECT`, instead of
staging a full `SynthPreset` object. This keeps frequent slider and selector
updates out of the modal transfer path; full preset opens/saves and wavetable
imports still use the chunked object path. Current firmware mutes the
onboard synth for the duration of a host-to-device object write transfer when
`SaveToFlash` is set in `WRITE_BEGIN`, including commit and temporary-file
cleanup, but not for either live control message or apply-only object transfers.

For a persistent geometry save, `object-type` is `0x0C`, `handle` is
`NEW_OBJECT`, schema is `1.0`, and the only required write flag is
`SaveToFlash`. For a live `UserTuning` preview, `object-type` is `0x03` and the
schema is `2.0`; the write flag is `ApplyToRuntime` without `SaveToFlash`.

`WRITE_COMMIT` payload:

```text
<transfer-id-u14>
<raw-byte-length-u28>
<object-crc32-u35>
<commit-flags>
```

`commit-flags` repeats the meaningful write flags so a host can stage a transfer
and decide whether to apply/save only at commit time. The device must recompute
CRC32 from the staged raw object bytes before any runtime apply or flash write.

Firmware should avoid applying profile, mapping, or synth changes while notes
are held. A simple implementation can reject commit with `Busy` until active
notes are clear, or perform panic cleanup before applying if that behavior is
explicitly documented in the user-facing workflow.

## Data Chunks

`DATA_CHUNK` payload:

```text
<transfer-id-u14>
<chunk-index-u21>
<raw-offset-u28>
<raw-length-u14>
<chunk-checksum>
<packed-data...>
```

`raw-length` is the number of unpacked bytes in this chunk. `packed-data` is the
8-to-7 encoded representation of those raw bytes. Its length must equal
`raw-length + ceil(raw-length / 7)`; truncated or trailing packed bytes are
rejected with `BadLength` before allocating decoded chunk storage.

Example chunk containing only raw bytes `48 42 53 31` (`"HBS1"`), transfer `5`,
chunk `0`, offset `0`, checksum `0x0E`:

```text
F0 7D 10 01 00 25 00 13 00 05 00 00 00 00 00 00 00 00 04 0E 00 48 42 53 31 F7
```

Example `NACK` for bad checksum on the same chunk:

```text
F0 7D 10 01 00 07 00 13 25 05 00 00 00 02 F7
```

## Transfer End And Abort

`TRANSFER_END` payload:

```text
<transfer-id-u14> <final-chunk-count-u21>
```

The receiver ACKs if all chunks were received in order and staged bytes match
the declared length.

`TRANSFER_ABORT` payload:

```text
<transfer-id-u14> <reason-code>
```

Both sides should free staged transfer memory after abort. Current firmware
cancels either an active host-to-device write or device-to-host read with the
matching transfer id. The web app sends `TRANSFER_ABORT` if a device-to-host
object read stalls long enough to hit its inactivity timeout.

## Delete User Object

`DELETE_REQ` payload:

```text
<object-type> <handle-u14> <delete-flags>
```

Delete flags:

| Bit | Meaning |
| --- | --- |
| `0` | Dry-run validation only |
| `1` | Delete dependencies that are uniquely owned by this object |

The device must reject deletion of factory/read-only objects. It should also
reject deletion when another saved object references the target, unless the host
uses a validated bundle workflow that updates or removes those references in the
same operation.

## Live Synth Parameter Set

`SYNTH_PARAM_SET` payload:

```text
<record-count> <setting-key> <value-low7> <value-high1> ...
```

Each record applies one synth preset `SettingKey` byte to the current runtime.
`value-low7` carries bits `0..6`; `value-high1` carries bit `7` and must be `0`
or `1`. Firmware rejects non-synth setting keys and ACKs the frame after all
records are applied. The message marks settings dirty for the normal debounced
profile autosave path, but it does not synchronously save flash, does not stage
a read/write transfer, does not mute audio, and does not show the `MIDI SysEx
Transfer` screen.

Hosts must keep these `SettingKey` ordinals tied to the current settings schema.
In schema `19`, `Serial Debug` is no longer a persisted setting, so all synth
setting ordinals are one lower than earlier in-development builds that still had
the leading `Debug` byte.

Firmware applies each key through the same targeted runtime update used by the
matching on-device synth menu control. For example, `PlaybackMode` still resets
current synth frequencies because the on-device control does, while envelope,
LFO, wheel amount, drive, and wavetable-position edits update cached synth
parameters without rebuilding layout or redrawing the menu.

## Live Synth Wavetable Selection

`SYNTH_WAVETABLE_SELECT` payload:

```text
<selector> <index-u14>
```

Selector `0` addresses a synth wavetable catalog handle returned by
`OBJECT_LIST_RESP`; selector `1` addresses a compiled built-in wavetable
ordinal. The device validates the index, selects and loads that existing
wavetable, switches the synth waveform to wavetable mode, updates the on-device
wavetable label, and ACKs. This one-frame command does not stage an object
transfer or show the transfer screen.

## Object Body Format

Transferred objects are raw binary bytes before 8-to-7 packing. The common
object body starts with:

```text
48 42 53 31 <object-type> <schema-major> <schema-minor> <object-flags> <tlv...>
```

`48 42 53 31` is ASCII `"HBS1"`.

Each TLV record is:

```text
<tag-u8> <length-u16-little-endian> <value-bytes...>
```

Common TLV tags:

| Tag | Name | Value |
| --- | --- | --- |
| `0x01` | `Name` | UTF-8, no NUL terminator |
| `0x02` | `ObjectId` | 16-byte stable id generated by the web app or firmware |
| `0x03` | `Source` | UTF-8 such as `device`, `web-app`, or `scala-import` |
| `0x04` | `Comment` | Optional UTF-8 note |
| `0x05` | `Dependency` | Repeated object reference records |
| `0x06` | `FolderPath` | UTF-8 path; root is `/`; unescaped `/` separates nested folders; literal folder-name `/`, `\`, and `%` are encoded as `%2F`, `%5C`, and `%25` |
| `0x07` | `SortName` | Optional UTF-8 normalized sort/display key |
| `0x08` | `Tags` | UTF-8 comma-separated tags, optional |

For geometry objects, firmware stores menu-facing `Name` and `FolderPath`
metadata in fixed `20`-byte buffers, so hosts should cap each visible geometry
name or single folder label at `19` characters.

Object reference record:

```text
<object-type-u8> <handle-u16-le> <object-id-16-bytes>
```

Object ids prevent a profile from silently binding to the wrong user tuning,
layout, or synth preset after records are rearranged. If a referenced object id
is missing, the device should reject write commit with `ValidationFailed` or
load the profile with a documented fallback.

The handle in a saved reference is only a hint. Firmware should resolve by
`ObjectId` first and may use the handle as a fast path when it still points to
the same id.

`FolderPath` is metadata, not identity. Moving a preset from `Bass/` to
`Leads/` should not break profiles that reference its object id. Hosts that
want a slash inside one folder label, such as `Pads/Warm`, must encode the
device-facing folder path as `Pads%2FWarm`; firmware displays the decoded label
but does not treat the escaped slash as a submenu separator.

## User Tuning Object

`UserTuning` supports both on-device generated EDO and web-app imported tuning
data.

Geometry object schema `2` uses one binary32 source of truth for each tuning
quantity. Recommended TLVs:

| Tag | Name | Value |
| --- | --- | --- |
| `0x20` | `TuningKind` | `u8`: `1` EDO, `2` cents list, `3` ratio list, `4` equal step |
| `0x21` | `EdoDivisions` | Required `u16-le`; EDO divisions or equal-step/cents-list cycle length, `1..1024` |
| `0x22` | `ReferenceDegree` | Required `u16-le`; tuning degree assigned `ReferenceMidiNote` and `ReferenceHzFloat32`, `0..EdoDivisions-1` |
| `0x23` | `DefaultKeyDegree` | Optional `u16-le`; scale-key degree selected when the tuning first loads, `0..EdoDivisions-1`; defaults to `0` |
| `0x24` | `ReferenceMidiNote` | Required `u8`, `0..127`; A4 is `69` |
| `0x27` | `RatioTable` | Repeated `<numerator-u32-le> <denominator-u32-le>` |
| `0x28` | `KeyLabels` | Optional repeated length-prefixed labels, one per cycle degree; omitted labels use generated numeric/default labels, and each supplied label should be capped at `7` display characters |
| `0x29` | `PeriodCentsFloat32` | Required positive finite IEEE-754 binary32 cents value for EDO |
| `0x2A` | `StepCentsFloat32` | Required positive finite IEEE-754 binary32 cents value for equal step |
| `0x2B` | `ReferenceHzFloat32` | Required positive finite IEEE-754 binary32 hertz value |
| `0x2C` | `CentsTableFloat32` | Required for cents lists: exactly `EdoDivisions` strictly increasing positive finite binary32 offsets |
| `0x2D` | `DynamicJiRatios` | Optional, HexBoard Advanced: the ratios Dynamic JI may use. `u8` choice (a prime limit `3`, `5`, `7`, `11` or `13`, or `0x80` + table index), then each table: `u8` name length (1-12), printable ASCII name, `u8` repeat (`2` or `3`), `u8` ratio count (1-64), then `<numerator-u16-le> <denominator-u16-le>` per ratio, each term 1-16384. At most 8 tables and 1024 bytes. Absent: limit `5`. Classic firmware ignores it |

NaN and infinity are invalid. EDO pitch derives from
`PeriodCentsFloat32 / EdoDivisions`; no step cache is stored. Equal-step period
derives from `StepCentsFloat32 * EdoDivisions`; no period cache is stored. A
cents list's final table entry is its period, so no separate period field is
stored.

Generated tunings include `ReferenceDegree`, `DefaultKeyDegree`,
`ReferenceMidiNote`, and `ReferenceHzFloat32`. `KeyLabels` are stored directly
in tuning-degree order, so label index, reference degree, default key degree,
scale degree, and device TLV degree use the same coordinate system. No pitch
name or equal-temperament fraction is inferred. Scala imports default to degree
`0` as the MIDI-note-60 1/1 reference
when no existing Scala reference is being preserved. Scala
`.scl` import is a host-side feature; the web app treats a one-token suffix
after an interval value as a note label and can reuse the final period-row label
for the implicit 1/1 root. Current firmware live Apply supports `TuningKind =
1`, `TuningKind = 2`, and `TuningKind = 4`; it loads cycle length, key labels,
`ReferenceDegree`, `DefaultKeyDegree`, `ReferenceMidiNote`,
`ReferenceHzFloat32`, and for cents-list tunings a RAM copy
of `CentsTableFloat32`. Cents-list playback treats degree
`0` as an implicit `0`-cent reference at the configured MIDI note and frequency,
uses table entry `1` as the first interval, and wraps all positive or negative
step values by the table's final period entry. The web app parses Scala text, derives
period/cycle metadata, and writes the cents table. Firmware does not parse
Scala text.

For `TuningKind = 1`, firmware must not multiply a rounded display step to
derive pitches. For example, `72 EDO`
uses the exact ratio `1/72` of a 1200-cent period, so octave boundaries do not
accumulate the error from a displayed `16.667`-cent step.

The tuning object must be complete enough for both the onboard synth and every
MIDI output mode. For equal-step tunings, firmware derives frequency,
single-channel MIDI note numbers, and MPE bend offsets from
`StepCentsFloat32`. For imported
or irregular cents-list tunings, firmware first maps `ReferenceMidiNote` to the
tuning step that should act as the implicit 1/1 degree, then uses
`CentsTableFloat32` to compute the exact frequency for each `stepsFromC` value.
It decides whether
standard MIDI, multi-channel non-MPE retuning, or MPE pitch bend is required
from the same resolved cent offset. `RatioTable` remains reserved and is not
currently runtime-compatible.

Example raw TLV snippet for a generated `19 EDO` tuning:

```text
48 42 53 31 03 02 00 00
01 06 00 31 39 20 45 44 4F
20 01 00 01
21 02 00 13 00
24 01 00 45
29 04 00 00 00 96 44
2B 04 00 00 00 DC 43
```

## User Layout Object

`UserLayout` should represent compact isomorphic layouts first and only move to
explicit per-button maps when needed.

Recommended TLVs:

| Tag | Name | Value |
| --- | --- | --- |
| `0x20` | `LayoutKind` | `u8`: `1` isomorphic vector, `2` explicit map reference |
| `0x21` | `TuningRef` | Object reference |
| `0x22` | `CenterButton` | `u16-le`, current defaults often use `64`, `65`, or `75` |
| `0x23` | `AcrossSteps` | `i16-le` |
| `0x24` | `DownLeftSteps` | `i16-le` |
| `0x26` | `ExplicitButtonMapRef` | Object reference |
| `0x27` | `DeviceRotation` | Required `u8`, `0..3` for `0/90/180/270` degrees |
| `0x28` | `LayoutRotation` | `u8`, `0..5` for musical 60-degree rotations |
| `0x29` | `MirrorFlags` | `u8` bit 0 left/right, bit 1 up/down |
| `0x2A` | `CenterStepsFromC` | Optional `i32-le`; generated pitch assigned to `CenterButton`, default `0` |

This matches the current firmware pitch-layout model closely enough for simple
on-device editing: choose tuning, center button, across steps, and down-left
steps. `DeviceRotation` is the four-step physical/display orientation and does
not alter pitches. `LayoutRotation` and `MirrorFlags` transform the musical
vectors. Current factory layouts encode `DeviceRotation` plus the musical
transform fields, with zero musical rotation and no mirrors. Applying a layout
loads all three as authored; the on-device `Orientation` page then adjusts
them for the current profile until another layout is applied.
`CenterStepsFromC` lets a host re-center or transpose the affine layout without
changing pitches; current firmware accepts the range of its signed 16-bit step
indices.

Current firmware live Apply supports `LayoutKind = 1` vector layouts. Applying
a layout replaces the runtime layout name, center button, center-step offset,
vectors, device rotation, musical rotation, and mirrors; clears previous
explicit button overrides; then rebuilds scale membership, MIDI pitch assignment, display orientation, and LED color caches.

A web bundle may contain multiple `UserLayout` objects for the same tuning. A
generated vector layout can still be edited on-device with the compact
generator fields. An `ExplicitButtonMap` supplies per-button overrides
alongside the vector layout. See the transform behavior below.

The web app displays `AcrossSteps` and `UpRightSteps` as vector axes. The wire
format uses `DownLeftSteps`, with this translation:

```text
DownLeftSteps = -UpRightSteps
UpRightSteps = -DownLeftSteps
```

The on-device `Orientation` rotation and flips leave pitch, color, and action
overrides attached to physical button indices. The web editor's spatial
toolbar instead rewrites the vector layout and moves override coordinates
together, centered on its primary selected key.

## User Scale Object

`UserScale` stores named scale membership for a tuning. It replaces the need for
a large fixed `scaleOptions[]` list for user-generated tunings while preserving
the current runtime idea of scale membership plus a separate root/key setting.

Recommended TLVs:

| Tag | Name | Value |
| --- | --- | --- |
| `0x20` | `TuningRef` | Optional object reference |
| `0x21` | `CycleLength` | `u16-le` |
| `0x22` | `RootDegree` | `u16-le`, normally `0`; profile key/root shifts this at runtime |
| `0x23` | `PatternSteps` | Repeated `u8` interval sizes; optional metadata, empty in the current web editor |
| `0x24` | `IncludedDegrees` | Repeated `u16-le` scale degrees relative to root |

`IncludedDegrees` is the authoritative membership table. The current web editor
does not expose `PatternSteps` because maintaining both pattern intervals and
explicit included degrees is redundant. Root/key changes shift generated scale
membership at runtime, but they must not rewrite manual button records.
Current firmware live Apply converts `IncludedDegrees` into the runtime interval
pattern used by `applyScale()` and forces degree `0` to remain included.

## Scale Color Map Object

`ScaleColorMap` lets users customize scale-degree colors without requiring a
full per-button map. Each web bundle has one custom scale-degree color set. Its
object name is generic because the firmware color-mode menu exposes the palette
as `Custom` rather than naming each palette.

Recommended TLVs:

| Tag | Name | Value |
| --- | --- | --- |
| `0x20` | `TuningRef` | Optional object reference |
| `0x21` | `CycleLength` | `u16-le` |
| `0x22` | `DefaultColorMode` | `u8`, firmware-defined color mode applied with this color map |
| `0x23` | `DegreeColors` | Optional sparse repeated `<degree-u16-le> <hue-u16-le> <sat-u8> <val-u8>` overrides |

Hue is `0..3599` tenths of a degree. Saturation and value are `0..255`.
Degrees without records use the generated cycle palette.

On-device editing can expose a small color chooser per scale degree or a few
palette templates. The web app can offer batch editing and previews. Current
firmware live Apply retains the packed overrides and sets
`ColorMode` from `DefaultColorMode`. Value `1` is `Custom` and renders the
stored scale-degree colors; other firmware-defined values render the generated
color modes. Per-button color overrides take precedence only when `Custom` is
active. The stored HSV value remains the active/play color target. Firmware caps only the resting
hardware LED value at `VALUE_NORMAL` before applying `Rest Bright`, so custom
colors keep the same animation headroom as generated color modes.

## Explicit Button Map Object

`ExplicitButtonMap` is the advanced escape hatch for individual button editing.
The web app owns editing; firmware applies the selected map at runtime.

Recommended TLVs:

| Tag | Name | Value |
| --- | --- | --- |
| `0x20` | `TuningRef` | Object reference |
| `0x21` | `LayoutRef` | Optional object reference |
| `0x22` | `MapRecordFormat` | `u8`; `1` fixed fields, `2` independent fields |
| `0x23` | `ButtonRecords` | Repeated map records |
| `0x24` | `Actions` | Format-2 reusable action definitions |

Map record format `1`:

```text
<button-index-u16-le>
<role-u8>
<steps-from-c-i32-le>
<midi-note-u8>
<color-mode-u8>
<hue-u16-le>
<sat-u8>
<val-u8>
```

Roles:

| Value | Meaning |
| --- | --- |
| `0` | Unused |
| `1` | Playable note |
| `2` | Command button |
| `3` | Reserved hardware/internal slot |

For the visible HexBoard surface, button indices `0..139` are meaningful. Slots
`140..159` are internal scan positions in the current firmware and should not be
used for user note mapping.

Manual button records are absolute within the selected tuning: `steps-from-c`
is the stored note position for that physical button. Transposition changes
sounded pitch after mapping, and root/key changes affect scale highlighting,
but neither setting should regenerate or move a manual button record. A button
record with a color override similarly takes precedence over the bundle palette.
Color overrides are active only when the selected color mode is `Custom`.
Current firmware keeps format `1` support for existing objects on visible
button indices `0..139`. `Note` records can override `stepsFromC`; `Unused`
records disable the button; `Command` records restore built-in command behavior
only when the index is one of the firmware command buttons, and otherwise act
as non-playing buttons.

Map record format `2` is length-prefixed and makes role, pitch, color, and
action independent so a color-only edit does not freeze a generated pitch:

```text
<record-length-u16-le>       # currently 17
<button-index-u16-le>
<field-mask-u16-le>          # bit 0 role, bit 1 pitch, bit 2 color, bit 3 action
<role-u8>
<steps-from-c-i32-le>
<output-mode-u8>             # 0 tuned, 1 direct MIDI, 2 chord
<midi-or-root-note-u8>
<midi-channel-u8>
<chord-action-id-u8>
<hue-u16-le> <sat-u8> <val-u8>
```

Only fields named by `field-mask` are applied. Direct MIDI requires note
`0..127` and channel `1..16` and bypasses normal tuning/MPE pitch generation.
Chord actions are also length-prefixed:

```text
<action-length-u16-le>
<id-u8> <kind-u8=1> <pitch-mode-u8> <midi-channel-u8>
<tone-count-u8> <name-length-u8>
<interval-i16-le>... <name-utf8>...
```

Pitch mode `0` interprets up to four intervals as current-tuning steps and
uses normal tuning/MPE routing. Pitch mode `1` interprets them as MIDI
semitones from each key's stored root note on the action's fixed channel. The
onboard synth follows the same tones. A format-2 map with `LayoutRef` is applied
only to that exact layout; firmware does not fall back to another map that
merely shares its tuning.

The web editor may retain transformed overrides outside the physical key grid
in its `hexboard.tuningBundle.v2` JSON tuning bundle. Those web-only coordinates
are never encoded into an `ExplicitButtonMap`; preset sync sends only visible
physical button records. A tuning bundle has one user-facing name, stored on
its tuning root.

## Synth Preset Object

The current synth setup is already cohesive, so v1 should transfer synth presets
as synth-only objects, separate from tuning/layout/profile objects.

Synth presets are named and organized by folder path. Current firmware supports
up to `512` independent fixed-size `.hsp` files in at most `32` distinct folder
paths, with at most `32` presets in one folder. A save that would exceed a limit
is refused with `StorageFull`; presets already over the folder limit stay
listed, and the device browser shows the first `32` of them. Preset metadata is
listed from `/preset_index/`; RAM keeps only folder paths, counts and the
current loaded preset record. A preset file that fails validation is reported
and skipped without invalidating the rest of the library. Handles are
`folderSlot × 256 + position`: saving keeps a preset's handle, and deleting or
moving one shifts later handles in its folder. Hosts should list again after
those changes.

The user-facing model is a foldered preset library rather than a numbered slot
bank. The web app presents the foldered library, and the device uses
`VirtualListMenu` as a folder browser without allocating per-preset `GEMItem`
objects. The Factory UF2 installs its synth sounds as ordinary catalog entries,
so hosts should treat factory presets like editable and erasable user presets.

Recommended TLVs:

| Tag | Name | Value |
| --- | --- | --- |
| `0x20` | `SynthPresetSchemaVersion` | `u8`: `10` for the sound of a synth app, otherwise `9`. Firmware refuses a higher number than it knows, which is the one in `HELLO_RESP` |
| `0x21` | `SynthValues` | Repeated `<synth-key-u8> <value-u8>` records |
| `0x22` | Reserved | Category was considered, but v1 organization is folder-only |
| `0x23` | `Favorite` | `u8 bool` |
| `0x24` | `LastModifiedUnixTime` | Optional `u32-le` timestamp from the web app |
| `0x26` | `SynthWavetableName` | UTF-8 wavetable name dependency |
| `0x27` | `SynthWavetableFolderPath` | UTF-8 compatibility/display metadata; not used for dependency lookup |
| `0x28` | `SynthSamplerName` | UTF-8 Classic sampler instrument name; present only on sampler presets |
| `0x29` | `SynthSamplerEnvelopeOverride` | `u8` mask of amp envelope stages replacing the instrument's (bit 0 attack, 1 hold, 2 decay, 3 sustain, 4 release); sent with `0x28` |
| `0x2A` | `SynthApp` | The [synth app](apps.md#synth-apps) that plays the sound, 64 bytes: its 16-byte object id, its name as 32 bytes of zero-ended printable ASCII, and 16 setting values, `0xFF` where the sound has none. Empty for any other sound. Not together with `0x28` |

Always send `0x2A`. When a write that saves leaves it out, a stored app sound with the same
object id keeps its app, so that older software cannot remove it unknowingly. An app that
is missing or not approved on the board does not stop a write.

The current synth preset key set is:

```text
PlaybackMode
Waveform
SynthDrive
SynthModTarget
SynthModAmount
SynthVibratoSpeed
ArpeggiatorDivision
SynthBPM
EnvelopeAttackIndex
EnvelopeHoldIndex
EnvelopeDecayIndex
EnvelopeSustainLevel
EnvelopeReleaseIndex
EffectEnvelopeTarget
EffectEnvelopeAmount
EffectEnvelopeAttackIndex
EffectEnvelopeHoldIndex
EffectEnvelopeDecayIndex
EffectEnvelopeSustainLevel
EffectEnvelopeReleaseIndex
EffectEnvelope2Target
EffectEnvelope2Amount
EffectEnvelope2AttackIndex
EffectEnvelope2HoldIndex
EffectEnvelope2DecayIndex
EffectEnvelope2SustainLevel
EffectEnvelope2ReleaseIndex
SynthPortamentoTimeIndex
ArpeggiatorDirection
SynthWavetablePosition
SynthLfoTarget
SynthLfoAmount
SynthLfoWave
SynthLfoSpeed
ArpeggiatorNoteLength
```

These are sound-focused settings only. A synth preset should not imply the
current profile slot, tuning, layout, MIDI channel, LED animation, or delegated
control state.

Schema `9` includes wavetable position and name plus compatibility-folder fields, mono
portamento, arpeggiator direction, LFO controls, and the `DutyWrp` and `PolyWrp`
modulation targets. Target value `0` is `FoldWrp`; `6` is `Off`.
Wheel-only target values `7..11` select volume-envelope Attack, Hold, Decay,
Sustain, and Release respectively. FX envelopes and LFO retain target values
`0..6`. Envelope time index `20` means `3 ms`; indices `0..19` retain their
existing times. The UI orders index `20` between indices `0` and `1`.
`PlaybackMode` value `6` is Poly Arpeggio; retired value `5` still normalizes to
Poly. `ArpeggiatorNoteLength` (setting key `94`) is a percentage in `1..100`,
defaulting to `100` when absent in older preset objects.

`SynthModAmount` preserves legacy bytes `0..127` for zero through full positive
depth. Bytes `128..254` encode negative depths `-1..-127` (signed depth is
`127 - byte`); `255` is invalid. The editor displays depths as −100% through
+100%. Positive wheel depth raises volume-envelope parameters toward 4 seconds
or full sustain; negative depth lowers them toward zero. FX envelope and LFO
amounts keep their centered encoding (127 is zero).

`SynthLfoWave` values are `0` `Sine`, `1` `Triangle`, `2` `Saw`, `3` `Square`,
`4` `Noise`, and `5` `Smooth noise`. The noise waves use the same value byte as the other LFO shapes.
`SynthVibratoSpeed` values `0..11` remain `1 Hz` through `12 Hz` sine vibrato;
value `12` selects `Noise`, a smooth-noise vibrato source running at the same
`12 Hz` phase rate, without changing the synth value list.

`SynthWavetableName` identifies the source dependency.
`SynthWavetableFolderPath` remains compatible organization metadata and does
not participate in lookup. `SynthWavetablePosition` is the position in that wavetable.
`Waveform` only matters for a sound that names no wavetable, as sounds from older
firmware do: it picks the wavetable and position that replace the old waveform. Unavailable named dependencies load `Basic Shapes`; an interactive
physical preset load also shows the missing name and HexBoard Sync upload
instruction for two seconds. Basic Shapes is the rescue wavetable and uses the
canonical reserved folder path `/Built In`. Editable factory wavetables use
ordinary catalog paths; the supplied factory wavetables use the root folder
`/`.

The common `Name` and `FolderPath` TLVs are required for named/foldered synth
presets. Synth wavetable names are globally unique across built-in and editable
catalog entries; folders organize wavetables but do not create separate naming
scopes.

Example metadata for a named preset in the literal folder label `Pads/Warm`
using escaped device storage:

```text
01 0B 00 53 6F 66 74 20 53 74 72 69 6E 67
06 0B 00 50 61 64 73 25 32 46 57 61 72 6D
```

## Synth Wavetable Object

`SynthWavetable` object type `0x0B` stores one named user wavetable catalog
entry. Current firmware supports listing, reading, writing, and deleting
entries. Presets reference wavetables by `SynthWavetableName`; they do not
embed table sample data. Firmware rejects an import or rename that duplicates
any built-in or editable wavetable name.

Fixed-mip objects use schema `1.2`. Firmware also accepts schema `1.0`
base-only wavetable objects and schema `1.1` objects whose TLV payload matches a
supported sample layout.
The body uses the common
`HBS1` object header and may include common metadata TLVs such as `Name`,
`ObjectId`, `Source`, and `FolderPath`. Sample-bearing wavetable imports require
these synth-wavetable TLVs:

| Tag | Name | Value |
| --- | --- | --- |
| `0x30` | `WavetableFrameCount` | `u8`, must be `16` |
| `0x31` | `WavetableSampleCount` | `u16-le`, must be `512` |
| `0x32` | `WavetableSamples` | one or more TLVs containing `49,152` unsigned bytes total for schema `1.2`; base-only objects use `8,192` bytes total |
| `0x33` | `WavetableMipLevels` | `u8`; `6` for the fixed mip table or `1` for base-only data |

The mip payload is level-major and frame-major within each level: six levels,
each with `16` frames and `512` samples per frame. Harmonic limits are `192`,
`96`, `48`, `24`, `12`, and `6`. Hosts should include `WavetableMipLevels = 6` when
sending the full fixed mip table; firmware rejects mismatched sample length and
mip count pairs. The fixed-mip sample payload is split into repeated
`WavetableSamples` TLVs of at most `32,768` bytes each because a single TLV
length is 16-bit and the complete fixed-mip payload is `49,152` bytes.
The web editor's factory wavetable bank and the factory `.hexwav` source files
are generated together. `Basic Shapes` and `Classic` use firmware anchor waves,
and the other entries use default WAV sources. Basic Shapes is compiled as the
rescue table; the others are installed in LittleFS as editable records. All use
the same `16` base frames and FFT-pruned mip builder as imported wavetables.

The web app's Serum/Vital import path reads wavetable `.wav` files,
interpolates the source frame axis down to `16` frames, resamples each frame to
`512` samples, normalizes to unsigned byte samples centered on `128`, builds
FFT-pruned fixed mip levels, and sends the result with `ApplyToRuntime |
SaveToFlash`.
The web app's HexBoard export path writes `.hexwav` files: 8-bit mono WAV
containers whose data chunk is exactly the `49,152`-byte fixed mip table.
HexBoard `.hexwav` imports skip the Serum/Vital crunching step. Base-only
`8,192`-byte `.hexwav` inputs are expanded to a fixed mip table by the app
before upload.
Firmware validates the transfer CRC32, copies the sample TLVs into active
wavetable RAM or a temporary sample file, selects the uploaded folder/name for
the current runtime patch, writes or replaces the matching catalog entry in
`/synth_wavetables.dat`, and stores the raw sample bytes in a per-table sample
file whose short filename is derived from the first 8 bytes of the wavetable
object id when the save flag is present. Catalog records with missing
sample files are skipped/pruned so failed earlier imports do not consume
wavetable slots. Device-to-host full wavetable reads stream sample bytes from
that per-table file while sending `DATA_CHUNK` frames instead of building the
complete object in heap memory.

For metadata-only rename/move updates, hosts write a `SynthWavetable` object
body containing common `Name`, `ObjectId`, and `FolderPath` TLVs without the
sample TLVs, using the existing device handle plus `SaveToFlash |
OverwriteExisting`. Firmware updates only catalog metadata, rejects object-id
changes, and leaves the sample file untouched.

## Preset Sync Workflows

### Preview A Generated EDO Tuning

1. Host builds a `UserTuning` object with `TuningKind = EDO`.
2. Host sends `WRITE_BEGIN` for `UserTuning` with `NEW_OBJECT` and
   `ApplyToRuntime`, without `SaveToFlash`.
3. Device validates the transfer and ACKs.
4. Host sends chunks.
5. Device validates chunk checksums and ACKs each chunk.
6. Host sends `TRANSFER_END`.
7. Host sends `WRITE_COMMIT`.
8. Device parses the TLV object, checks range limits, verifies CRC32, and
   applies it to runtime without writing flash. Individual geometry objects are
   preview-only; persistent writes use `GeometryBundle`.

### Write A Scala Import

1. Web app imports `.scl`.
2. Web app derives period/cycle metadata from the file and converts Scala data
   into a `UserTuning` `CentsTable`.
3. Web app previews the object through the same chunked transfer path or includes
   it as the tuning root of a complete geometry-bundle save.
4. Device does not parse Scala text; it uses the converted cents table for synth
   frequency, MIDI note selection, and MPE pitch bend when the object is applied.
5. Hosts should require the cents-table runtime tuning capability bit before
   using `ApplyToRuntime` with Scala/cents-table tunings.

### Write Individual Button Edits

1. Web app creates an `ExplicitButtonMap`.
2. Web app optionally references an existing `UserTuning` and `UserLayout`.
3. Device validates independent field masks, button indices, roles, direct-MIDI
   ranges, and reusable chord definitions.
4. Device can apply it to the current runtime layout when the write uses
   `ApplyToRuntime`; saving includes the map in its tuning-root `.hgb` bundle.
5. A profile or layout can reference that map.

### Write A Musical Geometry Bundle

1. Web app encodes one `HGB` file containing the `UserTuning` root, each
   `UserLayout`, each `UserScale`, the bundle's optional single
   `ScaleColorMap`, and any `ExplicitButtonMap` records.
2. Every child record references the root tuning object id, and every record
   carries the bundle folder path for object-list grouping.
3. Host sends object type `GeometryBundle` with `NEW_OBJECT` and
   `SaveToFlash`. `ApplyToRuntime` and individual-object flash saves are rejected.
4. Firmware streams chunks directly to `/ps_raw.tmp`, verifies the transfer CRC,
   validates the `HGB` header, file CRC, record envelopes, object bodies, unique
   IDs, and tuning references, then atomically renames the staged file to
   `/geometry/<tuning-object-id>.hgb`.
5. Re-saving the same tuning object ID replaces exactly one file. Saving a new
   tuning object ID creates one file, up to the 64-bundle limit. Other bundles
   are not read or rewritten.
   Rename and folder-move saves preserve that tuning object ID. If another
   bundle occupies the destination folder/name, the host confirms the
   replacement, saves the moved bundle first, and deletes the occupied tuning
   root only after the save is acknowledged.
   A file may contain up to `255` records and `262,144` bytes; each contained
   object body may contain up to `16,384` bytes.
6. Reading `GeometryBundle` with a listed `UserTuning` root handle streams that
   bundle's complete `.hgb` file as one transfer. Current firmware can also
   list, read, delete, or apply the contained active
   EDO/equal-step/Scala cents-list tuning, vector layout, scale, color map, and
   exact layout-matching explicit button map by compact preset-sync handle.
7. Deleting the `UserTuning` root deletes the complete bundle; deleting a child
   record alone is rejected. The device refreshes its virtual `Tuning`, `Layout`, and `Scales` browsers
   after geometry saves/deletes. `UserTuning` objects are the loadable bundle
   anchors; linked `UserLayout` and `UserScale` objects appear after that tuning
   is selected.

For web-editor live preview, the app sends only the active compatible runtime
objects with `ApplyToRuntime` and without `SaveToFlash`. `Save to HexBoard`
writes the complete `.hgb` once, preserves IDs when re-saving a bundle read from
the device, and then sends the active objects with `ApplyToRuntime` so the board
preview matches the saved selection. Opening, copying, or exporting a stored
bundle reads that `.hgb` once; the compiled rescue geometry remains available
through its individual read-only object handles because it has no stored file.
The web library uses those handles to identify fallback mode but does not
present the rescue tuning as an editable catalog item.

### Transfer A Synth Preset

1. Host sends `READ_REQ` or `WRITE_BEGIN` with object type `SynthPreset`.
2. Hosts should list the synth preset catalog first and use the returned handle
   for read, overwrite, or delete operations. `NEW_OBJECT` creates or updates by
   object id. For reads only, current firmware also accepts handle `0x3FFF` as a
   synthetic current-runtime synth preset so hosts can initialize an editor
   without changing the loaded sound.
3. Device validates `SynthPresetSchemaVersion`, `Name`, `FolderPath`, and,
   when present, the wavetable name and compatibility folder metadata TLVs.
4. Commit with `apply` changes only the current synth runtime for auditioning
   and marks settings dirty for the normal debounced profile autosave path.
   Commit with `save` atomically replaces one synth preset file.
5. Saving or deleting one synth preset does not rewrite other preset files; it
   rewrites the small preset index.
   Rename and folder-move updates write the same object id to its existing
   handle with `SaveToFlash | OverwriteExisting` and do not apply the preset to
   the current synth runtime. When a destination folder/name is occupied, the
   host confirms the replacement, saves the moved object first, and deletes the
   occupied object only after the save is acknowledged.
6. The current web app requests one synth preset or wavetable record per
   object-list page before reading each object body, keeping response frames
   under conservative SysEx buffer limits.
7. Chunked reads and writes reserve the menu/OLED surface for a transfer screen
   showing object type, direction, byte counts, percentage, and progress.
   Core 0 services transfers cooperatively while retaining note-release,
   button-scan, and encoder-panic handling. The window closes when the exchange
   goes idle without an active object transfer or reaches its timeout. OLED
   redraws are quantized rather than performed for every 64-byte chunk, and each
   selected progress frame is drained before transfer processing resumes.
   `SYNTH_PARAM_SET`, `SYNTH_WAVETABLE_SELECT`, hello, list, delete, and other
   one-frame control messages process without opening that modal window.
8. Current firmware uses the Pico SDK USB stack through Arduino-Pico `MIDIUSB`
   and a HexBoard-owned MIDI byte parser for SysEx receive.
9. Current firmware paces device-to-host object reads by waiting for host ACKs
   after `READ_BEGIN`, after each `DATA_CHUNK`, and after `TRANSFER_END`.

## Apps

Object type `0x0F` is an app image, as `scripts/build_app.py` writes it
([Apps](apps.md)). No capability bit announces it: firmware without apps answers a
read of this type with `BadObjectType`. Apps are not in `OBJECT_LIST` answers.

**Catalog.** A read of handle `0x3FFF` returns this object, schema 1.0, all integers
little-endian. Any other handle is `ObjectMissing`: apps cannot be read back.

| Offset | Size | Content |
| --- | --- | --- |
| 0 | 2 + 2 | This board's app interface, major and minor |
| 4 | 4 | Bytes an app may use, 81,920 |
| 8 | 2 | Most apps that can be installed, 16; 0 when the storage is not available |
| 10 | 2 | 0 |
| 12 | 88 each | Built-in apps, then installed ones |

Each record is a 16-bit handle, 16-bit flags (bit 0 built in, bit 1 this firmware can
run it, bit 2 it is a synth app) and the first 84 bytes of the app's header, up to `app_version`. The flags come
from the header; the code is checked only on installing and starting. The object id of
an installed app is its file's, and an unreadable name becomes `Unknown app`. An
installed app with a built-in app's id is listed, but the board never starts it.
Built-in handles start at `0x2000`. An installed app's handle is its position, which
changes when an app is installed or removed: read the catalog again after a change.

**Write.** Handle `0x3FFF`, schema 1.0, flags exactly `SaveToFlash`. The object streams
into the temporary file. Commit checks the header and the stored bytes, then replaces
the app with the same object id in one step, or adds it. The first time somebody picks
it on the board after that, the board asks for a second press.

**Delete.** Any installed app.

| Error | Cause |
| --- | --- |
| `BadLength` | Larger than 81,920 bytes; refused before any data |
| `SchemaMismatch` | Made for another app interface |
| `ValidationFailed` | Not an app image, or other write flags |
| `BadCrc` | Its code does not match its checksum |
| `WriteProtected` | The object id or handle belongs to a built-in app |
| `StorageFull` | No space for both versions, or 16 apps are installed |

No message starts an app that nobody has approved at the board. Applying a sound loads
its synth app if it is approved. Everything but `HELLO_REQ` is `Busy` while a full-screen
app runs.

## Classic Compact Sampler

Negotiate capability bit 24 (`CompactSampler`). This is independent of Advanced
sampler capability bit 22 and its physical-synth transport. Limits and runtime
ownership are described in [Classic sampler](compact-sampler.md).

Messages `0x36` / `0x37` carry a request and matching response. Every response
starts with the requested operation. Numbers use the existing seven-bit wire
encoding. `ascii` is one u7 byte count followed by at most 31 ASCII bytes.

| Operation | Request payload | Response payload |
| --- | --- | --- |
| Status | `0` | `0, active:u7, assets:u7, zones:u7, pcmBytes:u21, freeHeap:u28, name:ascii` |
| Save startup settings | `4` | `4` |

Status `active` is 0 while a sampler sound's instrument plays and 127 for the
wavetable engine; `name` is the playing instrument or `Wavetable`. Status
reports limits, not the current patch's counts. Invalid requests use normal
NACKs. Operations are busy during read/write transfers or the explicit audio
benchmark. Save startup settings uses the ordinary settings writer and profile
1; it does not change AutoSave.

Object type `0x0e` is a **sampler sound**: one sound with its instrument, in the
`.hexsound` layout that HexBoard Sync also exports and imports:

| Offset | Size | Content |
| --- | --- | --- |
| 0 | 4 | `HXS1` |
| 4 | 2 | Synth preset object body length *n*, little-endian (1–2048) |
| 6 | *n* | Synth preset object body (`HBS1`, type `0x07`, the TLVs above) |
| 6 + *n* | to the end | HBC1 instrument (below), at most 2,112 bytes plus the board's sample pool |

Writes use the existing WRITE_BEGIN / DATA_CHUNK / TRANSFER_END / WRITE_COMMIT
exchange, schema 1.0, with handle `0x3FFF`. Flags must include SaveToFlash (2);
ApplyToRuntime (1) also loads the stored sound, and DryRun is refused. The
object streams into the temporary file. Commit validates the preset body and
the complete instrument (metadata and PCM CRCs), takes `SynthSamplerName` from
the instrument's own name, and stores the sound like a synth preset write: a
sound with the same object id is replaced in place, otherwise it is appended to
its folder. Library, folder and sampler-sound limits NACK with STORAGE_FULL
before anything is written. READ_REQ for `0x0e` takes a synth preset handle and
streams that sampler sound in the same layout; a wavetable sound or a sound
without an instrument NACKs with OBJECT_MISSING. Failure, abort and the
transfer timeout leave stored sounds intact and restore the muted audio
transport.

A synth preset write (type `0x07`) for a sampler sound keeps the instrument
already stored under its object id, so settings edits, renames and moves do not
resend it. A sampler sound that is not on the board yet NACKs with
OBJECT_MISSING; send it as object `0x0e` instead.

### HBC1 File Layout

All integers are little-endian; floats are IEEE binary32. PCM is mono signed
PCM16 with no padding between recordings. The PCM must
fit the sample pool the board reports in message `0x37` (81,920 bytes in current
firmware, 49,152 in earlier development builds).
Header, asset and region records have sizes 64, 32 and 48 bytes respectively.
The maximum counts are 16 assets and 32 regions. Metadata occupies exactly
`64 + assetCount*32 + regionCount*48` bytes, immediately followed by PCM.

Header offsets:

| Offset | Field |
| ---: | --- |
| 0 | ASCII `HBC1` |
| 4 | version:u16 = 1 |
| 6 | headerBytes:u16 = 64 |
| 8 | totalFileBytes:u32 |
| 12 | totalPcmFrames:u32 |
| 16 | CRC32 of PCM bytes |
| 20 | CRC32 of all metadata with this field zeroed |
| 24 | assetCount:u16 |
| 26 | regionCount:u16 |
| 28 | reserved:u32 = 0 |
| 32 | NUL-terminated ASCII name, 32 bytes |

Asset offsets: frame offset:u32 at 0, frame count:u32 at 4, loop start/end:u32
at 8/12, source rate:f32 at 16, root frequency:f32 at 20, mode:u8 at 24, then
seven zero bytes. Assets cover the PCM pool contiguously in order, each with at
least two frames. Rates are 100–384,000 Hz and roots 1–50,000 Hz. Modes: 0 natural
end, 1 loop while envelope lives, 2 one-shot ignoring note-off, 3 sustain loop
followed by the recorded tail on release. Loop end is exclusive; modes 0/2 have
zero loop bounds. Playback increments are bounded separately from source rates.

Region offsets: asset index:u16 at 0, velocity low/high:u8 at 2/3, frequency
low/high:f32 at 4/8 (low inclusive, high exclusive), gain:u16 Q15 at 12,
key tracking:u16 Q8 at 14, attack/decay:u16 milliseconds at 16/18, sustain:u16
Q16 at 20, release/delay/hold:u16 milliseconds at 22/24/26, then 20 zero bytes.
Velocity bounds are inclusive in 1–127. Gain is below 2, tracking is 0–2;
attack/delay are at most 10 seconds, decay/release/hold at most 20 seconds.
Regions must not overlap in both pitch and velocity. Delay and envelope parameters
are captured at note-on; release is at least 4 ms at runtime. Unsupported bounds,
nonfinite frequencies, reserved bytes, counts and CRCs are rejected before activation.

## Advanced Extensions

### More tuning bundles

Advanced capability bit 23 adds 256 tuning-bundle slots and 16-bit geometry
handles. Its `0x50`/`0x51` list exchange supports four records per batch;
`0x52`/`0x53` read and `0x54` delete use three seven-bit bytes per handle.
The app negotiates this extension; original HexBoard keeps its existing
64-bundle messages. Portable HGB/HBS1 files and the 32-layout/32-scale limits
are unchanged. Advanced order files use HGO version 2 with a 16-bit count;
original HexBoard uses version 1. Internal Advanced name-index files are
not portable content. See the Advanced repository’s
`docs/web-control-protocol.md` for the full current wire contract.

### Atomic geometry preview and calibration

Advanced identifies itself as hardware version `0x20`. Capability bit 17
(AtomicGeometryPreview) replaces a whole tuning, layout, scale, palette and map at once.
The original HexBoard previews one object at a time; use these messages only when the
bit is present.

Messages `0x2c` PreviewBegin, `0x2d` PreviewCommit and `0x2e` PreviewAbort have empty
payloads and normal ACK/NACK. Begin copies live state to staging; existing HBS1
schema 2 object writes with runtime flag 1 modify staging. Commit requires types
3/4/5/10 (tuning/layout/palette/scale), plus optional type 6 explicit map; cycles
and references must match. Publish only after the complete map resolves. Failure,
CRC mismatch, abort or timeout preserves live state. Capacity is 16 KiB/object,
64 raw chunk bytes (74 packed), 256-byte frames, 15-second abandoned transfer
expiry. These runtime operations never save flash.

`0x30` CalibrationRequest takes one byte (0 status, 1 start, 2 finish).
`0x31` CalibrationResponse is five bytes: stage:u7, validKeys:u14, totalKeys:u14.
Stages are 0 unavailable, 1 untouched-rest capture, 2 key sweep, 3 calibrated.
Commands require no held key or active delegated/preview owner. Calibration from
Sync stays in RAM; partial coverage is reported and only calibrated keys generate input.

Portable content keeps logical key IDs 0–139. Advanced leaves out the command keys
0/20/40/60/80/100/120 and maps the rest to Hall sensors 0–132.

### Physical strings

Advanced main capability bit 19 exposes the narrow physical-model RAM editor
through messages `0x34`/`0x35`. This does not advertise generic HBS1 synth objects
or device preset storage. The shared app owns its browser preset schema in
`web/src/advanced/synth/schema.ts` and uses the normal MidiTransport. The wire
contract and audio handoff are in the Advanced repository’s
`docs/web-control-protocol.md`.
