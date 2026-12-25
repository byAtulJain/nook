import { execFileSync } from 'node:child_process';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

const BRIDGE_PY_PATH = path.resolve(process.cwd(), 'native', 'nook-bridge', 'bridge.py');

function runPythonBridgeTest(scriptBody: string): Record<string, unknown> {
  const candidates: Array<{ cmd: string; prefixArgs: string[] }> = [
    { cmd: process.env.NOOK_PYTHON_PATH?.trim() || 'python', prefixArgs: [] },
    { cmd: 'py', prefixArgs: ['-3'] },
  ];

  let lastErr: unknown = null;
  for (const cand of candidates) {
    try {
      const stdout = execFileSync(cand.cmd, [...cand.prefixArgs, '-c', scriptBody], {
        encoding: 'utf8',
        env: {
          ...process.env,
          PYTHONUTF8: '1',
          PYTHONDONTWRITEBYTECODE: '1',
          NOOK_BRIDGE_PY: BRIDGE_PY_PATH,
        },
        timeout: 15_000,
      });
      const lines = stdout
        .trim()
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      return JSON.parse(lines[lines.length - 1]) as Record<string, unknown>;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

describe('Native bridge.py KeyboardHook (v2 defaults, chord pollution, continuous Alt+1->2->3 paste)', () => {
  it('uses v2 default hotkeys and prevents Ctrl+Alt+1..4 from polluting bare Ctrl+Alt toggle', () => {
    const result = runPythonBridgeTest(`
import ctypes, importlib.util, json, os, time

spec = importlib.util.spec_from_file_location("nook_bridge", os.environ["NOOK_BRIDGE_PY"])
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

emitted = []
class DummyProto:
    def write_event(self, event, fields):
        if event == "hotkey":
            emitted.append(fields["action"])

async_down = set()
orig_get_async = mod.user32.GetAsyncKeyState
mod.user32.GetAsyncKeyState = lambda vk: 0x8000 if vk in async_down else 0

hook = mod.KeyboardHook(DummyProto())
try:
    defaults = hook.update_config()

    def press(vk):
        async_down.add(vk)
        return hook._process_key(vk, True, False)

    def release(vk):
        async_down.discard(vk)
        return hook._process_key(vk, False, True)

    def drain():
        time.sleep(0.05)
        out = list(emitted)
        emitted.clear()
        return out

    # 1. Each Ctrl+Alt+1..4 marks _chord_polluted=True, clears _chord_active, and NEVER toggles on release
    mode_results = {}
    for digit, expected in ((0x31, "mode-1"), (0x32, "mode-2"), (0x33, "mode-3"), (0x34, "mode-4")):
        press(mod.VK_LCONTROL)
        press(mod.VK_LMENU)
        assert hook._chord_active is True, "Ctrl+Alt should arm chord before digit"
        sup_down = press(digit)
        polluted_after_digit = hook._chord_polluted
        active_after_digit = hook._chord_active
        sup_up = release(digit)
        release(mod.VK_LMENU)
        release(mod.VK_LCONTROL)
        events = drain()
        mode_results[expected] = {
            "events": events,
            "supDown": sup_down,
            "supUp": sup_up,
            "pollutedAfterDigit": polluted_after_digit,
            "activeAfterDigit": active_after_digit,
        }

    # 2. Continuous hold Ctrl+Alt and tap 1 -> 2 -> 3 -> 4 -> release NEVER fires toggle-notch
    press(mod.VK_LCONTROL)
    press(mod.VK_LMENU)
    for digit in (0x31, 0x32, 0x33, 0x34):
        assert press(digit) is True
        assert release(digit) is True
    release(mod.VK_LMENU)
    release(mod.VK_LCONTROL)
    multi_mode_events = drain()

    # 3. Subsequent bare Ctrl+Alt tap STILL toggles Notch cleanly
    press(mod.VK_LCONTROL)
    press(mod.VK_LMENU)
    release(mod.VK_LMENU)
    release(mod.VK_LCONTROL)
    bare_toggle_events = drain()

    print(json.dumps({
        "defaults": defaults,
        "modeResults": mode_results,
        "multiModeEvents": multi_mode_events,
        "bareToggleEvents": bare_toggle_events,
    }))
finally:
    mod.user32.GetAsyncKeyState = orig_get_async
    hook.dispose()
`);

    expect(result.defaults).toEqual({
      toggleChord: 'Ctrl+Alt',
      mode1: 'Ctrl+Alt+1',
      mode2: 'Ctrl+Alt+2',
      mode3: 'Ctrl+Alt+3',
      mode4: 'Ctrl+Alt+4',
      paste1: 'Alt+1',
      paste2: 'Alt+2',
      paste3: 'Alt+3',
      positionLeft: 'Ctrl+Alt+Left',
      positionTop: 'Ctrl+Alt+Up',
      positionRight: 'Ctrl+Alt+Right',
      paused: false,
    });

    const modeResults = result.modeResults as Record<
      string,
      {
        events: string[];
        supDown: boolean;
        supUp: boolean;
        pollutedAfterDigit: boolean;
        activeAfterDigit: boolean;
      }
    >;
    for (const action of ['mode-1', 'mode-2', 'mode-3', 'mode-4']) {
      expect(modeResults[action]).toEqual({
        events: [action],
        supDown: true,
        supUp: true,
        pollutedAfterDigit: true,
        activeAfterDigit: false,
      });
    }

    expect(result.multiModeEvents).toEqual(['mode-1', 'mode-2', 'mode-3', 'mode-4']);
    expect(result.bareToggleEvents).toEqual(['toggle-notch']);
  });

  it('supports continuous-hold Alt + 1 -> 2 -> 3 auto-paste without typing digits or triggering app menu focus', () => {
    const result = runPythonBridgeTest(`
import ctypes, importlib.util, json, os, time

spec = importlib.util.spec_from_file_location("nook_bridge", os.environ["NOOK_BRIDGE_PY"])
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

emitted = []
class DummyProto:
    def write_event(self, event, fields):
        if event == "hotkey":
            emitted.append(fields["action"])

class DummyWindowManager:
    def has_valid_external_foreground_window(self):
        return True
    def restore_last_foreground_window(self):
        return True

async_down = set()
sent_batches = []
orig_get_async = mod.user32.GetAsyncKeyState
orig_send_input = mod.user32.SendInput
orig_call_next = mod.user32.CallNextHookEx

proto = DummyProto()
hook = mod.KeyboardHook(proto)
watcher = mod.ClipboardWatcher(proto, os.path.dirname(os.environ["NOOK_BRIDGE_PY"]), DummyWindowManager(), hook)

def feed_hook_callback(vk, is_down, injected=False, extra=0):
    kb = mod.KBDLLHOOKSTRUCT()
    kb.vkCode = vk
    kb.scanCode = 0
    kb.flags = mod.LLKHF_INJECTED if injected else 0
    kb.time = 0
    kb.dwExtraInfo = extra
    if is_down:
        wparam = mod.WM_SYSKEYDOWN if (mod.VK_LMENU in async_down or vk == mod.VK_LMENU) else mod.WM_KEYDOWN
    else:
        wparam = mod.WM_SYSKEYUP if (mod.VK_LMENU in async_down or vk == mod.VK_LMENU) else mod.WM_KEYUP
    res = hook._hook_callback(0, wparam, ctypes.addressof(kb))
    return res == 1  # True == suppressed

def fake_send_input(count, arr, cbsize):
    batch = []
    for i in range(count):
        ki = arr[i].u.ki
        vk = int(ki.wVk)
        is_up = (int(ki.dwFlags) & mod.KEYEVENTF_KEYUP) != 0
        extra = int(ki.dwExtraInfo)
        batch.append({"vk": vk, "up": is_up, "extra": extra})
        # Mirror Windows OS async key state update AND pass injected key through WH_KEYBOARD_LL
        if is_up:
            async_down.discard(vk)
        else:
            async_down.add(vk)
        feed_hook_callback(vk, not is_up, injected=True, extra=extra)
    sent_batches.append(batch)
    return count

mod.user32.GetAsyncKeyState = lambda vk: 0x8000 if vk in async_down else 0
mod.user32.SendInput = fake_send_input
mod.user32.CallNextHookEx = lambda h, code, wp, lp: 0

try:
    def phys_down(vk):
        async_down.add(vk)
        return feed_hook_callback(vk, True, injected=False, extra=0)

    def phys_up(vk):
        async_down.discard(vk)
        return feed_hook_callback(vk, False, injected=False, extra=0)

    def drain():
        time.sleep(0.05)
        out = list(emitted)
        emitted.clear()
        return out

    # A. Bare Alt down -> Alt up must NOT trigger menu mask
    phys_down(mod.VK_LMENU)
    phys_up(mod.VK_LMENU)
    bare_alt_mask_count = hook._alt_menu_mask_count

    # B. Continuous hold: Alt down -> 1 -> (PerformAutoPaste synthetic Alt up + Ctrl+V) -> 2 -> (PerformAutoPaste) -> 3 -> (PerformAutoPaste) -> Alt up
    assert phys_down(mod.VK_LMENU) is False

    sup_1_down = phys_down(0x31)
    sup_1_up = phys_up(0x31)
    watcher._perform_auto_paste(prefer_current_foreground=True)

    # After Paste #1, Windows OS async state thinks Alt is UP, yet hook keeps _l_alt=True!
    os_alt_after_paste1 = mod.VK_LMENU in async_down
    hook_alt_after_paste1 = hook._l_alt

    sup_2_down = phys_down(0x32)
    sup_2_up = phys_up(0x32)
    watcher._perform_auto_paste(prefer_current_foreground=True)

    sup_3_down = phys_down(0x33)
    sup_3_up = phys_up(0x33)
    watcher._perform_auto_paste(prefer_current_foreground=True)

    # Simulate hardware Alt auto-repeat firing right before user lifts physical Alt
    phys_down(mod.VK_LMENU)
    mask_before_alt_up = hook._alt_menu_mask_count
    # Note: on real Windows, GetAsyncKeyState still shows VK_LMENU down during WH_KEYBOARD_LL keyup
    # BEFORE CallNextHookEx delivers keyup to OS, so keep VK_LMENU in async_down for the callback check
    sup_alt_up = feed_hook_callback(mod.VK_LMENU, False, injected=False, extra=0)
    async_down.discard(mod.VK_LMENU)
    mask_after_alt_up = hook._alt_menu_mask_count

    paste_events = drain()

    # Verify Step A of Paste #1 pressed VK_CONTROL down BEFORE releasing VK_LMENU, all tagged 0x4E4F4F4B
    paste1_step_a = sent_batches[0]
    paste1_step_b = sent_batches[1]
    all_tagged = all(
        item["extra"] == mod.NOOK_INJECTED_EXTRA_INFO
        for batch in sent_batches
        for item in batch
    )

    print(json.dumps({
        "bareAltMaskCount": bare_alt_mask_count,
        "pasteEvents": paste_events,
        "suppressed": [sup_1_down, sup_1_up, sup_2_down, sup_2_up, sup_3_down, sup_3_up],
        "supAltUp": sup_alt_up,
        "osAltAfterPaste1": os_alt_after_paste1,
        "hookAltAfterPaste1": hook_alt_after_paste1,
        "hookAltAfterRelease": hook._l_alt,
        "altComboFiredAfterRelease": hook._alt_combo_fired,
        "maskBeforeAltUp": mask_before_alt_up,
        "maskAfterAltUp": mask_after_alt_up,
        "paste1StepA": paste1_step_a,
        "paste1StepB": paste1_step_b,
        "allTagged": all_tagged,
    }))
finally:
    mod.user32.GetAsyncKeyState = orig_get_async
    mod.user32.SendInput = orig_send_input
    mod.user32.CallNextHookEx = orig_call_next
    hook.dispose()
`);

    expect(result.bareAltMaskCount).toBe(0);
    expect(result.pasteEvents).toEqual(['paste-1', 'paste-2', 'paste-3']);
    expect(result.suppressed).toEqual([true, true, true, true, true, true]);
    expect(result.supAltUp).toBe(false);
    expect(result.osAltAfterPaste1).toBe(false);
    expect(result.hookAltAfterPaste1).toBe(true);
    expect(result.hookAltAfterRelease).toBe(false);
    expect(result.altComboFiredAfterRelease).toBe(false);
    expect(result.maskBeforeAltUp as number).toBeGreaterThanOrEqual(1);
    expect(result.maskAfterAltUp as number).toBeGreaterThan(result.maskBeforeAltUp as number);
    expect(result.allTagged).toBe(true);
    expect(result.paste1StepA).toEqual([
      { vk: 0x11, up: false, extra: 0x4e4f4f4b },
      { vk: 0xa4, up: true, extra: 0x4e4f4f4b },
    ]);
    expect(result.paste1StepB).toEqual([
      { vk: 0x56, up: false, extra: 0x4e4f4f4b },
      { vk: 0x56, up: true, extra: 0x4e4f4f4b },
      { vk: 0x11, up: true, extra: 0x4e4f4f4b },
    ]);
  });
});
