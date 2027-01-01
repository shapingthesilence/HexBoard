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

int main() {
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
