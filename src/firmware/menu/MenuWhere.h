#pragma once

#include <stddef.h>
#include <stdint.h>

// Where the on-device menu is, in the words on its screen: the page or list,
// the highlighted row and its value. HexBoard Sync's Manual follows a lesson
// with this report, from the manual's simulator (tools/manual) and from a
// connected board (preset sync MenuWhereRequest).
namespace MenuWhere {
constexpr uint8_t kEditing = 1;  // The knob is changing the highlighted row's value.
constexpr uint8_t kList = 2;     // A library list is open, not a menu page.
constexpr uint8_t kBack = 4;     // The Back row is highlighted.
constexpr uint8_t kAsleep = 8;   // The screen is asleep.
constexpr uint8_t kBusy = 16;    // Saving, a transfer, a notice or delegated control has the screen.

struct Report {
  uint8_t flags = 0;
  uint16_t row = 0;    // The highlighted row, counting a Back row.
  uint16_t rows = 0;   // Rows on the page or in the list.
  char title[24] = {};
  char label[32] = {};  // Without the value a launcher row shows after its colon.
  char value[24] = {};  // As the row shows it; while editing, the value being tried.
};

constexpr size_t kHeaderBytes = 5;
constexpr size_t kBytes = kHeaderBytes + sizeof(Report::title) + sizeof(Report::label) + sizeof(Report::value);

void read(Report& report);
// Seven-bit bytes: flags, row and rows (low seven bits first), then the three
// texts, each ending in a zero. Returns the bytes used, at most kBytes.
size_t encode(const Report& report, uint8_t* out);
}  // namespace MenuWhere
