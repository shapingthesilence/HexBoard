#include "../src/firmware/engine/AppImage.h"
#include <cassert>
#include <functional>
#include <vector>

using AppImage::Error;
constexpr size_t REGION = 4096;

void put32(std::vector<uint8_t>& image, size_t at, uint32_t value) {
  for (int i = 0; i < 4; ++i) image[at + i] = static_cast<uint8_t>(value >> (8 * i));
}

// The same fields scripts/build_app.py fills in.
void seal(std::vector<uint8_t>& image) {
  put32(image, 24, AppImage::crc(image.data() + AppImage::kHeaderBytes, image.size() - AppImage::kHeaderBytes));
  put32(image, 28, 0);
  put32(image, 28, AppImage::crc(image.data(), AppImage::kHeaderBytes));
}

std::vector<uint8_t> validImage() {
  std::vector<uint8_t> image(400, 0x5A);
  std::fill_n(image.begin(), AppImage::kHeaderBytes, 0);
  put32(image, 0, HB_APP_MAGIC);
  put32(image, 4, HB_APP_ABI_MAJOR | HB_APP_ABI_MINOR << 16);
  put32(image, 8, AppImage::kHeaderBytes);
  put32(image, 12, image.size());
  put32(image, 16, 64);
  put32(image, 20, HB_APP_BASE);
  memcpy(image.data() + AppImage::kNameOffset, "Test", 5);
  put32(image, 84, HB_APP_BASE + 200 + 1);
  put32(image, 88, HB_APP_BASE + 220 + 1);
  seal(image);
  return image;
}

Error check(const std::vector<uint8_t>& image, size_t region = REGION) {
  AppImage::Info info;
  return AppImage::check(image.data(), image.size(), region, info);
}

Error changed(const std::function<void(std::vector<uint8_t>&)>& change) {
  auto image = validImage();
  change(image);
  seal(image);
  return check(image);
}

// A synth app with two settings, one of them with names.
constexpr uint32_t SYNTH = 240, PARAMETERS = 260, LABELS = 300, TEXT = 320;
std::vector<uint8_t> synthImage(const std::function<void(std::vector<uint8_t>&)>& change = [](auto&) {}) {
  auto image = validImage();
  put32(image, 88, 0);
  put32(image, 108, HB_APP_BASE + SYNTH);
  const uint32_t synth[] = { 2, HB_APP_BASE + PARAMETERS, HB_APP_BASE + 201, HB_APP_BASE + 221 };
  for (int i = 0; i < 4; ++i) put32(image, SYNTH + i * 4, synth[i]);
  std::fill_n(image.begin() + PARAMETERS, 40, 0);
  memcpy(&image[PARAMETERS], "Brightness", 11);
  image[PARAMETERS + 12] = 100; image[PARAMETERS + 13] = 50;
  memcpy(&image[PARAMETERS + 20], "Body", 5);
  image[PARAMETERS + 32] = 1;
  put32(image, PARAMETERS + 36, HB_APP_BASE + LABELS);
  put32(image, LABELS, HB_APP_BASE + TEXT);
  put32(image, LABELS + 4, HB_APP_BASE + TEXT + 4);
  memcpy(&image[TEXT], "Off", 4); memcpy(&image[TEXT + 4], "Wooden!", 8);
  change(image);
  seal(image);
  return image;
}

void checkSynthApps() {
  AppImage::Info info;
  const auto image = synthImage();
  assert(AppImage::check(image.data(), image.size(), REGION, info) == Error::None && info.synth == SYNTH);
  const auto plain = validImage();
  assert(AppImage::check(plain.data(), plain.size(), REGION, info) == Error::None && info.synth == 0);
  auto changed = [](const std::function<void(std::vector<uint8_t>&)>& change) { return check(synthImage(change)); };
  for (size_t entry = 88; entry < 108; entry += 4)  // Only start belongs to a synth app.
    assert(changed([&](auto& i) { put32(i, entry, HB_APP_BASE + 201); }) == Error::Entry);
  assert(changed([](auto& i) { put32(i, 84, 0); }) == Error::Entry);
  for (uint32_t at : { 8u, 241u, 242u, 388u, 400u, 0xF0000000u })
    assert(changed([&](auto& i) { put32(i, 108, HB_APP_BASE + at); }) == Error::Synth);
  for (size_t code : { SYNTH + 8, SYNTH + 12 })
    for (uint32_t at : { 0u, HB_APP_BASE + 200u, HB_APP_BASE + 9u, HB_APP_BASE + 401u, 0x10000001u })
      assert(changed([&](auto& i) { put32(i, code, at); }) == Error::Synth);
  assert(changed([](auto& i) { put32(i, SYNTH, 0); put32(i, SYNTH + 4, 0); }) == Error::None);
  for (uint32_t count : { 17u, 0x0CCCCCCDu, 0xFFFFFFFFu }) assert(changed([&](auto& i) { put32(i, SYNTH, count); }) == Error::Synth);
  for (uint32_t table : { 0u, HB_APP_BASE + 261u, HB_APP_BASE + 364u, HB_APP_BASE - 20u })
    assert(changed([&](auto& i) { put32(i, SYNTH + 4, table); }) == Error::Synth);
  assert(changed([](auto& i) { i[PARAMETERS] = 0; }) == Error::Synth);
  assert(changed([](auto& i) { std::fill_n(&i[PARAMETERS], 12, 'x'); }) == Error::Synth);
  assert(changed([](auto& i) { i[PARAMETERS + 1] = 0xC3; }) == Error::Synth);
  assert(changed([](auto& i) { i[PARAMETERS + 12] = 0; i[PARAMETERS + 13] = 0; }) == Error::Synth);
  assert(changed([](auto& i) { i[PARAMETERS + 12] = 101; }) == Error::Synth);
  assert(changed([](auto& i) { i[PARAMETERS + 13] = 101; }) == Error::Synth);
  assert(changed([](auto& i) { i[PARAMETERS + 14] = 1; }) == Error::Synth);
  for (uint32_t labels : { HB_APP_BASE + 302u, HB_APP_BASE + 396u, 0x20041FFCu })
    assert(changed([&](auto& i) { put32(i, PARAMETERS + 36, labels); }) == Error::Synth);
  assert(changed([](auto& i) { put32(i, LABELS + 4, HB_APP_BASE + 400); }) == Error::Synth);
  assert(changed([](auto& i) { put32(i, LABELS + 4, HB_APP_BASE + 399); }) == Error::Synth);  // Runs off the end.
  assert(changed([](auto& i) { i[TEXT] = 0; }) == Error::Synth);
  assert(changed([](auto& i) { memcpy(&i[TEXT + 4], "TooLong!", 9); }) == Error::Synth);
}

int main() {
  checkSynthApps();
  const auto image = validImage();
  AppImage::Info info;
  assert(AppImage::check(image.data(), image.size(), REGION, info) == Error::None);
  assert(info.imageBytes == 400 && info.zeroBytes == 64);
  assert(check(image, 464) == Error::None && check(image, 463) == Error::Size);

  // Every single damaged byte is found, and every shortened file is refused.
  for (size_t i = 0; i < image.size(); ++i) {
    auto damaged = image;
    damaged[i] ^= 0x10;
    assert(check(damaged) != Error::None);
    assert(check(std::vector<uint8_t>(image.begin(), image.begin() + i)) != Error::None);
  }

  // A file's header is checked before the rest of it is read.
  assert(AppImage::checkHeader(image.data(), image.size(), REGION, info) == Error::None);
  assert(AppImage::checkHeader(image.data(), image.size() - 4, REGION, info) == Error::Size);
  for (size_t i = 0; i < AppImage::kHeaderBytes; ++i) {
    auto damaged = image;
    damaged[i] ^= 0x10;
    assert(AppImage::checkHeader(damaged.data(), damaged.size(), REGION, info) != Error::None);
  }

  // Correct checksums do not excuse a bad header.
  assert(changed([](auto& i) { put32(i, 0, 1); }) == Error::Magic);
  assert(changed([](auto& i) { put32(i, 4, 1); }) == Error::Version);
  assert(changed([](auto& i) { put32(i, 4, (HB_APP_ABI_MINOR + 1) << 16); }) == Error::Version);
  assert(changed([](auto& i) { put32(i, 136, 1); }) == Error::Version);
  assert(changed([](auto& i) { put32(i, 16, 0xFFFFFFFC); }) == Error::Size);
  assert(changed([](auto& i) { put32(i, 12, 404); }) == Error::Size);
  assert(changed([](auto& i) { put32(i, 20, HB_APP_BASE + 4); }) == Error::Base);
  assert(changed([](auto& i) { i[48] = 0; }) == Error::Name);
  assert(changed([](auto& i) { std::fill_n(i.begin() + 48, 32, 'x'); }) == Error::Name);
  assert(changed([](auto& i) { i[50] = 7; }) == Error::Name);                               // not shown safely
  assert(changed([](auto& i) { i[50] = 0xC3; }) == Error::Name);
  assert(changed([](auto& i) { put32(i, 84, 0); }) == Error::Entry);                       // start missing
  assert(changed([](auto& i) { put32(i, 88, HB_APP_BASE + 220); }) == Error::Entry);       // not Thumb code
  assert(changed([](auto& i) { put32(i, 92, HB_APP_BASE + 9); }) == Error::Entry);         // inside the header
  assert(changed([](auto& i) { put32(i, 92, HB_APP_BASE + 401); }) == Error::Entry);       // past the image
  assert(changed([](auto& i) { put32(i, 92, 0x10000001); }) == Error::Entry);              // in flash
  assert(changed([](auto& i) { put32(i, 100, HB_APP_BASE + 201); }) == Error::None);       // audio_block alone
  assert(changed([](auto& i) { put32(i, 100, HB_APP_BASE + 201); put32(i, 104, HB_APP_BASE + 201); }) == Error::Entry);
}
