import { MockMidiTransport } from "../midi/mockTransport.ts";
import { useEffect, useRef, useState } from "react";
import { PresetSyncClient } from "../midi/presetSyncClient.ts";
import type {
  MidiTransport,
  WebMidiAccess,
  WebMidiInput,
  WebMidiOutput
} from "../midi/types.ts";
import {
  WebMidiTransport,
  isWebMidiSupported,
  requestPresetSyncMidiAccess
} from "../midi/webMidi.ts";
import { boardForHello, canPreviewGeometry } from "../midi/boardContext.ts";
import { CapabilityFlag, PROTOCOL_MAJOR, type HelloResponsePayload } from "../protocol/index.ts";

interface DeviceConnectProps {
  onTransportChange: (transport: MidiTransport) => void;
  onHelloChange: (hello: HelloResponsePayload | null) => void;
  connectionLabel: string;
  onConnectionLabelChange: (label: string) => void;
}

export interface DiscoveredHexBoard {
  key: string;
  label: string;
  output: WebMidiOutput;
  input: WebMidiInput;
  hello: HelloResponsePayload;
}

const helloProbeTimeoutMs = 900;

function portName(port: WebMidiInput | WebMidiOutput): string {
  return port.name ?? port.id;
}

function portIdentity(port: WebMidiInput | WebMidiOutput): string {
  return `${port.manufacturer ?? ""} ${port.name ?? port.id}`;
}

function normalizedPortIdentity(port: WebMidiInput | WebMidiOutput): string {
  return portIdentity(port)
    .toLowerCase()
    .replace(/\b(input|output|midi|port)\b/g, "")
    .replace(/[^a-z0-9]+/g, "");
}

function isLikelyHexBoardPort(port: WebMidiInput | WebMidiOutput): boolean {
  return portIdentity(port).toLowerCase().includes("hexboard");
}

function sortHexBoardFirst<T extends WebMidiInput | WebMidiOutput>(ports: T[]): T[] {
  return [...ports].sort((left, right) => Number(isLikelyHexBoardPort(right)) - Number(isLikelyHexBoardPort(left)));
}

function deviceKey(output: WebMidiOutput, input: WebMidiInput): string {
  return `${output.id}::${input.id}`;
}

function matchingInputs(output: WebMidiOutput, inputs: WebMidiInput[]): WebMidiInput[] {
  const likelyInputs = inputs.filter(isLikelyHexBoardPort);
  const candidates = likelyInputs.length > 0 ? likelyInputs : inputs;
  const outputIdentity = normalizedPortIdentity(output);
  const exact = candidates.filter((input) => input.id === output.id || portName(input) === portName(output));
  const normalized = candidates.filter((input) => {
    const inputIdentity = normalizedPortIdentity(input);
    return inputIdentity === outputIdentity || inputIdentity.includes(outputIdentity) || outputIdentity.includes(inputIdentity);
  });
  return Array.from(new Set([...exact, ...normalized, ...candidates]));
}

function isCompatibleHello(hello: HelloResponsePayload): boolean {
  return hello.negotiatedMajor === PROTOCOL_MAJOR
    && ((boardForHello(hello).id === "advanced" && canPreviewGeometry(hello)
      && (hello.capabilityFlags & CapabilityFlag.AtomicGeometryPreview) !== 0)
      || ((hello.capabilityFlags & CapabilityFlag.SynthPreset) !== 0 && hello.synthPresetSchemaVersion >= 3));
}

async function probeDevice(output: WebMidiOutput, input: WebMidiInput): Promise<DiscoveredHexBoard | null> {
  try {
    await output.open?.();
    await input.open?.();
    const transport = new WebMidiTransport(output, input);
    const hello = await new PresetSyncClient(transport).requestHello(128, helloProbeTimeoutMs);
    if (!isCompatibleHello(hello)) {
      return null;
    }
    return {
      key: deviceKey(output, input),
      label: portName(output),
      output,
      input,
      hello
    };
  } catch {
    return null;
  }
}

export async function discoverHexBoards(midiAccess: WebMidiAccess): Promise<DiscoveredHexBoard[]> {
  const outputs = sortHexBoardFirst(Array.from(midiAccess.outputs.values()).filter(port => port.state !== "disconnected"));
  const inputs = sortHexBoardFirst(Array.from(midiAccess.inputs.values()).filter(port => port.state !== "disconnected"));
  const discovered: DiscoveredHexBoard[] = [];
  const seen = new Set<string>();

  for (const output of outputs) {
    for (const input of matchingInputs(output, inputs)) {
      const key = deviceKey(output, input);
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      const device = await probeDevice(output, input);
      if (device) {
        discovered.push(device);
      }
    }
  }

  return discovered;
}

export function useDeviceConnection({
  onTransportChange,
  onHelloChange,
  connectionLabel,
  onConnectionLabelChange
}: DeviceConnectProps) {
  const [access, setAccess] = useState<WebMidiAccess | null>(null);
  const [devices, setDevices] = useState<DiscoveredHexBoard[]>([]);
  const [selectedDeviceKey, setSelectedDeviceKey] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [hasConnected, setHasConnected] = useState(false);
  const connecting = useRef(false);

  useEffect(() => {
    if (!access) return;
    const previous = access.onstatechange;
    const handleStateChange = (event: unknown) => {
      previous?.(event);
      const selected = devices.find(device => device.key === selectedDeviceKey);
      if (connectionLabel.startsWith("HexBoard:") && selected &&
          (selected.input.state === "disconnected" || selected.output.state === "disconnected")) {
        onTransportChange(new MockMidiTransport());
        onHelloChange(null);
        onConnectionLabelChange("Not connected");
        setDevices([]);
        setSelectedDeviceKey("");
        setStatus("USB disconnected");
      }
    };
    access.onstatechange = handleStateChange;
    return () => { if (access.onstatechange === handleStateChange) access.onstatechange = previous; };
  }, [access, devices, selectedDeviceKey, connectionLabel, onTransportChange, onHelloChange, onConnectionLabelChange]);

  async function connectDevice(device: DiscoveredHexBoard) {
    await device.output.open?.();
    await device.input.open?.();
    const webTransport = new WebMidiTransport(device.output, device.input);
    onTransportChange(webTransport);
    onHelloChange(device.hello);
    onConnectionLabelChange(`HexBoard: ${device.label}`);
    setSelectedDeviceKey(device.key);
    setHasConnected(true);
    setStatus("Connected");
  }

  async function findHexBoards(reuseSelection: boolean) {
    if (connecting.current) return;
    if (!isWebMidiSupported()) {
      setStatus("Use Chrome or Edge to connect HexBoard");
      return;
    }

    connecting.current = true;
    setBusy(true);
    try {
      const selectedDevice = devices.find((device) => device.key === selectedDeviceKey);
      if (reuseSelection && devices.length > 1 && selectedDevice) {
        await connectDevice(selectedDevice);
        return;
      }

      const midiAccess = access ?? await requestPresetSyncMidiAccess();
      setAccess(midiAccess);
      setStatus("Looking for compatible HexBoard devices...");
      const discovered = await discoverHexBoards(midiAccess);
      setDevices(discovered);

      if (discovered.length === 0) {
        setStatus("No HexBoard found. Check the USB cable, then try again.");
        return;
      }

      if (discovered.length === 1) {
        await connectDevice(discovered[0]);
        return;
      }

      const current = discovered.find(device => device.key === selectedDeviceKey);
      setSelectedDeviceKey(current?.key ?? discovered[0].key);
      setStatus(current && connectionLabel.startsWith("HexBoard:") ? "Connected" : `${discovered.length} compatible HexBoards found. Choose one to connect.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "HexBoard connection failed");
    } finally {
      connecting.current = false;
      setBusy(false);
    }
  }

  /** Connects one of the boards already found, without looking again. */
  async function connectTo(key: string) {
    const device = devices.find(candidate => candidate.key === key);
    if (!device || connecting.current) return;
    connecting.current = true;
    setBusy(true);
    try {
      await connectDevice(device);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "HexBoard connection failed");
    } finally {
      connecting.current = false;
      setBusy(false);
    }
  }

  return {
    connectionLabel, status, busy, hasConnected, devices, selectedDeviceKey,
    selectDevice: setSelectedDeviceKey,
    connect: () => findHexBoards(true),
    findAgain: () => findHexBoards(false),
    connectTo,
    connected: connectionLabel.startsWith("HexBoard:")
  };
}

export type DeviceConnection = ReturnType<typeof useDeviceConnection>;

export function DeviceConnect({ connection, placement = "header", showStatus = true }: {
  connection: DeviceConnection;
  placement?: "header" | "lesson";
  showStatus?: boolean;
}) {
  if (placement === "header") return <HeaderDeviceConnect connection={connection} showStatus={showStatus} />;
  const { status, busy, hasConnected, devices, selectedDeviceKey, selectDevice, connect, connected } = connection;
  const multipleDevices = devices.length > 1;
  const buttonLabel = multipleDevices && selectedDeviceKey ? "Connect Selected" : hasConnected && !connected ? "Reconnect HexBoard" : "Connect HexBoard";

  return (
    <div className="learnConnection" data-connected={connected} aria-label="Lesson connection">
      <div className="deviceStatus">
        <strong>{hasConnected ? "HexBoard disconnected" : "Connect your HexBoard"}</strong>
        <span>{hasConnected ? "Your lesson is paused. Reconnect, then start again." : "Connect to play this lesson on your board."}</span>
        {showStatus && status ? <span role="status">{status}</span> : null}
      </div>
      {multipleDevices ? (
        <select
          aria-label="HexBoard device"
          value={selectedDeviceKey}
          onChange={(event) => selectDevice(event.target.value)}
        >
          {devices.map((device) => (
            <option key={device.key} value={device.key}>
              {device.label}
            </option>
          ))}
        </select>
      ) : null}
      <button className="primary" type="button" onClick={connect} disabled={busy}>
        {busy ? "Connecting..." : buttonLabel}
      </button>
    </div>
  );
}

/** The board's own name: the label without the "HexBoard: " connection prefix. */
export function connectedBoardName(connectionLabel: string): string {
  return connectionLabel.replace(/^HexBoard:\s*/, "");
}

/** Status worth a line in the top bar: progress and problems, never "Connected" or a count of boards the menu already lists. */
export function headerStatus(status: string, connected: boolean, boards: number): string {
  if (!status || status === "Connected") return "";
  if (boards > 1 && /compatible HexBoards found/.test(status)) return "";
  if (connected && status.startsWith("Looking for")) return "";
  return status;
}

/**
 * The top bar keeps one control: a Connect button until there is a board to
 * talk to, then a chip with the board's name. The chip's menu switches between
 * boards and looks for boards again, so several boards never add controls.
 */
function HeaderDeviceConnect({ connection, showStatus }: { connection: DeviceConnection; showStatus: boolean }) {
  const { connectionLabel, status, busy, hasConnected, devices, selectedDeviceKey, connectTo, findAgain, connect, connected } = connection;
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const chooser = connected || devices.length > 1;
  const name = connected ? connectedBoardName(connectionLabel) : "Choose a HexBoard";
  const note = showStatus ? headerStatus(status, connected, devices.length) : "";
  const currentKey = connected ? selectedDeviceKey : "";

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", escape); };
  }, [open]);
  useEffect(() => { if (!chooser) setOpen(false); }, [chooser]);

  return (
    <div className="deviceMenu" ref={root} data-connected={connected} aria-label="Device connection">
      {note ? <span className="deviceNote" role="status" title={note}>{note}</span> : null}
      {chooser ? (
        <button
          className={connected ? "deviceChip" : "deviceChip primary"}
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          disabled={busy && !connected}
          title={connected ? `Connected to ${name}` : undefined}
          onClick={() => setOpen(value => !value)}
        >
          <span className="deviceDot" aria-hidden="true" />
          <span className="deviceChipName">{busy && !connected ? "Connecting…" : name}</span>
          <svg className="deviceChipCaret" viewBox="0 0 10 6" aria-hidden="true"><path d="M1 1l4 4 4-4" /></svg>
        </button>
      ) : (
        <button className="primary deviceConnectButton" type="button" onClick={connect} disabled={busy}>
          {busy ? "Connecting…" : hasConnected ? "Reconnect HexBoard" : "Connect HexBoard"}
        </button>
      )}
      {open ? (
        <div className="deviceChooser" role="menu" aria-label="HexBoards">
          {devices.length > 0 ? devices.map(device => (
            <button
              key={device.key}
              type="button"
              role="menuitemradio"
              aria-checked={device.key === currentKey}
              onClick={() => { setOpen(false); if (device.key !== currentKey) void connectTo(device.key); }}
            >
              <span className="deviceDot" aria-hidden="true" />
              <span>{device.label}</span>
            </button>
          )) : (
            <span className="deviceChooserCurrent"><span className="deviceDot" aria-hidden="true" />{name}</span>
          )}
          <hr />
          <button type="button" role="menuitem" disabled={busy} onClick={() => { setOpen(false); void findAgain(); }}>
            Look for boards again
          </button>
        </div>
      ) : null}
    </div>
  );
}
