#pragma once

#include <cstddef>
#include <cstdint>
#include <cstring>
#include "AppInterface.h"
#include "../synth/CompactSamplerCodec.h"

// Checks an app image before anything is unloaded for it. The image can come
// from flash or, later, from a file; its pointers are never followed here.
namespace AppImage {

// Device layout: pointers are 32-bit. Host tests build headers byte by byte.
constexpr size_t kHeaderBytes = 140;
constexpr size_t kHeaderCrcOffset = 28;
constexpr size_t kObjectIdOffset = 32;
constexpr size_t kNameOffset = 48;
constexpr size_t kNameBytes = 32;
constexpr size_t kEntryOffset = 84;
constexpr size_t kEntryCount = 6;  // start, tick, event, stop, audio_block, core1_run
constexpr size_t kReservedOffset = 108;

enum class Error : uint8_t { None, Size, Magic, Version, Base, Name, Entry, Checksum };

struct Info {
  uint32_t imageBytes = 0;
  uint32_t zeroBytes = 0;
};

inline uint32_t crc(const uint8_t* bytes, size_t count) { return ~CompactSampler::crcUpdate(~0u, bytes, count); }

// `available` is how much of the image is readable, `region` the engine region.
inline Error check(const uint8_t* bytes, size_t available, size_t region, Info& info) {
  using CompactSampler::u16;
  using CompactSampler::u32;
  if (available < kHeaderBytes) return Error::Size;
  if (u32(bytes) != HB_APP_MAGIC) return Error::Magic;
  if (u16(bytes + 4) != HB_APP_ABI_MAJOR || u16(bytes + 6) != HB_APP_ABI_MINOR) return Error::Version;
  const uint32_t imageBytes = u32(bytes + 12), zeroBytes = u32(bytes + 16);
  if (u32(bytes + 8) != kHeaderBytes || imageBytes < kHeaderBytes || imageBytes > available
      || (imageBytes & 3) || (zeroBytes & 3) || imageBytes > region || zeroBytes > region - imageBytes) return Error::Size;
  uint8_t header[kHeaderBytes];
  memcpy(header, bytes, sizeof(header));
  memset(header + kHeaderCrcOffset, 0, 4);
  if (crc(header, sizeof(header)) != u32(bytes + kHeaderCrcOffset)) return Error::Checksum;
  if (u32(bytes + 20) != HB_APP_BASE) return Error::Base;
  if (!bytes[kNameOffset] || !memchr(bytes + kNameOffset, 0, kNameBytes)) return Error::Name;
  for (size_t i = 0; i < kEntryCount; ++i) {
    const uint32_t entry = u32(bytes + kEntryOffset + i * 4);
    if (!entry && i >= 2) continue;  // Only start and tick are required.
    const uint32_t offset = (entry & ~1u) - HB_APP_BASE;
    if (!(entry & 1) || offset < kHeaderBytes || offset >= imageBytes) return Error::Entry;
  }
  if (u32(bytes + kEntryOffset + 16) && u32(bytes + kEntryOffset + 20)) return Error::Entry;
  for (size_t i = kReservedOffset; i < kReservedOffset + 32; ++i) if (bytes[i]) return Error::Version;
  if (crc(bytes + kHeaderBytes, imageBytes - kHeaderBytes) != u32(bytes + 24)) return Error::Checksum;
  info.imageBytes = imageBytes;
  info.zeroBytes = zeroBytes;
  return Error::None;
}

#if UINTPTR_MAX == 0xFFFFFFFFu
static_assert(sizeof(HbAppHeader) == kHeaderBytes, "App header layout changed");
static_assert(offsetof(HbAppHeader, header_crc) == kHeaderCrcOffset, "App header layout changed");
static_assert(offsetof(HbAppHeader, object_id) == kObjectIdOffset, "App header layout changed");
static_assert(offsetof(HbAppHeader, name) == kNameOffset, "App header layout changed");
static_assert(offsetof(HbAppHeader, start) == kEntryOffset, "App header layout changed");
static_assert(offsetof(HbAppHeader, core1_run) == kEntryOffset + 20, "App header layout changed");
static_assert(offsetof(HbAppHeader, reserved) == kReservedOffset, "App header layout changed");
#endif

}  // namespace AppImage
