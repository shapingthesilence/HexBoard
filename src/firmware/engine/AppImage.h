#pragma once

#include <cstddef>
#include <cstdint>
#include <cstring>
#include "AppInterface.h"
#include "../synth/CompactSamplerCodec.h"

// Checks an app image that is built in, in a file, or already in the engine
// region. Its pointers are never followed here.
namespace AppImage {

// Device layout: pointers are 32-bit. Host tests build headers byte by byte.
constexpr size_t kHeaderBytes = 140;
constexpr size_t kImageBytesOffset = 12;
constexpr size_t kImageCrcOffset = 24;
constexpr size_t kHeaderCrcOffset = 28;
constexpr size_t kObjectIdOffset = 32;
constexpr size_t kNameOffset = 48;
constexpr size_t kNameBytes = 32;
constexpr size_t kEntryOffset = 84;
constexpr size_t kEntryCount = 6;  // start, tick, event, stop, audio_block, core1_run
constexpr size_t kObjectIdBytes = 16;
// The header up to and including app_version: the same in every interface version.
constexpr size_t kIdentityBytes = 84;
constexpr size_t kReservedOffset = 108;

enum class Error : uint8_t { None, Size, Magic, Version, Base, Name, Entry, Checksum };

struct Info {
  uint32_t imageBytes = 0;
  uint32_t zeroBytes = 0;
};

inline uint32_t crc(const uint8_t* bytes, size_t count) { return ~CompactSampler::crcUpdate(~0u, bytes, count); }

// Everything but the checksum of the code. `bytes` is the header, `available` the
// size of the whole image and `region` that of the engine region.
inline Error checkHeader(const uint8_t* bytes, size_t available, size_t region, Info& info) {
  using CompactSampler::u16;
  using CompactSampler::u32;
  if (available < kHeaderBytes) return Error::Size;
  if (u32(bytes) != HB_APP_MAGIC) return Error::Magic;
  if (u16(bytes + 4) != HB_APP_ABI_MAJOR || u16(bytes + 6) != HB_APP_ABI_MINOR) return Error::Version;
  const uint32_t imageBytes = u32(bytes + 12), zeroBytes = u32(bytes + 16);
  if (u32(bytes + 8) != kHeaderBytes || imageBytes < kHeaderBytes || imageBytes > available
      || (imageBytes & 3) || (zeroBytes & 3) || imageBytes > region || zeroBytes > region - imageBytes) return Error::Size;
  constexpr uint8_t noCrc[4] = {};
  uint32_t headerCrc = CompactSampler::crcUpdate(~0u, bytes, kHeaderCrcOffset);
  headerCrc = CompactSampler::crcUpdate(headerCrc, noCrc, sizeof(noCrc));
  headerCrc = ~CompactSampler::crcUpdate(headerCrc, bytes + kHeaderCrcOffset + 4, kHeaderBytes - kHeaderCrcOffset - 4);
  if (headerCrc != u32(bytes + kHeaderCrcOffset)) return Error::Checksum;
  if (u32(bytes + 20) != HB_APP_BASE) return Error::Base;
  const uint8_t* name = bytes + kNameOffset;
  if (!name[0] || !memchr(name, 0, kNameBytes)) return Error::Name;
  for (; *name; ++name) if (*name < ' ' || *name > '~') return Error::Name;  // Sync and the screen show it.
  for (size_t i = 0; i < kEntryCount; ++i) {
    const uint32_t entry = u32(bytes + kEntryOffset + i * 4);
    if (!entry && i >= 2) continue;  // Only start and tick are required.
    const uint32_t offset = (entry & ~1u) - HB_APP_BASE;
    if (!(entry & 1) || offset < kHeaderBytes || offset >= imageBytes) return Error::Entry;
  }
  if (u32(bytes + kEntryOffset + 16) && u32(bytes + kEntryOffset + 20)) return Error::Entry;
  for (size_t i = kReservedOffset; i < kReservedOffset + 32; ++i) if (bytes[i]) return Error::Version;
  info.imageBytes = imageBytes;
  info.zeroBytes = zeroBytes;
  return Error::None;
}

// The whole image, when all of it can be read from memory.
inline Error check(const uint8_t* bytes, size_t available, size_t region, Info& info) {
  const Error error = checkHeader(bytes, available, region, info);
  if (error != Error::None) return error;
  return crc(bytes + kHeaderBytes, info.imageBytes - kHeaderBytes) == CompactSampler::u32(bytes + kImageCrcOffset)
    ? Error::None : Error::Checksum;
}

#if UINTPTR_MAX == 0xFFFFFFFFu
static_assert(sizeof(HbAppHeader) == kHeaderBytes, "App header layout changed");
static_assert(offsetof(HbAppHeader, image_bytes) == kImageBytesOffset, "App header layout changed");
static_assert(offsetof(HbAppHeader, header_crc) == kHeaderCrcOffset, "App header layout changed");
static_assert(offsetof(HbAppHeader, object_id) == kObjectIdOffset, "App header layout changed");
static_assert(offsetof(HbAppHeader, name) == kNameOffset, "App header layout changed");
static_assert(offsetof(HbAppHeader, app_version) + 4 == kIdentityBytes, "App header layout changed");
static_assert(offsetof(HbAppHeader, start) == kEntryOffset, "App header layout changed");
static_assert(offsetof(HbAppHeader, core1_run) == kEntryOffset + 20, "App header layout changed");
static_assert(offsetof(HbAppHeader, reserved) == kReservedOffset, "App header layout changed");
#endif

}  // namespace AppImage
