#pragma once

#include <cstddef>
#include <cstdint>

// CRC-32 (IEEE 802.3, reflected polynomial 0xEDB88320), the one checksum used
// by settings, catalogs, sound files, sampler instruments and preset sync.
// No Arduino or storage dependencies. The byte table lives in flash: keep
// these calls on core 0.
namespace crc32detail {
struct Table {
  uint32_t entries[256];
  constexpr Table() : entries() {
    for (uint32_t byte = 0; byte < 256; ++byte) {
      uint32_t crc = byte;
      for (int bit = 0; bit < 8; ++bit) {
        crc = (crc >> 1) ^ (0xEDB88320u & (0u - (crc & 1u)));
      }
      entries[byte] = crc;
    }
  }
};
inline constexpr Table table{};
}  // namespace crc32detail

inline uint32_t crc32Begin() { return 0xFFFFFFFFu; }

inline uint32_t crc32Update(uint32_t crc, const uint8_t* data, size_t length) {
  while (length--) {
    crc = (crc >> 8) ^ crc32detail::table.entries[(crc ^ *data++) & 0xFFu];
  }
  return crc;
}

inline uint32_t crc32Finish(uint32_t crc) { return ~crc; }

inline uint32_t crc32(const uint8_t* data, size_t length) {
  return crc32Finish(crc32Update(crc32Begin(), data, length));
}
