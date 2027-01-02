#include "FaultGuard.h"

#include <Arduino.h>
#include <hardware/regs/watchdog.h>
#include <hardware/structs/psm.h>
#include <hardware/structs/sio.h>
#include <hardware/structs/watchdog.h>
#include <hardware/watchdog.h>
#include <pico/bootrom.h>

// The SDK starts core 1 on the linker's .stack1 region, __StackOneBottom to
// __StackOneTop at the top of SCRATCH_X. (Its core1_stack array only sizes
// that region; the array itself, below it, is never used.) Core 0's stack
// grows down from __StackTop, the top of SCRATCH_Y, toward core 1's.
extern "C" uint32_t __StackOneBottom[], __StackOneTop[], __StackTop[];

namespace FaultGuard {
volatile uint8_t service = 0;
volatile bool appRunning = false;
volatile bool synthAppLoaded = false;
namespace {
Record last;
constexpr uint32_t kStackPaint = 0x5ce7c4a5u;
constexpr unsigned kPaintMarginWords = 16;
uint32_t* paintedTop[2] = {};

uint32_t* stackBottom(unsigned core) { return core ? __StackOneBottom : __StackOneTop; }
uint32_t* stackTop(unsigned core) { return core ? __StackOneTop : __StackTop; }
}  // namespace

const Record& previous() { return last; }

void paintStack() {
  const unsigned core = sio_hw->cpuid & 1u;
  uint32_t* sp = static_cast<uint32_t*>(__builtin_frame_address(0));
  if (sp <= stackBottom(core) + kPaintMarginWords || sp > stackTop(core)) {
    return;
  }
  uint32_t* top = sp - kPaintMarginWords;
  for (uint32_t* p = stackBottom(core); p < top; ++p) {
    *p = kStackPaint;
  }
  paintedTop[core] = top;
}

bool stackFree(unsigned core, uint32_t& freeBytes, uint32_t& sizeBytes) {
  core &= 1u;
  if (!paintedTop[core]) {
    return false;
  }
  const uint32_t* p = stackBottom(core);
  while (p < paintedTop[core] && *p == kStackPaint) {
    ++p;
  }
  freeBytes = static_cast<uint32_t>(p - stackBottom(core)) * sizeof(uint32_t);
  sizeBytes = static_cast<uint32_t>(stackTop(core) - stackBottom(core)) * sizeof(uint32_t);
  return true;
}
}  // namespace FaultGuard

namespace {
// Watchdog scratch survives the reboot: 0 tag and flags, 1 sp, 2 pc, 3 lr.
// The SDK and boot ROM use scratch 4 to 7 only.
constexpr uint32_t kTag = 0x48420000u, kTagMask = 0xffff0000u;
constexpr uint32_t kCore1 = 1u, kFramed = 2u, kApp = 4u, kSynthApp = 8u;
constexpr unsigned kRepeatsShift = 4, kServiceShift = 8;
constexpr uint32_t kRepeatsMask = 0xfu, kServiceMask = 0xffu;
constexpr uint8_t kMaxRepeats = 3;
constexpr unsigned kReserveWords = 64;
// Faulting runs in a row before this one. Read by the handler.
volatile uint8_t priorRepeats = 0;

// watchdog_reboot(0, 0, 0), inline.
[[noreturn]] __attribute__((always_inline)) inline void restart() {
  hw_clear_bits(&watchdog_hw->ctrl, WATCHDOG_CTRL_ENABLE_BITS);
  watchdog_hw->scratch[4] = 0;
  hw_set_bits(&psm_hw->wdsel, PSM_WDSEL_BITS & ~(PSM_WDSEL_ROSC_BITS | PSM_WDSEL_XOSC_BITS));
  hw_set_bits(&watchdog_hw->ctrl, WATCHDOG_CTRL_TRIGGER_BITS);
  for (;;) {}
}
}  // namespace

extern "C" {
// Each core's stack while it records a fault: its own may be exhausted.
uint32_t hexboardFaultReserve[2][kReserveWords];

// RAM-resident and register-only: flash may be mid-write when a fault arrives.
void __attribute__((used, noreturn, section(".time_critical.hexboard_fault_record")))
hexboardFaultRecord(uint32_t* frame) {
  const uint32_t core = sio_hw->cpuid & 1u;
  const uintptr_t address = reinterpret_cast<uintptr_t>(frame);
  const bool framed = (address & 3u) == 0 && address >= 0x20000000u
                      && address + 8 * sizeof(uint32_t) <= reinterpret_cast<uintptr_t>(__StackTop);
  const bool app = FaultGuard::appRunning;
  const bool synthApp = FaultGuard::synthAppLoaded;
  // A synth app's fault leaves the count as it was: the next start is without the app,
  // and counts if that faults too.
  const uint32_t repeats = app ? 0 : priorRepeats;
  if (repeats >= kMaxRepeats && !synthApp) {
    // Faulting on every start: rather than reboot forever, stop in the boot
    // ROM's USB bootloader, where firmware can be replaced without the
    // board's BOOTSEL button. The ROM needs neither flash nor this stack.
    watchdog_hw->scratch[0] = 0;
    using ResetUsbBoot = void (*)(uint32_t, uint32_t);
    reinterpret_cast<ResetUsbBoot>(rom_func_lookup_inline(ROM_FUNC_RESET_USB_BOOT))(0, 0);
    for (;;) {}
  }
  watchdog_hw->scratch[1] = address;
  watchdog_hw->scratch[2] = framed ? frame[6] : 0;
  watchdog_hw->scratch[3] = framed ? frame[5] : 0;
  watchdog_hw->scratch[0] = kTag | (static_cast<uint32_t>(FaultGuard::service) << kServiceShift)
                            | ((synthApp ? repeats : repeats + 1) << kRepeatsShift) | (framed ? kFramed : 0) | (app ? kApp : 0) | (synthApp ? kSynthApp : 0) | (core ? kCore1 : 0);
  restart();
}

// Replaces the SDK's breakpoint handler. Move to this core's reserve before
// any C code runs, keeping the faulting stack pointer for the record.
void __attribute__((naked, used, section(".time_critical.hexboard_fault"))) isr_hardfault() {
  __asm volatile(
    ".syntax unified\n"
    "mrs r0, msp\n"
    "ldr r1, =0xd0000000\n"  // SIO CPUID: 0 or 1.
    "ldr r1, [r1]\n"
    "adds r1, r1, #1\n"
    "lsls r1, r1, #8\n"      // This core's reserve top: (core + 1) * 64 words.
    "ldr r2, =hexboardFaultReserve\n"
    "adds r2, r2, r1\n"
    "mov sp, r2\n"
    "ldr r1, =hexboardFaultRecord\n"
    "bx r1\n"
    ".ltorg\n");
}
}
static_assert(kReserveWords * sizeof(uint32_t) == 256, "isr_hardfault shifts by eight");

namespace FaultGuard {
void expectSynthAppRestart(bool expected) {
  watchdog_hw->scratch[1] = watchdog_hw->scratch[2] = watchdog_hw->scratch[3] = 0;
  watchdog_hw->scratch[0] = expected ? kTag | kSynthApp | (static_cast<uint32_t>(priorRepeats) << kRepeatsShift) : 0;
}

void restartForSynthApp() {
  expectSynthAppRestart(true);
  watchdog_hw->scratch[0] = watchdog_hw->scratch[0] | kCore1;
  restart();
}

void arm() {
  const uint32_t tag = watchdog_hw->scratch[0];
  if ((tag & kTagMask) != kTag) {
    // Asked now: loading a synth app uses the watchdog again.
    last.hung = watchdog_enable_caused_reboot();
    return;
  }
  last.valid = true;
  last.app = tag & kApp;
  last.synthApp = tag & kSynthApp;
  last.core = tag & kCore1 ? 1 : 0;
  last.service = (tag >> kServiceShift) & kServiceMask;
  last.repeats = (tag >> kRepeatsShift) & kRepeatsMask;
  last.sp = watchdog_hw->scratch[1];
  last.pc = watchdog_hw->scratch[2];
  last.lr = watchdog_hw->scratch[3];
  priorRepeats = last.app ? 0 : last.repeats;
  watchdog_hw->scratch[0] = 0;
}

void markHealthy() { priorRepeats = 0; }
}  // namespace FaultGuard
