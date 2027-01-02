#pragma once

#include <cstddef>
#include <cstdint>
#include <cstring>
#include "AppInterface.h"
#include "../storage/Crc32.h"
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
constexpr size_t kSynthOffset = 108;
constexpr size_t kReservedOffset = 112;
constexpr size_t kSynthBytes = 16;
constexpr size_t kParameterBytes = 20;
constexpr size_t kParameterNameBytes = 12;
constexpr size_t kChoiceNameBytes = 8;
constexpr uint8_t kParameterMaximum = 100;

enum class Error : uint8_t { None, Size, Magic, Version, Base, Name, Entry, Synth, Checksum };

struct Info {
  uint32_t imageBytes = 0;
  uint32_t zeroBytes = 0;
  uint32_t synth = 0;  // Where HbSynth is in the image, or 0 in a full-screen app.
};

inline uint32_t crc(const uint8_t* bytes, size_t count) { return crc32(bytes, count); }

// Where `bytes` of data start in the image, or 0 if they are not all in it. `align`
// is a power of two.
inline uint32_t dataOffset(uint32_t address, uint32_t bytes, uint32_t align, uint32_t imageBytes) {
  const uint32_t offset = address - HB_APP_BASE;
  return !(address & (align - 1)) && offset >= kHeaderBytes && offset < imageBytes && bytes <= imageBytes - offset ? offset : 0;
}
inline bool isCode(uint32_t entry, uint32_t imageBytes) {
  const uint32_t offset = (entry & ~1u) - HB_APP_BASE;
  return (entry & 1) && offset >= kHeaderBytes && offset < imageBytes;
}
// Text that the screen can show, with its end inside `capacity`.
inline bool isLabel(const uint8_t* text, size_t capacity) {
  if (!text[0] || !memchr(text, 0, capacity)) return false;
  for (; *text; ++text) if (*text < ' ' || *text > '~') return false;
  return true;
}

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
  uint32_t headerCrc = crc32Update(crc32Begin(), bytes, kHeaderCrcOffset);
  headerCrc = crc32Update(headerCrc, noCrc, sizeof(noCrc));
  headerCrc = crc32Finish(crc32Update(headerCrc, bytes + kHeaderCrcOffset + 4, kHeaderBytes - kHeaderCrcOffset - 4));
  if (headerCrc != u32(bytes + kHeaderCrcOffset)) return Error::Checksum;
  if (u32(bytes + 20) != HB_APP_BASE) return Error::Base;
  if (!isLabel(bytes + kNameOffset, kNameBytes)) return Error::Name;
  for (size_t i = kReservedOffset; i < kHeaderBytes; ++i) if (bytes[i]) return Error::Version;
  const uint32_t synth = u32(bytes + kSynthOffset);
  // A full-screen app needs start and tick. A synth app has start and its HbSynth.
  const size_t required = synth ? 1 : 2;
  for (size_t i = 0; i < kEntryCount; ++i) {
    const uint32_t entry = u32(bytes + kEntryOffset + i * 4);
    if (i >= required && (!entry || synth)) {
      if (entry) return Error::Entry;
      continue;
    }
    if (!isCode(entry, imageBytes)) return Error::Entry;
  }
  if (u32(bytes + kEntryOffset + 16) && u32(bytes + kEntryOffset + 20)) return Error::Entry;
  info.synth = synth ? dataOffset(synth, kSynthBytes, 4, imageBytes) : 0;
  if (synth && !info.synth) return Error::Synth;
  info.imageBytes = imageBytes;
  info.zeroBytes = zeroBytes;
  return Error::None;
}

// What a synth app says about its settings, in an image whose checksums are right.
inline Error checkSynth(const uint8_t* bytes, const Info& info) {
  using CompactSampler::u32;
  const uint8_t* synth = bytes + info.synth;
  if (!isCode(u32(synth + 8), info.imageBytes) || !isCode(u32(synth + 12), info.imageBytes)) return Error::Synth;
  const uint32_t count = u32(synth);
  if (count > HB_SYNTH_PARAMETERS) return Error::Synth;
  if (!count) return Error::None;
  const uint32_t table = dataOffset(u32(synth + 4), count * kParameterBytes, 4, info.imageBytes);
  if (!table) return Error::Synth;
  for (uint32_t i = 0; i < count; ++i) {
    const uint8_t* parameter = bytes + table + i * kParameterBytes;
    const uint8_t maximum = parameter[12];
    if (!isLabel(parameter, kParameterNameBytes) || !maximum || maximum > kParameterMaximum || parameter[13] > maximum
        || parameter[14] || parameter[15]) return Error::Synth;
    const uint32_t choices = u32(parameter + 16);
    if (!choices) continue;
    const uint32_t labels = dataOffset(choices, (maximum + 1u) * 4, 4, info.imageBytes);
    if (!labels) return Error::Synth;
    for (uint32_t choice = 0; choice <= maximum; ++choice) {
      const uint32_t text = dataOffset(u32(bytes + labels + choice * 4), 1, 1, info.imageBytes);
      if (!text || !isLabel(bytes + text, kChoiceNameBytes < info.imageBytes - text ? kChoiceNameBytes : info.imageBytes - text)) return Error::Synth;
    }
  }
  return Error::None;
}

// The whole image, when all of it can be read from memory.
inline Error check(const uint8_t* bytes, size_t available, size_t region, Info& info) {
  const Error error = checkHeader(bytes, available, region, info);
  if (error != Error::None) return error;
  if (crc(bytes + kHeaderBytes, info.imageBytes - kHeaderBytes) != CompactSampler::u32(bytes + kImageCrcOffset)) return Error::Checksum;
  return info.synth ? checkSynth(bytes, info) : Error::None;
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
static_assert(offsetof(HbAppHeader, synth) == kSynthOffset, "App header layout changed");
static_assert(offsetof(HbAppHeader, reserved) == kReservedOffset, "App header layout changed");
static_assert(sizeof(HbSynth) == kSynthBytes && offsetof(HbSynth, note_on) == 8, "Synth app layout changed");
static_assert(sizeof(HbParameter) == kParameterBytes && offsetof(HbParameter, choices) == 16, "Synth app layout changed");
#endif

}  // namespace AppImage
