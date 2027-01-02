// Linux or HarmonyOS with a C++20 clang++. Only used by surfaces.mjs.
// Model Chromium's reference families in order, including non-editable roles.
#include <initializer_list>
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
constexpr bool HSLShift(int source, HSL shift) {
  return source == FromTransformInput() &&
         shift.h == -1 && shift.s == 0 && shift.l == -1;
}
struct ColorMixer {
  bool neutral[other + 1]{};
  constexpr bool& operator[](int id) { return neutral[id]; }
};
}  // namespace ui

/*tones*/

static_assert([] {
  using namespace ui;
  for (auto c : {0xff000000u, 0xff808080u, 0xffffffffu}) {
    ColorMixer m;
    AddWindowTones(m, c);
    for (auto id : {kColorRefPrimary0, primary80, secondary25, kColorRefTertiary100,
                    kColorRefNeutral0, neutral90, variant30, kColorRefNeutralVariant100})
      if (!m[id]) return false;
    if (m[kColorRefError0] || m[error40] || m[kColorRefError100] || m[other])
      return false;
  }
  for (auto c : {0xffca1a43u, 0xff010000u, 0xff010001u, 0xff010100u}) {
    ColorMixer m;
    AddWindowTones(m, c);
    for (auto tone : m.neutral)
      if (tone) return false;
  }
  return true;
}(), "Only neutral accents desaturate reference tones, preserving semantic errors");
