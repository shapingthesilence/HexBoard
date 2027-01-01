// Checks each color mode against web/src/catalogs/colorModes.expected.tsv, which the Sync test
// web/src/catalogs/colorModes.test.ts reads too: the board and its picture on
// screen must agree. After a deliberate change, this prints the lines to put in
// the file.
#include "../src/firmware/hardware/ColorModes.cpp"

#include <cstdio>
#include <cstdlib>
#include <cstring>

constexpr const char* EXPECTED = "web/src/catalogs/colorModes.expected.tsv";

int main() {
  FILE* file = std::fopen(EXPECTED, "r");
  if (!file) return std::puts("Run this from the repository folder"), 1;
  int checked = 0, wrong = 0;
  bool seen[COLOR_MODE_COUNT] = {};
  char line[200];
  while (std::fgets(line, sizeof line, file)) {
    char name[20];
    int cycleLength, steps, hue10, sat, val;
    float period;
    if (line[0] == '#') continue;
    if (std::sscanf(line, "%19[^\t]\t%d\t%f\t%d\t%d\t%d\t%d", name, &cycleLength, &period, &steps, &hue10, &sat, &val) != 7) {
      return std::printf("Cannot read: %s", line), 1;
    }
    const ColorModeEntry* entry = nullptr;
    for (const ColorModeEntry& each : COLOR_MODES) if (!std::strcmp(each.name, name)) entry = &each;
    if (!entry || !entry->color) return std::printf("No color mode named %s\n", name), 1;
    seen[entry - COLOR_MODES] = true;
    const int degree = ((steps % cycleLength) + cycleLength) % cycleLength;
    const LedHsv color = entry->color({steps, degree, cycleLength, period / cycleLength});
    const int hue = (int)std::lround(color.hue * 10) % 3600;
    ++checked;
    if (hue != hue10 || std::lround(color.sat) != sat || std::lround(color.val) != val) {
      ++wrong;
      std::printf("%s\t%d\t%.7g\t%d\t%d\t%ld\t%ld\n", name, cycleLength, period, steps, hue, std::lround(color.sat), std::lround(color.val));
    }
  }
  std::fclose(file);
  for (const ColorModeEntry& entry : COLOR_MODES) {
    if (entry.color && !seen[&entry - COLOR_MODES]) std::printf("Add some notes of %s to web/src/catalogs/colorModes.expected.tsv\n", entry.name), ++wrong;
    for (const ColorModeEntry& other : COLOR_MODES) if (&other != &entry && other.mode == entry.mode) ++wrong, std::printf("Two modes are number %d\n", entry.mode);
  }
  std::printf("%d colors checked\n", checked);
  return wrong ? 1 : 0;
}
