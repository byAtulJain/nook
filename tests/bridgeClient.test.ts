import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BridgeClient } from '../src/main/bridgeClient';
import type {
  BridgeClipboardChangeEvent,
  BridgeHotkeyEvent,
  BridgeOutsidePointerDownEvent,
  BridgeReadyEvent,
} from '../src/shared/types';

const MOCK_PYTHON_BRIDGE = `
import json
import os
import sys

cache_dir = None
for i, arg in enumerate(sys.argv):
    if arg == "--cache-dir" and i + 1 < len(sys.argv):
        cache_dir = sys.argv[i + 1]
        break

log_path = os.path.join(cache_dir, "received_commands.jsonl") if cache_dir else None

def log_cmd(msg):
    if not log_path:
        return
    os.makedirs(os.path.dirname(log_path), exist_ok=True)
    with open(log_path, "a", encoding="utf-8") as fh:
        fh.write(json.dumps(msg) + "\\n")

def emit(obj):
    sys.stdout.write(json.dumps(obj) + "\\n")
    sys.stdout.flush()

emit({
    "event": "ready",
    "pid": 12345,
    "hookActive": True,
    "clipboardActive": True,
    "smtcSupported": True,
})

for raw in sys.stdin:
    line = raw.strip()
    if not line:
        continue
    msg = json.loads(line)
    log_cmd(msg)
    cmd = msg.get("cmd")
    req_id = msg.get("id")
    if cmd == "ping":
        emit({"id": req_id, "cmd": "ping", "ok": True, "data": {"pong": True}})
    elif cmd == "set-hotkeys":
        emit({"id": req_id, "cmd": "set-hotkeys", "ok": True, "data": {
            "toggleChord": msg.get("toggleChord"),
            "mode1": msg.get("mode1"),
            "mode2": msg.get("mode2"),
            "mode3": msg.get("mode3"),
            "mode4": msg.get("mode4"),
            "paste1": msg.get("paste1"),
            "paste2": msg.get("paste2"),
            "paste3": msg.get("paste3"),
            "paused": msg.get("paused", False),
        }})
        emit({"event": "hotkey", "action": "mode-2"})
        if msg.get("mode4") == "Alt+Shift+4":
            emit({"event": "hotkey", "action": "mode-4"})
        if msg.get("paste1") == "Alt+Numpad1":
            emit({"event": "hotkey", "action": "paste-1"})
            emit({"event": "hotkey", "action": "paste-2"})
            emit({"event": "hotkey", "action": "paste-3"})
    elif cmd == "set-clipboard":
        emit({"id": req_id, "cmd": "set-clipboard", "ok": True, "data": {
            "kind": msg.get("kind"),
            "autoPaste": msg.get("autoPaste"),
            "preferCurrentForeground": msg.get("preferCurrentForeground"),
        }})
    elif cmd == "list-windows":
        emit({"id": req_id, "cmd": "list-windows", "ok": True, "data": [
            {"hwnd": "101", "title": "Editor", "processName": "code", "exePath": "C:\\\\code.exe"}
        ]})
        emit({
            "event": "clipboard-change",
            "kind": "text",
            "text": "from-mock-bridge",
            "subtype": "plain",
            "charCount": 16,
        })
    elif cmd == "configure-overlay-window":
        emit({"id": req_id, "cmd": "configure-overlay-window", "ok": True, "data": {
            "hwnd": msg.get("hwnd", ""),
            "dpi": 144,
            "scale": 1.5,
            "style": "0x94000000",
            "exStyle": "0x08000088",
            "regionApplied": msg.get("region") is not None,
        }})
    elif cmd == "set-overlay-hit-rect":
        emit({"id": req_id, "cmd": "set-overlay-hit-rect", "ok": True, "data": {
            "hwnd": msg.get("hwnd", ""),
            "dpi": 144,
            "scale": 1.5,
            "physRegion": {
                "x": int(round(msg.get("x", 0) * 1.5)),
                "y": int(round(msg.get("y", 0) * 1.5)),
                "width": int(round(msg.get("width", 0) * 1.5)),
                "height": int(round(msg.get("height", 0) * 1.5)),
                "radius": int(round(msg.get("radius", 0) * 1.5)),
            },
        }})
    elif cmd == "set-watch-outside-rect":
        active = bool(msg.get("active", False))
        emit({"id": req_id, "cmd": "set-watch-outside-rect", "ok": True, "data": {
            "active": active,
            "hookActive": active,
        }})
        if active:
            emit({
                "event": "outside-pointer-down",
                "x": 640,
                "y": 420,
                "physX": 960,
                "physY": 630,
                "button": "left",
                "isTouch": True,
            })
    elif cmd == "set-overlay-input-focus":
        focused = bool(msg.get("focused", False))
        restore_ext = bool(msg.get("restoreExternal", False))
        emit({"id": req_id, "cmd": "set-overlay-input-focus", "ok": True, "data": {
            "hwnd": msg.get("hwnd", ""),
            "focused": focused,
            "restoredExternal": (not focused) and restore_ext,
        }})
    elif cmd == "shutdown":
        emit({"id": req_id, "cmd": "shutdown", "ok": True, "data": {"shuttingDown": True}})
        break
    else:
        emit({"id": req_id, "cmd": cmd, "ok": False, "error": "unknown"})
`;

describe('BridgeClient', () => {
  let tmpDir: string;
  let mockPyPath: string;
  let cacheDir: string;
  let client: BridgeClient | null = null;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nook-bridge-test-'));
    mockPyPath = path.join(tmpDir, 'mock_bridge.py');
    cacheDir = path.join(tmpDir, 'cache');
    fs.writeFileSync(mockPyPath, MOCK_PYTHON_BRIDGE, 'utf8');
  });

  afterEach(async () => {
    if (client) {
      await client.shutdown();
      client = null;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('falls back to Python bridge when executable is missing, correlates NDJSON requests, and emits events', async () => {
    const missingExePath = path.join(tmpDir, 'nonexistent-nook-bridge.exe');
    client = new BridgeClient({
      executablePath: missingExePath,
      pythonScriptPath: mockPyPath,
      cacheDir,
      ignorePid: process.pid,
      commandTimeoutMs: 3000,
    });

    const readyPromise = new Promise<BridgeReadyEvent>((resolve) => {
      client!.once('ready', resolve);
    });
    const hotkeyPromise = new Promise<BridgeHotkeyEvent>((resolve) => {
      client!.once('hotkey', resolve);
    });
    const clipPromise = new Promise<BridgeClipboardChangeEvent>((resolve) => {
      client!.once('clipboard-change', resolve);
    });

    client.start();

    const ready = await readyPromise;
    expect(ready.hookActive).toBe(true);
    expect(client.getStatus()).toEqual({
      connected: true,
      hookActive: true,
      clipboardActive: true,
      smtcSupported: true,
    });

    const pong = await client.ping();
    expect(pong).toBe(true);

    const hkOk = await client.setHotkeys({
      toggleChord: 'Ctrl+Alt',
      mode1: 'Alt+1',
      mode2: 'Alt+2',
      mode3: 'Alt+3',
      mode4: 'Alt+4',
      paste1: 'Alt+Shift+1',
      paste2: 'Alt+Shift+2',
      paste3: 'Alt+Shift+3',
      paused: false,
    });
    expect(hkOk).toBe(true);
    expect((await hotkeyPromise).action).toBe('mode-2');

    const windows = await client.listWindows();
    expect(windows).toHaveLength(1);
    expect(windows[0].title).toBe('Editor');

    const clipEvt = await clipPromise;
    expect(clipEvt.kind).toBe('text');
    if (clipEvt.kind === 'text') {
      expect(clipEvt.text).toBe('from-mock-bridge');
    }

    await client.shutdown();
    expect(client.isConnected()).toBe(false);
    expect(client.getStatus().connected).toBe(false);
  });

  it('supports overlay window configuration, hit rect updates, and outside-pointer-down events', async () => {
    const missingExePath = path.join(tmpDir, 'nonexistent-nook-bridge.exe');
    client = new BridgeClient({
      executablePath: missingExePath,
      pythonScriptPath: mockPyPath,
      cacheDir,
      ignorePid: process.pid,
      commandTimeoutMs: 3000,
    });

    const readyPromise = new Promise<BridgeReadyEvent>((resolve) => {
      client!.once('ready', resolve);
    });
    const outsidePromise = new Promise<BridgeOutsidePointerDownEvent>((resolve) => {
      client!.once('outside-pointer-down', resolve);
    });

    client.start();
    await readyPromise;

    const configured = await client.configureOverlayWindow({
      hwnd: '9241918',
      region: { x: 202, y: 0, width: 236, height: 34, radius: 18, topFlat: true },
    });
    expect(configured).toEqual({
      hwnd: '9241918',
      dpi: 144,
      scale: 1.5,
      style: '0x94000000',
      exStyle: '0x08000088',
      regionApplied: true,
    });

    const hitRect = await client.setOverlayHitRect({
      hwnd: '9241918',
      x: 28,
      y: 0,
      width: 584,
      height: 288,
      radius: 24,
      topFlat: true,
    });
    expect(hitRect?.physRegion).toEqual({
      x: 42,
      y: 0,
      width: 876,
      height: 432,
      radius: 36,
    });

    const watchOn = await client.setWatchOutsideRect({
      active: true,
      hwnd: '9241918',
      padding: 4,
    });
    expect(watchOn).toEqual({ active: true, hookActive: true });

    const outsideEvt = await outsidePromise;
    expect(outsideEvt).toEqual({
      event: 'outside-pointer-down',
      x: 640,
      y: 420,
      physX: 960,
      physY: 630,
      button: 'left',
      isTouch: true,
    });

    const watchOff = await client.setWatchOutsideRect({ active: false });
    expect(watchOff).toEqual({ active: false, hookActive: false });

    await client.shutdown();
  });

  it('falls back immediately to Python bridge when executable fails to spawn', async () => {
    // Create an invalid .exe file so fs.existsSync is true, causing spawn failure before ready
    const invalidExePath = path.join(tmpDir, 'broken-bridge.exe');
    fs.writeFileSync(invalidExePath, 'not-a-valid-win32-binary', 'utf8');

    client = new BridgeClient({
      executablePath: invalidExePath,
      pythonScriptPath: mockPyPath,
      cacheDir,
      ignorePid: process.pid,
      commandTimeoutMs: 3000,
    });

    const readyPromise = new Promise<BridgeReadyEvent>((resolve) => {
      client!.once('ready', resolve);
    });

    client.start();
    const ready = await readyPromise;
    expect(ready.hookActive).toBe(true);
    expect(await client.ping()).toBe(true);

    await client.shutdown();
  });

  it('forwards paste1/2/3 in setHotkeys, preferCurrentForeground in setClipboard, and receives paste-1/2/3 hotkey events', async () => {
    const missingExePath = path.join(tmpDir, 'nonexistent-nook-bridge.exe');
    client = new BridgeClient({
      executablePath: missingExePath,
      pythonScriptPath: mockPyPath,
      cacheDir,
      ignorePid: process.pid,
      commandTimeoutMs: 3000,
    });

    const readyPromise = new Promise<BridgeReadyEvent>((resolve) => {
      client!.once('ready', resolve);
    });

    const receivedActions: string[] = [];
    const pasteEventsDone = new Promise<void>((resolve) => {
      client!.on('hotkey', (evt) => {
        receivedActions.push(evt.action);
        if (
          receivedActions.includes('paste-1') &&
          receivedActions.includes('paste-2') &&
          receivedActions.includes('paste-3')
        ) {
          resolve();
        }
      });
    });

    client.start();
    await readyPromise;

    const hkOk = await client.setHotkeys({
      toggleChord: 'Ctrl+Alt',
      mode1: 'Alt+1',
      mode2: 'Alt+2',
      mode3: 'Alt+3',
      mode4: 'Alt+4',
      paste1: 'Alt+Numpad1',
      paste2: 'Alt+Shift+2',
      paste3: 'Ctrl+Shift+3',
      paused: false,
    });
    expect(hkOk).toBe(true);
    await pasteEventsDone;

    const clipWithPrefer = await client.setClipboard({
      kind: 'text',
      text: 'slot-one-value',
      autoPaste: true,
      preferCurrentForeground: true,
    });
    expect(clipWithPrefer).toEqual({ ok: true });

    const clipDefault = await client.setClipboard({
      kind: 'text',
      text: 'normal-copy',
      autoPaste: false,
    });
    expect(clipDefault).toEqual({ ok: true });

    await client.shutdown();

    const logFile = path.join(cacheDir, 'received_commands.jsonl');
    const commands = fs
      .readFileSync(logFile, 'utf8')
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line) as Record<string, unknown>);

    const setHotkeysCmd = commands.find((c) => c.cmd === 'set-hotkeys');
    expect(setHotkeysCmd).toBeDefined();
    expect(setHotkeysCmd?.mode4).toBe('Alt+4');
    expect(setHotkeysCmd?.paste1).toBe('Alt+Numpad1');
    expect(setHotkeysCmd?.paste2).toBe('Alt+Shift+2');
    expect(setHotkeysCmd?.paste3).toBe('Ctrl+Shift+3');

    const clipboardCmds = commands.filter((c) => c.cmd === 'set-clipboard');
    expect(clipboardCmds).toHaveLength(2);
    expect(clipboardCmds[0].text).toBe('slot-one-value');
    expect(clipboardCmds[0].autoPaste).toBe(true);
    expect(clipboardCmds[0].preferCurrentForeground).toBe(true);
    expect(clipboardCmds[1].text).toBe('normal-copy');
    expect(clipboardCmds[1].autoPaste).toBe(false);
    expect('preferCurrentForeground' in clipboardCmds[1]).toBe(false);
  });

  it('forwards mode4 hotkeys, receives mode-4 events, and forwards setOverlayInputFocus commands', async () => {
    const missingExePath = path.join(tmpDir, 'nonexistent-nook-bridge.exe');
    client = new BridgeClient({
      executablePath: missingExePath,
      pythonScriptPath: mockPyPath,
      cacheDir,
      ignorePid: process.pid,
      commandTimeoutMs: 3000,
    });

    const readyPromise = new Promise<BridgeReadyEvent>((resolve) => {
      client!.once('ready', resolve);
    });
    const mode4Promise = new Promise<BridgeHotkeyEvent>((resolve) => {
      client!.on('hotkey', (evt) => {
        if (evt.action === 'mode-4') {
          resolve(evt);
        }
      });
    });

    client.start();
    await readyPromise;

    const hkOk = await client.setHotkeys({
      toggleChord: 'Ctrl+Alt',
      mode1: 'Alt+1',
      mode2: 'Alt+2',
      mode3: 'Alt+3',
      mode4: 'Alt+Shift+4',
      paste1: 'Alt+Shift+1',
      paste2: 'Alt+Shift+2',
      paste3: 'Alt+Shift+3',
      paused: false,
    });
    expect(hkOk).toBe(true);
    expect((await mode4Promise).action).toBe('mode-4');

    const focusOn = await client.setOverlayInputFocus({
      hwnd: '9241918',
      focused: true,
    });
    expect(focusOn).toEqual({
      hwnd: '9241918',
      focused: true,
      restoredExternal: false,
    });

    const focusOff = await client.setOverlayInputFocus({
      hwnd: '9241918',
      focused: false,
      restoreExternal: true,
    });
    expect(focusOff).toEqual({
      hwnd: '9241918',
      focused: false,
      restoredExternal: true,
    });

    await client.shutdown();

    const logFile = path.join(cacheDir, 'received_commands.jsonl');
    const commands = fs
      .readFileSync(logFile, 'utf8')
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line) as Record<string, unknown>);

    const focusCmds = commands.filter((c) => c.cmd === 'set-overlay-input-focus');
    expect(focusCmds).toHaveLength(2);
    expect(focusCmds[0].cmd).toBe('set-overlay-input-focus');
    expect(focusCmds[0].hwnd).toBe('9241918');
    expect(focusCmds[0].focused).toBe(true);
    expect('restoreExternal' in focusCmds[0]).toBe(false);
    expect(focusCmds[1].cmd).toBe('set-overlay-input-focus');
    expect(focusCmds[1].hwnd).toBe('9241918');
    expect(focusCmds[1].focused).toBe(false);
    expect(focusCmds[1].restoreExternal).toBe(true);
  });
});
