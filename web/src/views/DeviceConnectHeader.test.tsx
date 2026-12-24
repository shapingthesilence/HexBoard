import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { connectedBoardName, DeviceConnect, headerStatus, type DeviceConnection, type DiscoveredHexBoard } from "./DeviceConnect.tsx";

const boards = [{ key: "a", label: "HexBoard Advanced" }, { key: "b", label: "HexBoard" }] as unknown as DiscoveredHexBoard[];
function connection(overrides: Partial<DeviceConnection>): DeviceConnection {
  const idle = async () => {};
  return {
    connectionLabel: "Not connected", status: "", busy: false, hasConnected: false, devices: [], selectedDeviceKey: "",
    selectDevice: () => {}, connect: idle, findAgain: idle, reconnect: idle, connectTo: idle, connected: false, onUsb: false, noneFound: false, board: undefined, firmware: undefined, soundSet: undefined, ...overrides
  };
}

describe("top bar device control", () => {
  it("names the board without the connection prefix", () => {
    expect(connectedBoardName("HexBoard: HexBoard Advanced")).toBe("HexBoard Advanced");
  });

  it("keeps progress and problems, and drops what the chip already says", () => {
    expect(headerStatus("Connected", true, 1)).toBe("");
    expect(headerStatus("2 compatible HexBoards found. Choose one to connect.", false, 2)).toBe("");
    expect(headerStatus("Looking for compatible HexBoard devices...", true, 2)).toBe("");
    expect(headerStatus("Looking for compatible HexBoard devices...", false, 0)).toBe("Looking for compatible HexBoard devices...");
    expect(headerStatus("USB disconnected", false, 0)).toBe("USB disconnected");
  });

  it("shows one Connect button and no status line before a board is found", () => {
    const html = renderToStaticMarkup(<DeviceConnect connection={connection({})} />);
    expect(html).toContain("Connect HexBoard");
    expect(html).not.toContain("Not connected");
    expect(html).not.toContain("<select");
    expect(html).not.toContain('role="status"');
  });

  it("collapses several boards into one chip instead of a label, selector and button", () => {
    const html = renderToStaticMarkup(<DeviceConnect connection={connection({
      connectionLabel: "HexBoard: HexBoard Advanced", connected: true, hasConnected: true,
      devices: boards, selectedDeviceKey: "a", status: "Connected"
    })} />);
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain(">HexBoard Advanced<");
    expect(html).not.toContain("HexBoard: ");
    expect(html).not.toContain("<select");
    expect(html).not.toContain("Connect Selected");
    expect(html.match(/<button/g)).toHaveLength(1);
  });

  it("asks which board to use when several are found and none is connected", () => {
    const html = renderToStaticMarkup(<DeviceConnect connection={connection({
      devices: boards, selectedDeviceKey: "a", status: "2 compatible HexBoards found. Choose one to connect."
    })} />);
    expect(html).toContain("Choose a HexBoard");
    expect(html).not.toContain("compatible HexBoards found");
  });

  it("keeps the lesson panel's own selector", () => {
    const html = renderToStaticMarkup(<DeviceConnect placement="lesson" connection={connection({ devices: boards, selectedDeviceKey: "a" })} />);
    expect(html).toContain("<select");
    expect(html).toContain("Connect Selected");
  });
});
