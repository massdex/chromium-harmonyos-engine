// Linux or HarmonyOS with a C++20 clang++. Only used by controls.mjs.
// Model Chromium's reference families in order, including non-editable roles.
#include <algorithm>
#include <initializer_list>
#include <limits>
#include <cstdint>
using SkColor = unsigned;
constexpr unsigned SkColorGetR(SkColor c) { return (c >> 16) & 255; }
constexpr unsigned SkColorGetG(SkColor c) { return (c >> 8) & 255; }
constexpr unsigned SkColorGetB(SkColor c) { return c & 255; }
namespace ui {
using ColorId = int;
enum ColorIds {
  kColorRefPrimary0, primary80, secondary25, kColorRefTertiary100,
  kColorRefError0, error40, kColorRefError100,
  kColorRefNeutral0, neutral90, variant30, kColorRefNeutralVariant100,
  other
};
struct HSL { double h, s, l; };
constexpr int FromTransformInput() { return 1; }
struct Tone {
  double scale = 1;
  bool changed = false;
};
constexpr Tone HSLShift(int source, HSL shift) {
  if (source != FromTransformInput() || shift.h != -1 || shift.l != -1 ||
      shift.s < 0 || shift.s > 0.5) return {-1, true};
  // color_utils::HSLShift multiplies saturation by twice this shift.
  return {2 * shift.s, true};
}
struct ColorMixer {
  Tone tones[other + 1]{};
  constexpr Tone& operator[](int id) { return tones[id]; }
};
}  // namespace ui

struct Preset { unsigned color; };
constexpr Preset kDynamicCustomizeChromeColors[] = {/*presets*/};
constexpr unsigned kFullSpan = /*limit*/;
/*tones*/

constexpr bool CheckTones(SkColor accent, unsigned span) {
  using namespace ui;
  ColorMixer m;
  AddWindowTones(m, accent);
  const double expected = span < kFullSpan ? double(span) / kFullSpan : 1.0;
  for (auto id : {kColorRefPrimary0, primary80, secondary25, kColorRefTertiary100,
                  kColorRefNeutral0, neutral90, variant30, kColorRefNeutralVariant100})
    if (m[id].scale != expected || (span >= kFullSpan && m[id].changed)) return false;
  return !m[kColorRefError0].changed && !m[error40].changed &&
         !m[kColorRefError100].changed && !m[other].changed;
}

static_assert(CheckTones(0xff0a0a0au, 0) && CheckTones(0xff0a0a0bu, 1));
static_assert(CheckTones(0xfffeffffu, 1) && CheckTones(0xffca1a43u, 176));
// Native intensity for light Violet, navy, pink and Chrome blue.
static_assert(CheckTones(0xffd3baffu, 69) && CheckTones(0xff000080u, 128));
static_assert(CheckTones(0xffffc0cbu, 63) && CheckTones(0xff1a73e8u, 206));
constexpr bool CheckChannel(unsigned mask) {
  for (unsigned i = 0; i < 256; ++i) {
    const auto span = mask == 0x010101 ? 0 : i;
    if (!CheckTones(0xff000000u | i * mask, span)) return false;
  }
  return true;
}
static_assert(CheckChannel(0x010101));
static_assert(CheckChannel(0x000001));
static_assert(CheckChannel(0x000100));
static_assert(CheckChannel(0x010000));
static_assert(CheckChannel(0x000101));
static_assert(CheckChannel(0x010100));
static_assert(CheckChannel(0x010001));
