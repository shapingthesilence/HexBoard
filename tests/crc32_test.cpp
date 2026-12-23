#include "../src/firmware/storage/Crc32.h"
#include <cassert>
#include <cstdio>
#include <cstring>
#include <vector>

// The bit-serial form every stored file and transfer was sealed with.
static uint32_t reference(uint32_t crc, const uint8_t* p, size_t n) {
  while (n--) {
    crc ^= *p++;
    for (int bit = 0; bit < 8; ++bit) crc = (crc >> 1) ^ (0xEDB88320u & (0u - (crc & 1u)));
  }
  return crc;
}

int main() {
  const char* check = "123456789";
  assert(crc32(reinterpret_cast<const uint8_t*>(check), strlen(check)) == 0xCBF43926u);
  assert(crc32(nullptr, 0) == 0u);

  std::vector<uint8_t> bytes(4099);
  uint32_t state = 0x1234567u;
  for (uint8_t& b : bytes) { state = state * 1664525u + 1013904223u; b = static_cast<uint8_t>(state >> 24); }
  assert(crc32Update(crc32Begin(), bytes.data(), bytes.size()) == reference(0xFFFFFFFFu, bytes.data(), bytes.size()));

  // Chunked updates, as streamed transfers and file checks compute them.
  for (size_t split : {size_t(0), size_t(1), size_t(127), size_t(128), size_t(4098), bytes.size()}) {
    uint32_t crc = crc32Update(crc32Begin(), bytes.data(), split);
    crc = crc32Update(crc, bytes.data() + split, bytes.size() - split);
    assert(crc32Finish(crc) == crc32(bytes.data(), bytes.size()));
  }
  puts("crc32 matches the stored bit-serial checksum");
  return 0;
}
